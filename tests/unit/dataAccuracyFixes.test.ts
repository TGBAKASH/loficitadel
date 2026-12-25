import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  BUCK_MAINNET_TYPE,
  HASUI_MAINNET_TYPE,
  SUPPORTED_SWAP_TOKENS,
  clearCoinMetadataCache,
  fetchDexScreenerBatchLive,
  fetchPoolTapeAndWashAnalysisLive,
  fetchWalletCoinInventory,
  getCoinMetadataLive,
  normalizeCoinTypeLookupKey,
  parseAftermathPerpMarkets,
  parseNaviPoolsRisk,
  rankMultiDexQuotes,
  sharedSuiTransport,
} from '@lofi-citadel/sui-engine';
import {
  LITERS_PER_USD_EST,
  estimateWaterLitersFromLivePrices,
} from '../../apps/web/src/lib/waterDonationLive';
import edgeWorker from '../../apps/web/worker/index';

afterEach(() => {
  vi.restoreAllMocks();
  clearCoinMetadataCache();
});

describe('14-Bug Data Accuracy Fixes', () => {
  it('fixes HASUI and BUCK Mainnet coin type constants', () => {
    expect(HASUI_MAINNET_TYPE).toBe(
      '0xbde4ba4c2e274a60ce15c1cfff9e5c42e41654ac8b6d906a57efa4bd3c29f47d::hasui::HASUI',
    );
    expect(BUCK_MAINNET_TYPE).toBe(
      '0xce7ff77a83ea0cb6fd39bd8748e2ec89a3f41e8efdc3f4eb123e0ca37b184db2::buck::BUCK',
    );
  });

  it('preserves $DEEP 6-decimal seed metadata and avoids 1000x decimal inflation on GraphQL blip', async () => {
    const spy = vi.spyOn(sharedSuiTransport, 'graphql').mockRejectedValueOnce(new Error('timeout'));
    const deepType = '0xdeeb7a4662eec9f2f3def03fb937a663dddaa2e215b8078a284d026b7946c270::deep::DEEP';
    const meta = await getCoinMetadataLive(deepType, 'mainnet');
    expect(meta.decimals).toBe(6);
    expect(meta.symbol).toBe('DEEP');
    expect(meta.resolvedFrom).toBe('seed');
    expect(spy).toHaveBeenCalledTimes(1);

    // Ensure seed cache TTL is short (~10s), not locked for 12h: advancing clock retries GraphQL.
    const nowSpy = vi.spyOn(Date, 'now').mockReturnValue(meta.cachedAtMs + 15_000);
    spy.mockResolvedValueOnce({
      data: {
        coinMetadata: {
          name: 'DeepBook Token',
          symbol: 'DEEP',
          decimals: 6,
          description: 'Official',
          iconUrl: '',
          supply: '9963301418403417',
        },
      },
      endpoint: 'https://graphql.mainnet.sui.io/graphql',
      latencyMs: 50,
    });
    const refreshed = await getCoinMetadataLive(deepType, 'mainnet');
    expect(refreshed.resolvedFrom).toBe('graphql_live');
    expect(refreshed.supplyRaw).toBe('9963301418403417');
    nowSpy.mockRestore();
  });

  it('never reports ORGANIC_FLOW when GeckoTerminal /trades returns HTTP 429', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes('/trades')) {
        return new Response('rate limited', { status: 429 });
      }
      if (url.includes('/ohlcv/')) {
        return new Response(
          JSON.stringify({ data: { attributes: { ohlcv_list: [[1798200000, 0.58, 0.6, 0.57, 0.59, 1000]] } } }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      return new Response('{}', { status: 404 });
    });

    const rep = await fetchPoolTapeAndWashAnalysisLive(
      '0x0000000000000000000000000000000000000000000000000000000000001234',
    );
    expect(rep.flowVerdict).toBe('RATE_LIMITED');
    expect(rep.flowVerdict).not.toBe('ORGANIC_FLOW');
    expect(rep.tradesLive).toBe(false);
    expect(rep.live).toBe(true); // candles still displayed
    expect(rep.candles).toHaveLength(1);
    expect(fetchSpy).toHaveBeenCalled();
  });

  it('computes openInterestUsd for Aftermath Perps and totalSupplyUsd/ray-LTV for NAVI pools', () => {
    const perps = parseAftermathPerpMarkets({
      markets: [
        {
          objectId: '0xpump',
          marketParams: { baseAssetSymbol: 'PUMPUSD' },
          marketState: { openInterest: 3_800_000 },
          indexPrice: 0.00258,
          estimatedFundingRate: 0.0001,
        },
        {
          objectId: '0xsui',
          marketParams: { baseAssetSymbol: 'SUIUSD' },
          marketState: { openInterest: 162_000 },
          indexPrice: 0.59,
          estimatedFundingRate: 0.0002,
        },
      ],
    }).sort((a, b) => b.openInterestUsd - a.openInterestUsd);

    expect(perps[0]!.symbol).toBe('SUIUSD');
    expect(perps[0]!.openInterestUsd).toBeCloseTo(95_580, 0);
    expect(perps[1]!.openInterestUsd).toBeCloseTo(9_804, 0);

    const navi = parseNaviPoolsRisk({
      data: [
        {
          suiCoinType: '0xdba3::usdc::USDC',
          token: { symbol: 'USDC', decimals: 6, price: 1 },
          totalSupply: '11809855917583088',
          totalBorrow: '9224269011067420',
          ltv: '800000000000000000000000000',
          liquidationFactor: { threshold: '0.85', bonus: '0.08' },
        },
        {
          suiCoinType: BUCK_MAINNET_TYPE,
          token: { symbol: 'BUCK', decimals: 9, price: 0.997 },
          totalSupply: '16250897557661986',
          totalBorrow: '1504123758013832',
          ltv: '0',
          liquidationFactor: { threshold: '0.75', bonus: '0.1' },
        },
        {
          // Regression: stBTC has < 1 BTC supplied (< 1e9 raw wad) — must still divide by 1e9!
          suiCoinType: '0xstbtc::stbtc::STBTC',
          token: { symbol: 'stBTC', decimals: 8, price: 49356 },
          totalSupply: '50000000',
          totalBorrow: '0',
          ltv: '0',
          liquidationFactor: { threshold: '0.7', bonus: '0.1' },
        },
      ],
    }).sort((a, b) => b.totalSupplyUsd - a.totalSupplyUsd);

    expect(navi[0]!.symbol).toBe('BUCK');
    expect(navi[0]!.totalSupplyUsd).toBeCloseTo(16_202_145, -3);
    expect(navi[1]!.symbol).toBe('USDC');
    expect(navi[1]!.totalSupplyUsd).toBeCloseTo(11_809_856, -3);
    expect(navi[1]!.ltv).toBeCloseTo(0.8, 3);
    expect(navi[2]!.symbol).toBe('stBTC');
    expect(navi[2]!.totalSupplyUsd).toBeCloseTo(2_467.8, 0);
  });

  it('computes clean-water liters from live USD prices (not hardcoded $2.00/SUI)', () => {
    const atLive = estimateWaterLitersFromLivePrices('SUI', 10, { suiUsd: 0.584 });
    expect(atLive).toBe(Math.round(10 * 0.584 * LITERS_PER_USD_EST));
    expect(atLive).toBeLessThan(3000); // never 8,500 L from stale $2/SUI!
    expect(estimateWaterLitersFromLivePrices('SUI', 10, {})).toBe(0);
    expect(estimateWaterLitersFromLivePrices('USDC', 2, {})).toBe(850);
    expect(estimateWaterLitersFromLivePrices('LOFI', 1000, { lofiUsd: 0.005 })).toBe(2125);
  });

  it('flags severe FlowX quote outliers (>20% below best) and excludes them from savings math', () => {
    const base = {
      source: 'cetus_v3' as const,
      ok: true,
      amountInRaw: '10000000000',
      amountOutRaw: '1000',
      effectivePrice: 1,
      deviationPct: 0.1,
      avgFeeBps: 25,
      gasEstimateSui: 0.002,
      hopCount: 1,
      protocolsUsed: ['CETUS'],
      hops: [],
      latencyMs: 90,
      isBest: false,
      savingsVsWorstPct: 0,
      savingsVsWorstOut: 0,
    };
    const ranked = rankMultiDexQuotes({
      from: SUPPORTED_SWAP_TOKENS[0]!,
      to: SUPPORTED_SWAP_TOKENS[3]!,
      amountIn: 10,
      amountInRaw: 10_000_000_000n,
      quotes: [
        { ...base, venueId: 'aftermath_sor', venueLabel: 'Aftermath SOR', source: 'aftermath_sor', amountOut: 1175.06 },
        { ...base, venueId: 'cetus', venueLabel: 'Cetus', amountOut: 1170.2 },
        { ...base, venueId: 'flowx', venueLabel: 'FlowX', amountOut: 332.99 },
      ],
    });
    const flowx = ranked.quotes.find((q) => q.venueId === 'flowx')!;
    expect(flowx.isOutlier).toBe(true);
    expect(flowx.outlierReason).toContain('71.7%');
    // Savings compares Aftermath vs Cetus (~0.4%), NOT vs broken FlowX (+253%)!
    expect(ranked.worstAmountOut).toBeCloseTo(1170.2, 2);
    expect(ranked.spreadSavingsPct).toBeLessThan(1);
  });

  it('preserves exact on-chain coinType casing in WalletCoinInventory', async () => {
    const suicatType = '0xabc0000000000000000000000000000000000000000000000000000000000001::suipump::SUIPUMP';
    vi.spyOn(sharedSuiTransport, 'graphql')
      .mockResolvedValueOnce({
        data: {
          address: {
            balances: {
              nodes: [{ coinType: { repr: suicatType }, totalBalance: '123456789' }],
            },
          },
        },
        endpoint: 'https://graphql.mainnet.sui.io/graphql',
        latencyMs: 25,
      })
      .mockResolvedValueOnce({
        data: { address: { objects: { pageInfo: { hasNextPage: false }, nodes: [] } } },
        endpoint: 'https://graphql.mainnet.sui.io/graphql',
        latencyMs: 25,
      });

    const inv = await fetchWalletCoinInventory('0xb1a9', 'mainnet', { maxPages: 1 });
    const lookup = normalizeCoinTypeLookupKey(suicatType);
    expect(inv.totalBalanceByType.get(lookup)).toBe(123456789n);
    expect(inv.coinTypeByKey.get(lookup)).toBe(suicatType);
  });

  it('chunks DexScreener batch lookups into groups of 4 tokens', async () => {
    const calledUrls: string[] = [];
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      calledUrls.push(String(input));
      return new Response(JSON.stringify({ pairs: [] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    });

    const tokens = [
      '0x01::a::AAA',
      '0x02::b::BBB',
      '0x03::c::CCC',
      '0x04::d::DDD',
      '0x05::e::EEE',
      '0x06::f::FFF',
      '0x07::g::GGG',
      '0x08::h::HHH',
      '0x09::i::III',
    ];
    await fetchDexScreenerBatchLive(tokens);
    // 9 tokens -> 3 chunked calls (4 + 4 + 1) + up to 6 single fallback calls
    expect(calledUrls.filter((u) => u.includes('%2C') || u.includes(','))).toHaveLength(2);
    expect(calledUrls.length).toBeGreaterThanOrEqual(3);
  });

  it('Worker /api/edge/dex-cache uses /latest/dex/tokens/ and validates /api/edge/intel/coin-holders', async () => {
    const mockEnv = { ASSETS: { fetch: async () => new Response('ok') } };
    const bad = await edgeWorker.fetch(
      new Request('https://example.workers.dev/api/edge/intel/coin-holders?type=invalid'),
      mockEnv,
    );
    expect(bad.status).toBe(400);

    const fetchedUrls: string[] = [];
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      fetchedUrls.push(String(input));
      return new Response(JSON.stringify({ pairs: [] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    });

    const lofi = '0xf22da9a24ad027cccb5f2d496cbe91de953d363513db08a3a734d361c7c17503::LOFI::LOFI';
    const res = await edgeWorker.fetch(
      new Request(`https://example.workers.dev/api/edge/dex-cache?q=${encodeURIComponent(lofi)}`),
      mockEnv,
    );
    expect(res.status).toBe(200);
    expect(fetchedUrls[0]).toContain('api.dexscreener.com/latest/dex/tokens/');
    expect(fetchedUrls[0]).not.toContain('/tokens/v1/sui/');
  });
});
