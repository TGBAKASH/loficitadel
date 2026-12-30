import { sha256 } from '@noble/hashes/sha2.js';
import { bytesToHex, utf8ToBytes } from '@noble/hashes/utils.js';
import { normalizeStructTag } from '@lofi-citadel/ptb-checker';
import type { IntentPolicy, IntentPolicyInput } from './types.js';

/**
 * Deterministic Intent Policy Compiler (`policyCompiler.ts`).
 *
 * Converts explicit user-approved intent constraints into a strictly validated,
 * `Object.freeze`d `IntentPolicy` envelope bound to its canonical SHA-256 hash.
 * Throws fail-closed on invalid addresses, wildcards, unbounded caps, or missing TTL/nonce.
 */

const SUI_HEX_RE = /^0x[0-9a-fA-F]{1,64}$/;
const MOVE_FN_RE = /^0x[0-9a-fA-F]{1,64}::[A-Za-z_][A-Za-z0-9_]*::[A-Za-z_][A-Za-z0-9_]*$/;
const NONCE_RE = /^[A-Za-z0-9_-]{8,128}$/;

export function normalizeHexAddr(addr: string): string {
  const clean = addr.trim().toLowerCase();
  if (!SUI_HEX_RE.test(clean)) {
    throw new Error(`Invalid Sui hex address/object ID: "${addr}"`);
  }
  return `0x${clean.slice(2).padStart(64, '0')}`;
}

function normalizeMoveFn(fnTarget: string): string {
  const clean = fnTarget.trim();
  if (!MOVE_FN_RE.test(clean)) {
    throw new Error(`Invalid Move function target: "${fnTarget}"`);
  }
  const [pkg, mod, fn] = clean.split('::');
  return `${normalizeHexAddr(pkg!)}::${mod}::${fn}`;
}

function normalizeCoinType(coinType: string): string {
  const norm = normalizeStructTag(coinType, { lowercaseIdentifiers: false });
  if (!norm) {
    throw new Error(`Invalid coin type: "${coinType}"`);
  }
  return norm;
}

function toPositiveBigInt(v: string | bigint, label: string): bigint {
  let out: bigint;
  try {
    out = typeof v === 'bigint' ? v : BigInt(String(v).trim());
  } catch {
    throw new Error(`Invalid integer amount for ${label}: "${String(v)}"`);
  }
  if (out <= 0n) {
    throw new Error(`${label} must be strictly positive`);
  }
  return out;
}

export function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
  const rec = value as Record<string, unknown>;
  const keys = Object.keys(rec).sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${canonicalJson(rec[k])}`).join(',')}}`;
}

export function sha256CanonicalHex(value: unknown): string {
  return bytesToHex(sha256(utf8ToBytes(canonicalJson(value))));
}

export function compileIntentPolicy(input: IntentPolicyInput): IntentPolicy {
  const userAddress = normalizeHexAddr(input.userAddress);
  const intentSummary = input.intentSummary.trim();
  if (!intentSummary || intentSummary.length > 500) {
    throw new Error('intentSummary must be 1..500 characters');
  }
  if (!NONCE_RE.test(input.nonce.trim())) {
    throw new Error('nonce must be 8..128 alphanumeric/dash/underscore characters');
  }
  if (input.allowedCoinTypes.length === 0) throw new Error('At least one allowedCoinType is required');
  if (input.allowedPackages.length === 0) throw new Error('At least one allowedPackage is required');
  if (input.allowedMoveFunctions.length === 0) throw new Error('At least one allowedMoveFunction is required');
  if (input.allowedRecipients.length === 0) throw new Error('At least one allowedRecipient is required');

  const maxSlippageBps = Math.trunc(input.maxSlippageBps);
  if (!Number.isFinite(maxSlippageBps) || maxSlippageBps <= 0 || maxSlippageBps > 500) {
    throw new Error('maxSlippageBps must be between 1 and 500 (0.01% - 5.00%)');
  }

  const maxAmountMist = toPositiveBigInt(input.maxAmountMist, 'maxAmountMist').toString();
  const maxGasBudgetMist = toPositiveBigInt(input.maxGasBudgetMist, 'maxGasBudgetMist').toString();

  const issuedAtMs = input.nowMs ?? Date.now();
  const ttlMs = input.ttlMs ?? 5 * 60_000;
  if (ttlMs <= 0 || ttlMs > 24 * 60 * 60_000) {
    throw new Error('ttlMs must be between 1 ms and 24 hours');
  }
  const maxQuoteAgeMs = input.maxQuoteAgeMs ?? 30_000;
  if (maxQuoteAgeMs <= 0 || maxQuoteAgeMs > 5 * 60_000) {
    throw new Error('maxQuoteAgeMs must be between 1 ms and 5 minutes');
  }

  const core = {
    userAddress,
    network: input.network,
    intentSummary,
    allowedCoinTypes: [...new Set(input.allowedCoinTypes.map(normalizeCoinType))].sort(),
    maxAmountMist,
    allowedPackages: [...new Set(input.allowedPackages.map(normalizeHexAddr))].sort(),
    allowedMoveFunctions: [...new Set(input.allowedMoveFunctions.map(normalizeMoveFn))].sort(),
    allowedRecipients: [...new Set(input.allowedRecipients.map(normalizeHexAddr))].sort(),
    allowedInputObjectIds: [...new Set((input.allowedInputObjectIds ?? []).map(normalizeHexAddr))].sort(),
    maxSlippageBps,
    maxGasBudgetMist,
    maxQuoteAgeMs,
    issuedAtMs,
    expiresAtMs: issuedAtMs + ttlMs,
    nonce: input.nonce.trim(),
    requiresUserWalletApproval: input.requiresUserWalletApproval ?? true,
  };

  const policyHash = sha256CanonicalHex(core);
  const policyId = `pol_${policyHash.slice(0, 16)}`;

  return Object.freeze({
    policyId,
    policyHash,
    ...core,
    allowedCoinTypes: Object.freeze(core.allowedCoinTypes),
    allowedPackages: Object.freeze(core.allowedPackages),
    allowedMoveFunctions: Object.freeze(core.allowedMoveFunctions),
    allowedRecipients: Object.freeze(core.allowedRecipients),
    allowedInputObjectIds: Object.freeze(core.allowedInputObjectIds),
    frozen: true as const,
  });
}

/**
 * Verifies that an AI agent cannot silently mutate or broaden a user's frozen policy.
 */
export function verifyPolicyIntegrity(policy: IntentPolicy): boolean {
  const { policyId: _id, policyHash, frozen: _f, ...core } = policy;
  void _id;
  void _f;
  return sha256CanonicalHex(core) === policyHash;
}
