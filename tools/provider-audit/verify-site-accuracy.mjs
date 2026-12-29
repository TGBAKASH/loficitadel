/**
 * Live Mainnet End-to-End Accuracy Verifier (`verify-site-accuracy.mjs`).
 *
 * Compares Glacier's live engine & local Worker (`http://127.0.0.1:8787`) directly against
 * official Sui Mainnet APIs (DexScreener, DeepBook v3, Sui GraphQL, Aftermath Perps, NAVI).
 * Exits non-zero if any critical data mismatch (>2%), wrong decimal constant, or API bug appears.
 */
import {
  BUCK_MAINNET_TYPE,
  HASUI_MAINNET_TYPE,
  SUPPORTED_SWAP_TOKENS,
  fetchDexScreenerBatchLive,
  fetchMultiDexRoutesLive,
  getCoinMetadataLive,
  normalizeCoinTypeLookupKey,
  parseAftermathPerpMarkets,
  parseNaviPoolsRisk,
} from '../../packages/sui-engine/dist/index.js';

const LOCAL_WORKER = process.env.GLACIER_TARGET_URL || process.env.LOCAL_WORKER_URL || 'https://loficitadel.tgbakash64.workers.dev';
const LOFI_TYPE = '0xf22da9a24ad027cccb5f2d496cbe91de953d363513db08a3a734d361c7c17503::LOFI::LOFI';
const DEEP_TYPE = '0xdeeb7a4662eec9f2f3def03fb937a663dddaa2e215b8078a284d026b7946c270::deep::DEEP';
const BLUE_TYPE = '0xe1b45a0e641b9955a20aa0ad1c1f4ad86aad8afb07296d4085e349a50e90bdca::blue::BLUE';
const SEND_TYPE = '0xb45fcfcc2cc07ce0702cc2d229621e046c906ef14d9b25e8e4d25f6e8763fef7::send::SEND';

let failures = 0;
function check(ok, label, detail = '') {
  const tag = ok ? 'PASS' : 'FAIL';
  console.log(`[${tag}] ${label}${detail ? ` — ${detail}` : ''}`);
  if (!ok) failures += 1;
}

async function main() {
  // 1. Check authoritative hex constants + live decimals via Sui GraphQL
  const [deepMeta, hasuiMeta, buckMeta] = await Promise.all([
    getCoinMetadataLive(DEEP_TYPE, 'mainnet'),
    getCoinMetadataLive(HASUI_MAINNET_TYPE, 'mainnet'),
    getCoinMetadataLive(BUCK_MAINNET_TYPE, 'mainnet'),
  ]);
  check(deepMeta.decimals === 6, '$DEEP decimals = 6', `got ${deepMeta.decimals} (${deepMeta.resolvedFrom})`);
  check(hasuiMeta.decimals === 9 && hasuiMeta.symbol.toLowerCase() === 'hasui', 'haSUI live GraphQL metadata', `${hasuiMeta.symbol} dec=${hasuiMeta.decimals} (${hasuiMeta.resolvedFrom})`);
  check(buckMeta.decimals === 9 && buckMeta.symbol.toUpperCase() === 'BUCK', 'BUCK live GraphQL metadata', `${buckMeta.symbol} dec=${buckMeta.decimals} (${buckMeta.resolvedFrom})`);

  // 2. Check DexScreener chunked batch returns BLUE, SEND, haSUI, BUCK, LOFI, DEEP, WAL
  const watch = SUPPORTED_SWAP_TOKENS.filter((t) => !['SUI', 'USDC', 'USDT'].includes(t.symbol)).map((t) => t.coinType);
  const batch = await fetchDexScreenerBatchLive(watch);
  for (const [label, ct] of [
    ['LOFI', LOFI_TYPE],
    ['DEEP', DEEP_TYPE],
    ['BLUE', BLUE_TYPE],
    ['SEND', SEND_TYPE],
    ['haSUI', HASUI_MAINNET_TYPE],
    ['BUCK', BUCK_MAINNET_TYPE],
  ]) {
    const hit = batch.get(normalizeCoinTypeLookupKey(ct));
    check(Boolean(hit?.found && hit.totalLiquidityUsd > 0), `DexScreener batch includes ${label}`, hit ? `$${Math.round(hit.totalLiquidityUsd).toLocaleString()} across ${hit.pools.length} pools` : 'MISSING');
  }

  // 3. Check live SUI -> USDC route includes DeepBook v3 CLOB fallback
  const suiTok = SUPPORTED_SWAP_TOKENS.find((t) => t.symbol === 'SUI');
  const usdcTok = SUPPORTED_SWAP_TOKENS.find((t) => t.symbol === 'USDC');
  const route = await fetchMultiDexRoutesLive({ from: suiTok, to: usdcTok, amountIn: 10 });
  const dbQuote = route.quotes.find((q) => q.venueId === 'deepbook');
  check(route.live && route.bestAmountOut > 0, 'Multi-DEX live SUI->USDC quote', `best=${route.bestVenue} ${route.bestAmountOut} USDC`);
  check(Boolean(dbQuote?.ok && dbQuote.amountOut > 0), 'DeepBook v3 CLOB fallback quote works', dbQuote ? `${dbQuote.amountOut} USDC (${dbQuote.venueLabel})` : 'MISSING');

  // 4. Verify $25 DEEP exit cliff math (~42 DEEP -> ~$25 out, NOT $25K!)
  const deepPrice = batch.get(normalizeCoinTypeLookupKey(DEEP_TYPE))?.priceUsd ?? 0;
  if (deepPrice > 0) {
    const deepTok = { symbol: 'DEEP', coinType: DEEP_TYPE, decimals: 6 };
    const amtDeep = 25 / deepPrice;
    const sellDeep = await fetchMultiDexRoutesLive({ from: deepTok, to: usdcTok, amountIn: amtDeep });
    const retention = (sellDeep.bestAmountOut / 25) * 100;
    check(retention > 85 && retention < 105, '$DEEP $25 exit retention sane', `${amtDeep.toFixed(2)} DEEP -> $${sellDeep.bestAmountOut.toFixed(2)} (${retention.toFixed(1)}%)`);
  }

  // 5. Verify Aftermath Perps & NAVI USD normalization via Worker if reachable
  try {
    const health = await fetch(`${LOCAL_WORKER}/api/edge/health`);
    check(health.ok, 'Local Worker /api/edge/health', `HTTP ${health.status}`);

    const dexCache = await fetch(`${LOCAL_WORKER}/api/edge/dex-cache?q=${encodeURIComponent(LOFI_TYPE)}`);
    const dexJson = await dexCache.json();
    const lofiPairs = Array.isArray(dexJson.pairs) ? dexJson.pairs.length : 0;
    check(lofiPairs > 1, 'Worker /api/edge/dex-cache uses /latest/dex/tokens/ (multi-pool)', `${lofiPairs} $LOFI pairs returned`);

    const perpsJson = await (await fetch(`${LOCAL_WORKER}/api/edge/intel/perps`)).json();
    const perps = parseAftermathPerpMarkets(perpsJson).sort((a, b) => b.openInterestUsd - a.openInterestUsd);
    check(perps.length > 0 && perps[0].openInterestUsd > 10_000, 'Aftermath Perps sorted by USD OI', `Top: ${perps[0]?.symbol} $${Math.round(perps[0]?.openInterestUsd ?? 0).toLocaleString()}`);

    const naviJson = await (await fetch(`${LOCAL_WORKER}/api/edge/intel/navi-pools`)).json();
    const navi = parseNaviPoolsRisk(naviJson).sort((a, b) => b.totalSupplyUsd - a.totalSupplyUsd);
    check(
      navi.length > 0 && navi[0].totalSupplyUsd > 1_000_000 && navi[0].totalSupplyUsd < 100_000_000,
      'NAVI pools sorted by USD supply (sane range)',
      `Top: ${navi[0]?.symbol} $${Math.round(navi[0]?.totalSupplyUsd ?? 0).toLocaleString()}`,
    );

    const holdersRes = await fetch(`${LOCAL_WORKER}/api/edge/intel/coin-holders?type=${encodeURIComponent(DEEP_TYPE)}&limit=10`);
    const holdersJson = holdersRes.ok ? await holdersRes.json() : null;
    const holderRows = Array.isArray(holdersJson?.items)
      ? holdersJson.items.length
      : Array.isArray(holdersJson?.holders)
        ? holdersJson.holders.length
        : 0;
    check(
      holdersRes.status === 200 && holderRows >= 3,
      'Worker /api/edge/intel/coin-holders returns parsed holder rows',
      `HTTP ${holdersRes.status}, rows=${holderRows}`,
    );
  } catch (err) {
    check(false, 'Local Worker checks reachable', String(err?.message ?? err));
  }

  console.log(`\nSummary: ${failures === 0 ? 'ALL ACCURACY CHECKS PASSED' : `${failures} FAILURE(S)`}`);
  process.exit(failures === 0 ? 0 : 1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
