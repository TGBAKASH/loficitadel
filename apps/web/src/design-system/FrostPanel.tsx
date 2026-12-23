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
  aqua: 'frost-panel border-[#3A4D41]',
  gold: 'frost-panel border-[#4D3E24]',
  danger: 'frost-panel border-[#592C2C]',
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
      className={`rounded-xl ${VARIANT_CLASSES[variant]} ${padded ? 'p-4 sm:p-5' : ''} ${className}`}
      {...rest}
    >
      {(eyebrow || title || action) && (
        <header className="mb-3.5 flex items-start justify-between gap-3">
          <div className="min-w-0">
            {eyebrow && (
              <p className="text-[10px] font-medium uppercase tracking-[0.14em] text-[#D4A84F]">
                {eyebrow}
              </p>
            )}
            {title && (
              <h2 className="display-heading mt-0.5 text-[15px] font-semibold leading-snug text-[#F3EFE6] sm:text-base">
                {title}
              </h2>
            )}
            {subtitle && (
              <p className="mt-1 text-xs leading-relaxed text-[#958B7B]">{subtitle}</p>
            )}
          </div>
          {action && <div className="shrink-0">{action}</div>}
        </header>
      )}
      {children}
    </section>
  );
};
