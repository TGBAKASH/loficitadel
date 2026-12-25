/**
 * GLACIER Provider Audit — Targeted Re-Test (::LOFI::LOFI exact casing, exact ?at= params,
 * Tide /v1/prices & SQL table check, Nansen retirement doc, Aftermath Perps, Scallop/NAVI/Suilend events).
 */
import fs from 'node:fs';
import path from 'node:path';

const OUT_DIR = path.resolve('tools/provider-audit/artifacts');
const INODRA_KEY = process.env.INODRA_API_KEY?.trim() || '';

const LOFI_EXACT = '0xf22da9a24ad027cccb5f2d496cbe91de953d363513db08a3a734d361c7c17503::LOFI::LOFI';
const LOFI_PKG = '0xf22da9a24ad027cccb5f2d496cbe91de953d363513db08a3a734d361c7c17503';
const USDC = '0xdba34672e30cb065b1f93e3ab55318768fd6fef66c15942c9f7cb846e2f900e7::usdc::USDC';
const DEEP = '0xdeeb7a4662eec9f2f3def03fb937a663dddaa2e215b8078a284d026b7946c270::deep::DEEP';
const TREASURY = '0xb1a99b2135e594ed62506352a79362a146dda11398cacb187cb42533b66ce69c';

const SUI_GQL = 'https://graphql.mainnet.sui.io/graphql';
const TIDE = 'https://api.tide.ad';
const INODRA = 'https://mainnet-api.inodra.com';

const retest = { ranAtIso: new Date().toISOString(), tide: [], inodra: [], sui: [], defi: [], nansenRetirementDoc: '' };

function sanitize(val, depth = 0) {
  if (depth > 5) return '[TRUNC]';
  if (Array.isArray(val)) return val.slice(0, 5).map((v) => sanitize(v, depth + 1));
  if (val && typeof val === 'object') {
    const out = {};
    for (const k of Object.keys(val).slice(0, 24)) {
      if (/key|secret|token|authorization/i.test(k)) out[k] = '[REDACTED]';
      else out[k] = sanitize(val[k], depth + 1);
    }
    return out;
  }
  if (typeof val === 'string' && val.length > 200) return val.slice(0, 200) + '...';
  return val;
}

async function req(bucket, name, url, init = {}) {
  const t0 = Date.now();
  try {
    const r = await fetch(url, { ...init, signal: AbortSignal.timeout(15000) });
    const ms = Date.now() - t0;
    const text = await r.text();
    let json = null;
    try { json = JSON.parse(text); } catch { json = null; }
    const cost = r.headers.get('x-credits-cost') || r.headers.get('x-inodra-credits-charged');
    const rem = r.headers.get('x-credits-remaining') || r.headers.get('x-inodra-credit-remaining');
    const cls = (r.status === 401 || r.status === 402 || r.status === 403) ? 'BLOCKED' : r.ok ? (json?.errors?.length ? 'PARTIAL' : 'PASS') : 'FAILED';
    console.log(`[${cls}] ${bucket}.${name} | HTTP ${r.status} | ${ms}ms | cost=${cost ?? '?'} | rem=${rem ?? '?'}`);
    const item = { name, url, http: r.status, ms, cost, rem, classification: cls, sample: json ? sanitize(json) : text.slice(0, 350) };
    retest[bucket].push(item);
    return { item, json };
  } catch (e) {
    console.log(`[FAILED] ${bucket}.${name} | ${e.message}`);
    retest[bucket].push({ name, url, http: 0, ms: Date.now() - t0, classification: 'FAILED', error: String(e.message) });
    return { item: null, json: null };
  }
}

// 1. Tide re-tests (uppercase ::LOFI::LOFI + /v1/prices + SQL table schema check)
await req('tide', 'coins.get_LOFI_EXACT', `${TIDE}/v1/coins/${encodeURIComponent(LOFI_EXACT)}`);
await new Promise((r) => setTimeout(r, 650));
await req('tide', 'coins.security_LOFI_EXACT', `${TIDE}/v1/coins/${encodeURIComponent(LOFI_EXACT)}/security`);
await new Promise((r) => setTimeout(r, 650));
await req('tide', 'coins.holders_LOFI_EXACT', `${TIDE}/v1/coins/${encodeURIComponent(LOFI_EXACT)}/holders?limit=5`);
await new Promise((r) => setTimeout(r, 650));
await req('tide', 'coins.pools_LOFI_EXACT', `${TIDE}/v1/coins/${encodeURIComponent(LOFI_EXACT)}/pools?limit=5`);
await new Promise((r) => setTimeout(r, 650));
await req('tide', 'coins.holdersAt_LOFI_EXACT', `${TIDE}/v1/coins/${encodeURIComponent(LOFI_EXACT)}/holders-at?datetime=2026-11-01%2000:00:00&limit=5`);
await new Promise((r) => setTimeout(r, 650));
await req('tide', 'coins.prices_hist_FIXED', `${TIDE}/v1/prices`, {
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify({ coinTypes: ['0x2::sui::SUI', LOFI_EXACT, USDC, DEEP], at: '2026-12-22T06:06:30Z' }),
});
await new Promise((r) => setTimeout(r, 650));
// Check real ClickHouse table name from Tide sql.schema
const sch = await (await fetch(`${TIDE}/v1/sql/schema`)).json();
const tableNames = (sch.tables || []).map((t) => `${t.schema}.${t.table}`);
retest.tideSqlTablesCount = tableNames.length;
retest.tideSqlTablesSample = tableNames.slice(0, 80);
console.log(`Tide SQL tables count=${tableNames.length} | checkpoints match:`, tableNames.filter((n) => n.includes('checkpoint') || n.includes('transaction') || n.includes('liquidat')));
await req('tide', 'sql.execute_fixed', `${TIDE}/v1/sql/execute`, {
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify({ sql: 'SELECT 1 AS ok, now() AS ts', wait_ms: 8000 }),
});

// 2. Inodra re-tests (uppercase ::LOFI::LOFI + exact ?at= parameter + protocols + package stats)
if (INODRA_KEY) {
  const h = { 'x-api-key': INODRA_KEY };
  await req('inodra', 'indexed.coin_holders_LOFI_EXACT', `${INODRA}/v1/coins/${encodeURIComponent(LOFI_EXACT)}/holders?limit=5`, { headers: h });
  await req('inodra', 'indexed.balances_at_2026_11_01', `${INODRA}/v1/accounts/${TREASURY}/balances-at?at=2026-11-01T00:00:00Z`, { headers: h });
  await req('inodra', 'indexed.balances_at_2025_12_31', `${INODRA}/v1/accounts/${TREASURY}/balances-at?at=2025-12-31T23:59:59Z`, { headers: h });
  await req('inodra', 'indexed.stats_protocols', `${INODRA}/v1/chain/stats/protocols`, { headers: h });
  await req('inodra', 'indexed.package_stats_LOFI', `${INODRA}/v1/packages/${LOFI_PKG}/stats`, { headers: h });
  await req('inodra', 'indexed.wallet_stakes_treasury', `${INODRA}/v1/accounts/${TREASURY}/stakes`, { headers: h });
}

// 3. Official Sui GraphQL serviceConfig + 2024 genesis funding tx verification
await req('sui', 'serviceConfig_fixed', SUI_GQL, {
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify({
    query: `query {
      serviceConfig {
        maxQueryDepth
        maxQueryNodes
        maxOutputNodes
        maxQueryPayloadSize
        maxTypeArgumentDepth
        maxTypeArgumentWidth
        requestTimeoutMs
        txPage: maxPageSize(type: "Query", field: "transactions")
        txDefault: defaultPageSize(type: "Query", field: "transactions")
      }
      old2024Tx: transaction(digest: "CDU3XEvChAH1nRK9PVpXHHKsDMereAjK6K9A13TZFmMp") {
        digest
        effects { status timestamp checkpoint { sequenceNumber } }
      }
      coinbaseCheck: address(address: "0x2e4706e435195185d69597fdb69bcab9e57a0fa297a14bbfbe70196017de12be") {
        txs: transactions(first: 1) { nodes { digest effects { timestamp checkpoint { sequenceNumber } } } }
      }
    }`,
  }),
});

// 4. DeFi Active Perps + Lending Liquidation Events (Aftermath, Scallop, NAVI, Suilend details)
await req('defi', 'aftermath_perps_all_markets_usdc', 'https://aftermath.finance/api/perpetuals/all-markets', {
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify({ collateralCoinType: USDC }),
});
await req('defi', 'aftermath_perps_markets_post', 'https://aftermath.finance/api/perpetuals/markets', {
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify({}),
});
const SCALLOP_PKG = '0xefe8b36d5b2e43728cc323298626b83177803521d195cfb11e15b910e892fddf';
const SCALLOP_MARKET = '0xa757975255146dc9686aa823b7838b507f315d704f428cbadad2f4ea061939d9';
await req('defi', 'scallop_gql_market_and_liquidations', SUI_GQL, {
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify({
    query: `query {
      market: object(address: "${SCALLOP_MARKET}") { version asMoveObject { contents { type { repr } json } } }
      liq: events(last: 5, filter: { type: "${SCALLOP_PKG}::liquidate::LiquidateEvent" }) { nodes { timestamp transaction { digest } contents { json } } }
      ob: objects(first: 3, filter: { type: "${SCALLOP_PKG}::obligation::Obligation" }) { nodes { address asMoveObject { contents { json } } } }
    }`,
  }),
});

// Check NAVI package modules & LiquidationEvent via Sui GraphQL
const naviPkg = '0xd899cf7d2b5db716bd2cf55599fb0d5ee38a3061e7b6bb6eebf73fa5bc4c81ca';
await req('defi', 'navi_gql_liquidation_events', SUI_GQL, {
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify({
    query: `query {
      liq: events(last: 5, filter: { module: "${naviPkg}::lending" }) { nodes { timestamp contents { type { repr } json } } }
    }`,
  }),
});

// Full Suilend LiquidateEvent & Reserve details (no truncation) for Heatmap PoC
const SUILEND_PKG = '0xf95b06141ed4a174f239417323bde3f209b972f5930d8521ea38a52aff3a6ddf';
const suiLiq = await req('defi', 'suilend_liq_full', SUI_GQL, {
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify({
    query: `query {
      events(last: 25, filter: { type: "${SUILEND_PKG}::lending_market::LiquidateEvent" }) {
        nodes { timestamp transaction { digest } contents { json } }
      }
    }`,
  }),
});
if (suiLiq.json?.data?.events?.nodes) {
  fs.writeFileSync(path.join(OUT_DIR, 'suilend_liquidations_25.json'), JSON.stringify(suiLiq.json.data.events.nodes, null, 2));
}

// Also save raw DeepBook /ohclv/SUI_USDC (168h = 7 days!) and DeepBook live margin positions summary
const ohclv7d = await (await fetch('https://deepbook-indexer.mainnet.mystenlabs.com/ohclv/SUI_USDC?interval=1h&limit=168')).json();
fs.writeFileSync(path.join(OUT_DIR, 'deepbook_ohclv_sui_usdc_168h.json'), JSON.stringify(ohclv7d, null, 2));

const marginAll = await (await fetch('https://deepbook-indexer.mainnet.mystenlabs.com/margin_manager_states?max_risk_ratio=100.0')).json();
fs.writeFileSync(path.join(OUT_DIR, 'deepbook_margin_states_live.json'), JSON.stringify(marginAll, null, 2));
console.log(`Saved deepbook_ohclv_sui_usdc_168h.json (candles=${ohclv7d?.candles?.length ?? 0}) and deepbook_margin_states_live.json (positions=${Array.isArray(marginAll) ? marginAll.length : 0})`);

// 5. Full Nansen retirement notice text
const nRet = await (await fetch('https://docs.nansen.ai/api/changelog/29-10-2026-chain-retirement.md')).text();
retest.nansenRetirementDoc = nRet.slice(0, 4500);

fs.writeFileSync(path.join(OUT_DIR, 'retest_results.json'), JSON.stringify(retest, null, 2));
console.log('=== RETEST DONE ===');
