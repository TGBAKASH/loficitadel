import { padSuiHex64, safeHttpsUrl } from './protocolRegistry.js';

/**
 * Live Zero-Key DexScreener Sui Market Data Client (`dexScreenerClient.ts`).
 *
 * Provides REAL Mainnet USD liquidity, 24h/1h volume, price, buy/sell txn counts,
 * token iconUrl, FDV, top pool address, and DEX pool links for ANY Sui coin or memecoin.
 *
 * Security & spoofing guardrails:
 *   - Token lookups match exact zero-padded 32-byte lowercase `baseToken.address`.
 *   - Filters out pairs with null/zero `liquidity.usd` and sorts descending by liquidity.
 *   - In-memory 20s TTL cache avoids browser rate-limits.
 *   - Full `AbortSignal` forwarding prevents stale responses overwriting fresh searches.
 */

export const DEXSCREENER_API_BASE = 'https://api.dexscreener.com/latest/dex';

export interface DexScreenerPoolInfo {
  readonly chainId: string;
  readonly dexId: string;
  readonly pairAddress: string;
  readonly url: string;
  readonly baseSymbol: string;
  readonly baseName: string;
  readonly baseAddress: string;
  readonly quoteAddress?: string;
  readonly quoteSymbol: string;
  readonly iconUrl?: string;
  readonly priceUsd: number;
  readonly priceChange1h: number;
  readonly priceChange24h: number;
  readonly liquidityUsd: number;
  readonly volume24hUsd: number;
  readonly buys1h: number;
  readonly sells1h: number;
  readonly buys24h: number;
  readonly sells24h: number;
  readonly fdvUsd: number;
  readonly marketCapUsd: number;
  readonly pairCreatedAtMs: number | null;
}

export interface DexScreenerTokenSummary {
  readonly found: boolean;
  readonly coinType: string;
  readonly symbol: string;
  readonly name: string;
  readonly iconUrl?: string;
  readonly topPoolAddress?: string;
  readonly priceUsd: number;
  readonly priceChange1h: number;
  readonly priceChange24h: number;
  readonly totalLiquidityUsd: number;
  readonly totalVolume24hUsd: number;
  readonly buys1h: number;
  readonly sells1h: number;
  readonly buys24h: number;
  readonly sells24h: number;
  readonly fdvUsd: number;
  readonly topDex: string;
  readonly topPairUrl: string;
  readonly pools: DexScreenerPoolInfo[];
  readonly queriedAtMs: number;
  readonly stale?: boolean;
  readonly asOfIso?: string;
  readonly rateLimited?: boolean;
  readonly excludedPoolsCount?: number;
  readonly poolIntegrityFlags?: readonly string[];
}

export interface DexScreenerPoolVenue {
  readonly dexId: string;
  readonly pairAddress: string;
  readonly quoteSymbol: string;
  readonly liquidityUsd: number;
  readonly volume24hUsd: number;
  readonly priceUsd: number;
  readonly url: string;
}

export interface DeduplicatedDexTokenMatch {
  readonly coinType: string;
  readonly normalizedCoinType: string;
  readonly symbol: string;
  readonly name: string;
  readonly iconUrl?: string;
  readonly topPoolAddress?: string;
  readonly priceUsd: number;
  readonly priceChange1h: number;
  readonly priceChange24h: number;
  readonly totalLiquidityUsd: number;
  readonly totalVolume24hUsd: number;
  readonly buys24h: number;
  readonly sells24h: number;
  readonly poolCount: number;
  readonly venues: DexScreenerPoolVenue[];
}

export interface RawDexScreenerPair {
  chainId?: string;
  dexId?: string;
  pairAddress?: string;
  url?: string;
  baseToken?: { address?: string; name?: string; symbol?: string };
  quoteToken?: { address?: string; name?: string; symbol?: string };
  info?: {
    imageUrl?: string;
    websites?: Array<{ url?: string }>;
    socials?: Array<{ type?: string; url?: string }>;
  };
  txns?: {
    m5?: { buys?: number; sells?: number };
    h1?: { buys?: number; sells?: number };
    h6?: { buys?: number; sells?: number };
    h24?: { buys?: number; sells?: number };
  };
  priceUsd?: string | number;
  priceChange?: { m5?: number; h1?: number; h6?: number; h24?: number };
  liquidity?: { usd?: number };
  volume?: { m5?: number; h1?: number; h6?: number; h24?: number };
  fdv?: number;
  marketCap?: number;
  pairCreatedAt?: number;
}

function normalizeSuiCoinType(raw: string): string {
  const parts = raw.trim().split('::');
  if (parts.length !== 3) return raw.trim().toLowerCase();
  return `${padSuiHex64(parts[0]!)}::${parts[1]!.toLowerCase()}::${parts[2]!.toLowerCase()}`;
}

function toPoolInfo(p: RawDexScreenerPair): DexScreenerPoolInfo | null {
  if (p.chainId !== 'sui') return null;
  const liq = Number(p.liquidity?.usd ?? 0);
  if (!Number.isFinite(liq) || liq <= 0) return null;
  const addr = p.baseToken?.address ?? '';
  if (!addr) return null;
  const rawImg = safeHttpsUrl(p.info?.imageUrl ? String(p.info.imageUrl) : '');
  return {
    chainId: 'sui',
    dexId: String(p.dexId ?? 'dex'),
    pairAddress: String(p.pairAddress ?? ''),
    url: safeHttpsUrl(p.url ? String(p.url) : ''),
    baseSymbol: String(p.baseToken?.symbol ?? 'COIN'),
    baseName: String(p.baseToken?.name ?? p.baseToken?.symbol ?? 'Coin'),
    baseAddress: addr,
    ...(p.quoteToken?.address ? { quoteAddress: p.quoteToken.address } : {}),
    quoteSymbol: String(p.quoteToken?.symbol ?? 'SUI'),
    iconUrl: rawImg || undefined,
    priceUsd: Number(p.priceUsd ?? 0) || 0,
    priceChange1h: Number(p.priceChange?.h1 ?? 0) || 0,
    priceChange24h: Number(p.priceChange?.h24 ?? 0) || 0,
    liquidityUsd: liq,
    volume24hUsd: Number(p.volume?.h24 ?? 0) || 0,
    buys1h: Number(p.txns?.h1?.buys ?? 0) || 0,
    sells1h: Number(p.txns?.h1?.sells ?? 0) || 0,
    buys24h: Number(p.txns?.h24?.buys ?? 0) || 0,
    sells24h: Number(p.txns?.h24?.sells ?? 0) || 0,
    fdvUsd: Number(p.fdv ?? 0) || 0,
    marketCapUsd: Number(p.marketCap ?? p.fdv ?? 0) || 0,
    pairCreatedAtMs: typeof p.pairCreatedAt === 'number' ? p.pairCreatedAt : null,
  };
}

function summarizePools(rawPools: DexScreenerPoolInfo[]): DexScreenerTokenSummary {
  // Enforce Pool Integrity Guard (Rules 1-5, 7, 10) across ALL DexScreener single/batch callers!
  // Compute clean sibling median price anchor for Rule 5 outlier filtering first.
  const anchorPrices = rawPools
    .filter((p) => p.priceUsd > 0 && p.liquidityUsd >= 5_000 && p.volume24hUsd >= 250)
    .map((p) => p.priceUsd)
    .sort((a, b) => a - b);
  const consensusPriceUsd = anchorPrices.length > 0 ? anchorPrices[Math.floor(anchorPrices.length / 2)]! : null;

  const evaluated = rawPools.map((p) => ({
    pool: p,
    eval: evaluatePoolIntegrity({
      poolAddress: p.pairAddress,
      dexId: p.dexId,
      baseCoinType: p.baseAddress,
      quoteCoinType: p.quoteAddress,
      baseSymbol: p.baseSymbol,
      quoteSymbol: p.quoteSymbol,
      liquidityUsd: p.liquidityUsd,
      volume24hUsd: p.volume24hUsd,
      priceUsd: p.priceUsd > 0 ? p.priceUsd : null,
      consensusPriceUsd,
      txCount24h: p.buys24h + p.sells24h,
    }),
  }));

  const eligible = evaluated
    .filter((e) => e.eval.eligible)
    .sort((a, b) => b.eval.effectiveDepthScore - a.eval.effectiveDepthScore);

  const hasCleanSibling = eligible.length > 0;
  // Preserve sole-pool quiet/wrapper/deprecated tokens ONLY as WARN_ONLY (never spoofed/impostor/outlier!)
  const demotedSole =
    !hasCleanSibling
      ? evaluated
          .filter(
            (e) =>
              !e.eval.flags.includes('SPOOFED_ONE_SIDED_LP') &&
              !e.eval.flags.includes('IMPOSTOR_TICKER') &&
              !e.eval.flags.includes('PRICE_OUTLIER_POOL'),
          )
          .sort((a, b) => b.pool.liquidityUsd - a.pool.liquidityUsd)
      : [];

  const chosen = hasCleanSibling ? eligible : demotedSole;
  const pools = chosen.map((e) => e.pool);
  const excludedCount = evaluated.length - pools.length;
  const integrityFlags = Array.from(new Set(evaluated.flatMap((e) => e.eval.flags)));

  if (pools.length === 0) {
    const rawTop = [...rawPools].sort((a, b) => b.liquidityUsd - a.liquidityUsd)[0]!;
    return {
      found: true,
      coinType: rawTop.baseAddress,
      symbol: rawTop.baseSymbol,
      name: rawTop.baseName,
      iconUrl: rawPools.find((p) => p.iconUrl)?.iconUrl,
      topPoolAddress: rawTop.pairAddress || undefined,
      priceUsd: 0,
      priceChange1h: 0,
      priceChange24h: 0,
      totalLiquidityUsd: 0,
      totalVolume24hUsd: 0,
      buys1h: 0,
      sells1h: 0,
      buys24h: 0,
      sells24h: 0,
      fdvUsd: 0,
      topDex: rawTop.dexId,
      topPairUrl: rawTop.url,
      pools: [],
      queriedAtMs: Date.now(),
      excludedPoolsCount: excludedCount,
      poolIntegrityFlags: integrityFlags,
    };
  }

  const top = pools[0]!;
  const iconUrl = pools.find((p) => p.iconUrl)?.iconUrl;
  return {
    found: true,
    coinType: top.baseAddress,
    symbol: top.baseSymbol,
    name: top.baseName,
    iconUrl,
    topPoolAddress: top.pairAddress || undefined,
    priceUsd: top.priceUsd,
    priceChange1h: top.priceChange1h,
    priceChange24h: top.priceChange24h,
    totalLiquidityUsd: pools.reduce((acc, p) => acc + p.liquidityUsd, 0),
    totalVolume24hUsd: pools.reduce((acc, p) => acc + p.volume24hUsd, 0),
    buys1h: pools.reduce((acc, p) => acc + p.buys1h, 0),
    sells1h: pools.reduce((acc, p) => acc + p.sells1h, 0),
    buys24h: pools.reduce((acc, p) => acc + p.buys24h, 0),
    sells24h: pools.reduce((acc, p) => acc + p.sells24h, 0),
    fdvUsd: top.fdvUsd,
    topDex: top.dexId,
    topPairUrl: top.url,
    pools: pools.slice(0, 8),
    queriedAtMs: Date.now(),
    excludedPoolsCount: excludedCount,
    poolIntegrityFlags: integrityFlags,
  };
}

const tokenCache = new Map<string, { at: number; data: DexScreenerTokenSummary }>();
const searchCache = new Map<string, { at: number; data: DexScreenerPoolInfo[] }>();
const uniqueSearchCache = new Map<string, { at: number; data: DeduplicatedDexTokenMatch[] }>();
const CACHE_TTL_MS = 20_000;
const STALE_MAX_AGE_MS = 3_600_000;
const DS_COOLDOWN_DEFAULT_MS = 30_000;
const DS_5XX_THRESHOLD = 3;
const DS_5XX_WINDOW_MS = 60_000;
let dexCooldownUntilMs = 0;
let dexConsecutiveErrors = 0;
let dexLastErrorAtMs = 0;

function parseDexRetryAfterMs(res: Response | null): number {
  const raw = res?.headers.get('Retry-After')?.trim();
  const n = raw ? Number(raw) : Number.NaN;
  if (Number.isFinite(n) && n > 0) return Math.min(120_000, Math.max(10_000, Math.ceil(n) * 1000));
  return DS_COOLDOWN_DEFAULT_MS;
}

function recordDexFailure(status: number, res: Response | null): void {
  const now = Date.now();
  if (status === 429) {
    dexCooldownUntilMs = now + parseDexRetryAfterMs(res);
    return;
  }
  dexConsecutiveErrors = now - dexLastErrorAtMs <= DS_5XX_WINDOW_MS ? dexConsecutiveErrors + 1 : 1;
  dexLastErrorAtMs = now;
  if (dexConsecutiveErrors >= DS_5XX_THRESHOLD) {
    dexCooldownUntilMs = now + DS_COOLDOWN_DEFAULT_MS;
  }
}

function recordDexSuccess(): void {
  dexConsecutiveErrors = 0;
}

export function getDexScreenerRateLimitStatus(): {
  isRateLimited: boolean;
  cooldownUntilMs: number;
  cachedTokens: number;
} {
  return {
    isRateLimited: Date.now() < dexCooldownUntilMs,
    cooldownUntilMs: dexCooldownUntilMs,
    cachedTokens: tokenCache.size,
  };
}

async function fetchDexJsonWithEdgeBackup(
  directUrl: string,
  edgeQuery: string | null,
  signal: AbortSignal,
): Promise<{ json: { pairs?: RawDexScreenerPair[] | null }; stale: boolean; asOfIso: string } | null> {
  if (Date.now() >= dexCooldownUntilMs) {
    const res = await fetch(directUrl, { signal }).catch(() => null);
    if (res && res.ok) {
      recordDexSuccess();
      const json = (await res.json()) as { pairs?: RawDexScreenerPair[] | null };
      return { json, stale: false, asOfIso: new Date().toISOString() };
    }
    if (res && (res.status === 429 || res.status >= 500)) {
      recordDexFailure(res.status, res);
    } else if (!res) {
      recordDexFailure(0, null);
    }
  }
  // Backup: Cloudflare Worker edge cache (`/api/edge/dex-cache`) when direct DexScreener throttles or fails
  if (edgeQuery && typeof window !== 'undefined') {
    const edgeRes = await fetch(`/api/edge/dex-cache?q=${encodeURIComponent(edgeQuery)}`, {
      headers: { Accept: 'application/json' },
      signal,
    }).catch(() => null);
    if (edgeRes && edgeRes.ok) {
      const json = (await edgeRes.json()) as { pairs?: RawDexScreenerPair[] | null };
      return {
        json,
        stale: edgeRes.headers.get('X-Glacier-Stale') === '1',
        asOfIso: edgeRes.headers.get('X-Glacier-As-Of') ?? new Date().toISOString(),
      };
    }
  }
  return null;
}

/**
 * Pure deduplication & multi-pool aggregation engine for DexScreener Sui pairs.
 * - Matches EITHER `baseToken` OR `quoteToken` against `query` (fixes `SUI/BLUB` returning `SUI`!).
 * - Deduplicates strictly by normalized 64-char hex `coinType`.
 * - Aggregates total liquidity, 24h volume, buys/sells, pool count, and sorted venues[] per unique coin.
 */
import {
  evaluatePoolIntegrity,
  isPoolEligibleForQuoteSideTvl,
} from './poolIntegrityGuard.js';

export function deduplicateDexScreenerPairs(
  rawPairs: readonly RawDexScreenerPair[],
  query: string,
): DeduplicatedDexTokenMatch[] {
  const qLower = query.trim().toLowerCase();
  const isFullCoinType = /^0x[0-9a-f]+::/i.test(qLower);
  const qNorm = isFullCoinType ? normalizeSuiCoinType(query) : '';
  const seenPairPerToken = new Set<string>();
  const map = new Map<
    string,
    {
      coinType: string;
      normalizedCoinType: string;
      symbol: string;
      name: string;
      iconUrl?: string;
      topPoolAddress?: string;
      priceUsd: number;
      priceChange1h: number;
      priceChange24h: number;
      topLiq: number;
      totalLiquidityUsd: number;
      totalVolume24hUsd: number;
      buys24h: number;
      sells24h: number;
      venues: DexScreenerPoolVenue[];
    }
  >();

  for (const rp of rawPairs) {
    if (rp.chainId !== 'sui') continue;
    const liq = Number(rp.liquidity?.usd ?? 0);
    if (!Number.isFinite(liq) || liq <= 0) continue;
    const dexId = String(rp.dexId ?? 'dex');
    const pairAddress = String(rp.pairAddress ?? '');
    const url = safeHttpsUrl(rp.url ? String(rp.url) : '');
    const vol = Number(rp.volume?.h24 ?? 0) || 0;
    const buys24h = Number(rp.txns?.h24?.buys ?? 0) || 0;
    const sells24h = Number(rp.txns?.h24?.sells ?? 0) || 0;
    const priceUsd = Number(rp.priceUsd ?? 0) || 0;
    const priceNative = Number((rp as { priceNative?: string | number }).priceNative ?? 0) || 0;
    const change1h = Number(rp.priceChange?.h1 ?? 0) || 0;
    const change24h = Number(rp.priceChange?.h24 ?? 0) || 0;

    // Rule 2: Evaluate pool integrity for quote-side TVL aggregation while keeping copycat
    // tickers separated & visible when explicitly searching by ticker/CA (never hide copycats silently!).
    const poolEval = evaluatePoolIntegrity({
      poolAddress: pairAddress,
      dexId,
      baseCoinType: rp.baseToken?.address ?? null,
      quoteCoinType: rp.quoteToken?.address ?? null,
      baseSymbol: rp.baseToken?.symbol ?? null,
      quoteSymbol: rp.quoteToken?.symbol ?? null,
      liquidityUsd: liq,
      volume24hUsd: vol,
    });
    const isWrapperOrZombie = poolEval.flags.includes('WRAPPER_OR_ZOMBIE_POOL') || poolEval.flags.includes('SPOOFED_ONE_SIDED_LP');
    const poolEligible = isPoolEligibleForQuoteSideTvl({
      poolAddress: pairAddress,
      dexId,
      baseCoinType: rp.baseToken?.address ?? null,
      quoteCoinType: rp.quoteToken?.address ?? null,
      baseSymbol: rp.baseToken?.symbol ?? null,
      quoteSymbol: rp.quoteToken?.symbol ?? null,
      liquidityUsd: liq,
      volume24hUsd: vol,
    });
    if (isWrapperOrZombie && !isFullCoinType) continue;

    const candidates: Array<{
      side: 'base' | 'quote';
      address: string;
      symbol: string;
      name: string;
      otherSymbol: string;
    }> = [];

    if (rp.baseToken?.address?.includes('::')) {
      candidates.push({
        side: 'base',
        address: rp.baseToken.address,
        symbol: String(rp.baseToken.symbol ?? 'COIN'),
        name: String(rp.baseToken.name ?? rp.baseToken.symbol ?? 'Coin'),
        otherSymbol: String(rp.quoteToken?.symbol ?? 'SUI'),
      });
    }
    if (rp.quoteToken?.address?.includes('::')) {
      candidates.push({
        side: 'quote',
        address: rp.quoteToken.address,
        symbol: String(rp.quoteToken.symbol ?? 'COIN'),
        name: String(rp.quoteToken.name ?? rp.quoteToken.symbol ?? 'Coin'),
        otherSymbol: String(rp.baseToken?.symbol ?? 'SUI'),
      });
    }

    for (const c of candidates) {
      const norm = normalizeSuiCoinType(c.address);
      const matches = !qLower
        ? c.side === 'base'
        : isFullCoinType
          ? norm === qNorm || c.address.toLowerCase() === qLower
          : c.symbol.toLowerCase().includes(qLower) ||
            c.name.toLowerCase().includes(qLower) ||
            norm.includes(qLower);
      if (!matches) continue;

      const pairDedupeKey = `${norm}::${dexId}:${pairAddress}`;
      if (seenPairPerToken.has(pairDedupeKey)) continue;
      seenPairPerToken.add(pairDedupeKey);

      const iconUrl = c.side === 'base' && rp.info?.imageUrl ? safeHttpsUrl(String(rp.info.imageUrl)) || undefined : undefined;
      // Derive real quote-side USD price (`basePriceUsd / priceNative`) instead of blindly setting `0`!
      const derivedQuotePriceUsd =
        c.side === 'quote' && priceUsd > 0 && priceNative > 0 && Number.isFinite(priceUsd / priceNative)
          ? priceUsd / priceNative
          : 0;
      const sidePriceUsd = c.side === 'base' ? priceUsd : derivedQuotePriceUsd;
      const venue: DexScreenerPoolVenue = {
        dexId,
        pairAddress,
        quoteSymbol: c.otherSymbol,
        liquidityUsd: liq,
        volume24hUsd: vol,
        priceUsd: sidePriceUsd,
        url,
      };
      // Rule 2: Never let an unverified base token's pool inflate a quote-side token's aggregated TVL!
      const allowTvlAggregate = c.side === 'base' || poolEligible;

      const existing = map.get(norm);
      if (!existing) {
        map.set(norm, {
          coinType: c.address,
          normalizedCoinType: norm,
          symbol: c.symbol,
          name: c.name,
          iconUrl,
          topPoolAddress: pairAddress || undefined,
          priceUsd: sidePriceUsd,
          priceChange1h: c.side === 'base' ? change1h : 0,
          priceChange24h: c.side === 'base' ? change24h : 0,
          topLiq: allowTvlAggregate ? liq : 0,
          totalLiquidityUsd: allowTvlAggregate ? liq : 0,
          totalVolume24hUsd: allowTvlAggregate ? vol : 0,
          buys24h,
          sells24h,
          venues: [venue],
        });
      } else {
        if (allowTvlAggregate) {
          existing.totalLiquidityUsd += liq;
          existing.totalVolume24hUsd += vol;
        }
        existing.buys24h += buys24h;
        existing.sells24h += sells24h;
        existing.venues.push(venue);
        if (iconUrl && !existing.iconUrl) existing.iconUrl = iconUrl;
        if (sidePriceUsd > 0 && existing.priceUsd === 0) existing.priceUsd = sidePriceUsd;
        if (c.side === 'base' && (liq > existing.topLiq || existing.priceUsd === 0)) {
          existing.topLiq = liq;
          existing.topPoolAddress = pairAddress || existing.topPoolAddress;
          existing.priceUsd = priceUsd;
          existing.priceChange1h = change1h;
          existing.priceChange24h = change24h;
          existing.symbol = c.symbol;
          existing.name = c.name;
        }
      }
    }
  }

  return Array.from(map.values())
    .map((entry) => {
      const sortedVenues = [...entry.venues].sort((a, b) => b.liquidityUsd - a.liquidityUsd);
      return {
        coinType: entry.coinType,
        normalizedCoinType: entry.normalizedCoinType,
        symbol: entry.symbol,
        name: entry.name,
        iconUrl: entry.iconUrl,
        topPoolAddress: sortedVenues[0]?.pairAddress || entry.topPoolAddress,
        priceUsd: entry.priceUsd,
        priceChange1h: entry.priceChange1h,
        priceChange24h: entry.priceChange24h,
        totalLiquidityUsd: entry.totalLiquidityUsd,
        totalVolume24hUsd: entry.totalVolume24hUsd,
        buys24h: entry.buys24h,
        sells24h: entry.sells24h,
        poolCount: sortedVenues.length,
        venues: sortedVenues,
      };
    })
    .sort((a, b) => b.totalLiquidityUsd - a.totalLiquidityUsd);
}

export async function searchUniqueSuiTokensLive(
  query: string,
  options?: { signal?: AbortSignal; timeoutMs?: number },
): Promise<DeduplicatedDexTokenMatch[]> {
  const clean = query.trim();
  if (clean.length < 2) return [];
  const key = clean.toLowerCase();
  const cached = uniqueSearchCache.get(key);
  if (cached && Date.now() - cached.at < CACHE_TTL_MS) return cached.data;

  const { signal, cleanup } = mergeAbortSignals(options?.signal, options?.timeoutMs ?? 6500);
  try {
    const payload = await fetchDexJsonWithEdgeBackup(
      `${DEXSCREENER_API_BASE}/search?q=${encodeURIComponent(clean)}`,
      clean,
      signal,
    );
    if (!payload) {
      if (cached && Date.now() - cached.at < STALE_MAX_AGE_MS) return cached.data;
      throw new Error('DexScreener search unavailable or rate-limited');
    }
    const rawPairs = Array.isArray(payload.json.pairs) ? payload.json.pairs : [];
    const deduped = deduplicateDexScreenerPairs(rawPairs, clean).slice(0, 14);
    uniqueSearchCache.set(key, { at: Date.now(), data: deduped });
    return deduped;
  } finally {
    cleanup();
  }
}

function mergeAbortSignals(userSignal: AbortSignal | undefined, timeoutMs: number): {
  signal: AbortSignal;
  cleanup: () => void;
} {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(new Error(`DexScreener timed out after ${timeoutMs}ms`)), timeoutMs);
  const onAbort = () => controller.abort(userSignal?.reason ?? new Error('Aborted'));
  if (userSignal) {
    if (userSignal.aborted) controller.abort(userSignal.reason ?? new Error('Aborted'));
    else userSignal.addEventListener('abort', onAbort, { once: true });
  }
  return {
    signal: controller.signal,
    cleanup: () => {
      clearTimeout(timer);
      userSignal?.removeEventListener('abort', onAbort);
    },
  };
}

export async function fetchDexScreenerTokenLive(
  coinType: string,
  options?: { signal?: AbortSignal; timeoutMs?: number },
): Promise<DexScreenerTokenSummary> {
  const norm = normalizeSuiCoinType(coinType);
  const cached = tokenCache.get(norm);
  if (cached && Date.now() - cached.at < CACHE_TTL_MS) return cached.data;

  const { signal, cleanup } = mergeAbortSignals(options?.signal, options?.timeoutMs ?? 6500);
  try {
    const payload = await fetchDexJsonWithEdgeBackup(
      `${DEXSCREENER_API_BASE}/tokens/${encodeURIComponent(coinType.trim())}`,
      coinType.trim(),
      signal,
    );
    if (!payload) {
      if (cached && Date.now() - cached.at < STALE_MAX_AGE_MS) {
        return {
          ...cached.data,
          stale: true,
          rateLimited: Date.now() < dexCooldownUntilMs,
          asOfIso: cached.data.asOfIso ?? new Date(cached.at).toISOString(),
        };
      }
      throw new Error('DexScreener token lookup unavailable or rate-limited');
    }
    const rawPairs = Array.isArray(payload.json.pairs) ? payload.json.pairs : [];
    const seen = new Set<string>();
    const pools: DexScreenerPoolInfo[] = [];

    for (const rp of rawPairs) {
      const info = toPoolInfo(rp);
      if (!info) continue;
      if (normalizeSuiCoinType(info.baseAddress) !== norm) continue;
      const key = `${info.dexId}:${info.pairAddress}`;
      if (seen.has(key)) continue;
      seen.add(key);
      pools.push(info);
    }

    const summary: DexScreenerTokenSummary = pools.length > 0
      ? { ...summarizePools(pools), stale: payload.stale, asOfIso: payload.asOfIso }
      : {
          found: false,
          coinType: coinType.trim(),
          symbol: coinType.split('::').pop() ?? 'COIN',
          name: coinType.split('::').pop() ?? 'Coin',
          priceUsd: 0,
          priceChange1h: 0,
          priceChange24h: 0,
          totalLiquidityUsd: 0,
          totalVolume24hUsd: 0,
          buys1h: 0,
          sells1h: 0,
          buys24h: 0,
          sells24h: 0,
          fdvUsd: 0,
          topDex: '',
          topPairUrl: '',
          pools: [],
          queriedAtMs: Date.now(),
          stale: payload.stale,
          asOfIso: payload.asOfIso,
        };

    if (summary.found && !payload.stale) tokenCache.set(norm, { at: Date.now(), data: summary });
    return summary;
  } finally {
    cleanup();
  }
}

export async function searchDexScreenerSuiTokens(
  query: string,
  options?: { signal?: AbortSignal; timeoutMs?: number },
): Promise<DexScreenerPoolInfo[]> {
  const clean = query.trim();
  if (clean.length < 2) return [];
  const key = clean.toLowerCase();
  const cached = searchCache.get(key);
  if (cached && Date.now() - cached.at < CACHE_TTL_MS) return cached.data;

  const { signal, cleanup } = mergeAbortSignals(options?.signal, options?.timeoutMs ?? 6500);
  try {
    const payload = await fetchDexJsonWithEdgeBackup(
      `${DEXSCREENER_API_BASE}/search?q=${encodeURIComponent(clean)}`,
      clean,
      signal,
    );
    if (!payload) {
      if (cached && Date.now() - cached.at < STALE_MAX_AGE_MS) return cached.data;
      throw new Error('DexScreener search unavailable or rate-limited');
    }
    const rawPairs = Array.isArray(payload.json.pairs) ? payload.json.pairs : [];
    const byToken = new Map<string, DexScreenerPoolInfo>();

    for (const rp of rawPairs) {
      const info = toPoolInfo(rp);
      if (!info) continue;
      if (!info.baseAddress.includes('::')) continue;
      const tKey = normalizeSuiCoinType(info.baseAddress);
      const prev = byToken.get(tKey);
      if (!prev || info.liquidityUsd > prev.liquidityUsd) {
        byToken.set(tKey, info);
      }
    }

    const list = Array.from(byToken.values())
      .sort((a, b) => b.liquidityUsd - a.liquidityUsd)
      .slice(0, 12);

    searchCache.set(key, { at: Date.now(), data: list });
    return list;
  } finally {
    cleanup();
  }
}

export async function fetchDexScreenerBatchLive(
  coinTypes: readonly string[],
  options?: { signal?: AbortSignal; timeoutMs?: number },
): Promise<Map<string, DexScreenerTokenSummary>> {
  const result = new Map<string, DexScreenerTokenSummary>();
  const unique = Array.from(new Set(coinTypes.map((c) => c.trim()).filter(Boolean))).slice(0, 30);
  if (unique.length === 0) return result;

  const missing: string[] = [];
  for (const ct of unique) {
    const norm = normalizeSuiCoinType(ct);
    const cached = tokenCache.get(norm);
    if (cached && Date.now() - cached.at < CACHE_TTL_MS) {
      result.set(norm, cached.data);
    } else if (Date.now() < dexCooldownUntilMs && cached && Date.now() - cached.at < STALE_MAX_AGE_MS) {
      result.set(norm, { ...cached.data, stale: true, rateLimited: true, asOfIso: cached.data.asOfIso ?? new Date(cached.at).toISOString() });
    } else {
      missing.push(ct);
    }
  }
  if (missing.length === 0 || Date.now() < dexCooldownUntilMs) return result;

  const { signal, cleanup } = mergeAbortSignals(options?.signal, options?.timeoutMs ?? 8000);
  try {
    // DexScreener caps `/latest/dex/tokens/{list}` at 30 pairs TOTAL across the whole batch,
    // which causes high-pair tokens (e.g. DEEP with 30 pools) to crowd out BLUE/SEND/etc.
    // Chunking into parallel batches of 4 tokens guarantees every coin gets indexed pools.
    const chunks: string[][] = [];
    for (let i = 0; i < missing.length; i += 4) {
      chunks.push(missing.slice(i, i + 4));
    }

    const grouped = new Map<string, DexScreenerPoolInfo[]>();
    const seenPair = new Set<string>();
    const wantedNorms = new Set(missing.map(normalizeSuiCoinType));

    const chunkResults = await Promise.allSettled(
      chunks.map(async (chunk) => {
        if (Date.now() < dexCooldownUntilMs) return [] as RawDexScreenerPair[];
        const res = await fetch(`${DEXSCREENER_API_BASE}/tokens/${chunk.map(encodeURIComponent).join(',')}`, {
          signal,
        });
        if (res.status === 429 || res.status >= 500) {
          recordDexFailure(res.status, res);
          throw new Error(`DexScreener batch HTTP ${res.status}`);
        }
        if (!res.ok) throw new Error(`DexScreener batch HTTP ${res.status}`);
        recordDexSuccess();
        const json = (await res.json()) as { pairs?: RawDexScreenerPair[] | null };
        return Array.isArray(json.pairs) ? json.pairs : [];
      }),
    );

    for (const settled of chunkResults) {
      if (settled.status !== 'fulfilled') continue;
      for (const rp of settled.value) {
        const info = toPoolInfo(rp);
        if (!info) continue;
        const key = `${info.dexId}:${info.pairAddress}`;
        if (seenPair.has(key)) continue;
        const norm = normalizeSuiCoinType(info.baseAddress);
        if (!wantedNorms.has(norm)) continue;
        seenPair.add(key);
        const bucket = grouped.get(norm) ?? [];
        bucket.push(info);
        grouped.set(norm, bucket);
      }
    }

    // Fallback single-token lookup for any requested coin still absent (e.g. crowded chunk or quote-side only)
    const stillMissing = missing.filter((ct) => !grouped.has(normalizeSuiCoinType(ct))).slice(0, 6);
    if (stillMissing.length > 0 && Date.now() >= dexCooldownUntilMs) {
      const singles = await Promise.allSettled(
        stillMissing.map(async (ct) => {
          const payload = await fetchDexJsonWithEdgeBackup(
            `${DEXSCREENER_API_BASE}/tokens/${encodeURIComponent(ct)}`,
            ct,
            signal,
          );
          return { ct, pairs: Array.isArray(payload?.json.pairs) ? payload!.json.pairs! : [] };
        }),
      );
      for (const s of singles) {
        if (s.status !== 'fulfilled') continue;
        const targetNorm = normalizeSuiCoinType(s.value.ct);
        for (const rp of s.value.pairs) {
          const info = toPoolInfo(rp);
          if (!info) continue;
          if (normalizeSuiCoinType(info.baseAddress) !== targetNorm) continue;
          const key = `${info.dexId}:${info.pairAddress}`;
          if (seenPair.has(key)) continue;
          seenPair.add(key);
          const bucket = grouped.get(targetNorm) ?? [];
          bucket.push(info);
          grouped.set(targetNorm, bucket);
        }
      }
    }

    const now = Date.now();
    const asOfIso = new Date(now).toISOString();
    for (const [norm, pools] of grouped.entries()) {
      const summary: DexScreenerTokenSummary = { ...summarizePools(pools), stale: false, asOfIso };
      tokenCache.set(norm, { at: now, data: summary });
      result.set(norm, summary);
    }
    // Honest stale fallback for any token that failed during a 429/5xx window
    for (const ct of missing) {
      const norm = normalizeSuiCoinType(ct);
      if (result.has(norm)) continue;
      const stale = tokenCache.get(norm);
      if (stale && now - stale.at < STALE_MAX_AGE_MS) {
        result.set(norm, {
          ...stale.data,
          stale: true,
          rateLimited: now < dexCooldownUntilMs,
          asOfIso: stale.data.asOfIso ?? new Date(stale.at).toISOString(),
        });
      }
    }
    return result;
  } finally {
    cleanup();
  }
}

const SUBSCRIPT_DIGITS = '₀₁₂₃₄₅₆₇₈₉';

/**
 * Human-friendly USD token price formatter — never outputs scientific notation like `$2.84e-9`.
 * Uses Unicode subscript zero notation for micro-priced memecoins (`$0.0₈2842`).
 */
export function formatTokenPriceUsd(value: number): string {
  if (!Number.isFinite(value) || value <= 0) return '—';
  if (value >= 1000) return `$${value.toLocaleString(undefined, { maximumFractionDigits: 2 })}`;
  if (value >= 1) return `$${value.toFixed(2)}`;
  if (value >= 0.1) return `$${value.toFixed(4)}`;
  if (value >= 0.001) return `$${value.toFixed(5)}`;
  if (value >= 0.00001) return `$${value.toFixed(6)}`;
  const fixed = value.toFixed(15).replace(/0+$/, '');
  const m = /^0\.(0+)(\d+)/.exec(fixed);
  if (m) {
    const zeros = m[1]!.length;
    const sub = String(zeros).split('').map((d) => SUBSCRIPT_DIGITS[Number(d)] ?? d).join('');
    return `$0.0${sub}${m[2]!.slice(0, 4)}`;
  }
  return `$${value.toFixed(6)}`;
}

let recentSuiPairsCache: { at: number; data: DexScreenerPoolInfo[] } | null = null;

/**
 * Fetches verified recent active Sui DEX pairs directly from DexScreener multi-DEX search
 * (`cetus`, `bluefin`, `turbos`, `0x2::sui::SUI` — all verified live HTTP 200, CORS `*`),
 * deduplicated by pairAddress. Replaces dead `/token-profiles/latest/v1` (which returns 0 Sui items).
 */
export async function fetchRecentActiveDexScreenerSuiPairs(options?: {
  signal?: AbortSignal;
  timeoutMs?: number;
  maxAgeHours?: number;
}): Promise<DexScreenerPoolInfo[]> {
  if (recentSuiPairsCache && Date.now() - recentSuiPairsCache.at < 90_000) {
    return recentSuiPairsCache.data;
  }
  if (Date.now() < dexCooldownUntilMs && recentSuiPairsCache && Date.now() - recentSuiPairsCache.at < STALE_MAX_AGE_MS) {
    return recentSuiPairsCache.data;
  }
  const { signal, cleanup } = mergeAbortSignals(options?.signal, options?.timeoutMs ?? 8000);
  try {
    const queries = ['cetus', 'bluefin', 'turbos', '0x2::sui::SUI'];
    const settled = await Promise.allSettled(
      queries.map(async (q) => {
        const payload = await fetchDexJsonWithEdgeBackup(
          `${DEXSCREENER_API_BASE}/search?q=${encodeURIComponent(q)}`,
          q,
          signal,
        );
        return Array.isArray(payload?.json.pairs) ? payload!.json.pairs! : [];
      }),
    );

    const byPair = new Map<string, DexScreenerPoolInfo>();
    const cutoffMs = options?.maxAgeHours
      ? Date.now() - options.maxAgeHours * 3600_000
      : 0;
    for (const s of settled) {
      if (s.status !== 'fulfilled') continue;
      for (const rp of s.value) {
        const info = toPoolInfo(rp);
        if (!info || !info.pairAddress) continue;
        if (!info.baseAddress.includes('::')) continue;
        if (cutoffMs > 0 && info.pairCreatedAtMs && info.pairCreatedAtMs < cutoffMs) continue;
        const key = info.pairAddress.toLowerCase();
        const prev = byPair.get(key);
        if (!prev || info.liquidityUsd > prev.liquidityUsd) {
          byPair.set(key, info);
        }
      }
    }

    const list = Array.from(byPair.values()).sort((a, b) => {
      const ta = a.pairCreatedAtMs ?? 0;
      const tb = b.pairCreatedAtMs ?? 0;
      if (tb !== ta) return tb - ta;
      return b.volume24hUsd - a.volume24hUsd;
    });
    if (list.length > 0) {
      recentSuiPairsCache = { at: Date.now(), data: list };
      return list;
    }
    return recentSuiPairsCache && Date.now() - recentSuiPairsCache.at < STALE_MAX_AGE_MS ? recentSuiPairsCache.data : [];
  } finally {
    cleanup();
  }
}

export function formatUsdCompact(value: number): string {
  if (!Number.isFinite(value) || value <= 0) return '$0';
  if (value >= 1e9) return `$${(value / 1e9).toFixed(2)}B`;
  if (value >= 1e6) return `$${(value / 1e6).toFixed(2)}M`;
  if (value >= 1e3) return `$${(value / 1e3).toFixed(1)}K`;
  if (value >= 1) return `$${value.toFixed(2)}`;
  return formatTokenPriceUsd(value);
}
