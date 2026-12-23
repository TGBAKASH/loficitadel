import React from 'react';

export interface RadialGaugeProps {
  value: number;
  label: string;
  sublabel?: string;
  badge?: string;
  size?: number;
  strokeWidth?: number;
  accent?: string;
}

export const RadialGauge: React.FC<RadialGaugeProps> = ({
  value,
  label,
  sublabel,
  badge,
  size = 104,
  strokeWidth = 7,
  accent,
}) => {
  const clamped = Math.max(0, Math.min(100, value));
  const radius = (size - strokeWidth) * 0.5;
  const circumference = 2 * Math.PI * radius;
  const offset = circumference * (1 - clamped / 100);
  const stroke =
    accent ?? (clamped >= 85 ? '#2DD4BF' : clamped >= 65 ? '#38BDF8' : clamped >= 45 ? '#F59E0B' : '#F43F5E');

  return (
    <div className="inline-flex flex-col items-center gap-1.5">
      <div className="relative" style={{ width: size, height: size }}>
        <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="-rotate-90">
          <circle
            cx={size / 2}
            cy={size / 2}
            r={radius}
            fill="none"
            stroke="rgba(186,220,255,0.12)"
            strokeWidth={strokeWidth}
          />
          <circle
            cx={size / 2}
            cy={size / 2}
            r={radius}
            fill="none"
            stroke={stroke}
            strokeWidth={strokeWidth}
            strokeDasharray={circumference}
            strokeDashoffset={offset}
            strokeLinecap="round"
            style={{ transition: 'stroke-dashoffset 0.5s cubic-bezier(0.22,1,0.36,1)' }}
          />
        </svg>
        <div className="absolute inset-0 flex flex-col items-center justify-center">
          <span className="tabular-mono text-xl font-bold text-[#EDF4FC]">
            {badge ?? Math.round(clamped)}
          </span>
          {badge && <span className="tabular-mono text-[10px] text-[#7B95B5]">{Math.round(clamped)}/100</span>}
        </div>
      </div>
      <div className="text-center">
        <p className="text-xs font-medium text-[#EDF4FC]">{label}</p>
        {sublabel && <p className="text-[10px] text-[#7B95B5]">{sublabel}</p>}
      </div>
    </div>
  );
};
