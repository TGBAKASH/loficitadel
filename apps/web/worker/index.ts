/**
 * LOFI CITADEL — Cloudflare Edge Worker (`apps/web/worker/index.ts`).
 *
 * Serves the static SPA dist bundle via `env.ASSETS.fetch(request)` while adding:
 *   - Edge-cached JSON proxy endpoints (`/api/edge/health`, `/api/edge/deepbook/summary`)
 *     with 10-second CDN TTL (`Cache-Control: public, max-age=10, s-maxage=10`)
 *   - Strict CSP, X-Frame-Options, Referrer-Policy & X-Content-Type-Options headers
 *   - Zero secrets, zero private keys, strict allowlist outbound hosts only
 */

export interface Env {
  ASSETS: {
    fetch: (request: Request) => Promise<Response>;
  };
}

const EDGE_CSP =
  "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com data:; img-src 'self' data: blob: https://aggregator.walrus.space https://aggregator.walrus-testnet.walrus.space https://aggregator.walrus-mainnet.walrus.space https://wal-aggregator-mainnet.staketab.org https://walrus-testnet-aggregator.nodes.guru https://*.walrus.space https://arweave.net https://ipfs.io https://*.sui.io; media-src 'self' blob: data:; worker-src 'self' blob:; connect-src 'self' https://fullnode.mainnet.sui.io https://fullnode.testnet.sui.io https://graphql.mainnet.sui.io https://graphql.testnet.sui.io https://deepbook-indexer.mainnet.mystenlabs.com https://deepbook-indexer.testnet.mystenlabs.com https://api-sui.cetus.zone https://aftermath.finance https://api.dexscreener.com https://aggregator.walrus.space https://aggregator.walrus-mainnet.walrus.space https://wal-aggregator-mainnet.staketab.org https://walrus-mainnet-publisher-1.staketab.org https://upload-relay.mainnet.walrus.space https://publisher.walrus-testnet.walrus.space https://aggregator.walrus-testnet.walrus.space https://walrus-testnet-publisher.nodes.guru https://walrus-testnet-aggregator.nodes.guru https://*.walrus.space https://fonts.googleapis.com https://fonts.gstatic.com blob: data:; object-src 'none'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'";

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

async function cachedUpstreamJson(cacheKeyUrl: string, upstreamUrl: string, ttlSec = 10): Promise<Response> {
  const cacheStore = (caches as unknown as { default?: Cache }).default;
  const reqKey = new Request(cacheKeyUrl, { method: 'GET' });
  if (cacheStore) {
    const cached = await cacheStore.match(reqKey);
    if (cached) return cached;
  }

  const upstreamRes = await fetch(upstreamUrl, {
    headers: { Accept: 'application/json' },
  });
  const body = await upstreamRes.text();
  const out = new Response(body, {
    status: upstreamRes.status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': `public, max-age=${ttlSec}, s-maxage=${ttlSec}`,
      'Access-Control-Allow-Origin': '*',
    },
  });
  if (cacheStore && upstreamRes.ok) {
    await cacheStore.put(reqKey, out.clone());
  }
  return out;
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);

    if (request.method === 'GET' && url.pathname === '/api/edge/health') {
      return Response.json(
        {
          ok: true,
          service: 'lofi-citadel-edge',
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

    if (request.method === 'GET' && url.pathname === '/api/edge/dex-cache') {
      const q = (url.searchParams.get('q') ?? '').trim();
      if (!q || q.length > 160) {
        return Response.json({ error: 'invalid_query' }, { status: 400 });
      }
      try {
        const upstream = q.includes('::')
          ? `https://api.dexscreener.com/tokens/v1/sui/${encodeURIComponent(q)}`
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
