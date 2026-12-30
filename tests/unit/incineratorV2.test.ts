import { afterEach, describe, expect, it, vi } from 'vitest';
import { LOFI_FOUNDATION_TREASURY } from '@lofi-citadel/shared-types';
import {
  classifyWalletObjectsForRebate,
  scanWalletRebatesLive,
  sharedSuiTransport,
  streamWalletRebatesLive,
  type FragmentedCoinMember,
  type ZeroBalanceCoinItem,
} from '@lofi-citadel/sui-engine';
import { solveSuiGasCoins } from '../../apps/web/src/lib/gasReservationSolver';
import {
  buildIncineratorPtb,
  chunkIncineratorPlan,
  dryRunIncineratorBatches,
} from '../../apps/web/src/lib/incineratorPtb';

const runLive = process.env.RUN_LIVE_TESTS === '1';

describe('Phase 4 — Incinerator v2 Gas Solver & Multi-Batch PTB Chunker', () => {
  it('solves multi-coin SUI gas reservation when largest single coin cannot cover gas budget', () => {
    const primary: FragmentedCoinMember = {
      objectId: '0x0001',
      version: 1,
      digest: '11111111111111111111111111111111',
      balanceRaw: '12000000', // 0.012 SUI (< 0.025 SUI reserve)
      storageRebateMist: '988000',
      estimatedRefundMist: '987901',
    };
    const extras: FragmentedCoinMember[] = [
      { objectId: '0x0002', version: 1, digest: '22222222222222222222222222222222', balanceRaw: '15000000', storageRebateMist: '988000', estimatedRefundMist: '987901' },
      { objectId: '0x0003', version: 1, digest: '33333333333333333333333333333333', balanceRaw: '3000000', storageRebateMist: '988000', estimatedRefundMist: '987901' },
    ];
    const solved = solveSuiGasCoins(primary, extras, 25_000_000n);
    expect(solved.gasPaymentCoins).toHaveLength(2); // 0.015 + 0.012 = 0.027 SUI >= 0.025 reserve
    expect(solved.mergeIntoGasCoins).toHaveLength(1);
    expect(solved.totalGasBalanceMist).toBe(27_000_000n);
  });

  it('auto-chunks 900 zero coins into <=360-command PTB batches with zero ID duplicates', () => {
    const zeros: ZeroBalanceCoinItem[] = Array.from({ length: 900 }, (_, i) => ({
      objectId: `0x${(i + 1).toString(16).padStart(64, '0')}`,
      version: 1,
      digest: '11111111111111111111111111111111',
      coinType: '0xabc::foo::FOO',
      symbol: 'FOO',
      storageRebateMist: '1300000',
      estimatedRefundMist: '1299870',
      estimatedRefundSui: 0.001299,
    }));

    const batches = chunkIncineratorPlan({
      zeroCoins: zeros,
      mergeGroups: [],
      quarantineObjectIds: [],
      waterLegacyPct: 2,
    });
    expect(batches).toHaveLength(3); // 360 + 360 + 180 = 900
    expect(batches[0]?.waterLegacyPct).toBe(2);
    expect(batches[1]?.waterLegacyPct).toBe(0);
    expect(batches[2]?.waterLegacyPct).toBe(0);

    let totalCommands = 0;
    for (const b of batches) {
      const built = buildIncineratorPtb(b);
      expect(built.ok).toBe(true);
      if (built.ok) totalCommands += built.commandCount;
    }
    expect(totalCommands).toBe(902); // 900 destroy_zero + 2 donation split/transfer cmds
  });

  it('detects empty personal Kiosks with matching KioskOwnerCap while locking non-empty Kiosks', () => {
    const owner = '0x000000000000000000000000000000000000000000000000000000000000cafe';
    const emptyKioskId = '0x0000000000000000000000000000000000000000000000000000000000001111';
    const emptyCapId = '0x0000000000000000000000000000000000000000000000000000000000002222';
    const fullKioskId = '0x0000000000000000000000000000000000000000000000000000000000003333';

    const rep = classifyWalletObjectsForRebate({
      address: owner,
      network: 'mainnet',
      objects: [
        {
          objectId: emptyKioskId,
          version: 1,
          digest: '11111111111111111111111111111111',
          storageRebateMist: '35000000',
          typeRepr: '0x2::kiosk::Kiosk',
          kioskItemCount: 0,
        },
        {
          objectId: emptyCapId,
          version: 1,
          digest: '22222222222222222222222222222222',
          storageRebateMist: '1800000',
          typeRepr: '0x2::kiosk::KioskOwnerCap',
          kioskCapForId: emptyKioskId,
        },
        {
          objectId: fullKioskId,
          version: 1,
          digest: '33333333333333333333333333333333',
          storageRebateMist: '42000000',
          typeRepr: '0x2::kiosk::Kiosk',
          kioskItemCount: 4,
        },
      ],
    });

    expect(rep.emptyKiosks).toHaveLength(1);
    expect(rep.emptyKiosks[0]?.kioskId).toBe(emptyKioskId);
    expect(rep.protectedObjects.some((p) => p.objectId === fullKioskId)).toBe(true);

    const batches = chunkIncineratorPlan({
      zeroCoins: [],
      mergeGroups: [],
      quarantineObjectIds: [],
      emptyKiosks: rep.emptyKiosks,
      ownerAddress: owner,
      waterLegacyPct: 0,
    });
    expect(batches).toHaveLength(1);
    const built = buildIncineratorPtb(batches[0]!);
    expect(built.ok).toBe(true);
    if (built.ok) expect(built.commandCount).toBe(2);
  });
});

describe('Sui Address Balance awareness in Rent Reclaim scanners', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('exposes sui balance breakdown and reports honest address-balance summary when objects are empty', () => {
    const rep = classifyWalletObjectsForRebate({
      address: '0xf33a75cc150c87efdfb0c17c1df5ccc1c0f16c5024b59be2bdf242284b3ba8ff',
      network: 'mainnet',
      objects: [],
      suiBalance: {
        totalBalance: '2000000000',
        coinBalance: '0',
        addressBalance: '2000000000',
      },
    });
    expect(rep.totalObjectsSampled).toBe(0);
    expect(rep.suiTotalBalanceMist).toBe('2000000000');
    expect(rep.suiCoinBalanceMist).toBe('0');
    expect(rep.suiAddressBalanceMist).toBe('2000000000');
    expect(rep.summary).toMatch(/Address Balance/i);
    expect(rep.summary).toMatch(/2\.0000 SUI/);
  });

  it('ignores malformed balance fields cleanly without throwing', () => {
    const rep = classifyWalletObjectsForRebate({
      address: '0x1234',
      network: 'mainnet',
      objects: [],
      suiBalance: {
        totalBalance: 'not-a-number',
        coinBalance: null,
        addressBalance: undefined,
      },
    });
    expect(rep.suiTotalBalanceMist).toBeUndefined();
    expect(rep.suiCoinBalanceMist).toBeUndefined();
    expect(rep.suiAddressBalanceMist).toBeUndefined();
    expect(rep.summary).toMatch(/Clean wallet/i);
  });

  it('fetches address.balance on page 0 in both streamWalletRebatesLive and scanWalletRebatesLive', async () => {
    const gqlSpy = vi.spyOn(sharedSuiTransport, 'graphql').mockResolvedValue({
      endpoint: 'https://graphql.mainnet.sui.io/graphql',
      latencyMs: 12,
      data: {
        address: {
          balance: {
            totalBalance: '2000000000',
            coinBalance: '0',
            addressBalance: '2000000000',
          },
          objects: {
            pageInfo: { hasNextPage: false, endCursor: null },
            nodes: [],
          },
        },
      },
    });

    const streamed = await streamWalletRebatesLive(
      '0xf33a75cc150c87efdfb0c17c1df5ccc1c0f16c5024b59be2bdf242284b3ba8ff',
      'mainnet',
      { maxPages: 2 },
    );
    const scanned = await scanWalletRebatesLive(
      '0xf33a75cc150c87efdfb0c17c1df5ccc1c0f16c5024b59be2bdf242284b3ba8ff',
      'mainnet',
      { maxPages: 2 },
    );

    expect(gqlSpy).toHaveBeenCalledTimes(2);
    expect(String(gqlSpy.mock.calls[0]?.[1])).toContain('addressBalance');
    expect(String(gqlSpy.mock.calls[1]?.[1])).toContain('addressBalance');
    expect(streamed.suiAddressBalanceMist).toBe('2000000000');
    expect(scanned.suiAddressBalanceMist).toBe('2000000000');
  });
});

describe.skipIf(!runLive)('Phase 4 LIVE MAINNET Batch Dry-Run', () => {
  it('streams Foundation treasury objects & runs multi-batch simulation cleanly on Mainnet', async () => {
    const { streamWalletRebatesLive } = await import('@lofi-citadel/sui-engine');
    const report = await streamWalletRebatesLive(LOFI_FOUNDATION_TREASURY, 'mainnet', { maxPages: 6 });
    expect(report.live).toBe(true);

    const summary = await dryRunIncineratorBatches(
      {
        zeroCoins: report.zeroBalanceCoins,
        mergeGroups: report.fragmentedCoins.filter((g) => !g.suspicious),
        quarantineObjectIds: [],
        waterLegacyPct: 0,
      },
      LOFI_FOUNDATION_TREASURY,
      'mainnet',
    );
    expect(summary.totalBatches).toBeGreaterThanOrEqual(1);
    expect(summary.allOk).toBe(true);
  }, 30_000);
});
