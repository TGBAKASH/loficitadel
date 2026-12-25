import React from 'react';
import { AlertTriangle, CheckCircle2, Loader2, ShieldAlert } from 'lucide-react';

/**
 * Plain-English Post-Process Verdict Specimen (`VerdictSummaryCard.tsx`).
 *
 * Zero rounded SaaS box soup & zero pastel pill chips:
 *   - Thin architectural left accent rule (`2px`) indicating outcome
 *   - Editorial serif heading + single clear plain-English summary
 *   - Vertical 1px hairline columns for key findings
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
  const palette: Record<VerdictTone, { fg: string; accentBar: string }> = {
    loading: { fg: 'var(--accent)', accentBar: 'var(--accent)' },
    verified: { fg: 'var(--ok)', accentBar: 'var(--ok)' },
    tradeable: { fg: 'var(--ok)', accentBar: 'var(--hearth-amber)' },
    caution: { fg: 'var(--warn)', accentBar: 'var(--hearth-amber)' },
    risk: { fg: 'var(--danger)', accentBar: 'var(--danger)' },
  };
  const p = palette[tone];

  const Icon = () => {
    if (tone === 'loading') {
      return <Loader2 className="h-4 w-4 shrink-0 animate-spin" style={{ color: p.fg }} />;
    }
    if (tone === 'verified' || tone === 'tradeable') {
      return <CheckCircle2 className="h-4 w-4 shrink-0" style={{ color: p.fg }} />;
    }
    if (tone === 'caution') return <AlertTriangle className="h-4 w-4 shrink-0" style={{ color: p.fg }} />;
    return <ShieldAlert className="h-4 w-4 shrink-0" style={{ color: p.fg }} />;
  };

  return (
    <div
      className={`animate-citadel-in border-l-2 ${compact ? 'px-3.5 py-3 backdrop-blur-md' : 'py-2 pl-5 pr-1'} ${className}`}
      style={{
        borderLeftColor: p.accentBar,
        background: compact ? 'rgba(7, 16, 29, 0.84)' : 'transparent',
        borderRadius: compact ? '3px' : '0px',
        color: compact ? '#f1f5fa' : undefined,
      }}
    >
      <div className="space-y-2.5">
        <div className="flex flex-wrap items-center gap-2.5">
          <Icon />
          <span
            className="text-[10.5px] font-semibold uppercase tracking-[0.14em]"
            style={{ color: compact && tone !== 'risk' ? '#e59a3c' : p.fg }}
          >
            {badge}
          </span>
          <span className="h-3 w-px" style={{ background: compact ? 'rgba(255,255,255,0.2)' : 'var(--line-strong)' }} aria-hidden="true" />
          <h3
            className={`font-editorial leading-none ${compact ? 'text-[20px]' : 'text-[26px]'}`}
            style={{ color: compact ? '#f6f8fb' : 'var(--text-primary)' }}
          >
            {title}
          </h3>
        </div>

        <p
          className={`max-w-3xl leading-relaxed ${compact ? 'text-[12px]' : 'text-[13.5px]'}`}
          style={{ color: compact ? '#b8cade' : 'var(--text-secondary)' }}
        >
          {explanation}
        </p>

        {pills && pills.length > 0 && (
          <dl
            className="grid grid-cols-1 gap-2 border-y py-2.5 sm:flex sm:flex-wrap sm:gap-0 sm:divide-x sm:py-0"
            style={{ borderColor: compact ? 'rgba(255,255,255,0.14)' : 'var(--line)' }}
          >
            {pills.map((pill) => {
              const color =
                pill.tone === 'ok'
                  ? 'var(--ok)'
                  : pill.tone === 'warn'
                    ? 'var(--hearth-amber)'
                    : pill.tone === 'risk'
                      ? 'var(--danger)'
                      : compact
                        ? '#f1f5fa'
                        : 'var(--text-primary)';
              return (
                <div
                  key={pill.label}
                  className="flex items-baseline justify-between gap-3 sm:block sm:min-w-[120px] sm:px-4 sm:py-2 sm:first:pl-0 sm:last:pr-0"
                  style={{ borderColor: compact ? 'rgba(255,255,255,0.14)' : 'var(--line)' }}
                >
                  <dt className="text-[10px] font-semibold uppercase tracking-[0.11em]" style={{ color: compact ? '#8ea4bc' : 'var(--text-muted)' }}>
                    {pill.label}
                  </dt>
                  <dd className="text-[13px] font-semibold tabular-nums sm:mt-0.5" style={{ color }}>
                    {pill.value}
                  </dd>
                </div>
              );
            })}
          </dl>
        )}

        {actions && actions.length > 0 && (
          <div className="flex flex-wrap items-center gap-2 pt-1">
            {actions.map((act) => {
              const cls =
                act.variant === 'accent'
                  ? compact ? 'btn-hearth' : 'btn-primary'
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
                  className={`${cls} inline-flex h-8 items-center gap-1.5 px-3.5 text-[12px]`}
                  style={
                    compact && (act.variant === 'secondary' || act.variant === 'ghost')
                      ? { color: '#f1f5fa', borderColor: 'rgba(188,214,236,0.28)' }
                      : undefined
                  }
                >
                  {act.icon}
                  <span>{act.label}</span>
                </button>
              );
            })}
          </div>
        )}

        {footerNote && (
          <div className="flex items-center gap-1.5 pt-1 text-[11px]" style={{ color: compact ? '#8ea4bc' : 'var(--text-muted)' }}>
            <CheckCircle2 className="h-3 w-3 shrink-0 opacity-70" />
            <div>{footerNote}</div>
          </div>
        )}
      </div>
    </div>
  );
};
