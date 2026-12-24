import React from 'react';

export interface TelemetryMetricProps {
  label: string;
  value: string | number;
  unit?: string;
  delta?: string;
  trend?: 'up' | 'down' | 'neutral';
  accent?: 'ice' | 'aqua' | 'gold' | 'rose' | 'neutral';
  caption?: string;
}

const ACCENT_MAP = {
  ice: 'var(--text-primary)',
  aqua: 'var(--ok)',
  gold: 'var(--accent)',
  rose: 'var(--danger)',
  neutral: 'var(--text-primary)',
};

export const TelemetryMetric: React.FC<TelemetryMetricProps> = ({
  label,
  value,
  unit,
  delta,
  trend = 'neutral',
  accent = 'neutral',
  caption,
}) => {
  const deltaColor =
    trend === 'up'
      ? 'var(--ok)'
      : trend === 'down'
        ? 'var(--danger)'
        : 'var(--text-secondary)';
  return (
    <div
      className="rounded-[4px] border px-3.5 py-3"
      style={{ borderColor: 'var(--line)', background: 'var(--bg)' }}
    >
      <div className="flex items-center justify-between gap-2">
        <span className="truncate text-[11px] font-medium" style={{ color: 'var(--text-secondary)' }}>
          {label}
        </span>
        {delta && (
          <span className="tabular-mono text-[10px] font-medium" style={{ color: deltaColor }}>
            {delta}
          </span>
        )}
      </div>
      <div className="mt-1.5 flex items-baseline gap-1.5">
        <span
          className="tabular-mono text-xl font-semibold leading-none tracking-tight"
          style={{ color: ACCENT_MAP[accent] }}
        >
          {value}
        </span>
        {unit && (
          <span className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
            {unit}
          </span>
        )}
      </div>
      {caption && (
        <p className="mt-1 text-[11px]" style={{ color: 'var(--text-muted)' }}>
          {caption}
        </p>
      )}
    </div>
  );
};
