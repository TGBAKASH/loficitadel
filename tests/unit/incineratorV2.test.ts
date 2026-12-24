import { describe, expect, it } from 'vitest';
import { LOFI_FOUNDATION_TREASURY } from '@lofi-citadel/shared-types';
import { type ZeroBalanceCoinItem, type FragmentedCoinMember } from '@lofi-citadel/sui-engine';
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
