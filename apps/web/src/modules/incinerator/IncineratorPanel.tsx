import React from 'react';
import {
  AlertTriangle,
  ChevronDown,
  ChevronUp,
  Coins,
  Copy,
  Droplets,
  ExternalLink,
  Layers,
  Lock,
  RefreshCw,
  ShieldCheck,
  Trash2,
  Wallet,
} from 'lucide-react';
import { normalizeStructTag } from '@lofi-citadel/ptb-checker';
import {
  fetchUsdPricesBestEffort,
  mistToSui,
  type WalletRebateReport,
} from '@lofi-citadel/sui-engine';
import { TruthBadge } from '../../components/GlobalOverlays';
import { TokenAvatar } from '../../components/TokenAvatar';
import { VerdictSummaryCard } from '../../components/VerdictSummaryCard';
import { scanWalletRebatesDirect } from '../../lib/liveDataClient';
import {
  buildDustSweepToSuiPtb,
  chunkIncineratorPlan,
  dryRunIncineratorBatches,
  dryRunIncineratorWithIsolation,
  isSuiCoinType,
  type IncineratorBatchDryRunSummary,
  type IncineratorDryRunReceipt,
  type SkippedIncineratorObject,
} from '../../lib/incineratorPtb';
import { downloadShareCardPng } from '../../lib/shareCardPng';
import { ArcticVerdictCardModal, type VerdictCardInput } from '../../components/ArcticVerdictCardModal';
import { normalizeSuiAddress } from '../../lib/walletStandard';
import { useCitadelStore } from '../../stores/useCitadelStore';
import { acousticDirector } from '../../engine';
import { renderHighlightedHomoglyph } from '../shared/securityHelpers';

/**
 * Clean, user-friendly Sui Rent Reclaimer (`IncineratorPanel.tsx`).
 *
 * - Read-only first: paste any wallet address to preview reclaimable SUI storage refunds.
 * - Matches native glass dark/light theme tokens (zero jarring white/pink box soup).
 * - Zero raw Move code jargon in visible copy; SuiScan object links on every item.
 */
export const IncineratorPanel: React.FC = () => {
  const connectedAddress = useCitadelStore((s) => s.walletAddress);
  const pendingRefundAddress = useCitadelStore((s) => s.pendingRefundAddress);
  const setPendingRefundAddress = useCitadelStore((s) => s.setPendingRefundAddress);
  const pushToast = useCitadelStore((s) => s.pushToast);

  const initialAddr = pendingRefundAddress ?? connectedAddress ?? '';
  const [address, setAddress] = React.useState<string>(initialAddr);
  const [net, setNet] = React.useState<'mainnet' | 'testnet'>('mainnet');
  const [scanning, setScanning] = React.useState(false);
  const [scanProgress, setScanProgress] = React.useState<{ scanned: number; page: number } | null>(null);
  const [scanError, setScanError] = React.useState<string | null>(null);
  const [report, setReport] = React.useState<WalletRebateReport | null>(null);
  const [mystenFlaggedIds, setMystenFlaggedIds] = React.useState<Set<string>>(new Set());
  const [cardModalInput, setCardModalInput] = React.useState<VerdictCardInput | null>(null);
  const scanSeqRef = React.useRef(0);

  const [selectedZeroIds, setSelectedZeroIds] = React.useState<Set<string>>(new Set());
  const [selectedMergeTypes, setSelectedMergeTypes] = React.useState<Set<string>>(new Set());
  const [selectedEmptyKioskIds, setSelectedEmptyKioskIds] = React.useState<Set<string>>(new Set());
  const [selectedSpamIds, setSelectedSpamIds] = React.useState<Set<string>>(new Set());
  const [dustUsdPrices, setDustUsdPrices] = React.useState<Map<string, number>>(new Map());
  const [showSpam, setShowSpam] = React.useState(false);
  const [showOther, setShowOther] = React.useState(false);
  const [showHowItWorks, setShowHowItWorks] = React.useState(false);
  const [waterLegacyPct, setWaterLegacyPct] = React.useState(0);

  const [dryRunBusy, setDryRunBusy] = React.useState(false);
  const [dryRunReceipt, setDryRunReceipt] = React.useState<IncineratorDryRunReceipt | null>(null);
  const [batchSummary, setBatchSummary] = React.useState<IncineratorBatchDryRunSummary | null>(null);
  const [skippedObjects, setSkippedObjects] = React.useState<SkippedIncineratorObject[]>([]);
  const [claimProgress, setClaimProgress] = React.useState<{
    currentBatch: number;
    totalBatches: number;
    reclaimedMist: bigint;
    completed: boolean;
  } | null>(null);
  const openTxProposal = useCitadelStore((s) => s.openTxProposal);

  const runScan = React.useCallback(async (overrideAddr?: string, overrideNet?: 'mainnet' | 'testnet') => {
    const a = (overrideAddr ?? address).trim();
    const n = overrideNet ?? net;
    if (!a) return;
    if (!/^0x[0-9a-fA-F]{4,64}$/.test(a)) {
      setScanError('Enter a valid Sui address starting with 0x.');
      return;
    }
    const seq = ++scanSeqRef.current;
    setScanError(null);
    setScanning(true);
    setScanProgress(null);
    setReport(null);
    setDryRunReceipt(null);
    try {
      const res = await scanWalletRebatesDirect(a, n, {
        maxPages: 40,
        onProgress: (scanned, page) => {
          if (scanSeqRef.current === seq) setScanProgress({ scanned, page });
        },
      });
      if (scanSeqRef.current !== seq) return;
      setReport(res.report);
      setMystenFlaggedIds(new Set());
      // Non-blocking official Mysten 4-list check (74,617 object types, 18,159 packages, 2,443 coins)
      const checkObjs = [
        ...res.report.suspiciousJunk.map((s) => s.typeRepr || s.objectId),
        ...res.report.otherObjects.map((o) => o.typeRepr || o.objectId),
      ].slice(0, 200);
      const checkPkgs = Array.from(
        new Set(
          [...res.report.suspiciousJunk, ...res.report.otherObjects]
            .map((x) => (x.typeRepr || '').split('<')[0]?.split('::')[0] ?? '')
            .filter((p) => /^0x[0-9a-fA-F]{1,64}$/.test(p)),
        ),
      ).slice(0, 100);
      const checkCoins = res.report.zeroBalanceCoins.map((z) => z.coinType).slice(0, 100);
      if (checkObjs.length > 0 || checkCoins.length > 0 || checkPkgs.length > 0) {
        void fetch('/api/edge/v1/blocklist-check', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ objects: checkObjs, packages: checkPkgs, coins: checkCoins }),
        })
          .then((r) => (r.ok ? r.json() : null))
          .then((j: { matched?: { objects?: string[]; packages?: string[]; coins?: string[] } } | null) => {
            if (!j?.matched || scanSeqRef.current !== seq) return;
            const flagged = new Set<string>([
              ...(j.matched.objects ?? []).map((x) => x.toLowerCase()),
              ...(j.matched.packages ?? []).map((x) => x.toLowerCase()),
              ...(j.matched.coins ?? []).map((x) => x.toLowerCase()),
            ]);
            setMystenFlaggedIds(flagged);
          })
          .catch(() => {});
      }
      // Pre-select ONLY safe refund-positive actions
      setSelectedZeroIds(new Set(res.report.zeroBalanceCoins.map((z) => z.objectId)));
      setSelectedMergeTypes(
        new Set(res.report.fragmentedCoins.filter((g) => !g.suspicious).map((g) => g.coinType)),
      );
      setSelectedEmptyKioskIds(new Set());
      setSelectedSpamIds(new Set());
      setDustUsdPrices(new Map());
      if (n === 'mainnet') {
        const mergeTypes = res.report.fragmentedCoins.filter((g) => !g.isSui && !g.suspicious && g.decimalsVerified !== false).map((g) => g.coinType);
        if (mergeTypes.length > 0) {
          void fetchUsdPricesBestEffort(mergeTypes, 'mainnet')
            .then((pxMap) => {
              if (scanSeqRef.current === seq) setDustUsdPrices(pxMap);
            })
            .catch(() => {});
        }
      }
      if (res.live) acousticDirector.playCrystalChime(0.65);
    } catch (err) {
      if (scanSeqRef.current !== seq) return;
      setScanError(err instanceof Error ? err.message : 'Unable to scan wallet right now.');
    } finally {
      if (scanSeqRef.current === seq) setScanning(false);
    }
  }, [address, net]);

  const queueTimerRef = React.useRef<number | null>(null);
  React.useEffect(() => () => {
    if (queueTimerRef.current !== null) window.clearTimeout(queueTimerRef.current);
  }, []);

  const initRef = React.useRef(false);
  const initialUrlNet: 'mainnet' | 'testnet' = React.useMemo(() => {
    if (typeof window === 'undefined') return 'mainnet';
    const raw = new URLSearchParams(window.location.search).get('net');
    return raw === 'testnet' ? 'testnet' : 'mainnet';
  }, []);
  React.useEffect(() => {
    if (initRef.current) return;
    initRef.current = true;
    const params = typeof window !== 'undefined' ? new URLSearchParams(window.location.search) : null;
    const urlAddr = params ? (params.get('addr') ?? params.get('address')) : null;
    const target = (pendingRefundAddress ?? urlAddr ?? connectedAddress ?? '').trim();
    if (pendingRefundAddress) setPendingRefundAddress(null);
    if (initialUrlNet !== net) setNet(initialUrlNet);
    if (target) {
      setAddress(target);
      void runScan(target, initialUrlNet);
    }
  }, [pendingRefundAddress, connectedAddress, setPendingRefundAddress, runScan, initialUrlNet, net]);

  React.useEffect(() => {
    if (!pendingRefundAddress || !initRef.current) return;
    setAddress(pendingRefundAddress);
    setPendingRefundAddress(null);
    void runScan(pendingRefundAddress, net);
  }, [pendingRefundAddress, setPendingRefundAddress, runScan, net]);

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
      return { zeroCoins: [], mergeGroups: [], quarantineObjectIds: [], emptyKiosks: [], waterLegacyPct };
    }
    return {
      zeroCoins: report.zeroBalanceCoins.filter((z) => selectedZeroIds.has(z.objectId)),
      mergeGroups: report.fragmentedCoins.filter((g) => selectedMergeTypes.has(g.coinType)),
      quarantineObjectIds: report.suspiciousJunk.filter((s) => selectedSpamIds.has(s.objectId)).map((s) => s.objectId),
      emptyKiosks: (report.emptyKiosks ?? []).filter((ek) => selectedEmptyKioskIds.has(ek.kioskId)),
      waterLegacyPct,
    };
  }, [report, selectedZeroIds, selectedMergeTypes, selectedEmptyKioskIds, selectedSpamIds, waterLegacyPct]);

  const selectedGrossMist = React.useMemo(() => {
    const zSum = selectedPlan.zeroCoins.reduce((a, z) => a + BigInt(z.estimatedRefundMist), 0n);
    const mSum = selectedPlan.mergeGroups.reduce((a, g) => a + BigInt(g.estimatedRefundMist), 0n);
    const kSum = (selectedPlan.emptyKiosks ?? []).reduce((a, k) => a + (BigInt(k.storageRebateMist) * 9999n) / 10000n, 0n);
    return zSum + mSum + kSum;
  }, [selectedPlan]);

  const selectedActionCount =
    selectedPlan.zeroCoins.length +
    selectedPlan.mergeGroups.reduce((a, g) => a + g.mergeCount, 0) +
    (selectedPlan.emptyKiosks?.length ?? 0) * 2 +
    selectedPlan.quarantineObjectIds.length;

  const estGasSui = selectedActionCount > 0 ? 0.0012 + selectedActionCount * 0.00015 : 0;
  const estGrossSui = mistToSui(selectedGrossMist);
  const estNetSui = estGrossSui - estGasSui;

  const handleDryRun = async () => {
    if (!report) return;
    setDryRunBusy(true);
    setBatchSummary(null);
    setSkippedObjects([]);
    setClaimProgress(null);
    try {
      const chunks = chunkIncineratorPlan(selectedPlan);
      if (chunks.length > 1) {
        const summary = await dryRunIncineratorBatches(selectedPlan, report.address, report.network);
        setBatchSummary(summary);
        setSkippedObjects(summary.skippedObjects ?? []);
        const primary = summary.batches[0];
        if (primary) setDryRunReceipt(primary);
        acousticDirector.playUiClick(summary.allOk ? 'confirm' : 'warn');
        const firstFailed = summary.batches.find((b) => !b.ok);
        pushToast({
          tone: summary.allOk ? (summary.totalNetProfitSui > 0 ? 'success' : 'warning') : 'error',
          title: summary.allOk
            ? `${summary.totalBatches} batches verified: +${summary.totalNetProfitSui.toFixed(6)} SUI`
            : `${summary.batches.filter((b) => b.ok).length}/${summary.totalBatches} batches verified (partial failure)`,
          message: summary.allOk
            ? `Refund ${summary.totalStorageRebateSui.toFixed(6)} SUI · Gas ${summary.totalGasGrossSui.toFixed(6)} SUI`
            : firstFailed?.error ?? primary?.error ?? 'Could not simulate transaction.',
        });
      } else {
        const isolated = await dryRunIncineratorWithIsolation(selectedPlan, report.address, report.network);
        setDryRunReceipt(isolated.receipt);
        setSkippedObjects(isolated.skippedObjects);
        setBatchSummary({
          batches: [isolated.receipt],
          totalBatches: 1,
          totalDeletedEstimate: isolated.receipt.ok ? isolated.receipt.deletedEstimate : 0,
          totalNetProfitSui: isolated.receipt.ok ? isolated.receipt.netProfitSui : 0,
          totalStorageRebateSui: isolated.receipt.ok ? isolated.receipt.storageRebateSui : 0,
          totalGasGrossSui: isolated.receipt.ok ? isolated.receipt.gasFeeGrossSui : 0,
          allOk: isolated.receipt.ok,
        });
        acousticDirector.playUiClick(isolated.receipt.ok ? 'confirm' : 'warn');
        pushToast({
          tone: isolated.receipt.ok ? (isolated.receipt.netProfitSui > 0 ? 'success' : 'warning') : 'error',
          title: isolated.receipt.ok
            ? `Net refund proven: +${isolated.receipt.netProfitSui.toFixed(6)} SUI`
            : 'Simulation failed',
          message: isolated.receipt.ok
            ? isolated.skippedObjects.length > 0
              ? `Skipped ${isolated.skippedObjects.length} frozen/restricted object(s) automatically.`
              : `Refund ${isolated.receipt.storageRebateSui.toFixed(6)} SUI · Gas ${isolated.receipt.gasFeeGrossSui.toFixed(6)} SUI`
            : isolated.receipt.error ?? 'Could not simulate transaction.',
        });
      }
    } finally {
      setDryRunBusy(false);
    }
  };

  const launchClaimQueue = React.useCallback((batchIdx = 0, runningMist = 0n) => {
    if (!report) return;
    const chunks = chunkIncineratorPlan(selectedPlan);
    const total = Math.max(1, chunks.length);
    const chunkPlan = chunks[batchIdx] ?? selectedPlan;
    const cachedBatch = batchSummary?.batches[batchIdx];
    const skipIds = new Set(skippedObjects.map((s) => s.objectId.toLowerCase()));
    const sanitizedPlan = {
      ...chunkPlan,
      zeroCoins: chunkPlan.zeroCoins.filter((z) => !skipIds.has(z.objectId.toLowerCase())),
      mergeGroups: chunkPlan.mergeGroups
        .filter((g) => !skipIds.has(g.primaryKeep.objectId.toLowerCase()))
        .map((g) => {
          const remaining = g.extraToMerge.filter((m) => !skipIds.has(m.objectId.toLowerCase()));
          return { ...g, extraToMerge: remaining, mergeCount: remaining.length };
        })
        .filter((g) => g.extraToMerge.length > 0),
      quarantineObjectIds: chunkPlan.quarantineObjectIds.filter((id) => !skipIds.has(id.toLowerCase())),
      emptyKiosks: (chunkPlan.emptyKiosks ?? []).filter(
        (ek) => !skipIds.has(ek.kioskId.toLowerCase()) && !skipIds.has(ek.kioskCapId.toLowerCase()),
      ),
    };

    setClaimProgress({ currentBatch: batchIdx + 1, totalBatches: total, reclaimedMist: runningMist, completed: false });
    openTxProposal({
      id: `incin_${Date.now()}_b${batchIdx + 1}`,
      title: total > 1
        ? `Claim SUI Storage Rent — Batch ${batchIdx + 1} of ${total}`
        : `Claim SUI Storage Rebate (${selectedActionCount} objects)`,
      subtitle: `Clears empty coins & merges fragments (${waterLegacyPct}% water opt-in)`,
      kind: 'incinerator_batch',
      network: report.network,
      metadataSummary: {
        Batch: `${batchIdx + 1} / ${total}`,
        'Est Rebate': `+${(cachedBatch?.storageRebateSui ?? estGrossSui / total).toFixed(5)} SUI`,
        Skipped: skippedObjects.length > 0 ? `${skippedObjects.length} frozen` : 'None',
      },
      buildTx: async (senderAddress) => {
        if (cachedBatch?.tx && normalizeSuiAddress(senderAddress) === normalizeSuiAddress(report.address)) {
          return cachedBatch.tx;
        }
        const rebuilt = await dryRunIncineratorWithIsolation(sanitizedPlan, senderAddress, report.network);
        if (!rebuilt.receipt.ok || !rebuilt.receipt.tx) {
          throw new Error(rebuilt.receipt.error ?? 'Incinerator PTB failed simulation');
        }
        return rebuilt.receipt.tx;
      },
      onConfirmed: ({ balanceChanges }) => {
        const ownerNorm = normalizeSuiAddress(report.address);
        const suiDelta = balanceChanges
          .filter((b) => {
            const amtClean = (b.amount ?? '').trim();
            return (
              ownerNorm !== null &&
              normalizeSuiAddress(b.owner) === ownerNorm &&
              isSuiCoinType(b.coinType) &&
              /^-?\d+$/.test(amtClean)
            );
          })
          .reduce((acc, b) => acc + BigInt(b.amount.trim()), 0n);
        const nextTotalMist = runningMist + (suiDelta > 0n ? suiDelta : 0n);
        if (batchIdx + 1 < total) {
          queueTimerRef.current = window.setTimeout(() => launchClaimQueue(batchIdx + 1, nextTotalMist), 350);
        } else {
          setClaimProgress({ currentBatch: total, totalBatches: total, reclaimedMist: nextTotalMist, completed: true });
          void runScan(report.address, report.network);
        }
      },
    });
  }, [report, selectedPlan, batchSummary, skippedObjects, openTxProposal, selectedActionCount, waterLegacyPct, estGrossSui, runScan]);

  const claimLabel = dryRunReceipt?.ok
    ? dryRunReceipt.isProfitable
      ? `Claim +${dryRunReceipt.netProfitSui.toFixed(5)} SUI`
      : `Claim (${dryRunReceipt.netProfitSui.toFixed(5)} SUI)`
    : estNetSui > 0
      ? `Claim +${estNetSui.toFixed(5)} SUI`
      : 'Simulate & Sign Claim';

  return (
    <div className="space-y-5 text-xs">
      {/* Simple Safety Info + Address Lookup */}
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-[12px]" style={{ color: 'var(--text-secondary)' }}>
            0% Glacier fee · Read-only first · Simulate exact refund minus gas before signing.
          </p>
          <button
            type="button"
            onClick={() => setShowHowItWorks((v) => !v)}
            className="inline-flex items-center gap-1 text-[11px] font-medium transition hover:opacity-80"
            style={{ color: 'var(--accent)' }}
          >
            <ShieldCheck className="h-3.5 w-3.5" />
            {showHowItWorks ? 'Hide safety info' : 'Why is this safe?'}
          </button>
        </div>

        {showHowItWorks && (
          <div
            className="grid grid-cols-1 gap-3 rounded-xl px-4 py-3 text-[11px] sm:grid-cols-3"
            style={{ background: 'var(--glass-inset)', border: '1px solid var(--glass-border)', color: 'var(--text-secondary)' }}
          >
            <div>
              <p className="font-medium" style={{ color: 'var(--text-primary)' }}>1. Read-only scan</p>
              <p className="mt-0.5">No wallet connection needed to inspect how much SUI rent is locked.</p>
            </div>
            <div>
              <p className="font-medium" style={{ color: 'var(--text-primary)' }}>2. Full balance kept</p>
              <p className="mt-0.5">Only empty coins are removed. Duplicate coin copies are combined with 100% of your balance preserved.</p>
            </div>
            <div>
              <p className="font-medium" style={{ color: 'var(--text-primary)' }}>3. Simulate before signing</p>
              <p className="mt-0.5">Every claim runs a free network simulation proving exact refund minus gas before your wallet asks to sign.</p>
            </div>
          </div>
        )}

        {connectedAddress && (
          <div className="flex flex-wrap gap-1.5">
            <button
              type="button"
              onClick={() => {
                setAddress(connectedAddress);
                void runScan(connectedAddress, net);
              }}
              className="btn-secondary rounded-full px-3 py-1 text-[11px] font-medium"
            >
              Use Connected Wallet
            </button>
          </div>
        )}

        <form
          onSubmit={(e) => {
            e.preventDefault();
            void runScan();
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
          <input
            value={address}
            onChange={(e) => setAddress(e.target.value)}
            placeholder="Paste 0x... wallet address"
            className="tabular-mono min-w-0 flex-1 rounded-[4px] px-3 py-2 text-xs outline-none"
            style={{ background: 'var(--glass-inset)', border: '1px solid var(--line-strong)', color: 'var(--text-primary)' }}
            aria-label="Sui wallet address to scan for storage rebates"
          />
          <button
            type="submit"
            disabled={scanning}
            className="btn-primary inline-flex h-9 shrink-0 items-center justify-center gap-1.5 rounded-[4px] px-5 text-xs font-medium disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${scanning ? 'animate-spin' : ''}`} />
            {scanning ? 'Scanning…' : 'Check Wallet'}
          </button>
        </form>
        {scanError && (
          <p className="text-[11px]" style={{ color: 'var(--danger)' }}>
            {scanError}
          </p>
        )}
      </div>

      {scanning && !report && (
        <div className="py-10 text-center text-xs" style={{ color: 'var(--text-secondary)' }}>
          {scanProgress
            ? `Streaming wallet page ${scanProgress.page} · ${scanProgress.scanned} objects inspected…`
            : 'Checking wallet objects and locked storage deposits…'}
        </div>
      )}

      {report && (
        <>
          {/* Clean Single-Row Summary */}
          <div
            className="flex flex-wrap items-center justify-between gap-4 border-y py-3.5"
            style={{ borderColor: 'var(--glass-border)' }}
          >
            <div className="flex flex-wrap items-baseline gap-6">
              <div>
                <p className="text-[10px] uppercase tracking-[0.06em]" style={{ color: 'var(--text-muted)' }}>Gross Refund</p>
                <p className="tabular-mono mt-0.5 text-lg font-semibold" style={{ color: 'var(--ok)' }}>
                  +{report.reclaimableRebateSui.toFixed(5)} SUI
                </p>
                <p className="tabular-mono text-[10px]" style={{ color: 'var(--text-muted)' }}>
                  {dryRunReceipt?.ok
                    ? `Verified Net: ${(batchSummary?.totalNetProfitSui ?? dryRunReceipt.netProfitSui) >= 0 ? '+' : ''}${(batchSummary?.totalNetProfitSui ?? dryRunReceipt.netProfitSui).toFixed(5)} SUI`
                    : `Est. Net: ${estNetSui >= 0 ? '+' : ''}${estNetSui.toFixed(5)} SUI`}
                </p>
              </div>
              <div>
                <p className="text-[10px] uppercase tracking-[0.06em]" style={{ color: 'var(--text-muted)' }}>Ready to Clean</p>
                <p className="tabular-mono mt-0.5 text-sm font-medium" style={{ color: 'var(--text-primary)' }}>
                  {report.zeroBalanceCoins.length} empty · {report.fragmentedCoins.reduce((a, g) => a + g.mergeCount, 0)} extra copies
                </p>
              </div>
              <div>
                <p className="text-[10px] uppercase tracking-[0.06em]" style={{ color: 'var(--text-muted)' }}>Protected</p>
                <p className="tabular-mono mt-0.5 text-sm font-medium" style={{ color: 'var(--text-primary)' }}>
                  {report.protectedObjects.length} locked
                  {mystenFlaggedIds.size > 0 && (
                    <span className="ml-2 rounded px-1.5 py-0.5 text-[10px] font-semibold" style={{ background: 'var(--danger-bg)', color: 'var(--danger)' }}>
                      {mystenFlaggedIds.size} Mysten Blocked
                    </span>
                  )}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <TruthBadge origin={report.live ? (report.network === 'mainnet' ? 'LIVE_MAINNET' : 'LIVE_TESTNET') : 'LOCAL_SANDBOX'} />
              <button
                type="button"
                onClick={() =>
                  setCardModalInput({
                    kind: 'wallet',
                    network: report.network,
                    target: report.address,
                    label: `${report.address.slice(0, 6)}…${report.address.slice(-4)}`,
                    reclaimableSui: report.reclaimableRebateSui,
                    spamDodged: report.suspiciousJunk.length + mystenFlaggedIds.size,
                    objectsCount: report.totalObjectsSampled,
                  })
                }
                className="btn-primary rounded-full px-3 py-1 text-[11px] font-medium"
              >
                Share Card (X / IG)
              </button>
              <button
                type="button"
                onClick={() =>
                  void downloadShareCardPng({
                    eyebrow: 'Sui Rent Reclaimer',
                    headline: `${report.reclaimableRebateSui.toFixed(5)} SUI Reclaimable`,
                    gradeOrBadge: report.reclaimableRebateSui > 0 ? 'REFUND' : 'CLEAN',
                    accentTone: report.reclaimableRebateSui > 0 ? 'lime' : 'teal',
                    targetSnippet: report.address,
                    provenanceLabel: report.network === 'mainnet' ? 'LIVE MAINNET' : 'LIVE TESTNET',
                    metrics: [
                      { label: 'Objects', value: String(report.totalObjectsSampled) },
                      { label: 'Empty', value: String(report.zeroBalanceCoins.length) },
                      { label: 'Copies', value: String(report.fragmentedCoins.reduce((a, g) => a + g.mergeCount, 0)) },
                      { label: 'Locked', value: String(report.protectedObjects.length) },
                    ],
                    bullets: [
                      report.summary,
                      'Official Sui 99.99% storage refund rule',
                      'Zero custody · 0% fee · Simulate before signing',
                    ],
                    footerNote: 'Glacier · Sui Security & Market Intelligence',
                  }, `sui-rent-${report.address.slice(0, 10)}.png`)
                }
                className="btn-secondary rounded-full px-3 py-1 text-[11px] font-medium"
              >
                Share PNG
              </button>
            </div>
          </div>

          {/* Honest Sui Address Balance note whenever any SUI sits outside Coin objects */}
          {/^\d+$/.test(report.suiAddressBalanceMist ?? '') &&
            BigInt(report.suiAddressBalanceMist!) > 0n && (
              <div
                className="rounded-xl px-4 py-3 text-[12px]"
                style={{
                  background: 'var(--glass-inset)',
                  border: '1px solid var(--accent)',
                  color: 'var(--text-primary)',
                }}
              >
                <p className="font-medium">
                  {report.totalObjectsSampled === 0
                    ? `Funds live in a Sui Address Balance (${mistToSui(report.suiAddressBalanceMist!).toFixed(4)} SUI)`
                    : `Wallet also holds a Sui Address Balance (${mistToSui(report.suiAddressBalanceMist!).toFixed(4)} SUI)`}
                </p>
                <p className="mt-1 text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                  This wallet currently holds <strong>{report.totalObjectsSampled} Coin {report.totalObjectsSampled === 1 ? 'object' : 'objects'}</strong> (coin balance:{' '}
                  {mistToSui(/^\d+$/.test(report.suiCoinBalanceMist ?? '') ? report.suiCoinBalanceMist! : '0').toFixed(4)} SUI).
                  Because Sui Address Balances do not create separate Coin objects, that portion has no empty coins,
                  duplicate splits, or storage rent deposits to reclaim.
                </p>
              </div>
            )}

          {/* 1. Empty Coins (borderless rows) */}
          <section className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <h4 className="inline-flex items-center gap-2 text-[13px] font-medium" style={{ color: 'var(--text-primary)' }}>
                <Trash2 className="h-3.5 w-3.5" style={{ color: 'var(--accent)' }} />
                Empty Coins
                <span className="tabular-mono text-[11px] font-normal" style={{ color: 'var(--text-muted)' }}>
                  ({report.zeroBalanceCoins.length})
                </span>
              </h4>
              <span className="text-[11px]" style={{ color: 'var(--text-muted)' }}>Safe to remove · 99.99% refund</span>
            </div>
            {report.zeroBalanceCoins.length === 0 ? (
              <p className="py-2 text-[12px]" style={{ color: 'var(--text-muted)' }}>No empty coins found in this wallet.</p>
            ) : (
              <div className="divide-y" style={{ borderColor: 'var(--glass-border)' }}>
                {report.zeroBalanceCoins.map((z) => {
                  const checked = selectedZeroIds.has(z.objectId);
                  return (
                    <label key={z.objectId} className="flex cursor-pointer items-center justify-between gap-3 py-2.5">
                      <div className="flex min-w-0 items-center gap-3">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleInSet(setSelectedZeroIds, z.objectId)}
                        />
                        <TokenAvatar symbol={z.symbol} coinType={z.coinType} size={22} />
                        <div className="min-w-0">
                          <p className="text-[12px] font-medium" style={{ color: 'var(--text-primary)' }}>
                            {z.symbol} <span className="font-normal" style={{ color: 'var(--text-muted)' }}>· empty balance</span>
                          </p>
                          <a
                            href={`https://suiscan.xyz/${report.network}/object/${z.objectId}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            onClick={(e) => e.stopPropagation()}
                            className="tabular-mono inline-flex items-center gap-1 text-[10px] hover:underline"
                            style={{ color: 'var(--text-muted)' }}
                          >
                            {z.objectId.slice(0, 12)}…{z.objectId.slice(-6)} <ExternalLink className="h-2.5 w-2.5" />
                          </a>
                        </div>
                      </div>
                      <span className="tabular-mono shrink-0 text-[12px] font-medium" style={{ color: 'var(--ok)' }}>
                        +{z.estimatedRefundSui.toFixed(6)} SUI
                      </span>
                    </label>
                  );
                })}
              </div>
            )}
          </section>

          {/* 2. Duplicate Coin Splits (borderless rows) */}
          <section className="space-y-2 pt-2" style={{ borderTop: '1px solid var(--glass-border)' }}>
            <div className="flex items-center justify-between gap-2">
              <h4 className="inline-flex items-center gap-2 text-[13px] font-medium" style={{ color: 'var(--text-primary)' }}>
                <Layers className="h-3.5 w-3.5" style={{ color: 'var(--accent)' }} />
                Duplicate Coin Splits
                <span className="tabular-mono text-[11px] font-normal" style={{ color: 'var(--text-muted)' }}>
                  ({report.fragmentedCoins.length})
                </span>
              </h4>
              <span className="text-[11px]" style={{ color: 'var(--text-muted)' }}>Merges into 1 coin · keeps 100% balance</span>
            </div>
            {report.fragmentedCoins.length === 0 ? (
              <p className="py-2 text-[12px]" style={{ color: 'var(--text-muted)' }}>Every coin is already stored in a single object.</p>
            ) : (
              <div className="divide-y" style={{ borderColor: 'var(--glass-border)' }}>
                {report.fragmentedCoins.map((g) => {
                  const checked = selectedMergeTypes.has(g.coinType);
                  return (
                    <label key={g.coinType} className="flex cursor-pointer flex-wrap items-center justify-between gap-3 py-2.5">
                      <div className="flex min-w-0 items-center gap-3">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleInSet(setSelectedMergeTypes, g.coinType)}
                        />
                        <TokenAvatar symbol={g.symbol} coinType={g.coinType} size={22} />
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-[12px] font-medium" style={{ color: 'var(--text-primary)' }}>
                              {renderHighlightedHomoglyph(g.symbol)}
                            </span>
                            <span className="tabular-mono text-[11px]" style={{ color: 'var(--text-muted)' }}>
                              {g.totalCoins} → 1 coin
                            </span>
                          </div>
                          <p className="tabular-mono text-[10px]" style={{ color: 'var(--text-muted)' }}>
                            Total kept:{' '}
                            {g.decimalsVerified === false
                              ? `${g.totalBalanceRaw} raw ${g.symbol} (unverified dec.)`
                              : `${g.formattedBalance.toLocaleString(undefined, { maximumFractionDigits: 4 })} ${g.symbol}`}
                          </p>
                          {g.suspicious && (
                            <p className="mt-0.5 text-[10px]" style={{ color: 'var(--danger)' }}>{g.suspiciousReason}</p>
                          )}
                        </div>
                      </div>
                      <span className="tabular-mono shrink-0 text-[12px] font-medium" style={{ color: 'var(--ok)' }}>
                        +{g.estimatedRefundSui.toFixed(6)} SUI
                      </span>
                    </label>
                  );
                })}
              </div>
            )}
          </section>

          {/* 2b. Empty Personal Kiosks (item_count === 0 + KioskOwnerCap) */}
          {(report.emptyKiosks?.length ?? 0) > 0 && (
            <section className="space-y-2 pt-2" style={{ borderTop: '1px solid var(--glass-border)' }}>
              <div className="flex items-center justify-between gap-2">
                <h4 className="inline-flex items-center gap-2 text-[13px] font-medium" style={{ color: 'var(--text-primary)' }}>
                  Empty Personal Kiosks ({report.emptyKiosks.length})
                </h4>
                <span className="text-[11px]" style={{ color: 'var(--text-muted)' }}>0 items · 0x2::kiosk::close_and_withdraw</span>
              </div>
              <div className="divide-y" style={{ borderColor: 'var(--glass-border)' }}>
                {report.emptyKiosks.map((ek) => {
                  const checked = selectedEmptyKioskIds.has(ek.kioskId);
                  return (
                    <label key={ek.kioskId} className="flex cursor-pointer items-center justify-between gap-3 py-2.5">
                      <div className="flex min-w-0 items-center gap-3">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleInSet(setSelectedEmptyKioskIds, ek.kioskId)}
                        />
                        <span className="tabular-mono truncate text-[11px]" style={{ color: 'var(--text-primary)' }}>
                          Kiosk {ek.kioskId.slice(0, 10)}… + OwnerCap {ek.kioskCapId.slice(0, 8)}…
                        </span>
                      </div>
                      <span className="tabular-mono shrink-0 text-[12px] font-medium" style={{ color: 'var(--ok)' }}>
                        +{ek.estimatedRefundSui.toFixed(5)} SUI
                      </span>
                    </label>
                  );
                })}
              </div>
            </section>
          )}

          {/* 3. Protected Objects (compact pill strip) */}
          {report.protectedObjects.length > 0 && (
            <section className="space-y-2 pt-2" style={{ borderTop: '1px solid var(--glass-border)' }}>
              <h4 className="inline-flex items-center gap-2 text-[12px] font-medium" style={{ color: 'var(--text-secondary)' }}>
                <Lock className="h-3.5 w-3.5" style={{ color: 'var(--ok)' }} />
                Protected items (locked — never removed)
              </h4>
              <div className="flex flex-wrap gap-1.5">
                {report.protectedObjects.slice(0, 12).map((p) => (
                  <a
                    key={p.objectId}
                    href={`https://suiscan.xyz/${report.network}/object/${p.objectId}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    title={`${p.reason} · Click to inspect on SuiScan`}
                    className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] transition hover:opacity-85"
                    style={{ background: 'var(--glass-inset)', border: '1px solid var(--glass-border)', color: 'var(--text-primary)' }}
                  >
                    <Lock className="h-2.5 w-2.5" style={{ color: 'var(--ok)' }} />
                    {p.shortType}
                  </a>
                ))}
              </div>
            </section>
          )}

          {/* 4. Unverified / Spam Hide List (COLLAPSED BY DEFAULT — honest 0 SUI refund!) */}
          {report.suspiciousJunk.length > 0 && (
            <section className="pt-2" style={{ borderTop: '1px solid var(--glass-border)' }}>
              <button
                type="button"
                onClick={() => setShowSpam((v) => !v)}
                className="flex w-full items-center justify-between py-1 text-left text-[12px] font-medium transition hover:opacity-85"
                style={{ color: 'var(--text-secondary)' }}
              >
                <span className="inline-flex items-center gap-2">
                  <AlertTriangle className="h-3.5 w-3.5" style={{ color: 'var(--warn)' }} />
                  Burn to 0x0 (Permanent · 0 SUI refund) — flagged spam ({report.suspiciousJunk.length})
                </span>
                {showSpam ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
              </button>
              {showSpam && (
                <div className="mt-2 space-y-1 divide-y" style={{ borderColor: 'var(--glass-border)' }}>
                  <p className="pb-2 text-[11px]" style={{ color: 'var(--text-muted)' }}>
                    Unchecked by default. Verify on SuiScan first — <strong>Burn to 0x0 is permanent and returns 0 SUI</strong>.
                  </p>
                  {report.suspiciousJunk.map((s) => (
                    <label key={s.objectId} className="flex cursor-pointer items-start justify-between gap-3 py-2.5">
                      <div className="flex min-w-0 items-start gap-3">
                        <input
                          type="checkbox"
                          className="mt-0.5"
                          checked={selectedSpamIds.has(s.objectId)}
                          onChange={() => toggleInSet(setSelectedSpamIds, s.objectId)}
                        />
                        <div className="min-w-0">
                          <p className="text-[12px] font-medium" style={{ color: 'var(--text-primary)' }}>
                            {renderHighlightedHomoglyph(s.displayLabel)}
                          </p>
                          <p className="mt-0.5 text-[11px]" style={{ color: 'var(--text-secondary)' }}>{s.reason}</p>
                          <a
                            href={`https://suiscan.xyz/${report.network}/object/${s.objectId}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            onClick={(e) => e.stopPropagation()}
                            className="tabular-mono mt-0.5 inline-flex items-center gap-1 text-[10px] hover:underline"
                            style={{ color: 'var(--accent)' }}
                          >
                            Verify on SuiScan ({s.objectId.slice(0, 10)}…) <ExternalLink className="h-2.5 w-2.5" />
                          </a>
                        </div>
                      </div>
                      <span className="tabular-mono shrink-0 text-[11px]" style={{ color: 'var(--text-muted)' }}>0 SUI</span>
                    </label>
                  ))}
                </div>
              )}
            </section>
          )}

          {/* 5. Other Owned Objects (Collapsed + Opt-In) */}
          {report.otherObjects.length > 0 && (
            <section className="pt-2" style={{ borderTop: '1px solid var(--glass-border)' }}>
              <button
                type="button"
                onClick={() => setShowOther((v) => !v)}
                className="flex w-full items-center justify-between py-1 text-left text-[12px] font-medium transition hover:opacity-85"
                style={{ color: 'var(--text-muted)' }}
              >
                <span className="inline-flex items-center gap-2">
                  <Coins className="h-3.5 w-3.5" /> Other owned objects ({report.otherObjects.length}) — read-only inventory (burn disabled)
                </span>
                {showOther ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
              </button>
              {showOther && (
                <div className="mt-2 divide-y" style={{ borderColor: 'var(--glass-border)' }}>
                  {report.otherObjects.slice(0, 20).map((o) => (
                    <div key={o.objectId} className="flex items-center justify-between gap-3 py-2">
                      <div className="flex min-w-0 items-center gap-3">
                        <span className="truncate text-[12px]" style={{ color: 'var(--text-primary)' }}>{o.shortType}</span>
                        <a
                          href={`https://suiscan.xyz/${report.network}/object/${o.objectId}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="tabular-mono inline-flex items-center gap-1 text-[10px] hover:underline"
                          style={{ color: 'var(--accent)' }}
                        >
                          SuiScan <ExternalLink className="h-2.5 w-2.5" />
                        </a>
                      </div>
                      <span className="tabular-mono shrink-0 text-[10px]" style={{ color: 'var(--text-muted)' }}>Read-only</span>
                    </div>
                  ))}
                </div>
              )}
            </section>
          )}

          {/* Clean Bottom Action Bar */}
          <div
            className="space-y-3 rounded-[4px] p-4"
            style={{ background: 'var(--glass-inset)', border: '1px solid var(--line)' }}
          >
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className="text-[13px] font-medium" style={{ color: 'var(--text-primary)' }}>
                  {selectedActionCount} selected · est. net{' '}
                  <span className="tabular-mono" style={{ color: estNetSui >= 0 ? 'var(--ok)' : 'var(--warn)' }}>
                    {estNetSui >= 0 ? '+' : ''}{estNetSui.toFixed(5)} SUI
                  </span>
                </p>
                <p className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                  Estimated gas ~{estGasSui.toFixed(5)} SUI · 0% Glacier fee
                </p>
              </div>
              <label className="flex items-center gap-2 text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                <Droplets className="h-3.5 w-3.5" style={{ color: 'var(--accent)' }} />
                <span>Water split</span>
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
                  aria-label="Optional clean-water donation percentage of refund"
                  className="w-16"
                />
                <span className="tabular-mono w-6" style={{ color: 'var(--text-primary)' }}>{waterLegacyPct}%</span>
              </label>
            </div>

            <div className="flex flex-col gap-2 sm:flex-row">
              <button
                type="button"
                disabled={dryRunBusy || selectedActionCount === 0}
                onClick={() => void handleDryRun()}
                className="btn-primary inline-flex flex-1 items-center justify-center gap-1.5 rounded-[4px] py-2.5 text-xs font-medium disabled:opacity-45"
              >
                <ShieldCheck className="h-4 w-4" />
                {dryRunBusy ? 'Checking exact refund…' : 'Simulate Refund (Free)'}
              </button>
              <button
                type="button"
                disabled={selectedActionCount === 0}
                onClick={() => launchClaimQueue(0, 0n)}
                className="btn-secondary inline-flex items-center justify-center gap-1.5 rounded-lg px-5 py-2.5 text-xs font-medium disabled:opacity-40"
                title="Open Clear-Sign simulation dialog to claim with wallet"
              >
                <Wallet className="h-4 w-4" />
                {claimLabel}
              </button>
              {report.network === 'mainnet' && (() => {
                const eligibleDust = selectedPlan.mergeGroups
                  .filter((g) => !g.isSui && !g.suspicious && g.decimalsVerified !== false)
                  .map((g) => {
                    const canonKey =
                      normalizeStructTag(g.coinType, { lowercaseIdentifiers: true }) ??
                      g.coinType.trim().toLowerCase();
                    const px = dustUsdPrices.get(canonKey);
                    const usdValue = typeof px === 'number' && Number.isFinite(px) && px > 0 ? g.formattedBalance * px : null;
                    return { group: g, usdValue };
                  })
                  .filter((x): x is { group: (typeof selectedPlan.mergeGroups)[number]; usdValue: number } =>
                    x.usdValue !== null && x.usdValue > 0.01 && x.usdValue <= 5.0,
                  )
                  .sort((a, b) => a.usdValue - b.usdValue);
                const bestDust = eligibleDust[0];
                if (!bestDust) return null;
                const amtStr = bestDust.group.formattedBalance >= 1
                  ? bestDust.group.formattedBalance.toLocaleString(undefined, { maximumFractionDigits: 2 })
                  : bestDust.group.formattedBalance.toPrecision(3);
                return (
                  <button
                    type="button"
                    onClick={() => {
                      openTxProposal({
                        id: `sweep_${Date.now()}`,
                        title: `Sweep ${amtStr} ${bestDust.group.symbol} (~$${bestDust.usdValue.toFixed(2)}) → SUI`,
                        subtitle: `Aftermath Mainnet verified dust swap (<= $5.00 safety cap)`,
                        kind: 'dust_sweep',
                        network: 'mainnet',
                        buildTx: async (senderAddress) => {
                          const out = await buildDustSweepToSuiPtb({
                            walletAddress: senderAddress,
                            coinType: bestDust.group.coinType,
                            totalBalanceRaw: bestDust.group.totalBalanceRaw,
                            slippageDecimal: 0.02,
                          });
                          if (!out.tx) throw new Error(out.error ?? 'Dust sweep quote unavailable');
                          return out.tx;
                        },
                        onConfirmed: () => void runScan(report.address, report.network),
                      });
                    }}
                    className="btn-secondary inline-flex items-center justify-center gap-1.5 rounded-[4px] px-4 py-2.5 text-xs font-medium"
                  >
                    {`Sweep ${amtStr} ${bestDust.group.symbol} (~$${bestDust.usdValue.toFixed(2)}) → SUI`}
                  </button>
                );
              })()}
            </div>

            {claimProgress?.completed && (
              <VerdictSummaryCard
                compact
                tone="verified"
                badge={`Claimed · ${claimProgress.totalBatches} Batch${claimProgress.totalBatches === 1 ? '' : 'es'}`}
                title="Total SUI Storage Rent Reclaimed"
                explanation={`All ${claimProgress.totalBatches} batch(es) confirmed on Sui ${report.network}. Net SUI added to your wallet: +${mistToSui(claimProgress.reclaimedMist).toFixed(6)} SUI. 100% of your token balances remain safely intact.`}
              />
            )}

            {dryRunReceipt && (
              <div className="space-y-2 pt-2">
                <VerdictSummaryCard
                  compact
                  tone={!dryRunReceipt.ok ? 'risk' : dryRunReceipt.isProfitable ? 'verified' : 'caution'}
                  badge={
                    !dryRunReceipt.ok
                      ? 'Simulation Failed'
                      : batchSummary && batchSummary.totalBatches > 1
                        ? `Verified · ${batchSummary.totalBatches} Batches`
                        : 'Verified by Simulation'
                  }
                  title={
                    !dryRunReceipt.ok
                      ? 'Simulation could not complete'
                      : `Net refund: ${(batchSummary?.totalNetProfitSui ?? dryRunReceipt.netProfitSui) >= 0 ? '+' : ''}${(batchSummary?.totalNetProfitSui ?? dryRunReceipt.netProfitSui).toFixed(5)} SUI`
                  }
                  explanation={
                    !dryRunReceipt.ok
                      ? dryRunReceipt.error ?? 'Could not simulate transaction on Sui.'
                      : `Verified by Sui ${report.network} simulation: closing ${selectedPlan.zeroCoins.length} empty coin(s) and combining ${selectedPlan.mergeGroups.reduce((a, g) => a + g.mergeCount, 0)} split balance(s) will add ${(batchSummary?.totalNetProfitSui ?? dryRunReceipt.netProfitSui) >= 0 ? '+' : ''}${(batchSummary?.totalNetProfitSui ?? dryRunReceipt.netProfitSui).toFixed(5)} SUI net to your wallet (after ${(batchSummary?.totalGasGrossSui ?? dryRunReceipt.gasFeeGrossSui).toFixed(5)} SUI network gas). ${report.protectedObjects.length} important items remain safely locked.`
                  }
                  pills={
                    dryRunReceipt.ok
                      ? [
                          { label: 'Gross Refund', value: `+${(batchSummary?.totalStorageRebateSui ?? dryRunReceipt.storageRebateSui).toFixed(5)} SUI`, tone: 'ok' },
                          { label: 'Network Gas', value: `-${(batchSummary?.totalGasGrossSui ?? dryRunReceipt.gasFeeGrossSui).toFixed(5)} SUI`, tone: 'neutral' },
                          { label: 'Glacier Fee', value: '0%', tone: 'ok' },
                        ]
                      : undefined
                  }
                  actions={
                    dryRunReceipt.ok && dryRunReceipt.txBytesB64
                      ? [
                          {
                            label: 'Copy Bytes',
                            variant: 'ghost',
                            icon: <Copy className="h-3 w-3" />,
                            onClick: () => {
                              void navigator.clipboard?.writeText(dryRunReceipt.txBytesB64).catch(() => {});
                              pushToast({ tone: 'info', title: 'Copied unsigned transaction bytes' });
                            },
                          },
                        ]
                      : undefined
                  }
                />
                {skippedObjects.length > 0 && (
                  <div
                    className="rounded-lg px-3 py-2 text-[11px]"
                    style={{ background: 'var(--warn-bg)', border: '1px solid var(--warn)', color: 'var(--text-primary)' }}
                  >
                    Skipped {skippedObjects.length} frozen/restricted coin object(s) (
                    <span className="tabular-mono">
                      {skippedObjects.map((s) => `${s.label} ${s.objectId.slice(0, 8)}…`).join(', ')}
                    </span>
                    ) so the rest of your refund succeeds cleanly.
                  </div>
                )}
              </div>
            )}
          </div>
        </>
      )}
      <ArcticVerdictCardModal
        open={cardModalInput !== null}
        input={cardModalInput}
        onClose={() => setCardModalInput(null)}
      />
    </div>
  );
};
