#!/usr/bin/env node
/**
 * GLACIER — Live Mainnet DEX Quote Parity Benchmark (`verify-dex-quote-parity.mjs`).
 *
 * Strictly read-only, zero API keys.
 * Compares live Cetus Router v3 vs Aftermath Smart Order Router quotes for key
 * Sui Mainnet pairs (`SUI -> USDC`, `SUI -> LOFI`, `SUI -> DEEP`, `SUI -> WAL`)
 * and flags cross-aggregator delta bps (`> 300 bps` warning threshold).
 */
import fs from 'node:fs';
import path from 'node:path';

const OUT_PATH = path.resolve(process.cwd(), 'docs/evidence/dex_quote_parity.json');
const CETUS_URL = 'https://api-sui.cetus.zone/router_v3/find_routes';
const AFTERMATH_URL = 'https://aftermath.finance/api/router/trade-route';

const SUI = '0x0000000000000000000000000000000000000000000000000000000000000002::sui::SUI';
const PAIRS = [
  { label: 'SUI -> USDC', from: SUI, fromDec: 9, to: '0xdba34672e30cb065b1f93e3ab55318768fd6fef66c15942c9f7cb846e2f900e7::usdc::USDC', toDec: 6, amountIn: 10 },
  { label: 'SUI -> LOFI', from: SUI, fromDec: 9, to: '0xf22da9a24ad027cccb5f2d496cbe91de953d363513db08a3a734d361c7c17503::LOFI::LOFI', toDec: 9, amountIn: 10 },
  { label: 'SUI -> DEEP', from: SUI, fromDec: 9, to: '0xdeeb7a4662eec9f2f3def03fb937a663dddaa2e215b8078a284d026b7946c270::deep::DEEP', toDec: 6, amountIn: 10 },
  { label: 'SUI -> WAL', from: SUI, fromDec: 9, to: '0x356a26eb9e012a68958082340d4c4116e7f55615cf27affcff209cf0ae544f59::wal::WAL', toDec: 9, amountIn: 10 },
];

function toUnits(amount, decimals) {
  return BigInt(Math.round(amount * 10 ** decimals)).toString();
}

function fromUnits(raw, decimals) {
  if (!raw || !/^\d+$/.test(raw)) return 0;
  return Number(raw) / 10 ** decimals;
}

async function quoteCetus(p) {
  const amtRaw = toUnits(p.amountIn, p.fromDec);
  const url = `${CETUS_URL}?from=${encodeURIComponent(p.from)}&target=${encodeURIComponent(p.to)}&amount=${amtRaw}&by_amount_in=true&v=1010400`;
  const r = await fetch(url, { signal: AbortSignal.timeout(8000) });
  if (!r.ok) throw new Error(`Cetus HTTP ${r.status}`);
  const j = await r.json();
  const outRaw = String(j?.data?.amount_out ?? '0');
  return fromUnits(outRaw, p.toDec);
}

async function quoteAftermath(p) {
  const amtRaw = toUnits(p.amountIn, p.fromDec);
  const r = await fetch(AFTERMATH_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ coinInType: p.from, coinOutType: p.to, coinInAmount: amtRaw }),
    signal: AbortSignal.timeout(8000),
  });
  if (!r.ok) throw new Error(`Aftermath HTTP ${r.status}`);
  const j = await r.json();
  const outRaw = String(j?.coinOut?.amount ?? '0').replace(/n$/i, '');
  return fromUnits(outRaw, p.toDec);
}

async function main() {
  const rows = [];
  for (const p of PAIRS) {
    const [cetusRes, afRes] = await Promise.allSettled([quoteCetus(p), quoteAftermath(p)]);
    const cetusOut = cetusRes.status === 'fulfilled' ? Number(cetusRes.value.toFixed(6)) : null;
    const aftermathOut = afRes.status === 'fulfilled' ? Number(afRes.value.toFixed(6)) : null;
    let deltaBps = null;
    let status = 'UNAVAILABLE';
    if (cetusOut && aftermathOut && cetusOut > 0 && aftermathOut > 0) {
      const hi = Math.max(cetusOut, aftermathOut);
      const lo = Math.min(cetusOut, aftermathOut);
      deltaBps = Math.round(((hi - lo) / hi) * 10_000);
      status = deltaBps <= 300 ? 'PARITY_OK' : 'HIGH_SPREAD_WARN';
    } else if (cetusOut || aftermathOut) {
      status = 'SINGLE_SOURCE';
    }
    rows.push({
      pair: p.label,
      amountIn: p.amountIn,
      cetusOut,
      aftermathOut,
      deltaBps,
      status,
      ...(cetusRes.status === 'rejected' ? { cetusError: String(cetusRes.reason) } : {}),
      ...(afRes.status === 'rejected' ? { aftermathError: String(afRes.reason) } : {}),
    });
  }

  const report = {
    generatedAtIso: new Date().toISOString(),
    thresholdBps: 300,
    allOk: rows.every((r) => r.status === 'PARITY_OK' || r.status === 'SINGLE_SOURCE'),
    pairs: rows,
  };
  fs.mkdirSync(path.dirname(OUT_PATH), { recursive: true });
  fs.writeFileSync(OUT_PATH, JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
  if (!report.allOk) process.exitCode = 1;
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
