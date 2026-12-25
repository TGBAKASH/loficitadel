/**
 * LOFI CITADEL / GLACIER — Cloudflare Edge Worker (`apps/web/worker/index.ts`).
 *
 * Serves the static SPA dist bundle via `env.ASSETS.fetch(request)` while adding:
 *   - Edge-cached JSON proxy endpoints (`/api/edge/health`, `/api/edge/deepbook/*`,
 *     `/api/edge/dex-cache`, `/api/edge/intel/*`)
 *   - Strictly server-side API keys (`env.TIDE_API_KEY`, `env.INODRA_API_KEY`) — NEVER
 *     exposed to browser bundles or logged; Tide works keyless until `TIDE_API_KEY` is set
 *   - Strict CSP, X-Frame-Options, Referrer-Policy & X-Content-Type-Options headers
 *   - Strict allowlist outbound hosts only
 */

export interface Env {
  ASSETS: {
    fetch: (request: Request) => Promise<Response>;
  };
  TIDE_API_KEY?: string;
  INODRA_API_KEY?: string;
}

const EDGE_CSP =
  "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com data:; img-src 'self' data: blob: https:; media-src 'self' blob: data:; worker-src 'self' blob:; connect-src 'self' https://fullnode.mainnet.sui.io https://fullnode.testnet.sui.io https://graphql.mainnet.sui.io https://graphql.testnet.sui.io https://deepbook-indexer.mainnet.mystenlabs.com https://deepbook-indexer.testnet.mystenlabs.com https://api-sui.cetus.zone https://aftermath.finance https://open-api.naviprotocol.io https://api.dexscreener.com https://api.geckoterminal.com https://aggregator.walrus.space https://aggregator.walrus-mainnet.walrus.space https://wal-aggregator-mainnet.staketab.org https://walrus-mainnet-publisher-1.staketab.org https://upload-relay.mainnet.walrus.space https://publisher.walrus-testnet.walrus.space https://aggregator.walrus-testnet.walrus.space https://walrus-testnet-publisher.nodes.guru https://walrus-testnet-aggregator.nodes.guru https://*.walrus.space https://fonts.googleapis.com https://fonts.gstatic.com blob: data:; object-src 'none'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'";

const COIN_TYPE_RE = /^0x[0-9a-fA-F]{1,64}::[A-Za-z_][A-Za-z0-9_]*::[A-Za-z_][A-Za-z0-9_]*$/;
const SUI_ADDR_RE = /^0x[0-9a-fA-F]{1,64}$/;
const AFTERMATH_USDC_TYPE =
  '0xdba34672e30cb065b1f93e3ab55318768fd6fef66c15942c9f7cb846e2f900e7::usdc::USDC';

function applySecurityHeaders(res: Response): Response {
  const headers = new Headers(res.headers);
  headers.set('X-Content-Type-Options', 'nosniff');
  headers.set('X-Frame-Options', 'DENY');
  headers.set('Referrer-Policy', 'strict-origin-when-cross-origin');
  headers.set('Permissions-Policy', 'camera=(), microphone=(self), geolocation=()');
  headers.set('Cross-Origin-Opener-Policy', 'same-origin');
  if ((headers.get('content-type') ?? '').includes('text/html')) {
    headers.set('Content-Security-Policy', EDGE_CSP);
  }
  return new Response(res.body, {
    status: res.status,
    statusText: res.statusText,
    headers,
  });
}

async function cachedUpstreamJson(
  cacheKeyUrl: string,
  upstreamUrl: string,
  ttlSec = 10,
  init: { method?: 'GET' | 'POST'; headers?: Record<string, string>; body?: string; cacheTag?: string } = {},
): Promise<Response> {
  const cacheStore =
    typeof caches !== 'undefined'
      ? (caches as unknown as { default?: Cache }).default
      : undefined;
  const reqKey = new Request(cacheKeyUrl, { method: 'GET' });
  if (cacheStore) {
    const cached = await cacheStore.match(reqKey);
    if (cached) return cached;
  }

  const upstreamRes = await fetch(upstreamUrl, {
    method: init.method ?? 'GET',
    headers: { Accept: 'application/json', ...(init.headers ?? {}) },
    ...(init.body ? { body: init.body } : {}),
  });
  const body = await upstreamRes.text();
  const out = new Response(body, {
    status: upstreamRes.status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': `public, max-age=${ttlSec}, s-maxage=${ttlSec}`,
      'Access-Control-Allow-Origin': '*',
      'X-Content-Type-Options': 'nosniff',
    },
  });
  if (cacheStore && upstreamRes.ok) {
    await cacheStore.put(reqKey, out.clone());
  }
  return out;
}

function tideHeaders(env: Env): Record<string, string> {
  const key = env.TIDE_API_KEY?.trim();
  return key ? { 'x-api-key': key } : {};
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);

    if (request.method === 'GET' && url.pathname === '/api/edge/health') {
      return Response.json(
        {
          ok: true,
          service: 'glacier-edge',
          runtime: 'cloudflare-workers',
          timestampIso: new Date().toISOString(),
        },
        {
          headers: {
            'Cache-Control': 'no-store',
            'X-Content-Type-Options': 'nosniff',
          },
        },
      );
    }

    if (request.method === 'GET' && url.pathname === '/api/edge/intel/status') {
      return Response.json(
        {
          ok: true,
          tideKeyConfigured: Boolean(env.TIDE_API_KEY?.trim()),
          inodraKeyConfigured: Boolean(env.INODRA_API_KEY?.trim()),
          tideMode: env.TIDE_API_KEY?.trim() ? 'keyed' : 'keyless_1000_day',
          keylessSources: ['official_sui_graphql', 'official_sui_grpc', 'deepbook_v3', 'aftermath_perps', 'navi_open_api'],
          timestampIso: new Date().toISOString(),
        },
        {
          headers: {
            'Cache-Control': 'no-store',
            'X-Content-Type-Options': 'nosniff',
          },
        },
      );
    }

    if (request.method === 'GET' && url.pathname === '/api/edge/intel/coin') {
      const coinType = (url.searchParams.get('type') ?? '').trim();
      if (!COIN_TYPE_RE.test(coinType)) {
        return Response.json({ error: 'invalid_coin_type' }, { status: 400 });
      }
      try {
        return await cachedUpstreamJson(
          url.toString(),
          `https://api.tide.ad/v1/coins/${encodeURIComponent(coinType)}`,
          300,
          { headers: tideHeaders(env) },
        );
      } catch (err) {
        return Response.json({ error: err instanceof Error ? err.message : 'upstream_error' }, { status: 502 });
      }
    }

    if (request.method === 'GET' && url.pathname === '/api/edge/intel/coin-security') {
      const coinType = (url.searchParams.get('type') ?? '').trim();
      if (!COIN_TYPE_RE.test(coinType)) {
        return Response.json({ error: 'invalid_coin_type' }, { status: 400 });
      }
      try {
        return await cachedUpstreamJson(
          url.toString(),
          `https://api.tide.ad/v1/coins/${encodeURIComponent(coinType)}/security`,
          300,
          { headers: tideHeaders(env) },
        );
      } catch (err) {
        return Response.json({ error: err instanceof Error ? err.message : 'upstream_error' }, { status: 502 });
      }
    }

    if (request.method === 'GET' && url.pathname === '/api/edge/intel/wallet/balances-at') {
      const address = (url.searchParams.get('address') ?? '').trim();
      const at = (url.searchParams.get('at') ?? '').trim();
      const inodraKey = env.INODRA_API_KEY?.trim();
      if (!SUI_ADDR_RE.test(address)) {
        return Response.json({ error: 'invalid_address' }, { status: 400 });
      }
      const reqMs = Date.parse(at);
      if (!at || !Number.isFinite(reqMs)) {
        return Response.json({ error: 'invalid_at_timestamp' }, { status: 400 });
      }
      if (!inodraKey) {
        return Response.json({ error: 'inodra_key_not_configured', configured: false }, { status: 503 });
      }
      try {
        // Strictly pass `?at=` (NEVER `?timestamp=`, which Inodra silently ignores and falls back to live tip!).
        const upstream = await fetch(
          `https://mainnet-api.inodra.com/v1/accounts/${encodeURIComponent(address)}/balances-at?at=${encodeURIComponent(at)}`,
          {
            headers: { Accept: 'application/json', Authorization: `Bearer ${inodraKey}` },
          },
        );
        const text = await upstream.text();
        if (!upstream.ok) {
          return new Response(text, {
            status: upstream.status,
            headers: { 'Content-Type': 'application/json; charset=utf-8', 'X-Content-Type-Options': 'nosniff' },
          });
        }
        const parsed = JSON.parse(text) as Record<string, unknown>;
        const inner =
          parsed.data && typeof parsed.data === 'object'
            ? (parsed.data as Record<string, unknown>)
            : parsed;
        const asOfRaw = typeof inner.asOfTimestamp === 'string' ? inner.asOfTimestamp : null;
        const asOfMs = asOfRaw ? Date.parse(asOfRaw) : Number.NaN;
        const driftSec = Number.isFinite(asOfMs) ? Math.round(Math.abs(asOfMs - reqMs) / 1000) : null;
        if (driftSec === null || driftSec > 3600) {
          return Response.json(
            {
              error: 'as_of_timestamp_mismatch',
              requestedAt: at,
              asOfTimestamp: asOfRaw,
              driftSeconds: driftSec,
            },
            { status: 502 },
          );
        }
        const balancesArr = Array.isArray(inner.balances)
          ? (inner.balances as Array<{ coinType?: string; balance?: string }>)
          : [];
        const suiEntry = balancesArr.find((b) =>
          typeof b?.coinType === 'string' && b.coinType.toLowerCase().endsWith('::sui::sui'),
        );
        const suiBalanceRaw =
          typeof inner.balance === 'string'
            ? inner.balance
            : typeof suiEntry?.balance === 'string'
              ? suiEntry.balance
              : '0';
        return Response.json(
          {
            address: inner.address ?? address,
            asOfCheckpoint: inner.asOfCheckpoint ?? null,
            asOfTimestamp: asOfRaw,
            balance: suiBalanceRaw,
            balances: balancesArr,
            verifiedAsOfDriftSeconds: driftSec,
          },
          {
            headers: {
              'Cache-Control': 'public, max-age=300, s-maxage=300',
              'X-Content-Type-Options': 'nosniff',
            },
          },
        );
      } catch (err) {
        return Response.json({ error: err instanceof Error ? err.message : 'upstream_error' }, { status: 502 });
      }
    }

    if (request.method === 'GET' && url.pathname === '/api/edge/intel/protocols') {
      const inodraKey = env.INODRA_API_KEY?.trim();
      if (!inodraKey) {
        return Response.json({ error: 'inodra_key_not_configured', configured: false }, { status: 503 });
      }
      try {
        return await cachedUpstreamJson(
          url.toString(),
          'https://mainnet-api.inodra.com/v1/chain/stats/protocols',
          300,
          { headers: { Authorization: `Bearer ${inodraKey}` } },
        );
      } catch (err) {
        return Response.json({ error: err instanceof Error ? err.message : 'upstream_error' }, { status: 502 });
      }
    }

    if (request.method === 'GET' && url.pathname === '/api/edge/intel/perps') {
      try {
        return await cachedUpstreamJson(
          url.toString(),
          'https://aftermath.finance/api/perpetuals/all-markets',
          30,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ collateralCoinType: AFTERMATH_USDC_TYPE }),
          },
        );
      } catch (err) {
        return Response.json({ error: err instanceof Error ? err.message : 'upstream_error' }, { status: 502 });
      }
    }

    if (request.method === 'GET' && url.pathname === '/api/edge/intel/navi-pools') {
      try {
        return await cachedUpstreamJson(
          url.toString(),
          'https://open-api.naviprotocol.io/api/navi/pools?env=prod',
          60,
        );
      } catch (err) {
        return Response.json({ error: err instanceof Error ? err.message : 'upstream_error' }, { status: 502 });
      }
    }

    if (request.method === 'GET' && url.pathname === '/api/edge/intel/deepbook-margin') {
      const maxRiskRaw = Number(url.searchParams.get('maxRiskRatio') ?? '100');
      const maxRisk = Number.isFinite(maxRiskRaw) ? Math.max(1, Math.min(1000, maxRiskRaw)) : 100;
      try {
        return await cachedUpstreamJson(
          url.toString(),
          `https://deepbook-indexer.mainnet.mystenlabs.com/margin_manager_states?max_risk_ratio=${maxRisk}`,
          30,
        );
      } catch (err) {
        return Response.json({ error: err instanceof Error ? err.message : 'upstream_error' }, { status: 502 });
      }
    }

    if (request.method === 'GET' && url.pathname === '/api/edge/intel/deepbook-ohclv') {
      const pool = (url.searchParams.get('pool') ?? 'SUI_USDC').replace(/[^A-Za-z0-9_]/g, '');
      const intervalRaw = url.searchParams.get('interval') ?? '1h';
      const interval = ['1m', '5m', '15m', '1h', '4h', '1d'].includes(intervalRaw) ? intervalRaw : '1h';
      const limitRaw = Number(url.searchParams.get('limit') ?? '72');
      const limit = Number.isFinite(limitRaw) ? Math.max(5, Math.min(500, Math.round(limitRaw))) : 72;
      try {
        return await cachedUpstreamJson(
          url.toString(),
          `https://deepbook-indexer.mainnet.mystenlabs.com/ohclv/${encodeURIComponent(pool)}?interval=${encodeURIComponent(interval)}&limit=${limit}`,
          60,
        );
      } catch (err) {
        return Response.json({ error: err instanceof Error ? err.message : 'upstream_error' }, { status: 502 });
      }
    }

    if (request.method === 'GET' && url.pathname === '/api/edge/deepbook/summary') {
      try {
        return await cachedUpstreamJson(
          url.toString(),
          'https://deepbook-indexer.mainnet.mystenlabs.com/summary',
          10,
        );
      } catch (err) {
        return Response.json(
          { error: err instanceof Error ? err.message : 'upstream_error' },
          { status: 502 },
        );
      }
    }

    if (request.method === 'GET' && url.pathname === '/api/edge/deepbook/pools') {
      try {
        return await cachedUpstreamJson(
          url.toString(),
          'https://deepbook-indexer.mainnet.mystenlabs.com/get_pools',
          60,
        );
      } catch (err) {
        return Response.json(
          { error: err instanceof Error ? err.message : 'upstream_error' },
          { status: 502 },
        );
      }
    }

    if (request.method === 'GET' && url.pathname === '/api/edge/intel/coin-holders') {
      const coinType = (url.searchParams.get('type') ?? '').trim();
      const limitRaw = Number(url.searchParams.get('limit') ?? '25');
      const limit = Number.isFinite(limitRaw) ? Math.max(5, Math.min(50, Math.round(limitRaw))) : 25;
      if (!COIN_TYPE_RE.test(coinType)) {
        return Response.json({ error: 'invalid_coin_type' }, { status: 400 });
      }
      const inodraKey = env.INODRA_API_KEY?.trim();
      if (inodraKey) {
        try {
          const r = await cachedUpstreamJson(
            `${url.origin}/api/edge/intel/coin-holders?src=inodra&type=${encodeURIComponent(coinType)}&limit=${limit}`,
            `https://mainnet-api.inodra.com/v1/coins/${encodeURIComponent(coinType)}/holders?limit=${limit}`,
            300,
            { headers: { Authorization: `Bearer ${inodraKey}` } },
          );
          if (r.ok) return r;
        } catch {
          // Fall through cleanly to Tide holders endpoint
        }
      }
      try {
        const tideRes = await cachedUpstreamJson(
          `${url.origin}/api/edge/intel/coin-holders?src=tide&type=${encodeURIComponent(coinType)}&limit=${limit}`,
          `https://api.tide.ad/v1/coins/${encodeURIComponent(coinType)}/holders?limit=${limit}`,
          300,
          { headers: tideHeaders(env) },
        );
        return tideRes;
      } catch (err) {
        return Response.json({ error: err instanceof Error ? err.message : 'holders_upstream_error' }, { status: 502 });
      }
    }

    if (request.method === 'GET' && url.pathname === '/api/edge/dex-cache') {
      const q = (url.searchParams.get('q') ?? '').trim();
      if (!q || q.length > 160) {
        return Response.json({ error: 'invalid_query' }, { status: 400 });
      }
      try {
        const upstream = q.includes('::')
          ? `https://api.dexscreener.com/latest/dex/tokens/${encodeURIComponent(q)}`
          : `https://api.dexscreener.com/latest/dex/search?q=${encodeURIComponent(q)}`;
        return await cachedUpstreamJson(url.toString(), upstream, 10);
      } catch (err) {
        return Response.json(
          { error: err instanceof Error ? err.message : 'upstream_error' },
          { status: 502 },
        );
      }
    }

    const assetRes = await env.ASSETS.fetch(request);
    return applySecurityHeaders(assetRes);
  },
};
