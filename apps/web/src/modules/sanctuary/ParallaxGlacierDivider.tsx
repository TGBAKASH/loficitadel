import React from 'react';

/**
 * Layered Parallax Glacier Ridge & Sunlit -> Dusk Crossing Band (`ParallaxGlacierDivider.tsx`).
 *
 * Acts as the atmospheric bridge between the bright `-130m` Market Ledger and the
 * deep `-240m` Twilight Hearth Horizon. Uses GPU `transform` parallax driven by the
 * parent scroll progress (`duskProgress`) plus organic aurora haze — zero neon slop.
 */
export const ParallaxGlacierDivider: React.FC<{
  duskProgress: number;
  label?: string;
}> = ({ duskProgress, label = 'Descending below the ridge' }) => {
  const shiftBack = (duskProgress - 0.5) * 32;
  const shiftMid = (duskProgress - 0.5) * 60;
  const shiftFront = (duskProgress - 0.5) * 90;

  return (
    <div
      className="relative h-48 w-full overflow-hidden sm:h-60"
      style={{
        background: 'linear-gradient(180deg, var(--bg) 0%, #c6d8e8 24%, #243b57 68%, #0b1829 100%)',
      }}
      aria-hidden="true"
    >
      {/* Distant organic aurora band emerging as daylight yields to dusk */}
      <div
        className="aurora-ribbon absolute -top-12 left-[12%] h-40 w-[76%]"
        style={{ opacity: Math.max(0.18, Math.min(0.75, duskProgress * 0.95)) }}
      />

      {/* Far mountain ridge silhouette */}
      <svg
        viewBox="0 0 1440 220"
        preserveAspectRatio="none"
        className="absolute bottom-0 left-[-4%] h-[88%] w-[108%]"
        style={{ transform: `translate3d(0, ${shiftBack}px, 0)` }}
      >
        <path
          d="M0,150 L140,86 L290,118 L470,48 L640,104 L820,60 L990,112 L1180,38 L1340,94 L1440,70 L1440,220 L0,220 Z"
          fill="#2d4867"
          fillOpacity="0.65"
        />
      </svg>

      {/* Mid glacier wall silhouette */}
      <svg
        viewBox="0 0 1440 200"
        preserveAspectRatio="none"
        className="absolute bottom-0 left-[-6%] h-[72%] w-[112%]"
        style={{ transform: `translate3d(0, ${shiftMid}px, 0)` }}
      >
        <path
          d="M0,120 L180,68 L360,108 L560,44 L760,96 L940,56 L1120,104 L1310,64 L1440,98 L1440,200 L0,200 Z"
          fill="#182b44"
          fillOpacity="0.88"
        />
      </svg>

      {/* Foreground dark fjord crest */}
      <svg
        viewBox="0 0 1440 160"
        preserveAspectRatio="none"
        className="absolute -bottom-2 left-[-6%] h-[52%] w-[112%]"
        style={{ transform: `translate3d(0, ${shiftFront * 0.45}px, 0)` }}
      >
        <path
          d="M0,92 L240,52 L480,82 L720,40 L980,78 L1220,48 L1440,76 L1440,160 L0,160 Z"
          fill="#0b1829"
        />
      </svg>

      <div className="relative z-10 flex h-full items-center justify-center px-4">
        <div className="flex items-center gap-4 text-[10.5px] font-medium uppercase tracking-[0.18em] text-[#d6e5f3]">
          <span className="h-px w-10 bg-white/30" />
          <span>{label}</span>
          <span className="tabular-mono text-[#e59a3c]">-180m</span>
          <span className="h-px w-10 bg-white/30" />
        </div>
      </div>
    </div>
  );
};
