/**
 * Thin Public Client for Server-Side Categorical Forensics Scoring
 * (`POST /api/edge/intel/forensics-score`).
 *
 * Proprietary scoring thresholds and weights stay strictly inside
 * `@lofi-citadel/edge-intel` on Cloudflare Workers V8 isolates.
 */

export interface ForensicsCategoryMetricPayload {
  readonly category: string;
  readonly sharePctOfTotalSupply: number | null;
  readonly sharePctOfObservedSample: number;
  readonly addressCount: number;
  readonly addresses?: readonly string[];
  readonly verificationStatus?: string;
  readonly hasUnlockedControl?: boolean;
  readonly hasVerifiedLock?: boolean;
  readonly multisigVerified?: boolean | null;
  readonly spendable?: boolean | null;
  readonly staleEvidence?: boolean;
}

export interface ForensicsLargeHolderEvidencePayload {
  readonly address: string;
  readonly sharePct: number | null;
  readonly primaryCategory: string;
  readonly verificationStatus: string;
  readonly evidenceSource: string;
  readonly evidenceRef?: string | null;
  readonly reason: string;
}

export interface ForensicsAttributionPayload {
  readonly supplyBasis: 'total_supply' | 'sample_only';
  readonly coverageOfTotalSupplyPct: number | null;
  readonly attributionConfidence: 'HIGH' | 'MEDIUM' | 'LOW' | 'INSUFFICIENT';
  readonly categories: readonly ForensicsCategoryMetricPayload[];
  readonly deployerUnlockedPct?: number | null;
  readonly teamInsiderUnlockedPct?: number | null;
  readonly unknownLargestSinglePct?: number | null;
  readonly unknownCombinedTopPct?: number | null;
  readonly deployerFundedHeuristicPct?: number | null;
  readonly deployerFundedAddresses?: readonly string[];
  readonly lpPoolPct?: number | null;
  readonly treasuryPct?: number | null;
  readonly lockedVerifiedPct?: number | null;
  readonly lockedUnverifiedPct?: number | null;
  readonly lockedUnverifiedAddresses?: readonly string[];
  readonly cexCustodyPct?: number | null;
  readonly bridgeOrStakingPct?: number | null;
  readonly burnPct?: number | null;
  readonly protocolSystemPct?: number | null;
  readonly lpHasSinglePositionRisk?: boolean;
  readonly treasurySpendableUnrestricted?: boolean;
  readonly treasuryAuthorityUnverified?: boolean;
  readonly hasStaleEvidenceOnLargeHolder?: boolean;
  readonly topLargeHolders?: readonly ForensicsLargeHolderEvidencePayload[];
}

export interface ForensicsEdgeInput {
  readonly coverageOfTotalSupplyPct: number;
  readonly largestNonPoolHolderPct: number;
  readonly deployerCoFundedCount: number;
  readonly pingPongVolumeSharePct: number;
  readonly top3WalletVolumeSharePct: number;
  readonly sameBlockBurstCount: number;
  readonly uniqueTradeWallets?: number;
  readonly sampledTradeCount?: number;
  readonly hasActiveDenyCap: boolean;
  readonly hasMutableTreasuryCap: boolean;
  readonly sellBackRetentionPct: number | null;
  readonly attribution?: ForensicsAttributionPayload;
}

export interface ForensicsStructuredWarning {
  readonly code: string;
  readonly severity: 'high' | 'medium' | 'info';
  readonly whatWasDetected: string;
  readonly addresses: string[];
  readonly supplyPct: number | null;
  readonly supplyBasis: 'total_supply' | 'sample_only';
  readonly classification: string;
  readonly supportingEvidence: string;
  readonly whatRemainsUnknown: string;
  readonly riskImpact: string;
}

export interface ForensicsEdgeVerdict {
  readonly category: 'TRADEABLE' | 'CAUTION' | 'HIGH_RISK';
  readonly flags: string[];
  readonly advisories?: string[];
  readonly warnings?: ForensicsStructuredWarning[];
  readonly confidenceLabel: 'HIGH' | 'PARTIAL_SAMPLE' | 'LIMITED';
  readonly attributionStatus?: 'VERIFIED' | 'PARTIAL_ATTRIBUTION' | 'INSUFFICIENT_ATTRIBUTION';
  readonly note: string;
}

export async function classifyForensicsViaEdge(
  input: ForensicsEdgeInput,
  options: { endpointBase?: string; signal?: AbortSignal } = {},
): Promise<ForensicsEdgeVerdict | null> {
  const base = options.endpointBase ?? '';
  try {
    const res = await fetch(`${base}/api/edge/intel/forensics-score`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify(input),
      signal: options.signal ?? AbortSignal.timeout(5_000),
    });
    if (!res.ok) return null;
    return (await res.json()) as ForensicsEdgeVerdict;
  } catch {
    return null;
  }
}
