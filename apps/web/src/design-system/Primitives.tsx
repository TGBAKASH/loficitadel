import React from 'react';
import { X } from 'lucide-react';

export const ProgressBar: React.FC<{
  value: number;
  max?: number;
  tone?: 'ice' | 'aqua' | 'gold' | 'rose';
  label?: string;
  showValue?: boolean;
  className?: string;
}> = ({ value, max = 100, tone = 'gold', label, showValue = false, className = '' }) => {
  const pct = Math.max(0, Math.min(100, max > 0 ? (value / max) * 100 : 0));
  const fill =
    tone === 'rose'
      ? 'bg-[#D95F5F]'
      : tone === 'aqua'
        ? 'bg-[#4FAE7B]'
        : 'bg-gradient-to-r from-[#A67F31] to-[#E8C474]';
  return (
    <div className={className}>
      {(label || showValue) && (
        <div className="mb-1 flex items-center justify-between text-[11px]">
          <span className="text-[#958B7B]">{label}</span>
          {showValue && (
            <span className="tabular-mono text-[#F3EFE6]">{Math.round(pct)}%</span>
          )}
        </div>
      )}
      <div
        className="h-1.5 w-full overflow-hidden rounded-full bg-[#241F18]"
        role="progressbar"
        aria-valuenow={Math.round(value)}
        aria-valuemin={0}
        aria-valuemax={max}
        aria-label={label ?? 'Progress'}
      >
        <div
          className={`h-full rounded-full transition-all duration-300 ${fill}`}
          style={{ width: `${pct}%` }}
        />
      </div>
    </div>
  );
};

export const SkeletonCard: React.FC<{ lines?: number; className?: string }> = ({
  lines = 3,
  className = '',
}) => (
  <div className={`frost-panel rounded-xl p-4 ${className}`} aria-busy="true">
    <div className="mb-2 h-2.5 w-24 animate-pulse rounded bg-[#2A241C]" />
    <div className="mb-3 h-4 w-44 animate-pulse rounded bg-[#2A241C]" />
    <div className="space-y-1.5">
      {Array.from({ length: lines }).map((_, idx) => (
        <div
          key={idx}
          className="h-2.5 animate-pulse rounded bg-[#1E1A14]"
          style={{ width: `${92 - idx * 14}%` }}
        />
      ))}
    </div>
  </div>
);

export const ModalShell: React.FC<{
  open: boolean;
  title: string;
  eyebrow?: string;
  onClose: () => void;
  maxWidthClass?: string;
  children: React.ReactNode;
}> = ({ open, title, eyebrow, onClose, maxWidthClass = 'max-w-lg', children }) => {
  React.useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;
  return (
    <div
      className="fixed inset-0 z-[88] flex items-center justify-center bg-black/75 p-3 sm:p-5"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label={title}
    >
      <div
        className={`frost-panel-elevated animate-citadel-in max-h-[88vh] w-full overflow-y-auto rounded-xl p-4 sm:p-5 ${maxWidthClass}`}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-3.5 flex items-start justify-between gap-3 border-b border-[#2A241C] pb-3">
          <div>
            {eyebrow && (
              <p className="text-[10px] font-medium uppercase tracking-[0.14em] text-[#D4A84F]">
                {eyebrow}
              </p>
            )}
            <h2 className="display-heading text-base font-semibold text-[#F3EFE6] sm:text-lg">{title}</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={`Close ${title}`}
            className="rounded-lg border border-[#2A241C] p-1 text-[#958B7B] transition hover:border-[#4A3C24] hover:text-[#F3EFE6]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
};

export const StatusChip: React.FC<{
  label: string;
  tone?: 'ice' | 'aqua' | 'gold' | 'rose' | 'neutral';
  pulse?: boolean;
}> = ({ label, tone = 'neutral', pulse = false }) => {
  const styles = {
    ice: 'border-[#3A3227] bg-[#1A1610] text-[#E8C474]',
    aqua: 'border-[#2E4638] bg-[#111E17] text-[#4FAE7B]',
    gold: 'border-[#4A3C24] bg-[#211A0E] text-[#E8C474]',
    rose: 'border-[#592C2C] bg-[#241212] text-[#D95F5F]',
    neutral: 'border-[#2A241C] bg-[#15120E] text-[#958B7B]',
  };
  return (
    <span className={`tabular-mono inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[10px] font-medium ${styles[tone]}`}>
      {pulse && <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-current" />}
      {label}
    </span>
  );
};
