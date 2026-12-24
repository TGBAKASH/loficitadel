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
    accent ?? (clamped >= 85 ? 'var(--ok)' : clamped >= 65 ? 'var(--accent)' : clamped >= 45 ? 'var(--warn)' : 'var(--danger)');

  return (
    <div className="inline-flex flex-col items-center gap-1.5">
      <div className="relative" style={{ width: size, height: size }}>
        <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="-rotate-90">
          <circle
            cx={size / 2}
            cy={size / 2}
            r={radius}
            fill="none"
            stroke="var(--line)"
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
          <span className="tabular-mono text-xl font-bold" style={{ color: 'var(--text-primary)' }}>
            {badge ?? Math.round(clamped)}
          </span>
          {badge && <span className="tabular-mono text-[10px]" style={{ color: 'var(--text-muted)' }}>{Math.round(clamped)}/100</span>}
        </div>
      </div>
      <div className="text-center">
        <p className="text-xs font-medium" style={{ color: 'var(--text-primary)' }}>{label}</p>
        {sublabel && <p className="text-[10px]" style={{ color: 'var(--text-muted)' }}>{sublabel}</p>}
      </div>
    </div>
  );
};
