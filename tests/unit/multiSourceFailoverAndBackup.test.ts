import { describe, expect, it, vi } from 'vitest';
import worker, {
  GlacierRateLimiterDO,
  _resetEdgeCircuitBreakersForTests,
  _resetEdgeRateLimiterForTests,
  type Env,
} from '../../apps/web/worker/index.js';
import {
  extractGenericTypeArgs,
  fetchBackupOhlcv,
  normalizeSwapsToGeckoTrades,
  parseOnChainPoolSwapTransactions,
  synthesizeOhlcvFromSwaps,
} from '../../apps/web/worker/onchainPoolSwaps.js';
import { SuiTransportPool } from '@lofi-citadel/sui-engine';

const SUI_NORM = '0x0000000000000000000000000000000000000000000000000000000000000002::sui::sui';
const LOFI_CT = '0xf22da9a24ad027cccb5f2d496cbe91de953d363513db08a3a734d361c7c17503::LOFI::LOFI';
const LOFI_POOL = '0xd6918afa64d432b84b48088d165b0dda0b7459463a7d66365f7ff890cae22d2d';
const FAKE_POOL = '0x000000000000000000000000000000000000000000000000000000000000beef';

function makeEnv(): Env {
  const store = new Map<string, string>();
  return {
    ASSETS: { fetch: async () => new Response('ok', { status: 200 }) },
    GLACIER_KV: {
      get: async (k) => store.get(k) ?? null,
      put: async (k, v) => {
        store.set(k, v);
      },
    },
    BUILD_VERSION: 'test-backup',
  };
}

describe('Multi-source failover, Tier-0 anti-copycat & global Durable Object rate limiter', () => {
  it('parses nested generic pool type arguments accurately', () => {
    const args = extractGenericTypeArgs(
      '0x1eab::pool::Pool<0x2::coin::Coin<0x2::sui::SUI>, 0xdba3::usdc::USDC>',
    );
    expect(args).toHaveLength(2);
    expect(args[0]).toBe('0x2::coin::Coin<0x2::sui::SUI>');
    expect(args[1]).toBe('0xdba3::usdc::USDC');
  });

  it('decodes Cetus atob, Momentum is_buy, and Turbos a_to_b on-chain swaps honestly and skips unpriced quotes', () => {
    const poolType = `0x1eabed72c53feb3805120a081dc15963c204dc8d091542592abaf7a35689b2fb::pool::Pool<${LOFI_CT}, 0x2::sui::SUI>`;
    const txNodes = [
      {
        digest: 'DigestSell1',
        effects: {
          status: 'SUCCESS',
          timestamp: '2026-12-30T10:00:00.000Z',
          events: {
            nodes: [
              {
                contents: {
                  type: { repr: '0x1eabed72c53feb3805120a081dc15963c204dc8d091542592abaf7a35689b2fb::pool::SwapEvent' },
                  json: { pool: LOFI_POOL, atob: true, amount_in: '1000000000000', amount_out: '10000000000' }, // 1000 LOFI -> 10 SUI
                },
              },
            ],
          },
        },
      },
      {
        digest: 'DigestBuy1',
        effects: {
          status: 'SUCCESS',
          timestamp: '2026-12-30T10:05:00.000Z',
          events: {
            nodes: [
              {
                contents: {
                  type: { repr: '0x0c6b6b0ec858d76381f7f5f787eb8cd6479d65df24ca6f726e9ae246d4ace339::pool::SwapExecutedV2' },
                  json: { pool_id: LOFI_POOL, is_buy: true, amount_in: '15000000000', amount_out: '1400000000000' }, // 15 SUI -> 1400 LOFI
                },
              },
            ],
          },
        },
      },
    ];

    const unpriced = parseOnChainPoolSwapTransactions(LOFI_POOL, poolType, txNodes, new Map());
    expect(unpriced.totalTradesSampled).toBe(0);

    const parsed = parseOnChainPoolSwapTransactions(
      LOFI_POOL,
      poolType,
      txNodes,
      new Map([[SUI_NORM, 0.56]]),
    );
    expect(parsed.totalTradesSampled).toBe(2);
    expect(parsed.buyVolumeUsd).toBeCloseTo(8.4, 2);
    expect(parsed.sellVolumeUsd).toBeCloseTo(5.6, 2);
    expect(parsed.netInflowUsd).toBeCloseTo(2.8, 2);

    const geckoTrades = normalizeSwapsToGeckoTrades(parsed);
    expect(geckoTrades.source).toBe('sui_graphql_onchain');
    expect(geckoTrades.data).toHaveLength(2);
    const candles = synthesizeOhlcvFromSwaps(parsed.swaps, '1h');
    expect(candles).toHaveLength(1);
    expect(candles[0]![5]).toBeCloseTo(14.0, 2);
  });

  it('uses quote decimals for Momentum/DeepBook is_buy=true even when quote is coinA (USDC/SUI 6 vs 9 dec)', () => {
    const USDC_CT = '0xdba34672e30cb065b1f93e3ab55318768fd6fef66c15942c9f7cb846e2f900e7::usdc::USDC';
    const USDC_NORM = '0xdba34672e30cb065b1f93e3ab55318768fd6fef66c15942c9f7cb846e2f900e7::usdc::usdc';
    const poolType = `0x0c6b6b0ec858d76381f7f5f787eb8cd6479d65df24ca6f726e9ae246d4ace339::pool::Pool<${USDC_CT}, 0x2::sui::SUI>`;
    const parsed = parseOnChainPoolSwapTransactions(
      LOFI_POOL,
      poolType,
      [
        {
          digest: 'DigestMomentumBuy',
          effects: {
            status: 'SUCCESS',
            timestamp: '2026-12-30T10:10:00.000Z',
            events: {
              nodes: [
                {
                  contents: {
                    type: {
                      repr: `0x0c6b6b0ec858d76381f7f5f787eb8cd6479d65df24ca6f726e9ae246d4ace339::pool::SwapExecutedV2<${USDC_CT}, 0x2::sui::SUI>`,
                    },
                    // 15 USDC (6 dec) -> 25 SUI (9 dec)
                    json: { pool_id: LOFI_POOL, is_buy: true, amount_in: '15000000', amount_out: '25000000000' },
                  },
                },
              ],
            },
          },
        },
      ],
      new Map([[USDC_NORM, 1.0]]),
    );
    expect(parsed.totalTradesSampled).toBe(1);
    expect(parsed.buyVolumeUsd).toBeCloseTo(15.0, 2);
    expect(parsed.swaps[0]!.priceUsd).toBeCloseTo(0.6, 4);
  });

  it('decodes live-captured Momentum mmt_v3 SwapEvent (x_for_y, amount_x, amount_y)', () => {
    const MMT_POOL = '0xc7993ebf7a1e629a942f69e9b3a8dccc3a96db0df3991812578815a0dda08a91';
    const MMT_CT = '0x35169bc93e1fddfcf3a82a9eae726d349689ed59e4b065369af8789fe59f8608::mmt::MMT';
    const MMT_NORM = '0x35169bc93e1fddfcf3a82a9eae726d349689ed59e4b065369af8789fe59f8608::mmt::mmt';
    const USDC_CT = '0xdba34672e30cb065b1f93e3ab55318768fd6fef66c15942c9f7cb846e2f900e7::usdc::USDC';
    const USDC_NORM = '0xdba34672e30cb065b1f93e3ab55318768fd6fef66c15942c9f7cb846e2f900e7::usdc::usdc';
    const poolType = `0x70285592c97965e811e0c6f98dccc3a9c2b4ad854b3594faab9597ada267b860::pool::Pool<${MMT_CT},${USDC_CT}>`;
    const evType = '0x70285592c97965e811e0c6f98dccc3a9c2b4ad854b3594faab9597ada267b860::trade::SwapEvent';
    const parsed = parseOnChainPoolSwapTransactions(
      MMT_POOL,
      poolType,
      [
        {
          digest: 'DigestMmtBuy',
          effects: {
            status: 'SUCCESS',
            timestamp: '2026-12-30T11:53:00.000Z',
            events: {
              nodes: [
                {
                  contents: {
                    type: { repr: evType },
                    // Captured live: reserve_x dropped by amount_x, reserve_y grew by amount_y
                    json: {
                      pool_id: MMT_POOL,
                      x_for_y: false,
                      amount_x: '142857143000',
                      amount_y: '21534479',
                    },
                  },
                },
              ],
            },
          },
        },
        {
          digest: 'DigestMmtSell',
          effects: {
            status: 'SUCCESS',
            timestamp: '2026-12-30T11:53:10.000Z',
            events: {
              nodes: [
                {
                  contents: {
                    type: { repr: evType },
                    json: {
                      pool_id: MMT_POOL,
                      x_for_y: true,
                      amount_x: '100000000000',
                      amount_y: '15000000',
                    },
                  },
                },
              ],
            },
          },
        },
      ],
      new Map([[USDC_NORM, 1.0]]),
      new Map([[MMT_NORM, 9], [USDC_NORM, 6]]),
    );
    expect(parsed.totalTradesSampled).toBe(2);
    expect(parsed.buyVolumeUsd).toBeCloseTo(21.53, 2);
    expect(parsed.sellVolumeUsd).toBeCloseTo(15.0, 2);
    expect(parsed.swaps[0]!.venueHint).toBe('momentum');
    expect(parsed.swaps[0]!.side).toBe('sell');
    expect(parsed.swaps[1]!.side).toBe('buy');
    expect(parsed.swaps[1]!.priceUsd).toBeCloseTo(21.534479 / 142.857143, 5);
  });

  it('rejects fabricated copycat pool in Tier-0 GraphQL check even when GeckoTerminal is 429', async () => {
    _resetEdgeRateLimiterForTests();
    _resetEdgeCircuitBreakersForTests();
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const u = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      if (u.includes('graphql.mainnet.sui.io')) {
        return new Response(JSON.stringify({ data: { p0: null } }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (u.includes('geckoterminal.com')) {
        return new Response('rate limited', { status: 429, headers: { 'Retry-After': '45' } });
      }
      return new Response('{}', { status: 404 });
    });

    const res = await worker.fetch(
      new Request('https://loficitadel.tgbakash64.workers.dev/api/edge/market/inflow-batch', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          pools: [
            {
              poolAddress: FAKE_POOL,
              coinType: '0x000000000000000000000000000000000000000000000000000000000000dead::fake::DEEP',
              symbol: 'DEEP',
            },
          ],
        }),
      }),
      makeEnv(),
    );
    fetchSpy.mockRestore();

    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      results: Record<string, { status: string; venueSource?: string; copycatRejected?: boolean }>;
    };
    const entry = body.results[FAKE_POOL]!;
    expect(entry.status).toBe('UNINDEXED');
    expect(entry.venueSource).toBe('sui_graphql_verify');
    expect(entry.copycatRejected).toBe(true);
  });

  it('falls back from DefiLlama chart failure to Gate.io exact-CA spot backup (never bare symbol)', async () => {
    const mockFetch = async (url: string) => {
      if (url.includes('coins.llama.fi')) return new Response('err', { status: 503 });
      if (url.includes('api.gateio.ws') && url.includes('LOFI_USDT')) {
        return new Response(
          JSON.stringify([
            ['1798610400', '100', '0.0048', '0.0049', '0.0046', '0.0047'],
            ['1798614000', '200', '0.0050', '0.0051', '0.0047', '0.0048'],
          ]),
          { status: 200 },
        );
      }
      return new Response('{}', { status: 404 });
    };

    const ok = await fetchBackupOhlcv(LOFI_CT, '1h', mockFetch);
    expect(ok?.source).toBe('gate_spot_backup');
    expect(ok?.ohlcvList).toHaveLength(2);

    // Fake coin with identical symbol "LOFI" must NOT hit Gate.io LOFI_USDT!
    const fakeCoin = await fetchBackupOhlcv(
      '0x000000000000000000000000000000000000000000000000000000000000dead::LOFI::LOFI',
      '1h',
      mockFetch,
    );
    expect(fakeCoin).toBeNull();
  });

  it('fails closed on >15% price disagreement in /api/edge/market/prices', async () => {
    _resetEdgeRateLimiterForTests();
    _resetEdgeCircuitBreakersForTests();
    const nowSec = Math.floor(Date.now() / 1000);
    const spy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const u = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      if (u.includes('coins.llama.fi')) {
        return new Response(
          JSON.stringify({ coins: { [`sui:${LOFI_CT}`]: { price: 0.005, timestamp: nowSec - 10 } } }),
          { status: 200 },
        );
      }
      if (u.includes('api.dexscreener.com')) {
        return new Response(
          JSON.stringify([{ chainId: 'sui', baseToken: { address: LOFI_CT }, priceUsd: '0.01', liquidity: { usd: 50000 } }]),
          { status: 200 },
        );
      }
      if (u.includes('deepbook-indexer')) return new Response('[]', { status: 200 });
      if (u.includes('api.gateio.ws')) return new Response('[]', { status: 200 });
      return new Response('{}', { status: 404 });
    });

    const res = await worker.fetch(
      new Request(`https://loficitadel.tgbakash64.workers.dev/api/edge/market/prices?coins=${encodeURIComponent(LOFI_CT)}`),
      makeEnv(),
    );
    spy.mockRestore();
    const json = (await res.json()) as { prices: Record<string, unknown>; disagreements: string[] };
    expect(Object.keys(json.prices)).toHaveLength(0);
    expect(json.disagreements).toHaveLength(1);
  });

  it('enforces exact atomic window cap in GlacierRateLimiterDO', async () => {
    const map = new Map<string, unknown>();
    const limiter = new GlacierRateLimiterDO({
      storage: {
        get: async <T>(k: string) => map.get(k) as T | undefined,
        put: async <T>(k: string, v: T) => {
          map.set(k, v);
        },
      },
    });
    const r1 = (await (await limiter.fetch(new Request('https://do.internal/check?max=2&windowMs=60000'))).json()) as { allowed: boolean };
    const r2 = (await (await limiter.fetch(new Request('https://do.internal/check?max=2&windowMs=60000'))).json()) as { allowed: boolean };
    const r3 = (await (await limiter.fetch(new Request('https://do.internal/check?max=2&windowMs=60000'))).json()) as { allowed: boolean; retryAfterSec: number };
    expect(r1.allowed).toBe(true);
    expect(r2.allowed).toBe(true);
    expect(r3.allowed).toBe(false);
    expect(r3.retryAfterSec).toBeGreaterThan(0);
  });

  it('fails over SuiTransportPool.fetchBalanceWithFailover to official fullnode JSON-RPC when GraphQL and gRPC fail (dead mainnet.suiet.app removed)', async () => {
    const pool = new SuiTransportPool();
    vi.spyOn(pool, 'graphql').mockRejectedValueOnce(new Error('gql down'));
    vi.spyOn(pool, 'getGrpcClient').mockImplementationOnce(() => {
      throw new Error('grpc down');
    });
    const spy = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          result: { totalBalance: '2000000000', fundsInAddressBalance: '2000000000' },
        }),
        { status: 200 },
      ),
    );
    const bal = await pool.fetchBalanceWithFailover(
      'mainnet',
      '0xf33a75cc150c87efdfb0c17c1df5ccc1c0f16c5024b59be2bdf242284b3ba8ff',
      '0x2::sui::SUI',
    );
    expect(String(spy.mock.calls[0]?.[0] ?? '')).toContain('fullnode.mainnet.sui.io');
    spy.mockRestore();
    expect(bal.source).toBe('jsonrpc_backup');
    expect(bal.totalBalance).toBe('2000000000');
    expect(bal.addressBalance).toBe('2000000000');
    expect(bal.coinBalance).toBe('0');
  });
});
