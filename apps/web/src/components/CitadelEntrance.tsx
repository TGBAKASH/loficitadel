import React from 'react';
import gsap from 'gsap';
import { Play, SkipForward, ChevronDown, ShieldCheck, Radio, Sparkles } from 'lucide-react';
import { prefersReducedMotion } from '../lib/persistence';
import { useCitadelStore } from '../stores/useCitadelStore';

const ACTS = [
  {
    id: 'approach',
    start: 0,
    eyebrow: 'ACT I · THE ARCTIC APPROACH',
    title: 'Welcome to LOFI CITADEL',
    body: 'An AI-powered Sui command fortress uniting cryptographic truth, real-time DeFi intelligence, decentralized Walrus storage, and global clean water.',
  },
  {
    id: 'gates',
    start: 0.28,
    eyebrow: 'ACT II · AEGIS-Q GATES',
    title: 'Zero Blind Signing. Post-Quantum Ready.',
    body: 'Every transaction passes Clear Signing balance-diff previews, homoglyph detection, and real NIST FIPS 203/204/205 cryptography inside your browser.',
  },
  {
    id: 'swarm',
    start: 0.58,
    eyebrow: 'ACT III · FIVE SPECIALISTS, ONE SWARM',
    title: 'YETI SQUAD & Verifiable Missions',
    body: 'Command GLACIER, SENTINEL, ROUTER, ARCHIVIST, and RIPPLE across 7 cross-district missions with persistent XP, unlocks, and hash-chained proofs.',
  },
  {
    id: 'enter',
    start: 0.84,
    eyebrow: 'ACT IV · COMMAND READY',
    title: 'Enter the Sanctuary',
    body: 'Explore all 11 Arctic views in zero-wallet Guest Sandbox or connect a Sui Wallet on Testnet.',
  },
] as const;

/**
 * Multi-Act GSAP-Choreographed Cinematic Entrance (`CitadelEntrance.tsx`).
 * Scrubs the real WebGL2 camera through the Mountain Fortress & animated blast gates
 * via scroll wheel, touch swipe, Auto-Play timeline, or Act selector pips.
 * Always offers instant Skip and honors `prefers-reduced-motion`.
 */
export const CitadelEntrance: React.FC = () => {
  const entranceActive = useCitadelStore((s) => s.entranceActive);
  const entranceProgress = useCitadelStore((s) => s.entranceProgress);
  const setEntranceProgress = useCitadelStore((s) => s.setEntranceProgress);
  const completeEntrance = useCitadelStore((s) => s.completeEntrance);

  const [autoPlaying, setAutoPlaying] = React.useState(false);
  const [posterOk, setPosterOk] = React.useState(true);
  const copyRef = React.useRef<HTMLDivElement>(null);
  const tweenRef = React.useRef<gsap.core.Tween | null>(null);
  const progressProxyRef = React.useRef({ p: entranceProgress });
  const touchStartYRef = React.useRef<number | null>(null);
  const reduced = React.useMemo(() => prefersReducedMotion(), []);

  const activeAct = React.useMemo(() => {
    let current: (typeof ACTS)[number] = ACTS[0];
    for (const act of ACTS) {
      if (entranceProgress >= act.start) current = act;
    }
    return current;
  }, [entranceProgress]);

  React.useEffect(() => {
    if (!entranceActive || !copyRef.current || reduced) return;
    gsap.fromTo(
      copyRef.current,
      { y: 14, opacity: 0 },
      { y: 0, opacity: 1, duration: 0.45, ease: 'power3.out' },
    );
  }, [activeAct.id, entranceActive, reduced]);

  React.useEffect(() => {
    if (!entranceActive) {
      tweenRef.current?.kill();
      setAutoPlaying(false);
      return;
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') completeEntrance();
      else if (e.key === 'Enter' || e.key === ' ') {
        if (entranceProgress >= 0.82) completeEntrance();
        else {
          e.preventDefault();
          const next = Math.min(1, entranceProgress + 0.3);
          setEntranceProgress(next);
          progressProxyRef.current.p = next;
        }
      } else if (e.key === 'ArrowDown' || e.key === 'ArrowRight') {
        const next = Math.min(1, entranceProgress + 0.14);
        setEntranceProgress(next);
        progressProxyRef.current.p = next;
      } else if (e.key === 'ArrowUp' || e.key === 'ArrowLeft') {
        const prev = Math.max(0, entranceProgress - 0.14);
        setEntranceProgress(prev);
        progressProxyRef.current.p = prev;
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [entranceActive, entranceProgress, completeEntrance, setEntranceProgress]);

  React.useEffect(() => () => {
    tweenRef.current?.kill();
  }, []);

  const handleWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    tweenRef.current?.kill();
    setAutoPlaying(false);
    const delta = e.deltaY * 0.00075;
    const next = Math.max(0, Math.min(1, entranceProgress + delta));
    progressProxyRef.current.p = next;
    setEntranceProgress(next);
    if (next >= 0.995) {
      completeEntrance();
    }
  };

  const handleTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    touchStartYRef.current = e.touches[0]?.clientY ?? null;
  };

  const handleTouchMove = (e: React.TouchEvent<HTMLDivElement>) => {
    if (touchStartYRef.current === null) return;
    const y = e.touches[0]?.clientY ?? touchStartYRef.current;
    const dy = touchStartYRef.current - y;
    touchStartYRef.current = y;
    tweenRef.current?.kill();
    setAutoPlaying(false);
    const next = Math.max(0, Math.min(1, progressProxyRef.current.p + dy * 0.0022));
    progressProxyRef.current.p = next;
    setEntranceProgress(next);
    if (next >= 0.995) {
      completeEntrance();
    }
  };

  const handleTouchEnd = () => {
    touchStartYRef.current = null;
  };

  const handleAutoPlay = () => {
    if (reduced) {
      completeEntrance();
      return;
    }
    tweenRef.current?.kill();
    setAutoPlaying(true);
    progressProxyRef.current.p = entranceProgress >= 0.96 ? 0 : entranceProgress;
    tweenRef.current = gsap.to(progressProxyRef.current, {
      p: 1,
      duration: Math.max(2.2, (1 - progressProxyRef.current.p) * 8.5),
      ease: 'power2.inOut',
      onUpdate: () => {
        setEntranceProgress(progressProxyRef.current.p);
      },
      onComplete: () => {
        setAutoPlaying(false);
        completeEntrance();
      },
    });
  };

  if (!entranceActive) return null;

  return (
    <div
      className="fixed inset-0 z-[70] flex flex-col justify-between overflow-hidden p-4 sm:p-8"
      onWheel={handleWheel}
      onTouchStart={handleTouchStart}
      onTouchMove={handleTouchMove}
      onTouchEnd={handleTouchEnd}
      role="dialog"
      aria-modal="true"
      aria-label="LOFI CITADEL Cinematic Entrance"
    >
      {/* Optional Blender Cycles hero poster softly blended only before scroll begins */}
      {posterOk && entranceProgress < 0.08 && (
        <img
          src="/cinematics/entrance_poster.png"
          alt=""
          onError={() => setPosterOk(false)}
          className="pointer-events-none fixed inset-0 -z-10 h-full w-full object-cover transition-opacity duration-500"
          style={{ opacity: Math.max(0, 0.35 * (1 - entranceProgress / 0.08)) }}
        />
      )}

      {/* Subtle cinematic vignette scrim (leaves the 3D Fortress & Yeti clear!) */}
      <div className="pointer-events-none fixed inset-0 -z-10 bg-gradient-to-b from-[#05090F]/70 via-transparent to-[#05090F]/88" />

      {/* Top Row: Brand Mark + Skip */}
      <div className="flex items-center justify-between gap-3">
        <div className="frost-panel inline-flex items-center gap-2.5 rounded-full px-3.5 py-2">
          <img
            src="/logo-1024.png"
            alt="LOFI CITADEL"
            className="h-6 w-6 rounded-full object-cover ring-1 ring-[#38BDF8]/40"
          />
          <span className="display-heading text-xs font-bold tracking-tight text-[#EDF4FC] sm:text-sm">
            LOFI CITADEL
          </span>
          <span className="tabular-mono hidden rounded-full border border-[#2DD4BF]/35 bg-[#2DD4BF]/12 px-2 py-0.5 text-[9px] font-bold text-[#2DD4BF] sm:inline">
            SUI COMMAND WORLD
          </span>
        </div>

        <button
          type="button"
          onClick={completeEntrance}
          className="frost-panel inline-flex items-center gap-1.5 rounded-full px-3.5 py-2 text-[11px] font-semibold text-[#EDF4FC] transition hover:border-[#38BDF8]/50 hover:text-[#38BDF8]"
        >
          <SkipForward className="h-3.5 w-3.5" />
          Skip Entrance
        </button>
      </div>

      {/* Bottom Narrative HUD + Controls */}
      <div className="mx-auto flex w-full max-w-2xl flex-col items-center text-center">
        <div ref={copyRef} className="frost-panel-elevated w-full rounded-2xl p-4 sm:p-6">
          <p className="tabular-mono mb-1.5 text-[10px] font-bold uppercase tracking-[0.2em] text-[#38BDF8]">
            {activeAct.eyebrow}
          </p>
          <h1 className="display-heading text-xl font-bold tracking-tight text-[#EDF4FC] sm:text-3xl">
            {activeAct.title}
          </h1>
          <p className="mx-auto mt-2 max-w-xl text-xs leading-relaxed text-[#9DB7D4] sm:text-sm">
            {activeAct.body}
          </p>

          <div className="mt-4 flex flex-wrap items-center justify-center gap-2 text-[10px] text-[#7B95B5]">
            <span className="inline-flex items-center gap-1 rounded-full border border-[#BADCFF]/15 bg-[#05090F]/55 px-2.5 py-1">
              <Radio className="h-3 w-3 text-[#38BDF8]" /> 5-Agent YETI SQUAD
            </span>
            <span className="inline-flex items-center gap-1 rounded-full border border-[#BADCFF]/15 bg-[#05090F]/55 px-2.5 py-1">
              <ShieldCheck className="h-3 w-3 text-[#2DD4BF]" /> ML-DSA-65 + Clear Signing
            </span>
            <span className="inline-flex items-center gap-1 rounded-full border border-[#BADCFF]/15 bg-[#05090F]/55 px-2.5 py-1">
              <Sparkles className="h-3 w-3 text-[#F59E0B]" /> 7 Verifiable Missions
            </span>
          </div>

          <div className="mt-4 flex flex-wrap items-center justify-center gap-2.5">
            {entranceProgress >= 0.8 ? (
              <button
                type="button"
                onClick={completeEntrance}
                className="animate-citadel-glow inline-flex items-center gap-2 rounded-full bg-gradient-to-r from-[#38BDF8] to-[#2DD4BF] px-5 py-2.5 text-xs font-bold text-[#05090F] transition hover:brightness-110"
              >
                Enter Interactive Sanctuary
              </button>
            ) : (
              <>
                <button
                  type="button"
                  onClick={handleAutoPlay}
                  disabled={autoPlaying}
                  className="inline-flex items-center gap-1.5 rounded-full bg-[#38BDF8] px-4 py-2 text-xs font-bold text-[#05090F] transition hover:bg-[#7DD3FC] disabled:opacity-60"
                >
                  <Play className="h-3.5 w-3.5" />
                  {autoPlaying ? 'Flying Through Gates…' : 'Play Flythrough'}
                </button>
                <button
                  type="button"
                  onClick={completeEntrance}
                  className="inline-flex items-center gap-1.5 rounded-full border border-[#BADCFF]/20 px-4 py-2 text-xs font-semibold text-[#EDF4FC] transition hover:border-[#2DD4BF]/50"
                >
                  Enter Now
                </button>
              </>
            )}
          </div>

          {/* Interactive Act Scrubber */}
          <div className="mt-4 flex items-center gap-3">
            <div className="flex flex-1 items-center gap-1.5">
              {ACTS.map((act, idx) => {
                const isDone = entranceProgress >= act.start;
                return (
                  <button
                    key={act.id}
                    type="button"
                    onClick={() => {
                      tweenRef.current?.kill();
                      setAutoPlaying(false);
                      progressProxyRef.current.p = act.start;
                      setEntranceProgress(act.start);
                    }}
                    aria-label={`Jump to Act ${idx + 1}: ${act.title}`}
                    className={`h-1.5 flex-1 rounded-full transition-all ${
                      isDone
                        ? 'bg-gradient-to-r from-[#38BDF8] to-[#2DD4BF]'
                        : 'bg-white/15 hover:bg-white/30'
                    }`}
                  />
                );
              })}
            </div>
            <span className="tabular-mono w-10 text-right text-[10px] text-[#7B95B5]">
              {Math.round(entranceProgress * 100)}%
            </span>
          </div>
          <p className="mt-2 inline-flex items-center gap-1 text-[10px] text-[#7B95B5]">
            <ChevronDown className="h-3 w-3 animate-bounce text-[#38BDF8]" />
            Scroll wheel, Arrow keys, or click Play to open the gates
          </p>
        </div>
      </div>
    </div>
  );
};
