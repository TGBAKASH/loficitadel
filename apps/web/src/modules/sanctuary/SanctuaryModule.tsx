import React from 'react';
import {
  ArrowRight,
  ArrowUpRight,
  ChevronLeft,
  ChevronRight,
  Search,
} from 'lucide-react';
import { LOFI_COIN_TYPE } from '@lofi-citadel/shared-types';
import { formatUsdCompact } from '@lofi-citadel/sui-engine';
import {
  fetchDeepBookPoolsDirect,
  fetchDexScreenerTokenDirect,
  fetchLiveSuiUsdPrice,
} from '../../lib/liveDataClient';
import { runSwarmInvestigation } from '../../lib/swarmController';
import { useCitadelStore } from '../../stores/useCitadelStore';

const DEPLOYED_EXPLORER =
  'https://suiscan.xyz/testnet/object/0x7fff882917f0125c24c76a080180c74309ac71a1836628d15b227ede7c8b0f35';

const HERO_LOOKS = [
  { code: '01', name: 'The City Classic', img: '/runway/look-1-1080.webp' },
  { code: '02', name: 'Vibe Coder', img: '/runway/look-2-1080.webp' },
  { code: '03', name: 'Volcanic Inferno', img: '/runway/look-3-1080.webp' },
  { code: '04', name: 'Glitch Snowboard', img: '/runway/look-4-1080.webp' },
  { code: '05', name: 'Prophecy Paladin', img: '/runway/look-5-1080.webp' },
  { code: '06', name: 'Cryo Sovereign', img: '/runway/look-6-1080.webp' },
] as const;

/**
 * Editorial Index Overview (`SanctuaryModule.tsx`).
 * Pure flat matte layout, crisp 1px structural rules, monochrome primary CTA,
 * zero glowing orbs, zero frosted card soup, zero buzzword marketing copy.
 */
export const SanctuaryOverview: React.FC<{ onOpen3D?: () => void }> = ({ onOpen3D }) => {
  const setDistrict = useCitadelStore((s) => s.setDistrict);
  const setShieldTab = useCitadelStore((s) => s.setShieldTab);
  const setScannedAddress = useCitadelStore((s) => s.setScannedAddress);
  const networkMode = useCitadelStore((s) => s.networkMode);
  const circuitBreakerPaused = useCitadelStore((s) => s.circuitBreakerPaused);
  const artifacts = useCitadelStore((s) => s.artifacts);

  const [query, setQuery] = React.useState('');
  const [lookIdx, setLookIdx] = React.useState(0);
  const [liveSuiUsd, setLiveSuiUsd] = React.useState<number | null>(null);
  const [lofiStats, setLofiStats] = React.useState<{
    priceUsd: number;
    liqUsd: number;
    vol24hUsd: number;
  } | null>(null);
  const [poolCount, setPoolCount] = React.useState<number | null>(null);
  const activeLook = HERO_LOOKS[lookIdx]!;

  React.useEffect(() => {
    let alive = true;
    void fetchLiveSuiUsdPrice().then((r) => {
      if (alive && r.live) setLiveSuiUsd(r.price);
    });
    void fetchDexScreenerTokenDirect(LOFI_COIN_TYPE).then((m) => {
      if (alive && m?.found) {
        setLofiStats({
          priceUsd: m.priceUsd,
          liqUsd: m.totalLiquidityUsd,
          vol24hUsd: m.totalVolume24hUsd,
        });
      }
    });
    void fetchDeepBookPoolsDirect('mainnet').then((list) => {
      if (alive && list.length > 0) setPoolCount(list.length);
    });
    return () => { alive = false; };
  }, []);

  const handleInspect = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = query.trim();
    if (!cleaned) {
      setShieldTab('deep');
      setDistrict('shield');
      return;
    }
    if (cleaned.startsWith('0x') && !cleaned.includes('::')) setScannedAddress(cleaned);
    void runSwarmInvestigation(cleaned, networkMode === 'testnet' ? 'testnet' : 'mainnet');
    setDistrict('squad');
  };

  const quickCheck = (target: string) => {
    setQuery(target);
    void runSwarmInvestigation(target, 'mainnet');
    setDistrict('squad');
  };

  return (
    <div className="mx-auto flex min-h-full w-full max-w-[1200px] flex-col justify-between gap-10 pb-6 pt-4 sm:pt-8">
      {/* Row 1: Stark Editorial Split (Action on Left, Flat Studio Specimen on Right) */}
      <section className="grid grid-cols-1 items-end gap-10 lg:grid-cols-12 lg:gap-12">
        <div className="flex flex-col justify-center pb-2 lg:col-span-7">
          <div className="mb-4 flex items-center gap-2 text-[12px]" style={{ color: 'var(--text-secondary)' }}>
            <span
              className="h-1.5 w-1.5 rounded-full"
              style={{ background: circuitBreakerPaused ? 'var(--danger)' : 'var(--ok)' }}
            />
            <span>{circuitBreakerPaused ? 'Circuit breaker paused' : 'Shield operational'}</span>
            <span style={{ color: 'var(--text-muted)' }}>·</span>
            <span className="capitalize">Sui {networkMode}</span>
          </div>

          <h1
            className="display-heading text-[38px] font-medium leading-[1.04] tracking-[-0.035em] sm:text-[54px]"
            style={{ color: 'var(--text-primary)' }}
          >
            Lofi Citadel
          </h1>

          <p
            className="mt-4 max-w-[520px] text-[15px] leading-[1.6] sm:text-[16px]"
            style={{ color: 'var(--text-secondary)' }}
          >
            Check any Sui coin, wallet, URL, or transaction before you sign. Live contract verification, DEX quotes, and storage rent refunds.
          </p>

          {/* Primary Action: Straight Rectangular Search / Inspect Bar */}
          <form onSubmit={handleInspect} className="mt-8 flex max-w-[560px] flex-col gap-2 sm:flex-row">
            <div
              className="flex min-w-0 flex-1 items-center gap-2.5 rounded-[4px] px-3.5 py-2.5"
              style={{ background: 'var(--surface)', border: '1px solid var(--line-strong)' }}
            >
              <Search className="h-4 w-4 shrink-0" style={{ color: 'var(--text-muted)' }} />
              <input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Paste URL, 0x... coin type, wallet, or tx digest"
                aria-label="Inspect Sui address, token, URL, or transaction digest"
                className="tabular-mono w-full bg-transparent text-[13px] outline-none"
                style={{ color: 'var(--text-primary)' }}
              />
            </div>
            <button
              type="submit"
              className="btn-primary inline-flex h-[44px] shrink-0 items-center justify-center gap-2 rounded-[4px] px-6 text-[13px] font-medium"
            >
              Inspect
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </form>

          {/* Quiet Plain Text Try-Links */}
          <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-[12px]" style={{ color: 'var(--text-muted)' }}>
            <span>Try:</span>
            <button type="button" onClick={() => quickCheck(LOFI_COIN_TYPE)} className="underline underline-offset-4 transition hover:opacity-80" style={{ color: 'var(--text-secondary)' }}>
              LOFI
            </button>
            <button type="button" onClick={() => quickCheck('BLUB')} className="underline underline-offset-4 transition hover:opacity-80" style={{ color: 'var(--text-secondary)' }}>
              BLUB
            </button>
            <button type="button" onClick={() => quickCheck('HIPPO')} className="underline underline-offset-4 transition hover:opacity-80" style={{ color: 'var(--text-secondary)' }}>
              HIPPO
            </button>
            <span className="ml-auto hidden sm:inline">Read-only · No wallet required</span>
          </div>

          {/* Flat Action Links (not puffy pills!) */}
          <div className="mt-8 flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={() => (onOpen3D ? onOpen3D() : setDistrict('squad'))}
              className="btn-secondary inline-flex h-9 items-center gap-2 rounded-[4px] px-4 text-[13px] font-medium"
            >
              Launch Citadel
            </button>
            <button
              type="button"
              onClick={() => setDistrict('vault')}
              className="btn-ghost inline-flex h-9 items-center gap-1.5 px-2 text-[13px] font-medium"
            >
              Yeti Runway <ArrowRight className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => { setShieldTab('cleaner'); setDistrict('shield'); }}
              className="btn-ghost inline-flex h-9 items-center gap-1.5 px-2 text-[13px] font-medium"
            >
              Reclaim SUI rent <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>

        {/* Right: Flat Studio Specimen Frame (zero glow, zero radial gradient!) */}
        <div className="lg:col-span-5">
          <figure
            className="overflow-hidden"
            style={{ background: 'var(--surface)', border: '1px solid var(--line)', borderRadius: '4px' }}
          >
            <div className="relative flex h-[310px] items-end justify-center sm:h-[360px]" style={{ background: 'var(--glass-inset)' }}>
              <img
                key={activeLook.code}
                src={activeLook.img}
                alt={`${activeLook.name} @lofitheyeti`}
                className="hero-look-in pointer-events-none h-[90%] w-auto select-none object-contain"
              />
              {onOpen3D && (
                <button
                  type="button"
                  onClick={onOpen3D}
                  className="btn-secondary absolute right-3 top-3 rounded-[3px] px-2.5 py-1 text-[11px] font-medium"
                  style={{ background: 'var(--surface)' }}
                >
                  3D View
                </button>
              )}
            </div>

            <figcaption
              className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5"
              style={{ borderTop: '1px solid var(--line)' }}
            >
              <span className="truncate text-[12px] font-medium" style={{ color: 'var(--text-primary)' }}>
                {activeLook.name}
              </span>
              <div className="flex items-center gap-1" role="tablist" aria-label="Hero Yeti look switcher">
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
                      className="tabular-mono inline-flex h-6 items-center justify-center rounded-[2px] px-1.5 text-[10px] transition"
                      style={{
                        color: selected ? 'var(--btn-fg)' : 'var(--text-muted)',
                        background: selected ? 'var(--btn-bg)' : 'transparent',
                      }}
                    >
                      {look.code}
                    </button>
                  );
                })}
                <button
                  type="button"
                  onClick={() => setLookIdx((i) => (i - 1 + HERO_LOOKS.length) % HERO_LOOKS.length)}
                  aria-label="Previous Yeti look"
                  className="ml-1 inline-flex h-6 w-6 items-center justify-center rounded-[2px] transition hover:opacity-70"
                  style={{ border: '1px solid var(--line)', color: 'var(--text-secondary)' }}
                >
                  <ChevronLeft className="h-3 w-3" />
                </button>
                <button
                  type="button"
                  onClick={() => setLookIdx((i) => (i + 1) % HERO_LOOKS.length)}
                  aria-label="Next Yeti look"
                  className="inline-flex h-6 w-6 items-center justify-center rounded-[2px] transition hover:opacity-70"
                  style={{ border: '1px solid var(--line)', color: 'var(--text-secondary)' }}
                >
                  <ChevronRight className="h-3 w-3" />
                </button>
              </div>
            </figcaption>
          </figure>
        </div>
      </section>

      {/* Row 2: Flat Horizontal Ledger Strip (pure 1px hairlines, ZERO card box) */}
      <section
        aria-label="Live Sui market figures"
        className="grid grid-cols-2 divide-y sm:grid-cols-4 sm:divide-x sm:divide-y-0"
        style={{ borderTop: '1px solid var(--line)', borderBottom: '1px solid var(--line)', borderColor: 'var(--line)' }}
      >
        <div className="py-4 sm:pr-6">
          <p className="text-[11px]" style={{ color: 'var(--text-muted)' }}>SUI / USD</p>
          <p className="tabular-mono mt-1 text-[16px] font-medium" style={{ color: 'var(--text-primary)' }}>
            {liveSuiUsd !== null ? `$${liveSuiUsd.toFixed(3)}` : '—'}
          </p>
        </div>
        <div className="py-4 sm:px-6" style={{ borderColor: 'var(--line)' }}>
          <p className="text-[11px]" style={{ color: 'var(--text-muted)' }}>LOFI Price</p>
          <p className="tabular-mono mt-1 text-[16px] font-medium" style={{ color: 'var(--text-primary)' }}>
            {lofiStats ? formatUsdCompact(lofiStats.priceUsd) : '—'}
          </p>
        </div>
        <div className="py-4 sm:px-6" style={{ borderColor: 'var(--line)' }}>
          <p className="text-[11px]" style={{ color: 'var(--text-muted)' }}>LOFI Liquidity</p>
          <p className="tabular-mono mt-1 text-[16px] font-medium" style={{ color: 'var(--text-primary)' }}>
            {lofiStats ? `${formatUsdCompact(lofiStats.liqUsd)} · ${formatUsdCompact(lofiStats.vol24hUsd)} vol` : '—'}
          </p>
        </div>
        <div className="py-4 sm:pl-6" style={{ borderColor: 'var(--line)' }}>
          <p className="text-[11px]" style={{ color: 'var(--text-muted)' }}>DeepBook Markets</p>
          <button
            type="button"
            onClick={() => setDistrict('deepbook')}
            className="tabular-mono mt-1 inline-flex items-center gap-1 text-[16px] font-medium transition hover:underline"
            style={{ color: 'var(--accent)' }}
          >
            {poolCount !== null ? `${poolCount} Pools` : 'Markets'}
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
        </div>
      </section>

      {/* Row 3: Clean Numbered 3-Column Utility Index */}
      <section className="grid grid-cols-1 gap-8 md:grid-cols-3">
        {[
          {
            num: '01',
            title: 'Agents',
            desc: 'Paste any coin CA, wallet, or URL to watch five specialists verify caps, liquidity, and exit routes step by step.',
            cta: 'Open 3D Squad',
            action: () => setDistrict('squad'),
          },
          {
            num: '02',
            title: 'Security',
            desc: 'Check mint/freeze authority, confirm official contracts, or reclaim locked SUI storage deposits from empty coins.',
            cta: 'Open Inspector',
            action: () => { setShieldTab('deep'); setDistrict('shield'); },
          },
          {
            num: '03',
            title: 'Markets',
            desc: 'Compare live swap quotes across Sui DEXes and inspect orderbook depth across 27 active DeepBook v3 pools.',
            cta: 'Open Markets',
            action: () => setDistrict('deepbook'),
          },
        ].map((item) => (
          <button
            key={item.num}
            type="button"
            onClick={item.action}
            className="group flex flex-col items-start text-left"
          >
            <span className="tabular-mono text-[11px]" style={{ color: 'var(--text-muted)' }}>
              {item.num}
            </span>
            <h2
              className="mt-1.5 text-[16px] font-medium tracking-[-0.01em]"
              style={{ color: 'var(--text-primary)' }}
            >
              {item.title}
            </h2>
            <p className="mt-1.5 text-[13px] leading-[1.55]" style={{ color: 'var(--text-secondary)' }}>
              {item.desc}
            </p>
            <span
              className="mt-3 inline-flex items-center gap-1 text-[12px] font-medium underline-offset-4 group-hover:underline"
              style={{ color: 'var(--text-primary)' }}
            >
              {item.cta} <ArrowRight className="h-3 w-3" />
            </span>
          </button>
        ))}
      </section>

      {/* Quiet Colophon Footer */}
      <footer
        className="flex flex-wrap items-center justify-between gap-4 pt-4 text-[12px]"
        style={{ borderTop: '1px solid var(--line)', color: 'var(--text-muted)' }}
      >
        <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
          <button type="button" onClick={() => setDistrict('walrus')} className="transition hover:underline" style={{ color: 'var(--text-secondary)' }}>
            Walrus Archive ({artifacts.length})
          </button>
          <button type="button" onClick={() => setDistrict('wellspring')} className="transition hover:underline" style={{ color: 'var(--text-secondary)' }}>
            Clean Water
          </button>
          <button type="button" onClick={() => setDistrict('sdk')} className="transition hover:underline" style={{ color: 'var(--text-secondary)' }}>
            SDK Docs
          </button>
          <button type="button" onClick={() => setDistrict('ops')} className="transition hover:underline" style={{ color: 'var(--text-secondary)' }}>
            Operations
          </button>
        </div>

        <a
          href={DEPLOYED_EXPLORER}
          target="_blank"
          rel="noopener noreferrer"
          className="tabular-mono inline-flex items-center gap-1 transition hover:underline"
          style={{ color: 'var(--text-secondary)' }}
        >
          yeti_tribunal · 0x7fff…0f35 <ArrowUpRight className="h-3 w-3" />
        </a>
      </footer>
    </div>
  );
};

export const SanctuaryPanel = SanctuaryOverview;
