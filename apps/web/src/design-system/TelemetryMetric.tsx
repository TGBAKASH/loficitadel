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
  ice: 'text-[#1B2430]',
  aqua: 'text-[#3D7672]',
  gold: 'text-[#4D7EAF]',
  rose: 'text-[#8B3850]',
  neutral: 'text-[#1B2430]',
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
      ? 'text-[#3D7672]'
      : trend === 'down'
        ? 'text-[#8B3850]'
        : 'text-[#43505C]';
  return (
    <div className="rounded-lg border border-[#D4CFC2] bg-[#F7F4EC] px-3.5 py-3">
      <div className="flex items-center justify-between gap-2">
        <span className="truncate text-[11px] font-medium text-[#43505C]">
          {label}
        </span>
        {delta && <span className={`tabular-mono text-[10px] font-medium ${deltaColor}`}>{delta}</span>}
      </div>
      <div className="mt-1.5 flex items-baseline gap-1.5">
        <span className={`tabular-mono text-xl font-semibold leading-none tracking-tight ${ACCENT_MAP[accent]}`}>
          {value}
        </span>
        {unit && <span className="text-[11px] text-[#5E6A75]">{unit}</span>}
      </div>
      {caption && <p className="mt-1 text-[11px] text-[#5E6A75]">{caption}</p>}
    </div>
  );
};
