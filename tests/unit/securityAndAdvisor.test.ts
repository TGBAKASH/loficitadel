import { describe, expect, it } from 'vitest';
import {
  analyzeMultiDexRouteSafety,
  type MultiDexComparisonResult,
} from '@lofi-citadel/sui-engine';
import { evaluateUrlRulesServer } from '@lofi-citadel/edge-intel';
import { classifyUniversalInput } from '../../apps/web/src/lib/universalInput';

const BASE_ROUTE: MultiDexComparisonResult = {
  live: true,
  dataOrigin: 'LIVE_MAINNET',
  from: { symbol: 'SUI', coinType: '0x2::sui::SUI', decimals: 9 },
  to: { symbol: 'LOFI', coinType: '0xf22d::LOFI::LOFI', decimals: 9 },
  amountIn: 10,
  bestVenue: 'Aftermath SOR',
  bestAmountOut: 1185,
  worstAmountOut: 330,
  spreadSavingsPct: 259,
  crossAggregatorDeltaPct: 0.05,
  quotes: [
    { venueId: 'aftermath', venueLabel: 'Aftermath SOR', source: 'aftermath_sor', ok: true, amountOut: 1185, effectivePrice: 118.5, avgFeeBps: 25, gasEstimateSui: 0.003, hopCount: 1, protocolsUsed: ['CETUS'], hops: [], latencyMs: 120, isBest: true },
    { venueId: 'cetus', venueLabel: 'Cetus', source: 'cetus_v3', ok: true, amountOut: 1184, effectivePrice: 118.4, avgFeeBps: 25, gasEstimateSui: 0.003, hopCount: 1, protocolsUsed: ['CETUS'], hops: [], latencyMs: 110, isBest: false },
    { venueId: 'turbos', venueLabel: 'Turbos', source: 'cetus_v3', ok: true, amountOut: 1170, effectivePrice: 117, avgFeeBps: 100, gasEstimateSui: 0.003, hopCount: 1, protocolsUsed: ['TURBOS'], hops: [], latencyMs: 115, isBest: false },
    { venueId: 'flowx', venueLabel: 'FlowX', source: 'cetus_v3', ok: true, amountOut: 330, effectivePrice: 33, avgFeeBps: 30, gasEstimateSui: 0.003, hopCount: 1, protocolsUsed: ['FLOWX'], hops: [], latencyMs: 100, isBest: false },
  ],
  queriedAtMs: Date.now(),
};

describe('Website URL Phishing & Look-Alike Scanner', () => {
  it('recognizes official Sui & Lofi domains as OFFICIAL', () => {
    const cetus = evaluateUrlRulesServer('https://app.cetus.zone/swap').result;
    const lofi = evaluateUrlRulesServer('https://www.lofitheyeti.com').result;
    expect(cetus.verdict).toBe('OFFICIAL');
    expect(cetus.isOfficialTrusted).toBe(true);
    expect(lofi.verdict).toBe('OFFICIAL');
  });

  it('catches fake subdomains, typosquats, @-spoofing, punycode, raw IP, and javascript: schemes', () => {
    expect(evaluateUrlRulesServer('https://cetus.zone.claim-airdrop.xyz/connect-wallet').result.verdict).toBe('PHISHING_RISK');
    expect(evaluateUrlRulesServer('https://cetuz.zone/swap').result.verdict).toBe('PHISHING_RISK');
    expect(evaluateUrlRulesServer('https://cetus.zone@evil.com/drain').result.verdict).toBe('PHISHING_RISK');
    expect(evaluateUrlRulesServer('https://xn--ctus-loa.zone/').result.verdict).toBe('PHISHING_RISK');
    expect(evaluateUrlRulesServer('http://185.220.101.4/wallet').result.verdict).toBe('PHISHING_RISK');
    expect(evaluateUrlRulesServer('javascript:alert(1)').result.verdict).toBe('PHISHING_RISK');
  });
});

describe('Multi-DEX Route Advisor, MEV & Surplus Proof', () => {
  it('computes surplus proof, outlier detection, and tight slippage recommendation on healthy live spread', () => {
    const adv = analyzeMultiDexRouteSafety(BASE_ROUTE);
    expect(adv.recommendedVenue).toBe('Aftermath SOR');
    expect(adv.surplusVsWorst).toBe(855);
    expect(adv.outlierVenues.some((v) => v.includes('FlowX'))).toBe(true);
    expect(adv.recommendedSlippageBps).toBeGreaterThanOrEqual(20);
    expect(adv.recommendedSlippageBps).toBeLessThanOrEqual(100);
    expect(adv.minAmountOutGuaranteed).toBeLessThan(1185);
    expect(adv.minAmountOutGuaranteed).toBeGreaterThan(1170);
  });

  it('escalates to SPLIT_CHUNKS / CAUTION_WAIT on high cross-aggregator divergence or honeypot risk', () => {
    const advDiv = analyzeMultiDexRouteSafety({
      ...BASE_ROUTE,
      crossAggregatorDeltaPct: 4.5,
      quotes: BASE_ROUTE.quotes.map((q) => (q.isBest ? { ...q, hopCount: 3 } : q)),
    });
    expect(advDiv.strategy === 'SPLIT_CHUNKS' || advDiv.strategy === 'CAUTION_WAIT').toBe(true);
    expect(advDiv.mevScore).toBeGreaterThanOrEqual(50);

    const advReg = analyzeMultiDexRouteSafety(BASE_ROUTE, {
      isRegulatedDenyCap: true,
      honeypotRetentionPct: 50,
    });
    expect(advReg.strategy).toBe('CAUTION_WAIT');
    expect(advReg.mevRisk).toBe('HIGH');
  });
});

describe('Universal Input Classifier', () => {
  it('classifies URLs, coin types, hex addresses/packages, and tx digests cleanly', () => {
    expect(classifyUniversalInput('https://www.lofitheyeti.com')).toBe('url');
    expect(classifyUniversalInput('cetus.zone.evil.xyz')).toBe('url');
    expect(classifyUniversalInput('0x2::sui::SUI')).toBe('coin_type');
    expect(classifyUniversalInput('0x116b99aef1f7f187ebe8d7a7a007befc6e1ba7f125aaa99407eec37f080fdba6')).toBe('hex_id');
    expect(classifyUniversalInput('77uUh65vAmKvEggRPAmJquu1SXcCdwiK3pj9mUS8qYn')).toBe('tx_digest');
  });
});
