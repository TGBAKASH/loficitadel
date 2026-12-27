import { describe, expect, it } from 'vitest';
import * as fc from 'fast-check';
import {
  classifyWalletObjectsForRebate,
  refundMist9999,
  type RawWalletObject,
} from '@lofi-citadel/sui-engine';

const PROTECTED_TYPES = [
  '0x2::package::UpgradeCap',
  '0x2::coin::TreasuryCap<0x123::tok::TOK>',
  '0x2::coin::DenyCapV2<0x123::tok::TOK>',
  '0x999::vault::AdminCap',
  '0x2::package::Publisher',
  '0x2::staking_pool::StakedSui',
  '0x2::kiosk::KioskOwnerCap',
  '0xabc::pool::LPPosition',
  '0xabc::clmm::Position',
  '0xabc::deep::BalanceManager',
  '0xabc::suins::SubName',
];

const hexId = (seed: number) => `0x${seed.toString(16).padStart(64, '0')}`;

describe('Property-Based Fuzzing — Storage-Rebate Incinerator Safety Locks (fast-check)', () => {
  it('NEVER places UpgradeCap, TreasuryCap, DenyCap, StakedSui, LP, or KioskOwnerCap into disposable/burn lists', () => {
    fc.assert(
      fc.property(
        fc.shuffledSubarray(PROTECTED_TYPES, { minLength: 1, maxLength: PROTECTED_TYPES.length }),
        fc.bigInt({ min: 0n, max: 100_000_000n }),
        (types, rebate) => {
          const objects: RawWalletObject[] = types.map((typeRepr, i) => ({
            objectId: hexId(i + 1),
            version: 1,
            digest: `dig_${i}`,
            storageRebateMist: rebate.toString(),
            typeRepr,
          }));
          const report = classifyWalletObjectsForRebate({
            address: hexId(999),
            network: 'mainnet',
            objects,
          });
          const protectedIds = new Set(report.protectedObjects.map((p) => p.objectId));
          for (const obj of objects) {
            expect(protectedIds.has(obj.objectId)).toBe(true);
            expect(report.zeroBalanceCoins.some((z) => z.objectId === obj.objectId)).toBe(false);
            expect(report.suspiciousJunk.some((s) => s.objectId === obj.objectId)).toBe(false);
            expect(report.otherObjects.some((o) => o.objectId === obj.objectId)).toBe(false);
          }
        },
      ),
      { numRuns: 3000 },
    );
  });

  it('guarantees refundMist9999 never exceeds input storageRebateMist and returns 0 for <= 0', () => {
    fc.assert(
      fc.property(fc.bigInt({ min: -1_000_000n, max: 1_000_000_000_000n }), (rebate) => {
        const out = refundMist9999(rebate);
        if (rebate <= 0n) {
          expect(out).toBe(0n);
        } else {
          expect(out).toBeGreaterThanOrEqual(0n);
          expect(out).toBeLessThanOrEqual(rebate);
        }
      }),
      { numRuns: 5000 },
    );
  });

  it('NEVER marks a non-zero Coin<T> as a zero-balance destroy_zero target', () => {
    fc.assert(
      fc.property(
        fc.bigInt({ min: 1n, max: 100_000_000_000n }),
        fc.bigInt({ min: 0n, max: 5_000_000n }),
        (balance, rebate) => {
          const obj: RawWalletObject = {
            objectId: hexId(42),
            version: 1,
            digest: 'dig_nz',
            storageRebateMist: rebate.toString(),
            typeRepr: '0x2::coin::Coin<0x2::sui::SUI>',
            balanceRaw: balance.toString(),
          };
          const report = classifyWalletObjectsForRebate({
            address: hexId(1),
            network: 'mainnet',
            objects: [obj],
          });
          expect(report.zeroBalanceCoins).toHaveLength(0);
        },
      ),
      { numRuns: 2000 },
    );
  });
});
