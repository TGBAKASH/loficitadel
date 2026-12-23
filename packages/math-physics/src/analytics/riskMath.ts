/**
 * Quantitative Risk, Concentration, Byte-Entropy & Orderbook Slippage Math (`riskMath.ts`).
 */

export interface EntropyReport {
  shannonBitsPerByte: number;
  normalizedEntropy: number;
  buckets64: number[];
  chiSquareUniformity: number;
  uniqueBytes: number;
  zeroByteRatio: number;
}

export interface SlippageResult {
  filledQuantity: number;
  unfilledQuantity: number;
  notionalCost: number;
  averageExecutionPrice: number;
  referenceMidPrice: number;
  slippageBps: number;
  priceImpactBps: number;
}

export function computeGiniCoefficient(balances: readonly number[]): number {
  const clean = balances.filter((b) => Number.isFinite(b) && b > 0).sort((a, b) => a - b);
  const n = clean.length;
  if (n === 0) return 0;
  let sum = 0;
  let weightedSum = 0;
  for (let i = 0; i < n; i += 1) {
    const val = clean[i] ?? 0;
    sum += val;
    weightedSum += (i + 1) * val;
  }
  if (sum <= 0) return 0;
  const gini = (2 * weightedSum) / (n * sum) - (n + 1) / n;
  return Math.max(0, Math.min(1, gini));
}

/**
 * Herfindahl-Hirschman Index on a 0..10,000 scale:
 *  - < 1,500: well-distributed
 *  - 1,500..2,500: moderately concentrated
 *  - > 2,500: highly concentrated
 */
export function computeHHI(balances: readonly number[]): number {
  const clean = balances.filter((b) => Number.isFinite(b) && b > 0);
  const total = clean.reduce((acc, v) => acc + v, 0);
  if (total <= 0) return 0;
  let hhi = 0;
  for (const val of clean) {
    const sharePct = (val / total) * 100;
    hhi += sharePct * sharePct;
  }
  return Math.max(0, Math.min(10000, hhi));
}

export function computeTopNSharePct(balances: readonly number[], n = 10): number {
  const sorted = balances.filter((b) => Number.isFinite(b) && b > 0).sort((a, b) => b - a);
  const total = sorted.reduce((acc, v) => acc + v, 0);
  if (total <= 0) return 0;
  const top = sorted.slice(0, n).reduce((acc, v) => acc + v, 0);
  return Math.max(0, Math.min(100, (top / total) * 100));
}

export function computeByteEntropy(bytes: Uint8Array): EntropyReport {
  const hist256 = new Float64Array(256);
  const hist64 = new Float64Array(64);
  const len = bytes.length;
  if (len === 0) {
    return {
      shannonBitsPerByte: 0,
      normalizedEntropy: 0,
      buckets64: new Array(64).fill(0),
      chiSquareUniformity: 0,
      uniqueBytes: 0,
      zeroByteRatio: 0,
    };
  }

  for (let i = 0; i < len; i += 1) {
    const b = bytes[i] ?? 0;
    hist256[b] = (hist256[b] ?? 0) + 1;
    const bucket = b >> 2;
    hist64[bucket] = (hist64[bucket] ?? 0) + 1;
  }

  let shannon = 0;
  let unique = 0;
  const expected = len / 256;
  let chiSq = 0;

  for (let i = 0; i < 256; i += 1) {
    const c = hist256[i] ?? 0;
    if (c > 0) {
      unique += 1;
      const p = c / len;
      shannon -= p * Math.log2(p);
    }
    const diff = c - expected;
    chiSq += (diff * diff) / expected;
  }

  let maxBucket = 1;
  for (let i = 0; i < 64; i += 1) {
    maxBucket = Math.max(maxBucket, hist64[i] ?? 0);
  }
  const buckets64 = Array.from(hist64, (v) => v / maxBucket);

  return {
    shannonBitsPerByte: shannon,
    normalizedEntropy: Math.max(0, Math.min(1, shannon / 8)),
    buckets64,
    chiSquareUniformity: chiSq,
    uniqueBytes: unique,
    zeroByteRatio: (hist256[0] ?? 0) / len,
  };
}

export function computeSpreadBps(bestBid: number, bestAsk: number): number {
  if (bestBid <= 0 || bestAsk <= 0 || bestAsk < bestBid) return 0;
  const mid = (bestBid + bestAsk) * 0.5;
  return ((bestAsk - bestBid) / mid) * 10_000;
}

export function computeOrderbookSlippage(
  levels: readonly { price: number; quantity: number }[],
  orderQuantity: number,
  referenceMidPrice: number,
  side: 'buy' | 'sell',
): SlippageResult {
  if (orderQuantity <= 0 || referenceMidPrice <= 0 || levels.length === 0) {
    return {
      filledQuantity: 0,
      unfilledQuantity: Math.max(0, orderQuantity),
      notionalCost: 0,
      averageExecutionPrice: referenceMidPrice,
      referenceMidPrice,
      slippageBps: 0,
      priceImpactBps: 0,
    };
  }

  let remaining = orderQuantity;
  let filled = 0;
  let notional = 0;
  let worstPrice = levels[0]?.price ?? referenceMidPrice;

  for (const level of levels) {
    if (remaining <= 0) break;
    const take = Math.min(remaining, Math.max(0, level.quantity));
    notional += take * level.price;
    filled += take;
    remaining -= take;
    worstPrice = level.price;
  }

  const avgPrice = filled > 0 ? notional / filled : referenceMidPrice;
  const slippageRaw =
    side === 'buy'
      ? (avgPrice - referenceMidPrice) / referenceMidPrice
      : (referenceMidPrice - avgPrice) / referenceMidPrice;
  const impactRaw =
    side === 'buy'
      ? (worstPrice - referenceMidPrice) / referenceMidPrice
      : (referenceMidPrice - worstPrice) / referenceMidPrice;

  return {
    filledQuantity: filled,
    unfilledQuantity: Math.max(0, remaining),
    notionalCost: notional,
    averageExecutionPrice: avgPrice,
    referenceMidPrice,
    slippageBps: Math.max(0, slippageRaw * 10_000),
    priceImpactBps: Math.max(0, impactRaw * 10_000),
  };
}

export function computeVwap(levels: readonly { price: number; quantity: number }[]): number {
  let notional = 0;
  let totalQty = 0;
  for (const l of levels) {
    if (l.quantity <= 0 || l.price <= 0) continue;
    notional += l.price * l.quantity;
    totalQty += l.quantity;
  }
  return totalQty > 0 ? notional / totalQty : 0;
}

export function computeDepthImbalance(
  bidNotional: number,
  askNotional: number,
): number {
  const sum = bidNotional + askNotional;
  if (sum <= 0) return 0;
  return (bidNotional - askNotional) / sum;
}
