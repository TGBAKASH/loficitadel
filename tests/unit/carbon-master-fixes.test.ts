import { describe, expect, it } from 'vitest';
import {
  buildOhlcvCandlesFromTrades,
  buildOfficialDexSwapUrl,
  isSpoofedLiquidityPool,
  parseScallopMarketRisk,
} from '../../packages/sui-engine/src/index.js';

describe('GLACIER Carbon Master Fixes — Regression Suite', () => {
  it('buildOhlcvCandlesFromTrades buckets by SECONDS (not ms — prevents 3.47-day single-candle bug)', () => {
    const baseMs = 1_700_000_000_000;
    const trades = [
      { tradeId: '1', digest: 'd1', price: 1.0, baseVolume: 10, quoteVolume: 10, side: 'buy' as const, timestampMs: baseMs, takerFee: 0, makerFee: 0 },
      { tradeId: '2', digest: 'd2', price: 1.2, baseVolume: 15, quoteVolume: 18, side: 'buy' as const, timestampMs: baseMs + 6 * 60_000, takerFee: 0, makerFee: 0 },
      { tradeId: '3', digest: 'd3', price: 1.1, baseVolume: 20, quoteVolume: 22, side: 'sell' as const, timestampMs: baseMs + 12 * 60_000, takerFee: 0, makerFee: 0 },
    ];
    const candles5m = buildOhlcvCandlesFromTrades(trades, 300);
    expect(candles5m.length).toBe(3);
    expect(candles5m[0]!.close).toBe(1.0);
    expect(candles5m[1]!.close).toBe(1.2);
    expect(candles5m[2]!.close).toBe(1.1);
  });

  it('isSpoofedLiquidityPool blocks $157M CYRO-style single-sided illusions without blocking real pools', () => {
    expect(isSpoofedLiquidityPool(157_000_000, 38)).toBe(true);
    expect(isSpoofedLiquidityPool(500_000, 10)).toBe(true);
    expect(isSpoofedLiquidityPool(12_900, 9_900)).toBe(false);
    expect(isSpoofedLiquidityPool(2_500_000, 450_000)).toBe(false);
  });

  it('parseScallopMarketRisk normalizes live Scallop API pools cleanly', () => {
    const parsed = parseScallopMarketRisk({
      tvl: 5_569_012,
      updatedAt: '2026-12-27T14:15:02Z',
      pools: [
        {
          symbol: 'USDC',
          coinType: '0xdba3::usdc::USDC',
          coinPrice: 1.0,
          supplyCoin: 1_000_000,
          borrowCoin: 720_000,
          supplyApy: 0.042,
          borrowApy: 0.068,
          utilizationRate: 0.72,
        },
      ],
      collaterals: [
        {
          symbol: 'USDC',
          coinType: '0xdba3::usdc::USDC',
          collateralFactor: 0.85,
          liquidationFactor: 0.9,
          liquidationPenalty: 0.05,
        },
      ],
    });
    expect(parsed.totalTvlUsd).toBe(5_569_012);
    expect(parsed.pools).toHaveLength(1);
    expect(parsed.pools[0]!.utilizationPct).toBe(72);
    expect(parsed.pools[0]!.borrowApyPct).toBe(6.8);
    expect(parsed.pools[0]!.collateralFactorPct).toBe(85);
    expect(parsed.pools[0]!.liquidationFactorPct).toBe(90);
  });

  it('buildOfficialDexSwapUrl supports Magma and Momentum official venues', () => {
    const magma = buildOfficialDexSwapUrl('magma', '0x2::sui::SUI', '0xdba3::usdc::USDC');
    expect(magma.label).toBe('Magma');
    expect(magma.url).toBe('https://app.magmafinance.io/swap');

    const mmt = buildOfficialDexSwapUrl('momentum', '0x2::sui::SUI', '0xdba3::usdc::USDC');
    expect(mmt.label).toBe('Momentum');
    expect(mmt.url).toBe('https://app.mmt.finance/trade');
  });
});
