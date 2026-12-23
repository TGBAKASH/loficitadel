/**
 * Typed **Seal Identity-Based Encryption Policy Builder** & **Nautilus TEE Attestation Verifier**
 * (`sealPolicy.ts`). Clearly flagged as `POLICY_BUILDER_SIMULATOR` until live external Seal
 * key-server / Nautilus enclave endpoints are configured in production.
 */

export interface SealPolicySpec {
  readonly policyId: string;
  readonly movePackageId: string;
  readonly moduleName: string;
  readonly ruleKind: 'owner_only' | 'mystic_yeti_holder' | 'guardian_threshold' | 'timelock_release';
  readonly threshold: number;
  readonly totalKeyServers: number;
  readonly unlockAfterEpoch?: number;
  readonly guardianCount?: number;
  readonly mode: 'POLICY_BUILDER_SIMULATOR';
}

export interface NautilusAttestationReceipt {
  readonly enclaveId: string;
  readonly pcr0Hex: string;
  readonly codeDigestSha256: string;
  readonly issuedAtMs: number;
  readonly expiresAtMs: number;
  readonly quoteFormat: 'aws-nitro-v1' | 'intel-tdx-v1';
  readonly signatureB64: string;
}

export function buildSealPolicyPreview(params: {
  movePackageId: string;
  ruleKind: SealPolicySpec['ruleKind'];
  threshold?: number;
  totalKeyServers?: number;
  unlockAfterEpoch?: number;
}): SealPolicySpec {
  const total = Math.max(3, Math.min(7, params.totalKeyServers ?? 5));
  const threshold = Math.max(2, Math.min(total, params.threshold ?? 3));
  return {
    policyId: `seal_${params.ruleKind}_${Date.now().toString(36)}`,
    movePackageId: params.movePackageId,
    moduleName: 'aegis_policy',
    ruleKind: params.ruleKind,
    threshold,
    totalKeyServers: total,
    unlockAfterEpoch: params.unlockAfterEpoch,
    mode: 'POLICY_BUILDER_SIMULATOR',
  };
}

export function renderSealMovePolicySnippet(spec: SealPolicySpec): string {
  const guard =
    spec.ruleKind === 'mystic_yeti_holder'
      ? 'assert!(mystic_verifier::holds_any(nft), E_ACCESS_DENIED);'
      : spec.ruleKind === 'timelock_release'
        ? `assert!(ctx.epoch() >= ${spec.unlockAfterEpoch ?? 900}, E_TIMELOCK_ACTIVE);`
        : spec.ruleKind === 'guardian_threshold'
          ? `assert!(approvals >= ${spec.threshold}, E_QUORUM_NOT_MET);`
          : 'assert!(ctx.sender() == vault.owner, E_NOT_OWNER);';
  return `// Seal threshold ${spec.threshold}-of-${spec.totalKeyServers} policy stub (${spec.mode})
public fun seal_approve(id: vector<u8>, ctx: &TxContext) {
    let _ = id;
    ${guard}
}`;
}

export function validateNautilusAttestationSchema(receipt: NautilusAttestationReceipt): {
  valid: boolean;
  issues: string[];
  trustLabel: 'SCHEMA_VERIFIED_SIMULATOR';
} {
  const issues: string[] = [];
  if (!receipt.enclaveId || receipt.enclaveId.length < 4) issues.push('Missing enclaveId');
  if (!/^[0-9a-fA-F]{64,96}$/.test(receipt.pcr0Hex)) issues.push('PCR0 digest must be 64-96 hex chars');
  if (!/^[0-9a-fA-F]{64}$/.test(receipt.codeDigestSha256)) issues.push('codeDigestSha256 must be SHA-256 hex');
  if (receipt.expiresAtMs <= Date.now()) issues.push('Attestation quote expired');
  if (!receipt.signatureB64 || receipt.signatureB64.length < 16) issues.push('Missing enclave quote signature');
  return { valid: issues.length === 0, issues, trustLabel: 'SCHEMA_VERIFIED_SIMULATOR' };
}
