import { formatAmount, MAX_U64, parseAmount } from './amounts.js';
import { detectMismatches, intentFingerprint, isValidSuiAddress, normalizeSuiAddress } from './canonical.js';
import type {
  AgentGrant,
  DecisionKind,
  PolicyContext,
  PolicyDecision,
  RuleId,
  RuleResult,
  VaultPolicy,
} from './types.js';

const SEVERITY_WEIGHT: Record<RuleResult['severity'], number> = {
  critical: 40,
  high: 22,
  medium: 10,
  info: 2,
};

/** Apply the highest-priority outcome even if several checks need attention. */
const DECISION_RANK: DecisionKind[] = [
  'BLOCKED',
  'INSUFFICIENT_INFORMATION',
  'SIMULATION_FAILED',
  'NEEDS_HUMAN_APPROVAL',
  'ALLOWED',
];

const DEFAULT_WINDOW_MS = 24 * 60 * 60 * 1000;

function result(
  id: RuleId,
  title: string,
  status: RuleResult['status'],
  detail: string,
  onFail: DecisionKind,
  severity: RuleResult['severity'],
  evidence?: Record<string, unknown>,
): RuleResult {
  return { id, title, status, detail, onFail, severity, ...(evidence ? { evidence } : {}) };
}

function findGrant(policy: VaultPolicy, agentId: string): AgentGrant | undefined {
  return policy.agents.find((g) => g.agentId === agentId);
}

function withinWindow(at: number, now: number, windowMs: number): boolean {
  return at <= now && now - at < windowMs;
}

function units(amount: bigint | string, asset: string): string {
  return `${formatAmount(String(amount), asset)} ${asset}`;
}

function isTransferAmount(value: string): boolean {
  const amount = parseAmount(value);
  return amount !== null && amount > 0n && amount <= MAX_U64;
}

export function evaluatePolicy(ctx: PolicyContext): PolicyDecision {
  const { proposal, policy, now } = ctx;
  const windowMs = ctx.windowMs ?? DEFAULT_WINDOW_MS;
  const spendHistory = ctx.spendHistory ?? [];
  const replayLog = ctx.replayLog ?? [];
  const results: RuleResult[] = [];
  const fingerprint = intentFingerprint(proposal);
  const transfers = proposal.intent.commands.filter((c) => c.kind === 'transfer');
  const moveCalls = proposal.intent.commands.filter((c) => c.kind === 'moveCall');

  // 1. Emergency pause outranks everything.
  results.push(
    policy.paused
      ? result(
          'EMERGENCY_PAUSE',
          'Emergency suspension',
          'fail',
          'The local policy is paused. All proposals are blocked.',
          'BLOCKED',
          'critical',
        )
      : result('EMERGENCY_PAUSE', 'Emergency suspension', 'pass', 'The local policy is active.', 'BLOCKED', 'critical'),
  );

  // 2. Agent grant: unknown, disabled, revoked, or expired all fail closed.
  const grant = findGrant(policy, proposal.agentId);
  if (!grant) {
    results.push(
      result('AGENT_STATUS', 'Agent authorisation', 'fail', `Agent ${proposal.agentId} holds no grant on this vault.`, 'BLOCKED', 'critical', {
        agentId: proposal.agentId,
      }),
    );
  } else if (grant.revoked) {
    results.push(
      result('AGENT_STATUS', 'Agent authorisation', 'fail', `Agent ${proposal.agentId} permissions were revoked.`, 'BLOCKED', 'critical', {
        agentId: proposal.agentId,
      }),
    );
  } else if (!grant.enabled) {
    results.push(
      result('AGENT_STATUS', 'Agent authorisation', 'fail', `Agent ${proposal.agentId} is disabled for this vault.`, 'BLOCKED', 'critical', {
        agentId: proposal.agentId,
      }),
    );
  } else if (grant.expiresAt !== undefined && grant.expiresAt <= now) {
    results.push(
      result(
        'AGENT_STATUS',
        'Agent authorisation',
        'fail',
        `Agent ${proposal.agentId} grant expired at ${new Date(grant.expiresAt).toISOString()}.`,
        'BLOCKED',
        'critical',
        { agentId: proposal.agentId },
      ),
    );
  } else if (proposal.vaultId !== policy.vaultId) {
    results.push(
      result(
        'AGENT_STATUS',
        'Agent authorisation',
        'fail',
        `Proposal targets vault ${proposal.vaultId} but policy governs ${policy.vaultId}.`,
        'BLOCKED',
        'critical',
      ),
    );
  } else {
    results.push(
      result('AGENT_STATUS', 'Agent authorisation', 'pass', `Agent ${proposal.agentId} is active and scoped to this vault.`, 'BLOCKED', 'critical'),
    );
  }

  // 3. Structural completeness: no silent fallbacks.
  const structuralProblems: string[] = [];
  const hasCommands = proposal.intent.commands.length > 0;
  const declared = proposal.declared;
  if (!proposal.nonce?.trim()) structuralProblems.push('Missing proposal nonce');
  if (!hasCommands) structuralProblems.push('No commands were built from the request');
  if (hasCommands && proposal.intent.action === 'transfer' && moveCalls.length > 0) {
    structuralProblems.push('A simple transfer cannot include a Move call');
  }
  if (hasCommands && proposal.intent.action !== 'custom' && !transfers.length) {
    structuralProblems.push('Missing transfer details');
  }
  if (transfers.length) {
    if (!declared?.action || !declared.asset) structuralProblems.push('Missing declared action or asset');
    if (!declared?.amount || !isTransferAmount(declared.amount)) structuralProblems.push('Invalid declared amount');
    if (!declared?.recipient || !isValidSuiAddress(declared.recipient)) structuralProblems.push('Invalid declared recipient');
  }
  for (const t of transfers) {
    if (!isTransferAmount(t.amount)) structuralProblems.push(`Invalid ${t.asset} amount`);
    if (!isValidSuiAddress(t.to)) structuralProblems.push(`Malformed recipient ${t.to}`);
    if (isValidSuiAddress(t.to) && normalizeSuiAddress(t.to) === normalizeSuiAddress(policy.owner)) {
      structuralProblems.push('The recipient is also the vault owner');
    }
  }
  for (const m of moveCalls) {
    if (!isValidSuiAddress(m.packageId)) structuralProblems.push(`Malformed package id ${m.packageId}`);
    if (!m.module?.trim() || !m.function?.trim()) structuralProblems.push('Missing Move module or function name');
  }
  results.push(
    structuralProblems.length === 0
      ? result(
          'INFO_COMPLETENESS',
          'Proposal completeness',
          'pass',
          'The proposal contains the fields needed for a policy review.',
          'INSUFFICIENT_INFORMATION',
          'medium',
        )
      : result(
          'INFO_COMPLETENESS',
          'Proposal completeness',
          'fail',
          `${[...new Set(structuralProblems)].join('. ')}.`,
          'INSUFFICIENT_INFORMATION',
          'medium',
          { problems: structuralProblems },
        ),
  );

  // 4. Compare what was shown against the complete set of proposed commands.
  const mismatches = detectMismatches(proposal);
  results.push(
    structuralProblems.length > 0 && !mismatches.length
      ? result(
          'DATA_INTEGRITY',
          'Declared intent integrity',
          'skip',
          'Complete the request before comparing the declared and proposed details.',
          'BLOCKED',
          'critical',
        )
      : mismatches.length === 0
        ? result('DATA_INTEGRITY', 'Declared intent integrity', 'pass', 'The proposed details match what was shown.', 'BLOCKED', 'critical')
        : result(
            'DATA_INTEGRITY',
            'Declared intent integrity',
            'fail',
            mismatches
              .map((m) => {
                const show = (value: string) =>
                  m.field === 'amount' && declared.asset && parseAmount(value) !== null ? units(value, declared.asset) : value;
                return `The displayed ${m.field} was ${show(m.declared)}, but the proposal specifies ${show(m.actual)}.`;
              })
              .join(' '),
            'BLOCKED',
            'critical',
            { mismatches },
          ),
  );

  // 5. Asset allowlist.
  const disallowedAssets = transfers.filter((t) => !policy.allowedAssets.includes(t.asset)).map((t) => t.asset);
  results.push(
    disallowedAssets.length === 0
      ? result('ASSET_ALLOWLIST', 'Asset allowlist', 'pass', 'All moved assets are approved.', 'BLOCKED', 'high')
      : result(
          'ASSET_ALLOWLIST',
          'Asset allowlist',
          'fail',
          `Vault does not approve asset(s): ${[...new Set(disallowedAssets)].join(', ')}. Approved: ${policy.allowedAssets.join(', ') || '(none)'}.`,
          'BLOCKED',
          'high',
          { disallowedAssets: [...new Set(disallowedAssets)] },
        ),
  );

  // 6. Recipient allowlist.
  const allowedRecipients = policy.allowedRecipients.map(normalizeSuiAddress);
  const badRecipients = transfers.filter((t) => !isValidSuiAddress(t.to) || !allowedRecipients.includes(normalizeSuiAddress(t.to))).map((t) => t.to);
  results.push(
    badRecipients.length === 0
      ? result(
          'RECIPIENT_ALLOWLIST',
          'Recipient allowlist',
          'pass',
          transfers.length === 0 ? 'No transfer recipients to check.' : 'All recipients are approved addresses.',
          'BLOCKED',
          'critical',
        )
      : result(
          'RECIPIENT_ALLOWLIST',
          'Recipient allowlist',
          'fail',
          `Unapproved recipient(s): ${[...new Set(badRecipients.map((r) => (isValidSuiAddress(r) ? normalizeSuiAddress(r) : r)))].join(', ')}.`,
          'BLOCKED',
          'critical',
          { badRecipients: [...new Set(badRecipients)] },
        ),
  );

  // 7. Per-transaction limits, aggregated per asset.
  const perTxTotals = new Map<string, bigint>();
  for (const t of transfers) {
    const amount = parseAmount(t.amount);
    if (amount !== null) perTxTotals.set(t.asset, (perTxTotals.get(t.asset) ?? 0n) + amount);
  }
  const perTxBreaches: string[] = [];
  for (const [asset, total] of perTxTotals) {
    const limit = parseAmount(policy.maxPerTx[asset] ?? '');
    if (limit === null) perTxBreaches.push(`${asset} has no valid transfer limit.`);
    else if (total > limit) perTxBreaches.push(`${units(total, asset)} exceeds the per-transfer limit of ${units(limit, asset)}.`);
  }
  results.push(
    perTxBreaches.length === 0
      ? result('PER_TX_LIMIT', 'Per-transaction limit', 'pass', 'Every asset total is within its per-transaction ceiling.', 'BLOCKED', 'high')
      : result('PER_TX_LIMIT', 'Per-transaction limit', 'fail', perTxBreaches.join(' '), 'BLOCKED', 'high'),
  );

  // 8. Rolling daily limits.
  const dailyBreaches: string[] = [];
  for (const [asset, total] of perTxTotals) {
    const limit = parseAmount(policy.dailyMax[asset] ?? '');
    if (limit === null) {
      dailyBreaches.push(`${asset} has no valid daily limit.`);
      continue;
    }
    let spent = 0n;
    let valid = true;
    for (const record of spendHistory) {
      if (record.asset !== asset || !withinWindow(record.at, now, windowMs)) continue;
      const amount = parseAmount(record.amount);
      if (amount === null) {
        valid = false;
        break;
      }
      spent += amount;
    }
    if (!valid) {
      dailyBreaches.push(`A ${asset} history entry has an invalid amount. The remaining allowance is unknown.`);
    } else if (spent + total > limit) {
      dailyBreaches.push(
        `${units(spent, asset)} in the window plus this ${units(total, asset)} request would total ${units(spent + total, asset)}, above the ${units(limit, asset)} limit.`,
      );
    }
  }
  results.push(
    dailyBreaches.length === 0
      ? result('DAILY_LIMIT', 'Rolling daily limit', 'pass', 'Projected spending stays within the rolling limit.', 'BLOCKED', 'high')
      : result('DAILY_LIMIT', 'Rolling daily limit', 'fail', dailyBreaches.join(' '), 'BLOCKED', 'high'),
  );

  // 9. Package allowlist for programmable calls.
  const allowedPackages = policy.allowedPackages.map(normalizeSuiAddress);
  const badPackages = moveCalls
    .map((m) => (isValidSuiAddress(m.packageId) ? normalizeSuiAddress(m.packageId) : m.packageId))
    .filter((p) => !allowedPackages.includes(p));
  results.push(
    badPackages.length === 0
      ? result(
          'PACKAGE_ALLOWLIST',
          'Package allowlist',
          'pass',
          moveCalls.length === 0 ? 'No programmable calls to check.' : 'All invoked packages are allowlisted.',
          'BLOCKED',
          'critical',
        )
      : result(
          'PACKAGE_ALLOWLIST',
          'Package allowlist',
          'fail',
          `Unapproved package(s) invoked: ${[...new Set(badPackages)].join(', ')}.`,
          'BLOCKED',
          'critical',
          { badPackages: [...new Set(badPackages)] },
        ),
  );

  // 10. Agent-level narrowing inside the vault policy.
  const scopeProblems: string[] = [];
  if (grant) {
    if (grant.allowedAssets) {
      for (const asset of perTxTotals.keys()) {
        if (!grant.allowedAssets.includes(asset)) scopeProblems.push(`agent may not move ${asset}`);
      }
    }
    if (grant.allowedRecipients) {
      const narrow = grant.allowedRecipients.map(normalizeSuiAddress);
      for (const t of transfers) {
        if (!isValidSuiAddress(t.to) || !narrow.includes(normalizeSuiAddress(t.to))) {
          scopeProblems.push(`agent may not pay ${t.to}`);
        }
      }
    }
    if (grant.maxPerTx) {
      for (const [asset, total] of perTxTotals) {
        const limit = grant.maxPerTx[asset];
        if (limit !== undefined && total > (parseAmount(limit) ?? 0n)) {
          scopeProblems.push(`${units(total, asset)} exceeds the agent limit of ${units(limit, asset)}`);
        }
      }
    }
  }
  results.push(
    scopeProblems.length === 0
      ? result('AGENT_SCOPE', 'Agent scope', 'pass', "Proposal stays inside this agent's narrowed permissions.", 'BLOCKED', 'high')
      : result('AGENT_SCOPE', 'Agent scope', 'fail', `Outside agent scope: ${[...new Set(scopeProblems)].join('; ')}.`, 'BLOCKED', 'high'),
  );

  // 11. Replay and duplicate execution.
  const replayHits: string[] = [];
  const nonceSeen = replayLog.some((r) => r.nonce === proposal.nonce && withinWindow(r.at, now, windowMs));
  if (nonceSeen) replayHits.push(`nonce ${proposal.nonce} was already used`);
  const fingerprintHits = replayLog.filter(
    (r) => r.fingerprint === fingerprint && r.proposalId !== proposal.id && withinWindow(r.at, now, windowMs),
  );
  if (fingerprintHits.length > 0) {
    replayHits.push(`identical intent already submitted by proposal ${fingerprintHits[0]!.proposalId}`);
  }
  results.push(
    replayHits.length === 0
      ? result('REPLAY_PROTECTION', 'Replay protection', 'pass', 'Nonce is fresh and no duplicate intent is in the window.', 'BLOCKED', 'high')
      : result('REPLAY_PROTECTION', 'Replay protection', 'fail', `Replay detected: ${replayHits.join('; ')}.`, 'BLOCKED', 'high', { replayHits }),
  );

  // 12. Simulation.
  const sim = proposal.simulation;
  if (structuralProblems.length > 0) {
    results.push(result('SIMULATION', 'Transaction simulation', 'skip', 'Complete the request before checking the dry run.', 'SIMULATION_FAILED', 'high'));
  } else if (!sim) {
    results.push(
      policy.requireSimulation
        ? result(
            'SIMULATION',
            'Transaction simulation',
            'fail',
            'Policy requires a simulation, but none is attached to this proposal.',
            'SIMULATION_FAILED',
            'high',
          )
        : result('SIMULATION', 'Transaction simulation', 'warn', 'No simulation attached; policy does not require one.', 'SIMULATION_FAILED', 'medium'),
    );
  } else if (sim.status === 'success') {
    results.push(result('SIMULATION', 'Transaction simulation', 'pass', 'The attached dry run reports success.', 'SIMULATION_FAILED', 'high'));
  } else if (sim.status === 'failed') {
    results.push(
      result(
        'SIMULATION',
        'Transaction simulation',
        'fail',
        `Dry run failed: ${sim.messages.join('; ') || 'no message returned by the node'}.`,
        'SIMULATION_FAILED',
        'high',
        { messages: sim.messages },
      ),
    );
  } else if (sim.status === 'unsupported') {
    results.push(
      result(
        'SIMULATION',
        'Transaction simulation',
        policy.requireSimulation ? 'fail' : 'warn',
        `Simulation unavailable: ${sim.messages.join('; ') || 'node does not support dry run for this transaction'}.`,
        'SIMULATION_FAILED',
        'medium',
      ),
    );
  } else {
    results.push(result('SIMULATION', 'Transaction simulation', 'fail', 'The dry run returned an unknown status.', 'SIMULATION_FAILED', 'high'));
  }

  // 13. Human approval threshold.
  const approvalBreaches: string[] = [];
  for (const [asset, total] of perTxTotals) {
    const threshold = policy.humanApprovalAbove[asset];
    if (threshold !== undefined && total >= (parseAmount(threshold) ?? 0n)) {
      approvalBreaches.push(`${units(total, asset)} meets or exceeds the ${units(threshold, asset)} approval threshold.`);
    }
  }
  results.push(
    approvalBreaches.length === 0
      ? result(
          'HUMAN_APPROVAL',
          'Human approval',
          'pass',
          'No extra approval is required by this policy. Only the wallet owner can sign.',
          'NEEDS_HUMAN_APPROVAL',
          'info',
        )
      : result('HUMAN_APPROVAL', 'Human approval', 'warn', approvalBreaches.join(' '), 'NEEDS_HUMAN_APPROVAL', 'info'),
  );

  // Keep all thirteen checks visible without claiming success for absent commands.
  if (!hasCommands) {
    for (const check of results) {
      if (check.id === 'EMERGENCY_PAUSE' || check.id === 'AGENT_STATUS' || check.id === 'INFO_COMPLETENESS') continue;
      check.status = 'skip';
      check.detail = 'Complete the request first. There are no commands to check.';
      delete check.evidence;
    }
  }

  const failures = results.filter((r) => r.status === 'fail');
  const warnings = results.filter((r) => r.status === 'warn');
  const escalation: RuleResult[] = [...failures, ...warnings.filter((w) => w.id === 'HUMAN_APPROVAL')];

  let decision: DecisionKind = 'ALLOWED';
  if (escalation.length > 0) {
    const ranked = escalation.map((r) => r.onFail).sort((a, b) => DECISION_RANK.indexOf(a) - DECISION_RANK.indexOf(b));
    decision = ranked[0] ?? 'ALLOWED';
  }

  const riskScore = Math.min(100, escalation.reduce((acc, r) => acc + SEVERITY_WEIGHT[r.severity], 0));
  const sortedFailures = [...escalation].sort(
    (a, b) => DECISION_RANK.indexOf(a.onFail) - DECISION_RANK.indexOf(b.onFail) || SEVERITY_WEIGHT[b.severity] - SEVERITY_WEIGHT[a.severity],
  );

  return {
    decision,
    ruleResults: results,
    failures: sortedFailures,
    failedRuleIds: sortedFailures.map((r) => r.id),
    passedRuleIds: results.filter((r) => r.status === 'pass').map((r) => r.id),
    fingerprint,
    riskScore,
    requiresHumanApproval: decision === 'NEEDS_HUMAN_APPROVAL',
    evaluatedAt: now,
    ignoredClaims: proposal.advisoryClaims ?? [],
  };
}

/** Policy eligibility only. Wallet review and a matching live dry run are separate steps. */
export function isExecutable(decision: PolicyDecision): boolean {
  return decision.decision === 'ALLOWED' || decision.decision === 'NEEDS_HUMAN_APPROVAL';
}
