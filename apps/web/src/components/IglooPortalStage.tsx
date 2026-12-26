import React from 'react';
import { Canvas } from '@react-three/fiber';
import { ArrowRight, Box, Flame, ShieldCheck, X } from 'lucide-react';
import { GlacierIglooScene } from '../scenes/igloo/GlacierIglooScene';
import { acousticDirector } from '../engine';

/**
 * Signature Interactive GLACIER Igloo Portal (`IglooPortalStage.tsx`).
 *
 * Clean, zero double-dome ghosting:
 *   - Default Hero: Crisp photorealistic **Sunlit Arctic Snow <-> Deep Twilight Dusk** Igloo
 *     pair with pointer-reactive warm amber hearth glow, delicate optical sheen, and live
 *     snow drift canvas (zero blurry wireframe overlap!).
 *   - Interactive `3D Mode` toggle: Switches cleanly to our standalone Blender 4.2 64-block
 *     spiral Igloo with custom GLSL hearth-refraction shader on a dedicated sky stage.
 *   - Click `Enter`: Smoothly reveals the warm **Inside the Hearth** Sanctuary hub
 *     (0% Rent Refund, Pre-Sign Firewall, and Yeti Tribunal).
 */
export const IglooPortalStage: React.FC<{
  duskProgress: number;
  isDark: boolean;
  onOpenRentRefund: () => void;
  onOpenFirewall: () => void;
  onOpenTribunal: () => void;
}> = ({ duskProgress, isDark, onOpenRentRefund, onOpenFirewall, onOpenTribunal }) => {
  const [hovered, setHovered] = React.useState(false);
  const [entered, setEntered] = React.useState(false);
  const [show3DModel, setShow3DModel] = React.useState(false);
  const [ptr, setPtr] = React.useState({ x: 64, y: 58 });
  const [webglReady, setWebglReady] = React.useState(() => {
    if (typeof window === 'undefined') return false;
    try {
      const c = document.createElement('canvas');
      return Boolean(c.getContext('webgl2') || c.getContext('webgl'));
    } catch {
      return false;
    }
  });
  const lowPower = React.useMemo(
    () => typeof navigator !== 'undefined' && (navigator.hardwareConcurrency ?? 8) <= 4,
    [],
  );

  const effectiveDusk = isDark ? 1 : Math.min(1, duskProgress * 1.45);

  const handleToggleEnter = (next: boolean) => {
    setEntered(next);
    if (next) acousticDirector.playCopyChime();
    else acousticDirector.playTabSlide();
  };

  return (
    <div
      onMouseEnter={() => {
        setHovered(true);
        acousticDirector.playHoverTick();
      }}
      onMouseLeave={() => setHovered(false)}
      onMouseMove={(e) => {
        const r = e.currentTarget.getBoundingClientRect();
        if (r.width && r.height) {
          setPtr({
            x: ((e.clientX - r.left) / r.width) * 100,
            y: ((e.clientY - r.top) / r.height) * 100,
          });
        }
      }}
      className="ice-plate-mask group relative aspect-[16/10] w-full overflow-hidden border transition-colors duration-300"
      style={{
        borderColor: hovered || entered ? 'var(--hearth-line)' : 'var(--line)',
        background: effectiveDusk > 0.5 ? '#07101d' : '#dce7f2',
      }}
    >
      {/* Layer A: Crisp Photorealistic Dual-Mood Igloo (zero overlap with 3D mesh!) */}
      {!show3DModel && (
        <div
          onClick={() => !entered && handleToggleEnter(true)}
          className={`absolute inset-0 ${entered ? '' : 'cursor-pointer'}`}
        >
          <img
            src="/arctic/igloo_sunlit_hero.webp"
            alt="Bright sunlit Arctic snow igloo sanctuary"
            loading="eager"
            className="igloo-photo-day pointer-events-none absolute inset-0 h-full w-full object-cover object-[76%_50%]"
            style={{
              opacity: 1 - effectiveDusk,
              transform: hovered ? 'scale(1.035)' : 'scale(1)',
              transition: 'opacity 220ms ease, transform 900ms cubic-bezier(0.22, 1, 0.36, 1)',
            }}
          />
          <img
            src="/arctic/igloo_twilight_hero.webp"
            alt="Deep twilight Arctic dusk igloo sanctuary"
            loading="eager"
            className="igloo-photo-dusk pointer-events-none absolute inset-0 h-full w-full object-cover object-[76%_50%]"
            style={{
              opacity: effectiveDusk,
              transform: hovered ? 'scale(1.035)' : 'scale(1)',
              transition: 'opacity 220ms ease, transform 900ms cubic-bezier(0.22, 1, 0.36, 1)',
            }}
          />

          {/* Warm amber hearth illumination emanating from inside the arched doorway on hover */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 transition-opacity duration-500"
            style={{
              opacity: hovered ? 0.92 : effectiveDusk * 0.45,
              background:
                'radial-gradient(280px circle at 64% 66%, rgba(242, 174, 78, 0.34), rgba(229, 154, 60, 0.10) 46%, transparent 72%)',
            }}
          />

          {/* Subtle frost-refraction cursor shimmer */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 transition-opacity duration-300"
            style={{
              opacity: hovered ? 0.72 : 0,
              background: `radial-gradient(190px circle at ${ptr.x}% ${ptr.y}%, rgba(255, 255, 255, 0.18), transparent 68%)`,
            }}
          />
        </div>
      )}

      {/* Layer B: Standalone Blender 4.2 64-Block 3D Igloo (clean dedicated fjord stage!) */}
      {show3DModel && webglReady && (
        <div
          className="absolute inset-0 cursor-pointer"
          style={{
            background:
              effectiveDusk > 0.45
                ? 'linear-gradient(180deg, #07101d 0%, #10233b 64%, #0b1625 100%)'
                : 'linear-gradient(180deg, #dbe7f2 0%, #edf3f8 68%, #cfdce8 100%)',
          }}
        >
          <Canvas
            camera={{ position: [3.85, 1.98, 5.95], fov: 36 }}
            dpr={lowPower ? [1, 1.25] : [1, 1.75]}
            gl={{ antialias: true, alpha: true, powerPreference: 'low-power' }}
            onCreated={({ gl }) => {
              const canvas = gl.domElement;
              const onLost = (e: Event) => {
                e.preventDefault();
                setWebglReady(false);
              };
              canvas.addEventListener('webglcontextlost', onLost, { once: true });
            }}
          >
            <React.Suspense fallback={null}>
              <GlacierIglooScene
                hovered={hovered}
                entered={entered}
                duskProgress={effectiveDusk}
                lowPower={lowPower}
                onHoverChange={setHovered}
                onEnterRequest={() => handleToggleEnter(!entered)}
              />
            </React.Suspense>
          </Canvas>
        </div>
      )}

      {/* Subtle top-right toggle: Photo <-> Interactive 3D Blender Igloo */}
      {!entered && webglReady && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            acousticDirector.playTabSlide();
            setShow3DModel((v) => !v);
          }}
          className="absolute right-3.5 top-3.5 z-10 inline-flex h-7 items-center gap-1.5 px-2.5 text-[10.5px] font-medium text-[#f1f5fa] transition hover:bg-[#07101d]/90"
          style={{
            background: 'rgba(7, 16, 29, 0.64)',
            backdropFilter: 'blur(10px)',
            border: '1px solid rgba(188, 214, 236, 0.24)',
            borderRadius: '3px',
          }}
        >
          <Box className="h-3 w-3 text-[#7cc4df]" />
          {show3DModel ? 'Still Photo' : '3D Igloo'}
        </button>
      )}

      {/* Minimal Floating Caption (Outside) */}
      {!entered && (
        <div className="pointer-events-none absolute bottom-4 left-4 right-4 z-10 flex items-end justify-between gap-3">
          <div
            className="px-3 py-2"
            style={{
              background: 'rgba(7, 16, 29, 0.72)',
              backdropFilter: 'blur(12px)',
              border: '1px solid rgba(188, 214, 236, 0.18)',
              borderRadius: '3px',
            }}
          >
            <p className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[0.12em] text-[#e59a3c]">
              <Flame className="h-3 w-3" /> Sanctuary Hearth
            </p>
            <p className="mt-0.5 text-[12px] text-[#f1f5fa]">
              {hovered ? 'Click to step inside the warm hearth' : 'Hover to warm the ice · Click to enter'}
            </p>
          </div>
          <button
            type="button"
            onClick={() => handleToggleEnter(true)}
            className="btn-hearth pointer-events-auto inline-flex h-8 shrink-0 items-center gap-1.5 px-3 text-[11.5px]"
          >
            Enter <ArrowRight className="h-3 w-3" />
          </button>
        </div>
      )}

      {/* Interior Hearth Command View (Revealed cleanly after clicking to enter) */}
      {entered && (
        <div
          className="animate-citadel-in absolute inset-0 z-20 flex flex-col justify-between p-5 sm:p-6"
          style={{
            background:
              'radial-gradient(500px circle at 52% 68%, rgba(229, 154, 60, 0.28), rgba(7, 16, 29, 0.88) 72%)',
            backdropFilter: 'blur(10px)',
          }}
        >
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[0.14em] text-[#f2b461]">
                <Flame className="h-3 w-3" /> Inside the Hearth
              </p>
              <h3 className="font-editorial mt-1 text-[26px] leading-tight text-[#f6f8fb]">
                Quiet safety before you sign
              </h3>
            </div>
            <button
              type="button"
              onClick={() => handleToggleEnter(false)}
              className="inline-flex h-8 items-center gap-1.5 rounded-[3px] border border-white/25 bg-[#07101d]/65 px-3 text-[11.5px] text-[#f1f5fa] transition hover:bg-white/10"
            >
              <X className="h-3.5 w-3.5" /> Step Outside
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
      )}
    </div>
  );
};
