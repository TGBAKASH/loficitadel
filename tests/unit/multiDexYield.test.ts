import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  parseBluefinPools,
  parseCetusDlmmPools,
  parseMomentumPools,
  parseTurbosPools,
} from '@lofi-citadel/sui-engine';
import worker from '../../apps/web/worker/index.js';

describe('Phase-2 Multi-DEX Yield Truth Parsers', () => {
  it('parses Cetus DLMM decimal ratios (x100) and vault flags', () => {
    const rows = parseCetusDlmmPools({
      data: {
        list: [
          {
            pool: '0x64e590b0e4d4f7dfc7ae9fae8e9983cd80ad83b658d8499bf550a9d4f6667076',
            baseFeeRate: 0.004,
            coinA: { symbol: 'USDC', coinType: '0x1::usdc::USDC' },
            coinB: { symbol: 'SUI', coinType: '0x2::sui::SUI' },
            tvl: '155972.12',
            totalApr: '1.0112',
            vault: { id: '0xabc', display: true },
            stats: [{ dateType: '24H', vol: '75353.76', fee: '317.45', apr: '0.4084' }],
            miningRewarders: [
              { symbol: 'CETUS', apr: '0.1083' },
              { symbol: 'SUI', apr: '0.4945' },
            ],
          },
        ],
      },
    });
    expect(rows).toHaveLength(1);
    expect(rows[0]!.symbol).toBe('USDC-SUI');
    expect(rows[0]!.feeTierPct).toBeCloseTo(0.4, 3);
    expect(rows[0]!.feeAprPct).toBeCloseTo(40.84, 1);
    expect(rows[0]!.rewardAprPct).toBeCloseTo(60.28, 1);
    expect(rows[0]!.rewardHeavy).toBe(true);
    expect(rows[0]!.hasVault).toBe(true);
    expect(rows[0]!.activeRewardSymbols).toEqual(['CETUS', 'SUI']);
  });

  it('parses Bluefin % strings directly and excludes paused pools', () => {
    const rows = parseBluefinPools([
      {
        address: '0x111',
        symbol: 'SUI/USDC',
        feeRate: '0.1750',
        is_paused: false,
        tvl: '500000',
        day: { volume: '368384', fee: '644.67', apr: { feeApr: '103.66', rewardApr: '57.10', total: '160.76' } },
      },
      {
        address: '0x222',
        symbol: 'OLD/USDC',
        feeRate: '0.30',
        is_paused: true,
        tvl: '999999',
        day: { apr: { feeApr: '1', rewardApr: '0', total: '1' } },
      },
    ]);
    expect(rows).toHaveLength(1);
    expect(rows[0]!.symbol).toBe('SUI-USDC');
    expect(rows[0]!.feeAprPct).toBeCloseTo(103.66, 2);
    expect(rows[0]!.rewardAprPct).toBeCloseTo(57.1, 2);
    expect(rows[0]!.totalAprPct).toBeCloseTo(160.76, 2);
  });

  it('parses Turbos ppm fee and active emissions only', () => {
    const rows = parseTurbosPools({
      result: [
        {
          pool_id: '0x7700',
          unlocked: true,
          fee: '100',
          coin_symbol_a: 'USDT',
          coin_symbol_b: 'USDC',
          liquidity_usd: 5777.81,
          volume_24h_usd: 126112.69,
          fee_24h_usd: 12.62,
          fee_apr: 79.71,
          reward_apr: 0,
          apr: 79.71,
          is_vault: true,
          reward_infos: [
            { vault_coin_type: '0x2::sui::SUI', emissions_per_second: '0' },
            { vault_coin_type: '0x5::turbos::TURBOS', emissions_per_second: '150' },
          ],
        },
      ],
    });
    expect(rows[0]!.feeTierPct).toBeCloseTo(0.01, 4);
    expect(rows[0]!.feeAprPct).toBeCloseTo(79.71, 2);
    expect(rows[0]!.hasVault).toBe(true);
    expect(rows[0]!.activeRewardSymbols).toEqual(['TURBOS']);
  });

  it('parses Momentum pools and zeros rewards when all rewarders have ended', () => {
    const rows = parseMomentumPools({
      data: [
        {
          poolId: '0x455c',
          isDeprecated: false,
          tokenXType: '0x2::sui::SUI',
          tokenYType: '0xdba3::usdc::USDC',
          lpFeesPercent: '0.1750',
          tvl: '1000000',
          volume24h: '100000',
          fees24h: '175',
          apy: '15.0',
          rewarders: [{ coin_type: '0x2::sui::SUI', hasEnded: true }],
        },
        {
          poolId: '0x9999',
          isDeprecated: false,
          tokenXType: '0x2::sui::SUI',
          tokenYType: '0xdeep::deep::DEEP',
          lpFeesPercent: '0.25',
          tvl: '500000',
          volume24h: '50000',
          fees24h: '100',
          apy: '20.0',
          rewarders: [{ coin_type: '0xdeep::deep::DEEP', hasEnded: false }],
        },
      ],
    });
    expect(rows[0]!.rewardAprPct).toBe(0);
    expect(rows[0]!.feeAprPct).toBeCloseTo(6.3875, 2);
    expect(rows[1]!.rewardAprPct).toBeGreaterThan(10);
    expect(rows[1]!.activeRewardSymbols).toEqual(['DEEP']);
  });
});

describe('Worker /api/edge/intel/multi-dex-yield', () => {
  afterEach(() => vi.restoreAllMocks());

  it('rejects unknown venue with 400 and gracefully aggregates partial success', async () => {
    const env = { ASSETS: { fetch: async () => new Response('', { status: 404 }) } };
    const bad = await worker.fetch(new Request('https://example.workers.dev/api/edge/intel/multi-dex-yield?venue=invalid'), env);
    expect(bad.status).toBe(400);

    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
      const u = String(input);
      if (u.includes('bluefin.io')) {
        return new Response(
          JSON.stringify([
            { address: '0xbf1', symbol: 'SUI/USDC', feeRate: '0.175', is_paused: false, tvl: '1000000', day: { volume: '500000', fee: '800', apr: { feeApr: '29.2', rewardApr: '10.0', total: '39.2' } } },
          ]),
          { status: 200 },
        );
      }
      return new Response('upstream error', { status: 502 });
    }));

    const res = await worker.fetch(new Request('https://example.workers.dev/api/edge/intel/multi-dex-yield?venue=all'), env);
    expect(res.status).toBe(200);
    const json = (await res.json()) as { venuesOk: string[]; venuesFailed: string[]; pools: Array<{ venue: string }> };
    expect(json.venuesOk).toEqual(['bluefin']);
    expect(json.venuesFailed).toHaveLength(3);
    expect(json.pools).toHaveLength(1);
  });
});
