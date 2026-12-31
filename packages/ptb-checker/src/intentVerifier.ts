import { SENSITIVE_CAP_RE } from './ptbInspect.js';
import {
  CANONICAL_SUI_TYPE,
  normalizeHexAddress64,
  normalizeStructTag,
} from './structTag.js';
import type { PtbIssue, PtbReport, SuiNetworkId } from './ptbTypes.js';

const CANONICAL_SUI_LOWER = normalizeStructTag(CANONICAL_SUI_TYPE, { lowercaseIdentifiers: true })!;

/**
 * General Intent Verifier (`verifyIntent`) for Mainnet and Testnet PTBs.
 * Profiles:
 *   1. `directNativeTransfer` — exact 2-cmd SUI gas split + transfer
 *   2. `allowlistedMoveCalls` — MoveCall allowlist with case-preserving generic-aware type-arg parsing
 *      (non-MoveCall commands are denied unless explicitly opted in)
 *   3. `swapMinOut` — router safety (no Publish/Upgrade/unexpected TransferObjects/caps/tainted MakeMoveVec)
 *      + fail-closed validator simulation + strict BigInt `minOutRaw` + non-target coin outflow blocking
 */

export interface SimBalanceDeltaLike {
  readonly owner: string;
  readonly coinType: string;
  readonly amount: string;
}

export interface SimObjectChangeOwnerLike {
  readonly kind: 'AddressOwner' | 'ObjectOwner' | 'Shared' | 'Immutable' | 'ConsensusAddressOwner' | 'Unknown';
  readonly address?: string;
}

export interface SimObjectChangeLike {
  readonly objectId: string;
  readonly objectType?: string;
  readonly idOperation?: 'Unknown' | 'None' | 'Created' | 'Deleted' | string;
  readonly inputState?: 'Unknown' | 'DoesNotExist' | 'Exists' | string;
  readonly outputState?: string;
  readonly inputOwner?: SimObjectChangeOwnerLike | null;
  readonly outputOwner?: SimObjectChangeOwnerLike | null;
}

const COIN_OBJECT_TYPE_RE = /^0x0*2::coin::coin</i;

export function isNonCoinStructType(objectType: string | null | undefined): boolean {
  const clean = (objectType ?? '').trim();
  if (!clean) return true;
  return !COIN_OBJECT_TYPE_RE.test(clean);
}

export type IntentProfile =
  | {
      readonly kind: 'directNativeTransfer';
      readonly network: SuiNetworkId;
      readonly sender: string;
      readonly recipient: string;
      readonly exactAmountMist: bigint;
      readonly maxGasBudgetMist?: bigint;
      readonly expectedEpoch?: string;
    }
  | {
      readonly kind: 'allowlistedMoveCalls';
      readonly network: SuiNetworkId;
      readonly sender?: string;
      readonly allowedPackages: readonly string[];
      readonly allowedMoveFunctions: readonly string[]; // `${pkg}::${mod}::${fn}`
      readonly allowedTypeArgs?: readonly string[];
      readonly maxGasBudgetMist?: bigint;
      readonly allowSensitiveCaps?: boolean;
      readonly allowTransfers?: boolean;
      readonly allowCoinOps?: boolean;
      readonly allowMakeMoveVec?: boolean;
      readonly expectedEpoch?: string;
    }
  | {
      readonly kind: 'swapMinOut';
      readonly network: SuiNetworkId;
      readonly sender: string;
      readonly fromCoinType: string;
      readonly toCoinType: string;
      readonly minOutRaw: bigint;
      readonly maxFromSpendRaw?: bigint;
      readonly allowedFeeRecipients?: readonly string[];
      readonly balanceChanges?: readonly SimBalanceDeltaLike[];
      readonly objectChanges?: readonly SimObjectChangeLike[];
      readonly simulationSuccess?: boolean;
      readonly allowedExtraOutflowMistForGas?: bigint;
    };

export interface IntentVerificationResult {
  readonly ok: boolean;
  readonly profileKind: IntentProfile['kind'];
  readonly issues: PtbIssue[];
}

function parseSignedBigInt(raw: string): bigint | null {
  const clean = raw.trim();
  return /^-?\d+$/.test(clean) ? BigInt(clean) : null;
}

function normAddr(raw: string | null | undefined): string | null {
  return raw ? normalizeHexAddress64(raw) : null;
}

function normMoveFn(raw: string): string | null {
  const parts = raw.trim().split('::');
  if (parts.length !== 3) return null;
  const pkg = normalizeHexAddress64(parts[0]!);
  if (!pkg) return null;
  return `${pkg}::${parts[1]!.trim()}::${parts[2]!.trim()}`;
}

export function verifyIntent(report: PtbReport, profile: IntentProfile): IntentVerificationResult {
  const issues: PtbIssue[] = [];
  const push = (code: string, message: string, node?: string) => {
    issues.push(node ? { code, message, node } : { code, message });
  };

  if (!report.decoded) {
    return {
      ok: false,
      profileKind: profile.kind,
      issues: report.issues.length ? [...report.issues] : [{ code: 'BCS_INVALID', message: 'PTB was not decoded.' }],
    };
  }
  if (report.hasReservationTrailer) {
    push('GAS_RESERVATION_TRAILER', 'Transaction carries synthetic 0xac coin-reservation trailer.');
  }

  if (profile.kind === 'directNativeTransfer') {
    const expSender = normAddr(profile.sender);
    const expRecip = normAddr(profile.recipient);
    if (!expSender || normAddr(report.sender) !== expSender) {
      push('SENDER', 'Transaction sender does not match expected wallet.', 'sender');
    }
    if (report.commands.length !== 2 || report.commands[0]?.kind !== 'SplitCoins' || report.commands[1]?.kind !== 'TransferObjects') {
      push('UNEXPECTED_COMMAND', 'Direct transfer must contain strictly [SplitCoins, TransferObjects].');
    }
    if (!expRecip || normAddr(report.recipient) !== expRecip || expSender === expRecip) {
      push('RECIPIENT', 'Transfer recipient mismatch or self-transfer.', 'command:1');
    }
    if (report.asset !== 'SUI' || report.amount !== profile.exactAmountMist.toString()) {
      push('AMOUNT', `Expected ${profile.exactAmountMist} MIST SUI, observed ${report.amount ?? 'none'} (${report.asset ?? 'unknown'}).`);
    }
    if (profile.maxGasBudgetMist !== undefined) {
      if (!report.gasBudget || !/^\d+$/.test(report.gasBudget) || BigInt(report.gasBudget) > profile.maxGasBudgetMist) {
        push('GAS_EXCEEDS_CAP', `Gas budget ${report.gasBudget ?? 'missing'} exceeds cap or is invalid (${profile.maxGasBudgetMist}).`, 'gas');
      }
    }
    if (profile.expectedEpoch !== undefined && (report.expiration?.kind !== 'Epoch' || report.expiration.maxEpoch !== profile.expectedEpoch)) {
      push('EPOCH', `Expected epoch ${profile.expectedEpoch}.`);
    }
    if (report.sensitiveCapHits.length > 0) {
      push('CAP_ACCESS', `Sensitive capability referenced: ${report.sensitiveCapHits[0]}.`);
    }
    return { ok: issues.length === 0, profileKind: profile.kind, issues };
  }

  if (profile.kind === 'allowlistedMoveCalls') {
    if (profile.sender && (!normAddr(profile.sender) || normAddr(report.sender) !== normAddr(profile.sender))) {
      push('SENDER', 'Transaction sender does not match expected wallet.', 'sender');
    }
    if (profile.maxGasBudgetMist !== undefined) {
      if (!report.gasBudget || !/^\d+$/.test(report.gasBudget) || BigInt(report.gasBudget) > profile.maxGasBudgetMist) {
        push('GAS_EXCEEDS_CAP', `Gas budget ${report.gasBudget ?? 'missing'} exceeds cap or is invalid (${profile.maxGasBudgetMist}).`, 'gas');
      }
    }
    if (profile.expectedEpoch !== undefined && (report.expiration?.kind !== 'Epoch' || report.expiration.maxEpoch !== profile.expectedEpoch)) {
      push('EPOCH', `Expected epoch ${profile.expectedEpoch}.`);
    }
    const allowedPkgs = new Set(profile.allowedPackages.map((p) => normAddr(p)).filter((p): p is string => Boolean(p)));
    const allowedFns = new Set(profile.allowedMoveFunctions.map(normMoveFn).filter((f): f is string => Boolean(f)));
    const allowedTypes = profile.allowedTypeArgs
      ? new Set(profile.allowedTypeArgs.map((t) => normalizeStructTag(t, { lowercaseIdentifiers: false })).filter((t): t is string => Boolean(t)))
      : null;

    if (!profile.allowSensitiveCaps && report.sensitiveCapHits.length > 0) {
      push('CAP_ACCESS', `Sensitive capability referenced: ${report.sensitiveCapHits.join(', ')}.`);
    }

    for (const cmd of report.commands) {
      if (cmd.kind === 'Publish' || cmd.kind === 'Upgrade') {
        push('PACKAGE_WRITE', `Forbidden ${cmd.kind} command in allowlisted MoveCall profile.`, `command:${cmd.index}`);
      } else if (cmd.kind === 'TransferObjects' && !profile.allowTransfers) {
        push('UNEXPECTED_COMMAND', 'TransferObjects is not permitted unless explicitly opted in.', `command:${cmd.index}`);
      } else if ((cmd.kind === 'SplitCoins' || cmd.kind === 'MergeCoins') && !profile.allowCoinOps) {
        push('UNEXPECTED_COMMAND', `${cmd.kind} is not permitted unless explicitly opted in.`, `command:${cmd.index}`);
      } else if (cmd.kind === 'MakeMoveVec' && !profile.allowMakeMoveVec) {
        push('UNEXPECTED_COMMAND', 'MakeMoveVec is not permitted unless explicitly opted in.', `command:${cmd.index}`);
      }
    }
    if (report.moveCalls.length === 0 && !profile.allowTransfers && !profile.allowCoinOps) {
      push('EMPTY_MOVECALLS', 'Allowlisted MoveCall profile requires at least one allowlisted MoveCall.');
    }

    for (const mc of report.moveCalls) {
      const pkg = normAddr(mc.packageId);
      if (!pkg || !allowedPkgs.has(pkg)) {
        push('PACKAGE_NOT_ALLOWED', `Package ${mc.packageId} is not allowlisted.`, `command:${mc.index}`);
      }
      const fq = pkg ? `${pkg}::${mc.module}::${mc.function}` : '';
      if (!allowedFns.has(fq)) {
        push('FUNCTION_NOT_ALLOWED', `Function ${fq || mc.target} is not allowlisted.`, `command:${mc.index}`);
      }
      if (allowedTypes) {
        for (const ta of mc.typeArguments) {
          const normTa = normalizeStructTag(ta, { lowercaseIdentifiers: false });
          if (!normTa || !allowedTypes.has(normTa)) {
            push('TYPE_ARG_NOT_ALLOWED', `Type argument ${ta} is not allowlisted.`, `command:${mc.index}`);
          }
        }
      }
    }
    return { ok: issues.length === 0, profileKind: profile.kind, issues };
  }

  // swapMinOut profile
  const senderNorm = normAddr(profile.sender);
  if (!senderNorm || normAddr(report.sender) !== senderNorm) {
    push('SENDER', 'Swap sender does not match expected wallet.', 'sender');
  }
  const allowedTransferTargets = new Set<string>([
    ...(senderNorm ? [senderNorm] : []),
    ...(profile.allowedFeeRecipients ?? []).map((a) => normAddr(a)).filter((a): a is string => Boolean(a)),
  ]);

  if (report.sensitiveCapHits.length > 0) {
    push('CAP_ACCESS', `Blocked suspicious router capability/upgrade operation: ${report.sensitiveCapHits.join(', ')}.`);
  }

  // Track command results tainted by raw `input:*` objects:
  // - `MakeMoveVec([input:0]) -> TransferObjects` is ALWAYS blocked (any recipient).
  // - `SplitCoins(input:0, ...) -> TransferObjects` is blocked when transferring to a non-sender target (fee skim / coin drain),
  //   while allowing legitimate remainder returns directly back to `sender`.
  const taintedCmdResults = new Set<number>();
  const taintedInputCoinSplits = new Set<number>();
  const isTaintedRef = (source: string): boolean => {
    if (source.startsWith('input:')) return true;
    if (source.startsWith('command:')) {
      const step = Number(source.slice('command:'.length));
      return Number.isInteger(step) && taintedCmdResults.has(step);
    }
    return false;
  };
  const isTaintedSplitRef = (source: string): boolean => {
    if (!source.startsWith('command:')) return false;
    const step = Number(source.slice('command:'.length));
    return Number.isInteger(step) && taintedInputCoinSplits.has(step);
  };

  for (const cmd of report.commands) {
    if (cmd.kind === 'Publish' || cmd.kind === 'Upgrade') {
      push('FORBIDDEN_ROUTER_COMMAND', `Router PTB must not execute ${cmd.kind}.`, `command:${cmd.index}`);
    } else if (cmd.kind === 'MoveCall') {
      const sig = cmd.summary + ' ' + cmd.typeArguments.join(' ');
      if (SENSITIVE_CAP_RE.test(sig)) {
        push('CAP_ACCESS', `Blocked suspicious router MoveCall: ${cmd.summary}`, `command:${cmd.index}`);
      }
    } else if (cmd.kind === 'MakeMoveVec') {
      if (cmd.arguments.some((a) => a.role === 'element' && (isTaintedRef(a.source) || isTaintedSplitRef(a.source)))) {
        taintedCmdResults.add(cmd.index);
      }
    } else if (cmd.kind === 'SplitCoins') {
      if (cmd.arguments.some((a) => a.role === 'coin' && (isTaintedRef(a.source) || isTaintedSplitRef(a.source)))) {
        taintedInputCoinSplits.add(cmd.index);
      }
    }
  }

  for (const xfer of report.transfers) {
    const dest = normAddr(xfer.recipient);
    if (!dest || !allowedTransferTargets.has(dest)) {
      push(
        'UNEXPECTED_TRANSFER_OBJECTS',
        `Unexpected TransferObjects destination ${xfer.recipient ?? '(dynamic/unresolved)'} — refusing blind transfer.`,
        `command:${xfer.index}`,
      );
    }
    // Disallow transferring arbitrary owned/input objects directly or indirectly via MakeMoveVec inside a swap PTB,
    // and block SplitCoins(input:*) transferred to non-sender addresses (e.g., fee skimming).
    for (const objRef of xfer.objects) {
      if (isTaintedRef(objRef.source)) {
        push(
          'UNEXPECTED_OBJECT_TRANSFER',
          `Swap PTB attempts to TransferObjects raw input (or input-derived MakeMoveVec) ${objRef.source}.`,
          `command:${xfer.index}`,
        );
      } else if (isTaintedSplitRef(objRef.source) && (!dest || !senderNorm || dest !== senderNorm)) {
        push(
          'UNEXPECTED_OBJECT_TRANSFER',
          `Swap PTB attempts to TransferObjects raw-input SplitCoins output ${objRef.source} to non-sender ${xfer.recipient ?? 'unresolved'}.`,
          `command:${xfer.index}`,
        );
      }
    }
  }

  if (profile.minOutRaw <= 0n) {
    push('ZERO_MIN_OUT', 'Refusing swap with zero minimum acceptable output (minOutRaw=0).');
  }

  // Fail closed unless simulation strictly succeeded AND balanceChanges array is provided!
  if (profile.simulationSuccess !== true) {
    push(
      profile.simulationSuccess === false ? 'SIMULATION_FAILED' : 'SIMULATION_UNVERIFIED',
      profile.simulationSuccess === false
        ? 'Swap dry-run failed on Sui validators.'
        : 'Swap simulation status was not strictly verified (simulationSuccess !== true).',
    );
  } else if (!Array.isArray(profile.balanceChanges)) {
    push('BALANCE_CHANGES_MISSING', 'Swap dry-run did not provide balanceChanges for minOut verification.');
  } else {
    const fromNorm = normalizeStructTag(profile.fromCoinType, { lowercaseIdentifiers: true });
    const toNorm = normalizeStructTag(profile.toCoinType, { lowercaseIdentifiers: true });
    if (!fromNorm || !toNorm) {
      push('INVALID_COIN_TYPE', 'Swap coin type tag is malformed.');
    } else {
      const netByCoin = new Map<string, bigint>();
      for (const bc of profile.balanceChanges) {
        if (normAddr(bc.owner) !== senderNorm) continue;
        const coinNorm = normalizeStructTag(bc.coinType, { lowercaseIdentifiers: true });
        const delta = parseSignedBigInt(bc.amount);
        if (!coinNorm || delta === null) {
          push('MALFORMED_BALANCE_CHANGE', `Malformed balance delta for ${bc.coinType}.`);
          continue;
        }
        netByCoin.set(coinNorm, (netByCoin.get(coinNorm) ?? 0n) + delta);
      }
      const outDelta = netByCoin.get(toNorm) ?? 0n;
      if (outDelta <= 0n || outDelta < profile.minOutRaw) {
        push('SLIPPAGE_MIN_OUT', `Simulated output ${outDelta} is below minimum acceptable ${profile.minOutRaw}.`);
      }
      for (const [coinNorm, delta] of netByCoin.entries()) {
        if (delta >= 0n) continue;
        const isFrom = coinNorm === fromNorm;
        const isSuiGas = coinNorm === CANONICAL_SUI_LOWER;
        if (!isFrom && !isSuiGas) {
          push('UNEXPECTED_COIN_OUTFLOW', `Swap drains unexpected non-target coin ${coinNorm} (${delta} raw units).`);
        } else if (isSuiGas && !isFrom) {
          const parsedBudget = report.gasBudget && /^\d+$/.test(report.gasBudget) ? BigInt(report.gasBudget) : null;
          const maxGasMist = profile.allowedExtraOutflowMistForGas ?? parsedBudget;
          if (maxGasMist === null || -delta > maxGasMist) {
            push('UNEXPECTED_SUI_OUTFLOW', `SUI gas outflow ${-delta} exceeds allowed ceiling ${maxGasMist ?? 'missing_gas_budget'}.`);
          }
        } else if (isFrom && profile.maxFromSpendRaw !== undefined) {
          const parsedBudget = report.gasBudget && /^\d+$/.test(report.gasBudget) ? BigInt(report.gasBudget) : 0n;
          const gasSlack = isSuiGas ? (profile.allowedExtraOutflowMistForGas ?? parsedBudget) : 0n;
          if (-delta > profile.maxFromSpendRaw + gasSlack) {
            push('EXCESS_FROM_SPEND', `Input coin outflow ${-delta} exceeds expected ${profile.maxFromSpendRaw} (+ gas ${gasSlack}).`);
          }
        }
      }
    }

    if (Array.isArray(profile.objectChanges) && senderNorm) {
      for (const oc of profile.objectChanges) {
        if (oc.inputState && oc.inputState !== 'Exists') continue;
        const inOwner = oc.inputOwner;
        if (!inOwner || (inOwner.kind !== 'AddressOwner' && inOwner.kind !== 'ConsensusAddressOwner')) continue;
        if (normAddr(inOwner.address) !== senderNorm) continue;
        if (!isNonCoinStructType(oc.objectType)) continue;

        const outOwner = oc.outputOwner;
        const deleted = oc.idOperation === 'Deleted' || oc.outputState === 'DoesNotExist';
        const transferredAway =
          Boolean(outOwner) &&
          (outOwner!.kind === 'AddressOwner' || outOwner!.kind === 'ConsensusAddressOwner') &&
          normAddr(outOwner!.address) !== senderNorm;
        const wrapped = outOwner?.kind === 'ObjectOwner';
        const shared = outOwner?.kind === 'Shared';
        const frozen = outOwner?.kind === 'Immutable';
        if (deleted || transferredAway || wrapped || shared || frozen) {
          const reason = deleted
            ? 'deleted'
            : wrapped
              ? 'wrapped'
              : shared
                ? 'shared'
                : frozen
                  ? 'frozen'
                  : `transferred to ${outOwner?.address ?? 'external'}`;
          push(
            'NON_COIN_OBJECT_DRAIN',
            `Swap PTB exits sender-owned non-Coin object ${oc.objectId} (${oc.objectType || 'unknown type'}) via ${reason}.`,
          );
        }
      }
    }
  }

  return { ok: issues.length === 0, profileKind: profile.kind, issues };
}
