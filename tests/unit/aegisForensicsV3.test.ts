import { describe, expect, it } from 'vitest';
import { LOFI_COIN_TYPE, LOFI_PACKAGE_ID } from '@lofi-citadel/shared-types';
import {
  analyzeNormalizedMoveModules,
  inspectCoinHoldersAndLpLive,
  inspectMoveBytecodeLive,
  inspectUpgradeCapAndVersionsLive,
  runDeepCoinSecurityAuditLive,
} from '@lofi-citadel/sui-engine';

const runLive = process.env.RUN_LIVE_TESTS === '1';

describe('Phase 3 — AEGIS v3 Move ABI, Parameter-Type Cap & Upgrade Detection', () => {
  it('flags mint/freeze/upgrade authority by actual parameter types (not fragile function names)', () => {
    const audit = analyzeNormalizedMoveModules({
      packageId: '0x0000000000000000000000000000000000000000000000000000000000000bad',
      network: 'mainnet',
      version: 2,
      rawModules: [
        {
          name: 'stealth_coin',
          bytes: 'AAAA',
          fileFormatVersion: 6,
          structs: [
            { name: 'STEALTH_COIN', abilities: ['DROP', 'STORE'], fields: [] },
            { name: 'ControlKey', abilities: ['KEY'], fields: [{ name: 'id', type: { repr: '0x2::object::UID' } }] },
          ],
          functions: [
            {
              name: 'totally_innocent_helper',
              isEntry: true,
              visibility: 'PUBLIC',
              parameters: [
                { repr: '&mut 0x2::coin::TreasuryCap<0xbad::stealth_coin::STEALTH_COIN>' },
                { repr: '&mut 0x2::coin::DenyCapV2<0xbad::stealth_coin::STEALTH_COIN>' },
              ],
              return: [],
            },
            {
              name: 'friend_entry_trap',
              isEntry: true,
              visibility: 'FRIEND',
              parameters: [],
              return: [],
            },
            {
              name: 'withdraw_pool_liquidity',
              isEntry: true,
              visibility: 'PUBLIC',
              parameters: [
                { repr: '&0xbad::stealth_coin::AdminCap' },
                { repr: '&mut 0x2::coin::Coin<0x2::sui::SUI>' },
              ],
              return: [],
            },
          ],
        },
      ],
    });

    expect(audit.mintCapabilityEntryFns).toContain('stealth_coin::totally_innocent_helper');
    expect(audit.freezeCapabilityEntryFns).toContain('stealth_coin::totally_innocent_helper');
    expect(audit.friendEntryTraps).toContain('stealth_coin::friend_entry_trap');
    expect(audit.coinDrainRiskFns).toContain('stealth_coin::withdraw_pool_liquidity');
    expect(audit.otwStructs[0]?.validDropOnly).toBe(false);
  });
});

describe.skipIf(!runLive)('Phase 3 LIVE MAINNET Forensics Verification', () => {
  it('resolves $LOFI real genesis UpgradeCap, packageVersions & Move bytecode ABI on Mainnet', async () => {
    const [upg, bytecode, full] = await Promise.all([
      inspectUpgradeCapAndVersionsLive(LOFI_PACKAGE_ID, 'mainnet'),
      inspectMoveBytecodeLive(LOFI_PACKAGE_ID, 'mainnet'),
      runDeepCoinSecurityAuditLive(LOFI_COIN_TYPE, 'mainnet'),
    ]);

    expect(upg.live).toBe(true);
    expect(upg.upgradeCapId).toBeTruthy();
    expect(upg.deployerAddress).toMatch(/^0x6fe47d26/);
    expect(bytecode.live).toBe(true);
    expect(bytecode.modules.some((m) => m.name === 'LOFI')).toBe(true);
    expect(full.upgradeCap?.upgradeCapId).toBe(upg.upgradeCapId);
    expect(full.bytecodeAudit?.modules.length).toBeGreaterThanOrEqual(1);
  }, 30_000);

  it('samples real Mainnet $LOFI holders, deployer lineage & DexScreener pool liquidity', async () => {
    const report = await inspectCoinHoldersAndLpLive({
      coinType: LOFI_COIN_TYPE,
      decimals: 9,
      deployerAddress: '0x6fe47d26b342d668fd11d0d09802c66e1ff2e0538308fecbc37ae842336028ab',
      network: 'mainnet',
    });
    expect(report.live).toBe(true);
    expect(report.holders.length).toBeGreaterThan(0);
    expect(report.liquiditySummary.poolCount).toBeGreaterThan(0);
    expect(report.liquiditySummary.totalLiquidityUsd).toBeGreaterThan(1000);
  }, 25_000);
});
