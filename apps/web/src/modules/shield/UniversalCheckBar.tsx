import React from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  Globe,
  Link2,
  RefreshCw,
  Search,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react';
import type {
  DeepCoinSecurityReport,
  TxForensicReport,
  UrlSafetyReport,
  WalletRebateReport,
} from '@lofi-citadel/sui-engine';
import { TruthBadge } from '../../components/GlobalOverlays';
import {
  inspectTxDigestDirect,
  runDeepCoinScanDirect,
  scanWalletRebatesDirect,
  scanWebsiteUrlDirect,
} from '../../lib/liveDataClient';
import {
  buildShareableScanUrl,
  classifyUniversalInput,
  readInitialScanParam,
} from '../../lib/universalInput';
import { downloadShareCardPng } from '../../lib/shareCardPng';
import { useCitadelStore } from '../../stores/useCitadelStore';
import { acousticDirector } from '../../engine';

const QUICK_EXAMPLES: ReadonlyArray<{ label: string; value: string; net?: 'mainnet' | 'testnet' }> = [
  { label: 'Fake Cetus Phish URL', value: 'https://cetus.zone.claim-airdrop.xyz/connect-wallet' },
  { label: 'Official Lofi URL', value: 'https://www.lofitheyeti.com' },
  { label: 'Live Testnet Tx', value: '77uUh65vAmKvEggRPAmJquu1SXcCdwiK3pj9mUS8qYn', net: 'testnet' },
];

type UnifiedResult =
  | { kind: 'url'; report: UrlSafetyReport }
  | { kind: 'tx'; report: TxForensicReport }
  | { kind: 'coin'; report: DeepCoinSecurityReport }
  | { kind: 'wallet'; report: WalletRebateReport };

/**
 * Unified "Check Before You Click / Sign" Inspector (`UniversalCheckBar.tsx`).
 *
 * Accepts ANY website URL, Coin Type, Package ID, Wallet Address, OR Sui Tx Digest
 * in ONE calm box — with instant Share PNG Card & `?scan=` deep-link copy!
 */
export const UniversalCheckBar: React.FC = () => {
  const pushToast = useCitadelStore((s) => s.pushToast);
  const [input, setInput] = React.useState('');
  const [net, setNet] = React.useState<'mainnet' | 'testnet'>('mainnet');
  const [busy, setBusy] = React.useState(false);
  const [result, setResult] = React.useState<UnifiedResult | null>(null);

  const runUniversal = React.useCallback(async (raw: string, overrideNet?: 'mainnet' | 'testnet') => {
    const clean = raw.trim();
    const useNet = overrideNet ?? net;
    if (!clean) return;
    const kind = classifyUniversalInput(clean);
    setBusy(true);
    try {
      if (kind === 'url') {
        const rep = scanWebsiteUrlDirect(clean);
        setResult({ kind: 'url', report: rep });
        acousticDirector.playUiClick(rep.verdict === 'PHISHING_RISK' ? 'warn' : 'confirm');
        return;
      }
      if (kind === 'tx_digest') {
        const res = await inspectTxDigestDirect(clean, useNet);
        if (res.report.status === 'NOT_FOUND' && !overrideNet) {
          const otherNet = useNet === 'mainnet' ? 'testnet' : 'mainnet';
          const retry = await inspectTxDigestDirect(clean, otherNet);
          if (retry.report.status !== 'NOT_FOUND') {
            setNet(otherNet);
            setResult({ kind: 'tx', report: retry.report });
            return;
          }
        }
        setResult({ kind: 'tx', report: res.report });
        acousticDirector.playUiClick(res.report.status === 'SUCCESS' ? 'confirm' : 'warn');
        return;
      }
      if (kind === 'coin_type') {
        const res = await runDeepCoinScanDirect(clean, useNet);
        setResult({ kind: 'coin', report: res.report });
        return;
      }
      if (kind === 'hex_id') {
        // Try package audit first; if no Move modules, treat as wallet rebate check!
        const pkgRes = await runDeepCoinScanDirect(clean, useNet);
        if (pkgRes.live && pkgRes.report.packageInfo.moduleCount > 0) {
          setResult({ kind: 'coin', report: pkgRes.report });
          return;
        }
        const walRes = await scanWalletRebatesDirect(clean, useNet);
        setResult({ kind: 'wallet', report: walRes.report });
        return;
      }
      pushToast({ tone: 'info', title: 'Paste a URL, 0x Address, Coin CA, or Tx Digest', message: 'Example: https://cetus.zone or 0x...::LOFI::LOFI' });
    } finally {
      setBusy(false);
    }
  }, [net, pushToast]);

  const initParamRef = React.useRef(false);
  React.useEffect(() => {
    if (initParamRef.current) return;
    initParamRef.current = true;
    const param = readInitialScanParam();
    if (param) {
      setInput(param);
      void runUniversal(param);
    }
  }, [runUniversal]);

  const handleCopyLink = () => {
    const clean = input.trim();
    if (!clean) return;
    const url = buildShareableScanUrl(clean);
    void navigator.clipboard?.writeText(url);
    pushToast({ tone: 'success', title: 'Shareable Scan Link Copied', message: 'Drop it into X, Telegram, or Discord — zero login needed.' });
  };

  const handleExportPng = async () => {
    if (!result) return;
    let ok = false;
    if (result.kind === 'url') {
      const r = result.report;
      ok = await downloadShareCardPng({
        eyebrow: 'Website Phishing Check',
        headline: r.verdict === 'OFFICIAL' ? 'Official Sui Domain' : r.verdict === 'PHISHING_RISK' ? 'Phishing Risk Blocked' : 'Review Carefully',
        gradeOrBadge: r.grade,
        accentTone: r.verdict === 'OFFICIAL' ? 'lime' : r.verdict === 'PHISHING_RISK' ? 'rose' : 'amber',
        targetSnippet: r.hostname,
        provenanceLabel: 'LOCAL CHECK',
        metrics: [
          { label: 'Score', value: `${r.score}/100` },
          { label: 'Root', value: r.registeredDomain.slice(0, 16) },
          { label: 'Trusted', value: r.isOfficialTrusted ? 'YES' : 'NO' },
        ],
        bullets: [r.recommendation, ...r.findings.slice(0, 2).map((f) => `${f.title}: ${f.detail}`)],
        footerNote: 'Verified locally — never fetched untrusted URL · loficitadel.tgbakash64.workers.dev',
      }, `url-check-${r.registeredDomain || 'site'}.png`);
    } else if (result.kind === 'coin') {
      const r = result.report;
      const tCap = r.capOwnership.find((c) => c.capType === 'TreasuryCap');
      ok = await downloadShareCardPng({
        eyebrow: 'AEGIS v2 Deep Coin Scan',
        headline: r.metadata ? `${r.metadata.symbol} · ${r.metadata.name}` : 'Move Package Audit',
        gradeOrBadge: r.grade,
        accentTone: r.score >= 85 ? 'lime' : r.score >= 60 ? 'amber' : 'rose',
        targetSnippet: r.coinType ?? r.packageId,
        provenanceLabel: r.network === 'mainnet' ? 'LIVE MAINNET' : 'LIVE TESTNET',
        metrics: [
          { label: 'Score', value: `${r.score}/100` },
          { label: 'TreasuryCap', value: tCap ? tCap.ownerKind : 'Burned' },
          { label: 'Exit Sim', value: r.honeypot.tested ? `${r.honeypot.retentionPct}%` : 'N/A' },
          { label: 'Age', value: r.packageInfo.deployAgeDays !== null ? `${Math.floor(r.packageInfo.deployAgeDays)}d` : '—' },
        ],
        bullets: r.checks.slice(0, 3).map((c) => `[${c.status.toUpperCase()}] ${c.title}`),
        footerNote: 'Live Sui GraphQL + Cetus v3 + Aftermath SOR · loficitadel.tgbakash64.workers.dev',
      }, `aegis-v2-${r.metadata?.symbol?.toLowerCase() ?? 'pkg'}.png`);
    } else if (result.kind === 'tx') {
      const r = result.report;
      ok = await downloadShareCardPng({
        eyebrow: 'Sui Transaction Forensics',
        headline: r.status === 'SUCCESS' ? 'Transaction Executed' : r.status === 'FAILURE' ? 'Transaction Reverted' : 'Not Found',
        gradeOrBadge: r.status === 'SUCCESS' ? 'OK' : r.status === 'FAILURE' ? 'FAIL' : '?',
        accentTone: r.status === 'SUCCESS' ? 'teal' : 'rose',
        targetSnippet: r.digest,
        provenanceLabel: r.network === 'mainnet' ? 'LIVE MAINNET' : 'LIVE TESTNET',
        metrics: [
          { label: 'Net Gas', value: `${r.netGasSui.toFixed(5)} SUI` },
          { label: 'Rebate', value: `${(Number(r.storageRebateMist) / 1e9).toFixed(5)}` },
          { label: 'Move Calls', value: String(r.moveCalls.length) },
        ],
        bullets: r.plainEnglish.slice(0, 3),
        footerNote: 'Live Sui GraphQL Forensic Decode · loficitadel.tgbakash64.workers.dev',
      }, `tx-${r.digest.slice(0, 10)}.png`);
    } else {
      const r = result.report;
      ok = await downloadShareCardPng({
        eyebrow: 'Sui Storage-Rebate Scan',
        headline: `${r.reclaimableRebateSui.toFixed(5)} SUI Reclaimable`,
        gradeOrBadge: r.reclaimableRebateSui > 0 ? 'CLAIM' : 'CLEAN',
        accentTone: r.reclaimableRebateSui > 0 ? 'lime' : 'teal',
        targetSnippet: r.address,
        provenanceLabel: r.network === 'mainnet' ? 'LIVE MAINNET' : 'LIVE TESTNET',
        metrics: [
          { label: 'Objects', value: String(r.totalObjectsSampled) },
          { label: 'Empty Coins', value: String(r.zeroBalanceCoins.length) },
          { label: 'Protected', value: String(r.protectedObjects.length) },
        ],
        bullets: [r.summary],
        footerNote: '0% fee · Direct 0x2::coin PTB · loficitadel.tgbakash64.workers.dev',
      }, `rebate-${r.address.slice(0, 10)}.png`);
    }
    if (ok) pushToast({ tone: 'success', title: 'Security Card PNG Downloaded', message: 'Ready to share on X, Discord, or Telegram.' });
  };

  return (
    <div className="space-y-2.5 rounded-xl border border-[#235E6B] bg-[#06191F] p-3.5 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[#EEF5F2]">
          <Globe className="h-3.5 w-3.5 text-[#B6F92B]" />
          Quick Safety Check: Paste Website URL, Coin CA, Wallet, or Tx Digest
        </span>
        <div className="flex flex-wrap gap-1">
          {QUICK_EXAMPLES.map((ex) => (
            <button
              key={ex.label}
              type="button"
              onClick={() => {
                setInput(ex.value);
                if (ex.net) setNet(ex.net);
                void runUniversal(ex.value, ex.net);
              }}
              className="rounded-full border border-[#16424B] bg-[#071E24] px-2.5 py-0.5 text-[9px] font-medium text-[#8FB2B4] transition hover:border-[#B6F92B]/45 hover:text-[#EEF5F2]"
            >
              {ex.label}
            </button>
          ))}
        </div>
      </div>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          void runUniversal(input);
        }}
        className="flex flex-col gap-2 sm:flex-row"
      >
        <select
          value={net}
          onChange={(e) => setNet(e.target.value as 'mainnet' | 'testnet')}
          className="rounded-xl border border-[#16424B] bg-[#071E24] px-2.5 py-2 text-[11px] text-[#EEF5F2]"
          aria-label="Universal check network"
        >
          <option value="mainnet">Mainnet</option>
          <option value="testnet">Testnet</option>
        </select>
        <div className="flex min-w-0 flex-1 items-center gap-2 rounded-xl border border-[#16424B] bg-[#071E24] px-3 py-2 focus-within:border-[#B6F92B]/60">
          <Search className="h-3.5 w-3.5 shrink-0 text-[#8FB2B4]" />
          <input
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="URL, 0x... CA, wallet, or tx"
            className="tabular-mono w-full bg-transparent text-[11px] text-[#EEF5F2] placeholder:text-[#5E868A] outline-none"
            aria-label="Universal URL, CA, wallet, or transaction checker"
          />
        </div>
        <button
          type="submit"
          disabled={busy}
          className="gold-cta inline-flex items-center justify-center gap-1.5 rounded-xl px-4 py-2 text-xs font-semibold disabled:opacity-50"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${busy ? 'animate-spin' : ''}`} />
          {busy ? 'Checking…' : 'Check'}
        </button>
      </form>

      {result && (
        <div className="space-y-2 rounded-xl border border-[#16424B] bg-[#071E24] p-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              {result.kind === 'url' && (
                <>
                  {result.report.verdict === 'OFFICIAL' ? (
                    <ShieldCheck className="h-4 w-4 text-[#B6F92B]" />
                  ) : result.report.verdict === 'PHISHING_RISK' ? (
                    <ShieldAlert className="h-4 w-4 text-[#FB7185]" />
                  ) : (
                    <AlertTriangle className="h-4 w-4 text-[#FBBF24]" />
                  )}
                  <span className="font-semibold text-[#EEF5F2]">
                    URL {result.report.grade} ({result.report.score}/100) · {result.report.verdict.replace('_', ' ')}
                  </span>
                </>
              )}
              {result.kind === 'tx' && (
                <>
                  {result.report.status === 'SUCCESS' ? (
                    <CheckCircle2 className="h-4 w-4 text-[#2DD4BF]" />
                  ) : (
                    <AlertTriangle className="h-4 w-4 text-[#FB7185]" />
                  )}
                  <span className="font-semibold text-[#EEF5F2]">
                    Tx {result.report.status} · Net Gas {result.report.netGasSui.toFixed(6)} SUI
                  </span>
                  <TruthBadge origin={result.report.network === 'mainnet' ? 'LIVE_MAINNET' : 'LIVE_TESTNET'} />
                </>
              )}
              {result.kind === 'coin' && (
                <>
                  <ShieldCheck className="h-4 w-4 text-[#B6F92B]" />
                  <span className="font-semibold text-[#EEF5F2]">
                    Coin {result.report.grade} ({result.report.score}/100) · {result.report.riskVerdict}
                  </span>
                  <TruthBadge origin={result.report.network === 'mainnet' ? 'LIVE_MAINNET' : 'LIVE_TESTNET'} />
                </>
              )}
              {result.kind === 'wallet' && (
                <>
                  <ShieldCheck className="h-4 w-4 text-[#2DD4BF]" />
                  <span className="font-semibold text-[#EEF5F2]">
                    Wallet: {result.report.reclaimableRebateSui.toFixed(5)} SUI Reclaimable
                  </span>
                  <TruthBadge origin={result.report.network === 'mainnet' ? 'LIVE_MAINNET' : 'LIVE_TESTNET'} />
                </>
              )}
            </div>
            <div className="flex gap-1.5">
              <button
                type="button"
                onClick={handleCopyLink}
                className="inline-flex items-center gap-1 rounded-lg border border-[#16424B] bg-[#06191F] px-2.5 py-1 text-[10px] text-[#8FB2B4] hover:text-[#EEF5F2]"
              >
                <Link2 className="h-3 w-3" /> Link
              </button>
              <button
                type="button"
                onClick={() => void handleExportPng()}
                className="inline-flex items-center gap-1 rounded-lg border border-[#B6F92B]/40 bg-[#123A24] px-2.5 py-1 text-[10px] font-semibold text-[#B6F92B]"
              >
                <Download className="h-3 w-3" /> Share PNG
              </button>
            </div>
          </div>

          {result.kind === 'url' && (
            <div className="space-y-1.5 text-[11px]">
              <p className={result.report.verdict === 'PHISHING_RISK' ? 'font-medium text-[#FB7185]' : 'text-[#EEF5F2]'}>
                {result.report.recommendation}
              </p>
              {result.report.findings.map((f) => (
                <p key={f.id} className="tabular-mono text-[10px] text-[#8FB2B4]">
                  [{f.severity.toUpperCase()}] <strong className="text-[#EEF5F2]">{f.title}:</strong> {f.detail}
                </p>
              ))}
            </div>
          )}

          {result.kind === 'tx' && (
            <div className="space-y-1 text-[11px] text-[#EEF5F2]">
              {result.report.plainEnglish.map((line, i) => (
                <p key={i}>• {line}</p>
              ))}
              {result.report.riskFlags.map((fl, i) => (
                <p key={i} className="tabular-mono text-[10px] text-[#FBBF24]">
                  [{fl.severity.toUpperCase()}] {fl.title}: {fl.detail}
                </p>
              ))}
            </div>
          )}

          {result.kind === 'coin' && (
            <p className="text-[11px] text-[#8FB2B4]">
              {result.report.metadata ? `${result.report.metadata.symbol} (${result.report.metadata.name})` : result.report.packageId.slice(0, 14) + '…'} ·{' '}
              {result.report.honeypot.tested ? `Round-trip exit ${result.report.honeypot.retentionPct}% (${result.report.honeypot.verdict})` : 'Move package checked'}
            </p>
          )}

          {result.kind === 'wallet' && (
            <p className="text-[11px] text-[#8FB2B4]">{result.report.summary}</p>
          )}
        </div>
      )}
    </div>
  );
};
