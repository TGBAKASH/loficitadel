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
  readonly mobileLabel?: string;
  readonly count?: number | string;
}

export function SlidingTabs<T extends string>({
  tabs,
  value,
  onChange,
  variant = 'pill',
  wrapOnMobile = false,
  mobileGridCols,
  className = '',
  ariaLabel,
}: {
  tabs: ReadonlyArray<SegmentedTabItem<T>>;
  value: T;
  onChange: (id: T) => void;
  variant?: 'pill' | 'underline';
  wrapOnMobile?: boolean;
  mobileGridCols?: 2;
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

  const isUnderline = variant === 'underline';
  const [isMobileNarrow, setIsMobileNarrow] = React.useState(() =>
    typeof window !== 'undefined' ? window.innerWidth < 640 : false,
  );
  React.useEffect(() => {
    if (!wrapOnMobile || typeof window === 'undefined') return;
    const mq = window.matchMedia('(max-width: 639px)');
    const sync = () => setIsMobileNarrow(mq.matches);
    sync();
    mq.addEventListener?.('change', sync);
    return () => mq.removeEventListener?.('change', sync);
  }, [wrapOnMobile]);
  const activeWrapMode = wrapOnMobile && isMobileNarrow;

  const measure = React.useCallback(() => {
    if (activeWrapMode) return;
    const activeEl = btnRefs.current[value];
    if (!activeEl) return;
    setIndicator({
      left: activeEl.offsetLeft,
      width: activeEl.offsetWidth,
      ready: true,
    });
  }, [value, activeWrapMode]);

  React.useLayoutEffect(() => {
    measure();
  }, [measure, tabs.length, activeWrapMode]);

  React.useEffect(() => {
    const el = containerRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => measure());
    ro.observe(el);
    return () => ro.disconnect();
  }, [measure]);

  const useMobileGrid = activeWrapMode && mobileGridCols === 2;

  return (
    <div
      ref={containerRef}
      role="tablist"
      aria-label={ariaLabel}
      className={`relative max-w-full items-center ${
        useMobileGrid
          ? 'grid w-full grid-cols-2 gap-1'
          : activeWrapMode
            ? 'flex flex-wrap gap-0.5'
            : 'inline-flex gap-0.5 overflow-x-auto'
      } ${
        isUnderline ? 'border-b' : 'rounded-[10px] p-1'
      } ${className}`}
      style={
        isUnderline
          ? { borderColor: 'var(--line)' }
          : { background: 'var(--surface-inset)', border: '1px solid var(--line)' }
      }
    >
      {indicator.ready && !activeWrapMode && (
        <span
          aria-hidden="true"
          className={`pointer-events-none absolute ${
            isUnderline
              ? 'bottom-0 h-[2px] rounded-full'
              : 'bottom-1 top-1 rounded-[7px]'
          }`}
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
        const wrapStyle = activeWrapMode
          ? active
            ? isUnderline
              ? { borderBottom: '2px solid var(--accent)', color: 'var(--text-primary)' }
              : {
                  background: 'var(--surface-raised)',
                  border: '1px solid var(--line-ice)',
                  color: 'var(--text-primary)',
                }
            : {
                borderBottom: isUnderline ? '2px solid transparent' : undefined,
                border: isUnderline ? undefined : '1px solid transparent',
                color: 'var(--text-secondary)',
              }
          : { color: active ? 'var(--text-primary)' : 'var(--text-secondary)' };
        return (
          <button
            key={tab.id}
            ref={(el) => { btnRefs.current[tab.id] = el; }}
            role="tab"
            type="button"
            aria-selected={active}
            aria-label={
              activeWrapMode && tab.mobileLabel
                ? tab.count !== undefined
                  ? `${tab.label} ${tab.count}`
                  : tab.label
                : undefined
            }
            onClick={() => {
              acousticDirector.playTabSlide();
              onChange(tab.id);
            }}
            className={`relative z-10 inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap font-medium transition-colors duration-150 ${
              useMobileGrid ? 'w-full justify-center' : ''
            } ${
              isUnderline
                ? 'h-9 px-2.5 text-[12px] sm:px-3 sm:text-[13px]'
                : 'h-8 rounded-[7px] px-2.5 text-[11.5px] sm:h-7 sm:px-3 sm:text-[12px]'
            }`}
            style={wrapStyle}
          >
            <span className="truncate">{activeWrapMode && tab.mobileLabel ? tab.mobileLabel : tab.label}</span>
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
