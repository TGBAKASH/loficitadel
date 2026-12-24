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
      ? 'var(--danger)'
      : tone === 'aqua'
        ? 'var(--ok)'
        : 'var(--accent)';
  return (
    <div className={className}>
      {(label || showValue) && (
        <div className="mb-1 flex items-center justify-between text-[11px]">
          <span style={{ color: 'var(--text-secondary)' }}>{label}</span>
          {showValue && (
            <span className="tabular-mono" style={{ color: 'var(--text-primary)' }}>
              {Math.round(pct)}%
            </span>
          )}
        </div>
      )}
      <div
        className="h-1.5 w-full overflow-hidden rounded-[2px]"
        style={{ background: 'var(--line)' }}
        role="progressbar"
        aria-valuenow={Math.round(value)}
        aria-valuemin={0}
        aria-valuemax={max}
        aria-label={label ?? 'Progress'}
      >
        <div
          className="h-full rounded-[2px] transition-all duration-200"
          style={{ width: `${pct}%`, background: fill }}
        />
      </div>
    </div>
  );
};

export const SkeletonCard: React.FC<{ lines?: number; className?: string }> = ({
  lines = 3,
  className = '',
}) => (
  <div
    className={`rounded-[6px] p-4 ${className}`}
    style={{ background: 'var(--surface)', border: '1px solid var(--line)' }}
    aria-busy="true"
  >
    <div className="mb-2 h-2.5 w-24 rounded-[3px]" style={{ background: 'var(--line)' }} />
    <div className="mb-3 h-4 w-44 rounded-[3px]" style={{ background: 'var(--line-strong)' }} />
    <div className="space-y-1.5">
      {Array.from({ length: lines }).map((_, idx) => (
        <div
          key={idx}
          className="h-2.5 rounded-[3px]"
          style={{ width: `${92 - idx * 14}%`, background: 'var(--surface-hover)' }}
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
      className="fixed inset-0 z-[88] flex items-center justify-center p-3 sm:p-5"
      style={{ background: 'rgba(10, 12, 16, 0.72)' }}
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label={title}
    >
      <div
        className={`animate-citadel-in max-h-[88vh] w-full overflow-y-auto rounded-[6px] p-4 sm:p-5 ${maxWidthClass}`}
        style={{
          background: 'var(--surface)',
          border: '1px solid var(--line-strong)',
          color: 'var(--text-primary)',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <div
          className="mb-3.5 flex items-start justify-between gap-3 pb-3"
          style={{ borderBottom: '1px solid var(--line)' }}
        >
          <div>
            {eyebrow && (
              <p className="text-[11px] font-medium" style={{ color: 'var(--text-muted)' }}>
                {eyebrow}
              </p>
            )}
            <h2 className="display-heading text-base font-semibold" style={{ color: 'var(--text-primary)' }}>
              {title}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={`Close ${title}`}
            className="rounded-[4px] p-1 transition hover:bg-white/5"
            style={{ border: '1px solid var(--line)', color: 'var(--text-secondary)' }}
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
  const styles: Record<string, { border: string; bg: string; color: string }> = {
    ice: { border: 'var(--line-strong)', bg: 'var(--surface-raised)', color: 'var(--text-primary)' },
    aqua: { border: 'var(--ok)', bg: 'var(--ok-bg)', color: 'var(--ok)' },
    gold: { border: 'var(--accent)', bg: 'var(--accent-soft)', color: 'var(--accent)' },
    rose: { border: 'var(--danger)', bg: 'var(--danger-bg)', color: 'var(--danger)' },
    neutral: { border: 'var(--line)', bg: 'var(--bg)', color: 'var(--text-secondary)' },
  };
  const s = styles[tone] ?? styles.neutral!;
  return (
    <span
      className="tabular-mono inline-flex items-center gap-1.5 rounded-[4px] px-2 py-0.5 text-[10px] font-medium"
      style={{ border: `1px solid ${s.border}`, background: s.bg, color: s.color }}
    >
      {pulse && <span className="h-1.5 w-1.5 rounded-full bg-current" />}
      {label}
    </span>
  );
};
