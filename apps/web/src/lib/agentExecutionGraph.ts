import type { SquadAgentId, SquadAgentStatus, SquadPost } from '@lofi-citadel/shared-types';
import { verifyContractAuthenticity } from '@lofi-citadel/sui-engine';
import {
  fetchDexScreenerTokenDirect,
  fetchMultiDexDirect,
  inspectHoldersAndLpDirect,
  runDeepCoinScanDirect,
  scanWalletRebatesDirect,
} from './liveDataClient';
import { signAgentChainOffThread } from './pqcWorkerClient';
import { classifyUniversalInput } from './universalInput';

/**
 * Unified 5-Agent Live Execution DAG (`agentExecutionGraph.ts`).
 *
 * Replaces static template text with a deterministic multi-stage agent graph
 * (`glacier -> sentinel -> router -> archivist -> ripple`) executing live Mainnet
 * Sui GraphQL + Aftermath + DexScreener tool calls and signing every transition
 * off-thread in `pqc.worker.ts` using NIST `ML-DSA-65`.
 */

export interface ExecutionDagResult {
  readonly missionTitle: string;
  readonly target: string;
  readonly network: 'mainnet' | 'testnet';
  readonly posts: SquadPost[];
  readonly rootDigestSha256: string;
  readonly pubKeyB64: string;
  readonly verdict: 'SAFE' | 'CAUTION' | 'VETO';
  readonly recommendedAction?: {
    label: string;
    district: 'shield' | 'deepbook' | 'walrus' | 'wellspring';
  };
}

interface DraftPostInput {
  id: string;
  stepIndex: number;
  from: SquadAgentId;
  to: SquadAgentId | 'all' | 'user';
  kind: SquadPost['kind'];
  status: SquadAgentStatus;
  headline: string;
  summarySimple: string;
  summaryPro: string;
  toolName: string;
  durationMs: number;
  xmlWrapped: boolean;
  timestampMs: number;
}

export async function executeAgentDagLive(
  rawQuery: string,
  network: 'mainnet' | 'testnet' = 'mainnet',
  signal?: AbortSignal,
): Promise<ExecutionDagResult> {
  const input = rawQuery.trim() || 'LOFI';
  const inputKind = classifyUniversalInput(input);
  const now = Date.now();
  const steps: DraftPostInput[] = [];

  const t0 = performance.now();
  steps.push({
    id: 'dag_glacier_plan',
    stepIndex: 0,
    from: 'glacier',
    to: 'all',
    kind: 'dispatch',
    status: 'verified',
    headline: `Mission routed: inspect "${input.slice(0, 36)}"`,
    summarySimple: `Classified target as ${inputKind} on Sui ${network}. Dispatching Sentinel, Router, Archivist & Ripple in parallel.`,
    summaryPro: `classifyUniversalInput => kind=${inputKind}, network=${network}`,
    toolName: 'sui_universal_classifier',
    durationMs: Math.max(1, Math.round(performance.now() - t0)),
    xmlWrapped: false,
    timestampMs: now,
  });

  if (inputKind === 'hex_id' && !input.includes('::')) {
    const tW = performance.now();
    const { report, live } = await scanWalletRebatesDirect(input, network, { signal });
    const lat = Math.max(1, Math.round(performance.now() - tW));
    steps.push({
      id: 'dag_sentinel_wallet',
      stepIndex: 1,
      from: 'sentinel',
      to: 'router',
      kind: 'finding',
      status: report.suspiciousJunk.length > 0 ? 'veto' : 'verified',
      headline: `${report.totalObjectsSampled} wallet objects inspected`,
      summarySimple: `${report.zeroBalanceCoins.length} empty coin objects & ${report.fragmentedCoins.length} fragmented groups · ~${report.reclaimableRebateSui.toFixed(5)} SUI reclaimable.`,
      summaryPro: `source=${live ? 'LIVE' : 'FALLBACK'} spamQuarantine=${report.suspiciousJunk.length} protected=${report.protectedObjects.length}`,
      toolName: 'streamWalletRebatesLive',
      durationMs: lat,
      xmlWrapped: false,
      timestampMs: now + lat,
    });
    steps.push({
      id: 'dag_archivist_wallet',
      stepIndex: 2,
      from: 'archivist',
      to: 'all',
      kind: 'proof',
      status: 'verified',
      headline: 'Wallet sweep & storage rebate manifest sealed',
      summarySimple: 'Ready for clear-signed Sui Incinerator batch execution in Shield.',
      summaryPro: `reclaimableMist=${report.reclaimableRebateMist} protectedCaps=${report.protectedObjects.length}`,
      toolName: 'pqc_ml_dsa_65_sign',
      durationMs: 6,
      xmlWrapped: false,
      timestampMs: now + lat + 6,
    });

    const signed = await signAgentChainOffThread(steps);
    return {
      missionTitle: `Wallet Hygiene (${input.slice(0, 8)}…)`,
      target: input,
      network,
      posts: signed.links,
      rootDigestSha256: signed.rootHashHex,
      pubKeyB64: signed.publicKeyB64,
      verdict: report.suspiciousJunk.length > 0 ? 'CAUTION' : 'SAFE',
      recommendedAction: { label: 'Open Wallet Incinerator', district: 'shield' },
    };
  }

  // Default Coin / Package inspection + Holders + Liquidity DAG
  const resolved = input.toUpperCase() === 'LOFI'
    ? '0xf22da9a24ad027cccb5f2d496cbe91de953d363513db08a3a734d361c7c17503::LOFI::LOFI'
    : input;

  const tScan = performance.now();
  const [scanRes, dexRes] = await Promise.all([
    runDeepCoinScanDirect(resolved, network),
    fetchDexScreenerTokenDirect(resolved, { signal }).catch(() => null),
  ]);
  const scanLat = Math.max(1, Math.round(performance.now() - tScan));
  const rep = scanRes.report;
  const [holderRes, quotes] = await Promise.all([
    resolved.includes('::') && rep.metadata
      ? inspectHoldersAndLpDirect({
          coinType: resolved,
          decimals: rep.metadata.decimals,
          deployerAddress: rep.packageInfo.deployerAddress ?? undefined,
          network,
          dexMarket: dexRes,
        }).catch(() => null)
      : Promise.resolve(null),
    resolved.includes('::')
      ? fetchMultiDexDirect({
          from: { symbol: 'SUI', coinType: '0x2::sui::SUI', decimals: 9 },
          to: {
            symbol: rep.metadata?.symbol ?? 'TOKEN',
            coinType: resolved,
            decimals: rep.metadata?.decimals ?? 9,
            ...(rep.metadata ? {} : { decimalsUnverified: true }),
          },
          amountIn: 1,
          aggregatorsOnly: true,
        }).catch(() => null)
      : Promise.resolve(null),
  ]);

  const auth = verifyContractAuthenticity(resolved);
  const tCap = rep.capOwnership.find((c) => c.capType === 'TreasuryCap');
  const dCap = rep.capOwnership.find((c) => c.capType === 'DenyCap' || c.capType === 'DenyCapV2');
  const hasDanger = auth.status === 'impersonator_suspect' || rep.honeypot.verdict === 'HONEYPOT_RISK';
  const hasActiveDenyCap = Boolean(dCap && dCap.ownerKind !== 'Immutable');
  const hasWarn = hasActiveDenyCap || Boolean(tCap && tCap.ownerKind !== 'Immutable');

  steps.push({
    id: 'dag_sentinel_caps',
    stepIndex: 1,
    from: 'sentinel',
    to: 'router',
    kind: hasDanger ? 'veto' : 'challenge',
    status: hasDanger ? 'veto' : 'verified',
    headline:
      auth.status === 'verified_official'
        ? `Verified Official ${auth.protocolName} Contract`
        : hasDanger
          ? `VETO: High-risk contract or honeypot behavior`
          : `UpgradeCap & Move ABI scanned (${rep.packageInfo.moduleCount} modules)`,
    summarySimple: `Supply: ${!tCap || tCap.ownerKind === 'Immutable' ? 'Locked' : tCap.ownerKind} · Freeze: ${!dCap ? 'None' : hasActiveDenyCap ? `${dCap.capType} (FREEZE_AUTHORITY_ACTIVE)` : `${dCap.capType} (Immutable)`} · Quote retention: ${rep.honeypot.retentionPct}% (quote-only)`,
    summaryPro: `pkg=${rep.packageId} ver=${rep.packageInfo.version} ageDays=${rep.packageInfo.deployAgeDays ?? 'n/a'}`,
    toolName: 'inspectMoveBytecodeLive',
    durationMs: scanLat,
    xmlWrapped: false,
    timestampMs: now + scanLat,
  });

  let routerHeadline = 'Liquidity & round-trip exit priced';
  let routerDetail = `DexScreener liquidity: $${Math.round(dexRes?.totalLiquidityUsd ?? 0).toLocaleString()} across ${dexRes?.pools.length ?? 0} pool(s)`;
  if (quotes && quotes.quotes.some((q) => q.ok && q.amountOut > 0)) {
    const topQ = quotes.quotes.find((q) => q.ok && q.amountOut > 0);
    routerHeadline = `Best 1 SUI quote via ${quotes.bestVenue ?? topQ?.venueLabel ?? 'Aftermath'}`;
    routerDetail += ` · Est out ${quotes.bestAmountOut.toFixed(2)} ${rep.metadata?.symbol ?? ''}`;
  }

  steps.push({
    id: 'dag_router_exec',
    stepIndex: 2,
    from: 'router',
    to: 'archivist',
    kind: 'finding',
    status: 'verified',
    headline: routerHeadline,
    summarySimple: routerDetail,
    summaryPro: `retention=${rep.honeypot.retentionPct}% buyVenue=${rep.honeypot.buyVenue} sellVenue=${rep.honeypot.sellVenue}`,
    toolName: 'compareDexRoutesLive',
    durationMs: 95,
    xmlWrapped: false,
    timestampMs: now + scanLat + 95,
  });

  steps.push({
    id: 'dag_archivist_holders',
    stepIndex: 3,
    from: 'archivist',
    to: 'ripple',
    kind: 'proof',
    status: 'verified',
    headline: holderRes
      ? `Sampled ${holderRes.sampledNonZeroHolders} holder balances · Top-10 sample ${holderRes.concentrationReport.top10SharePct.toFixed(1)}%`
      : 'Signed audit transcript anchored locally (ML-DSA-65)',
    summarySimple: holderRes
      ? `Deployer balance: ${holderRes.deployerBalanceFormatted.toLocaleString()} · SuiNS names resolved: ${holderRes.holders.filter((h) => h.suins).length}`
      : 'Complete audit hash-chain ready to pin permanently to Walrus.',
    summaryPro: `modules=${rep.packageInfo.moduleCount} gini=${holderRes?.sampledGini ?? 'n/a'}`,
    toolName: 'inspectCoinHoldersAndLpLive',
    durationMs: 65,
    xmlWrapped: false,
    timestampMs: now + scanLat + 160,
  });

  const verdict: ExecutionDagResult['verdict'] = hasDanger ? 'VETO' : hasWarn ? 'CAUTION' : 'SAFE';
  steps.push({
    id: 'dag_ripple_final',
    stepIndex: 4,
    from: 'ripple',
    to: 'all',
    kind: 'verdict',
    status: verdict === 'VETO' ? 'veto' : 'verified',
    headline: hasActiveDenyCap && !hasDanger
      ? `Final Verdict: CAUTION — Freeze Authority Active (${dCap?.capType})`
      : `Final Verdict: ${verdict} (0% protocol fee default)`,
    summarySimple:
      verdict === 'VETO'
        ? 'Blocked automatic execution. Inspect Sentinel findings before interacting.'
        : hasActiveDenyCap
          ? `Active ${dCap?.capType} freeze authority detected — issuer can pause/deny accounts. Verify issuer legitimacy (e.g. regulated stablecoin vs unverified token) before trading.`
          : hasWarn
            ? 'Mutable authority cap detected. Review Sentinel details before trading.'
            : 'No blocking cap flags found. Safe to simulate swaps, set DeepBook limits, or pin proof to Walrus.',
    summaryPro: `verdict=${verdict} network=${network}`,
    toolName: 'tribunal_policy_gate',
    durationMs: 4,
    xmlWrapped: false,
    timestampMs: now + scanLat + 164,
  });

  const signed = await signAgentChainOffThread(steps);
  return {
    missionTitle: `Live Investigation · ${rep.metadata?.symbol || input.slice(0, 14)}`,
    target: rep.coinType ?? rep.packageId,
    network,
    posts: signed.links,
    rootDigestSha256: signed.rootHashHex,
    pubKeyB64: signed.publicKeyB64,
    verdict,
    recommendedAction:
      verdict === 'VETO'
        ? { label: 'Inspect Threat in Shield', district: 'shield' }
        : { label: 'Trade / Inspect Markets', district: 'deepbook' },
  };
}
