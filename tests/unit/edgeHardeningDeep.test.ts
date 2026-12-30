import { describe, expect, it, vi } from 'vitest';
import worker, {
  _resetEdgeRateLimiterForTests,
  type Env,
} from '../../apps/web/worker/index.js';

function makeKv() {
  const store = new Map<string, string>();
  return {
    store,
    get: async (k: string) => store.get(k) ?? null,
    put: async (k: string, v: string) => {
      store.set(k, v);
    },
  };
}

function makeEnv(kv = makeKv()): Env {
  return {
    ASSETS: { fetch: async () => new Response('ok', { status: 200 }) },
    GLACIER_KV: kv,
    BUILD_VERSION: 'test-sha',
  };
}

describe('Deepened Cloudflare Edge Worker endpoints', () => {
  it('returns keyless normalized Coin X-Ray from Sui Mainnet GraphQL', async () => {
    _resetEdgeRateLimiterForTests();
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          data: {
            coinMetadata: { name: 'Lofi', symbol: 'LOFI', decimals: 9, supply: '1000000000000000000' },
            treasury: { nodes: [{ address: '0x1111', owner: { __typename: 'Immutable' } }] },
            deny: { nodes: [] },
            denyV2: { nodes: [] },
          },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    );
    const kv = makeKv();
    const res = await worker.fetch(
      new Request('https://loficitadel.tgbakash64.workers.dev/api/edge/v1/coin-xray?type=0xf22d::LOFI::LOFI'),
      makeEnv(kv),
    );
    fetchMock.mockRestore();
    expect(res.status).toBe(200);
    const json = (await res.json()) as {
      ok: boolean;
      provenance: string;
      hasActiveDenyCap: boolean;
      hasMutableTreasuryCap: boolean;
    };
    expect(json.ok).toBe(true);
    expect(json.provenance).toBe('sui_mainnet_graphql_live');
    expect(json.hasActiveDenyCap).toBe(false);
    expect(json.hasMutableTreasuryCap).toBe(false);
  });

  it('rejects non-canonical BCS bytes and parses GraphQL simulateTransaction gas/deltas/caps from /api/edge/v1/ptb-dryrun', async () => {
    _resetEdgeRateLimiterForTests();
    const kv = makeKv();

    // Non-canonical bytes must be rejected before hitting upstream validators
    const badRes = await worker.fetch(
      new Request('https://loficitadel.tgbakash64.workers.dev/api/edge/v1/ptb-dryrun', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ txBytesBase64: 'AAAA', network: 'mainnet' }),
      }),
      makeEnv(kv),
    );
    expect(badRes.status).toBe(400);
    const badJson = (await badRes.json()) as { ok: boolean; bcsCanonicalChecked: boolean };
    expect(badJson.ok).toBe(false);
    expect(badJson.bcsCanonicalChecked).toBe(true);

    const { Transaction } = await import('@mysten/sui/transactions');
    const { toBase64 } = await import('@mysten/sui/utils');
    const sender = '0xf33a75cc150c87efdfb0c17c1df5ccc1c0f16c5024b59be2bdf242284b3ba8ff';
    const tx = new Transaction();
    tx.setSender(sender);
    tx.setGasOwner(sender);
    tx.setGasPrice(1000n);
    tx.setGasBudget(10_000_000n);
    tx.setGasPayment([]);
    tx.setExpiration({ None: true });
    const z = tx.moveCall({ target: '0x2::coin::zero', typeArguments: ['0x2::sui::SUI'] });
    tx.transferObjects([z], sender);
    const validB64 = toBase64(await tx.build());

    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          data: {
            simulateTransaction: {
              effects: {
                status: 'SUCCESS',
                executionError: null,
                gasEffects: {
                  gasSummary: { computationCost: 1000000, storageCost: 500000, storageRebate: 300000 },
                },
                balanceChanges: {
                  nodes: [
                    { owner: { address: sender }, coinType: { repr: '0x2::sui::SUI' }, amount: '-1200000' },
                  ],
                },
                objectChanges: {
                  nodes: [
                    {
                      address: '0xcap1',
                      idCreated: false,
                      idDeleted: false,
                      outputState: { asMoveObject: { contents: { type: { repr: '0x2::package::UpgradeCap' } } } },
                    },
                  ],
                },
              },
            },
          },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    );
    const res = await worker.fetch(
      new Request('https://loficitadel.tgbakash64.workers.dev/api/edge/v1/ptb-dryrun', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ txBytesBase64: validB64, network: 'mainnet' }),
      }),
      makeEnv(kv),
    );
    fetchMock.mockRestore();
    expect(res.status).toBe(200);
    const json = (await res.json()) as {
      ok: boolean;
      simulationTransport: string;
      bcsCanonicalChecked: boolean;
      gasSummary: { netGasMist: string };
      riskFlags: string[];
      balanceChanges: Array<{ amountRaw: string }>;
    };
    expect(json.ok).toBe(true);
    expect(json.simulationTransport).toBe('sui_graphql_simulateTransaction');
    expect(json.bcsCanonicalChecked).toBe(true);
    expect(json.gasSummary.netGasMist).toBe('1200000');
    expect(json.balanceChanges).toHaveLength(1);
    expect(json.riskFlags[0]).toMatch(/UpgradeCap/);
  });

  it('returns multi-source prices and omits coins with >15% disagreement on /api/edge/market/prices', async () => {
    _resetEdgeRateLimiterForTests();
    const nowSec = Math.floor(Date.now() / 1000);
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const u = String(input);
      if (u.includes('coins.llama.fi')) {
        return new Response(
          JSON.stringify({
            coins: {
              'sui:0x2::sui::SUI': { price: 0.56, timestamp: nowSec },
              'sui:0xbad::spoof::SP': { price: 1.0, timestamp: nowSec },
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (u.includes('dexscreener.com')) {
        return new Response(
          JSON.stringify([
            { chainId: 'sui', baseToken: { address: '0x2::sui::SUI' }, priceUsd: '0.558', liquidity: { usd: 500000 } },
            { chainId: 'sui', baseToken: { address: '0xbad::spoof::SP' }, priceUsd: '0.40', liquidity: { usd: 12000 } },
          ]),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      return new Response(JSON.stringify({ data: { amount: '0.559' } }), { status: 200 });
    });
    const res = await worker.fetch(
      new Request('https://loficitadel.tgbakash64.workers.dev/api/edge/market/prices?coins=0x2::sui::SUI,0xbad::spoof::SP'),
      makeEnv(makeKv()),
    );
    fetchMock.mockRestore();
    expect(res.status).toBe(200);
    const j = (await res.json()) as { prices: Record<string, { priceUsd: number }>; disagreements: string[] };
    expect(j.disagreements).toContain('0xbad::spoof::SP');
    expect(Object.keys(j.prices)).toHaveLength(1);
    expect(Object.values(j.prices)[0]!.priceUsd).toBeCloseTo(0.56, 2);
  });

  it('records rolling OI snapshots via scheduled() and serves them from /api/edge/intel/oi-history', async () => {
    const kv = makeKv();
    const env = makeEnv(kv);
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes('/get_pools')) {
        return new Response(JSON.stringify([{ pool_id: '0xpool1', pool_name: 'SUI_USDC' }]), { status: 200 });
      }
      return new Response(
        JSON.stringify([
          {
            deepbook_pool_id: '0xpool1',
            quote_debt: '250.5',
            base_debt: '0',
            quote_pyth_price: 99980000,
            quote_pyth_decimals: 8,
            base_pyth_price: 57500000,
            base_pyth_decimals: 8,
          },
        ]),
        { status: 200 },
      );
    });
    await worker.scheduled({}, env);
    fetchMock.mockRestore();

    const res = await worker.fetch(
      new Request('https://loficitadel.tgbakash64.workers.dev/api/edge/intel/oi-history?pair=SUI_USDC'),
      env,
    );
    expect(res.status).toBe(200);
    const json = (await res.json()) as {
      storage: string;
      points: Array<{ longDebtUsd: number; positionCount: number }>;
    };
    expect(json.storage).toBe('kv_backed');
    expect(json.points).toHaveLength(1);
    expect(json.points[0]!.positionCount).toBe(1);
    expect(json.points[0]!.longDebtUsd).toBeGreaterThan(250);
  });

  it('coalesces concurrent gecko-screener fetches and serves stale-on-429 with X-Glacier-Stale: 1', async () => {
    _resetEdgeRateLimiterForTests();
    let calls = 0;
    let mode: 'ok' | '429' = 'ok';
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => {
      calls += 1;
      await new Promise((r) => setTimeout(r, 30));
      if (mode === '429') return new Response('rate limited', { status: 429 });
      return new Response(JSON.stringify({ data: [{ id: 'sui-network_0xpool1' }] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    });

    const kv = makeKv();
    const env = makeEnv(kv);
    const reqUrl = 'https://loficitadel.tgbakash64.workers.dev/api/edge/market/gecko-screener?feed=new_pools';
    const concurrent = await Promise.all(
      Array.from({ length: 5 }, () => worker.fetch(new Request(reqUrl), env)),
    );
    expect(concurrent.every((r) => r.status === 200)).toBe(true);
    expect(calls).toBe(1);

    // Next call simulates upstream 429 -> must return last-good snapshot tagged stale!
    mode = '429';
    const staleRes = await worker.fetch(new Request(reqUrl), env);
    fetchMock.mockRestore();
    expect(staleRes.status).toBe(200);
    expect(staleRes.headers.get('x-glacier-stale')).toBe('1');
    expect(staleRes.headers.get('x-glacier-as-of')).toBeTruthy();
  });

  it('validates /api/edge/intel/cetus-pools mode, clamps limit, maps top_vol to -vol, and serves stale-on-429', async () => {
    _resetEdgeRateLimiterForTests();
    const env = makeEnv();

    const bad = await worker.fetch(
      new Request('https://loficitadel.tgbakash64.workers.dev/api/edge/intel/cetus-pools?mode=bogus'),
      env,
    );
    expect(bad.status).toBe(400);

    let seenUrl = '';
    let mode: 'ok' | '429' = 'ok';
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      seenUrl = String(input);
      if (mode === '429') return new Response('rate limited', { status: 429 });
      return new Response(JSON.stringify({ code: 0, data: { total: 10, lp_list: [] } }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    });

    const reqUrl = 'https://loficitadel.tgbakash64.workers.dev/api/edge/intel/cetus-pools?mode=top_vol&limit=500';
    const okRes = await worker.fetch(new Request(reqUrl), env);
    expect(okRes.status).toBe(200);
    expect(seenUrl).toContain('order_by=-vol');
    expect(seenUrl).not.toContain('vol_in_usd_24h');
    expect(seenUrl).toContain('limit=100');

    mode = '429';
    const staleRes = await worker.fetch(new Request(reqUrl), env);
    fetchMock.mockRestore();
    expect(staleRes.status).toBe(200);
    expect(staleRes.headers.get('x-glacier-stale')).toBe('1');
  });

  it('charges only the dedicated ai rate-limit bucket once and enables live Mysten blocklist on /api/edge/v1/agent-check', async () => {
    _resetEdgeRateLimiterForTests();
    const doCalls: string[] = [];
    const env: Env = {
      ...makeEnv(),
      RATE_LIMITER_DO: {
        idFromName: () => ({} as DurableObjectId),
        get: () => ({
          fetch: async (input: RequestInfo | URL) => {
            doCalls.push(String(input));
            return new Response(JSON.stringify({ allowed: true, retryAfterSec: 0 }), {
              status: 200,
              headers: { 'Content-Type': 'application/json' },
            });
          },
        }),
      } as unknown as DurableObjectNamespace,
    };

    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const u = String(input);
      if (u.includes('/blocklists/domain-list.json')) {
        return new Response(JSON.stringify(['blocked-agent-check-phish.example']), { status: 200 });
      }
      if (u.includes('/allowlists/domain-list.json')) {
        return new Response(JSON.stringify([]), { status: 200 });
      }
      if (u.startsWith('https://rdap.org/domain/')) return new Response('{}', { status: 404 });
      if (u.startsWith('https://crt.sh/')) return new Response('[]', { status: 200 });
      return new Response('{}', { status: 200 });
    });

    const res = await worker.fetch(
      new Request('https://loficitadel.tgbakash64.workers.dev/api/edge/v1/agent-check', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': '203.0.113.10' },
        body: JSON.stringify({ target: 'https://blocked-agent-check-phish.example' }),
      }),
      env,
    );
    fetchMock.mockRestore();

    expect(res.status).toBe(200);
    expect(doCalls.length).toBe(1);
    expect(doCalls[0]).toContain('max=12');
    const json = (await res.json()) as {
      verdict: string;
      safeToProceed: boolean;
      mystenBlocklist: string;
    };
    expect(json.mystenBlocklist).toBe('LIVE_HIT');
    expect(json.verdict).toBe('PHISHING_RISK');
    expect(json.safeToProceed).toBe(false);
  });

  it('passes rawCoinTypesHint & coinMetadata decimals query on /api/edge/market/pool-trades when GeckoTerminal 429s', async () => {
    _resetEdgeRateLimiterForTests();
    const MMT_POOL = '0xc7993ebf7a1e629a942f69e9b3a8dccc3a96db0df3991812578815a0dda08a91';
    const MMT_CT = '0x35169bc93e1fddfcf3a82a9eae726d349689ed59e4b065369af8789fe59f8608::mmt::MMT';
    const USDC_CT = '0xdba34672e30cb065b1f93e3ab55318768fd6fef66c15942c9f7cb846e2f900e7::usdc::USDC';
    const poolType = `0x70285592c97965e811e0c6f98dccc3a9c2b4ad854b3594faab9597ada267b860::pool::Pool<${MMT_CT},${USDC_CT}>`;
    const gqlBodies: string[] = [];

    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const u = String(input);
      if (u.includes('geckoterminal.com')) {
        return new Response('rate limited', { status: 429, headers: { 'Retry-After': '30' } });
      }
      if (u.includes('coins.llama.fi')) {
        return new Response(JSON.stringify({ coins: { [`sui:${USDC_CT}`]: { price: 1.0 } } }), { status: 200 });
      }
      if (u.includes('graphql.mainnet.sui.io')) {
        const body = String(init?.body ?? '');
        gqlBodies.push(body);
        if (body.includes('p0: object')) {
          return new Response(
            JSON.stringify({ data: { p0: { asMoveObject: { contents: { type: { repr: poolType } } } } } }),
            { status: 200 },
          );
        }
        return new Response(
          JSON.stringify({
            data: {
              poolObj: { asMoveObject: { contents: { type: { repr: poolType } } } },
              m0: { decimals: 9 },
              m1: { decimals: 6 },
              transactions: {
                nodes: [
                  {
                    digest: 'DigestPoolTradesFallback',
                    effects: {
                      status: 'SUCCESS',
                      timestamp: '2026-12-30T11:55:00.000Z',
                      events: {
                        nodes: [
                          {
                            contents: {
                              type: { repr: '0x70285592c97965e811e0c6f98dccc3a9c2b4ad854b3594faab9597ada267b860::trade::SwapEvent' },
                              json: { pool_id: MMT_POOL, x_for_y: false, amount_x: '142857143000', amount_y: '21534479' },
                            },
                          },
                        ],
                      },
                    },
                  },
                ],
              },
            },
          }),
          { status: 200 },
        );
      }
      return new Response('{}', { status: 404 });
    });

    const res = await worker.fetch(
      new Request(`https://loficitadel.tgbakash64.workers.dev/api/edge/market/pool-trades?poolAddress=${MMT_POOL}`),
      makeEnv(),
    );
    fetchMock.mockRestore();

    expect(res.status).toBe(200);
    expect(gqlBodies.some((b) => b.includes('coinMetadata') && b.includes(MMT_CT))).toBe(true);
    const json = (await res.json()) as { source: string; data: unknown[]; buyVolumeUsd: number };
    expect(json.source).toBe('sui_graphql_onchain');
    expect(json.data).toHaveLength(1);
    expect(json.buyVolumeUsd).toBeCloseTo(21.53, 2);
  });
});
