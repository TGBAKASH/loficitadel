import { describe, expect, it } from 'vitest';
import {
  buildDirectWaterDonationPtb,
  fetchLiveFoundationLedger,
} from '../../apps/web/src/lib/waterDonationLive';
import {
  buildCreatePolicyVaultPtb,
  buildCreateTreasuryVaultPtb,
} from '../../apps/web/src/lib/policyVaultClient';
import { sharedDualWalrusClient } from '@lofi-citadel/walrus-sdk';
import {
  compileAndSimulateSwapPtb,
  discoverUserBalanceManagersLive,
  fetchChainHeartbeatLive,
  fetchDeepBookMarketSummariesLive,
  fetchDeepBookRecentTradesLive,
  inspectCoinHoldersAndLpLive,
  inspectMoveBytecodeLive,
  inspectUpgradeCapAndVersionsLive,
  resolveSuinsForward,
  resolveSuinsReverse,
  streamWalletRebatesLive,
} from '@lofi-citadel/sui-engine';
import { LOFI_COIN_TYPE, LOFI_FOUNDATION_TREASURY, SUI_COIN_TYPE } from '@lofi-citadel/shared-types';

const RUN_LIVE = process.env.RUN_LIVE_TESTS === '1';

describe('Mainnet Execution & Forensics Suite', () => {
  it('builds valid non-custodial Sui & Testnet PolicyVault/TreasuryVault/Donation PTBs', async () => {
    const pvTx = buildCreatePolicyVaultPtb({
      senderAddress: LOFI_FOUNDATION_TREASURY,
      dailySpendCapSui: 0.5,
      maxSlippageBps: 150,
      network: 'testnet',
    });
    expect(pvTx.getData().commands.length).toBeGreaterThanOrEqual(1);

    const tvTx = buildCreateTreasuryVaultPtb({
      senderAddress: LOFI_FOUNDATION_TREASURY,
      dailyWithdrawCapSui: 0.5,
      maxSlippageBps: 100,
      network: 'testnet',
    });
    expect(tvTx.getData().commands.length).toBeGreaterThanOrEqual(1);

    const don = await buildDirectWaterDonationPtb(
      {
        senderAddress: LOFI_FOUNDATION_TREASURY,
        amountUi: 1.5,
        coinSymbol: 'SUI',
        siteId: 'pk-thar',
        livePrices: { suiUsd: 0.584 },
      },
      'mainnet',
    );
    expect(don.estimatedLiters).toBe(Math.round(1.5 * 0.584 * 425));
    expect(don.tx.getData().commands.length).toBeGreaterThanOrEqual(2);

    const donNoPrice = await buildDirectWaterDonationPtb(
      { senderAddress: LOFI_FOUNDATION_TREASURY, amountUi: 1.5, coinSymbol: 'SUI', siteId: 'pk-thar' },
      'mainnet',
    );
    expect(donNoPrice.estimatedLiters).toBe(0);
  });

  it.skipIf(!RUN_LIVE)('verifies live Mainnet heartbeat, SuiNS, UpgradeCap, Move ABI, Walrus Mainnet & Foundation ledger', async () => {
    const [hb, lofiAddr, backDomain, relayTip, ledger] = await Promise.all([
      fetchChainHeartbeatLive('mainnet'),
      resolveSuinsForward('lofi.sui', 'mainnet'),
      resolveSuinsReverse(LOFI_FOUNDATION_TREASURY, 'mainnet'),
      sharedDualWalrusClient.inspectUploadRelayTip('mainnet'),
      fetchLiveFoundationLedger('mainnet', 6),
    ]);

    expect(hb.epochId).toBeGreaterThan(0);
    expect(hb.checkpoint).toBeGreaterThan(1_000_000);
    expect(lofiAddr).toMatch(/^0x[0-9a-f]{64}$/);
    expect(backDomain === null || backDomain.endsWith('.sui')).toBe(true);
    expect(relayTip.reachable).toBe(true);
    expect(ledger.treasuryAddress).toBe(LOFI_FOUNDATION_TREASURY);
  }, 30_000);

  it.skipIf(!RUN_LIVE)('executes live Mainnet LOFI inspection, DeepBook v3 summary/trades, wallet rebate stream & swap dry-run', async () => {
    const pkgId = LOFI_COIN_TYPE.split('::')[0]!;
    const [up, abi, holders, summaries, trades, managers, rebate, swapDry] = await Promise.all([
      inspectUpgradeCapAndVersionsLive(pkgId, 'mainnet'),
      inspectMoveBytecodeLive(pkgId, 'mainnet'),
      inspectCoinHoldersAndLpLive({ coinType: LOFI_COIN_TYPE, decimals: 9, network: 'mainnet' }),
      fetchDeepBookMarketSummariesLive('mainnet'),
      fetchDeepBookRecentTradesLive('SUI_USDC', 'mainnet', 25),
      discoverUserBalanceManagersLive(LOFI_FOUNDATION_TREASURY, 'mainnet'),
      streamWalletRebatesLive(LOFI_FOUNDATION_TREASURY, 'mainnet', { maxPages: 2 }),
      compileAndSimulateSwapPtb({
        walletAddress: LOFI_FOUNDATION_TREASURY,
        from: { symbol: 'SUI', coinType: SUI_COIN_TYPE, decimals: 9 },
        to: { symbol: 'LOFI', coinType: LOFI_COIN_TYPE, decimals: 9 },
        amountIn: 1,
        slippageBps: 100,
        waterSplitBps: 0,
      }),
    ]);

    expect(up.live).toBe(true);
    expect(abi.modules.length).toBeGreaterThanOrEqual(1);
    expect(holders.live).toBe(true);
    expect(summaries.length).toBeGreaterThan(5);
    expect(trades.length).toBeGreaterThan(0);
    expect(Array.isArray(managers)).toBe(true);
    expect(rebate.live).toBe(true);
    expect(swapDry.ok).toBe(true);
    expect(swapDry.simulatedSuccess).toBe(true);
  }, 45_000);
});
