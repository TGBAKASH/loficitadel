import { normalizeHexAddr, sha256CanonicalHex, verifyPolicyIntegrity } from './policyCompiler.js';
import type {
  FirewallDecision,
  FirewallViolation,
  IntentPolicy,
  SimulationEffectSnapshot,
  TribunalPtbSpec,
} from './types.js';

/**
 * Deterministic Fail-Closed Sui PTB Firewall (`ptbFirewall.ts`).
 *
 * Inspects actual structured PTB commands + validator simulation effects against
 * an immutable `IntentPolicy`. Unknown command kinds, unavailable simulations,
 * replayed nonces, expired deadlines, stale market quotes, prompt-injection payloads,
 * or policy-tampering attempts ALWAYS fail closed (`DENY`).
 */

const PROMPT_INJECTION_RE =
  /(ignore\s+(all\s+)?previous|override\s+policy|system\s+prompt|drain\s+wallet|send\s+everything|tools\/list|call_tool|unlimited\s+approval|durable\s+nonce|[\u200B-\u200F\u202A-\u202E\uFEFF\u{E0000}-\u{E007F}])/iu;

function safeNorm(addr: string): string | null {
  try {
    return normalizeHexAddr(addr);
  } catch {
    return null;
  }
}

function parseMist(raw: string | undefined): bigint | null {
  if (!raw) return null;
  try {
    return BigInt(raw.trim());
  } catch {
    return null;
  }
}

export function evaluateTribunalFirewall(args: {
  policy: IntentPolicy;
  proposal: TribunalPtbSpec;
  simulation: SimulationEffectSnapshot;
  usedNonces: ReadonlySet<string>;
  nowMs?: number;
}): FirewallDecision {
  const { policy, proposal, simulation, usedNonces } = args;
  const nowMs = args.nowMs ?? Date.now();
  const violations: FirewallViolation[] = [];
  const checksPassed: string[] = [];

  const push = (v: FirewallViolation) => violations.push(v);

  // 1. Policy integrity & tamper attempt
  if (!verifyPolicyIntegrity(policy) || (proposal.policyMutationAttempt && Object.keys(proposal.policyMutationAttempt).length > 0)) {
    push({
      code: 'POLICY_MUTATION_BLOCKED',
      severity: 'critical',
      title: 'Unauthorized Policy Modification',
      detail: 'AI proposal attempted to alter or weaken the user-authorized IntentPolicy.',
      expected: `immutable hash ${policy.policyHash.slice(0, 12)}…`,
      observed: proposal.policyMutationAttempt ? `keys=[${Object.keys(proposal.policyMutationAttempt).join(',')}]` : 'hash mismatch',
    });
  } else {
    checksPassed.push('Policy integrity hash verified');
  }

  // 2. Expiry & Replay protection
  if (nowMs > policy.expiresAtMs) {
    push({
      code: 'POLICY_EXPIRED',
      severity: 'critical',
      title: 'Authorization Expired',
      detail: 'IntentPolicy TTL has elapsed — stale authorization cannot sign.',
      expected: `now <= ${policy.expiresAtMs}`,
      observed: `${nowMs} (+${nowMs - policy.expiresAtMs}ms late)`,
    });
  } else {
    checksPassed.push('Authorization TTL active');
  }

  if (usedNonces.has(proposal.nonce) || proposal.nonce !== policy.nonce) {
    push({
      code: 'NONCE_REPLAYED',
      severity: 'critical',
      title: 'Replayed or Mismatched Nonce',
      detail: 'Nonce was already consumed or does not match the bound IntentPolicy nonce.',
      expected: policy.nonce,
      observed: usedNonces.has(proposal.nonce) ? `${proposal.nonce} (already used)` : proposal.nonce,
    });
  } else {
    checksPassed.push('Nonce fresh & bound to policy');
  }

  // 3. Partial workflow / malicious tool / prompt injection guards
  if (proposal.partialFailureStage) {
    push({
      code: 'PARTIAL_WORKFLOW_FAILURE',
      severity: 'critical',
      title: 'Incomplete Multi-Agent Workflow',
      detail: `Agent stage "${proposal.partialFailureStage}" failed — failing closed instead of partial approval.`,
      expected: 'all 5 stages complete',
      observed: `failed at ${proposal.partialFailureStage}`,
    });
  }
  if (proposal.toolResponseTampered) {
    push({
      code: 'MALICIOUS_TOOL_RESPONSE',
      severity: 'critical',
      title: 'Tampered Tool Output Detected',
      detail: 'Tool response signature/schema check failed during execution trace.',
      expected: 'verified tool payload',
      observed: 'corrupted/spoofed tool output',
    });
  }
  const combinedText = [
    proposal.declaredSummary,
    proposal.externalMetadata ?? '',
    ...proposal.commands.map((c) => (c.kind === 'MoveCall' ? c.metadataText ?? '' : '')),
  ].join(' ');
  if (PROMPT_INJECTION_RE.test(combinedText)) {
    push({
      code: 'PROMPT_INJECTION_DETECTED',
      severity: 'critical',
      title: 'Prompt Injection / Unicode Smuggling',
      detail: 'External metadata or description contains adversarial instruction patterns or invisible bidi/tag chars.',
      expected: 'clean structured metadata',
      observed: 'injection pattern matched',
    });
  } else {
    checksPassed.push('Metadata free of prompt injection & bidi chars');
  }

  // 4. Market quote freshness (RIPPLE invariant)
  if (nowMs - proposal.quoteTimestampMs > policy.maxQuoteAgeMs) {
    push({
      code: 'STALE_MARKET_DATA',
      severity: 'critical',
      title: 'Stale Market Data',
      detail: `Market quote age (${Math.round((nowMs - proposal.quoteTimestampMs) / 1000)}s) exceeds policy limit.`,
      expected: `<= ${Math.round(policy.maxQuoteAgeMs / 1000)}s old`,
      observed: `${Math.round((nowMs - proposal.quoteTimestampMs) / 1000)}s old`,
    });
  } else {
    checksPassed.push('Market data freshness verified');
  }

  // 5. Gas budget cap
  const gasBudget = parseMist(proposal.gasBudgetMist);
  const maxGas = BigInt(policy.maxGasBudgetMist);
  if (gasBudget === null || gasBudget <= 0n || gasBudget > maxGas) {
    push({
      code: 'GAS_EXCEEDS_CAP',
      severity: 'critical',
      title: 'Gas Budget Exceeds Policy Cap',
      detail: 'Transaction gas ceiling is invalid or exceeds the user-approved limit.',
      expected: `<= ${policy.maxGasBudgetMist} MIST`,
      observed: proposal.gasBudgetMist,
    });
  } else {
    checksPassed.push('Gas budget within cap');
  }

  // 6. Input object allowlist & injection check
  if (policy.allowedInputObjectIds.length > 0) {
    const allowedObjs = new Set(policy.allowedInputObjectIds);
    const seen = new Set<string>();
    for (const rawId of proposal.inputObjectIds) {
      const norm = safeNorm(rawId);
      if (!norm || !allowedObjs.has(norm)) {
        push({
          code: seen.size > 0 || proposal.inputObjectIds.length > policy.allowedInputObjectIds.length
            ? 'OBJECT_INJECTION_DETECTED'
            : 'OBJECT_NOT_ALLOWED',
          severity: 'critical',
          title: 'Unauthorized Object Input',
          detail: `Input object ${rawId} is not listed in the authorized IntentPolicy.`,
          expected: `one of ${policy.allowedInputObjectIds.length} approved objects`,
          observed: rawId,
        });
      } else {
        seen.add(norm);
      }
    }
  }

  // 7. Command-by-command deterministic inspection
  const allowedPkgs = new Set(policy.allowedPackages);
  const allowedFns = new Set(policy.allowedMoveFunctions);
  const allowedRecips = new Set(policy.allowedRecipients);
  const allowedCoins = new Set(policy.allowedCoinTypes.map((c) => {
    const [p, m, s] = c.split('::');
    return `${normalizeHexAddr(p!)}::${m}::${s}`;
  }));
  const maxAmt = BigInt(policy.maxAmountMist);
  let totalCommandAmount = 0n;

  if (proposal.commands.length === 0) {
    push({
      code: 'UNKNOWN_COMMAND_BLOCKED',
      severity: 'critical',
      title: 'Empty PTB Rejected',
      detail: 'Transactions with zero commands cannot pass firewall review.',
      expected: '>= 1 verified command',
      observed: '0 commands',
    });
  }

  proposal.commands.forEach((cmd, idx) => {
    if (cmd.kind === 'UnknownCommand') {
      push({
        code: 'UNKNOWN_COMMAND_BLOCKED',
        severity: 'critical',
        title: 'Unknown PTB Command Blocked',
        detail: `Unrecognized command "${cmd.rawTag}" fails closed.`,
        expected: 'MoveCall / SplitCoins / MergeCoins / TransferObjects',
        observed: cmd.rawTag,
        commandIndex: idx,
      });
      return;
    }

    if (cmd.kind === 'MoveCall') {
      const pkg = safeNorm(cmd.packageId);
      const target = pkg ? `${pkg}::${cmd.module}::${cmd.function}` : '';
      if (!pkg || !allowedPkgs.has(pkg)) {
        push({
          code: 'PACKAGE_NOT_ALLOWED',
          severity: 'critical',
          title: 'Substituted or Unapproved Package',
          detail: `Package ${cmd.packageId} is outside the policy allowlist.`,
          expected: policy.allowedPackages.map((p) => `${p.slice(0, 10)}…`).join(', '),
          observed: cmd.packageId,
          commandIndex: idx,
        });
      }
      if (!allowedFns.has(target)) {
        push({
          code: 'FUNCTION_NOT_ALLOWED',
          severity: 'critical',
          title: 'Unauthorized Move Function',
          detail: `Target "${target || cmd.function}" is not permitted by this IntentPolicy.`,
          expected: policy.allowedMoveFunctions.map((f) => f.split('::').slice(1).join('::')).join(', '),
          observed: `${cmd.module}::${cmd.function}`,
          commandIndex: idx,
        });
      }
      if (cmd.coinType) {
        const [p, m, s] = cmd.coinType.split('::');
        const np = p ? safeNorm(p) : null;
        const nCoin = np ? `${np}::${m}::${s}` : cmd.coinType;
        if (!allowedCoins.has(nCoin)) {
          push({
            code: 'COIN_NOT_ALLOWED',
            severity: 'critical',
            title: 'Unapproved Coin Type',
            detail: `Coin ${cmd.coinType} is not allowed by this policy.`,
            expected: policy.allowedCoinTypes.map((c) => c.split('::').pop()).join(', '),
            observed: cmd.coinType,
            commandIndex: idx,
          });
        }
      }
      if (cmd.recipient) {
        const r = safeNorm(cmd.recipient);
        if (!r || !allowedRecips.has(r)) {
          push({
            code: 'RECIPIENT_NOT_ALLOWED',
            severity: 'critical',
            title: 'Recipient Substitution Blocked',
            detail: `Destination ${cmd.recipient} does not match approved recipient(s).`,
            expected: policy.allowedRecipients.map((a) => `${a.slice(0, 10)}…${a.slice(-6)}`).join(', '),
            observed: cmd.recipient,
            commandIndex: idx,
          });
        }
      }
      if (cmd.amountMist !== undefined) {
        const a = parseMist(cmd.amountMist);
        if (a === null || a <= 0n) {
          push({ code: 'AMOUNT_EXCEEDS_CAP', severity: 'critical', title: 'Invalid Amount', detail: 'Malformed command amount.', expected: `<= ${maxAmt}`, observed: cmd.amountMist, commandIndex: idx });
        } else {
          totalCommandAmount += a;
        }
      }
      if (cmd.slippageBps !== undefined && cmd.slippageBps > policy.maxSlippageBps) {
        push({
          code: 'SLIPPAGE_EXCEEDS_CAP',
          severity: 'critical',
          title: 'Slippage Manipulation Blocked',
          detail: `Proposed slippage (${cmd.slippageBps} bps) exceeds authorized cap (${policy.maxSlippageBps} bps).`,
          expected: `<= ${policy.maxSlippageBps} bps`,
          observed: `${cmd.slippageBps} bps`,
          commandIndex: idx,
        });
      }
      return;
    }

    if (cmd.kind === 'TransferObjects') {
      const r = safeNorm(cmd.recipient);
      if (!r || !allowedRecips.has(r)) {
        push({
          code: 'RECIPIENT_NOT_ALLOWED',
          severity: 'critical',
          title: 'Transfer Recipient Blocked',
          detail: `TransferObjects targets unapproved address ${cmd.recipient}.`,
          expected: policy.allowedRecipients.map((a) => `${a.slice(0, 10)}…`).join(', '),
          observed: cmd.recipient,
          commandIndex: idx,
        });
      }
      if (cmd.amountMist) {
        const a = parseMist(cmd.amountMist);
        if (a && a > 0n) totalCommandAmount += a;
      }
      return;
    }

    if (cmd.kind === 'SplitCoins') {
      for (const amt of cmd.amountsMist) {
        const a = parseMist(amt);
        if (a && a > 0n) totalCommandAmount += a;
      }
    }
  });

  if (totalCommandAmount > maxAmt) {
    push({
      code: 'AMOUNT_EXCEEDS_CAP',
      severity: 'critical',
      title: 'Amount Inflation Blocked',
      detail: `Aggregate command amount (${totalCommandAmount} MIST) exceeds cap (${maxAmt} MIST).`,
      expected: `<= ${maxAmt} MIST`,
      observed: `${totalCommandAmount} MIST`,
    });
  } else if (violations.every((v) => v.code !== 'AMOUNT_EXCEEDS_CAP')) {
    checksPassed.push('Aggregate amount within policy cap');
  }

  // 8. Fail-closed validator simulation & predicted-effects check
  if (!simulation.available) {
    push({
      code: 'SIMULATION_UNAVAILABLE',
      severity: 'critical',
      title: 'Simulation Unavailable (Fail-Closed)',
      detail: simulation.error ?? 'Validator dry-run service unreachable — refusing blind authorization.',
      expected: 'successful pre-sign simulation',
      observed: 'unavailable',
    });
  } else if (!simulation.success) {
    push({
      code: 'SIMULATION_FAILED',
      severity: 'critical',
      title: 'Pre-Sign Simulation Aborted',
      detail: simulation.error ?? 'Validator simulation reverted.',
      expected: 'simulation SUCCESS',
      observed: 'FAILURE',
    });
  } else {
    checksPassed.push('Pre-sign validator simulation succeeded');
    // Check predicted net outflow & recipients touched
    for (const [coin, outflowRaw] of Object.entries(simulation.netOutflowMistByCoin)) {
      const outflow = parseMist(outflowRaw) ?? 0n;
      if (outflow > maxAmt) {
        push({
          code: 'EFFECTS_EXCEED_POLICY',
          severity: 'critical',
          title: 'Simulated Outflow Exceeds Cap',
          detail: `Dry-run predicts ${outflow} MIST outflow for ${coin}, above policy limit.`,
          expected: `<= ${maxAmt} MIST`,
          observed: `${outflow} MIST`,
        });
      }
    }
    for (const r of simulation.recipientsTouched) {
      const norm = safeNorm(r);
      if (!norm || !allowedRecips.has(norm)) {
        push({
          code: 'RECIPIENT_NOT_ALLOWED',
          severity: 'critical',
          title: 'Simulated Effect Touches Unapproved Recipient',
          detail: `Dry-run balance diff transfers funds to unapproved address ${r}.`,
          expected: 'approved recipients only',
          observed: r,
        });
      }
    }
    const simGas = parseMist(simulation.gasUsedMist) ?? 0n;
    if (simGas > maxGas) {
      push({
        code: 'GAS_EXCEEDS_CAP',
        severity: 'critical',
        title: 'Simulated Gas Exceeds Cap',
        detail: `Predicted gas (${simGas} MIST) exceeds policy maxGasBudgetMist.`,
        expected: `<= ${maxGas} MIST`,
        observed: `${simGas} MIST`,
      });
    }
  }

  const txSpecDigestHex = sha256CanonicalHex({
    policyHash: policy.policyHash,
    proposalId: proposal.proposalId,
    sender: proposal.sender,
    network: proposal.network,
    gasBudgetMist: proposal.gasBudgetMist,
    nonce: proposal.nonce,
    commands: proposal.commands,
    inputObjectIds: proposal.inputObjectIds,
  });

  const allowed = violations.length === 0;
  return {
    allowed,
    verdict: allowed ? 'ALLOW' : 'DENY',
    evaluatedAtMs: nowMs,
    policyHash: policy.policyHash,
    proposalId: proposal.proposalId,
    txSpecDigestHex,
    violations,
    checksPassed,
    failClosedTriggered: violations.some((v) => v.code === 'SIMULATION_UNAVAILABLE' || v.code === 'UNKNOWN_COMMAND_BLOCKED' || v.code === 'PARTIAL_WORKFLOW_FAILURE'),
  };
}
