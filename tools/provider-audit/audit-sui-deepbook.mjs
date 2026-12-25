/**
 * GLACIER Provider Audit — Batch 3 (Official Sui Infra) & Batch 4 (DeepBook v3 Indexer)
 * Zero API keys required. Tests GraphQL limits, exact archival retention cliff,
 * SuiGrpcClient resumable checkpoint stream, and ALL DeepBook v3 Margin & OHLCV endpoints.
 */
import fs from 'node:fs';
import path from 'node:path';
import { SuiGrpcClient } from '@mysten/sui/grpc';

const OUT_DIR = path.resolve('tools/provider-audit/artifacts');
fs.mkdirSync(OUT_DIR, { recursive: true });

const SUI_GQL = 'https://graphql.mainnet.sui.io/graphql';
const SUI_GRPC = 'https://fullnode.mainnet.sui.io:443';
const DB_BASE = 'https://deepbook-indexer.mainnet.mystenlabs.com';

const TREASURY = '0xb1a99b2135e594ed62506352a79362a146dda11398cacb187cb42533b66ce69c';
const CONTROL_TX = '38oAVkz6vhh4WzBwdCQrBpo1cp7a3x4ByfAYJd5o7rjm';

function sanitize(val, depth = 0) {
  if (depth > 5) return '[TRUNC]';
  if (Array.isArray(val)) return val.slice(0, 3).map((v) => sanitize(v, depth + 1));
  if (val && typeof val === 'object') {
    const out = {};
    const keys = Object.keys(val);
    for (const k of keys.slice(0, 22)) {
      out[k] = sanitize(val[k], depth + 1);
    }
    if (keys.length > 22) out.__moreKeys = keys.length - 22;
    return out;
  }
  if (typeof val === 'string' && val.length > 180) return val.slice(0, 180) + '...';
  return val;
}

async function gqlCall(name, query, variables = {}) {
  const t0 = Date.now();
  try {
    const r = await fetch(SUI_GQL, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ query, variables }),
      signal: AbortSignal.timeout(12000),
    });
    const ms = Date.now() - t0;
    const text = await r.text();
    let json = null;
    try { json = JSON.parse(text); } catch { json = null; }
    const rec = {
      name,
      http: r.status,
      ms,
      bodyBytes: text.length,
      rateLimitHeaders: {
        limit: r.headers.get('x-ratelimit-limit'),
        remaining: r.headers.get('x-ratelimit-remaining'),
        retryAfter: r.headers.get('retry-after'),
      },
      classification: r.ok ? (json?.errors?.length ? 'PARTIAL' : 'PASS') : 'FAILED',
      sample: json ? sanitize(json) : text.slice(0, 300),
    };
    console.log(`[${rec.classification}] sui.${name} | HTTP ${r.status} | ${ms}ms | bytes=${text.length}`);
    return { rec, json };
  } catch (e) {
    const rec = { name, http: 0, ms: Date.now() - t0, classification: 'FAILED', error: String(e.message || e) };
    console.log(`[FAILED] sui.${name} | ${rec.error}`);
    return { rec, json: null };
  }
}

async function dbGet(name, urlPath) {
  const t0 = Date.now();
  try {
    const r = await fetch(`${DB_BASE}${urlPath}`, { signal: AbortSignal.timeout(12000) });
    const ms = Date.now() - t0;
    const text = await r.text();
    let json = null;
    try { json = JSON.parse(text); } catch { json = null; }
    const count = Array.isArray(json) ? json.length : json?.candles?.length ?? null;
    const rec = {
      name,
      url: `${DB_BASE}${urlPath}`,
      http: r.status,
      ms,
      bodyBytes: text.length,
      itemCount: count,
      classification: r.ok ? 'PASS' : (r.status === 404 ? 'FAILED' : 'PARTIAL'),
      sample: json ? sanitize(json) : text.slice(0, 300),
    };
    console.log(`[${rec.classification}] db.${name} | HTTP ${r.status} | ${ms}ms | items=${count ?? '-'} | bytes=${text.length}`);
    return { rec, json };
  } catch (e) {
    const rec = { name, url: `${DB_BASE}${urlPath}`, http: 0, ms: Date.now() - t0, classification: 'FAILED', error: String(e.message || e) };
    console.log(`[FAILED] db.${name} | ${rec.error}`);
    return { rec, json: null };
  }
}

// === BATCH 3: OFFICIAL SUI INFRA ===
const suiResults = [];
const cfg = await gqlCall('serviceConfig', `query {
  serviceConfig {
    maxQueryDepth
    maxQueryNodes
    maxOutputNodes
    maxQueryPayloadSize
    maxTypeArgumentDepth
    maxTypeArgumentWidth
    maxPageSize
    defaultPageSize
    requestTimeoutMs
  }
  chainIdentifier
  checkpoint { sequenceNumber digest timestamp networkTotalTransactions }
}`);
suiResults.push(cfg.rec);
const tipCp = cfg.json?.data?.checkpoint?.sequenceNumber || 359800000;

suiResults.push((await gqlCall('archive_cp1', `query {
  checkpoint(sequenceNumber: 1) { sequenceNumber digest timestamp epoch { epochId } }
}`)).rec);

suiResults.push((await gqlCall('control_tx', `query {
  transaction(digest: "${CONTROL_TX}") {
    digest
    sender { address }
    effects {
      status
      timestamp
      checkpoint { sequenceNumber }
      gasEffects { gasSummary { computationCost storageCost storageRebate } }
      balanceChanges(first: 6) { nodes { owner { address } coinType { repr } amount } }
    }
  }
}`)).rec);

// Probe retention cliff across checkpoints (30d ~ 6M-10M cps back depending on rate, let's test absolute past checkpoints!)
const cpProbes = [1000, 10000000, 50000000, 100000000, 200000000, 300000000, 340000000, Math.max(1, tipCp - 10_000_000)];
for (const cp of cpProbes) {
  const res = await gqlCall(`retention_tx_at_cp_${cp}`, `query {
    transactions(first: 1, filter: { afterCheckpoint: ${cp}, beforeCheckpoint: ${cp + 100} }) {
      nodes { digest effects { timestamp checkpoint { sequenceNumber } } }
    }
  }`);
  suiResults.push({ ...res.rec, checkpointProbed: cp, hasData: (res.json?.data?.transactions?.nodes?.length ?? 0) > 0 });
}

// Earliest available filtered transaction on public GraphQL
suiResults.push((await gqlCall('earliest_tx_filtered', `query {
  transactions(first: 1) {
    nodes { digest effects { timestamp checkpoint { sequenceNumber } } }
  }
}`)).rec);

// Official SuiGrpcClient test (listBalances + listOwnedObjects + 4s resumable streamCheckpoints)
const grpcResults = [];
try {
  const client = new SuiGrpcClient({ network: 'mainnet', baseUrl: SUI_GRPC });
  const t0 = Date.now();
  const bal = await client.listBalances({ owner: TREASURY });
  grpcResults.push({ name: 'grpc.listBalances', ms: Date.now() - t0, classification: 'PASS', sample: sanitize(bal) });
  console.log(`[PASS] sui.grpc.listBalances | ${Date.now() - t0}ms | count=${bal?.balances?.length ?? 0}`);

  const t1 = Date.now();
  const objs = await client.listOwnedObjects({ owner: TREASURY, limit: 3, include: { display: true } });
  grpcResults.push({ name: 'grpc.listOwnedObjects', ms: Date.now() - t1, classification: 'PASS', sample: sanitize(objs) });
  console.log(`[PASS] sui.grpc.listOwnedObjects | ${Date.now() - t1}ms | count=${objs?.objects?.length ?? 0}`);

  // 4-second checkpoint stream check
  const t2 = Date.now();
  let frames = 0;
  let resumeTokenSample = null;
  let latestSeq = null;
  const streamErr = [];
  if (typeof client.streamCheckpoints === 'function') {
    const abort = new AbortController();
    const timer = setTimeout(() => abort.abort(), 4000);
    try {
      for await (const frame of client.streamCheckpoints({ signal: abort.signal })) {
        frames += 1;
        latestSeq = frame?.checkpoint?.sequenceNumber ?? latestSeq;
        if (frame?.resumeToken) resumeTokenSample = String(frame.resumeToken).slice(0, 32) + '...';
        if (frames >= 3) { abort.abort(); break; }
      }
    } catch (e) {
      if (!abort.signal.aborted) streamErr.push(String(e.message || e));
    } finally {
      clearTimeout(timer);
    }
    grpcResults.push({
      name: 'grpc.streamCheckpoints',
      ms: Date.now() - t2,
      classification: frames > 0 ? 'PASS' : 'PARTIAL',
      framesReceived: frames,
      latestSeq,
      hasResumeToken: Boolean(resumeTokenSample),
      error: streamErr[0] || null,
    });
    console.log(`[${frames > 0 ? 'PASS' : 'PARTIAL'}] sui.grpc.streamCheckpoints | frames=${frames} | seq=${latestSeq} | err=${streamErr[0] || 'none'}`);
  } else {
    grpcResults.push({ name: 'grpc.streamCheckpoints', classification: 'FAILED', error: 'method_not_on_client_3.2.0', methods: Object.getOwnPropertyNames(Object.getPrototypeOf(client)) });
    console.log('[FAILED] sui.grpc.streamCheckpoints | method missing on SuiGrpcClient');
  }
} catch (e) {
  grpcResults.push({ name: 'grpc.init', classification: 'FAILED', error: String(e.message || e) });
  console.log('[FAILED] sui.grpc.init |', e.message || e);
}

// === BATCH 4: DEEPBOOK V3 INDEXER ===
const dbResults = [];
const nowSec = Math.floor(Date.now() / 1000);
const dayAgoSec = nowSec - 86400;

const dbEndpoints = [
  ['status', '/status'],
  ['get_pools', '/get_pools'],
  ['summary', '/summary'],
  ['ticker', '/ticker'],
  ['assets', '/assets'],
  ['orderbook_SUI_USDC_50', '/orderbook/SUI_USDC?level=2&depth=50'],
  ['trades_SUI_USDC', '/trades/SUI_USDC?limit=5'],
  ['ohclv_SUI_USDC_1h', '/ohclv/SUI_USDC?interval=1h&limit=10'],
  ['ohlcv_typo_check', '/ohlcv/SUI_USDC?interval=1h&limit=10'],
  ['historical_volume', `/historical_volume/SUI_USDC,DEEP_USDC?start_time=${dayAgoSec}&end_time=${nowSec}`],
  ['margin_supply', '/margin_supply'],
  ['margin_manager_states_rr3', '/margin_manager_states?max_risk_ratio=3.0'],
  ['margin_manager_states_all', '/margin_manager_states?max_risk_ratio=100.0'],
  ['margin_manager_created', '/margin_manager_created?limit=5'],
  ['loan_borrowed', '/loan_borrowed?limit=5'],
  ['loan_repaid', '/loan_repaid?limit=5'],
  ['liquidations_probe', '/liquidations?limit=5'],
  ['liquidation_probe', '/liquidation?limit=5'],
  ['portfolio_treasury', `/portfolio/${TREASURY}`],
  ['order_updates_SUI_USDC', '/order_updates/SUI_USDC?limit=5'],
  ['trade_count_24h', `/trade_count?start_time=${dayAgoSec}&end_time=${nowSec}`],
];

for (const [k, p] of dbEndpoints) {
  dbResults.push((await dbGet(k, p)).rec);
}

fs.writeFileSync(path.join(OUT_DIR, 'official_sui_deepbook_results.json'), JSON.stringify({
  ranAtIso: new Date().toISOString(),
  tipCp,
  officialSuiGraphql: suiResults,
  officialSuiGrpc: grpcResults,
  deepbookV3: dbResults,
}, null, 2));
console.log('=== BATCH 3+4 DONE | saved tools/provider-audit/artifacts/official_sui_deepbook_results.json ===');
