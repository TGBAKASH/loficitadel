import { describe, expect, it } from 'vitest';
import * as fc from 'fast-check';
import { computeMarginLiquidationLevels } from '@lofi-citadel/sui-engine';

describe('Property-Based Fuzzing — DeepBook Margin Liquidation Math (fast-check)', () => {
  it('satisfies exact DeepBook risk-ratio equation for 10,000 randomized long/short positions', () => {
    fc.assert(
      fc.property(
        fc.double({ min: 10, max: 100_000, noNaN: true, noDefaultInfinity: true }),
        fc.double({ min: 0, max: 100_000, noNaN: true, noDefaultInfinity: true }),
        fc.double({ min: 10, max: 100_000, noNaN: true, noDefaultInfinity: true }),
        fc.double({ min: 1.05, max: 1.3, noNaN: true, noDefaultInfinity: true }),
        fc.boolean(),
        (baseOrDebt, quoteAsset, debt, rLiq, isLong) => {
          const quotePriceUsd = 1;
          const state = isLong
            ? {
                marginManagerId: '0xlong',
                poolId: '0xpool',
                baseAsset: baseOrDebt,
                quoteAsset,
                baseDebt: 0,
                quoteDebt: debt,
                riskRatio: 1.5,
              }
            : {
                marginManagerId: '0xshort',
                poolId: '0xpool',
                baseAsset: 0,
                quoteAsset: baseOrDebt + quoteAsset,
                baseDebt: debt,
                quoteDebt: 0,
                riskRatio: 1.5,
              };

          const res = computeMarginLiquidationLevels([state], {
            liquidationRiskRatio: rLiq,
            quotePriceUsd,
            spotPriceUsd: 2.0,
            bucketSizeUsd: 0.0001,
            minNotionalUsd: 0.01,
          });

          for (const pt of res.points) {
            expect(Number.isFinite(pt.liquidationPrice)).toBe(true);
            expect(pt.liquidationPrice).toBeGreaterThan(0);
            expect(pt.side).toBe(isLong ? 'long' : 'short');
            expect(pt.provenance).toBe('estimated_liquidation_level');

            // Substitute P_liq back into asset_value / debt_value and assert == R_liq
            const p = pt.liquidationPrice;
            const assetVal = state.baseAsset * p + state.quoteAsset * quotePriceUsd;
            const debtVal = state.baseDebt * p + state.quoteDebt * quotePriceUsd;
            const ratio = assetVal / debtVal;
            expect(Math.abs(ratio - rLiq)).toBeLessThan(0.01);
          }
        },
      ),
      { numRuns: 10000 },
    );
  });

  it('never emits NaN, Infinity, or negative liquidation prices under extreme degenerate inputs', () => {
    fc.assert(
      fc.property(
        fc.double({ min: 0, max: 1e9, noNaN: true, noDefaultInfinity: true }),
        fc.double({ min: 0, max: 1e9, noNaN: true, noDefaultInfinity: true }),
        fc.double({ min: 0, max: 1e9, noNaN: true, noDefaultInfinity: true }),
        fc.double({ min: 0, max: 1e9, noNaN: true, noDefaultInfinity: true }),
        fc.double({ min: 1.01, max: 2.0, noNaN: true, noDefaultInfinity: true }),
        (baseAsset, quoteAsset, baseDebt, quoteDebt, rLiq) => {
          const res = computeMarginLiquidationLevels(
            [{ marginManagerId: '0xedge', poolId: '0xpool', baseAsset, quoteAsset, baseDebt, quoteDebt, riskRatio: 1 }],
            { liquidationRiskRatio: rLiq, quotePriceUsd: 1, spotPriceUsd: 1, minNotionalUsd: 0 },
          );
          for (const pt of res.points) {
            expect(Number.isFinite(pt.liquidationPrice)).toBe(true);
            expect(pt.liquidationPrice).toBeGreaterThan(0);
          }
        },
      ),
      { numRuns: 5000 },
    );
  });
});
