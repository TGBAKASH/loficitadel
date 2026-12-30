import { describe, expect, it } from 'vitest';
import * as fc from 'fast-check';
import { simulateClmmRangeVsHold } from '@lofi-citadel/sui-engine';

describe('CLMM Range vs HOLD property tests (fast-check)', () => {
  it('enforces LP <= HOLD, zero IL at P1=P0, zero fees out of range, and active-L share in [0, 1)', () => {
    fc.assert(
      fc.property(
        fc.double({ min: 100, max: 100_000, noNaN: true, noDefaultInfinity: true }),
        fc.double({ min: 0.05, max: 200, noNaN: true, noDefaultInfinity: true }),
        fc.double({ min: 0.05, max: 0.8, noNaN: true, noDefaultInfinity: true }),
        fc.double({ min: 0.1, max: 2.0, noNaN: true, noDefaultInfinity: true }),
        fc.double({ min: 0.2, max: 3.5, noNaN: true, noDefaultInfinity: true }),
        (depositUsd, spotPrice, lowFrac, upExtra, targetMult) => {
          const lowerPrice = spotPrice * (1 - lowFrac);
          const upperPrice = spotPrice * (1 + upExtra);
          const targetPrice = spotPrice * targetMult;

          const res = simulateClmmRangeVsHold({
            depositUsd,
            spotPrice,
            lowerPrice,
            upperPrice,
            targetPrice,
            days: 30,
            fee24hUsd: 2_500,
            poolActiveLiquidityRaw: '9.55e15',
            currentSqrtPriceRaw: '24800000000000000000',
            decimalsA: 6,
            decimalsB: 9,
            quoteUsdPrice: 1,
          });

          expect(res.valid).toBe(true);
          expect(Number.isFinite(res.lpValueUsd)).toBe(true);
          expect(Number.isFinite(res.holdValueUsd)).toBe(true);
          expect(Number.isFinite(res.ilUsd)).toBe(true);
          // Concavity invariant: ex-fee LP value never beats HOLD (allow 0.05 USD rounding tolerance)
          expect(res.lpValueUsd).toBeLessThanOrEqual(res.holdValueUsd + 0.05);
          if (res.targetStatus !== 'IN_RANGE' && res.inRangePct === 0) {
            expect(res.estFeeUsd).toBe(0);
          }
          if (res.activeLiquiditySharePct !== null) {
            expect(res.activeLiquiditySharePct).toBeGreaterThanOrEqual(0);
            expect(res.activeLiquiditySharePct).toBeLessThan(100);
          }
        },
      ),
      { numRuns: 300 },
    );

    const zeroMove = simulateClmmRangeVsHold({
      depositUsd: 1_000,
      spotPrice: 2.0,
      lowerPrice: 1.5,
      upperPrice: 2.5,
      targetPrice: 2.0,
      quoteUsdPrice: 1,
    });
    expect(zeroMove.ilUsd).not.toBeNull();
    expect(Math.abs(zeroMove.ilUsd!)).toBeLessThanOrEqual(0.01);
    expect(zeroMove.inRangePct).toBe(100);
  });
});
