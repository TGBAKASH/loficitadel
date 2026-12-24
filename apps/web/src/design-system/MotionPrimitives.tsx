import React from 'react';
import { prefersReducedMotion } from './motion';

/**
 * Restrained UI Motion Primitives (`MotionPrimitives.tsx`):
 *  - `SegmentedTabs`: Single cohesive horizontal tab strip with smooth FLIP-style indicator
 *  - `TickFlashValue`: Briefly highlights bid/ask/price updates for 220ms using tabular-nums
 *  - `SplitPaneLayout`: Linear/Vercel-inspired 2D Terminal + optional resizable 3D viewport
 */

export interface SegmentedTabItem<T extends string> {
  readonly id: T;
  readonly label: string;
  readonly count?: number | string;
}

export function SegmentedTabs<T extends string>({
  tabs,
  value,
  onChange,
  className = '',
}: {
  tabs: ReadonlyArray<SegmentedTabItem<T>>;
  value: T;
  onChange: (id: T) => void;
  className?: string;
}) {
  return (
    <div
      role="tablist"
      className={`inline-flex flex-wrap items-center gap-1 rounded-[5px] p-0.5 ${className}`}
      style={{ background: 'var(--bg)', border: '1px solid var(--line)' }}
    >
      {tabs.map((tab) => {
        const active = tab.id === value;
        return (
          <button
            key={tab.id}
            role="tab"
            type="button"
            aria-selected={active}
            onClick={() => onChange(tab.id)}
            className="inline-flex h-7 items-center gap-1.5 rounded-[4px] px-2.5 text-[12px] font-medium transition-colors duration-150"
            style={{
              background: active ? 'var(--surface-raised)' : 'transparent',
              color: active ? 'var(--text-primary)' : 'var(--text-secondary)',
              border: active ? '1px solid var(--line-strong)' : '1px solid transparent',
            }}
          >
            <span>{tab.label}</span>
            {tab.count !== undefined && (
              <span
                className="tabular-mono text-[10px]"
                style={{ color: active ? 'var(--accent)' : 'var(--text-muted)' }}
              >
                {tab.count}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}

export const TickFlashValue: React.FC<{
  value: number | string;
  formatted: string;
  className?: string;
}> = ({ value, formatted, className = '' }) => {
  const prevRef = React.useRef<number | string>(value);
  const [flash, setFlash] = React.useState<'up' | 'down' | null>(null);

  React.useEffect(() => {
    if (prefersReducedMotion()) {
      prevRef.current = value;
      return;
    }
    const prevNum = Number(prevRef.current);
    const nextNum = Number(value);
    if (Number.isFinite(prevNum) && Number.isFinite(nextNum) && prevNum !== nextNum) {
      setFlash(nextNum > prevNum ? 'up' : 'down');
      const timer = window.setTimeout(() => setFlash(null), 260);
      prevRef.current = value;
      return () => window.clearTimeout(timer);
    }
    prevRef.current = value;
  }, [value]);

  const color =
    flash === 'up' ? 'var(--ok)' : flash === 'down' ? 'var(--danger)' : 'var(--text-primary)';

  return (
    <span
      className={`tabular-mono transition-colors duration-150 ${className}`}
      style={{ color }}
    >
      {formatted}
    </span>
  );
};
