import { describe, expect, it } from 'vitest';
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

  it('Rule 6: flags wash loops when >=6 swaps come from <=2 senders or >70% concentration', () => {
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

    const organic = detectWashVolumeSuspect([
      { sender: '0x1', volumeUsd: 100 },
      { sender: '0x2', volumeUsd: 100 },
      { sender: '0x3', volumeUsd: 100 },
      { sender: '0x4', volumeUsd: 100 },
      { sender: '0x5', volumeUsd: 100 },
      { sender: '0x6', volumeUsd: 100 },
    ]);
    expect(organic.suspect).toBe(false);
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
});
