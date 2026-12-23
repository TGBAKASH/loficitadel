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
  ice: 'text-[#F3EFE6]',
  aqua: 'text-[#E8C474]',
  gold: 'text-[#D4A84F]',
  rose: 'text-[#D95F5F]',
  neutral: 'text-[#F3EFE6]',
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
      ? 'text-[#4FAE7B]'
      : trend === 'down'
        ? 'text-[#D95F5F]'
        : 'text-[#958B7B]';
  return (
    <div className="rounded-xl border border-[#2A241C] bg-[#100E0B] px-3.5 py-3">
      <div className="flex items-center justify-between gap-2">
        <span className="truncate text-[11px] font-medium text-[#958B7B]">
          {label}
        </span>
        {delta && <span className={`tabular-mono text-[10px] font-medium ${deltaColor}`}>{delta}</span>}
      </div>
      <div className="mt-1.5 flex items-baseline gap-1.5">
        <span className={`tabular-mono text-xl font-semibold leading-none tracking-tight ${ACCENT_MAP[accent]}`}>
          {value}
        </span>
        {unit && <span className="text-[11px] text-[#958B7B]">{unit}</span>}
      </div>
      {caption && <p className="mt-1 text-[10px] text-[#958B7B]">{caption}</p>}
    </div>
  );
};
