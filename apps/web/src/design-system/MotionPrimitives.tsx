import React from 'react';
import { acousticDirector } from '../engine/AcousticDirector';
import { prefersReducedMotion } from './motion';

/**
 * Restrained UI Motion Primitives (`MotionPrimitives.tsx`):
 *  - `SlidingTabs`: Spring-gliding active pill/underline tab bar measured via ResizeObserver
 *  - `SegmentedTabs`: Accessible segmented control backed by smooth sliding highlight
 *  - `TickFlashValue`: Briefly highlights bid/ask/price updates for 260ms using tabular-nums
 */

export interface SegmentedTabItem<T extends string> {
  readonly id: T;
  readonly label: string;
  readonly count?: number | string;
}

export function SlidingTabs<T extends string>({
  tabs,
  value,
  onChange,
  variant = 'pill',
  className = '',
  ariaLabel,
}: {
  tabs: ReadonlyArray<SegmentedTabItem<T>>;
  value: T;
  onChange: (id: T) => void;
  variant?: 'pill' | 'underline';
  className?: string;
  ariaLabel?: string;
}) {
  const containerRef = React.useRef<HTMLDivElement>(null);
  const btnRefs = React.useRef<Record<string, HTMLButtonElement | null>>({});
  const [indicator, setIndicator] = React.useState<{ left: number; width: number; ready: boolean }>({
    left: 0,
    width: 0,
    ready: false,
  });

  const measure = React.useCallback(() => {
    const activeEl = btnRefs.current[value];
    if (!activeEl) return;
    setIndicator({
      left: activeEl.offsetLeft,
      width: activeEl.offsetWidth,
      ready: true,
    });
  }, [value]);

  React.useLayoutEffect(() => {
    measure();
  }, [measure, tabs.length]);

  React.useEffect(() => {
    const el = containerRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => measure());
    ro.observe(el);
    return () => ro.disconnect();
  }, [measure]);

  const isUnderline = variant === 'underline';

  return (
    <div
      ref={containerRef}
      role="tablist"
      aria-label={ariaLabel}
      className={`relative inline-flex max-w-full items-center gap-0.5 overflow-x-auto ${
        isUnderline ? 'border-b' : 'rounded-[10px] p-1'
      } ${className}`}
      style={
        isUnderline
          ? { borderColor: 'var(--line)' }
          : { background: 'var(--surface-inset)', border: '1px solid var(--line)' }
      }
    >
      {indicator.ready && (
        <span
          aria-hidden="true"
          className={
            isUnderline
              ? 'pointer-events-none absolute bottom-0 h-[2px] rounded-full'
              : 'pointer-events-none absolute bottom-1 top-1 rounded-[7px]'
          }
          style={{
            left: 0,
            width: `${indicator.width}px`,
            transform: `translate3d(${indicator.left}px, 0, 0)`,
            background: isUnderline ? 'var(--accent)' : 'var(--surface-raised)',
            boxShadow: isUnderline
              ? '0 0 12px rgba(124, 196, 223, 0.42)'
              : '0 2px 8px -2px rgba(15, 23, 42, 0.16), inset 0 1px 0 rgba(255, 255, 255, 0.18)',
            border: isUnderline ? 'none' : '1px solid var(--line-ice)',
            transition: prefersReducedMotion()
              ? 'none'
              : 'transform 360ms cubic-bezier(0.22, 1, 0.36, 1), width 360ms cubic-bezier(0.22, 1, 0.36, 1)',
            willChange: 'transform, width',
          }}
        />
      )}
      {tabs.map((tab) => {
        const active = tab.id === value;
        return (
          <button
            key={tab.id}
            ref={(el) => { btnRefs.current[tab.id] = el; }}
            role="tab"
            type="button"
            aria-selected={active}
            onClick={() => {
              acousticDirector.playTabSlide();
              onChange(tab.id);
            }}
            className={`relative z-10 inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap font-medium transition-colors duration-150 ${
              isUnderline ? 'h-9 px-3 text-[13px]' : 'h-7 rounded-[7px] px-3 text-[12px]'
            }`}
            style={{
              color: active ? 'var(--text-primary)' : 'var(--text-secondary)',
            }}
          >
            <span>{tab.label}</span>
            {tab.count !== undefined && (
              <span
                className="tabular-mono rounded-full px-1.5 py-0.5 text-[10px] leading-none"
                style={{
                  background: active ? 'var(--accent-soft)' : 'transparent',
                  color: active ? 'var(--accent)' : 'var(--text-muted)',
                }}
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
  return <SlidingTabs tabs={tabs} value={value} onChange={onChange} variant="pill" className={className} />;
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
