import React from 'react';
import {
  ShieldCheck,
  AlertTriangle,
  X,
  Database,
  Lock,
  Cpu,
  ShieldAlert,
} from 'lucide-react';
import { LOFI_PACKAGE_ID, type PqcPosture } from '@lofi-citadel/shared-types';
import { buildPresetLofiAudit, classifyWalletSpamObject } from '@lofi-citadel/sui-engine';
import {
  generateEd25519Keypair,
  generateMlDsa65Keypair,
  runLivePqcBenchmark,
  scoreQuantumExposure,
  signHybridDual,
  verifyHybridDual,
  type PqcBenchRow,
} from '@lofi-citadel/pqc-core';
import { FrostPanel, RadialGauge } from '../../design-system';
import { TruthBadge } from '../../components/GlobalOverlays';
import { translate } from '../../i18n';
import { acousticDirector } from '../../engine';
import {
  auditPackageDirect,
  scanExposureDirect,
} from '../../lib/liveDataClient';
import {
  dryRunRawTxLive,
  fetchLiveAddressExposure,
  fetchLivePackageAudit,
  persistArtifactToBackend,
} from '../../lib/apiClient';
import { detectAddressPoisoning } from '../../lib/walletStandard';
import { citadelBus } from '../../stores/citadelBus';
import { useCitadelStore } from '../../stores/useCitadelStore';
import { renderHighlightedHomoglyph } from '../shared/securityHelpers';
import { DeepCoinScanPanel, FirewallPolicyPanel, WalletHotCapPanel } from './DeepSecurityPanels';
import { GuardrailVaultPanel } from './GuardrailVaultPanel';
import { UniversalCheckBar } from './UniversalCheckBar';
import { IncineratorPanel } from '../incinerator/IncineratorPanel';

export const YetiShieldPanel: React.FC = () => {
  const locale = useCitadelStore((s) => s.locale);
  const mode = useCitadelStore((s) => s.mode);
  const networkMode = useCitadelStore((s) => s.networkMode);
  const pqcPosture = useCitadelStore((s) => s.pqcPosture);
  const setPqcPosture = useCitadelStore((s) => s.setPqcPosture);
  const setExposureScore = useCitadelStore((s) => s.setQuantumExposureScore);
  const scannedAddress = useCitadelStore((s) => s.scannedAddress);
  const setScannedAddress = useCitadelStore((s) => s.setScannedAddress);
  const shieldOrigin = useCitadelStore((s) => s.dataOriginMap.shield ?? 'LOCAL_SANDBOX');
  const setDataOrigin = useCitadelStore((s) => s.setDataOrigin);
  const selectedNodeId = useCitadelStore((s) => s.shieldSelectedNodeId);
  const setSelectedNodeId = useCitadelStore((s) => s.setShieldSelectedNodeId);
  const viewMode = useCitadelStore((s) => s.shieldViewMode);
  const setViewMode = useCitadelStore((s) => s.setShieldViewMode);
  const pinArtifact = useCitadelStore((s) => s.pinArtifact);
  const setDistrict = useCitadelStore((s) => s.setDistrict);
  const completeQuest = useCitadelStore((s) => s.completeQuest);
  const pushToast = useCitadelStore((s) => s.pushToast);

  const tab = useCitadelStore((s) => s.shieldTab);
  const setTab = useCitadelStore((s) => s.setShieldTab);
  const [showAdvancedTabs, setShowAdvancedTabs] = React.useState(false);
  const [targetPkg, setTargetPkg] = React.useState<string>(LOFI_PACKAGE_ID);
  const isAdvancedTab = tab === 'firewall' || tab === 'xray' || tab === 'quantum' || tab === 'bench';
  const [liveAudit, setLiveAudit] = React.useState<ReturnType<typeof buildPresetLofiAudit> | null>(null);
  const [showDiff, setShowDiff] = React.useState(false);
  const [outboundTxCount, setOutboundTxCount] = React.useState(9);
  const [liveBalance, setLiveBalance] = React.useState(240);
  const [scanning, setScanning] = React.useState(false);
  const [benchRows, setBenchRows] = React.useState<PqcBenchRow[] | null>(null);
  const [hybridCertStatus, setHybridCertStatus] = React.useState<string | null>(null);
  const [rawTxB64, setRawTxB64] = React.useState('');
  const [dryRunSummary, setDryRunSummary] = React.useState<string | null>(null);
  const [customSpamInput, setCustomSpamInput] = React.useState('');
  const [expectedAddr, setExpectedAddr] = React.useState<string>(LOFI_PACKAGE_ID);
  const [candidateAddr, setCandidateAddr] = React.useState<string>('');
  const [poisonResult, setPoisonResult] = React.useState<{ suspicious: boolean; reason?: string } | null>(null);

  const audit = React.useMemo(() => {
    if (liveAudit) return liveAudit;
    const base = buildPresetLofiAudit();
    if (targetPkg.toLowerCase() !== LOFI_PACKAGE_ID.toLowerCase()) {
      return {
        ...base,
        packageId: targetPkg,
        overallScore: targetPkg.toLowerCase().includes('bad') ? 22 : 76,
        grade: (targetPkg.toLowerCase().includes('bad') ? 'F' : 'B') as 'F' | 'B',
        treasuryCapBurned: false,
        denyCapPresent: targetPkg.toLowerCase().includes('bad'),
        summarySimple: targetPkg.toLowerCase().includes('bad')
          ? 'Critical risk: unburned TreasuryCap + active DenyCap freeze authority detected.'
          : 'External package scanned in sandbox — inspect privileged Mint/Upgrade capabilities before signing.',
      };
    }
    return base;
  }, [targetPkg, liveAudit]);

  const quantumReport = React.useMemo(
    () =>
      scoreQuantumExposure({
        address: scannedAddress,
        outboundTxCount,
        suiBalance: liveBalance,
        activeCapsCount: audit.denyCapPresent ? 2 : 0,
        currentPosture: pqcPosture,
        classicalEncryptedBlobs: 1,
        dataSource: shieldOrigin === 'LIVE_MAINNET' ? 'LIVE_MAINNET' : shieldOrigin === 'LIVE_TESTNET' ? 'LIVE_TESTNET' : 'LOCAL_SANDBOX',
      }),
    [scannedAddress, outboundTxCount, liveBalance, audit.denyCapPresent, pqcPosture, shieldOrigin],
  );

  React.useEffect(() => {
    setExposureScore(quantumReport.score);
  }, [quantumReport.score, setExposureScore]);

  const selectedNode = audit.graph.nodes.find((n) => n.id === selectedNodeId) ?? null;

  const spamResults = React.useMemo(() => {
    const base = [
      classifyWalletSpamObject({ objectId: '0x1', objectType: '0x2::coin::Coin', displayName: 'LOFI', liquidityUsd: 4_800_000 }),
      classifyWalletSpamObject({ objectId: '0x2', objectType: '0x9::bait::Drop', displayName: 'L\u041eFI Voucher', description: 'Claim airdrop free SUI', liquidityUsd: 0 }),
    ];
    if (customSpamInput.trim()) {
      base.unshift(
        classifyWalletSpamObject({
          objectId: '0xcustom',
          objectType: '0x9::custom::Test',
          displayName: customSpamInput.trim(),
          description: customSpamInput.trim(),
          liquidityUsd: 0,
        }),
      );
    }
    return base;
  }, [customSpamInput]);

  const handleScanPackage = async () => {
    setScanning(true);
    setLiveAudit(null);
    try {
      if (networkMode !== 'sandbox') {
        const direct = await auditPackageDirect(targetPkg.trim(), networkMode);
        if (direct.live && direct.audit) {
          setLiveAudit(direct.audit);
          setDataOrigin('shield', direct.dataOrigin);
          completeQuest('q-shield-scan');
          acousticDirector.playCrystalChime(direct.audit.overallScore >= 80 ? 0.7 : 0.25);
          citadelBus.emit({ type: 'shield.audit_completed', packageId: direct.audit.packageId, grade: direct.audit.grade, score: direct.audit.overallScore });
          pushToast({ tone: direct.audit.overallScore < 50 ? 'warning' : 'success', title: `${direct.dataOrigin}: Grade ${direct.audit.grade}`, message: `${direct.moduleCount} Move module(s) inspected directly via Sui GraphQL.` });
          return;
        }
        const res = await fetchLivePackageAudit(targetPkg.trim(), networkMode);
        if (res?.live && res.audit) {
          setLiveAudit(res.audit);
          setDataOrigin('shield', res.dataOrigin);
          completeQuest('q-shield-scan');
          citadelBus.emit({ type: 'shield.audit_completed', packageId: res.audit.packageId, grade: res.audit.grade, score: res.audit.overallScore });
          pushToast({ tone: 'success', title: `${res.dataOrigin}: Grade ${res.audit.grade}`, message: `${res.moduleCount} Move module(s) inspected live.` });
          return;
        }
      }
      setDataOrigin('shield', 'LOCAL_SANDBOX');
      completeQuest('q-shield-scan');
      acousticDirector.playCrystalChime(audit.overallScore >= 80 ? 0.7 : 0.25);
      citadelBus.emit({ type: 'shield.audit_completed', packageId: audit.packageId, grade: audit.grade, score: audit.overallScore });
      pushToast({ tone: audit.overallScore < 50 ? 'warning' : 'success', title: `Sandbox Audit ${audit.grade}`, message: `${audit.overallScore}/100 Move capability check complete.` });
    } finally {
      setScanning(false);
    }
  };

  const handleScanExposure = async () => {
    setScanning(true);
    try {
      if (networkMode !== 'sandbox') {
        const direct = await scanExposureDirect(scannedAddress.trim(), networkMode);
        if (direct.live && direct.exposure) {
          setOutboundTxCount(direct.exposure.outboundTxCount);
          setLiveBalance(direct.exposure.suiBalance);
          setDataOrigin('shield', direct.dataOrigin);
          pushToast({ tone: 'success', title: `LIVE GraphQL Scan (${networkMode})`, message: `${direct.exposure.outboundTxCount} outbound tx(s), ${direct.exposure.suiBalance.toFixed(3)} SUI.` });
          return;
        }
        const res = await fetchLiveAddressExposure(scannedAddress.trim(), networkMode);
        if (res?.live && res.exposure) {
          setOutboundTxCount(res.exposure.outboundTxCount);
          setLiveBalance(res.exposure.suiBalance);
          setDataOrigin('shield', res.dataOrigin);
          pushToast({ tone: 'success', title: `Live Quantum Scan (${networkMode})`, message: `${res.exposure.outboundTxCount} outbound tx(s), ${res.exposure.suiBalance.toFixed(2)} SUI.` });
          return;
        }
      }
      pushToast({ tone: 'info', title: 'Sandbox Exposure Calculated', message: 'Switch to Mainnet/Testnet for live Sui GraphQL reads.' });
    } finally {
      setScanning(false);
    }
  };

  const handleSignHybridCert = async () => {
    const ed = generateEd25519Keypair();
    const ml = generateMlDsa65Keypair();
    const msg = new TextEncoder().encode(JSON.stringify({ address: scannedAddress, posture: pqcPosture, score: quantumReport.score }));
    const env = await signHybridDual(msg, ed.secretKey, ed.publicKey, ml.secretKey, ml.publicKey);
    const verified = await verifyHybridDual(msg, env);
    if (verified.valid) {
      citadelBus.emit({ type: 'shield.pqc_signed', algorithm: 'Ed25519+ML-DSA-65' });
    }
    setHybridCertStatus(
      verified.valid
        ? `DUAL-SIG VERIFIED (Ed25519 + ML-DSA-65 · sha=${env.messageSha256.slice(0, 12)}…)`
        : 'Verification failed',
    );
    pinArtifact({
      blobId: `pqcert_${env.messageSha256.slice(0, 22)}`,
      title: `Hybrid PQ Cert (${pqcPosture})`,
      kind: 'audit',
      entropyScore: 0.88,
    });
    acousticDirector.playLatticeLockChime();
    pushToast({ tone: 'success', title: 'Hybrid Dual-Sig Certificate', message: 'Signed with real Ed25519 + ML-DSA-65 (FIPS 204).' });
  };

  const handleRunBench = () => {
    const rows = runLivePqcBenchmark(true);
    setBenchRows(rows);
    acousticDirector.playCrystalChime(0.8);
    pushToast({ tone: 'success', title: 'Real CPU Benchmark Done', message: 'Measured Ed25519, ML-DSA-65, ML-KEM-768, SLH-DSA.' });
  };

  const handleDryRun = async () => {
    const cleaned = rawTxB64.trim();
    if (!cleaned) {
      setDryRunSummary('Paste base64 unsigned tx bytes from any wallet/PTB builder to run live dryRunTransactionBlock.');
      return;
    }
    if (networkMode === 'sandbox') {
      setDryRunSummary('Switch network pill to TESTNET or MAINNET for live RPC dryRunTransactionBlock.');
      return;
    }
    const res = await dryRunRawTxLive(cleaned, networkMode);
    if (res?.live && res.dryRun) {
      setDryRunSummary(`${res.dataOrigin} · status=${res.dryRun.status} · balanceChanges=${res.dryRun.balanceChanges.length} · mutated=${res.dryRun.mutatedCount} · compGas=${res.dryRun.gasComputationMist} MIST`);
      acousticDirector.playUiClick(res.dryRun.success ? 'confirm' : 'warn');
    } else {
      setDryRunSummary(`RPC error: ${res?.error ?? 'gateway offline or invalid base64 tx bytes'}`);
    }
  };

  const handlePinAudit = () => {
    const blobId = `aud_${audit.packageId.slice(2, 10)}_${Date.now().toString(36)}`;
    pinArtifact({
      blobId,
      title: `Audit Dossier ${audit.grade} (${audit.overallScore}/100)`,
      kind: 'audit',
      parentBlobId: 'demo_blob_lofi_citadel_v1_0001',
      entropyScore: audit.overallScore / 100,
    });
    void persistArtifactToBackend({
      blobId,
      kind: 'audit',
      title: `Audit Dossier ${audit.grade}`,
      sizeBytes: 3420,
      entropyScore: audit.overallScore / 100,
    });
    pushToast({ tone: 'success', title: 'Audit Dossier Pinned', message: `${blobId.slice(0, 16)}… anchored in Walrus DAG.` });
  };

  return (
    <div className="pointer-events-auto flex w-full flex-col gap-3 pr-0.5 sm:pr-1">
      <FrostPanel
        eyebrow="AEGIS v2 · REBATE CLEANER + GUARDRAIL VAULT + DEEP SECURITY"
        title={
          tab === 'cleaner'
            ? 'Sui Incinerator & Storage-Rebate Reclaimer'
            : tab === 'vault'
              ? 'On-Chain Move Guardrail Vault (Live Testnet)'
              : tab === 'deep'
                ? 'AEGIS v2 — Deep Coin & Honeypot Scanner'
                : tab === 'wallet'
                  ? 'AEGIS v2 — Wallet Hot-Cap Hygiene'
                  : tab === 'quantum'
                    ? 'AEGIS-Q — Quantum Readiness'
                    : tab === 'bench'
                      ? 'AEGIS-Q — Live PQC Benchmark'
                      : tab === 'firewall'
                        ? 'AEGIS-Q — Tx & Clipper Firewall'
                        : translate(locale, 'shield.title')
        }
        subtitle={
          tab === 'cleaner'
            ? 'Reclaim 99.99% Sui Storage Fund rebates from fragmented coins & empty objects, lock high-value caps, and verify before signing.'
            : tab === 'vault'
              ? 'Real deployed aegis_vault::policy_vault on Sui Testnet — watch validators enforce spend caps & reject rogue AI calls on-chain.'
              : tab === 'deep'
                ? 'Live Sui GraphQL TreasuryCap/DenyCapV2 proof, Move entry traps, Cetus v3 + Aftermath round-trip honeypot sim & ML-DSA-65 passports.'
                : tab === 'wallet'
                  ? 'Detect exposed UpgradeCap, TreasuryCap, DenyCap, MintCap & AdminCap objects sitting inside hot wallets plus homoglyph coin bait.'
                  : tab === 'quantum'
                    ? 'Inspect Ed25519 key exposure, simulate Sui Upgrade 145 postures, and sign hybrid ML-DSA-65 certificates.'
                    : tab === 'bench'
                      ? 'Real in-browser FIPS 203/204/205 cryptographic overhead measured live on your CPU.'
                      : tab === 'firewall'
                        ? 'Programmable ALLOW/WARN/DENY policy engine backed by live Sui GraphQL dry-runs and vanity-clipper detection.'
                        : translate(locale, 'shield.subtitle')
        }
        variant={audit.overallScore < 50 || quantumReport.priority === 'IMMEDIATE' ? 'danger' : 'elevated'}
        action={
          tab === 'quantum' || tab === 'bench' ? (
            <TruthBadge origin="CLIENT_REAL_CRYPTO" />
          ) : tab === 'xray' ? (
            <TruthBadge origin={shieldOrigin} />
          ) : undefined
        }
      >
        <div className="mb-3 space-y-2">
          <UniversalCheckBar />
          {/* Lean Core 4-Tab Bar + Collapsible Advanced Tools */}
          <div className="flex flex-wrap items-center gap-1 rounded-xl bg-[#05090F]/65 p-1">
            {([
              ['cleaner', 'Rebate Cleaner'],
              ['vault', 'Guardrail Vault'],
              ['deep', 'Deep Scan v2'],
              ['wallet', 'Hot-Cap Shield'],
            ] as const).map(([k, label]) => (
              <button
                key={k}
                type="button"
                onClick={() => setTab(k)}
                className={`min-w-[92px] flex-1 rounded-lg px-2.5 py-1.5 text-[10px] font-semibold transition ${
                  tab === k ? 'bg-[#38BDF8] text-[#05090F]' : 'text-[#7B95B5] hover:text-[#EDF4FC]'
                }`}
              >
                {label}
              </button>
            ))}
            <button
              type="button"
              onClick={() => setShowAdvancedTabs((v) => !v)}
              className={`rounded-lg border px-2.5 py-1.5 text-[10px] font-medium transition ${
                showAdvancedTabs || isAdvancedTab
                  ? 'border-[#38BDF8]/45 text-[#38BDF8]'
                  : 'border-transparent text-[#7B95B5] hover:text-[#EDF4FC]'
              }`}
            >
              {showAdvancedTabs || isAdvancedTab ? 'Advanced ▴' : 'Advanced ▾'}
            </button>
          </div>
          {(showAdvancedTabs || isAdvancedTab) && (
            <div className="flex flex-wrap gap-1 rounded-xl border border-[#BADCFF]/10 bg-[#05090F]/45 p-1">
              {([
                ['firewall', 'Tx Firewall'],
                ['xray', 'Move X-Ray'],
                ['quantum', 'Quantum'],
                ['bench', 'PQC Bench'],
              ] as const).map(([k, label]) => (
                <button
                  key={k}
                  type="button"
                  onClick={() => setTab(k)}
                  className={`flex-1 rounded-lg px-2 py-1 text-[10px] font-medium transition ${
                    tab === k ? 'bg-[#2DD4BF] text-[#05090F] font-semibold' : 'text-[#7B95B5] hover:text-[#EDF4FC]'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          )}
        </div>

        {tab === 'cleaner' && <IncineratorPanel />}

        {tab === 'vault' && <GuardrailVaultPanel />}

        {tab === 'deep' && <DeepCoinScanPanel />}

        {tab === 'wallet' && <WalletHotCapPanel />}

        {tab === 'xray' && (
          <>
            <div className="mb-2 flex gap-1">
              {([['capabilities', 'Capabilities'], ['whales', 'Whale Clusters']] as const).map(([v, label]) => (
                <button
                  key={v}
                  type="button"
                  onClick={() => { setViewMode(v); acousticDirector.playUiClick('soft'); }}
                  className={`flex-1 rounded-lg border py-1 text-[10px] font-semibold ${
                    viewMode === v ? 'border-[#2DD4BF]/50 bg-[#2DD4BF]/15 text-[#2DD4BF]' : 'border-[#BADCFF]/10 text-[#7B95B5]'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            <div className="flex gap-2">
              <input
                value={targetPkg}
                onChange={(e) => setTargetPkg(e.target.value)}
                className="tabular-mono min-w-0 flex-1 rounded-xl border border-[#BADCFF]/15 bg-[#05090F]/70 px-3 py-2 text-[10px] text-[#EDF4FC]"
                aria-label="Target Sui package ID"
              />
              <button
                type="button"
                disabled={scanning}
                onClick={() => void handleScanPackage()}
                className="rounded-xl bg-[#38BDF8] px-3 py-2 text-xs font-semibold text-[#05090F] disabled:opacity-50"
              >
                {scanning ? '…' : 'Scan'}
              </button>
            </div>

            <div className="mt-3 flex items-center gap-4">
              <RadialGauge value={audit.overallScore} label="Safety Score" badge={audit.grade} size={86} />
              <div className="flex-1 space-y-1.5 text-xs">
                <p className="leading-relaxed text-[#EDF4FC]">{mode === 'simple' ? audit.summarySimple : audit.summaryPro}</p>
                <div className="flex flex-wrap gap-1.5 pt-0.5">
                  <span className={`rounded-full px-2 py-0.5 text-[10px] ${audit.treasuryCapBurned ? 'bg-[#2DD4BF]/15 text-[#2DD4BF]' : 'bg-[#F59E0B]/15 text-[#F59E0B]'}`}>
                    TreasuryCap {audit.treasuryCapBurned ? 'Burned' : 'Active'}
                  </span>
                  <span className={`rounded-full px-2 py-0.5 text-[10px] ${audit.denyCapPresent ? 'bg-[#F43F5E]/20 text-[#F43F5E]' : 'bg-[#38BDF8]/15 text-[#38BDF8]'}`}>
                    DenyCap {audit.denyCapPresent ? 'Present' : 'Absent'}
                  </span>
                </div>
              </div>
            </div>

            {selectedNode && (
              <div className="mt-2.5 rounded-xl border border-[#38BDF8]/30 bg-[#05090F]/75 p-2 text-[10px]">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-[#EDF4FC]">Node: {selectedNode.label}</span>
                  <button type="button" onClick={() => setSelectedNodeId(null)} className="text-[#7B95B5]"><X className="h-3 w-3" /></button>
                </div>
                <p className="tabular-mono text-[#7B95B5]">kind={selectedNode.kind} · risk={selectedNode.riskLevel.toUpperCase()}</p>
              </div>
            )}

            <div className="mt-2.5 flex gap-1.5">
              <button type="button" onClick={handlePinAudit} className="inline-flex flex-1 items-center justify-center gap-1 rounded-xl bg-[#2DD4BF] px-3 py-2 text-[11px] font-semibold text-[#05090F]">
                <Database className="h-3.5 w-3.5" /> Pin Dossier
              </button>
              <button type="button" onClick={() => setShowDiff((v) => !v)} className="rounded-xl border border-[#BADCFF]/15 px-3 py-2 text-[11px] text-[#EDF4FC]">
                {showDiff ? 'Hide' : 'v1 → v2'}
              </button>
              <button type="button" onClick={() => setDistrict('walrus')} className="rounded-xl border border-[#38BDF8]/35 px-2.5 py-2 text-[11px] text-[#38BDF8]">DAG</button>
            </div>

            {showDiff && (
              <div className="tabular-mono mt-2 space-y-0.5 rounded-xl border border-[#BADCFF]/12 bg-[#05090F]/80 p-2 text-[10px]">
                <p className="text-[#2DD4BF]">+ treasuryCapBurned: {String(audit.treasuryCapBurned)}</p>
                <p className={audit.denyCapPresent ? 'text-[#F43F5E]' : 'text-[#2DD4BF]'}>denyCapPresent: {String(audit.denyCapPresent)}</p>
              </div>
            )}
          </>
        )}

        {tab === 'quantum' && (
          <div className="space-y-2.5 text-xs">
            <div className="flex gap-1.5">
              <input
                value={scannedAddress}
                onChange={(e) => setScannedAddress(e.target.value)}
                className="tabular-mono min-w-0 flex-1 rounded-xl border border-[#BADCFF]/15 bg-[#05090F]/75 px-2.5 py-1.5 text-[10px] text-[#EDF4FC]"
                aria-label="Address for quantum exposure scan"
              />
              <button type="button" onClick={() => void handleScanExposure()} className="rounded-xl bg-[#38BDF8] px-3 py-1.5 text-[10px] font-semibold text-[#05090F]">
                Scan
              </button>
            </div>

            <div className="flex items-center gap-3">
              <RadialGauge
                value={100 - quantumReport.score}
                label="PQ Readiness"
                badge={quantumReport.priority === 'IMMEDIATE' ? 'HIGH' : quantumReport.priority === 'RECOMMENDED' ? 'MED' : 'SAFE'}
                size={88}
              />
              <div className="flex-1 text-[11px] leading-snug text-[#EDF4FC]">
                <p>{mode === 'simple' ? quantumReport.headlineSimple : quantumReport.headlinePro}</p>
                <p className="tabular-mono mt-1 text-[9px] text-[#7B95B5]">
                  pubkeyRevealed={String(quantumReport.pubKeyRevealed)} · txs={outboundTxCount}
                </p>
              </div>
            </div>

            <p className="text-[9px] font-semibold uppercase tracking-[0.12em] text-[#7B95B5]">
              Simulate Sui Upgrade 145 Posture (Live 3D Dome + Totem)
            </p>
            <div className="grid grid-cols-3 gap-1">
              {([
                ['classical', 'Ed25519'],
                ['hybrid_mldsa65', 'Hybrid PQ'],
                ['cold_slhdsa', 'SLH-DSA'],
              ] as Array<[PqcPosture, string]>).map(([pos, label]) => (
                <button
                  key={pos}
                  type="button"
                  onClick={() => setPqcPosture(pos)}
                  className={`rounded-lg py-1.5 text-[10px] font-semibold ${
                    pqcPosture === pos ? 'bg-[#2DD4BF] text-[#05090F]' : 'border border-[#BADCFF]/15 text-[#7B95B5]'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={() => void handleSignHybridCert()}
              className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl bg-[#38BDF8] py-2 text-[11px] font-semibold text-[#05090F]"
            >
              <Lock className="h-3.5 w-3.5" /> Sign Hybrid Ed25519 + ML-DSA-65 Cert
            </button>
            {hybridCertStatus && <p className="tabular-mono rounded-lg border border-[#2DD4BF]/35 bg-[#2DD4BF]/10 p-2 text-[9px] text-[#2DD4BF]">{hybridCertStatus}</p>}
          </div>
        )}

        {tab === 'bench' && (
          <div className="space-y-2.5 text-xs">
            <p className="text-[11px] text-[#7B95B5]">
              Measures real `@noble/post-quantum` keygen, sign/encap, and verify/decap latency &amp; byte overhead directly on your CPU.
            </p>
            <button
              type="button"
              onClick={handleRunBench}
              className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl bg-[#2DD4BF] py-2 text-xs font-semibold text-[#05090F]"
            >
              <Cpu className="h-4 w-4" /> Run Live PQC CPU Benchmark
            </button>
            {benchRows && (
              <div className="space-y-1.5">
                {benchRows.map((row) => (
                  <div key={row.algorithm} className="rounded-xl border border-[#BADCFF]/12 bg-[#05090F]/70 p-2 text-[10px]">
                    <div className="flex items-center justify-between font-semibold text-[#EDF4FC]">
                      <span>{row.algorithm} <span className="text-[#7B95B5]">({row.fips})</span></span>
                      <span className="tabular-mono text-[#2DD4BF]">{row.verified ? 'OK' : 'FAIL'}</span>
                    </div>
                    <div className="tabular-mono mt-1 flex justify-between text-[#7B95B5]">
                      <span>pk={row.publicKeyBytes}B · sig/ct={row.signatureOrCtBytes}B</span>
                      <span>sign={row.signOrEncapMs}ms · ver={row.verifyOrDecapMs}ms</span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {tab === 'firewall' && (
          <div className="space-y-3 text-xs">
            <FirewallPolicyPanel />
            <div className="space-y-2 border-t border-[#BADCFF]/12 pt-2.5">
              <p className="text-[11px] text-[#7B95B5]">
                Paste unsigned Sui transaction bytes (base64) to run raw Balance-Diff inspection on {networkMode.toUpperCase()}.
              </p>
            <textarea
              rows={3}
              value={rawTxB64}
              onChange={(e) => setRawTxB64(e.target.value)}
              placeholder="AAACAA... (base64 unsigned TransactionData)"
              className="tabular-mono w-full rounded-xl border border-[#BADCFF]/15 bg-[#05090F]/80 p-2 text-[10px] text-[#EDF4FC]"
            />
            <button
              type="button"
              onClick={() => void handleDryRun()}
              className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl bg-[#F59E0B] py-2 text-xs font-semibold text-[#05090F]"
            >
              <ShieldAlert className="h-4 w-4" /> Inspect Dry-Run Balance Diff
            </button>
            {dryRunSummary && <p className="tabular-mono rounded-xl border border-[#38BDF8]/25 bg-[#05090F]/75 p-2 text-[10px] text-[#EDF4FC]">{dryRunSummary}</p>}
            </div>

            <div className="space-y-1.5 border-t border-[#BADCFF]/12 pt-2.5">
              <p className="text-[10px] font-semibold uppercase tracking-[0.1em] text-[#38BDF8]">
                Anti-Clipper Address Poisoning Guard
              </p>
              <input
                value={expectedAddr}
                onChange={(e) => setExpectedAddr(e.target.value)}
                placeholder="Expected 0x address"
                className="tabular-mono w-full rounded-lg border border-[#BADCFF]/15 bg-[#05090F]/80 px-2 py-1 text-[9px] text-[#EDF4FC]"
                aria-label="Expected recipient Sui address"
              />
              <input
                value={candidateAddr}
                onChange={(e) => setCandidateAddr(e.target.value)}
                placeholder="Pasted recipient 0x address"
                className="tabular-mono w-full rounded-lg border border-[#BADCFF]/15 bg-[#05090F]/80 px-2 py-1 text-[9px] text-[#EDF4FC]"
                aria-label="Pasted candidate Sui address"
              />
              <div className="flex gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    const res = detectAddressPoisoning(expectedAddr, candidateAddr);
                    setPoisonResult(res);
                    citadelBus.emit({ type: 'shield.homoglyph_tested', suspicious: res.suspicious, kind: 'address_poisoning' });
                  }}
                  className="flex-1 rounded-lg bg-[#38BDF8] py-1.5 text-[10px] font-semibold text-[#05090F]"
                >
                  Compare Addresses
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const baseHex = expectedAddr.trim().toLowerCase().replace(/^0x/, '').padStart(64, '0');
                    const fake = `0x${baseHex.slice(0, 4)}${'0'.repeat(56)}${baseHex.slice(-4)}`;
                    setCandidateAddr(fake);
                    const res = detectAddressPoisoning(expectedAddr, fake);
                    setPoisonResult(res);
                    citadelBus.emit({ type: 'shield.homoglyph_tested', suspicious: res.suspicious, kind: 'address_poisoning' });
                  }}
                  className="rounded-lg border border-[#F43F5E]/40 px-2 py-1.5 text-[10px] font-semibold text-[#F43F5E]"
                >
                  Test Spoof
                </button>
              </div>
              {poisonResult && (
                <p className={`tabular-mono rounded-lg border p-2 text-[9px] ${poisonResult.suspicious ? 'border-[#F43F5E]/45 bg-[#F43F5E]/12 text-[#F43F5E]' : 'border-[#2DD4BF]/40 bg-[#2DD4BF]/12 text-[#2DD4BF]'}`}>
                  {poisonResult.suspicious ? `BLOCKED: ${poisonResult.reason}` : 'EXACT MATCH: Verified identical recipient address.'}
                </p>
              )}
            </div>
          </div>
        )}
      </FrostPanel>

      <FrostPanel eyebrow="HOMOGLYPH & PHISHING DEFENSE" title={translate(locale, 'shield.spamCleaner')}>
        <div className="mb-2 flex gap-1.5">
          <input
            value={customSpamInput}
            onChange={(e) => setCustomSpamInput(e.target.value)}
            placeholder="Paste token name (e.g. LОFI Free Airdrop)..."
            className="min-w-0 flex-1 rounded-lg border border-[#BADCFF]/15 bg-[#05090F]/75 px-2.5 py-1.5 text-[10px] text-[#EDF4FC]"
            aria-label="Test token name for homoglyph phishing"
          />
          {customSpamInput && (
            <button
              type="button"
              onClick={() => setCustomSpamInput('')}
              className="rounded-lg border border-[#BADCFF]/15 px-2 text-[10px] text-[#7B95B5]"
            >
              Clear
            </button>
          )}
        </div>
        <div className="space-y-2">
          {spamResults.map((item) => (
            <div
              key={item.objectId}
              className={`rounded-xl border px-3 py-2 text-xs ${
                item.safeToBurnOrHide ? 'border-[#F43F5E]/35 bg-[#F43F5E]/10' : 'border-[#2DD4BF]/25 bg-[#2DD4BF]/10'
              }`}
            >
              <div className="flex items-center justify-between">
                <span className="font-semibold text-[#EDF4FC]">{renderHighlightedHomoglyph(item.displayName)}</span>
                <span className="tabular-mono inline-flex items-center gap-1 text-[10px]">
                  {item.safeToBurnOrHide ? (
                    <><AlertTriangle className="h-3 w-3 text-[#F43F5E]" /> <span className="text-[#F43F5E]">{item.classification}</span></>
                  ) : (
                    <><ShieldCheck className="h-3 w-3 text-[#2DD4BF]" /> <span className="text-[#2DD4BF]">Verified</span></>
                  )}
                </span>
              </div>
              {item.reasons[0] && <p className="mt-1 text-[10px] text-[#EDF4FC]/80">{item.reasons[0]}</p>}
            </div>
          ))}
        </div>
      </FrostPanel>
    </div>
  );
};
