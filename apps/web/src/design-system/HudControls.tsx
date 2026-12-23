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
    className="inline-flex rounded-md border border-[#D4CFC2] bg-[#F7F4EC] p-0.5"
    role="group"
    aria-label="Interface Complexity Mode"
  >
    {(['simple', 'pro'] as const).map((item) => (
      <button
        key={item}
        type="button"
        onClick={() => onChange(item)}
        className={`rounded-[5px] px-2.5 py-1 text-[11px] font-medium transition ${
          mode === item
            ? 'bg-[#D4CFC2] text-[#1B2430]'
            : 'text-[#43505C] hover:text-[#1B2430]'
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
        className="inline-flex h-8 items-center gap-1.5 rounded-md border border-[#D4CFC2] bg-[#FFFDF7] px-2.5 text-[11px] font-medium text-[#1B2430] transition hover:border-[#8D959C]"
        aria-haspopup="menu"
        aria-expanded={open}
      >
        <Globe className="h-3.5 w-3.5 text-[#43505C]" />
        <span>{LOCALE_META[locale].flag}</span>
      </button>
      {open && (
        <div
          role="menu"
          className="frost-panel-elevated animate-citadel-in absolute right-0 top-9 z-50 min-w-[136px] rounded-lg p-1"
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
              className={`flex w-full items-center justify-between rounded-md px-2.5 py-1.5 text-xs transition ${
                locale === code
                  ? 'bg-[#D4CFC2] text-[#1B2430]'
                  : 'text-[#43505C] hover:bg-[#E5DFD2] hover:text-[#1B2430]'
              }`}
            >
              <span>{LOCALE_META[code].nativeLabel}</span>
              <span className="tabular-mono text-[10px] opacity-75">{code.toUpperCase()}</span>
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
        className="tabular-mono inline-flex h-8 items-center gap-1.5 rounded-md border border-[#D4CFC2] bg-[#FFFDF7] px-2.5 text-[10px] font-medium text-[#1B2430] transition hover:border-[#8D959C]"
        aria-label="Graphics Quality"
      >
        <Cpu className="h-3 w-3 text-[#43505C]" />
        <span className="uppercase">{preset === 'auto' ? `AUTO·${resolvedTier}` : preset}</span>
        {resolvedTier !== '2d' && <span className="text-[#43505C]">{fps}fps</span>}
      </button>
      {open && (
        <div className="frost-panel-elevated animate-citadel-in absolute right-0 top-9 z-50 min-w-[164px] rounded-lg p-1.5">
          <div className="tabular-mono mb-1 flex justify-between px-2 text-[10px] text-[#5E6A75]">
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
              className={`flex w-full items-center justify-between rounded-md px-2.5 py-1.5 text-xs uppercase transition ${
                preset === p
                  ? 'bg-[#D4CFC2] text-[#1B2430]'
                  : 'text-[#43505C] hover:bg-[#E5DFD2] hover:text-[#1B2430]'
              }`}
            >
              <span>{p === '2d' ? '2D Fallback' : p}</span>
              {preset === p && <span className="h-1.5 w-1.5 rounded-full bg-[#4D7EAF]" />}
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
    <div className="fixed inset-0 z-[70] flex justify-end bg-[#1B2430]/45">
      <div className="frost-panel-elevated animate-citadel-in flex h-full w-full max-w-md flex-col p-6">
        <div className="flex items-start justify-between border-b border-[#D4CFC2] pb-4">
          <div>
            <p className="text-[11px] font-medium text-[#5E6A75]">
              Pre-Execution Balance-Diff Firewall
            </p>
            <h3 className="display-heading mt-1 text-lg font-semibold text-[#1B2430]">
              Transaction Dry-Run Receipt
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-md p-1.5 text-[#43505C] hover:bg-[#D4CFC2] hover:text-[#1B2430]"
            aria-label="Close drawer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-4 flex-1 space-y-4 overflow-y-auto pr-1">
          <div className="flex items-center gap-2 rounded-lg border border-[#D4CFC2] bg-[#F7F4EC] px-3.5 py-2.5 text-xs text-[#1B2430]">
            <ShieldCheck className="h-4 w-4 shrink-0 text-[#3D7672]" />
            <span>
              {receipt.success
                ? 'Simulation succeeded cleanly — zero custody keys leave your device.'
                : receipt.errorSummary ?? 'Simulation detected issues.'}
            </span>
          </div>

          <div>
            <p className="mb-2 text-[11px] font-medium text-[#5E6A75]">
              Expected Balance Changes
            </p>
            <div className="divide-y divide-[#D4CFC2] rounded-lg border border-[#D4CFC2] bg-[#F7F4EC]">
              {receipt.balanceChanges.map((bc, idx) => (
                <div
                  key={`${bc.symbol}-${idx}`}
                  className="flex items-center justify-between px-3.5 py-2.5"
                >
                  <div>
                    <p className="text-xs font-medium text-[#1B2430]">{bc.symbol}</p>
                    {bc.usdEstimate !== undefined && (
                      <p className="tabular-mono text-[10px] text-[#5E6A75]">~${bc.usdEstimate.toFixed(2)} USD</p>
                    )}
                  </div>
                  <span
                    className={`tabular-mono text-xs font-medium ${
                      bc.isInflow ? 'text-[#3D7672]' : 'text-[#1B2430]'
                    }`}
                  >
                    {bc.deltaFormatted}
                  </span>
                </div>
              ))}
            </div>
          </div>

          {receipt.waterDonationSui > 0 && (
            <div className="flex items-center gap-3 rounded-lg border border-[#D4CFC2] bg-[#F7F4EC] px-3.5 py-3">
              <Droplets className="h-4 w-4 text-[#4D7EAF]" />
              <div>
                <p className="text-xs font-medium text-[#1B2430]">
                  ~{receipt.estimatedLitersFunded.toLocaleString()} L Clean Water Funded
                </p>
                <p className="tabular-mono text-[10px] text-[#5E6A75]">
                  Routed atomically ({receipt.waterDonationSui} SUI) to Lofi Foundation 0xb1a9…69c
                </p>
              </div>
            </div>
          )}

          <div className="grid grid-cols-3 divide-x divide-[#D4CFC2] rounded-lg border border-[#D4CFC2] bg-[#F7F4EC]">
            <div className="p-2.5 text-center">
              <p className="text-[10px] text-[#5E6A75]">Created</p>
              <p className="tabular-mono text-sm font-semibold text-[#1B2430]">{receipt.createdObjects}</p>
            </div>
            <div className="p-2.5 text-center">
              <p className="text-[10px] text-[#5E6A75]">Mutated</p>
              <p className="tabular-mono text-sm font-semibold text-[#1B2430]">{receipt.mutatedObjects}</p>
            </div>
            <div className="p-2.5 text-center">
              <p className="text-[10px] text-[#5E6A75]">Gas Est.</p>
              <p className="tabular-mono text-sm font-semibold text-[#1B2430]">{receipt.totalGasSui} SUI</p>
            </div>
          </div>

          {receipt.riskWarnings.length > 0 && (
            <div className="space-y-1.5 rounded-lg border border-[#A5844A]/35 bg-[#A5844A]/10 p-3">
              {receipt.riskWarnings.map((w, i) => (
                <p key={i} className="flex items-start gap-2 text-xs text-[#7A5E2A]">
                  <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                  <span>{w}</span>
                </p>
              ))}
            </div>
          )}
        </div>

        <div className="mt-4 flex gap-2 border-t border-[#D4CFC2] pt-4">
          <button
            type="button"
            onClick={onClose}
            className="btn-secondary flex-1 rounded-md px-4 py-2 text-xs font-medium"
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
            className="btn-primary flex-1 rounded-md px-4 py-2 text-xs font-semibold disabled:opacity-40"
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
}> = ({ values, color = '#4D7EAF', height = 56, label }) => {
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
      {label && <p className="mb-1 text-[11px] font-medium text-[#5E6A75]">{label}</p>}
      <svg viewBox={`0 0 ${width} ${height}`} className="w-full overflow-visible" style={{ height }}>
        <polygon points={areaPoints} fill={color} fillOpacity="0.1" />
        <polyline points={points} fill="none" stroke={color} strokeWidth="1.5" strokeLinejoin="round" />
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
        <div className="tabular-mono mb-1 flex justify-between text-[10px] uppercase text-[#5E6A75]">
          <span>Bid Qty</span>
          <span>Price</span>
        </div>
        <div className="space-y-0.5">
          {book.bids.slice(0, rows).map((b) => (
            <div key={`b-${b.price}`} className="relative flex justify-between overflow-hidden rounded px-2 py-0.5">
              <div
                className="absolute inset-y-0 right-0 bg-[#3D7672]/14"
                style={{ width: `${(b.cumulativeQty / maxQty) * 100}%` }}
              />
              <span className="tabular-mono relative text-[#1B2430]">{b.quantity.toLocaleString()}</span>
              <span className="tabular-mono relative text-[#3D7672]">{b.price.toFixed(5)}</span>
            </div>
          ))}
        </div>
      </div>
      <div>
        <div className="tabular-mono mb-1 flex justify-between text-[10px] uppercase text-[#5E6A75]">
          <span>Price</span>
          <span>Ask Qty</span>
        </div>
        <div className="space-y-0.5">
          {book.asks.slice(0, rows).map((a) => (
            <div key={`a-${a.price}`} className="relative flex justify-between overflow-hidden rounded px-2 py-0.5">
              <div
                className="absolute inset-y-0 left-0 bg-[#B05C74]/14"
                style={{ width: `${(a.cumulativeQty / maxQty) * 100}%` }}
              />
              <span className="tabular-mono relative text-[#8B3850]">{a.price.toFixed(5)}</span>
              <span className="tabular-mono relative text-[#1B2430]">{a.quantity.toLocaleString()}</span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};
