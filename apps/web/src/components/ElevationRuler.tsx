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
 * Slim architectural elevation ruler docked on the right margin of scrollable views.
 * Tracks `--dusk-t` (0m Sunlit Arctic Snow -> -240m Deep Twilight Arctic Dusk) and
 * jumps directly to any section when clicked.
 */
export const ElevationRuler: React.FC<{
  progress: number;
  stops?: readonly ElevationStop[];
  onJump?: (id: string) => void;
}> = ({ progress, stops = DEFAULT_STOPS, onJump }) => {
  const clamped = Math.max(0, Math.min(1, progress));
  const activeStop = stops.reduce((best, s) =>
    Math.abs(s.progress - clamped) < Math.abs(best.progress - clamped) ? s : best,
  stops[0]!);
  const metersVal = Math.round(clamped * -240);

  return (
    <aside
      aria-label="Glacier elevation depth"
      className="pointer-events-none fixed right-3 top-1/2 z-30 hidden -translate-y-1/2 flex-col items-end gap-3 xl:flex"
    >
      <div
        className="tabular-mono text-[10px] tracking-[0.06em]"
        style={{ color: clamped > 0.55 ? 'var(--hearth-amber)' : 'var(--text-muted)' }}
      >
        {metersVal === 0 ? '0m' : `${metersVal}m`}
      </div>

      <div className="pointer-events-auto relative flex h-44 w-5 flex-col items-end justify-between py-0.5">
        <div
          className="absolute right-[3px] top-0 h-full w-px"
          style={{ background: 'var(--line-strong)' }}
          aria-hidden="true"
        />
        <div
          className="absolute right-[2.5px] top-0 w-[2px] origin-top transition-transform duration-150"
          style={{
            height: '100%',
            transform: `scaleY(${Math.max(0.04, clamped)})`,
            background: 'linear-gradient(180deg, var(--accent) 0%, var(--hearth-amber) 100%)',
          }}
          aria-hidden="true"
        />
        {stops.map((stop) => {
          const isCurrent = stop.id === activeStop.id;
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
                className="block rounded-[1px] transition-all duration-150"
                style={{
                  width: isCurrent ? '8px' : '5px',
                  height: isCurrent ? '8px' : '2px',
                  background: isCurrent
                    ? clamped > 0.55
                      ? 'var(--hearth-amber)'
                      : 'var(--accent)'
                    : 'var(--line-strong)',
                  transform: isCurrent ? 'rotate(45deg)' : undefined,
                }}
              />
            </button>
          );
        })}
      </div>

      <div
        className="text-[9.5px] font-medium uppercase tracking-[0.12em]"
        style={{ color: 'var(--text-muted)' }}
      >
        {clamped > 0.6 ? 'Dusk' : clamped > 0.25 ? 'Shelf' : 'Sunlit'}
      </div>
    </aside>
  );
};
