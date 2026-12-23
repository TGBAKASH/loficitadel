import type { LiveDexQuote, MultiDexComparisonResult } from './multiDexRouter.js';

/**
 * Smart Swap Route Advisor, MEV/Sandwich Risk Analyzer & CoW-Style Surplus Proof (`routeAdvisor.ts`).
 *
 * Pure deterministic analysis over REAL live multi-DEX quotes (`Cetus v3`, `Aftermath SOR`,
 * `Turbos`, `Bluefin`, `DeepBook v3`, `FlowX`) — recommends:
 *   1. Exact safe slippage tolerance (`bps` & `%`) — never blindly 1%!
 *   2. Whether to execute now, split trade, or avoid a thin/outlier pool (MEV/sandwich risk)
 *   3. CoW-style **Surplus Proof** (`bestOut - worstOut`, `bestOut - medianOut`, `bestOut - secondBestOut`)
 *   4. Minimum guaranteed `amountOutMin` at recommended slippage!
 */

export type MevRiskLevel = 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';

export interface RouteAdvisoryReport {
  readonly recommendedVenue: string;
  readonly recommendedSlippageBps: number;
  readonly recommendedSlippagePct: number;
  readonly minAmountOutGuaranteed: number;
  readonly mevRisk: MevRiskLevel;
  readonly mevScore: number;
  readonly strategy: 'SINGLE_SHOT' | 'SPLIT_CHUNKS' | 'CAUTION_WAIT';
  readonly recommendedChunks: number;
  readonly surplusVsWorst: number;
  readonly surplusVsWorstPct: number;
  readonly surplusVsMedian: number;
  readonly surplusVsMedianPct: number;
  readonly surplusVsSecondBest: number;
  readonly outlierVenues: string[];
  readonly reasons: string[];
  readonly actionAdvice: string;
}

function median(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0 ? (sorted[mid - 1]! + sorted[mid]!) / 2 : sorted[mid]!;
}

export function analyzeMultiDexRouteSafety(
  comparison: MultiDexComparisonResult,
  options?: { isRegulatedDenyCap?: boolean; honeypotRetentionPct?: number },
): RouteAdvisoryReport {
  const okQuotes: LiveDexQuote[] = comparison.quotes
    .filter((q) => q.ok && q.amountOut > 0)
    .sort((a, b) => b.amountOut - a.amountOut);

  if (okQuotes.length === 0) {
    return {
      recommendedVenue: 'NONE',
      recommendedSlippageBps: 50,
      recommendedSlippagePct: 0.5,
      minAmountOutGuaranteed: 0,
      mevRisk: 'CRITICAL',
      mevScore: 100,
      strategy: 'CAUTION_WAIT',
      recommendedChunks: 1,
      surplusVsWorst: 0,
      surplusVsWorstPct: 0,
      surplusVsMedian: 0,
      surplusVsMedianPct: 0,
      surplusVsSecondBest: 0,
      outlierVenues: [],
      reasons: ['No live DEX venue returned a usable quote for this amount/pair.'],
      actionAdvice: 'Do NOT execute — check liquidity or lower trade size.',
    };
  }

  const best = okQuotes[0]!;
  const second = okQuotes[1] ?? best;
  const worst = okQuotes[okQuotes.length - 1]!;
  const med = median(okQuotes.map((q) => q.amountOut));

  const surplusVsWorst = Number(Math.max(0, best.amountOut - worst.amountOut).toFixed(6));
  const surplusVsWorstPct = worst.amountOut > 0 ? Number((((best.amountOut - worst.amountOut) / worst.amountOut) * 100).toFixed(3)) : 0;
  const surplusVsMedian = Number(Math.max(0, best.amountOut - med).toFixed(6));
  const surplusVsMedianPct = med > 0 ? Number((((best.amountOut - med) / med) * 100).toFixed(3)) : 0;
  const surplusVsSecondBest = Number(Math.max(0, best.amountOut - second.amountOut).toFixed(6));

  // Flag outlier pools that underpay by >= 8% relative to best quote
  const outlierVenues = okQuotes
    .filter((q) => q.amountOut < best.amountOut * 0.92)
    .map((q) => `${q.venueLabel} (-${(((best.amountOut - q.amountOut) / best.amountOut) * 100).toFixed(1)}%)`);

  let mevScore = 10;
  const reasons: string[] = [];

  // Cross-aggregator divergence check (real arb/MEV trap signal)
  if (comparison.crossAggregatorDeltaPct >= 3) {
    mevScore += 38;
    reasons.push(`Cross-aggregator divergence is ${comparison.crossAggregatorDeltaPct}% (Cetus v3 vs Aftermath SOR) — active arb/stale pool risk.`);
  } else if (comparison.crossAggregatorDeltaPct >= 1) {
    mevScore += 18;
    reasons.push(`Moderate ${comparison.crossAggregatorDeltaPct}% spread between Cetus v3 and Aftermath SOR.`);
  } else {
    reasons.push(`Tight aggregator consensus (${comparison.crossAggregatorDeltaPct}% delta between Cetus v3 & Aftermath).`);
  }

  // High fee tier / multi-hop slippage exposure
  if (best.avgFeeBps >= 80) {
    mevScore += 16;
    reasons.push(`Winning route pays ${best.avgFeeBps} bps pool fee — higher price-band volatility.`);
  }
  if (best.hopCount >= 3) {
    mevScore += 18;
    reasons.push(`Uses ${best.hopCount} sequential hops — intermediate pools increase sandwich surface.`);
  }

  // Thin outlier pool warning
  if (outlierVenues.length > 0) {
    mevScore += 14;
    reasons.push(`Avoid naive single-pool swaps: ${outlierVenues.slice(0, 2).join(', ')} severely underpay.`);
  }

  // Few healthy venues warning
  if (okQuotes.length <= 2) {
    mevScore += 18;
    reasons.push(`Only ${okQuotes.length} venue(s) quoted this pair — shallow cross-DEX competition.`);
  }

  // Security token overlay
  if (options?.isRegulatedDenyCap) {
    mevScore += 22;
    reasons.push('Target coin has active DenyCap freeze authority — issuer can pause transfers.');
  }
  if (typeof options?.honeypotRetentionPct === 'number' && options.honeypotRetentionPct < 90) {
    mevScore += 28;
    reasons.push(`Live round-trip exit retains only ${options.honeypotRetentionPct}% — high sell-side friction.`);
  }

  const clampedScore = Math.max(0, Math.min(100, mevScore));
  const mevRisk: MevRiskLevel =
    clampedScore >= 75 ? 'CRITICAL' : clampedScore >= 50 ? 'HIGH' : clampedScore >= 28 ? 'MEDIUM' : 'LOW';

  // Dynamic slippage recommendation (tightest safe window to choke sandwich bots!)
  let rawSlippageBps = 30;
  if (best.hopCount >= 2) rawSlippageBps += 15 * (best.hopCount - 1);
  if (best.avgFeeBps >= 50) rawSlippageBps += 20;
  if (comparison.crossAggregatorDeltaPct >= 1) {
    rawSlippageBps += Math.min(150, Math.round(comparison.crossAggregatorDeltaPct * 40));
  }
  if (okQuotes.length <= 2) rawSlippageBps += 30;
  const recommendedSlippageBps = Math.max(20, Math.min(250, rawSlippageBps));
  const recommendedSlippagePct = Number((recommendedSlippageBps / 100).toFixed(2));
  const minAmountOutGuaranteed = Number((best.amountOut * (1 - recommendedSlippageBps / 10_000)).toFixed(6));

  let strategy: RouteAdvisoryReport['strategy'] = 'SINGLE_SHOT';
  let recommendedChunks = 1;
  let actionAdvice = `Use ${best.venueLabel} in 1 swap with strict ${recommendedSlippagePct}% slippage (min out: ${minAmountOutGuaranteed.toLocaleString()} ${comparison.to.symbol}).`;

  if (mevRisk === 'CRITICAL' || (typeof options?.honeypotRetentionPct === 'number' && options.honeypotRetentionPct < 60)) {
    strategy = 'CAUTION_WAIT';
    recommendedChunks = 3;
    actionAdvice = `Pause before swapping — elevated MEV/liquidity risk (${clampedScore}/100). Test a tiny amount first or split into 3+ trades.`;
  } else if (mevRisk === 'HIGH' || comparison.crossAggregatorDeltaPct >= 2.5 || best.hopCount >= 3) {
    strategy = 'SPLIT_CHUNKS';
    recommendedChunks = comparison.crossAggregatorDeltaPct >= 3 ? 4 : 2;
    actionAdvice = `Split into ${recommendedChunks} smaller swaps via ${best.venueLabel} with ${recommendedSlippagePct}% max slippage to minimize sandwich/impact loss.`;
  }

  return {
    recommendedVenue: best.venueLabel,
    recommendedSlippageBps,
    recommendedSlippagePct,
    minAmountOutGuaranteed,
    mevRisk,
    mevScore: clampedScore,
    strategy,
    recommendedChunks,
    surplusVsWorst,
    surplusVsWorstPct,
    surplusVsMedian,
    surplusVsMedianPct,
    surplusVsSecondBest,
    outlierVenues,
    reasons,
    actionAdvice,
  };
}
