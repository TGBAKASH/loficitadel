import { describe, expect, it, vi } from 'vitest';
import {
  checkImpostorTicker,
  computeClmmSpotPriceFromSqrtPrice,
  detectWashVolumeSuspect,
  evaluateAsymmetricTaxOrHoneypot,
  evaluatePoolIntegrity,
  evaluateSingleLpConcentration,
  formatCleanVenueName,
  isPhantomAprDustPool,
  isSpotPriceOutlier,
  selectCanonicalPoolForCoin,
  verifyTwoSidedQuoteReserve,
} from '../../packages/sui-engine/src/live/poolIntegrityGuard.js';
import {
  batchFetchOnChainPoolSwaps,
  parseOnChainPoolSwapTransactions,
} from '../../apps/web/worker/onchainPoolSwaps.js';
import { normalizeRawNativePools } from '../../apps/web/worker/nativeAmmDirectory.js';
import { GLACIER_MAINNET_WATCH_CONFIG } from '../../services/alert-webhooks/src/upgradeWatchConfig.js';
import worker from '../../apps/web/worker/index.js';
import { deduplicateDexScreenerPairs as dedupePairsReal } from '../../packages/sui-engine/src/live/dexScreenerClient.js';
import {
  canonicalizePairKey,
  deriveCoinShareCardVerdict,
  evaluateTokenExitTax,
  evaluateTokenLpConcentration,
} from '../../apps/web/src/lib/tokenIntegrityRules.js';
import { runRoastOrFlexCard } from '../../apps/web/worker/aiOrchestratorEdge.js';
import { inspectDirectOnChainPoolsLive } from '../../packages/sui-engine/src/live/directPoolInspector.js';
import { sharedSuiTransport } from '../../packages/sui-engine/src/transport/suiTransportPool.js';

const SUI_CT = '0x0000000000000000000000000000000000000000000000000000000000000002::sui::SUI';
const USDC_CT = '0xdba34672e30cb065b1f93e3ab55318768fd6fef66c15942c9f7cb846e2f900e7::usdc::USDC';
const DEEP_CT = '0xdeeb7a4662eec9f2f3def03fb937a663dddaa2e215b8078a284d026b7946c270::deep::DEEP';
const BLUE_CT = '0xe1b45a0e641b9955a20aa0ad1c1f4ad86aad8afb07296d4085e349a50e90bdca::blue::BLUE';
const SEND_CT = '0xb45fcfcc2cc07ce0702cc2d229621e046c906ef14d9b25e8e4d25f6e8763fef7::send::SEND';

describe('poolIntegrityGuard (10 deterministic domain checks)', () => {
  it('Rule 1: rejects spoofed single-sided LP pools with < $250 or < 5% quote reserve', () => {
    expect(verifyTwoSidedQuoteReserve({ reportedTvlUsd: 157_000_000, quoteReserveUsd: 20 }).ok).toBe(false);
    expect(verifyTwoSidedQuoteReserve({ reportedTvlUsd: 100_000, quoteReserveUsd: 2_000 }).ok).toBe(false);
    expect(verifyTwoSidedQuoteReserve({ reportedTvlUsd: 100_000, quoteReserveUsd: 45_000 }).ok).toBe(true);
  });

  it('Rule 3: rejects SEND Dex_steamm wrapper and zombie-turnover pools', () => {
    const steamm = evaluatePoolIntegrity({
      poolAddress: '0x2634f3b800000000000000000000000000000000000000000000000000000001',
      dexId: 'Dex_steamm',
      baseCoinType: '0xabc::b_send::B_SEND',
      quoteCoinType: '0xabc::b_usdc::B_USDC',
      baseSymbol: 'B_SEND',
      quoteSymbol: 'B_USDC',
      liquidityUsd: 23_400,
      volume24hUsd: 5.55,
    });
    expect(steamm.eligible).toBe(false);
    expect(steamm.flags).toContain('WRAPPER_OR_ZOMBIE_POOL');
  });

  it('Rule 4: catches canonical ticker impostors while passing genuine contracts', () => {
    expect(checkImpostorTicker('USDC', '0xdeadbeef::usdc::USDC').isImpostor).toBe(true);
    expect(checkImpostorTicker('LOFI', '0xdeadbeef::lofi::LOFI').isImpostor).toBe(true);
    expect(checkImpostorTicker('USDC', USDC_CT).isImpostor).toBe(false);
    expect(checkImpostorTicker('SUI', SUI_CT).isImpostor).toBe(false);
  });

  it('Rule 5: flags >5x / <0.2x spot outliers and computes Q64.64 CLMM spot price', () => {
    expect(isSpotPriceOutlier(6.0, 1.0)).toBe(true);
    expect(isSpotPriceOutlier(0.15, 1.0)).toBe(true);
    expect(isSpotPriceOutlier(1.05, 1.0)).toBe(false);
    // sqrtPrice for 1:1 with equal decimals is 2^64
    const p1 = computeClmmSpotPriceFromSqrtPrice(18446744073709551616n, 9, 9);
    expect(p1).toBeCloseTo(1, 5);
  });

  it('Rule 6: catches real wash loops while suppressing tiny legitimate dust samples (haSUI / BLUE)', () => {
    // Classic 6-swap $600 2-wallet self-trade loop -> caught
    const wash = detectWashVolumeSuspect([
      { sender: '0xaaa', volumeUsd: 100 },
      { sender: '0xbbb', volumeUsd: 120 },
      { sender: '0xaaa', volumeUsd: 90 },
      { sender: '0xbbb', volumeUsd: 110 },
      { sender: '0xaaa', volumeUsd: 100 },
      { sender: '0xbbb', volumeUsd: 80 },
    ]);
    expect(wash.suspect).toBe(true);
    expect(wash.uniqueSenders).toBe(2);

    // Meaningful 10-swap $1,500 concentrated ring (3 wallets, top 2 = 73.3%) -> caught
    const ring = detectWashVolumeSuspect([
      { sender: '0xaaa', volumeUsd: 275 },
      { sender: '0xaaa', volumeUsd: 275 },
      { sender: '0xbbb', volumeUsd: 275 },
      { sender: '0xbbb', volumeUsd: 275 },
      { sender: '0xccc', volumeUsd: 80 },
      { sender: '0xccc', volumeUsd: 80 },
      { sender: '0xccc', volumeUsd: 60 },
      { sender: '0xccc', volumeUsd: 60 },
      { sender: '0xccc', volumeUsd: 60 },
      { sender: '0xccc', volumeUsd: 60 },
    ]);
    expect(ring.suspect).toBe(true);
    expect(ring.top2SharePct).toBeCloseTo(73.3, 1);

    // Real live-observed haSUI sample: 9 swaps / $4.42 total / 71.0% top-2 wallets -> NOT flagged
    const haSuiSample = detectWashVolumeSuspect([
      { sender: '0x1', volumeUsd: 1.62 },
      { sender: '0x2', volumeUsd: 1.52 },
      { sender: '0x3', volumeUsd: 0.28 },
      { sender: '0x4', volumeUsd: 0.25 },
      { sender: '0x5', volumeUsd: 0.20 },
      { sender: '0x6', volumeUsd: 0.18 },
      { sender: '0x7', volumeUsd: 0.15 },
      { sender: '0x8', volumeUsd: 0.12 },
      { sender: '0x9', volumeUsd: 0.10 },
    ]);
    expect(haSuiSample.suspect).toBe(false);
    expect(haSuiSample.top2SharePct).toBeCloseTo(71.0, 1);

    // Real live-observed BLUE sample: 7 swaps / $19.60 total / 87.5% top-2 wallets -> NOT flagged
    const blueSample = detectWashVolumeSuspect([
      { sender: '0x1', volumeUsd: 10.15 },
      { sender: '0x2', volumeUsd: 7.00 },
      { sender: '0x3', volumeUsd: 0.70 },
      { sender: '0x4', volumeUsd: 0.55 },
      { sender: '0x5', volumeUsd: 0.45 },
      { sender: '0x6', volumeUsd: 0.40 },
      { sender: '0x7', volumeUsd: 0.35 },
    ]);
    expect(blueSample.suspect).toBe(false);
    expect(blueSample.top2SharePct).toBeCloseTo(87.5, 1);

    // Even 2 wallets doing tiny dust swaps ($19 total across 7 swaps) -> NOT flagged
    const tinyTwoWallet = detectWashVolumeSuspect([
      { sender: '0x1', volumeUsd: 3 },
      { sender: '0x2', volumeUsd: 3 },
      { sender: '0x1', volumeUsd: 3 },
      { sender: '0x2', volumeUsd: 3 },
      { sender: '0x1', volumeUsd: 2.5 },
      { sender: '0x2', volumeUsd: 2.5 },
      { sender: '0x1', volumeUsd: 2 },
    ]);
    expect(tinyTwoWallet.suspect).toBe(false);

    // Organic balanced 6+ swap sample -> NOT flagged
    const organic = detectWashVolumeSuspect([
      { sender: '0x1', volumeUsd: 200 },
      { sender: '0x2', volumeUsd: 200 },
      { sender: '0x3', volumeUsd: 200 },
      { sender: '0x4', volumeUsd: 200 },
      { sender: '0x5', volumeUsd: 200 },
      { sender: '0x6', volumeUsd: 200 },
    ]);
    expect(organic.suspect).toBe(false);

    // Invalid NaN/Infinity/empty-sender entries are ignored cleanly
    const noisy = detectWashVolumeSuspect([
      { sender: '0x1', volumeUsd: Number.NaN },
      { sender: ' ', volumeUsd: 5000 },
      { sender: '0x1', volumeUsd: Number.POSITIVE_INFINITY },
      { sender: '0x2', volumeUsd: 0 },
    ]);
    expect(noisy.suspect).toBe(false);
    expect(noisy.uniqueSenders).toBe(0);

    // Dust-wallet padding bypass attempt: 9 swaps / $45,000 / 2 whales + 1 $1 dust wallet -> CAUGHT
    const paddedLoop = detectWashVolumeSuspect([
      { sender: '0xaaa', volumeUsd: 11250 },
      { sender: '0xbbb', volumeUsd: 11250 },
      { sender: '0xaaa', volumeUsd: 5625 },
      { sender: '0xbbb', volumeUsd: 5625 },
      { sender: '0xaaa', volumeUsd: 2812 },
      { sender: '0xbbb', volumeUsd: 2812 },
      { sender: '0xaaa', volumeUsd: 2812.5 },
      { sender: '0xbbb', volumeUsd: 2812.5 },
      { sender: '0xddd', volumeUsd: 1 },
    ]);
    expect(paddedLoop.suspect).toBe(true);
    expect(paddedLoop.uniqueSenders).toBe(3);

    // Normal 7-swap $2,000 sample where top-2 hold 72.5% (below 90% on <10 swaps) -> NOT flagged
    const smallRetail = detectWashVolumeSuspect([
      { sender: '0x1', volumeUsd: 800 },
      { sender: '0x2', volumeUsd: 650 },
      { sender: '0x3', volumeUsd: 150 },
      { sender: '0x4', volumeUsd: 120 },
      { sender: '0x5', volumeUsd: 110 },
      { sender: '0x6', volumeUsd: 90 },
      { sender: '0x7', volumeUsd: 80 },
    ]);
    expect(smallRetail.suspect).toBe(false);
  });

  it('Rule 7: selects highest executable-depth valid pool and formats clean venue names', () => {
    expect(formatCleanVenueName('dex_cetus')).toBe('Cetus');
    expect(formatCleanVenueName('Dex_steamm')).toBe('Steamm (Wrapper)');
    expect(formatCleanVenueName('mmt_v3')).toBe('Momentum');
    const selected = selectCanonicalPoolForCoin([
      {
        poolAddress: '0x1111111111111111111111111111111111111111',
        dexId: 'Dex_steamm',
        baseCoinType: SEND_CT,
        baseSymbol: 'SEND',
        liquidityUsd: 23_400,
        volume24hUsd: 5.55,
      },
      {
        poolAddress: '0x2222222222222222222222222222222222222222',
        dexId: 'cetus',
        baseCoinType: SEND_CT,
        baseSymbol: 'SEND',
        liquidityUsd: 40_000,
        volume24hUsd: 18_000,
      },
    ]);
    expect(selected?.best.poolAddress).toBe('0x2222222222222222222222222222222222222222');
    expect(selected?.evaluation.cleanVenueName).toBe('Cetus');
  });

  it('Rules 8-10: evaluates asymmetric tax, LP concentration, and phantom-APR dust', () => {
    expect(evaluateAsymmetricTaxOrHoneypot({ buyOutUsd: 250, sellBackUsd: 0 }).status).toBe('HONEYPOT_RISK');
    expect(evaluateAsymmetricTaxOrHoneypot({ buyOutUsd: 250, sellBackUsd: 242 }).status).toBe('OK');
    expect(evaluateSingleLpConcentration({ topLpSharePct: 92 }).severity).toBe('high');
    expect(isPhantomAprDustPool(1_200, 950)).toBe(true);
    expect(isPhantomAprDustPool(50_000, 120)).toBe(false);
  });

  it('Rules 8-9 live token-check adapters (tokenIntegrityRules.ts): zero extra calls, partial-sample safe', () => {
    // Rule 8 via round-trip honeypot quote
    expect(
      evaluateTokenExitTax({
        honeypot: { tested: true, tokensBought: 1000, retentionPct: 0 },
        hasActiveDenyCap: false,
      })?.status,
    ).toBe('HONEYPOT_RISK');
    expect(
      evaluateTokenExitTax({
        honeypot: { tested: true, tokensBought: 1000, retentionPct: 88 },
        hasActiveDenyCap: true,
      })?.status,
    ).toBe('HONEYPOT_RISK');
    expect(
      evaluateTokenExitTax({
        honeypot: { tested: true, tokensBought: 1000, retentionPct: 91 },
        hasActiveDenyCap: false,
      })?.status,
    ).toBe('HIGH_TAX');
    expect(
      evaluateTokenExitTax({
        honeypot: { tested: true, tokensBought: 1000, retentionPct: 99.6 },
        hasActiveDenyCap: false,
      })?.status,
    ).toBe('OK');

    // Rule 8 falls back to already-fetched exitCliff ($250 preferred) when honeypot was unquoted
    expect(
      evaluateTokenExitTax({
        honeypot: { tested: false, tokensBought: 0, retentionPct: 0 },
        hasActiveDenyCap: false,
        exitCliff: [
          { usdSize: 25, ok: true, outputUsd: 24.5 },
          { usdSize: 250, ok: true, outputUsd: 160 },
        ],
      })?.status,
    ).toBe('HONEYPOT_RISK');
    // Missing buy quote + unquoted exitCliff returns null (no false honeypot)
    expect(
      evaluateTokenExitTax({
        honeypot: { tested: true, tokensBought: 0, retentionPct: 0 },
        hasActiveDenyCap: false,
        exitCliff: [{ usdSize: 250, ok: false, outputUsd: 0 }],
      }),
    ).toBeNull();

    // Never fabricates 0% honeypot when retentionPct is NaN; falls through to exitCliff or null
    expect(
      evaluateTokenExitTax({
        honeypot: { tested: true, tokensBought: 1000, retentionPct: Number.NaN },
        hasActiveDenyCap: false,
      }),
    ).toBeNull();
    expect(
      evaluateTokenExitTax({
        honeypot: { tested: true, tokensBought: 1000, retentionPct: Number.NaN },
        hasActiveDenyCap: false,
        exitCliff: [{ usdSize: 250, ok: true, outputUsd: 245 }],
      })?.status,
    ).toBe('OK');

    // Rule 9 flags single-LP pool (< $50K) as high severity
    expect(
      evaluateTokenLpConcentration({
        directPools: { live: true, suiUsdUsed: 0.57, pools: [{ lpPositionCount: 1, quoteReserveUsd: 12_000, quoteSymbol: 'SUI' }] },
        holderReport: null,
      })?.severity,
    ).toBe('high');
    // Does not falsely flag single-LP SUI pool when suiUsd failed to fetch (suiUsdUsed === 0)
    expect(
      evaluateTokenLpConcentration({
        directPools: { live: true, suiUsdUsed: 0, pools: [{ lpPositionCount: 1, quoteReserveUsd: 0, quoteSymbol: 'SUI' }] },
        holderReport: null,
      }),
    ).toBeNull();
    // Still flags real USDC single-LP < $50K pool even when suiUsdUsed === 0
    expect(
      evaluateTokenLpConcentration({
        directPools: { live: true, suiUsdUsed: 0, pools: [{ lpPositionCount: 1, quoteReserveUsd: 12_000, quoteSymbol: 'USDC' }] },
        holderReport: null,
      })?.severity,
    ).toBe('high');
    // Does not falsely flag deep protocol pool (>= $50K) or multi-LP pool
    expect(
      evaluateTokenLpConcentration({
        directPools: { live: true, pools: [{ lpPositionCount: 1, quoteReserveUsd: 120_000 }] },
        holderReport: null,
      }),
    ).toBeNull();

    // Rule 9 aggregates creator + co-funded non-pool share strictly when supplyBasis === 'total_supply'
    expect(
      evaluateTokenLpConcentration({
        directPools: { live: true, pools: [{ lpPositionCount: 14, quoteReserveUsd: 80_000 }] },
        holderReport: {
          live: true,
          supplyBasis: 'total_supply',
          holders: [
            { isPool: true, isDeployer: false, deployerCoFunded: false, shareOfTotalSupplyPct: 50 },
            { isPool: false, isDeployer: true, deployerCoFunded: false, shareOfTotalSupplyPct: 18 },
            { isPool: false, isDeployer: false, deployerCoFunded: true, shareOfTotalSupplyPct: 24 },
          ],
        },
      })?.severity,
    ).toBe('high');
    expect(
      evaluateTokenLpConcentration({
        directPools: null,
        holderReport: {
          live: true,
          supplyBasis: 'total_supply',
          holders: [
            { isPool: false, isDeployer: true, deployerCoFunded: false, shareOfTotalSupplyPct: 22 },
          ],
        },
      })?.severity,
    ).toBe('mid');
    // Never inflates partial sample_only holder percentages
    expect(
      evaluateTokenLpConcentration({
        directPools: null,
        holderReport: {
          live: true,
          supplyBasis: 'sample_only',
          holders: [
            { isPool: false, isDeployer: true, deployerCoFunded: false, shareOfTotalSupplyPct: 95 },
          ],
        },
      }),
    ).toBeNull();
  });
});

describe('onchainPoolSwaps (Bluefin a2b, router dedup, wash sender, 10-pool GraphQL chunking)', () => {
  it('parses Bluefin FlashSwap/AssetSwap a2b events, deduplicates router::SwapEvent, and attaches sender', () => {
    const poolAddr = '0x4b8271fc4819078e44ee9a0506a824b77464789d57ace355d0562a4776c51840';
    const poolType = `0x3492c874c1e3b3e2984e8c41b589e642d4d0a5d6459e5a9cfc2d52fd7c89c267::pool::Pool<${DEEP_CT}, ${BLUE_CT}>`;
    const quoteUsd = new Map<string, number>([
      [BLUE_CT.toLowerCase(), 0.25],
    ]);
    const res = parseOnChainPoolSwapTransactions(
      poolAddr,
      poolType,
      [
        {
          digest: 'txBluefin1',
          sender: { address: '0x000000000000000000000000000000000000000000000000000000000000abcd' },
          effects: {
            status: 'SUCCESS',
            timestamp: '2026-12-31T04:00:00Z',
            events: {
              nodes: [
                {
                  contents: {
                    type: { repr: '0x3492c874c1e3b3e2984e8c41b589e642d4d0a5d6459e5a9cfc2d52fd7c89c267::events::FlashSwap' },
                    json: { pool_id: poolAddr, a2b: true, amount_in: '100000000', amount_out: '40000000000' },
                  },
                },
                {
                  // Duplicate router::SwapEvent in the SAME tx must be deduplicated!
                  contents: {
                    type: { repr: '0x1eabed72c53feb3805120a081dc15963c204dc8d091542592abaf7a35689b2fb::router::SwapEvent' },
                    json: { pool_id: poolAddr, atob: true, amount_in: '100000000', amount_out: '40000000000' },
                  },
                },
              ],
            },
          },
        },
      ],
      quoteUsd,
    );
    expect(res.totalTradesSampled).toBe(1);
    expect(res.sellVolumeUsd).toBeCloseTo(10, 2); // 40 BLUE * $0.25
    expect(res.swaps[0]?.txFromAddress).toMatch(/abcd$/);
  });

  it('chunks 25 pools into 3 aliased GraphQL POSTs (<= 10 pools/POST)', async () => {
    let postCount = 0;
    const pools = Array.from({ length: 25 }, (_, i) => ({
      poolAddress: `0x${(i + 1).toString(16).padStart(64, '0')}`,
    }));
    await batchFetchOnChainPoolSwaps(pools, {
      quoteUsdByNorm: new Map([[USDC_CT.toLowerCase(), 1]]),
      fetchFn: async () => {
        postCount += 1;
        return new Response(JSON.stringify({ data: {} }), { status: 200 });
      },
    });
    expect(postCount).toBe(3);
  });
});

describe('dexScreenerClient Rule 2 quote-side contamination & nativeAmmDirectory', () => {
  it('excludes wrapper/zombie pools from quote-side TVL aggregation and derives quote priceUsd', () => {
    const out = dedupePairsReal(
      [
        {
          chainId: 'sui',
          dexId: 'cetus',
          pairAddress: '0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
          priceUsd: '0.50',
          priceNative: '0.50',
          baseToken: { address: SEND_CT, symbol: 'SEND', name: 'Suilend' },
          quoteToken: { address: USDC_CT, symbol: 'USDC' },
          liquidity: { usd: 50_000 },
          volume: { h24: 12_000 },
          txns: { h24: { buys: 10, sells: 10 } },
        },
        {
          chainId: 'sui',
          dexId: 'Dex_steamm',
          pairAddress: '0xbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb',
          priceUsd: '999',
          priceNative: '999',
          baseToken: { address: '0xabc::b_send::B_SEND', symbol: 'B_SEND', name: 'Wrapper' },
          quoteToken: { address: USDC_CT, symbol: 'USDC' },
          liquidity: { usd: 50_000_000 },
          volume: { h24: 1 },
        },
      ],
      'USDC',
    );
    const usdc = out.find((x) => x.symbol === 'USDC');
    expect(usdc).toBeDefined();
    expect(usdc!.totalLiquidityUsd).toBe(50_000); // Fake $50M wrapper excluded!
    expect(usdc!.priceUsd).toBeCloseTo(1.0, 2); // Derived from 0.50 / 0.50
  });

  it('normalizes native DEX pools and filters paused/dust/wrapper pools', () => {
    const res = normalizeRawNativePools({
      cetus: {
        data: {
          lp_list: [
            {
              address: '0xb8d7d9e66a60c239e7a60110efcf8de6c705580ed924d0dde141f4a0e2c90105',
              fee: '0.25',
              pure_tvl_in_usd: '3000000',
              vol_in_usd_24h: '2000000',
              total_apr: '0.85',
              price: '1.75',
              is_closed: false,
              coin_a: { address: USDC_CT, symbol: 'USDC', name: 'USDC', balance: '1500000', is_trusted: true },
              coin_b: { address: SUI_CT, symbol: 'SUI', name: 'SUI', balance: '2600000', is_trusted: true },
              object: { liquidity: '100000', is_pause: false },
            },
            {
              address: '0x1111111111111111111111111111111111111111111111111111111111111111',
              pure_tvl_in_usd: '1200',
              vol_in_usd_24h: '50',
              total_apr: '9.5', // 950% phantom APR dust!
              coin_a: { address: SEND_CT, symbol: 'SEND', name: 'SEND' },
              coin_b: { address: USDC_CT, symbol: 'USDC', name: 'USDC' },
              object: { liquidity: '100', is_pause: false },
            },
          ],
        },
      },
    });
    expect(res.pools.length).toBe(1);
    expect(res.filteredOutCount).toBe(1);
    expect(res.pools[0]?.venueLabel).toBe('Cetus');
    expect(res.pools[0]?.riskLevel).toBe('low');
  });

  it('uses Cetus Q64.64 current_sqrt_price (not bogus p.price) and Turbos quoteReserveUsd', () => {
    const LOFI_CT = '0xf22da9a24ad027cccb5f2d496cbe91de953d363513db08a3a734d361c7c17503::LOFI::LOFI';
    const CETUS_CT = '0x06864a6f921804860930db6ddbe2e16acdf8504495ea7481637a1c8b9a8fe54b::cetus::CETUS';
    const LBTC_CT = '0x3e8e9423d80e1774a7ca128fccd8bf5f1f7753be658c5e645929037f7c819040::lbtc::LBTC';
    const BTC_CT = '0xaafb102dd0902f5055cadecd687fb5b71ca82ef0e0285d90afde828ec58ca96b::btc::BTC';
    const res = normalizeRawNativePools({
      cetus: {
        data: {
          lp_list: [
            {
              // Real captured Cetus USDC/SUI where bogus p.price='1.368' gives $0.73 instead of real $0.569!
              address: '0xb8d7d9e66a60c239e7a60110efcf8de6c705580ed924d0dde141f4a0e2c90105',
              fee: '0.25',
              pure_tvl_in_usd: '1762117',
              vol_in_usd_24h: '2382565',
              total_apr: '1.09',
              price: '1.3684576682241583',
              is_closed: false,
              coin_a: { address: USDC_CT, symbol: 'USDC', name: 'USDC', decimals: 6, balance: '496053', is_trusted: true },
              coin_b: { address: SUI_CT, symbol: 'SUI', name: 'SUI', decimals: 9, balance: '2243334', is_trusted: true },
              object: { current_sqrt_price: '773048701078005088256', liquidity: '100000', is_pause: false },
            },
            {
              // Real captured Cetus LOFI/SUI where bogus p.price='3.705' caused false PRICE_OUTLIER_POOL drop!
              address: '0xff573a42da9d286598c5d367100729463f458f353d18d19535df682a5763fc48',
              fee: '1',
              pure_tvl_in_usd: '49929',
              vol_in_usd_24h: '2145',
              total_apr: '0.15',
              price: '3.705560425919289',
              is_closed: false,
              coin_a: { address: LOFI_CT, symbol: 'LOFI', name: 'LOFI', decimals: 9, balance: '5118957', is_trusted: true },
              coin_b: { address: SUI_CT, symbol: 'SUI', name: 'SUI', decimals: 9, balance: '43079', is_trusted: true },
              object: { current_sqrt_price: '1721009598448334407', liquidity: '100000', is_pause: false },
            },
            {
              // Real captured Cetus BLUE/CETUS where bogus p.price='3.855' gave $2.19 (562x wrong!)
              address: '0x899df39337a3e2beac292c13c1db008bc71e1cf48fa3da00975b7420da2246ea',
              fee: '1',
              pure_tvl_in_usd: '8231',
              vol_in_usd_24h: '1304',
              total_apr: '0.57',
              price: '3.8556227001825722',
              is_closed: false,
              coin_a: { address: BLUE_CT, symbol: 'BLUE', name: 'Bluefin', decimals: 9, balance: '1953769', is_trusted: true },
              coin_b: { address: CETUS_CT, symbol: 'CETUS', name: 'CETUS', decimals: 9, balance: '41598', is_trusted: true },
              object: { current_sqrt_price: '9577684851150402680', liquidity: '100000', is_pause: false },
            },
          ],
        },
      },
      momentum: {
        data: [
          {
            poolId: '0x2222222222222222222222222222222222222222222222222222222222222222',
            tvl: '50000',
            volume24h: '25000',
            apy: '12',
            tokenX: { coinType: CETUS_CT, ticker: 'CETUS', name: 'CETUS', price: '0.01448', isVerified: true },
            tokenY: { coinType: SUI_CT, ticker: 'SUI', name: 'SUI', price: '0.569', isVerified: true },
          },
          {
            poolId: '0xddb288a3c8d497920c532f4e6246bc11c1aeedda811108e065e423e1855d1760',
            tvl: '2079',
            volume24h: '40',
            apy: '39',
            tokenX: { coinType: LOFI_CT, ticker: 'LOFI', name: 'LOFI', price: '0.00501', isVerified: true },
            tokenY: { coinType: SUI_CT, ticker: 'SUI', name: 'SUI', price: '0.569', isVerified: true },
          },
        ],
      },
      turbos: [
        {
          result: [
            {
              // Single-sided Turbos pool (unlocked: true!) must be rejected by Rule 1 quoteReserveUsd < $250
              pool_id: '0xaad89a13dee194eb1043e5a34d8f070897d787473c2034647def9d4f43879b60',
              coin_type_a: LBTC_CT,
              coin_type_b: BTC_CT,
              coin_symbol_a: 'LBTC',
              coin_symbol_b: 'wBTC',
              liquidity_usd: 2000,
              coin_a_liquidity_usd: 2000,
              coin_b_liquidity_usd: 0.16,
              volume_24h_usd: 66848,
              fee: '100',
              apr: 400,
              unlocked: true,
              liquidity: '177977243',
            },
          ],
        },
      ],
    });

    const suiPool = res.pools.find((p) => p.baseSymbol === 'SUI' && p.venue === 'cetus');
    const lofiPool = res.pools.find((p) => p.baseSymbol === 'LOFI' && p.venue === 'cetus');
    const bluePool = res.pools.find((p) => p.baseSymbol === 'BLUE' && p.venue === 'cetus');
    const lbtcPool = res.pools.find((p) => p.baseSymbol === 'LBTC');
    expect(suiPool?.priceUsd).toBeCloseTo(0.5694, 3);
    expect(lofiPool).toBeDefined();
    expect(lofiPool?.priceUsd).toBeCloseTo(0.00496, 4);
    expect(bluePool?.priceUsd).toBeCloseTo(0.0039, 4);
    expect(lbtcPool).toBeUndefined(); // Caught by Rule 1 quoteReserveUsd ($0.16 < $250)!
  });
});

describe('Worker /api/edge/sui-graphql read-only guard & upgradeWatchConfig', () => {
  const mockEnv = {
    ASSETS: { fetch: async () => new Response('ok', { status: 200 }) },
  };

  it('blocks mutations and oversized queries on POST /api/edge/sui-graphql', async () => {
    const mutRes = await worker.fetch(
      new Request('https://loficitadel.tgbakash64.workers.dev/api/edge/sui-graphql', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ query: 'mutation { executeTransactionBlock(txBytes: "a") { digest } }' }),
      }),
      mockEnv,
    );
    expect(mutRes.status).toBe(403);

    const bigRes = await worker.fetch(
      new Request('https://loficitadel.tgbakash64.workers.dev/api/edge/sui-graphql', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ query: `{ a: ${'x'.repeat(13_000)} }` }),
      }),
      mockEnv,
    );
    expect(bigRes.status).toBe(413);
  });

  it('watches exact guard_vault.move event names (no VaultPausedEvent/VaultRevokedEvent typos)', () => {
    expect(GLACIER_MAINNET_WATCH_CONFIG.watchedMoveEvents).toContain('glacier_guard::guard_vault::VaultPauseEvent');
    expect(GLACIER_MAINNET_WATCH_CONFIG.watchedMoveEvents).toContain('glacier_guard::guard_vault::CustodyEmergencyWithdrawEvent');
    expect(GLACIER_MAINNET_WATCH_CONFIG.watchedMoveEvents).not.toContain('glacier_guard::guard_vault::VaultPausedEvent');
    expect(GLACIER_MAINNET_WATCH_CONFIG.watchedMoveEvents).not.toContain('glacier_guard::guard_vault::VaultRevokedEvent');
  });

  it('directPoolInspector detects Bluefin is_paused and skips USD rug thresholds when suiUsd is 0', async () => {
    const spy = vi.spyOn(sharedSuiTransport, 'graphql').mockImplementation(async (_net, query) => {
      if (query.includes('DirectPoolsBatch')) {
        return {
          endpoint: 'mock',
          latencyMs: 1,
          data: {
            // p0 = Cetus Token/SUI (tokenFirst: true), single-LP deep SUI pool while suiUsd === 0
            p0: {
              nodes: [
                {
                  address: '0xcetus0001',
                  asMoveObject: {
                    contents: {
                      json: {
                        coin_a: '100000000000000',
                        coin_b: '100000000000000', // 100,000 SUI
                        fee_rate: '2500',
                        is_pause: false,
                        position_manager: { positions: { size: '1' } },
                      },
                    },
                  },
                },
              ],
            },
            // p4 = Bluefin Token/SUI (tokenFirst: true), paused via Bluefin's `is_paused` field
            p4: {
              nodes: [
                {
                  address: '0xbluefin0001',
                  asMoveObject: {
                    contents: {
                      json: {
                        coin_a: '5000000000000',
                        coin_b: '5000000000000',
                        fee_rate: '2500',
                        is_paused: true,
                      },
                    },
                  },
                },
              ],
            },
          },
        };
      }
      return { endpoint: 'mock', latencyMs: 1, data: { transactions: { nodes: [] } } };
    });
    try {
      const report = await inspectDirectOnChainPoolsLive({
        coinType: DEEP_CT,
        decimals: 6,
        suiUsd: 0,
        network: 'mainnet',
      });
      const cetus = report.pools.find((p) => p.poolId === '0xcetus0001');
      const bluefin = report.pools.find((p) => p.poolId === '0xbluefin0001');
      expect(cetus?.riskVerdict).toBe('HEALTHY_DEPTH');
      expect(cetus?.riskNote).toContain('USD price unavailable');
      expect(bluefin?.isPaused).toBe(true);
      expect(bluefin?.riskVerdict).toBe('PAUSED');
    } finally {
      spy.mockRestore();
    }
  });

  it('canonicalizePairKey collapses reversed pairs and fee suffixes into one key', () => {
    expect(canonicalizePairKey('SUI/USDC')).toBe('SUI/USDC');
    expect(canonicalizePairKey('USDC / SUI')).toBe('SUI/USDC');
    expect(canonicalizePairKey('USDC / SUI 0.05%')).toBe('SUI/USDC');
    expect(canonicalizePairKey('sui / deep 0.25%')).toBe('DEEP/SUI');
  });

  it('deriveCoinShareCardVerdict syncs late edgeVerdict/Rules 8-9 and guards NaN retentionPct', () => {
    expect(
      deriveCoinShareCardVerdict({
        hasActiveDenyCap: false,
        honeypot: { tested: true, tokensBought: 1000, retentionPct: Number.NaN, verdict: 'TRADEABLE' },
        packageModuleCount: 2,
        authenticityStatus: 'verified_official',
        asymmetricTaxCheck: { status: 'OK', retentionPct: 98.4 },
        lpConcentrationCheck: null,
        vmDryRunStatus: 'IDLE',
        edgeVerdictCategory: 'CAUTION',
      }),
    ).toEqual({ verdict: 'CAUTION', exitRetentionPct: 98.4 });

    expect(
      deriveCoinShareCardVerdict({
        hasActiveDenyCap: false,
        honeypot: { tested: true, tokensBought: 1000, retentionPct: 99.46, verdict: 'TRADEABLE' },
        packageModuleCount: 2,
        authenticityStatus: 'verified_official',
        asymmetricTaxCheck: { status: 'HIGH_TAX', retentionPct: 88.2 },
        lpConcentrationCheck: { severity: 'low' },
        vmDryRunStatus: 'IDLE',
        edgeVerdictCategory: 'HIGH_RISK',
      }),
    ).toEqual({ verdict: 'AVOID', exitRetentionPct: 99.46 });
  });

  it('runRoastOrFlexCard sends rounded liquidity and normalizes raw USD floats in AI taglines', async () => {
    let seenPrompt = '';
    const out = await runRoastOrFlexCard(
      {
        AI: {
          run: async (_model, inputs) => {
            seenPrompt = inputs.messages.map((m) => m.content).join('\n');
            return {
              response: JSON.stringify({
                archetype: 'Deep Glacier Pool',
                tagline: 'Reaching $82311.85 in Mainnet Liquidity',
              }),
            };
          },
        },
      },
      {
        mode: 'flex',
        kind: 'coin',
        network: 'mainnet',
        label: 'LOFI',
        liquidityUsd: 82311.85,
        verdict: 'CHECKED',
      },
    );
    expect(seenPrompt).toContain('"liquidityUsd":82312');
    expect(seenPrompt).toContain('"liquidityLabel":"$82.3K"');
    expect(out.tagline).toBe('Reaching $82.3K in Mainnet Liquidity');
  });
});
