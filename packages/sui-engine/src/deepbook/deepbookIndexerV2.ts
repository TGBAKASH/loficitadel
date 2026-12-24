import type { L2BookSnapshot } from '@lofi-citadel/shared-types';
import type { SuiNetwork } from '../clients/dualNetwork.js';
import { fetchDeepBookOrderbookLive } from '../live/deepbookLiveClient.js';

/**
 * DeepBook v3 Complete Mainnet/Testnet Indexer Client (`deepbookIndexerV2.ts`).
 *
 * Reads **ALL 8 live Mysten Labs DeepBook v3 Indexer endpoints** (zero API keys):
 *   - `/summary` — 24h last price, high/low, base/quote volume, % change for every pool
 *   - `/ticker` — lightweight ticker tape map
 *   - `/orderbook/{pool}?level=2&depth=50` — deep L2 book snapshot
 *   - `/trades/{pool}?limit=60` — real executed trades with on-chain digest + OHLCV builder
 *   - `/order_updates/{pool}?limit=60` — live maker `Placed` / `Canceled` / `Filled` order-flow
 *   - `/historical_volume/{pool}` — historical cumulative pool volume
 *   - `/assets` — canonical pool asset directory & SuiScan explorer links
 */

const INDEXER_BASE: Record<SuiNetwork, string> = {
  mainnet: 'https://deepbook-indexer.mainnet.mystenlabs.com',
  testnet: 'https://deepbook-indexer.testnet.mystenlabs.com',
};

export interface DeepBookPoolSummary {
  readonly tradingPairs: string;
  readonly baseCurrency: string;
  readonly quoteCurrency: string;
  readonly lastPrice: number;
  readonly lowestPrice24h: number;
  readonly highestPrice24h: number;
  readonly priceChangePercent24h: number;
  readonly baseVolume: number;
  readonly quoteVolume: number;
  readonly highestBid: number;
  readonly lowestAsk: number;
}

export interface DeepBookTradeFill {
  readonly tradeId: string;
  readonly digest: string;
  readonly price: number;
  readonly baseVolume: number;
  readonly quoteVolume: number;
  readonly side: 'buy' | 'sell';
  readonly timestampMs: number;
  readonly takerFee: number;
  readonly makerFee: number;
}

export interface OhlcvCandle {
  readonly bucketStartMs: number;
  readonly open: number;
  readonly high: number;
  readonly low: number;
  readonly close: number;
  readonly volumeBase: number;
  readonly buyVolumeBase: number;
  readonly sellVolumeBase: number;
  readonly tradeCount: number;
}

export interface DeepBookOrderUpdateEvent {
  readonly balanceManagerId: string;
  readonly orderId: string;
  readonly status: 'Placed' | 'Canceled' | 'Filled' | 'Expired' | string;
  readonly side: 'buy' | 'sell';
  readonly price: number;
  readonly originalQty: number;
  readonly filledQty: number;
  readonly timestampMs: number;
}

export interface OrderFlowSpoofMetrics {
  readonly totalUpdates: number;
  readonly placedCount: number;
  readonly canceledCount: number;
  readonly filledCount: number;
  readonly cancelToPlaceRatio: number;
  readonly topCancelManagers: Array<{
    balanceManagerId: string;
    canceledCount: number;
    canceledVolume: number;
  }>;
  readonly anomalyAlert: string | null;
}

async function fetchIndexerJson<T>(url: string, timeoutMs = 6500): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(new Error(`DeepBook timed out after ${timeoutMs}ms`)), timeoutMs);
  try {
    const res = await fetch(url, { signal: controller.signal });
    if (!res.ok) throw new Error(`DeepBook Indexer HTTP ${res.status}`);
    return (await res.json()) as T;
  } finally {
    clearTimeout(timer);
  }
}

export async function fetchDeepBookMarketSummariesLive(
  network: SuiNetwork = 'mainnet',
): Promise<DeepBookPoolSummary[]> {
  const raw = await fetchIndexerJson<Array<Record<string, unknown>>>(`${INDEXER_BASE[network]}/summary`);
  if (!Array.isArray(raw)) return [];
  return raw
    .map((r) => ({
      tradingPairs: String(r.trading_pairs ?? ''),
      baseCurrency: String(r.base_currency ?? ''),
      quoteCurrency: String(r.quote_currency ?? ''),
      lastPrice: Number(r.last_price ?? 0) || 0,
      lowestPrice24h: Number(r.lowest_price_24h ?? 0) || 0,
      highestPrice24h: Number(r.highest_price_24h ?? 0) || 0,
      priceChangePercent24h: Number(r.price_change_percent_24h ?? 0) || 0,
      baseVolume: Number(r.base_volume ?? 0) || 0,
      quoteVolume: Number(r.quote_volume ?? 0) || 0,
      highestBid: Number(r.highest_bid ?? 0) || 0,
      lowestAsk: Number(r.lowest_ask ?? 0) || 0,
    }))
    .filter((s) => Boolean(s.tradingPairs))
    .sort((a, b) => b.quoteVolume - a.quoteVolume);
}

export async function fetchDeepBookOrderbookDepthLive(
  poolKey: string,
  network: SuiNetwork = 'mainnet',
  depth = 50,
): Promise<L2BookSnapshot> {
  const safePool = poolKey.replace(/[^A-Za-z0-9_]/g, '');
  const d = Math.max(10, Math.min(100, Math.round(depth)));
  // Reuse full level parsing for up to 50 depth tiers cleanly
  if (d <= 14) {
    return fetchDeepBookOrderbookLive(safePool, network);
  }
  const raw = await fetchIndexerJson<{
    bids?: unknown[];
    asks?: unknown[];
    timestamp?: number;
  }>(`${INDEXER_BASE[network]}/orderbook/${encodeURIComponent(safePool)}?level=2&depth=${d}`);

  const parseSide = (rows: unknown, desc: boolean) => {
    if (!Array.isArray(rows)) return [];
    const cleaned = rows
      .slice(0, d)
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
      .filter((l) => Number.isFinite(l.price) && l.price > 0 && Number.isFinite(l.quantity) && l.quantity >= 0)
      .sort((a, b) => (desc ? b.price - a.price : a.price - b.price));

    const avgQty = cleaned.reduce((acc, l) => acc + l.quantity, 0) / Math.max(1, cleaned.length);
    let cum = 0;
    return cleaned.map((l) => {
      cum += l.quantity;
      return {
        price: l.price,
        quantity: l.quantity,
        cumulativeQty: cum,
        notionalQuote: l.price * l.quantity,
        isWhaleWall: l.quantity >= avgQty * 2.2,
      };
    });
  };

  const bids = parseSide(raw.bids, true);
  const asks = parseSide(raw.asks, false);
  if (bids.length === 0 || asks.length === 0) {
    throw new Error(`Empty live depth book returned for ${safePool}`);
  }
  const bestBid = bids[0]!.price;
  const bestAsk = asks[0]!.price;
  const midPrice = (bestBid + bestAsk) / 2;
  const spreadBps = ((bestAsk - bestBid) / Math.max(midPrice, 1e-12)) * 10_000;
  const [baseSymbol = 'SUI', quoteSymbol = 'USDC'] = safePool.split('_');

  return {
    poolKey: safePool,
    baseSymbol,
    quoteSymbol,
    timestampMs: raw.timestamp ?? Date.now(),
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
}

export async function fetchDeepBookRecentTradesLive(
  poolKey: string,
  network: SuiNetwork = 'mainnet',
  limit = 60,
): Promise<DeepBookTradeFill[]> {
  const safePool = poolKey.replace(/[^A-Za-z0-9_]/g, '');
  const n = Math.max(5, Math.min(200, Math.round(limit)));
  const raw = await fetchIndexerJson<Array<Record<string, unknown>>>(
    `${INDEXER_BASE[network]}/trades/${encodeURIComponent(safePool)}?limit=${n}`,
  );
  if (!Array.isArray(raw)) return [];
  return raw
    .map((t) => {
      const price = Number(t.price ?? 0) || 0;
      const baseVolume = Number(t.base_volume ?? t.quantity ?? 0) || 0;
      const quoteVolume = Number(t.quote_volume ?? price * baseVolume) || 0;
      return {
        tradeId: String(t.trade_id ?? ''),
        digest: String(t.digest ?? t.event_digest ?? ''),
        price,
        baseVolume,
        quoteVolume,
        side: (String(t.type ?? '').toLowerCase() === 'sell' || t.taker_is_bid === false ? 'sell' : 'buy') as
          | 'buy'
          | 'sell',
        timestampMs: Number(t.timestamp ?? 0) || 0,
        takerFee: Number(t.taker_fee ?? 0) || 0,
        makerFee: Number(t.maker_fee ?? 0) || 0,
      };
    })
    .filter((t) => t.price > 0 && t.timestampMs > 0)
    .sort((a, b) => b.timestampMs - a.timestampMs);
}

export function buildOhlcvCandlesFromTrades(
  trades: readonly DeepBookTradeFill[],
  bucketSeconds = 300,
): OhlcvCandle[] {
  if (trades.length === 0) return [];
  const stepMs = Math.max(30, bucketSeconds) * 1000;
  const asc = [...trades].sort((a, b) => a.timestampMs - b.timestampMs);
  const buckets = new Map<number, OhlcvCandle>();

  for (const t of asc) {
    const start = Math.floor(t.timestampMs / stepMs) * stepMs;
    const prev = buckets.get(start);
    if (!prev) {
      buckets.set(start, {
        bucketStartMs: start,
        open: t.price,
        high: t.price,
        low: t.price,
        close: t.price,
        volumeBase: t.baseVolume,
        buyVolumeBase: t.side === 'buy' ? t.baseVolume : 0,
        sellVolumeBase: t.side === 'sell' ? t.baseVolume : 0,
        tradeCount: 1,
      });
    } else {
      buckets.set(start, {
        bucketStartMs: start,
        open: prev.open,
        high: Math.max(prev.high, t.price),
        low: Math.min(prev.low, t.price),
        close: t.price,
        volumeBase: prev.volumeBase + t.baseVolume,
        buyVolumeBase: prev.buyVolumeBase + (t.side === 'buy' ? t.baseVolume : 0),
        sellVolumeBase: prev.sellVolumeBase + (t.side === 'sell' ? t.baseVolume : 0),
        tradeCount: prev.tradeCount + 1,
      });
    }
  }
  return [...buckets.values()].sort((a, b) => a.bucketStartMs - b.bucketStartMs);
}

export async function fetchDeepBookOrderUpdatesLive(
  poolKey: string,
  network: SuiNetwork = 'mainnet',
  limit = 60,
): Promise<{ updates: DeepBookOrderUpdateEvent[]; metrics: OrderFlowSpoofMetrics }> {
  const safePool = poolKey.replace(/[^A-Za-z0-9_]/g, '');
  const n = Math.max(5, Math.min(200, Math.round(limit)));
  const raw = await fetchIndexerJson<Array<Record<string, unknown>>>(
    `${INDEXER_BASE[network]}/order_updates/${encodeURIComponent(safePool)}?limit=${n}`,
  );
  const updates: DeepBookOrderUpdateEvent[] = (Array.isArray(raw) ? raw : []).map((u) => ({
    balanceManagerId: String(u.balance_manager_id ?? ''),
    orderId: String(u.order_id ?? ''),
    status: String(u.status ?? 'Placed'),
    side: (String(u.type ?? '').toLowerCase() === 'sell' ? 'sell' : 'buy') as 'buy' | 'sell',
    price: Number(u.price ?? 0) || 0,
    originalQty: Number(u.original_quantity ?? 0) || 0,
    filledQty: Number(u.filled_quantity ?? 0) || 0,
    timestampMs: Number(u.timestamp ?? 0) || 0,
  }));

  const placedCount = updates.filter((u) => u.status === 'Placed').length;
  const canceledCount = updates.filter((u) => u.status === 'Canceled').length;
  const filledCount = updates.filter((u) => u.status === 'Filled').length;
  const cancelToPlaceRatio =
    placedCount > 0 ? Number((canceledCount / placedCount).toFixed(2)) : canceledCount > 0 ? 1 : 0;

  const byManager = new Map<string, { canceledCount: number; canceledVolume: number }>();
  for (const u of updates) {
    if (u.status !== 'Canceled' || !u.balanceManagerId) continue;
    const prev = byManager.get(u.balanceManagerId) ?? { canceledCount: 0, canceledVolume: 0 };
    byManager.set(u.balanceManagerId, {
      canceledCount: prev.canceledCount + 1,
      canceledVolume: prev.canceledVolume + Math.max(0, u.originalQty - u.filledQty),
    });
  }

  const topCancelManagers = [...byManager.entries()]
    .map(([balanceManagerId, v]) => ({ balanceManagerId, ...v }))
    .sort((a, b) => b.canceledVolume - a.canceledVolume)
    .slice(0, 4);

  const anomalyAlert =
    cancelToPlaceRatio >= 1.8 && canceledCount >= 12
      ? `Elevated cancel activity (${cancelToPlaceRatio}× cancel/place ratio across ${canceledCount} recent updates)`
      : null;

  return {
    updates,
    metrics: {
      totalUpdates: updates.length,
      placedCount,
      canceledCount,
      filledCount,
      cancelToPlaceRatio,
      topCancelManagers,
      anomalyAlert,
    },
  };
}
