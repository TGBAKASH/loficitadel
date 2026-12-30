import React from 'react';

/**
 * GLACIER Editorial & Architectural Primitives (`EditorialPrimitives.tsx`).
 *
 * Replaces SaaS rounded-card boxes with Scandinavian open-sheet composition:
 *   - Instrument Serif display headings
 *   - 1px ice hairlines instead of nested card borders
 *   - Warm Igloo Hearth Amber strictly for real-cash / live-verified focal signals
 *   - Zero pastel pill soup
 */

export const ArchitecturalMasthead: React.FC<{
  kicker?: string;
  elevation?: string;
  title: React.ReactNode;
  description?: React.ReactNode;
  action?: React.ReactNode;
  className?: string;
}> = ({ kicker, elevation, title, description, action, className = '' }) => (
  <header
    className={`flex flex-wrap items-end justify-between gap-6 border-b pb-6 ${className}`}
    style={{ borderColor: 'var(--line)' }}
  >
    <div className="min-w-0 max-w-3xl space-y-2">
      {(kicker || elevation) && (
        <div className="flex flex-wrap items-center gap-3">
          {kicker && <span className="eyebrow-label">{kicker}</span>}
          {elevation && (
            <span
              className="tabular-mono text-[10.5px] tracking-[0.06em]"
              style={{ color: 'var(--hearth-amber)' }}
            >
              {elevation}
            </span>
          )}
        </div>
      )}
      <h1
        className="font-editorial text-[clamp(2rem,3.6vw,3.1rem)] leading-[1.03]"
        style={{ color: 'var(--text-primary)' }}
      >
        {title}
      </h1>
      {description && (
        <p
          className="max-w-2xl text-[13.5px] leading-relaxed"
          style={{ color: 'var(--text-secondary)' }}
        >
          {description}
        </p>
      )}
    </div>
    {action && <div className="shrink-0">{action}</div>}
  </header>
);

export const IceDivider: React.FC<{
  label?: string;
  elevation?: string;
  className?: string;
}> = ({ label, elevation, className = '' }) => (
  <div className={`flex items-center gap-4 py-1 ${className}`}>
    {label && <span className="eyebrow-label shrink-0">{label}</span>}
    <span className="h-px flex-1" style={{ background: 'var(--line)' }} />
    {elevation && (
      <span className="tabular-mono shrink-0 text-[10px]" style={{ color: 'var(--text-muted)' }}>
        {elevation}
      </span>
    )}
  </div>
);

/**
 * Thermal Core Liquidity Bar (`ThermalCoreBar`):
 * Instantly distinguishes **Real Withdrawable Cash** (Warm Igloo Amber) from
 * **Paper Token Side / Hollow Depth** (Frosted Cold Ice).
 */
export const ThermalCoreBar: React.FC<{
  realCashPct: number;
  realLabel: string;
  paperLabel: string;
  className?: string;
}> = ({ realCashPct, realLabel, paperLabel, className = '' }) => {
  const clamped = Math.max(0, Math.min(100, Number.isFinite(realCashPct) ? realCashPct : 0));
  const thinRisk = clamped > 0 && clamped < 25;
  return (
    <div className={`space-y-2 ${className}`}>
      <div className="flex items-baseline justify-between gap-4 text-[11.5px]">
        <span className="inline-flex items-center gap-2 font-medium" style={{ color: 'var(--text-primary)' }}>
          <span
            className="inline-block h-2 w-2 rounded-[1px]"
            style={{ background: thinRisk ? 'var(--danger)' : 'var(--hearth-amber)' }}
          />
          {realLabel}
        </span>
        <span className="tabular-nums" style={{ color: 'var(--text-muted)' }}>
          {paperLabel}
        </span>
      </div>
      <div
        className="relative h-2 w-full overflow-hidden rounded-[1px]"
        style={{ background: 'var(--surface-inset)', border: '1px solid var(--line)' }}
        role="img"
        aria-label={`${clamped.toFixed(0)}% real withdrawable cash`}
      >
        <div
          className="bar-grow h-full"
          style={{
            width: `${Math.max(clamped > 0 ? 3 : 0, clamped)}%`,
            background: thinRisk
              ? 'linear-gradient(90deg, var(--danger), #d85a72)'
              : 'linear-gradient(90deg, var(--hearth-amber), var(--hearth-amber-bright))',
          }}
        />
      </div>
      <div className="flex items-center justify-between text-[10.5px]" style={{ color: 'var(--text-muted)' }}>
        <span className="tabular-nums">
          {clamped.toFixed(0)}% real cash backing
        </span>
        <span>
          {thinRisk ? 'Thin exit — mostly paper side' : clamped >= 40 ? 'Balanced pool backing' : 'Monitor liquidity ratio'}
        </span>
      </div>
    </div>
  );
};

/**
 * HairlineLedger — open architectural key-value / metric strip divided by vertical 1px hairlines.
 */
export const HairlineLedger: React.FC<{
  items: ReadonlyArray<{
    readonly label: string;
    readonly value: React.ReactNode;
    readonly tone?: 'default' | 'ok' | 'warn' | 'danger' | 'amber';
    readonly hint?: string;
  }>;
  className?: string;
}> = ({ items, className = '' }) => (
  <dl
    className={`grid grid-cols-2 divide-y border-y sm:flex sm:divide-x sm:divide-y-0 ${className}`}
    style={{ borderColor: 'var(--line)' }}
  >
    {items.map((it) => {
      const color =
        it.tone === 'ok'
          ? 'var(--ok)'
          : it.tone === 'warn'
            ? 'var(--warn)'
            : it.tone === 'danger'
              ? 'var(--danger)'
              : it.tone === 'amber'
                ? 'var(--hearth-amber)'
                : 'var(--text-primary)';
      return (
        <div
          key={it.label}
          className="min-w-0 flex-1 px-0 py-3.5 sm:px-5 sm:first:pl-0 sm:last:pr-0"
          style={{ borderColor: 'var(--line)' }}
        >
          <dt className="eyebrow-label">{it.label}</dt>
          <dd className="mt-1.5 text-[15px] font-semibold tabular-nums" style={{ color }}>
            {it.value}
            {it.hint && (
              <span className="mt-0.5 block text-[11px] font-normal" style={{ color: 'var(--text-muted)' }}>
                {it.hint}
              </span>
            )}
          </dd>
        </div>
      );
    })}
  </dl>
);

export const ChamferButton: React.FC<
  React.ButtonHTMLAttributes<HTMLButtonElement> & {
    variant?: 'primary' | 'secondary' | 'hearth' | 'ghost';
  }
> = ({ variant = 'primary', className = '', children, ...rest }) => {
  const cls =
    variant === 'hearth'
      ? 'btn-hearth'
      : variant === 'secondary'
        ? 'btn-secondary'
        : variant === 'ghost'
          ? 'btn-ghost'
          : 'btn-primary';
  return (
    <button
      type="button"
      className={`${cls} inline-flex items-center justify-center gap-2 px-4 py-2 text-[12.5px] ${className}`}
      {...rest}
    >
      {children}
    </button>
  );
};

export const HearthCallout: React.FC<{
  title: string;
  eyebrow?: string;
  children: React.ReactNode;
  className?: string;
}> = ({ title, eyebrow, children, className = '' }) => (
  <aside
    className={`border-l-2 py-1 pl-4 sm:pl-5 ${className}`}
    style={{ borderColor: 'var(--hearth-amber)' }}
  >
    {eyebrow && (
      <p className="eyebrow-label mb-1" style={{ color: 'var(--hearth-amber)' }}>
        {eyebrow}
      </p>
    )}
    <h3 className="font-editorial text-[22px] leading-snug" style={{ color: 'var(--text-primary)' }}>
      {title}
    </h3>
    <div className="mt-2 text-[13px] leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
      {children}
    </div>
  </aside>
);
