import { describe, expect, it, vi } from 'vitest';
import {
  classifyWalletMirror,
  computeMarginLiquidationLevels,
  computeShannonEntropyBits,
  evaluateDeepSecurityChecks,
  filterOutlierOhlcvWicks,
  normalizeTidePricesPayload,
  parseAftermathPerpMarkets,
  parseNaviPoolsRisk,
  validateInodraAsOfTimestamp,
  type HoneypotRoundTripResult,
} from '@lofi-citadel/sui-engine';
import edgeWorker from '../../apps/web/worker/index';

const CLEAN_HONEYPOT: HoneypotRoundTripResult = {
  tested: true,
  sellable: true,
  verdict: 'TRADEABLE',
  suiIn: 10,
  tokensBought: 1180,
  suiBack: 9.88,
  retentionPct: 98.8,
  buyVenue: 'Cetus',
  sellVenue: 'Aftermath SOR',
  crossDeltaPct: 0.1,
  note: 'clean round trip',
};

describe('Plan 2 — ProtectedTreasury burn-only fix ($DEEP regression)', () => {
  it('passes TreasuryCap wrapped inside an immutable burn-only ProtectedTreasury object', () => {
    const res = evaluateDeepSecurityChecks({
      coinType: '0xdeeb7a4662eec9f2f3def03fb937a663dddaa2e215b8078a284d026b7946c270::deep::DEEP',
      metadata: {
        name: 'DeepBook Token',
        symbol: 'DEEP',
        decimals: 6,
        description: 'Official DeepBook v3 token',
        iconUrl: '',
        supplyRaw: '10000000000000000',
        supplyFormatted: 10_000_000_000,
      },
      packageVersion: 1,
      deployAgeDays: 500,
      moduleNames: ['deep'],
      structNames: ['deep::DEEP'],
      dangerousFunctions: [],
      packageEntryTraps: [],
      otwValid: true,
      capQueryOk: true,
      capOwnership: [
        {
          capType: 'TreasuryCap',
          objectId: '0x032a111122223333',
          ownerKind: 'ObjectOwner',
          ownerAddress: '0x032a999988881ffe',
          wrappedImmutableBurnOnly: true,
          wrapperType: '0xdeeb7a4662eec9f2f3def03fb937a663dddaa2e215b8078a284d026b7946c270::deep::ProtectedTreasury',
        },
      ],
      honeypot: CLEAN_HONEYPOT,
    });
    expect(res.checks.find((c) => c.id === 'treasury-cap')?.status).toBe('pass');
    expect(res.checks.find((c) => c.id === 'treasury-cap')?.evidence).toContain('ProtectedTreasury');
    expect(res.score).toBe(100);
  });

  it('still warns when TreasuryCap is ObjectOwner inside an unverified mutable wrapper', () => {
    const res = evaluateDeepSecurityChecks({
      coinType: '0xabc::foo::FOO',
      metadata: null,
      packageVersion: 1,
      moduleNames: ['foo'],
      structNames: [],
      dangerousFunctions: [],
      packageEntryTraps: [],
      otwValid: true,
      capQueryOk: true,
      capOwnership: [
        {
          capType: 'TreasuryCap',
          objectId: '0x1',
          ownerKind: 'ObjectOwner',
          ownerAddress: '0x9',
          wrappedImmutableBurnOnly: false,
        },
      ],
      honeypot: CLEAN_HONEYPOT,
    });
    expect(res.checks.find((c) => c.id === 'treasury-cap')?.status).toBe('warn');
    expect(res.checks.find((c) => c.id === 'treasury-cap')?.scoreDelta).toBe(-22);
  });
});

describe('Plan 2 — DeepBook /ohclv Outlier Wick Filter & Margin Liquidation Solver', () => {
  it('clips and flags the real XBTC_USDC $85,998 vs $49,716 (+73%) freak wick while preserving rawHigh', () => {
    const candles = Array.from({ length: 10 }, (_, i) => ({
      bucketStartMs: 1_798_200_000_000 + i * 3_600_000,
      open: 49_500,
      high: i === 6 ? 85_998 : 50_100,
      low: 49_200,
      close: 49_716,
      volumeBase: 1.5,
      buyVolumeBase: 0,
      sellVolumeBase: 0,
      tradeCount: 4,
    }));
    const out = filterOutlierOhlcvWicks(candles, { maxDeviationPct: 25 });
    const spike = out[6]!;
    expect(spike.outlierFlagged).toBe(true);
    expect(spike.rawHigh).toBe(85_998);
    expect(spike.high).toBeLessThan(65_000);
    expect(spike.outlierReason).toContain('85998');
    expect(out[0]!.outlierFlagged).toBe(false);
  });

  it('solves long/short liquidation prices and reacts to the R_liq sensitivity slider', () => {
    const states = [
      // Long SUI: B=1000 SUI collateral, D_Q=420 USDC debt -> at R_liq=1.10, P_liq = 0.462
      { marginManagerId: 'long-1', poolId: 'SUI_USDC', baseAsset: 1000, quoteAsset: 0, baseDebt: 0, quoteDebt: 420, riskRatio: 1.4, currentPrice: 0.59 },
      // Short SUI: Q=1000 USDC collateral, D_B=1000 SUI debt -> at R_liq=1.10, P_liq = 1000/1100 = 0.9091
      { marginManagerId: 'short-1', poolId: 'SUI_USDC', baseAsset: 0, quoteAsset: 1000, baseDebt: 1000, quoteDebt: 0, riskRatio: 1.6, currentPrice: 0.59 },
      // Dust position (< $1) filtered out
      { marginManagerId: 'dust-1', poolId: 'SUI_USDC', baseAsset: 1, quoteAsset: 0, baseDebt: 0, quoteDebt: 0.2, riskRatio: 3.0, currentPrice: 0.59 },
    ];
    const r110 = computeMarginLiquidationLevels(states, { liquidationRiskRatio: 1.1, spotPriceUsd: 0.59 });
    const r120 = computeMarginLiquidationLevels(states, { liquidationRiskRatio: 1.2, spotPriceUsd: 0.59 });

    expect(r110.longCount).toBe(1);
    expect(r110.shortCount).toBe(1);
    const l110 = r110.points.find((p) => p.marginManagerId === 'long-1')!;
    const s110 = r110.points.find((p) => p.marginManagerId === 'short-1')!;
    expect(l110.liquidationPrice).toBeCloseTo(0.462, 3);
    expect(s110.liquidationPrice).toBeCloseTo(0.9091, 3);
    expect(l110.provenance).toBe('estimated_liquidation_level');

    const l120 = r120.points.find((p) => p.marginManagerId === 'long-1')!;
    expect(l120.liquidationPrice).toBeGreaterThan(l110.liquidationPrice);
  });
});

describe('Plan 2 — Provider Adapters (Inodra ?at= Guard, Tide Null Prices, Aftermath/NAVI)', () => {
  it('validates exact Inodra balances-at match (nested data envelope) and catches silent live-tip fallback', () => {
    const okNested = validateInodraAsOfTimestamp('2026-11-01T00:00:00Z', {
      data: {
        address: '0xb1a9',
        asOfTimestamp: '2026-10-31T23:59:59.766Z',
        asOfCheckpoint: 340305463,
        balances: [
          { coinType: '0x0000000000000000000000000000000000000000000000000000000000000002::sui::SUI', balance: '2827975397004' },
        ],
      },
      checkpoint: 359858319,
    });
    expect(okNested.ok).toBe(true);
    expect(okNested.balanceRaw).toBe('2827975397004');
    expect(okNested.asOfCheckpoint).toBe(340305463);

    const fallback = validateInodraAsOfTimestamp('2026-11-01T00:00:00Z', {
      data: {
        address: '0xb1a9',
        asOfTimestamp: '2026-12-25T15:20:00Z',
        asOfCheckpoint: 359836767,
        balances: [],
      },
    });
    expect(fallback.ok).toBe(false);
    expect(fallback.warning).toContain('fallback');
  });

  it('never turns missing Tide USD prices into $0', () => {
    const pts = normalizeTidePricesPayload(
      { at: '2026-12-22T06:06:30Z', prices: { '0x2::sui::SUI': 0.5498 } },
      ['0x2::sui::SUI', '0xunknown::meme::MEME'],
    );
    expect(pts[0]!.priceUsd).toBeCloseTo(0.5498, 4);
    expect(pts[0]!.provenance).toBe('actual_observed');
    expect(pts[1]!.priceUsd).toBeNull();
    expect(pts[1]!.provenance).toBe('unavailable_historical');
  });

  it('parses real nested Aftermath Perps and NAVI risk payloads', () => {
    const perps = parseAftermathPerpMarkets({
      markets: [{
        objectId: '0xm1',
        marketParams: { baseAssetSymbol: 'SUIUSD', marginRatioInitial: 0.05, marginRatioMaintenance: 0.025 },
        marketState: { openInterest: 15122.48 },
        indexPrice: 0.59,
        estimatedFundingRate: 0.0001,
      }],
    });
    expect(perps).toHaveLength(1);
    expect(perps[0]!.symbol).toBe('SUIUSD');
    expect(perps[0]!.openInterest).toBeCloseTo(15122.48, 2);
    expect(perps[0]!.venue).toBe('aftermath_perps');
    expect(perps[0]!.provenance).toBe('reconstructed_open_position');

    const navi = parseNaviPoolsRisk({
      data: [{
        suiCoinType: '0x2::sui::SUI',
        token: { symbol: 'SUI' },
        ltv: '750000000000000000000000000',
        ltvValue: 0.75,
        liquidationFactor: { threshold: '0.80', bonus: '0.08' },
        totalSupply: '500000',
        totalBorrow: '150000',
      }],
    });
    expect(navi).toHaveLength(1);
    expect(navi[0]!.symbol).toBe('SUI');
    expect(navi[0]!.ltv).toBe(0.75);
    expect(navi[0]!.liquidationThreshold).toBe(0.8);
    expect(navi[0]!.liquidationBonus).toBe(0.08);
  });
});

describe('Plan 2 — 7-Wallet Mirror Benchmark Classifier (7/7 accuracy)', () => {
  it('correctly classifies all 7 real Mainnet benchmark wallets', () => {
    expect(computeShannonEntropyBits([30])).toBe(0);
    expect(computeShannonEntropyBits([15, 15])).toBe(1);

    const cases = [
      {
        expect: 'treasury_foundation',
        input: { address: '0xb1a9', sentTxCount: 17, receivedTxCount: 80, uniquePackages: 16, entropyBits: 3.57, stakedObjectCount: 0, sampleMoveCalls: ['transfer_objects'], knownLabel: 'lofifoundation.sui' },
      },
      {
        expect: 'exchange_payout_hub',
        input: { address: '0x2e47', sentTxCount: 30, uniquePackages: 1, entropyBits: 0, stakedObjectCount: 0, sampleMoveCalls: ['0x2::coin::send_funds'], knownLabel: 'Coinbase Hot Wallet 3' },
      },
      {
        expect: 'active_perp_trader',
        input: { address: '0xfd26', sentTxCount: 30, uniquePackages: 10, entropyBits: 2.324, stakedObjectCount: 0, sampleMoveCalls: ['clearing_house::place_order'] },
      },
      {
        expect: 'defi_power_user',
        input: { address: '0xc7e1', sentTxCount: 30, uniquePackages: 21, entropyBits: 2.763, stakedObjectCount: 0, sampleMoveCalls: ['lending_market::claim_rewards'] },
      },
      {
        expect: 'active_perp_trader',
        input: { address: '0xd4b5', sentTxCount: 30, uniquePackages: 23, entropyBits: 3.925, stakedObjectCount: 0, sampleMoveCalls: ['pyth::update', 'cetus::swap'] },
      },
      {
        expect: 'token_deployer',
        input: { address: '0x6fe4', sentTxCount: 30, uniquePackages: 22, entropyBits: 3.601, stakedObjectCount: 0, hasPublishCommand: true, sampleMoveCalls: ['lp_burn::burn'], knownLabel: 'Lofi The Yeti deployer' },
      },
      {
        expect: 'long_term_staker',
        input: { address: '0xcb7e', sentTxCount: 10, uniquePackages: 4, entropyBits: 1.689, stakedObjectCount: 32, sampleMoveCalls: ['sui_system::request_add_stake'], knownLabel: 'Mysten-2 validator' },
      },
    ];

    for (const c of cases) {
      const res = classifyWalletMirror(c.input);
      expect(res.archetype, `${c.input.address} should classify as ${c.expect}`).toBe(c.expect);
    }
  });
});

describe('Plan 2 — Cloudflare Edge Worker /api/edge/intel/* guards', () => {
  const mockEnv = { ASSETS: { fetch: async () => new Response('ok') } };

  it('reports generic intel availability without leaking secret values or key config flags', async () => {
    const res = await edgeWorker.fetch(
      new Request('https://example.workers.dev/api/edge/intel/status'),
      { ...mockEnv, INODRA_API_KEY: 'super_secret_should_never_leak' },
    );
    expect(res.status).toBe(200);
    expect(res.headers.get('Strict-Transport-Security')).toContain('max-age=');
    expect(res.headers.get('Content-Security-Policy')).toContain("default-src 'none'");
    const bodyText = await res.text();
    expect(bodyText).not.toContain('super_secret_should_never_leak');
    const json = JSON.parse(bodyText) as Record<string, unknown>;
    expect(json.intelAvailable).toBe(true);
    expect(json.tideKeyConfigured).toBeUndefined();
    expect(json.inodraKeyConfigured).toBeUndefined();
  });

  it('returns 503 when INODRA_API_KEY is missing and 502 on silent timestamp mismatch', async () => {
    const missing = await edgeWorker.fetch(
      new Request('https://example.workers.dev/api/edge/intel/wallet/balances-at?address=0x2&at=2026-11-01T00:00:00Z'),
      mockEnv,
    );
    expect(missing.status).toBe(503);

    const spy = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(JSON.stringify({ address: '0x2', asOfTimestamp: '2026-12-25T15:00:00Z', balance: '999' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    );
    try {
      const mismatch = await edgeWorker.fetch(
        new Request('https://example.workers.dev/api/edge/intel/wallet/balances-at?address=0x2&at=2026-11-01T00:00:00Z'),
        { ...mockEnv, INODRA_API_KEY: 'test_key' },
      );
      expect(mismatch.status).toBe(502);
      const body = (await mismatch.json()) as { error: string };
      expect(body.error).toBe('as_of_timestamp_mismatch');
    } finally {
      spy.mockRestore();
    }
  });
});
