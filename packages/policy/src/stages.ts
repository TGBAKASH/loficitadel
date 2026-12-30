import { MAX_U64, parseAmount } from './amounts.js';
import { canonicalIntent, intentFingerprint } from './canonical.js';
import { evaluatePolicy, isExecutable } from './engine.js';
import { createSuiProposal, DAY, DraftError, MAX_REQUESTS, type PlanInput } from './forecast.js';
import { AGENT_IDS, type PolicyDecision, type ReplayRecord } from './types.js';

export type StageWait =
  | { at: number; reason: 'order'; index: number; decision: null }
  | { at: number; reason: 'policy'; index: null; decision: PolicyDecision };

export type StageRow = {
  index: number;
  amount: bigint;
  before: bigint;
  after: bigint;
  wait: StageWait | null;
} & (
  | { status: 'fits'; at: number; decision: PolicyDecision; blockedBy: null }
  | { status: 'blocked'; at: null; decision: PolicyDecision; blockedBy: null }
  | { status: 'behind' | 'duplicate'; at: null; decision: null; blockedBy: number }
);

export interface StageEstimate {
  rows: StageRow[];
  count: number;
  total: bigint;
  approvals: number;
  firstAt: number | null;
  lastAt: number | null;
  remaining: bigint;
}

export interface StageComparison {
  now: number;
  horizon: number;
  ceiling: bigint;
  spent: bigint;
  requested: bigint;
  strict: StageEstimate;
  flexible: StageEstimate;
}

const timestamp = (at: number) => Number.isSafeInteger(at) && at >= 0 && at <= 8.64e15;
const nonempty = (value: string) => typeof value === 'string' && value.trim().length > 0;
function units(value?: string) {
  const n = typeof value === 'string' && value.length <= 20 ? parseAmount(value) : null;
  return n !== null && n <= MAX_U64 ? n : null;
}

function prepare({ policy, spendHistory, replayLog, requests, now }: PlanInput) {
  const horizon = now + DAY;
  if (!timestamp(now) || !timestamp(horizon)) throw new Error('Check the rehearsal start time.');
  if (!Array.isArray(requests) || !requests.length || requests.length > MAX_REQUESTS) {
    throw new Error(`Use between 1 and ${MAX_REQUESTS} requests in a rehearsal.`);
  }
  const ceiling = units(policy.dailyMax.SUI);
  if (ceiling === null) throw new Error('Check the daily SUI limit in Treasury.');
  if (!Array.isArray(spendHistory) || !Array.isArray(replayLog)) throw new Error('Check the recorded activity.');
  const boundary = new Set([now, horizon]);
  const releases = new Map<number, bigint>();
  const active = (at: number) => {
    if (!timestamp(at)) throw new Error('A recorded activity time is invalid.');
    if (at > now) throw new Error('Some recorded activity is ahead of this device’s clock. Check the time.');
    return at > now - DAY;
  };
  let spent = 0n;
  for (const s of spendHistory) {
    if (!active(s?.at)) continue;
    if (!nonempty(s.asset) || !nonempty(s.proposalId)) throw new Error('Check the recorded spending details.');
    if (s.asset !== 'SUI') continue;
    const amount = units(s.amount);
    if (amount === null) throw new Error('A recorded SUI spend has an invalid amount. Check the local history.');
    spent += amount;
    const at = s.at + DAY;
    releases.set(at, (releases.get(at) ?? 0n) + amount);
    boundary.add(at);
  }
  const prior = replayLog.filter((r) => {
    if (!active(r?.at)) return false;
    if (![r.fingerprint, r.nonce, r.proposalId].every(nonempty)) throw new Error('Check the recorded replay details.');
    return true;
  });
  let requested = 0n;
  const drafts = Array.from(requests, (draft, index) => {
    if (typeof draft?.amount !== 'string') throw new DraftError(index, 'amount', 'Enter a SUI amount.');
    if (!AGENT_IDS.includes(draft.agent)) throw new Error(`Check the guardian for request ${index + 1}.`);
    const expires = policy.agents.find((g) => g.agentId === draft.agent)?.expiresAt;
    if (expires !== undefined) {
      if (!timestamp(expires)) throw new Error(`Check the grant expiry for ${draft.agent}.`);
      if (expires > now && expires <= horizon) boundary.add(expires);
    }
    const id = `preview-${now}-${index}`;
    const proposal = createSuiProposal(draft, { vaultId: policy.vaultId, id, nonce: id, createdAt: now }, index);
    const amount = BigInt(proposal.declared.amount!);
    requested += amount;
    const fingerprint = intentFingerprint(proposal);
    let replayUntil = now;
    for (const record of prior) {
      if (record.nonce === proposal.nonce || (record.fingerprint === fingerprint && record.proposalId !== id)) {
        boundary.add(record.at + DAY);
        replayUntil = Math.max(replayUntil, record.at + DAY);
      }
    }
    return { index, proposal, amount, intent: canonicalIntent(proposal), replayUntil };
  });
  return {
    now,
    horizon,
    ceiling,
    spent,
    requested,
    drafts,
    prior,
    releases,
    times: [...boundary].sort((a, b) => a - b),
    policy: { ...policy, requireSimulation: false },
  };
}

function estimate(plan: ReturnType<typeof prepare>, strict: boolean): StageEstimate {
  const { now, horizon, ceiling, drafts, times, policy } = plan;
  const rows: StageRow[] = [];
  const waits: StageWait[] = [];
  const counted = new Map<string, number>();
  const replays: ReplayRecord[] = [...plan.prior];
  const releases = new Map(plan.releases);
  const retryFrom: number[] = [];
  let used = plan.spent;
  const room = () => (ceiling > used ? ceiling - used : 0n);
  let count = 0;
  let approvals = 0;
  let total = 0n;
  let firstAt: number | null = null;
  let lastAt: number | null = null;

  for (const at of times) {
    used -= releases.get(at) ?? 0n;
    let heldBy: number | null = null;
    for (const { index, proposal, amount, intent, replayUntil } of drafts) {
      if (rows[index]) continue;
      const before = room();
      const duplicate = counted.get(intent);
      if (heldBy !== null || duplicate !== undefined) {
        if (heldBy !== null) waits[index] ??= { at, reason: 'order', index: heldBy, decision: null };
        if (at === horizon) {
          rows[index] = {
            index,
            amount,
            at: null,
            before,
            after: before,
            decision: null,
            wait: waits[index] ?? null,
            status: heldBy !== null ? 'behind' : 'duplicate',
            blockedBy: heldBy ?? duplicate!,
          };
        }
        if (strict) heldBy ??= index;
        continue;
      }
      const earliest = retryFrom[index];
      if (at !== horizon && earliest !== undefined && (at < earliest || before < amount)) {
        if (strict) heldBy = index;
        continue;
      }
      const decision = evaluatePolicy({
        policy,
        proposal,
        now: at,
        replayLog: replays,
        spendHistory: used === 0n ? [] : [{ asset: 'SUI', amount: String(used), at, proposalId: 'rolling-total' }],
      });
      if (!isExecutable(decision)) {
        waits[index] ??= { at, reason: 'policy', index: null, decision };
        const permanent = decision.failures.some((f) => f.status === 'fail' && f.id !== 'DAILY_LIMIT' && f.id !== 'REPLAY_PROTECTION');
        retryFrom[index] = permanent ? Infinity : replayUntil;
        if (at === horizon) {
          rows[index] = {
            index,
            amount,
            at: null,
            before,
            after: before,
            decision,
            wait: waits[index]!,
            status: 'blocked',
            blockedBy: null,
          };
        }
        if (strict) heldBy = index;
        continue;
      }
      used += amount;
      total += amount;
      count += 1;
      firstAt ??= at;
      lastAt = at;
      if (decision.requiresHumanApproval) approvals += 1;
      if (at === now) releases.set(horizon, (releases.get(horizon) ?? 0n) + amount);
      counted.set(intent, index);
      replays.push({ at, proposalId: proposal.id, nonce: proposal.nonce, fingerprint: decision.fingerprint });
      rows[index] = {
        index,
        amount,
        at,
        before,
        after: room(),
        decision,
        wait: waits[index] ?? null,
        status: 'fits',
        blockedBy: null,
      };
    }
  }
  return { rows, count, total, approvals, firstAt, lastAt, remaining: room() };
}

export function compareStages(input: PlanInput): StageComparison {
  const plan = prepare(input);
  const { now, horizon, ceiling, spent, requested } = plan;
  return { now, horizon, ceiling, spent, requested, strict: estimate(plan, true), flexible: estimate(plan, false) };
}
