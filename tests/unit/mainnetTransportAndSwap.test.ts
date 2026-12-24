import { describe, expect, it } from 'vitest';
import {
  DEEP_MAINNET_TYPE,
  LOFI_COIN_TYPE,
  LOFI_FOUNDATION_TREASURY,
  SUI_COIN_TYPE,
  USDC_MAINNET_TYPE,
} from '@lofi-citadel/shared-types';
import {
  BLUB_MAINNET_TYPE,
  FUD_MAINNET_TYPE,
  SUPPORTED_SWAP_TOKENS,
  analyzeSwapExecutionRisk,
  buildOhlcvCandlesFromTrades,
  compileAndSimulateSwapPtb,
  fetchChainHeartbeatLive,
  fetchDeepBookMarketSummariesLive,
  fetchDeepBookOrderUpdatesLive,
  fetchDeepBookRecentTradesLive,
  fetchMultiDexRoutesLive,
  getCoinMetadataLive,
  normalizeCoinTypeLookupKey,
  resolveAddressOrSuins,
  selectCoinsForAmount,
  type DeepBookTradeFill,
  type WalletCoinInventory,
} from '@lofi-citadel/sui-engine';

const runLive = process.env.RUN_LIVE_TESTS === '1';

describe('Phase 1 & 2 — Sui Transport, Metadata, Coin Selection & Execution Advisor', () => {
  it('resolves exact seeded coin decimals including 2-decimal BLUB and 5-decimal FUD (never hardcoding 9)', async () => {
    const blub = await getCoinMetadataLive(BLUB_MAINNET_TYPE, 'mainnet');
    const fud = await getCoinMetadataLive(FUD_MAINNET_TYPE, 'mainnet');
    const usdc = await getCoinMetadataLive(USDC_MAINNET_TYPE, 'mainnet');
    const deep = await getCoinMetadataLive(DEEP_MAINNET_TYPE, 'mainnet');
    const lofi = await getCoinMetadataLive(LOFI_COIN_TYPE, 'mainnet');

    expect(blub.decimals).toBe(2);
    expect(fud.decimals).toBe(5);
    expect(usdc.decimals).toBe(6);
    expect(deep.decimals).toBe(6);
    expect(lofi.decimals).toBe(9);
  });

  it('selects optimal single coin or aggregates dust without exhausting gas reserve', () => {
    const inv: WalletCoinInventory = {
      address: '0x1',
      network: 'mainnet',
      totalBalanceByType: new Map([
        [normalizeCoinTypeLookupKey(SUI_COIN_TYPE), 5_500_000_000n],
        [normalizeCoinTypeLookupKey(USDC_MAINNET_TYPE), 12_000_000n],
      ]),
      coinsByType: new Map([
        [
          normalizeCoinTypeLookupKey(SUI_COIN_TYPE),
          [
            { objectId: '0xbig', version: '1', digest: 'd1', coinType: SUI_COIN_TYPE, balanceRaw: 4_000_000_000n, storageRebateMist: 980_000n },
            { objectId: '0xmed', version: '1', digest: 'd2', coinType: SUI_COIN_TYPE, balanceRaw: 1_500_000_000n, storageRebateMist: 980_000n },
          ],
        ],
        [
          normalizeCoinTypeLookupKey(USDC_MAINNET_TYPE),
          [
            { objectId: '0xu1', version: '1', digest: 'd3', coinType: USDC_MAINNET_TYPE, balanceRaw: 7_000_000n, storageRebateMist: 980_000n },
            { objectId: '0xu2', version: '1', digest: 'd4', coinType: USDC_MAINNET_TYPE, balanceRaw: 5_000_000n, storageRebateMist: 980_000n },
          ],
        ],
      ]),
      totalObjectsRead: 4,
      truncated: false,
    };

    const suiPlan = selectCoinsForAmount(inv, SUI_COIN_TYPE, 1_000_000_000n, 200_000_000n);
    expect(suiPlan.sufficient).toBe(true);
    expect(suiPlan.selectedCoins).toHaveLength(1);
    expect(suiPlan.selectedCoins[0]?.objectId).toBe('0xmed');

    const usdcPlan = selectCoinsForAmount(inv, USDC_MAINNET_TYPE, 10_000_000n);
    expect(usdcPlan.sufficient).toBe(true);
    expect(usdcPlan.selectedCoins).toHaveLength(2);
    expect(usdcPlan.totalSelectedRaw).toBe(12_000_000n);
  });

  it('aggregates executed DeepBook trades into ascending OHLCV buckets cleanly', () => {
    const trades: DeepBookTradeFill[] = [
      { tradeId: '3', digest: 'd3', price: 3.55, baseVolume: 100, quoteVolume: 355, side: 'buy', timestampMs: 1_700_000_360_000, takerFee: 0.1, makerFee: 0 },
      { tradeId: '1', digest: 'd1', price: 3.40, baseVolume: 200, quoteVolume: 680, side: 'buy', timestampMs: 1_700_000_010_000, takerFee: 0.2, makerFee: 0 },
      { tradeId: '2', digest: 'd2', price: 3.62, baseVolume: 50, quoteVolume: 181, side: 'sell', timestampMs: 1_700_000_040_000, takerFee: 0.1, makerFee: 0 },
    ];
    const candles = buildOhlcvCandlesFromTrades(trades, 300);
    expect(candles).toHaveLength(2);
    expect(candles[0]?.open).toBe(3.40);
    expect(candles[0]?.high).toBe(3.62);
    expect(candles[0]?.close).toBe(3.62);
    expect(candles[0]?.buyVolumeBase).toBe(200);
    expect(candles[0]?.sellVolumeBase).toBe(50);
    expect(candles[1]?.open).toBe(3.55);
  });

  it('recommends split tranches when size vs liquidity ratio exceeds 5%', () => {
    const advisory = analyzeSwapExecutionRisk({
      route: {
        ok: true,
        live: true,
        dataOrigin: 'LIVE_MAINNET',
        from: SUPPORTED_SWAP_TOKENS[0]!,
        to: SUPPORTED_SWAP_TOKENS[3]!,
        amountIn: 5000,
        amountInRaw: '5000000000000',
        bestVenue: 'Aftermath SOR',
        bestAmountOut: 1000000,
        worstAmountOut: 950000,
        spreadSavingsPct: 5.2,
        spreadSavingsOut: 50000,
        crossAggregatorDeltaPct: 0.4,
        anomalyWarning: null,
        quotes: [],
        queriedAtMs: Date.now(),
      },
      tradeUsd: 15_000,
      totalPoolLiquidityUsd: 90_000,
      hasDeepBookDirectPool: false,
    });
    expect(advisory.executionStyle).toBe('split_tranches');
    expect(advisory.recommendedSlippageBps).toBeGreaterThanOrEqual(200);
  });
});

describe.skipIf(!runLive)('Phase 1 & 2 LIVE MAINNET Verification', () => {
  it('fetches live Mainnet chain pulse & resolves lofi.sui via GraphQL', async () => {
    const [pulse, suins] = await Promise.all([
      fetchChainHeartbeatLive('mainnet'),
      resolveAddressOrSuins('lofi.sui', 'mainnet'),
    ]);
    expect(pulse.live).toBe(true);
    expect(pulse.epochId).toBeGreaterThan(500);
    expect(pulse.checkpoint).toBeGreaterThan(100_000_000);
    expect(suins.address).toMatch(/^0x[0-9a-f]{64}$/);
  }, 20_000);

  it('compiles & simulates a real Aftermath v1 SUI -> LOFI swap PTB with 0% default water split on Mainnet', async () => {
    const routes = await fetchMultiDexRoutesLive({
      from: SUPPORTED_SWAP_TOKENS[0]!,
      to: SUPPORTED_SWAP_TOKENS[3]!,
      amountIn: 1,
    });
    const aftQuote = routes.quotes.find((q) => q.venueId === 'aftermath_sor');
    const built = await compileAndSimulateSwapPtb({
      walletAddress: LOFI_FOUNDATION_TREASURY,
      from: SUPPORTED_SWAP_TOKENS[0]!,
      to: SUPPORTED_SWAP_TOKENS[3]!,
      amountIn: 1,
      slippageBps: 100,
      preferredQuote: aftQuote,
      waterSplitBps: 0,
    });
    expect(built.ok).toBe(true);
    expect(built.waterSplitBps).toBe(0);
    expect(built.waterDonationSui).toBe(0);
    expect(built.simulatedSuccess).toBe(true);
    expect(built.balanceChanges.some((b) => b.coinType === LOFI_COIN_TYPE && BigInt(b.amount) > 0n)).toBe(true);
  }, 30_000);

  it('reads live Mainnet DeepBook v3 /summary, /trades/SUI_USDC, and /order_updates/SUI_USDC', async () => {
    const [summaries, trades, orderFlow] = await Promise.all([
      fetchDeepBookMarketSummariesLive('mainnet'),
      fetchDeepBookRecentTradesLive('SUI_USDC', 'mainnet', 25),
      fetchDeepBookOrderUpdatesLive('SUI_USDC', 'mainnet', 25),
    ]);
    expect(summaries.length).toBeGreaterThan(5);
    expect(trades.length).toBeGreaterThan(0);
    expect(orderFlow.updates.length).toBeGreaterThan(0);
  }, 25_000);
});
