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
  aqua: 'frost-panel border-[#D4CFC2]',
  gold: 'frost-panel border-[#4D7EAF]/35',
  danger: 'frost-panel border-[#B05C74]/40',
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
      className={`rounded-[10px] ${VARIANT_CLASSES[variant]} ${padded ? 'p-4 sm:p-5' : ''} ${className}`}
      {...rest}
    >
      {(eyebrow || title || action) && (
        <header className="mb-3.5 flex items-start justify-between gap-3">
          <div className="min-w-0">
            {eyebrow && (
              <p className="text-[11px] font-medium text-[#5E6A75]">
                {eyebrow}
              </p>
            )}
            {title && (
              <h2 className="display-heading mt-0.5 text-[15px] font-semibold leading-snug text-[#1B2430]">
                {title}
              </h2>
            )}
            {subtitle && (
              <p className="mt-1 text-xs leading-relaxed text-[#43505C]">{subtitle}</p>
            )}
          </div>
          {action && <div className="shrink-0">{action}</div>}
        </header>
      )}
      {children}
    </section>
  );
};
