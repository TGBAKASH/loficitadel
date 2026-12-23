import React from 'react';
import { X } from 'lucide-react';

export const ProgressBar: React.FC<{
  value: number;
  max?: number;
  tone?: 'ice' | 'aqua' | 'gold' | 'rose';
  label?: string;
  showValue?: boolean;
  className?: string;
}> = ({ value, max = 100, tone = 'ice', label, showValue = false, className = '' }) => {
  const pct = Math.max(0, Math.min(100, max > 0 ? (value / max) * 100 : 0));
  const fill =
    tone === 'aqua'
      ? 'bg-gradient-to-r from-[#38BDF8] to-[#2DD4BF]'
      : tone === 'gold'
        ? 'bg-gradient-to-r from-[#F59E0B] to-[#FBBF24]'
        : tone === 'rose'
          ? 'bg-gradient-to-r from-[#F43F5E] to-[#FB7185]'
          : 'bg-[#38BDF8]';
  return (
    <div className={className}>
      {(label || showValue) && (
        <div className="mb-1 flex items-center justify-between text-[10px]">
          <span className="text-[#7B95B5]">{label}</span>
          {showValue && (
            <span className="tabular-mono text-[#EDF4FC]">{Math.round(pct)}%</span>
          )}
        </div>
      )}
      <div
        className="h-1.5 w-full overflow-hidden rounded-full bg-white/10"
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
  <div className={`frost-panel rounded-2xl p-4 ${className}`} aria-busy="true">
    <div className="mb-2 h-2.5 w-24 animate-pulse rounded bg-[#38BDF8]/20" />
    <div className="mb-3 h-4 w-44 animate-pulse rounded bg-[#EDF4FC]/15" />
    <div className="space-y-1.5">
      {Array.from({ length: lines }).map((_, idx) => (
        <div
          key={idx}
          className="h-2.5 animate-pulse rounded bg-white/10"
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
      className="fixed inset-0 z-[88] flex items-center justify-center bg-black/72 p-3 backdrop-blur-sm sm:p-5"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label={title}
    >
      <div
        className={`frost-panel-elevated animate-citadel-in max-h-[88vh] w-full overflow-y-auto rounded-2xl p-4 sm:p-5 ${maxWidthClass}`}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-3 flex items-start justify-between gap-3 border-b border-[#BADCFF]/12 pb-3">
          <div>
            {eyebrow && (
              <p className="tabular-mono text-[9px] font-semibold uppercase tracking-[0.16em] text-[#38BDF8]">
                {eyebrow}
              </p>
            )}
            <h2 className="display-heading text-base font-bold text-[#EDF4FC] sm:text-lg">{title}</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={`Close ${title}`}
            className="rounded-lg border border-[#BADCFF]/15 p-1 text-[#7B95B5] transition hover:border-[#38BDF8]/40 hover:text-[#EDF4FC]"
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
    ice: 'border-[#38BDF8]/40 bg-[#38BDF8]/12 text-[#38BDF8]',
    aqua: 'border-[#2DD4BF]/40 bg-[#2DD4BF]/12 text-[#2DD4BF]',
    gold: 'border-[#F59E0B]/40 bg-[#F59E0B]/12 text-[#F59E0B]',
    rose: 'border-[#F43F5E]/45 bg-[#F43F5E]/15 text-[#F43F5E]',
    neutral: 'border-[#BADCFF]/15 bg-white/5 text-[#7B95B5]',
  };
  return (
    <span className={`tabular-mono inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[9px] font-bold uppercase ${styles[tone]}`}>
      {pulse && <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-current" />}
      {label}
    </span>
  );
};
