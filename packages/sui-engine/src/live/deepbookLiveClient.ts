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
): Promise<L2BookSnapshot> {
  const safePool = poolKey.replace(/[^A-Za-z0-9_]/g, '');
  const base = INDEXER_BASE[network];
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(new Error(`DeepBook timed out after ${timeoutMs}ms`)), timeoutMs);
  try {
    const res = await fetch(`${base}/orderbook/${encodeURIComponent(safePool)}?level=2&depth=50`, {
      signal: controller.signal,
    });
    if (!res.ok) throw new Error(`DeepBook indexer HTTP ${res.status}`);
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
    return {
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
  } finally {
    clearTimeout(timer);
  }
}

export async function fetchDeepBookPoolsLive(network: SuiNetwork = 'mainnet', timeoutMs = 5500) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(new Error(`DeepBook pools timed out after ${timeoutMs}ms`)), timeoutMs);
  try {
    const res = await fetch(`${INDEXER_BASE[network]}/get_pools`, { signal: controller.signal });
    if (!res.ok) throw new Error(`DeepBook pools HTTP ${res.status}`);
    return (await res.json()) as Array<{ pool_name: string; pool_id: string; base_asset_decimals?: number; quote_asset_decimals?: number }>;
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
