import { padSuiHex64 } from './protocolRegistry.js';

/**
 * Live Keyless GeckoTerminal Public API Client for Sui (`geckoTerminalClient.ts`).
 *
 * Verified live endpoints (`Access-Control-Allow-Origin: *`, network slug = `sui-network`):
 *   - `GET /api/v2/networks/sui-network/trending_pools?include=base_token,quote_token,dex`
 *   - `GET /api/v2/networks/sui-network/new_pools?include=base_token,quote_token,dex`
 *   - `GET /api/v2/networks/sui-network/pools/{poolAddress}/trades` (up to 300 real trades)
 *   - `GET /api/v2/networks/sui-network/pools/{poolAddress}/ohlcv/hour?limit=24`
 *
 * Caching: 30s in-memory TTL keeps browser usage safely inside GeckoTerminal's free rate limit.
 */

export const GECKOTERMINAL_API_BASE = 'https://api.geckoterminal.com/api/v2';
const GECKO_ACCEPT = 'application/json;version=20230203';
const GECKO_CACHE_TTL_MS = 180_000;
const GECKO_COOLDOWN_MS = 15_000;
const GECKO_STORAGE_PREFIX = 'glacier-gt-v1:';
const GECKO_POOL_TAPE_PREFIX = 'glacier-gt-tape-v1:';
let geckoCooldownUntil = 0;

/**
 * Anti-spoof sanity filter for Sui launch/discovery lists:
 * Rejects dust pools and single-sided liquidity illusions (e.g. CYRO $157M liq on $38 vol).
 */
export function isSpoofedLiquidityPool(liquidityUsd: number, volume24hUsd: number): boolean {
  if (!Number.isFinite(liquidityUsd) || liquidityUsd <= 0) return false;
  if (liquidityUsd >= 1_000_000 && volume24hUsd < 1_000) return true;
  if (liquidityUsd >= 250_000 && volume24hUsd / liquidityUsd < 0.0005) return true;
  return false;
}

export interface PoolTradesInflowSnapshot {
  readonly poolAddress: string;
  readonly matchedPoolAddress?: string;
  readonly buyVolumeUsd: number;
  readonly sellVolumeUsd: number;
  readonly netInflowUsd: number;
  readonly totalTradesSampled: number;
  readonly venueSource?: 'gecko_primary' | 'deepbook_v3' | 'gecko_fallback_pool';
  readonly status?: 'OK' | 'QUIET_ZERO_TRADES' | 'UNINDEXED';
  readonly rateLimited?: boolean;
  readonly fetchedAtMs: number;
}

const poolTapeSnapCache = new Map<string, { at: number; data: PoolTradesInflowSnapshot }>();

function readPoolTapeSnap(poolAddress: string): PoolTradesInflowSnapshot | null {
  const key = poolAddress.trim().toLowerCase();
  const mem = poolTapeSnapCache.get(key);
  if (mem && Date.now() - mem.at < GECKO_CACHE_TTL_MS) return mem.data;
  try {
    if (typeof sessionStorage === 'undefined') return null;
    const raw = sessionStorage.getItem(`${GECKO_POOL_TAPE_PREFIX}${key}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { at?: number; data?: PoolTradesInflowSnapshot };
    if (typeof parsed.at === 'number' && parsed.data && Date.now() - parsed.at < GECKO_CACHE_TTL_MS) {
      poolTapeSnapCache.set(key, { at: parsed.at, data: parsed.data });
      return parsed.data;
    }
  } catch {
    // ignore storage errors
  }
  return null;
}

function writePoolTapeSnap(snap: PoolTradesInflowSnapshot): void {
  const key = snap.poolAddress.trim().toLowerCase();
  const entry = { at: Date.now(), data: snap };
  poolTapeSnapCache.set(key, entry);
  try {
    if (typeof sessionStorage !== 'undefined') {
      sessionStorage.setItem(`${GECKO_POOL_TAPE_PREFIX}${key}`, JSON.stringify(entry));
    }
  } catch {
    // ignore storage quota errors
  }
}

/**
 * Fetches ONLY `/pools/{poolAddress}/trades` (1 upstream call instead of 2 — cuts GeckoTerminal
 * burst usage in half!) with per-pool sessionStorage caching and single 429 retry honoring Retry-After.
 */
export async function fetchPoolTradesTapeOnly(
  poolAddress: string,
  options?: { signal?: AbortSignal; timeoutMs?: number },
): Promise<PoolTradesInflowSnapshot | null> {
  const clean = poolAddress.trim().toLowerCase();
  if (!/^0x[0-9a-f]{16,64}$/.test(clean)) return null;
  const cached = readPoolTapeSnap(clean);
  if (cached) return cached;

  const { signal, cleanup } = mergeAbort(options?.signal, options?.timeoutMs ?? 8000);
  try {
    for (let attempt = 0; attempt < 2; attempt += 1) {
      let res: Response | null = null;
      let edgeRateLimited = false;
      if (typeof window !== 'undefined') {
        try {
          const edgeRes = await fetch(
            `/api/edge/market/pool-trades?poolAddress=${encodeURIComponent(clean)}`,
            { headers: { Accept: 'application/json' }, signal },
          );
          if (edgeRes.ok) res = edgeRes;
          else if (edgeRes.status === 429) edgeRateLimited = true;
        } catch {
          // Dev server without Worker falls through to direct fetch
        }
      }
      if (edgeRateLimited) {
        geckoCooldownUntil = Date.now() + GECKO_COOLDOWN_MS;
        return {
          poolAddress: clean,
          buyVolumeUsd: 0,
          sellVolumeUsd: 0,
          netInflowUsd: 0,
          totalTradesSampled: 0,
          rateLimited: true,
          fetchedAtMs: Date.now(),
        };
      }
      if (!res) {
        res = await fetch(`${GECKOTERMINAL_API_BASE}/networks/sui-network/pools/${clean}/trades`, {
          headers: { Accept: GECKO_ACCEPT },
          signal,
        }).catch(() => null);
      }
      if (res && res.status === 429 && attempt === 0) {
        const ra = Number(res.headers.get('Retry-After') ?? '2');
        const waitMs = Math.min(4500, Math.max(1200, (Number.isFinite(ra) ? ra : 2) * 1000));
        await new Promise((r) => setTimeout(r, waitMs));
        if (signal.aborted) return null;
        continue;
      }
      if (!res || res.status === 429) {
        return {
          poolAddress: clean,
          buyVolumeUsd: 0,
          sellVolumeUsd: 0,
          netInflowUsd: 0,
          totalTradesSampled: 0,
          rateLimited: true,
          fetchedAtMs: Date.now(),
        };
      }
      if (!res.ok) return null;
      const json = (await res.json()) as { data?: RawGeckoTradeItem[]; rateLimited?: boolean };
      if (json.rateLimited) {
        geckoCooldownUntil = Date.now() + GECKO_COOLDOWN_MS;
        return {
          poolAddress: clean,
          buyVolumeUsd: 0,
          sellVolumeUsd: 0,
          netInflowUsd: 0,
          totalTradesSampled: 0,
          rateLimited: true,
          fetchedAtMs: Date.now(),
        };
      }
      const rawList = Array.isArray(json.data) ? json.data : [];
      if (rawList.length === 0) return null;
      const analysis = analyzeExecutedPoolTrades(rawList);
      const snap: PoolTradesInflowSnapshot = {
        poolAddress: clean,
        buyVolumeUsd: Number(analysis.buyVolumeUsd.toFixed(2)),
        sellVolumeUsd: Number(analysis.sellVolumeUsd.toFixed(2)),
        netInflowUsd: Number((analysis.buyVolumeUsd - analysis.sellVolumeUsd).toFixed(2)),
        totalTradesSampled: analysis.totalTrades,
        fetchedAtMs: Date.now(),
      };
      writePoolTapeSnap(snap);
      return snap;
    }
    return null;
  } finally {
    cleanup();
  }
}

/**
 * Resolves real executed Net Inflow (`buyVolumeUsd - sellVolumeUsd`) for a list of visible
 * Screener pool addresses. Accepts plain pool strings OR enriched `{ poolAddress, coinType, symbol }`
 * descriptors so the Cloudflare Worker can run 3-tier resolution (Gecko primary -> DeepBook v3
 * -> Gecko #1 indexed pool for coinType) and return honest `QUIET_ZERO_TRADES` / `UNINDEXED` states.
 */
export async function fetchPoolInflowBatchLive(
  poolAddresses: readonly (string | { poolAddress: string; coinType?: string; symbol?: string })[],
  options?: {
    signal?: AbortSignal;
    spacingMs?: number;
    onResolved?: (snap: PoolTradesInflowSnapshot) => void;
  },
): Promise<Map<string, PoolTradesInflowSnapshot>> {
  const out = new Map<string, PoolTradesInflowSnapshot>();
  const normalized = new Map<string, { poolAddress: string; coinType?: string; symbol?: string }>();
  for (const item of poolAddresses) {
    const addr = (typeof item === 'string' ? item : item.poolAddress).trim().toLowerCase();
    if (!/^0x[0-9a-f]{16,64}$/.test(addr) || normalized.has(addr)) continue;
    normalized.set(addr, typeof item === 'string' ? { poolAddress: addr } : { ...item, poolAddress: addr });
  }
  const uniqueList = Array.from(normalized.values()).slice(0, 24);
  if (uniqueList.length === 0) return out;

  const missing: Array<{ poolAddress: string; coinType?: string; symbol?: string }> = [];
  for (const entry of uniqueList) {
    const cached = readPoolTapeSnap(entry.poolAddress);
    if (cached) {
      out.set(entry.poolAddress, cached);
      options?.onResolved?.(cached);
    } else {
      missing.push(entry);
    }
  }
  if (missing.length === 0) return out;

  // Try Worker edge POST batch endpoint first (3-tier Gecko + DeepBook + alt pool resolution!)
  if (typeof window !== 'undefined') {
    try {
      const edgeRes = await fetch('/api/edge/market/inflow-batch', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ pools: missing }),
        signal: options?.signal,
      });
      if (edgeRes.ok) {
        const json = (await edgeRes.json()) as {
          results?: Record<string, PoolTradesInflowSnapshot | null>;
        };
        const results = json.results ?? {};
        for (const entry of [...missing]) {
          const hit = results[entry.poolAddress];
          if (hit && (hit.totalTradesSampled > 0 || hit.status === 'QUIET_ZERO_TRADES' || hit.status === 'UNINDEXED')) {
            writePoolTapeSnap(hit);
            out.set(entry.poolAddress, hit);
            options?.onResolved?.(hit);
            const idx = missing.findIndex((m) => m.poolAddress === entry.poolAddress);
            if (idx >= 0) missing.splice(idx, 1);
          }
        }
      }
    } catch {
      // Vite-only local preview without Worker falls through to paced direct requests
    }
  }

  const spacingMs = options?.spacingMs ?? 950;
  let consecutiveRateLimits = 0;
  for (let i = 0; i < missing.length; i += 1) {
    if (options?.signal?.aborted) break;
    if (i > 0) await new Promise((r) => setTimeout(r, spacingMs));
    if (options?.signal?.aborted) break;
    const addr = missing[i]!.poolAddress;
    const snap = await fetchPoolTradesTapeOnly(addr, { signal: options?.signal });
    if (!snap) continue;
    if (snap.rateLimited) {
      consecutiveRateLimits += 1;
      if (consecutiveRateLimits >= 3) break;
      continue;
    }
    consecutiveRateLimits = 0;
    out.set(addr, snap);
    options?.onResolved?.(snap);
  }
  return out;
}

function readSessionScreenerCache(feed: string): { at: number; data: GeckoScreenerTokenRow[] } | null {
  try {
    if (typeof sessionStorage === 'undefined') return null;
    const raw = sessionStorage.getItem(`${GECKO_STORAGE_PREFIX}${feed}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { at?: number; data?: GeckoScreenerTokenRow[] };
    if (typeof parsed.at === 'number' && Array.isArray(parsed.data) && Date.now() - parsed.at < GECKO_CACHE_TTL_MS) {
      return { at: parsed.at, data: parsed.data };
    }
  } catch {
    // ignore storage errors
  }
  return null;
}

function writeSessionScreenerCache(feed: string, entry: { at: number; data: GeckoScreenerTokenRow[] }): void {
  try {
    if (typeof sessionStorage === 'undefined') return;
    sessionStorage.setItem(`${GECKO_STORAGE_PREFIX}${feed}`, JSON.stringify(entry));
  } catch {
    // ignore storage quota errors
  }
}

export interface GeckoScreenerTokenRow {
  readonly poolAddress: string;
  readonly pairLabel: string;
  readonly dexId: string;
  readonly coinType: string;
  readonly normalizedCoinType: string;
  readonly symbol: string;
  readonly name: string;
  readonly iconUrl?: string;
  readonly priceUsd: number;
  readonly priceChange1h: number;
  readonly priceChange24h: number;
  readonly volume24hUsd: number;
  readonly liquidityUsd: number;
  readonly fdvUsd: number;
  readonly buys24h: number;
  readonly sells24h: number;
  readonly poolCreatedAtIso: string | null;
  readonly poolUrl: string;
}

export interface GeckoExecutedTrade {
  readonly txHash: string;
  readonly blockNumber: number;
  readonly timestampIso: string;
  readonly makerAddress: string;
  readonly kind: 'buy' | 'sell';
  readonly tokenAmount: number;
  readonly priceUsd: number;
  readonly volumeUsd: number;
  readonly isAnomalous: boolean;
}

export interface GeckoOhlcvCandle {
  readonly timeSec: number;
  readonly open: number;
  readonly high: number;
  readonly low: number;
  readonly close: number;
  readonly volumeBase: number;
}

export type PoolFlowVerdict = 'ORGANIC_FLOW' | 'BOT_HEAVY' | 'WASH_RISK' | 'RATE_LIMITED' | 'NO_TRADES';

export interface PoolTapeForensicsReport {
  readonly live: boolean;
  readonly tradesLive: boolean;
  readonly poolAddress: string;
  readonly totalTrades: number;
  readonly uniqueWallets: number;
  readonly buyCount: number;
  readonly sellCount: number;
  readonly buyVolumeUsd: number;
  readonly sellVolumeUsd: number;
  readonly pingPongWalletCount: number;
  readonly pingPongVolumeUsd: number;
  readonly pingPongVolumeSharePct: number;
  readonly top3WalletVolumeSharePct: number;
  readonly sameBlockBurstCount: number;
  readonly maxBuysInSingleBlock: number;
  readonly whaleBuyUsd: number;
  readonly whaleSellUsd: number;
  readonly netWhaleFlowUsd: number;
  readonly largestTradeUsd: number;
  readonly flowVerdict: PoolFlowVerdict;
  readonly flowSummary: string;
  readonly recentTrades: GeckoExecutedTrade[];
  readonly candles: GeckoOhlcvCandle[];
  readonly fetchedAtMs: number;
  readonly error?: string;
}

export interface RawGeckoTradeItem {
  attributes?: {
    block_number?: number;
    block_timestamp?: string;
    tx_hash?: string;
    tx_from_address?: string;
    kind?: string;
    from_token_amount?: string | number;
    to_token_amount?: string | number;
    price_from_in_usd?: string | number;
    price_to_in_usd?: string | number;
    volume_in_usd?: string | number;
    is_anomalous?: boolean;
  };
}

interface RawGeckoPoolResponse {
  data?: Array<{
    id?: string;
    attributes?: {
      name?: string;
      address?: string;
      base_token_price_usd?: string | number;
      fdv_usd?: string | number;
      reserve_in_usd?: string | number;
      pool_created_at?: string;
      price_change_percentage?: { h1?: string | number; h24?: string | number };
      volume_usd?: { h24?: string | number };
      transactions?: { h24?: { buys?: number; sells?: number } };
    };
    relationships?: {
      base_token?: { data?: { id?: string } };
      quote_token?: { data?: { id?: string } };
      dex?: { data?: { id?: string } };
    };
  }>;
  included?: Array<{
    id?: string;
    type?: string;
    attributes?: {
      address?: string;
      name?: string;
      symbol?: string;
      image_url?: string | null;
    };
  }>;
}

function normCoinKey(raw: string): string {
  const parts = raw.trim().split('::');
  if (parts.length !== 3) return raw.trim().toLowerCase();
  return `${padSuiHex64(parts[0]!)}::${parts[1]!.toLowerCase()}::${parts[2]!.toLowerCase()}`;
}

function stripNetworkPrefix(id?: string): string {
  if (!id) return '';
  return id.replace(/^sui-network_/i, '').trim();
}

const screenerCache = new Map<string, { at: number; data: GeckoScreenerTokenRow[] }>();
const tapeCache = new Map<string, { at: number; data: PoolTapeForensicsReport }>();

function mergeAbort(userSignal: AbortSignal | undefined, timeoutMs: number) {
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(new Error(`GeckoTerminal timeout after ${timeoutMs}ms`)), timeoutMs);
  const onAbort = () => ac.abort(userSignal?.reason ?? new Error('Aborted'));
  if (userSignal) {
    if (userSignal.aborted) ac.abort(userSignal.reason ?? new Error('Aborted'));
    else userSignal.addEventListener('abort', onAbort, { once: true });
  }
  return {
    signal: ac.signal,
    cleanup: () => {
      clearTimeout(timer);
      userSignal?.removeEventListener('abort', onAbort);
    },
  };
}

/**
 * Pure trade-flow & wash-trading analyzer for executed Sui DEX trades.
 * Unit-tested independently of live network calls.
 */
export function analyzeExecutedPoolTrades(rawTrades: readonly RawGeckoTradeItem[]): Omit<
  PoolTapeForensicsReport,
  'live' | 'tradesLive' | 'poolAddress' | 'candles' | 'fetchedAtMs' | 'error'
> {
  const trades: GeckoExecutedTrade[] = [];
  const walletStats = new Map<string, { buys: number; sells: number; volUsd: number }>();
  const buysByBlock = new Map<number, number>();

  let buyCount = 0;
  let sellCount = 0;
  let buyVolumeUsd = 0;
  let sellVolumeUsd = 0;
  let whaleBuyUsd = 0;
  let whaleSellUsd = 0;
  let largestTradeUsd = 0;

  for (const item of rawTrades) {
    const a = item.attributes;
    if (!a) continue;
    const kind: 'buy' | 'sell' = String(a.kind ?? '').toLowerCase() === 'sell' ? 'sell' : 'buy';
    const volumeUsd = Math.max(0, Number(a.volume_in_usd ?? 0) || 0);
    const maker = String(a.tx_from_address ?? '').trim().toLowerCase();
    const blockNumber = Number(a.block_number ?? 0) || 0;
    const tokenAmount =
      kind === 'buy'
        ? Number(a.to_token_amount ?? 0) || 0
        : Number(a.from_token_amount ?? 0) || 0;
    const priceUsd =
      kind === 'buy'
        ? Number(a.price_to_in_usd ?? 0) || 0
        : Number(a.price_from_in_usd ?? 0) || 0;

    trades.push({
      txHash: String(a.tx_hash ?? ''),
      blockNumber,
      timestampIso: String(a.block_timestamp ?? ''),
      makerAddress: maker,
      kind,
      tokenAmount,
      priceUsd,
      volumeUsd,
      isAnomalous: Boolean(a.is_anomalous),
    });

    if (kind === 'buy') {
      buyCount += 1;
      buyVolumeUsd += volumeUsd;
      if (blockNumber > 0) buysByBlock.set(blockNumber, (buysByBlock.get(blockNumber) ?? 0) + 1);
      if (volumeUsd >= 500) whaleBuyUsd += volumeUsd;
    } else {
      sellCount += 1;
      sellVolumeUsd += volumeUsd;
      if (volumeUsd >= 500) whaleSellUsd += volumeUsd;
    }
    if (volumeUsd > largestTradeUsd) largestTradeUsd = volumeUsd;

    if (maker) {
      const ws = walletStats.get(maker) ?? { buys: 0, sells: 0, volUsd: 0 };
      if (kind === 'buy') ws.buys += 1;
      else ws.sells += 1;
      ws.volUsd += volumeUsd;
      walletStats.set(maker, ws);
    }
  }

  const totalVolumeUsd = buyVolumeUsd + sellVolumeUsd;
  let pingPongWalletCount = 0;
  let pingPongVolumeUsd = 0;
  const walletVolumes: number[] = [];

  for (const ws of walletStats.values()) {
    walletVolumes.push(ws.volUsd);
    if (ws.buys >= 1 && ws.sells >= 1) {
      pingPongWalletCount += 1;
      pingPongVolumeUsd += ws.volUsd;
    }
  }

  walletVolumes.sort((a, b) => b - a);
  const top3Vol = walletVolumes.slice(0, 3).reduce((acc, v) => acc + v, 0);
  const top3WalletVolumeSharePct = totalVolumeUsd > 0 ? Number(((top3Vol / totalVolumeUsd) * 100).toFixed(1)) : 0;
  const pingPongVolumeSharePct =
    totalVolumeUsd > 0 ? Number(((pingPongVolumeUsd / totalVolumeUsd) * 100).toFixed(1)) : 0;

  let sameBlockBurstCount = 0;
  let maxBuysInSingleBlock = 0;
  for (const cnt of buysByBlock.values()) {
    if (cnt > maxBuysInSingleBlock) maxBuysInSingleBlock = cnt;
    if (cnt >= 3) sameBlockBurstCount += 1;
  }

  const netWhaleFlowUsd = Number((whaleBuyUsd - whaleSellUsd).toFixed(2));
  let flowVerdict: PoolFlowVerdict = 'ORGANIC_FLOW';
  let flowSummary = `Healthy trade mix across ${walletStats.size} unique wallets in the last ${trades.length} executed trades.`;

  if (trades.length >= 12 && (pingPongVolumeSharePct >= 55 || (pingPongWalletCount >= 3 && top3WalletVolumeSharePct >= 75))) {
    flowVerdict = 'WASH_RISK';
    flowSummary = `${pingPongWalletCount} wallet(s) both bought and sold back-and-forth, accounting for ${pingPongVolumeSharePct}% of sampled volume.`;
  } else if (trades.length >= 8 && (pingPongVolumeSharePct >= 30 || sameBlockBurstCount >= 2 || top3WalletVolumeSharePct >= 60)) {
    flowVerdict = 'BOT_HEAVY';
    flowSummary = `Elevated bot/arb activity: top 3 wallets drive ${top3WalletVolumeSharePct}% of volume${sameBlockBurstCount > 0 ? ` with ${sameBlockBurstCount} same-block buy burst(s)` : ''}.`;
  }

  return {
    totalTrades: trades.length,
    uniqueWallets: walletStats.size,
    buyCount,
    sellCount,
    buyVolumeUsd: Number(buyVolumeUsd.toFixed(2)),
    sellVolumeUsd: Number(sellVolumeUsd.toFixed(2)),
    pingPongWalletCount,
    pingPongVolumeUsd: Number(pingPongVolumeUsd.toFixed(2)),
    pingPongVolumeSharePct,
    top3WalletVolumeSharePct,
    sameBlockBurstCount,
    maxBuysInSingleBlock,
    whaleBuyUsd: Number(whaleBuyUsd.toFixed(2)),
    whaleSellUsd: Number(whaleSellUsd.toFixed(2)),
    netWhaleFlowUsd,
    largestTradeUsd: Number(largestTradeUsd.toFixed(2)),
    flowVerdict,
    flowSummary,
    recentTrades: trades.slice(0, 25),
  };
}

export const STABLE_COIN_SYMBOLS: ReadonlySet<string> = new Set([
  'USDC', 'USDT', 'USDSUI', 'AUSD', 'BUCK', 'SUIUSDE', 'WUSDC', 'WUSDT', 'USDB',
]);

export const ESTABLISHED_BLUECHIP_SYMBOLS: ReadonlySet<string> = new Set([
  'SUI', 'LOFI', 'WAL', 'DEEP', 'CETUS', 'NS', 'SCA', 'HASUI', 'AFSUI', 'SEND', 'BLUE',
  ...STABLE_COIN_SYMBOLS,
]);

/** Returns true when BOTH legs of a pair label (e.g. "USDSUI / USDC") are stablecoins. */
export function isPureStablePool(pairLabel: string): boolean {
  const parts = pairLabel.split('/').map((p) => p.trim().toUpperCase().split(/\s+/)[0] ?? '');
  if (parts.length < 2) return false;
  return STABLE_COIN_SYMBOLS.has(parts[0]!) && STABLE_COIN_SYMBOLS.has(parts[1]!);
}

export interface RealPoolInflowRow {
  readonly poolAddress: string;
  readonly pairLabel: string;
  readonly dexId: string;
  readonly coinType: string;
  readonly normalizedCoinType: string;
  readonly symbol: string;
  readonly name: string;
  readonly iconUrl?: string;
  readonly volume24hUsd: number;
  readonly buyVolumeUsd: number;
  readonly sellVolumeUsd: number;
  readonly netInflowUsd: number;
  readonly totalTradesSampled: number;
  readonly venueSource?: 'gecko_primary' | 'deepbook_v3' | 'gecko_fallback_pool';
  readonly status?: 'OK' | 'QUIET_ZERO_TRADES' | 'UNINDEXED';
  readonly poolUrl: string;
}

export interface RealInflowLeaderboardResult {
  readonly rows: RealPoolInflowRow[];
  readonly rateLimited: boolean;
  readonly fetchedAtMs: number;
}

export async function fetchGeckoTerminalPoolsLive(
  feed: 'trending_pools' | 'new_pools' | 'top_volume',
  options?: { signal?: AbortSignal; timeoutMs?: number },
): Promise<GeckoScreenerTokenRow[]> {
  const cached = screenerCache.get(feed);
  if (cached && Date.now() - cached.at < GECKO_CACHE_TTL_MS) return cached.data;
  const persisted = readSessionScreenerCache(feed);
  if (persisted) {
    screenerCache.set(feed, persisted);
    return persisted.data;
  }
  if (Date.now() < geckoCooldownUntil) return cached?.data ?? [];

  const endpoint =
    feed === 'top_volume'
      ? `${GECKOTERMINAL_API_BASE}/networks/sui-network/pools?sort=h24_volume_usd_desc&include=base_token,quote_token,dex`
      : `${GECKOTERMINAL_API_BASE}/networks/sui-network/${feed}?include=base_token,quote_token,dex`;

  const { signal, cleanup } = mergeAbort(options?.signal, options?.timeoutMs ?? 8000);
  try {
    let res: Response | null = null;
    let edgeReturnedRateLimit = false;
    if (typeof window !== 'undefined') {
      // Prefer Cloudflare Worker 60s edge cache + coalescing first to prevent browser 429 bursts.
      try {
        const edgeRes = await fetch(`/api/edge/market/gecko-screener?feed=${encodeURIComponent(feed)}`, {
          headers: { Accept: 'application/json' },
          signal,
        });
        if (edgeRes.ok) {
          res = edgeRes;
        } else if (edgeRes.status === 429) {
          edgeReturnedRateLimit = true;
        }
      } catch {
        // Local Vite-only dev without Worker proxy falls back directly below.
      }
    }
    if (edgeReturnedRateLimit) {
      geckoCooldownUntil = Date.now() + GECKO_COOLDOWN_MS;
      return cached?.data ?? [];
    }
    if (!res) {
      res = await fetch(endpoint, {
        headers: { Accept: GECKO_ACCEPT },
        signal,
      });
    }
    if (res.status === 429) {
      geckoCooldownUntil = Date.now() + GECKO_COOLDOWN_MS;
      return cached?.data ?? [];
    }
    if (!res.ok) throw new Error(`GeckoTerminal ${feed} HTTP ${res.status}`);
    const json = (await res.json()) as RawGeckoPoolResponse & { rateLimited?: boolean };
    if (json.rateLimited) {
      geckoCooldownUntil = Date.now() + GECKO_COOLDOWN_MS;
      return cached?.data ?? [];
    }
    const includedTokens = new Map<string, { address: string; name: string; symbol: string; imageUrl?: string }>();
    for (const inc of json.included ?? []) {
      if (inc.type !== 'token' || !inc.id) continue;
      const addr = String(inc.attributes?.address ?? stripNetworkPrefix(inc.id));
      const rawImg = inc.attributes?.image_url;
      const img = rawImg && rawImg.startsWith('https://') ? rawImg : undefined;
      includedTokens.set(inc.id, {
        address: addr,
        name: String(inc.attributes?.name ?? ''),
        symbol: String(inc.attributes?.symbol ?? ''),
        imageUrl: img,
      });
    }

    const byCoin = new Map<string, GeckoScreenerTokenRow>();
    for (const item of json.data ?? []) {
      const a = item.attributes;
      if (!a?.address) continue;
      const baseId = item.relationships?.base_token?.data?.id ?? '';
      const baseTok = includedTokens.get(baseId);
      const coinType = baseTok?.address || stripNetworkPrefix(baseId);
      if (!coinType.includes('::')) continue;
      const norm = normCoinKey(coinType);
      const liq = Math.max(0, Number(a.reserve_in_usd ?? 0) || 0);
      const existing = byCoin.get(norm);
      if (existing && existing.liquidityUsd >= liq) continue;

      const pairName = String(a.name ?? baseTok?.symbol ?? 'POOL');
      const dexId = stripNetworkPrefix(item.relationships?.dex?.data?.id) || 'dex';
      const sym = baseTok?.symbol || pairName.split('/')[0]?.trim() || 'COIN';
      byCoin.set(norm, {
        poolAddress: a.address,
        pairLabel: pairName,
        dexId,
        coinType,
        normalizedCoinType: norm,
        symbol: sym,
        name: baseTok?.name || sym,
        iconUrl: baseTok?.imageUrl,
        priceUsd: Number(a.base_token_price_usd ?? 0) || 0,
        priceChange1h: Number(a.price_change_percentage?.h1 ?? 0) || 0,
        priceChange24h: Number(a.price_change_percentage?.h24 ?? 0) || 0,
        volume24hUsd: Number(a.volume_usd?.h24 ?? 0) || 0,
        liquidityUsd: liq,
        fdvUsd: Number(a.fdv_usd ?? 0) || 0,
        buys24h: Number(a.transactions?.h24?.buys ?? 0) || 0,
        sells24h: Number(a.transactions?.h24?.sells ?? 0) || 0,
        poolCreatedAtIso: a.pool_created_at ?? null,
        poolUrl: `https://www.geckoterminal.com/sui-network/pools/${a.address}`,
      });
    }

    const rows = Array.from(byCoin.values());
    const entry = { at: Date.now(), data: rows };
    screenerCache.set(feed, entry);
    writeSessionScreenerCache(feed, entry);
    return rows;
  } catch {
    geckoCooldownUntil = Date.now() + GECKO_COOLDOWN_MS;
    return cached?.data ?? [];
  } finally {
    cleanup();
  }
}

export async function fetchGeckoTopVolumePoolsLive(options?: {
  signal?: AbortSignal;
  timeoutMs?: number;
}): Promise<GeckoScreenerTokenRow[]> {
  return fetchGeckoTerminalPoolsLive('top_volume', options);
}

const inflowCacheKey = 'glacier-gt-inflow-v1';
let inflowMemCache: { at: number; data: RealInflowLeaderboardResult } | null = null;

/**
 * Computes real executed USD `buyVolumeUsd - sellVolumeUsd` from GeckoTerminal `/trades`
 * across top-volume Sui pools, excluding pure stable-to-stable pools (`USDC/USDT`, `USDSUI/USDC`, etc.).
 * Never invents synthetic inflow approximations.
 */
export async function fetchGeckoRealInflowLeaderboardLive(options?: {
  maxPools?: number;
  signal?: AbortSignal;
}): Promise<RealInflowLeaderboardResult> {
  if (inflowMemCache && Date.now() - inflowMemCache.at < GECKO_CACHE_TTL_MS) {
    return inflowMemCache.data;
  }
  try {
    if (typeof sessionStorage !== 'undefined') {
      const raw = sessionStorage.getItem(inflowCacheKey);
      if (raw) {
        const parsed = JSON.parse(raw) as { at?: number; data?: RealInflowLeaderboardResult };
        if (typeof parsed.at === 'number' && parsed.data && Date.now() - parsed.at < GECKO_CACHE_TTL_MS) {
          inflowMemCache = { at: parsed.at, data: parsed.data };
          return parsed.data;
        }
      }
    }
  } catch {
    // ignore storage errors
  }

  if (Date.now() < geckoCooldownUntil) {
    return inflowMemCache?.data ?? { rows: [], rateLimited: true, fetchedAtMs: Date.now() };
  }

  const maxPools = Math.max(1, Math.min(10, options?.maxPools ?? 8));
  const topPools = await fetchGeckoTopVolumePoolsLive({ signal: options?.signal });
  const eligible = topPools
    .filter((p) => p.volume24hUsd > 0 && !isPureStablePool(p.pairLabel) && !isSpoofedLiquidityPool(p.liquidityUsd, p.volume24hUsd))
    .sort((a, b) => b.volume24hUsd - a.volume24hUsd)
    .slice(0, maxPools);

  if (eligible.length === 0) {
    return {
      rows: [],
      rateLimited: Date.now() < geckoCooldownUntil,
      fetchedAtMs: Date.now(),
    };
  }

  const rows: RealPoolInflowRow[] = [];
  let rateLimited = false;
  const byPool = await fetchPoolInflowBatchLive(
    eligible.map((p) => p.poolAddress),
    { signal: options?.signal, spacingMs: 900 },
  );

  for (const pool of eligible) {
    const snap = byPool.get(pool.poolAddress.toLowerCase());
    if (!snap || snap.totalTradesSampled === 0) {
      if (snap?.rateLimited) rateLimited = true;
      continue;
    }
    rows.push({
      poolAddress: pool.poolAddress,
      pairLabel: pool.pairLabel,
      dexId: pool.dexId,
      coinType: pool.coinType,
      normalizedCoinType: pool.normalizedCoinType,
      symbol: pool.symbol,
      name: pool.name,
      iconUrl: pool.iconUrl,
      volume24hUsd: pool.volume24hUsd,
      buyVolumeUsd: snap.buyVolumeUsd,
      sellVolumeUsd: snap.sellVolumeUsd,
      netInflowUsd: snap.netInflowUsd,
      totalTradesSampled: snap.totalTradesSampled,
      poolUrl: pool.poolUrl,
    });
  }

  rows.sort((a, b) => b.netInflowUsd - a.netInflowUsd);
  const result: RealInflowLeaderboardResult = {
    rows,
    rateLimited,
    fetchedAtMs: Date.now(),
  };
  if (rows.length > 0) {
    const entry = { at: Date.now(), data: result };
    inflowMemCache = entry;
    try {
      if (typeof sessionStorage !== 'undefined') {
        sessionStorage.setItem(inflowCacheKey, JSON.stringify(entry));
      }
    } catch {
      // ignore storage errors
    }
  }
  return result;
}

export async function fetchPoolTapeAndWashAnalysisLive(
  poolAddress: string,
  options?: { coinType?: string; signal?: AbortSignal; timeoutMs?: number },
): Promise<PoolTapeForensicsReport> {
  const cleanPool = poolAddress.trim().toLowerCase();
  const cacheKey = options?.coinType ? `coin:${normCoinKey(options.coinType)}` : `pool:${cleanPool}`;
  const cached = tapeCache.get(cacheKey);
  if (cached && Date.now() - cached.at < (cached.data.live ? GECKO_CACHE_TTL_MS : 60_000)) return cached.data;

  const empty = (
    error: string,
    verdict: PoolFlowVerdict = 'NO_TRADES',
  ): PoolTapeForensicsReport => ({
    live: false,
    tradesLive: false,
    poolAddress: cleanPool,
    totalTrades: 0,
    uniqueWallets: 0,
    buyCount: 0,
    sellCount: 0,
    buyVolumeUsd: 0,
    sellVolumeUsd: 0,
    pingPongWalletCount: 0,
    pingPongVolumeUsd: 0,
    pingPongVolumeSharePct: 0,
    top3WalletVolumeSharePct: 0,
    sameBlockBurstCount: 0,
    maxBuysInSingleBlock: 0,
    whaleBuyUsd: 0,
    whaleSellUsd: 0,
    netWhaleFlowUsd: 0,
    largestTradeUsd: 0,
    flowVerdict: verdict,
    flowSummary: error,
    recentTrades: [],
    candles: [],
    fetchedAtMs: Date.now(),
    error,
  });

  if (!options?.coinType && !/^0x[0-9a-f]{16,64}$/.test(cleanPool)) return empty('No valid pool address.');
  if (Date.now() < geckoCooldownUntil) {
    return empty('GeckoTerminal temporarily rate-limited — direct Sui pool inspection remains live below.', 'RATE_LIMITED');
  }

  const { signal, cleanup } = mergeAbort(options?.signal, options?.timeoutMs ?? 9000);
  try {
    // Skip redundant `/tokens/{ct}/pools` when caller already gave a valid indexed pool address.
    let targetPool = cleanPool;
    if (!/^0x[0-9a-f]{16,64}$/.test(targetPool) && options?.coinType && options.coinType.includes('::')) {
      const poolsRes = await fetch(
        `${GECKOTERMINAL_API_BASE}/networks/sui-network/tokens/${encodeURIComponent(options.coinType.trim())}/pools`,
        { headers: { Accept: GECKO_ACCEPT }, signal },
      ).catch(() => null);
      if (!poolsRes || poolsRes.status === 429) {
        geckoCooldownUntil = Date.now() + GECKO_COOLDOWN_MS;
        return empty('GeckoTerminal temporarily rate-limited — direct Sui pool inspection remains live below.', 'RATE_LIMITED');
      }
      if (poolsRes.ok) {
        const poolsJson = (await poolsRes.json()) as {
          data?: Array<{ attributes?: { address?: string; volume_usd?: { h24?: string | number }; reserve_in_usd?: string | number } }>;
        };
        const ranked = (poolsJson.data ?? [])
          .filter((p) => p.attributes?.address)
          .sort((a, b) => (Number(b.attributes?.volume_usd?.h24 ?? 0) || 0) - (Number(a.attributes?.volume_usd?.h24 ?? 0) || 0));
        if (ranked[0]?.attributes?.address) {
          targetPool = ranked[0].attributes.address.toLowerCase();
        } else {
          const miss = empty('No recent executed trades indexed for this token on GeckoTerminal.');
          tapeCache.set(cacheKey, { at: Date.now(), data: miss });
          return miss;
        }
      } else {
        const miss = empty('GeckoTerminal pool lookup unavailable right now.');
        tapeCache.set(cacheKey, { at: Date.now(), data: miss });
        return miss;
      }
    }

    const fetchTradesViaEdgeOrDirect = async (): Promise<Response | null> => {
      if (typeof window !== 'undefined') {
        try {
          const edgeRes = await fetch(
            `/api/edge/market/pool-trades?poolAddress=${encodeURIComponent(targetPool)}`,
            { headers: { Accept: 'application/json' }, signal },
          );
          if (edgeRes.ok || edgeRes.status === 429) return edgeRes;
        } catch {
          // Vite-only local preview without Worker falls back directly below.
        }
      }
      return fetch(`${GECKOTERMINAL_API_BASE}/networks/sui-network/pools/${targetPool}/trades`, {
        headers: { Accept: GECKO_ACCEPT },
        signal,
      }).catch(() => null);
    };

    const fetchOhlcvViaEdgeOrDirect = async (): Promise<Response | null> => {
      if (typeof window !== 'undefined') {
        try {
          const edgeRes = await fetch(
            `/api/edge/market/pool-ohlcv?poolAddress=${encodeURIComponent(targetPool)}&tf=1h`,
            { headers: { Accept: 'application/json' }, signal },
          );
          if (edgeRes.ok || edgeRes.status === 429) return edgeRes;
        } catch {
          // Vite-only local preview without Worker falls back directly below.
        }
      }
      return fetch(`${GECKOTERMINAL_API_BASE}/networks/sui-network/pools/${targetPool}/ohlcv/hour?limit=24`, {
        headers: { Accept: GECKO_ACCEPT },
        signal,
      }).catch(() => null);
    };

    const [tradesRes, ohlcvRes] = await Promise.all([
      fetchTradesViaEdgeOrDirect(),
      fetchOhlcvViaEdgeOrDirect(),
    ]);

    const tradesJson = tradesRes?.ok
      ? ((await tradesRes.json()) as { data?: RawGeckoTradeItem[]; rateLimited?: boolean })
      : { data: [], rateLimited: tradesRes?.status === 429 };
    const ohlcvJson = ohlcvRes?.ok
      ? ((await ohlcvRes.json()) as { data?: { attributes?: { ohlcv_list?: number[][] } }; rateLimited?: boolean })
      : null;

    const rawList = Array.isArray(tradesJson.data) ? tradesJson.data : [];
    const rawCandles = ohlcvJson?.data?.attributes?.ohlcv_list ?? [];
    const candles: GeckoOhlcvCandle[] = rawCandles
      .filter((c) => Array.isArray(c) && c.length >= 6)
      .map((c) => ({
        timeSec: Number(c[0] ?? 0),
        open: Number(c[1] ?? 0),
        high: Number(c[2] ?? 0),
        low: Number(c[3] ?? 0),
        close: Number(c[4] ?? 0),
        volumeBase: Number(c[5] ?? 0),
      }))
      .sort((a, b) => a.timeSec - b.timeSec);

    const tradesWasRateLimited = tradesRes?.status === 429 || Boolean(tradesJson.rateLimited);
    const ohlcvWasRateLimited = ohlcvRes?.status === 429 || Boolean(ohlcvJson?.rateLimited);
    if (tradesWasRateLimited || ohlcvWasRateLimited || (!tradesRes && !ohlcvRes)) {
      geckoCooldownUntil = Date.now() + GECKO_COOLDOWN_MS;
    }

    if (rawList.length === 0 && candles.length === 0) {
      const rateLimited = tradesWasRateLimited || ohlcvWasRateLimited;
      const miss = empty(
        rateLimited
          ? 'Rate-limited by GeckoTerminal — try again in a few seconds.'
          : 'No recent executed trades indexed for this pool.',
        rateLimited ? 'RATE_LIMITED' : 'NO_TRADES',
      );
      tapeCache.set(cacheKey, { at: Date.now(), data: miss });
      return miss;
    }

    const tradesRateLimited = tradesWasRateLimited || (!tradesRes?.ok && rawList.length === 0);
    if (rawList.length === 0) {
      const report: PoolTapeForensicsReport = {
        ...empty(
          tradesRateLimited
            ? 'Trade tape rate-limited by GeckoTerminal (HTTP 429) — showing 24h candles only; wash-trade stats unavailable.'
            : 'No recent executed trades returned for this pool — wash-trade stats unavailable.',
          tradesRateLimited ? 'RATE_LIMITED' : 'NO_TRADES',
        ),
        live: candles.length > 0,
        tradesLive: false,
        poolAddress: targetPool,
        candles,
      };
      tapeCache.set(cacheKey, { at: Date.now(), data: report });
      return report;
    }

    const analysis = analyzeExecutedPoolTrades(rawList);
    const report: PoolTapeForensicsReport = {
      live: true,
      tradesLive: true,
      poolAddress: targetPool,
      ...analysis,
      candles,
      fetchedAtMs: Date.now(),
    };
    tapeCache.set(cacheKey, { at: Date.now(), data: report });
    return report;
  } catch (err) {
    return empty(err instanceof Error ? err.message : 'Unable to fetch trade tape.');
  } finally {
    cleanup();
  }
}
