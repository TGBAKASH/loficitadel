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
      ? 'bg-[#B05C74]'
      : tone === 'aqua'
        ? 'bg-[#3D7672]'
        : 'bg-[#4D7EAF]';
  return (
    <div className={className}>
      {(label || showValue) && (
        <div className="mb-1 flex items-center justify-between text-[11px]">
          <span className="text-[#43505C]">{label}</span>
          {showValue && (
            <span className="tabular-mono text-[#1B2430]">{Math.round(pct)}%</span>
          )}
        </div>
      )}
      <div
        className="h-1.5 w-full overflow-hidden rounded-full bg-[#D4CFC2]"
        role="progressbar"
        aria-valuenow={Math.round(value)}
        aria-valuemin={0}
        aria-valuemax={max}
        aria-label={label ?? 'Progress'}
      >
        <div
          className={`h-full rounded-full transition-all duration-200 ${fill}`}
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
  <div className={`frost-panel rounded-[10px] p-4 ${className}`} aria-busy="true">
    <div className="mb-2 h-2.5 w-24 rounded bg-[#D4CFC2]" />
    <div className="mb-3 h-4 w-44 rounded bg-[#D4CFC2]" />
    <div className="space-y-1.5">
      {Array.from({ length: lines }).map((_, idx) => (
        <div
          key={idx}
          className="h-2.5 rounded bg-[#EDE8DC]"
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
      className="fixed inset-0 z-[88] flex items-center justify-center bg-[#1B2430]/45 p-3 sm:p-5"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label={title}
    >
      <div
        className={`frost-panel-elevated animate-citadel-in max-h-[88vh] w-full overflow-y-auto rounded-[10px] p-4 sm:p-5 ${maxWidthClass}`}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-3.5 flex items-start justify-between gap-3 border-b border-[#D4CFC2] pb-3">
          <div>
            {eyebrow && (
              <p className="text-[11px] font-medium text-[#5E6A75]">
                {eyebrow}
              </p>
            )}
            <h2 className="display-heading text-base font-semibold text-[#1B2430]">{title}</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={`Close ${title}`}
            className="rounded-md border border-[#D4CFC2] p-1 text-[#43505C] transition hover:border-[#8D959C] hover:text-[#1B2430]"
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
    ice: 'border-[#D4CFC2] bg-[#EDE8DC] text-[#1B2430]',
    aqua: 'border-[#3D7672]/30 bg-[#3D7672]/10 text-[#2F6663]',
    gold: 'border-[#4D7EAF]/30 bg-[#4D7EAF]/10 text-[#305780]',
    rose: 'border-[#B05C74]/35 bg-[#B05C74]/10 text-[#8B3850]',
    neutral: 'border-[#D4CFC2] bg-[#F7F4EC] text-[#43505C]',
  };
  return (
    <span className={`tabular-mono inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 text-[10px] font-medium ${styles[tone]}`}>
      {pulse && <span className="h-1.5 w-1.5 rounded-full bg-current" />}
      {label}
    </span>
  );
};
