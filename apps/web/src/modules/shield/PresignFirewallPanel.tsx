import React from 'react';
import { AlertTriangle, CheckCircle2, ExternalLink, ShieldAlert, ShieldCheck } from 'lucide-react';
import type { PresignFirewallReport } from '@lofi-citadel/sui-engine';
import { simulatePresignFirewallDirect } from '../../lib/liveDataClient';
import { acousticDirector } from '../../engine';
import { useCitadelStore } from '../../stores/useCitadelStore';

/**
 * Glacier Pre-Sign Transaction Blast-Radius Firewall (`PresignFirewallPanel.tsx`).
 *
 * Lets humans today (and autonomous AI agent wallets in the future) paste raw Base64
 * unsigned Sui transaction bytes BEFORE clicking Approve in their wallet. Dry-runs
 * directly on official Sui validators and translates outflows, drains, and net gas
 * into plain English.
 */
export const PresignFirewallPanel: React.FC = () => {
  const networkMode = useCitadelStore((s) => s.networkMode);
  const walletAddress = useCitadelStore((s) => s.walletAddress);
  const [net, setNet] = React.useState<'mainnet' | 'testnet'>(
    networkMode === 'testnet' ? 'testnet' : 'mainnet',
  );
  const [txBytes, setTxBytes] = React.useState('');
  const [sender, setSender] = React.useState(walletAddress ?? '');
  const [busy, setBusy] = React.useState(false);
  const [report, setReport] = React.useState<PresignFirewallReport | null>(null);

  const handleAnalyze = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!txBytes.trim()) return;
    setBusy(true);
    setReport(null);
    acousticDirector.playScanPulse();
    try {
      const res = await simulatePresignFirewallDirect({
        txBytesBase64: txBytes.trim(),
        network: net,
        expectedSender: sender.trim() || null,
      });
      setReport(res);
      if (res.verdict === 'SAFE') acousticDirector.playCrystalChime(0.65);
      else if (res.verdict === 'HIGH_RISK' || res.verdict === 'FAILED') acousticDirector.playUiClick('warn');
      else acousticDirector.playUiClick('soft');
    } finally {
      setBusy(false);
    }
  };

  const toneStyle = !report
    ? null
    : report.verdict === 'SAFE'
      ? { color: 'var(--ok)', bg: 'var(--ok-bg)', Icon: CheckCircle2, label: 'Safe Dry-Run' }
      : report.verdict === 'CAUTION'
        ? { color: 'var(--warn)', bg: 'var(--warn-bg)', Icon: AlertTriangle, label: 'Review Carefully' }
        : { color: 'var(--danger)', bg: 'var(--danger-bg)', Icon: ShieldAlert, label: report.verdict === 'FAILED' ? 'Reverted' : 'High Risk' };

  return (
    <div className="space-y-4 text-xs">
      <div
        className="rounded-xl p-4"
        style={{ background: 'var(--surface-inset)', border: '1px solid var(--line)' }}
      >
        <div className="flex items-start gap-2.5">
          <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0" style={{ color: 'var(--accent)' }} />
          <div className="space-y-1">
            <h4 className="text-[13px] font-semibold" style={{ color: 'var(--text-primary)' }}>
              Test any transaction BEFORE you sign it
            </h4>
            <p className="text-[11.5px] leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
              Paste raw Base64 unsigned Sui transaction bytes from a dApp or AI wallet agent. Glacier dry-runs it directly on Sui validators to reveal every coin leaving or entering your wallet — zero signing, zero custody.
            </p>
          </div>
        </div>
      </div>

      <form onSubmit={handleAnalyze} className="space-y-3">
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-[130px_1fr]">
          <select
            value={net}
            onChange={(e) => setNet(e.target.value as 'mainnet' | 'testnet')}
            aria-label="Simulation network"
            className="h-9 rounded-lg px-3 text-xs outline-none"
            style={{ background: 'var(--surface)', border: '1px solid var(--line-strong)', color: 'var(--text-primary)' }}
          >
            <option value="mainnet">Mainnet</option>
            <option value="testnet">Testnet</option>
          </select>
          <input
            value={sender}
            onChange={(e) => setSender(e.target.value)}
            placeholder="Optional sender 0x wallet address (highlights your exact balance loss)"
            className="tabular-mono h-9 rounded-lg px-3 text-xs outline-none"
            style={{ background: 'var(--surface)', border: '1px solid var(--line-strong)', color: 'var(--text-primary)' }}
          />
        </div>

        <textarea
          value={txBytes}
          onChange={(e) => setTxBytes(e.target.value)}
          rows={5}
          placeholder="Paste Base64 unsigned Sui TransactionData bytes here (e.g. AAACAAgQ...)"
          aria-label="Base64 unsigned transaction bytes"
          className="tabular-mono w-full rounded-lg p-3 text-[11.5px] outline-none transition focus:border-[var(--accent)]"
          style={{ background: 'var(--surface)', border: '1px solid var(--line-strong)', color: 'var(--text-primary)' }}
        />

        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
            Direct validator RPC: <code className="tabular-mono">graphql.{net}.sui.io</code> · zero third-party APIs
          </span>
          <button
            type="submit"
            disabled={busy || !txBytes.trim()}
            className="btn-primary h-9 rounded-lg px-5 text-xs font-semibold disabled:opacity-50"
          >
            {busy ? 'Dry-Running on Sui…' : 'Simulate Blast Radius'}
          </button>
        </div>
      </form>

      {report && toneStyle && (
        <div
          className="space-y-3 rounded-xl p-4"
          style={{ background: 'var(--surface)', border: `1px solid ${toneStyle.color}` }}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span
                className="inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[10.5px] font-semibold"
                style={{ background: toneStyle.bg, color: toneStyle.color }}
              >
                <toneStyle.Icon className="h-3 w-3" />
                {toneStyle.label}
              </span>
              <strong className="text-[13px]" style={{ color: 'var(--text-primary)' }}>
                {report.headline}
              </strong>
            </div>
            <span className="tabular-nums text-[11px]" style={{ color: 'var(--text-muted)' }}>
              {report.latencyMs}ms · Gas {report.netGasSui.toFixed(5)} SUI
            </span>
          </div>

          <ul className="space-y-1 text-[12px]" style={{ color: 'var(--text-secondary)' }}>
            {report.plainEnglish.map((line, i) => (
              <li key={i}>• {line}</li>
            ))}
          </ul>

          {report.balanceDeltas.length > 0 && (
            <div className="divide-y pt-2" style={{ borderColor: 'var(--line)' }}>
              {report.balanceDeltas.map((d, i) => (
                <div key={`${d.owner}-${d.coinType}-${i}`} className="flex flex-wrap items-center justify-between gap-2 py-2 text-[11.5px]">
                  <a
                    href={`https://suiscan.xyz/${report.network}/account/${d.owner}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="tabular-mono inline-flex items-center gap-1 hover:underline"
                    style={{ color: 'var(--accent)' }}
                  >
                    {d.owner.slice(0, 8)}…{d.owner.slice(-6)} <ExternalLink className="h-2.5 w-2.5" />
                  </a>
                  <span
                    className="font-semibold tabular-nums"
                    style={{
                      color: d.direction === 'IN' ? 'var(--ok)' : d.direction === 'OUT' ? 'var(--danger)' : 'var(--text-muted)',
                    }}
                  >
                    {d.amountApprox > 0 ? '+' : ''}{d.amountApprox.toFixed(5)} {d.symbol}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
