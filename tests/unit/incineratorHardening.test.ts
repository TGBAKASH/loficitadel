import { describe, expect, it } from 'vitest';
import {
  chunkIncineratorPlan,
  computeTightGasBudget,
  dryRunIncineratorWithIsolation,
  isSuiCoinType,
  pickNonZeroGasPayment,
  type IncineratorDryRunReceipt,
  type IncineratorSelectionPlan,
} from '../../apps/web/src/lib/incineratorPtb';

const makeZero = (id: string, coinType = '0xabc::meme::MEME', symbol = 'MEME') => ({
  objectId: id,
  version: '1',
  digest: '11111111111111111111111111111111',
  coinType,
  symbol,
  estimatedRefundMist: '988000',
  estimatedRefundSui: 0.000988,
});

const makeReceipt = (ok: boolean, error?: string, netProfitSui = 0.005): IncineratorDryRunReceipt => ({
  ok,
  network: 'mainnet',
  txBytesB64: ok ? 'AQID' : '',
  commandCount: 1,
  deletedEstimate: ok ? 1 : 0,
  computationCostMist: '1000000',
  storageCostMist: '500000',
  storageRebateMist: ok ? '6500000' : '0',
  netProfitMist: ok ? '5000000' : '0',
  netProfitSui: ok ? netProfitSui : 0,
  storageRebateSui: ok ? 0.0065 : 0,
  gasFeeGrossSui: 0.0015,
  isProfitable: ok && netProfitSui > 0,
  balanceChanges: [],
  error,
});

describe('Mainnet Rent Refund Hardening', () => {
  it('detects padded and unpadded native SUI coin types accurately', () => {
    expect(isSuiCoinType('0x2::sui::SUI')).toBe(true);
    expect(isSuiCoinType('0x0000000000000000000000000000000000000000000000000000000000000002::sui::SUI')).toBe(true);
    expect(isSuiCoinType('0xabc::lofi::LOFI')).toBe(false);
  });

  it('pins strictly non-zero Coin<SUI> gas refs excluding zero-balance objects destroyed in PTB', () => {
    const zeroSuiId = '0x000000000000000000000000000000000000000000000000000000000000000a';
    const tinyZero = '0x000000000000000000000000000000000000000000000000000000000000000b';
    const goodSmall = '0x000000000000000000000000000000000000000000000000000000000000000c';
    const goodLarge = '0x000000000000000000000000000000000000000000000000000000000000000d';

    const picked = pickNonZeroGasPayment(
      [
        { objectId: zeroSuiId, version: '1', digest: 'd1', balanceRaw: 100_000n },
        { objectId: tinyZero, version: '1', digest: 'd2', balanceRaw: 0n },
        { objectId: goodSmall, version: '1', digest: 'd3', balanceRaw: 4_000_000n },
        { objectId: goodLarge, version: '1', digest: 'd4', balanceRaw: 15_000_000n },
      ],
      new Set([zeroSuiId.toLowerCase()]),
    );

    expect(picked.map((c) => c.objectId)).toEqual([goodLarge, goodSmall]);
  });

  it('computes tight validator-derived gas budget suitable for low-SUI wallets', () => {
    // Low-cost simulation (0.001 + 0.001 SUI) -> 0.004 SUI budget (fits inside 0.005 SUI wallet!)
    expect(computeTightGasBudget(1_000_000n, 1_000_000n)).toBe(4_000_000n);
    // Floor prevents sub-minimum budget
    expect(computeTightGasBudget(100_000n, 100_000n)).toBe(3_000_000n);
    // Ceiling caps runaway budgets
    expect(computeTightGasBudget(80_000_000n, 10_000_000n)).toBe(50_000_000n);
  });

  it('bisects and automatically skips a frozen DenyList coin while keeping all healthy coins', async () => {
    const frozenId = '0xfrozen0000000000000000000000000000000000000000000000000000000001';
    const plan: IncineratorSelectionPlan = {
      zeroCoins: [
        makeZero('0x1111111111111111111111111111111111111111111111111111111111111111', '0x1::a::A', 'AAA'),
        makeZero('0x2222222222222222222222222222222222222222222222222222222222222222', '0x2::b::B', 'BBB'),
        makeZero(frozenId, '0xbad::frozen::USD', 'FRZ'),
        makeZero('0x3333333333333333333333333333333333333333333333333333333333333333', '0x3::c::C', 'CCC'),
      ],
      mergeGroups: [],
      quarantineObjectIds: [],
      waterLegacyPct: 0,
    };

    const res = await dryRunIncineratorWithIsolation(
      plan,
      '0x0000000000000000000000000000000000000000000000000000000000000abc',
      'mainnet',
      async (subPlan) => {
        const hasFrozen = subPlan.zeroCoins.some((z) => z.objectId === frozenId);
        return hasFrozen
          ? makeReceipt(false, 'Object is paused by DenyList')
          : makeReceipt(true, undefined, subPlan.zeroCoins.length * 0.001);
      },
    );

    expect(res.receipt.ok).toBe(true);
    expect(res.skippedObjects).toHaveLength(1);
    expect(res.skippedObjects[0]!.objectId).toBe(frozenId);
    expect(res.skippedObjects[0]!.label).toBe('FRZ');
    expect(res.receipt.netProfitSui).toBeCloseTo(0.003, 5);
  });

  it('chunks large plans across sequential batches and applies water split only on batch 0', () => {
    const zeros = Array.from({ length: 420 }, (_, i) =>
      makeZero(`0x${(i + 1).toString(16).padStart(64, '0')}`),
    );
    const batches = chunkIncineratorPlan({
      zeroCoins: zeros,
      mergeGroups: [],
      quarantineObjectIds: [],
      waterLegacyPct: 2,
    });

    expect(batches.length).toBeGreaterThan(1);
    expect(batches[0]!.waterLegacyPct).toBe(2);
    expect(batches[1]!.waterLegacyPct).toBe(0);
    const total = batches.reduce((acc, b) => acc + b.zeroCoins.length, 0);
    expect(total).toBe(420);
  });
});
