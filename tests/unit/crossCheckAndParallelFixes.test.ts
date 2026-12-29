import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  OFFICIAL_SUI_PROTOCOLS,
  clearCoinMetadataCache,
  createSemaphore,
  getManyCoinMetadataLive,
  mapWithConcurrency,
  parseAftermathPerpMarkets,
  parseNaviPoolsRisk,
  sharedSuiTransport,
} from '@lofi-citadel/sui-engine';
import { inspectCoinHoldersAndLpLive } from '../../packages/sui-engine/src/forensics/holderAndLpForensics.js';
import { verifyCetusPoolIndependently } from '../../apps/web/src/lib/independentVerifier.js';
import worker from '../../apps/web/worker/index.js';

describe('Bounded Concurrency Helpers', () => {
  it('enforces concurrency cap and preserves item order', async () => {
    let active = 0;
    let maxActive = 0;
    const items = [10, 20, 30, 40, 50, 60];
    const results = await mapWithConcurrency(items, 2, async (n) => {
      active += 1;
      maxActive = Math.max(maxActive, active);
      await new Promise((r) => setTimeout(r, 12));
      active -= 1;
      return n * 2;
    });
    expect(maxActive).toBeLessThanOrEqual(2);
    expect(results).toEqual([20, 40, 60, 80, 100, 120]);
  });

  it('aborts starting remaining work when AbortSignal fires', async () => {
    const ac = new AbortController();
    let started = 0;
    await expect(
      mapWithConcurrency(
        [1, 2, 3, 4, 5],
        1,
        async (n) => {
          started += 1;
          if (n === 1) ac.abort(new Error('stop'));
          return n;
        },
        { signal: ac.signal },
      ),
    ).rejects.toThrow('stop');
    expect(started).toBe(1);
  });

  it('semaphore bounds simultaneous critical-section callers', async () => {
    const sem = createSemaphore(2);
    let active = 0;
    let peak = 0;
    await Promise.all(
      [1, 2, 3, 4, 5].map(() =>
        sem.run(async () => {
          active += 1;
          peak = Math.max(peak, active);
          await new Promise((r) => setTimeout(r, 10));
          active -= 1;
        }),
      ),
    );
    expect(peak).toBe(2);
  });
});

describe('Verified Protocol Registry & Parsers', () => {
  it('replaces 3 bad Mainnet package IDs (walrus testnet, turbos & springsui typos)', () => {
    const walrus = OFFICIAL_SUI_PROTOCOLS.find((p) => p.id === 'walrus')!;
    const turbos = OFFICIAL_SUI_PROTOCOLS.find((p) => p.id === 'turbos')!;
    const springsui = OFFICIAL_SUI_PROTOCOLS.find((p) => p.id === 'springsui')!;
    expect(walrus.packageIds).not.toContain('0xd84704c17fc870b8764832c535aa6b11f21a95cd6f5bb38a9b07d2cf42220c66');
    expect(turbos.packageIds).toContain('0x5d1f47ea69bb0de31c313d7acf89b890dbb8991ea8e03c6c355171f84bb1ba4a');
    expect(springsui.packageIds).toContain('0x83556891f4a0f233ce7b05cfe7f957d4020492a34f5405b2cb9377d060bef4bf');
  });

  it('prefers NAVI accrued totalSupplyAmount/borrowedAmount over scaled principal', () => {
    const parsed = parseNaviPoolsRisk({
      data: [
        {
          suiCoinType: '0xdba3::usdc::USDC',
          token: { symbol: 'USDC', decimals: 6, price: 1 },
          totalSupply: '11316822730333215',
          totalSupplyAmount: '13048260831034919',
          totalBorrow: '9088627871397179',
          borrowedAmount: '11530012823755699',
          ltvValue: 0.8,
          liquidationFactor: { threshold: '0.85', bonus: '0.08' },
        },
      ],
    });
    expect(parsed[0]!.totalSupplyUsd).toBeCloseTo(13_048_260.83, 0);
    expect(parsed[0]!.totalBorrowUsd).toBeCloseTo(11_530_012.82, 0);
  });

  it('extracts Aftermath fundingFrequencyMs including BigInt string suffix', () => {
    const perps = parseAftermathPerpMarkets({
      markets: [
        {
          marketId: '0x1',
          indexPrice: 0.56,
          estimatedFundingRate: 0.0001,
          marketParams: { baseAssetSymbol: 'SUIUSD', fundingFrequencyMs: '3600000n', marginRatioInitial: 0.05, marginRatioMaintenance: 0.025 },
          marketState: { openInterest: 1000 },
        },
      ],
    });
    expect(perps[0]!.fundingFrequencyMs).toBe(3_600_000);
  });

  it('wires build-manifest generation into package.json build:web', () => {
    const pkg = JSON.parse(fs.readFileSync(path.resolve(process.cwd(), 'package.json'), 'utf8')) as { scripts: Record<string, string> };
    expect(pkg.scripts['build:web']).toContain('generate-build-manifest.mjs');
  });
});

describe('Network-Mocked Fixes: Tide items[], GQL chunk=5 retry, Inflow copycat, Scallop 429, Metrics sinceIso, Cetus GQL check', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    clearCoinMetadataCache();
  });

  it('splits getManyCoinMetadataLive into chunks of 5 and retries dropped alias slots individually', async () => {
    const spy = vi.spyOn(sharedSuiTransport, 'graphql').mockImplementation(async (_net, query, vars) => {
      if (query.includes('BatchCoinMeta')) {
        const keys = Object.keys(vars);
        const data: Record<string, { symbol: string; decimals: number; supply: string } | null> = {};
        keys.forEach((_, i) => {
          // Simulate RESOURCE_EXHAUSTED dropping m2 in batch
          data[`m${i}`] = i === 2 ? null : { symbol: `T${i}`, decimals: 6, supply: '1000' };
        });
        return { data, latencyMs: 10, endpointUrl: 'mock', errors: [{ message: 'RESOURCE_EXHAUSTED' }] } as never;
      }
      return {
        data: { coinMetadata: { symbol: 'RECOVERED', decimals: 9, supply: '9999' } },
        latencyMs: 5,
        endpointUrl: 'mock',
      } as never;
    });

    const types = Array.from({ length: 12 }, (_, i) => `0x${String(i + 1).padStart(64, '0')}::tok::T${i}`);
    const out = await getManyCoinMetadataLive(types, 'mainnet');
    const batchCalls = spy.mock.calls.filter(([, q]) => q.includes('BatchCoinMeta'));
    expect(batchCalls.length).toBe(3); // 5 + 5 + 2
    expect(batchCalls.every(([, , v]) => Object.keys(v ?? {}).length <= 5)).toBe(true);
    expect(out.get(types[2]!.toLowerCase())?.symbol).toBe('RECOVERED');
  });

  it('parses Tide items[] holder schema in inspectHoldersAndLpDirect', async () => {
    vi.stubGlobal('window', { location: { origin: 'https://loficitadel.tgbakash64.workers.dev' } });
    vi.spyOn(sharedSuiTransport, 'graphql').mockResolvedValue({
      data: {
        coinMetadata: { symbol: 'LOFI', name: 'Lofi', decimals: 9, description: '', iconUrl: '', supply: '1000000000000000000' },
        transactions: { nodes: [] },
      },
      latencyMs: 5,
      endpointUrl: 'mock',
    } as never);
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
      const u = String(input);
      if (u.includes('/api/edge/intel/coin-holders')) {
        return new Response(
          JSON.stringify({
            totalSupply: { raw: '1000000000000000000' },
            items: [
              { owner: { address: '0x1111111111111111111111111111111111111111111111111111111111111111' }, balance: { amountRaw: '50000000000000000' } },
              { owner: { address: '0x2222222222222222222222222222222222222222222222222222222222222222' }, balance: { amountRaw: '40000000000000000' } },
              { owner: { address: '0x3333333333333333333333333333333333333333333333333333333333333333' }, balance: { amountRaw: '30000000000000000' } },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      return new Response(JSON.stringify({ data: { transactions: { nodes: [] } } }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }));

    const rep = await inspectCoinHoldersAndLpLive({
      coinType: '0xf22da9a24ad027cccb5f2d496cbe91de953d363513db08a3a734d361c7c17503::LOFI::LOFI',
      decimals: 9,
      network: 'mainnet',
    });
    expect(rep.holders.length).toBe(3);
    expect(rep.sampledTotalCoinsVisited).toBe(3);
    expect(rep.dataSource).toBe('indexed_plus_graphql');
  });

  it('rejects copycat ticker DEEP in Worker /api/edge/market/inflow-batch Tier 2', async () => {
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
      const u = String(input);
      if (u.includes('geckoterminal.com')) {
        return new Response(JSON.stringify({ data: [] }), { status: 404 });
      }
      if (u.includes('deepbook-indexer.mainnet.mystenlabs.com/summary')) {
        return new Response(
          JSON.stringify([
            { trading_pairs: 'SUI_USDC', last_price: 0.56, quote_volume: 100000 },
            { trading_pairs: 'DEEP_USDC', last_price: 0.01, quote_volume: 50000 },
          ]),
          { status: 200 },
        );
      }
      if (u.includes('deepbook-indexer.mainnet.mystenlabs.com/get_pools')) {
        return new Response(
          JSON.stringify([
            { pool_name: 'DEEP_USDC', base_asset_id: '0xdeeb7a4662eec9f2f3def03fb937a663dddaa2e215b8078a284d026b7946c270::deep::DEEP' },
          ]),
          { status: 200 },
        );
      }
      if (u.includes('deepbook-indexer.mainnet.mystenlabs.com/trades/DEEP_USDC')) {
        throw new Error('Must NOT fetch real DEEP_USDC trades for fake coinType!');
      }
      return new Response('{}', { status: 404 });
    }));

    const res = await worker.fetch(
      new Request('https://example.workers.dev/api/edge/market/inflow-batch', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          pools: [
            {
              poolAddress: '0x000000000000000000000000000000000000000000000000000000000000beef',
              coinType: '0x000000000000000000000000000000000000000000000000000000000000dead::fake::DEEP',
              symbol: 'DEEP',
            },
          ],
        }),
      }),
      { ASSETS: { fetch: async () => new Response('', { status: 404 }) } },
    );
    const json = (await res.json()) as { results: Record<string, { venueSource?: string; totalTradesSampled: number }> };
    const snap = json.results['0x000000000000000000000000000000000000000000000000000000000000beef']!;
    expect(snap.venueSource).not.toBe('deepbook_v3');
    expect(snap.totalTradesSampled).toBe(0);
  });

  it('bypasses Scallop REST 429 using live on-chain Sui GraphQL Market tables and matches Q32.32 APR/CF math', async () => {
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
      const u = String(input);
      if (u.includes('sdk.api.scallop.io')) return new Response('rate limited', { status: 429 });
      if (u.includes('graphql.mainnet.sui.io')) {
        return new Response(
          JSON.stringify({
            data: {
              bs: {
                dynamicFields: {
                  nodes: [
                    {
                      name: { json: '0000000000000000000000000000000000000000000000000000000000000002::sui::SUI' },
                      value: { json: { cash: '900000000000', debt: '100000000000', revenue: '0' } },
                    },
                  ],
                },
              },
              bd: {
                dynamicFields: {
                  nodes: [
                    {
                      name: { json: '0000000000000000000000000000000000000000000000000000000000000002::sui::SUI' },
                      value: { json: { interest_rate: { value: '68096259' }, interest_rate_scale: '10000000' } },
                    },
                  ],
                },
              },
              im: {
                dynamicFields: {
                  nodes: [
                    {
                      name: { json: '0000000000000000000000000000000000000000000000000000000000000002::sui::SUI' },
                      value: { json: { revenue_factor: { value: '858993459' } } },
                    },
                  ],
                },
              },
              rm: {
                dynamicFields: {
                  nodes: [
                    {
                      name: { json: '0000000000000000000000000000000000000000000000000000000000000002::sui::SUI' },
                      value: { json: { collateral_factor: { value: '3650722201' }, liquidation_factor: { value: '3865470566' }, liquidation_penalty: { value: '214748364' } } },
                    },
                  ],
                },
              },
              cs: { dynamicFields: { nodes: [] } },
            },
          }),
          { status: 200 },
        );
      }
      if (u.includes('coins.llama.fi/prices/current/')) {
        return new Response(
          JSON.stringify({
            coins: {
              'sui:0x0000000000000000000000000000000000000000000000000000000000000002::sui::SUI': {
                price: 0.56,
                decimals: 9,
                symbol: 'SUI',
              },
            },
          }),
          { status: 200 },
        );
      }
      return new Response('{}', { status: 404 });
    }));
    const env = { ASSETS: { fetch: async () => new Response('', { status: 404 }) } };
    const sRes = await worker.fetch(new Request('https://example.workers.dev/api/edge/intel/scallop-market'), env);
    expect(sRes.status).toBe(200);
    const sJson = (await sRes.json()) as {
      source?: string;
      tvl: number;
      totalBorrowedUsd: number;
      pools: Array<{ symbol: string; borrowApy: number; supplyApy: number; utilizationRate: number; collateralFactor: number; liquidationFactor: number; liquidationPenalty: number; alreadyPercent?: boolean }>;
    };
    expect(sJson.source).toBe('sui_graphql_onchain');
    expect(sJson.pools[0]!.alreadyPercent).toBe(true);
    expect(sJson.pools[0]!.symbol).toBe('SUI');
    expect(sJson.pools[0]!.borrowApy).toBeCloseTo(5.0, 1);
    expect(sJson.pools[0]!.utilizationRate).toBeCloseTo(10.0, 1);
    expect(sJson.pools[0]!.supplyApy).toBeCloseTo(0.4, 1);
    expect(sJson.pools[0]!.collateralFactor).toBeCloseTo(85.0, 1);
    expect(sJson.pools[0]!.liquidationFactor).toBeCloseTo(90.0, 1);
    expect(sJson.pools[0]!.liquidationPenalty).toBeCloseTo(5.0, 1);
    expect(sJson.tvl).toBeCloseTo(504, 0);
    expect(sJson.totalBorrowedUsd).toBeCloseTo(56, 0);
  });

  it('returns lazy non-1970 sinceIso on /api/edge/metrics/summary and Scallop 429 DefiLlama fallback', async () => {
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
      const u = String(input);
      if (u.includes('sdk.api.scallop.io')) return new Response('rate limited', { status: 429 });
      if (u.includes('api.llama.fi/protocol/scallop')) {
        return new Response(JSON.stringify({ currentChainTvls: { Sui: 5_470_000, 'Sui-borrowed': 786_000 } }), { status: 200 });
      }
      return new Response('{}', { status: 404 });
    }));
    const env = { ASSETS: { fetch: async () => new Response('', { status: 404 }) } };
    const mRes = await worker.fetch(new Request('https://example.workers.dev/api/edge/metrics/summary'), env);
    const mJson = (await mRes.json()) as { counters: { sinceIso: string } };
    expect(mJson.counters.sinceIso).not.toMatch(/^1970-/);

    const sRes = await worker.fetch(new Request('https://example.workers.dev/api/edge/intel/scallop-market'), env);
    expect(sRes.status).toBe(200);
    const sJson = (await sRes.json()) as { rateLimited?: boolean; fallback?: { tvlUsd: number; borrowedUsd: number } };
    expect(sJson.rateLimited).toBe(true);
    expect(sJson.fallback?.tvlUsd).toBe(5_470_000);
  });

  it('derives /api/edge/health buildVersion from /build-manifest.json when BUILD_VERSION env var is absent', async () => {
    const res = await worker.fetch(
      new Request('https://example.workers.dev/api/edge/health'),
      {
        ASSETS: {
          fetch: async (req: Request) =>
            req.url.endsWith('/build-manifest.json')
              ? new Response(JSON.stringify({ commitSha: 'abc1234' }), {
                  status: 200,
                  headers: { 'Content-Type': 'application/json' },
                })
              : new Response('', { status: 404 }),
        },
      },
    );
    expect(res.status).toBe(200);
    const json = (await res.json()) as { buildVersion: string };
    expect(json.buildVersion).toBe('abc1234');
  });

  it('verifies Cetus pool current_sqrt_price & reserves directly against Sui GraphQL', async () => {
    // 1.7913 SUI per USDC with decA=6, decB=9 -> sqrtPrice = sqrt(1.7913 / 10^-3) * 2^64
    const sqrtPrice = Math.round(Math.sqrt(1.7913 * 1000) * 2 ** 64);
    vi.stubGlobal('fetch', vi.fn(async () =>
      new Response(
        JSON.stringify({
          data: {
            object: {
              asMoveObject: {
                contents: {
                  json: {
                    current_sqrt_price: BigInt(sqrtPrice).toString(),
                    coin_a: '426251000000',
                    coin_b: '2334312000000000',
                    is_pause: false,
                  },
                },
              },
            },
          },
        }),
        { status: 200 },
      ),
    ));

    const match = await verifyCetusPoolIndependently({
      poolAddress: '0xb8d7d9e66a60c239e7a60110efcf8de6c705580ed924d0dde141f4a0e2c90105',
      decimalsA: 6,
      decimalsB: 9,
      reportedSpotPrice: 1.7913,
      reportedBalanceA: '430000',
      reportedBalanceB: '2340000',
    });
    expect(match.code).toBe('VERIFIED_MATCH');
    expect(match.spotDeltaPct ?? 99).toBeLessThan(0.5);
  });
});
