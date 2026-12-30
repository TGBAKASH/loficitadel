import { afterEach, describe, expect, it, vi } from 'vitest';
import { bcs } from '@mysten/sui/bcs';
import { Transaction } from '@mysten/sui/transactions';
import { toBase58 } from '@mysten/sui/utils';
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
  sharedSuiTransport,
  type DeepBookTradeFill,
  type LiveDexQuote,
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

describe('deepbook_v3_direct whitelist & non-zero fill guards', () => {
  const wallet = '0xf33a75cc150c87efdfb0c17c1df5ccc1c0f16c5024b59be2bdf242284b3ba8ff';
  const suiToken = SUPPORTED_SWAP_TOKENS.find((t) => normalizeCoinTypeLookupKey(t.coinType) === normalizeCoinTypeLookupKey(SUI_COIN_TYPE))!;
  const usdcToken = SUPPORTED_SWAP_TOKENS.find((t) => normalizeCoinTypeLookupKey(t.coinType) === normalizeCoinTypeLookupKey(USDC_MAINNET_TYPE))!;

  const deepBookQuote: LiveDexQuote = {
    venueId: 'deepbook',
    venueLabel: 'DeepBook v3',
    source: 'deepbook_indexer',
    amountOut: 2.0,
    amountOutRaw: '2000000',
    effectivePrice: 2.0,
    feeBps: 0,
    priceImpactPct: 0.1,
    protocolsUsed: ['DEEPBOOKV3'],
    hops: 1,
    latencyMs: 12,
  };

  const mockWhitelistClient = (isWhitelisted: boolean) => {
    const fakeClient = {
      core: {
        simulateTransaction: vi.fn().mockResolvedValue({
          commandResults: [
            {
              returnValues: [
                {
                  bcs: new Uint8Array([isWhitelisted ? 1 : 0]),
                },
              ],
            },
          ],
        }),
      },
    };
    return vi
      .spyOn(sharedSuiTransport, 'getGraphQLClient')
      .mockReturnValue(fakeClient as unknown as ReturnType<typeof sharedSuiTransport.getGraphQLClient>);
  };

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('fails closed when an explicit deepbook pool is not whitelisted (refuses deepAmount=0)', async () => {
    mockWhitelistClient(false);
    const buildSpy = vi.spyOn(Transaction.prototype, 'build');

    const res = await compileAndSimulateSwapPtb({
      walletAddress: wallet,
      from: suiToken,
      to: usdcToken,
      amountIn: 1,
      slippageBps: 100,
      preferredQuote: deepBookQuote,
    });

    expect(res.ok).toBe(false);
    expect(res.builderKind).toBe('deepbook_v3_direct');
    expect(res.error).toMatch(/not whitelisted/i);
    expect(res.error).toMatch(/DEEP/i);
    expect(buildSpy).not.toHaveBeenCalled();
  });

  const buildCanonicalMockSwapBytes = () => {
    const digest = toBase58(new Uint8Array(32).fill(5));
    return bcs.TransactionData.serialize({
      V1: {
        sender: wallet,
        expiration: { Epoch: 500 },
        gasData: {
          owner: wallet,
          payment: [{ objectId: '0x' + '44'.repeat(32), version: '1', digest }],
          price: '1000',
          budget: '10000000',
        },
        kind: {
          ProgrammableTransaction: {
            inputs: [],
            commands: [
              {
                MoveCall: {
                  package: '0x' + '55'.repeat(32),
                  module: 'pool',
                  function: 'swap_exact_base_for_quote',
                  typeArguments: [suiToken.coinType, usdcToken.coinType],
                  arguments: [],
                },
              },
            ],
          },
        },
      },
    }).toBytes();
  };

  it('rejects a whitelisted deepbook_v3_direct swap on 0-fill even if simulateTransaction succeeds', async () => {
    mockWhitelistClient(true);
    vi.spyOn(Transaction.prototype, 'build').mockResolvedValue(buildCanonicalMockSwapBytes());
    vi.spyOn(sharedSuiTransport, 'simulateRawTransaction').mockResolvedValue({
      success: true,
      gasComputationMist: '1000',
      gasStorageMist: '0',
      gasRebateMist: '0',
      netGasMist: '1000',
      balanceChanges: [],
    });

    const res = await compileAndSimulateSwapPtb({
      walletAddress: wallet,
      from: suiToken,
      to: usdcToken,
      amountIn: 1,
      slippageBps: 100,
      preferredQuote: deepBookQuote,
    });

    expect(res.simulatedSuccess).toBe(true);
    expect(res.ok).toBe(false);
    expect(res.error).toMatch(/below minimum acceptable/i);
  });

  it('rejects a whitelisted deepbook_v3_direct swap when output delta is below minOutRaw', async () => {
    mockWhitelistClient(true);
    vi.spyOn(Transaction.prototype, 'build').mockResolvedValue(buildCanonicalMockSwapBytes());
    vi.spyOn(sharedSuiTransport, 'simulateRawTransaction').mockResolvedValue({
      success: true,
      gasComputationMist: '1000',
      gasStorageMist: '0',
      gasRebateMist: '0',
      netGasMist: '1000',
      balanceChanges: [{ owner: wallet, coinType: USDC_MAINNET_TYPE, amount: '1970000' }], // minOut is 1_980_000
    });

    const res = await compileAndSimulateSwapPtb({
      walletAddress: wallet,
      from: suiToken,
      to: usdcToken,
      amountIn: 1,
      slippageBps: 100,
      preferredQuote: deepBookQuote,
    });

    expect(res.ok).toBe(false);
    expect(res.error).toMatch(/below minimum acceptable/i);
  });

  it('accepts a whitelisted deepbook_v3_direct swap when output delta meets minOutRaw', async () => {
    mockWhitelistClient(true);
    vi.spyOn(Transaction.prototype, 'build').mockResolvedValue(buildCanonicalMockSwapBytes());
    vi.spyOn(sharedSuiTransport, 'simulateRawTransaction').mockResolvedValue({
      success: true,
      gasComputationMist: '1000',
      gasStorageMist: '0',
      gasRebateMist: '0',
      netGasMist: '1000',
      balanceChanges: [{ owner: wallet, coinType: USDC_MAINNET_TYPE, amount: '1995000' }],
    });

    const res = await compileAndSimulateSwapPtb({
      walletAddress: wallet,
      from: suiToken,
      to: usdcToken,
      amountIn: 1,
      slippageBps: 100,
      preferredQuote: deepBookQuote,
    });

    expect(res.ok).toBe(true);
    expect(res.builderKind).toBe('deepbook_v3_direct');
    expect(res.tx).toBeDefined();
  });

  it('falls through from auto-selected cetus_v3 DEEPBOOKV3 quote to Aftermath v1 when pool is not whitelisted', async () => {
    mockWhitelistClient(false);
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('aftermath offline'));

    const res = await compileAndSimulateSwapPtb({
      walletAddress: wallet,
      from: suiToken,
      to: usdcToken,
      amountIn: 1,
      slippageBps: 100,
      preferredQuote: {
        ...deepBookQuote,
        venueId: 'cetus_v3',
        source: 'cetus_v3',
        protocolsUsed: ['DEEPBOOKV3'],
      },
    });

    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expect(res.ok).toBe(false);
    expect(res.builderKind).toBe('aftermath_v1');
    expect(res.error).toMatch(/aftermath offline/i);
  });

  it('never inflates effectiveAmount above amountIn on dust SUI swaps with waterSplitBps > 0', async () => {
    mockWhitelistClient(true);
    vi.spyOn(Transaction.prototype, 'build').mockResolvedValue(buildCanonicalMockSwapBytes());
    vi.spyOn(sharedSuiTransport, 'simulateRawTransaction').mockResolvedValue({
      success: true,
      gasComputationMist: '1000',
      gasStorageMist: '0',
      gasRebateMist: '0',
      netGasMist: '1000',
      // 0.00005 SUI * 0.98 * 2.0 USDC/SUI = 0.000098 USDC (98 raw); if inflated to 0.0001 SUI, expectedOut would wrongly be 0.0002 (200 raw)
      balanceChanges: [{ owner: wallet, coinType: USDC_MAINNET_TYPE, amount: '98' }],
    });

    const res = await compileAndSimulateSwapPtb({
      walletAddress: wallet,
      from: suiToken,
      to: usdcToken,
      amountIn: 0.00005,
      slippageBps: 100,
      waterSplitBps: 200,
      preferredQuote: {
        ...deepBookQuote,
        amountOut: 0.0001,
        amountOutRaw: '100',
      },
    });

    expect(res.ok).toBe(true);
    expect(res.minOut).toBeLessThanOrEqual(0.000098);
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
