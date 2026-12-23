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
      ? 'bg-[#FB7185]'
      : tone === 'aqua'
        ? 'bg-[#2DD4BF]'
        : 'bg-gradient-to-r from-[#2DD4BF] to-[#B6F92B]';
  return (
    <div className={className}>
      {(label || showValue) && (
        <div className="mb-1 flex items-center justify-between text-[11px]">
          <span className="text-[#8FB2B4]">{label}</span>
          {showValue && (
            <span className="tabular-mono text-[#EEF5F2]">{Math.round(pct)}%</span>
          )}
        </div>
      )}
      <div
        className="h-1.5 w-full overflow-hidden rounded-full bg-[#06191F]"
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
    <div className="mb-2 h-2.5 w-24 animate-pulse rounded bg-[#16424B]" />
    <div className="mb-3 h-4 w-44 animate-pulse rounded bg-[#16424B]" />
    <div className="space-y-1.5">
      {Array.from({ length: lines }).map((_, idx) => (
        <div
          key={idx}
          className="h-2.5 animate-pulse rounded bg-[#0F313A]"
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
        <div className="mb-3.5 flex items-start justify-between gap-3 border-b border-[#16424B] pb-3">
          <div>
            {eyebrow && (
              <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-[#B6F92B]">
                {eyebrow}
              </p>
            )}
            <h2 className="display-heading text-base font-semibold text-[#EEF5F2] sm:text-lg">{title}</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={`Close ${title}`}
            className="rounded-lg border border-[#16424B] p-1 text-[#8FB2B4] transition hover:border-[#B6F92B]/50 hover:text-[#EEF5F2]"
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
    ice: 'border-[#1E5660] bg-[#0B2D35] text-[#EEF5F2]',
    aqua: 'border-[#2DD4BF]/40 bg-[#0B2E2F] text-[#2DD4BF]',
    gold: 'border-[#B6F92B]/40 bg-[#142F17] text-[#B6F92B]',
    rose: 'border-[#FB7185]/40 bg-[#2C131C] text-[#FB7185]',
    neutral: 'border-[#16424B] bg-[#092329] text-[#8FB2B4]',
  };
  return (
    <span className={`tabular-mono inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[10px] font-medium ${styles[tone]}`}>
      {pulse && <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-current" />}
      {label}
    </span>
  );
};
