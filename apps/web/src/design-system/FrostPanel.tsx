import React from 'react';

export interface FrostPanelProps extends React.HTMLAttributes<HTMLDivElement> {
  eyebrow?: string;
  title?: string;
  subtitle?: string;
  action?: React.ReactNode;
  variant?: 'default' | 'elevated' | 'aqua' | 'gold' | 'danger';
  padded?: boolean;
}

export const FrostPanel: React.FC<FrostPanelProps> = ({
  title,
  subtitle,
  action,
  variant = 'default',
  padded = true,
  className = '',
  children,
  ...rest
}) => {
  const borderColor = variant === 'danger' ? 'var(--danger)' : 'var(--line)';
  return (
    <section
      className={`${padded ? 'p-5 sm:p-6' : ''} ${className}`}
      style={{
        background: 'var(--surface)',
        border: `1px solid ${borderColor}`,
        borderRadius: '6px',
      }}
      {...rest}
    >
      {(title || action) && (
        <header
          className="mb-5 flex flex-wrap items-baseline justify-between gap-3 pb-4"
          style={{ borderBottom: '1px solid var(--line)' }}
        >
          <div className="min-w-0">
            {title && (
              <h2
                className="display-heading text-[20px] font-medium leading-tight tracking-[-0.02em]"
                style={{ color: 'var(--text-primary)' }}
              >
                {title}
              </h2>
            )}
            {subtitle && (
              <p className="mt-1 max-w-2xl text-[13px] leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                {subtitle}
              </p>
            )}
          </div>
          {action && <div className="shrink-0">{action}</div>}
        </header>
      )}
      {children}
    </section>
  );
};
