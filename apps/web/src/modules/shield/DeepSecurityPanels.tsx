import React from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Database,
  Download,
  FileCheck2,
  Info,
  KeyRound,
  Lock,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  ShieldOff,
  Wallet,
} from 'lucide-react';
import {
  CITADEL_TESTNET_DEPLOYMENTS,
  DEEP_MAINNET_TYPE,
  LOFI_COIN_TYPE,
  LOFI_FOUNDATION_TREASURY,
  USDC_MAINNET_TYPE,
} from '@lofi-citadel/shared-types';
import type {
  DeepCoinSecurityReport,
  DeepSecurityCheck,
  WalletHygieneReport,
} from '@lofi-citadel/sui-engine';
import { TruthBadge } from '../../components/GlobalOverlays';
import {
  fetchWalrusBlobDirect,
  publishWalrusBlobDirect,
  runDeepCoinScanDirect,
  scanWalletHotCapsDirect,
} from '../../lib/liveDataClient';
import {
  buildSignedSecurityPassport,
  tamperSecurityPassport,
  verifySecurityPassport,
  type SignedSecurityPassport,
} from '../../lib/securityPassport';
import { buildSuiDonationTx, dryRunSuiTransaction } from '../../lib/suiTxBuilder';
import {
  buildSimulatedAttackDryRun,
  DEFAULT_FIREWALL_POLICY,
  evaluateTxFirewallPolicy,
  type FirewallDecision,
  type FirewallPolicyConfig,
} from '../../lib/txFirewall';
import { useCitadelStore } from '../../stores/useCitadelStore';
import { acousticDirector } from '../../engine';
import { renderHighlightedHomoglyph } from '../shared/securityHelpers';

const COIN_PRESETS: ReadonlyArray<{
  label: string;
  target: string;
  network: 'mainnet' | 'testnet';
}> = [
  { label: '$LOFI (Mainnet)', target: LOFI_COIN_TYPE, network: 'mainnet' },
  { label: '$DEEP (Mainnet)', target: DEEP_MAINNET_TYPE, network: 'mainnet' },
  { label: '$USDC (Mainnet)', target: USDC_MAINNET_TYPE, network: 'mainnet' },
  {
    label: 'citadel_core (Testnet)',
    target: CITADEL_TESTNET_DEPLOYMENTS.packages.citadel_core.packageId,
    network: 'testnet',
  },
];

const WALLET_PRESETS: ReadonlyArray<{
  label: string;
  address: string;
  network: 'mainnet' | 'testnet';
}> = [
  {
    label: 'citadel_core Deployer (Testnet)',
    address: CITADEL_TESTNET_DEPLOYMENTS.deployer,
    network: 'testnet',
  },
  {
    label: 'Lofi Foundation (Mainnet)',
    address: LOFI_FOUNDATION_TREASURY,
    network: 'mainnet',
  },
];

function statusIcon(status: DeepSecurityCheck['status']) {
  if (status === 'pass') return <CheckCircle2 className="h-4 w-4 shrink-0 text-[#3D7672]" />;
  if (status === 'fail') return <ShieldOff className="h-4 w-4 shrink-0 text-[#B05C74]" />;
  if (status === 'warn') return <AlertTriangle className="h-4 w-4 shrink-0 text-[#A5844A]" />;
  return <Info className="h-4 w-4 shrink-0 text-[#4D7EAF]" />;
}

function statusPillClass(status: DeepSecurityCheck['status']): string {
  if (status === 'pass') return 'border-[#3D7672]/35 bg-[#3D7672]/10 text-[#3D7672]';
  if (status === 'fail') return 'border-[#B05C74]/40 bg-[#B05C74]/12 text-[#B05C74]';
  if (status === 'warn') return 'border-[#A5844A]/40 bg-[#A5844A]/12 text-[#A5844A]';
  return 'border-[#4D7EAF]/35 bg-[#4D7EAF]/10 text-[#4D7EAF]';
}

function verdictBadgeClass(verdict: DeepCoinSecurityReport['riskVerdict']): string {
  if (verdict === 'SAFE') return 'border-[#3D7672]/40 bg-[#3D7672]/15 text-[#3D7672]';
  if (verdict === 'LOW_RISK') return 'border-[#4D7EAF]/40 bg-[#4D7EAF]/15 text-[#4D7EAF]';
  if (verdict === 'CAUTION') return 'border-[#A5844A]/45 bg-[#A5844A]/15 text-[#A5844A]';
  return 'border-[#B05C74]/45 bg-[#B05C74]/15 text-[#B05C74]';
}

function formatCompactSupply(value: number): string {
  if (value >= 1e9) return `${(value / 1e9).toFixed(2)}B`;
  if (value >= 1e6) return `${(value / 1e6).toFixed(2)}M`;
  if (value >= 1e3) return `${(value / 1e3).toFixed(2)}K`;
  return value.toLocaleString();
}

export const DeepCoinScanPanel: React.FC = () => {
  const pushToast = useCitadelStore((s) => s.pushToast);
  const setDataOrigin = useCitadelStore((s) => s.setDataOrigin);
  const pinArtifact = useCitadelStore((s) => s.pinArtifact);
  const completeQuest = useCitadelStore((s) => s.completeQuest);

  const [target, setTarget] = React.useState<string>(LOFI_COIN_TYPE);
  const [scanNet, setScanNet] = React.useState<'mainnet' | 'testnet'>('mainnet');
  const [loading, setLoading] = React.useState(false);
  const [report, setReport] = React.useState<DeepCoinSecurityReport | null>(null);
  const [passport, setPassport] = React.useState<SignedSecurityPassport | null>(null);
  const [verifyMsg, setVerifyMsg] = React.useState<{ ok: boolean; text: string } | null>(null);
  const [walrusBusy, setWalrusBusy] = React.useState(false);

  const scanSeqRef = React.useRef(0);
  const runScan = React.useCallback(
    async (overrideTarget?: string, overrideNet?: 'mainnet' | 'testnet') => {
      const t = (overrideTarget ?? target).trim();
      const n = overrideNet ?? scanNet;
      if (!t) return;
      const seq = ++scanSeqRef.current;
      setLoading(true);
      setVerifyMsg(null);
      setPassport(null);
      try {
        const res = await runDeepCoinScanDirect(t, n);
        if (scanSeqRef.current !== seq) return;
        setReport(res.report);
        if (res.live) {
          setDataOrigin('shield', res.dataOrigin);
          completeQuest('q-shield-scan');
          acousticDirector.playCrystalChime(res.report.score >= 80 ? 0.75 : 0.3);
        }
      } finally {
        if (scanSeqRef.current === seq) setLoading(false);
      }
    },
    [target, scanNet, setDataOrigin, completeQuest],
  );

  const initialScanRef = React.useRef(false);
  React.useEffect(() => {
    if (initialScanRef.current) return;
    initialScanRef.current = true;
    void runScan(LOFI_COIN_TYPE, 'mainnet');
  }, [runScan]);

  const handleSignPassport = async () => {
    if (!report) return;
    const signed = await buildSignedSecurityPassport(report);
    const verified = await verifySecurityPassport(signed);
    setPassport(signed);
    setVerifyMsg({ ok: verified.valid, text: `${verified.reason} (sha=${signed.digestSha256.slice(0, 12)}…)` });
    acousticDirector.playLatticeLockChime();
    pushToast({ tone: 'success', title: 'ML-DSA-65 Passport Signed', message: `Portable FIPS-204 receipt ready for ${signed.payload.symbol}.` });
  };

  const handleVerifyPassport = async () => {
    if (!passport) return;
    const verified = await verifySecurityPassport(passport);
    setVerifyMsg({ ok: verified.valid, text: verified.reason });
    if (!verified.valid) acousticDirector.playTamperAlarm();
  };

  const handleTamperPassport = async () => {
    if (!passport) return;
    const broken = tamperSecurityPassport(passport);
    setPassport(broken);
    const verified = await verifySecurityPassport(broken);
    setVerifyMsg({ ok: verified.valid, text: `TAMPER CAUGHT: ${verified.reason}` });
    acousticDirector.playTamperAlarm();
  };

  const handleDownloadPassport = () => {
    if (!passport) return;
    const blob = new Blob([JSON.stringify(passport, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `security-passport-${passport.payload.symbol.toLowerCase()}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handlePinPassportToWalrus = async () => {
    if (!report) return;
    setWalrusBusy(true);
    try {
      const signed = passport ?? (await buildSignedSecurityPassport(report));
      const payloadBytes = new TextEncoder().encode(JSON.stringify(signed));
      const up = await publishWalrusBlobDirect(payloadBytes, 'application/json', 1);
      if (!up.live || !up.blobId) {
        setVerifyMsg({ ok: false, text: `Walrus upload unavailable: ${up.error ?? 'network_error'}` });
        return;
      }
      const dl = await fetchWalrusBlobDirect(up.blobId);
      const exactMatch = dl.live && dl.sha256 === up.sha256;
      setPassport({ ...signed, walrusBlobId: up.blobId });
      pinArtifact({
        blobId: up.blobId,
        title: `Passport ${signed.payload.symbol} (${signed.payload.grade})`,
        kind: 'audit',
        entropyScore: signed.payload.score / 100,
      });
      setVerifyMsg({
        ok: exactMatch,
        text: exactMatch
          ? `Walrus Testnet VERIFIED · blobId=${up.blobId.slice(0, 14)}… · SHA-256 exact byte match!`
          : `Uploaded blobId=${up.blobId.slice(0, 14)}… (aggregator verify pending: ${dl.error ?? 'retry'})`,
      });
      pushToast({
        tone: exactMatch ? 'success' : 'warning',
        title: exactMatch ? 'Pinned & Verified on Walrus Testnet' : 'Walrus Upload Complete',
        message: `blobId: ${up.blobId.slice(0, 18)}…`,
      });
    } finally {
      setWalrusBusy(false);
    }
  };

  const tCap = report?.capOwnership.find((c) => c.capType === 'TreasuryCap');
  const dCap = report?.capOwnership.find((c) => c.capType === 'DenyCap' || c.capType === 'DenyCapV2');

  return (
    <div className="space-y-4 text-xs">
      {/* Presets + Target Input */}
      <div className="space-y-2.5">
        <div className="flex flex-wrap gap-1.5">
          {COIN_PRESETS.map((p) => (
            <button
              key={p.label}
              type="button"
              onClick={() => {
                setTarget(p.target);
                setScanNet(p.network);
                void runScan(p.target, p.network);
              }}
              className={`rounded-full border px-3 py-1 text-[10px] font-semibold transition ${
                target === p.target && scanNet === p.network
                  ? 'border-[#4D7EAF] bg-[#4D7EAF]/15 text-[#4D7EAF]'
                  : 'border-[#D4CFC2] text-[#43505C] hover:text-[#1B2430]'
              }`}
            >
              {p.label}
            </button>
          ))}
        </div>

        <div className="flex flex-col gap-2 sm:flex-row">
          <select
            value={scanNet}
            onChange={(e) => setScanNet(e.target.value as 'mainnet' | 'testnet')}
            className="rounded-xl border border-[#D4CFC2] bg-[#F7F4EC] px-2.5 py-2 text-[11px] text-[#1B2430]"
            aria-label="Scan Sui network"
          >
            <option value="mainnet">Mainnet</option>
            <option value="testnet">Testnet</option>
          </select>
          <input
            value={target}
            onChange={(e) => setTarget(e.target.value)}
            placeholder="Paste 0x...::mod::COIN or 0x... package ID"
            className="tabular-mono min-w-0 flex-1 rounded-xl border border-[#D4CFC2] bg-[#F7F4EC] px-3 py-2 text-[11px] text-[#1B2430]"
            aria-label="Sui coinType or package ID for Deep Scan v2"
          />
          <button
            type="button"
            disabled={loading}
            onClick={() => void runScan()}
            className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#4D7EAF] px-4 py-2 text-xs font-semibold text-[#F7F4EC] disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            {loading ? 'Scanning…' : 'Scan Live'}
          </button>
        </div>
      </div>

      {/* Live Report Summary */}
      {loading && !report && (
        <div className="rounded-xl border border-[#D4CFC2] bg-[#F7F4EC] p-6 text-center text-[#43505C]">
          Querying Sui GraphQL + Cap Ownership + Live Mainnet Round-Trip Honeypot…
        </div>
      )}

      {report && (
        <>
          <div className="grid grid-cols-1 gap-3 md:grid-cols-12">
            {/* Grade Hero Card */}
            <div className="flex items-center gap-4 rounded-xl border border-[#D4CFC2] bg-[#F7F4EC] p-4 md:col-span-5">
              <div className="flex h-20 w-20 shrink-0 flex-col items-center justify-center rounded-2xl border border-[#4D7EAF]/35 bg-[#FFFDF7]">
                <span className="tabular-mono text-2xl font-bold text-[#1B2430]">{report.grade}</span>
                <span className="tabular-mono text-[10px] font-semibold text-[#4D7EAF]">{report.score}/100</span>
              </div>
              <div className="min-w-0 flex-1 space-y-1.5">
                <div className="flex flex-wrap items-center gap-1.5">
                  <TruthBadge origin={report.live ? (report.network === 'mainnet' ? 'LIVE_MAINNET' : 'LIVE_TESTNET') : 'LOCAL_SANDBOX'} />
                  <span className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold ${verdictBadgeClass(report.riskVerdict)}`}>
                    {report.riskVerdict}
                  </span>
                </div>
                <p className="truncate text-sm font-semibold text-[#1B2430]">
                  {report.metadata ? `${report.metadata.symbol} · ${report.metadata.name}` : `Package (${report.packageInfo.moduleCount} mods)`}
                </p>
                <p className="tabular-mono text-[10px] text-[#43505C]">
                  v{report.packageInfo.version} · {report.packageInfo.deployAgeDays !== null ? `${Math.floor(report.packageInfo.deployAgeDays)}d old` : 'age n/a'} · {report.latencyMs}ms
                </p>
              </div>
            </div>

            {/* Key Authority Proof Chips */}
            <div className="grid grid-cols-2 gap-2.5 md:col-span-7 sm:grid-cols-4">
              <div className="rounded-xl border border-[#D4CFC2] bg-[#F7F4EC] p-3">
                <p className="text-[9px] uppercase tracking-[0.12em] text-[#43505C]">TreasuryCap</p>
                <p className={`mt-1 text-xs font-semibold ${
                  !report.capQueryOk ? 'text-[#A5844A]' : !tCap || tCap.ownerKind === 'Immutable' ? 'text-[#3D7672]' : 'text-[#B05C74]'
                }`}>
                  {!report.coinType ? 'N/A (Pkg)' : !report.capQueryOk ? 'Unverified' : tCap ? tCap.ownerKind : 'Burned'}
                </p>
              </div>
              <div className="rounded-xl border border-[#D4CFC2] bg-[#F7F4EC] p-3">
                <p className="text-[9px] uppercase tracking-[0.12em] text-[#43505C]">DenyCap</p>
                <p className={`mt-1 text-xs font-semibold ${
                  !report.capQueryOk ? 'text-[#A5844A]' : !dCap || dCap.ownerKind === 'Immutable' ? 'text-[#3D7672]' : 'text-[#B05C74]'
                }`}>
                  {!report.coinType ? 'N/A (Pkg)' : !report.capQueryOk ? 'Unverified' : dCap ? dCap.capType : 'Absent'}
                </p>
              </div>
              <div className="rounded-xl border border-[#D4CFC2] bg-[#F7F4EC] p-3">
                <p className="text-[9px] uppercase tracking-[0.12em] text-[#43505C]">Supply</p>
                <p className="tabular-mono mt-1 text-xs font-semibold text-[#1B2430]">
                  {report.metadata ? formatCompactSupply(report.metadata.supplyFormatted) : '—'}
                </p>
              </div>
              <div className="rounded-xl border border-[#D4CFC2] bg-[#F7F4EC] p-3">
                <p className="text-[9px] uppercase tracking-[0.12em] text-[#43505C]">Deployer</p>
                <p className="tabular-mono mt-1 text-xs font-semibold text-[#1B2430]">
                  {report.packageInfo.deployerAddress ? `${report.packageInfo.deployerAddress.slice(0, 6)}…${report.packageInfo.deployerAddress.slice(-4)}` : '—'}
                </p>
              </div>
            </div>
          </div>

          {/* Live Round-Trip Honeypot Simulation Card */}
          <div className="rounded-xl border border-[#D4CFC2] bg-[#F7F4EC] p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-[#4D7EAF]">
                  Live Round-Trip Honeypot Simulator (10 SUI → Token → SUI)
                </p>
                <p className="mt-0.5 text-[11px] text-[#43505C]">{report.honeypot.note}</p>
              </div>
              <span className={`tabular-mono rounded-full border px-2.5 py-0.5 text-[10px] font-semibold ${
                report.honeypot.verdict === 'TRADEABLE'
                  ? 'border-[#3D7672]/40 bg-[#3D7672]/15 text-[#3D7672]'
                  : report.honeypot.verdict === 'HIGH_SLIPPAGE'
                    ? 'border-[#A5844A]/40 bg-[#A5844A]/15 text-[#A5844A]'
                    : report.honeypot.verdict === 'HONEYPOT_RISK'
                      ? 'border-[#B05C74]/40 bg-[#B05C74]/15 text-[#B05C74]'
                      : 'border-[#D4CFC2] text-[#43505C]'
              }`}>
                {report.honeypot.tested ? `${report.honeypot.retentionPct}% RETAINED · ${report.honeypot.verdict}` : 'NOT APPLICABLE'}
              </span>
            </div>
            {report.honeypot.tested && (
              <div className="mt-3 space-y-1.5">
                <div className="h-2.5 w-full overflow-hidden rounded-full bg-[#FFFDF7]">
                  <div
                    className={`h-full transition-all ${
                      report.honeypot.retentionPct >= 92
                        ? 'bg-[#3D7672]'
                        : report.honeypot.retentionPct >= 55
                          ? 'bg-[#A5844A]'
                          : 'bg-[#B05C74]'
                    }`}
                    style={{ width: `${Math.min(100, Math.max(2, report.honeypot.retentionPct))}%` }}
                  />
                </div>
                <div className="tabular-mono flex flex-wrap justify-between gap-2 text-[10px] text-[#43505C]">
                  <span>Buy venue: <strong className="text-[#1B2430]">{report.honeypot.buyVenue}</strong></span>
                  <span>Sell venue: <strong className="text-[#1B2430]">{report.honeypot.sellVenue}</strong></span>
                  <span>Cross-DEX delta: <strong className="text-[#1B2430]">{report.honeypot.crossDeltaPct}%</strong></span>
                </div>
              </div>
            )}
          </div>

          {/* Explicit Evidence Checks Grid */}
          <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2">
            {report.checks.map((c) => (
              <div key={c.id} className="flex gap-2.5 rounded-xl border border-[#D4CFC2] bg-[#F7F4EC] p-3">
                {statusIcon(c.status)}
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex items-start justify-between gap-2">
                    <p className="font-semibold text-[#1B2430]">{c.title}</p>
                    <span className={`tabular-mono shrink-0 rounded-full border px-1.5 py-0.5 text-[9px] font-semibold uppercase ${statusPillClass(c.status)}`}>
                      {c.status}{c.scoreDelta !== 0 ? ` ${c.scoreDelta}` : ''}
                    </span>
                  </div>
                  <p className="tabular-mono break-words text-[10px] text-[#1B2430]/85">{c.evidence}</p>
                  <p className="text-[10px] text-[#43505C]">{c.explanation}</p>
                </div>
              </div>
            ))}
          </div>

          {/* ML-DSA-65 Signed Security Passport + Walrus Pinning */}
          <div className="rounded-xl border border-[#4D7EAF]/30 bg-[#F7F4EC] p-4">
            <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Lock className="h-4 w-4 text-[#3D7672]" />
                <span className="font-semibold text-[#1B2430]">Portable NIST ML-DSA-65 Security Passport</span>
              </div>
              <TruthBadge origin="CLIENT_REAL_CRYPTO" />
            </div>
            <p className="mb-3 text-[11px] text-[#43505C]">
              Unlike centralized API scores (GoPlus / RugCheck / TokenSniffer), every scan seals into a post-quantum FIPS-204 signed JSON receipt you can verify offline or anchor permanently to Walrus Testnet.
            </p>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => void handleSignPassport()}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#4D7EAF] px-3 py-2 text-[11px] font-semibold text-[#F7F4EC]"
              >
                <FileCheck2 className="h-3.5 w-3.5" /> Sign Passport
              </button>
              <button
                type="button"
                disabled={walrusBusy}
                onClick={() => void handlePinPassportToWalrus()}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#3D7672] px-3 py-2 text-[11px] font-semibold text-[#F7F4EC] disabled:opacity-50"
              >
                <Database className="h-3.5 w-3.5" /> {walrusBusy ? 'Pinning…' : 'Pin & Verify on Walrus Testnet'}
              </button>
              {passport && (
                <>
                  <button
                    type="button"
                    onClick={() => void handleVerifyPassport()}
                    className="rounded-xl border border-[#3D7672]/40 px-3 py-2 text-[11px] font-semibold text-[#3D7672]"
                  >
                    Verify Offline
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleTamperPassport()}
                    className="rounded-xl border border-[#B05C74]/40 px-3 py-2 text-[11px] font-semibold text-[#B05C74]"
                  >
                    Tamper 1-Byte
                  </button>
                  <button
                    type="button"
                    onClick={handleDownloadPassport}
                    className="inline-flex items-center gap-1 rounded-xl border border-[#D4CFC2] px-3 py-2 text-[11px] text-[#1B2430]"
                  >
                    <Download className="h-3.5 w-3.5" /> JSON
                  </button>
                </>
              )}
            </div>
            {verifyMsg && (
              <p className={`tabular-mono mt-2.5 rounded-lg border p-2 text-[10px] ${
                verifyMsg.ok
                  ? 'border-[#3D7672]/40 bg-[#3D7672]/10 text-[#3D7672]'
                  : 'border-[#B05C74]/45 bg-[#B05C74]/12 text-[#B05C74]'
              }`}>
                {verifyMsg.text}
              </p>
            )}
          </div>

          {/* Concise Competitor Advantage Strip */}
          <div className="rounded-xl border border-[#D4CFC2] bg-[#F7F4EC] p-3.5">
            <p className="mb-2 text-[10px] font-semibold uppercase tracking-[0.14em] text-[#43505C]">
              Why LOFI AEGIS v2 Outclasses Standard Scanners (Zero Paid API Keys)
            </p>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[540px] text-left text-[10px]">
                <thead>
                  <tr className="border-b border-[#D4CFC2] text-[#43505C]">
                    <th className="py-1.5 pr-3">Security Capability</th>
                    <th className="py-1.5 pr-3 text-[#3D7672]">AEGIS v2 (Live)</th>
                    <th className="py-1.5 pr-3">GoPlus / RugCheck</th>
                    <th className="py-1.5">Blockaid / De.Fi</th>
                  </tr>
                </thead>
                <tbody className="text-[#1B2430]/85">
                  <tr className="border-b border-[#D4CFC2]">
                    <td className="py-1.5 pr-3">Direct GraphQL TreasuryCap + DenyCapV2 owner</td>
                    <td className="py-1.5 pr-3 text-[#3D7672]">Live Sui-native</td>
                    <td className="py-1.5 pr-3 text-[#43505C]">Delayed / partial</td>
                    <td className="py-1.5 text-[#43505C]">EVM-first</td>
                  </tr>
                  <tr className="border-b border-[#D4CFC2]">
                    <td className="py-1.5 pr-3">Multi-DEX Round-Trip BUY→SELL Honeypot test</td>
                    <td className="py-1.5 pr-3 text-[#3D7672]">Cetus v3 + Aftermath</td>
                    <td className="py-1.5 pr-3 text-[#43505C]">Single pool / none</td>
                    <td className="py-1.5 text-[#43505C]">Paid API</td>
                  </tr>
                  <tr className="border-b border-[#D4CFC2]">
                    <td className="py-1.5 pr-3">`public(package) entry` &amp; OTW DROP audit</td>
                    <td className="py-1.5 pr-3 text-[#3D7672]">Yes (Live AST)</td>
                    <td className="py-1.5 pr-3 text-[#43505C]">No</td>
                    <td className="py-1.5 text-[#43505C]">No</td>
                  </tr>
                  <tr>
                    <td className="py-1.5 pr-3">ML-DSA-65 Signed Passport + Walrus proof</td>
                    <td className="py-1.5 pr-3 text-[#3D7672]">FIPS-204 + Testnet</td>
                    <td className="py-1.5 pr-3 text-[#43505C]">Centralized JSON</td>
                    <td className="py-1.5 text-[#43505C]">Centralized API</td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}
    </div>
  );
};

export const WalletHotCapPanel: React.FC = () => {
  const [address, setAddress] = React.useState<string>(CITADEL_TESTNET_DEPLOYMENTS.deployer);
  const [net, setNet] = React.useState<'mainnet' | 'testnet'>('testnet');
  const [loading, setLoading] = React.useState(false);
  const [report, setReport] = React.useState<WalletHygieneReport | null>(null);

  const hygieneSeqRef = React.useRef(0);
  const runHygiene = React.useCallback(
    async (overrideAddr?: string, overrideNet?: 'mainnet' | 'testnet') => {
      const a = (overrideAddr ?? address).trim();
      const n = overrideNet ?? net;
      if (!a) return;
      const seq = ++hygieneSeqRef.current;
      setLoading(true);
      try {
        const res = await scanWalletHotCapsDirect(a, n);
        if (hygieneSeqRef.current !== seq) return;
        setReport(res.report);
      } finally {
        if (hygieneSeqRef.current === seq) setLoading(false);
      }
    },
    [address, net],
  );

  const initRef = React.useRef(false);
  React.useEffect(() => {
    if (initRef.current) return;
    initRef.current = true;
    void runHygiene(CITADEL_TESTNET_DEPLOYMENTS.deployer, 'testnet');
  }, [runHygiene]);

  return (
    <div className="space-y-4 text-xs">
      <div className="flex flex-wrap gap-1.5">
        {WALLET_PRESETS.map((p) => (
          <button
            key={p.label}
            type="button"
            onClick={() => {
              setAddress(p.address);
              setNet(p.network);
              void runHygiene(p.address, p.network);
            }}
            className={`rounded-full border px-3 py-1 text-[10px] font-semibold ${
              address === p.address && net === p.network
                ? 'border-[#4D7EAF] bg-[#4D7EAF]/15 text-[#4D7EAF]'
                : 'border-[#D4CFC2] text-[#43505C] hover:text-[#1B2430]'
            }`}
          >
            {p.label}
          </button>
        ))}
      </div>

      <div className="flex flex-col gap-2 sm:flex-row">
        <select
          value={net}
          onChange={(e) => setNet(e.target.value as 'mainnet' | 'testnet')}
          className="rounded-xl border border-[#D4CFC2] bg-[#F7F4EC] px-2.5 py-2 text-[11px] text-[#1B2430]"
          aria-label="Wallet scan network"
        >
          <option value="testnet">Testnet</option>
          <option value="mainnet">Mainnet</option>
        </select>
        <input
          value={address}
          onChange={(e) => setAddress(e.target.value)}
          placeholder="0x... wallet address"
          className="tabular-mono min-w-0 flex-1 rounded-xl border border-[#D4CFC2] bg-[#F7F4EC] px-3 py-2 text-[11px] text-[#1B2430]"
          aria-label="Sui wallet address for Hot-Cap scan"
        />
        <button
          type="button"
          disabled={loading}
          onClick={() => void runHygiene()}
          className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#4D7EAF] px-4 py-2 text-xs font-semibold text-[#F7F4EC] disabled:opacity-50"
        >
          <Wallet className="h-3.5 w-3.5" /> {loading ? 'Scanning…' : 'Scan Wallet'}
        </button>
      </div>

      {report && (
        <>
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#D4CFC2] bg-[#F7F4EC] p-4">
            <div className="flex items-center gap-3">
              <div className="flex h-16 w-16 flex-col items-center justify-center rounded-2xl border border-[#D4CFC2] bg-[#F7F4EC]">
                <span className="tabular-mono text-xl font-bold text-[#1B2430]">{report.grade}</span>
                <span className="tabular-mono text-[10px] font-semibold text-[#4D7EAF]">{report.riskScore}</span>
              </div>
              <div>
                <TruthBadge origin={report.live ? (report.network === 'mainnet' ? 'LIVE_MAINNET' : 'LIVE_TESTNET') : 'LOCAL_SANDBOX'} />
                <p className="mt-1 text-sm font-semibold text-[#1B2430]">{report.summary}</p>
                <p className="tabular-mono text-[10px] text-[#43505C]">
                  {report.totalObjectsSampled} object(s) sampled · {report.hotCaps.length} authority cap(s) · {report.coinTypesHeld.length} coin type(s)
                </p>
              </div>
            </div>
          </div>

          <div className="space-y-2">
            <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-[#A5844A]">
              Exposed Hot-Wallet Authority Caps (De.Fi-Shield Style)
            </p>
            {report.hotCaps.length === 0 ? (
              <p className="rounded-xl border border-[#3D7672]/25 bg-[#3D7672]/10 p-3 text-[#3D7672]">
                Clean — zero UpgradeCap / TreasuryCap / DenyCap / AdminCap objects found in sampled objects.
              </p>
            ) : (
              report.hotCaps.map((cap) => (
                <div
                  key={cap.objectId}
                  className={`rounded-xl border p-3 ${
                    cap.severity === 'critical'
                      ? 'border-[#B05C74]/40 bg-[#B05C74]/10'
                      : cap.severity === 'high'
                        ? 'border-[#A5844A]/40 bg-[#A5844A]/10'
                        : 'border-[#D4CFC2] bg-[#F7F4EC]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 font-semibold text-[#1B2430]">
                      <KeyRound className="h-3.5 w-3.5 text-[#A5844A]" /> {cap.capKind}
                    </span>
                    <span className="tabular-mono rounded-full border border-[#D4CFC2] px-2 py-0.5 text-[9px] uppercase text-[#1B2430]">
                      {cap.severity}
                    </span>
                  </div>
                  <p className="tabular-mono mt-1 break-all text-[10px] text-[#43505C]">{cap.objectId}</p>
                  <p className="mt-1 text-[11px] text-[#1B2430]/90">{cap.recommendation}</p>
                </div>
              ))
            )}
          </div>

          <div className="space-y-2">
            <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-[#4D7EAF]">
              Held Coin Types &amp; Homoglyph / Bait Check
            </p>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {report.coinTypesHeld.map((c) => (
                <div
                  key={c.coinType}
                  className={`rounded-xl border p-2.5 ${
                    c.flaggedBait ? 'border-[#B05C74]/40 bg-[#B05C74]/10' : 'border-[#D4CFC2] bg-[#F7F4EC]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-[#1B2430]">{renderHighlightedHomoglyph(c.symbol)}</span>
                    <span className={`tabular-mono text-[10px] ${c.flaggedBait ? 'text-[#B05C74]' : 'text-[#3D7672]'}`}>
                      {c.flaggedBait ? c.flagReason ?? 'SUSPICIOUS' : 'OK'}
                    </span>
                  </div>
                  <p className="tabular-mono mt-0.5 truncate text-[9px] text-[#43505C]">raw={c.totalBalance}</p>
                </div>
              ))}
            </div>
          </div>
        </>
      )}
    </div>
  );
};

export const FirewallPolicyPanel: React.FC = () => {
  const [policy, setPolicy] = React.useState<FirewallPolicyConfig>(DEFAULT_FIREWALL_POLICY);
  const [busy, setBusy] = React.useState(false);
  const [decision, setDecision] = React.useState<{
    origin: 'LIVE_TESTNET' | 'LOCAL_SANDBOX';
    result: FirewallDecision;
    label: string;
  } | null>(null);

  const handleRunLiveTestnetCheck = async () => {
    setBusy(true);
    try {
      const built = buildSuiDonationTx({
        recipient: LOFI_FOUNDATION_TREASURY,
        expectedRecipient: LOFI_FOUNDATION_TREASURY,
        amountMist: 10_000_000n,
      });
      if (!built.ok) return;
      const dryRun = await dryRunSuiTransaction(built.tx, CITADEL_TESTNET_DEPLOYMENTS.deployer, 'testnet');
      const result = evaluateTxFirewallPolicy({
        dryRun,
        senderAddress: CITADEL_TESTNET_DEPLOYMENTS.deployer,
        policy,
        expectedRecipient: LOFI_FOUNDATION_TREASURY,
        actualRecipient: LOFI_FOUNDATION_TREASURY,
      });
      setDecision({
        origin: 'LIVE_TESTNET',
        result,
        label: 'Live Testnet 0.01 SUI Foundation Donation PTB',
      });
      acousticDirector.playUiClick(result.action === 'DENY' ? 'warn' : 'confirm');
    } finally {
      setBusy(false);
    }
  };

  const handleSimulateAttack = () => {
    const sim = buildSimulatedAttackDryRun(CITADEL_TESTNET_DEPLOYMENTS.deployer, LOFI_FOUNDATION_TREASURY);
    const result = evaluateTxFirewallPolicy({
      dryRun: sim.dryRun,
      senderAddress: CITADEL_TESTNET_DEPLOYMENTS.deployer,
      policy,
      expectedRecipient: LOFI_FOUNDATION_TREASURY,
      actualRecipient: sim.actualRecipient,
      targetHasDenyCap: true,
      targetPackageVersion: 3,
      mutatedObjectsCount: 16,
    });
    setDecision({
      origin: 'LOCAL_SANDBOX',
      result,
      label: 'Synthetic Drainer Test (Vanity Clipper + 120 SUI Outflow + Homoglyph Coin)',
    });
    acousticDirector.playTamperAlarm();
  };

  return (
    <div className="space-y-3 rounded-xl border border-[#D4CFC2] bg-[#F7F4EC] p-4 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1.5 font-semibold text-[#1B2430]">
          <ShieldCheck className="h-4 w-4 text-[#3D7672]" /> Programmable PTB Policy Engine (ALLOW / WARN / DENY)
        </span>
        <span className="tabular-mono text-[10px] text-[#43505C]">max={policy.maxSuiOutflow} SUI</span>
      </div>

      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        <label className="flex items-center justify-between rounded-lg border border-[#D4CFC2] bg-[#FFFDF7] px-3 py-2 text-[11px]">
          <span className="text-[#1B2430]">Max SUI Outflow</span>
          <input
            type="number"
            min={0.1}
            step={5}
            value={policy.maxSuiOutflow}
            onChange={(e) => setPolicy((p) => ({ ...p, maxSuiOutflow: Math.max(0.1, Number(e.target.value) || 25) }))}
            className="tabular-mono w-20 rounded border border-[#D4CFC2] bg-[#F7F4EC] px-2 py-0.5 text-right text-[#1B2430]"
          />
        </label>
        <label className="flex items-center justify-between rounded-lg border border-[#D4CFC2] bg-[#FFFDF7] px-3 py-2 text-[11px]">
          <span className="text-[#1B2430]">Block DenyCap Coins</span>
          <input
            type="checkbox"
            checked={policy.blockDenyCapCoins}
            onChange={(e) => setPolicy((p) => ({ ...p, blockDenyCapCoins: e.target.checked }))}
          />
        </label>
        <label className="flex items-center justify-between rounded-lg border border-[#D4CFC2] bg-[#FFFDF7] px-3 py-2 text-[11px]">
          <span className="text-[#1B2430]">Strict Address Match</span>
          <input
            type="checkbox"
            checked={policy.strictAddressBookMatch}
            onChange={(e) => setPolicy((p) => ({ ...p, strictAddressBookMatch: e.target.checked }))}
          />
        </label>
        <label className="flex items-center justify-between rounded-lg border border-[#D4CFC2] bg-[#FFFDF7] px-3 py-2 text-[11px]">
          <span className="text-[#1B2430]">Block Upgraded Pkgs</span>
          <input
            type="checkbox"
            checked={policy.blockUpgradeablePackages}
            onChange={(e) => setPolicy((p) => ({ ...p, blockUpgradeablePackages: e.target.checked }))}
          />
        </label>
      </div>

      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          disabled={busy}
          onClick={() => void handleRunLiveTestnetCheck()}
          className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-[#3D7672] px-3 py-2 text-[11px] font-semibold text-[#F7F4EC] disabled:opacity-50"
        >
          <ShieldCheck className="h-3.5 w-3.5" /> {busy ? 'Simulating…' : 'Run Live Testnet Dry-Run'}
        </button>
        <button
          type="button"
          onClick={handleSimulateAttack}
          className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl border border-[#B05C74]/45 bg-[#B05C74]/15 px-3 py-2 text-[11px] font-semibold text-[#B05C74]"
        >
          <ShieldAlert className="h-3.5 w-3.5" /> Test Spoofed Drainer (DENY)
        </button>
      </div>

      {decision && (
        <div
          className={`space-y-2 rounded-xl border p-3 ${
            decision.result.action === 'DENY'
              ? 'border-[#B05C74]/45 bg-[#B05C74]/12'
              : decision.result.action === 'WARN'
                ? 'border-[#A5844A]/45 bg-[#A5844A]/12'
                : 'border-[#3D7672]/40 bg-[#3D7672]/12'
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-semibold text-[#1B2430]">{decision.label}</span>
            <div className="flex items-center gap-1.5">
              <TruthBadge origin={decision.origin} />
              <span className="tabular-mono rounded-full bg-[#F7F4EC] px-2.5 py-0.5 text-[10px] font-bold text-[#1B2430]">
                {decision.result.action} · Risk {decision.result.riskScore}/100
              </span>
            </div>
          </div>
          <ul className="space-y-0.5 text-[11px] text-[#1B2430]/90">
            {decision.result.plainEnglish.map((line, i) => (
              <li key={i}>• {line}</li>
            ))}
          </ul>
          {decision.result.triggeredRules.length > 0 && (
            <div className="space-y-1 border-t border-[#D4CFC2] pt-2">
              {decision.result.triggeredRules.map((r) => (
                <p key={r.id} className="tabular-mono text-[10px] text-[#1B2430]">
                  [{r.severity.toUpperCase()}] <strong>{r.title}:</strong> {r.detail}
                </p>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
