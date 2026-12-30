import { describe, expect, it, vi } from 'vitest';
import {
  decodeSignedI32Bits,
  fetchCetusPositionsForWalletLive,
  normalizeCetusCoinType,
  parseCetusStatsPoolsPayload,
  resolveQuoteUsdPriceHint,
  segmentInRange,
  sharedSuiTransport,
  simulateClmmRangeVsHold,
  tickToHumanPrice,
  type CetusYieldPoolRow,
} from '@lofi-citadel/sui-engine';

const CANONICAL_USDC = '0xdba34672e30cb065b1f93e3ab55318768fd6fef66c15942c9f7cb846e2f900e7::usdc::USDC';
const CANONICAL_SUI = '0x0000000000000000000000000000000000000000000000000000000000000002::sui::SUI';

function makePoolStub(overrides: Partial<CetusYieldPoolRow> = {}): CetusYieldPoolRow {
  return {
    poolAddress: '0xpool',
    symbol: 'SUI-USDC',
    name: 'SUI-USDC',
    feeTierPct: 0.25,
    tickSpacing: 60,
    coinA: { address: CANONICAL_SUI, symbol: 'SUI', decimals: 9, balanceHuman: '1000', logoUrl: null, isTrusted: true },
    coinB: { address: CANONICAL_USDC, symbol: 'USDC', decimals: 6, balanceHuman: '1000', logoUrl: null, isTrusted: true },
    tvlUsd: 100_000,
    volume24hUsd: 50_000,
    fee24hUsd: 125,
    price: 0.55,
    currentSqrtPriceRaw: '18446744073709551616',
    activeLiquidityRaw: '9550000000000000',
    isPaused: false,
    hasVault: false,
    vaultCount: 0,
    feeAprPct: 20,
    rewardAprPct: 0,
    totalAprPct: 20,
    feeSharePct: 100,
    rewardSharePct: 0,
    rewardHeavy: false,
    aprReconciled: true,
    activeRewards: [],
    ...overrides,
  };
}

describe('Cetus Yield Truth Client & Position Reader', () => {
  it('parses decimal APRs vs length-5 percentage rewarder_apr, filters closed pools, guards vaults: null, and maps reward_coin', () => {
    const snap = parseCetusStatsPoolsPayload({
      code: 0,
      data: {
        total: 3,
        lp_list: [
          {
            symbol: 'USDC-SUI',
            fee: '0.25',
            tick_spacing: '60',
            address: '0xb8d7d9e66a60c239e7a60110efcf8de6c705580ed924d0dde141f4a0e2c90105',
            is_closed: false,
            is_vaults: true,
            vaults: [{ id: 'v1' }],
            pure_tvl_in_usd: '1771189',
            vol_in_usd_24h: '1283614',
            fee_24_h: '3332.07',
            price: '1.82',
            total_apr: '0.66813068',
            apr: { fee_apr_24h: '0.47565879' },
            rewarder_apr: ['0.5299%', '18.7173%', '0%', '0%', '0%'],
            coin_a: { symbol: 'USDC', decimals: 6, balance: '388505.87', address: '0xdba3::usdc::USDC', is_trusted: true },
            coin_b: { symbol: 'SUI', decimals: 9, balance: '2411998.47', address: '0x2::sui::SUI', is_trusted: true },
            object: {
              liquidity: '9550000000000000',
              current_sqrt_price: '24800000000000000000',
              is_pause: false,
              rewarder_manager: {
                fields: {
                  rewarders: [
                    { fields: { reward_coin: { Fields: { Name: '0000000000000000000000000000000000000000000000000000000000000002::sui::SUI' } }, emissions_per_second: '1000' } },
                    { fields: { reward_coin: { Fields: { Name: '06864a6f921804860930db6ddbe2e16acdf8504495ea7481637a1c8b9a8fe54b::cetus::CETUS' } }, emissions_per_second: '2135039823' } },
                  ],
                },
              },
            },
          },
          {
            symbol: 'CLOSED-POOL',
            address: '0xdead',
            is_closed: true,
          },
          {
            symbol: 'DEEP-SUI',
            fee: '0.25',
            address: '0xpool2',
            is_closed: false,
            is_vaults: false,
            vaults: null,
            pure_tvl_in_usd: '413565',
            total_apr: '1.03348',
            apr: { fee_apr_24h: '0.51424' },
            rewarder_apr: ['0%', '50.7897%', '1.1347%', '0%', '0%'],
            coin_a: { symbol: 'DEEP', decimals: 6 },
            coin_b: { symbol: 'SUI', decimals: 9 },
            object: {},
          },
        ],
      },
    });

    expect(snap.pools).toHaveLength(2);
    const suiPool = snap.pools[0]!;
    expect(suiPool.feeAprPct).toBeCloseTo(47.57, 1);
    expect(suiPool.rewardAprPct).toBeCloseTo(19.25, 1);
    expect(suiPool.totalAprPct).toBeCloseTo(66.81, 1);
    expect(suiPool.aprReconciled).toBe(true);
    expect(suiPool.rewardHeavy).toBe(false);
    expect(suiPool.hasVault).toBe(true);
    expect(suiPool.activeRewards.map((r) => r.symbol)).toEqual(['SUI', 'CETUS']);

    const deepPool = snap.pools[1]!;
    expect(deepPool.hasVault).toBe(false);
    expect(deepPool.rewardHeavy).toBe(true);
    expect(deepPool.fee24hUsd).toBeNull();
  });

  it('derives exact spot price from current_sqrt_price instead of skewed stats_pools.price', () => {
    const snap = parseCetusStatsPoolsPayload({
      data: {
        total: 1,
        lp_list: [
          {
            symbol: 'USDC-USDsui',
            address: '0xstable',
            is_closed: false,
            price: '66.5125', // skewed upstream field
            coin_a: { symbol: 'USDC', decimals: 6 },
            coin_b: { symbol: 'USDsui', decimals: 6 },
            object: {
              // Exact sqrt(1.0) * 2^64
              current_sqrt_price: '18446744073709551616',
            },
          },
        ],
      },
    });
    expect(snap.pools[0]!.price).toBeCloseTo(1.0, 5);
  });

  it('prevents naive 170x APR inflation by using active-L share for fee estimates', () => {
    const res = simulateClmmRangeVsHold({
      depositUsd: 10_000,
      spotPrice: 1.82,
      lowerPrice: 1.82 * 0.9,
      upperPrice: 1.82 * 1.1,
      targetPrice: 1.82,
      days: 365,
      fee24hUsd: 3288.56,
      poolActiveLiquidityRaw: '9.55e15',
      currentSqrtPriceRaw: '24800000000000000000',
      decimalsA: 6,
      decimalsB: 9,
      quoteUsdPrice: 0.55,
    });
    expect(res.valid).toBe(true);
    expect(res.feeMethod).toBe('INSTANTANEOUS_ACTIVE_L_ESTIMATE');
    // Must be nowhere near naive 934% APR ($93,400/yr)!
    expect(res.estFeeUsd!).toBeGreaterThan(0);
    expect(res.estFeeUsd!).toBeLessThan(15_000);
    expect(res.activeLiquiditySharePct!).toBeGreaterThan(0);
    expect(res.activeLiquiditySharePct!).toBeLessThan(100);
  });

  it('decodes signed I32 tick bits, restores leading 0x on Cetus NFT coin types, and guards fallback decimals + partialSample', async () => {
    expect(decodeSignedI32Bits(4294523716)).toBe(-443580);
    expect(decodeSignedI32Bits({ bits: '67260' })).toBe(67260);
    expect(
      normalizeCetusCoinType('7016aae72cfc67f2fadf55769c0a7dd54291a583b63051a5ed71081cce836ac6::sca::SCA'),
    ).toBe('0x7016aae72cfc67f2fadf55769c0a7dd54291a583b63051a5ed71081cce836ac6::sca::SCA');
    expect(tickToHumanPrice(0, 6, 9)).toBeCloseTo(0.001, 6);

    const gqlSpy = vi.spyOn(sharedSuiTransport, 'graphql').mockImplementation(async (_net, query) => {
      if (query.includes('CetusPositions')) {
        return {
          data: {
            objects: {
              pageInfo: { hasNextPage: true },
              nodes: [
                {
                  address: '0x00012bb3034377ef36d5edcdc2bdba29894cbb79d73368d4fedbcc0e4a529fff',
                  asMoveObject: {
                    contents: {
                      json: {
                        pool: '0x5f755af8da348ef9f00ad339a26e24491b99ebef7cb5431ba76432245db33db5',
                        coin_type_a: 'dba34672e30cb065b1f93e3ab55318768fd6fef66c15942c9f7cb846e2f900e7::usdc::USDC',
                        coin_type_b: '9999999999999999999999999999999999999999999999999999999999999999::unk::UNK',
                        tick_lower_index: { bits: 67260 },
                        tick_upper_index: { bits: 86820 },
                        liquidity: '252729432',
                      },
                    },
                  },
                },
                {
                  address: '0xempty',
                  asMoveObject: {
                    contents: {
                      json: {
                        pool: '0x5f755af8da348ef9f00ad339a26e24491b99ebef7cb5431ba76432245db33db5',
                        coin_type_a: '0x2::sui::SUI',
                        coin_type_b: '0x2::sui::SUI',
                        tick_lower_index: { bits: 0 },
                        tick_upper_index: { bits: 100 },
                        liquidity: '0',
                      },
                    },
                  },
                },
              ],
            },
          },
          endpoint: 'mock',
          latencyMs: 1,
        };
      }
      if (query.includes('CetusPoolsBatch')) {
        return {
          data: {
            p0: { asMoveObject: { contents: { json: { current_tick_index: { bits: 126239 }, is_pause: false } } } },
          },
          endpoint: 'mock',
          latencyMs: 1,
        };
      }
      // BatchCoinMeta: return null so unknown token hits `resolvedFrom: 'fallback'`
      return { data: {}, endpoint: 'mock', latencyMs: 1 };
    });

    const report = await fetchCetusPositionsForWalletLive('0xa2b525b3a6061b515448c72812af6efbcee34eee377cc2f97d550e61acf926cd', 'mainnet');
    gqlSpy.mockRestore();

    expect(report.status).toBe('ok');
    expect(report.partialSample).toBe(true);
    expect(report.positions).toHaveLength(2);
    expect(report.positions[0]!.status).toBe('ABOVE_RANGE');
    expect(report.positions[0]!.decimalsUnverified).toBe(true);
    expect(report.positions[0]!.lowerPrice).toBeNull();
    expect(report.positions[1]!.status).toBe('EMPTY_LIQUIDITY');
  });

  it('rejects spoofed USDC/SUI bare ticker symbols and never fabricates a $1 anchor', () => {
    const spoofUsdc = makePoolStub({
      symbol: 'MEME-USDC',
      coinA: { address: '0x1111111111111111111111111111111111111111111111111111111111111111::meme::MEME', symbol: 'MEME', decimals: 9, balanceHuman: '1', logoUrl: null, isTrusted: false },
      coinB: { address: '0xbad0000000000000000000000000000000000000000000000000000000000bad::usdc::USDC', symbol: 'USDC', decimals: 6, balanceHuman: '1', logoUrl: null, isTrusted: true },
    });
    expect(resolveQuoteUsdPriceHint(spoofUsdc, 0.55)).toEqual({ priceUsd: null, priceSource: 'unanchored' });

    const spoofSui = makePoolStub({
      symbol: 'MEME-SUI',
      coinA: { address: '0x1111111111111111111111111111111111111111111111111111111111111111::meme::MEME', symbol: 'MEME', decimals: 9, balanceHuman: '1', logoUrl: null, isTrusted: false },
      coinB: { address: '0xbad0000000000000000000000000000000000000000000000000000000000bad::sui::SUI', symbol: 'SUI', decimals: 9, balanceHuman: '1', logoUrl: null, isTrusted: true },
    });
    expect(resolveQuoteUsdPriceHint(spoofSui, 0.55)).toEqual({ priceUsd: null, priceSource: 'unanchored' });

    // Bare symbol keys inside externalUsdByCoinType must also be ignored
    expect(
      resolveQuoteUsdPriceHint(spoofUsdc, 0.55, { USDC: 1, SUI: 0.55 }),
    ).toEqual({ priceUsd: null, priceSource: 'unanchored' });
  });

  it('returns null USD outputs and UNAVAILABLE fees for untrusted or unknown quote tokens while preserving IL%', () => {
    const untrustedCanonicalUsdc = makePoolStub({
      coinA: { address: '0x1111111111111111111111111111111111111111111111111111111111111111::meme::MEME', symbol: 'MEME', decimals: 9, balanceHuman: '1', logoUrl: null, isTrusted: false },
      coinB: { address: CANONICAL_USDC, symbol: 'USDC', decimals: 6, balanceHuman: '1', logoUrl: null, isTrusted: false },
    });
    expect(resolveQuoteUsdPriceHint(untrustedCanonicalUsdc, 0.55)).toEqual({ priceUsd: null, priceSource: 'unanchored' });

    const sim = simulateClmmRangeVsHold({
      depositUsd: 1_000,
      spotPrice: 2.0,
      lowerPrice: 1.5,
      upperPrice: 2.5,
      targetPrice: 2.4,
      days: 30,
      fee24hUsd: 2_000,
      poolActiveLiquidityRaw: '9550000000000000',
      currentSqrtPriceRaw: '24800000000000000000',
      decimalsA: 6,
      decimalsB: 6,
      quoteUsdPrice: null,
    });
    expect(sim.valid).toBe(true);
    expect(sim.usdAnchored).toBe(false);
    expect(sim.priceSource).toBe('unanchored');
    expect(sim.lpValueUsd).toBeNull();
    expect(sim.holdValueUsd).toBeNull();
    expect(sim.ilUsd).toBeNull();
    expect(sim.netVsHoldUsd).toBeNull();
    expect(sim.estFeeUsd).toBeNull();
    expect(sim.activeLiquiditySharePct).toBeNull();
    expect(sim.feeMethod).toBe('UNAVAILABLE');
    expect(sim.ilPct).toBeLessThan(0);
    expect(sim.lpValueQuote).toBeGreaterThan(0);
  });

  it('prefers external USD marks over trusted stablecoin $1 par fallback (including depeg at 0.92)', () => {
    const trustedUsdcQuote = makePoolStub({
      symbol: 'TOK-USDC',
      price: 2.0,
      coinA: { address: '0x2222222222222222222222222222222222222222222222222222222222222222::tok::TOK', symbol: 'TOK', decimals: 9, balanceHuman: '200', logoUrl: null, isTrusted: false },
      coinB: { address: CANONICAL_USDC, symbol: 'USDC', decimals: 6, balanceHuman: '100', logoUrl: null, isTrusted: true },
    });
    // Without external mark or SUI hint: canonical + isTrusted falls back to par ($1.00) explicitly labeled
    expect(resolveQuoteUsdPriceHint(trustedUsdcQuote, 0.55)).toEqual({
      priceUsd: 1,
      priceSource: 'trusted_stable_par_fallback',
    });
    // On a SUI-USDC pool, live SUI hint derives USDC mark ahead of static $1 par fallback
    const suiUsdcPool = makePoolStub({ price: 0.55 });
    expect(resolveQuoteUsdPriceHint(suiUsdcPool, 0.55)).toEqual({
      priceUsd: 1,
      priceSource: 'sui_hint',
    });
    // With external mark (depegged USDC at $0.92): overrides both sui_hint and par fallback
    expect(
      resolveQuoteUsdPriceHint(suiUsdcPool, 0.55, new Map([[CANONICAL_USDC.toUpperCase(), 0.92]])),
    ).toEqual({
      priceUsd: 0.92,
      priceSource: 'external_mark',
    });
    // With coinA as trusted USDC marked at $0.92 and pool price 2.0 (coinB per USDC) -> coinB = 0.46 USD
    const usdcBase = makePoolStub({
      symbol: 'USDC-TOKEN',
      price: 2.0,
      coinA: { address: CANONICAL_USDC, symbol: 'USDC', decimals: 6, balanceHuman: '100', logoUrl: null, isTrusted: true },
      coinB: { address: '0x2222222222222222222222222222222222222222222222222222222222222222::tok::TOK', symbol: 'TOK', decimals: 9, balanceHuman: '200', logoUrl: null, isTrusted: false },
    });
    expect(resolveQuoteUsdPriceHint(usdcBase, 0.55, { [CANONICAL_USDC]: 0.92 })).toEqual({
      priceUsd: 0.46,
      priceSource: 'external_mark',
    });
  });

  it('forces estFeeUsd === 0, inRangePct === 0, and feeMethod === POOL_PAUSED when isPaused is true', () => {
    const paused = simulateClmmRangeVsHold({
      depositUsd: 5_000,
      spotPrice: 1.0,
      lowerPrice: 0.9,
      upperPrice: 1.1,
      targetPrice: 1.0,
      days: 30,
      fee24hUsd: 5_000,
      poolActiveLiquidityRaw: '9550000000000000',
      currentSqrtPriceRaw: '18446744073709551616',
      decimalsA: 6,
      decimalsB: 6,
      quoteUsdPrice: 1,
      isPaused: true,
    });
    expect(paused.valid).toBe(true);
    expect(paused.feeMethod).toBe('POOL_PAUSED');
    expect(paused.estFeeUsd).toBe(0);
    expect(paused.inRangePct).toBe(0);
    expect(paused.activeLiquiditySharePct).toBeNull();
  });

  it('computes path-based segmentInRange overlap accurately for stationary, partial, crossing, and out-of-range moves', () => {
    // Stationary half-open [lower, upper)
    expect(segmentInRange(1.0, 1.0, 0.9, 1.1)).toBe(1);
    expect(segmentInRange(0.9, 0.9, 0.9, 1.1)).toBe(1);
    expect(segmentInRange(1.1, 1.1, 0.9, 1.1)).toBe(0);
    expect(segmentInRange(0.8, 0.8, 0.9, 1.1)).toBe(0);
    // Partial exit: [1.0, 1.2] overlaps [0.9, 1.1] on [1.0, 1.1] -> 50%
    expect(segmentInRange(1.0, 1.2, 0.9, 1.1)).toBeCloseTo(0.5, 8);
    // Crossing through range: [0.8, 1.2] overlaps [0.9, 1.1] on [0.9, 1.1] -> 50%
    expect(segmentInRange(0.8, 1.2, 0.9, 1.1)).toBeCloseTo(0.5, 8);
    // Full out-of-range
    expect(segmentInRange(1.15, 1.3, 0.9, 1.1)).toBe(0);
    // Non-finite / inverted guards
    expect(segmentInRange(Number.NaN, 1.0, 0.9, 1.1)).toBe(0);
    expect(segmentInRange(1.0, 1.2, 1.1, 0.9)).toBe(0);

    const common = {
      depositUsd: 1_000,
      spotPrice: 1.0,
      lowerPrice: 0.9,
      upperPrice: 1.1,
      days: 30,
      fee24hUsd: 2_000,
      poolActiveLiquidityRaw: '9550000000000000',
      currentSqrtPriceRaw: '18446744073709551616',
      decimalsA: 6,
      decimalsB: 6,
      quoteUsdPrice: 1,
    };
    const full = simulateClmmRangeVsHold({ ...common, targetPrice: 1.0 });
    const partialExit = simulateClmmRangeVsHold({ ...common, targetPrice: 1.2 });
    const outsideMove = simulateClmmRangeVsHold({ ...common, spotPrice: 1.15, targetPrice: 1.3 });

    expect(full.inRangePct).toBe(100);
    expect(partialExit.inRangePct).toBeCloseTo(50, 1);
    expect(partialExit.estFeeUsd!).toBeGreaterThan(0);
    expect(partialExit.estFeeUsd!).toBeCloseTo(full.estFeeUsd! * 0.5, 1);
    expect(outsideMove.inRangePct).toBe(0);
    expect(outsideMove.estFeeUsd).toBe(0);
  });

  it('prevents self-liquidity double-counting with existingPositionLiquidityRaw and guards bad numeric inputs & tick alignment', () => {
    const baseInput = {
      depositUsd: 1_000,
      spotPrice: 1.0,
      lowerPrice: 0.9,
      upperPrice: 1.1,
      targetPrice: 1.0,
      days: 10,
      fee24hUsd: 100,
      currentSqrtPriceRaw: '18446744073709551616',
      decimalsA: 6,
      decimalsB: 6,
      quoteUsdPrice: 1,
    };
    // Measure exact raw liquidity for this deposit first
    const baseline = simulateClmmRangeVsHold({ ...baseInput, poolActiveLiquidityRaw: '100000000000' });
    expect(baseline.activeLiquiditySharePct).not.toBeNull();
    // If the entire pool equals the position's own liquidity, deducting it leaves others = 0 => 100% share (never 50%!)
    const s0 = Math.sqrt(1.0);
    const sa = Math.sqrt(0.9);
    const sb = Math.sqrt(1.1);
    const humanL = 1_000 / (2 * s0 - sa - 1.0 / sb);
    const ownRawL = String(Math.floor(humanL * 1e6));
    const soleLp = simulateClmmRangeVsHold({
      ...baseInput,
      poolActiveLiquidityRaw: ownRawL,
      existingPositionLiquidityRaw: ownRawL,
    });
    expect(soleLp.feeMethod).toBe('INSTANTANEOUS_ACTIVE_L_ESTIMATE');
    expect(soleLp.activeLiquiditySharePct).toBeCloseTo(100, 3);
    expect(soleLp.estFeeUsd).toBeCloseTo(1_000, 1);

    // Reject existing > poolActive
    const impossible = simulateClmmRangeVsHold({
      ...baseInput,
      poolActiveLiquidityRaw: '1000',
      existingPositionLiquidityRaw: '1001',
    });
    expect(impossible.feeMethod).toBe('UNAVAILABLE');
    expect(impossible.estFeeUsd).toBeNull();
    expect(impossible.activeLiquiditySharePct).toBeNull();

    // Guard NaN, Infinity, negative fee24hUsd, and zero/negative pool liquidity
    expect(simulateClmmRangeVsHold({ ...baseInput, depositUsd: Number.POSITIVE_INFINITY, poolActiveLiquidityRaw: '1000' }).valid).toBe(false);
    expect(simulateClmmRangeVsHold({ ...baseInput, targetPrice: Number.NaN, poolActiveLiquidityRaw: '1000' }).valid).toBe(false);
    expect(simulateClmmRangeVsHold({ ...baseInput, fee24hUsd: -50, poolActiveLiquidityRaw: '1000000000' }).feeMethod).toBe('UNAVAILABLE');
    expect(simulateClmmRangeVsHold({ ...baseInput, poolActiveLiquidityRaw: '0' }).feeMethod).toBe('UNAVAILABLE');
    expect(simulateClmmRangeVsHold({ ...baseInput, poolActiveLiquidityRaw: '-100' }).feeMethod).toBe('UNAVAILABLE');

    // tickSpacing outward alignment keeps effectiveUpperPrice > effectiveLowerPrice and snaps to spacing multiples
    const aligned = simulateClmmRangeVsHold({
      ...baseInput,
      lowerPrice: 0.9999,
      upperPrice: 1.0001,
      poolActiveLiquidityRaw: '100000000000',
      tickSpacing: 60,
    });
    expect(aligned.valid).toBe(true);
    expect(aligned.alignedTickLower).not.toBeNull();
    expect(aligned.alignedTickUpper).not.toBeNull();
    expect(aligned.alignedTickLower! % 60 === 0).toBe(true);
    expect(aligned.alignedTickUpper! % 60 === 0).toBe(true);
    expect(aligned.effectiveUpperPrice).toBeGreaterThan(aligned.effectiveLowerPrice);
    expect(aligned.effectiveLowerPrice).toBeLessThanOrEqual(0.9999);
    expect(aligned.effectiveUpperPrice).toBeGreaterThanOrEqual(1.0001);
  });
});
