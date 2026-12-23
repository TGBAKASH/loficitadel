import React from 'react';
import { Globe, Cpu, ShieldCheck, AlertTriangle, X, Droplets } from 'lucide-react';
import type { PtbSimulationReceipt, SupportedLocale, L2BookSnapshot } from '@lofi-citadel/shared-types';
import { LOCALE_META } from '../i18n';
import type { QualityPreset } from '../engine';

export const ModeSwitch: React.FC<{
  mode: 'simple' | 'pro';
  onChange: (mode: 'simple' | 'pro') => void;
  simpleLabel?: string;
  proLabel?: string;
}> = ({ mode, onChange, simpleLabel = 'Simple', proLabel = 'Pro' }) => (
  <div
    className="inline-flex rounded-full border border-[#BADCFF]/15 bg-[#05090F]/70 p-0.5"
    role="group"
    aria-label="Interface Complexity Mode"
  >
    {(['simple', 'pro'] as const).map((item) => (
      <button
        key={item}
        type="button"
        onClick={() => onChange(item)}
        className={`rounded-full px-3 py-1 text-[11px] font-medium transition ${
          mode === item
            ? 'bg-[#38BDF8] text-[#05090F] shadow-sm'
            : 'text-[#7B95B5] hover:text-[#EDF4FC]'
        }`}
      >
        {item === 'simple' ? simpleLabel : proLabel}
      </button>
    ))}
  </div>
);

export const LocaleSwitch: React.FC<{
  locale: SupportedLocale;
  onChange: (locale: SupportedLocale) => void;
}> = ({ locale, onChange }) => {
  const [open, setOpen] = React.useState(false);
  return (
    <div className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="inline-flex items-center gap-1.5 rounded-full border border-[#BADCFF]/15 bg-[#05090F]/70 px-2.5 py-1 text-[11px] font-medium text-[#EDF4FC] transition hover:border-[#38BDF8]/45"
        aria-haspopup="menu"
        aria-expanded={open}
      >
        <Globe className="h-3.5 w-3.5 text-[#38BDF8]" />
        <span>{LOCALE_META[locale].flag}</span>
      </button>
      {open && (
        <div
          role="menu"
          className="frost-panel-elevated animate-citadel-in absolute right-0 top-9 z-50 min-w-[132px] rounded-xl p-1"
        >
          {(['en', 'es', 'zh', 'ko'] as const).map((code) => (
            <button
              key={code}
              role="menuitem"
              type="button"
              onClick={() => {
                onChange(code);
                setOpen(false);
              }}
              className={`flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-xs transition ${
                locale === code
                  ? 'bg-[#38BDF8]/20 text-[#38BDF8]'
                  : 'text-[#EDF4FC] hover:bg-white/5'
              }`}
            >
              <span>{LOCALE_META[code].nativeLabel}</span>
              <span className="tabular-mono text-[10px] opacity-70">{code.toUpperCase()}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
};

export const QualityBadge: React.FC<{
  preset: QualityPreset;
  resolvedTier: string;
  fps: number;
  p95Ms: number;
  onSelect: (preset: QualityPreset) => void;
}> = ({ preset, resolvedTier, fps, p95Ms, onSelect }) => {
  const [open, setOpen] = React.useState(false);
  return (
    <div className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="tabular-mono inline-flex items-center gap-1.5 rounded-full border border-[#BADCFF]/15 bg-[#05090F]/70 px-2.5 py-1 text-[10px] font-medium text-[#EDF4FC] transition hover:border-[#2DD4BF]/45"
        aria-label="Graphics Quality"
      >
        <Cpu className="h-3 w-3 text-[#2DD4BF]" />
        <span className="uppercase">{preset === 'auto' ? `AUTO·${resolvedTier}` : preset}</span>
        {resolvedTier !== '2d' && <span className="text-[#7B95B5]">{fps}fps</span>}
      </button>
      {open && (
        <div className="frost-panel-elevated animate-citadel-in absolute right-0 top-9 z-50 min-w-[164px] rounded-xl p-1.5">
          <div className="tabular-mono mb-1 flex justify-between px-2 text-[10px] text-[#7B95B5]">
            <span>p95 frame</span>
            <span>{p95Ms} ms</span>
          </div>
          {(['auto', 'ultra', 'balanced', 'smooth', '2d'] as const).map((p) => (
            <button
              key={p}
              type="button"
              onClick={() => {
                onSelect(p);
                setOpen(false);
              }}
              className={`flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-xs uppercase transition ${
                preset === p
                  ? 'bg-[#2DD4BF]/20 text-[#2DD4BF]'
                  : 'text-[#EDF4FC] hover:bg-white/5'
              }`}
            >
              <span>{p === '2d' ? '2D Fallback' : p}</span>
              {preset === p && <span className="h-1.5 w-1.5 rounded-full bg-[#2DD4BF]" />}
            </button>
          ))}
        </div>
      )}
    </div>
  );
};

export const TxDryRunDrawer: React.FC<{
  receipt: PtbSimulationReceipt | null;
  onClose: () => void;
  onConfirm?: () => void;
  confirmLabel?: string;
}> = ({ receipt, onClose, onConfirm, confirmLabel = 'Approve Simulation' }) => {
  if (!receipt) return null;
  return (
    <div className="fixed inset-0 z-[70] flex justify-end bg-black/55 backdrop-blur-sm">
      <div className="frost-panel-elevated animate-citadel-in flex h-full w-full max-w-md flex-col p-6">
        <div className="flex items-start justify-between border-b border-[#BADCFF]/12 pb-4">
          <div>
            <p className="tabular-mono text-[10px] font-semibold uppercase tracking-[0.16em] text-[#2DD4BF]">
              Pre-Execution Balance-Diff Firewall
            </p>
            <h3 className="display-heading mt-1 text-xl font-semibold text-[#EDF4FC]">
              Transaction Dry-Run Receipt
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-[#7B95B5] hover:bg-white/10 hover:text-[#EDF4FC]"
            aria-label="Close drawer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-4 flex-1 space-y-4 overflow-y-auto pr-1">
          <div className="flex items-center gap-2 rounded-xl border border-[#2DD4BF]/25 bg-[#2DD4BF]/10 px-3.5 py-2.5 text-xs text-[#EDF4FC]">
            <ShieldCheck className="h-4 w-4 shrink-0 text-[#2DD4BF]" />
            <span>
              {receipt.success
                ? 'Simulation succeeded cleanly — zero custody keys leave your device.'
                : receipt.errorSummary ?? 'Simulation detected issues.'}
            </span>
          </div>

          <div>
            <p className="mb-2 text-[11px] font-medium uppercase tracking-[0.12em] text-[#7B95B5]">
              Expected Balance Changes
            </p>
            <div className="space-y-2">
              {receipt.balanceChanges.map((bc, idx) => (
                <div
                  key={`${bc.symbol}-${idx}`}
                  className="flex items-center justify-between rounded-xl border border-[#BADCFF]/10 bg-[#05090F]/55 px-3.5 py-2.5"
                >
                  <div>
                    <p className="text-xs font-semibold text-[#EDF4FC]">{bc.symbol}</p>
                    {bc.usdEstimate !== undefined && (
                      <p className="tabular-mono text-[10px] text-[#7B95B5]">~${bc.usdEstimate.toFixed(2)} USD</p>
                    )}
                  </div>
                  <span
                    className={`tabular-mono text-xs font-semibold ${
                      bc.isInflow ? 'text-[#2DD4BF]' : 'text-[#F59E0B]'
                    }`}
                  >
                    {bc.deltaFormatted}
                  </span>
                </div>
              ))}
            </div>
          </div>

          {receipt.waterDonationSui > 0 && (
            <div className="flex items-center gap-3 rounded-xl border border-[#38BDF8]/30 bg-[#38BDF8]/10 px-3.5 py-3">
              <Droplets className="h-5 w-5 text-[#2DD4BF]" />
              <div>
                <p className="text-xs font-semibold text-[#EDF4FC]">
                  ~{receipt.estimatedLitersFunded.toLocaleString()} L Clean Water Funded
                </p>
                <p className="tabular-mono text-[10px] text-[#7B95B5]">
                  Routed atomically ({receipt.waterDonationSui} SUI) to Lofi Foundation 0xb1a9…69c
                </p>
              </div>
            </div>
          )}

          <div className="grid grid-cols-3 gap-2">
            <div className="rounded-lg border border-[#BADCFF]/10 bg-[#05090F]/45 p-2.5 text-center">
              <p className="text-[10px] text-[#7B95B5]">Created</p>
              <p className="tabular-mono text-sm font-semibold text-[#EDF4FC]">{receipt.createdObjects}</p>
            </div>
            <div className="rounded-lg border border-[#BADCFF]/10 bg-[#05090F]/45 p-2.5 text-center">
              <p className="text-[10px] text-[#7B95B5]">Mutated</p>
              <p className="tabular-mono text-sm font-semibold text-[#EDF4FC]">{receipt.mutatedObjects}</p>
            </div>
            <div className="rounded-lg border border-[#BADCFF]/10 bg-[#05090F]/45 p-2.5 text-center">
              <p className="text-[10px] text-[#7B95B5]">Gas Est.</p>
              <p className="tabular-mono text-sm font-semibold text-[#38BDF8]">{receipt.totalGasSui} SUI</p>
            </div>
          </div>

          {receipt.riskWarnings.length > 0 && (
            <div className="space-y-1.5 rounded-xl border border-[#F59E0B]/35 bg-[#F59E0B]/10 p-3">
              {receipt.riskWarnings.map((w, i) => (
                <p key={i} className="flex items-start gap-2 text-xs text-[#F59E0B]">
                  <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                  <span>{w}</span>
                </p>
              ))}
            </div>
          )}
        </div>

        <div className="mt-4 flex gap-2 border-t border-[#BADCFF]/12 pt-4">
          <button
            type="button"
            onClick={onClose}
            className="flex-1 rounded-xl border border-[#BADCFF]/20 px-4 py-2.5 text-xs font-medium text-[#EDF4FC] transition hover:bg-white/5"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={!receipt.success}
            onClick={() => {
              onConfirm?.();
              onClose();
            }}
            className="flex-1 rounded-xl bg-[#38BDF8] px-4 py-2.5 text-xs font-semibold text-[#05090F] transition hover:bg-[#7DD3FC] disabled:opacity-40"
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
};

export const SparklineChart: React.FC<{
  values: readonly number[];
  color?: string;
  height?: number;
  label?: string;
}> = ({ values, color = '#38BDF8', height = 56, label }) => {
  const safe = values.length >= 2 ? values : [0, 0];
  const min = Math.min(...safe);
  const max = Math.max(...safe);
  const span = Math.max(1e-6, max - min);
  const width = 280;
  const points = safe
    .map((v, i) => {
      const x = (i / Math.max(1, safe.length - 1)) * width;
      const y = height - 4 - ((v - min) / span) * (height - 8);
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');
  const areaPoints = `0,${height} ${points} ${width},${height}`;

  return (
    <div>
      {label && <p className="mb-1 text-[10px] uppercase tracking-[0.12em] text-[#7B95B5]">{label}</p>}
      <svg viewBox={`0 0 ${width} ${height}`} className="w-full overflow-visible" style={{ height }}>
        <polygon points={areaPoints} fill={color} fillOpacity="0.14" />
        <polyline points={points} fill="none" stroke={color} strokeWidth="1.8" strokeLinejoin="round" />
      </svg>
    </div>
  );
};

export const DepthTable2D: React.FC<{ book: L2BookSnapshot; rows?: number }> = ({ book, rows = 8 }) => {
  const maxQty = Math.max(
    1,
    ...book.bids.slice(0, rows).map((b) => b.cumulativeQty),
    ...book.asks.slice(0, rows).map((a) => a.cumulativeQty),
  );
  return (
    <div className="grid grid-cols-2 gap-3 text-[11px]">
      <div>
        <div className="tabular-mono mb-1 flex justify-between text-[10px] uppercase text-[#7B95B5]">
          <span>Bid Qty</span>
          <span>Price</span>
        </div>
        <div className="space-y-1">
          {book.bids.slice(0, rows).map((b) => (
            <div key={`b-${b.price}`} className="relative flex justify-between overflow-hidden rounded px-2 py-0.5">
              <div
                className="absolute inset-y-0 right-0 bg-[#2DD4BF]/18"
                style={{ width: `${(b.cumulativeQty / maxQty) * 100}%` }}
              />
              <span className="tabular-mono relative text-[#EDF4FC]">{b.quantity.toLocaleString()}</span>
              <span className="tabular-mono relative text-[#2DD4BF]">{b.price.toFixed(5)}</span>
            </div>
          ))}
        </div>
      </div>
      <div>
        <div className="tabular-mono mb-1 flex justify-between text-[10px] uppercase text-[#7B95B5]">
          <span>Price</span>
          <span>Ask Qty</span>
        </div>
        <div className="space-y-1">
          {book.asks.slice(0, rows).map((a) => (
            <div key={`a-${a.price}`} className="relative flex justify-between overflow-hidden rounded px-2 py-0.5">
              <div
                className="absolute inset-y-0 left-0 bg-[#F59E0B]/18"
                style={{ width: `${(a.cumulativeQty / maxQty) * 100}%` }}
              />
              <span className="tabular-mono relative text-[#F59E0B]">{a.price.toFixed(5)}</span>
              <span className="tabular-mono relative text-[#EDF4FC]">{a.quantity.toLocaleString()}</span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};
