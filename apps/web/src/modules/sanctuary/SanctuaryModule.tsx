import React from 'react';
import {
  ArrowRight,
  ArrowUpRight,
  Search,
  ShieldCheck,
} from 'lucide-react';
import { LOFI_COIN_TYPE, SUI_COIN_TYPE } from '@lofi-citadel/shared-types';
import {
  ESTABLISHED_BLUECHIP_SYMBOLS,
  OFFICIAL_SUI_PROTOCOLS,
  SUPPORTED_SWAP_TOKENS,
  buildOfficialDexSwapUrl,
  fetchDeepBookMarketSummariesLive,
  fetchDeepBookRecentTradesLive,
  formatTokenPriceUsd,
  formatUsdCompact,
  isPureStablePool,
  type DeepBookPoolSummary,
  type DeduplicatedDexTokenMatch,
  type DexScreenerTokenSummary,
  type GeckoScreenerTokenRow,
  type RealPoolInflowRow,
} from '@lofi-citadel/sui-engine';
import {
  fetchDeepBookPoolsDirect,
  fetchDexScreenerBatchDirect,
  fetchGeckoRealInflowDirect,
  fetchGeckoScreenerDirect,
  fetchLiveSuiUsdPrice,
  fetchPoolInflowBatchDirect,
  fetchRecentDexScreenerSuiPairsDirect,
  isSpoofedLiquidityPool,
  searchUniqueSuiTokensDirect,
  type PoolTradesInflowSnapshot,
} from '../../lib/liveDataClient';
import { TokenAvatar } from '../../components/TokenAvatar';
import { ArcticImagePlate } from '../../components/ArcticImagePlate';
import { IglooHearthPortalCard } from '../../components/IglooScrollBackdrop';
import { ScrollReveal, SpotlightCard } from '../../components/ScrollMotion';
import { ParallaxGlacierDivider } from './ParallaxGlacierDivider';
import { pushAppRoute } from '../../lib/router';
import { IceDivider, SlidingTabs, TickFlashValue } from '../../design-system';
import { acousticDirector } from '../../engine';
import { useCitadelStore } from '../../stores/useCitadelStore';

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
  bluefin: 'Spot CLMM DEX',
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
  poolAddress?: string;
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
 * GLACIER Home (`SanctuaryModule.tsx`) — 4-Elevation Sunlit -> Dusk Arctic Journey.
 *   0m   Sunlit Glacier Ridge : Editorial Serif Masthead + Frameless Sui Omnibar + Interactive 3D Glowing Igloo
 *  -60m  Ice Shelf Spread     : Asymmetric hairline index (Trending & Net Inflow | New Launches & DeepBook Pairs)
 * -130m  Glacial Ledger       : Borderless full-width Sui screener with real coin logos & hover actions
 * -240m  Twilight Fjord Hearth: Smooth daylight -> dusk crossing + aurora + Warm Amber Rent Refund & Verified Contracts
 */
export const SanctuaryOverview: React.FC<{
  onOpen3D?: () => void;
  onOpenTribunal?: () => void;
  isSplitPane?: boolean;
}> = ({
  onOpen3D: _onOpen3D,
  onOpenTribunal: _onOpenTribunal,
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
  const [dexRecentPairs, setDexRecentPairs] = React.useState<Array<{
    pairAddress: string;
    dexId: string;
    baseAddress: string;
    baseSymbol: string;
    baseName: string;
    iconUrl?: string;
    priceUsd: number;
    priceChange1h: number;
    priceChange24h: number;
    volume24hUsd: number;
    liquidityUsd: number;
    buys24h: number;
    sells24h: number;
    pairCreatedAtMs: number | null;
  }>>([]);
  const [trendingMode, setTrendingMode] = React.useState<'active' | 'gainers'>('active');
  const [showHiddenNew, setShowHiddenNew] = React.useState(false);
  const [realInflow, setRealInflow] = React.useState<RealPoolInflowRow[]>([]);
  const [inflowByPool, setInflowByPool] = React.useState<Map<string, PoolTradesInflowSnapshot>>(() => {
    try {
      const raw = typeof sessionStorage !== 'undefined' ? sessionStorage.getItem('glacier-home-inflow-v2') : null;
      if (!raw) return new Map();
      const parsed = JSON.parse(raw) as { at?: number; entries?: Array<[string, PoolTradesInflowSnapshot]> };
      if (typeof parsed.at === 'number' && Array.isArray(parsed.entries) && Date.now() - parsed.at < 120_000) {
        return new Map(parsed.entries);
      }
    } catch {
      // ignore storage errors
    }
    return new Map();
  });
  const [inflowHydratingPools, setInflowHydratingPools] = React.useState(false);
  const [inflowRateLimited, setInflowRateLimited] = React.useState(false);
  const [inflowLoading, setInflowLoading] = React.useState(true);
  const [liveSearchHits, setLiveSearchHits] = React.useState<DeduplicatedDexTokenMatch[]>([]);
  const [searchingLive, setSearchingLive] = React.useState(false);
  const [showInactivePools, setShowInactivePools] = React.useState(false);
  const [pools, setPools] = React.useState<Array<{ poolName: string; baseSymbol: string; quoteSymbol: string }>>([]);
  const [poolSummaries, setPoolSummaries] = React.useState<Map<string, DeepBookPoolSummary>>(new Map());
  const [loading, setLoading] = React.useState(true);

  React.useEffect(() => {
    const ac = new AbortController();
    let alive = true;
    let suiUsdFromSummary = false;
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
    void fetchRecentDexScreenerSuiPairsDirect({ signal: ac.signal, maxAgeHours: 168 }).then((rows) => {
      if (alive && rows.length > 0) setDexRecentPairs(rows);
    });
    void fetchGeckoRealInflowDirect({ maxPools: 8, signal: ac.signal })
      .then((res) => {
        if (!alive) return;
        // Merge GeckoTerminal rows instead of overwriting DeepBook CLOB executed-trade rows!
        setRealInflow((prev) => {
          const byPair = new Map<string, RealPoolInflowRow>();
          for (const r of prev) byPair.set(r.poolAddress, r);
          for (const r of res.rows) byPair.set(r.poolAddress, r);
          return Array.from(byPair.values()).sort((a, b) => Math.abs(b.netInflowUsd) - Math.abs(a.netInflowUsd));
        });
        setInflowByPool((prev) => {
          const next = new Map(prev);
          for (const r of res.rows) {
            next.set(r.poolAddress.toLowerCase(), {
              poolAddress: r.poolAddress.toLowerCase(),
              buyVolumeUsd: r.buyVolumeUsd,
              sellVolumeUsd: r.sellVolumeUsd,
              netInflowUsd: r.netInflowUsd,
              totalTradesSampled: r.totalTradesSampled,
              fetchedAtMs: res.fetchedAtMs,
            });
          }
          return next;
        });
        setInflowRateLimited(res.rateLimited);
      })
      .finally(() => {
        if (alive) setInflowLoading(false);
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
    void fetchDeepBookMarketSummariesLive('mainnet')
      .then((rows) => {
        if (!alive || rows.length === 0) return;
        const map = new Map<string, DeepBookPoolSummary>();
        for (const r of rows) map.set(r.tradingPairs, r);
        setPoolSummaries(map);

        // Fetch REAL executed Buy USD − Sell USD from active DeepBook v3 CLOB pairs (CORS *, zero 429 limit!)
        // Merges directly with GeckoTerminal trades so Top Net Inflow & All Sui Coins ALWAYS have multiple real coins!
        const activeDbPairs = rows
          .filter((r) => r.quoteVolume > 0 && r.lastPrice > 0 && !isPureStablePool(r.tradingPairs.replace('_', '/')))
          .sort((a, b) => b.quoteVolume - a.quoteVolume)
          .slice(0, 6);
        const suiPx = rows.find((r) => r.tradingPairs === 'SUI_USDC')?.lastPrice ?? 0;
        if (suiPx > 0) {
          suiUsdFromSummary = true;
          setSuiUsd(suiPx);
        }

        void Promise.allSettled(
          activeDbPairs.map(async (p) => {
            const fills = await fetchDeepBookRecentTradesLive(p.tradingPairs, 'mainnet', 200);
            if (!fills.length) return null;
            const [baseSym = '', quoteSym = ''] = p.tradingPairs.split('_');
            const quoteUp = quoteSym.toUpperCase();
            const qUsd =
              quoteUp === 'USDC' || quoteUp === 'USDT' || quoteUp === 'BUCK' || quoteUp === 'AUSD' || quoteUp === 'USDSUI'
                ? 1
                : quoteUp === 'SUI'
                  ? suiPx
                  : 0;
            if (qUsd <= 0) return null;
            let buyUsd = 0;
            let sellUsd = 0;
            for (const f of fills) {
              const usd = f.quoteVolume * qUsd;
              if (f.side === 'buy') buyUsd += usd;
              else sellUsd += usd;
            }
            const knownTok = SUPPORTED_SWAP_TOKENS.find((t) => t.symbol.toUpperCase() === baseSym.toUpperCase());
            const coinType = knownTok?.coinType ?? p.tradingPairs;
            const row: RealPoolInflowRow = {
              poolAddress: `deepbook:${p.tradingPairs}`,
              pairLabel: `${baseSym}/${quoteSym}`,
              dexId: 'deepbook',
              coinType,
              normalizedCoinType: knownTok ? normType(knownTok.coinType) : baseSym.toLowerCase(),
              symbol: baseSym,
              name: TOKEN_DISPLAY_NAMES[baseSym.toUpperCase()] ?? baseSym,
              volume24hUsd: p.quoteVolume * qUsd,
              buyVolumeUsd: Number(buyUsd.toFixed(2)),
              sellVolumeUsd: Number(sellUsd.toFixed(2)),
              netInflowUsd: Number((buyUsd - sellUsd).toFixed(2)),
              totalTradesSampled: fills.length,
              poolUrl: 'https://deepbook.tech',
            };
            return row;
          }),
        ).then((settled) => {
          if (!alive) return;
          const dbRows: RealPoolInflowRow[] = [];
          for (const s of settled) {
            if (s.status === 'fulfilled' && s.value) dbRows.push(s.value);
          }
          if (dbRows.length === 0) return;
          setRealInflow((prev) => {
            const byPair = new Map<string, RealPoolInflowRow>();
            for (const r of prev) byPair.set(r.poolAddress, r);
            for (const r of dbRows) byPair.set(r.poolAddress, r);
            return Array.from(byPair.values()).sort((a, b) => Math.abs(b.netInflowUsd) - Math.abs(a.netInflowUsd));
          });
          setInflowByPool((prev) => {
            const next = new Map(prev);
            for (const r of dbRows) {
              next.set(r.poolAddress, {
                poolAddress: r.poolAddress,
                buyVolumeUsd: r.buyVolumeUsd,
                sellVolumeUsd: r.sellVolumeUsd,
                netInflowUsd: r.netInflowUsd,
                totalTradesSampled: r.totalTradesSampled,
                fetchedAtMs: Date.now(),
              });
            }
            return next;
          });
          setInflowLoading(false);
        });
      })
      .catch(() => {})
      .finally(() => {
        if (!alive || suiUsdFromSummary) return;
        void fetchLiveSuiUsdPrice().then((r) => {
          if (alive && r.live) setSuiUsd(r.price);
        });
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
        poolAddress: hit?.topPoolAddress,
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

  // Multi-source real Sui New Active Pools: GeckoTerminal new_pools + verified DexScreener DEX pairs!
  // Strict anti-dust ($1K liq / $250 vol / 10 txns) AND anti-spoof (blocks CYRO $157M liq on $38 vol).
  const { realNewLaunches, hiddenNewPools } = React.useMemo(() => {
    const mergedByCoin = new Map<string, GeckoScreenerTokenRow>();
    const addCandidate = (row: GeckoScreenerTokenRow) => {
      const k = row.normalizedCoinType;
      const prev = mergedByCoin.get(k);
      if (!prev || row.liquidityUsd > prev.liquidityUsd) mergedByCoin.set(k, row);
    };
    for (const r of geckoNew) addCandidate(r);
    for (const d of dexRecentPairs) {
      addCandidate({
        poolAddress: d.pairAddress,
        pairLabel: `${d.baseSymbol}/SUI`,
        dexId: d.dexId,
        coinType: d.baseAddress,
        normalizedCoinType: normType(d.baseAddress),
        symbol: d.baseSymbol,
        name: d.baseName,
        iconUrl: d.iconUrl,
        priceUsd: d.priceUsd,
        priceChange1h: d.priceChange1h,
        priceChange24h: d.priceChange24h,
        volume24hUsd: d.volume24hUsd,
        liquidityUsd: d.liquidityUsd,
        fdvUsd: 0,
        buys24h: d.buys24h,
        sells24h: d.sells24h,
        poolCreatedAtIso: d.pairCreatedAtMs ? new Date(d.pairCreatedAtMs).toISOString() : null,
        poolUrl: `https://dexscreener.com/sui/${d.pairAddress}`,
      });
    }
    const kept: GeckoScreenerTokenRow[] = [];
    const hidden: Array<{ symbol: string; reason: string; liquidityUsd: number; volume24hUsd: number }> = [];
    for (const r of mergedByCoin.values()) {
      const symUp = r.symbol.trim().toUpperCase();
      if (ESTABLISHED_BLUECHIP_SYMBOLS.has(symUp)) continue;
      if (isSpoofedLiquidityPool(r.liquidityUsd, r.volume24hUsd)) {
        hidden.push({ symbol: r.symbol, reason: 'Spoofed liquidity / near-zero vol', liquidityUsd: r.liquidityUsd, volume24hUsd: r.volume24hUsd });
        continue;
      }
      if (r.liquidityUsd < 1000 || r.volume24hUsd < 250 || r.buys24h + r.sells24h < 5) {
        hidden.push({ symbol: r.symbol, reason: r.volume24hUsd === 0 ? '$0 volume' : 'Dust pool (<$1K liq or <$250 vol)', liquidityUsd: r.liquidityUsd, volume24hUsd: r.volume24hUsd });
        continue;
      }
      kept.push(r);
    }
    kept.sort((a, b) => {
      const ta = a.poolCreatedAtIso ? Date.parse(a.poolCreatedAtIso) : 0;
      const tb = b.poolCreatedAtIso ? Date.parse(b.poolCreatedAtIso) : 0;
      if (tb !== ta) return tb - ta;
      return b.volume24hUsd - a.volume24hUsd;
    });
    return { realNewLaunches: kept, hiddenNewPools: hidden };
  }, [geckoNew, dexRecentPairs]);

  const activeRows = React.useMemo<ScreenerRow[]>(() => {
    const q = filterText.trim().toLowerCase();
    if (q.length >= 2 && liveSearchHits.length > 0) {
      return liveSearchHits.map((h) => ({
        key: h.normalizedCoinType,
        coinType: h.coinType,
        symbol: h.symbol,
        name: h.name,
        iconUrl: h.iconUrl,
        poolAddress: h.topPoolAddress,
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
        source = geckoTrending
          .filter((r) => !isPureStablePool(r.pairLabel))
          .map((r) => ({
            key: r.normalizedCoinType,
            coinType: r.coinType,
            symbol: r.symbol,
            name: r.name,
            iconUrl: r.iconUrl,
            poolAddress: r.poolAddress,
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
        // Real live DexScreener fallback when GeckoTerminal rate-limits Cloudflare egress (zero fake rows!)
        source = [...curatedRows]
          .filter((r) => r.priceUsd > 0 && r.volume24hUsd > 0 && !['USDC', 'USDT', 'BUCK', 'AUSD', 'USDSUI'].includes(r.symbol.toUpperCase()))
          .sort((a, b) => b.volume24hUsd - a.volume24hUsd);
      }
    } else if (tableTab === 'new') {
      source = realNewLaunches.map((r) => ({
        key: r.normalizedCoinType,
        coinType: r.coinType,
        symbol: r.symbol,
        name: r.name,
        iconUrl: r.iconUrl,
        poolAddress: r.poolAddress,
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
  }, [tableTab, geckoTrending, realNewLaunches, curatedRows, filterText, liveSearchHits]);

  const maxLiquidity = React.useMemo(
    () => Math.max(...activeRows.map((r) => r.liquidityUsd), 1),
    [activeRows],
  );

  const activeDeepBookPools = React.useMemo(() => {
    if (poolSummaries.size === 0) return pools;
    return pools.filter((p) => {
      const s = poolSummaries.get(p.poolName);
      return Boolean(s && s.lastPrice > 0 && s.quoteVolume > 0);
    });
  }, [pools, poolSummaries]);

  const inactivePoolCount = Math.max(0, pools.length - activeDeepBookPools.length);

  const filteredPools = React.useMemo(() => {
    const q = filterText.trim().toLowerCase();
    const base = showInactivePools || q ? pools : activeDeepBookPools;
    return base.filter((p) =>
      !q ? true : `${p.baseSymbol}/${p.quoteSymbol}`.toLowerCase().includes(q) || p.poolName.toLowerCase().includes(q),
    );
  }, [pools, activeDeepBookPools, showInactivePools, filterText]);

  const tickerStrip = React.useMemo(() => {
    const pick = (sym: string) => curatedRows.find((r) => r.symbol.toUpperCase() === sym);
    const suiSum = poolSummaries.get('SUI_USDC');
    const lofi = pick('LOFI');
    const wal = pick('WAL');
    const deep = pick('DEEP');
    const cetus = pick('CETUS');
    return [
      {
        symbol: 'SUI',
        coinType: SUI_COIN_TYPE,
        price: suiUsd ?? 0,
        change24h: suiSum ? suiSum.priceChangePercent24h : null,
      },
      { symbol: 'LOFI', coinType: LOFI_COIN_TYPE, price: lofi?.priceUsd ?? 0, change24h: lofi ? lofi.change24h : null },
      { symbol: 'WAL', coinType: wal?.coinType, price: wal?.priceUsd ?? 0, change24h: wal ? wal.change24h : null },
      { symbol: 'DEEP', coinType: deep?.coinType, price: deep?.priceUsd ?? 0, change24h: deep ? deep.change24h : null },
      { symbol: 'CETUS', coinType: cetus?.coinType, price: cetus?.priceUsd ?? 0, change24h: cetus ? cetus.change24h : null },
    ];
  }, [suiUsd, curatedRows, poolSummaries]);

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

  const formatSignedUsd = (val: number): string => {
    const abs = Math.abs(val);
    if (abs < 1) return '$0';
    return `${val >= 0 ? '+' : '-'}${formatUsdCompact(abs)}`;
  };

  // Progressive real executed Net Inflow hydration (3-tier Edge batch: Gecko primary -> DeepBook v3 -> Gecko alt pool!)
  React.useEffect(() => {
    if (tableTab === 'pools') return;
    const missingItems = activeRows
      .slice(0, 24)
      .filter((r) => {
        const p = r.poolAddress?.trim().toLowerCase();
        return Boolean(p && /^0x[0-9a-f]{16,64}$/.test(p) && !inflowByPool.has(p));
      })
      .map((r) => ({
        poolAddress: r.poolAddress!.trim().toLowerCase(),
        coinType: r.coinType,
        symbol: r.symbol,
      }));
    if (missingItems.length === 0) return;
    const ac = new AbortController();
    setInflowHydratingPools(true);
    void fetchPoolInflowBatchDirect(missingItems, {
      signal: ac.signal,
      spacingMs: 900,
      onResolved: (snap) => {
        if (ac.signal.aborted) return;
        setInflowByPool((prev) => {
          const next = new Map(prev);
          next.set(snap.poolAddress.toLowerCase(), snap);
          try {
            if (typeof sessionStorage !== 'undefined') {
              sessionStorage.setItem(
                'glacier-home-inflow-v2',
                JSON.stringify({ at: Date.now(), entries: Array.from(next.entries()).slice(-60) }),
              );
            }
          } catch {
            // ignore quota errors
          }
          return next;
        });
      },
    }).finally(() => {
      if (!ac.signal.aborted) setInflowHydratingPools(false);
    });
    return () => ac.abort();
  }, [tableTab, activeRows]);

  const formatPctSmart = (val: number): string => {
    const abs = Math.abs(val);
    const digits = abs < 1 && abs > 0 ? 2 : 1;
    return `${val >= 0 ? '+' : ''}${val.toFixed(digits)}%`;
  };

  // Look up real executed trade-tape inflow strictly by normalized coinType, symbol (DeepBook), OR poolAddress (zero fake formulas!)
  const realInflowByCoin = React.useMemo(() => {
    const m = new Map<string, RealPoolInflowRow>();
    for (const item of realInflow) {
      if (!m.has(item.normalizedCoinType)) m.set(item.normalizedCoinType, item);
      const symKey = `sym:${item.symbol.trim().toUpperCase()}`;
      if (!m.has(symKey)) m.set(symKey, item);
    }
    return m;
  }, [realInflow]);

  const discoveryTrending = React.useMemo<ScreenerRow[]>(() => {
    const clean: ScreenerRow[] =
      geckoTrending.length > 0
        ? geckoTrending
            .filter((r) => !isPureStablePool(r.pairLabel))
            .map((r) => ({
              key: r.normalizedCoinType,
              coinType: r.coinType,
              symbol: r.symbol,
              name: r.name,
              iconUrl: r.iconUrl,
              poolAddress: r.poolAddress,
              priceUsd: r.priceUsd,
              change1h: r.priceChange1h,
              change24h: r.priceChange24h,
              volume24hUsd: r.volume24hUsd,
              liquidityUsd: r.liquidityUsd,
              buys24h: r.buys24h,
              sells24h: r.sells24h,
              dexId: r.dexId,
              ageLabel: formatAgeBadge(r.poolCreatedAtIso),
            }))
        : [...curatedRows]
            .filter((r) => r.priceUsd > 0 && r.volume24hUsd > 0 && !['USDC', 'USDT', 'BUCK', 'AUSD', 'USDSUI'].includes(r.symbol.toUpperCase()))
            .sort((a, b) => b.volume24hUsd - a.volume24hUsd);
    const filtered =
      trendingMode === 'gainers'
        ? [...clean].filter((r) => Math.abs(r.change24h) >= 1).sort((a, b) => Math.abs(b.change24h) - Math.abs(a.change24h))
        : clean;
    return (filtered.length > 0 ? filtered : clean).slice(0, 5);
  }, [geckoTrending, curatedRows, trendingMode]);

  // 100% real executed USD (buyVolume - sellVolume), pure stable-to-stable pools excluded!
  const discoveryInflow = React.useMemo(
    () => realInflow.filter((r) => !isPureStablePool(r.pairLabel)).slice(0, 5),
    [realInflow],
  );
  const discoveryNew = React.useMemo(() => realNewLaunches.slice(0, 5), [realNewLaunches]);
  const discoveryPools = React.useMemo(() => {
    const quotePriceUsd = (sym: string): number => {
      const up = sym.toUpperCase();
      if (up === 'USDC' || up === 'USDT' || up === 'AUSD' || up === 'BUCK' || up === 'USDSUI') return 1;
      if (up === 'SUI') return suiUsd && suiUsd > 0 ? suiUsd : 0;
      const row = curatedRows.find((r) => r.symbol.toUpperCase() === up);
      return row && row.priceUsd > 0 ? row.priceUsd : 0;
    };
    return [...activeDeepBookPools]
      .sort((a, b) => {
        const volA = (poolSummaries.get(a.poolName)?.quoteVolume ?? 0) * quotePriceUsd(a.quoteSymbol);
        const volB = (poolSummaries.get(b.poolName)?.quoteVolume ?? 0) * quotePriceUsd(b.quoteSymbol);
        return volB - volA;
      })
      .slice(0, 5);
  }, [activeDeepBookPools, poolSummaries, suiUsd, curatedRows]);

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
    <div className="w-full">
      {/* ================================================================
       * ELEVATION 0m — SUNLIT GLACIER RIDGE (Editorial Hero + 3D Igloo)
       * ================================================================ */}
      <section
        id="elevation-ridge"
        className={
          isSplitPane
            ? 'px-4 py-6 sm:px-6'
            : 'mx-auto w-full max-w-[1380px] px-4 pb-16 pt-12 sm:px-8 sm:pb-24 sm:pt-16 lg:min-h-[76vh] lg:flex lg:flex-col lg:justify-center lg:px-12'
        }
      >
        <div
          className={
            isSplitPane
              ? 'space-y-6'
              : 'grid grid-cols-1 items-center gap-10 lg:grid-cols-[minmax(0,1.02fr)_minmax(0,1.08fr)] lg:gap-14'
          }
        >
          {/* Left Column: Editorial Serif Voice + Frameless Sui Omnibar */}
          <div className={isSplitPane ? 'min-w-0 space-y-6' : 'hero-parallax-copy min-w-0 space-y-6'}>
            <div className="space-y-3">
              <h1
                className="font-editorial text-[clamp(2.65rem,5vw,4.35rem)] leading-[0.98]"
                style={{ color: 'var(--text-primary)' }}
              >
                Check any Sui coin
                <br />
                before you buy.
              </h1>
              <p className="max-w-[500px] text-[14px] leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                See real withdrawable cash inside Sui pools, check if top wallets belong to the creator,
                check unsigned transactions before signing, and reclaim locked SUI rent at 0% fee.
              </p>
            </div>

            {/* Frameless Architectural Omnibar */}
            <form onSubmit={submitQuery} className="space-y-2.5">
              <div
                className="flex items-center gap-2 border-b pb-2 transition-colors focus-within:border-[var(--hearth-amber)]"
                style={{ borderColor: 'var(--line-strong)' }}
              >
                <Search className="h-4 w-4 shrink-0" style={{ color: 'var(--text-muted)' }} />
                <input
                  type="text"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  aria-label="Check any Sui token, wallet, URL, or transaction"
                  placeholder="Paste Sui coin CA, ticker, 0x wallet, tx hash, or URL"
                  className="min-w-0 flex-1 bg-transparent py-1.5 text-[14px] outline-none"
                  style={{ color: 'var(--text-primary)' }}
                />
                <button
                  type="submit"
                  className="btn-primary inline-flex h-9 shrink-0 items-center gap-1.5 px-4 text-[12px]"
                >
                  <ShieldCheck className="h-3.5 w-3.5" />
                  Audit
                </button>
              </div>
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[11.5px]" style={{ color: 'var(--text-muted)' }}>
                <span>Try:</span>
                <button type="button" onClick={() => inspectTarget(LOFI_COIN_TYPE, 'mainnet')} className="inline-flex items-center gap-1.5 font-medium hover:underline" style={{ color: 'var(--text-primary)' }}>
                  <TokenAvatar symbol="LOFI" coinType={LOFI_COIN_TYPE} size={15} /> $LOFI
                </button>
                <button type="button" onClick={() => inspectTarget('BLUB', 'mainnet')} className="inline-flex items-center gap-1.5 font-medium hover:underline" style={{ color: 'var(--text-primary)' }}>
                  <TokenAvatar symbol="BLUB" size={15} /> BLUB
                </button>
                <button type="button" onClick={() => inspectTarget('https://cetus.zone.claim-airdrop.xyz', 'mainnet')} className="font-medium hover:underline" style={{ color: 'var(--text-secondary)' }}>
                  Phish URL
                </button>
                <span className="hidden text-[11px] sm:ml-auto sm:inline" style={{ color: 'var(--text-muted)' }}>
                  Direct Sui GraphQL · 0% rent fee
                </span>
              </div>
            </form>

            {/* Hairline Live Price Tape */}
            <div className="flex flex-wrap items-center gap-x-5 gap-y-2 border-t pt-4" style={{ borderColor: 'var(--line)' }}>
              {tickerStrip.map((t) => {
                const isPos = t.change24h !== null && t.change24h >= 0;
                return (
                  <button
                    key={t.symbol}
                    type="button"
                    onClick={() => (t.symbol === 'SUI' ? navigateDistrict('deepbook') : inspectTarget(t.coinType ?? t.symbol, 'mainnet'))}
                    className="inline-flex items-center gap-1.5 text-[11.5px] transition hover:opacity-75"
                  >
                    <TokenAvatar symbol={t.symbol} coinType={t.coinType} size={17} />
                    <span className="font-semibold" style={{ color: 'var(--text-primary)' }}>{t.symbol}</span>
                    {t.price > 0 ? (
                      <span className="tabular-nums" style={{ color: 'var(--text-secondary)' }}>
                        {formatTokenPriceUsd(t.price)}
                      </span>
                    ) : loading ? (
                      <span className="inline-block h-3 w-12 animate-pulse rounded" style={{ background: 'var(--surface-inset)' }} />
                    ) : (
                      <span className="tabular-nums" style={{ color: 'var(--text-muted)' }}>—</span>
                    )}
                    {t.change24h !== null && t.price > 0 && (
                      <span
                        className="text-[10.5px] font-medium tabular-nums"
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

          {/* Right Column: Minimal Hearth Entrance over the Full-Viewport Scroll-Darkening Igloo */}
          {!isSplitPane && (
            <div className="hero-parallax-hearth min-w-0">
              <IglooHearthPortalCard
                onOpenChecker={() => inspectTarget(LOFI_COIN_TYPE, 'mainnet')}
                onOpenRentRefund={() => openRefund(walletAddress ?? undefined)}
                onOpenFirewall={() => {
                  pushAppRoute({ district: 'shield', shieldTab: 'firewall' });
                  setShieldTab('firewall');
                  setDistrict('shield');
                }}
                onOpenMarkets={() => navigateDistrict('deepbook')}
              />
            </div>
          )}
        </div>
      </section>

      {/* ================================================================
       * ELEVATION -60m — ICE SHELF (Asymmetric Discovery Spread)
       * ================================================================ */}
      {!isSplitPane && (
        <section
          id="elevation-shelf"
          className="relative mx-auto w-full max-w-[1380px] px-4 py-10 sm:px-8 lg:px-12"
        >
          <ScrollReveal>
            <div
              id="elevation-pulse"
              className="space-y-6 rounded-md p-5 sm:p-7"
              style={{
                background: 'var(--surface)',
                backdropFilter: 'blur(16px)',
                WebkitBackdropFilter: 'blur(16px)',
                border: '1px solid var(--line)',
              }}
            >
              <IceDivider label="Market Overview" elevation="Live Mainnet" />
              <div className="grid grid-cols-1 items-start gap-10 lg:grid-cols-[1.15fr_0.85fr] lg:gap-14">
                {/* Left: Featured Dual Hairline Columns (Trending + Real Executed Net Inflow) */}
                <div className="grid grid-cols-1 items-start gap-8 sm:grid-cols-2 sm:gap-10">
                  <SpotlightCard className="self-start space-y-3 py-1">
                    <div className="flex items-center justify-between gap-2 border-b pb-2.5" style={{ borderColor: 'var(--line)' }}>
                      <h2 className="font-editorial text-[24px] leading-none" style={{ color: 'var(--text-primary)' }}>
                        Trending
                      </h2>
                      <div className="flex items-center gap-1 rounded p-0.5 text-[10px]" style={{ background: 'var(--surface-inset)', border: '1px solid var(--line)' }}>
                        <button
                          type="button"
                          onClick={() => setTrendingMode('active')}
                          title="Ranks coins by highest 24h trading volume and swap activity"
                          className="rounded px-1.5 py-0.5 font-medium transition"
                          style={trendingMode === 'active' ? { background: 'var(--btn-bg)', color: 'var(--btn-fg)' } : { color: 'var(--text-muted)' }}
                        >
                          Most Traded
                        </button>
                        <button
                          type="button"
                          onClick={() => setTrendingMode('gainers')}
                          title="Hides flat stablecoins/pegged tokens moving under 1% in 24h"
                          className="rounded px-1.5 py-0.5 font-medium transition"
                          style={trendingMode === 'gainers' ? { background: 'var(--btn-bg)', color: 'var(--btn-fg)' } : { color: 'var(--text-muted)' }}
                        >
                          Biggest Movers
                        </button>
                      </div>
                    </div>
                    <div className="divide-y" style={{ borderColor: 'var(--line)' }}>
                      {discoveryTrending.length === 0 ? (
                        <p className="py-4 text-[12px]" style={{ color: 'var(--text-muted)' }}>
                          {loading ? 'Loading live trending pools…' : 'Live market feed unavailable — retrying shortly.'}
                        </p>
                      ) : (
                        <>
                          {geckoTrending.length === 0 && (
                            <p className="pt-1 text-[10px]" style={{ color: 'var(--text-muted)' }}>
                              Live via DexScreener (GeckoTerminal rate-limited)
                            </p>
                          )}
                          {discoveryTrending.map((r, i) => (
                          <button
                            key={r.key}
                            type="button"
                            onClick={() => inspectTarget(r.coinType, 'mainnet')}
                            onMouseEnter={() => acousticDirector.playHoverTick()}
                            className="row-accent flex w-full items-center justify-between gap-2 px-1 py-2.5 text-left"
                          >
                            <span className="flex min-w-0 items-center gap-2.5">
                              <span className="w-4 text-[11px] tabular-nums" style={{ color: 'var(--text-muted)' }}>{i + 1}</span>
                              <TokenAvatar symbol={r.symbol} coinType={r.coinType} iconUrl={r.iconUrl} size={22} />
                              <span className="min-w-0">
                                <span className="block truncate text-[13px] font-medium" style={{ color: 'var(--text-primary)' }}>{r.symbol}</span>
                                <span className="block truncate text-[10px] tabular-nums" style={{ color: 'var(--text-muted)' }}>
                                  {r.volume24hUsd > 0 ? `${formatUsdCompact(r.volume24hUsd)} vol` : ''}{r.buys24h + r.sells24h > 0 ? ` · ${(r.buys24h + r.sells24h).toLocaleString()} swaps` : ''}
                                </span>
                              </span>
                            </span>
                            <span className="text-[12px] font-medium tabular-nums" style={{ color: r.change24h >= 0 ? 'var(--ok)' : 'var(--danger)' }}>
                              {formatPctSmart(r.change24h)}
                            </span>
                          </button>
                          ))}
                        </>
                      )}
                    </div>
                  </SpotlightCard>

                  <SpotlightCard className="self-start space-y-3 py-1">
                    <div className="flex items-baseline justify-between border-b pb-2.5" style={{ borderColor: 'var(--line)' }}>
                      <h2 className="font-editorial text-[24px] leading-none" style={{ color: 'var(--text-primary)' }}>
                        Top Net Inflow
                      </h2>
                      <span className="eyebrow-label" title="Actual completed buy volume minus sell volume — positive means net buying, negative means net selling">
                        Real Buys − Sells
                      </span>
                    </div>
                    <div className="divide-y" style={{ borderColor: 'var(--line)' }}>
                      {discoveryInflow.length === 0 ? (
                        <p className="py-4 text-[12px]" style={{ color: 'var(--text-muted)' }}>
                          {inflowLoading
                            ? 'Summing live executed buys − sells…'
                            : inflowRateLimited
                              ? 'Rate-limited by GeckoTerminal — retrying shortly.'
                              : 'No non-stable trade tape available right now.'}
                        </p>
                      ) : (
                        discoveryInflow.map((r, i) => (
                          <button
                            key={r.poolAddress}
                            type="button"
                            onClick={() => inspectTarget(r.coinType, 'mainnet')}
                            onMouseEnter={() => acousticDirector.playHoverTick()}
                            title={`${r.pairLabel} · Buys ${formatUsdCompact(r.buyVolumeUsd)} − Sells ${formatUsdCompact(r.sellVolumeUsd)} (${r.totalTradesSampled} trades)`}
                            className="row-accent flex w-full items-center justify-between gap-2 px-1 py-2.5 text-left"
                          >
                            <span className="flex min-w-0 items-center gap-2.5">
                              <span className="w-4 text-[11px] tabular-nums" style={{ color: 'var(--text-muted)' }}>{i + 1}</span>
                              <TokenAvatar symbol={r.symbol} coinType={r.coinType} iconUrl={r.iconUrl} size={22} />
                              <span className="min-w-0">
                                <span className="block truncate text-[13px] font-medium" style={{ color: 'var(--text-primary)' }}>{r.pairLabel.replace(/\s+\d+(\.\d+)?%$/, '')}</span>
                                <span className="block truncate text-[10px]" style={{ color: 'var(--text-muted)' }}>{r.dexId.replace(/-sui$/i, '')} · {r.totalTradesSampled} trades</span>
                              </span>
                            </span>
                            <span className="text-[12px] font-semibold tabular-nums" style={{ color: r.netInflowUsd >= 0 ? 'var(--hearth-amber)' : 'var(--danger)' }}>
                              {formatSignedUsd(r.netInflowUsd)}
                            </span>
                          </button>
                        ))
                      )}
                    </div>
                  </SpotlightCard>
                </div>

                {/* Right: Editorial Glacier Ridge Plate + Filtered Active Launches & Volume-Sorted DeepBook Pairs */}
                <div className="space-y-7">
                  <ArcticImagePlate
                    src="/arctic/glacier_ridge_dusk.webp"
                    alt="Layered polar glacier mountain ridges in quiet dusk mist"
                    caption="Svalbard-inspired horizon — daylight clarity down to deep fjord settlement."
                    meta="68°N · LIVE MAINNET"
                    aspectClass="aspect-[21/9]"
                  />

                  <div className="grid grid-cols-1 items-start gap-7 sm:grid-cols-2">
                    <div className="space-y-2.5">
                      <div className="flex items-baseline justify-between border-b pb-2" style={{ borderColor: 'var(--line)' }}>
                        <h2 className="font-editorial text-[20px] leading-none" style={{ color: 'var(--text-primary)' }}>
                          New Active Pools
                        </h2>
                        <span className="eyebrow-label" title="Hides empty or dust spam pools holding under $1,000 in cash">Min $1K Cash</span>
                      </div>
                      <div className="divide-y" style={{ borderColor: 'var(--line)' }}>
                        {discoveryNew.length === 0 ? (
                          <p className="py-3 text-[11.5px]" style={{ color: 'var(--text-muted)' }}>
                            {loading ? 'Filtering live Sui pools…' : 'No verified active launches right now.'}
                          </p>
                        ) : (
                          discoveryNew.slice(0, 4).map((r) => (
                            <button
                              key={r.normalizedCoinType}
                              type="button"
                              onClick={() => inspectTarget(r.coinType, 'mainnet')}
                              className="row-accent flex w-full items-center justify-between gap-2 px-1 py-2 text-left"
                            >
                              <span className="flex min-w-0 items-center gap-2">
                                <TokenAvatar symbol={r.symbol} coinType={r.coinType} iconUrl={r.iconUrl} size={18} />
                                <span className="truncate text-[12.5px] font-medium" style={{ color: 'var(--text-primary)' }}>{r.symbol}</span>
                              </span>
                              <span className="shrink-0 text-[11px] tabular-nums" style={{ color: 'var(--text-muted)' }}>
                                {formatAgeBadge(r.poolCreatedAtIso) ?? 'recent'} · {formatUsdCompact(r.liquidityUsd)}
                              </span>
                            </button>
                          ))
                        )}
                      </div>
                      {hiddenNewPools.length > 0 && (
                        <button
                          type="button"
                          onClick={() => {
                            setTableTab('new');
                            setShowHiddenNew(true);
                            document.getElementById('elevation-table')?.scrollIntoView({ behavior: 'smooth' });
                          }}
                          className="text-[10.5px] hover:underline"
                          style={{ color: 'var(--text-muted)' }}
                        >
                          {realNewLaunches.length} verified active · {hiddenNewPools.length} dust/spoofed hidden
                        </button>
                      )}
                    </div>

                    <div className="space-y-2.5">
                      <div className="flex items-baseline justify-between border-b pb-2" style={{ borderColor: 'var(--line)' }}>
                        <h2 className="font-editorial text-[20px] leading-none" style={{ color: 'var(--text-primary)' }}>
                          DeepBook Pairs
                        </h2>
                        <span className="tabular-nums text-[11px]" style={{ color: 'var(--text-muted)' }}>
                          {activeDeepBookPools.length > 0 ? `${activeDeepBookPools.length} active` : 'Loading'}
                        </span>
                      </div>
                      <div className="divide-y" style={{ borderColor: 'var(--line)' }}>
                        {discoveryPools.slice(0, 4).map((p) => (
                          <button
                            key={p.poolName}
                            type="button"
                            onClick={() => openPool(p.poolName)}
                            className="row-accent flex w-full items-center justify-between gap-2 px-1 py-2 text-left"
                          >
                            <span className="flex min-w-0 items-center gap-2.5">
                              <span className="mr-0.5 inline-flex shrink-0 -space-x-1.5">
                                <TokenAvatar symbol={p.baseSymbol} size={18} />
                                <TokenAvatar symbol={p.quoteSymbol} size={18} />
                              </span>
                              <span className="truncate text-[12.5px] font-medium" style={{ color: 'var(--text-primary)' }}>
                                {p.baseSymbol} / {p.quoteSymbol}
                              </span>
                            </span>
                            <ArrowRight className="h-3 w-3 shrink-0" style={{ color: 'var(--text-muted)' }} />
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </ScrollReveal>
        </section>
      )}

      {/* ================================================================
       * ELEVATION -130m — GLACIAL LEDGER (Borderless Full-Width Screener)
       * ================================================================ */}
      <section
        id="elevation-table"
        className={
          isSplitPane
            ? 'space-y-4 px-4 pb-8 sm:px-6'
            : 'mx-auto w-full max-w-[1380px] px-4 pb-16 pt-8 sm:px-8 lg:px-12'
        }
      >
        <ScrollReveal variant="scale" delayMs={60}>
        <div
          className="glacier-screener-card space-y-5 rounded-md p-5 sm:p-7"
          style={{
            backdropFilter: 'blur(18px)',
            WebkitBackdropFilter: 'blur(18px)',
          }}
        >
        <IceDivider
          label="All Sui Coins"
          elevation={inflowHydratingPools ? 'Updating trade inflow…' : 'Live On-Chain Data'}
        />

        <div className="flex flex-wrap items-center justify-between gap-4 border-b pb-3" style={{ borderColor: 'var(--line)' }}>
          <div className="max-w-full overflow-x-auto">
            <SlidingTabs
              variant="underline"
              value={tableTab}
              onChange={setTableTab}
              ariaLabel="Sui market screener feeds"
              tabs={[
                { id: 'trending', label: 'Trending' },
                { id: 'new', label: 'New Active Pools', count: realNewLaunches.length || undefined },
                { id: 'memes', label: 'Memecoins' },
                { id: 'bluechips', label: 'Bluechips' },
                { id: 'pools', label: 'DeepBook', count: activeDeepBookPools.length || undefined },
              ]}
            />
          </div>
          <div
            className="flex h-8 items-center gap-2 border-b px-1"
            style={{ borderColor: 'var(--line-strong)' }}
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
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-[13px]">
              <thead>
                <tr style={{ borderBottom: '1px solid var(--line-strong)', color: 'var(--text-muted)' }}>
                  <th className="py-3 pl-2 pr-2 text-left text-[10.5px] font-semibold uppercase tracking-[0.1em]">Pair</th>
                  <th className="py-3 px-2 text-right text-[10.5px] font-semibold uppercase tracking-[0.1em]">Last Price</th>
                  <th className="py-3 px-2 text-right text-[10.5px] font-semibold uppercase tracking-[0.1em]">24h</th>
                  <th className="hidden py-3 px-2 text-right text-[10.5px] font-semibold uppercase tracking-[0.1em] @min-[640px]:table-cell">24h Vol (Quote)</th>
                  <th className="py-3 pl-2 pr-2 text-right"><span className="sr-only">Open</span></th>
                </tr>
              </thead>
              <tbody>
                {filteredPools.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-10 text-center text-[12.5px]" style={{ color: 'var(--text-muted)' }}>
                      {loading ? 'Loading live DeepBook v3 pools…' : 'No matching DeepBook pools.'}
                    </td>
                  </tr>
                ) : (
                  [...filteredPools]
                    .sort((a, b) => {
                      const quotePriceUsd = (sym: string): number => {
                        const up = sym.toUpperCase();
                        if (up === 'USDC' || up === 'USDT' || up === 'AUSD' || up === 'BUCK' || up === 'USDSUI') return 1;
                        if (up === 'SUI') return suiUsd && suiUsd > 0 ? suiUsd : 0;
                        const row = curatedRows.find((r) => r.symbol.toUpperCase() === up);
                        return row && row.priceUsd > 0 ? row.priceUsd : 0;
                      };
                      const volA = (poolSummaries.get(a.poolName)?.quoteVolume ?? 0) * quotePriceUsd(a.quoteSymbol);
                      const volB = (poolSummaries.get(b.poolName)?.quoteVolume ?? 0) * quotePriceUsd(b.quoteSymbol);
                      return volB - volA;
                    })
                    .map((p) => {
                      const sum = poolSummaries.get(p.poolName);
                      const isActive = Boolean(sum && sum.lastPrice > 0 && sum.quoteVolume > 0);
                      const chg = isActive ? (sum?.priceChangePercent24h ?? 0) : 0;
                      const isPos = chg >= 0;
                      return (
                        <tr
                          key={p.poolName}
                          onClick={() => openPool(p.poolName)}
                          className="row-accent cursor-pointer"
                          style={{ borderBottom: '1px solid var(--line)', opacity: isActive ? 1 : 0.72 }}
                        >
                          <td className="py-3 pl-2 pr-2">
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                openPool(p.poolName);
                              }}
                              className="flex min-w-0 items-center gap-2.5 text-left focus-visible:underline"
                            >
                              <span className="inline-flex shrink-0 -space-x-1.5">
                                <TokenAvatar symbol={p.baseSymbol} size={20} />
                                <TokenAvatar symbol={p.quoteSymbol} size={20} />
                              </span>
                              <span className="truncate text-[13px] font-semibold" style={{ color: 'var(--text-primary)' }}>
                                {p.baseSymbol} / {p.quoteSymbol}
                              </span>
                            </button>
                          </td>
                          <td className="tabular-mono py-3 px-2 text-right" style={{ color: 'var(--text-primary)' }}>
                            {sum && sum.lastPrice > 0
                              ? `${formatTokenPriceUsd(sum.lastPrice).replace(/^\$/, '')} ${p.quoteSymbol}`
                              : '—'}
                          </td>
                          <td className="tabular-mono py-3 px-2 text-right font-medium">
                            {isActive ? (
                              <span style={{ color: isPos ? 'var(--ok)' : 'var(--danger)' }}>
                                {isPos ? '+' : ''}{chg.toFixed(2)}%
                              </span>
                            ) : (
                              <span className="text-[11px] font-normal" style={{ color: 'var(--text-muted)' }}>
                                Inactive
                              </span>
                            )}
                          </td>
                          <td className="hidden tabular-mono py-3 px-2 text-right @min-[640px]:table-cell" style={{ color: 'var(--text-secondary)' }}>
                            {sum && sum.quoteVolume > 0
                              ? `${sum.quoteVolume >= 1000 ? sum.quoteVolume.toLocaleString(undefined, { maximumFractionDigits: 0 }) : sum.quoteVolume.toFixed(2)} ${p.quoteSymbol}`
                              : 'No 24h vol'}
                          </td>
                          <td className="py-3 pl-2 pr-2 text-right">
                            <ArrowRight className="row-chevron ml-auto h-3.5 w-3.5 shrink-0" style={{ color: 'var(--text-muted)' }} />
                          </td>
                        </tr>
                      );
                    })
                )}
              </tbody>
            </table>
            {inactivePoolCount > 0 && !filterText.trim() && (
              <div className="mt-3 flex justify-center">
                <button
                  type="button"
                  onClick={() => setShowInactivePools((v) => !v)}
                  className="text-[11.5px] font-medium hover:underline"
                  style={{ color: 'var(--accent)' }}
                >
                  {showInactivePools
                    ? `Hide ${inactivePoolCount} inactive pair${inactivePoolCount === 1 ? '' : 's'}`
                    : `Show ${inactivePoolCount} inactive pair${inactivePoolCount === 1 ? '' : 's'} (0 vol / 24h)`}
                </button>
              </div>
            )}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-[13px]">
              <thead>
                <tr style={{ borderBottom: '1px solid var(--line-strong)', color: 'var(--text-muted)' }}>
                  <th className="py-3 pl-2 pr-2 text-left text-[10.5px] font-semibold uppercase tracking-[0.1em]">Token</th>
                  <th className="py-3 px-2 text-right text-[10.5px] font-semibold uppercase tracking-[0.1em]">Price</th>
                  <th className="hidden py-3 px-2 text-right text-[10.5px] font-semibold uppercase tracking-[0.1em] @min-[640px]:table-cell">1h</th>
                  <th className="hidden py-3 px-2 text-right text-[10.5px] font-semibold uppercase tracking-[0.1em] @min-[520px]:table-cell">24h</th>
                  <th className="hidden py-3 px-2 text-right text-[10.5px] font-semibold uppercase tracking-[0.1em] @min-[760px]:table-cell">24h Vol</th>
                  <th className="hidden py-3 px-2 text-center text-[10.5px] font-semibold uppercase tracking-[0.1em] @min-[840px]:table-cell">Net Inflow</th>
                  <th className="py-3 px-2 text-right text-[10.5px] font-semibold uppercase tracking-[0.1em]">Liquidity</th>
                  <th className="py-3 pl-2 pr-2 text-right"><span className="sr-only">Actions</span></th>
                </tr>
              </thead>
              <tbody>
                {(loading && activeRows.length === 0) || searchingLive ? (
                  Array.from({ length: 6 }).map((_, i) => (
                    <tr key={i} style={{ borderBottom: '1px solid var(--line)' }}>
                      <td colSpan={8} className="px-2 py-3.5">
                        <div className="h-5 w-full animate-pulse" style={{ background: 'var(--surface-inset)' }} />
                      </td>
                    </tr>
                  ))
                ) : activeRows.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="py-12 text-center text-[13px]" style={{ color: 'var(--text-muted)' }}>
                      No Sui pools found for “{filterText || tableTab}”. Try pasting a contract address above.
                    </td>
                  </tr>
                ) : (
                  activeRows.map((row) => {
                    const liqPct =
                      row.liquidityUsd > 0
                        ? Math.max(6, Math.round(Math.sqrt(row.liquidityUsd / maxLiquidity) * 100))
                        : 0;
                    // Strict match by poolAddress or verified normalized coinType — zero copycat symbol collision!
                    const matchedInflow =
                      (row.poolAddress ? inflowByPool.get(row.poolAddress.toLowerCase()) : undefined) ??
                      realInflowByCoin.get(normType(row.coinType));
                    const netInflowUsd = matchedInflow ? matchedInflow.netInflowUsd : null;
                    const usdFlowTotal = matchedInflow ? matchedInflow.buyVolumeUsd + matchedInflow.sellVolumeUsd : 0;
                    const usdBuyPct = usdFlowTotal > 0 ? Math.round((matchedInflow!.buyVolumeUsd / usdFlowTotal) * 100) : 50;
                    const dexLink = buildOfficialDexSwapUrl(row.dexId ?? 'cetus', SUI_COIN_TYPE, row.coinType);
                    return (
                      <tr
                        key={row.key}
                        onClick={() => inspectTarget(row.coinType, 'mainnet')}
                        onMouseEnter={() => acousticDirector.playHoverTick()}
                        className="row-accent cursor-pointer"
                        style={{ borderBottom: '1px solid var(--line)' }}
                      >
                        <td className="py-3 pl-2 pr-2">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              inspectTarget(row.coinType, 'mainnet');
                            }}
                            className="flex items-center gap-3 text-left focus-visible:underline"
                          >
                            <TokenAvatar symbol={row.symbol} coinType={row.coinType} iconUrl={row.iconUrl} size={28} />
                            <div className="min-w-0">
                              <div className="flex items-center gap-2">
                                <span className="font-semibold" style={{ color: 'var(--text-primary)' }}>
                                  {row.symbol}
                                </span>
                                {row.ageLabel && (
                                  <span className="text-[10.5px] tabular-nums" style={{ color: 'var(--text-muted)' }}>
                                    {row.ageLabel}
                                  </span>
                                )}
                                {row.dexId && (
                                  <span className="hidden text-[10.5px] capitalize @min-[680px]:inline" style={{ color: 'var(--text-muted)' }}>
                                    · {row.dexId.replace(/-sui$/i, '')}
                                  </span>
                                )}
                              </div>
                              <div className="hidden max-w-[180px] truncate text-[11px] @min-[520px]:block" style={{ color: 'var(--text-muted)' }}>
                                {row.name !== row.symbol ? row.name : `${row.coinType.slice(0, 8)}…${row.coinType.slice(-4)}`}
                              </div>
                            </div>
                          </button>
                        </td>
                        <td className="py-3 px-2 text-right">
                          <TickFlashValue
                            value={row.priceUsd}
                            formatted={row.priceUsd > 0 ? formatTokenPriceUsd(row.priceUsd) : '—'}
                            className="text-[13px] font-medium !font-sans tabular-nums"
                          />
                        </td>
                        <td className="hidden py-3 px-2 text-right text-[12.5px] tabular-nums @min-[640px]:table-cell">
                          <span style={{ color: row.change1h >= 0 ? 'var(--ok)' : 'var(--danger)' }}>
                            {formatPctSmart(row.change1h)}
                          </span>
                        </td>
                        <td className="hidden py-3 px-2 text-right text-[12.5px] font-medium tabular-nums @min-[520px]:table-cell">
                          <span style={{ color: row.change24h >= 0 ? 'var(--ok)' : 'var(--danger)' }}>
                            {formatPctSmart(row.change24h)}
                          </span>
                        </td>
                        <td className="hidden py-3 px-2 text-right text-[12.5px] tabular-nums @min-[760px]:table-cell" style={{ color: 'var(--text-secondary)' }}>
                          {row.volume24hUsd > 0 ? formatUsdCompact(row.volume24hUsd) : '—'}
                        </td>
                        <td className="hidden py-3 px-2 @min-[840px]:table-cell">
                          {matchedInflow && matchedInflow.totalTradesSampled > 0 && netInflowUsd !== null ? (
                            <div
                              className="mx-auto w-[96px] space-y-1"
                              title={`Buys ${formatUsdCompact(matchedInflow.buyVolumeUsd)} · Sells ${formatUsdCompact(matchedInflow.sellVolumeUsd)} (${matchedInflow.totalTradesSampled} trades · ${matchedInflow.venueSource === 'deepbook_v3' ? 'DeepBook v3' : matchedInflow.venueSource === 'gecko_fallback_pool' ? 'Top indexed pool' : 'GeckoTerminal'})`}
                            >
                              <div className="text-center text-[11px] font-semibold tabular-nums" style={{ color: netInflowUsd >= 0 ? 'var(--hearth-amber)' : 'var(--danger)' }}>
                                {formatSignedUsd(netInflowUsd)}
                              </div>
                              <div className="bar-grow flex h-1 w-full overflow-hidden" style={{ background: 'var(--surface-inset)' }}>
                                <div style={{ width: `${usdBuyPct}%`, background: 'var(--hearth-amber)' }} />
                                <div style={{ width: `${100 - usdBuyPct}%`, background: 'var(--danger)' }} />
                              </div>
                            </div>
                          ) : matchedInflow?.status === 'QUIET_ZERO_TRADES' ? (
                            <span
                              className="block text-center text-[10.5px]"
                              style={{ color: 'var(--text-muted)' }}
                              title="0 executed trades in the recent sampling window"
                            >
                              Quiet
                            </span>
                          ) : matchedInflow?.status === 'UNINDEXED' ? (
                            <span
                              className="block text-center text-[10.5px]"
                              style={{ color: 'var(--text-muted)' }}
                              title="Trade tape not indexed on GeckoTerminal or active DeepBook pairs"
                            >
                              Unindexed
                            </span>
                          ) : inflowHydratingPools && row.poolAddress ? (
                            <span className="block text-center text-[10.5px]" style={{ color: 'var(--text-muted)' }}>Loading…</span>
                          ) : (
                            <span className="block text-center text-[11px]" style={{ color: 'var(--text-muted)' }}>—</span>
                          )}
                        </td>
                        <td className="py-3 px-2 text-right">
                          {row.liquidityUsd > 0 ? (
                            <div className="ml-auto flex max-w-[96px] flex-col items-end gap-1">
                              <span className="text-[12.5px] font-medium tabular-nums" style={{ color: 'var(--text-primary)' }}>
                                {formatUsdCompact(row.liquidityUsd)}
                              </span>
                              <div className="h-1 w-full overflow-hidden" style={{ background: 'var(--surface-inset)' }}>
                                <div className="bar-grow h-full" style={{ width: `${liqPct}%`, background: 'var(--accent)' }} />
                              </div>
                            </div>
                          ) : (
                            <span className="text-[11px]" style={{ color: 'var(--text-muted)' }}>—</span>
                          )}
                        </td>
                        <td className="py-3 pl-2 pr-2 text-right whitespace-nowrap" onClick={(e) => e.stopPropagation()}>
                          <div className="row-hover-actions inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                inspectTarget(row.coinType, 'mainnet');
                              }}
                              className="btn-secondary h-7 px-2.5 text-[11px] font-medium"
                            >
                              Check
                            </button>
                            <a
                              href={dexLink.url}
                              target="_blank"
                              rel="noopener noreferrer"
                              onClick={(e) => e.stopPropagation()}
                              title={`Open ${row.symbol} on ${dexLink.label}`}
                              className="btn-secondary inline-flex h-7 items-center gap-1 px-2.5 text-[11px] font-medium"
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
            {tableTab === 'new' && hiddenNewPools.length > 0 && (
              <div className="mt-3 border-t pt-3 text-[11.5px]" style={{ borderColor: 'var(--line)', color: 'var(--text-muted)' }}>
                <button
                  type="button"
                  onClick={() => setShowHiddenNew((v) => !v)}
                  className="font-medium hover:underline"
                  style={{ color: 'var(--text-secondary)' }}
                >
                  {showHiddenNew ? 'Hide' : 'Inspect'} {hiddenNewPools.length} filtered dust/spoofed pool{hiddenNewPools.length === 1 ? '' : 's'}
                </button>
                {showHiddenNew && (
                  <div className="mt-2 grid grid-cols-1 gap-1.5 sm:grid-cols-2 lg:grid-cols-3">
                    {hiddenNewPools.slice(0, 12).map((h, idx) => (
                      <div key={`${h.symbol}-${idx}`} className="flex items-center justify-between gap-2 rounded px-2.5 py-1.5 text-[11px]" style={{ background: 'var(--surface-inset)', border: '1px solid var(--line)' }}>
                        <span className="font-medium" style={{ color: 'var(--text-secondary)' }}>{h.symbol}</span>
                        <span className="truncate text-[10.5px]" style={{ color: 'var(--text-muted)' }}>
                          {h.reason} · {formatUsdCompact(h.liquidityUsd)} liq
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        )}
        </div>
        </ScrollReveal>
      </section>

      {/* ================================================================
       * PARALLAX GLACIER CROSSING (Sunlit -> Deep Twilight Dusk)
       * ================================================================ */}
      {!isSplitPane && <ParallaxGlacierDivider />}

      {/* ================================================================
       * ELEVATION -240m — TWILIGHT FJORD HEARTH (Always Crisp Midnight!)
       * ================================================================ */}
      <section
        id="elevation-fjord"
        className="fjord-band relative w-full overflow-hidden px-4 pb-14 pt-14 sm:px-8 lg:px-12"
      >
        <div className="aurora-ribbon absolute -top-24 right-[8%] h-72 w-[60%]" aria-hidden="true" />
        <div className="relative z-10 mx-auto max-w-[1380px] space-y-14">
          {/* Row A: Warm Amber Rent Refund Hearth + Twilight Plates */}
          <div className="grid grid-cols-1 items-start gap-12 lg:grid-cols-[0.95fr_1.05fr]">
            <div className="space-y-5">
              <div className="flex items-center gap-3">
                <span className="eyebrow-label" style={{ color: 'var(--hearth-amber)' }}>
                  0% Fee Tool
                </span>
              </div>
              <h2 className="font-editorial text-[clamp(2rem,3.6vw,3rem)] leading-[1.04] text-[#f4f7fb]">
                Free SUI rent refund
              </h2>
              <p className="max-w-md text-[13.5px] leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                Paste any Sui address to find empty coin accounts and duplicate splits you can close on-chain to reclaim locked SUI deposits at 0% fee.
              </p>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  openRefund(walletAddress && !refundAddr.trim() ? walletAddress : undefined);
                }}
                className="flex flex-col gap-3 sm:flex-row"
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
                  className="tabular-mono h-10 min-w-0 flex-1 border-b bg-transparent px-1 text-[13px] text-[#f4f7fb] outline-none placeholder:text-[#6f86a1] focus:border-[#e59a3c]"
                  style={{ borderColor: 'var(--fjord-line-strong)' }}
                />
                <button type="submit" className="btn-hearth h-10 shrink-0 px-5 text-[12.5px]">
                  Scan
                </button>
              </form>
              {refundErr && <p className="text-[11.5px]" style={{ color: 'var(--danger)' }}>{refundErr}</p>}
            </div>

            {/* Right: Clean Hairline Quick Tools (zero AI-slop 3D thumbnails) */}
            <div className="space-y-4">
              <div className="flex items-baseline justify-between border-b pb-2.5" style={{ borderColor: 'var(--fjord-line)' }}>
                <h2 className="font-editorial text-[24px] text-[#f4f7fb]">More tools</h2>
                <span className="eyebrow-label">Read-only · Free</span>
              </div>
              <div className="divide-y" style={{ borderColor: 'var(--fjord-line)' }}>
                <button
                  type="button"
                  onClick={() => {
                    pushAppRoute({ district: 'shield', shieldTab: 'firewall' });
                    setShieldTab('firewall');
                    setDistrict('shield');
                  }}
                  className="row-accent flex w-full items-center justify-between gap-4 px-1 py-3.5 text-left"
                >
                  <div>
                    <p className="text-[13.5px] font-medium text-[#f4f7fb]">Pre-Sign Transaction &amp; Link Check</p>
                    <p className="mt-0.5 text-[11.5px]" style={{ color: 'var(--fjord-muted)' }}>
                      Dry-run unsigned Sui transactions on live validators and check phishing links before approving.
                    </p>
                  </div>
                  <ArrowRight className="h-4 w-4 shrink-0 text-[#7cc4df]" />
                </button>
                <button
                  type="button"
                  onClick={() => navigateDistrict('squad')}
                  className="row-accent flex w-full items-center justify-between gap-4 px-1 py-3.5 text-left"
                >
                  <div>
                    <p className="text-[13.5px] font-medium text-[#f4f7fb]">AI Token &amp; Contract Review</p>
                    <p className="mt-0.5 text-[11.5px]" style={{ color: 'var(--fjord-muted)' }}>
                      Live multi-angle safety review of any Sui token contract, liquidity, and exit risk.
                    </p>
                  </div>
                  <ArrowRight className="h-4 w-4 shrink-0 text-[#e59a3c]" />
                </button>
                <button
                  type="button"
                  onClick={() => navigateDistrict('deepbook')}
                  className="row-accent flex w-full items-center justify-between gap-4 px-1 py-3.5 text-left"
                >
                  <div>
                    <p className="text-[13.5px] font-medium text-[#f4f7fb]">Orderbook, AMM Depth &amp; Lending Risk</p>
                    <p className="mt-0.5 text-[11.5px]" style={{ color: 'var(--fjord-muted)' }}>
                      Compare 8 Sui DEX quotes, inspect active DeepBook CLOB books, AMM slippage curves &amp; Suilend/NAVI/Scallop risk.
                    </p>
                  </div>
                  <ArrowRight className="h-4 w-4 shrink-0 text-[#5ec29f]" />
                </button>
              </div>
            </div>
          </div>

          {/* Row B: Verified Official Contracts Hairline Directory */}
          <div className="space-y-4">
            <div className="flex items-baseline justify-between border-b pb-2.5" style={{ borderColor: 'var(--fjord-line)' }}>
              <h2 className="font-editorial text-[26px] text-[#f4f7fb]">Official contracts</h2>
              <span className="eyebrow-label" style={{ color: 'var(--ok)' }}>Verified</span>
            </div>
            <div className="grid grid-cols-1 gap-x-10 divide-y sm:grid-cols-2 lg:grid-cols-3" style={{ borderColor: 'var(--fjord-line)' }}>
              {officialList.map((proto) => {
                const pkg = proto.packageIds[0]!;
                return (
                  <div key={proto.id} className="flex items-center justify-between gap-3 py-3.5">
                    <div className="flex min-w-0 items-center gap-3">
                      <TokenAvatar symbol={PROTOCOL_ICONS[proto.id] ?? 'SUI'} size={26} />
                      <div className="min-w-0">
                        <button
                          type="button"
                          onClick={() => inspectTarget(pkg, 'mainnet')}
                          className="block truncate text-left text-[13px] font-semibold text-[#f4f7fb] hover:underline"
                        >
                          {proto.name}
                        </button>
                        <p className="truncate text-[11px]" style={{ color: 'var(--fjord-muted)' }}>
                          {PROTOCOL_SUMMARIES[proto.id] ?? `${pkg.slice(0, 8)}…${pkg.slice(-4)}`}
                        </p>
                      </div>
                    </div>
                    <div className="flex shrink-0 items-center gap-1">
                      <button
                        type="button"
                        onClick={() => inspectTarget(pkg, 'mainnet')}
                        className="btn-ghost h-7 px-2 text-[11px] font-medium text-[#c8d8e8]"
                      >
                        Verify
                      </button>
                      <a
                        href={proto.officialUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        aria-label={`Open official ${proto.name} website`}
                        className="btn-ghost inline-flex h-7 w-7 items-center justify-center text-[#c8d8e8]"
                      >
                        <ArrowUpRight className="h-3.5 w-3.5" />
                      </a>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Minimal Arctic Footer */}
          <footer
            className="flex flex-wrap items-center justify-between gap-4 border-t pt-5 text-[12px]"
            style={{ borderColor: 'var(--fjord-line)', color: 'var(--fjord-muted)' }}
          >
            <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
              <button type="button" onClick={() => navigateDistrict('walrus')} className="hover:text-white hover:underline">
                Storage ({artifacts.length})
              </button>
              <button type="button" onClick={() => navigateDistrict('wellspring')} className="hover:text-white hover:underline">
                Donations
              </button>
              <button type="button" onClick={() => navigateDistrict('sdk')} className="hover:text-white hover:underline">
                Developer Tools
              </button>
              <button type="button" onClick={() => navigateDistrict('ops')} className="hover:text-white hover:underline">
                Status
              </button>
            </div>
          </footer>
        </div>
      </section>
    </div>
  );
};

export const SanctuaryPanel = SanctuaryOverview;
