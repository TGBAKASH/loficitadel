/**
 * Thin Public Client for Server-Side Categorical Forensics Scoring
 * (`POST /api/edge/intel/forensics-score`).
 *
 * Proprietary scoring thresholds and weights stay strictly inside
 * `@lofi-citadel/edge-intel` on Cloudflare Workers V8 isolates.
 */

export interface ForensicsEdgeInput {
  readonly coverageOfTotalSupplyPct: number;
  readonly largestNonPoolHolderPct: number;
  readonly deployerCoFundedCount: number;
  readonly pingPongVolumeSharePct: number;
  readonly top3WalletVolumeSharePct: number;
  readonly sameBlockBurstCount: number;
  readonly hasActiveDenyCap: boolean;
  readonly hasMutableTreasuryCap: boolean;
  readonly sellBackRetentionPct: number | null;
}

export interface ForensicsEdgeVerdict {
  readonly category: 'TRADEABLE' | 'CAUTION' | 'HIGH_RISK';
  readonly flags: string[];
  readonly advisories?: string[];
  readonly confidenceLabel: 'HIGH' | 'PARTIAL_SAMPLE' | 'LIMITED';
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
