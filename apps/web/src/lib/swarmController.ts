import {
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
  runDeepCoinScanDirect,
  scanWalletHotCapsDirect,
  scanWalletRebatesDirect,
  scanWebsiteUrlDirect,
  searchDexScreenerDirect,
} from './liveDataClient';
import { classifyUniversalInput } from './universalInput';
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
 * - Immediately cancels any prior in-flight scan via `AbortController`.
 * - Guards every Zustand update with `scanRunId` so slow responses never overwrite new pastes.
 * - Updates `?scan=` via `history.replaceState` (never `pushState`).
 * - Emits real async events to the 5 Yetis in `SquadWarTableWorld.tsx` (zero fake timers).
 */
export async function runSwarmInvestigation(
  rawInput: string,
  network: 'mainnet' | 'testnet' = 'mainnet',
  options?: { updateUrl?: boolean },
): Promise<UnifiedInvestigationReport | null> {
  const clean = rawInput.trim();
  if (!clean) return null;

  abortActiveSwarmScan();
  const controller = new AbortController();
  activeAbort = controller;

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
    nextUrl.searchParams.set('scan', clean);
    window.history.replaceState(null, '', nextUrl.toString());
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
      const rep = scanWebsiteUrlDirect(clean);
      if (isStale()) return null;
      const isRisk = rep.verdict === 'PHISHING_RISK';
      const isOk = rep.verdict === 'OFFICIAL';
      store.pushSwarmEvent(runId, {
        agent: 'sentinel',
        status: isRisk ? 'risk' : isOk ? 'ok' : 'warn',
        line: isOk
          ? `Verified official domain: ${rep.hostname}`
          : isRisk
            ? `Phishing pattern detected on ${rep.hostname}`
            : `Unlisted domain: ${rep.hostname} — verify carefully`,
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

    // 3. Ticker / Memecoin Name → Resolve exact CA via DexScreener Sui
    let resolvedTarget = clean;
    let preMarket: DexScreenerTokenSummary | null = null;
    if (kind === 'ticker') {
      store.pushSwarmEvent(runId, {
        agent: 'router',
        status: 'working',
        line: `Searching live Sui pools on DexScreener for "${clean}"…`,
      });
      const hits = await searchDexScreenerDirect(clean, { signal: controller.signal });
      if (isStale()) return null;
      if (hits.length === 0) {
        store.patchSwarmInvestigation(runId, {
          status: 'done',
          activeAgent: null,
          verdict: 'neutral',
          title: `No Sui pool found for "${clean}"`,
          summaryLines: [
            'Try pasting the full 0x...::module::SYMBOL contract address or wallet address.',
          ],
        });
        return null;
      }
      resolvedTarget = hits[0]!.baseAddress;
      store.pushSwarmEvent(runId, {
        agent: 'router',
        status: 'ok',
        line: `Matched highest-liquidity Sui pool: ${hits[0]!.baseSymbol} (${formatUsdCompact(hits[0]!.liquidityUsd)} liq)`,
      });
    }

    // 4. Coin CA or Package ID or Wallet Address
    const auth = verifyContractAuthenticity(resolvedTarget);
    store.pushSwarmEvent(runId, {
      agent: 'sentinel',
      status: 'working',
      line: `Checking contract authenticity & on-chain state on Sui ${network}…`,
    });

    const pkgRes = await runDeepCoinScanDirect(resolvedTarget, network);
    if (isStale()) return null;

    // If hex_id has no Move modules, treat it as a Wallet Address!
    if (kind === 'hex_id' && (!pkgRes.live || pkgRes.report.packageInfo.moduleCount === 0)) {
      store.pushSwarmEvent(runId, {
        agent: 'sentinel',
        status: 'working',
        line: 'No Move package at this address — scanning owned coins & admin permissions…',
      });
      const [rebateRes, permRes] = await Promise.all([
        scanWalletRebatesDirect(resolvedTarget, network),
        scanWalletHotCapsDirect(resolvedTarget, network).catch(() => null),
      ]);
      if (isStale()) return null;
      const rebate = rebateRes.report;
      const permissions = permRes?.report ?? null;
      const capCount = permissions?.hotCaps.length ?? 0;

      store.pushSwarmEvent(runId, {
        agent: 'archivist',
        status: capCount > 0 ? 'warn' : 'ok',
        line: `${rebate.totalObjectsSampled} objects sampled · ${capCount} admin key(s) in wallet`,
      });
      store.pushSwarmEvent(runId, {
        agent: 'ripple',
        status: 'ok',
        line: `Reclaimable storage rent: ${rebate.reclaimableRebateSui.toFixed(5)} SUI`,
      });
      store.patchSwarmInvestigation(runId, {
        status: 'done',
        activeAgent: 'ripple',
        verdict: capCount > 0 ? 'caution' : 'verified',
        title: `Wallet · ${resolvedTarget.slice(0, 8)}…${resolvedTarget.slice(-6)}`,
        summaryLines: [
          `${rebate.zeroBalanceCoins.length} empty coin(s) & ${rebate.fragmentedCoins.length} fragmented group(s) worth ~${rebate.reclaimableRebateSui.toFixed(5)} SUI rebate.`,
          capCount > 0
            ? `${capCount} contract admin key(s) (UpgradeCap/TreasuryCap/etc.) sit directly in this wallet.`
            : 'No exposed contract admin keys detected in sampled objects.',
          `${rebate.protectedObjects.length} high-value object(s) locked from cleanup.`,
        ],
      });
      return { kind: 'wallet', rebate, permissions };
    }

    // It's a Coin CA or Move Package! Pull live DexScreener pools in parallel
    store.pushSwarmEvent(runId, {
      agent: 'router',
      status: 'working',
      line: 'Pulling live USD liquidity, 24h volume & pool split from DexScreener…',
    });
    if (pkgRes.report.coinType) {
      preMarket = await fetchDexScreenerTokenDirect(pkgRes.report.coinType, {
        signal: controller.signal,
      });
      if (isStale()) return null;
    }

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

    const hasRisk =
      auth.status === 'impersonator_suspect' ||
      rep.honeypot.verdict === 'HONEYPOT_RISK' ||
      (dCap && dCap.ownerKind !== 'Immutable');
    const coinLabel = rep.metadata
      ? dedupeTokenLabel(rep.metadata.symbol, rep.metadata.name)
      : `Move Package (${rep.packageInfo.moduleCount} modules)`;

    const supplySummary = !rep.coinType
      ? 'Move package (no coin supply)'
      : !rep.capQueryOk
        ? 'Supply lock unverified (GraphQL retry recommended)'
        : !tCap || tCap.ownerKind === 'Immutable'
          ? 'Fixed supply (mint authority locked/burned)'
          : `Mintable supply (TreasuryCap: ${tCap.ownerKind})`;

    const exitSummary = rep.honeypot.tested
      ? `${rep.honeypot.verdict === 'TRADEABLE' ? 'Tradeable' : rep.honeypot.verdict.replace('_', ' ')} · ${rep.honeypot.retentionPct}% round-trip exit`
      : 'No live swap quote returned (thin or unlisted pool)';

    const liqSummary =
      preMarket && preMarket.found
        ? `Liquidity ${formatUsdCompact(preMarket.totalLiquidityUsd)} · 24h Vol ${formatUsdCompact(preMarket.totalVolume24hUsd)} · ${preMarket.pools.length} live pool(s)`
        : 'No indexed DexScreener Sui liquidity pool';

    store.pushSwarmEvent(runId, {
      agent: 'sentinel',
      status: hasRisk ? 'risk' : auth.status === 'verified_official' ? 'ok' : 'neutral' as 'ok',
      line: `${auth.status === 'verified_official' ? `Official ${auth.protocolName} contract` : supplySummary}`,
    });
    if (pools.length > 0) {
      store.pushSwarmEvent(runId, {
        agent: 'router',
        status: 'ok',
        line: liqSummary,
      });
    }
    store.pushSwarmEvent(runId, {
      agent: 'archivist',
      status: 'ok',
      line: `Package v${rep.packageInfo.version} · ${rep.packageInfo.deployAgeDays !== null ? `${Math.floor(rep.packageInfo.deployAgeDays)}d on-chain` : 'age n/a'}`,
    });
    store.pushSwarmEvent(runId, {
      agent: 'ripple',
      status: 'ok',
      line: exitSummary,
    });

    store.patchSwarmInvestigation(runId, {
      status: 'done',
      activeAgent: hasRisk ? 'sentinel' : 'ripple',
      verdict: hasRisk ? 'risk' : auth.status === 'verified_official' ? 'verified' : rep.honeypot.tested && rep.honeypot.sellable ? 'tradeable' : 'caution',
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
    store.pushSwarmEvent(runId, {
      agent: 'glacier',
      status: 'warn',
      line: `Stopped: ${msg}`,
    });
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
