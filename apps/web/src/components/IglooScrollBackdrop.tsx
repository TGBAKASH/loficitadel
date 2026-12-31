import React from 'react';
import { ArrowLeftRight, ArrowRight, Flame, ShieldCheck, Wallet, X } from 'lucide-react';
import { acousticDirector } from '../engine';
import { GlacierScrollSequence } from './GlacierScrollSequence';

/**
 * Full-Viewport Arctic Igloo Backdrop (`IglooScrollBackdrop.tsx`).
 *
 * - `variant="hero-scroll"` (Home): Renders the true `slug`-grade 240-frame Blender Cycles
 *   camera-push sequence (`GlacierScrollSequence`) once ready, keeping the crisp sunlit/twilight
 *   plates underneath as an instant frame-0 fallback with zero black flash.
 * - `variant="ambient-page"` (Check & Markets): Locked steady to active mood with soft blur.
 */
export const IglooScrollBackdrop: React.FC<{
  isDark: boolean;
  variant?: 'hero-scroll' | 'ambient-page';
}> = ({ isDark, variant = 'hero-scroll' }) => {
  const isAmbient = variant === 'ambient-page';
  const [seqReady, setSeqReady] = React.useState(false);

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
      {/* Frame-0 static fallback plates (hidden once the 240-frame Cycles canvas is ready on Home;
          in ambient-page mode only mount the active mood plate to cut full-screen blur compositing in half) */}
      {isAmbient ? (
        <img
          src={isDark ? '/arctic/igloo_twilight_hero.webp' : '/arctic/igloo_sunlit_hero.webp'}
          alt=""
          loading="eager"
          decoding="async"
          className={`${isDark ? 'igloo-photo-dusk' : 'igloo-photo-day'} absolute inset-0 h-full w-full object-cover object-[72%_52%]`}
          style={{
            opacity: 1,
            transform: imgTransform,
            transformOrigin: 'center center',
            filter: blurStyle,
          }}
        />
      ) : !seqReady ? (
        <>
          <img
            src="/arctic/igloo_sunlit_hero.webp"
            alt=""
            loading="eager"
            decoding="async"
            className="igloo-photo-day absolute inset-0 h-full w-full object-cover object-[72%_52%]"
            style={{
              opacity: 'calc(1 - var(--igloo-fade, 0))',
              transform: imgTransform,
              transformOrigin: '72% 60%',
              willChange: 'opacity, transform',
            }}
          />
          <img
            src="/arctic/igloo_twilight_hero.webp"
            alt=""
            loading="eager"
            decoding="async"
            className="igloo-photo-dusk absolute inset-0 h-full w-full object-cover object-[72%_52%]"
            style={{
              opacity: 'var(--igloo-fade, 0)',
              transform: imgTransform,
              transformOrigin: '72% 60%',
              willChange: 'opacity, transform',
            }}
          />
        </>
      ) : null}

      {/* True 240-frame Blender Cycles 3D camera push-in + @lofitheyeti scroll cinema */}
      {!isAmbient && <GlacierScrollSequence isDark={isDark} onReadyState={setSeqReady} />}

      {/* Subtle readability veil in Daylight */}
      <div
        className="absolute inset-0"
        style={{
          opacity: isAmbient ? (isDark ? 0 : 1) : 'calc(1 - var(--dusk-t, 0))',
          background: isAmbient
            ? 'linear-gradient(180deg, rgba(246, 248, 251, 0.36) 0%, rgba(235, 243, 250, 0.24) 55%, rgba(226, 237, 247, 0.40) 100%)'
            : 'linear-gradient(90deg, rgba(246, 248, 251, 0.84) 0%, rgba(246, 248, 251, 0.56) 38%, rgba(246, 248, 251, 0.08) 68%, rgba(246, 248, 251, 0.0) 100%)',
          willChange: 'opacity',
          transition: isAmbient ? 'opacity 300ms ease-out' : undefined,
        }}
      />

      {/* Progressive smooth twilight readability veil matching --dusk-t continuously */}
      <div
        className="absolute inset-0"
        style={{
          opacity: isAmbient ? (isDark ? 0.56 : 0) : 'calc(var(--dusk-t, 0) * 0.62)',
          background: isAmbient
            ? 'linear-gradient(180deg, rgba(7, 16, 29, 0.42) 0%, rgba(7, 16, 29, 0.28) 52%, rgba(7, 16, 29, 0.52) 100%)'
            : 'linear-gradient(180deg, rgba(5, 11, 22, 0.34) 0%, rgba(5, 11, 22, 0.48) 58%, rgba(4, 9, 18, 0.72) 100%)',
          willChange: 'opacity',
          transition: isAmbient ? 'opacity 300ms ease-out' : undefined,
        }}
      />

      {/* Dark-mode readability veils: mobile full-height + desktop left-column scrim keeping right igloo crisp */}
      {!isAmbient && isDark && (
        <>
          <div
            className="absolute inset-0 lg:hidden"
            style={{
              background:
                'linear-gradient(180deg, rgba(5, 11, 22, 0.48) 0%, rgba(5, 11, 22, 0.68) 52%, rgba(4, 9, 18, 0.80) 100%)',
            }}
          />
          <div
            className="absolute inset-0 hidden lg:block"
            style={{
              background:
                'linear-gradient(90deg, rgba(5, 11, 22, 0.82) 0%, rgba(5, 11, 22, 0.66) 36%, rgba(5, 11, 22, 0.24) 60%, rgba(5, 11, 22, 0.0) 80%)',
            }}
          />
        </>
      )}
    </div>
  );
};

/**
 * Beginner-Friendly "Inside the Igloo" Visual Hub (`IglooHearthPortalCard`).
 * Explains in plain everyday English (with concrete examples!) what Glacier does.
 */
export const IglooHearthPortalCard: React.FC<{
  onOpenChecker?: () => void;
  onOpenRentRefund: () => void;
  onOpenFirewall: () => void;
  onOpenMarkets?: () => void;
  onOpenTribunal?: () => void;
}> = ({ onOpenChecker, onOpenRentRefund, onOpenFirewall, onOpenMarkets }) => {
  const [entered, setEntered] = React.useState(false);

  const toggle = (next: boolean) => {
    setEntered(next);
    if (next) acousticDirector.playCopyChime();
    else acousticDirector.playTabSlide();
  };

  if (!entered) {
    return (
      <div className="flex min-h-[72px] flex-col items-start justify-end lg:min-h-[420px] lg:items-end lg:translate-y-8">
        <button
          type="button"
          onClick={() => toggle(true)}
          className="group inline-flex items-center gap-2.5 px-3.5 py-2.5 text-left shadow-lg transition hover:-translate-y-0.5"
          style={{
            background: 'rgba(7, 16, 29, 0.88)',
            backdropFilter: 'blur(16px)',
            WebkitBackdropFilter: 'blur(16px)',
            border: '1px solid rgba(229, 154, 60, 0.50)',
            borderRadius: '9999px',
          }}
        >
          <span
            className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full"
            style={{ background: 'rgba(229, 154, 60, 0.2)', color: '#f2b461' }}
          >
            <Flame className="h-3.5 w-3.5" />
          </span>
          <span className="text-[12px] font-semibold text-[#f6f8fb]">
            4 Free Safety Tools
          </span>
          <ArrowRight className="ml-0.5 h-3.5 w-3.5 text-[#f2b461] transition-transform group-hover:translate-x-0.5" />
        </button>
      </div>
    );
  }

  const tools = [
    {
      icon: ShieldCheck,
      badge: 'Free · Live Chain',
      title: 'Check if a Coin is Safe',
      desc: 'See how much real cash is inside the pool, whether top wallets belong to the creator, and whether you can sell.',
      example: 'Paste $LOFI or any 0x coin address.',
      cta: 'Check a Coin',
      accent: '#7cc4df',
      onClick: onOpenChecker ?? onOpenFirewall,
    },
    {
      icon: Wallet,
      badge: '0% Fee Refund',
      title: 'Get Back Locked SUI',
      desc: 'Every token leaves behind a tiny storage deposit. Close empty $0 accounts and send real SUI straight back to you.',
      example: '25 empty coins ≈ +0.05 SUI refunded.',
      cta: 'Scan My Wallet',
      accent: '#f2b461',
      onClick: onOpenRentRefund,
    },
    {
      icon: Flame,
      badge: 'Pre-Sign Check',
      title: 'Check a Link or Transaction',
      desc: 'Simulate any unsigned transaction or suspicious website before clicking Approve in your wallet.',
      example: 'Catches hidden drains & fake airdrop sites.',
      cta: 'Check Before Signing',
      accent: '#7cc4df',
      onClick: onOpenFirewall,
    },
    {
      icon: ArrowLeftRight,
      badge: '8 Live DEX Routes',
      title: 'Compare Best Swap Prices',
      desc: 'Checks Cetus, Aftermath, Momentum, Magma, DeepBook, Turbos & Bluefin at once and links to the official DEX.',
      example: 'Compare payout for 10 SUI → USDC right now.',
      cta: 'Compare Prices',
      accent: '#5ec29f',
      onClick: onOpenMarkets ?? onOpenChecker ?? onOpenFirewall,
    },
  ];

  return (
    <div
      className="animate-citadel-in space-y-4 p-5 sm:p-6"
      style={{
        backgroundColor: 'rgba(7, 16, 29, 0.90)',
        backgroundImage:
          'radial-gradient(520px circle at 50% 0%, rgba(229, 154, 60, 0.22), rgba(7, 16, 29, 0.92) 72%)',
        backdropFilter: 'blur(12px)',
        WebkitBackdropFilter: 'blur(12px)',
        border: '1px solid rgba(229, 154, 60, 0.45)',
        borderRadius: '10px',
      }}
    >
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[0.14em] text-[#f2b461]">
            <Flame className="h-3.5 w-3.5" /> Glacier Tools
          </p>
          <h3 className="font-editorial mt-1 text-[25px] leading-tight text-[#f6f8fb]">
            Pick what you want to do
          </h3>
          <p className="mt-1 text-[12px] text-[#b4c7dc]">
            Read-only checks — nothing touches your wallet unless you approve it yourself.
          </p>
        </div>
        <button
          type="button"
          onClick={() => toggle(false)}
          className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-[5px] border border-white/25 bg-[#07101d]/75 px-3 text-[11.5px] font-medium text-[#f1f5fa] transition hover:bg-white/10"
        >
          <X className="h-3.5 w-3.5" /> Close
        </button>
      </div>

      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
        {tools.map((t) => {
          const Icon = t.icon;
          return (
            <button
              key={t.title}
              type="button"
              onClick={t.onClick}
              className="group flex flex-col justify-between rounded-[7px] border border-white/15 bg-[#07101d]/78 p-3.5 text-left transition hover:border-[#f2b461]/65 hover:bg-[#112136]/90"
            >
              <div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[10px] font-semibold uppercase tracking-[0.08em]" style={{ color: t.accent }}>
                    {t.badge}
                  </span>
                  <Icon className="h-3.5 w-3.5 opacity-85" style={{ color: t.accent }} />
                </div>
                <p className="mt-1.5 text-[13.5px] font-semibold text-[#f6f8fb]">{t.title}</p>
                <p className="mt-1 text-[11.5px] leading-snug text-[#b4c7dc]">{t.desc}</p>
                <p className="mt-1.5 text-[10.5px] text-[#849bb5]">{t.example}</p>
              </div>
              <span
                className="mt-2.5 inline-flex items-center gap-1 text-[11.5px] font-semibold transition-transform group-hover:translate-x-0.5"
                style={{ color: t.accent }}
              >
                {t.cta} <ArrowRight className="h-3 w-3" />
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
};
