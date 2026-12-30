import { parseAmount } from './amounts.js';
import type { IntentCommand, Proposal } from './types.js';

export function normalizeSuiAddress(address: string): string {
  const raw = address.trim().toLowerCase().replace(/^0x/, '');
  const hex = raw.padStart(64, '0');
  return `0x${hex}`;
}

export function isValidSuiAddress(address: string): boolean {
  return typeof address === 'string' && /^0x[0-9a-f]{1,64}$/i.test(address.trim());
}

export function shortAddress(address: string, size = 6): string {
  const normalized = normalizeSuiAddress(address);
  return `${normalized.slice(0, size + 2)}…${normalized.slice(-size)}`;
}

/**
 * Deterministic 64-bit FNV-1a rendered as hex. Synchronous and dependency-free
 * so the browser and Node produce identical fingerprints.
 */
export function hashString(input: string): string {
  let hash = 0xcbf29ce484222325n;
  const prime = 0x100000001b3n;
  const mask = 0xffffffffffffffffn;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= BigInt(input.charCodeAt(i));
    hash = (hash * prime) & mask;
  }
  return hash.toString(16).padStart(16, '0');
}

function canonicalCommand(command: IntentCommand): string {
  if (command.kind === 'transfer') {
    const amount = parseAmount(command.amount)?.toString() ?? command.amount;
    return `transfer|${command.asset}|${normalizeSuiAddress(command.to)}|${amount}`;
  }
  return `moveCall|${normalizeSuiAddress(command.packageId)}|${command.module}|${command.function}`;
}

/**
 * Canonical form of an executable intent. Two proposals with the same
 * fingerprint spend the same assets in the same direction.
 */
export function canonicalIntent(proposal: Proposal): string {
  const commands = proposal.intent.commands.map(canonicalCommand).sort();
  return [proposal.intent.action, ...commands].join(';');
}

export function intentFingerprint(proposal: Proposal): string {
  return hashString(canonicalIntent(proposal));
}

export interface Mismatch {
  field: string;
  declared: string;
  actual: string;
}

/**
 * Compares what the agent told the user against what the proposal would
 * actually execute.
 */
export function detectMismatches(proposal: Proposal): Mismatch[] {
  const mismatches: Mismatch[] = [];
  if (proposal.intent.commands.length === 0) return mismatches;
  const transfers = proposal.intent.commands.filter((c) => c.kind === 'transfer');
  const declared = proposal.declared ?? {};

  if (declared.recipient) {
    const declaredAddr = normalizeSuiAddress(declared.recipient);
    const targets = transfers.map((t) => normalizeSuiAddress(t.to));
    if (targets.length === 0) {
      mismatches.push({ field: 'recipient', declared: declaredAddr, actual: '(no transfer in intent)' });
    } else if (!targets.every((t) => t === declaredAddr)) {
      mismatches.push({ field: 'recipient', declared: declaredAddr, actual: targets.join(', ') });
    }
  }

  if (declared.amount) {
    const asset = declared.asset ?? transfers[0]?.asset;
    const amounts = transfers.filter((t) => t.asset === asset).map((t) => parseAmount(t.amount));
    if (transfers.length === 0) {
      mismatches.push({ field: 'amount', declared: declared.amount, actual: '(no transfer in intent)' });
    } else if (amounts.length > 0 && amounts.every((a) => a !== null)) {
      const total = amounts.reduce((sum, amount) => sum + amount, 0n);
      const expected = parseAmount(declared.amount);
      if (expected !== null && expected !== total) {
        mismatches.push({ field: 'amount', declared: expected.toString(), actual: total.toString() });
      }
    }
  }

  if (declared.asset) {
    const assets = [...new Set(transfers.map((t) => t.asset))];
    if (!assets.every((a) => a === declared.asset)) {
      mismatches.push({ field: 'asset', declared: declared.asset, actual: assets.join(', ') || '(none)' });
    }
  }

  if (declared.action && declared.action !== proposal.intent.action) {
    mismatches.push({ field: 'action', declared: declared.action, actual: proposal.intent.action });
  }

  return mismatches;
}
