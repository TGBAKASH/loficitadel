#!/usr/bin/env node
/**
 * GLACIER — Live Read-Only Ground-Truth Parity Verifier
 *
 * Queries authoritative Sui Mainnet GraphQL & DeepBook v3 public endpoints
 * (zero API keys, zero signing, strictly read-only) and writes timestamped
 * evidence JSON to `docs/evidence/ground_truth_report.json`.
 */
import fs from 'node:fs';
import path from 'node:path';

const OUT_PATH = path.resolve(process.cwd(), 'docs/evidence/ground_truth_report.json');
const GQL_URL = 'https://graphql.mainnet.sui.io/graphql';
const DEEPBOOK_URL = 'https://deepbook-indexer.mainnet.mystenlabs.com';

const CORE_COINS = [
  { symbol: 'LOFI', coinType: '0xf22da9a24ad027cccb5f2d496cbe91de953d363513db08a3a734d361c7c17503::LOFI::LOFI', expectedDecimals: 9 },
  { symbol: 'DEEP', coinType: '0xdeeb7a4662eec9f2f3def03fb937a663dddaa2e215b8078a284d026b7946c270::deep::DEEP', expectedDecimals: 6 },
  { symbol: 'WAL', coinType: '0x356a26eb9e012a68958082340d4c4116e7f55615cf27affcff209cf0ae544f59::wal::WAL', expectedDecimals: 9 },
];

async function checkCoin(c) {
  const query = `query Meta($t: String!) { coinMetadata(coinType: $t) { symbol name decimals supply } }`;
  const res = await fetch(GQL_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ query, variables: { t: c.coinType } }),
    signal: AbortSignal.timeout(9000),
  });
  if (!res.ok) return { symbol: c.symbol, ok: false, status: res.status };
  const json = await res.json();
  const meta = json?.data?.coinMetadata;
  return {
    symbol: c.symbol,
    coinType: c.coinType,
    ok: Boolean(meta && meta.decimals === c.expectedDecimals && meta.supply),
    decimalsMatch: meta?.decimals === c.expectedDecimals,
    observedSymbol: meta?.symbol ?? null,
    observedDecimals: meta?.decimals ?? null,
    supplyRaw: meta?.supply ?? null,
  };
}

async function checkDeepBook() {
  const res = await fetch(`${DEEPBOOK_URL}/get_pools`, { signal: AbortSignal.timeout(9000) });
  if (!res.ok) return { ok: false, status: res.status };
  const pools = await res.json();
  const marginRes = await fetch(`${DEEPBOOK_URL}/margin_manager_states?max_risk_ratio=100`, {
    signal: AbortSignal.timeout(9000),
  });
  const marginRows = marginRes.ok ? await marginRes.json() : [];
  return {
    ok: Array.isArray(pools) && pools.length > 0,
    poolCount: Array.isArray(pools) ? pools.length : 0,
    hasSuiUsdc: Array.isArray(pools) ? pools.some((p) => p.pool_name === 'SUI_USDC') : false,
    marginStatesCount: Array.isArray(marginRows) ? marginRows.length : 0,
  };
}

async function main() {
  const startedAt = new Date().toISOString();
  const coins = [];
  for (const c of CORE_COINS) {
    try {
      coins.push(await checkCoin(c));
    } catch (err) {
      coins.push({ symbol: c.symbol, ok: false, error: err instanceof Error ? err.message : String(err) });
    }
  }
  let deepbook;
  try {
    deepbook = await checkDeepBook();
  } catch (err) {
    deepbook = { ok: false, error: err instanceof Error ? err.message : String(err) };
  }

  const report = {
    generatedAt: startedAt,
    network: 'mainnet',
    allCoinsPassed: coins.every((c) => c.ok),
    deepbookPassed: Boolean(deepbook.ok),
    coins,
    deepbook,
  };
  fs.mkdirSync(path.dirname(OUT_PATH), { recursive: true });
  fs.writeFileSync(OUT_PATH, JSON.stringify(report, null, 2));
  console.log(`Ground-truth parity report written to ${OUT_PATH}`);
  console.log(JSON.stringify(report, null, 2));
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
