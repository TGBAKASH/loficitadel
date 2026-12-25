import React from 'react';
import {
  ArrowRight,
  ArrowUpRight,
  Box,
  Crown,
  Radio,
  Search,
  ShieldCheck,
} from 'lucide-react';
import { LOFI_COIN_TYPE, LOFI_FOUNDATION_TREASURY, SUI_COIN_TYPE } from '@lofi-citadel/shared-types';
import {
  OFFICIAL_SUI_PROTOCOLS,
  SUPPORTED_SWAP_TOKENS,
  buildOfficialDexSwapUrl,
  formatTokenPriceUsd,
  formatUsdCompact,
  type DeduplicatedDexTokenMatch,
  type DexScreenerTokenSummary,
  type GeckoScreenerTokenRow,
} from '@lofi-citadel/sui-engine';
import {
  fetchDeepBookPoolsDirect,
  fetchDexScreenerBatchDirect,
  fetchGeckoScreenerDirect,
  fetchLiveSuiUsdPrice,
  searchUniqueSuiTokensDirect,
} from '../../lib/liveDataClient';
import { TokenAvatar } from '../../components/TokenAvatar';
import { ScrollReveal, SpotlightCard } from '../../components/ScrollMotion';
import { pushAppRoute } from '../../lib/router';
import { SlidingTabs, TickFlashValue } from '../../design-system';
import { acousticDirector } from '../../engine';
import { useCitadelStore } from '../../stores/useCitadelStore';

const DEPLOYED_EXPLORER =
  'https://suiscan.xyz/testnet/object/0x7fff882917f0125c24c76a080180c74309ac71a1836628d15b227ede7c8b0f35';

const WATCH_TOKENS = SUPPORTED_SWAP_TOKENS.filter(
  (t) => t.symbol !== 'USDC' && t.symbol !== 'USDT' && t.symbol !== 'SUI',
);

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

const PROTOCOL_ICONS: Record<string, string> = {
  sui: 'SUI',
  lofi: 'LOFI',
  walrus: 'WAL',
  deepbook: 'DEEP',
  cetus: 'CETUS',
  bluefin: 'BLUE',
  turbos: 'CETUS',
  aftermath: 'AFSUI',
  usdc: 'USDC',
  suins: 'NS',
};

const PROTOCOL_SUMMARIES: Record<string, string> = {
  sui: 'Layer-1 coin & core framework',
  lofi: 'Official Lofi The Yeti token',
  walrus: 'Decentralized blob storage',
  deepbook: 'Native Sui CLOB v3',
  cetus: 'Concentrated liquidity DEX',
  bluefin: 'Spot CLMM & perps DEX',
  aftermath: 'Smart order router & LST',
};

function normType(raw: string): string {
  const parts = raw.trim().split('::');
  if (parts.length !== 3) return raw.trim().toLowerCase();
  const hex = parts[0]!.replace(/^0x/i, '').toLowerCase().padStart(64, '0');
  return `0x${hex}::${parts[1]!.toLowerCase()}::${parts[2]!.toLowerCase()}`;
}

function formatAgeBadge(iso: string | null): string | null {
  if (!iso) return null;
  const parsed = Date.parse(iso);
  // Suppress GeckoTerminal epoch-0 sentinel dates prior to Sui Mainnet genesis (2023)
  if (!Number.isFinite(parsed) || parsed < Date.UTC(2023, 0, 1)) return null;
  const ms = Date.now() - parsed;
  if (ms < 0) return null;
  const mins = Math.floor(ms / 60_000);
  if (mins < 60) return `${Math.max(1, mins)}m`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 48) return `${hrs}h`;
  const days = Math.floor(hrs / 24);
  if (days > 2000) return null;
  return `${days}d`;
}

interface ScreenerRow {
  key: string;
  coinType: string;
  symbol: string;
  name: string;
  iconUrl?: string;
  priceUsd: number;
  change1h: number;
  change24h: number;
  volume24hUsd: number;
  liquidityUsd: number;
  buys24h: number;
  sells24h: number;
  dexId?: string;
  ageLabel?: string | null;
  isMeme?: boolean;
}

/**
 * Editorial Sui Market & Security Screener (`SanctuaryModule.tsx`).
 * Clean light-mode screener table + quiet right rail — zero AI promo hero,
 * zero identical Bento cards, zero nested grey boxes.
 */
export const SanctuaryOverview: React.FC<{ onOpen3D?: () => void; isSplitPane?: boolean }> = ({
  onOpen3D,
  isSplitPane = false,
}) => {
  const setDistrict = useCitadelStore((s) => s.setDistrict);
  const setShieldTab = useCitadelStore((s) => s.setShieldTab);
  const setPendingRefundAddress = useCitadelStore((s) => s.setPendingRefundAddress);
  const setPendingDeepBookPool = useCitadelStore((s) => s.setPendingDeepBookPool);
  const requestCheckTarget = useCitadelStore((s) => s.requestCheckTarget);
  const networkMode = useCitadelStore((s) => s.networkMode);
  const walletAddress = useCitadelStore((s) => s.walletAddress);
  const artifacts = useCitadelStore((s) => s.artifacts);

  const [query, setQuery] = React.useState('');
  const [filterText, setFilterText] = React.useState('');
  const [refundAddr, setRefundAddr] = React.useState('');
  const [refundErr, setRefundErr] = React.useState<string | null>(null);
  const [tableTab, setTableTab] = React.useState<'trending' | 'new' | 'memes' | 'bluechips' | 'pools'>('trending');

  const [suiUsd, setSuiUsd] = React.useState<number | null>(null);
  const [marketMap, setMarketMap] = React.useState<Map<string, DexScreenerTokenSummary>>(new Map());
  const [geckoTrending, setGeckoTrending] = React.useState<GeckoScreenerTokenRow[]>([]);
  const [geckoNew, setGeckoNew] = React.useState<GeckoScreenerTokenRow[]>([]);
  const [liveSearchHits, setLiveSearchHits] = React.useState<DeduplicatedDexTokenMatch[]>([]);
  const [searchingLive, setSearchingLive] = React.useState(false);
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
    void fetchGeckoScreenerDirect('trending_pools', { signal: ac.signal }).then((rows) => {
      if (alive && rows.length > 0) setGeckoTrending(rows);
    });
    void fetchGeckoScreenerDirect('new_pools', { signal: ac.signal }).then((rows) => {
      if (alive && rows.length > 0) setGeckoNew(rows);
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

  React.useEffect(() => {
    const q = filterText.trim();
    if (tableTab === 'pools' || q.length < 2) {
      setLiveSearchHits([]);
      setSearchingLive(false);
      return;
    }
    const ac = new AbortController();
    const timer = window.setTimeout(() => {
      setSearchingLive(true);
      void searchUniqueSuiTokensDirect(q, { signal: ac.signal })
        .then((hits) => {
          if (!ac.signal.aborted) setLiveSearchHits(hits);
        })
        .finally(() => {
          if (!ac.signal.aborted) setSearchingLive(false);
        });
    }, 300);
    return () => {
      window.clearTimeout(timer);
      ac.abort();
    };
  }, [filterText, tableTab]);

  const curatedRows = React.useMemo<ScreenerRow[]>(() => {
    return WATCH_TOKENS.map((tok) => {
      const hit = marketMap.get(normType(tok.coinType));
      return {
        key: normType(tok.coinType),
        coinType: tok.coinType,
        symbol: tok.symbol,
        name: TOKEN_DISPLAY_NAMES[tok.symbol.toUpperCase()] ?? tok.symbol,
        iconUrl: hit?.iconUrl,
        priceUsd: hit?.priceUsd ?? 0,
        change1h: hit?.priceChange1h ?? 0,
        change24h: hit?.priceChange24h ?? 0,
        volume24hUsd: hit?.totalVolume24hUsd ?? 0,
        liquidityUsd: hit?.totalLiquidityUsd ?? 0,
        buys24h: hit?.buys24h ?? 0,
        sells24h: hit?.sells24h ?? 0,
        dexId: hit?.topDex,
        isMeme: tok.category === 'meme',
      };
    }).sort((a, b) => b.liquidityUsd - a.liquidityUsd);
  }, [marketMap]);

  const activeRows = React.useMemo<ScreenerRow[]>(() => {
    const q = filterText.trim().toLowerCase();
    if (q.length >= 2 && liveSearchHits.length > 0) {
      return liveSearchHits.map((h) => ({
        key: h.normalizedCoinType,
        coinType: h.coinType,
        symbol: h.symbol,
        name: h.name,
        iconUrl: h.iconUrl,
        priceUsd: h.priceUsd,
        change1h: h.priceChange1h,
        change24h: h.priceChange24h,
        volume24hUsd: h.totalVolume24hUsd,
        liquidityUsd: h.totalLiquidityUsd,
        buys24h: h.buys24h,
        sells24h: h.sells24h,
        dexId: h.venues[0]?.dexId,
      }));
    }

    let source: ScreenerRow[];
    if (tableTab === 'trending') {
      if (geckoTrending.length > 0) {
        source = geckoTrending.map((r) => ({
          key: r.normalizedCoinType,
          coinType: r.coinType,
          symbol: r.symbol,
          name: r.name,
          iconUrl: r.iconUrl,
          priceUsd: r.priceUsd,
          change1h: r.priceChange1h,
          change24h: r.priceChange24h,
          volume24hUsd: r.volume24hUsd,
          liquidityUsd: r.liquidityUsd,
          buys24h: r.buys24h,
          sells24h: r.sells24h,
          dexId: r.dexId,
          ageLabel: formatAgeBadge(r.poolCreatedAtIso),
        }));
      } else {
        source = curatedRows;
      }
    } else if (tableTab === 'new') {
      source = geckoNew.map((r) => ({
        key: r.normalizedCoinType,
        coinType: r.coinType,
        symbol: r.symbol,
        name: r.name,
        iconUrl: r.iconUrl,
        priceUsd: r.priceUsd,
        change1h: r.priceChange1h,
        change24h: r.priceChange24h,
        volume24hUsd: r.volume24hUsd,
        liquidityUsd: r.liquidityUsd,
        buys24h: r.buys24h,
        sells24h: r.sells24h,
        dexId: r.dexId,
        ageLabel: formatAgeBadge(r.poolCreatedAtIso),
      }));
    } else if (tableTab === 'memes') {
      source = curatedRows.filter((r) => r.isMeme);
    } else {
      source = curatedRows.filter((r) => !r.isMeme);
    }

    if (!q) return source;
    return source.filter(
      (r) =>
        r.symbol.toLowerCase().includes(q) ||
        r.name.toLowerCase().includes(q) ||
        r.coinType.toLowerCase().includes(q),
    );
  }, [tableTab, geckoTrending, geckoNew, curatedRows, filterText, liveSearchHits]);

  const maxLiquidity = React.useMemo(
    () => Math.max(...activeRows.map((r) => r.liquidityUsd), 1),
    [activeRows],
  );

  const filteredPools = React.useMemo(() => {
    const q = filterText.trim().toLowerCase();
    return pools.filter((p) =>
      !q ? true : `${p.baseSymbol}/${p.quoteSymbol}`.toLowerCase().includes(q) || p.poolName.toLowerCase().includes(q),
    );
  }, [pools, filterText]);

  const tickerStrip = React.useMemo(() => {
    const pick = (sym: string) => curatedRows.find((r) => r.symbol.toUpperCase() === sym);
    const lofi = pick('LOFI');
    const wal = pick('WAL');
    const deep = pick('DEEP');
    const cetus = pick('CETUS');
    return [
      { symbol: 'SUI', coinType: SUI_COIN_TYPE, price: suiUsd ?? 0, change24h: null as number | null },
      { symbol: 'LOFI', coinType: LOFI_COIN_TYPE, price: lofi?.priceUsd ?? 0, change24h: lofi ? lofi.change24h : null },
      { symbol: 'WAL', coinType: wal?.coinType, price: wal?.priceUsd ?? 0, change24h: wal ? wal.change24h : null },
      { symbol: 'DEEP', coinType: deep?.coinType, price: deep?.priceUsd ?? 0, change24h: deep ? deep.change24h : null },
      { symbol: 'CETUS', coinType: cetus?.coinType, price: cetus?.priceUsd ?? 0, change24h: cetus ? cetus.change24h : null },
    ];
  }, [suiUsd, curatedRows]);

  const submitQuery = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = query.trim();
    if (!clean) return;
    requestCheckTarget(clean, networkMode === 'testnet' ? 'testnet' : 'mainnet');
  };

  const inspectTarget = (target: string, net: 'mainnet' | 'testnet' = 'mainnet') => {
    requestCheckTarget(target, net);
  };

  const openPool = (poolName: string) => {
    acousticDirector.playTabSlide();
    setPendingDeepBookPool(poolName);
    pushAppRoute({ district: 'deepbook', pool: poolName });
    setDistrict('deepbook');
  };

  const navigateDistrict = (id: 'squad' | 'vault' | 'deepbook' | 'walrus' | 'wellspring' | 'sdk' | 'ops') => {
    acousticDirector.playTabSlide();
    pushAppRoute({ district: id });
    setDistrict(id);
  };

  // Estimate 24h net buy inflow in USD from live volume * net buy-vs-sell imbalance
  const computeNetInflowUsd = (r: ScreenerRow): number => {
    const total = r.buys24h + r.sells24h;
    if (total <= 0 || r.volume24hUsd <= 0) return 0;
    return ((r.buys24h - r.sells24h) / total) * r.volume24hUsd * 0.5;
  };

  const formatSignedUsd = (val: number): string => {
    const abs = Math.abs(val);
    if (abs < 1) return '$0';
    return `${val >= 0 ? '+' : '-'}${formatUsdCompact(abs)}`;
  };

  const discoveryTrending = React.useMemo(() => activeRows.slice(0, 5), [activeRows]);
  const discoveryInflow = React.useMemo(() => {
    const pool = geckoTrending.length > 0
      ? geckoTrending.map((r) => ({
          key: r.normalizedCoinType,
          coinType: r.coinType,
          symbol: r.symbol,
          name: r.name,
          iconUrl: r.iconUrl,
          priceUsd: r.priceUsd,
          change1h: r.priceChange1h,
          change24h: r.priceChange24h,
          volume24hUsd: r.volume24hUsd,
          liquidityUsd: r.liquidityUsd,
          buys24h: r.buys24h,
          sells24h: r.sells24h,
          dexId: r.dexId,
        }))
      : curatedRows;
    return [...pool]
      .map((r) => ({ row: r, inflow: computeNetInflowUsd(r) }))
      .sort((a, b) => b.inflow - a.inflow)
      .slice(0, 5);
  }, [geckoTrending, curatedRows]);
  const discoveryNew = React.useMemo(() => geckoNew.slice(0, 5), [geckoNew]);
  const discoveryPools = React.useMemo(() => pools.slice(0, 5), [pools]);

  const openRefund = (addr?: string) => {
    const target = (addr ?? refundAddr).trim();
    if (target && !/^0x[a-fA-F0-9]{16,64}$/.test(target)) {
      setRefundErr('Enter a valid 0x Sui wallet address.');
      return;
    }
    setRefundErr(null);
    if (target) setPendingRefundAddress(target);
    const net = networkMode === 'testnet' ? 'testnet' : 'mainnet';
    pushAppRoute({ district: 'shield', shieldTab: 'cleaner', address: target || undefined, network: net });
    setShieldTab('cleaner');
    setDistrict('shield');
  };

  const officialList = OFFICIAL_SUI_PROTOCOLS.filter((p) =>
    ['lofi', 'walrus', 'deepbook', 'cetus', 'bluefin', 'aftermath'].includes(p.id),
  );

  return (
    <div className={isSplitPane ? 'w-full space-y-5' : 'mx-auto w-full max-w-[1300px] space-y-5'}>
      {/* 1. Compact Command Bar + Live Ticker Strip (Zero Promo Hero!) */}
      <section className="flex flex-col gap-3 border-b pb-4" style={{ borderColor: 'var(--line)' }}>
        <div className="flex flex-col gap-3 @min-[920px]:flex-row @min-[920px]:items-center @min-[920px]:justify-between">
          <form onSubmit={submitQuery} className="flex min-w-0 flex-1 items-center gap-2 @min-[920px]:max-w-[600px]">
            <div
              className="flex h-10 min-w-0 flex-1 items-center gap-2.5 rounded-lg px-3 transition-colors focus-within:border-[var(--accent)]"
              style={{
                background: 'var(--surface)',
                border: '1px solid var(--line-strong)',
              }}
            >
              <Search className="h-4 w-4 shrink-0" style={{ color: 'var(--text-muted)' }} />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                aria-label="Check any Sui token, wallet, URL, or transaction"
                placeholder="Paste Sui coin CA, ticker, 0x wallet, tx hash, or URL"
                className="min-w-0 flex-1 bg-transparent text-[13px] outline-none"
                style={{ color: 'var(--text-primary)' }}
              />
            </div>
            <button
              type="submit"
              className="btn-primary inline-flex h-10 shrink-0 items-center gap-1.5 rounded-lg px-4 text-[12px]"
            >
              <ShieldCheck className="h-3.5 w-3.5" />
              Audit
            </button>
          </form>

          {/* Compact Live Ticker Strip */}
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5">
            {tickerStrip.map((t) => {
              const isPos = t.change24h !== null && t.change24h >= 0;
              return (
                <button
                  key={t.symbol}
                  type="button"
                  onClick={() => (t.symbol === 'SUI' ? navigateDistrict('deepbook') : inspectTarget(t.coinType ?? t.symbol, 'mainnet'))}
                  className="inline-flex items-center gap-1.5 text-[11px] transition hover:opacity-75"
                >
                  <TokenAvatar symbol={t.symbol} coinType={t.coinType} size={18} />
                  <span className="font-semibold" style={{ color: 'var(--text-primary)' }}>{t.symbol}</span>
                  <span className="tabular-mono" style={{ color: 'var(--text-secondary)' }}>
                    {t.price > 0 ? formatTokenPriceUsd(t.price) : '—'}
                  </span>
                  {t.change24h !== null && t.price > 0 && (
                    <span
                      className="tabular-mono text-[10px] font-medium"
                      style={{ color: isPos ? 'var(--ok)' : 'var(--danger)' }}
                    >
                      {isPos ? '+' : ''}{t.change24h.toFixed(1)}%
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </div>

        {/* Quiet Quick-Audit Links */}
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px]" style={{ color: 'var(--text-muted)' }}>
          <span>Quick audit:</span>
          <button type="button" onClick={() => inspectTarget(LOFI_COIN_TYPE, 'mainnet')} className="inline-flex items-center gap-1 font-medium hover:underline" style={{ color: 'var(--text-secondary)' }}>
            <TokenAvatar symbol="LOFI" size={14} /> $LOFI
          </button>
          <button type="button" onClick={() => inspectTarget('BLUB', 'mainnet')} className="inline-flex items-center gap-1 font-medium hover:underline" style={{ color: 'var(--text-secondary)' }}>
            <TokenAvatar symbol="BLUB" size={14} /> BLUB
          </button>
          <button type="button" onClick={() => inspectTarget('https://cetus.zone.claim-airdrop.xyz', 'mainnet')} className="font-medium hover:underline" style={{ color: 'var(--text-secondary)' }}>
            Phish URL
          </button>
          <span className="ml-auto hidden text-[11px] @min-[680px]:inline" style={{ color: 'var(--text-muted)' }}>
            Live GeckoTerminal · DexScreener · Sui GraphQL · 0% rent fee
          </span>
        </div>
      </section>

      {/* 1.5 Suiscan-Style Domain-Tinted Top-5 Discovery Columns */}
      {!isSplitPane && (
        <ScrollReveal>
          <section className="grid grid-cols-1 gap-3 @min-[640px]:grid-cols-2 @min-[1100px]:grid-cols-4">
            {/* Trending 24h (cool sky wash) */}
            <SpotlightCard
              className="rounded-xl p-3.5"
              style={{ background: 'color-mix(in srgb, var(--accent) 5%, var(--surface))', border: '1px solid var(--line)' }}
            >
              <div className="mb-2.5 flex items-center justify-between text-[12px]">
                <h2 className="font-semibold" style={{ color: 'var(--text-primary)' }}>Trending</h2>
                <span className="text-[10.5px] font-medium" style={{ color: 'var(--text-muted)' }}>24H</span>
              </div>
              <div className="space-y-1">
                {discoveryTrending.length === 0 ? (
                  <p className="py-3 text-[11px]" style={{ color: 'var(--text-muted)' }}>Loading live pools…</p>
                ) : (
                  discoveryTrending.map((r, i) => (
                    <button
                      key={r.key}
                      type="button"
                      onClick={() => inspectTarget(r.coinType, 'mainnet')}
                      className="flex w-full items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-left transition hover:bg-[var(--surface)]"
                    >
                      <span className="flex min-w-0 items-center gap-2">
                        <span className="w-3 text-[10.5px] font-medium tabular-nums" style={{ color: 'var(--text-muted)' }}>{i + 1}</span>
                        <TokenAvatar symbol={r.symbol} coinType={r.coinType} iconUrl={r.iconUrl} size={20} />
                        <span className="truncate text-[12px] font-medium" style={{ color: 'var(--text-primary)' }}>{r.symbol}</span>
                      </span>
                      <span className="text-right text-[11.5px] font-medium tabular-nums" style={{ color: r.change24h >= 0 ? 'var(--ok)' : 'var(--danger)' }}>
                        {r.change24h >= 0 ? '+' : ''}{r.change24h.toFixed(1)}%
                      </span>
                    </button>
                  ))
                )}
              </div>
            </SpotlightCard>

            {/* Top Net Inflow (soft mint wash) */}
            <SpotlightCard
              className="rounded-xl p-3.5"
              style={{ background: 'color-mix(in srgb, var(--ok) 5%, var(--surface))', border: '1px solid var(--line)' }}
            >
              <div className="mb-2.5 flex items-center justify-between text-[12px]">
                <h2 className="font-semibold" style={{ color: 'var(--text-primary)' }}>Top Net Inflow</h2>
                <span className="text-[10.5px] font-medium" style={{ color: 'var(--text-muted)' }}>Est. 24H</span>
              </div>
              <div className="space-y-1">
                {discoveryInflow.length === 0 ? (
                  <p className="py-3 text-[11px]" style={{ color: 'var(--text-muted)' }}>Computing flow…</p>
                ) : (
                  discoveryInflow.map(({ row: r, inflow }, i) => (
                    <button
                      key={r.key}
                      type="button"
                      onClick={() => inspectTarget(r.coinType, 'mainnet')}
                      className="flex w-full items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-left transition hover:bg-[var(--surface)]"
                    >
                      <span className="flex min-w-0 items-center gap-2">
                        <span className="w-3 text-[10.5px] font-medium tabular-nums" style={{ color: 'var(--text-muted)' }}>{i + 1}</span>
                        <TokenAvatar symbol={r.symbol} coinType={r.coinType} iconUrl={r.iconUrl} size={20} />
                        <span className="truncate text-[12px] font-medium" style={{ color: 'var(--text-primary)' }}>{r.symbol}</span>
                      </span>
                      <span className="text-right text-[11.5px] font-semibold tabular-nums" style={{ color: inflow >= 0 ? 'var(--ok)' : 'var(--danger)' }}>
                        {formatSignedUsd(inflow)}
                      </span>
                    </button>
                  ))
                )}
              </div>
            </SpotlightCard>

            {/* New Launches (soft warm peach wash) */}
            <SpotlightCard
              className="rounded-xl p-3.5"
              style={{ background: 'color-mix(in srgb, var(--warn) 5%, var(--surface))', border: '1px solid var(--line)' }}
            >
              <div className="mb-2.5 flex items-center justify-between text-[12px]">
                <h2 className="font-semibold" style={{ color: 'var(--text-primary)' }}>New Launches</h2>
                <span className="text-[10.5px] font-medium" style={{ color: 'var(--text-muted)' }}>Live</span>
              </div>
              <div className="space-y-1">
                {discoveryNew.length === 0 ? (
                  <p className="py-3 text-[11px]" style={{ color: 'var(--text-muted)' }}>Checking newest pools…</p>
                ) : (
                  discoveryNew.map((r, i) => (
                    <button
                      key={r.normalizedCoinType}
                      type="button"
                      onClick={() => inspectTarget(r.coinType, 'mainnet')}
                      className="flex w-full items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-left transition hover:bg-[var(--surface)]"
                    >
                      <span className="flex min-w-0 items-center gap-2">
                        <span className="w-3 text-[10.5px] font-medium tabular-nums" style={{ color: 'var(--text-muted)' }}>{i + 1}</span>
                        <TokenAvatar symbol={r.symbol} coinType={r.coinType} iconUrl={r.iconUrl} size={20} />
                        <span className="truncate text-[12px] font-medium" style={{ color: 'var(--text-primary)' }}>{r.symbol}</span>
                      </span>
                      <span className="shrink-0 text-[11px] font-medium tabular-nums" style={{ color: 'var(--text-secondary)' }}>
                        {formatAgeBadge(r.poolCreatedAtIso) ?? 'new'} · {formatUsdCompact(r.liquidityUsd)}
                      </span>
                    </button>
                  ))
                )}
              </div>
            </SpotlightCard>

            {/* DeepBook Pairs (cool slate-blue wash, paired dual icons!) */}
            <SpotlightCard
              className="rounded-xl p-3.5"
              style={{ background: 'color-mix(in srgb, var(--text-primary) 3%, var(--surface))', border: '1px solid var(--line)' }}
            >
              <div className="mb-2.5 flex items-center justify-between text-[12px]">
                <h2 className="font-semibold" style={{ color: 'var(--text-primary)' }}>DeepBook Pairs</h2>
                <span className="text-[10.5px] font-medium tabular-nums" style={{ color: 'var(--text-muted)' }}>{pools.length || 27}</span>
              </div>
              <div className="space-y-1">
                {discoveryPools.length === 0 ? (
                  <p className="py-3 text-[11px]" style={{ color: 'var(--text-muted)' }}>Loading orderbooks…</p>
                ) : (
                  discoveryPools.map((p, i) => (
                    <button
                      key={p.poolName}
                      type="button"
                      onClick={() => openPool(p.poolName)}
                      className="flex w-full items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-left transition hover:bg-[var(--surface)]"
                    >
                      <span className="flex min-w-0 items-center gap-2.5">
                        <span className="w-3 text-[10.5px] font-medium tabular-nums" style={{ color: 'var(--text-muted)' }}>{i + 1}</span>
                        <span className="mr-0.5 inline-flex shrink-0 -space-x-1.5">
                          <TokenAvatar symbol={p.baseSymbol} size={18} />
                          <TokenAvatar symbol={p.quoteSymbol} size={18} />
                        </span>
                        <span className="truncate text-[12px] font-medium" style={{ color: 'var(--text-primary)' }}>
                          {p.baseSymbol} / {p.quoteSymbol}
                        </span>
                      </span>
                      <ArrowRight className="h-3 w-3 shrink-0" style={{ color: 'var(--text-muted)' }} />
                    </button>
                  ))
                )}
              </div>
            </SpotlightCard>
          </section>
        </ScrollReveal>
      )}

      {/* 2. Main 2-Column Editorial Screener Layout */}
      <div className="grid grid-cols-1 gap-6 @min-[960px]:grid-cols-[1fr_296px]">
        {/* Left Main Column: High-Density Live Sui Screener Table */}
        <section className="min-w-0 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="max-w-full overflow-x-auto">
              <SlidingTabs
                variant="underline"
                value={tableTab}
                onChange={setTableTab}
                ariaLabel="Sui market screener feeds"
                tabs={[
                  { id: 'trending', label: 'Trending' },
                  { id: 'new', label: 'New Launches', count: geckoNew.length || undefined },
                  { id: 'memes', label: 'Memecoins' },
                  { id: 'bluechips', label: 'Bluechips' },
                  { id: 'pools', label: 'DeepBook', count: pools.length || 27 },
                ]}
              />
            </div>
            <div
              className="flex h-8 items-center gap-1.5 rounded-lg px-2.5"
              style={{ background: 'var(--surface)', border: '1px solid var(--line-strong)' }}
            >
              <Search className="h-3.5 w-3.5" style={{ color: 'var(--text-muted)' }} />
              <input
                type="text"
                value={filterText}
                onChange={(e) => setFilterText(e.target.value)}
                placeholder={tableTab === 'pools' ? 'Filter pools…' : 'Search any Sui coin…'}
                aria-label="Filter market explorer"
                className="w-36 bg-transparent text-[12px] outline-none @min-[640px]:w-44"
                style={{ color: 'var(--text-primary)' }}
              />
            </div>
          </div>

          {tableTab === 'pools' ? (
            <div
              className="grid grid-cols-1 gap-2 @min-[520px]:grid-cols-2 @min-[760px]:grid-cols-3"
            >
              {filteredPools.length === 0 ? (
                <div className="col-span-full py-8 text-center text-[12px]" style={{ color: 'var(--text-muted)' }}>
                  {loading ? 'Loading live DeepBook v3 pools…' : 'No matching DeepBook pools.'}
                </div>
              ) : (
                filteredPools.map((p) => (
                  <button
                    key={p.poolName}
                    type="button"
                    onClick={() => openPool(p.poolName)}
                    className="interactive-row flex items-center justify-between rounded-lg px-3 py-2.5 text-left"
                    style={{ background: 'var(--surface)', border: '1px solid var(--line)' }}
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
            <div
              className="overflow-x-auto rounded-lg"
              style={{ background: 'var(--surface)', border: '1px solid var(--line)' }}
            >
              <table className="w-full border-collapse text-[12.5px]">
                <thead>
                  <tr style={{ borderBottom: '1px solid var(--line)', color: 'var(--text-muted)' }}>
                    <th className="py-2.5 pl-3 pr-2 text-left text-[11px] font-medium">Token</th>
                    <th className="py-2.5 px-2 text-right text-[11px] font-medium">Price</th>
                    <th className="hidden py-2.5 px-2 text-right text-[11px] font-medium @min-[640px]:table-cell">1h</th>
                    <th className="hidden py-2.5 px-2 text-right text-[11px] font-medium @min-[520px]:table-cell">24h</th>
                    <th className="hidden py-2.5 px-2 text-right text-[11px] font-medium @min-[760px]:table-cell">24h Vol</th>
                    <th className="hidden py-2.5 px-2 text-center text-[11px] font-medium @min-[840px]:table-cell">Net Inflow</th>
                    <th className="py-2.5 px-2 text-right text-[11px] font-medium">Liquidity</th>
                    <th className="py-2.5 pl-2 pr-3 text-right text-[11px] font-medium"><span className="sr-only">Actions</span></th>
                  </tr>
                </thead>
                <tbody>
                  {(loading && activeRows.length === 0) || searchingLive ? (
                    Array.from({ length: 6 }).map((_, i) => (
                      <tr key={i} style={{ borderBottom: '1px solid var(--line)' }}>
                        <td colSpan={8} className="px-3 py-2.5">
                          <div className="h-6 w-full animate-pulse rounded" style={{ background: 'var(--surface-inset)' }} />
                        </td>
                      </tr>
                    ))
                  ) : activeRows.length === 0 ? (
                    <tr>
                      <td colSpan={8} className="py-10 text-center text-[12px]" style={{ color: 'var(--text-muted)' }}>
                        No Sui pools found for “{filterText || tableTab}”. Try pasting a contract address above.
                      </td>
                    </tr>
                  ) : (
                    activeRows.map((row) => {
                      const liqPct =
                        row.liquidityUsd > 0
                          ? Math.max(8, Math.round(Math.sqrt(row.liquidityUsd / maxLiquidity) * 100))
                          : 0;
                      const totalTxns = row.buys24h + row.sells24h;
                      const buyPct = totalTxns > 0 ? Math.round((row.buys24h / totalTxns) * 100) : 50;
                      const netInflowUsd = computeNetInflowUsd(row);
                      const dexLink = buildOfficialDexSwapUrl(row.dexId ?? 'cetus', SUI_COIN_TYPE, row.coinType);
                      return (
                        <tr
                          key={row.key}
                          tabIndex={0}
                          role="button"
                          onClick={() => inspectTarget(row.coinType, 'mainnet')}
                          onMouseEnter={() => acousticDirector.playHoverTick()}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' || e.key === ' ') {
                              e.preventDefault();
                              inspectTarget(row.coinType, 'mainnet');
                            }
                          }}
                          className="row-accent cursor-pointer outline-none"
                          style={{ borderBottom: '1px solid var(--line)' }}
                        >
                          <td className="py-2.5 pl-3 pr-2">
                            <div className="flex items-center gap-2.5">
                              <TokenAvatar symbol={row.symbol} coinType={row.coinType} iconUrl={row.iconUrl} size={28} />
                              <div className="min-w-0">
                                <div className="flex items-center gap-1.5">
                                  <span className="font-semibold" style={{ color: 'var(--text-primary)' }}>
                                    {row.symbol}
                                  </span>
                                  {row.ageLabel && (
                                    <span
                                      className="rounded px-1 py-0.5 text-[9.5px] font-medium leading-none tabular-nums"
                                      style={{ background: 'var(--surface-inset)', color: 'var(--text-muted)' }}
                                    >
                                      {row.ageLabel}
                                    </span>
                                  )}
                                  {row.dexId && (
                                    <span className="hidden text-[10px] capitalize @min-[680px]:inline" style={{ color: 'var(--text-muted)' }}>
                                      {row.dexId.replace(/-sui$/i, '')}
                                    </span>
                                  )}
                                </div>
                                <div className="hidden max-w-[160px] truncate text-[10.5px] @min-[520px]:block" style={{ color: 'var(--text-muted)' }}>
                                  {row.name !== row.symbol ? row.name : `${row.coinType.slice(0, 8)}…${row.coinType.slice(-4)}`}
                                </div>
                              </div>
                            </div>
                          </td>
                          <td className="py-2.5 px-2 text-right">
                            <TickFlashValue
                              value={row.priceUsd}
                              formatted={row.priceUsd > 0 ? formatTokenPriceUsd(row.priceUsd) : '—'}
                              className="text-[12.5px] font-medium !font-sans tabular-nums"
                            />
                          </td>
                          <td className="hidden py-2.5 px-2 text-right text-[12px] tabular-nums @min-[640px]:table-cell">
                            <span style={{ color: row.change1h >= 0 ? 'var(--ok)' : 'var(--danger)' }}>
                              {row.change1h >= 0 ? '+' : ''}{row.change1h.toFixed(1)}%
                            </span>
                          </td>
                          <td className="hidden py-2.5 px-2 text-right text-[12px] font-medium tabular-nums @min-[520px]:table-cell">
                            <span style={{ color: row.change24h >= 0 ? 'var(--ok)' : 'var(--danger)' }}>
                              {row.change24h >= 0 ? '+' : ''}{row.change24h.toFixed(1)}%
                            </span>
                          </td>
                          <td className="hidden py-2.5 px-2 text-right text-[12px] tabular-nums @min-[760px]:table-cell" style={{ color: 'var(--text-secondary)' }}>
                            {row.volume24hUsd > 0 ? formatUsdCompact(row.volume24hUsd) : '—'}
                          </td>
                          <td className="hidden py-2.5 px-2 @min-[840px]:table-cell">
                            {totalTxns > 0 ? (
                              <div className="mx-auto w-[86px] space-y-1">
                                <div className="text-center text-[11px] font-semibold tabular-nums" style={{ color: netInflowUsd >= 0 ? 'var(--ok)' : 'var(--danger)' }}>
                                  {formatSignedUsd(netInflowUsd)}
                                </div>
                                <div className="bar-grow flex h-1.5 w-full overflow-hidden rounded-full" style={{ background: 'var(--danger-bg)' }}>
                                  <div style={{ width: `${buyPct}%`, background: 'var(--ok)' }} />
                                  <div style={{ width: `${100 - buyPct}%`, background: 'var(--danger)' }} />
                                </div>
                              </div>
                            ) : (
                              <span className="block text-center text-[11px]" style={{ color: 'var(--text-muted)' }}>—</span>
                            )}
                          </td>
                          <td className="py-2.5 px-2 text-right">
                            {row.liquidityUsd > 0 ? (
                              <div className="ml-auto flex max-w-[92px] flex-col items-end gap-1">
                                <span className="text-[12px] font-medium tabular-nums" style={{ color: 'var(--text-primary)' }}>
                                  {formatUsdCompact(row.liquidityUsd)}
                                </span>
                                <div className="h-1 w-full overflow-hidden rounded-full" style={{ background: 'var(--surface-inset)' }}>
                                  <div className="bar-grow h-full rounded-full" style={{ width: `${liqPct}%`, background: 'var(--accent)' }} />
                                </div>
                              </div>
                            ) : (
                              <span className="text-[11px]" style={{ color: 'var(--text-muted)' }}>—</span>
                            )}
                          </td>
                          <td className="py-2.5 pl-2 pr-3 text-right whitespace-nowrap" onClick={(e) => e.stopPropagation()}>
                            <div className="row-hover-actions inline-flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  inspectTarget(row.coinType, 'mainnet');
                                }}
                                className="btn-secondary h-7 rounded-md px-2 text-[11px] font-medium"
                              >
                                Check
                              </button>
                              <a
                                href={dexLink.url}
                                target="_blank"
                                rel="noopener noreferrer"
                                onClick={(e) => e.stopPropagation()}
                                title={`Open ${row.symbol} on ${dexLink.label}`}
                                className="btn-secondary inline-flex h-7 items-center gap-1 rounded-md px-2 text-[11px] font-medium"
                                style={{ color: 'var(--accent)', borderColor: 'var(--accent-line)' }}
                              >
                                DEX <ArrowUpRight className="h-3 w-3" />
                              </a>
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
        </section>

        {/* Right Rail: Quiet Hairline Sections (Zero Nested Boxes) */}
        <aside className="min-w-0 space-y-6">
          {/* Storage Rent Finder */}
          <div className="space-y-2.5 border-b pb-5" style={{ borderColor: 'var(--line)' }}>
            <div className="flex items-baseline justify-between">
              <h2 className="text-[13px] font-semibold" style={{ color: 'var(--text-primary)' }}>
                SUI rent refund
              </h2>
              <span className="tabular-mono text-[10px]" style={{ color: 'var(--ok)' }}>0% fee</span>
            </div>
            <p className="text-[11.5px] leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
              Empty coins and duplicate splits lock your own SUI storage deposits. Scan any address read-only.
            </p>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                openRefund(walletAddress && !refundAddr.trim() ? walletAddress : undefined);
              }}
              className="flex gap-2"
            >
              <input
                type="text"
                value={refundAddr}
                onChange={(e) => {
                  setRefundAddr(e.target.value);
                  if (refundErr) setRefundErr(null);
                }}
                aria-label="Wallet address for SUI rent refund"
                placeholder={walletAddress ? `${walletAddress.slice(0, 8)}…${walletAddress.slice(-4)}` : '0x wallet address'}
                className="tabular-mono h-8 min-w-0 flex-1 rounded-md px-2.5 text-[11.5px] outline-none transition focus:border-[var(--accent)]"
                style={{
                  background: 'var(--surface)',
                  border: '1px solid var(--line-strong)',
                  color: 'var(--text-primary)',
                }}
              />
              <button type="submit" className="btn-primary h-8 shrink-0 rounded-md px-3 text-[11.5px]">
                Scan
              </button>
            </form>
            {refundErr && <p className="text-[11px]" style={{ color: 'var(--danger)' }}>{refundErr}</p>}
            <button
              type="button"
              onClick={() => openRefund(LOFI_FOUNDATION_TREASURY)}
              className="text-[11px] font-medium hover:underline"
              style={{ color: 'var(--accent)' }}
              title="Read-only demo using public wallet 0xb1a9…69c (Lofi Foundation)"
            >
              Preview sample wallet (0xb1a9…69c)
            </button>
          </div>

          {/* 3D Interactive Views */}
          <div className="space-y-2 border-b pb-5" style={{ borderColor: 'var(--line)' }}>
            <h2 className="text-[13px] font-semibold" style={{ color: 'var(--text-primary)' }}>
              3D experiences
            </h2>
            <div className="divide-y" style={{ borderColor: 'var(--line)' }}>
              <button
                type="button"
                onClick={() => {
                  navigateDistrict('squad');
                  onOpen3D?.();
                }}
                className="interactive-row flex w-full items-center justify-between py-2 text-left text-[12px]"
              >
                <span className="inline-flex items-center gap-2 font-medium" style={{ color: 'var(--text-primary)' }}>
                  <Radio className="h-3.5 w-3.5" style={{ color: 'var(--accent)' }} /> 5-Yeti Squad War Table
                </span>
                <ArrowRight className="row-chevron h-3.5 w-3.5" style={{ color: 'var(--text-muted)' }} />
              </button>
              <button
                type="button"
                onClick={() => navigateDistrict('vault')}
                className="interactive-row flex w-full items-center justify-between py-2 text-left text-[12px]"
              >
                <span className="inline-flex items-center gap-2 font-medium" style={{ color: 'var(--text-primary)' }}>
                  <Crown className="h-3.5 w-3.5" style={{ color: 'var(--warn)' }} /> Yeti Runway (6 Looks)
                </span>
                <ArrowRight className="row-chevron h-3.5 w-3.5" style={{ color: 'var(--text-muted)' }} />
              </button>
              {onOpen3D && (
                <button
                  type="button"
                  onClick={onOpen3D}
                  className="interactive-row flex w-full items-center justify-between py-2 text-left text-[12px]"
                >
                  <span className="inline-flex items-center gap-2 font-medium" style={{ color: 'var(--text-primary)' }}>
                    <Box className="h-3.5 w-3.5" style={{ color: 'var(--ok)' }} /> Sanctuary 3D
                  </span>
                  <ArrowRight className="row-chevron h-3.5 w-3.5" style={{ color: 'var(--text-muted)' }} />
                </button>
              )}
            </div>
          </div>

          {/* Official Contracts Directory */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <h2 className="text-[13px] font-semibold" style={{ color: 'var(--text-primary)' }}>
                Official contracts
              </h2>
              <span className="text-[10.5px] font-medium" style={{ color: 'var(--ok)' }}>Verified</span>
            </div>
            <div className="divide-y" style={{ borderColor: 'var(--line)' }}>
              {officialList.map((proto) => {
                const pkg = proto.packageIds[0]!;
                return (
                  <div key={proto.id} className="flex items-center justify-between gap-2 py-2.5">
                    <div className="flex min-w-0 items-center gap-2.5">
                      <TokenAvatar symbol={PROTOCOL_ICONS[proto.id] ?? 'SUI'} size={24} />
                      <div className="min-w-0">
                        <button
                          type="button"
                          onClick={() => inspectTarget(pkg, 'mainnet')}
                          className="block truncate text-left text-[12px] font-semibold hover:underline"
                          style={{ color: 'var(--text-primary)' }}
                        >
                          {proto.name}
                        </button>
                        <p className="truncate text-[10.5px]" style={{ color: 'var(--text-muted)' }}>
                          {PROTOCOL_SUMMARIES[proto.id] ?? `${pkg.slice(0, 8)}…${pkg.slice(-4)}`}
                        </p>
                      </div>
                    </div>
                    <div className="flex shrink-0 items-center gap-1">
                      <button
                        type="button"
                        onClick={() => inspectTarget(pkg, 'mainnet')}
                        className="btn-ghost h-7 rounded px-2 text-[10.5px] font-medium"
                      >
                        Verify
                      </button>
                      <a
                        href={proto.officialUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        aria-label={`Open official ${proto.name} website`}
                        className="btn-ghost inline-flex h-7 w-7 items-center justify-center rounded"
                      >
                        <ArrowUpRight className="h-3.5 w-3.5" />
                      </a>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </aside>
      </div>

      {/* Minimal Footer */}
      <footer
        className="flex flex-wrap items-center justify-between gap-4 border-t pt-3 text-[12px]"
        style={{ borderColor: 'var(--line)', color: 'var(--text-muted)' }}
      >
        <div className="flex flex-wrap items-center gap-x-5 gap-y-1">
          <button type="button" onClick={() => navigateDistrict('walrus')} className="hover:underline" style={{ color: 'var(--text-secondary)' }}>
            Archive ({artifacts.length})
          </button>
          <button type="button" onClick={() => navigateDistrict('wellspring')} className="hover:underline" style={{ color: 'var(--text-secondary)' }}>
            Clean water
          </button>
          <button type="button" onClick={() => navigateDistrict('sdk')} className="hover:underline" style={{ color: 'var(--text-secondary)' }}>
            SDK
          </button>
          <button type="button" onClick={() => navigateDistrict('ops')} className="hover:underline" style={{ color: 'var(--text-secondary)' }}>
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
