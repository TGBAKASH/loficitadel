import { decodePtb, normalizeStructTag, verifyIntent } from '@lofi-citadel/ptb-checker';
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
 * NOTE: `evaluateTribunalFirewall` evaluates an abstract `TribunalPtbSpec` object
 * (commands + policy + validator simulation effects). When raw unsigned BCS bytes
 * are available, ALWAYS pass `rawTxBytes` (or call `evaluateRawPtbWithFirewall`) so
 * `@lofi-citadel/ptb-checker` enforces canonical BCS framing, `0xac` reservation
 * rejection, and generic-aware struct-tag parsing directly against wire bytes.
 */

function normalizeCoinOrTypeTag(raw: string): string {
  const norm = normalizeStructTag(raw, { lowercaseIdentifiers: false });
  if (norm) return norm;
  // Fallback for already-normalized malformed inputs — never silently accept.
  return raw.trim();
}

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
  const clean = raw.trim();
  if (!/^-?\d+$/.test(clean)) return null;
  try {
    return BigInt(clean);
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
  /** Optional raw unsigned TransactionData::V1 BCS bytes for canonical wire verification. */
  rawTxBytes?: Uint8Array;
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

  // 1b. Network & sender must match the bound IntentPolicy
  if (proposal.network !== policy.network) {
    push({
      code: 'PACKAGE_NOT_ALLOWED',
      severity: 'critical',
      title: 'Network Mismatch',
      detail: `Proposal targets ${proposal.network}, but policy is bound to ${policy.network}.`,
      expected: policy.network,
      observed: proposal.network,
    });
  }
  const propSender = safeNorm(proposal.sender);
  const policySender = safeNorm(policy.userAddress);
  if (!propSender || !policySender || propSender !== policySender) {
    push({
      code: 'RECIPIENT_NOT_ALLOWED',
      severity: 'critical',
      title: 'Sender Address Mismatch',
      detail: 'Proposal sender does not match the policy owner wallet.',
      expected: policy.userAddress,
      observed: proposal.sender,
    });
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

  // 4. Market quote freshness (RIPPLE invariant — also block future-dated timestamps!)
  if (
    !Number.isFinite(proposal.quoteTimestampMs) ||
    proposal.quoteTimestampMs > nowMs + 5_000 ||
    nowMs - proposal.quoteTimestampMs > policy.maxQuoteAgeMs
  ) {
    push({
      code: 'STALE_MARKET_DATA',
      severity: 'critical',
      title: 'Stale or Future-Dated Market Data',
      detail: `Market quote timestamp (${proposal.quoteTimestampMs}) is invalid, future-dated, or older than policy limit.`,
      expected: `within last ${Math.round(policy.maxQuoteAgeMs / 1000)}s`,
      observed: `${Math.round((nowMs - proposal.quoteTimestampMs) / 1000)}s delta`,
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
  const normAllowedPkgs = policy.allowedPackages.map((p) => safeNorm(p)).filter((p): p is string => Boolean(p));
  const normAllowedFns = policy.allowedMoveFunctions
    .map((f) => {
      const parts = f.trim().split('::');
      if (parts.length !== 3) return null;
      const pkg = safeNorm(parts[0]!);
      return pkg ? `${pkg}::${parts[1]!.trim()}::${parts[2]!.trim()}` : null;
    })
    .filter((f): f is string => Boolean(f));
  const normAllowedRecips = policy.allowedRecipients.map((r) => safeNorm(r)).filter((r): r is string => Boolean(r));
  const normAllowedInputObjs = policy.allowedInputObjectIds.map((id) => safeNorm(id)).filter((id): id is string => Boolean(id));
  const normProposalInputObjs = proposal.inputObjectIds.map((id) => safeNorm(id)).filter((id): id is string => Boolean(id));

  if (normAllowedInputObjs.length > 0) {
    const allowedObjs = new Set(normAllowedInputObjs);
    const seen = new Set<string>();
    for (const rawId of proposal.inputObjectIds) {
      const norm = safeNorm(rawId);
      if (!norm || !allowedObjs.has(norm)) {
        push({
          code: seen.size > 0 || proposal.inputObjectIds.length > normAllowedInputObjs.length
            ? 'OBJECT_INJECTION_DETECTED'
            : 'OBJECT_NOT_ALLOWED',
          severity: 'critical',
          title: 'Unauthorized Object Input',
          detail: `Input object ${rawId} is not listed in the authorized IntentPolicy.`,
          expected: `one of ${normAllowedInputObjs.length} approved objects`,
          observed: rawId,
        });
      } else {
        seen.add(norm);
      }
    }
  }

  // 7. Command-by-command deterministic inspection
  const allowedPkgs = new Set(normAllowedPkgs);
  const allowedFns = new Set(normAllowedFns);
  const allowedRecips = new Set(normAllowedRecips);
  const allowedCoins = new Set(policy.allowedCoinTypes.map((c) => normalizeCoinOrTypeTag(c)));
  const maxAmt = BigInt(policy.maxAmountMist);
  let totalCommandAmount = 0n;
  let verifiedWireDigest: string | undefined;

  // 6b. Canonical raw-BCS wire verification whenever raw bytes are supplied.
  if (args.rawTxBytes) {
    const decoded = decodePtb(args.rawTxBytes);
    if (!decoded.decoded) {
      push({
        code: 'UNKNOWN_COMMAND_BLOCKED',
        severity: 'critical',
        title: 'Non-Canonical Raw BCS Rejected',
        detail: decoded.issues.map((i) => i.message).join(' ') || 'Raw bytes failed canonical TransactionData::V1 checks.',
        expected: 'canonical TransactionData::V1 BCS',
        observed: `${args.rawTxBytes.byteLength} invalid bytes`,
      });
    } else {
      verifiedWireDigest = decoded.digest ?? undefined;
      const proposalHasTransfer = proposal.commands.some((c) => c.kind === 'TransferObjects');
      const proposalHasCoinOp = proposal.commands.some((c) => c.kind === 'SplitCoins' || c.kind === 'MergeCoins');
      const verified = verifyIntent(decoded, {
        kind: 'allowlistedMoveCalls',
        network: policy.network,
        sender: policy.userAddress,
        allowedPackages: normAllowedPkgs,
        allowedMoveFunctions: normAllowedFns,
        allowedTypeArgs: policy.allowedCoinTypes,
        maxGasBudgetMist: BigInt(policy.maxGasBudgetMist),
        allowTransfers: proposalHasTransfer,
        allowCoinOps: proposalHasCoinOp,
      });
      if (!verified.ok) {
        for (const issue of verified.issues) {
          push({
            code: issue.code === 'PACKAGE_NOT_ALLOWED'
              ? 'PACKAGE_NOT_ALLOWED'
              : issue.code === 'FUNCTION_NOT_ALLOWED'
                ? 'FUNCTION_NOT_ALLOWED'
                : issue.code === 'TYPE_ARG_NOT_ALLOWED'
                  ? 'COIN_NOT_ALLOWED'
                  : issue.code === 'GAS_EXCEEDS_CAP'
                    ? 'GAS_EXCEEDS_CAP'
                    : 'UNKNOWN_COMMAND_BLOCKED',
            severity: 'critical',
            title: `Raw Wire Violation (${issue.code})`,
            detail: issue.message,
            expected: 'policy-compliant canonical wire PTB',
            observed: issue.node ?? issue.code,
          });
        }
      } else {
        // Cross-check decoded wire bytes against BOTH `proposal` and `simulation` so
        // mismatched bytes cannot pass as an unrelated benign allowlisted call!
        const wireViolationsBefore = violations.length;
        const wireSender = safeNorm(decoded.sender ?? '');
        if (!wireSender || !propSender || wireSender !== propSender) {
          push({
            code: 'RECIPIENT_NOT_ALLOWED',
            severity: 'critical',
            title: 'Raw Wire Sender Mismatch',
            detail: 'Raw BCS transaction sender does not match proposal sender.',
            expected: proposal.sender,
            observed: decoded.sender ?? 'missing',
          });
        }
        const wireGas = parseMist(decoded.gasBudget ?? undefined);
        if (wireGas === null || (gasBudget !== null && wireGas !== gasBudget)) {
          push({
            code: 'GAS_EXCEEDS_CAP',
            severity: 'critical',
            title: 'Raw Wire Gas Budget Mismatch',
            detail: `Raw BCS gas budget (${wireGas ?? 'missing'}) does not match proposal gasBudgetMist (${gasBudget ?? 'invalid'}).`,
            expected: gasBudget !== null ? String(gasBudget) : 'valid gas budget',
            observed: wireGas !== null ? String(wireGas) : 'missing',
          });
        }
        // Cross-check raw BCS object inputs against both `proposal.inputObjectIds` and `policy.allowedInputObjectIds`.
        const allowedInputObjSet = new Set(normAllowedInputObjs);
        const proposalInputObjSet = new Set(normProposalInputObjs);
        for (const inp of decoded.inputs) {
          if (inp.kind !== 'ImmOrOwnedObject' && inp.kind !== 'SharedObject' && inp.kind !== 'Receiving') continue;
          const normId = inp.objectId ? safeNorm(inp.objectId) : null;
          if (!normId) continue;
          if (allowedInputObjSet.size > 0 && !allowedInputObjSet.has(normId)) {
            push({
              code: 'OBJECT_INJECTION_DETECTED',
              severity: 'critical',
              title: 'Raw Wire Object Input Not Allowed',
              detail: `Raw BCS input #${inp.index} (${normId}) is not in policy.allowedInputObjectIds.`,
              expected: `one of ${allowedInputObjSet.size} approved objects`,
              observed: normId,
            });
          } else if (proposalInputObjSet.size > 0 && !proposalInputObjSet.has(normId)) {
            push({
              code: 'OBJECT_INJECTION_DETECTED',
              severity: 'critical',
              title: 'Raw Wire Object Input Mismatch',
              detail: `Raw BCS input #${inp.index} (${normId}) is missing from declared proposal.inputObjectIds.`,
              expected: 'declared proposal inputObjectIds',
              observed: normId,
            });
          }
        }
        if (decoded.commands.length !== proposal.commands.length) {
          push({
            code: 'UNKNOWN_COMMAND_BLOCKED',
            severity: 'critical',
            title: 'Raw Wire Command Count Mismatch',
            detail: `Raw BCS contains ${decoded.commands.length} command(s) but proposal declared ${proposal.commands.length}.`,
            expected: `${proposal.commands.length} commands`,
            observed: `${decoded.commands.length} commands`,
          });
        } else {
          for (let ci = 0; ci < decoded.commands.length; ci += 1) {
            const wCmd = decoded.commands[ci]!;
            const pCmd = proposal.commands[ci]!;
            if (wCmd.kind !== pCmd.kind) {
              push({
                code: 'UNKNOWN_COMMAND_BLOCKED',
                severity: 'critical',
                title: 'Raw Wire Command Kind Mismatch',
                detail: `Command ${ci} in raw BCS is ${wCmd.kind}, proposal declared ${pCmd.kind}.`,
                expected: pCmd.kind,
                observed: wCmd.kind,
                commandIndex: ci,
              });
              continue;
            }
            if (wCmd.kind === 'MoveCall' && pCmd.kind === 'MoveCall') {
              const pPkg = safeNorm(pCmd.packageId);
              const expectedTarget = pPkg ? `${pPkg}::${pCmd.module}::${pCmd.function}` : '';
              const wireMc = decoded.moveCalls.find((mc) => mc.index === ci);
              const wPkg = wireMc ? safeNorm(wireMc.packageId) : null;
              const wireTarget = wireMc && wPkg ? `${wPkg}::${wireMc.module}::${wireMc.function}` : '';
              if (!expectedTarget || wireTarget !== expectedTarget) {
                push({
                  code: 'FUNCTION_NOT_ALLOWED',
                  severity: 'critical',
                  title: 'Raw Wire MoveCall Target Mismatch',
                  detail: `Command ${ci} calls ${wireTarget || 'unknown'}, proposal declared ${expectedTarget || pCmd.function}.`,
                  expected: expectedTarget || pCmd.function,
                  observed: wireTarget || 'unknown',
                  commandIndex: ci,
                });
              }
              if (Array.isArray(pCmd.typeArgs)) {
                const expectedTypeArgs = pCmd.typeArgs.map((t) => normalizeCoinOrTypeTag(t));
                const wireTypeArgs = (wireMc?.typeArguments ?? []).map((t) => normalizeCoinOrTypeTag(t));
                if (
                  wireTypeArgs.length !== expectedTypeArgs.length ||
                  expectedTypeArgs.some((t, ti) => wireTypeArgs[ti] !== t)
                ) {
                  push({
                    code: 'COIN_NOT_ALLOWED',
                    severity: 'critical',
                    title: 'Raw Wire MoveCall Type Argument Mismatch',
                    detail: `Command ${ci} typeArgs [${wireTypeArgs.join(', ')}] differ from proposal [${expectedTypeArgs.join(', ')}].`,
                    expected: expectedTypeArgs.join(', ') || '(none)',
                    observed: wireTypeArgs.join(', ') || '(none)',
                    commandIndex: ci,
                  });
                }
              }
            } else if (wCmd.kind === 'TransferObjects' && pCmd.kind === 'TransferObjects') {
              const wireXfer = decoded.transfers.find((t) => t.index === ci);
              const wRecip = wireXfer?.recipient ? safeNorm(wireXfer.recipient) : null;
              const pRecip = safeNorm(pCmd.recipient);
              if (!wRecip || !pRecip || wRecip !== pRecip) {
                push({
                  code: 'RECIPIENT_NOT_ALLOWED',
                  severity: 'critical',
                  title: 'Raw Wire Transfer Recipient Mismatch',
                  detail: `Command ${ci} transfers to ${wireXfer?.recipient ?? 'unresolved'}, proposal declared ${pCmd.recipient}.`,
                  expected: pCmd.recipient,
                  observed: wireXfer?.recipient ?? 'unresolved',
                  commandIndex: ci,
                });
              }
            } else if (wCmd.kind === 'SplitCoins' && pCmd.kind === 'SplitCoins') {
              const wireAmountArgs = wCmd.arguments.filter((a) => a.role === 'amount');
              const wireAmounts = wireAmountArgs.map((arg) => {
                if (!arg.source.startsWith('input:')) return null;
                const inpIdx = Number(arg.source.slice('input:'.length));
                const inp = Number.isInteger(inpIdx) ? decoded.inputs[inpIdx] : undefined;
                return inp && inp.valueType === 'u64' ? parseMist(inp.value) : null;
              });
              const propAmounts = pCmd.amountsMist.map((a) => parseMist(a));
              const mismatch =
                wireAmounts.length !== propAmounts.length ||
                wireAmounts.some((wa, ai) => wa === null || propAmounts[ai] === null || wa !== propAmounts[ai]);
              if (mismatch) {
                push({
                  code: 'AMOUNT_EXCEEDS_CAP',
                  severity: 'critical',
                  title: 'Raw Wire SplitCoins Amount Mismatch',
                  detail: `Command ${ci} SplitCoins wire amounts [${wireAmounts.map((v) => v ?? 'unresolved').join(', ')}] do not match proposal [${pCmd.amountsMist.join(', ')}].`,
                  expected: `[${pCmd.amountsMist.join(', ')}]`,
                  observed: `[${wireAmounts.map((v) => v ?? 'unresolved').join(', ')}]`,
                  commandIndex: ci,
                });
              }
            }
          }
        }
        // Cross-check simulation gas ceiling & availability
        if (simulation.available && simulation.success && wireGas !== null) {
          const simGasCheck = parseMist(simulation.gasUsedMist);
          if (simGasCheck !== null && simGasCheck > wireGas) {
            push({
              code: 'GAS_EXCEEDS_CAP',
              severity: 'critical',
              title: 'Simulation Gas Exceeds Raw Wire Budget',
              detail: `Simulated gas (${simGasCheck}) exceeds raw BCS gas budget (${wireGas}).`,
              expected: `<= ${wireGas}`,
              observed: String(simGasCheck),
            });
          }
        }
        if (violations.length === wireViolationsBefore) {
          checksPassed.push('Canonical raw-BCS wire bytes verified against proposal & simulation');
        }
      }
    }
  }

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
        const nCoin = normalizeCoinOrTypeTag(cmd.coinType);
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
      if (Array.isArray(cmd.typeArgs)) {
        for (const ta of cmd.typeArgs) {
          if (ta.includes('::')) {
            const nCoin = normalizeCoinOrTypeTag(ta);
            if (!allowedCoins.has(nCoin)) {
              push({
                code: 'COIN_NOT_ALLOWED',
                severity: 'critical',
                title: 'Unapproved MoveCall Type Argument',
                detail: `Type argument ${ta} is outside policy coin allowlist.`,
                expected: policy.allowedCoinTypes.map((c) => c.split('::').pop()).join(', '),
                observed: ta,
                commandIndex: idx,
              });
            }
          }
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
      if (cmd.slippageBps !== undefined && (!Number.isFinite(cmd.slippageBps) || cmd.slippageBps < 0 || cmd.slippageBps > policy.maxSlippageBps)) {
        push({
          code: 'SLIPPAGE_EXCEEDS_CAP',
          severity: 'critical',
          title: 'Slippage Manipulation Blocked',
          detail: `Proposed slippage (${cmd.slippageBps} bps) is invalid or exceeds authorized cap (${policy.maxSlippageBps} bps).`,
          expected: `0..${policy.maxSlippageBps} bps`,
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
      const xferIds = cmd.objectIds ?? [];
      if (policy.allowedInputObjectIds.length > 0 && xferIds.length > 0) {
        const allowedObjs = new Set(policy.allowedInputObjectIds);
        for (const oid of xferIds) {
          const norm = safeNorm(oid);
          if (!norm || !allowedObjs.has(norm)) {
            push({
              code: 'OBJECT_INJECTION_DETECTED',
              severity: 'critical',
              title: 'Unauthorized TransferObjects Item',
              detail: `TransferObjects moves unapproved object ${oid}.`,
              expected: 'approved object IDs only',
              observed: oid,
              commandIndex: idx,
            });
          }
        }
      }
      if (cmd.amountMist) {
        const a = parseMist(cmd.amountMist);
        if (a === null || a < 0n) {
          push({ code: 'AMOUNT_EXCEEDS_CAP', severity: 'critical', title: 'Invalid Transfer Amount', detail: 'Malformed or negative amount.', expected: `>= 0 && <= ${maxAmt}`, observed: cmd.amountMist, commandIndex: idx });
        } else {
          totalCommandAmount += a;
        }
      }
      return;
    }

    if (cmd.kind === 'MergeCoins') {
      const mCmd = cmd as {
        objectIds?: string[];
        sourceObjectIds?: string[];
        destObjectId?: string;
        coinType?: string;
      };
      if (mCmd.coinType) {
        const nCoin = normalizeCoinOrTypeTag(mCmd.coinType);
        if (!allowedCoins.has(nCoin)) {
          push({
            code: 'COIN_NOT_ALLOWED',
            severity: 'critical',
            title: 'Unapproved MergeCoins Type',
            detail: `MergeCoins coinType ${mCmd.coinType} is outside policy allowlist.`,
            expected: policy.allowedCoinTypes.map((c) => c.split('::').pop()).join(', '),
            observed: mCmd.coinType,
            commandIndex: idx,
          });
        }
      }
      const mergeObjIds = [
        ...(mCmd.destObjectId ? [mCmd.destObjectId] : []),
        ...(mCmd.objectIds ?? mCmd.sourceObjectIds ?? []),
      ];
      if (policy.allowedInputObjectIds.length > 0 && mergeObjIds.length > 0) {
        const allowedObjs = new Set(policy.allowedInputObjectIds);
        for (const oid of mergeObjIds) {
          const norm = safeNorm(oid);
          if (!norm || !allowedObjs.has(norm)) {
            push({
              code: 'OBJECT_INJECTION_DETECTED',
              severity: 'critical',
              title: 'Unauthorized MergeCoins Input',
              detail: `MergeCoins references unapproved object ${oid}.`,
              expected: 'approved object IDs only',
              observed: oid,
              commandIndex: idx,
            });
          }
        }
      }
      return;
    }

    if (cmd.kind === 'SplitCoins') {
      const sCoin = (cmd as { coinType?: string }).coinType;
      if (sCoin) {
        const nCoin = normalizeCoinOrTypeTag(sCoin);
        if (!allowedCoins.has(nCoin)) {
          push({
            code: 'COIN_NOT_ALLOWED',
            severity: 'critical',
            title: 'Unapproved SplitCoins Type',
            detail: `SplitCoins coinType ${sCoin} is outside policy allowlist.`,
            expected: policy.allowedCoinTypes.map((c) => c.split('::').pop()).join(', '),
            observed: sCoin,
            commandIndex: idx,
          });
        }
      }
      for (const amt of cmd.amountsMist) {
        const a = parseMist(amt);
        if (a === null || a <= 0n) {
          push({ code: 'AMOUNT_EXCEEDS_CAP', severity: 'critical', title: 'Invalid SplitCoins Amount', detail: 'Malformed or non-positive split amount.', expected: `> 0 && <= ${maxAmt}`, observed: amt, commandIndex: idx });
        } else {
          totalCommandAmount += a;
        }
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
    // Check predicted net outflow, allowed coin keys, & recipients touched (fail closed on malformed numbers!)
    for (const [coin, outflowRaw] of Object.entries(simulation.netOutflowMistByCoin)) {
      const nCoin = normalizeCoinOrTypeTag(coin);
      if (!allowedCoins.has(nCoin)) {
        push({
          code: 'COIN_NOT_ALLOWED',
          severity: 'critical',
          title: 'Simulated Unapproved Coin Outflow',
          detail: `Dry-run reports outflow for unapproved coin ${coin}.`,
          expected: policy.allowedCoinTypes.map((c) => c.split('::').pop()).join(', '),
          observed: coin,
        });
      }
      const outflow = parseMist(outflowRaw);
      if (outflow === null || outflow < 0n || outflow > maxAmt) {
        push({
          code: 'EFFECTS_EXCEED_POLICY',
          severity: 'critical',
          title: 'Simulated Outflow Invalid or Exceeds Cap',
          detail: `Dry-run predicts ${outflowRaw} MIST outflow for ${coin}, invalid or above policy limit.`,
          expected: `0 <= x <= ${maxAmt} MIST`,
          observed: `${outflowRaw} MIST`,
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
    const simGas = parseMist(simulation.gasUsedMist);
    if (simGas === null || simGas < 0n || simGas > maxGas) {
      push({
        code: 'GAS_EXCEEDS_CAP',
        severity: 'critical',
        title: 'Simulated Gas Invalid or Exceeds Cap',
        detail: `Predicted gas (${simulation.gasUsedMist} MIST) is invalid or exceeds policy maxGasBudgetMist.`,
        expected: `0 <= x <= ${maxGas} MIST`,
        observed: `${simulation.gasUsedMist} MIST`,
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
    ...(verifiedWireDigest ? { wireDigest: verifiedWireDigest } : {}),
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

/**
 * Convenience wrapper enforcing canonical raw-BCS decoding before policy evaluation.
 */
export function evaluateRawPtbWithFirewall(args: {
  rawTxBytes: Uint8Array;
  policy: IntentPolicy;
  proposal: TribunalPtbSpec;
  simulation: SimulationEffectSnapshot;
  usedNonces: ReadonlySet<string>;
  nowMs?: number;
}): FirewallDecision {
  return evaluateTribunalFirewall(args);
}
