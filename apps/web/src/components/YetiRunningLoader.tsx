import React from 'react';

/**
 * Real Blender-Rendered Canonical `@lofitheyeti` Running Loader (`YetiRunningLoader.tsx`).
 * Uses the 24-frame transparent Cycles sprite strip (`/arctic/yeti_runner_sheet.webp`, ~83 KB)
 * rendered directly from `lofi_yeti_lod0.glb` — zero WebGL overhead, instant 0ms mount!
 * Flips horizontally (`scaleX(-1)`) so the Yeti energetically runs left -> right across the track.
 */
export const YetiRunningLoader: React.FC<{
  label?: string;
  sublabel?: string;
  progressPct?: number | null;
  compact?: boolean;
}> = ({ label = 'Loading…', sublabel, progressPct = null, compact = false }) => {
  const reducedMotion =
    typeof window !== 'undefined' &&
    Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);

  const size = compact ? 52 : 96;
  const pct =
    typeof progressPct === 'number' && Number.isFinite(progressPct)
      ? Math.max(4, Math.min(100, Math.round(progressPct)))
      : null;

  return (
    <div
      role="status"
      aria-live="polite"
      className={
        compact
          ? 'inline-flex items-center gap-2.5'
          : 'flex flex-col items-center justify-center gap-3 px-6 py-8 text-center'
      }
    >
      <div
        className="relative overflow-hidden"
        style={{ width: size, height: size, flexShrink: 0 }}
        aria-hidden="true"
      >
        {reducedMotion ? (
          <img
            src="/arctic/yeti_runner_idle.webp"
            alt=""
            width={size}
            height={size}
            className="h-full w-full object-contain"
            style={{ transform: 'scaleX(-1)' }}
          />
        ) : (
          <div
            className="yeti-run-sprite h-full w-full"
            style={{
              backgroundImage: 'url(/arctic/yeti_runner_sheet.webp)',
              backgroundRepeat: 'no-repeat',
              backgroundSize: `${size * 24}px ${size}px`,
              transform: 'scaleX(-1)',
              animation: `glacier-yeti-run 0.78s steps(24) infinite`,
            }}
          />
        )}
      </div>

      <div className={compact ? 'min-w-0 text-left' : 'w-full max-w-[260px] space-y-1.5'}>
        <div
          className={compact ? 'text-[12px] font-medium' : 'text-[13.5px] font-semibold'}
          style={{ color: 'var(--text-primary)' }}
        >
          {label}
          {pct !== null && (
            <span className="tabular-mono ml-1.5 opacity-80">{pct}%</span>
          )}
        </div>
        {sublabel && (
          <p className="text-[11.5px]" style={{ color: 'var(--text-secondary)' }}>
            {sublabel}
          </p>
        )}
        {!compact && (
          <div
            className="relative mt-1 h-1.5 w-full overflow-hidden rounded-full"
            style={{ background: 'var(--surface-inset)', border: '1px solid var(--line)' }}
          >
            {pct !== null ? (
              <div
                className="h-full rounded-full transition-[width] duration-200"
                style={{
                  width: `${pct}%`,
                  background: 'linear-gradient(90deg, var(--accent), var(--hearth-amber-bright))',
                }}
              />
            ) : (
              <div
                className="h-full w-2/5 rounded-full"
                style={{
                  background: 'linear-gradient(90deg, var(--accent), var(--hearth-amber-bright))',
                  animation: 'glacier-loader-slide 1.25s ease-in-out infinite',
                }}
              />
            )}
          </div>
        )}
      </div>
    </div>
  );
};
