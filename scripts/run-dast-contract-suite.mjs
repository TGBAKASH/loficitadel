#!/usr/bin/env node
/**
 * GLACIER — Edge Worker DAST & Security Contract Verifier (`run-zap-baseline.mjs`).
 *
 * Tests a live local `npx wrangler dev --local --port 8787` instance (zero telemetry,
 * zero external uploads) for:
 *   - Strict CSP, HSTS, X-Frame-Options: DENY, X-Content-Type-Options: nosniff
 *   - Rejection of unauthorized CORS `Origin` (HTTP 403)
 *   - Rejection of malformed query parameters / tx bytes (HTTP 400)
 *   - Rejection of oversized POST payloads (HTTP 413)
 *   - Rate-limit `429 Retry-After` enforcement on `/api/edge/intel/url-audit`
 */
const BASE = (process.env.GLACIER_DAST_URL || 'http://127.0.0.1:8787').replace(/\/$/, '');

async function assertCase(name, fn) {
  try {
    await fn();
    console.log(`[PASS] ${name}`);
    return true;
  } catch (err) {
    console.error(`[FAIL] ${name}: ${err instanceof Error ? err.message : String(err)}`);
    return false;
  }
}

function assert(cond, msg) {
  if (!cond) throw new Error(msg);
}

async function main() {
  const results = [];

  results.push(
    await assertCase('SPA root serves strict CSP, HSTS, X-Frame-Options: DENY & nosniff', async () => {
      const r = await fetch(`${BASE}/`);
      assert(r.ok, `Expected 200, got ${r.status}`);
      assert((r.headers.get('content-security-policy') || '').includes("default-src 'self'"), 'Missing strict CSP');
      assert((r.headers.get('strict-transport-security') || '').includes('max-age='), 'Missing HSTS');
      assert(r.headers.get('x-frame-options') === 'DENY', `Expected X-Frame-Options DENY, got ${r.headers.get('x-frame-options')}`);
      assert(r.headers.get('x-content-type-options') === 'nosniff', 'Missing nosniff');
    }),
  );

  results.push(
    await assertCase('Share/Check SSR routes (/check, /check?scan=LOFI, /card/, /card/0x2::sui::SUI) return HTTP 200 HTML', async () => {
      for (const route of ['/check', '/check?scan=LOFI', '/card/', '/card/0x2::sui::SUI']) {
        const r = await fetch(`${BASE}${route}`);
        assert(r.status === 200, `Expected 200 on ${route}, got ${r.status}`);
        assert((r.headers.get('content-type') || '').includes('text/html'), `Expected text/html on ${route}`);
        const html = await r.text();
        if (route === '/card/0x2::sui::SUI' || route === '/check?scan=LOFI') {
          assert(html.includes('og:image'), `Missing og:image meta tag on ${route}`);
        }
      }
    }),
  );

  results.push(
    await assertCase('Unknown /api/edge/* route returns HTTP 404 JSON (never SPA HTML)', async () => {
      const r = await fetch(`${BASE}/api/edge/__not_found__`);
      assert(r.status === 404, `Expected 404, got ${r.status}`);
      assert((r.headers.get('content-type') || '').includes('application/json'), 'Expected application/json on unknown edge route');
      const j = await r.json();
      assert(j.error === 'not_found', `Expected error=not_found, got ${JSON.stringify(j)}`);
    }),
  );

  results.push(
    await assertCase('coin-xray accepts ?coinType= alias cleanly', async () => {
      const r = await fetch(`${BASE}/api/edge/v1/coin-xray?coinType=0x2::sui::SUI`);
      assert(r.status === 200, `Expected 200 on ?coinType= alias, got ${r.status}`);
      assert((r.headers.get('content-type') || '').includes('application/json'), 'Expected application/json');
    }),
  );

  results.push(
    await assertCase('Health endpoint reports buildVersion & JSON CSP', async () => {
      const r = await fetch(`${BASE}/api/edge/health`);
      assert(r.status === 200, `Expected 200, got ${r.status}`);
      assert((r.headers.get('content-security-policy') || '').includes("default-src 'none'"), 'Missing JSON CSP');
      const j = await r.json();
      assert(j.ok === true && typeof j.buildVersion === 'string', 'Invalid health payload');
    }),
  );

  results.push(
    await assertCase('Unauthorized cross-origin request rejected with HTTP 403', async () => {
      const r = await fetch(`${BASE}/api/edge/health`, { headers: { Origin: 'https://evil-attacker.example' } });
      assert(r.status === 403, `Expected 403, got ${r.status}`);
    }),
  );

  results.push(
    await assertCase('Malformed coin-xray type returns HTTP 400', async () => {
      const r = await fetch(`${BASE}/api/edge/v1/coin-xray?type=not-a-coin-type`);
      assert(r.status === 400, `Expected 400, got ${r.status}`);
    }),
  );

  results.push(
    await assertCase('Oversized ptb-dryrun body (>128 KiB raw / ~175 KB b64) rejected with HTTP 413', async () => {
      const huge = 'A'.repeat(180_000);
      const r = await fetch(`${BASE}/api/edge/v1/ptb-dryrun`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ txBytesBase64: huge, network: 'mainnet' }),
      });
      assert(r.status === 413, `Expected 413, got ${r.status}`);
    }),
  );

  results.push(
    await assertCase('Unsupported HTTP method (DELETE) returns HTTP 405', async () => {
      const r = await fetch(`${BASE}/api/edge/intel/status`, { method: 'DELETE' });
      assert(r.status === 405, `Expected 405, got ${r.status}`);
    }),
  );

  results.push(
    await assertCase('url-audit enforces 20 req/60s rate limit with 429 Retry-After', async () => {
      // Run bounded burst (concurrency 6) so all 24 probes finish inside the 60s window
      // even against a distributed remote Cloudflare Worker.
      let saw429 = false;
      let missingRetryHeader = false;
      const total = 24;
      const batchSize = 6;
      for (let start = 0; start < total && !saw429; start += batchSize) {
        const batch = Array.from({ length: Math.min(batchSize, total - start) }, (_, offset) => {
          const i = start + offset;
          return fetch(`${BASE}/api/edge/intel/url-audit?url=${encodeURIComponent(`https://example${i}.test`)}`);
        });
        const responses = await Promise.all(batch);
        for (const r of responses) {
          if (r.status === 429) {
            if (!(Number(r.headers.get('retry-after') || '0') > 0)) {
              missingRetryHeader = true;
            }
            saw429 = true;
            break;
          }
        }
      }
      assert(saw429, 'Expected HTTP 429 within 24 burst requests to /api/edge/intel/url-audit');
      assert(!missingRetryHeader, 'Missing Retry-After header on 429');
    }),
  );

  if (results.some((ok) => !ok)) process.exit(1);
  console.log(`DAST CONTRACT SUITE PASSED — ${results.length}/${results.length} checks green against ${BASE}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
