import React from 'react';
import {
  ArrowRight,
  ArrowUpRight,
  Box,
  Crown,
  Database,
  Droplets,
  Radio,
  Search,
  Shield,
} from 'lucide-react';
import { useCitadelStore } from '../../stores/useCitadelStore';
import { useGlassTilt } from '../../design-system/useGlassTilt';

const DEPLOYED_EXPLORER =
  'https://suiscan.xyz/testnet/object/0x7fff882917f0125c24c76a080180c74309ac71a1836628d15b227ede7c8b0f35';

const HERO_LOOKS = [
  { code: '01', name: 'The City Classic', img: '/runway/look-1-1080.webp', orb: '#22d3ee' },
  { code: '02', name: 'Vibe Coder', img: '/runway/look-2-1080.webp', orb: '#e8c474' },
  { code: '03', name: 'Volcanic Inferno', img: '/runway/look-3-1080.webp', orb: '#df7b3e' },
  { code: '04', name: 'Glitch Snowboard', img: '/runway/look-4-1080.webp', orb: '#8ea8bd' },
  { code: '05', name: 'Prophecy Paladin', img: '/runway/look-5-1080.webp', orb: '#4fae7b' },
  { code: '06', name: 'Cryo Sovereign', img: '/runway/look-6-1080.webp', orb: '#60a5fa' },
] as const;

/**
 * Overview (`SanctuaryModule.tsx`) — Astra 6.3 **Cinematic Glass Deck (Round 2)**.
 *  1. Airy AAA Hero Stage with live 6-look canonical @lofitheyeti switcher
 *     (crossfade + blur-to-sharp + ambient orb hue shift across 420ms)
 *  2. Single Frosted Glass Deck (3 status orbs + inline universal inspect bar)
 *  3. Quiet Bottom Ambient Strip (direct launches + live Testnet contract link)
 */
export const SanctuaryOverview: React.FC<{ onOpen3D?: () => void }> = ({ onOpen3D }) => {
  const setDistrict = useCitadelStore((s) => s.setDistrict);
  const setShieldTab = useCitadelStore((s) => s.setShieldTab);
  const setScannedAddress = useCitadelStore((s) => s.setScannedAddress);
  const networkMode = useCitadelStore((s) => s.networkMode);
  const circuitBreakerPaused = useCitadelStore((s) => s.circuitBreakerPaused);
  const squadMission = useCitadelStore((s) => s.squadMission);
  const squadPlaying = useCitadelStore((s) => s.squadPlaying);
  const squadTamperIndex = useCitadelStore((s) => s.squadTamperIndex);
  const artifacts = useCitadelStore((s) => s.artifacts);

  const [query, setQuery] = React.useState('');
  const [lookIdx, setLookIdx] = React.useState(0);
  const tilt = useGlassTilt(3.5);
  const activeLook = HERO_LOOKS[lookIdx]!;

  // Smoothly shift living backdrop orb accent when swapping hero Yeti look
  React.useEffect(() => {
    document.documentElement.style.setProperty('--ambient-accent', activeLook.orb);
  }, [activeLook.orb]);

  const squadTampered = squadTamperIndex !== null || squadMission?.integrityValid === false;
  const squadVetoed = Boolean(squadMission?.vetoed);
  const squadState = squadTampered
    ? { label: 'Tamper caught', color: 'var(--danger)' }
    : squadPlaying
      ? { label: 'Running', color: 'var(--accent)' }
      : squadVetoed
        ? { label: 'Vetoed', color: 'var(--danger)' }
        : { label: '5 Yetis ready', color: 'var(--ok)' };

  const networkLabel =
    networkMode === 'mainnet' ? 'Mainnet' : networkMode === 'testnet' ? 'Testnet' : 'Sandbox';

  const handleInspect = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = query.trim();
    if (cleaned.startsWith('0x') && !cleaned.includes('::')) setScannedAddress(cleaned);
    if (cleaned) {
      const nextUrl = new URL(window.location.href);
      nextUrl.searchParams.set('scan', cleaned);
      window.history.replaceState(null, '', nextUrl.toString());
    }
    setShieldTab('deep');
    setDistrict('shield');
  };

  return (
    <div className="mx-auto flex min-h-full w-full max-w-[1160px] flex-col justify-between gap-10 pb-4 pt-2 sm:gap-12 sm:pt-6">
      {/* Zone 1: Airy AAA Hero Stage */}
      <section className="grid grid-cols-1 items-center gap-10 lg:grid-cols-12">
        <div className="lg:col-span-7">
          <h1
            className="display-heading text-[44px] font-semibold leading-[1.02] tracking-[-0.025em] sm:text-[64px]"
            style={{ color: 'var(--text-primary)' }}
          >
            Lofi Citadel
          </h1>
          <p
            className="mt-4 max-w-lg text-[16px] leading-relaxed sm:text-[18px]"
            style={{ color: 'var(--text-secondary)' }}
          >
            The Sui security deck built with five canonical Yeti agents, live DEX routing, Walrus proofs, and real clean-water impact.
          </p>

          <div className="mt-8 flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={() => (onOpen3D ? onOpen3D() : setDistrict('squad'))}
              className="btn-primary inline-flex h-12 items-center gap-2 rounded-full px-7 text-[14px] font-semibold"
            >
              Launch Citadel
              <ArrowRight className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => setDistrict('vault')}
              className="btn-secondary inline-flex h-12 items-center gap-2 rounded-full px-6 text-[14px] font-medium"
            >
              <Crown className="h-4 w-4" style={{ color: 'var(--accent)' }} />
              Yeti Runway
            </button>
          </div>
        </div>

        {/* Floating Hero Character Showcase + Live 6-Look Ambient Switcher */}
        <div className="flex flex-col items-center gap-3 lg:col-span-5 lg:items-end">
          <div
            ref={tilt.ref}
            onMouseMove={tilt.onMouseMove}
            onMouseLeave={tilt.onMouseLeave}
            className="glass-deck glass-tilt relative flex h-[300px] w-full max-w-[348px] items-end justify-center sm:h-[360px]"
            style={{
              background: `radial-gradient(ellipse 76% 68% at 50% 34%, color-mix(in srgb, ${activeLook.orb} 22%, transparent), var(--glass-bg) 78%)`,
              transition: 'background 420ms cubic-bezier(0.2, 0.8, 0.2, 1)',
            }}
          >
            <img
              key={activeLook.code}
              src={activeLook.img}
              alt={`${activeLook.name} @lofitheyeti`}
              className="hero-look-in pointer-events-none h-[92%] w-auto select-none object-contain drop-shadow-[0_24px_40px_rgba(0,0,0,0.42)]"
            />
            {onOpen3D && (
              <button
                type="button"
                onClick={onOpen3D}
                className="btn-secondary absolute bottom-4 right-4 inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-[11px] font-medium backdrop-blur-md"
              >
                <Box className="h-3.5 w-3.5" style={{ color: 'var(--accent)' }} />
                3D View
              </button>
            )}
          </div>

          {/* Minimal 6-Look Switcher Strip */}
          <div
            className="flex w-full max-w-[348px] items-center justify-between gap-2 px-1"
            role="tablist"
            aria-label="Hero Yeti look switcher"
          >
            <span className="truncate text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
              <span className="tabular-mono mr-1.5" style={{ color: 'var(--text-muted)' }}>
                {activeLook.code}
              </span>
              {activeLook.name}
            </span>
            <div className="flex shrink-0 items-center gap-1.5">
              {HERO_LOOKS.map((look, idx) => {
                const selected = idx === lookIdx;
                return (
                  <button
                    key={look.code}
                    type="button"
                    role="tab"
                    aria-selected={selected}
                    aria-label={`Preview ${look.name}`}
                    onClick={() => setLookIdx(idx)}
                    className="h-2.5 rounded-full transition-all duration-300"
                    style={{
                      width: selected ? '20px' : '10px',
                      background: selected ? look.orb : 'var(--glass-border-strong)',
                    }}
                  />
                );
              })}
            </div>
          </div>
        </div>
      </section>

      {/* Zone 2: Single Frosted Glass Deck (3 Status Orbs + Inline Universal Inspect) */}
      <section aria-labelledby="inspect-deck-title" className="glass-deck p-5 sm:p-7">
        <div
          className="flex flex-wrap items-center justify-between gap-4 pb-5"
          style={{ borderBottom: '1px solid var(--glass-border)' }}
        >
          <h2 id="inspect-deck-title" className="sr-only">
            Inspect Sui address, token, wallet, or transaction
          </h2>
          <div className="flex flex-wrap items-center gap-6 text-[13px]">
            <span className="inline-flex items-center gap-2 font-medium" style={{ color: 'var(--text-primary)' }}>
              <span
                className="h-2 w-2 rounded-full"
                style={{ background: circuitBreakerPaused ? 'var(--danger)' : 'var(--ok)' }}
              />
              {circuitBreakerPaused ? 'Shield paused' : 'Shield operational'}
            </span>
            <span className="inline-flex items-center gap-2 font-medium" style={{ color: 'var(--text-primary)' }}>
              <span className="h-2 w-2 rounded-full" style={{ background: squadState.color }} />
              {squadState.label}
            </span>
            <span className="inline-flex items-center gap-2 font-medium" style={{ color: 'var(--text-primary)' }}>
              <span className="h-2 w-2 rounded-full" style={{ background: 'var(--accent)' }} />
              Sui {networkLabel}
            </span>
          </div>
          <span className="text-xs" style={{ color: 'var(--text-muted)' }}>
            Read-only safe · No wallet required
          </span>
        </div>

        <form onSubmit={handleInspect} className="mt-5 flex flex-col gap-3 sm:flex-row">
          <div
            className="flex flex-1 items-center gap-3 rounded-2xl px-4 py-3 transition"
            style={{ background: 'var(--glass-inset)', border: '1px solid var(--glass-border)' }}
          >
            <Search className="h-4 w-4 shrink-0" style={{ color: 'var(--accent)' }} />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Paste URL, 0x... coin type, wallet address, or transaction digest"
              aria-label="Inspect Sui address, token, URL, or transaction digest"
              className="tabular-mono w-full bg-transparent text-[13px] outline-none"
              style={{ color: 'var(--text-primary)' }}
            />
          </div>
          <button
            type="submit"
            className="btn-primary inline-flex h-12 shrink-0 items-center justify-center gap-2 rounded-2xl px-7 text-[13px] font-semibold"
          >
            Inspect
            <ArrowRight className="h-4 w-4" />
          </button>
        </form>

        {/* Astra 6.3: 3 crisp stacked editorial rows inside the single frosted deck */}
        <div className="mt-5">
          <div
            className="grid grid-cols-1 gap-1 py-3.5 sm:grid-cols-[150px_1fr_auto] sm:items-baseline sm:gap-4"
            style={{ borderTop: '1px solid var(--glass-border)' }}
          >
            <span className="tabular-mono text-[11px] uppercase tracking-[0.08em]" style={{ color: 'var(--text-muted)' }}>
              Vault Posture
            </span>
            <p className="text-[15px] font-medium tabular-nums" style={{ color: 'var(--text-primary)' }}>
              Sui {networkLabel} · <span className="font-normal" style={{ color: 'var(--text-secondary)' }}>yeti_tribunal live (fail-closed PCRs)</span>
            </p>
            <a
              href={DEPLOYED_EXPLORER}
              target="_blank"
              rel="noopener noreferrer"
              className="tabular-mono inline-flex items-center gap-1 text-[11px] transition hover:opacity-80"
              style={{ color: 'var(--accent)' }}
            >
              0x7fff…0f35 <ArrowUpRight className="h-3 w-3" />
            </a>
          </div>

          <div
            className="grid grid-cols-1 gap-1 py-3.5 sm:grid-cols-[150px_1fr_auto] sm:items-baseline sm:gap-4"
            style={{ borderTop: '1px solid var(--glass-border)' }}
          >
            <span className="tabular-mono text-[11px] uppercase tracking-[0.08em]" style={{ color: 'var(--text-muted)' }}>
              Agent Activity
            </span>
            <p className="truncate text-[14px]" style={{ color: 'var(--text-primary)' }}>
              {squadMission?.posts?.at(-1)
                ? `${squadMission.posts.at(-1)!.from.toUpperCase()} — ${squadMission.posts.at(-1)!.headline}`
                : '5 specialist Yetis standing by to audit tokens, route DEX trades, and seal ML-DSA-65 proofs.'}
            </p>
            <button
              type="button"
              onClick={() => setDistrict('squad')}
              className="tabular-mono inline-flex items-center gap-1 text-[11px] transition hover:opacity-80"
              style={{ color: 'var(--accent)' }}
            >
              Open 3D Squad <ArrowRight className="h-3 w-3" />
            </button>
          </div>

          <div
            className="grid grid-cols-1 gap-1 pt-3.5 sm:grid-cols-[150px_1fr_auto] sm:items-baseline sm:gap-4"
            style={{ borderTop: '1px solid var(--glass-border)' }}
          >
            <span className="tabular-mono text-[11px] uppercase tracking-[0.08em]" style={{ color: 'var(--text-muted)' }}>
              Risk Signal
            </span>
            <p className="text-[14px]" style={{ color: 'var(--text-primary)' }}>
              <span
                className="font-medium"
                style={{ color: squadTampered || squadVetoed || circuitBreakerPaused ? 'var(--danger)' : 'var(--ok)' }}
              >
                {circuitBreakerPaused ? 'Paused' : squadTampered ? 'Tamper Caught' : squadVetoed ? 'Veto Active' : 'Nominal'}
              </span>
              <span className="mx-2" style={{ color: 'var(--text-muted)' }}>·</span>
              <span style={{ color: 'var(--text-secondary)' }}>
                {circuitBreakerPaused
                  ? 'Circuit breaker halted signing'
                  : squadTampered
                    ? 'ML-DSA-65 integrity alert triggered'
                    : squadVetoed
                      ? 'Sentinel blocked a high-risk action'
                      : `${artifacts.length} verified Walrus proof${artifacts.length === 1 ? '' : 's'} · 0 pending approvals`}
              </span>
            </p>
            <button
              type="button"
              onClick={() => { setShieldTab('cleaner'); setDistrict('shield'); }}
              className="tabular-mono inline-flex items-center gap-1 text-[11px] transition hover:opacity-80"
              style={{ color: 'var(--text-secondary)' }}
            >
              Security <ArrowRight className="h-3 w-3" />
            </button>
          </div>
        </div>
      </section>

      {/* Zone 3: Quiet Bottom Ambient Strip */}
      <footer
        className="flex flex-wrap items-center justify-between gap-4 pt-4 text-[13px]"
        style={{ borderTop: '1px solid var(--glass-border)', color: 'var(--text-secondary)' }}
      >
        <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
          <button type="button" onClick={() => { setShieldTab('cleaner'); setDistrict('shield'); }} className="inline-flex items-center gap-1.5 transition hover:opacity-80" style={{ color: 'var(--text-primary)' }}>
            <Shield className="h-3.5 w-3.5" style={{ color: 'var(--accent)' }} /> Reclaim SUI rent
          </button>
          <button type="button" onClick={() => setDistrict('squad')} className="inline-flex items-center gap-1.5 transition hover:opacity-80">
            <Radio className="h-3.5 w-3.5" /> AI Squad
          </button>
          <button type="button" onClick={() => setDistrict('walrus')} className="inline-flex items-center gap-1.5 transition hover:opacity-80">
            <Database className="h-3.5 w-3.5" /> Walrus Archive ({artifacts.length})
          </button>
          <button type="button" onClick={() => setDistrict('wellspring')} className="inline-flex items-center gap-1.5 transition hover:opacity-80">
            <Droplets className="h-3.5 w-3.5" /> Clean Water
          </button>
        </div>

        <a
          href={DEPLOYED_EXPLORER}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-1.5 text-xs transition hover:opacity-80"
          style={{ color: 'var(--text-muted)' }}
        >
          <span className="tabular-mono">yeti_tribunal · 0x7fff…0f35</span>
          <ArrowUpRight className="h-3.5 w-3.5" />
        </a>
      </footer>
    </div>
  );
};

export const SanctuaryPanel = SanctuaryOverview;
