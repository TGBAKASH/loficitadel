import type { L2BookSnapshot, OrderbookLevel } from '@lofi-citadel/shared-types';
import type { SuiNetwork } from '../clients/dualNetwork.js';

/**
 * Live DeepBook v3 Indexer Client (`deepbookLiveClient.ts`):
 * Reads real CLOB orderbook & pool listings from official Mysten Labs indexers.
 */

const INDEXER_BASE: Record<SuiNetwork, string> = {
  mainnet: 'https://deepbook-indexer.mainnet.mystenlabs.com',
  testnet: 'https://deepbook-indexer.testnet.mystenlabs.com',
};

const DB_BOOK_FRESH_MS = 4_000;
const DB_BOOK_STALE_MAX_MS = 15 * 60_000;
const DB_POOLS_FRESH_MS = 5 * 60_000;
const DB_POOLS_STALE_MAX_MS = 24 * 3_600_000;
const DB_5XX_THRESHOLD = 3;
const DB_5XX_WINDOW_MS = 60_000;
const DB_DEFAULT_COOLDOWN_MS = 25_000;

export type DeepBookPoolInfo = {
  pool_name: string;
  pool_id: string;
  base_asset_decimals?: number;
  quote_asset_decimals?: number;
  base_asset_id?: string;
  quote_asset_id?: string;
};

export interface DeepBookOrderbookWithMeta extends L2BookSnapshot {
  readonly stale?: boolean;
  readonly asOfIso?: string;
  readonly rateLimited?: boolean;
}

const dbBookCache = new Map<string, { at: number; asOfIso: string; data: L2BookSnapshot }>();
const dbPoolsCache = new Map<SuiNetwork, { at: number; asOfIso: string; data: DeepBookPoolInfo[] }>();
let dbCooldownUntilMs = 0;
let dbConsecutiveErrors = 0;
let dbLastErrorAtMs = 0;

function parseDbRetryAfterMs(res: Response | null): number {
  const raw = res?.headers.get('Retry-After')?.trim();
  const n = raw ? Number(raw) : Number.NaN;
  if (Number.isFinite(n) && n > 0) return Math.min(120_000, Math.max(10_000, Math.ceil(n) * 1000));
  return DB_DEFAULT_COOLDOWN_MS;
}

function recordDbFailure(status: number, res: Response | null): void {
  const now = Date.now();
  if (status === 429) {
    dbCooldownUntilMs = now + parseDbRetryAfterMs(res);
    return;
  }
  dbConsecutiveErrors = now - dbLastErrorAtMs <= DB_5XX_WINDOW_MS ? dbConsecutiveErrors + 1 : 1;
  dbLastErrorAtMs = now;
  if (dbConsecutiveErrors >= DB_5XX_THRESHOLD) {
    dbCooldownUntilMs = now + DB_DEFAULT_COOLDOWN_MS;
  }
}

function recordDbSuccess(): void {
  dbConsecutiveErrors = 0;
}

export function getDeepBookRateLimitStatus(): {
  isRateLimited: boolean;
  cooldownUntilMs: number;
  cachedOrderbooks: number;
} {
  return {
    isRateLimited: Date.now() < dbCooldownUntilMs,
    cooldownUntilMs: dbCooldownUntilMs,
    cachedOrderbooks: dbBookCache.size,
  };
}

function parseLevels(rows: unknown, descending: boolean): OrderbookLevel[] {
  if (!Array.isArray(rows)) return [];
  const parsed = rows
    .slice(0, 50)
    .map((entry) => {
      if (Array.isArray(entry) && entry.length >= 2) {
        return { price: Number(entry[0]), quantity: Number(entry[1]) };
      }
      if (entry && typeof entry === 'object') {
        const obj = entry as { price?: unknown; quantity?: unknown };
        return { price: Number(obj.price), quantity: Number(obj.quantity) };
      }
      return { price: 0, quantity: 0 };
    })
    .filter((l) => Number.isFinite(l.price) && l.price > 0 && Number.isFinite(l.quantity) && l.quantity >= 0);

  parsed.sort((a, b) => (descending ? b.price - a.price : a.price - b.price));
  const avgQty = parsed.reduce((acc, l) => acc + l.quantity, 0) / Math.max(1, parsed.length);
  let cum = 0;
  return parsed.map((l) => {
    cum += l.quantity;
    return {
      price: l.price,
      quantity: l.quantity,
      cumulativeQty: cum,
      notionalQuote: l.price * l.quantity,
      isWhaleWall: l.quantity >= avgQty * 2.2,
    };
  });
}

export async function fetchDeepBookOrderbookLive(
  poolKey: string,
  network: SuiNetwork = 'mainnet',
  timeoutMs = 5500,
): Promise<DeepBookOrderbookWithMeta> {
  const safePool = poolKey.replace(/[^A-Za-z0-9_]/g, '');
  const cacheKey = `${network}:${safePool.toUpperCase()}`;
  const cached = dbBookCache.get(cacheKey);
  if (cached && Date.now() - cached.at < DB_BOOK_FRESH_MS) {
    return { ...cached.data, stale: false, asOfIso: cached.asOfIso };
  }
  const hasUsableStale = Boolean(cached && Date.now() - cached.at < DB_BOOK_STALE_MAX_MS);
  if (Date.now() < dbCooldownUntilMs) {
    if (hasUsableStale) {
      return { ...cached!.data, stale: true, asOfIso: cached!.asOfIso, rateLimited: true };
    }
    throw new Error(`DeepBook indexer cooling down after rate limit for ${safePool}`);
  }

  const base = INDEXER_BASE[network];
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(new Error(`DeepBook timed out after ${timeoutMs}ms`)), timeoutMs);
  try {
    const res = await fetch(`${base}/orderbook/${encodeURIComponent(safePool)}?level=2&depth=50`, {
      signal: controller.signal,
    });
    if (res.status === 429 || res.status >= 500) {
      recordDbFailure(res.status, res);
      if (hasUsableStale) {
        return { ...cached!.data, stale: true, asOfIso: cached!.asOfIso, rateLimited: res.status === 429 };
      }
      throw new Error(`DeepBook indexer HTTP ${res.status}`);
    }
    if (!res.ok) throw new Error(`DeepBook indexer HTTP ${res.status}`);
    recordDbSuccess();
    const data = (await res.json()) as {
      bids?: unknown[];
      asks?: unknown[];
      timestamp?: number;
    };
    const bids = parseLevels(data.bids, true);
    const asks = parseLevels(data.asks, false);
    if (bids.length === 0 || asks.length === 0) {
      throw new Error(`Empty live orderbook returned for ${safePool}`);
    }
    const bestBid = bids[0]!.price;
    const bestAsk = asks[0]!.price;
    const midPrice = (bestBid + bestAsk) / 2;
    const spreadBps = ((bestAsk - bestBid) / Math.max(midPrice, 1e-12)) * 10_000;
    const [baseSymbol = 'LOFI', quoteSymbol = 'SUI'] = safePool.split('_');
    const asOfIso = new Date().toISOString();
    const snap: L2BookSnapshot = {
      poolKey: safePool,
      baseSymbol,
      quoteSymbol,
      timestampMs: data.timestamp ?? Date.now(),
      midPrice,
      bestBid,
      bestAsk,
      spreadBps: Math.max(0, Number(spreadBps.toFixed(2))),
      bidDepthNotional: bids.reduce((a, b) => a + b.notionalQuote, 0),
      askDepthNotional: asks.reduce((a, b) => a + b.notionalQuote, 0),
      bids,
      asks,
      source: 'deepbook_v3_live',
    };
    dbBookCache.set(cacheKey, { at: Date.now(), asOfIso, data: snap });
    return { ...snap, stale: false, asOfIso };
  } catch (err) {
    recordDbFailure(0, null);
    if (hasUsableStale) {
      return { ...cached!.data, stale: true, asOfIso: cached!.asOfIso };
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

export async function fetchDeepBookPoolsLive(network: SuiNetwork = 'mainnet', timeoutMs = 5500): Promise<DeepBookPoolInfo[]> {
  const cached = dbPoolsCache.get(network);
  if (cached && Date.now() - cached.at < DB_POOLS_FRESH_MS) return cached.data;
  const hasUsableStale = Boolean(cached && Date.now() - cached.at < DB_POOLS_STALE_MAX_MS);

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(new Error(`DeepBook pools timed out after ${timeoutMs}ms`)), timeoutMs);
  try {
    let res: Response | null = null;
    // On browser Mainnet calls, try cached Edge Worker route first to shield Mysten rate limits.
    if (network === 'mainnet' && typeof window !== 'undefined') {
      res = await fetch('/api/edge/deepbook/pools', { signal: controller.signal }).catch(() => null);
      if (res && !res.ok) res = null;
    }
    if (!res && Date.now() >= dbCooldownUntilMs) {
      res = await fetch(`${INDEXER_BASE[network]}/get_pools`, { signal: controller.signal }).catch(() => null);
      if (res && (res.status === 429 || res.status >= 500)) {
        recordDbFailure(res.status, res);
        res = null;
      } else if (res && res.ok) {
        recordDbSuccess();
      }
    }
    if (!res || !res.ok) {
      if (hasUsableStale) return cached!.data;
      throw new Error(`DeepBook pools HTTP ${res?.status ?? 0}`);
    }
    const list = (await res.json()) as DeepBookPoolInfo[];
    if (Array.isArray(list) && list.length > 0) {
      dbPoolsCache.set(network, { at: Date.now(), asOfIso: res.headers.get('X-Glacier-As-Of') ?? new Date().toISOString(), data: list });
    }
    return list;
  } catch (err) {
    if (hasUsableStale) return cached!.data;
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

export interface OrderbookFillSimulation {
  readonly side: 'buy' | 'sell';
  readonly requestedQty: number;
  readonly filledQty: number;
  readonly unfilledQty: number;
  readonly isComplete: boolean;
  readonly avgFillPrice: number;
  readonly worstFillPrice: number;
  readonly quoteTotal: number;
  readonly midPrice: number;
  readonly slippagePct: number;
  readonly slippageBps: number;
  readonly levelsConsumed: number;
}

/**
 * Pure L2 orderbook walking simulator (`simulateOrderbookFill`).
 * Walks real bid/ask levels sequentially to compute exact weighted-average fill price,
 * slippage vs mid (bps & %), total quote spent/received, and levels consumed.
 */
export function simulateOrderbookFill(
  book: L2BookSnapshot,
  side: 'buy' | 'sell',
  requestedQty: number,
): OrderbookFillSimulation {
  const levels = side === 'buy' ? book.asks : book.bids;
  const qtyTarget = Number.isFinite(requestedQty) && requestedQty > 0 ? requestedQty : 0;
  let remaining = qtyTarget;
  let filled = 0;
  let quoteTotal = 0;
  let worstPrice = 0;
  let levelsConsumed = 0;

  for (const lvl of levels) {
    if (remaining <= 0) break;
    if (lvl.quantity <= 0 || lvl.price <= 0) continue;
    const take = Math.min(remaining, lvl.quantity);
    filled += take;
    quoteTotal += take * lvl.price;
    remaining -= take;
    worstPrice = lvl.price;
    levelsConsumed += 1;
  }

  const avgFillPrice = filled > 0 ? quoteTotal / filled : 0;
  const mid = book.midPrice > 0 ? book.midPrice : avgFillPrice;
  const rawSlippagePct =
    mid > 0 && filled > 0
      ? side === 'buy'
        ? Math.max(0, ((avgFillPrice - mid) / mid) * 100)
        : Math.max(0, ((mid - avgFillPrice) / mid) * 100)
      : 0;

  return {
    side,
    requestedQty: qtyTarget,
    filledQty: Number(filled.toFixed(6)),
    unfilledQty: Number(Math.max(0, qtyTarget - filled).toFixed(6)),
    isComplete: qtyTarget > 0 && remaining <= 1e-9,
    avgFillPrice: Number(avgFillPrice.toFixed(6)),
    worstFillPrice: Number(worstPrice.toFixed(6)),
    quoteTotal: Number(quoteTotal.toFixed(6)),
    midPrice: mid,
    slippagePct: Number(rawSlippagePct.toFixed(3)),
    slippageBps: Number((rawSlippagePct * 100).toFixed(1)),
    levelsConsumed,
  };
}
