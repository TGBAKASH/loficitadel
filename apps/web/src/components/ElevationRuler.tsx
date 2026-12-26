import React from 'react';

export interface ElevationStop {
  readonly id: string;
  readonly meters: string;
  readonly label: string;
  readonly progress: number;
}

const DEFAULT_STOPS: readonly ElevationStop[] = [
  { id: 'ridge', meters: '0m', label: 'Sunlit Ridge', progress: 0 },
  { id: 'shelf', meters: '-60m', label: 'Ice Shelf', progress: 0.28 },
  { id: 'table', meters: '-130m', label: 'Ledger', progress: 0.60 },
  { id: 'fjord', meters: '-240m', label: 'Twilight Hearth', progress: 0.94 },
];

/**
 * Slim architectural elevation ruler docked on the right margin of Home.
 * Track bar, sliding diamond thumb, and live `-240m` meter readout all run directly
 * off `--sy` via our spring scroll engine (zero per-frame React re-renders!).
 */
export const ElevationRuler: React.FC<{
  activeZone: number;
  stops?: readonly ElevationStop[];
  onJump?: (id: string) => void;
}> = ({ activeZone, stops = DEFAULT_STOPS, onJump }) => {
  const isDuskZone = activeZone >= 2;
  const zoneLabel = activeZone >= 3 ? 'Dusk' : activeZone >= 2 ? 'Ledger' : activeZone >= 1 ? 'Shelf' : 'Sunlit';

  return (
    <aside
      aria-label="Glacier elevation depth"
      className="pointer-events-none fixed right-3 top-1/2 z-30 hidden -translate-y-1/2 flex-col items-end gap-3 xl:flex"
    >
      <div
        id="glacier-depth-meter"
        className="tabular-mono text-[10px] tracking-[0.06em] transition-colors duration-300"
        style={{ color: isDuskZone ? 'var(--hearth-amber)' : 'var(--text-muted)' }}
      >
        0m
      </div>

      <div className="pointer-events-auto relative flex h-44 w-5 flex-col items-end justify-between py-0.5">
        <div
          className="absolute right-[3px] top-0 h-full w-px"
          style={{ background: 'var(--line-strong)' }}
          aria-hidden="true"
        />
        <div
          className="absolute right-[2.5px] top-0 h-full w-[2px] origin-top"
          style={{
            transform: 'scaleY(var(--sy, 0))',
            background: 'linear-gradient(180deg, var(--accent) 0%, var(--hearth-amber) 100%)',
            willChange: 'transform',
          }}
          aria-hidden="true"
        />
        {/* Live gliding diamond thumb locked directly to spring-smoothed --sy */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute right-[-0.5px] top-[-4px] z-20 h-2.5 w-2.5 rounded-[1px]"
          style={{
            transform: 'translate3d(0, calc(var(--sy, 0) * 176px), 0) rotate(45deg)',
            background: isDuskZone ? 'var(--hearth-amber)' : 'var(--accent)',
            boxShadow: isDuskZone ? '0 0 12px rgba(229,154,60,0.65)' : '0 0 10px rgba(124,196,223,0.45)',
            willChange: 'transform',
            transition: 'background-color 280ms ease, box-shadow 280ms ease',
          }}
        />
        {stops.map((stop, idx) => {
          const isCurrent = idx === activeZone;
          return (
            <button
              key={stop.id}
              type="button"
              onClick={() => onJump?.(stop.id)}
              title={`${stop.meters} · ${stop.label}`}
              aria-label={`Jump to ${stop.label} (${stop.meters})`}
              className="group relative z-10 flex items-center gap-2 focus-visible:outline-none"
            >
              <span
                className="pointer-events-none whitespace-nowrap text-[10px] tracking-[0.04em] opacity-0 transition-opacity duration-150 group-hover:opacity-100"
                style={{ color: isCurrent ? 'var(--text-primary)' : 'var(--text-muted)' }}
              >
                {stop.label}
              </span>
              <span
                className="block rounded-[1px] transition-all duration-200"
                style={{
                  width: isCurrent ? '6px' : '5px',
                  height: '2px',
                  background: isCurrent
                    ? isDuskZone
                      ? 'var(--hearth-amber)'
                      : 'var(--accent)'
                    : 'var(--line-strong)',
                }}
              />
            </button>
          );
        })}
      </div>

      <div
        className="text-[9.5px] font-medium uppercase tracking-[0.12em] transition-colors duration-300"
        style={{ color: isDuskZone ? 'var(--hearth-amber)' : 'var(--text-muted)' }}
      >
        {zoneLabel}
      </div>
    </aside>
  );
};
