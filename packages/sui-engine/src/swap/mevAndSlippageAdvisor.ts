import type { MultiDexComparisonResult } from '../live/multiDexRouter.js';

/**
 * Dynamic Slippage, Liquidity-Depth & MEV Execution Advisor (`mevAndSlippageAdvisor.ts`).
 * Computes real execution recommendations from live aggregator quotes and pool depth.
 */

export interface SwapExecutionAdvisory {
  readonly recommendedSlippageBps: number;
  readonly executionStyle: 'market_single' | 'split_tranches' | 'deepbook_limit' | 'caution_thin_liq';
  readonly headline: string;
  readonly detail: string;
  readonly impactVsLiqPct: number;
  readonly suggestedTranches: number;
}

export function analyzeSwapExecutionRisk(input: {
  route: MultiDexComparisonResult;
  tradeUsd?: number;
  totalPoolLiquidityUsd?: number;
  volatility24hPct?: number;
  hasDeepBookDirectPool?: boolean;
}): SwapExecutionAdvisory {
  const tradeUsd = Math.max(0, input.tradeUsd ?? 0);
  const liqUsd = Math.max(0, input.totalPoolLiquidityUsd ?? 0);
  const vol = Math.abs(input.volatility24hPct ?? 0);
  const impactVsLiqPct = liqUsd > 0 && tradeUsd > 0 ? Number(((tradeUsd / liqUsd) * 100).toFixed(2)) : 0;
  const best = input.route.quotes.find((q) => q.isBest);
  const deviation = best?.deviationPct ?? 0;
  const crossDelta = input.route.crossAggregatorDeltaPct;

  let recommendedSlippageBps = 50;
  if (vol >= 20 || deviation >= 1.2) recommendedSlippageBps = 150;
  else if (vol >= 8 || deviation >= 0.4) recommendedSlippageBps = 80;
  else if (input.route.from.category === 'stable' && input.route.to.category === 'stable') {
    recommendedSlippageBps = 15;
  }

  if (impactVsLiqPct >= 5 || deviation >= 3.0) {
    return {
      recommendedSlippageBps: Math.max(recommendedSlippageBps, 200),
      executionStyle: input.hasDeepBookDirectPool ? 'deepbook_limit' : 'split_tranches',
      headline: input.hasDeepBookDirectPool
        ? 'Prefer DeepBook Post-Only Limit Order or Split Execution'
        : 'Large Order vs Pool Depth — Split into Tranches',
      detail: `Price impact (${deviation.toFixed(2)}%) or size/liquidity ratio (${impactVsLiqPct.toFixed(1)}%) is elevated. Splitting across 3 tranches saves output vs a single market fill.`,
      impactVsLiqPct,
      suggestedTranches: 3,
    };
  }

  if (crossDelta >= 3.0) {
    return {
      recommendedSlippageBps: 100,
      executionStyle: 'caution_thin_liq',
      headline: 'Cross-Aggregator Divergence Detected',
      detail: `Cetus v3 and Aftermath SOR differ by ${crossDelta.toFixed(2)}%. Verify pool liquidity and inspect Move caps before confirming.`,
      impactVsLiqPct,
      suggestedTranches: 2,
    };
  }

  return {
    recommendedSlippageBps,
    executionStyle: 'market_single',
    headline: 'Clean Market Execution Conditions',
    detail: `Tight cross-aggregator agreement (${crossDelta.toFixed(2)}% delta) and healthy depth for single-PTB execution.`,
    impactVsLiqPct,
    suggestedTranches: 1,
  };
}
