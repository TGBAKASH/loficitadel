import {
  SUPPORTED_SWAP_TOKENS,
  formatTokenPriceUsd,
  formatUsdCompact,
  verifyContractAuthenticity,
  type DeepCoinSecurityReport,
  type DexScreenerTokenSummary,
  type TxForensicReport,
  type UrlSafetyReport,
  type WalletHygieneReport,
  type WalletRebateReport,
} from '@lofi-citadel/sui-engine';
import {
  fetchDexScreenerTokenDirect,
  inspectTxDigestDirect,
  auditWebsiteUrlDirect,
  runDeepCoinScanDirect,
  scanWalletHotCapsDirect,
  scanWalletRebatesDirect,
  searchUniqueSuiTokensDirect,
} from './liveDataClient';
import { classifyUniversalInput } from './universalInput';
import { evaluateTokenExitTax } from './tokenIntegrityRules';
import { acousticDirector } from '../engine';
import { useCitadelStore, type SwarmPoolMetric } from '../stores/useCitadelStore';

export type UnifiedInvestigationReport =
  | { kind: 'url'; report: UrlSafetyReport }
  | { kind: 'tx'; report: TxForensicReport }
  | {
      kind: 'coin';
      report: DeepCoinSecurityReport;
      market: DexScreenerTokenSummary | null;
      authenticity: ReturnType<typeof verifyContractAuthenticity>;
    }
  | {
      kind: 'wallet';
      rebate: WalletRebateReport;
      permissions: WalletHygieneReport | null;
    };

let activeAbort: AbortController | null = null;

function dedupeTokenLabel(symbol: string, name: string): string {
  const s = symbol.trim();
  const n = name.trim();
  if (!n || s.toLowerCase() === n.toLowerCase()) return s || n || 'Unknown Coin';
  return `${s} (${n})`;
}

export function abortActiveSwarmScan() {
  activeAbort?.abort();
  activeAbort = null;
}

/**
 * Single Unified Event-Driven 5-Yeti Swarm Investigation Runner (`swarmController.ts`).
 *
 * - Auto-detects Mainnet vs Testnet so pasting LOFI/BLUB while on Testnet NEVER shows `0 modules`!
 * - Cancels prior scans via `AbortController` + `scanRunId` stale guards.
 * - Emits REAL `handoffs[]` (`from → to`, topic, detail, badge) that drive flying 3D
 *   data packets + active Yeti speech pop-ups inside `SquadWarTableWorld.tsx`.
 */
export async function runSwarmInvestigation(
  rawInput: string,
  requestedNetwork: 'mainnet' | 'testnet' = 'mainnet',
  options?: { updateUrl?: boolean },
): Promise<UnifiedInvestigationReport | null> {
  const clean = rawInput.trim();
  if (!clean) return null;

  abortActiveSwarmScan();
  const controller = new AbortController();
  activeAbort = controller;

  let network = requestedNetwork;
  const store = useCitadelStore.getState();
  const classified = classifyUniversalInput(clean);
  const kind =
    classified === 'coin_type'
      ? 'coin_type'
      : classified === 'url'
        ? 'url'
        : classified === 'tx_digest'
          ? 'tx_digest'
          : classified === 'hex_id'
            ? 'hex_id'
            : 'ticker';

  if (options?.updateUrl !== false && typeof window !== 'undefined') {
    const nextUrl = new URL(window.location.href);
    // Preserve history.state (glacierDepth) and only update ?q= on /check so /squad or /markets aren't polluted.
    if (nextUrl.pathname === '/check' || nextUrl.pathname === '/shield') {
      nextUrl.searchParams.delete('scan');
      nextUrl.searchParams.set('q', clean);
      window.history.replaceState(window.history.state, '', nextUrl.toString());
    }
  }

  const runId = store.beginScanRun(clean, network, kind);
  const isStale = () => controller.signal.aborted || useCitadelStore.getState().scanRunId !== runId;

  try {
    // 1. URL / Website Phishing Check
    if (kind === 'url') {
      store.pushSwarmEvent(runId, {
        agent: 'sentinel',
        status: 'working',
        line: 'Checking domain spoofing & official Sui allowlist…',
      });
      const rep = await auditWebsiteUrlDirect(clean, controller.signal);
      if (isStale()) return null;
      const isRisk = rep.verdict === 'PHISHING_RISK';
      const isOk = rep.verdict === 'OFFICIAL';
      const badge = isOk ? 'OFFICIAL' : isRisk ? 'PHISHING' : 'UNLISTED';
      const engineBadge = rep.intelSources?.ruleEngine === 'EDGE_SERVER_V2' ? 'EDGE INTEL' : 'SYNTAX ONLY';

      store.pushSwarmHandoff(runId, {
        from: 'sentinel',
        to: 'archivist',
        topic: isOk ? 'Official domain confirmed' : isRisk ? 'Phishing site flagged' : 'Domain not on allowlist',
        detail: rep.hostname,
        badge,
        status: isRisk ? 'risk' : isOk ? 'ok' : 'warn',
      });
      store.pushSwarmHandoff(runId, {
        from: 'archivist',
        to: 'ripple',
        topic: rep.intelSources?.rdapDomainAgeDays !== null && rep.intelSources?.rdapDomainAgeDays !== undefined
          ? `Domain age: ${rep.intelSources.rdapDomainAgeDays}d (IANA RDAP)`
          : 'Root domain checked',
        detail: rep.registeredDomain || rep.hostname,
        badge: engineBadge,
        status: isRisk ? 'risk' : 'ok',
      });
      store.pushSwarmHandoff(runId, {
        from: 'ripple',
        to: 'all',
        topic: isRisk ? 'Do not connect wallet' : isOk ? 'Safe to visit' : 'Double-check URL before signing',
        detail: rep.recommendation,
        badge,
        status: isRisk ? 'risk' : isOk ? 'ok' : 'warn',
      });
      store.pushSwarmEvent(runId, {
        agent: 'sentinel',
        status: isRisk ? 'risk' : isOk ? 'ok' : 'warn',
        line: isOk ? `Verified official domain: ${rep.hostname}` : isRisk ? `Phishing pattern detected on ${rep.hostname}` : `Unlisted domain: ${rep.hostname}`,
      });
      store.patchSwarmInvestigation(runId, {
        status: 'done',
        activeAgent: 'ripple',
        verdict: isRisk ? 'risk' : isOk ? 'verified' : 'caution',
        title: isOk ? `Official Site · ${rep.hostname}` : isRisk ? `Phishing Warning · ${rep.hostname}` : rep.hostname,
        summaryLines: [
          rep.recommendation,
          `Root domain: ${rep.registeredDomain || rep.hostname}`,
          rep.findings[0] ? `${rep.findings[0].title}: ${rep.findings[0].detail}` : 'Checked locally — never fetched untrusted site.',
        ],
      });
      acousticDirector.playUiClick(isRisk ? 'warn' : 'confirm');
      return { kind: 'url', report: rep };
    }

    // 2. Transaction Digest Forensics
    if (kind === 'tx_digest') {
      store.pushSwarmEvent(runId, {
        agent: 'archivist',
        status: 'working',
        line: `Reading transaction effects from Sui ${network}…`,
      });
      let res = await inspectTxDigestDirect(clean, network);
      if (isStale()) return null;
      if (res.report.status === 'NOT_FOUND') {
        const altNet = network === 'mainnet' ? 'testnet' : 'mainnet';
        const retry = await inspectTxDigestDirect(clean, altNet);
        if (isStale()) return null;
        if (retry.report.status !== 'NOT_FOUND') {
          res = retry;
          network = altNet;
        }
      }
      const r = res.report;
      store.pushSwarmHandoff(runId, {
        from: 'archivist',
        to: 'sentinel',
        topic: `Decoded tx (${r.status})`,
        detail: `${r.moveCalls.length} Move call(s) on Sui ${network}`,
        badge: r.status,
        status: r.status === 'SUCCESS' ? 'ok' : r.status === 'FAILURE' ? 'risk' : 'warn',
      });
      store.pushSwarmHandoff(runId, {
        from: 'ripple',
        to: 'all',
        topic: `Gas ${r.netGasSui.toFixed(5)} SUI`,
        detail: r.plainEnglish[0] ?? `Status: ${r.status}`,
        badge: network.toUpperCase(),
        status: r.status === 'SUCCESS' ? 'ok' : 'warn',
      });
      store.pushSwarmEvent(runId, {
        agent: 'archivist',
        status: r.status === 'SUCCESS' ? 'ok' : r.status === 'FAILURE' ? 'risk' : 'warn',
        line: `Tx status: ${r.status} · Gas ${r.netGasSui.toFixed(5)} SUI`,
      });
      store.patchSwarmInvestigation(runId, {
        status: 'done',
        activeAgent: 'ripple',
        network,
        verdict: r.status === 'SUCCESS' ? 'verified' : r.status === 'FAILURE' ? 'risk' : 'neutral',
        title: `Transaction · ${r.status}`,
        summaryLines: [
          r.plainEnglish[0] ?? `Status: ${r.status} on Sui ${network}.`,
          `Net gas: ${r.netGasSui.toFixed(5)} SUI · Storage rebate: ${(Number(r.storageRebateMist) / 1e9).toFixed(5)} SUI`,
          `${r.moveCalls.length} Move call(s) decoded directly from Sui GraphQL.`,
        ],
      });
      return { kind: 'tx', report: r };
    }

    // 3. Ticker / Memecoin Name → Match exact verified token first, else highest-liquidity aggregated pool
    let resolvedTarget = clean;
    let preMarket: DexScreenerTokenSummary | null = null;
    if (kind === 'ticker') {
      network = 'mainnet';
      const tickerUpper = clean.replace(/^\$/, '').toUpperCase();
      const curated = SUPPORTED_SWAP_TOKENS.find((t) => t.symbol.toUpperCase() === tickerUpper);
      if (curated) {
        resolvedTarget = curated.coinType;
        store.pushSwarmHandoff(runId, {
          from: 'router',
          to: 'sentinel',
          topic: `Matched ${curated.symbol} CA`,
          detail: `${curated.coinType.slice(0, 10)}…${curated.coinType.slice(-6)}`,
          badge: 'MAINNET',
          status: 'ok',
        });
        store.pushSwarmEvent(runId, {
          agent: 'router',
          status: 'ok',
          line: `Resolved verified ticker ${curated.symbol} to exact contract on Sui Mainnet`,
        });
      } else {
        store.pushSwarmEvent(runId, {
          agent: 'router',
          status: 'working',
          line: `Searching live Sui pools on DexScreener for "${clean}"…`,
        });
        const hits = await searchUniqueSuiTokensDirect(clean.replace(/^\$/, ''), { signal: controller.signal });
        if (isStale()) return null;
        if (hits.length === 0) {
          store.patchSwarmInvestigation(runId, {
            status: 'done',
            activeAgent: null,
            verdict: 'neutral',
            title: `No Sui pool found for "${clean}"`,
            summaryLines: ['Try pasting the full 0x...::module::SYMBOL contract address or wallet address.'],
          });
          return null;
        }
        const exactHits = hits
          .filter((h) => h.symbol.toUpperCase() === tickerUpper)
          .sort((a, b) => b.totalLiquidityUsd - a.totalLiquidityUsd);
        const bestHit = exactHits[0] ?? [...hits].sort((a, b) => b.totalLiquidityUsd - a.totalLiquidityUsd)[0]!;
        resolvedTarget = bestHit.coinType;
        store.pushSwarmHandoff(runId, {
          from: 'router',
          to: 'sentinel',
          topic: `Found ${bestHit.symbol} (${bestHit.poolCount} pools)`,
          detail: `${formatUsdCompact(bestHit.totalLiquidityUsd)} aggregated liq across Sui DEXes`,
          badge: 'MAINNET',
          status: 'ok',
        });
        store.pushSwarmEvent(runId, {
          agent: 'router',
          status: 'ok',
          line: `Matched highest-liquidity contract: ${bestHit.symbol} (${formatUsdCompact(bestHit.totalLiquidityUsd)} liq)`,
        });
      }
    }

    // 4. Auto-detect Mainnet for Coin CAs using DexScreener in parallel!
    const auth = verifyContractAuthenticity(resolvedTarget);
    let dexPromise: Promise<DexScreenerTokenSummary | null> = Promise.resolve(null);
    if (kind === 'coin_type' || kind === 'ticker') {
      dexPromise = fetchDexScreenerTokenDirect(resolvedTarget, { signal: controller.signal });
    }

    store.pushSwarmEvent(runId, {
      agent: 'sentinel',
      status: 'working',
      line: `Checking contract authenticity & caps on Sui ${network}…`,
    });

    const [initialPkgRes, marketHit] = await Promise.all([
      runDeepCoinScanDirect(resolvedTarget, network),
      dexPromise,
    ]);
    let pkgRes = initialPkgRes;
    if (isStale()) return null;

    // Auto-switch to opposite network if current network returned 0 modules OR DexScreener confirmed Mainnet!
    const needsMainnetSwitch =
      (kind === 'coin_type' && network === 'testnet' && (marketHit?.found || pkgRes.report.packageInfo.moduleCount === 0)) ||
      (kind === 'hex_id' && network === 'testnet' && pkgRes.report.packageInfo.moduleCount === 0 && auth.status === 'verified_official');

    if (needsMainnetSwitch) {
      network = 'mainnet';
      pkgRes = await runDeepCoinScanDirect(resolvedTarget, 'mainnet');
      if (isStale()) return null;
      store.patchSwarmInvestigation(runId, { network: 'mainnet' });
    }

    // If hex_id has no Move modules on requested network, treat it as a Wallet Address!
    if (kind === 'hex_id' && (!pkgRes.live || pkgRes.report.packageInfo.moduleCount === 0)) {
      store.pushSwarmEvent(runId, {
        agent: 'sentinel',
        status: 'working',
        line: 'No Move package here — scanning wallet coins & admin permissions…',
      });
      const [rebateRes, permRes] = await Promise.all([
        scanWalletRebatesDirect(resolvedTarget, network),
        scanWalletHotCapsDirect(resolvedTarget, network).catch(() => null),
      ]);
      if (isStale()) return null;
      const rebate = rebateRes.report;
      const permissions = permRes?.report ?? null;
      const capCount = permissions?.hotCaps.length ?? 0;

      store.pushSwarmHandoff(runId, {
        from: 'sentinel',
        to: 'archivist',
        topic: capCount > 0 ? `${capCount} admin key(s) in wallet` : 'No admin keys exposed',
        detail: `${rebate.totalObjectsSampled} objects checked on ${network}`,
        badge: capCount > 0 ? 'CHECK' : 'CLEAN',
        status: capCount > 0 ? 'warn' : 'ok',
      });
      store.pushSwarmHandoff(runId, {
        from: 'archivist',
        to: 'ripple',
        topic: `${rebate.protectedObjects.length} protected items locked`,
        detail: `${rebate.zeroBalanceCoins.length} empty coins · ${rebate.fragmentedCoins.length} duplicate groups`,
        badge: 'PROTECTED',
        status: 'ok',
      });
      store.pushSwarmHandoff(runId, {
        from: 'ripple',
        to: 'all',
        topic: `${rebate.reclaimableRebateSui.toFixed(5)} SUI claimable`,
        detail: 'Open Check → Rent Refund to inspect reclaimable SUI',
        badge: 'WALLET READY',
        status: 'ok',
      });
      store.patchSwarmInvestigation(runId, {
        status: 'done',
        activeAgent: 'ripple',
        verdict: capCount > 0 ? 'caution' : 'verified',
        title: `Wallet · ${resolvedTarget.slice(0, 8)}…${resolvedTarget.slice(-6)}`,
        summaryLines: [
          `${rebate.zeroBalanceCoins.length} empty coin(s) & ${rebate.fragmentedCoins.length} duplicate group(s) worth ~${rebate.reclaimableRebateSui.toFixed(5)} SUI rent.`,
          capCount > 0
            ? `${capCount} contract admin key(s) sit directly in this wallet.`
            : 'No exposed contract admin keys detected.',
          `${rebate.protectedObjects.length} protected item(s) locked from cleanup.`,
        ],
      });
      return { kind: 'wallet', rebate, permissions };
    }

    // Coin CA or Move Package — pull DexScreener if not fetched yet
    preMarket = marketHit ?? (pkgRes.report.coinType
      ? await fetchDexScreenerTokenDirect(pkgRes.report.coinType, { signal: controller.signal })
      : null);
    if (isStale()) return null;

    const rep = pkgRes.report;
    const tCap = rep.capOwnership.find((c) => c.capType === 'TreasuryCap');
    const dCap = rep.capOwnership.find((c) => c.capType === 'DenyCap' || c.capType === 'DenyCapV2');
    const pools: SwarmPoolMetric[] = (preMarket?.pools ?? []).map((p) => ({
      dexId: p.dexId,
      pairLabel: `${p.baseSymbol}/${p.quoteSymbol}`,
      liquidityUsd: p.liquidityUsd,
      volume24hUsd: p.volume24hUsd,
      priceUsd: p.priceUsd,
      url: p.url,
    }));

    const hasActiveDenyCap = Boolean(dCap && dCap.ownerKind !== 'Immutable');
    const exitTaxCheck = evaluateTokenExitTax({
      honeypot: rep.honeypot,
      hasActiveDenyCap,
    });
    const hasRisk =
      auth.status === 'impersonator_suspect' ||
      rep.honeypot.verdict === 'HONEYPOT_RISK' ||
      exitTaxCheck?.status === 'HONEYPOT_RISK' ||
      hasActiveDenyCap;
    const coinLabel = rep.metadata
      ? dedupeTokenLabel(rep.metadata.symbol, rep.metadata.name)
      : preMarket?.found
        ? dedupeTokenLabel(preMarket.symbol, preMarket.name)
        : `Move Package (${rep.packageInfo.moduleCount} modules)`;

    const supplySummary = !rep.coinType
      ? 'Move package (no coin supply)'
      : !rep.capQueryOk
        ? 'Supply lock unverified (retry recommended)'
        : !tCap || tCap.ownerKind === 'Immutable'
          ? 'Fixed supply (mint authority locked)'
          : `Mintable supply (TreasuryCap: ${tCap.ownerKind})`;

    const freezeSummary = !hasActiveDenyCap ? 'No freeze power' : `Freeze cap (${dCap!.capType})`;

    const exitSummary =
      exitTaxCheck && exitTaxCheck.status !== 'OK'
        ? exitTaxCheck.reason
        : rep.honeypot.tested
          ? `${rep.honeypot.verdict === 'TRADEABLE' ? 'Tradeable' : rep.honeypot.verdict.replace('_', ' ')} · ${rep.honeypot.retentionPct}% round-trip exit`
          : 'No live swap route returned';

    const liqSummary =
      preMarket && preMarket.found
        ? `${formatTokenPriceUsd(preMarket.priceUsd)} · ${formatUsdCompact(preMarket.totalLiquidityUsd)} liq · ${formatUsdCompact(preMarket.totalVolume24hUsd)} 24h vol · ${preMarket.pools.length} pools`
        : 'No indexed DexScreener Sui pool';

    // Push rich real handoffs between the 5 Yetis!
    store.pushSwarmHandoff(runId, {
      from: 'sentinel',
      to: 'router',
      topic: auth.status === 'verified_official' ? `Official ${auth.protocolName} contract` : supplySummary,
      detail: `${supplySummary} · ${freezeSummary}`,
      badge: hasRisk ? 'RISK' : auth.status === 'verified_official' ? 'VERIFIED' : 'CHECKED',
      status: hasRisk ? 'risk' : 'ok',
    });

    store.pushSwarmHandoff(runId, {
      from: 'router',
      to: 'archivist',
      topic: preMarket?.found ? `${formatUsdCompact(preMarket.totalLiquidityUsd)} live liquidity` : 'Pool liquidity checked',
      detail: preMarket?.found ? `${formatUsdCompact(preMarket.totalVolume24hUsd)} 24h vol across ${preMarket.pools.length} DEX pool(s)` : 'No DexScreener pool indexed',
      badge: preMarket?.found ? `${preMarket.pools.length} POOLS` : 'NO POOL',
      status: preMarket?.found ? 'ok' : 'warn',
    });

    const pkgUnverified = rep.packageInfo.moduleCount === 0;
    store.pushSwarmHandoff(runId, {
      from: 'archivist',
      to: 'ripple',
      topic: pkgUnverified ? 'Package unverified (0 modules)' : `Contract v${rep.packageInfo.version} verified`,
      detail: pkgUnverified
        ? `Could not read Move modules on Sui ${network} — double-check the address.`
        : rep.packageInfo.deployAgeDays !== null
          ? `${Math.floor(rep.packageInfo.deployAgeDays)} days live on Sui ${network}`
          : `Checked on Sui ${network}`,
      badge: pkgUnverified ? 'UNVERIFIED' : rep.packageInfo.deployAgeDays !== null ? `${Math.floor(rep.packageInfo.deployAgeDays)}d OLD` : `v${rep.packageInfo.version}`,
      status: pkgUnverified ? 'warn' : 'ok',
    });

    store.pushSwarmHandoff(runId, {
      from: 'ripple',
      to: 'all',
      topic: rep.honeypot.tested ? `${rep.honeypot.retentionPct}% sell-back exit` : 'Check complete',
      detail:
        exitTaxCheck && exitTaxCheck.status !== 'OK'
          ? exitTaxCheck.reason
          : rep.honeypot.tested
            ? `Buy: ${rep.honeypot.buyVenue} → Sell: ${rep.honeypot.sellVenue}`
            : liqSummary,
      badge:
        exitTaxCheck?.status === 'HONEYPOT_RISK'
          ? 'HONEYPOT'
          : exitTaxCheck?.status === 'HIGH_TAX'
            ? 'HIGH TAX'
            : rep.honeypot.tested
              ? (rep.honeypot.sellable ? 'CAN SELL' : 'BLOCKED')
              : 'DONE',
      status: hasRisk
        ? 'risk'
        : exitTaxCheck?.status === 'HIGH_TAX' || !(rep.honeypot.tested && rep.honeypot.sellable)
          ? 'warn'
          : 'ok',
    });

    store.pushSwarmEvent(runId, {
      agent: 'sentinel',
      status: hasRisk ? 'risk' : 'ok',
      line: auth.status === 'verified_official' ? `Official ${auth.protocolName} contract` : supplySummary,
    });
    if (pools.length > 0) {
      store.pushSwarmEvent(runId, { agent: 'router', status: 'ok', line: liqSummary });
    }
    store.pushSwarmEvent(runId, {
      agent: 'archivist',
      status: pkgUnverified ? 'warn' : 'ok',
      line: pkgUnverified
        ? `Package unverified on Sui ${network} (0 modules returned)`
        : `Package v${rep.packageInfo.version} · ${rep.packageInfo.deployAgeDays !== null ? `${Math.floor(rep.packageInfo.deployAgeDays)}d on-chain` : 'age n/a'}`,
    });
    store.pushSwarmEvent(runId, {
      agent: 'ripple',
      status: hasRisk ? 'risk' : exitTaxCheck?.status === 'HIGH_TAX' ? 'warn' : 'ok',
      line: exitSummary,
    });

    store.patchSwarmInvestigation(runId, {
      status: 'done',
      activeAgent: hasRisk ? 'sentinel' : 'ripple',
      network,
      verdict: hasRisk
        ? 'risk'
        : pkgUnverified || exitTaxCheck?.status === 'HIGH_TAX'
          ? 'caution'
          : auth.status === 'verified_official'
            ? 'verified'
            : rep.honeypot.tested && rep.honeypot.sellable
              ? 'tradeable'
              : 'caution',
      title: coinLabel,
      summaryLines: [exitSummary, supplySummary, liqSummary],
      totalLiquidityUsd: preMarket?.totalLiquidityUsd ?? 0,
      totalVolume24hUsd: preMarket?.totalVolume24hUsd ?? 0,
      priceUsd: preMarket?.priceUsd ?? 0,
      priceChange24h: preMarket?.priceChange24h ?? 0,
      fdvUsd: preMarket?.fdvUsd ?? 0,
      exitRetentionPct: rep.honeypot.tested ? rep.honeypot.retentionPct : null,
      bestDexUrl: preMarket?.topPairUrl,
      pools,
      officialContract: auth,
    });

    acousticDirector.playUiClick(hasRisk ? 'warn' : 'confirm');
    return { kind: 'coin', report: rep, market: preMarket, authenticity: auth };
  } catch (err) {
    if (isStale()) return null;
    const msg = err instanceof Error ? err.message : 'Investigation failed';
    store.pushSwarmEvent(runId, { agent: 'glacier', status: 'warn', line: `Stopped: ${msg}` });
    store.patchSwarmInvestigation(runId, {
      status: 'error',
      activeAgent: null,
      verdict: 'caution',
      summaryLines: [msg],
    });
    return null;
  } finally {
    if (activeAbort === controller) activeAbort = null;
  }
}
