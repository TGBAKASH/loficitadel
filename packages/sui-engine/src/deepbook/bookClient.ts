import {
  computeDepthImbalance,
  computeOrderbookSlippage,
  computeSpreadBps,
  createSeededPrng,
} from '@lofi-citadel/math-physics';
import {
  DEEPBOOK_POOLS,
  FOUNDATION_BENCHMARKS,
  type DustCoin,
  type L2BookSnapshot,
  type OrderbookLevel,
  type PtbSimulationReceipt,
  type RouteQuote,
  type TimeScrubFrame,
} from '@lofi-citadel/shared-types';

/**
 * DeepBook v3 Glacier Orderbook Loader, Multi-DEX Route Comparator,
 * Dust-to-$LOFI Forge PTB Simulator, and 24h Replay Slice Generator.
 */

/**
 * Honest empty awaiting-live DeepBook v3 snapshot (zero fake prices / zero PRNG).
 */
export function createEmptyBookSnapshot(poolKey = 'SUI_USDC'): L2BookSnapshot {
  const pool = DEEPBOOK_POOLS.find((p) => p.poolKey === poolKey) ?? DEEPBOOK_POOLS[0]!;
  return {
    poolKey: pool.poolKey,
    baseSymbol: pool.baseSymbol,
    quoteSymbol: pool.quoteSymbol,
    timestampMs: 0,
    midPrice: 0,
    bestBid: 0,
    bestAsk: 0,
    spreadBps: 0,
    bidDepthNotional: 0,
    askDepthNotional: 0,
    bids: [],
    asks: [],
    source: 'deepbook_v3_snapshot',
  };
}

/**
 * @deprecated Legacy seeded PRNG helper (`baseMid = 3.42`) kept solely for unit-test
 * compatibility (`tests/unit/core.test.ts`). Production UI, Markets, Squad, and
 * 3D views use `createEmptyBookSnapshot` + live DeepBook v3 `/orderbook/{pool}`.
 */
export function generateDeepBookSnapshot(
  poolKey = 'LOFI_SUI',
  seedStr = 'lofi-citadel-book-v1',
  timestampMs = Date.now(),
): L2BookSnapshot {
  const pool = DEEPBOOK_POOLS.find((p) => p.poolKey === poolKey) ?? DEEPBOOK_POOLS[0]!;
  const rng = createSeededPrng(`${seedStr}:${poolKey}`);
  const baseMid = poolKey === 'SUI_USDC' ? 3.42 : poolKey === 'DEEP_SUI' ? 0.048 : 0.0185;
  const drift = (rng.next() - 0.5) * 0.06;
  const midPrice = Number((baseMid * (1 + drift)).toFixed(6));

  const levelsCount = 22;
  const bids: OrderbookLevel[] = [];
  const asks: OrderbookLevel[] = [];
  let bidCum = 0;
  let askCum = 0;

  for (let i = 0; i < levelsCount; i += 1) {
    const step = (i + 1) * 0.0022;
    const isBidWhale = i === 6 || i === 13;
    const isAskWhale = i === 5 || i === 15;
    const bPrice = Number((midPrice * (1 - step)).toFixed(6));
    const aPrice = Number((midPrice * (1 + step)).toFixed(6));
    const bQty = Math.round((8_000 + rng.next() * 26_000) * (isBidWhale ? 4.4 : 1));
    const aQty = Math.round((7_500 + rng.next() * 28_000) * (isAskWhale ? 4.2 : 1));
    bidCum += bQty;
    askCum += aQty;

    bids.push({
      price: bPrice,
      quantity: bQty,
      cumulativeQty: bidCum,
      notionalQuote: Number((bQty * bPrice).toFixed(2)),
      isWhaleWall: isBidWhale,
    });
    asks.push({
      price: aPrice,
      quantity: aQty,
      cumulativeQty: askCum,
      notionalQuote: Number((aQty * aPrice).toFixed(2)),
      isWhaleWall: isAskWhale,
    });
  }

  const bestBid = bids[0]?.price ?? midPrice;
  const bestAsk = asks[0]?.price ?? midPrice;
  return {
    poolKey: pool.poolKey,
    baseSymbol: pool.baseSymbol,
    quoteSymbol: pool.quoteSymbol,
    timestampMs,
    midPrice,
    bestBid,
    bestAsk,
    spreadBps: Number(computeSpreadBps(bestBid, bestAsk).toFixed(2)),
    bidDepthNotional: Number(bids.reduce((a, l) => a + l.notionalQuote, 0).toFixed(2)),
    askDepthNotional: Number(asks.reduce((a, l) => a + l.notionalQuote, 0).toFixed(2)),
    bids,
    asks,
    source: 'deepbook_v3_snapshot',
  };
}

export function generate24hDepthReplay(poolKey = 'LOFI_SUI', frameCount = 24): TimeScrubFrame[] {
  const now = Date.now();
  const frames: TimeScrubFrame[] = [];
  for (let i = 0; i < frameCount; i += 1) {
    const ts = now - (frameCount - 1 - i) * 3_600_000;
    frames.push({
      frameIndex: i,
      totalFrames: frameCount,
      timestampMs: ts,
      snapshot: generateDeepBookSnapshot(poolKey, `replay-24h-${i}`, ts),
    });
  }
  return frames;
}

export function compareDexRoutes(
  book: L2BookSnapshot,
  inputAmountBase: number,
): RouteQuote[] {
  const slippage = computeOrderbookSlippage(book.asks, inputAmountBase, book.midPrice, 'buy');
  const baseOut = slippage.filledQuantity > 0 ? slippage.notionalCost : inputAmountBase * book.midPrice;
  const venues: Array<{ venue: RouteQuote['venue']; feeBps: number; rateFactor: number; impactFactor: number; gasMist: number }> = [
    { venue: 'DeepBook v3', feeBps: 5, rateFactor: 1.001, impactFactor: 0.9, gasMist: 2_200_000 },
    { venue: 'Cetus', feeBps: 25, rateFactor: 0.998, impactFactor: 1.05, gasMist: 2_800_000 },
    { venue: 'Turbos', feeBps: 30, rateFactor: 0.995, impactFactor: 1.15, gasMist: 2_950_000 },
    { venue: 'Aftermath', feeBps: 20, rateFactor: 0.999, impactFactor: 0.98, gasMist: 3_400_000 },
    { venue: 'Bluefin', feeBps: 15, rateFactor: 0.997, impactFactor: 1.02, gasMist: 2_600_000 },
  ];

  const rawQuotes = venues.map((v) => {
    const out = baseOut * v.rateFactor * (1 - v.feeBps / 10_000);
    return {
      venue: v.venue,
      poolKey: book.poolKey,
      inputSymbol: book.baseSymbol,
      outputSymbol: book.quoteSymbol,
      inputAmount: inputAmountBase,
      expectedOutput: Number(out.toFixed(4)),
      priceImpactBps: Number((slippage.priceImpactBps * v.impactFactor).toFixed(2)),
      feeBps: v.feeBps,
      gasEstimateMist: v.gasMist,
      effectiveRate: Number((out / Math.max(inputAmountBase, 1e-6)).toFixed(6)),
      isBest: false,
    };
  });

  rawQuotes.sort((a, b) => b.expectedOutput - a.expectedOutput);
  if (rawQuotes[0]) rawQuotes[0].isBest = true;
  return rawQuotes;
}

export function simulateDustForgePtb(
  selectedCoins: readonly DustCoin[],
  waterSplitBps: number,
  suiPriceUsd = 3.42,
): PtbSimulationReceipt {
  const safeSplit = waterSplitBps === 0
    ? 0
    : Math.max(
        FOUNDATION_BENCHMARKS.waterSplitMinBps,
        Math.min(FOUNDATION_BENCHMARKS.waterSplitMaxBps, waterSplitBps),
      );
  const grossUsd = selectedCoins.reduce((a, c) => a + c.estimatedUsdValue, 0);
  const grossLofi = selectedCoins.reduce((a, c) => a + c.estimatedLofiOut, 0);
  const waterUsd = (grossUsd * safeSplit) / 10_000;
  const waterSui = waterUsd / Math.max(0.1, suiPriceUsd);
  const netLofi = grossLofi * (1 - safeSplit / 10_000);
  const litersFunded = Math.round(waterSui * 850);

  const warnings: string[] = [];
  if (selectedCoins.some((c) => c.isSuspicious)) {
    warnings.push('One or more selected dust coins carry spam/zero-liquidity risk flags.');
  }
  if (selectedCoins.length === 0) {
    warnings.push('Select at least one dust coin to build a batch PTB.');
  }

  return {
    simulationId: `sim_${Date.now().toString(36)}`,
    success: selectedCoins.length > 0,
    gasComputationMist: '1800000',
    gasStorageMist: '950000',
    gasRebateMist: '420000',
    totalGasSui: '0.0023',
    balanceChanges: [
      {
        coinType: '0xf22da9a24ad027cccb5f2d496cbe91de953d363513db08a3a734d361c7c17503::LOFI::LOFI',
        symbol: 'LOFI',
        deltaFormatted: `+${netLofi.toFixed(2)} LOFI`,
        deltaRaw: String(Math.round(netLofi * 1e9)),
        isInflow: true,
        usdEstimate: Number((grossUsd - waterUsd).toFixed(2)),
      },
      ...(waterSui > 0
        ? [
            {
              coinType: '0x2::sui::SUI',
              symbol: 'WATER SPLIT',
              deltaFormatted: `-${waterSui.toFixed(4)} SUI → Foundation`,
              deltaRaw: String(Math.round(waterSui * 1e9)),
              isInflow: false,
              usdEstimate: Number(waterUsd.toFixed(2)),
            },
          ]
        : []),
    ],
    createdObjects: 1,
    mutatedObjects: selectedCoins.length,
    deletedObjects: Math.max(0, selectedCoins.length - 1),
    waterDonationSui: Number(waterSui.toFixed(4)),
    estimatedLitersFunded: litersFunded,
    riskWarnings: warnings,
    rawDigestPreview: `dryrun_${selectedCoins.length}_${safeSplit}bps`,
  };
}

export function getBookImbalance(book: L2BookSnapshot): number {
  return Number(computeDepthImbalance(book.bidDepthNotional, book.askDepthNotional).toFixed(3));
}
