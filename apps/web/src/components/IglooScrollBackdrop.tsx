import React from 'react';
import { ArrowRight, Flame, ShieldCheck, X } from 'lucide-react';
import { acousticDirector } from '../engine';

/**
 * Full-Viewport Photorealistic Igloo Backdrop (`IglooScrollBackdrop.tsx`).
 *
 * - `variant="hero-scroll"` (Home): Fills the viewport and smoothly darkens from
 *   **Sunlit Arctic Snow (0m)** -> **Polar Blue-Hour** -> **Deep Twilight Dusk w/ Aurora**
 *   -> **Midnight Hearth (-240m)** as you scroll, honoring the Light/Dark toggle.
 * - `variant="ambient-page"` (Check & Markets): Stays locked steady to the active mood
 *   (`isDark`, carried over seamlessly from Home's scroll depth or chosen via Sun/Moon!)
 *   with a gentle `2.5px` blur so charts, orderbooks, and audit rows stay razor-sharp.
 */
export const IglooScrollBackdrop: React.FC<{
  isDark: boolean;
  variant?: 'hero-scroll' | 'ambient-page';
}> = ({ isDark, variant = 'hero-scroll' }) => {
  const isAmbient = variant === 'ambient-page';
  // Pure GPU CSS-variable driven layers (zero React re-renders on scroll!).
  // Home reads spring-smoothed --igloo-fade / --igloo-night / --igloo-hearth / --igloo-scale / --sy.
  // Check & Markets lock steady to isDark with a gentle 2.5px blur so charts stay razor-sharp.
  const imgTransform = isAmbient
    ? 'translate3d(0, 0, 0) scale(1.03)'
    : 'translate3d(0, calc(var(--sy, 0) * -28px), 0) scale(var(--igloo-scale, 1))';
  const blurStyle = isAmbient ? 'blur(2.5px)' : undefined;

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 z-0 overflow-hidden"
      style={{
        backgroundColor: isDark ? '#07101d' : '#dfe9f3',
        contain: 'strict',
      }}
    >
      {/* Bright sunlit Arctic snow igloo */}
      <img
        src="/arctic/igloo_sunlit_hero.webp"
        alt=""
        loading="eager"
        decoding="async"
        className="igloo-photo-day absolute inset-0 h-full w-full object-cover object-[72%_52%]"
        style={{
          opacity: isAmbient ? (isDark ? 0 : 1) : 'calc(1 - var(--igloo-fade, 0))',
          transform: imgTransform,
          transformOrigin: isAmbient ? 'center center' : '72% 60%',
          filter: blurStyle,
          willChange: isAmbient ? 'opacity' : 'opacity, transform',
          transition: isAmbient ? 'opacity 300ms ease-out' : undefined,
        }}
      />

      {/* Deep twilight dusk Arctic igloo with aurora & glowing ice blocks */}
      <img
        src="/arctic/igloo_twilight_hero.webp"
        alt=""
        loading="eager"
        decoding="async"
        className="igloo-photo-dusk absolute inset-0 h-full w-full object-cover object-[72%_52%]"
        style={{
          opacity: isAmbient ? (isDark ? 1 : 0) : 'var(--igloo-fade, 0)',
          transform: imgTransform,
          transformOrigin: isAmbient ? 'center center' : '72% 60%',
          filter: blurStyle,
          willChange: isAmbient ? 'opacity' : 'opacity, transform',
          transition: isAmbient ? 'opacity 300ms ease-out' : undefined,
        }}
      />

      {/* Subtle readability veil in Daylight */}
      <div
        className="absolute inset-0"
        style={{
          opacity: isAmbient ? (isDark ? 0 : 1) : 'calc(1 - var(--igloo-fade, 0))',
          background: isAmbient
            ? 'linear-gradient(180deg, rgba(246, 248, 251, 0.34) 0%, rgba(235, 243, 250, 0.24) 55%, rgba(226, 237, 247, 0.38) 100%)'
            : 'linear-gradient(90deg, rgba(246, 248, 251, 0.88) 0%, rgba(246, 248, 251, 0.72) 40%, rgba(246, 248, 251, 0.14) 72%, rgba(246, 248, 251, 0.04) 100%)',
          willChange: 'opacity',
          transition: isAmbient ? 'opacity 300ms ease-out' : undefined,
        }}
      />

      {/* Subtle depth veil in Twilight/Dusk so frosted glass panels stay super crisp */}
      <div
        className="absolute inset-0"
        style={{
          opacity: isAmbient
            ? isDark ? 0.54 : 0
            : 'clamp(0, calc(var(--igloo-fade, 0) * 0.92 + var(--igloo-night, 0) * 0.5), 1)',
          background: isAmbient
            ? 'linear-gradient(180deg, rgba(7, 16, 29, 0.42) 0%, rgba(7, 16, 29, 0.28) 52%, rgba(7, 16, 29, 0.52) 100%)'
            : 'linear-gradient(90deg, rgba(7, 16, 29, 0.84) 0%, rgba(7, 16, 29, 0.58) 44%, rgba(7, 16, 29, 0.24) 76%, rgba(7, 16, 29, 0.36) 100%)',
          willChange: 'opacity',
          transition: isAmbient ? 'opacity 300ms ease-out' : undefined,
        }}
      />

      {/* Progressive vertical midnight darkening veil across bottom elevations */}
      <div
        className="absolute inset-0"
        style={{
          opacity: isAmbient ? (isDark ? 0.24 : 0) : 'var(--igloo-night, 0)',
          background:
            'linear-gradient(180deg, rgba(4, 9, 18, 0.35) 0%, rgba(4, 9, 18, 0.62) 52%, rgba(4, 9, 18, 0.88) 100%)',
          willChange: 'opacity',
        }}
      />

      {/* Warm amber doorway radiance intensifying smoothly with scroll & reacting gently to velocity */}
      <div
        className="absolute inset-0"
        style={{
          opacity: isAmbient ? (isDark ? 0.56 : 0) : 'var(--igloo-hearth, 0)',
          transform: isAmbient
            ? undefined
            : 'translate3d(0, calc(var(--sy, 0) * -18px), 0) scale(calc(1 + var(--igloo-hearth, 0) * 0.08))',
          mixBlendMode: 'screen',
          background:
            'radial-gradient(520px circle at 67% 68%, rgba(242, 174, 78, 0.34), rgba(229, 154, 60, 0.11) 44%, transparent 72%)',
          willChange: isAmbient ? 'opacity' : 'opacity, transform',
        }}
      />
    </div>
  );
};

/**
 * Floating minimal Hearth Entrance overlay used on the Home hero right side
 * so users can step inside the glowing Igloo directly against the full-viewport scene.
 */
export const IglooHearthPortalCard: React.FC<{
  onOpenRentRefund: () => void;
  onOpenFirewall: () => void;
  onOpenTribunal: () => void;
}> = ({ onOpenRentRefund, onOpenFirewall, onOpenTribunal }) => {
  const [entered, setEntered] = React.useState(false);

  const toggle = (next: boolean) => {
    setEntered(next);
    if (next) acousticDirector.playCopyChime();
    else acousticDirector.playTabSlide();
  };

  if (!entered) {
    return (
      <div className="flex min-h-[260px] flex-col items-start justify-end lg:min-h-[380px] lg:items-end">
        <button
          type="button"
          onClick={() => toggle(true)}
          className="group inline-flex items-center gap-3 px-4 py-3 text-left transition hover:translate-y-[-1px]"
          style={{
            background: 'rgba(7, 16, 29, 0.66)',
            backdropFilter: 'blur(14px)',
            WebkitBackdropFilter: 'blur(14px)',
            border: '1px solid rgba(229, 154, 60, 0.42)',
            borderRadius: '4px',
          }}
        >
          <span
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full"
            style={{ background: 'rgba(229, 154, 60, 0.18)', color: '#f2b461' }}
          >
            <Flame className="h-4 w-4" />
          </span>
          <span>
            <span className="block text-[10px] font-semibold uppercase tracking-[0.14em] text-[#f2b461]">
              Sanctuary Hearth
            </span>
            <span className="block text-[12.5px] font-medium text-[#f6f8fb]">
              Enter the igloo
            </span>
          </span>
          <ArrowRight className="ml-1 h-4 w-4 text-[#f2b461] transition-transform group-hover:translate-x-0.5" />
        </button>
      </div>
    );
  }

  return (
    <div
      className="animate-citadel-in space-y-4 p-5 sm:p-6"
      style={{
        background:
          'radial-gradient(460px circle at 52% 68%, rgba(229, 154, 60, 0.24), rgba(7, 16, 29, 0.88) 74%)',
        backdropFilter: 'blur(16px)',
        WebkitBackdropFilter: 'blur(16px)',
        border: '1px solid rgba(229, 154, 60, 0.42)',
        borderRadius: '6px',
      }}
    >
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[0.14em] text-[#f2b461]">
            <Flame className="h-3 w-3" /> Inside the Hearth
          </p>
          <h3 className="font-editorial mt-1 text-[24px] leading-tight text-[#f6f8fb]">
            Quiet safety before you sign
          </h3>
        </div>
        <button
          type="button"
          onClick={() => toggle(false)}
          className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-[3px] border border-white/25 bg-[#07101d]/65 px-3 text-[11.5px] text-[#f1f5fa] transition hover:bg-white/10"
        >
          <X className="h-3.5 w-3.5" /> Close
        </button>
      </div>

      <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
        <button
          type="button"
          onClick={onOpenRentRefund}
          className="border border-[#e59a3c]/45 bg-[#07101d]/75 p-3 text-left transition hover:border-[#f2b461] hover:bg-[#e59a3c]/15"
          style={{ borderRadius: '3px' }}
        >
          <p className="text-[10px] font-semibold uppercase tracking-[0.1em] text-[#f2b461]">0% Fee</p>
          <p className="mt-1 text-[13px] font-medium text-[#f6f8fb]">Rent Refund</p>
          <p className="mt-0.5 text-[11px] text-[#a8bdd4]">Reclaim locked SUI</p>
        </button>
        <button
          type="button"
          onClick={onOpenFirewall}
          className="border border-white/20 bg-[#07101d]/75 p-3 text-left transition hover:border-[#7cc4df] hover:bg-[#7cc4df]/15"
          style={{ borderRadius: '3px' }}
        >
          <p className="flex items-center gap-1 text-[10px] font-semibold uppercase tracking-[0.1em] text-[#7cc4df]">
            <ShieldCheck className="h-3 w-3" /> Dry-Run
          </p>
          <p className="mt-1 text-[13px] font-medium text-[#f6f8fb]">Pre-Sign Firewall</p>
          <p className="mt-0.5 text-[11px] text-[#a8bdd4]">Preview tx outflows</p>
        </button>
        <button
          type="button"
          onClick={onOpenTribunal}
          className="border border-white/20 bg-[#07101d]/75 p-3 text-left transition hover:border-[#7cc4df] hover:bg-[#7cc4df]/15"
          style={{ borderRadius: '3px' }}
        >
          <p className="text-[10px] font-semibold uppercase tracking-[0.1em] text-[#7cc4df]">15 Rules</p>
          <p className="mt-1 text-[13px] font-medium text-[#f6f8fb]">Yeti Tribunal</p>
          <p className="mt-0.5 text-[11px] text-[#a8bdd4]">Test attack defense</p>
        </button>
      </div>
    </div>
  );
};
