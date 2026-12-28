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

  it('parses human-readable gas, balance deltas and capability warnings from /api/edge/v1/ptb-dryrun', async () => {
    _resetEdgeRateLimiterForTests();
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          result: {
            effects: {
              status: { status: 'success' },
              gasUsed: { computationCost: '1000000', storageCost: '500000', storageRebate: '300000' },
            },
            balanceChanges: [
              { owner: { AddressOwner: '0xabc' }, coinType: '0x2::sui::SUI', amount: '-1200000' },
            ],
            objectChanges: [
              { type: 'mutated', objectType: '0x2::package::UpgradeCap' },
            ],
          },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    );
    const kv = makeKv();
    const res = await worker.fetch(
      new Request('https://loficitadel.tgbakash64.workers.dev/api/edge/v1/ptb-dryrun', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ txBytesBase64: 'AAAA', network: 'mainnet' }),
      }),
      makeEnv(kv),
    );
    fetchMock.mockRestore();
    expect(res.status).toBe(200);
    const json = (await res.json()) as {
      ok: boolean;
      gasSummary: { netGasMist: string };
      riskFlags: string[];
      balanceChanges: Array<{ amountRaw: string }>;
    };
    expect(json.ok).toBe(true);
    expect(json.gasSummary.netGasMist).toBe('1200000');
    expect(json.balanceChanges).toHaveLength(1);
    expect(json.riskFlags[0]).toMatch(/UpgradeCap/);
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
});
