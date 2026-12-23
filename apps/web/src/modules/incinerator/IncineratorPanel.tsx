import React from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Coins,
  Copy,
  Droplets,
  ExternalLink,
  Flame,
  Layers,
  Lock,
  RefreshCw,
  ShieldCheck,
  Trash2,
  Wallet,
} from 'lucide-react';
import {
  CITADEL_TESTNET_DEPLOYMENTS,
  LOFI_FOUNDATION_TREASURY,
} from '@lofi-citadel/shared-types';
import {
  mistToSui,
  type WalletRebateReport,
} from '@lofi-citadel/sui-engine';
import { TruthBadge } from '../../components/GlobalOverlays';
import { scanWalletRebatesDirect } from '../../lib/liveDataClient';
import {
  dryRunIncineratorPtb,
  type IncineratorDryRunReceipt,
} from '../../lib/incineratorPtb';
import {
  clearSignAndSubmitBuiltTx,
} from '../../lib/suiTxBuilder';
import { downloadShareCardPng } from '../../lib/shareCardPng';
import {
  discoverSuiWallets,
  normalizeSuiAddress,
} from '../../lib/walletStandard';
import { useCitadelStore } from '../../stores/useCitadelStore';
import { acousticDirector } from '../../engine';
import { renderHighlightedHomoglyph } from '../shared/securityHelpers';

const REBATE_PRESETS: ReadonlyArray<{
  label: string;
  address: string;
  network: 'mainnet' | 'testnet';
  note: string;
}> = [
  {
    label: 'Lofi Foundation (Mainnet)',
    address: LOFI_FOUNDATION_TREASURY,
    network: 'mainnet',
    note: 'Live treasury with fragmented SUI & empty coins',
  },
  {
    label: 'citadel_core Deployer (Testnet)',
    address: CITADEL_TESTNET_DEPLOYMENTS.deployer,
    network: 'testnet',
    note: 'Proves protected UpgradeCaps & AdminCaps are locked',
  },
];

/**
 * Sui Incinerator & Storage-Rebate Reclaimer (`IncineratorPanel.tsx`).
 *
 * Sol-Incinerator-grade utility rebuilt natively for Sui's Storage Fund rules:
 *   - Read-only first (zero wallet connect required to inspect exact reclaimable SUI!)
 *   - Exact BigInt MIST rebate math (`99.99%` official Sui Storage Fund refund rate)
 *   - Honest disclosure: `0x0` quarantine hides spam with **0 SUI rebate**
 *   - Strictly locks `UpgradeCap`, `TreasuryCap`, `AdminCap`, `Kiosk`, `StakedSui`, domains, LP NFTs
 *   - Real `SuiGraphQLClient.simulateTransaction` proves exact net SUI profit BEFORE signing!
 */
export const IncineratorPanel: React.FC = () => {
  const connectedAddress = useCitadelStore((s) => s.walletAddress);
  const connectedWalletName = useCitadelStore((s) => s.connectedWalletName);
  const pushToast = useCitadelStore((s) => s.pushToast);

  const [address, setAddress] = React.useState<string>(LOFI_FOUNDATION_TREASURY);
  const [net, setNet] = React.useState<'mainnet' | 'testnet'>('mainnet');
  const [scanning, setScanning] = React.useState(false);
  const [report, setReport] = React.useState<WalletRebateReport | null>(null);

  const [selectedZeroIds, setSelectedZeroIds] = React.useState<Set<string>>(new Set());
  const [selectedMergeTypes, setSelectedMergeTypes] = React.useState<Set<string>>(new Set());
  const [selectedSpamIds, setSelectedSpamIds] = React.useState<Set<string>>(new Set());
  const [selectedOtherIds, setSelectedOtherIds] = React.useState<Set<string>>(new Set());
  const [showOther, setShowOther] = React.useState(false);
  const [showTrustDetails, setShowTrustDetails] = React.useState(false);
  const [waterLegacyPct, setWaterLegacyPct] = React.useState(0);

  const [dryRunBusy, setDryRunBusy] = React.useState(false);
  const [dryRunReceipt, setDryRunReceipt] = React.useState<IncineratorDryRunReceipt | null>(null);
  const [execBusy, setExecBusy] = React.useState(false);

  const runScan = React.useCallback(async (overrideAddr?: string, overrideNet?: 'mainnet' | 'testnet') => {
    const a = (overrideAddr ?? address).trim();
    const n = overrideNet ?? net;
    if (!a) return;
    setScanning(true);
    setDryRunReceipt(null);
    try {
      const res = await scanWalletRebatesDirect(a, n);
      setReport(res.report);
      // Pre-select ONLY safe rebate-positive actions (`destroy_zero` + non-suspicious `mergeCoins`)!
      setSelectedZeroIds(new Set(res.report.zeroBalanceCoins.map((z) => z.objectId)));
      setSelectedMergeTypes(
        new Set(res.report.fragmentedCoins.filter((g) => !g.suspicious).map((g) => g.coinType)),
      );
      // NEVER auto-select irreversible 0x0 quarantine items!
      setSelectedSpamIds(new Set());
      setSelectedOtherIds(new Set());
      if (res.live) acousticDirector.playCrystalChime(0.65);
    } finally {
      setScanning(false);
    }
  }, [address, net]);

  const initRef = React.useRef(false);
  React.useEffect(() => {
    if (initRef.current) return;
    initRef.current = true;
    void runScan(LOFI_FOUNDATION_TREASURY, 'mainnet');
  }, [runScan]);

  const toggleInSet = (
    setter: React.Dispatch<React.SetStateAction<Set<string>>>,
    id: string,
  ) => {
    setDryRunReceipt(null);
    setter((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const selectedPlan = React.useMemo(() => {
    if (!report) {
      return { zeroCoins: [], mergeGroups: [], quarantineObjectIds: [], waterLegacyPct };
    }
    return {
      zeroCoins: report.zeroBalanceCoins.filter((z) => selectedZeroIds.has(z.objectId)),
      mergeGroups: report.fragmentedCoins.filter((g) => selectedMergeTypes.has(g.coinType)),
      quarantineObjectIds: [
        ...report.suspiciousJunk.filter((s) => selectedSpamIds.has(s.objectId)).map((s) => s.objectId),
        ...report.otherObjects.filter((o) => selectedOtherIds.has(o.objectId)).map((o) => o.objectId),
      ],
      waterLegacyPct,
    };
  }, [report, selectedZeroIds, selectedMergeTypes, selectedSpamIds, selectedOtherIds, waterLegacyPct]);

  const selectedGrossMist = React.useMemo(() => {
    const zSum = selectedPlan.zeroCoins.reduce((a, z) => a + BigInt(z.estimatedRefundMist), 0n);
    const mSum = selectedPlan.mergeGroups.reduce((a, g) => a + BigInt(g.estimatedRefundMist), 0n);
    return zSum + mSum;
  }, [selectedPlan]);

  const selectedActionCount =
    selectedPlan.zeroCoins.length +
    selectedPlan.mergeGroups.reduce((a, g) => a + g.mergeCount, 0) +
    selectedPlan.quarantineObjectIds.length;

  const handleDryRun = async () => {
    if (!report) return;
    setDryRunBusy(true);
    try {
      const receipt = await dryRunIncineratorPtb(selectedPlan, report.address, report.network);
      setDryRunReceipt(receipt);
      acousticDirector.playUiClick(receipt.ok ? 'confirm' : 'warn');
      pushToast({
        tone: receipt.ok ? (receipt.isProfitable ? 'success' : 'warning') : 'error',
        title: receipt.ok
          ? receipt.isProfitable
            ? `Net Gain Proven: +${receipt.netProfitSui.toFixed(6)} SUI`
            : `Simulated cleanly (net ${receipt.netProfitSui.toFixed(6)} SUI)`
          : 'Dry-Run Failed',
        message: receipt.ok
          ? `Validator rebate: ${receipt.storageRebateSui.toFixed(6)} SUI · Gas: ${receipt.gasFeeGrossSui.toFixed(6)} SUI`
          : receipt.error ?? 'Could not simulate transaction.',
      });
    } finally {
      setDryRunBusy(false);
    }
  };

  const canSignLive =
    Boolean(dryRunReceipt?.ok && dryRunReceipt.tx) &&
    Boolean(connectedAddress && connectedWalletName && connectedWalletName !== 'Read-Only Watch') &&
    normalizeSuiAddress(connectedAddress ?? '') === normalizeSuiAddress(report?.address ?? '');

  const handleExecuteWallet = async () => {
    if (!dryRunReceipt?.ok || !dryRunReceipt.tx || !report || !connectedAddress) return;
    const wallets = discoverSuiWallets();
    const matched = wallets.find((w) => w.name === connectedWalletName) ?? wallets[0];
    if (!matched) {
      pushToast({ tone: 'warning', title: 'No Browser Wallet Detected', message: 'Install Slush / Sui Wallet or copy the base64 PTB bytes.' });
      return;
    }
    setExecBusy(true);
    try {
      const res = await clearSignAndSubmitBuiltTx({
        entry: matched,
        network: report.network,
        tx: dryRunReceipt.tx,
        dryRun: {
          ok: dryRunReceipt.ok,
          network: report.network,
          txBytesB64: dryRunReceipt.txBytesB64,
          gasComputationMist: dryRunReceipt.computationCostMist,
          gasStorageMist: dryRunReceipt.storageCostMist,
          netGasMist: (BigInt(dryRunReceipt.computationCostMist) + BigInt(dryRunReceipt.storageCostMist) - BigInt(dryRunReceipt.storageRebateMist)).toString(),
          balanceChanges: dryRunReceipt.balanceChanges,
        },
        accountAddress: connectedAddress,
      });
      if (res.ok && res.digest) {
        acousticDirector.playLatticeLockChime();
        pushToast({ tone: 'success', title: 'Rebate Claim Submitted!', message: `tx=${res.digest.slice(0, 14)}…` });
        void runScan(report.address, report.network);
      } else {
        pushToast({ tone: 'error', title: 'Transaction Blocked or Cancelled', message: res.errors.join(' ') });
      }
    } finally {
      setExecBusy(false);
    }
  };

  const step1Done = Boolean(report?.live);
  const step2Done = Boolean(dryRunReceipt?.ok);
  const step3Ready = canSignLive;

  return (
    <div className="space-y-4 text-xs">
      {/* Crystal-Clear 3-Step Workflow Stepper */}
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
        {[
          { num: 1, title: 'Paste Address (Read-Only)', desc: 'Zero wallet connect — inspect locked rebates safely.', done: step1Done },
          { num: 2, title: 'Dry-Run Validator Proof', desc: 'Confirm exact net SUI profit before any signature.', done: step2Done },
          { num: 3, title: 'Connect Wallet & Claim', desc: 'Match wallet to sign 1 atomic 0% fee PTB.', done: step3Ready },
        ].map((st) => (
          <div
            key={st.num}
            className={`flex items-start gap-2.5 rounded-xl border px-3 py-2.5 ${
              st.done ? 'border-[#4D7EAF]/45 bg-[#EBF3F1]' : 'border-[#D4CFC2] bg-[#F7F4EC]'
            }`}
          >
            <span
              className={`tabular-mono mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[10px] font-bold ${
                st.done ? 'bg-[#4D7EAF] text-[#FFFDF7]' : 'border border-[#8D959C] text-[#43505C]'
              }`}
            >
              {st.num}
            </span>
            <div className="min-w-0">
              <p className="text-[11px] font-semibold text-[#1B2430]">{st.title}</p>
              <p className="text-[10px] text-[#43505C]">{st.desc}</p>
            </div>
          </div>
        ))}
      </div>

      {/* Why Trust Us? Proof Strip */}
      <div className="rounded-xl border border-[#8D959C] bg-[#F7F4EC] p-3">
        <button
          type="button"
          onClick={() => setShowTrustDetails((v) => !v)}
          className="flex w-full items-center justify-between gap-2 text-left"
        >
          <span className="inline-flex items-center gap-2 font-semibold text-[#1B2430]">
            <ShieldCheck className="h-4 w-4 text-[#4D7EAF]" />
            Why you don&apos;t need to trust us — 0% fee · Read-only first · Direct 0x2::coin PTB
          </span>
          {showTrustDetails ? <ChevronUp className="h-4 w-4 text-[#43505C]" /> : <ChevronDown className="h-4 w-4 text-[#43505C]" />}
        </button>
        {showTrustDetails && (
          <div className="mt-2.5 grid grid-cols-1 gap-2 border-t border-[#D4CFC2] pt-2.5 text-[11px] text-[#43505C] sm:grid-cols-3">
            <div>
              <p className="font-semibold text-[#1B2430]">1. Official 99.99% Rebate Rule</p>
              <p className="mt-0.5">Deleting/merging coins refunds 99.99% of storage deposits (0.01% stays in Sui Storage Fund). Sending to 0x0 refunds 0.</p>
            </div>
            <div>
              <p className="font-semibold text-[#1B2430]">2. Zero Custody / Direct Calls</p>
              <p className="mt-0.5">Only calls official <code className="text-[#4D7EAF]">tx.mergeCoins</code> and <code className="text-[#4D7EAF]">0x2::coin::destroy_zero</code> — zero custom middleman wallet.</p>
            </div>
            <div>
              <p className="font-semibold text-[#1B2430]">3. Validator Proof First</p>
              <p className="mt-0.5">Every click runs real Sui GraphQL <code className="text-[#3D7672]">simulateTransaction</code> showing exact SUI gained/spent before signing.</p>
              <a
                href="https://docs.sui.io/concepts/tokenomics/gas-in-sui"
                target="_blank"
                rel="noopener noreferrer"
                className="mt-1 inline-flex items-center gap-1 text-[10px] font-semibold text-[#4D7EAF] hover:underline"
              >
                Official Sui Storage Fund Docs <ExternalLink className="h-2.5 w-2.5" />
              </a>
            </div>
          </div>
        )}
      </div>

      {/* Wallet Presets + Address Search */}
      <div className="space-y-2.5">
        <div className="flex flex-wrap gap-1.5">
          {REBATE_PRESETS.map((p) => (
            <button
              key={p.label}
              type="button"
              onClick={() => {
                setAddress(p.address);
                setNet(p.network);
                void runScan(p.address, p.network);
              }}
              className={`rounded-full border px-3 py-1 text-[10px] font-semibold transition ${
                address === p.address && net === p.network
                  ? 'border-[#4D7EAF] bg-[#EDE8DC] text-[#4D7EAF]'
                  : 'border-[#D4CFC2] text-[#43505C] hover:text-[#1B2430]'
              }`}
              title={p.note}
            >
              {p.label}
            </button>
          ))}
          {connectedAddress && (
            <button
              type="button"
              onClick={() => {
                setAddress(connectedAddress);
                void runScan(connectedAddress, net);
              }}
              className="rounded-full border border-[#3D7672]/45 bg-[#EDE8DC] px-3 py-1 text-[10px] font-semibold text-[#3D7672]"
            >
              Use Connected Wallet
            </button>
          )}
        </div>

        <div className="flex flex-col gap-2 sm:flex-row">
          <select
            value={net}
            onChange={(e) => setNet(e.target.value as 'mainnet' | 'testnet')}
            className="rounded-xl border border-[#D4CFC2] bg-[#F7F4EC] px-2.5 py-2 text-[11px] text-[#1B2430]"
            aria-label="Incinerator Sui network"
          >
            <option value="mainnet">Mainnet</option>
            <option value="testnet">Testnet</option>
          </select>
          <input
            value={address}
            onChange={(e) => setAddress(e.target.value)}
            placeholder="Paste any 0x... Sui wallet (read-only safe)"
            className="tabular-mono min-w-0 flex-1 rounded-xl border border-[#D4CFC2] bg-[#F7F4EC] px-3 py-2 text-[11px] text-[#1B2430]"
            aria-label="Sui wallet address to scan for storage rebates"
          />
          <button
            type="button"
            disabled={scanning}
            onClick={() => void runScan()}
            className="gold-cta inline-flex items-center justify-center gap-1.5 rounded-xl px-4 py-2 text-xs font-semibold disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${scanning ? 'animate-spin' : ''}`} />
            {scanning ? 'Scanning…' : 'Scan Wallet'}
          </button>
        </div>
      </div>

      {scanning && !report && (
        <div className="rounded-xl border border-[#D4CFC2] bg-[#F7F4EC] p-6 text-center text-[#43505C]">
          Paginating live Sui GraphQL objects, coin metadata, and exact `storageRebate` MIST…
        </div>
      )}

      {report && (
        <>
          {/* Summary KPI Strip */}
          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
            <div className="rounded-xl border border-[#D4CFC2] bg-[#F7F4EC] p-3">
              <p className="text-[10px] text-[#43505C]">Objects Scanned</p>
              <p className="tabular-mono mt-1 text-lg font-semibold text-[#1B2430]">
                {report.totalObjectsSampled}
                {report.hasMorePages ? '+' : ''}
              </p>
              <div className="mt-1">
                <TruthBadge origin={report.live ? (report.network === 'mainnet' ? 'LIVE_MAINNET' : 'LIVE_TESTNET') : 'LOCAL_SANDBOX'} />
              </div>
            </div>
            <div className="rounded-xl border border-[#4D7EAF]/40 bg-[#EBF3F1] p-3">
              <p className="text-[10px] text-[#43505C]">Gross Reclaimable</p>
              <p className="tabular-mono mt-1 text-lg font-semibold text-[#4D7EAF]">
                {report.reclaimableRebateSui.toFixed(5)} <span className="text-[11px] font-normal">SUI</span>
              </p>
              <p className="mt-1 text-[9px] text-[#43505C]">99.99% Sui Storage Fund</p>
            </div>
            <div className="rounded-xl border border-[#D4CFC2] bg-[#F7F4EC] p-3">
              <p className="text-[10px] text-[#43505C]">Cleanup Targets</p>
              <p className="tabular-mono mt-1 text-lg font-semibold text-[#3D7672]">
                {report.zeroBalanceCoins.length + report.fragmentedCoins.reduce((a, g) => a + g.mergeCount, 0)}
              </p>
              <p className="mt-1 text-[9px] text-[#43505C]">
                {report.zeroBalanceCoins.length} empty · {report.fragmentedCoins.reduce((a, g) => a + g.mergeCount, 0)} extra frags
              </p>
            </div>
            <div className="rounded-xl border border-[#D4CFC2] bg-[#F7F4EC] p-3">
              <p className="text-[10px] text-[#43505C]">Protected Locked</p>
              <p className="tabular-mono mt-1 text-lg font-semibold text-[#1B2430]">
                {report.protectedObjects.length}
              </p>
              <p className="mt-1 text-[9px] text-[#43505C]">Caps, domains, Kiosks, LP</p>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#D4CFC2] bg-[#F7F4EC] px-3.5 py-2 text-[11px] text-[#1B2430]">
            <span>
              {report.summary}{' '}
              <span className="tabular-mono text-[#43505C]">
                (Total locked: {report.totalLockedRebateSui.toFixed(5)} SUI · {report.latencyMs}ms)
              </span>
            </span>
            <button
              type="button"
              onClick={() =>
                void downloadShareCardPng({
                  eyebrow: 'Sui Storage-Rebate Reclaimer',
                  headline: `${report.reclaimableRebateSui.toFixed(5)} SUI Reclaimable`,
                  gradeOrBadge: report.reclaimableRebateSui > 0 ? 'CLAIM' : 'CLEAN',
                  accentTone: report.reclaimableRebateSui > 0 ? 'lime' : 'teal',
                  targetSnippet: report.address,
                  provenanceLabel: report.network === 'mainnet' ? 'LIVE MAINNET' : 'LIVE TESTNET',
                  metrics: [
                    { label: 'Objects', value: String(report.totalObjectsSampled) },
                    { label: 'Empty', value: String(report.zeroBalanceCoins.length) },
                    { label: 'Fragments', value: String(report.fragmentedCoins.reduce((a, g) => a + g.mergeCount, 0)) },
                    { label: 'Protected', value: String(report.protectedObjects.length) },
                  ],
                  bullets: [
                    report.summary,
                    'Direct 0x2::coin mergeCoins + destroy_zero (99.99% Storage Fund refund)',
                    'Zero custody · 0% fee · Verified before signing',
                  ],
                  footerNote: 'LOFI CITADEL Sui Incinerator · loficitadel.tgbakash64.workers.dev',
                }, `sui-rebate-${report.address.slice(0, 10)}.png`)
              }
              className="shrink-0 rounded-lg border border-[#4D7EAF]/40 bg-[#EDE8DC] px-2.5 py-1 text-[10px] font-semibold text-[#4D7EAF]"
            >
              Share PNG
            </button>
          </div>

          {/* Animated Net-Profit Ratio Bar & 1-Click Safe Selection Presets */}
          {(() => {
            const estGasSui = selectedActionCount > 0 ? 0.0012 + selectedActionCount * 0.00015 : 0;
            const grossSui = mistToSui(selectedGrossMist);
            const netSui = grossSui - estGasSui;
            const gasSharePct = grossSui > 0 ? Math.min(100, (estGasSui / grossSui) * 100) : 0;
            return (
              <div
                className="space-y-2 rounded-xl p-3 text-[11px]"
                style={{ background: 'var(--glass-inset)', border: '1px solid var(--glass-border)' }}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="tabular-mono" style={{ color: 'var(--text-primary)' }}>
                    Est. Net Refund:{' '}
                    <strong style={{ color: netSui >= 0 ? 'var(--ok)' : 'var(--warn)' }}>
                      {netSui >= 0 ? '+' : ''}{netSui.toFixed(5)} SUI
                    </strong>{' '}
                    <span style={{ color: 'var(--text-muted)' }}>
                      (gross {grossSui.toFixed(5)} − est. gas {estGasSui.toFixed(5)})
                    </span>
                  </span>
                  <div className="flex flex-wrap gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        setDryRunReceipt(null);
                        setSelectedZeroIds(new Set(report.zeroBalanceCoins.map((z) => z.objectId)));
                        setSelectedMergeTypes(new Set(report.fragmentedCoins.filter((g) => !g.suspicious).map((g) => g.coinType)));
                        setSelectedSpamIds(new Set());
                        setSelectedOtherIds(new Set());
                      }}
                      className="btn-secondary rounded-full px-2.5 py-0.5 text-[10px]"
                    >
                      Safe Rebate Only
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setDryRunReceipt(null);
                        setSelectedZeroIds(new Set(report.zeroBalanceCoins.map((z) => z.objectId)));
                        setSelectedMergeTypes(new Set());
                        setSelectedSpamIds(new Set());
                        setSelectedOtherIds(new Set());
                      }}
                      className="btn-secondary rounded-full px-2.5 py-0.5 text-[10px]"
                    >
                      Empty Coins Only
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setDryRunReceipt(null);
                        setSelectedZeroIds(new Set());
                        setSelectedMergeTypes(new Set());
                        setSelectedSpamIds(new Set());
                        setSelectedOtherIds(new Set());
                      }}
                      className="btn-secondary rounded-full px-2.5 py-0.5 text-[10px]"
                    >
                      Clear All
                    </button>
                  </div>
                </div>
                <div className="flex h-1.5 w-full overflow-hidden rounded-full" style={{ background: 'rgba(61, 214, 140, 0.25)' }}>
                  <div
                    className="h-full transition-all duration-500"
                    style={{ width: `${Math.max(0, 100 - gasSharePct)}%`, background: netSui >= 0 ? 'var(--ok)' : 'var(--warn)' }}
                  />
                  <div
                    className="h-full transition-all duration-500"
                    style={{ width: `${gasSharePct}%`, background: 'var(--danger)' }}
                  />
                </div>
              </div>
            );
          })()}

          {/* 1. Zero-Balance Empty Coins (destroy_zero — real 99.99% rebate) */}
          <div className="space-y-2 rounded-xl border border-[#D4CFC2] bg-[#F7F4EC] p-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 font-semibold text-[#1B2430]">
                <Trash2 className="h-3.5 w-3.5 text-[#4D7EAF]" />
                Empty Zero-Balance Coins (`0x2::coin::destroy_zero`)
              </span>
              <span className="tabular-mono text-[10px] text-[#3D7672]">
                {report.zeroBalanceCoins.length} found · 99.99% rebate
              </span>
            </div>
            {report.zeroBalanceCoins.length === 0 ? (
              <p className="text-[11px] text-[#43505C]">Zero empty coin objects found.</p>
            ) : (
              <div className="space-y-1.5">
                {report.zeroBalanceCoins.map((z) => {
                  const checked = selectedZeroIds.has(z.objectId);
                  return (
                    <label
                      key={z.objectId}
                      className={`flex cursor-pointer items-center justify-between gap-3 rounded-lg border px-3 py-2 transition ${
                        checked ? 'border-[#4D7EAF]/45 bg-[#EBF3F1]' : 'border-[#D4CFC2] bg-[#FFFDF7]'
                      }`}
                    >
                      <div className="flex min-w-0 items-center gap-2.5">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleInSet(setSelectedZeroIds, z.objectId)}
                        />
                        <div className="min-w-0">
                          <p className="font-semibold text-[#1B2430]">{z.symbol} <span className="font-normal text-[#43505C]">(balance = 0)</span></p>
                          <p className="tabular-mono truncate text-[10px] text-[#5E6A75]">{z.objectId}</p>
                        </div>
                      </div>
                      <span className="tabular-mono shrink-0 text-[11px] font-semibold text-[#4D7EAF]">
                        +{z.estimatedRefundSui.toFixed(6)} SUI
                      </span>
                    </label>
                  );
                })}
              </div>
            )}
          </div>

          {/* 2. Fragmented Coin Consolidation (`mergeCoins` — real 99.99% rebate, 100% balance kept!) */}
          <div className="space-y-2 rounded-xl border border-[#D4CFC2] bg-[#F7F4EC] p-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 font-semibold text-[#1B2430]">
                <Layers className="h-3.5 w-3.5 text-[#3D7672]" />
                Fragmented Coin Consolidation (`mergeCoins` — 100% Balance Kept)
              </span>
              <span className="tabular-mono text-[10px] text-[#3D7672]">
                {report.fragmentedCoins.length} coin group(s)
              </span>
            </div>
            {report.fragmentedCoins.length === 0 ? (
              <p className="text-[11px] text-[#43505C]">Every coin type is already consolidated into a single object.</p>
            ) : (
              <div className="space-y-1.5">
                {report.fragmentedCoins.map((g) => {
                  const checked = selectedMergeTypes.has(g.coinType);
                  return (
                    <label
                      key={g.coinType}
                      className={`flex cursor-pointer flex-wrap items-center justify-between gap-3 rounded-lg border px-3 py-2.5 transition ${
                        g.suspicious
                          ? 'border-[#8B3850]/40 bg-[#F6ECEE]'
                          : checked
                            ? 'border-[#3D7672]/45 bg-[#EDE8DC]'
                            : 'border-[#D4CFC2] bg-[#FFFDF7]'
                      }`}
                    >
                      <div className="flex min-w-0 items-center gap-2.5">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleInSet(setSelectedMergeTypes, g.coinType)}
                        />
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-semibold text-[#1B2430]">{renderHighlightedHomoglyph(g.symbol)}</span>
                            <span className="tabular-mono rounded-full border border-[#D4CFC2] bg-[#F7F4EC] px-2 py-0.5 text-[9px] text-[#1B2430]">
                              {g.totalCoins} → 1 coin ({g.mergeCount} merged)
                            </span>
                            {g.isSui && (
                              <span className="rounded-full bg-[#4D7EAF]/15 px-2 py-0.5 text-[9px] font-semibold text-[#4D7EAF]">
                                GAS SAFE
                              </span>
                            )}
                          </div>
                          <p className="tabular-mono mt-0.5 text-[10px] text-[#43505C]">
                            Total kept: {g.formattedBalance.toLocaleString(undefined, { maximumFractionDigits: 4 })} {g.symbol} · keep {g.primaryKeep.objectId.slice(0, 10)}…
                          </p>
                          {g.suspicious && (
                            <p className="mt-0.5 text-[10px] text-[#8B3850]">{g.suspiciousReason}</p>
                          )}
                        </div>
                      </div>
                      <span className="tabular-mono shrink-0 text-[11px] font-semibold text-[#4D7EAF]">
                        +{g.estimatedRefundSui.toFixed(6)} SUI
                      </span>
                    </label>
                  );
                })}
              </div>
            )}
          </div>

          {/* 3. Suspicious Homoglyph / Spam Quarantine (`0x0` — HONEST 0 SUI rebate!) */}
          {report.suspiciousJunk.length > 0 && (
            <div className="space-y-2 rounded-xl border border-[#B05C74] bg-[#F6ECEE] p-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 font-semibold text-[#8B3850]">
                  <Flame className="h-3.5 w-3.5" />
                  Suspicious / Homoglyph Spam Quarantine (`0x0`)
                </span>
                <span className="tabular-mono rounded-full border border-[#8B3850]/40 px-2 py-0.5 text-[9px] font-semibold text-[#8B3850]">
                  0 SUI REBATE (HIDES CLUTTER ONLY)
                </span>
              </div>
              <p className="text-[10px] text-[#1B2430]/80">
                Unchecked by default. Sending to `0x0` hides spam from your wallet UI but does <strong>not</strong> delete validator state or refund storage fees on Sui.
              </p>
              <div className="space-y-1.5">
                {report.suspiciousJunk.map((s) => (
                  <label
                    key={s.objectId}
                    className="flex cursor-pointer items-center justify-between gap-2 rounded-lg border border-[#B05C74] bg-[#F6ECEE] px-3 py-2"
                  >
                    <div className="flex min-w-0 items-center gap-2.5">
                      <input
                        type="checkbox"
                        checked={selectedSpamIds.has(s.objectId)}
                        onChange={() => toggleInSet(setSelectedSpamIds, s.objectId)}
                      />
                      <div className="min-w-0">
                        <p className="font-semibold text-[#1B2430]">{renderHighlightedHomoglyph(s.displayLabel)}</p>
                        <p className="text-[10px] text-[#8B3850]">{s.reason}</p>
                      </div>
                    </div>
                    <span className="tabular-mono shrink-0 text-[10px] text-[#43505C]">0 SUI</span>
                  </label>
                ))}
              </div>
            </div>
          )}

          {/* 4. Protected Valuables (LOCKED — impossible to burn!) */}
          <div className="space-y-2 rounded-xl border border-[#D4CFC2] bg-[#F7F4EC] p-3.5">
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 font-semibold text-[#1B2430]">
                <Lock className="h-3.5 w-3.5 text-[#3D7672]" />
                Protected High-Value Objects (Locked — Never Burned)
              </span>
              <span className="tabular-mono text-[10px] text-[#43505C]">{report.protectedObjects.length} protected</span>
            </div>
            {report.protectedObjects.length === 0 ? (
              <p className="text-[11px] text-[#43505C]">No caps, Kiosks, domains, LP NFTs, or StakedSui in sampled objects.</p>
            ) : (
              <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                {report.protectedObjects.slice(0, 12).map((p) => (
                  <div key={p.objectId} className="rounded-lg border border-[#D4CFC2] bg-[#FFFDF7] px-3 py-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1.5 font-semibold text-[#1B2430]">
                        <Lock className="h-3 w-3 text-[#3D7672]" /> {p.shortType}
                      </span>
                      <span className="tabular-mono text-[9px] text-[#43505C]">
                        {mistToSui(p.storageRebateMist).toFixed(5)} SUI
                      </span>
                    </div>
                    <p className="mt-0.5 text-[10px] text-[#43505C]">{p.reason}</p>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* 5. Other Disposable Objects (Collapsed + Opt-In Only!) */}
          {report.otherObjects.length > 0 && (
            <div className="rounded-xl border border-[#D4CFC2] bg-[#F7F4EC] p-3">
              <button
                type="button"
                onClick={() => setShowOther((v) => !v)}
                className="flex w-full items-center justify-between text-left text-[11px] font-medium text-[#43505C] hover:text-[#1B2430]"
              >
                <span className="inline-flex items-center gap-1.5">
                  <Coins className="h-3.5 w-3.5" /> Other Owned Objects ({report.otherObjects.length}) — opt-in 0x0 quarantine (unchecked)
                </span>
                {showOther ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
              </button>
              {showOther && (
                <div className="mt-2.5 space-y-1.5 border-t border-[#D4CFC2] pt-2.5">
                  <p className="text-[10px] text-[#7A5E2A]">
                    Careful: Only check objects you are 100% certain are worthless. Sending to `0x0` is irreversible and gives 0 SUI rebate.
                  </p>
                  {report.otherObjects.slice(0, 20).map((o) => (
                    <label key={o.objectId} className="flex cursor-pointer items-center justify-between gap-2 rounded-lg border border-[#D4CFC2] bg-[#FFFDF7] px-3 py-1.5">
                      <div className="flex min-w-0 items-center gap-2">
                        <input
                          type="checkbox"
                          checked={selectedOtherIds.has(o.objectId)}
                          onChange={() => toggleInSet(setSelectedOtherIds, o.objectId)}
                        />
                        <span className="truncate text-[#1B2430]">{o.shortType}</span>
                        <span className="tabular-mono truncate text-[9px] text-[#5E6A75]">{o.objectId.slice(0, 10)}…</span>
                      </div>
                      <span className="tabular-mono shrink-0 text-[10px] text-[#43505C]">0 SUI</span>
                    </label>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* Optional Clean-Water Legacy Split + Atomic Dry-Run & Execute Bar */}
          <div className="rounded-xl border border-[#8D959C] bg-[#FFFDF7] p-4">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <div>
                <p className="font-semibold text-[#1B2430]">
                  Selected: {selectedActionCount} object action(s) · est. gross{' '}
                  <span className="tabular-mono text-[#4D7EAF]">{mistToSui(selectedGrossMist).toFixed(6)} SUI</span>
                </p>
                <p className="text-[10px] text-[#43505C]">0% Citadel fee — always dry-run on Sui GraphQL before any signature.</p>
              </div>
              <label className="flex items-center gap-2 rounded-lg border border-[#D4CFC2] bg-[#F7F4EC] px-3 py-1.5 text-[10px]">
                <Droplets className="h-3.5 w-3.5 text-[#3D7672]" />
                <span className="text-[#43505C]">Clean-water split:</span>
                <input
                  type="range"
                  min={0}
                  max={5}
                  step={1}
                  value={waterLegacyPct}
                  onChange={(e) => {
                    setDryRunReceipt(null);
                    setWaterLegacyPct(Number(e.target.value));
                  }}
                  aria-label="Optional clean-water donation percentage of rebate"
                  className="w-16"
                />
                <span className="tabular-mono w-6 font-semibold text-[#3D7672]">{waterLegacyPct}%</span>
              </label>
            </div>

            <div className="flex flex-col gap-2 sm:flex-row">
              <button
                type="button"
                disabled={dryRunBusy || selectedActionCount === 0}
                onClick={() => void handleDryRun()}
                className="gold-cta inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl px-4 py-2.5 text-xs font-semibold disabled:opacity-45"
              >
                <ShieldCheck className="h-4 w-4" />
                {dryRunBusy ? 'Simulating on Sui Validator…' : `Dry-Run Rebate PTB (${report.network.toUpperCase()})`}
              </button>
              <button
                type="button"
                disabled={!canSignLive || execBusy}
                onClick={() => void handleExecuteWallet()}
                className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-[#3D7672]/45 bg-[#EDE8DC] px-4 py-2.5 text-xs font-semibold text-[#3D7672] disabled:opacity-40"
                title={canSignLive ? 'Sign with connected Sui wallet' : 'Connect the matching wallet and run dry-run first'}
              >
                <Wallet className="h-4 w-4" />
                {execBusy ? 'Waiting for Wallet…' : 'Sign & Execute'}
              </button>
            </div>

            {dryRunReceipt && (
              <div
                className={`mt-3 space-y-2 rounded-xl border p-3 ${
                  !dryRunReceipt.ok
                    ? 'border-[#B05C74] bg-[#F6ECEE]'
                    : dryRunReceipt.isProfitable
                      ? 'border-[#3D7672]/50 bg-[#EDE8DC]'
                      : 'border-[#7A5E2A]/45 bg-[#2A220E]'
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 font-semibold text-[#1B2430]">
                    {dryRunReceipt.ok ? (
                      dryRunReceipt.isProfitable ? (
                        <CheckCircle2 className="h-4 w-4 text-[#4D7EAF]" />
                      ) : (
                        <AlertTriangle className="h-4 w-4 text-[#7A5E2A]" />
                      )
                    ) : (
                      <AlertTriangle className="h-4 w-4 text-[#8B3850]" />
                    )}
                    {dryRunReceipt.ok
                      ? dryRunReceipt.isProfitable
                        ? `Validator-Proven Net Profit: +${dryRunReceipt.netProfitSui.toFixed(6)} SUI`
                        : `Valid Tx — Small Net Gas Cost (${dryRunReceipt.netProfitSui.toFixed(6)} SUI)`
                      : `Simulation Failed: ${dryRunReceipt.error}`}
                  </span>
                  <TruthBadge origin={report.network === 'mainnet' ? 'LIVE_MAINNET' : 'LIVE_TESTNET'} />
                </div>

                {dryRunReceipt.ok && (
                  <>
                    <div className="grid grid-cols-2 gap-2 text-[10px] sm:grid-cols-4">
                      <div className="rounded-lg bg-[#F7F4EC] p-2">
                        <p className="text-[#43505C]">Storage Rebate</p>
                        <p className="tabular-mono font-semibold text-[#4D7EAF]">+{dryRunReceipt.storageRebateSui.toFixed(6)} SUI</p>
                      </div>
                      <div className="rounded-lg bg-[#F7F4EC] p-2">
                        <p className="text-[#43505C]">Gas + Storage Fee</p>
                        <p className="tabular-mono font-semibold text-[#1B2430]">-{dryRunReceipt.gasFeeGrossSui.toFixed(6)} SUI</p>
                      </div>
                      <div className="rounded-lg bg-[#F7F4EC] p-2">
                        <p className="text-[#43505C]">PTB Commands</p>
                        <p className="tabular-mono font-semibold text-[#3D7672]">{dryRunReceipt.commandCount}</p>
                      </div>
                      <div className="rounded-lg bg-[#F7F4EC] p-2">
                        <p className="text-[#43505C]">Objects Freed</p>
                        <p className="tabular-mono font-semibold text-[#1B2430]">{dryRunReceipt.deletedEstimate}</p>
                      </div>
                    </div>
                    {dryRunReceipt.txBytesB64 && (
                      <button
                        type="button"
                        onClick={() => {
                          void navigator.clipboard?.writeText(dryRunReceipt.txBytesB64);
                          pushToast({ tone: 'info', title: 'Copied Unsigned PTB Bytes', message: 'Inspect independently inside any Sui decoder.' });
                        }}
                        className="inline-flex items-center gap-1 rounded-lg border border-[#D4CFC2] bg-[#F7F4EC] px-2.5 py-1 text-[10px] text-[#43505C] hover:text-[#1B2430]"
                      >
                        <Copy className="h-3 w-3" /> Copy Unsigned Base64 PTB Bytes
                      </button>
                    )}
                  </>
                )}
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
};
