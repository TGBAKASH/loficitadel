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
    .slice(0, 14)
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
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(`${base}/orderbook/${encodeURIComponent(safePool)}?level=2&depth=14`, {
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
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(`${INDEXER_BASE[network]}/get_pools`, { signal: controller.signal });
    if (!res.ok) throw new Error(`DeepBook pools HTTP ${res.status}`);
    return (await res.json()) as Array<{ pool_name: string; pool_id: string }>;
  } finally {
    clearTimeout(timer);
  }
}
