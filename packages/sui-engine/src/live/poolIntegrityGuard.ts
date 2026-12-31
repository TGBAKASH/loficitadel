/**
 * GLACIER — Deterministic False-Pool ("False Pull") & Pool Integrity Guard (`poolIntegrityGuard.ts`).
 *
 * Pure, dependency-free domain logic shared by Cloudflare Edge Worker, `sui-engine` clients,
 * Home Screener, `/markets` AMM Directory, Yield/LP rankings, and `/check`.
 *
 * Implements the 10 deterministic integrity checks:
 *   1. Two-sided real on-chain quote-cash floor (`SPOOFED_ONE_SIDED_LP`)
 *   2. Quote-side fake-TVL contamination guard helper (`isPoolEligibleForQuoteSideTvl`)
 *   3. Wrapper, receipt & zombie turnover filter (`WRAPPER_OR_ZOMBIE_POOL`)
 *   4. Canonical ticker impostor lock (`IMPOSTOR_TICKER`)
 *   5. Cross-venue consensus spot-price outlier guard (`PRICE_OUTLIER_POOL`) + CLMM sqrtPrice math
 *   6. On-chain self-trade / wash-loop detector (`WASH_VOLUME_SUSPECT`)
 *   7. Effective executable-depth canonical pool selector (`selectCanonicalPoolForCoin`) + clean venue labels
 *   8. Asymmetric buy-vs-sell honeypot / exit-tax detector (`evaluateAsymmetricTaxOrHoneypot`)
 *   9. Single-LP rug-concentration signal (`evaluateSingleLpConcentration`)
 *  10. Phantom-APR dust pool clamp (`isPhantomAprDustPool`)
 */

export type PoolLifecycleState =
  | 'ACTIVE_TRADABLE'
  | 'ACTIVE_LOW_LIQUIDITY'
  | 'ZERO_LIQUIDITY'
  | 'PAUSED'
  | 'TRADING_DISABLED'
  | 'INACTIVE'
  | 'MIGRATED'
  | 'DEPRECATED'
  | 'CLOSED_OR_REMOVED'
  | 'UNKNOWN_UNVERIFIED';

export interface DeprecatedDexInfo {
  readonly id: string;
  readonly label: string;
  readonly announcedDate: string;
  readonly exitDeadline: string;
  readonly notice: string;
}

/**
 * Verified winding-down / deprecated Sui DEX protocols (`2026-12-31` primary-source check).
 * Turbos Finance announced an orderly wind-down on Dec 28, 2026 (swaps/deposits/launches disabled;
 * self-service LP withdrawals remain open on `app.turbos.finance` through Feb 26, 2027).
 */
export const DEPRECATED_DEX_PROTOCOLS: Readonly<Record<string, DeprecatedDexInfo>> = {
  turbos: {
    id: 'turbos',
    label: 'Turbos',
    announcedDate: '2026-12-28',
    exitDeadline: '2027-02-26',
    notice: 'Turbos Finance announced an orderly wind-down on Dec 28, 2026. Swaps and deposits are disabled; LP withdrawals remain available until Feb 26, 2027.',
  },
  suiswap: {
    id: 'suiswap',
    label: 'Suiswap',
    announcedDate: '2025-01-01',
    exitDeadline: 'N/A',
    notice: 'Legacy Suiswap v1 pool — verify withdrawal availability before interacting.',
  },
};

export function getDeprecatedDexInfo(dexIdOrType: string | null | undefined): DeprecatedDexInfo | null {
  const s = String(dexIdOrType ?? '').trim().toLowerCase();
  if (!s) return null;
  if (s.includes('turbos') || s.includes('0x91bfbc386a41afcfd9b2533058d7e915a1d3829089cc268ff4333d54d6339ca1')) {
    return DEPRECATED_DEX_PROTOCOLS.turbos!;
  }
  if (s.includes('suiswap')) {
    return DEPRECATED_DEX_PROTOCOLS.suiswap!;
  }
  return null;
}

export function classifyPoolLifecycleState(input: {
  existsOnChain?: boolean | null;
  dexId?: string | null;
  poolTypeRepr?: string | null;
  isPaused?: boolean | null;
  unlocked?: boolean | null;
  tradingDisabled?: boolean | null;
  liquidityUsd?: number | null;
  quoteReserveUsd?: number | null;
  liquidityRaw?: string | number | null;
  volume24hUsd?: number | null;
  txCount24h?: number | null;
  hasActiveStrongerSibling?: boolean;
  oracleUnavailable?: boolean;
  parserSupported?: boolean;
}): PoolLifecycleState {
  if (input.existsOnChain === false) return 'CLOSED_OR_REMOVED';
  if (getDeprecatedDexInfo(input.dexId) || getDeprecatedDexInfo(input.poolTypeRepr)) {
    return 'DEPRECATED';
  }
  if (input.unlocked === false || input.tradingDisabled === true) return 'TRADING_DISABLED';
  if (input.isPaused === true) return 'PAUSED';
  if (input.oracleUnavailable === true) return 'UNKNOWN_UNVERIFIED';
  if (input.parserSupported === false && (input.liquidityUsd ?? null) === null) return 'UNKNOWN_UNVERIFIED';

  const liqRawStr = input.liquidityRaw !== undefined && input.liquidityRaw !== null ? String(input.liquidityRaw).trim() : '';
  const liqUsd = typeof input.liquidityUsd === 'number' && Number.isFinite(input.liquidityUsd) ? input.liquidityUsd : null;
  const quoteUsd = typeof input.quoteReserveUsd === 'number' && Number.isFinite(input.quoteReserveUsd) ? input.quoteReserveUsd : null;
  if (liqRawStr === '0' || (liqUsd !== null && liqUsd < 50) || (quoteUsd !== null && quoteUsd === 0 && (liqUsd === null || liqUsd < 50))) {
    return 'ZERO_LIQUIDITY';
  }

  const vol24 = typeof input.volume24hUsd === 'number' && Number.isFinite(input.volume24hUsd) ? input.volume24hUsd : null;
  const txns24 = typeof input.txCount24h === 'number' && Number.isFinite(input.txCount24h) ? input.txCount24h : null;
  if (input.hasActiveStrongerSibling && ((vol24 !== null && vol24 < 1) || txns24 === 0 || (liqUsd !== null && liqUsd < 1_000))) {
    return 'MIGRATED';
  }
  if (vol24 !== null && vol24 < 1 && (txns24 === null || txns24 === 0)) {
    return 'INACTIVE';
  }
  if (liqUsd === null && quoteUsd === null) {
    return 'UNKNOWN_UNVERIFIED';
  }
  if ((liqUsd !== null && liqUsd < 2_500) || (quoteUsd !== null && quoteUsd < 1_000)) {
    return 'ACTIVE_LOW_LIQUIDITY';
  }
  return 'ACTIVE_TRADABLE';
}

export type PoolIntegrityFlag =
  | 'SPOOFED_ONE_SIDED_LP'
  | 'WRAPPER_OR_ZOMBIE_POOL'
  | 'IMPOSTOR_TICKER'
  | 'PRICE_OUTLIER_POOL'
  | 'WASH_VOLUME_SUSPECT'
  | 'ASYMMETRIC_EXIT_TAX'
  | 'SINGLE_LP_CONCENTRATION'
  | 'PHANTOM_APR_DUST'
  | 'DEPRECATED_DEX_VENUE';

export interface PoolIntegrityEvaluation {
  readonly eligible: boolean;
  readonly flags: readonly PoolIntegrityFlag[];
  readonly reasons: readonly string[];
  readonly effectiveDepthScore: number;
  readonly cleanVenueName: string;
  readonly lifecycleState: PoolLifecycleState;
}

export function normalizePoolCoinType64(raw: string | null | undefined): string {
  if (typeof raw !== 'string') return '';
  let clean = raw.trim();
  if (!clean) return '';
  if (!clean.startsWith('0x') && !clean.startsWith('0X')) {
    if (/^[0-9a-fA-F]{64}::/.test(clean)) clean = `0x${clean}`;
    else return '';
  }
  const parts = clean.split('::');
  if (parts.length !== 3) return '';
  const pkgMatch = /^0[xX]([0-9a-fA-F]{1,64})$/.exec(parts[0]!);
  const mod = parts[1]!;
  const st = parts[2]!;
  if (!pkgMatch || !/^[A-Za-z_][A-Za-z0-9_]*$/.test(mod) || !/^[A-Za-z_][A-Za-z0-9_]*$/.test(st)) {
    return '';
  }
  return `0x${pkgMatch[1]!.toLowerCase().padStart(64, '0')}::${mod.toLowerCase()}::${st.toLowerCase()}`;
}

/**
 * Strictly verified Mainnet Sui canonical coin types (`2026-12-31` repo & DeepBook `/get_pools` verified).
 * Zero invented hex addresses (`VSUI` intentionally omitted until verified from on-chain registry).
 */
export const CANONICAL_RESERVED_TICKERS: Readonly<Record<string, readonly string[]>> = {
  SUI: ['0x0000000000000000000000000000000000000000000000000000000000000002::sui::sui'],
  USDC: [
    '0xdba34672e30cb065b1f93e3ab55318768fd6fef66c15942c9f7cb846e2f900e7::usdc::usdc',
    '0x5d4b302506645c37ff133b98c4b50a5ae14841659738d6d733d59d0d217a93bf::coin::coin',
  ],
  WUSDC: ['0x5d4b302506645c37ff133b98c4b50a5ae14841659738d6d733d59d0d217a93bf::coin::coin'],
  USDT: [
    '0x375f70cf2ae4c00bf37117d0c85a2c71545e6ee05c4a5c7d282cd66a4504b068::usdt::usdt',
    '0xc060006111016b8a020ad5b33834984a437aaa7d3c74c18e09a95d48aceab08c::coin::coin',
  ],
  WUSDT: ['0xc060006111016b8a020ad5b33834984a437aaa7d3c74c18e09a95d48aceab08c::coin::coin'],
  USDSUI: ['0x44f838219cf67b058f3b37907b655f226153c18e33dfcd0da559a844fea9b1c1::usdsui::usdsui'],
  AUSD: ['0x2053d08c1e2bd02791056171aab0fd12bd7cd7efad2ab8f6b9c8902f14df2ff2::ausd::ausd'],
  SUIUSDE: ['0x41d587e5336f1c86cad50d38a7136db99333bb9bda91cea4ba69115defeb1402::sui_usde::sui_usde'],
  BUCK: ['0xce7ff77a83ea0cb6fd39bd8748e2ec89a3f41e8efdc3f4eb123e0ca37b184db2::buck::buck'],
  LOFI: ['0xf22da9a24ad027cccb5f2d496cbe91de953d363513db08a3a734d361c7c17503::lofi::lofi'],
  WAL: ['0x356a26eb9e012a68958082340d4c4116e7f55615cf27affcff209cf0ae544f59::wal::wal'],
  DEEP: ['0xdeeb7a4662eec9f2f3def03fb937a663dddaa2e215b8078a284d026b7946c270::deep::deep'],
  CETUS: ['0x06864a6f921804860930db6ddbe2e16acdf8504495ea7481637a1c8b9a8fe54b::cetus::cetus'],
  BLUE: ['0xe1b45a0e641b9955a20aa0ad1c1f4ad86aad8afb07296d4085e349a50e90bdca::blue::blue'],
  NS: ['0x5145494a5f5100e645e4b0aa950fa6b68f614e8c59e17bc5ded3495123a79178::ns::ns'],
  SCA: ['0x7016aae72cfc67f2fadf55769c0a7dd54291a583b63051a5ed71081cce836ac6::sca::sca'],
  SEND: ['0xb45fcfcc2cc07ce0702cc2d229621e046c906ef14d9b25e8e4d25f6e8763fef7::send::send'],
  HASUI: ['0xbde4ba4c2e274a60ce15c1cfff9e5c42e41654ac8b6d906a57efa4bd3c29f47d::hasui::hasui'],
  AFSUI: ['0xf325ce1300e8dac124071d3152c5c5ee6174914f8bc2161e88329cf579246efc::afsui::afsui'],
  BLUB: ['0xfa7ac3951fdca92c5200d468d31a365eb03b2be9936fde615e69f0c1274ad3a0::blub::blub'],
  HIPPO: ['0x8993129d72e733985f7f1a00396cbd055bad6f817fee36576ce483c8bbb8b87b::sudeng::sudeng'],
  SUDENG: ['0x8993129d72e733985f7f1a00396cbd055bad6f817fee36576ce483c8bbb8b87b::sudeng::sudeng'],
  FUD: ['0x76cb819b01abed502bee8a702b4c2d547532c12f25001c9dea795a5e631c26f1::fud::fud'],
  IKA: ['0x7262fb2f7a3a14c888c438a3cd9b912469a58cf60f367352c46584262e8299aa::ika::ika'],
};

const WRAPPER_TYPE_RE = /(::steamm::|::btoken::|::b_send::|::b_sui::|::b_usdc::|::b_usdt::|::lp_token::|::receipt::|::suilend_receipt::|::scallop_market::|::obligation::)/i;
const WRAPPER_SYMBOL_RE = /^(B_SEND|B_SUI|B_USDC|B_USDT|B_WAL|B_DEEP|S_COIN|LP_TOKEN|LP-)/i;
const WRAPPER_DEX_RE = /(steamm|dex_steamm)/i;

/** Rule 4: Canonical Ticker Impostor Lock */
export function checkImpostorTicker(symbol: string | null | undefined, coinType: string | null | undefined): {
  isImpostor: boolean;
  canonicalCoinTypes?: readonly string[];
  reason?: string;
} {
  const sym = String(symbol ?? '')
    .normalize('NFKC')
    .replace(/[\u200B-\u200D\uFEFF]/g, '')
    .trim()
    .toUpperCase()
    .replace(/^\$/, '');
  if (!sym) return { isImpostor: false };
  const canonicals = CANONICAL_RESERVED_TICKERS[sym];
  if (!canonicals) return { isImpostor: false };
  const norm = normalizePoolCoinType64(coinType);
  if (!norm) return { isImpostor: false };
  if (canonicals.includes(norm)) return { isImpostor: false, canonicalCoinTypes: canonicals };
  return {
    isImpostor: true,
    canonicalCoinTypes: canonicals,
    reason: `Contract claims reserved ticker ${sym} but coinType does not match the canonical Sui Mainnet contract.`,
  };
}

/** Rule 3: Wrapper, Receipt & Zombie Turnover Filter */
export function isWrapperOrReceiptPool(input: {
  dexId?: string | null;
  poolTypeRepr?: string | null;
  baseCoinType?: string | null;
  quoteCoinType?: string | null;
  baseSymbol?: string | null;
  quoteSymbol?: string | null;
}): boolean {
  if (input.dexId && WRAPPER_DEX_RE.test(input.dexId)) return true;
  if (input.poolTypeRepr && WRAPPER_TYPE_RE.test(input.poolTypeRepr)) return true;
  if (input.baseCoinType && WRAPPER_TYPE_RE.test(input.baseCoinType)) return true;
  if (input.quoteCoinType && WRAPPER_TYPE_RE.test(input.quoteCoinType)) return true;
  const bs = String(input.baseSymbol ?? '').trim().toUpperCase();
  const qs = String(input.quoteSymbol ?? '').trim().toUpperCase();
  if (WRAPPER_SYMBOL_RE.test(bs) || WRAPPER_SYMBOL_RE.test(qs)) return true;
  return false;
}

export function isZombieTurnoverPool(liquidityUsd: number, volume24hUsd: number): boolean {
  const liq = Number.isFinite(liquidityUsd) ? liquidityUsd : 0;
  const vol = Number.isFinite(volume24hUsd) ? volume24hUsd : 0;
  if (liq >= 250_000 && vol < 1_000) return true;
  if (liq >= 10_000 && vol < 25) return true;
  return false;
}

/** Rule 1: Two-Sided Real On-Chain Quote-Cash Floor (`< $250` or `< 5%` of reported TVL) */
export function verifyTwoSidedQuoteReserve(input: {
  reportedTvlUsd: number;
  quoteReserveUsd?: number | null;
}): { ok: boolean; reason?: string } {
  const tvl = Number(input.reportedTvlUsd ?? 0);
  if (!Number.isFinite(tvl) || tvl <= 0) {
    return { ok: false, reason: 'Pool reports zero or invalid liquidity.' };
  }
  if (input.quoteReserveUsd === undefined || input.quoteReserveUsd === null) {
    return { ok: true };
  }
  const qUsd = Number(input.quoteReserveUsd);
  if (!Number.isFinite(qUsd) || qUsd < 250) {
    return {
      ok: false,
      reason: `Real withdrawable quote reserve ($${Math.max(0, qUsd).toFixed(0)}) is below the $250 two-sided floor.`,
    };
  }
  const ratio = qUsd / tvl;
  if (ratio < 0.05) {
    return {
      ok: false,
      reason: `Spoofed single-sided LP: quote cash represents only ${(ratio * 100).toFixed(2)}% of reported TVL (< 5% floor).`,
    };
  }
  return { ok: true };
}

/** Rule 5: CLMM sqrtPrice (Q64.64) -> price helper + Consensus Spot-Price Outlier Guard */
export function computeClmmSpotPriceFromSqrtPrice(
  sqrtPriceQ64: string | bigint,
  decimalsA: number,
  decimalsB: number,
): number | null {
  try {
    const raw = typeof sqrtPriceQ64 === 'bigint' ? sqrtPriceQ64 : BigInt(String(sqrtPriceQ64).trim());
    if (raw <= 0n) return null;
    const TWO_POW_64 = 18446744073709551616; // 2^64
    const ratio = Number(raw) / TWO_POW_64;
    if (!Number.isFinite(ratio) || ratio <= 0) return null;
    const price = ratio * ratio * 10 ** (decimalsA - decimalsB);
    return Number.isFinite(price) && price > 0 ? price : null;
  } catch {
    return null;
  }
}

export function isSpotPriceOutlier(poolPriceUsd: number, consensusPriceUsd: number | null | undefined): boolean {
  if (!Number.isFinite(poolPriceUsd) || poolPriceUsd <= 0) return false;
  if (typeof consensusPriceUsd !== 'number' || !Number.isFinite(consensusPriceUsd) || consensusPriceUsd <= 0) {
    return false;
  }
  const ratio = poolPriceUsd / consensusPriceUsd;
  return ratio > 5 || ratio < 0.2;
}

/** Rule 6: On-Chain Self-Trade / Wash-Loop Detector */
export interface WashTradeSampleItem {
  readonly sender?: string | null;
  readonly volumeUsd: number;
}

export function detectWashVolumeSuspect(swaps: readonly WashTradeSampleItem[]): {
  suspect: boolean;
  uniqueSenders: number;
  top2SharePct: number;
  reason?: string;
} {
  const valid = swaps.filter(
    (s) =>
      typeof s.sender === 'string' &&
      s.sender.trim().length > 0 &&
      Number.isFinite(s.volumeUsd) &&
      s.volumeUsd > 0,
  );
  if (valid.length < 6) {
    const uniq = new Set(valid.map((s) => s.sender!.trim().toLowerCase())).size;
    return { suspect: false, uniqueSenders: uniq, top2SharePct: 0 };
  }
  const byWallet = new Map<string, number>();
  let total = 0;
  for (const s of valid) {
    const w = s.sender!.trim().toLowerCase();
    byWallet.set(w, (byWallet.get(w) ?? 0) + s.volumeUsd);
    total += s.volumeUsd;
  }
  const uniqueSenders = byWallet.size;
  const sorted = Array.from(byWallet.values()).sort((a, b) => b - a);
  const top2 = (sorted[0] ?? 0) + (sorted[1] ?? 0);
  const top2SharePct = total > 0 ? (top2 / total) * 100 : 0;
  const roundedTop2 = Number(top2SharePct.toFixed(1));
  // Require meaningful USD volume / sample size to avoid false positives on tiny legitimate swaps
  // (e.g. haSUI 9 swaps / $4.42 / 71.0% top-2, BLUE 7 swaps / $19.60 / 87.5% top-2).
  if (uniqueSenders <= 2 && total >= 250) {
    return {
      suspect: true,
      uniqueSenders,
      top2SharePct: roundedTop2,
      reason: `Wash suspect: ${valid.length} sampled swaps ($${total.toFixed(0)}) came from only ${uniqueSenders} wallet(s).`,
    };
  }
  if (valid.length >= 6 && total >= 1_000 && top2 / total > 0.9) {
    return {
      suspect: true,
      uniqueSenders,
      top2SharePct: roundedTop2,
      reason: `Wash suspect: top 2 wallets account for ${roundedTop2.toFixed(1)}% of $${total.toFixed(0)} sampled swap volume (${valid.length} swaps).`,
    };
  }
  if (valid.length >= 10 && total >= 1_000 && top2 / total > 0.7) {
    return {
      suspect: true,
      uniqueSenders,
      top2SharePct: roundedTop2,
      reason: `Wash suspect: top 2 wallets account for ${roundedTop2.toFixed(1)}% of $${total.toFixed(0)} sampled swap volume (${valid.length} swaps).`,
    };
  }
  return { suspect: false, uniqueSenders, top2SharePct: roundedTop2 };
}

/** Rule 7: Clean Venue Naming + Effective Executable-Depth Score */
export function formatCleanVenueName(rawDexId: string | null | undefined): string {
  const s = String(rawDexId ?? '').trim().toLowerCase();
  if (!s) return 'Sui DEX';
  const stripped = s.replace(/^dex_/, '').replace(/-sui$/, '').replace(/_sui$/, '');
  if (stripped.includes('deepbook')) return 'DeepBook v3';
  if (stripped.includes('cetus') && stripped.includes('dlmm')) return 'Cetus DLMM';
  if (stripped.includes('cetus')) return 'Cetus';
  if (stripped.includes('bluefin')) return 'Bluefin';
  if (stripped.includes('momentum') || stripped === 'mmt' || stripped === 'mmt_v3') return 'Momentum';
  if (stripped.includes('turbos')) return 'Turbos';
  if (stripped.includes('flowx')) return 'FlowX';
  if (stripped.includes('aftermath')) return 'Aftermath';
  if (stripped.includes('kriyah') || stripped.includes('kriya')) return 'Kriya';
  if (stripped.includes('magma')) return 'Magma';
  if (stripped.includes('steamm')) return 'Steamm (Wrapper)';
  return stripped.replace(/[_-]+/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
}

export function computeEffectiveDepthScore(verifiedReserveUsd: number, volume24hUsd: number): number {
  const liq = Math.max(0, Number.isFinite(verifiedReserveUsd) ? verifiedReserveUsd : 0);
  const vol = Math.max(0, Number.isFinite(volume24hUsd) ? volume24hUsd : 0);
  return Math.min(liq, vol * 12) + Math.sqrt(liq * vol);
}

/** Rule 8: Asymmetric Buy-vs-Sell Honeypot / Exit-Tax Detector */
export function evaluateAsymmetricTaxOrHoneypot(input: {
  buyOutUsd: number;
  sellBackUsd: number;
  inputUsd?: number;
  hasActiveDenyCap?: boolean;
  hasTransferPolicy?: boolean;
}): {
  status: 'OK' | 'HIGH_TAX' | 'HONEYPOT_RISK';
  retentionPct: number | null;
  reason: string;
} {
  const inputUsd = input.inputUsd ?? 250;
  if (!(input.buyOutUsd > 0) || !(inputUsd > 0)) {
    return { status: 'OK', retentionPct: null, reason: 'Insufficient quote data to test round-trip exit.' };
  }
  const sellBack = Math.max(0, Number(input.sellBackUsd) || 0);
  if (sellBack <= 0) {
    return {
      status: 'HONEYPOT_RISK',
      retentionPct: 0,
      reason: 'Sell route returned 0 value — possible honeypot or one-way liquidity lock.',
    };
  }
  const retentionPct = Number(((sellBack / inputUsd) * 100).toFixed(2));
  if (retentionPct < 75 || (input.hasActiveDenyCap && retentionPct < 90)) {
    return {
      status: 'HONEYPOT_RISK',
      retentionPct,
      reason: `Asymmetric exit trap: round-trip retains only ${retentionPct}%${input.hasActiveDenyCap ? ' with active DenyCap freeze authority' : ''}.`,
    };
  }
  if (retentionPct < 93 || input.hasTransferPolicy) {
    return {
      status: 'HIGH_TAX',
      retentionPct,
      reason: `Elevated exit drag (${retentionPct}% retained)${input.hasTransferPolicy ? ' · TransferPolicy present' : ''}.`,
    };
  }
  return {
    status: 'OK',
    retentionPct,
    reason: `Healthy round-trip retention (${retentionPct}%).`,
  };
}

/** Rule 9: Single-LP Rug-Concentration Signal */
export function evaluateSingleLpConcentration(input: {
  topLpSharePct?: number | null;
  creatorHolderSharePct?: number | null;
}): { concentrated: boolean; severity: 'low' | 'mid' | 'high'; reason: string } {
  const lpPct = Number(input.topLpSharePct ?? 0);
  const creatorPct = Number(input.creatorHolderSharePct ?? 0);
  if (lpPct >= 85 || creatorPct >= 40) {
    return {
      concentrated: true,
      severity: 'high',
      reason: lpPct >= 85 ? `Top LP controls ${lpPct.toFixed(1)}% of pool liquidity.` : `Creator cluster holds ${creatorPct.toFixed(1)}% of supply.`,
    };
  }
  if (lpPct >= 60 || creatorPct >= 20) {
    return {
      concentrated: true,
      severity: 'mid',
      reason: lpPct >= 60 ? `Moderately concentrated LP (${lpPct.toFixed(1)}%).` : `Elevated creator cluster (${creatorPct.toFixed(1)}%).`,
    };
  }
  return { concentrated: false, severity: 'low', reason: 'Diversified pool / holder profile.' };
}

/** Rule 10: Phantom-APR Dust Pool Clamp */
export function isPhantomAprDustPool(tvlUsd: number | null | undefined, totalAprPct: number | null | undefined): boolean {
  const tvl = Number(tvlUsd ?? 0);
  const apr = Number(totalAprPct ?? 0);
  return tvl < 2_500 && apr > 500;
}

export interface PoolCandidateInput {
  readonly poolAddress: string;
  readonly dexId?: string | null;
  readonly poolTypeRepr?: string | null;
  readonly baseCoinType?: string | null;
  readonly quoteCoinType?: string | null;
  readonly baseSymbol?: string | null;
  readonly quoteSymbol?: string | null;
  readonly liquidityUsd: number;
  readonly volume24hUsd: number;
  readonly quoteReserveUsd?: number | null;
  readonly priceUsd?: number | null;
  readonly consensusPriceUsd?: number | null;
  readonly isPaused?: boolean;
  readonly unlocked?: boolean | null;
  readonly txCount24h?: number | null;
  readonly liquidityRaw?: string | number | null;
  readonly swapSamples?: readonly WashTradeSampleItem[];
  readonly totalAprPct?: number | null;
  readonly allowDeprecated?: boolean;
}

/**
 * Unified 10-rule evaluator returning eligibility, exact triggered flags, reasons, lifecycle state, and depth score.
 */
export function evaluatePoolIntegrity(input: PoolCandidateInput): PoolIntegrityEvaluation {
  const flags: PoolIntegrityFlag[] = [];
  const reasons: string[] = [];
  const cleanVenueName = formatCleanVenueName(input.dexId);
  const depInfo = getDeprecatedDexInfo(input.dexId) ?? getDeprecatedDexInfo(input.poolTypeRepr);

  if (depInfo) {
    flags.push('DEPRECATED_DEX_VENUE');
    reasons.push(depInfo.notice);
  }

  if (input.isPaused || input.unlocked === false || String(input.liquidityRaw ?? '') === '0') {
    flags.push('WRAPPER_OR_ZOMBIE_POOL');
    reasons.push(
      input.unlocked === false
        ? 'Pool is locked/disabled on-chain (unlocked=false).'
        : 'Pool is paused or has zero active liquidity.',
    );
  } else if (isWrapperOrReceiptPool(input)) {
    flags.push('WRAPPER_OR_ZOMBIE_POOL');
    reasons.push(`Wrapper/receipt pool (${cleanVenueName}) excluded from canonical rankings.`);
  } else if (isZombieTurnoverPool(input.liquidityUsd, input.volume24hUsd)) {
    flags.push('WRAPPER_OR_ZOMBIE_POOL');
    reasons.push(`Zombie turnover ($${Math.round(input.volume24hUsd)} 24h vol on $${Math.round(input.liquidityUsd)} TVL).`);
  }

  const twoSided = verifyTwoSidedQuoteReserve({
    reportedTvlUsd: input.liquidityUsd,
    quoteReserveUsd: input.quoteReserveUsd,
  });
  if (!twoSided.ok) {
    flags.push('SPOOFED_ONE_SIDED_LP');
    if (twoSided.reason) reasons.push(twoSided.reason);
  }

  const impCheck = checkImpostorTicker(input.baseSymbol, input.baseCoinType);
  if (impCheck.isImpostor) {
    flags.push('IMPOSTOR_TICKER');
    if (impCheck.reason) reasons.push(impCheck.reason);
  }

  if (typeof input.priceUsd === 'number' && isSpotPriceOutlier(input.priceUsd, input.consensusPriceUsd)) {
    flags.push('PRICE_OUTLIER_POOL');
    reasons.push('Spot price deviates >5x or <0.2x from cross-venue consensus.');
  }

  if (input.swapSamples && input.swapSamples.length > 0) {
    const wash = detectWashVolumeSuspect(input.swapSamples);
    if (wash.suspect) {
      flags.push('WASH_VOLUME_SUSPECT');
      if (wash.reason) reasons.push(wash.reason);
    }
  }

  if (isPhantomAprDustPool(input.liquidityUsd, input.totalAprPct)) {
    flags.push('PHANTOM_APR_DUST');
    reasons.push('Sub-$2.5K dust pool with >500% phantom APR excluded from default rankings.');
  }

  const lifecycleState = classifyPoolLifecycleState({
    dexId: input.dexId,
    poolTypeRepr: input.poolTypeRepr,
    isPaused: input.isPaused,
    unlocked: input.unlocked,
    liquidityUsd: input.liquidityUsd,
    quoteReserveUsd: input.quoteReserveUsd,
    liquidityRaw: input.liquidityRaw,
    volume24hUsd: input.volume24hUsd,
    txCount24h: input.txCount24h ?? null,
  });

  const hardBlocked =
    flags.includes('SPOOFED_ONE_SIDED_LP') ||
    flags.includes('WRAPPER_OR_ZOMBIE_POOL') ||
    flags.includes('IMPOSTOR_TICKER') ||
    flags.includes('PRICE_OUTLIER_POOL') ||
    flags.includes('WASH_VOLUME_SUSPECT') ||
    flags.includes('PHANTOM_APR_DUST') ||
    (!input.allowDeprecated && flags.includes('DEPRECATED_DEX_VENUE'));

  const effectiveDepthScore = hardBlocked
    ? 0
    : computeEffectiveDepthScore(input.liquidityUsd, input.volume24hUsd);

  return {
    eligible: !hardBlocked,
    flags,
    reasons,
    effectiveDepthScore,
    cleanVenueName,
    lifecycleState,
  };
}

/** Rule 2 helper: Decide whether a DEX pair may contribute to a token's aggregated TVL. */
export function isPoolEligibleForQuoteSideTvl(input: PoolCandidateInput): boolean {
  return evaluatePoolIntegrity(input).eligible;
}

/** Rule 7: Pick the single best executable pool per canonical coin. */
export function selectCanonicalPoolForCoin<T extends PoolCandidateInput>(
  candidates: readonly T[],
): { best: T; evaluation: PoolIntegrityEvaluation } | null {
  if (candidates.length === 0) return null;
  let bestEligible: { best: T; evaluation: PoolIntegrityEvaluation } | null = null;
  for (const cand of candidates) {
    const ev = evaluatePoolIntegrity(cand);
    if (!ev.eligible) continue;
    if (!bestEligible || ev.effectiveDepthScore > bestEligible.evaluation.effectiveDepthScore) {
      bestEligible = { best: cand, evaluation: ev };
    }
  }
  return bestEligible;
}
