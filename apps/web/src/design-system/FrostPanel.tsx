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
      className={`${padded ? 'py-2 sm:py-3' : ''} ${className}`}
      style={{
        background: 'transparent',
        borderTop: variant === 'danger' ? `2px solid ${borderColor}` : 'none',
      }}
      {...rest}
    >
      {(title || action) && (
        <header
          className="mb-6 flex flex-wrap items-end justify-between gap-4 pb-5"
          style={{ borderBottom: '1px solid var(--line)' }}
        >
          <div className="min-w-0">
            {title && (
              <h2
                className="font-editorial text-[clamp(1.75rem,3vw,2.5rem)] leading-[1.05]"
                style={{ color: 'var(--text-primary)' }}
              >
                {title}
              </h2>
            )}
            {subtitle && (
              <p className="mt-1.5 max-w-2xl text-[13.5px] leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                {subtitle}
              </p>
            )}
          </div>
          {action && <div className="max-w-full shrink-0">{action}</div>}
        </header>
      )}
      {children}
    </section>
  );
};
