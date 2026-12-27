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
 * Sleek Bottom-Centered Section Jump Pill (`ElevationRuler.tsx`).
 * Docked cleanly at the bottom-center on desktop so it NEVER overlaps the right-side
 * "Inside the Igloo" card or right-side controls at any viewport width!
 */
export const ElevationRuler: React.FC<{
  activeZone: number;
  stops?: readonly ElevationStop[];
  onJump?: (id: string) => void;
}> = ({ activeZone, stops = DEFAULT_STOPS, onJump }) => {
  return (
    <nav
      aria-label="Page sections"
      className="pointer-events-auto fixed bottom-4 left-1/2 z-30 hidden -translate-x-1/2 items-center gap-1 rounded-full px-2 py-1 shadow-sm md:flex"
      style={{
        background: 'color-mix(in oklab, var(--surface) 88%, transparent)',
        backdropFilter: 'blur(14px)',
        WebkitBackdropFilter: 'blur(14px)',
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
