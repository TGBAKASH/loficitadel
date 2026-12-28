import React from 'react';

export interface ElevationStop {
  readonly id: string;
  readonly meters: string;
  readonly label: string;
  readonly progress: number;
}

const DEFAULT_STOPS: readonly ElevationStop[] = [
  { id: 'ridge', meters: '', label: 'Search', progress: 0 },
  { id: 'shelf', meters: '', label: 'Overview', progress: 0.28 },
  { id: 'table', meters: '', label: 'All Coins', progress: 0.60 },
  { id: 'fjord', meters: '', label: 'Tools', progress: 0.94 },
];

/**
 * In-Flow Section Jump Bar (`ElevationRuler.tsx`).
 *
 * Rendered cleanly inside the page flow (never `fixed` over MARKET OVERVIEW cards)
 * so there is guaranteed `0px` overlap at `1280×720`, `1440×900`, and `390×844`.
 */
export const ElevationRuler: React.FC<{
  activeZone: number;
  stops?: readonly ElevationStop[];
  onJump?: (id: string) => void;
}> = ({ activeZone, stops = DEFAULT_STOPS, onJump }) => {
  return (
    <nav
      aria-label="Page sections"
      className="mx-auto my-2 flex w-fit max-w-full flex-wrap items-center justify-center gap-1 rounded-full px-2 py-1"
      style={{
        background: 'color-mix(in oklab, var(--surface) 92%, transparent)',
        backdropFilter: 'blur(12px)',
        WebkitBackdropFilter: 'blur(12px)',
        border: '1px solid var(--line-strong)',
      }}
    >
      {stops.map((stop, idx) => {
        const isCurrent = idx === activeZone;
        return (
          <button
            key={stop.id}
            type="button"
            onClick={() => onJump?.(stop.id)}
            aria-current={isCurrent ? 'location' : undefined}
            className="flex items-center gap-1.5 rounded-full px-3 py-1 text-[11px] font-medium transition-colors"
            style={{
              color: isCurrent ? 'var(--btn-fg)' : 'var(--text-secondary)',
              background: isCurrent ? 'var(--btn-bg)' : 'transparent',
            }}
          >
            <span>{stop.label}</span>
          </button>
        );
      })}
    </nav>
  );
};
