import { describe, expect, it, vi } from 'vitest';
import {
  decodeSignedI32Bits,
  fetchCetusPositionsForWalletLive,
  normalizeCetusCoinType,
  parseCetusStatsPoolsPayload,
  sharedSuiTransport,
  simulateClmmRangeVsHold,
  tickToHumanPrice,
} from '@lofi-citadel/sui-engine';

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
});
