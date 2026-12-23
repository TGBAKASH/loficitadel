import React from 'react';

export interface FrostPanelProps extends React.HTMLAttributes<HTMLDivElement> {
  eyebrow?: string;
  title?: string;
  subtitle?: string;
  action?: React.ReactNode;
  variant?: 'default' | 'elevated' | 'aqua' | 'gold' | 'danger';
  padded?: boolean;
}

const VARIANT_CLASSES: Record<NonNullable<FrostPanelProps['variant']>, string> = {
  default: 'frost-panel',
  elevated: 'frost-panel-elevated',
  aqua: 'frost-panel border-[#2DD4BF]/30 shadow-[0_18px_50px_rgba(45,212,191,0.08)]',
  gold: 'frost-panel border-[#F59E0B]/35 shadow-[0_18px_50px_rgba(245,158,11,0.09)]',
  danger: 'frost-panel border-[#F43F5E]/40 shadow-[0_18px_50px_rgba(244,63,94,0.1)]',
};

export const FrostPanel: React.FC<FrostPanelProps> = ({
  eyebrow,
  title,
  subtitle,
  action,
  variant = 'default',
  padded = true,
  className = '',
  children,
  ...rest
}) => {
  return (
    <section
      className={`rounded-2xl ${VARIANT_CLASSES[variant]} ${padded ? 'p-4 sm:p-5' : ''} ${className}`}
      {...rest}
    >
      {(eyebrow || title || action) && (
        <header className="mb-3 flex items-start justify-between gap-3">
          <div className="min-w-0">
            {eyebrow && (
              <p className="tabular-mono text-[10px] font-semibold uppercase tracking-[0.16em] text-[#38BDF8]">
                {eyebrow}
              </p>
            )}
            {title && (
              <h2 className="display-heading mt-0.5 text-base font-semibold leading-snug text-[#EDF4FC] sm:text-lg">
                {title}
              </h2>
            )}
            {subtitle && (
              <p className="mt-1 text-xs leading-relaxed text-[#7B95B5]">{subtitle}</p>
            )}
          </div>
          {action && <div className="shrink-0">{action}</div>}
        </header>
      )}
      {children}
    </section>
  );
};
