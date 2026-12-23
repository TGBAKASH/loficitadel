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
  ice: 'text-[#EEF5F2]',
  aqua: 'text-[#2DD4BF]',
  gold: 'text-[#B6F92B]',
  rose: 'text-[#FB7185]',
  neutral: 'text-[#EEF5F2]',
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
      ? 'text-[#B6F92B]'
      : trend === 'down'
        ? 'text-[#FB7185]'
        : 'text-[#8FB2B4]';
  return (
    <div className="rounded-xl border border-[#16424B] bg-[#06191F] px-3.5 py-3 transition hover:border-[#235E6B]">
      <div className="flex items-center justify-between gap-2">
        <span className="truncate text-[11px] font-medium text-[#8FB2B4]">
          {label}
        </span>
        {delta && <span className={`tabular-mono text-[10px] font-medium ${deltaColor}`}>{delta}</span>}
      </div>
      <div className="mt-1.5 flex items-baseline gap-1.5">
        <span className={`tabular-mono text-xl font-semibold leading-none tracking-tight ${ACCENT_MAP[accent]}`}>
          {value}
        </span>
        {unit && <span className="text-[11px] text-[#8FB2B4]">{unit}</span>}
      </div>
      {caption && <p className="mt-1 text-[10px] text-[#8FB2B4]">{caption}</p>}
    </div>
  );
};
