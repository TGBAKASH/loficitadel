/**
 * GLACIER Provider Audit — Batch 5 (Lending, CLMM, Perps, BlockVision) & Batch 6 (Nansen)
 * Read-only, zero secrets logged, confirms Dec 2026 shutdowns/retirements empirically.
 */
import fs from 'node:fs';
import path from 'node:path';

const OUT_DIR = path.resolve('tools/provider-audit/artifacts');
fs.mkdirSync(OUT_DIR, { recursive: true });

const SUI_GQL = 'https://graphql.mainnet.sui.io/graphql';
const LOFI = '0xf22da9a24ad027cccb5f2d496cbe91de953d363513db08a3a734d361c7c17503::lofi::LOFI';
const TREASURY = '0xb1a99b2135e594ed62506352a79362a146dda11398cacb187cb42533b66ce69c';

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

async function probeHttp(name, url, init = {}) {
  const t0 = Date.now();
  try {
    const r = await fetch(url, { ...init, signal: AbortSignal.timeout(12000) });
    const ms = Date.now() - t0;
    const text = await r.text();
    let json = null;
    try { json = JSON.parse(text); } catch { json = null; }
    const cls = (r.status === 401 || r.status === 402 || r.status === 403) ? 'BLOCKED' : r.ok ? 'PASS' : 'FAILED';
    console.log(`[${cls}] ${name} | HTTP ${r.status} | ${ms}ms | bytes=${text.length}`);
    return {
      name,
      url,
      method: init.method || 'GET',
      http: r.status,
      ms,
      bodyBytes: text.length,
      classification: cls,
      paymentHeader: r.headers.get('payment-required') || r.headers.get('www-authenticate') || null,
      creditsRemaining: r.headers.get('x-nansen-credits-remaining') || null,
      sample: json ? sanitize(json) : text.slice(0, 350),
    };
  } catch (e) {
    console.log(`[FAILED] ${name} | ${e.message || e}`);
    return { name, url, http: 0, ms: Date.now() - t0, classification: 'FAILED', error: String(e.message || e) };
  }
}

async function suiGql(name, query, variables = {}) {
  const t0 = Date.now();
  try {
    const r = await fetch(SUI_GQL, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ query, variables }),
      signal: AbortSignal.timeout(12000),
    });
    const ms = Date.now() - t0;
    const json = await r.json();
    const cls = r.ok ? (json?.errors?.length ? 'PARTIAL' : 'PASS') : 'FAILED';
    console.log(`[${cls}] gql.${name} | HTTP ${r.status} | ${ms}ms`);
    return { name, http: r.status, ms, classification: cls, sample: sanitize(json) };
  } catch (e) {
    console.log(`[FAILED] gql.${name} | ${e.message || e}`);
    return { name, http: 0, ms: Date.now() - t0, classification: 'FAILED', error: String(e.message || e) };
  }
}

const protocolResults = [];

// 1. Bluefin Perps shutdown verification
protocolResults.push(await probeHttp('bluefin_legacy_perps_exchangeInfo', 'https://dapi.api.sui-prod.bluefin.io/exchangeInfo'));
protocolResults.push(await probeHttp('bluefin_legacy_perps_ticker', 'https://dapi.api.sui-prod.bluefin.io/ticker?symbol=SUI-PERP'));

// 2. NAVI Protocol public pools & open-api
protocolResults.push(await probeHttp('navi_open_api_pools', 'https://open-api.naviprotocol.io/api/navi/pools?env=prod'));
protocolResults.push(await probeHttp('navi_open_api_mcp_probe', 'https://open-api.naviprotocol.io/api/mcp'));

// 3. Scallop official public API
protocolResults.push(await probeHttp('scallop_addresses', 'https://sui.apis.scallop.io/addresses/66c71759a742b7c326939a40'));
protocolResults.push(await probeHttp('scallop_query_market', 'https://sdk.api.scallop.io/api/market'));
protocolResults.push(await probeHttp('scallop_query_market_alt', 'https://sui.apis.scallop.io/api/market/migrate'));

// 4. Suilend direct on-chain LendingMarket & Obligation & LiquidateEvent
const SUILEND_PKG = '0xf95b06141ed4a174f239417323bde3f209b972f5930d8521ea38a52aff3a6ddf';
const SUILEND_MARKET = '0x84030d26d85eaa7035084a057f2f11f701b7e2e4eda87551becbc7c97505ece1';
protocolResults.push(await suiGql('suilend_lending_market', `query {
  object(address: "${SUILEND_MARKET}") {
    version
    asMoveObject { contents { type { repr } json } }
  }
}`));
protocolResults.push(await suiGql('suilend_liquidate_events', `query {
  events(last: 5, filter: { type: "${SUILEND_PKG}::lending_market::LiquidateEvent" }) {
    nodes { timestamp transaction { digest } contents { json } }
  }
}`));
protocolResults.push(await suiGql('suilend_obligations_sample', `query {
  objects(first: 5, filter: { type: "${SUILEND_PKG}::obligation::Obligation" }) {
    nodes { address asMoveObject { contents { json } } }
  }
}`));

// 5. Aftermath Perps API check
protocolResults.push(await probeHttp('aftermath_perps_markets', 'https://aftermath.finance/api/perpetuals/all-markets', {
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify({}),
}));

// 6. Astros / Kriya / Suilend REST probes
protocolResults.push(await probeHttp('suilend_api_probe', 'https://api.suilend.fi/lending/market'));
protocolResults.push(await probeHttp('astros_markets_probe', 'https://api.astros.ag/v1/markets'));

// 7. Cetus SUI/USDC pool tick manager dynamic fields
protocolResults.push(await suiGql('cetus_sui_usdc_pool_dynamic_fields', `query {
  object(address: "0xcf994611fd4c48e277ce3ffd4d4364c914af2c3cbb05f7bf6facd371de688630") {
    asMoveObject {
      contents { json }
      dynamicFields(first: 5) {
        nodes { name { type { repr } json } value { __typename ... on MoveValue { json } } }
      }
    }
  }
}`));

// 8. BlockVision keyless probe
protocolResults.push(await probeHttp('blockvision_keyless_account_coins', `https://api.blockvision.org/v2/sui/account/coins?account=${TREASURY}`));

// 9. Nansen competitor probe (keyless unless NANSEN_API_KEY present)
const nansenKey = process.env.NANSEN_API_KEY?.trim() || '';
const nansenHeaders = { 'content-type': 'application/json', ...(nansenKey ? { apikey: nansenKey } : {}) };
const nansenResults = [];
nansenResults.push(await probeHttp('nansen_tgm_token_info_sui', 'https://api.nansen.ai/api/v1/tgm/token-information', {
  method: 'POST',
  headers: nansenHeaders,
  body: JSON.stringify({ chain: 'sui', token_address: LOFI, timeframe: '7d' }),
}));
nansenResults.push(await probeHttp('nansen_profiler_balance_sui', 'https://api.nansen.ai/api/v1/profiler/address/current-balance', {
  method: 'POST',
  headers: nansenHeaders,
  body: JSON.stringify({ chain: 'sui', address: TREASURY, hide_spam_token: true }),
}));
nansenResults.push(await probeHttp('nansen_indicators_sui_check', 'https://api.nansen.ai/api/v1/tgm/nansen-indicators', {
  method: 'POST',
  headers: nansenHeaders,
  body: JSON.stringify({ chain: 'sui', token_address: LOFI }),
}));
// Check Nansen official retirement changelog doc
nansenResults.push(await probeHttp('nansen_retirement_notice', 'https://docs.nansen.ai/api/changelog/29-10-2026-chain-retirement.md'));

fs.writeFileSync(path.join(OUT_DIR, 'protocols_nansen_results.json'), JSON.stringify({
  ranAtIso: new Date().toISOString(),
  protocolsAndDefi: protocolResults,
  nansenAudit: nansenResults,
}, null, 2));
console.log('=== BATCH 5+6 DONE | saved tools/provider-audit/artifacts/protocols_nansen_results.json ===');
