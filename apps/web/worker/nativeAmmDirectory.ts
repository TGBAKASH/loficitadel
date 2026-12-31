/**
 * Native 5-DEX Keyless Sui Directory (`nativeAmmDirectory.ts`).
 *
 * Fetches live Sui Mainnet pools directly from 4 zero-key native AMM APIs:
 *   - Cetus v2 (`stats_pools`, top 80 by TVL)
 *   - Bluefin (`pools/info`, up to 100 pools)
 *   - Momentum v3 (`pools/v3`, ~89 pools)
 *   - Turbos (`pools?page=1..2&pageSize=40`, 80 pools)
 *
 * Filters EVERY pool through `poolIntegrityGuard.ts`:
 *   - Rejects paused/closed, zero-liquidity, wrapper (`steamm`/`btoken`), zombie-turnover,
 *     impostor-ticker, single-sided spoofed LP, and phantom-APR dust pools.
 *   - Ranks per-coin canonical pools by `effectiveDepthScore`.
 *   - Clean venue names (`Cetus`, `Bluefin`, `Momentum`, `Turbos` — never `Dex_steamm`).
 */

import {
  evaluatePoolIntegrity,
  formatCleanVenueName,
  normalizePoolCoinType64,
} from '../../../packages/sui-engine/src/live/poolIntegrityGuard.js';

export interface NativeAmmPoolRow {
  readonly poolAddress: string;
  readonly venue: 'cetus' | 'bluefin' | 'momentum' | 'turbos';
  readonly venueLabel: string;
  readonly baseCoinType: string;
  readonly baseCoinTypeNorm: string;
  readonly baseSymbol: string;
  readonly baseName: string;
  readonly baseIconUrl: string | null;
  readonly quoteCoinType: string;
  readonly quoteSymbol: string;
  readonly priceUsd: number;
  readonly change24hPct: number;
  readonly tvlUsd: number;
  readonly volume24hUsd: number;
  readonly feeTierPct: number | null;
  readonly aprPct: number | null;
  readonly effectiveDepthScore: number;
  readonly isVerifiedVenue: boolean;
  readonly riskLevel: 'low' | 'mid' | 'high';
  readonly poolUrl: string;
}

export interface NativeAmmDirectoryToken {
  readonly coinType: string;
  readonly normalizedCoinType: string;
  readonly symbol: string;
  readonly name: string;
  readonly iconUrl: string | null;
  readonly topPoolAddress: string;
  readonly topVenue: string;
  readonly quoteSymbol: string;
  readonly priceUsd: number;
  readonly change24hPct: number;
  readonly totalTvlUsd: number;
  readonly totalVolume24hUsd: number;
  readonly bestAprPct: number | null;
  readonly poolCount: number;
  readonly venues: readonly string[];
  readonly riskLevel: 'low' | 'mid' | 'high';
  readonly poolUrl: string;
}

export interface NativeAmmDirectoryResult {
  readonly tokens: NativeAmmDirectoryToken[];
  readonly pools: NativeAmmPoolRow[];
  readonly venuesOk: string[];
  readonly venuesFailed: string[];
  readonly filteredOutCount: number;
  readonly asOfIso: string;
}

const SUI_NORM = '0x0000000000000000000000000000000000000000000000000000000000000002::sui::sui';
const QUOTE_PRIORITY = new Set([
  '0xdba34672e30cb065b1f93e3ab55318768fd6fef66c15942c9f7cb846e2f900e7::usdc::usdc',
  '0x5d4b302506645c37ff133b98c4b50a5ae14841659738d6d733d59d0d217a93bf::coin::coin',
  '0x375f70cf2ae4c00bf37117d0c85a2c71545e6ee05c4a5c7d282cd66a4504b068::usdt::usdt',
  '0xc060006111016b8a020ad5b33834984a437aaa7d3c74c18e09a95d48aceab08c::coin::coin',
  '0x44f838219cf67b058f3b37907b655f226153c18e33dfcd0da559a844fea9b1c1::usdsui::usdsui',
  '0x2053d08c1e2bd02791056171aab0fd12bd7cd7efad2ab8f6b9c8902f14df2ff2::ausd::ausd',
  '0xce7ff77a83ea0cb6fd39bd8748e2ec89a3f41e8efdc3f4eb123e0ca37b184db2::buck::buck',
  '0x41d587e5336f1c86cad50d38a7136db99333bb9bda91cea4ba69115defeb1402::sui_usde::sui_usde',
  SUI_NORM,
]);

const STABLE_NORMS = new Set([
  '0xdba34672e30cb065b1f93e3ab55318768fd6fef66c15942c9f7cb846e2f900e7::usdc::usdc',
  '0x5d4b302506645c37ff133b98c4b50a5ae14841659738d6d733d59d0d217a93bf::coin::coin',
  '0x375f70cf2ae4c00bf37117d0c85a2c71545e6ee05c4a5c7d282cd66a4504b068::usdt::usdt',
  '0xc060006111016b8a020ad5b33834984a437aaa7d3c74c18e09a95d48aceab08c::coin::coin',
  '0x44f838219cf67b058f3b37907b655f226153c18e33dfcd0da559a844fea9b1c1::usdsui::usdsui',
  '0x2053d08c1e2bd02791056171aab0fd12bd7cd7efad2ab8f6b9c8902f14df2ff2::ausd::ausd',
  '0xce7ff77a83ea0cb6fd39bd8748e2ec89a3f41e8efdc3f4eb123e0ca37b184db2::buck::buck',
  '0x41d587e5336f1c86cad50d38a7136db99333bb9bda91cea4ba69115defeb1402::sui_usde::sui_usde',
]);

function safeHttps(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  try {
    const u = new URL(trimmed);
    return u.protocol === 'https:' ? u.toString() : null;
  } catch {
    return null;
  }
}

function posNum(raw: unknown): number {
  const n = Number(typeof raw === 'string' ? raw.replace(/%$/, '') : raw);
  return Number.isFinite(n) && n > 0 ? n : 0;
}

function numVal(raw: unknown): number {
  const n = Number(typeof raw === 'string' ? raw.replace(/%$/, '') : raw);
  return Number.isFinite(n) ? n : 0;
}

function pickBaseQuote(aNorm: string, bNorm: string): 'ab' | 'ba' {
  const aIsStable = STABLE_NORMS.has(aNorm);
  const bIsStable = STABLE_NORMS.has(bNorm);
  if (aIsStable && !bIsStable) return 'ba';
  if (bIsStable && !aIsStable) return 'ab';
  const aIsQuote = QUOTE_PRIORITY.has(aNorm);
  const bIsQuote = QUOTE_PRIORITY.has(bNorm);
  if (aIsQuote && !bIsQuote) return 'ba';
  if (bIsQuote && !aIsQuote) return 'ab';
  return 'ab';
}

function computePoolRisk(tvlUsd: number, vol24hUsd: number, isVerifiedVenue: boolean): 'low' | 'mid' | 'high' {
  if (tvlUsd >= 250_000 && vol24hUsd >= 25_000 && isVerifiedVenue) return 'low';
  if (tvlUsd >= 25_000 && vol24hUsd >= 1_000) return 'mid';
  return 'high';
}

export function normalizeRawNativePools(payloads: {
  cetus?: unknown;
  bluefin?: unknown;
  momentum?: unknown;
  turbos?: readonly unknown[];
}): { pools: NativeAmmPoolRow[]; filteredOutCount: number } {
  const pools: NativeAmmPoolRow[] = [];
  let filteredOutCount = 0;

  // Build quick spot USD map from verified pools (e.g., SUI/USDC, stables = $1)
  const priceByNorm = new Map<string, number>();
  for (const st of STABLE_NORMS) priceByNorm.set(st, 1);

  const mmList = Array.isArray((payloads.momentum as { data?: unknown[] } | undefined)?.data)
    ? ((payloads.momentum as { data?: unknown[] }).data as Array<Record<string, unknown>>)
    : [];
  for (const p of mmList) {
    const tx = (p.tokenX ?? {}) as Record<string, unknown>;
    const ty = (p.tokenY ?? {}) as Record<string, unknown>;
    const nx = normalizePoolCoinType64(String(tx.coinType ?? p.tokenXType ?? ''));
    const ny = normalizePoolCoinType64(String(ty.coinType ?? p.tokenYType ?? ''));
    const px = posNum(tx.price);
    const py = posNum(ty.price);
    if (nx && px > 0 && !STABLE_NORMS.has(nx)) priceByNorm.set(nx, px);
    if (ny && py > 0 && !STABLE_NORMS.has(ny)) priceByNorm.set(ny, py);
  }

  const pushCandidate = (cand: {
    poolAddress: string;
    venue: 'cetus' | 'bluefin' | 'momentum' | 'turbos';
    coinAType: string;
    coinASym: string;
    coinAName: string;
    coinAIcon: string | null;
    coinBType: string;
    coinBSym: string;
    coinBName: string;
    coinBIcon: string | null;
    tvlUsd: number;
    volume24hUsd: number;
    priceUsdBase: number;
    change24hPct: number;
    feeTierPct: number | null;
    aprPct: number | null;
    isPaused: boolean;
    liquidityRaw?: string | number | null;
    isVerifiedVenue: boolean;
    poolUrl: string;
    quoteReserveUsd?: number | null;
  }) => {
    const addr = cand.poolAddress.trim().toLowerCase();
    if (!/^0x[0-9a-f]{16,64}$/.test(addr)) return;
    const normA = normalizePoolCoinType64(cand.coinAType);
    const normB = normalizePoolCoinType64(cand.coinBType);
    if (!normA || !normB) return;

    const dir = pickBaseQuote(normA, normB);
    const baseType = dir === 'ab' ? cand.coinAType : cand.coinBType;
    const baseNorm = dir === 'ab' ? normA : normB;
    const baseSym = (dir === 'ab' ? cand.coinASym : cand.coinBSym).trim();
    const baseName = (dir === 'ab' ? cand.coinAName : cand.coinBName).trim() || baseSym;
    const baseIcon = dir === 'ab' ? cand.coinAIcon : cand.coinBIcon;
    const quoteType = dir === 'ab' ? cand.coinBType : cand.coinAType;
    const quoteSym = (dir === 'ab' ? cand.coinBSym : cand.coinASym).trim();

    if (cand.tvlUsd < 1_000 || !baseSym) {
      filteredOutCount += 1;
      return;
    }

    const ev = evaluatePoolIntegrity({
      poolAddress: addr,
      dexId: cand.venue,
      baseCoinType: baseType,
      quoteCoinType: quoteType,
      baseSymbol: baseSym,
      quoteSymbol: quoteSym,
      liquidityUsd: cand.tvlUsd,
      volume24hUsd: cand.volume24hUsd,
      quoteReserveUsd: cand.quoteReserveUsd,
      priceUsd: cand.priceUsdBase > 0 ? cand.priceUsdBase : undefined,
      consensusPriceUsd: priceByNorm.get(baseNorm),
      isPaused: cand.isPaused,
      liquidityRaw: cand.liquidityRaw,
      totalAprPct: cand.aprPct,
    });
    if (!ev.eligible) {
      filteredOutCount += 1;
      return;
    }

    const resolvedPrice =
      cand.priceUsdBase > 0
        ? cand.priceUsdBase
        : priceByNorm.get(baseNorm) ?? (STABLE_NORMS.has(baseNorm) ? 1 : 0);
    if (resolvedPrice > 0 && !priceByNorm.has(baseNorm)) priceByNorm.set(baseNorm, resolvedPrice);

    pools.push({
      poolAddress: addr,
      venue: cand.venue,
      venueLabel: formatCleanVenueName(cand.venue),
      baseCoinType: baseType,
      baseCoinTypeNorm: baseNorm,
      baseSymbol: baseSym,
      baseName,
      baseIconUrl: baseIcon,
      quoteCoinType: quoteType,
      quoteSymbol: quoteSym,
      priceUsd: resolvedPrice,
      change24hPct: cand.change24hPct,
      tvlUsd: cand.tvlUsd,
      volume24hUsd: cand.volume24hUsd,
      feeTierPct: cand.feeTierPct,
      aprPct: cand.aprPct,
      effectiveDepthScore: ev.effectiveDepthScore,
      isVerifiedVenue: cand.isVerifiedVenue,
      riskLevel: computePoolRisk(cand.tvlUsd, cand.volume24hUsd, cand.isVerifiedVenue),
      poolUrl: cand.poolUrl,
    });
  };

  // 1. Cetus v2 stats_pools
  const cetusList =
    ((payloads.cetus as { data?: { lp_list?: unknown[] } } | undefined)?.data?.lp_list as Array<Record<string, unknown>>) ?? [];
  for (const p of cetusList) {
    const ca = (p.coin_a ?? {}) as Record<string, unknown>;
    const cb = (p.coin_b ?? {}) as Record<string, unknown>;
    const obj = (p.object ?? {}) as Record<string, unknown>;
    const tvl = posNum(p.pure_tvl_in_usd ?? p.tvl_in_usd);
    const vol = posNum(p.vol_in_usd_24h);
    const aprDec = numVal(p.total_apr);
    const na = normalizePoolCoinType64(String(ca.address ?? p.coin_a_address ?? ''));
    const nb = normalizePoolCoinType64(String(cb.address ?? p.coin_b_address ?? ''));
    const pRatio = posNum(p.price);
    const qUsdA = priceByNorm.get(na) ?? 0;
    const qUsdB = priceByNorm.get(nb) ?? 0;
    const dir = pickBaseQuote(na, nb);
    const basePx = dir === 'ab' ? (qUsdB > 0 && pRatio > 0 ? pRatio * qUsdB : qUsdA) : qUsdA > 0 && pRatio > 0 ? qUsdA / pRatio : qUsdB;
    // Derive real quote-side reserve USD if quote balance + price are known
    const balA = posNum(ca.balance);
    const balB = posNum(cb.balance);
    const qReserveUsd =
      dir === 'ab' ? (qUsdB > 0 && balB > 0 ? balB * qUsdB : null) : qUsdA > 0 && balA > 0 ? balA * qUsdA : null;

    pushCandidate({
      poolAddress: String(p.address ?? ''),
      venue: 'cetus',
      coinAType: String(ca.address ?? p.coin_a_address ?? ''),
      coinASym: String(ca.symbol ?? ''),
      coinAName: String(ca.name ?? ''),
      coinAIcon: safeHttps(ca.logo_url),
      coinBType: String(cb.address ?? p.coin_b_address ?? ''),
      coinBSym: String(cb.symbol ?? ''),
      coinBName: String(cb.name ?? ''),
      coinBIcon: safeHttps(cb.logo_url),
      tvlUsd: tvl,
      volume24hUsd: vol,
      priceUsdBase: basePx,
      change24hPct: 0,
      feeTierPct: numVal(p.fee) || null,
      aprPct: aprDec > 0 ? Number((aprDec * 100).toFixed(2)) : null,
      isPaused: Boolean(p.is_closed || obj.is_pause),
      liquidityRaw: typeof obj.liquidity === 'string' || typeof obj.liquidity === 'number' ? obj.liquidity : null,
      isVerifiedVenue: Boolean(dir === 'ab' ? ca.is_trusted : cb.is_trusted),
      poolUrl: `https://app.cetus.zone/liquidity/deposit?poolAddress=${encodeURIComponent(String(p.address ?? ''))}`,
      quoteReserveUsd: qReserveUsd,
    });
  }

  // 2. Momentum v3 pools
  for (const p of mmList) {
    const tx = (p.tokenX ?? {}) as Record<string, unknown>;
    const ty = (p.tokenY ?? {}) as Record<string, unknown>;
    const nx = normalizePoolCoinType64(String(tx.coinType ?? p.tokenXType ?? ''));
    const ny = normalizePoolCoinType64(String(ty.coinType ?? p.tokenYType ?? ''));
    const dir = pickBaseQuote(nx, ny);
    const basePx = posNum(dir === 'ab' ? tx.price : ty.price);
    const aprVal = numVal(p.apy);
    pushCandidate({
      poolAddress: String(p.poolId ?? ''),
      venue: 'momentum',
      coinAType: String(tx.coinType ?? p.tokenXType ?? ''),
      coinASym: String(tx.ticker ?? ''),
      coinAName: String(tx.name ?? ''),
      coinAIcon: safeHttps(tx.iconUrl),
      coinBType: String(ty.coinType ?? p.tokenYType ?? ''),
      coinBSym: String(ty.ticker ?? ''),
      coinBName: String(ty.name ?? ''),
      coinBIcon: safeHttps(ty.iconUrl),
      tvlUsd: posNum(p.tvl),
      volume24hUsd: posNum(p.volume24h),
      priceUsdBase: basePx,
      change24hPct: numVal(p.changePercent24h ?? p.change24h),
      feeTierPct: numVal(p.lpFeesPercent) || null,
      aprPct: aprVal > 0 ? Number(aprVal.toFixed(2)) : null,
      isPaused: Boolean(p.isDeprecated),
      liquidityRaw: typeof p.liquidity === 'string' || typeof p.liquidity === 'number' ? p.liquidity : null,
      isVerifiedVenue: Boolean(dir === 'ab' ? tx.isVerified : ty.isVerified),
      poolUrl: `https://app.mmt.finance/liquidity/${encodeURIComponent(String(p.poolId ?? ''))}`,
    });
  }

  // 3. Bluefin pools
  const bfList = Array.isArray(payloads.bluefin) ? (payloads.bluefin as Array<Record<string, unknown>>) : [];
  for (const p of bfList) {
    const ta = ((p.tokenA as Record<string, unknown> | undefined)?.info ?? {}) as Record<string, unknown>;
    const tb = ((p.tokenB as Record<string, unknown> | undefined)?.info ?? {}) as Record<string, unknown>;
    const day = (p.day ?? {}) as Record<string, unknown>;
    const aprObj = (day.apr ?? {}) as Record<string, unknown>;
    const na = normalizePoolCoinType64(String(ta.address ?? ''));
    const nb = normalizePoolCoinType64(String(tb.address ?? ''));
    const dir = pickBaseQuote(na, nb);
    const basePx = priceByNorm.get(dir === 'ab' ? na : nb) ?? 0;
    const aprVal = numVal(aprObj.total);
    pushCandidate({
      poolAddress: String(p.address ?? ''),
      venue: 'bluefin',
      coinAType: String(ta.address ?? ''),
      coinASym: String(ta.symbol ?? ''),
      coinAName: String(ta.name ?? ''),
      coinAIcon: safeHttps(ta.logoURI),
      coinBType: String(tb.address ?? ''),
      coinBSym: String(tb.symbol ?? ''),
      coinBName: String(tb.name ?? ''),
      coinBIcon: safeHttps(tb.logoURI),
      tvlUsd: posNum(p.tvl),
      volume24hUsd: posNum(day.volume),
      priceUsdBase: basePx,
      change24hPct: 0,
      feeTierPct: numVal(p.feeRate) || null,
      aprPct: aprVal > 0 ? Number(aprVal.toFixed(2)) : null,
      isPaused: Boolean(p.is_paused),
      isVerifiedVenue: Boolean(dir === 'ab' ? ta.isVerified : tb.isVerified),
      poolUrl: `https://trade.bluefin.io/liquidity-pools?pool=${encodeURIComponent(String(p.address ?? ''))}`,
    });
  }

  // 4. Turbos pools
  for (const tbResp of payloads.turbos ?? []) {
    const tList =
      (tbResp as { result?: unknown[]; data?: unknown[] } | undefined)?.result ??
      (tbResp as { data?: unknown[] } | undefined)?.data ??
      [];
    if (!Array.isArray(tList)) continue;
    for (const rawItem of tList) {
      if (!rawItem || typeof rawItem !== 'object') continue;
      const p = rawItem as Record<string, unknown>;
      const typeA = String(p.coin_type_a ?? '');
      const typeB = String(p.coin_type_b ?? '');
      const na = normalizePoolCoinType64(typeA);
      const nb = normalizePoolCoinType64(typeB);
      const dir = pickBaseQuote(na, nb);
      const feePpm = numVal(p.fee);
      const aprVal = numVal(p.apr);
      pushCandidate({
        poolAddress: String(p.pool_id ?? ''),
        venue: 'turbos',
        coinAType: typeA,
        coinASym: String(p.coin_symbol_a ?? typeA.split('::').pop() ?? ''),
        coinAName: String(p.coin_name_a ?? p.coin_symbol_a ?? ''),
        coinAIcon: safeHttps(p.coin_logo_a),
        coinBType: typeB,
        coinBSym: String(p.coin_symbol_b ?? typeB.split('::').pop() ?? ''),
        coinBName: String(p.coin_name_b ?? p.coin_symbol_b ?? ''),
        coinBIcon: safeHttps(p.coin_logo_b),
        tvlUsd: posNum(p.liquidity_usd),
        volume24hUsd: posNum(p.volume_24h_usd),
        priceUsdBase: priceByNorm.get(dir === 'ab' ? na : nb) ?? 0,
        change24hPct: 0,
        feeTierPct: feePpm > 0 ? Number((feePpm / 10_000).toFixed(4)) : null,
        aprPct: aprVal > 0 ? Number(aprVal.toFixed(2)) : null,
        isPaused: p.unlocked === false,
        liquidityRaw: typeof p.liquidity === 'string' || typeof p.liquidity === 'number' ? p.liquidity : null,
        isVerifiedVenue: false,
        poolUrl: `https://app.turbos.finance/#/pools/${encodeURIComponent(String(p.pool_id ?? ''))}`,
      });
    }
  }

  return { pools: pools.sort((a, b) => b.effectiveDepthScore - a.effectiveDepthScore), filteredOutCount };
}

export async function fetchNativeAmmDirectory(
  fetchFn: (url: string, init?: RequestInit) => Promise<Response> = fetch,
  timeoutMs = 7_500,
): Promise<NativeAmmDirectoryResult> {
  const asOfIso = new Date().toISOString();
  const [cetusRes, bluefinRes, momentumRes, turbos1Res, turbos2Res] = await Promise.allSettled([
    fetchFn(
      'https://api-sui.cetus.zone/v2/sui/stats_pools?is_vaults=false&display_all_pools=false&has_mining=false&order_by=-tvl&limit=80&offset=0',
      { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(timeoutMs), redirect: 'manual' },
    ),
    fetchFn('https://swap.api.sui-prod.bluefin.io/api/v1/pools/info', {
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(timeoutMs),
      redirect: 'manual',
    }),
    fetchFn('https://api.mmt.finance/pools/v3', {
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(timeoutMs),
      redirect: 'manual',
    }),
    fetchFn('https://api.turbos.finance/pools?page=1&pageSize=40&orderBy=tvl', {
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(timeoutMs),
      redirect: 'manual',
    }),
    fetchFn('https://api.turbos.finance/pools?page=2&pageSize=40&orderBy=tvl', {
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(timeoutMs),
      redirect: 'manual',
    }),
  ]);

  const venuesOk: string[] = [];
  const venuesFailed: string[] = [];
  const readIfOk = async (s: PromiseSettledResult<Response>, label: string): Promise<unknown | undefined> => {
    if (s.status === 'fulfilled' && s.value.ok) {
      try {
        const json = await s.value.json();
        venuesOk.push(label);
        return json;
      } catch {
        venuesFailed.push(label);
        return undefined;
      }
    }
    venuesFailed.push(label);
    return undefined;
  };

  const [cetus, bluefin, momentum, t1, t2] = await Promise.all([
    readIfOk(cetusRes, 'cetus'),
    readIfOk(bluefinRes, 'bluefin'),
    readIfOk(momentumRes, 'momentum'),
    readIfOk(turbos1Res, 'turbos_p1'),
    readIfOk(turbos2Res, 'turbos_p2'),
  ]);

  const { pools, filteredOutCount } = normalizeRawNativePools({
    cetus,
    bluefin,
    momentum,
    turbos: [t1, t2].filter((x) => x !== undefined),
  });

  // Aggregate unique canonical coins ranked by effective depth & volume
  const byCoin = new Map<
    string,
    {
      best: NativeAmmPoolRow;
      totalTvl: number;
      totalVol: number;
      bestApr: number | null;
      iconUrl: string | null;
      venues: Set<string>;
      count: number;
    }
  >();

  for (const p of pools) {
    const existing = byCoin.get(p.baseCoinTypeNorm);
    if (!existing) {
      byCoin.set(p.baseCoinTypeNorm, {
        best: p,
        totalTvl: p.tvlUsd,
        totalVol: p.volume24hUsd,
        bestApr: p.aprPct,
        iconUrl: p.baseIconUrl,
        venues: new Set([p.venueLabel]),
        count: 1,
      });
    } else {
      existing.totalTvl += p.tvlUsd;
      existing.totalVol += p.volume24hUsd;
      if (p.aprPct !== null && (existing.bestApr === null || p.aprPct > existing.bestApr)) {
        existing.bestApr = p.aprPct;
      }
      if (!existing.iconUrl && p.baseIconUrl) existing.iconUrl = p.baseIconUrl;
      existing.venues.add(p.venueLabel);
      existing.count += 1;
      if (p.effectiveDepthScore > existing.best.effectiveDepthScore) {
        existing.best = p;
      }
    }
  }

  const tokens: NativeAmmDirectoryToken[] = Array.from(byCoin.values())
    .map((e) => ({
      coinType: e.best.baseCoinType,
      normalizedCoinType: e.best.baseCoinTypeNorm,
      symbol: e.best.baseSymbol,
      name: e.best.baseName,
      iconUrl: e.iconUrl,
      topPoolAddress: e.best.poolAddress,
      topVenue: e.best.venueLabel,
      quoteSymbol: e.best.quoteSymbol,
      priceUsd: e.best.priceUsd,
      change24hPct: e.best.change24hPct,
      totalTvlUsd: Number(e.totalTvl.toFixed(2)),
      totalVolume24hUsd: Number(e.totalVol.toFixed(2)),
      bestAprPct: e.bestApr,
      poolCount: e.count,
      venues: Array.from(e.venues),
      riskLevel: e.best.riskLevel,
      poolUrl: e.best.poolUrl,
    }))
    .sort((a, b) => b.totalVolume24hUsd - a.totalVolume24hUsd || b.totalTvlUsd - a.totalTvlUsd);

  return {
    tokens,
    pools: pools.slice(0, 200),
    venuesOk,
    venuesFailed,
    filteredOutCount,
    asOfIso,
  };
}

export function buildScreenerFromNativeDirectory(
  dir: NativeAmmDirectoryResult,
  feed: 'trending_pools' | 'new_pools' | 'top_volume',
): { data: unknown[]; included: unknown[]; source: 'native_5dex_directory'; asOfIso: string } | null {
  if (dir.tokens.length === 0) return null;
  let rows = [...dir.tokens];
  if (feed === 'trending_pools') {
    rows = rows.sort(
      (a, b) =>
        Math.abs(b.change24hPct || 1) * Math.log10(Math.max(10, b.totalVolume24hUsd)) -
        Math.abs(a.change24hPct || 1) * Math.log10(Math.max(10, a.totalVolume24hUsd)),
    );
  } else {
    rows = rows.sort((a, b) => b.totalVolume24hUsd - a.totalVolume24hUsd);
  }
  rows = rows.slice(0, 24);
  const data: unknown[] = [];
  const included: unknown[] = [];
  const seenInc = new Set<string>();
  for (const r of rows) {
    const baseId = `sui-network_${r.coinType}`;
    const dexId = `dex_${r.topVenue.toLowerCase().replace(/\s+/g, '_')}`;
    if (!seenInc.has(baseId)) {
      seenInc.add(baseId);
      included.push({
        id: baseId,
        type: 'token',
        attributes: {
          address: r.coinType,
          name: r.name,
          symbol: r.symbol,
          image_url: r.iconUrl,
        },
      });
    }
    if (!seenInc.has(dexId)) {
      seenInc.add(dexId);
      included.push({ id: dexId, type: 'dex', attributes: { name: r.topVenue } });
    }
    data.push({
      id: `sui-network_${r.topPoolAddress}`,
      type: 'pool',
      attributes: {
        address: r.topPoolAddress,
        name: `${r.symbol} / ${r.quoteSymbol}`,
        base_token_price_usd: String(r.priceUsd),
        reserve_in_usd: String(r.totalTvlUsd),
        volume_usd: { h24: String(r.totalVolume24hUsd) },
        price_change_percentage: { h1: '0', h24: String(r.change24hPct) },
        pool_created_at: null,
        transactions: { h24: { buys: 0, sells: 0 } },
      },
      relationships: {
        base_token: { data: { id: baseId, type: 'token' } },
        dex: { data: { id: dexId, type: 'dex' } },
      },
    });
  }
  return { data, included, source: 'native_5dex_directory', asOfIso: dir.asOfIso };
}
