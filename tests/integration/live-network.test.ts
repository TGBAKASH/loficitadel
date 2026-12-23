import { describe, expect, it } from 'vitest';
import {
  CITADEL_TESTNET_DEPLOYMENTS,
  LOFI_COIN_TYPE,
  LOFI_FOUNDATION_TREASURY,
  LOFI_PACKAGE_ID,
} from '@lofi-citadel/shared-types';
import {
  SWAP_ROUTE_PAIRS,
  auditNormalizedMovePackage,
  fetchDeepBookOrderbookLive,
  fetchFoundationTreasuryLive,
  fetchMultiDexRoutesLive,
  fetchNormalizedPackageLive,
  inspectTxDigestLive,
  runDeepCoinSecurityAuditLive,
  scanWalletHotCapsLive,
  scanWalletRebatesLive,
} from '@lofi-citadel/sui-engine';
import { sha256HexAsync, utf8ToBytes } from '@lofi-citadel/pqc-core';
import { dryRunIncineratorPtb } from '../../apps/web/src/lib/incineratorPtb';
import {
  fetchDemoPolicyVaultLive,
  simulatePolicyVaultSpend,
  simulatePolicyVaultUnauthorizedPause,
} from '../../apps/web/src/lib/policyVaultClient';

const runLive = process.env.RUN_LIVE_TESTS === '1';

describe.skipIf(!runLive)('REAL LIVE-WORLD SUI, MULTI-DEX & WALRUS TESTS', () => {
  it('queries real Mainnet multi-DEX routes across Cetus v3 + Aftermath SOR for SUI -> LOFI', async () => {
    const pair = SWAP_ROUTE_PAIRS.find((p) => p.id === 'SUI_LOFI')!;
    const res = await fetchMultiDexRoutesLive({
      from: pair.from,
      to: pair.to,
      amountIn: 10,
      timeoutMs: 12_000,
    });
    console.info('[LIVE SUI->LOFI]', {
      bestVenue: res.bestVenue,
      bestOut: res.bestAmountOut,
      savingsPct: res.spreadSavingsPct,
      crossDeltaPct: res.crossAggregatorDeltaPct,
      venues: res.quotes.map((q) => ({ v: q.venueLabel, ok: q.ok, out: q.amountOut, err: q.error })),
    });
    expect(res.live).toBe(true);
    expect(res.dataOrigin).toBe('LIVE_MAINNET');
    expect(res.bestAmountOut).toBeGreaterThan(0);
    expect(res.quotes.filter((q) => q.ok).length).toBeGreaterThanOrEqual(2);
  }, 30_000);

  it('queries real Mainnet DeepBook v3 L2 orderbook (SUI_USDC) and Foundation treasury', async () => {
    const book = await fetchDeepBookOrderbookLive('SUI_USDC', 'mainnet', 10_000);
    const fnd = await fetchFoundationTreasuryLive('mainnet');
    console.info('[LIVE DEEPBOOK + FOUNDATION]', {
      suiUsdcMid: book.midPrice,
      spreadBps: book.spreadBps,
      bids: book.bids.length,
      asks: book.asks.length,
      foundationSui: fnd.suiBalance,
    });
    expect(book.source).toBe('deepbook_v3_live');
    expect(book.midPrice).toBeGreaterThan(0.05);
    expect(fnd.suiBalance).toBeGreaterThanOrEqual(0);
  }, 25_000);

  it('audits real Sui Testnet citadel_core & Mainnet $LOFI Move packages via GraphQL', async () => {
    const testnetPkg = await fetchNormalizedPackageLive(
      CITADEL_TESTNET_DEPLOYMENTS.packages.citadel_core.packageId,
      'testnet',
    );
    const testnetAudit = auditNormalizedMovePackage(testnetPkg.input);
    const lofiPkg = await fetchNormalizedPackageLive(LOFI_PACKAGE_ID, 'mainnet');
    const lofiAudit = auditNormalizedMovePackage(lofiPkg.input);
    console.info('[LIVE MOVE AUDITS]', {
      citadelModules: Object.keys(testnetPkg.input.modules),
      citadelGrade: testnetAudit.grade,
      lofiModules: Object.keys(lofiPkg.input.modules),
      lofiGrade: lofiAudit.grade,
    });
    expect(testnetPkg.rawModuleCount).toBeGreaterThanOrEqual(3);
    expect(Object.keys(lofiPkg.input.modules)).toContain('LOFI');
  }, 25_000);

  it('uploads real bytes to Walrus Testnet and verifies SHA-256 byte-for-byte on aggregator', async () => {
    const payload = utf8ToBytes(`lofi-citadel-live-proof-${Date.now()}`);
    const localSha = await sha256HexAsync(payload);
    const pubRes = await fetch('https://walrus-testnet-publisher.nodes.guru/v1/blobs?epochs=1', {
      method: 'PUT',
      headers: { 'Content-Type': 'text/plain' },
      body: new Blob([payload.slice().buffer as ArrayBuffer], { type: 'text/plain' }),
    });
    expect(pubRes.ok).toBe(true);
    const pubJson = (await pubRes.json()) as {
      newlyCreated?: { blobObject?: { blobId?: string } };
      alreadyCertified?: { blobId?: string };
    };
    const blobId = pubJson.newlyCreated?.blobObject?.blobId ?? pubJson.alreadyCertified?.blobId;
    expect(blobId).toBeTruthy();

    const aggRes = await fetch(`https://walrus-testnet-aggregator.nodes.guru/v1/blobs/${encodeURIComponent(blobId!)}`);
    expect(aggRes.ok).toBe(true);
    const downloaded = new Uint8Array(await aggRes.arrayBuffer());
    const remoteSha = await sha256HexAsync(downloaded);
    console.info('[LIVE WALRUS TESTNET]', { blobId, localSha: localSha.slice(0, 16), remoteSha: remoteSha.slice(0, 16) });
    expect(remoteSha).toBe(localSha);
  }, 30_000);

  it('runs AEGIS v2 Deep Coin Security Scan on Mainnet $LOFI (TreasuryCap Immutable + Honeypot BUY->SELL)', async () => {
    const report = await runDeepCoinSecurityAuditLive(LOFI_COIN_TYPE, 'mainnet');
    console.info('[LIVE AEGIS v2 $LOFI]', {
      score: report.score,
      grade: report.grade,
      caps: report.capOwnership,
      honeypot: report.honeypot,
      deployAgeDays: report.packageInfo.deployAgeDays?.toFixed(1),
    });
    expect(report.live).toBe(true);
    expect(report.capQueryOk).toBe(true);
    expect(report.capOwnership.some((c) => c.capType === 'TreasuryCap' && c.ownerKind === 'Immutable')).toBe(true);
    expect(report.isRegulated).toBe(false);
    expect(report.honeypot.tested).toBe(true);
    expect(report.honeypot.sellable).toBe(true);
    expect(report.honeypot.retentionPct).toBeGreaterThan(85);
  }, 35_000);

  it('runs De.Fi-style Wallet Hot-Cap scan on Testnet deployer wallet and finds real UpgradeCaps', async () => {
    const report = await scanWalletHotCapsLive(CITADEL_TESTNET_DEPLOYMENTS.deployer, 'testnet');
    console.info('[LIVE HOT-CAP SCAN]', {
      grade: report.grade,
      score: report.riskScore,
      sampled: report.totalObjectsSampled,
      hotCaps: report.hotCaps.map((c) => ({ kind: c.capKind, sev: c.severity })),
    });
    expect(report.live).toBe(true);
    expect(report.hotCaps.some((c) => c.capKind === 'UpgradeCap')).toBe(true);
  }, 25_000);

  it('scans Mainnet Lofi Foundation storage rebates & dry-runs a real atomic mergeCoins/destroy_zero PTB', async () => {
    const rebate = await scanWalletRebatesLive(LOFI_FOUNDATION_TREASURY, 'mainnet');
    console.info('[LIVE REBATE SCAN]', {
      objects: rebate.totalObjectsSampled,
      zeroCoins: rebate.zeroBalanceCoins.length,
      fragGroups: rebate.fragmentedCoins.map((g) => ({ sym: g.symbol, n: g.totalCoins, sui: g.estimatedRefundSui })),
      protected: rebate.protectedObjects.length,
      reclaimableSui: rebate.reclaimableRebateSui,
    });
    expect(rebate.live).toBe(true);
    expect(rebate.totalObjectsSampled).toBeGreaterThanOrEqual(20);
    expect(rebate.protectedObjects.some((p) => p.typeRepr.includes('walrus_names::'))).toBe(true);

    const sim = await dryRunIncineratorPtb(
      {
        zeroCoins: rebate.zeroBalanceCoins,
        mergeGroups: rebate.fragmentedCoins.filter((g) => !g.suspicious),
        quarantineObjectIds: [],
        waterLegacyPct: 0,
      },
      LOFI_FOUNDATION_TREASURY,
      'mainnet',
    );
    console.info('[LIVE REBATE DRY-RUN]', {
      ok: sim.ok,
      cmds: sim.commandCount,
      deleted: sim.deletedEstimate,
      rebateSui: sim.storageRebateSui,
      gasGrossSui: sim.gasFeeGrossSui,
      netProfitSui: sim.netProfitSui,
      profitable: sim.isProfitable,
      err: sim.error,
    });
    expect(sim.ok).toBe(true);
    expect(Number(sim.storageRebateMist)).toBeGreaterThan(0);
  }, 35_000);

  it('verifies live Sui Testnet aegis_vault PolicyVault VM aborts (valid spend, rogue spend #7, stranger pause #1)', async () => {
    const state = await fetchDemoPolicyVaultLive();
    expect(state.live).toBe(true);
    expect(state.dailySpendCapMist).toBe('500000000');

    const okSpend = await simulatePolicyVaultSpend(100_000_000n, 'Valid 0.10 SUI spend');
    const rogueSpend = await simulatePolicyVaultSpend(5_000_000_000n, 'Rogue AI 5.00 SUI spend', 7);
    const strangerPause = await simulatePolicyVaultUnauthorizedPause();

    console.info('[LIVE AEGIS_VAULT TESTNET]', {
      cap: state.dailySpendCapMist,
      okPassed: okSpend.passed,
      rogueAbort: rogueSpend.abortCodeDetected,
      rogueErr: rogueSpend.errorName,
      pauseAbort: strangerPause.abortCodeDetected,
      pauseErr: strangerPause.errorName,
    });
    expect(okSpend.live).toBe(true);
    expect(okSpend.passed).toBe(true);
    expect(rogueSpend.live).toBe(true);
    expect(rogueSpend.passed).toBe(false);
    expect(rogueSpend.abortCodeDetected).toBe(7);
    expect(strangerPause.live).toBe(true);
    expect(strangerPause.passed).toBe(false);
    expect(Boolean(strangerPause.blockedByOwnershipGuard) || strangerPause.abortCodeDetected === 1).toBe(true);
  }, 35_000);

  it('decodes live Sui Testnet aegis_vault publish transaction digest via GraphQL forensics', async () => {
    const report = await inspectTxDigestLive(
      CITADEL_TESTNET_DEPLOYMENTS.packages.aegis_vault.txDigest,
      'testnet',
    );
    console.info('[LIVE TX FORENSICS]', {
      status: report.status,
      checkpoint: report.checkpoint,
      netGasSui: report.netGasSui,
      deltas: report.balanceDeltas.length,
      flags: report.riskFlags.map((f) => f.title),
    });
    expect(report.live).toBe(true);
    expect(report.status).toBe('SUCCESS');
    expect(report.checkpoint).toBe(421142162);
    expect(report.balanceDeltas.length).toBeGreaterThanOrEqual(1);
  }, 25_000);
});
