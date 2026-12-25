/**
 * GLACIER Provider Audit — Batch 1: Tide (api.tide.ad & graphql.tide.ad)
 * Read-only, hard credit budget cap (250 credits), zero secrets written or logged.
 */
import fs from 'node:fs';
import path from 'node:path';

const OUT_DIR = path.resolve('tools/provider-audit/artifacts');
fs.mkdirSync(OUT_DIR, { recursive: true });

const API_KEY = process.env.TIDE_API_KEY?.trim() || '';
const BASE = 'https://api.tide.ad';
const GQL = 'https://graphql.tide.ad/graphql';

// Shared reconciliation targets
const LOFI = '0xf22da9a24ad027cccb5f2d496cbe91de953d363513db08a3a734d361c7c17503::lofi::LOFI';
const DEEP = '0xdeeb7a4662eec9f2f3def03fb937a663dddaa2e215b8078a284d026b7946c270::deep::DEEP';
const USDC = '0xdba34672e30cb065b1f93e3ab55318768fd6fef66c15942c9f7cb846e2f900e7::usdc::USDC';
const TREASURY = '0xb1a99b2135e594ed62506352a79362a146dda11398cacb187cb42533b66ce69c';
const CONTROL_TX = '38oAVkz6vhh4WzBwdCQrBpo1cp7a3x4ByfAYJd5o7rjm';
const LOFI_PKG = '0xf22da9a24ad027cccb5f2d496cbe91de953d363513db08a3a734d361c7c17503';

const MAX_BUDGET = 250;
let totalCredits = 0;
const results = [];

function headers(extra = {}) {
  const h = { Accept: 'application/json', ...extra };
  if (API_KEY) h['x-api-key'] = API_KEY;
  return h;
}

function sanitize(val, depth = 0) {
  if (depth > 5) return '[TRUNC]';
  if (Array.isArray(val)) return val.slice(0, 3).map((v) => sanitize(v, depth + 1));
  if (val && typeof val === 'object') {
    const out = {};
    const keys = Object.keys(val);
    for (const k of keys.slice(0, 22)) {
      if (/key|secret|token|authorization/i.test(k)) out[k] = '[REDACTED]';
      else out[k] = sanitize(val[k], depth + 1);
    }
    if (keys.length > 22) out.__moreKeys = keys.length - 22;
    return out;
  }
  if (typeof val === 'string' && val.length > 180) return val.slice(0, 180) + '...';
  return val;
}

async function runTest(name, url, init = {}, estCredits = 0) {
  if (totalCredits + estCredits > MAX_BUDGET) {
    results.push({ name, url, status: 'SKIPPED_BUDGET', estCredits });
    return null;
  }
  const t0 = Date.now();
  try {
    const res = await fetch(url, { ...init, signal: AbortSignal.timeout(15000) });
    const ms = Date.now() - t0;
    const costHdr = res.headers.get('x-credits-cost');
    const remHdr = res.headers.get('x-credits-remaining') || res.headers.get('x-ratelimit-remaining');
    const rateLimit = res.headers.get('x-ratelimit-limit');
    const charged = costHdr !== null ? Number(costHdr) || 0 : 0;
    totalCredits += charged;
    const text = await res.text();
    let json = null;
    try { json = JSON.parse(text); } catch { json = null; }
    const rec = {
      name,
      method: init.method || 'GET',
      url,
      http: res.status,
      ms,
      creditsCharged: costHdr,
      creditsRemaining: remHdr,
      rateLimit,
      bodyBytes: text.length,
      classification:
        res.status === 401 || res.status === 402 || res.status === 403
          ? 'BLOCKED'
          : res.ok
            ? (json?.error || json?.errors?.length ? 'PARTIAL' : 'PASS')
            : 'FAILED',
      sample: json ? sanitize(json) : text.slice(0, 400),
    };
    results.push(rec);
    console.log(`[${rec.classification}] ${name} | HTTP ${res.status} | ${ms}ms | cost=${costHdr ?? '?'} | bytes=${text.length}`);
    await new Promise((r) => setTimeout(r, 650)); // respect 2 RPS keyless limit
    return { rec, json };
  } catch (e) {
    const rec = { name, method: init.method || 'GET', url, http: 0, ms: Date.now() - t0, classification: 'FAILED', error: String(e.message || e) };
    results.push(rec);
    console.log(`[FAILED] ${name} | ${rec.error}`);
    return null;
  }
}

console.log(`=== TIDE AUDIT START (mode=${API_KEY ? 'KEYED' : 'KEYLESS'}, cap=${MAX_BUDGET}cr) ===`);

// 1. Free / Meta endpoints (0 cr)
await runTest('meta.status', `${BASE}/v0/status`, { headers: headers() }, 0);
await runTest('sql.pulse', `${BASE}/v1/sql/pulse`, { headers: headers() }, 0);
await runTest('stream.replayInfo', `${BASE}/v0/stream/replay-info`, { headers: headers() }, 0);
await runTest('sql.schema', `${BASE}/v1/sql/schema`, { headers: headers() }, 0);
if (API_KEY) {
  await runTest('account.get', `${BASE}/v0/account`, { headers: headers() }, 0);
}

// 2. Network stats (1 cr each)
await runTest('epochs.list', `${BASE}/v1/epochs?limit=3`, { headers: headers() }, 1);
await runTest('validators.list', `${BASE}/v1/validators?limit=3`, { headers: headers() }, 1);

// 3. Transaction parse on control tx (1 cr)
await runTest('tx.get_control', `${BASE}/v0/transactions`, {
  method: 'POST',
  headers: headers({ 'content-type': 'application/json' }),
  body: JSON.stringify({ transactions: [CONTROL_TX] }),
}, 1);

// 4. Coin metadata & security on LOFI, DEEP, USDC
await runTest('coins.get_LOFI', `${BASE}/v1/coins/${encodeURIComponent(LOFI)}`, { headers: headers() }, 1);
await runTest('coins.security_LOFI', `${BASE}/v1/coins/${encodeURIComponent(LOFI)}/security`, { headers: headers() }, 2);
await runTest('coins.get_DEEP', `${BASE}/v1/coins/${encodeURIComponent(DEEP)}`, { headers: headers() }, 1);
await runTest('coins.security_USDC', `${BASE}/v1/coins/${encodeURIComponent(USDC)}/security`, { headers: headers() }, 2);

// 5. Token holders, pools, trades, candles
await runTest('coins.holders_LOFI', `${BASE}/v1/coins/${encodeURIComponent(LOFI)}/holders?limit=5`, { headers: headers() }, 5);
await runTest('coins.pools_LOFI', `${BASE}/v1/coins/${encodeURIComponent(LOFI)}/pools?limit=5`, { headers: headers() }, 2);
await runTest('coins.trades_LOFI', `${BASE}/v1/coins/${encodeURIComponent(LOFI)}/trades?limit=5`, { headers: headers() }, 2);
await runTest('coins.candles_SUI', `${BASE}/v1/coins/${encodeURIComponent('0x2::sui::SUI')}/candles?interval=1h&limit=5`, { headers: headers() }, 2);

// 6. Historical USD prices (Dec 22, 2026 tx window)
await runTest('coins.prices_hist', `${BASE}/v1/prices`, {
  method: 'POST',
  headers: headers({ 'content-type': 'application/json' }),
  body: JSON.stringify({
    coins: ['0x2::sui::SUI', LOFI, USDC],
    timestamp: '2026-12-22T12:00:00Z',
  }),
}, 3);

// 7. Wallet balances, history, identity, fundedBy, pnl, positions
await runTest('wallet.balances_treasury', `${BASE}/v1/wallet/${TREASURY}/balances?limit=5`, { headers: headers() }, 10);
await runTest('wallet.history_treasury', `${BASE}/v1/wallet/${TREASURY}/history?limit=5`, { headers: headers() }, 10);
await runTest('wallet.identity_treasury', `${BASE}/v1/wallet/${TREASURY}/identity`, { headers: headers() }, 1);
await runTest('wallet.fundedBy_treasury', `${BASE}/v1/wallet/${TREASURY}/funded-by`, { headers: headers() }, 10);
await runTest('wallet.pnl_treasury', `${BASE}/v1/wallet/${TREASURY}/pnl?limit=5`, { headers: headers() }, 10);
await runTest('wallet.positions_treasury', `${BASE}/v1/wallet/${TREASURY}/positions`, { headers: headers() }, 10);

// 8. Package versions & Parchment perps
await runTest('packages.versions_LOFI', `${BASE}/v1/packages/${LOFI_PKG}/versions`, { headers: headers() }, 2);
await runTest('parchment.overview', `${BASE}/v1/parchment`, { headers: headers() }, 1);
await runTest('perpsplexity.solvency', `${BASE}/v1/perpsplexity/solvency`, { headers: headers() }, 1);

// 9. Historical holders-at (25 cr) + balance-at (10 cr)
await runTest('wallet.balanceAt_treasury', `${BASE}/v1/wallet/${TREASURY}/balance-at?coinType=${encodeURIComponent('0x2::sui::SUI')}&datetime=2026-11-01%2000:00:00`, { headers: headers() }, 10);
await runTest('coins.holdersAt_LOFI', `${BASE}/v1/coins/${encodeURIComponent(LOFI)}/holders-at?datetime=2026-11-01%2000:00:00&limit=5`, { headers: headers() }, 25);

// 10. SQL historical query (LIMIT 5 on checkpoints)
await runTest('sql.execute_checkpoints', `${BASE}/v1/sql/execute`, {
  method: 'POST',
  headers: headers({ 'content-type': 'application/json' }),
  body: JSON.stringify({
    sql: 'SELECT sequence_number, block_time, total_transaction_blocks FROM sui.checkpoints ORDER BY sequence_number DESC LIMIT 5',
    wait_ms: 12000,
  }),
}, 25);

// 11. GraphQL archival checkpoint #1 + control tx
await runTest('graphql.archive_cp1', GQL, {
  method: 'POST',
  headers: headers({ 'content-type': 'application/json' }),
  body: JSON.stringify({
    query: `query { checkpoint(sequenceNumber: 1) { sequenceNumber digest timestamp } transaction(digest: "${CONTROL_TX}") { digest effects { status timestamp checkpoint { sequenceNumber } } } }`,
  }),
}, 10);

const out = {
  provider: 'tide',
  mode: API_KEY ? 'KEYED' : 'KEYLESS',
  ranAtIso: new Date().toISOString(),
  totalCreditsObserved: totalCredits,
  results,
};
fs.writeFileSync(path.join(OUT_DIR, 'tide_results.json'), JSON.stringify(out, null, 2));
console.log(`=== TIDE AUDIT DONE | observed_credits=${totalCredits} | saved tools/provider-audit/artifacts/tide_results.json ===`);
