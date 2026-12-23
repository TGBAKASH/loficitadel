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
  ice: 'text-[#38BDF8]',
  aqua: 'text-[#2DD4BF]',
  gold: 'text-[#F59E0B]',
  rose: 'text-[#F43F5E]',
  neutral: 'text-[#EDF4FC]',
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
      ? 'text-[#2DD4BF]'
      : trend === 'down'
        ? 'text-[#F43F5E]'
        : 'text-[#7B95B5]';
  return (
    <div className="rounded-xl border border-[#BADCFF]/10 bg-[#05090F]/45 px-3 py-2.5">
      <div className="flex items-center justify-between gap-2">
        <span className="truncate text-[10px] font-medium uppercase tracking-[0.12em] text-[#7B95B5]">
          {label}
        </span>
        {delta && <span className={`tabular-mono text-[10px] font-medium ${deltaColor}`}>{delta}</span>}
      </div>
      <div className="mt-1 flex items-baseline gap-1.5">
        <span className={`tabular-mono text-lg font-semibold leading-none ${ACCENT_MAP[accent]}`}>
          {value}
        </span>
        {unit && <span className="tabular-mono text-[11px] text-[#7B95B5]">{unit}</span>}
      </div>
      {caption && <p className="mt-1 text-[10px] text-[#7B95B5]">{caption}</p>}
    </div>
  );
};
