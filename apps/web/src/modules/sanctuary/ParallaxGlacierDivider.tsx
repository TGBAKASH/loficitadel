import React from 'react';

/**
 * Layered Parallax Glacier Ridge & Sunlit -> Dusk Crossing Band (`ParallaxGlacierDivider.tsx`).
 *
 * Driven 100% by spring-smoothed CSS variables (`--sy`, `--dusk-t`, `--sv`) directly on
 * the GPU compositor — zero React re-renders during scroll!
 */
export const ParallaxGlacierDivider: React.FC<{
  label?: string;
}> = ({ label = 'Descending below the ridge' }) => (
  <div
    className="relative h-52 w-full overflow-hidden sm:h-64"
    style={{
      background: 'linear-gradient(180deg, rgba(11, 24, 41, 0) 0%, rgba(24, 43, 68, 0.55) 56%, #0b1829 100%)',
      contain: 'layout paint style',
    }}
    aria-hidden="true"
  >
    {/* Distant organic aurora band brightening smoothly as dusk approaches + subtle velocity tilt */}
    <div
      className="aurora-ribbon absolute -top-14 left-[8%] h-44 w-[84%]"
      style={{
        opacity: 'clamp(0.18, calc(var(--dusk-t, 0) * 0.92), 0.85)',
        transform: 'translate3d(calc(var(--sv, 0) * 18px), calc((var(--sy, 0) - 0.5) * 18px), 0)',
        willChange: 'transform, opacity',
      }}
    />

    {/* Far mountain ridge silhouette (slowest depth plane) */}
    <svg
      viewBox="0 0 1440 220"
      preserveAspectRatio="none"
      className="absolute bottom-0 left-[-4%] h-[88%] w-[108%]"
      style={{
        transform: 'translate3d(0, calc((var(--sy, 0) - 0.65) * 44px), 0)',
        willChange: 'transform',
      }}
    >
      <path
        d="M0,150 L140,86 L290,118 L470,48 L640,104 L820,60 L990,112 L1180,38 L1340,94 L1440,70 L1440,220 L0,220 Z"
        fill="#2d4867"
        fillOpacity="0.65"
      />
    </svg>

    {/* Mid glacier wall silhouette (medium depth plane + subtle momentum skew) */}
    <svg
      viewBox="0 0 1440 200"
      preserveAspectRatio="none"
      className="absolute bottom-0 left-[-6%] h-[72%] w-[112%]"
      style={{
        transform: 'translate3d(calc(var(--sv, 0) * -8px), calc((var(--sy, 0) - 0.65) * 76px), 0)',
        willChange: 'transform',
      }}
    >
      <path
        d="M0,120 L180,68 L360,108 L560,44 L760,96 L940,56 L1120,104 L1310,64 L1440,98 L1440,200 L0,200 Z"
        fill="#182b44"
        fillOpacity="0.88"
      />
    </svg>

    {/* Foreground dark fjord crest (fastest parallax plane) */}
    <svg
      viewBox="0 0 1440 160"
      preserveAspectRatio="none"
      className="absolute -bottom-3 left-[-6%] h-[54%] w-[112%]"
      style={{
        transform: 'translate3d(calc(var(--sv, 0) * -14px), calc((var(--sy, 0) - 0.65) * 28px), 0)',
        willChange: 'transform',
      }}
    >
      <path
        d="M0,92 L240,52 L480,82 L720,40 L980,78 L1220,48 L1440,76 L1440,160 L0,160 Z"
        fill="#0b1829"
      />
    </svg>

    <div
      className="relative z-10 flex h-full items-center justify-center px-4"
      style={{
        transform: 'translate3d(0, calc((var(--sy, 0) - 0.68) * -24px), 0)',
        willChange: 'transform',
      }}
    >
      <div className="flex items-center gap-4 text-[10.5px] font-medium uppercase tracking-[0.18em] text-[#d6e5f3]">
        <span className="h-px w-10 bg-white/30" />
        <span>{label}</span>
        <span className="tabular-mono text-[#e59a3c]">-180m</span>
        <span className="h-px w-10 bg-white/30" />
      </div>
    </div>
  </div>
);
