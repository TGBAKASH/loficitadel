import { padSuiHex64 } from './protocolRegistry.js';

/**
 * Live Zero-Key DexScreener Sui Market Data Client (`dexScreenerClient.ts`).
 *
 * Provides REAL Mainnet USD liquidity, 24h volume, price, 24h price change, FDV,
 * and DEX pool links for ANY Sui coin or memecoin (BLUB, SUDENG/HIPPO, LOFI, FUD, etc.).
 *
 * Security & spoofing guardrails (Astra 6.3 review):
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
  readonly quoteSymbol: string;
  readonly priceUsd: number;
  readonly priceChange24h: number;
  readonly liquidityUsd: number;
  readonly volume24hUsd: number;
  readonly fdvUsd: number;
  readonly marketCapUsd: number;
  readonly pairCreatedAtMs: number | null;
}

export interface DexScreenerTokenSummary {
  readonly found: boolean;
  readonly coinType: string;
  readonly symbol: string;
  readonly name: string;
  readonly priceUsd: number;
  readonly priceChange24h: number;
  readonly totalLiquidityUsd: number;
  readonly totalVolume24hUsd: number;
  readonly fdvUsd: number;
  readonly topDex: string;
  readonly topPairUrl: string;
  readonly pools: DexScreenerPoolInfo[];
  readonly queriedAtMs: number;
}

interface RawDexScreenerPair {
  chainId?: string;
  dexId?: string;
  pairAddress?: string;
  url?: string;
  baseToken?: { address?: string; name?: string; symbol?: string };
  quoteToken?: { symbol?: string };
  priceUsd?: string | number;
  priceChange?: { h24?: number };
  liquidity?: { usd?: number };
  volume?: { h24?: number };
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
  return {
    chainId: 'sui',
    dexId: String(p.dexId ?? 'dex'),
    pairAddress: String(p.pairAddress ?? ''),
    url: String(p.url ?? ''),
    baseSymbol: String(p.baseToken?.symbol ?? 'COIN'),
    baseName: String(p.baseToken?.name ?? p.baseToken?.symbol ?? 'Coin'),
    baseAddress: addr,
    quoteSymbol: String(p.quoteToken?.symbol ?? 'SUI'),
    priceUsd: Number(p.priceUsd ?? 0) || 0,
    priceChange24h: Number(p.priceChange?.h24 ?? 0) || 0,
    liquidityUsd: liq,
    volume24hUsd: Number(p.volume?.h24 ?? 0) || 0,
    fdvUsd: Number(p.fdv ?? 0) || 0,
    marketCapUsd: Number(p.marketCap ?? p.fdv ?? 0) || 0,
    pairCreatedAtMs: typeof p.pairCreatedAt === 'number' ? p.pairCreatedAt : null,
  };
}

const tokenCache = new Map<string, { at: number; data: DexScreenerTokenSummary }>();
const searchCache = new Map<string, { at: number; data: DexScreenerPoolInfo[] }>();
const CACHE_TTL_MS = 20_000;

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
    const res = await fetch(`${DEXSCREENER_API_BASE}/tokens/${encodeURIComponent(coinType.trim())}`, {
      signal,
    });
    if (!res.ok) throw new Error(`DexScreener HTTP ${res.status}`);
    const json = (await res.json()) as { pairs?: RawDexScreenerPair[] | null };
    const rawPairs = Array.isArray(json.pairs) ? json.pairs : [];
    const seen = new Set<string>();
    const pools: DexScreenerPoolInfo[] = [];

    for (const rp of rawPairs) {
      const info = toPoolInfo(rp);
      if (!info) continue;
      // Strict exact normalized coinType match to block ticker spoofers
      if (normalizeSuiCoinType(info.baseAddress) !== norm) continue;
      const key = `${info.dexId}:${info.pairAddress}`;
      if (seen.has(key)) continue;
      seen.add(key);
      pools.push(info);
    }

    pools.sort((a, b) => b.liquidityUsd - a.liquidityUsd);
    const top = pools[0];
    const summary: DexScreenerTokenSummary = top
      ? {
          found: true,
          coinType: top.baseAddress,
          symbol: top.baseSymbol,
          name: top.baseName,
          priceUsd: top.priceUsd,
          priceChange24h: top.priceChange24h,
          totalLiquidityUsd: pools.reduce((acc, p) => acc + p.liquidityUsd, 0),
          totalVolume24hUsd: pools.reduce((acc, p) => acc + p.volume24hUsd, 0),
          fdvUsd: top.fdvUsd,
          topDex: top.dexId,
          topPairUrl: top.url,
          pools: pools.slice(0, 8),
          queriedAtMs: Date.now(),
        }
      : {
          found: false,
          coinType: coinType.trim(),
          symbol: coinType.split('::').pop() ?? 'COIN',
          name: coinType.split('::').pop() ?? 'Coin',
          priceUsd: 0,
          priceChange24h: 0,
          totalLiquidityUsd: 0,
          totalVolume24hUsd: 0,
          fdvUsd: 0,
          topDex: '',
          topPairUrl: '',
          pools: [],
          queriedAtMs: Date.now(),
        };

    if (summary.found) tokenCache.set(norm, { at: Date.now(), data: summary });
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
    const res = await fetch(`${DEXSCREENER_API_BASE}/search?q=${encodeURIComponent(clean)}`, {
      signal,
    });
    if (!res.ok) throw new Error(`DexScreener search HTTP ${res.status}`);
    const json = (await res.json()) as { pairs?: RawDexScreenerPair[] | null };
    const rawPairs = Array.isArray(json.pairs) ? json.pairs : [];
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
    if (cached && Date.now() - cached.at < CACHE_TTL_MS) result.set(norm, cached.data);
    else missing.push(ct);
  }
  if (missing.length === 0) return result;

  const { signal, cleanup } = mergeAbortSignals(options?.signal, options?.timeoutMs ?? 7000);
  try {
    const res = await fetch(`${DEXSCREENER_API_BASE}/tokens/${missing.map(encodeURIComponent).join(',')}`, {
      signal,
    });
    if (!res.ok) throw new Error(`DexScreener batch HTTP ${res.status}`);
    const json = (await res.json()) as { pairs?: RawDexScreenerPair[] | null };
    const rawPairs = Array.isArray(json.pairs) ? json.pairs : [];
    const grouped = new Map<string, DexScreenerPoolInfo[]>();
    const seenPair = new Set<string>();

    for (const rp of rawPairs) {
      const info = toPoolInfo(rp);
      if (!info) continue;
      const key = `${info.dexId}:${info.pairAddress}`;
      if (seenPair.has(key)) continue;
      seenPair.add(key);
      const norm = normalizeSuiCoinType(info.baseAddress);
      const bucket = grouped.get(norm) ?? [];
      bucket.push(info);
      grouped.set(norm, bucket);
    }

    const now = Date.now();
    for (const [norm, pools] of grouped.entries()) {
      pools.sort((a, b) => b.liquidityUsd - a.liquidityUsd);
      const top = pools[0]!;
      const totalLiquidityUsd = pools.reduce((acc, p) => acc + p.liquidityUsd, 0);
      const totalVolume24hUsd = pools.reduce((acc, p) => acc + p.volume24hUsd, 0);
      const summary: DexScreenerTokenSummary = {
        found: true,
        coinType: top.baseAddress,
        symbol: top.baseSymbol,
        name: top.baseName,
        priceUsd: top.priceUsd,
        priceChange24h: top.priceChange24h,
        totalLiquidityUsd,
        totalVolume24hUsd,
        fdvUsd: top.fdvUsd,
        topDex: top.dexId,
        topPairUrl: top.url,
        pools,
        queriedAtMs: now,
      };
      tokenCache.set(norm, { at: now, data: summary });
      result.set(norm, summary);
    }
    return result;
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
  if (value >= 0.0001) return `$${value.toFixed(5)}`;
  return `$${value.toExponential(2)}`;
}
