import React from 'react';
import {
  Box,
  ChevronDown,
  ChevronUp,
  ExternalLink,
  KeyRound,
  Link2,
  RefreshCw,
  Search,
} from 'lucide-react';
import {
  formatUsdCompact,
  inspectMoveBytecodeLive,
  inspectUpgradeCapAndVersionsLive,
  type DeepCoinSecurityReport,
  type LiveHolderAndLpReport,
  type MoveBytecodeAuditReport,
  type UpgradeCapInspection,
} from '@lofi-citadel/sui-engine';
import { runMoveBytecodeAnalysisOffThread } from '../../lib/forensicsWorkerClient';
import { buildShareableScanUrl, readInitialScanParam } from '../../lib/universalInput';
import { inspectHoldersAndLpDirect } from '../../lib/liveDataClient';
import { HolderDistributionBar } from '../../components/charts';
import { VerdictSummaryCard, type VerdictCheckPill, type VerdictTone } from '../../components/VerdictSummaryCard';
import {
  runSwarmInvestigation,
  type UnifiedInvestigationReport,
} from '../../lib/swarmController';
import { useCitadelStore } from '../../stores/useCitadelStore';

const QUICK_EXAMPLES: ReadonlyArray<{ label: string; value: string; net?: 'mainnet' | 'testnet' }> = [
  { label: 'LOFI', value: '0xf22da9a24ad027cccb5f2d496cbe91de953d363513db08a3a734d361c7c17503::LOFI::LOFI', net: 'mainnet' },
  { label: 'BLUB (Meme)', value: 'BLUB', net: 'mainnet' },
  { label: 'Official Lofi URL', value: 'https://www.lofitheyeti.com' },
  { label: 'Fake Phish URL', value: 'https://cetus.zone.claim-airdrop.xyz/connect-wallet' },
];

function dedupeCoinName(rep: DeepCoinSecurityReport): string {
  if (!rep.metadata) return `Move Package (${rep.packageInfo.moduleCount} modules)`;
  const s = rep.metadata.symbol.trim();
  const n = rep.metadata.name.trim();
  if (!n || s.toLowerCase() === n.toLowerCase()) return s;
  return `${s} (${n})`;
}

/**
 * Single Unified Inspector (`UniversalCheckBar.tsx`).
 *
 * - Zero grades (`A+`, `100/100`, `F 0`). Only factual on-chain signals.
 * - Brief 3-line summary by default + collapsible structured proof (no raw JSON).
 * - Synced directly to Zustand `swarmInvestigation` so pasting a new CA/wallet
 *   immediately clears old info and animates the 5-Yeti 3D Swarm.
 */
export const UniversalCheckBar: React.FC<{ onLaunch3DSwarm?: () => void }> = ({ onLaunch3DSwarm }) => {
  const pushToast = useCitadelStore((s) => s.pushToast);
  const activeScanTarget = useCitadelStore((s) => s.activeScanTarget);
  const activeScanNetwork = useCitadelStore((s) => s.activeScanNetwork);
  const swarm = useCitadelStore((s) => s.swarmInvestigation);
  const setLastLiveAuditReport = useCitadelStore((s) => s.setLastLiveAuditReport);
  const setPendingSwapCoinType = useCitadelStore((s) => s.setPendingSwapCoinType);
  const setDistrict = useCitadelStore((s) => s.setDistrict);

  const [input, setInput] = React.useState(activeScanTarget);
  const [net, setNet] = React.useState<'mainnet' | 'testnet'>(activeScanNetwork);
  const [busy, setBusy] = React.useState(false);
  const [result, setResult] = React.useState<UnifiedInvestigationReport | null>(null);
  const [showDetails, setShowDetails] = React.useState(false);
  const [upgradeCapInfo, setUpgradeCapInfo] = React.useState<UpgradeCapInspection | null>(null);
  const [abiReport, setAbiReport] = React.useState<MoveBytecodeAuditReport | null>(null);
  const [holderReport, setHolderReport] = React.useState<LiveHolderAndLpReport | null>(null);
  const checkSeqRef = React.useRef(0);

  const runCheck = React.useCallback(
    async (raw: string, overrideNet?: 'mainnet' | 'testnet') => {
      const clean = raw.trim();
      if (!clean) return;
      const seq = ++checkSeqRef.current;
      const useNet = overrideNet ?? net;
      setInput(clean);
      setNet(useNet);
      setBusy(true);
      setResult(null);
      setShowDetails(false);
      setUpgradeCapInfo(null);
      setAbiReport(null);
      setHolderReport(null);
      try {
        const res = await runSwarmInvestigation(clean, useNet);
        if (checkSeqRef.current !== seq) return;
        if (res) {
          setResult(res);
          if (res.kind === 'coin') {
            setLastLiveAuditReport(res.report);
            const coinNet = res.report.network;
            const pkg = res.report.packageId;
            void Promise.all([
              inspectUpgradeCapAndVersionsLive(pkg, coinNet).catch(() => null),
              inspectMoveBytecodeLive(pkg, coinNet, runMoveBytecodeAnalysisOffThread).catch(() => null),
              res.report.coinType
                ? inspectHoldersAndLpDirect({
                    coinType: res.report.coinType,
                    decimals: res.report.metadata?.decimals ?? 9,
                    deployerAddress: res.report.packageInfo.deployerAddress,
                    network: coinNet,
                    dexMarket: res.market,
                  }).catch(() => null)
                : Promise.resolve(null),
            ]).then(([up, abi, holders]) => {
              if (checkSeqRef.current !== seq) return;
              if (up) setUpgradeCapInfo(up);
              if (abi) setAbiReport(abi);
              if (holders) setHolderReport(holders);
            });
          }
        }
      } finally {
        if (checkSeqRef.current === seq) setBusy(false);
      }
    },
    [net],
  );

  // Sync when launched from Overview or ⌘K
  const lastTargetRef = React.useRef<string>('');
  React.useEffect(() => {
    const param = readInitialScanParam();
    const seed = activeScanTarget || param || '';
    if (seed && seed !== lastTargetRef.current) {
      lastTargetRef.current = seed;
      void runCheck(seed, activeScanNetwork);
    }
  }, [activeScanTarget, activeScanNetwork, runCheck]);

  const handleCopyLink = () => {
    const clean = input.trim();
    if (!clean) return;
    void navigator.clipboard?.writeText(buildShareableScanUrl(clean));
    pushToast({ tone: 'success', title: 'Scan link copied', message: 'Shareable direct link with zero login required.' });
  };

  return (
    <div className="space-y-4 text-xs">
      {/* Unified Search Form */}
      <div className="space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-[12px] font-medium" style={{ color: 'var(--text-secondary)' }}>
            Paste any Sui coin CA, memecoin ticker, wallet address, URL, or tx digest
          </span>
          <div className="flex flex-wrap gap-1.5">
            {QUICK_EXAMPLES.map((ex) => (
              <button
                key={ex.label}
                type="button"
                onClick={() => void runCheck(ex.value, ex.net)}
                className="btn-secondary rounded-[4px] px-2.5 py-1 text-[11px] font-medium"
              >
                {ex.label}
              </button>
            ))}
          </div>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            lastTargetRef.current = input.trim();
            void runCheck(input);
          }}
          className="flex flex-col gap-2 sm:flex-row"
        >
          <select
            value={net}
            onChange={(e) => setNet(e.target.value as 'mainnet' | 'testnet')}
            className="rounded-[4px] px-3 py-2 text-xs outline-none"
            style={{ background: 'var(--glass-inset)', border: '1px solid var(--line-strong)', color: 'var(--text-primary)' }}
            aria-label="Network"
          >
            <option value="mainnet">Mainnet</option>
            <option value="testnet">Testnet</option>
          </select>
          <div
            className="flex min-w-0 flex-1 items-center gap-2 rounded-[4px] px-3 py-2"
            style={{ background: 'var(--glass-inset)', border: '1px solid var(--line-strong)' }}
          >
            <Search className="h-4 w-4 shrink-0" style={{ color: 'var(--accent)' }} />
            <input
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="0x...::mod::COIN, wallet address, BLUB, https://..., or tx digest"
              aria-label="Paste Sui coin CA, memecoin, wallet, URL, or transaction digest"
              className="tabular-mono min-w-0 flex-1 bg-transparent text-xs outline-none"
              style={{ color: 'var(--text-primary)' }}
            />
          </div>
          <button
            type="submit"
            disabled={busy}
            className="btn-primary inline-flex h-9 shrink-0 items-center justify-center gap-1.5 rounded-[4px] px-5 text-xs font-medium disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${busy ? 'animate-spin' : ''}`} />
            {busy ? 'Checking…' : 'Check Live'}
          </button>
        </form>
      </div>

      {/* Plain-English Post-Process Verdict Summary (never yellow warning while loading!) */}
      {(busy || swarm.status === 'done') && (() => {
        let tone: VerdictTone = 'loading';
        let badge = `Checking · ${swarm.network}`;
        let explanation = 'Checking Sui contract caps, live DEX pools, and running a real buy → sell exit test…';
        let pills: VerdictCheckPill[] = [];

        if (!busy && swarm.status === 'done') {
          if (swarm.verdict === 'risk') {
            tone = 'risk';
            badge = 'High Risk — Caution';
          } else if (swarm.verdict === 'caution') {
            tone = 'caution';
            badge = 'Tradeable · Review Permissions';
          } else if (swarm.verdict === 'verified') {
            tone = 'verified';
            badge = 'Verified Official';
          } else {
            tone = 'tradeable';
            badge = 'Tradeable';
          }

          if (result?.kind === 'coin') {
            const rep = result.report;
            const tCap = rep.capOwnership.find((c) => c.capType === 'TreasuryCap');
            const dCap = rep.capOwnership.find((c) => c.capType === 'DenyCap' || c.capType === 'DenyCapV2');
            const supplyLocked = !tCap || tCap.ownerKind === 'Immutable';
            const freezeNone = !dCap || dCap.ownerKind === 'Immutable';
            const canSell = rep.honeypot.tested && rep.honeypot.sellable;
            const liqText = result.market?.found ? formatUsdCompact(result.market.totalLiquidityUsd) : 'No indexed pool';

            explanation =
              rep.honeypot.verdict === 'HONEYPOT_RISK'
                ? `Warning: our live buy → sell simulation suggests you may NOT be able to exit cleanly (${rep.honeypot.retentionPct}% retained). Review contract permissions before interacting.`
                : `${result.authenticity.status === 'verified_official' ? `Official ${result.authenticity.protocolName} contract. ` : ''}${canSell ? `You can buy and sell normally (${rep.honeypot.retentionPct}% retained in live round-trip test across ${liqText} liquidity). ` : `No live swap route returned right now (${liqText}). `}${supplyLocked ? 'Supply is permanently fixed (mint authority locked).' : `Note: a wallet (${tCap?.ownerKind}) still holds mint permission (TreasuryCap), meaning extra supply can be created.`}`;

            pills = [
              {
                label: 'Can You Sell?',
                value: rep.honeypot.tested ? (canSell ? `Yes (${rep.honeypot.retentionPct}%)` : 'Blocked / Low') : 'Unquoted',
                tone: canSell ? 'ok' : rep.honeypot.tested ? 'risk' : 'neutral',
              },
              {
                label: 'Supply Fixed?',
                value: supplyLocked ? 'Locked Forever' : 'Creator Can Mint',
                tone: supplyLocked ? 'ok' : 'warn',
              },
              {
                label: 'Freeze Risk?',
                value: freezeNone ? 'None' : 'Active DenyCap',
                tone: freezeNone ? 'ok' : 'risk',
              },
            ];
          } else if (result?.kind === 'wallet') {
            const reb = result.rebate;
            const hotCount = result.permissions?.hotCaps.length ?? 0;
            explanation = `Scanned ${reb.totalObjectsSampled} objects in this wallet on Sui ${reb.network}. Found ${reb.zeroBalanceCoins.length} empty coins and ${reb.fragmentedCoins.length} split coin groups locking +${reb.netEstimatedRebateSui.toFixed(5)} SUI in refundable storage rent${hotCount > 0 ? ` — plus ${hotCount} admin cap(s) sitting in a hot wallet.` : ' — with zero exposed admin keys.'}`;
            pills = [
              { label: 'Empty Coins', value: `${reb.zeroBalanceCoins.length}`, tone: reb.zeroBalanceCoins.length > 0 ? 'ok' : 'neutral' },
              { label: 'Refund Est.', value: `+${reb.netEstimatedRebateSui.toFixed(4)} SUI`, tone: reb.netEstimatedRebateSui > 0 ? 'ok' : 'neutral' },
              { label: 'Admin Keys', value: hotCount === 0 ? 'None Exposed' : `${hotCount} In Hot Wallet`, tone: hotCount === 0 ? 'ok' : 'warn' },
            ];
          } else {
            explanation = swarm.summaryLines.join(' · ');
          }
        }

        return (
          <VerdictSummaryCard
            tone={tone}
            badge={badge}
            title={swarm.title}
            explanation={explanation}
            pills={pills}
            actions={
              busy
                ? undefined
                : [
                    ...(result?.kind === 'coin' && result.report.coinType
                      ? [{
                          label: `Swap ${result.report.metadata?.symbol ?? 'Token'}`,
                          variant: 'accent' as const,
                          onClick: () => {
                            setPendingSwapCoinType(result.report.coinType!);
                            setDistrict('deepbook');
                          },
                        }]
                      : []),
                    ...(result?.kind === 'wallet'
                      ? [{
                          label: 'Open Rent Refund',
                          variant: 'accent' as const,
                          onClick: () => {
                            useCitadelStore.getState().setPendingRefundAddress(result.rebate.address);
                            useCitadelStore.getState().setShieldTab('cleaner');
                          },
                        }]
                      : []),
                    ...(onLaunch3DSwarm
                      ? [{
                          label: '3D Swarm View',
                          variant: 'secondary' as const,
                          icon: <Box className="h-3.5 w-3.5" />,
                          onClick: onLaunch3DSwarm,
                        }]
                      : []),
                    {
                      label: 'Copy Link',
                      variant: 'ghost' as const,
                      icon: <Link2 className="h-3 w-3" />,
                      onClick: handleCopyLink,
                    },
                  ]
            }
          />
        );
      })()}

      {/* Live Timeline & Details Panel */}
      {(busy || swarm.status === 'done') && (
        <div
          className="space-y-3 rounded-xl p-4 sm:p-5"
          style={{
            background: 'var(--surface-inset)',
            border: '1px solid var(--line)',
          }}
        >

          {/* Live Event-Driven 5-Yeti Timeline */}
          {swarm.events.length > 0 && (
            <div className="space-y-1.5 pt-2.5" style={{ borderTop: '1px solid var(--glass-border)' }}>
              {swarm.events.slice(-5).map((ev) => (
                <div key={ev.id} className="flex items-center gap-2 text-[11px]">
                  <span
                    className={`h-1.5 w-1.5 shrink-0 rounded-full ${ev.status === 'working' ? 'animate-pulse' : ''}`}
                    style={{
                      background:
                        ev.status === 'risk'
                          ? 'var(--danger)'
                          : ev.status === 'warn'
                            ? 'var(--warn)'
                            : ev.status === 'ok'
                              ? 'var(--ok)'
                              : 'var(--accent)',
                    }}
                  />
                  <span className="tabular-mono w-20 shrink-0 text-[10px] uppercase" style={{ color: 'var(--text-muted)' }}>
                    {ev.agent}
                  </span>
                  <span className="truncate" style={{ color: 'var(--text-secondary)' }}>{ev.line}</span>
                </div>
              ))}
            </div>
          )}

          {/* Live Market Snapshot Row for Coins */}
          {result?.kind === 'coin' && result.market?.found && (
            <div
              className="grid grid-cols-2 gap-3 pt-3 sm:grid-cols-4"
              style={{ borderTop: '1px solid var(--glass-border)' }}
            >
              <div>
                <p className="text-[10px] uppercase tracking-[0.08em]" style={{ color: 'var(--text-muted)' }}>Price</p>
                <p className="tabular-mono mt-0.5 text-sm font-medium" style={{ color: 'var(--text-primary)' }}>
                  {formatUsdCompact(result.market.priceUsd)}
                </p>
              </div>
              <div>
                <p className="text-[10px] uppercase tracking-[0.08em]" style={{ color: 'var(--text-muted)' }}>Liquidity</p>
                <p className="tabular-mono mt-0.5 text-sm font-medium" style={{ color: 'var(--ok)' }}>
                  {formatUsdCompact(result.market.totalLiquidityUsd)}
                </p>
              </div>
              <div>
                <p className="text-[10px] uppercase tracking-[0.08em]" style={{ color: 'var(--text-muted)' }}>24h Volume</p>
                <p className="tabular-mono mt-0.5 text-sm font-medium" style={{ color: 'var(--text-primary)' }}>
                  {formatUsdCompact(result.market.totalVolume24hUsd)}
                </p>
              </div>
              <div>
                <p className="text-[10px] uppercase tracking-[0.08em]" style={{ color: 'var(--text-muted)' }}>FDV</p>
                <p className="tabular-mono mt-0.5 text-sm font-medium" style={{ color: 'var(--text-secondary)' }}>
                  {formatUsdCompact(result.market.fdvUsd)}
                </p>
              </div>
            </div>
          )}

          {/* Plain-English Wallet Permissions (replaces confusing Hot-Cap Shield F 0) */}
          {result?.kind === 'wallet' && result.permissions && (
            <div className="space-y-2 pt-3" style={{ borderTop: '1px solid var(--glass-border)' }}>
              <div className="flex items-center gap-2 text-[12px] font-medium" style={{ color: 'var(--text-primary)' }}>
                <KeyRound className="h-3.5 w-3.5" style={{ color: result.permissions.hotCaps.length > 0 ? 'var(--warn)' : 'var(--ok)' }} />
                Wallet Permissions (Admin Keys in Hot Wallet)
              </div>
              {result.permissions.hotCaps.length === 0 ? (
                <p className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                  No exposed UpgradeCap, TreasuryCap, DenyCap, or AdminCap objects found in sampled objects.
                </p>
              ) : (
                <div className="divide-y" style={{ borderColor: 'var(--glass-border)' }}>
                  {result.permissions.hotCaps.slice(0, 6).map((c) => (
                    <div key={c.objectId} className="flex flex-wrap items-center justify-between gap-2 py-2 text-[11px]">
                      <div className="min-w-0">
                        <span className="font-medium" style={{ color: 'var(--text-primary)' }}>{c.capKind}</span>
                        <span className="tabular-mono ml-2" style={{ color: 'var(--text-muted)' }}>
                          {c.objectId.slice(0, 10)}…{c.objectId.slice(-6)}
                        </span>
                      </div>
                      <span style={{ color: 'var(--text-secondary)' }}>{c.recommendation}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* Collapsible Structured Details (no raw JSON dumps!) */}
          {result && (result.kind === 'coin' || result.kind === 'url' || result.kind === 'tx') && (
            <div className="pt-2" style={{ borderTop: '1px solid var(--glass-border)' }}>
              <button
                type="button"
                aria-expanded={showDetails}
                onClick={() => setShowDetails((v) => !v)}
                className="inline-flex items-center gap-1.5 text-[11px] font-medium"
                style={{ color: 'var(--accent)' }}
              >
                {showDetails ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
                {showDetails ? 'Hide technical proof' : 'Show technical proof & links'}
              </button>

              {showDetails && result.kind === 'coin' && (
                <div className="mt-3 space-y-2 text-[11px]">
                  <div className="flex flex-wrap items-center gap-3">
                    <span className="tabular-mono" style={{ color: 'var(--text-muted)' }}>
                      {dedupeCoinName(result.report)} · v{result.report.packageInfo.version}
                    </span>
                    <a
                      href={`https://suiscan.xyz/${result.report.network}/object/${result.report.packageId}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 hover:underline"
                      style={{ color: 'var(--accent)' }}
                    >
                      SuiScan Package <ExternalLink className="h-3 w-3" />
                    </a>
                    {result.authenticity.officialUrl && (
                      <a
                        href={result.authenticity.officialUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 hover:underline"
                        style={{ color: 'var(--ok)' }}
                      >
                        Official {result.authenticity.protocolName} <ExternalLink className="h-3 w-3" />
                      </a>
                    )}
                    {result.market?.topPairUrl && (
                      <a
                        href={result.market.topPairUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 hover:underline"
                        style={{ color: 'var(--accent)' }}
                      >
                        Top DEX Pool ({result.market.topDex}) <ExternalLink className="h-3 w-3" />
                      </a>
                    )}
                  </div>

                  {/* 5 Crisp Plain-English Checks (no AST jargon, no blue PASS blocks!) */}
                  <div className="divide-y" style={{ borderColor: 'var(--glass-border)' }}>
                    {(() => {
                      const tCap = result.report.capOwnership.find((c) => c.capType === 'TreasuryCap');
                      const dCap = result.report.capOwnership.find((c) => c.capType === 'DenyCap' || c.capType === 'DenyCapV2');
                      const rows: Array<{ title: string; detail: string; status: string; tone: 'ok' | 'warn' | 'risk' }> = [
                        {
                          title: 'Contract Verification',
                          detail:
                            result.authenticity.status === 'verified_official'
                              ? `Matches official ${result.authenticity.protocolName} contract on Sui.`
                              : result.authenticity.status === 'impersonator_suspect'
                                ? result.authenticity.reason
                                : 'Not on built-in official list — check SuiScan before interacting.',
                          status:
                            result.authenticity.status === 'verified_official'
                              ? 'Verified'
                              : result.authenticity.status === 'impersonator_suspect'
                                ? 'Warning'
                                : 'Unlisted',
                          tone:
                            result.authenticity.status === 'verified_official'
                              ? 'ok'
                              : result.authenticity.status === 'impersonator_suspect'
                                ? 'risk'
                                : 'warn',
                        },
                        {
                          title: 'Supply Control',
                          detail: !result.report.coinType
                            ? 'Move package without a coin supply cap.'
                            : !result.report.capQueryOk
                              ? 'Could not confirm supply cap ownership right now.'
                              : !tCap || tCap.ownerKind === 'Immutable'
                                ? 'Fixed supply — nobody can mint extra tokens.'
                                : `Mint authority held by ${tCap.ownerKind} owner.`,
                          status: !result.report.capQueryOk
                            ? 'Unknown'
                            : !tCap || tCap.ownerKind === 'Immutable'
                              ? 'Locked'
                              : 'Mintable',
                          tone: !result.report.capQueryOk
                            ? 'warn'
                            : !tCap || tCap.ownerKind === 'Immutable'
                              ? 'ok'
                              : 'warn',
                        },
                        {
                          title: 'Wallet Freeze Power',
                          detail: !dCap || dCap.ownerKind === 'Immutable'
                            ? 'No entity can freeze your wallet balance or pause transfers.'
                            : `Active ${dCap.capType} exists — issuer may restrict transfers.`,
                          status: !dCap || dCap.ownerKind === 'Immutable' ? 'None' : 'Active',
                          tone: !dCap || dCap.ownerKind === 'Immutable' ? 'ok' : 'risk',
                        },
                        {
                          title: 'Can You Sell?',
                          detail: result.report.honeypot.tested
                            ? `${result.report.honeypot.retentionPct}% value retained in round-trip swap test (${result.report.honeypot.buyVenue} → ${result.report.honeypot.sellVenue}).`
                            : 'No live swap route returned right now.',
                          status: result.report.honeypot.tested
                            ? result.report.honeypot.sellable
                              ? 'Yes'
                              : 'Blocked'
                            : 'No route',
                          tone: result.report.honeypot.tested
                            ? result.report.honeypot.sellable
                              ? 'ok'
                              : 'risk'
                            : 'warn',
                        },
                        {
                          title: 'Contract Age & Version',
                          detail: upgradeCapInfo?.live
                            ? `${upgradeCapInfo.policyLabel} · ${upgradeCapInfo.versionCount} on-chain version(s)`
                            : result.report.packageInfo.deployAgeDays !== null
                              ? `Live for ${Math.floor(result.report.packageInfo.deployAgeDays)} day(s) · Package v${result.report.packageInfo.version}.`
                              : `Package v${result.report.packageInfo.version} on Sui ${result.report.network}.`,
                          status: upgradeCapInfo?.status === 'IMMUTABLE_BURNED' ? 'Immutable' : `v${result.report.packageInfo.version}`,
                          tone: upgradeCapInfo?.status === 'IMMUTABLE_BURNED' || result.report.packageInfo.version === 1 ? 'ok' : 'warn',
                        },
                      ];
                      return rows.map((row) => {
                        const dot =
                          row.tone === 'ok' ? 'var(--ok)' : row.tone === 'risk' ? 'var(--danger)' : 'var(--warn)';
                        return (
                          <div key={row.title} className="grid grid-cols-[1fr_auto] items-center gap-3 py-2.5">
                            <div>
                              <p className="font-medium" style={{ color: 'var(--text-primary)' }}>{row.title}</p>
                              <p className="mt-0.5" style={{ color: 'var(--text-secondary)' }}>{row.detail}</p>
                            </div>
                            <span className="inline-flex items-center gap-1.5 text-[11px] font-medium" style={{ color: dot }}>
                              <span className="h-1.5 w-1.5 rounded-full" style={{ background: dot }} />
                              {row.status}
                            </span>
                          </div>
                        );
                      });
                    })()}
                  </div>

                  {/* Live Normalized Move ABI, Version Diffs & Holder Concentration Bar */}
                  {abiReport?.live && (
                    <div className="rounded-[4px] p-2.5 space-y-1" style={{ background: 'var(--surface)', border: '1px solid var(--line)' }}>
                      <div className="tabular-mono flex flex-wrap items-center justify-between gap-2 text-[10px]" style={{ color: 'var(--text-secondary)' }}>
                        <span>Move ABI (Worker): {abiReport.modules.length} module(s) · {(abiReport.totalBytes / 1024).toFixed(1)} KB</span>
                        <span>
                          Mint fns: {abiReport.mintCapabilityEntryFns.length} · Freeze fns: {abiReport.freezeCapabilityEntryFns.length} · Friend traps: {abiReport.friendEntryTraps.length}
                        </span>
                      </div>
                      {upgradeCapInfo?.live && (upgradeCapInfo.deployerSuins || upgradeCapInfo.versionDiffs.length > 0) && (
                        <div className="tabular-mono flex flex-wrap items-center gap-3 text-[10px]" style={{ color: 'var(--text-muted)' }}>
                          {upgradeCapInfo.deployerSuins && (
                            <span>Deployer SuiNS: <strong style={{ color: 'var(--accent)' }}>{upgradeCapInfo.deployerSuins}</strong></span>
                          )}
                          {upgradeCapInfo.upgradeCapOwnerSuins && (
                            <span>UpgradeCap owner: <strong style={{ color: 'var(--accent)' }}>{upgradeCapInfo.upgradeCapOwnerSuins}</strong></span>
                          )}
                          {upgradeCapInfo.versionDiffs.map((d) => (
                            <span key={d.toVersion}>
                              v{d.fromVersion}→v{d.toVersion}: +{d.addedModules.length} mod, +{d.addedEntryFunctions.length} entry, {d.signatureChanges.length} sig Δ
                            </span>
                          ))}
                        </div>
                      )}
                    </div>
                  )}

                  {holderReport?.live && holderReport.holders.length > 0 && (
                    <div className="space-y-2 rounded-[4px] p-3" style={{ background: 'var(--surface)', border: '1px solid var(--line)' }}>
                      <HolderDistributionBar report={holderReport} />
                      <div className="divide-y pt-1" style={{ borderColor: 'var(--line)' }}>
                        {holderReport.holders.slice(0, 5).map((h) => (
                          <div key={h.address} className="flex items-center justify-between py-1 text-[11px]">
                            <a
                              href={`https://suiscan.xyz/${result.report.network}/account/${h.address}`}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="tabular-mono truncate hover:underline"
                              style={{ color: h.isDeployer ? 'var(--danger)' : h.deployerCoFunded ? 'var(--warn)' : 'var(--accent)' }}
                            >
                              {h.suins ?? `${h.address.slice(0, 8)}…${h.address.slice(-6)}`}
                              {h.isDeployer ? ' (deployer)' : h.deployerCoFunded ? ' (co-funded)' : ''}
                            </a>
                            <span className="tabular-mono" style={{ color: 'var(--text-primary)' }}>
                              {h.balanceFormatted.toLocaleString()} ({h.shareOfSamplePct.toFixed(1)}%)
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}

              {showDetails && result.kind === 'url' && (
                <div className="mt-2 space-y-1.5 text-[11px]">
                  {result.report.findings.map((f, i) => (
                    <div key={i} className="flex justify-between gap-3 py-1" style={{ borderBottom: '1px solid var(--glass-border)' }}>
                      <span style={{ color: 'var(--text-primary)' }}>{f.title}</span>
                      <span style={{ color: 'var(--text-secondary)' }}>{f.detail}</span>
                    </div>
                  ))}
                </div>
              )}

              {showDetails && result.kind === 'tx' && (
                <div className="mt-2 space-y-1.5 text-[11px]">
                  {result.report.plainEnglish.map((line, i) => (
                    <p key={i} style={{ color: 'var(--text-secondary)' }}>• {line}</p>
                  ))}
                  <a
                    href={`https://suiscan.xyz/${result.report.network}/tx/${result.report.digest}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 pt-1 hover:underline"
                    style={{ color: 'var(--accent)' }}
                  >
                    Open on SuiScan <ExternalLink className="h-3 w-3" />
                  </a>
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
