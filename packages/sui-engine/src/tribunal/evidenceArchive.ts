import { sha256CanonicalHex } from './policyCompiler.js';
import type {
  EffectsDiffReport,
  FirewallDecision,
  RedTeamResult,
  SimulationEffectSnapshot,
  TribunalEvidenceReceipt,
} from './types.js';

/**
 * Verifiable Tribunal Evidence Archive Builder (`evidenceArchive.ts`).
 *
 * Strictly excludes private keys, secrets, auth tokens, or personal data.
 * Emits a deterministic canonical SHA-256 `receiptSha256` suitable for direct
 * upload to Walrus Testnet (`PUT /v1/blobs`) and on-chain anchoring inside
 * `yeti_tribunal` / `walrus_oracle`.
 */

export function buildTribunalEvidenceReceipt(args: {
  missionId: string;
  firewallDecision: FirewallDecision;
  adversarialResults: readonly RedTeamResult[];
  predictedEffects: SimulationEffectSnapshot;
  actualEffects?: SimulationEffectSnapshot | null;
  effectsDiff?: EffectsDiffReport | null;
  txDigest?: string | null;
  approvedByUser: boolean;
  attestationReference?: string;
  pcrReference?: string;
  attestationStatus?: TribunalEvidenceReceipt['attestationStatus'];
  walrusBlobId?: string;
  provenance?: TribunalEvidenceReceipt['provenance'];
  nowMs?: number;
}): TribunalEvidenceReceipt {
  const core = {
    schema: 'lofi-citadel.tribunal-receipt.v1' as const,
    missionId: args.missionId,
    agents: ['glacier', 'sentinel', 'router', 'archivist', 'ripple'] as const,
    intentPolicyHash: args.firewallDecision.policyHash,
    txSpecDigestHex: args.firewallDecision.txSpecDigestHex,
    txDigest: args.txDigest ?? null,
    attestationReference: args.attestationReference ?? 'unregistered-local-enclave-source',
    pcrReference: args.pcrReference ?? 'pending-aws-nitro-eif-build',
    attestationStatus: args.attestationStatus ?? 'ENCLAVE_READY_NOT_DEPLOYED',
    firewallDecision: args.firewallDecision,
    adversarialFindings: args.adversarialResults.map((r) => ({
      attackId: r.attackId,
      blocked: r.blocked,
      codes: r.actualViolationCodes,
    })),
    predictedEffects: args.predictedEffects,
    actualEffects: args.actualEffects ?? null,
    effectsDiff: args.effectsDiff ?? null,
    approvedByUser: args.approvedByUser,
    createdAtMs: args.nowMs ?? Date.now(),
    provenance: args.provenance ?? 'LOCAL_DETERMINISTIC',
  };

  const receiptSha256 = sha256CanonicalHex(core);
  return {
    ...core,
    receiptSha256,
    walrusBlobId: args.walrusBlobId,
  };
}

export function verifyTribunalReceiptIntegrity(receipt: TribunalEvidenceReceipt): boolean {
  const { receiptSha256, walrusBlobId: _blob, ...core } = receipt;
  void _blob;
  return sha256CanonicalHex(core) === receiptSha256;
}
