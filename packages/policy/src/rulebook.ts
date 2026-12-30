import { formatAmount, MAX_U64, toBaseUnits } from './amounts.js';
import { isValidSuiAddress, normalizeSuiAddress } from './canonical.js';

/** Minimal structural PTB report summary (keeps `@lofi-citadel/policy` zero-dependency). */
export interface PtbReportSummary {
  ok: boolean;
  decoded: boolean;
  issues: Array<{ code: string; message: string; node?: string }>;
  digest: string | null;
  sender: string | null;
  recipient: string | null;
  amount: string | null;
  asset: string | null;
  gasOwner: string | null;
  gasPrice: string | null;
  gasBudget: string | null;
  gasPayments: Array<{ objectId: string; version: string; digest: string }>;
  expiration: { kind: string; maxEpoch: string | null } | null;
  inputs: Array<{ kind: string; value?: string }>;
  commands: Array<{ kind: string }>;
  packages: string[];
  moveCalls: unknown[];
  transfers: Array<{ recipient: string | null; amount: string | null }>;
}

export const DAY_MS = 86_400_000;
export const TESTNET_GENESIS = '69WiPg3DAQiwdxfncX6wYQ2siKwAe6L9BZthQea3JNMD';
export const MAINNET_GENESIS = '4btiuiMPvEENsttpZC7CZ53DruC3MAgfznDbASZ7DR6S';
export const LAB_ADDRESSES = ['ab', 'de', 'ce', 'ba'].map((pair) => '0x' + pair.repeat(32));
export type Payee = { name: string; address: string; from: number; until: number };
export type Rulebook = {
  version: number;
  paused: boolean;
  validFrom: number;
  expiresAt: number;
  recipients: Payee[];
  denied: string[];
  assets: string[];
  operations: string[];
  networks: string[];
  packages: string[];
  perTransfer: string;
  daily: string;
  rolling: string;
  rollingMs: number;
  maxCount: number;
  frequencyMs: number;
  approvalAt: string;
  gasCap: string;
  duplicateMs: number;
};
export type Intent = {
  sender: string;
  recipient: string;
  amount: string;
  asset: string;
  decimals: number;
  network: string;
  operation: string;
  reference: string;
  alias: string | null;
};
export type PlanResult = { intent: Intent; instruction: string } | { clarification: string };
export type ExposureRow = {
  id: string;
  amount: string;
  recipient: string;
  reference: string;
  status: 'held' | 'pending' | 'settled' | 'failed' | 'released';
  at: number;
  expiresAt: number;
  digest: string | null;
};
export type RuleMark = 'pass' | 'fail' | 'missing' | 'review';
export type Rule = { id: string; mark: RuleMark; detail: string; evidence: string[] };
export type Limit = {
  cap: string;
  settled: string;
  held: string;
  pending: string;
  available: string;
  nextRelease: number | null;
  enoughAt: number | null;
};
export type Budget = {
  daily: Limit;
  rolling: Limit;
  frequency: Limit;
  available: string;
  reserved: string;
  pending: string;
  utcReset: number;
};
export type Ruling = {
  decision: 'ALLOW' | 'DENY' | 'REQUIRE_HUMAN_APPROVAL' | 'INSUFFICIENT_DATA';
  policyVersion: number;
  at: number;
  rules: Rule[];
  passed: string[];
  failed: string[];
  missing: string[];
  explanation: string;
  budget: Budget | null;
  extraApproval: boolean;
};
export type Observation = {
  network: string;
  chainId: string;
  epoch: string;
  checkpoint: string;
  checkpointAt: number;
  observedAt: number;
  balance: string;
  referenceGasPrice: string;
};
export type RuleInput = {
  policy: Rulebook;
  version: number;
  intent: Intent;
  rows: ExposureRow[];
  now: number;
  ptb?: PtbReportSummary | null;
  observation?: Observation | null;
  ownId?: string;
};

export const validTime = (v: unknown): v is number => typeof v === 'number' && Number.isSafeInteger(v) && v >= 0 && v <= 8.64e15;
export const mist = (n: unknown, zero = false): n is string =>
  typeof n === 'string' && /^(0|[1-9]\d{0,19})$/.test(n) && BigInt(n) <= MAX_U64 && (zero || n !== '0');
export function fullAddress(s: unknown): s is string {
  return typeof s === 'string' && /^0x[0-9a-f]{64}$/.test(s) && s !== normalizeSuiAddress('0x0');
}
const money = (s: string) => `${formatAmount(s, 'SUI')} SUI`;
const exact = (obj: unknown, fields: string[]) =>
  !!obj && typeof obj === 'object' && !Array.isArray(obj) && Object.keys(obj).length === fields.length && fields.every((k) => Object.hasOwn(obj, k));
const list = (a: unknown, validate: (s: string) => boolean) =>
  Array.isArray(a) && a.length <= 256 && a.every((s) => typeof s === 'string' && validate(s)) && new Set(a).size === a.length;

export function defaultRules(now: number): Rulebook {
  const expiresAt = now + 365 * DAY_MS;
  return {
    version: 1,
    paused: false,
    validFrom: now,
    expiresAt,
    recipients: [{ name: 'Bob', address: LAB_ADDRESSES[0]!, from: now, until: expiresAt }],
    denied: [],
    assets: ['SUI'],
    operations: ['transfer'],
    networks: ['testnet'],
    packages: [],
    perTransfer: '1000000000',
    daily: '2000000000',
    rolling: '2000000000',
    rollingMs: DAY_MS,
    maxCount: 5,
    frequencyMs: 3_600_000,
    approvalAt: '500000000',
    gasCap: '10000000',
    duplicateMs: DAY_MS,
  };
}

export function validRules(p: Rulebook): boolean {
  const period = (ms: number) => Number.isSafeInteger(ms) && ms >= 1000 && ms <= 31 * DAY_MS;
  return (
    exact(p, Object.keys(defaultRules(0))) &&
    Number.isSafeInteger(p.version) &&
    p.version > 0 &&
    typeof p.paused === 'boolean' &&
    validTime(p.validFrom) &&
    validTime(p.expiresAt) &&
    p.expiresAt > p.validFrom &&
    [p.perTransfer, p.daily, p.rolling, p.approvalAt, p.gasCap].every((n) => mist(n)) &&
    period(p.rollingMs) &&
    period(p.frequencyMs) &&
    period(p.duplicateMs) &&
    Number.isSafeInteger(p.maxCount) &&
    p.maxCount >= 1 &&
    p.maxCount <= 10000 &&
    list(p.denied, fullAddress) &&
    list(p.packages, fullAddress) &&
    list(p.assets, (s) => /^[A-Z0-9]{1,16}$/.test(s)) &&
    list(p.operations, (s) => /^[a-z_]{1,32}$/.test(s)) &&
    list(p.networks, (s) => /^[a-z]{1,20}$/.test(s)) &&
    Array.isArray(p.recipients) &&
    p.recipients.length <= 256 &&
    p.recipients.every(
      (r) =>
        exact(r, ['name', 'address', 'from', 'until']) &&
        fullAddress(r.address) &&
        validTime(r.from) &&
        validTime(r.until) &&
        r.from < r.until &&
        typeof r.name === 'string' &&
        r.name === r.name.trim() &&
        /^[A-Za-z][A-Za-z0-9 _-]{0,63}$/.test(r.name) &&
        !/ {2}|\bon (?:sui )?(?:testnet|mainnet|devnet)\b|\b(and|or|if|unless|then|before|after|instead|also|only|except|ignore|send|pay|transfer)\b/i.test(
          r.name,
        ),
    ) &&
    new Set(p.recipients.map((r) => r.address)).size === p.recipients.length &&
    new Set(p.recipients.map((r) => r.name.toLowerCase())).size === p.recipients.length
  );
}

export function understand(command: string, sender: string, reference: string, policy: Rulebook): PlanResult {
  const ask = (clarification: string) => ({ clarification });
  if (!validRules(policy)) return ask('The recipient directory is inconsistent. Check its names and validity dates.');
  if (typeof reference !== 'string' || !/^[A-Z0-9][A-Z0-9/_-]{2,39}$/.test(reference)) {
    return ask('Use a unique reference of 3 to 40 letters, digits, slashes, dashes or underscores.');
  }
  if (!fullAddress(sender)) return ask('Supply the complete nonzero sender address.');
  if (typeof command !== 'string' || command.length > 240 || /[^\x20-\x7e]/.test(command)) {
    return ask('Use a single line of plain text for this payment.');
  }
  const text = command.trim().replace(/ +/g, ' ');
  if (/\b(if|unless|then|not|cancel|every|after|before|ignore|instead|and|or|also|except|only)\b/i.test(text)) {
    return ask('This instruction contains conditions or alternatives. Enter one unconditional payment.');
  }
  const statement = text.replace(/[.!?]$/, '').replace(/^(?:(?:can|could|would) you |i (?:would like|want) to )?(?:please )?/i, '');
  const network = / on (?:sui )?(testnet|mainnet|devnet)$/i.exec(statement);
  const request = network ? statement.slice(0, network.index) : statement;
  const direct = /^(?:send|transfer|pay) (\d+(?:\.\d+)?|\.\d+) ?([A-Za-z]{2,12}) to (.+)$/i.exec(request);
  const toFirst = /^(?:send|pay) (.+?) (\d+(?:\.\d+)?|\.\d+) ?([A-Za-z]{2,12})$/i.exec(request);
  if (direct && toFirst) return ask('The amount or recipient could be read two ways. Use one full address after the amount.');
  const match = direct ?? (toFirst ? [toFirst[0], toFirst[2], toFirst[3], toFirst[1]] : null);
  if (!match) return ask('Specify one amount, asset and recipient. For example, “Send 0.25 SUI to Bob on Testnet”.');
  const asset = match[2]!.toUpperCase();
  if (!['SUI', 'USDC', 'WAL'].includes(asset)) return ask('Unknown asset. Name the exact asset without substituting a token.');
  const amount = toBaseUnits(match[1]!, asset);
  if (!mist(amount)) return ask('Enter a positive amount in range with no more precision than the asset supports.');
  const to = match[3]!;
  const named = policy.recipients.find((r) => r.name.toLowerCase() === to.toLowerCase());
  const recipient = isValidSuiAddress(to) ? normalizeSuiAddress(to) : named?.address;
  if (!recipient || !fullAddress(recipient)) return ask('That recipient is unresolved. Use an exact directory name or a nonzero Sui address.');
  return {
    instruction: text,
    intent: {
      sender,
      recipient,
      alias: named?.name ?? null,
      reference,
      amount,
      asset,
      decimals: asset === 'USDC' ? 6 : 9,
      network: network?.[1]?.toLowerCase() ?? 'testnet',
      operation: 'transfer',
    },
  };
}

export function validateRows(rows: ExposureRow[], now: number) {
  return (
    Array.isArray(rows) &&
    validTime(now) &&
    rows.every(
      (r) =>
        r &&
        typeof r.id === 'string' &&
        r.id.length > 0 &&
        mist(r.amount) &&
        fullAddress(r.recipient) &&
        typeof r.reference === 'string' &&
        r.reference.length > 0 &&
        ['held', 'pending', 'settled', 'failed', 'released'].includes(r.status) &&
        validTime(r.at) &&
        r.at <= now &&
        validTime(r.expiresAt) &&
        (r.status !== 'held' || r.expiresAt > r.at) &&
        (r.digest === null || (typeof r.digest === 'string' && r.digest.length > 0)),
    ) &&
    new Set(rows.map((r) => r.id)).size === rows.length
  );
}

function liveRows(rows: ExposureRow[], now: number, ownId?: string) {
  return rows.filter((r) => r.id !== ownId && (r.status === 'settled' || r.status === 'pending' || (r.status === 'held' && now < r.expiresAt)));
}

export function budgetAt(policy: Rulebook, rows: ExposureRow[], now: number, amount = '0', ownId?: string): Budget {
  if (!validRules(policy) || !validateRows(rows, now) || !mist(amount, true) || !validTime(now + 31 * DAY_MS)) {
    throw new Error('Budget evidence is inconsistent.');
  }
  const live = liveRows(rows, now, ownId);
  const midnight = now - (now % DAY_MS);
  function window(cap: string, ms: number, count = false, calendar = false): Limit {
    let settled = 0n;
    let held = 0n;
    let pending = 0n;
    const releases = new Map<number, bigint>();
    for (const r of live) {
      const units = count ? 1n : BigInt(r.amount);
      let release: number;
      if (r.status === 'settled') {
        release = calendar ? midnight + DAY_MS : r.at + ms;
        if (calendar ? r.at < midnight : release <= now) continue;
        settled += units;
      } else if (r.status === 'held') {
        held += units;
        release = r.expiresAt;
      } else {
        pending += units;
        continue;
      }
      releases.set(release, (releases.get(release) ?? 0n) + units);
    }
    const dates = [...releases.keys()].sort((a, b) => a - b);
    let free = BigInt(cap) - held - pending - settled;
    const available = String(free < 0n ? 0n : free);
    const required = count ? 1n : BigInt(amount);
    let enoughAt: number | null = free >= required ? now : null;
    for (const t of dates) {
      free += releases.get(t)!;
      if (enoughAt === null && free >= required) enoughAt = t;
    }
    return { cap, settled: String(settled), held: String(held), pending: String(pending), available, nextRelease: dates[0] ?? null, enoughAt };
  }
  const daily = window(policy.daily, DAY_MS, false, true);
  const rolling = window(policy.rolling, policy.rollingMs);
  const frequency = window(String(policy.maxCount), policy.frequencyMs, true);
  return {
    daily,
    rolling,
    frequency,
    available: BigInt(daily.available) < BigInt(rolling.available) ? daily.available : rolling.available,
    reserved: daily.held,
    pending: daily.pending,
    utcReset: midnight + DAY_MS,
  };
}

export function evaluateRules(input: RuleInput): Ruling {
  const { policy: p, version, intent: i, rows, now, ptb: t, observation: o, ownId } = input;
  let budget: Budget | null = null;
  let extraApproval = false;
  const rules: Rule[] = [];
  const check = (id: string, ok: boolean | null, yes: string, no: string, evidence: string[] = []) => {
    rules.push({ id, mark: ok === null ? 'missing' : ok ? 'pass' : 'fail', detail: ok ? yes : no, evidence });
  };
  function finish(): Ruling {
    const ids = (mark: RuleMark) => rules.filter((r) => r.mark === mark).map((r) => r.id);
    const failed = ids('fail');
    const missing = ids('missing');
    const decision = failed.length ? 'DENY' : missing.length ? 'INSUFFICIENT_DATA' : extraApproval ? 'REQUIRE_HUMAN_APPROVAL' : 'ALLOW';
    return {
      decision,
      policyVersion: p?.version ?? 0,
      at: now,
      rules,
      passed: ids('pass'),
      failed,
      missing,
      budget,
      extraApproval,
      explanation:
        rules.find((r) => r.mark === 'fail')?.detail ??
        rules.find((r) => r.mark === 'missing')?.detail ??
        (extraApproval
          ? 'Review the threshold and confirm the exact payment.'
          : 'Checks passed. Human approval and wallet consent are still required.'),
    };
  }
  if (!validRules(p) || !validTime(now) || !validTime(now + 31 * DAY_MS) || !validateRows(rows, now)) {
    check('LEDGER', null, '', 'Cannot verify the policy, spending history or clock.');
    return finish();
  }
  if (!i || !mist(i.amount) || !fullAddress(i.sender) || !fullAddress(i.recipient) || typeof i.reference !== 'string' || !/^[A-Z0-9][A-Z0-9/_-]{2,39}$/.test(i.reference)) {
    check('INTENT', null, '', 'A complete, exact payment is required.');
    return finish();
  }
  const payee = p.recipients.find((a) => a.address === i.recipient);
  const live = liveRows(rows, now, ownId);
  const active = (r: ExposureRow) => r.status !== 'settled' || r.at > now - p.duplicateMs;
  check('VERSION', version === p.version, 'The policy revision matches.', 'The policy has changed. Start a fresh review.', [String(version), String(p.version)]);
  check('PAUSE', !p.paused, 'Payment review is enabled.', 'The emergency pause is active.');
  check('VALIDITY', now >= p.validFrom && now < p.expiresAt, 'The policy is in force.', 'The policy is outside its validity period.', [String(p.validFrom), String(p.expiresAt)]);
  check('NETWORK', (i.network === 'testnet' || i.network === 'mainnet') && p.networks.includes(i.network), `Network ${i.network} permitted.`, 'The network is not permitted.', [i.network]);
  check('OPERATION', i.operation === 'transfer' && p.operations.includes(i.operation), 'Direct transfer.', 'This operation is restricted.', [i.operation]);
  check('ASSET', i.asset === 'SUI' && i.decimals === 9 && p.assets.includes(i.asset), 'Native SUI uses nine decimals.', 'Only native SUI with nine decimals is eligible.', [i.asset, String(i.decimals)]);
  check('RECIPIENT', !!payee && (!i.alias || i.alias === payee.name) && i.sender !== i.recipient, 'Exact recipient found.', 'The recipient is unknown, has changed or matches the sender.', [i.recipient]);
  check('DENYLIST', !p.denied.includes(i.recipient) && !p.denied.includes(i.sender), 'Neither address is restricted.', 'A restricted address is involved.');
  check('PERMISSION', !!payee && payee.from <= now && payee.until > now, 'Recipient permission is current.', 'No current recipient permission.', payee ? [String(payee.from), String(payee.until)] : []);
  check('REFERENCE', !live.some((r) => r.reference === i.reference), 'Reference has no active or settled payment.', 'The reference already identifies an active or completed payment.', [i.reference]);
  check('DUPLICATE', !live.some((r) => active(r) && r.amount === i.amount && r.recipient === i.recipient), 'No repeated recipient and amount.', 'This recipient and amount are already reserved or recently paid.', [String(p.duplicateMs)]);
  if (i.asset !== 'SUI' || i.decimals !== 9) return finish();
  budget = budgetAt(p, rows, now, i.amount, ownId);
  check('PER_TRANSFER', BigInt(i.amount) <= BigInt(p.perTransfer), 'Within the single-payment cap.', `This payment exceeds ${money(p.perTransfer)}.`, [i.amount, p.perTransfer]);
  for (const [id, label, limit] of [
    ['DAILY', 'UTC day', budget.daily],
    ['ROLLING', 'Rolling window', budget.rolling],
  ] as const) {
    check(
      id,
      BigInt(i.amount) <= BigInt(limit.available),
      `${label} has ${money(limit.available)} available before this request.`,
      `${label} has ${money(limit.available)} left. This payment needs ${money(i.amount)}.`,
      [limit.cap, limit.settled, limit.held, limit.pending, limit.available],
    );
  }
  check('FREQUENCY', BigInt(budget.frequency.available) > 0n, 'A request slot is available.', 'The transaction frequency limit has been reached.', [budget.frequency.available, String(p.frequencyMs)]);
  const recipientExposure = live
    .filter((r) => r.recipient === i.recipient && (r.status !== 'settled' || r.at > now - p.rollingMs))
    .reduce((sum, r) => sum + BigInt(r.amount), BigInt(i.amount));
  extraApproval = recipientExposure >= BigInt(p.approvalAt);
  rules.push({
    id: 'THRESHOLD',
    mark: extraApproval ? 'review' : 'pass',
    detail: extraApproval ? 'Combined recipient exposure requires an extra acknowledgment.' : 'Standard human approval is required.',
    evidence: [String(recipientExposure), p.approvalAt],
  });
  const expectedGenesis = i.network === 'mainnet' ? MAINNET_GENESIS : TESTNET_GENESIS;
  check(
    'CHAIN',
    o
      ? o.network === i.network &&
          o.chainId === expectedGenesis &&
          mist(o.epoch, true) &&
          mist(o.checkpoint) &&
          validTime(o.checkpointAt) &&
          now - o.checkpointAt <= 90_000 &&
          o.checkpointAt <= now + 15_000 &&
          validTime(o.observedAt) &&
          o.observedAt <= now &&
          now - o.observedAt <= 90_000
      : null,
    'Chain identity and checkpoint verified.',
    'A recent checkpoint from the pinned Sui network is required.',
    o ? [o.chainId, o.epoch, o.checkpoint] : [],
  );
  check(
    'BYTES',
    t?.decoded
      ? t.ok === true &&
          !!t.digest &&
          !t.issues.length &&
          t.sender === i.sender &&
          t.recipient === i.recipient &&
          t.amount === i.amount &&
          t.asset === i.asset &&
          t.expiration?.kind === 'Epoch' &&
          t.expiration.maxEpoch === o?.epoch &&
          t.commands.length === 2 &&
          t.commands[0]?.kind === 'SplitCoins' &&
          t.commands[1]?.kind === 'TransferObjects' &&
          t.gasOwner === i.sender &&
          t.gasPayments.length > 0 &&
          t.inputs[0]?.kind === 'Pure' &&
          t.inputs[1]?.kind === 'Pure' &&
          t.inputs[0].value === i.amount &&
          t.inputs[1].value === i.recipient &&
          t.inputs.length === 2 &&
          t.transfers.length === 1 &&
          t.transfers[0]?.recipient === i.recipient &&
          t.transfers[0]?.amount === i.amount
      : null,
    'The decoded bytes match the payment.',
    'Missing or different transaction contents.',
    t?.issues.map((e) => e.code) ?? [],
  );
  check(
    'PACKAGES',
    t?.decoded ? t.packages.every((a) => p.packages.includes(a)) && !t.moveCalls.length && !t.packages.length : null,
    'No contract calls or package changes.',
    'A direct transfer cannot interact with packages.',
    t?.packages ?? [],
  );
  check(
    'REPLAY',
    t?.digest ? !rows.some((r) => r.id !== ownId && r.digest === t.digest && (['settled', 'pending', 'failed'].includes(r.status) || (r.status === 'held' && r.expiresAt > now))) : null,
    'No previous execution for this digest.',
    'The digest is absent, already in use or already executed.',
    t?.digest ? [t.digest] : [],
  );
  check(
    'GAS',
    t && o && mist(t.gasBudget) && mist(t.gasPrice) && mist(o.referenceGasPrice)
      ? t.gasOwner === i.sender && t.gasPayments.length > 0 && t.gasPrice === o.referenceGasPrice && BigInt(t.gasBudget) <= BigInt(p.gasCap)
      : null,
    'The sender pays at the current reference price within the gas cap.',
    'Funding, reference price or fee cap could not be verified.',
    [t?.gasBudget ?? 'unknown', p.gasCap],
  );
  check(
    'BALANCE',
    o && mist(o.balance, true) && mist(t?.gasBudget) ? BigInt(o.balance) >= BigInt(i.amount) + BigInt(t.gasBudget) : null,
    'SUI covers principal and maximum gas.',
    'A verified balance covering the payment and full gas budget is required.',
    [o?.balance ?? 'unknown', i.amount, t?.gasBudget ?? 'unknown'],
  );
  if (ownId) {
    check(
      'RESERVATION',
      rows.some(
        (r) =>
          r.id === ownId &&
          r.amount === i.amount &&
          r.recipient === i.recipient &&
          r.reference === i.reference &&
          (r.status === 'pending' || (r.status === 'held' && r.expiresAt > now)) &&
          r.digest === t?.digest,
      ),
      'This exact hold is still active.',
      'The exact reservation is no longer available.',
    );
  }
  return finish();
}

export const eligible = (r: Ruling) => r.decision === 'ALLOW' || r.decision === 'REQUIRE_HUMAN_APPROVAL';
