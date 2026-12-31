/**
 * GLACIER — Unified Parallel Live Cross-Source Data Verifier (`verify-all-live-data.mjs`).
 *
 * Strictly read-only, zero dependencies, `$0` keyless public endpoints only.
 * Compares GLACIER's live Worker/app feeds against independent real-time sources and
 * writes `docs/evidence/cross_check_report.json` with exact URLs, deltas, and p50/p95 timings.
 *
 * Usage:
 *   node tools/provider-audit/verify-all-live-data.mjs
 *   GLACIER_TARGET_URL=http://127.0.0.1:8787 node tools/provider-audit/verify-all-live-data.mjs
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { performance } from 'node:perf_hooks';

const TARGET_URL = (process.env.GLACIER_TARGET_URL || 'https://loficitadel.tgbakash64.workers.dev').replace(/\/+$/, '');
const SUI_GQL_MAINNET = 'https://graphql.mainnet.sui.io/graphql';
const SUI_GQL_TESTNET = 'https://graphql.testnet.sui.io/graphql';
const TIMEOUT_MS = 10_000;

const COINS = {
  SUI: '0x0000000000000000000000000000000000000000000000000000000000000002::sui::SUI',
  USDC: '0xdba34672e30cb065b1f93e3ab55318768fd6fef66c15942c9f7cb846e2f900e7::usdc::USDC',
  DEEP: '0xdeeb7a4662eec9f2f3def03fb937a663dddaa2e215b8078a284d026b7946c270::deep::DEEP',
  WAL: '0x356a26eb9e012a68958082340d4c4116e7f55615cf27affcff209cf0ae544f59::wal::WAL',
  CETUS: '0x06864a6f921804860930db6ddbe2e16acdf8504495ea7481637a1c8b9a8fe54b::cetus::CETUS',
  LOFI: '0xf22da9a24ad027cccb5f2d496cbe91de953d363513db08a3a734d361c7c17503::LOFI::LOFI',
  SCA: '0x7016aae72cfc67f2fadf55769c0a7dd54291a583b63051a5ed71081cce836ac6::sca::SCA',
  BLUE: '0xe1b45a0e641b9955a20aa0ad1c1f4ad86aad8afb07296d4085e349a50e90bdca::blue::BLUE',
  NS: '0x5145494a5f5100e645e4b0aa950fa6b68f614e8c59e17bc5ded3495123a79178::ns::NS',
  BUCK: '0xce7ff77a83ea0cb6fd39bd8748e2ec89a3f41e8efdc3f4eb123e0ca37b184db2::buck::BUCK',
  HASUI: '0xbde4ba4c2e274a60ce15c1cfff9e5c42e41654ac8b6d906a57efa4bd3c29f47d::hasui::HASUI',
};

const CETUS_USDC_SUI_POOL = '0xb8d7d9e66a60c239e7a60110efcf8de6c705580ed924d0dde141f4a0e2c90105';
const TREASURY_ADDR = '0xb1a99b2135e594ed62506352a79362a146dda11398cacb187cb42533b66ce69c';
const TESTNET_PKGS = [
  '0x116b99aef1f7f187ebe8d7a7a007befc6e1ba7f125aaa99407eec37f080fdba6',
  '0x3d275c08ebc2536688222d801c9cae73a54a0cef1644e34d037a63e035f6d770',
  '0x7fff882917f0125c24c76a080180c74309ac71a1836628d15b227ede7c8b0f35',
];
const WALRUS_AGGREGATORS = [
  'https://aggregator.walrus.space',
  'https://aggregator.walrus-mainnet.walrus.space',
  'https://wal-aggregator-mainnet.staketab.org',
  'https://aggregator.walrus-testnet.walrus.space',
  'https://wal-aggregator-testnet.staketab.org',
];

async function mapWithConcurrency(items, concurrency, fn) {
  const out = new Array(items.length);
  let i = 0;
  const run = async () => {
    while (i < items.length) {
      const idx = i++;
      out[idx] = await fn(items[idx], idx);
    }
  };
  await Promise.all(Array.from({ length: Math.min(concurrency, items.length) }, run));
  return out;
}

async function timedFetchJson(url, init = {}) {
  const t0 = performance.now();
  try {
    const res = await fetch(url, {
      ...init,
      signal: AbortSignal.timeout(TIMEOUT_MS),
      headers: { Accept: 'application/json', ...(init.headers ?? {}) },
    });
    const text = await res.text();
    const latencyMs = Math.round(performance.now() - t0);
    let json = null;
    try {
      json = JSON.parse(text);
    } catch {
      json = null;
    }
    return {
      ok: res.ok,
      status: res.status,
      contentType: res.headers.get('content-type') ?? '',
      latencyMs,
      text,
      json,
    };
  } catch (err) {
    return {
      ok: false,
      status: 0,
      contentType: '',
      latencyMs: Math.round(performance.now() - t0),
      text: '',
      json: null,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

async function suiGql(endpoint, query, variables = {}) {
  return timedFetchJson(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ query, variables }),
  });
}

function pctDelta(a, b) {
  if (!Number.isFinite(a) || !Number.isFinite(b) || b <= 0) return null;
  return Number((Math.abs((a - b) / b) * 100).toFixed(3));
}

function median(nums) {
  const s = nums.filter((n) => Number.isFinite(n) && n > 0).sort((a, b) => a - b);
  if (s.length === 0) return 0;
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}

function pctl(nums, p) {
  if (nums.length === 0) return 0;
  const s = [...nums].sort((a, b) => a - b);
  const idx = Math.min(s.length - 1, Math.max(0, Math.ceil((p / 100) * s.length) - 1));
  return s[idx];
}

function extractProtocolHexIds() {
  const regPath = path.resolve(process.cwd(), 'packages/sui-engine/src/live/protocolRegistry.ts');
  const src = fs.readFileSync(regPath, 'utf8');
  const ids = new Set();
  const re = /padSuiHex64\('(0x[0-9a-fA-F]{1,64})'\)/g;
  let m;
  while ((m = re.exec(src))) {
    const clean = m[1].replace(/^0x/i, '').toLowerCase().padStart(64, '0');
    ids.add(`0x${clean}`);
  }
  return Array.from(ids);
}

const checks = [];
const record = (id, domain, status, latencyMs, summary, evidence = {}) => {
  checks.push({ id, domain, status, latencyMs, summary, evidence });
};

const suiteStart = performance.now();

// Run independent domains concurrently (bounded per provider!)
await Promise.all([
  // 1. Worker metadata (health, manifest, metrics)
  (async () => {
    const [h, mf, mt] = await Promise.all([
      timedFetchJson(`${TARGET_URL}/api/edge/health`),
      timedFetchJson(`${TARGET_URL}/build-manifest.json`),
      timedFetchJson(`${TARGET_URL}/api/edge/metrics/summary`),
    ]);
    const bv = h.json?.buildVersion ?? 'missing';
    record(
      'worker.health',
      'worker_meta',
      h.ok && h.json?.ok ? (bv === 'local-dev' ? 'WARN' : 'PASS') : 'FAIL',
      h.latencyMs,
      `HTTP ${h.status}, buildVersion=${bv}`,
      { url: `${TARGET_URL}/api/edge/health`, buildVersion: bv },
    );
    const mfIsJson = mf.ok && mf.contentType.includes('application/json') && typeof mf.json?.commitSha === 'string';
    record(
      'worker.build_manifest',
      'worker_meta',
      mfIsJson ? 'PASS' : 'FAIL',
      mf.latencyMs,
      mfIsJson ? `commit=${mf.json.commitSha}, files=${mf.json.fileCount}` : `HTTP ${mf.status}, contentType=${mf.contentType}`,
      { url: `${TARGET_URL}/build-manifest.json` },
    );
    const sinceIso = mt.json?.counters?.sinceIso ?? '';
    const sinceOk = mt.ok && typeof sinceIso === 'string' && !sinceIso.startsWith('1970-');
    record(
      'worker.metrics_since',
      'worker_meta',
      sinceOk ? 'PASS' : 'FAIL',
      mt.latencyMs,
      `HTTP ${mt.status}, sinceIso=${sinceIso}`,
      { url: `${TARGET_URL}/api/edge/metrics/summary` },
    );
  })(),

  // 2. Spot price parity across 6 independent keyless providers
  (async () => {
    const llamaKeys = Object.entries(COINS)
      .map(([, ct]) => `sui:${ct}`)
      .join(',');
    const [llama, cg, bin, cb, paprika, kraken] = await Promise.all([
      timedFetchJson(`https://coins.llama.fi/prices/current/${llamaKeys}`),
      timedFetchJson('https://api.coingecko.com/api/v3/simple/price?ids=sui,deepbook,walrus-2,cetus-protocol&vs_currencies=usd'),
      timedFetchJson('https://api.binance.com/api/v3/ticker/price?symbol=SUIUSDT'),
      timedFetchJson('https://api.coinbase.com/v2/prices/SUI-USD/spot'),
      timedFetchJson('https://api.coinpaprika.com/v1/tickers/sui-sui'),
      timedFetchJson('https://api.kraken.com/0/public/Ticker?pair=SUIUSD'),
    ]);
    const suiPrices = [
      Number(llama.json?.coins?.[`sui:${COINS.SUI}`]?.price ?? 0),
      Number(cg.json?.sui?.usd ?? 0),
      Number(bin.json?.price ?? 0),
      Number(cb.json?.data?.amount ?? 0),
      Number(paprika.json?.quotes?.USD?.price ?? 0),
      Number(kraken.json?.result?.SUIUSD?.c?.[0] ?? 0),
    ].filter((x) => x > 0);
    const med = median(suiPrices);
    const maxDelta = suiPrices.reduce((m, p) => Math.max(m, pctDelta(p, med) ?? 0), 0);
    record(
      'spot.sui_multi_vendor',
      'spot_prices',
      suiPrices.length >= 4 && maxDelta <= 2 ? 'PASS' : suiPrices.length >= 3 && maxDelta <= 5 ? 'WARN' : 'FAIL',
      Math.max(llama.latencyMs, bin.latencyMs, cb.latencyMs),
      `${suiPrices.length}/6 sources live, median=$${med.toFixed(4)}, maxDelta=${maxDelta.toFixed(3)}%`,
      { medianUsd: med, prices: suiPrices, maxDeltaPct: maxDelta },
    );
  })(),

  // 3. ALL literal package IDs in protocolRegistry.ts verified live on Sui Mainnet GQL
  (async () => {
    const ids = extractProtocolHexIds();
    const chunks = [];
    for (let i = 0; i < ids.length; i += 10) chunks.push(ids.slice(i, i + 10));
    const missing = [];
    let maxLat = 0;
    await mapWithConcurrency(chunks, 3, async (chunk) => {
      const q = `{ ${chunk.map((id, idx) => `p${idx}: package(address: "${id}") { version }`).join(' ')} }`;
      const res = await suiGql(SUI_GQL_MAINNET, q);
      maxLat = Math.max(maxLat, res.latencyMs);
      if (!res.ok) {
        missing.push(...chunk.map((id) => `${id} (HTTP ${res.status})`));
        return;
      }
      chunk.forEach((id, idx) => {
        if (!res.json?.data?.[`p${idx}`]) missing.push(id);
      });
    });
    record(
      'registry.mainnet_package_ids',
      'onchain_registry',
      missing.length === 0 ? 'PASS' : 'FAIL',
      maxLat,
      `${ids.length - missing.length}/${ids.length} protocolRegistry IDs live on Mainnet`,
      { totalChecked: ids.length, missing },
    );
  })(),

  // 4. Batched coinMetadata stress check (chunk 5 with supply vs chunk 10 lite)
  (async () => {
    const sample = Object.values(COINS).slice(0, 10);
    const q5 = `{ ${sample.slice(0, 5).map((ct, i) => `m${i}: coinMetadata(coinType: "${ct}") { symbol decimals supply }`).join(' ')} }`;
    const q10 = `{ ${sample.map((ct, i) => `m${i}: coinMetadata(coinType: "${ct}") { symbol decimals }`).join(' ')} }`;
    const [r5, r10] = await Promise.all([suiGql(SUI_GQL_MAINNET, q5), suiGql(SUI_GQL_MAINNET, q10)]);
    const null5 = sample.slice(0, 5).filter((_, i) => !r5.json?.data?.[`m${i}`]).length;
    const null10 = sample.filter((_, i) => !r10.json?.data?.[`m${i}`]).length;
    record(
      'gql.coin_metadata_batching',
      'onchain_metadata',
      r5.ok && null5 === 0 && r10.ok && null10 === 0 ? 'PASS' : 'WARN',
      Math.max(r5.latencyMs, r10.latencyMs),
      `withSupply(n=5) nulls=${null5}, lite(n=10) nulls=${null10}`,
      { errs5: r5.json?.errors?.length ?? 0, errs10: r10.json?.errors?.length ?? 0 },
    );
  })(),

  // 5. Copycat inflow poisoning rejection check
  (async () => {
    const r = await timedFetchJson(`${TARGET_URL}/api/edge/market/inflow-batch`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        pools: [
          {
            poolAddress: '0x000000000000000000000000000000000000000000000000000000000000beef',
            coinType: '0x000000000000000000000000000000000000000000000000000000000000dead::fake::DEEP',
            symbol: 'DEEP',
          },
        ],
      }),
    });
    const entry = r.json?.results?.['0x000000000000000000000000000000000000000000000000000000000000beef'];
    const poisoned = entry?.venueSource === 'deepbook_v3' && Number(entry?.totalTradesSampled ?? 0) > 0;
    const rateLimited = r.status === 429 || entry?.status === 'RATE_LIMITED';
    const upstreamErr = !r.ok || entry?.status === 'UPSTREAM_ERROR' || !entry;
    const status = poisoned ? 'FAIL' : rateLimited ? 'WARN' : upstreamErr ? 'WARN' : 'PASS';
    record(
      'security.inflow_copycat_rejected',
      'inflow_integrity',
      status,
      r.latencyMs,
      poisoned
        ? 'POISONED: fake DEEP received real DeepBook DEEP_USDC trades!'
        : rateLimited
          ? `NOT TESTED (HTTP ${r.status}, status=${entry?.status ?? 'rate_limited'}) — upstream rate-limited`
          : upstreamErr
            ? `INCONCLUSIVE (HTTP ${r.status}, status=${entry?.status ?? 'missing'})`
            : `OK (status=${entry.status}, venue=${entry.venueSource ?? 'none'})`,
      { entry, httpStatus: r.status },
    );
  })(),

  // 6. Cetus USDC-SUI pool stats_pools vs direct Sui Mainnet GQL object
  (async () => {
    const [apiRes, gqlRes] = await Promise.all([
      timedFetchJson(`${TARGET_URL}/api/edge/intel/cetus-pools?mode=top_tvl&limit=20`),
      suiGql(
        SUI_GQL_MAINNET,
        `{ object(address: "${CETUS_USDC_SUI_POOL}") { asMoveObject { contents { json } } } }`,
      ),
    ]);
    const list = apiRes.json?.data?.lp_list ?? [];
    const pool = list.find((p) => String(p.address ?? '').toLowerCase() === CETUS_USDC_SUI_POOL);
    const pj = gqlRes.json?.data?.object?.asMoveObject?.contents?.json;
    if (!pool || !pj) {
      record('cetus.usdc_sui_vs_gql', 'clmm_yield', 'WARN', Math.max(apiRes.latencyMs, gqlRes.latencyMs), 'Pool not in top_tvl=20 or GQL unavailable');
      return;
    }
    const sqApi = Number(pool.object?.current_sqrt_price ?? 0) / 2 ** 64;
    const sqGql = Number(pj.current_sqrt_price ?? 0) / 2 ** 64;
    const spotApi = sqApi * sqApi * 10 ** (6 - 9);
    const spotGql = sqGql * sqGql * 10 ** (6 - 9);
    const spotDelta = pctDelta(spotApi, spotGql);
    record(
      'cetus.usdc_sui_vs_gql',
      'clmm_yield',
      spotDelta !== null && spotDelta <= 0.5 ? 'PASS' : 'WARN',
      Math.max(apiRes.latencyMs, gqlRes.latencyMs),
      `sqrt_price spotApi=${spotApi.toFixed(4)} vs gql=${spotGql.toFixed(4)} (Δ ${spotDelta}%)`,
      { spotApi, spotGql, spotDeltaPct: spotDelta, rawSkewedApiPrice: pool.price },
    );

    const mdRes = await timedFetchJson(`${TARGET_URL}/api/edge/intel/multi-dex-yield?venue=all`);
    const vOk = Array.isArray(mdRes.json?.venuesOk) ? mdRes.json.venuesOk : [];
    const mdCount = Array.isArray(mdRes.json?.pools) ? mdRes.json.pools.length : 0;
    record(
      'yield.multi_dex_phase2',
      'clmm_yield',
      mdRes.ok && vOk.length >= 3 && mdCount >= 20 ? 'PASS' : vOk.length >= 1 ? 'WARN' : 'FAIL',
      mdRes.latencyMs,
      `${vOk.length}/4 venues live (${vOk.join(',')}), ${mdCount} pools`,
      { venuesOk: vOk, venuesFailed: mdRes.json?.venuesFailed ?? [], poolCount: mdCount },
    );
  })(),

  // 7. Tide coin-holders (`items[]`) + GQL top-5 balance spot-check (spaced to respect 2 req/s)
  (async () => {
    const r = await timedFetchJson(`${TARGET_URL}/api/edge/intel/coin-holders?type=${encodeURIComponent(COINS.LOFI)}&limit=10`);
    const items = Array.isArray(r.json?.items)
      ? r.json.items
      : Array.isArray(r.json?.holders)
        ? r.json.holders
        : Array.isArray(r.json?.data?.holders)
          ? r.json.data.holders
          : Array.isArray(r.json?.data?.items)
            ? r.json.data.items
            : [];
    if (!r.ok || items.length === 0) {
      record('holders.tide_lofi_vs_gql', 'holders', r.status === 429 ? 'BLOCKED' : 'WARN', r.latencyMs, `HTTP ${r.status}, items=${items.length}`);
      return;
    }
    const top3 = items.slice(0, 3).map((x) => ({
      addr: x.owner?.address ?? x.address ?? '',
      raw: String(x.balance?.amountRaw ?? x.balance ?? '0'),
    })).filter((x) => /^0x[0-9a-f]{1,64}$/i.test(x.addr));
    const q = `{ ${top3.map((t, i) => `a${i}: address(address: "${t.addr}") { balance(coinType: "${COINS.LOFI}") { totalBalance } }`).join(' ')} }`;
    const g = await suiGql(SUI_GQL_MAINNET, q);
    const drifts = top3.map((t, i) => {
      const apiBal = Number(t.raw);
      const gqlBal = Number(g.json?.data?.[`a${i}`]?.balance?.totalBalance ?? 0);
      return pctDelta(apiBal, gqlBal);
    }).filter((x) => x !== null);
    const maxDrift = drifts.length ? Math.max(...drifts) : null;
    record(
      'holders.tide_lofi_vs_gql',
      'holders',
      maxDrift !== null && maxDrift <= 1.5 ? 'PASS' : 'WARN',
      r.latencyMs + g.latencyMs,
      `items=${items.length}, maxTop3Drift=${maxDrift ?? 'n/a'}%`,
      { holderCount: r.json?.holderCount ?? null, drifts },
    );
  })(),

  // 8. Lending TVL & Risk: NAVI, Suilend, Scallop vs DefiLlama
  (async () => {
    const [naviW, suilendW, scallopW, llamaNavi, llamaSuilendTvl, llamaScallop] = await Promise.all([
      timedFetchJson(`${TARGET_URL}/api/edge/intel/navi-pools`),
      timedFetchJson(`${TARGET_URL}/api/edge/intel/suilend`),
      timedFetchJson(`${TARGET_URL}/api/edge/intel/scallop-market`),
      timedFetchJson('https://api.llama.fi/protocol/navi-lending'),
      timedFetchJson('https://api.llama.fi/tvl/suilend'),
      timedFetchJson('https://api.llama.fi/protocol/scallop'),
    ]);
    const naviRows = Array.isArray(naviW.json?.data) ? naviW.json.data : Array.isArray(naviW.json) ? naviW.json : [];
    const naviSupplyUsd = naviRows.reduce((s, r) => s + (Number(r.totalSupplyAmount ?? r.totalSupply ?? 0) / 1e9) * (Number(r.token?.price ?? 0) || 0), 0);
    const naviBorrowUsd = naviRows.reduce((s, r) => s + (Number(r.borrowedAmount ?? r.totalBorrow ?? 0) / 1e9) * (Number(r.token?.price ?? 0) || 0), 0);
    const naviNetUsd = naviSupplyUsd - naviBorrowUsd;
    const llamaNaviNet = Number(llamaNavi.json?.currentChainTvls?.Sui ?? 0);
    const naviDelta = pctDelta(naviNetUsd, llamaNaviNet);
    record(
      'lending.navi_vs_llama',
      'lending',
      naviDelta !== null && naviDelta <= 15 ? 'PASS' : 'WARN',
      naviW.latencyMs,
      `NAVI accrued net=$${(naviNetUsd / 1e6).toFixed(2)}M (borrow $${(naviBorrowUsd / 1e6).toFixed(2)}M) vs Llama=$${(llamaNaviNet / 1e6).toFixed(2)}M (Δ ${naviDelta}%)`,
      { naviSupplyUsd, naviBorrowUsd, naviNetUsd, llamaNaviNet, deltaPct: naviDelta },
    );
    const slTvl = Number(suilendW.json?.tvlUsd ?? 0);
    const slRef = Number(llamaSuilendTvl.text ?? 0);
    const slDelta = pctDelta(slTvl, slRef);
    record(
      'lending.suilend_vs_llama',
      'lending',
      suilendW.ok && slTvl > 0 && (slDelta === null || slDelta <= 5) ? 'PASS' : 'WARN',
      suilendW.latencyMs,
      `Suilend Worker=$${(slTvl / 1e6).toFixed(2)}M vs Llama=$${(slRef / 1e6).toFixed(2)}M, pkgLive=${Boolean(suilendW.json?.onChainPackageLive)}`,
      { slTvl, slRef, deltaPct: slDelta },
    );
    const scPools = Array.isArray(scallopW.json?.pools) ? scallopW.json.pools : [];
    const scRateLimited = Boolean(scallopW.json?.rateLimited) || scallopW.status === 429;
    const scLlamaTvl = Number(llamaScallop.json?.currentChainTvls?.Sui ?? 0);
    const scLlamaBorrow = Number(llamaScallop.json?.currentChainTvls?.['Sui-borrowed'] ?? 0);
    const scWorkerTvl = Number(scallopW.json?.tvl ?? 0);
    const scWorkerBorrow = Number(scallopW.json?.totalBorrowedUsd ?? 0);
    const scTvlDelta = scWorkerTvl > 0 && scLlamaTvl > 0 ? pctDelta(scWorkerTvl, scLlamaTvl) : null;
    const scBorDelta = scWorkerBorrow > 0 && scLlamaBorrow > 0 ? pctDelta(scWorkerBorrow, scLlamaBorrow) : null;
    record(
      'lending.scallop_status',
      'lending',
      scallopW.ok && !scRateLimited && scPools.length >= 10 && (scTvlDelta === null || scTvlDelta <= 5) && (scBorDelta === null || scBorDelta <= 5)
        ? 'PASS'
        : scallopW.json?.fallback?.tvlUsd > 0 || scPools.length > 0
          ? 'WARN'
          : 'BLOCKED',
      scallopW.latencyMs,
      scPools.length > 0
        ? `${scPools.length} pools via ${scallopW.json?.source ?? 'rest'}; TVL=$${(scWorkerTvl / 1e6).toFixed(2)}M vs Llama=$${(scLlamaTvl / 1e6).toFixed(2)}M (Δ ${scTvlDelta ?? 'n/a'}%), borrow Δ ${scBorDelta ?? 'n/a'}%`
        : scRateLimited
          ? `Scallop API 429 (rate-limited); Llama fallback=$${(Number(scallopW.json?.fallback?.tvlUsd ?? scLlamaTvl) / 1e6).toFixed(2)}M`
          : `Scallop API HTTP ${scallopW.status}`,
      { workerStatus: scallopW.status, source: scallopW.json?.source ?? null, poolCount: scPools.length, tvlDeltaPct: scTvlDelta, borrowDeltaPct: scBorDelta },
    );
  })(),

  // 9. DeepBook v3 summary/margin + Aftermath Perps vs Coinbase spot
  (async () => {
    const [dbW, dbD, perpsW, cbSui] = await Promise.all([
      timedFetchJson(`${TARGET_URL}/api/edge/deepbook/summary`),
      timedFetchJson('https://deepbook-indexer.mainnet.mystenlabs.com/summary'),
      timedFetchJson(`${TARGET_URL}/api/edge/intel/perps`),
      timedFetchJson('https://api.coinbase.com/v2/prices/SUI-USD/spot'),
    ]);
    const wSui = (Array.isArray(dbW.json) ? dbW.json : []).find((r) => r.trading_pairs === 'SUI_USDC')?.last_price ?? 0;
    const dSui = (Array.isArray(dbD.json) ? dbD.json : []).find((r) => r.trading_pairs === 'SUI_USDC')?.last_price ?? 0;
    const dbDelta = pctDelta(Number(wSui), Number(dSui));
    record(
      'deepbook.summary_parity',
      'deepbook',
      dbW.ok && dbD.ok && dbDelta !== null && dbDelta <= 2 ? 'PASS' : 'WARN',
      Math.max(dbW.latencyMs, dbD.latencyMs),
      `SUI_USDC Worker=${wSui} vs Direct=${dSui} (Δ ${dbDelta}%)`,
      { wSui, dSui, deltaPct: dbDelta },
    );
    const markets = Array.isArray(perpsW.json?.markets) ? perpsW.json.markets : [];
    const suiPerp = markets.find((m) => m.marketParams?.baseAssetSymbol === 'SUIUSD' || m.marketParams?.baseAssetSymbol === 'SUI');
    const cbPx = Number(cbSui.json?.data?.amount ?? 0);
    const perpDelta = suiPerp ? pctDelta(Number(suiPerp.indexPrice ?? 0), cbPx) : null;
    const freqs = {};
    for (const m of markets) {
      const f = String(m.marketParams?.fundingFrequencyMs ?? 'missing');
      freqs[f] = (freqs[f] ?? 0) + 1;
    }
    record(
      'perps.aftermath_vs_coinbase',
      'perps',
      perpsW.ok && markets.length > 0 && (perpDelta === null || perpDelta <= 1.5) ? 'PASS' : 'WARN',
      perpsW.latencyMs,
      `${markets.length} markets, SUI index Δ ${perpDelta ?? 'n/a'}%, fundingFreqs=${JSON.stringify(freqs)}`,
      { marketCount: markets.length, perpDeltaPct: perpDelta, fundingFrequencies: freqs },
    );
  })(),

  // 10. Blocklist, URL audit, Treasury, Testnet contracts, Walrus relay/aggregators
  (async () => {
    const [bl, urlOk, urlBad, tr, tn, relay] = await Promise.all([
      timedFetchJson(`${TARGET_URL}/api/edge/v1/blocklist-check`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ domains: ['app.cetus.zone'], objects: ['0x2::sui::SUI'] }),
      }),
      timedFetchJson(`${TARGET_URL}/api/edge/intel/url-audit?url=${encodeURIComponent('https://app.cetus.zone')}`),
      timedFetchJson(`${TARGET_URL}/api/edge/intel/url-audit?url=${encodeURIComponent('https://claim-free-sui-airdrop-now.xyz')}`),
      suiGql(SUI_GQL_MAINNET, `{ address(address: "${TREASURY_ADDR}") { balance(coinType: "${COINS.SUI}") { totalBalance } } }`),
      suiGql(SUI_GQL_TESTNET, `{ ${TESTNET_PKGS.map((p, i) => `p${i}: package(address: "${p}") { version }`).join(' ')} }`),
      timedFetchJson('https://upload-relay.mainnet.walrus.space/v1/tip-config'),
    ]);
    const aggRes = await mapWithConcurrency(WALRUS_AGGREGATORS, 3, (u) => timedFetchJson(`${u}/v1/blobs/nonexistent_probe_id`));
    const aggAlive = aggRes.filter((r) => r.status === 400 || r.status === 404).length;
    const tnAlive = TESTNET_PKGS.filter((_, i) => Boolean(tn.json?.data?.[`p${i}`])).length;
    const suiBal = Number(tr.json?.data?.address?.balance?.totalBalance ?? 0) / 1e9;
    record(
      'security.blocklist_and_urls',
      'security',
      bl.ok && urlOk.ok ? 'PASS' : 'WARN',
      Math.max(bl.latencyMs, urlOk.latencyMs, urlBad.latencyMs),
      `blocklist HTTP ${bl.status}, official=${urlOk.json?.verdict ?? urlOk.status}, suspect=${urlBad.json?.verdict ?? urlBad.status}`,
      { counts: bl.json?.counts ?? null },
    );
    record(
      'infra.treasury_testnet_walrus',
      'infra',
      tr.ok && tnAlive === TESTNET_PKGS.length && relay.ok && aggAlive >= 4 ? 'PASS' : 'WARN',
      Math.max(tr.latencyMs, tn.latencyMs, relay.latencyMs),
      `Treasury=${suiBal.toFixed(2)} SUI, Testnet=${tnAlive}/3 live, Walrus relay=${relay.status}, aggs=${aggAlive}/${WALRUS_AGGREGATORS.length}`,
      { treasurySui: suiBal, testnetLive: tnAlive, walrusRelayStatus: relay.status, walrusAggregatorsAlive: aggAlive },
    );
  })(),

  // 11. NEW Pre-Mainnet Checks: Live Edge ptb-dryrun, multi-source prices, CSP coverage, GraphQL vs gRPC-Web balance parity, Cetus sqrt_price, TVL cliffs, Proof Registry & Move quarantine
  (async () => {
    const MAINNET_PROOF_WALLET = '0xf33a75cc150c87efdfb0c17c1df5ccc1c0f16c5024b59be2bdf242284b3ba8ff';
    const [pricesW, cbSui, cliffsW, cetusPoolGql, cetusApi] = await Promise.all([
      timedFetchJson(`${TARGET_URL}/api/edge/market/prices?coins=${encodeURIComponent(`${COINS.SUI},${COINS.USDC}`)}`),
      timedFetchJson('https://api.coinbase.com/v2/prices/SUI-USD/spot'),
      timedFetchJson(`${TARGET_URL}/api/edge/intel/tvl-cliffs`),
      suiGql(SUI_GQL_MAINNET, `{ object(address: "${CETUS_USDC_SUI_POOL}") { asMoveObject { contents { json } } } }`),
      timedFetchJson(`${TARGET_URL}/api/edge/intel/cetus-pools?mode=top_tvl&limit=25`),
    ]);

    // 11a. Edge multi-source prices parity vs Coinbase
    const edgePrices = pricesW.json?.prices ?? {};
    const edgeSui = Number(edgePrices[COINS.SUI.toLowerCase()]?.priceUsd ?? 0);
    const cbPx = Number(cbSui.json?.data?.amount ?? 0);
    const pxDelta = edgeSui > 0 && cbPx > 0 ? pctDelta(edgeSui, cbPx) : null;
    record(
      'edge.market_prices_parity',
      'prices',
      pricesW.ok && edgeSui > 0 && pxDelta !== null && pxDelta <= 2.5 ? 'PASS' : pricesW.ok ? 'WARN' : 'FAIL',
      pricesW.latencyMs,
      `Edge SUI=$${edgeSui || 'n/a'} vs Coinbase=$${cbPx || 'n/a'} (Δ ${pxDelta ?? 'n/a'}%, stale=${Boolean(pricesW.json?.stale)})`,
      { edgeSui, cbPx, deltaPct: pxDelta, disagreements: pricesW.json?.disagreements ?? [] },
    );

    // 11b. Edge TVL cliffs endpoint
    const cliffsList = Array.isArray(cliffsW.json?.cliffs) ? cliffsW.json.cliffs : Array.isArray(cliffsW.json) ? cliffsW.json : null;
    record(
      'lending.tvl_cliffs_live',
      'lending',
      cliffsW.ok && cliffsList !== null ? 'PASS' : 'WARN',
      cliffsW.latencyMs,
      cliffsList !== null ? `${cliffsList.length} active cliff alert(s) returned (HTTP ${cliffsW.status})` : `HTTP ${cliffsW.status}`,
    );

    // 11c. Cetus API spot vs on-chain current_sqrt_price
    const poolJson = cetusPoolGql.json?.data?.object?.asMoveObject?.contents?.json;
    const sqrtRaw = String(poolJson?.current_sqrt_price ?? '');
    const onChainSpot = /^\d+$/.test(sqrtRaw) ? (Number(sqrtRaw) / 2 ** 64) ** 2 * 10 ** (6 - 9) : 0;
    const apiList = Array.isArray(cetusApi.json?.data?.lp_list) ? cetusApi.json.data.lp_list : [];
    const apiPool = apiList.find((p) => String(p.address ?? '').toLowerCase() === CETUS_USDC_SUI_POOL.toLowerCase());
    const apiSqrt = String(apiPool?.object?.current_sqrt_price ?? '');
    const apiSpot = /^\d+$/.test(apiSqrt) ? (Number(apiSqrt) / 2 ** 64) ** 2 * 10 ** (6 - 9) : Number(apiPool?.price ?? 0);
    const cetusDelta = onChainSpot > 0 && apiSpot > 0 ? pctDelta(apiSpot, onChainSpot) : null;
    record(
      'yield.cetus_api_vs_onchain',
      'yield',
      cetusDelta !== null && cetusDelta <= 2.5 ? 'PASS' : 'WARN',
      Math.max(cetusPoolGql.latencyMs, cetusApi.latencyMs),
      `Cetus USDC/SUI on-chain=${onChainSpot.toFixed(5)} vs API=${apiSpot.toFixed(5)} (Δ ${cetusDelta ?? 'n/a'}%)`,
    );

    // 11d. Edge ptb-dryrun real GraphQL + canonical BCS check
    const tDry = performance.now();
    try {
      const { Transaction } = await import('@mysten/sui/transactions');
      const { SuiGraphQLClient } = await import('@mysten/sui/graphql');
      const { toBase64 } = await import('@mysten/sui/utils');
      const gClient = new SuiGraphQLClient({ url: SUI_GQL_MAINNET, network: 'mainnet' });
      const tx = new Transaction();
      tx.setSender(MAINNET_PROOF_WALLET);
      const z = tx.moveCall({ target: '0x2::coin::zero', typeArguments: ['0x2::sui::SUI'] });
      tx.transferObjects([z], MAINNET_PROOF_WALLET);
      const rawBytes = await tx.build({ client: gClient });
      const dryRes = await timedFetchJson(`${TARGET_URL}/api/edge/v1/ptb-dryrun`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ txBytesBase64: toBase64(rawBytes), network: 'mainnet' }),
      });
      const okDry =
        dryRes.ok &&
        dryRes.json?.ok === true &&
        dryRes.json?.bcsCanonicalChecked === true &&
        dryRes.json?.simulationTransport === 'sui_graphql_simulateTransaction';
      record(
        'edge.ptb_dryrun_live',
        'security',
        okDry ? 'PASS' : 'FAIL',
        Math.round(performance.now() - tDry),
        okDry
          ? `status=${dryRes.json.status}, bcs=true, netGas=${dryRes.json.gasSummary?.netGasMist} MIST`
          : `HTTP ${dryRes.status}: ${dryRes.json?.error ?? 'failed'}`,
      );
    } catch (err) {
      record('edge.ptb_dryrun_live', 'security', 'FAIL', Math.round(performance.now() - tDry), String(err));
    }

    // 11e. GraphQL vs binary gRPC-Web balance parity (SIP-58 totalBalance/coinBalance/addressBalance)
    const tBal = performance.now();
    try {
      const { SuiGrpcClient } = await import('@mysten/sui/grpc');
      const grpc = new SuiGrpcClient({ network: 'mainnet', baseUrl: 'https://fullnode.mainnet.sui.io:443' });
      const [gqlBal, grpcBal] = await Promise.all([
        suiGql(SUI_GQL_MAINNET, `{ address(address: "${MAINNET_PROOF_WALLET}") { balance(coinType: "${COINS.SUI}") { totalBalance coinBalance addressBalance } } }`),
        grpc.listBalances({ owner: MAINNET_PROOF_WALLET }),
      ]);
      const g = gqlBal.json?.data?.address?.balance ?? {};
      const gr = (grpcBal.balances ?? []).find((b) => String(b.coinType).toLowerCase().endsWith('::sui::sui')) ?? {};
      const match =
        String(g.totalBalance ?? 'x') === String(gr.balance ?? 'y') &&
        String(g.coinBalance ?? 'x') === String(gr.coinBalance ?? 'y') &&
        String(g.addressBalance ?? 'x') === String(gr.addressBalance ?? 'y');
      record(
        'transport.graphql_vs_grpc_bal',
        'transport',
        match ? 'PASS' : 'FAIL',
        Math.round(performance.now() - tBal),
        `total=${gr.balance} coin=${gr.coinBalance} addr=${gr.addressBalance} (${match ? 'EXACT MATCH' : 'MISMATCH'})`,
      );
    } catch (err) {
      record('transport.graphql_vs_grpc_bal', 'transport', 'WARN', Math.round(performance.now() - tBal), `gRPC parity error: ${err instanceof Error ? err.message : String(err)}`);
    }

    // 11f. CSP connect-src covers all hardcoded fetch() HTTPS hosts across browser & sui-engine
    const tCsp = performance.now();
    try {
      const rootDir = process.cwd();
      const workerSrc = fs.readFileSync(path.join(rootDir, 'apps/web/worker/index.ts'), 'utf8');
      const htmlSrc = fs.readFileSync(path.join(rootDir, 'apps/web/index.html'), 'utf8');
      const headersSrc = fs.readFileSync(path.join(rootDir, 'apps/web/public/_headers'), 'utf8');
      const extractConnectHosts = (src) => {
        const m = /connect-src\s+([^";]+)/.exec(src);
        if (!m) return new Set();
        return new Set(
          m[1]
            .split(/\s+/)
            .filter((tok) => tok.startsWith('https://'))
            .map((tok) => tok.replace(/^https:\/\//, '').replace(/\/.*$/, '').toLowerCase()),
        );
      };
      const workerHosts = extractConnectHosts(workerSrc);
      const htmlHosts = extractConnectHosts(htmlSrc);
      const headersHosts = extractConnectHosts(headersSrc);
      const scanFiles = (dir) => {
        if (!fs.existsSync(dir)) return [];
        const out = [];
        for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
          const full = path.join(dir, ent.name);
          if (ent.isDirectory()) out.push(...scanFiles(full));
          else if (/\.(ts|tsx)$/.test(ent.name) && !ent.name.endsWith('.test.ts')) out.push(full);
        }
        return out;
      };
      const fetchHosts = new Set();
      const files = [
        ...scanFiles(path.join(rootDir, 'apps/web/src')),
        ...scanFiles(path.join(rootDir, 'packages/sui-engine/src')),
        ...scanFiles(path.join(rootDir, 'packages/walrus-sdk/src')),
      ];
      for (const f of files) {
        const txt = fs.readFileSync(f, 'utf8');
        const re = /fetch\(\s*(?:[\w\s\n]*?)\s*['"`](https:\/\/[a-zA-Z0-9.-]+)/g;
        let m;
        while ((m = re.exec(txt)) !== null) {
          try {
            const h = new URL(m[1]).hostname.toLowerCase();
            if (!h.includes('suiscan.xyz') && !h.includes('example.')) fetchHosts.add(h);
          } catch {
            // ignore template URL fragments
          }
        }
      }
      const isCovered = (host, set) => set.has(host) || Array.from(set).some((pat) => pat.startsWith('*.') && host.endsWith(pat.slice(1)));
      const missingWorker = Array.from(fetchHosts).filter((h) => !isCovered(h, workerHosts));
      const missingHtml = Array.from(fetchHosts).filter((h) => !isCovered(h, htmlHosts));
      const missingHeaders = Array.from(fetchHosts).filter((h) => !isCovered(h, headersHosts));
      const okCsp = missingWorker.length === 0 && missingHtml.length === 0 && missingHeaders.length === 0;
      record(
        'security.csp_covers_fetch_hosts',
        'security',
        okCsp ? 'PASS' : 'FAIL',
        Math.round(performance.now() - tCsp),
        okCsp
          ? `All ${fetchHosts.size} fetch() host(s) allowed in EDGE_CSP, index.html, and _headers`
          : `Missing in worker=[${missingWorker.join(',')}], html=[${missingHtml.join(',')}], _headers=[${missingHeaders.join(',')}]`,
      );
    } catch (err) {
      record('security.csp_covers_fetch_hosts', 'security', 'FAIL', Math.round(performance.now() - tCsp), String(err));
    }

    // 11g. Move experimental quarantine & Mainnet Proof Registry live check (WARN while pending, never false PASS!)
    const tProof = performance.now();
    const depSrc = fs.readFileSync(path.join(process.cwd(), 'packages/shared-types/src/constants/deployments.ts'), 'utf8');
    const quarantinedCount = (depSrc.match(/status:\s*'QUARANTINED_PROTOTYPE'/g) ?? []).length;
    record(
      'security.move_quarantine_guard',
      'security',
      quarantinedCount === 9 ? 'PASS' : 'FAIL',
      Math.round(performance.now() - tProof),
      `${quarantinedCount}/9 experimental Move package(s) hard-locked QUARANTINED_PROTOTYPE on Mainnet`,
    );

    const proofSrc = fs.readFileSync(path.join(process.cwd(), 'packages/sui-engine/src/proofs/mainnetProofRegistry.ts'), 'utf8');
    const registryIdx = proofSrc.indexOf('export const MAINNET_PROOF_REGISTRY');
    const registrySlice = registryIdx >= 0 ? proofSrc.slice(registryIdx) : proofSrc;
    const pendingMatches = registrySlice.match(/status:\s*'PENDING_MAINNET_EXECUTION'/g) ?? [];
    const deferredMatches = registrySlice.match(/status:\s*'DEFERRED_AUDIT_MULTISIG'/g) ?? [];
    const verifiedDigests = Array.from(registrySlice.matchAll(/status:\s*'VERIFIED_ON_CHAIN'[\s\S]*?txDigest:\s*'([A-Za-z0-9]+)'/g)).map((m) => m[1]);
    let verifiedOk = 0;
    let verifiedFail = 0;
    for (const dig of verifiedDigests) {
      const txRes = await suiGql(SUI_GQL_MAINNET, `{ transaction(digest: "${dig}") { effects { status } } }`);
      if (txRes.json?.data?.transaction?.effects?.status === 'SUCCESS') verifiedOk += 1;
      else verifiedFail += 1;
    }
    record(
      'proofs.mainnet_registry_onchain',
      'proofs',
      verifiedFail > 0 ? 'FAIL' : pendingMatches.length > 0 ? 'WARN' : 'PASS',
      Math.round(performance.now() - tProof),
      verifiedFail > 0
        ? `${verifiedFail} VERIFIED_ON_CHAIN digest(s) failed GraphQL lookup!`
        : `${verifiedOk} verified on-chain, ${pendingMatches.length} pending, ${deferredMatches.length} deferred (audit+multisig)`,
    );

    // 11h. Nautilus enclave Rust prototype unit tests (runs locally when cargo is available)
    const tCargo = performance.now();
    const cargoExe = process.platform === 'win32' ? 'cargo.exe' : 'cargo';
    const homeCargo = path.join(os.homedir(), '.cargo', 'bin', cargoExe);
    const cargoBin = fs.existsSync(homeCargo) ? homeCargo : cargoExe;
    const enclaveDir = path.join(process.cwd(), 'services/nautilus-enclave');
    if (fs.existsSync(enclaveDir)) {
      const cargoEnv = { ...process.env };
      if (fs.existsSync(homeCargo)) {
        cargoEnv.PATH = `${path.dirname(homeCargo)}${path.delimiter}${cargoEnv.PATH || ''}`;
      }
      const cargoRun = spawnSync(cargoBin, ['test', '--locked', '--quiet'], {
        cwd: enclaveDir,
        env: cargoEnv,
        encoding: 'utf8',
        timeout: 60_000,
      });
      if (cargoRun.error) {
        record('enclave.rust_unit_tests', 'security', 'WARN', Math.round(performance.now() - tCargo), 'cargo unavailable locally (NOT TESTED)');
      } else {
        const passedLine = `${cargoRun.stdout || ''}\n${cargoRun.stderr || ''}`.match(/test result:\s*ok\.\s*(\d+)\s*passed/i);
        record(
          'enclave.rust_unit_tests',
          'security',
          cargoRun.status === 0 ? 'PASS' : 'FAIL',
          Math.round(performance.now() - tCargo),
          cargoRun.status === 0
            ? `${passedLine ? passedLine[1] : 'all'} Rust enclave prototype unit test(s) passed`
            : `cargo test failed (exit ${cargoRun.status})`,
        );
      }
    }
  })(),
]);

const totalWallMs = Math.round(performance.now() - suiteStart);
const latencies = checks.map((c) => c.latencyMs).filter((n) => n > 0);
const counts = checks.reduce((acc, c) => {
  acc[c.status] = (acc[c.status] ?? 0) + 1;
  return acc;
}, {});

const report = {
  schema: 'glacier-cross-check-report/v1',
  targetUrl: TARGET_URL,
  checkedAtIso: new Date().toISOString(),
  totalWallMs,
  latencySummaryMs: {
    p50: pctl(latencies, 50),
    p95: pctl(latencies, 95),
    max: Math.max(0, ...latencies),
  },
  counts,
  checks: checks.sort((a, b) => a.id.localeCompare(b.id)),
};

const outDir = path.resolve(process.cwd(), 'docs/evidence');
fs.mkdirSync(outDir, { recursive: true });
const outFile = path.join(outDir, 'cross_check_report.json');
fs.writeFileSync(outFile, JSON.stringify(report, null, 2), 'utf8');

console.log(`GLACIER Live Cross-Check Report (${TARGET_URL}) — ${totalWallMs}ms total (p50=${report.latencySummaryMs.p50}ms, p95=${report.latencySummaryMs.p95}ms)`);
for (const c of report.checks) {
  console.log(`  [${c.status.padEnd(7)}] ${c.id.padEnd(32)} (${String(c.latencyMs).padStart(4)}ms)  ${c.summary}`);
}
console.log(`Summary: ${JSON.stringify(counts)} -> ${outFile}`);
if ((counts.FAIL ?? 0) > 0 && process.env.ALLOW_FAILS !== '1') {
  process.exitCode = 1;
}
