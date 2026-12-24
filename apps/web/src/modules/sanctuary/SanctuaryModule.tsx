import React from 'react';
import {
  ArrowRight,
  ArrowUpRight,
  Box,
  CheckCircle2,
  Coins,
  Crown,
  Radio,
  Search,
  ShieldCheck,
  Sparkles,
  TrendingDown,
  TrendingUp,
} from 'lucide-react';
import { LOFI_COIN_TYPE, LOFI_FOUNDATION_TREASURY } from '@lofi-citadel/shared-types';
import {
  OFFICIAL_SUI_PROTOCOLS,
  SUPPORTED_SWAP_TOKENS,
  formatUsdCompact,
  type DexScreenerTokenSummary,
} from '@lofi-citadel/sui-engine';
import {
  fetchDeepBookPoolsDirect,
  fetchDexScreenerBatchDirect,
  fetchLiveSuiUsdPrice,
} from '../../lib/liveDataClient';
import { TokenAvatar } from '../../components/TokenAvatar';
import { SlidingTabs, TickFlashValue } from '../../design-system';
import { useCitadelStore } from '../../stores/useCitadelStore';

const DEPLOYED_EXPLORER =
  'https://suiscan.xyz/testnet/object/0x7fff882917f0125c24c76a080180c74309ac71a1836628d15b227ede7c8b0f35';

const WATCH_TOKENS = SUPPORTED_SWAP_TOKENS.filter(
  (t) => t.symbol !== 'USDC' && t.symbol !== 'USDT' && t.symbol !== 'SUI',
);

const SQUAD_ROLES: Array<{ name: string; role: string; color: string }> = [
  { name: 'GLACIER', role: 'Planner', color: '#0284C7' },
  { name: 'SENTINEL', role: 'Security', color: '#E11D48' },
  { name: 'ROUTER', role: 'Liquidity', color: '#D97706' },
  { name: 'ARCHIVIST', role: 'Proofs', color: '#6366F1' },
  { name: 'RIPPLE', role: 'Sell Test', color: '#059669' },
];

const PROTOCOL_SUMMARIES: Record<string, string> = {
  sui: 'Native Sui Layer-1 coin & core Move framework.',
  lofi: 'Official Lofi The Yeti token & community ecosystem.',
  walrus: 'Decentralized blob storage & verifiable data proofs.',
  deepbook: 'Native Sui central limit orderbook (CLOB) v3.',
  cetus: 'Concentrated liquidity DEX & swap router on Sui.',
  bluefin: 'Spot CLMM pools & perpetuals exchange.',
  turbos: 'Automated market maker & launchpool DEX.',
};

const TOKEN_DISPLAY_NAMES: Record<string, string> = {
  SUI: 'Sui Network',
  LOFI: 'Lofi The Yeti',
  WAL: 'Walrus Protocol',
  DEEP: 'DeepBook v3',
  CETUS: 'Cetus Protocol',
  BLUE: 'Bluefin',
  NS: 'SuiNS Name',
  BLUB: 'BLUB',
  HIPPO: 'SUDENG / HIPPO',
  FUD: 'FUD the Pug',
  SCA: 'Scallop',
  SEND: 'Send',
  BUCK: 'Bucket USD',
  AFSUI: 'Aftermath SUI',
  USDC: 'USD Coin',
  USDT: 'Tether USD',
};

function normType(raw: string): string {
  const parts = raw.trim().split('::');
  if (parts.length !== 3) return raw.trim().toLowerCase();
  const hex = parts[0]!.replace(/^0x/i, '').toLowerCase().padStart(64, '0');
  return `0x${hex}::${parts[1]!.toLowerCase()}::${parts[2]!.toLowerCase()}`;
}

function formatPrice(value: number): string {
  if (!Number.isFinite(value) || value <= 0) return '—';
  if (value >= 1) return `$${value.toFixed(2)}`;
  if (value >= 0.1) return `$${value.toFixed(4)}`;
  if (value >= 0.001) return `$${value.toFixed(5)}`;
  if (value >= 0.00001) return `$${value.toFixed(6)}`;
  if (value < 1e-12) return '< $0.0₁₁1';
  const str = value.toFixed(12).replace(/0+$/, '');
  const m = /^0\.(0+)(\d+)/.exec(str);
  if (m) {
    const subs = '₀₁₂₃₄₅₆₇₈₉';
    const subCount = String(m[1]!.length).split('').map((d) => subs[Number(d)] ?? d).join('');
    return `$0.0${subCount}${m[2]!.slice(0, 4)}`;
  }
  return `$${value.toFixed(6)}`;
}

/**
 * Flagship Home Command Deck (`SanctuaryModule.tsx`).
 * Bright Arctic Daylight default + Glacier Midnight dark mode toggle.
 * Full `@container workspace-pane` safe for both full-width and Home Split 3D.
 */
export const SanctuaryOverview: React.FC<{ onOpen3D?: () => void; isSplitPane?: boolean }> = ({
  onOpen3D,
  isSplitPane = false,
}) => {
  const setDistrict = useCitadelStore((s) => s.setDistrict);
  const setShieldTab = useCitadelStore((s) => s.setShieldTab);
  const setPendingRefundAddress = useCitadelStore((s) => s.setPendingRefundAddress);
  const setPendingSwapCoinType = useCitadelStore((s) => s.setPendingSwapCoinType);
  const setPendingDeepBookPool = useCitadelStore((s) => s.setPendingDeepBookPool);
  const requestCheckTarget = useCitadelStore((s) => s.requestCheckTarget);
  const networkMode = useCitadelStore((s) => s.networkMode);
  const walletAddress = useCitadelStore((s) => s.walletAddress);
  const artifacts = useCitadelStore((s) => s.artifacts);

  const [query, setQuery] = React.useState('');
  const [filterText, setFilterText] = React.useState('');
  const [refundAddr, setRefundAddr] = React.useState('');
  const [refundErr, setRefundErr] = React.useState<string | null>(null);
  const [tableTab, setTableTab] = React.useState<'tokens' | 'memes' | 'pools'>('tokens');
  const [suiUsd, setSuiUsd] = React.useState<number | null>(null);
  const [marketMap, setMarketMap] = React.useState<Map<string, DexScreenerTokenSummary>>(new Map());
  const [pools, setPools] = React.useState<Array<{ poolName: string; baseSymbol: string; quoteSymbol: string }>>([]);
  const [loading, setLoading] = React.useState(true);

  React.useEffect(() => {
    const ac = new AbortController();
    let alive = true;
    void fetchLiveSuiUsdPrice().then((r) => {
      if (alive && r.live) setSuiUsd(r.price);
    });
    void fetchDexScreenerBatchDirect(
      WATCH_TOKENS.map((t) => t.coinType),
      { signal: ac.signal },
    )
      .then((m) => {
        if (alive) setMarketMap(m);
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    void fetchDeepBookPoolsDirect('mainnet').then((list) => {
      if (alive && list.length > 0) {
        setPools(
          list.map((p) => {
            const parts = p.pool_name.split('_');
            return {
              poolName: p.pool_name,
              baseSymbol: parts[0] ?? p.pool_name,
              quoteSymbol: parts[1] ?? 'SUI',
            };
          }),
        );
      }
    });
    return () => {
      alive = false;
      ac.abort();
    };
  }, []);

  const liveRows = React.useMemo(() => {
    const q = filterText.trim().toLowerCase();
    return WATCH_TOKENS.map((tok) => {
      const hit = marketMap.get(normType(tok.coinType));
      return {
        ...tok,
        displayName: TOKEN_DISPLAY_NAMES[tok.symbol.toUpperCase()] ?? tok.symbol,
        priceUsd: hit?.priceUsd ?? 0,
        liquidityUsd: hit?.totalLiquidityUsd ?? 0,
        volume24hUsd: hit?.totalVolume24hUsd ?? 0,
        change24h: hit?.priceChange24h ?? 0,
        poolCount: hit?.pools.length ?? 0,
        found: Boolean(hit?.found),
      };
    })
      .filter((r) => (tableTab === 'memes' ? r.category === 'meme' : true))
      .filter((r) => (!q ? true : r.symbol.toLowerCase().includes(q) || r.displayName.toLowerCase().includes(q)))
      .sort((a, b) => b.liquidityUsd - a.liquidityUsd);
  }, [marketMap, tableTab, filterText]);

  const maxLiquidity = React.useMemo(
    () => Math.max(...liveRows.map((r) => r.liquidityUsd), 1),
    [liveRows],
  );

  const filteredPools = React.useMemo(() => {
    const q = filterText.trim().toLowerCase();
    return pools.filter((p) =>
      !q ? true : `${p.baseSymbol}/${p.quoteSymbol}`.toLowerCase().includes(q) || p.poolName.toLowerCase().includes(q),
    );
  }, [pools, filterText]);

  const pulseItems = React.useMemo(() => {
    const getInfo = (sym: string) => liveRows.find((r) => r.symbol === sym) ?? null;
    const lofi = getInfo('LOFI');
    const wal = getInfo('WAL');
    const deep = getInfo('DEEP');
    return [
      { symbol: 'SUI', name: 'Sui Network', coinType: '0x2::sui::SUI', price: suiUsd ?? 0, change24h: null as number | null },
      { symbol: 'LOFI', name: 'Lofi The Yeti', coinType: LOFI_COIN_TYPE, price: lofi?.priceUsd ?? 0, change24h: lofi?.found ? lofi.change24h : null },
      { symbol: 'WAL', name: 'Walrus', coinType: wal?.coinType, price: wal?.priceUsd ?? 0, change24h: wal?.found ? wal.change24h : null },
      { symbol: 'DEEP', name: 'DeepBook', coinType: deep?.coinType, price: deep?.priceUsd ?? 0, change24h: deep?.found ? deep.change24h : null },
    ];
  }, [suiUsd, liveRows]);

  const submitQuery = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = query.trim();
    if (!clean) return;
    requestCheckTarget(clean, networkMode === 'testnet' ? 'testnet' : 'mainnet');
  };

  const inspectTarget = (target: string, net: 'mainnet' | 'testnet' = 'mainnet') => {
    requestCheckTarget(target, net);
  };

  const openSwap = (coinType: string) => {
    setPendingSwapCoinType(coinType);
    setDistrict('deepbook');
  };

  const openPool = (poolName: string) => {
    setPendingDeepBookPool(poolName);
    setDistrict('deepbook');
  };

  const openRefund = (addr?: string) => {
    const target = (addr ?? refundAddr).trim();
    if (target && !/^0x[a-fA-F0-9]{16,64}$/.test(target)) {
      setRefundErr('Paste a valid 0x Sui wallet address.');
      return;
    }
    setRefundErr(null);
    if (target) setPendingRefundAddress(target);
    setShieldTab('cleaner');
    setDistrict('shield');
  };

  const officialList = OFFICIAL_SUI_PROTOCOLS.slice(0, 6);

  return (
    <div className={isSplitPane ? 'w-full space-y-5' : 'mx-auto w-full max-w-[1220px] space-y-5'}>
      {/* 1. Hero Command Omnibar Card */}
      <section
        className="glass-deck relative overflow-hidden p-4 @min-[680px]:p-6"
        style={{
          backgroundImage:
            'radial-gradient(680px 220px at 100% 0%, var(--accent-soft), transparent 72%)',
        }}
      >
        <div className="flex flex-col gap-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <span
                  className="tabular-mono inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[10px] font-semibold uppercase tracking-[0.04em]"
                  style={{ background: 'var(--ok-bg)', color: 'var(--ok)' }}
                >
                  <span className="h-1.5 w-1.5 rounded-full bg-current" />
                  Live Sui {networkMode === 'testnet' ? 'Testnet' : 'Mainnet'}
                </span>
                <span className="text-[11px] font-medium" style={{ color: 'var(--text-muted)' }}>
                  0% Citadel swap &amp; rent rebate fee
                </span>
              </div>
              <h1
                className="display-heading text-[20px] font-semibold leading-tight @min-[680px]:text-[24px]"
                style={{ color: 'var(--text-primary)' }}
              >
                Check any Sui token, reclaim wallet rent, or swap across live DEXes
              </h1>
            </div>

            {onOpen3D && !isSplitPane && (
              <button
                type="button"
                onClick={onOpen3D}
                className="btn-secondary hidden h-9 shrink-0 items-center gap-1.5 px-3.5 text-[12px] @min-[760px]:inline-flex"
              >
                <Box className="h-3.5 w-3.5" style={{ color: 'var(--accent)' }} />
                Sanctuary 3D
              </button>
            )}
          </div>

          <form onSubmit={submitQuery} className="flex flex-col gap-2 @min-[540px]:flex-row">
            <div
              className="flex h-11 min-w-0 flex-1 items-center gap-2.5 rounded-xl px-3.5 transition-colors focus-within:border-[var(--accent)]"
              style={{
                background: 'var(--surface-inset)',
                border: '1px solid var(--line-strong)',
              }}
            >
              <Search className="h-4 w-4 shrink-0" style={{ color: 'var(--text-muted)' }} />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                aria-label="Check any Sui token, wallet, URL, or transaction"
                placeholder="Paste CA, wallet, URL, or ticker"
                className="min-w-0 flex-1 bg-transparent text-[13px] outline-none"
                style={{ color: 'var(--text-primary)' }}
              />
            </div>
            <button
              type="submit"
              className="btn-accent inline-flex h-11 shrink-0 items-center justify-center gap-1.5 px-5 text-[13px]"
            >
              <ShieldCheck className="h-4 w-4" />
              Inspect Live
            </button>
          </form>

          {/* 1-Click Quick Chips */}
          <div className="flex flex-wrap items-center gap-2 text-[11px]">
            <span className="font-medium" style={{ color: 'var(--text-muted)' }}>Try live:</span>
            <button
              type="button"
              onClick={() => inspectTarget(LOFI_COIN_TYPE, 'mainnet')}
              className="btn-secondary inline-flex h-7 items-center gap-1.5 rounded-full px-3 text-[11px]"
            >
              <TokenAvatar symbol="LOFI" size={14} /> Check $LOFI
            </button>
            <button
              type="button"
              onClick={() => inspectTarget('BLUB', 'mainnet')}
              className="btn-secondary inline-flex h-7 items-center gap-1.5 rounded-full px-3 text-[11px]"
            >
              <TokenAvatar symbol="BLUB" size={14} /> Check BLUB
            </button>
            <button
              type="button"
              onClick={() => inspectTarget('https://cetus.zone.claim-airdrop.xyz', 'mainnet')}
              className="btn-secondary inline-flex h-7 items-center gap-1.5 rounded-full px-3 text-[11px]"
            >
              Scan Phishing URL
            </button>
            <button
              type="button"
              onClick={() => openRefund(walletAddress ?? LOFI_FOUNDATION_TREASURY)}
              className="btn-secondary inline-flex h-7 items-center gap-1.5 rounded-full px-3 text-[11px]"
            >
              <Coins className="h-3 w-3" style={{ color: 'var(--ok)' }} /> Preview Rent Refund
            </button>
          </div>
        </div>
      </section>

      {/* 2. Symmetric 3-Card Interactive Bento Row */}
      <section className="grid grid-cols-1 gap-4 @min-[860px]:grid-cols-3">
        {/* Card 1: Live Ecosystem Pulse */}
        <div className="glass-deck interactive-card flex flex-col justify-between p-4">
          <div className="mb-3 flex items-center justify-between gap-2">
            <div>
              <h2 className="text-[13px] font-semibold" style={{ color: 'var(--text-primary)' }}>
                Live Ecosystem Pulse
              </h2>
              <p className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                DexScreener &amp; Sui Mainnet prices
              </p>
            </div>
            <Sparkles className="h-4 w-4" style={{ color: 'var(--accent)' }} />
          </div>

          <div className="space-y-1.5">
            {pulseItems.map((item) => {
              const isPos = item.change24h !== null && item.change24h >= 0;
              return (
                <div
                  key={item.symbol}
                  className="interactive-row flex items-center justify-between gap-2 rounded-lg px-2 py-1.5"
                >
                  <button
                    type="button"
                    onClick={() => (item.symbol === 'SUI' ? openSwap('0x2::sui::SUI') : inspectTarget(item.coinType ?? item.symbol, 'mainnet'))}
                    className="flex min-w-0 items-center gap-2 text-left"
                  >
                    <TokenAvatar symbol={item.symbol} coinType={item.coinType} size={26} />
                    <div className="min-w-0">
                      <div className="text-[12px] font-semibold leading-tight" style={{ color: 'var(--text-primary)' }}>
                        {item.symbol}
                      </div>
                      <div className="truncate text-[10px]" style={{ color: 'var(--text-muted)' }}>
                        {item.name}
                      </div>
                    </div>
                  </button>
                  <div className="flex shrink-0 items-center gap-2 text-right">
                    <TickFlashValue
                      value={item.price}
                      formatted={item.price > 0 ? formatPrice(item.price) : '—'}
                      className="text-[12px] font-semibold"
                    />
                    {item.change24h !== null ? (
                      <span
                        className="tabular-mono inline-flex min-w-[54px] items-center justify-end gap-0.5 rounded-full px-1.5 py-0.5 text-[10px] font-semibold"
                        style={{
                          background: isPos ? 'var(--ok-bg)' : 'var(--danger-bg)',
                          color: isPos ? 'var(--ok)' : 'var(--danger)',
                        }}
                      >
                        {isPos ? <TrendingUp className="h-2.5 w-2.5" /> : <TrendingDown className="h-2.5 w-2.5" />}
                        {isPos ? '+' : ''}{item.change24h.toFixed(1)}%
                      </span>
                    ) : (
                      <span className="tabular-mono min-w-[54px] text-[10px]" style={{ color: 'var(--text-muted)' }}>
                        Live
                      </span>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Card 2: Reclaim Locked SUI Storage Rent (No confusing "Lofi Treasury" label!) */}
        <div className="glass-deck interactive-card flex flex-col justify-between p-4">
          <div className="space-y-2">
            <div className="flex items-start justify-between gap-2">
              <div>
                <h2 className="text-[13px] font-semibold" style={{ color: 'var(--text-primary)' }}>
                  Reclaim Locked SUI Rent
                </h2>
                <p className="mt-0.5 text-[11px] leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                  Empty coins &amp; duplicate splits lock your own SUI storage deposits. Close them to get SUI back — 100% token balance kept, 0% fee.
                </p>
              </div>
              <div
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg"
                style={{ background: 'var(--ok-bg)', color: 'var(--ok)' }}
              >
                <Coins className="h-4 w-4" />
              </div>
            </div>

            {walletAddress ? (
              <div className="space-y-2 pt-2">
                <div
                  className="tabular-mono rounded-lg px-3 py-2 text-[11px]"
                  style={{ background: 'var(--surface-inset)', border: '1px solid var(--line)', color: 'var(--text-secondary)' }}
                >
                  Connected: {walletAddress.slice(0, 8)}…{walletAddress.slice(-6)}
                </div>
                <button
                  type="button"
                  onClick={() => openRefund(walletAddress)}
                  className="btn-primary flex h-9 w-full items-center justify-center gap-1.5 text-[12px]"
                >
                  Scan My Connected Wallet <ArrowRight className="h-3.5 w-3.5" />
                </button>
              </div>
            ) : (
              <form
                onSubmit={(e) => { e.preventDefault(); openRefund(); }}
                className="space-y-2 pt-1.5"
              >
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={refundAddr}
                    onChange={(e) => { setRefundAddr(e.target.value); if (refundErr) setRefundErr(null); }}
                    aria-label="Wallet address for SUI rent refund"
                    placeholder="Paste your 0x wallet address"
                    className="tabular-mono h-9 min-w-0 flex-1 rounded-lg px-3 text-[12px] outline-none transition focus:border-[var(--accent)]"
                    style={{
                      background: 'var(--surface-inset)',
                      border: '1px solid var(--line-strong)',
                      color: 'var(--text-primary)',
                    }}
                  />
                  <button type="submit" className="btn-primary h-9 shrink-0 px-3.5 text-[12px]">
                    Scan
                  </button>
                </div>
                {refundErr && <p className="text-[11px]" style={{ color: 'var(--danger)' }}>{refundErr}</p>}
              </form>
            )}
          </div>

          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t pt-2.5" style={{ borderColor: 'var(--line)' }}>
            <button
              type="button"
              onClick={() => openRefund(LOFI_FOUNDATION_TREASURY)}
              className="text-left text-[11px] font-medium hover:underline"
              style={{ color: 'var(--accent)' }}
              title="Read-only demo using public Mainnet wallet 0xb1a9…69c (Lofi Foundation) — never touches or charges it"
            >
              Preview Sample Wallet (Read-Only Demo)
            </button>
            <span className="tabular-mono text-[10px]" style={{ color: 'var(--text-muted)' }}>
              0xb1a9…69c
            </span>
          </div>
        </div>

        {/* Card 3: 5-Yeti AI Verification Squad & 3D World */}
        <div className="glass-deck interactive-card flex flex-col justify-between p-4">
          <div className="space-y-2.5">
            <div className="flex items-start gap-3">
              <img
                src="/cinematics/previews/tribunal_v2_lit_hero.png"
                onError={(e) => { (e.currentTarget as HTMLImageElement).src = '/logo-1024.png'; }}
                alt="Canonical Lofi Yeti Squad"
                className="h-12 w-12 shrink-0 rounded-xl object-cover"
                style={{ border: '1px solid var(--line)', background: 'var(--surface-inset)' }}
              />
              <div className="min-w-0">
                <h2 className="text-[13px] font-semibold" style={{ color: 'var(--text-primary)' }}>
                  5-Yeti Verification Squad
                </h2>
                <p className="mt-0.5 text-[11px] leading-snug" style={{ color: 'var(--text-secondary)' }}>
                  Five specialist agents inspect every token live and hand off signed checks in 3D.
                </p>
              </div>
            </div>

            <div className="flex flex-wrap gap-1.5">
              {SQUAD_ROLES.map((ag) => (
                <span
                  key={ag.name}
                  className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-medium"
                  style={{
                    background: 'var(--surface-inset)',
                    border: '1px solid var(--line)',
                    color: 'var(--text-secondary)',
                  }}
                >
                  <span className="h-1.5 w-1.5 rounded-full" style={{ background: ag.color }} />
                  <strong style={{ color: 'var(--text-primary)' }}>{ag.name}</strong>
                  <span>{ag.role}</span>
                </span>
              ))}
            </div>

            <div
              className="grid grid-cols-3 gap-2 rounded-xl px-2.5 py-2 text-center text-[10px]"
              style={{ background: 'var(--surface-inset)', border: '1px solid var(--line)' }}
            >
              <div>
                <div className="font-semibold" style={{ color: 'var(--text-primary)' }}>1. Inspect</div>
                <div style={{ color: 'var(--text-muted)' }}>Caps &amp; code</div>
              </div>
              <div style={{ borderLeft: '1px solid var(--line)', borderRight: '1px solid var(--line)' }}>
                <div className="font-semibold" style={{ color: 'var(--text-primary)' }}>2. Test Exit</div>
                <div style={{ color: 'var(--text-muted)' }}>Buy → sell</div>
              </div>
              <div>
                <div className="font-semibold" style={{ color: 'var(--text-primary)' }}>3. Verdict</div>
                <div style={{ color: 'var(--text-muted)' }}>Plain English</div>
              </div>
            </div>
          </div>

          <div className="mt-3 flex flex-wrap items-center gap-2 border-t pt-2.5" style={{ borderColor: 'var(--line)' }}>
            <button
              type="button"
              onClick={() => {
                setDistrict('squad');
                onOpen3D?.();
              }}
              className="btn-accent inline-flex h-8 flex-1 items-center justify-center gap-1.5 px-3 text-[11px]"
            >
              <Radio className="h-3 w-3" /> Launch 3D Squad
            </button>
            <button
              type="button"
              onClick={() => setDistrict('vault')}
              className="btn-secondary inline-flex h-8 items-center gap-1 px-2.5 text-[11px]"
            >
              <Crown className="h-3 w-3" /> Runway
            </button>
            {onOpen3D && (
              <button
                type="button"
                onClick={onOpen3D}
                className="btn-secondary inline-flex h-8 items-center gap-1 px-2.5 text-[11px]"
              >
                <Box className="h-3 w-3" /> 3D World
              </button>
            )}
          </div>
        </div>
      </section>

      {/* 3. Visual Market Explorer & Official Verified Contracts */}
      <section className="grid grid-cols-1 gap-5 @min-[920px]:grid-cols-12">
        {/* Market Explorer (8 cols) */}
        <div className="glass-deck min-w-0 p-4 @min-[920px]:col-span-8">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
            <SlidingTabs
              value={tableTab}
              onChange={setTableTab}
              ariaLabel="Market categories"
              tabs={[
                { id: 'tokens', label: 'Sui tokens' },
                { id: 'memes', label: 'Memecoins' },
                { id: 'pools', label: 'DeepBook', count: pools.length || 27 },
              ]}
            />
            <div className="flex items-center gap-2">
              <div
                className="flex h-8 items-center gap-1.5 rounded-lg px-2.5"
                style={{ background: 'var(--surface-inset)', border: '1px solid var(--line)' }}
              >
                <Search className="h-3.5 w-3.5" style={{ color: 'var(--text-muted)' }} />
                <input
                  type="text"
                  value={filterText}
                  onChange={(e) => setFilterText(e.target.value)}
                  placeholder={tableTab === 'pools' ? 'Filter pools…' : 'Filter coins…'}
                  aria-label="Filter market explorer"
                  className="w-28 bg-transparent text-[12px] outline-none @min-[600px]:w-36"
                  style={{ color: 'var(--text-primary)' }}
                />
              </div>
              <span className="hidden text-[11px] @min-[680px]:inline" style={{ color: 'var(--text-muted)' }}>
                DexScreener · DeepBook
              </span>
            </div>
          </div>

          {tableTab === 'pools' ? (
            <div className="grid grid-cols-1 gap-2 @min-[520px]:grid-cols-2 @min-[720px]:grid-cols-3">
              {filteredPools.length === 0 ? (
                <div className="col-span-full py-8 text-center text-[13px]" style={{ color: 'var(--text-muted)' }}>
                  {loading ? 'Loading live DeepBook v3 pools…' : 'No matching DeepBook pools.'}
                </div>
              ) : (
                filteredPools.map((p) => (
                  <button
                    key={p.poolName}
                    type="button"
                    onClick={() => openPool(p.poolName)}
                    className="interactive-row flex items-center justify-between rounded-xl px-3 py-2.5 text-left"
                    style={{ background: 'var(--surface-inset)', border: '1px solid var(--line)' }}
                  >
                    <div className="flex min-w-0 items-center gap-2">
                      <TokenAvatar symbol={p.baseSymbol} size={22} />
                      <span className="tabular-mono truncate text-[12px] font-semibold" style={{ color: 'var(--text-primary)' }}>
                        {p.baseSymbol}/{p.quoteSymbol}
                      </span>
                    </div>
                    <ArrowRight className="row-chevron h-3.5 w-3.5 shrink-0" style={{ color: 'var(--accent)' }} />
                  </button>
                ))
              )}
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-[13px]">
                <thead>
                  <tr style={{ borderBottom: '1px solid var(--line)', color: 'var(--text-muted)' }}>
                    <th className="py-2 pr-2 text-left text-[11px] font-semibold uppercase tracking-[0.04em]">Token</th>
                    <th className="py-2 px-2 text-right text-[11px] font-semibold uppercase tracking-[0.04em]">Price</th>
                    <th className="py-2 px-2 text-right text-[11px] font-semibold uppercase tracking-[0.04em]">Liquidity</th>
                    <th className="hidden py-2 px-2 text-right text-[11px] font-semibold uppercase tracking-[0.04em] @min-[640px]:table-cell">24h Vol</th>
                    <th className="hidden py-2 px-2 text-right text-[11px] font-semibold uppercase tracking-[0.04em] @min-[520px]:table-cell">24h</th>
                    <th className="py-2 pl-2 text-right text-[11px] font-semibold uppercase tracking-[0.04em]">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {loading && liveRows.every((r) => !r.found) ? (
                    Array.from({ length: 6 }).map((_, i) => (
                      <tr key={i} style={{ borderBottom: '1px solid var(--line)' }}>
                        <td colSpan={6} className="py-3">
                          <div className="h-5 w-full animate-pulse rounded-lg" style={{ background: 'var(--surface-inset)' }} />
                        </td>
                      </tr>
                    ))
                  ) : liveRows.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="py-8 text-center text-[12px]" style={{ color: 'var(--text-muted)' }}>
                        No coins match “{filterText}”. Try pasting any contract address in the bar above.
                      </td>
                    </tr>
                  ) : (
                    liveRows.map((row) => {
                      const liqPct = row.liquidityUsd > 0 ? Math.max(6, Math.round(Math.sqrt(row.liquidityUsd / maxLiquidity) * 100)) : 0;
                      const isPos = row.change24h >= 0;
                      return (
                        <tr
                          key={row.coinType}
                          className="interactive-row"
                          style={{ borderBottom: '1px solid var(--line)' }}
                        >
                          <td className="py-2.5 pr-2">
                            <div className="flex items-center gap-2.5">
                              <TokenAvatar symbol={row.symbol} coinType={row.coinType} size={30} />
                              <div className="min-w-0">
                                <div className="flex items-center gap-1.5">
                                  <span className="font-semibold" style={{ color: 'var(--text-primary)' }}>{row.symbol}</span>
                                  {row.category === 'meme' && (
                                    <span
                                      className="rounded-full px-1.5 py-0.5 text-[9px] font-semibold uppercase leading-none"
                                      style={{ background: 'var(--accent-soft)', color: 'var(--accent)' }}
                                    >
                                      meme
                                    </span>
                                  )}
                                </div>
                                <div className="hidden truncate text-[11px] @min-[520px]:block" style={{ color: 'var(--text-muted)' }}>
                                  {row.displayName}
                                </div>
                              </div>
                            </div>
                          </td>
                          <td className="py-2.5 px-2 text-right">
                            <TickFlashValue
                              value={row.priceUsd}
                              formatted={row.found ? formatPrice(row.priceUsd) : '—'}
                              className="text-[12px] font-medium"
                            />
                          </td>
                          <td className="py-2.5 px-2 text-right">
                            {row.found ? (
                              <div className="ml-auto flex max-w-[120px] flex-col items-end gap-1">
                                <span className="tabular-mono text-[12px] font-medium" style={{ color: 'var(--text-primary)' }}>
                                  {formatUsdCompact(row.liquidityUsd)}
                                </span>
                                <div className="h-1 w-full overflow-hidden rounded-full" style={{ background: 'var(--surface-inset)' }}>
                                  <div className="h-full rounded-full" style={{ width: `${liqPct}%`, background: 'var(--accent)' }} />
                                </div>
                              </div>
                            ) : (
                              <span className="text-[12px]" style={{ color: 'var(--text-muted)' }}>—</span>
                            )}
                          </td>
                          <td className="tabular-mono hidden py-2.5 px-2 text-right text-[12px] @min-[640px]:table-cell" style={{ color: 'var(--text-secondary)' }}>
                            {row.found ? formatUsdCompact(row.volume24hUsd) : '—'}
                          </td>
                          <td className="hidden py-2.5 px-2 text-right @min-[520px]:table-cell">
                            {row.found ? (
                              <span
                                className="tabular-mono inline-block rounded-full px-2 py-0.5 text-[11px] font-semibold"
                                style={{
                                  background: isPos ? 'var(--ok-bg)' : 'var(--danger-bg)',
                                  color: isPos ? 'var(--ok)' : 'var(--danger)',
                                }}
                              >
                                {isPos ? '+' : ''}{row.change24h.toFixed(1)}%
                              </span>
                            ) : (
                              <span style={{ color: 'var(--text-muted)' }}>—</span>
                            )}
                          </td>
                          <td className="py-2.5 pl-2 text-right whitespace-nowrap">
                            <div className="inline-flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => inspectTarget(row.coinType, 'mainnet')}
                                className="btn-secondary h-7 rounded-lg px-2.5 text-[11px]"
                              >
                                Check
                              </button>
                              <button
                                type="button"
                                onClick={() => openSwap(row.coinType)}
                                className="btn-accent h-7 rounded-lg px-2.5 text-[11px]"
                              >
                                Swap
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* Official Verified Contracts Directory (4 cols) */}
        <aside className="glass-deck flex min-w-0 flex-col justify-between p-4 @min-[920px]:col-span-4">
          <div>
            <div className="mb-3 flex items-center justify-between gap-2">
              <h2 className="text-[13px] font-semibold" style={{ color: 'var(--text-primary)' }}>
                Official contracts
              </h2>
              <span
                className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold"
                style={{ background: 'var(--ok-bg)', color: 'var(--ok)' }}
              >
                <CheckCircle2 className="h-3 w-3" /> Verified
              </span>
            </div>

            <div className="space-y-2">
              {officialList.map((proto) => {
                const pkg = proto.packageIds[0]!;
                return (
                  <div
                    key={proto.id}
                    className="interactive-row flex items-center justify-between gap-2 rounded-xl p-2.5"
                    style={{ background: 'var(--surface-inset)', border: '1px solid var(--line)' }}
                  >
                    <div className="min-w-0">
                      <button
                        type="button"
                        onClick={() => inspectTarget(pkg, 'mainnet')}
                        className="block truncate text-left text-[12px] font-semibold hover:underline"
                        style={{ color: 'var(--text-primary)' }}
                      >
                        {proto.name}
                      </button>
                      <p className="truncate text-[10px]" style={{ color: 'var(--text-muted)' }}>
                        {PROTOCOL_SUMMARIES[proto.id] ?? `${pkg.slice(0, 8)}…${pkg.slice(-4)}`}
                      </p>
                    </div>
                    <div className="flex shrink-0 items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => inspectTarget(pkg, 'mainnet')}
                        className="btn-secondary h-7 rounded-lg px-2 text-[10px]"
                      >
                        Verify
                      </button>
                      <a
                        href={proto.officialUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        title={`Open official ${proto.name} site`}
                        aria-label={`Open official ${proto.name} website`}
                        className="btn-ghost inline-flex h-7 w-7 items-center justify-center rounded-lg"
                      >
                        <ArrowUpRight className="h-3.5 w-3.5" />
                      </a>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="mt-3 border-t pt-2.5 text-[11px]" style={{ borderColor: 'var(--line)', color: 'var(--text-muted)' }}>
            Always verify contract addresses before signing. Look-alike tickers are flagged automatically.
          </div>
        </aside>
      </section>

      {/* Clean Footer Strip */}
      <footer
        className="flex flex-wrap items-center justify-between gap-4 border-t px-1 pt-3 text-[12px]"
        style={{ borderColor: 'var(--line)', color: 'var(--text-muted)' }}
      >
        <div className="flex flex-wrap items-center gap-x-5 gap-y-1">
          <button type="button" onClick={() => setDistrict('walrus')} className="font-medium hover:underline" style={{ color: 'var(--text-secondary)' }}>
            Archive ({artifacts.length})
          </button>
          <button type="button" onClick={() => setDistrict('wellspring')} className="font-medium hover:underline" style={{ color: 'var(--text-secondary)' }}>
            Clean water
          </button>
          <button type="button" onClick={() => setDistrict('sdk')} className="font-medium hover:underline" style={{ color: 'var(--text-secondary)' }}>
            SDK
          </button>
          <button type="button" onClick={() => setDistrict('ops')} className="font-medium hover:underline" style={{ color: 'var(--text-secondary)' }}>
            Ops
          </button>
        </div>

        <a
          href={DEPLOYED_EXPLORER}
          target="_blank"
          rel="noopener noreferrer"
          className="tabular-mono inline-flex items-center gap-1 hover:underline"
          style={{ color: 'var(--text-secondary)' }}
        >
          yeti_tribunal 0x7fff…0f35 <ArrowUpRight className="h-3 w-3" />
        </a>
      </footer>
    </div>
  );
};

export const SanctuaryPanel = SanctuaryOverview;
