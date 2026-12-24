import React from 'react';
import { AlertTriangle, CheckCircle2, Loader2, ShieldAlert } from 'lucide-react';

/**
 * Plain-English Post-Process Verdict Summary (`VerdictSummaryCard.tsx`).
 *
 * Used across:
 *   - `Check` (Universal Token/Wallet/URL/Tx Inspector)
 *   - `Squad 3D` (Step N/N Completion Card)
 *   - `Rent Refund` (Simulation Preview & Final Reclaimed Receipt)
 *   - `Clear-Sign Modal` (Confirmed On-Chain Receipt)
 *
 * Rules:
 *   - NEVER shows a yellow warning triangle while loading! Uses a calm blue spinner.
 *   - Zero letter grades (A+, 100/100) — only clear everyday English outcomes.
 */

export type VerdictTone = 'loading' | 'verified' | 'tradeable' | 'caution' | 'risk';

export interface VerdictCheckPill {
  readonly label: string;
  readonly value: string;
  readonly tone: 'ok' | 'warn' | 'risk' | 'neutral';
}

export interface VerdictAction {
  readonly label: string;
  readonly onClick: () => void;
  readonly variant?: 'primary' | 'accent' | 'secondary' | 'ghost';
  readonly icon?: React.ReactNode;
}

export const VerdictSummaryCard: React.FC<{
  tone: VerdictTone;
  badge: string;
  title: string;
  explanation: string;
  pills?: ReadonlyArray<VerdictCheckPill>;
  actions?: ReadonlyArray<VerdictAction>;
  footerNote?: React.ReactNode;
  compact?: boolean;
  className?: string;
}> = ({
  tone,
  badge,
  title,
  explanation,
  pills,
  actions,
  footerNote,
  compact = false,
  className = '',
}) => {
  const palette: Record<VerdictTone, { fg: string; bg: string; border: string }> = {
    loading: { fg: 'var(--accent)', bg: 'var(--accent-soft)', border: 'var(--accent-line)' },
    verified: { fg: 'var(--ok)', bg: 'var(--ok-bg)', border: 'var(--ok)' },
    tradeable: { fg: 'var(--ok)', bg: 'var(--ok-bg)', border: 'var(--ok)' },
    caution: { fg: 'var(--warn)', bg: 'var(--warn-bg)', border: 'var(--warn)' },
    risk: { fg: 'var(--danger)', bg: 'var(--danger-bg)', border: 'var(--danger)' },
  };
  const p = palette[tone];

  const Icon = () => {
    if (tone === 'loading') {
      return <Loader2 className="h-5 w-5 shrink-0 animate-spin" style={{ color: p.fg }} />;
    }
    if (tone === 'verified' || tone === 'tradeable') {
      return (
        <svg viewBox="0 0 24 24" className="h-5 w-5 shrink-0" fill="none" aria-hidden="true">
          <circle cx="12" cy="12" r="10" fill={p.bg} stroke={p.fg} strokeWidth="1.6" />
          <path
            d="M8 12.2l2.6 2.6L16.2 9.2"
            stroke={p.fg}
            strokeWidth="2.1"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      );
    }
    if (tone === 'caution') return <AlertTriangle className="h-5 w-5 shrink-0" style={{ color: p.fg }} />;
    return <ShieldAlert className="h-5 w-5 shrink-0" style={{ color: p.fg }} />;
  };

  return (
    <div
      className={`animate-citadel-in rounded-xl ${compact ? 'p-3.5' : 'p-4 sm:p-5'} ${className}`}
      style={{
        background: 'var(--surface)',
        border: `1px solid ${tone === 'loading' ? 'var(--line-strong)' : p.border}`,
        boxShadow: 'var(--shadow-card)',
      }}
    >
      <div className="flex items-start gap-3">
        <div className="mt-0.5"><Icon /></div>
        <div className="min-w-0 flex-1 space-y-1.5">
          <div className="flex flex-wrap items-center gap-2">
            <span
              className="tabular-mono inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[10px] font-semibold uppercase tracking-[0.04em]"
              style={{ background: p.bg, color: p.fg }}
            >
              {badge}
            </span>
            <h3 className={`font-semibold tracking-[-0.015em] ${compact ? 'text-[14px]' : 'text-[16px]'}`} style={{ color: 'var(--text-primary)' }}>
              {title}
            </h3>
          </div>
          <p className={`leading-relaxed ${compact ? 'text-[12px]' : 'text-[13px]'}`} style={{ color: 'var(--text-secondary)' }}>
            {explanation}
          </p>

          {pills && pills.length > 0 && (
            <div className="flex flex-wrap gap-2 pt-1.5">
              {pills.map((pill) => {
                const pillStyle =
                  pill.tone === 'ok'
                    ? { bg: 'var(--ok-bg)', color: 'var(--ok)', border: 'transparent' }
                    : pill.tone === 'warn'
                      ? { bg: 'var(--warn-bg)', color: 'var(--warn)', border: 'transparent' }
                      : pill.tone === 'risk'
                        ? { bg: 'var(--danger-bg)', color: 'var(--danger)', border: 'transparent' }
                        : { bg: 'var(--surface-inset)', color: 'var(--text-secondary)', border: 'var(--line)' };
                return (
                  <div
                    key={pill.label}
                    className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-[11px]"
                    style={{
                      background: pillStyle.bg,
                      border: `1px solid ${pillStyle.border}`,
                      color: 'var(--text-secondary)',
                    }}
                  >
                    <span className="font-medium">{pill.label}:</span>
                    <span className="font-semibold" style={{ color: pillStyle.color }}>
                      {pill.value}
                    </span>
                  </div>
                );
              })}
            </div>
          )}

          {actions && actions.length > 0 && (
            <div className="flex flex-wrap items-center gap-2 pt-2">
              {actions.map((act) => {
                const cls =
                  act.variant === 'accent'
                    ? 'btn-accent'
                    : act.variant === 'primary'
                      ? 'btn-primary'
                      : act.variant === 'ghost'
                        ? 'btn-ghost'
                        : 'btn-secondary';
                return (
                  <button
                    key={act.label}
                    type="button"
                    onClick={act.onClick}
                    className={`${cls} inline-flex h-8 items-center gap-1.5 px-3 text-[12px]`}
                  >
                    {act.icon}
                    <span>{act.label}</span>
                  </button>
                );
              })}
            </div>
          )}

          {footerNote && (
            <div className="flex items-center gap-1.5 pt-1 text-[11px]" style={{ color: 'var(--text-muted)' }}>
              <CheckCircle2 className="h-3 w-3 shrink-0 opacity-60" />
              <div>{footerNote}</div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
