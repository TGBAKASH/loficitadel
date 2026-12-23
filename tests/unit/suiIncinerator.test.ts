import { describe, expect, it } from 'vitest';
import {
  classifyWalletObjectsForRebate,
  extractCoinType,
  refundMist9999,
  type RawWalletObject,
} from '@lofi-citadel/sui-engine';
import { buildIncineratorPtb } from '../../apps/web/src/lib/incineratorPtb';

describe('Sui Incinerator & Storage-Rebate Reclaimer Engine', () => {
  it('computes exact 99.99% Sui Storage Fund rebate in integer MIST', () => {
    expect(refundMist9999(1_000_000n)).toBe(999_900n);
    expect(refundMist9999(988_000n)).toBe(987_901n);
    expect(refundMist9999(0n)).toBe(0n);
  });

  it('normalizes padded Coin<T> type strings cleanly', () => {
    expect(
      extractCoinType(
        '0x0000000000000000000000000000000000000000000000000000000000000002::coin::Coin<0x0000000000000000000000000000000000000000000000000000000000000002::sui::SUI>',
      ),
    ).toBe('0x2::sui::SUI');
  });

  it('classifies empty coins, fragmented coins, spam bait (0 SUI rebate!), and locks UpgradeCap/domains/Kiosk', () => {
    const objects: RawWalletObject[] = [
      // 3 SUI coins -> keep largest (10 SUI), merge 2 extras
      { objectId: '0x0000000000000000000000000000000000000000000000000000000000000001', version: 1, digest: '11111111111111111111111111111111', storageRebateMist: '988000', typeRepr: '0x2::coin::Coin<0x2::sui::SUI>', balanceRaw: '10000000000' },
      { objectId: '0x0000000000000000000000000000000000000000000000000000000000000002', version: 1, digest: '22222222222222222222222222222222', storageRebateMist: '988000', typeRepr: '0x2::coin::Coin<0x2::sui::SUI>', balanceRaw: '2000000000' },
      { objectId: '0x0000000000000000000000000000000000000000000000000000000000000003', version: 1, digest: '33333333333333333333333333333333', storageRebateMist: '988000', typeRepr: '0x2::coin::Coin<0x2::sui::SUI>', balanceRaw: '500000000' },
      // 1 empty zero-balance token coin -> destroy_zero
      { objectId: '0x0000000000000000000000000000000000000000000000000000000000000004', version: 1, digest: '44444444444444444444444444444444', storageRebateMist: '1300000', typeRepr: '0x2::coin::Coin<0xaaa::foo::FOO>', balanceRaw: '0' },
      // 1 homoglyph spam coin -> quarantine (0 SUI rebate!)
      { objectId: '0x0000000000000000000000000000000000000000000000000000000000000005', version: 1, digest: '55555555555555555555555555555555', storageRebateMist: '1300000', typeRepr: '0x2::coin::Coin<0xbad::airdrop::DROP>', balanceRaw: '999' },
      // Protected objects -> NEVER touch
      { objectId: '0x0000000000000000000000000000000000000000000000000000000000000006', version: 1, digest: '66666666666666666666666666666666', storageRebateMist: '1634000', typeRepr: '0x2::package::UpgradeCap' },
      { objectId: '0x0000000000000000000000000000000000000000000000000000000000000007', version: 1, digest: '77777777777777777777777777777777', storageRebateMist: '1500000', typeRepr: '0x5dd1::walrus_names::Name' },
      { objectId: '0x0000000000000000000000000000000000000000000000000000000000000008', version: 1, digest: '88888888888888888888888888888888', storageRebateMist: '2000000', typeRepr: '0x2::kiosk::KioskOwnerCap' },
      // 1 benign unknown object -> opt-in otherObjects
      { objectId: '0x0000000000000000000000000000000000000000000000000000000000000009', version: 1, digest: '99999999999999999999999999999999', storageRebateMist: '1100000', typeRepr: '0x999::badge::OldSticker' },
    ];

    const report = classifyWalletObjectsForRebate({
      address: '0x1234',
      network: 'mainnet',
      objects,
      coinMetaMap: {
        '0xbad::airdrop::DROP': {
          symbol: 'L\u041eFI-AIR',
          name: 'Claim Now Free SUI',
          decimals: 9,
          description: 'Airdrop voucher',
        },
      },
    });

    expect(report.zeroBalanceCoins).toHaveLength(1);
    expect(report.fragmentedCoins).toHaveLength(1);
    expect(report.fragmentedCoins[0]!.mergeCount).toBe(2);
    expect(report.fragmentedCoins[0]!.primaryKeep.objectId).toBe('0x0000000000000000000000000000000000000000000000000000000000000001');
    expect(report.suspiciousJunk).toHaveLength(1);
    expect(report.suspiciousJunk[0]!.rebateOnQuarantineMist).toBe('0');
    expect(report.protectedObjects).toHaveLength(3);
    expect(report.otherObjects).toHaveLength(1);

    // Exact expected gross rebate = 2 SUI extras + 1 zero coin (NOT spam!)
    const expected = refundMist9999(988_000n) * 2n + refundMist9999(1_300_000n);
    expect(report.reclaimableRebateMist).toBe(expected.toString());

    // Build atomic PTB cleanly
    const built = buildIncineratorPtb({
      zeroCoins: report.zeroBalanceCoins,
      mergeGroups: report.fragmentedCoins,
      quarantineObjectIds: [],
      waterLegacyPct: 2,
    });
    expect(built.ok).toBe(true);
    if (built.ok) {
      expect(built.deletedEstimate).toBe(3);
      expect(built.commandCount).toBe(4); // merge SUI + destroy_zero + split donation + transfer donation
      expect(built.expectedGrossRebateMist).toBe(expected);
    }
  });

  it('deduplicates object IDs reused across gas merge, destroy_zero, and 0x0 quarantine', () => {
    const primaryId = '0x0000000000000000000000000000000000000000000000000000000000000001';
    const extraId = '0x0000000000000000000000000000000000000000000000000000000000000002';
    const built = buildIncineratorPtb({
      zeroCoins: [
        { objectId: primaryId, coinType: '0x2::sui::SUI', symbol: 'SUI', storageRebateMist: '1000000', estimatedRefundMist: '999900', version: 1 },
        { objectId: extraId, coinType: '0x2::sui::SUI', symbol: 'SUI', storageRebateMist: '1000000', estimatedRefundMist: '999900', version: 1 },
      ],
      mergeGroups: [
        {
          coinType: '0x2::sui::SUI',
          symbol: 'SUI',
          decimals: 9,
          isSui: true,
          suspicious: false,
          coinCount: 2,
          mergeCount: 1,
          totalBalanceRaw: '1000000000',
          totalBalanceFormatted: 1,
          estimatedRefundMist: '999900',
          primaryKeep: { objectId: primaryId, version: 1, digest: '1111', balanceRaw: '1000000000', storageRebateMist: '1000000' },
          extraToMerge: [{ objectId: extraId, version: 1, digest: '2222', balanceRaw: '0', storageRebateMist: '1000000' }],
        },
      ],
      quarantineObjectIds: [primaryId, extraId],
      waterLegacyPct: 0,
    });
    expect(built.ok).toBe(true);
    if (built.ok) {
      // Only the 1 SUI mergeCoins command should be emitted; colliding zeroCoins & quarantine IDs are skipped!
      expect(built.commandCount).toBe(1);
      expect(built.deletedEstimate).toBe(1);
    }
  });

  it('rejects empty selection plans before building a transaction', () => {
    const built = buildIncineratorPtb({
      zeroCoins: [],
      mergeGroups: [],
      quarantineObjectIds: [],
      waterLegacyPct: 0,
    });
    expect(built.ok).toBe(false);
  });
});
