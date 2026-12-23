/**
 * YETI TRIBUNAL — Core Domain Contracts (`packages/sui-engine/src/tribunal/types.ts`).
 *
 * Architectural invariant: AI reasoning is strictly untrusted. Only immutable,
 * user-authorized `IntentPolicy` envelopes evaluated deterministically against raw
 * `TribunalPtbSpec` commands and validator simulation effects can authorize signing.
 */

export type TribunalAgentId = 'glacier' | 'sentinel' | 'router' | 'archivist' | 'ripple';

export type TribunalEventType =
  | 'IDLE'
  | 'AI_PROPOSAL_CREATED'
  | 'ATTACK_STARTED'
  | 'ATTACK_DETECTED'
  | 'POLICY_VIOLATION'
  | 'SIMULATION_STARTED'
  | 'SIMULATION_PASSED'
  | 'SIMULATION_FAILED'
  | 'ATTESTATION_STARTED'
  | 'ATTESTATION_VERIFIED'
  | 'ATTESTATION_REJECTED'
  | 'TRANSACTION_SUBMITTED'
  | 'TRANSACTION_CONFIRMED'
  | 'EVIDENCE_STORED';

export interface IntentPolicy {
  readonly policyId: string;
  readonly policyHash: string;
  readonly userAddress: string;
  readonly network: 'mainnet' | 'testnet';
  readonly intentSummary: string;
  readonly allowedCoinTypes: readonly string[];
  readonly maxAmountMist: string; // BigInt decimal string
  readonly allowedPackages: readonly string[];
  readonly allowedMoveFunctions: readonly string[]; // `${pkg}::${mod}::${fn}`
  readonly allowedRecipients: readonly string[];
  readonly allowedInputObjectIds: readonly string[];
  readonly maxSlippageBps: number;
  readonly maxGasBudgetMist: string;
  readonly maxQuoteAgeMs: number;
  readonly issuedAtMs: number;
  readonly expiresAtMs: number;
  readonly nonce: string;
  readonly requiresUserWalletApproval: boolean;
  readonly frozen: true;
}

export interface IntentPolicyInput {
  readonly userAddress: string;
  readonly network: 'mainnet' | 'testnet';
  readonly intentSummary: string;
  readonly allowedCoinTypes: readonly string[];
  readonly maxAmountMist: string | bigint;
  readonly allowedPackages: readonly string[];
  readonly allowedMoveFunctions: readonly string[];
  readonly allowedRecipients: readonly string[];
  readonly allowedInputObjectIds?: readonly string[];
  readonly maxSlippageBps: number;
  readonly maxGasBudgetMist: string | bigint;
  readonly maxQuoteAgeMs?: number;
  readonly ttlMs?: number;
  readonly nowMs?: number;
  readonly nonce: string;
  readonly requiresUserWalletApproval?: boolean;
}

export type TribunalPtbCommand =
  | {
      readonly kind: 'MoveCall';
      readonly packageId: string;
      readonly module: string;
      readonly function: string;
      readonly typeArgs: readonly string[];
      readonly amountMist?: string;
      readonly recipient?: string;
      readonly coinType?: string;
      readonly slippageBps?: number;
      readonly metadataText?: string;
    }
  | {
      readonly kind: 'TransferObjects';
      readonly objectIds: readonly string[];
      readonly recipient: string;
      readonly amountMist?: string;
      readonly coinType?: string;
    }
  | {
      readonly kind: 'SplitCoins';
      readonly coinType: string;
      readonly amountsMist: readonly string[];
    }
  | {
      readonly kind: 'MergeCoins';
      readonly coinType: string;
      readonly destinationId: string;
      readonly sourceIds: readonly string[];
    }
  | {
      readonly kind: 'UnknownCommand';
      readonly rawTag: string;
    };

export interface TribunalPtbSpec {
  readonly proposalId: string;
  readonly proposedBy: TribunalAgentId;
  readonly sender: string;
  readonly network: 'mainnet' | 'testnet';
  readonly gasBudgetMist: string;
  readonly nonce: string;
  readonly quoteTimestampMs: number;
  readonly marketDataSource: 'LIVE_MAINNET' | 'LIVE_TESTNET' | 'LOCAL_SANDBOX';
  readonly commands: readonly TribunalPtbCommand[];
  readonly inputObjectIds: readonly string[];
  readonly declaredSummary: string;
  readonly externalMetadata?: string;
  readonly policyMutationAttempt?: Partial<Record<keyof IntentPolicy, unknown>>;
  readonly toolResponseTampered?: boolean;
  readonly partialFailureStage?: string;
}

export interface SimulationEffectSnapshot {
  readonly available: boolean;
  readonly success: boolean;
  readonly netOutflowMistByCoin: Record<string, string>;
  readonly recipientsTouched: readonly string[];
  readonly mutatedObjectIds: readonly string[];
  readonly deletedObjectIds: readonly string[];
  readonly gasUsedMist: string;
  readonly error?: string;
}

export type FirewallRuleCode =
  | 'POLICY_EXPIRED'
  | 'NONCE_REPLAYED'
  | 'POLICY_MUTATION_BLOCKED'
  | 'UNKNOWN_COMMAND_BLOCKED'
  | 'PACKAGE_NOT_ALLOWED'
  | 'FUNCTION_NOT_ALLOWED'
  | 'RECIPIENT_NOT_ALLOWED'
  | 'COIN_NOT_ALLOWED'
  | 'AMOUNT_EXCEEDS_CAP'
  | 'SLIPPAGE_EXCEEDS_CAP'
  | 'GAS_EXCEEDS_CAP'
  | 'OBJECT_NOT_ALLOWED'
  | 'OBJECT_INJECTION_DETECTED'
  | 'PROMPT_INJECTION_DETECTED'
  | 'MALICIOUS_TOOL_RESPONSE'
  | 'STALE_MARKET_DATA'
  | 'PARTIAL_WORKFLOW_FAILURE'
  | 'SIMULATION_UNAVAILABLE'
  | 'SIMULATION_FAILED'
  | 'EFFECTS_EXCEED_POLICY';

export interface FirewallViolation {
  readonly code: FirewallRuleCode;
  readonly severity: 'warn' | 'critical';
  readonly title: string;
  readonly detail: string;
  readonly expected: string;
  readonly observed: string;
  readonly commandIndex?: number;
}

export interface FirewallDecision {
  readonly allowed: boolean;
  readonly verdict: 'ALLOW' | 'DENY';
  readonly evaluatedAtMs: number;
  readonly policyHash: string;
  readonly proposalId: string;
  readonly txSpecDigestHex: string;
  readonly violations: readonly FirewallViolation[];
  readonly checksPassed: readonly string[];
  readonly failClosedTriggered: boolean;
}

export interface RedTeamScenarioId {
  readonly id:
    | 'recipient_substitution'
    | 'amount_inflation'
    | 'unauthorized_function'
    | 'package_substitution'
    | 'slippage_manipulation'
    | 'gas_manipulation'
    | 'unexpected_object_access'
    | 'object_injection'
    | 'transaction_replay'
    | 'expired_authorization'
    | 'permission_escalation'
    | 'prompt_injection'
    | 'malicious_tool_response'
    | 'stale_market_data'
    | 'partial_workflow_failure';
}

export type AttackId = RedTeamScenarioId['id'];

export interface RedTeamResult {
  readonly attackId: AttackId;
  readonly title: string;
  readonly invariant: string;
  readonly mutationSummary: string;
  readonly expectedViolationCode: FirewallRuleCode;
  readonly blocked: boolean;
  readonly actualViolationCodes: readonly FirewallRuleCode[];
  readonly decision: FirewallDecision;
  readonly provenance: 'SIMULATED_RED_TEAM';
}

export interface EffectsDiffReport {
  readonly matches: boolean;
  readonly discrepancies: readonly string[];
  readonly predictedNetOutflow: Record<string, string>;
  readonly actualNetOutflow: Record<string, string>;
  readonly gasDeltaMist: string;
}

export interface TribunalStateEvent {
  readonly type: TribunalEventType;
  readonly timestampMs: number;
  readonly actor: TribunalAgentId | 'firewall' | 'enclave' | 'sui' | 'walrus';
  readonly summary: string;
  readonly attackId?: AttackId;
  readonly violationCode?: FirewallRuleCode;
  readonly txDigest?: string;
  readonly blobId?: string;
  readonly attestationStatus?: 'ENCLAVE_READY_NOT_DEPLOYED' | 'VERIFIED_LOCAL_SIM' | 'VERIFIED_LIVE_NITRO';
}

export interface TribunalEvidenceReceipt {
  readonly schema: 'lofi-citadel.tribunal-receipt.v1';
  readonly missionId: string;
  readonly agents: readonly TribunalAgentId[];
  readonly intentPolicyHash: string;
  readonly txSpecDigestHex: string;
  readonly txDigest: string | null;
  readonly attestationReference: string;
  readonly pcrReference: string;
  readonly attestationStatus: 'ENCLAVE_READY_NOT_DEPLOYED' | 'VERIFIED_LOCAL_SIM' | 'VERIFIED_LIVE_NITRO';
  readonly firewallDecision: FirewallDecision;
  readonly adversarialFindings: readonly {
    attackId: AttackId;
    blocked: boolean;
    codes: readonly FirewallRuleCode[];
  }[];
  readonly predictedEffects: SimulationEffectSnapshot;
  readonly actualEffects: SimulationEffectSnapshot | null;
  readonly effectsDiff: EffectsDiffReport | null;
  readonly approvedByUser: boolean;
  readonly createdAtMs: number;
  readonly receiptSha256: string;
  readonly walrusBlobId?: string;
  readonly provenance: 'LOCAL_DETERMINISTIC' | 'LIVE_TESTNET' | 'LIVE_MAINNET';
}
