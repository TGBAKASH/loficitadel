/**
 * GLACIER Provider Audit — Batch 2: Inodra (GraphQL, gRPC-Web/HTTP2, JSON-RPC compat, Indexed Stats)
 * Reads INODRA_API_KEY strictly from process.env (never hardcoded, never logged, never saved).
 * Hard credit cap: 500 credits.
 */
import fs from 'node:fs';
import path from 'node:path';
import http2 from 'node:http2';

const OUT_DIR = path.resolve('tools/provider-audit/artifacts');
fs.mkdirSync(OUT_DIR, { recursive: true });

const API_KEY = process.env.INODRA_API_KEY?.trim() || '';
const GQL = 'https://mainnet-api.inodra.com/v1/graphql';
const JRPC = 'https://mainnet-api.inodra.com/v1/jsonrpc';
const API_BASE = 'https://mainnet-api.inodra.com';
const GRPC_HOST = 'https://mainnet-grpc.inodra.com:443';

const LOFI = '0xf22da9a24ad027cccb5f2d496cbe91de953d363513db08a3a734d361c7c17503::lofi::LOFI';
const TREASURY = '0xb1a99b2135e594ed62506352a79362a146dda11398cacb187cb42533b66ce69c';
const CONTROL_TX = '38oAVkz6vhh4WzBwdCQrBpo1cp7a3x4ByfAYJd5o7rjm';

const MAX_BUDGET = 500;
let totalCredits = 0;
const results = [];

function authHeaders(extra = {}) {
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

async function runHttp(name, url, init = {}, estCredits = 1) {
  if (totalCredits + estCredits > MAX_BUDGET) {
    results.push({ name, url, classification: 'SKIPPED_BUDGET' });
    return null;
  }
  const t0 = Date.now();
  try {
    const res = await fetch(url, { ...init, signal: AbortSignal.timeout(15000) });
    const ms = Date.now() - t0;
    const chargedHdr = res.headers.get('x-inodra-credits-charged');
    const remHdr = res.headers.get('x-inodra-credit-remaining');
    const limHdr = res.headers.get('x-inodra-credit-limit');
    const resetHdr = res.headers.get('x-inodra-credit-replenish-date');
    const backendHdr = res.headers.get('x-inodra-backend');
    const payReq = res.headers.get('payment-required') || res.headers.get('www-authenticate');
    const charged = chargedHdr !== null ? Number(chargedHdr) || 0 : 0;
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
      creditsCharged: chargedHdr,
      creditsRemaining: remHdr,
      creditsLimit: limHdr,
      replenishDate: resetHdr,
      backend: backendHdr,
      paymentHeaderPresent: Boolean(payReq),
      bodyBytes: text.length,
      classification:
        res.status === 401 || res.status === 402 || res.status === 403
          ? 'BLOCKED'
          : res.ok
            ? (json?.errors?.length ? 'PARTIAL' : 'PASS')
            : 'FAILED',
      sample: json ? sanitize(json) : text.slice(0, 400),
    };
    results.push(rec);
    console.log(`[${rec.classification}] ${name} | HTTP ${res.status} | ${ms}ms | charged=${chargedHdr ?? '?'} | rem=${remHdr ?? '?'} | backend=${backendHdr ?? '-'}`);
    await new Promise((r) => setTimeout(r, 180));
    return { rec, json };
  } catch (e) {
    const rec = { name, method: init.method || 'GET', url, http: 0, ms: Date.now() - t0, classification: 'FAILED', error: String(e.message || e) };
    results.push(rec);
    console.log(`[FAILED] ${name} | ${rec.error}`);
    return null;
  }
}

async function probeGrpcServiceInfo() {
  // Raw HTTP/2 gRPC unary call to /sui.rpc.v2.LedgerService/GetServiceInfo (empty protobuf payload: 5 zero bytes)
  return new Promise((resolve) => {
    const t0 = Date.now();
    const client = http2.connect(GRPC_HOST);
    client.setTimeout(10000);
    client.on('error', (err) => {
      resolve({ name: 'grpc.LedgerService.GetServiceInfo', classification: 'FAILED', ms: Date.now() - t0, error: err.message });
    });
    const reqHeaders = {
      ':method': 'POST',
      ':path': '/sui.rpc.v2.LedgerService/GetServiceInfo',
      'content-type': 'application/grpc',
      te: 'trailers',
    };
    if (API_KEY) reqHeaders['x-api-key'] = API_KEY;
    const req = client.request(reqHeaders);
    const chunks = [];
    let respHeaders = {};
    let trailers = {};
    req.on('response', (h) => { respHeaders = h; });
    req.on('trailers', (t) => { trailers = t; });
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      client.close();
      const buf = Buffer.concat(chunks);
      const grpcStatus = trailers['grpc-status'] ?? respHeaders['grpc-status'] ?? 'unknown';
      const charged = trailers['x-inodra-credits-charged'] ?? respHeaders['x-inodra-credits-charged'] ?? null;
      const backend = trailers['x-inodra-backend'] ?? respHeaders['x-inodra-backend'] ?? null;
      const grpcMsg = trailers['grpc-message'] ?? respHeaders['grpc-message'] ?? null;
      if (charged) totalCredits += Number(charged) || 0;
      // Extract readable UTF-8 tokens from raw protobuf response for safe inspection
      const asciiPreview = buf.slice(5).toString('utf8').replace(/[^\x20-\x7E]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 180);
      resolve({
        name: 'grpc.LedgerService.GetServiceInfo',
        method: 'gRPC HTTP/2',
        url: `${GRPC_HOST}/sui.rpc.v2.LedgerService/GetServiceInfo`,
        http: Number(respHeaders[':status'] || 0),
        grpcStatus,
        grpcMessage: grpcMsg,
        creditsCharged: charged,
        backend,
        ms: Date.now() - t0,
        bodyBytes: buf.length,
        classification: String(grpcStatus) === '0' && buf.length > 5 ? 'PASS' : 'FAILED',
        sample: { protobufAsciiPreview: asciiPreview },
      });
    });
    req.on('error', (err) => {
      client.close();
      resolve({ name: 'grpc.LedgerService.GetServiceInfo', classification: 'FAILED', ms: Date.now() - t0, error: err.message });
    });
    // Empty protobuf message framing: 1 byte compression (0) + 4 bytes length (0)
    req.end(Buffer.from([0, 0, 0, 0, 0]));
  });
}

console.log(`=== INODRA AUDIT START (keyPresent=${Boolean(API_KEY)}, cap=${MAX_BUDGET}cr) ===`);

// 1. Keyless probe (proves whether keyless is blocked and captures 401/402 offer)
await runHttp('keyless_probe_graphql', GQL, {
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify({ query: 'query { chainIdentifier }' }),
}, 0);

if (API_KEY) {
  // 2. GraphQL live tip + chainIdentifier
  await runHttp('graphql.live_tip', GQL, {
    method: 'POST',
    headers: authHeaders({ 'content-type': 'application/json' }),
    body: JSON.stringify({
      query: 'query { chainIdentifier checkpoint { sequenceNumber digest timestamp networkTotalTransactions } }',
    }),
  }, 2);

  // 3. GraphQL archival checkpoint #1 (2023 genesis history)
  await runHttp('graphql.archive_cp1', GQL, {
    method: 'POST',
    headers: authHeaders({ 'content-type': 'application/json' }),
    body: JSON.stringify({
      query: 'query { checkpoint(sequenceNumber: 1) { sequenceNumber digest timestamp epoch { epochId } } }',
    }),
  }, 4);

  // 4. GraphQL historical Clock object at checkpoint 50,000,000
  await runHttp('graphql.archive_object_cp50M', GQL, {
    method: 'POST',
    headers: authHeaders({ 'content-type': 'application/json' }),
    body: JSON.stringify({
      query: 'query { object(address: "0x6", atCheckpoint: 50000000) { version digest asMoveObject { contents { json } } } }',
    }),
  }, 4);

  // 5. GraphQL control tx full inspection (reconcile vs Official Sui & Tide)
  await runHttp('graphql.control_tx', GQL, {
    method: 'POST',
    headers: authHeaders({ 'content-type': 'application/json' }),
    body: JSON.stringify({
      query: `query { transaction(digest: "${CONTROL_TX}") { digest sender { address } effects { status timestamp checkpoint { sequenceNumber } gasEffects { gasSummary { computationCost storageCost storageRebate } } balanceChanges(first: 6) { nodes { owner { address } coinType { repr } amount } } } } }`,
    }),
  }, 5);

  // 6. GraphQL address activity + nested balanceChanges (measure credit amplification!)
  await runHttp('graphql.treasury_txs_first5', GQL, {
    method: 'POST',
    headers: authHeaders({ 'content-type': 'application/json' }),
    body: JSON.stringify({
      query: `query { address(address: "${TREASURY}") { balance(coinType: "0x2::sui::SUI") { totalBalance } transactions(last: 5) { nodes { digest effects { timestamp balanceChanges(first: 5) { nodes { coinType { repr } amount } } } } } } }`,
    }),
  }, 15);

  // 7. GraphQL events query (first 3 LOFI/Sui events)
  await runHttp('graphql.events_first3', GQL, {
    method: 'POST',
    headers: authHeaders({ 'content-type': 'application/json' }),
    body: JSON.stringify({
      query: 'query { events(last: 3, filter: { type: "0x3::validator::StakingRequestEvent" }) { nodes { timestamp transaction { digest } contents { json } } } }',
    }),
  }, 5);

  // 8. JSON-RPC compatibility check (suix_getLatestSuiSystemState / sui_getLatestCheckpointSequenceNumber)
  await runHttp('jsonrpc.latest_checkpoint', JRPC, {
    method: 'POST',
    headers: authHeaders({ 'content-type': 'application/json' }),
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'sui_getLatestCheckpointSequenceNumber', params: [] }),
  }, 2);

  // 9. Indexed Stats REST API (beta, 2 credits each!)
  await runHttp('indexed.stats_totals', `${API_BASE}/v1/chain/stats/totals`, { headers: authHeaders() }, 2);
  await runHttp('indexed.coin_holders_LOFI', `${API_BASE}/v1/coins/${encodeURIComponent(LOFI)}/holders?limit=5`, { headers: authHeaders() }, 10);
  await runHttp('indexed.balances_at_treasury', `${API_BASE}/v1/accounts/${TREASURY}/balances-at?timestamp=2026-11-01T00:00:00Z`, { headers: authHeaders() }, 5);
  await runHttp('indexed.activity_treasury', `${API_BASE}/v1/accounts/${TREASURY}/activity?limit=5`, { headers: authHeaders() }, 5);

  // 10. Raw gRPC HTTP/2 binary check
  const grpcRes = await probeGrpcServiceInfo();
  results.push(grpcRes);
  console.log(`[${grpcRes.classification}] ${grpcRes.name} | HTTP ${grpcRes.http} | grpc=${grpcRes.grpcStatus} | ${grpcRes.ms}ms | charged=${grpcRes.creditsCharged ?? '?'} | backend=${grpcRes.backend ?? '-'}`);
}

const out = {
  provider: 'inodra',
  mode: API_KEY ? 'KEYED' : 'KEYLESS',
  ranAtIso: new Date().toISOString(),
  totalCreditsObserved: totalCredits,
  results,
};
fs.writeFileSync(path.join(OUT_DIR, 'inodra_results.json'), JSON.stringify(out, null, 2));
console.log(`=== INODRA AUDIT DONE | observed_credits=${totalCredits} | saved tools/provider-audit/artifacts/inodra_results.json ===`);
