import React from 'react';
import {
  ArrowRightLeft,
  ExternalLink,
  RefreshCw,
  Search,
  X,
} from 'lucide-react';
import {
  SUPPORTED_SWAP_TOKENS,
  analyzeSwapExecutionRisk,
  buildOfficialDexSwapUrl,
  buildOhlcvCandlesFromTrades,
  compileAndSimulateSwapPtb,
  fetchDeepBookOhlcvLive,
  fetchDeepBookMarketSummariesLive,
  fetchDeepBookOrderUpdatesLive,
  fetchDeepBookRecentTradesLive,
  formatTokenPriceUsd,
  formatUsdCompact,
  getCoinMetadataLive,
  isPureStablePool,
  mapWithConcurrency,
  normalizeCoinTypeLookupKey,
  simulateOrderbookFill,
  type DeduplicatedDexTokenMatch,
  type DeepBookTradeFill,
  type DexScreenerTokenSummary,
  type DexTokenSpec,
  type MultiDexComparisonResult,
  type NativeOhlcvCandle,
  type OhlcvCandle,
} from '@lofi-citadel/sui-engine';
import { FrostPanel, SlidingTabs } from '../../design-system';
import { BackNavButton } from '../../components/ScrollMotion';
import { TickFlashValue } from '../../design-system/MotionPrimitives';
import { TokenAvatar } from '../../components/TokenAvatar';
import {
  OrderbookDepthCanvas,
  RouteComparisonBars,
  TradesAndCandlesCanvas,
  CANDLE_INTERVAL_SECONDS,
  type CandleInterval,
} from '../../components/charts';
import { LiquidationIntelPanel } from './LiquidationIntelPanel';
import { AmmCoinDepthPanel } from './AmmCoinDepthPanel';
import { YieldAndLpPanel } from './YieldAndLpPanel';
import {
  fetchDeepBookDirect,
  fetchDeepBookPoolsDirect,
  fetchDexScreenerBatchDirect,
  fetchDexScreenerTokenDirect,
  fetchGeckoScreenerDirect,
  fetchLiveSuiUsdPrice,
  fetchMultiDexDirect,
  fetchRecentDexScreenerSuiPairsDirect,
  isSpoofedLiquidityPool,
  searchUniqueSuiTokensDirect,
} from '../../lib/liveDataClient';
import { TruthBadge } from '../../components/GlobalOverlays';
import { useCitadelStore } from '../../stores/useCitadelStore';

const QUICK_DEEPBOOK_POOLS = [
  'SUI_USDC',
  'DEEP_SUI',
  'DEEP_USDC',
  'WAL_SUI',
  'WAL_USDC',
  'NS_USDC',
  'SEND_USDC',
  'IKA_USDC',
];

function formatCachedAge(tsMs: number): string {
  const diffSec = Math.max(0, Math.floor((Date.now() - tsMs) / 1000));
  if (diffSec < 60) return `${diffSec}s ago`;
  const mins = Math.floor(diffSec / 60);
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  return `${hrs}h ago`;
}

function isRateLimitMessage(msg?: string | null): boolean {
  if (!msg) return false;
  return /429|rate.?limit|too many requests/i.test(msg);
}

interface AmmCoinCandidate {
  readonly normKey: string;
  readonly token: DexTokenSpec;
  readonly iconUrl?: string;
  readonly poolAddressHint?: string;
  readonly volume24hUsd: number | null;
  readonly liquidityUsd: number | null;
  readonly hasClobPool: boolean;
  readonly venues?: readonly string[];
  readonly riskLevel?: 'low' | 'mid' | 'high';
  readonly source: 'curated' | 'native_directory' | 'gecko_top_volume' | 'gecko_trending' | 'dexscreener';
}

function compareNullableDesc(a: number | null, b: number | null): number {
  const aValid = typeof a === 'number' && Number.isFinite(a) && a >= 0;
  const bValid = typeof b === 'number' && Number.isFinite(b) && b >= 0;
  if (aValid && bValid) return b - a;
  if (aValid) return -1;
  if (bValid) return 1;
  return 0;
}

const TokenPickerModal: React.FC<{
  open: boolean;
  title: string;
  onSelect: (tok: DexTokenSpec) => void;
  onClose: () => void;
}> = ({ open, title, onSelect, onClose }) => {
  const [q, setQ] = React.useState('');
  const [results, setResults] = React.useState<DeduplicatedDexTokenMatch[]>([]);
  const [curatedLiveMap, setCuratedLiveMap] = React.useState<Map<string, DexScreenerTokenSummary>>(new Map());
  const [searching, setSearching] = React.useState(false);
  const [expandedKey, setExpandedKey] = React.useState<string | null>(null);

  React.useEffect(() => {
    if (!open) return;
    const ac = new AbortController();
    void fetchDexScreenerBatchDirect(
      SUPPORTED_SWAP_TOKENS.map((t) => t.coinType),
      { signal: ac.signal },
    )
      .then((m) => {
        if (!ac.signal.aborted) setCuratedLiveMap(m);
      })
      .catch(() => {});
    return () => ac.abort();
  }, [open]);

  React.useEffect(() => {
    if (!open) {
      setQ('');
      setResults([]);
      setExpandedKey(null);
      return;
    }
    const clean = q.trim();
    if (clean.length < 2) {
      setResults([]);
      return;
    }
    const ac = new AbortController();
    const timer = window.setTimeout(() => {
      setSearching(true);
      void searchUniqueSuiTokensDirect(clean, { signal: ac.signal })
        .then((list) => {
          if (!ac.signal.aborted) setResults(list);
        })
        .finally(() => {
          if (!ac.signal.aborted) setSearching(false);
        });
    }, 260);
    return () => {
      window.clearTimeout(timer);
      ac.abort();
    };
  }, [open, q]);

  if (!open) return null;

  const qLower = q.trim().toLowerCase();
  const curatedByNorm = new Map<string, (typeof SUPPORTED_SWAP_TOKENS)[number]>();
  const verifiedSymbols = new Set<string>();
  for (const t of SUPPORTED_SWAP_TOKENS) {
    curatedByNorm.set(normalizeCoinTypeLookupKey(t.coinType), t);
    verifiedSymbols.add(t.symbol.toUpperCase());
  }

  // Merge curated + live DexScreener into ONE strictly deduplicated list by normalized coinType!
  type UnifiedPickerRow = {
    key: string;
    coinType: string;
    symbol: string;
    name: string;
    decimals?: number;
    category?: string;
    iconUrl?: string;
    verified: boolean;
    copycatWarning: boolean;
    totalLiquidityUsd: number | null;
    poolCount: number;
    venues: DeduplicatedDexTokenMatch['venues'];
  };

  const unifiedMap = new Map<string, UnifiedPickerRow>();
  for (const t of SUPPORTED_SWAP_TOKENS) {
    const matches =
      !qLower ||
      t.symbol.toLowerCase().includes(qLower) ||
      t.coinType.toLowerCase().includes(qLower);
    if (!matches) continue;
    const norm = normalizeCoinTypeLookupKey(t.coinType);
    const hydrated = curatedLiveMap.get(norm);
    unifiedMap.set(norm, {
      key: norm,
      coinType: t.coinType,
      symbol: t.symbol,
      name: t.category === 'meme' ? `${t.symbol} (Sui Meme)` : t.symbol,
      decimals: t.decimals,
      category: t.category,
      iconUrl: hydrated?.iconUrl,
      verified: true,
      copycatWarning: false,
      totalLiquidityUsd: hydrated && hydrated.totalLiquidityUsd > 0 ? hydrated.totalLiquidityUsd : null,
      poolCount: hydrated?.pools.length ?? 0,
      venues: (hydrated?.pools ?? []).map((p) => ({
        dexId: p.dexId,
        pairAddress: p.pairAddress,
        quoteSymbol: p.quoteSymbol,
        liquidityUsd: p.liquidityUsd,
        volume24hUsd: p.volume24hUsd,
        priceUsd: p.priceUsd,
        url: p.url,
      })),
    });
  }

  for (const live of results) {
    const existing = unifiedMap.get(live.normalizedCoinType);
    if (existing) {
      existing.totalLiquidityUsd = live.totalLiquidityUsd > 0 ? live.totalLiquidityUsd : existing.totalLiquidityUsd;
      existing.poolCount = live.poolCount;
      existing.venues = live.venues;
      if (live.iconUrl) existing.iconUrl = live.iconUrl;
    } else {
      const symUpper = live.symbol.toUpperCase();
      unifiedMap.set(live.normalizedCoinType, {
        key: live.normalizedCoinType,
        coinType: live.coinType,
        symbol: live.symbol,
        name: live.name,
        iconUrl: live.iconUrl,
        verified: false,
        copycatWarning: verifiedSymbols.has(symUpper),
        totalLiquidityUsd: live.totalLiquidityUsd > 0 ? live.totalLiquidityUsd : null,
        poolCount: live.poolCount,
        venues: live.venues,
      });
    }
  }

  const unifiedRows = Array.from(unifiedMap.values()).sort((a, b) => {
    if (a.verified !== b.verified) return a.verified ? -1 : 1;
    return compareNullableDesc(a.totalLiquidityUsd, b.totalLiquidityUsd);
  });

  const handlePasteCustom = async () => {
    const raw = q.trim();
    if (/^0x[0-9a-fA-F]{1,64}::[A-Za-z_][A-Za-z0-9_]*::[A-Za-z_][A-Za-z0-9_]*$/.test(raw)) {
      const sym = (raw.split('::')[2] ?? 'COIN').toUpperCase().slice(0, 10);
      const meta = await getCoinMetadataLive(raw, 'mainnet').catch(() => null);
      const verified = meta !== null && (meta.resolvedFrom === 'graphql_live' || meta.resolvedFrom === 'seed');
      onSelect({
        symbol: verified ? (meta.symbol || sym) : sym,
        coinType: raw,
        decimals: meta?.decimals ?? 9,
        ...(verified ? {} : { decimalsUnverified: true }),
      });
      onClose();
    }
  };

  return (
    <div
      className="fixed inset-0 z-[130] flex items-center justify-center p-4"
      style={{ background: 'rgba(15, 23, 42, 0.5)', backdropFilter: 'blur(6px)' }}
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label={title}
    >
      <div
        className="animate-citadel-in w-full max-w-lg overflow-hidden rounded-2xl"
        style={{
          background: 'var(--surface)',
          border: '1px solid var(--line-strong)',
          boxShadow: 'var(--shadow-elevated)',
          color: 'var(--text-primary)',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-4 py-3" style={{ borderBottom: '1px solid var(--line)' }}>
          <div>
            <h3 className="text-sm font-semibold">{title}</h3>
            <p className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
              Deduplicated by exact contract address across all Sui DEX pools
            </p>
          </div>
          <button type="button" onClick={onClose} aria-label="Close token picker" className="btn-secondary rounded-lg p-1.5">
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="p-3">
          <div
            className="flex items-center gap-2 rounded-xl px-3 py-2.5 transition focus-within:border-[var(--accent)]"
            style={{ background: 'var(--surface-inset)', border: '1px solid var(--line-strong)' }}
          >
            <Search className="h-4 w-4 shrink-0" style={{ color: 'var(--accent)' }} />
            <input
              autoFocus
              value={q}
              onChange={(e) => setQ(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') void handlePasteCustom();
              }}
              placeholder="Search coin, memecoin, or 0x…"
              className="w-full bg-transparent text-[13px] outline-none"
              style={{ color: 'var(--text-primary)' }}
            />
            {searching && <RefreshCw className="h-3.5 w-3.5 shrink-0 animate-spin" style={{ color: 'var(--accent)' }} />}
          </div>
        </div>

        <div className="max-h-96 space-y-1 overflow-y-auto px-3 pb-3">
          {unifiedRows.length === 0 ? (
            <div className="py-8 text-center text-xs" style={{ color: 'var(--text-muted)' }}>
              {searching ? 'Searching Sui pools…' : 'No matching coins. Paste a full 0x…::mod::COIN address and press Enter.'}
            </div>
          ) : (
            unifiedRows.map((row) => {
              const isExpanded = expandedKey === row.key;
              const venueLabel = row.venues.length > 0
                ? Array.from(new Set(row.venues.map((v) => v.dexId))).slice(0, 3).join(', ')
                : '';
              return (
                <div
                  key={row.key}
                  className="rounded-xl transition"
                  style={{
                    background: isExpanded ? 'var(--surface-inset)' : 'transparent',
                    border: `1px solid ${isExpanded ? 'var(--line-strong)' : 'transparent'}`,
                  }}
                >
                  <div className="interactive-row flex items-center justify-between gap-2 rounded-xl px-2.5 py-2">
                    <button
                      type="button"
                      onClick={() => {
                        void (async () => {
                          const seeded = curatedByNorm.get(row.key);
                          const meta = seeded
                            ? null
                            : await getCoinMetadataLive(row.coinType, 'mainnet').catch(() => null);
                          const verified =
                            seeded !== undefined ||
                            row.decimals !== undefined ||
                            (meta !== null && (meta.resolvedFrom === 'graphql_live' || meta.resolvedFrom === 'seed'));
                          onSelect({
                            symbol: meta && meta.resolvedFrom !== 'fallback' ? (meta.symbol || row.symbol) : row.symbol,
                            coinType: row.coinType,
                            decimals: seeded?.decimals ?? row.decimals ?? meta?.decimals ?? 9,
                            ...(verified ? {} : { decimalsUnverified: true }),
                          });
                          onClose();
                        })();
                      }}
                      className="flex min-w-0 flex-1 items-center gap-2.5 text-left"
                    >
                      <TokenAvatar symbol={row.symbol} coinType={row.coinType} iconUrl={row.iconUrl} size={32} />
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="text-[13px] font-semibold" style={{ color: 'var(--text-primary)' }}>
                            {row.symbol}
                          </span>
                          {row.verified ? (
                            <span
                              className="rounded-full px-1.5 py-0.5 text-[9px] font-semibold"
                              style={{ background: 'var(--ok-bg)', color: 'var(--ok)' }}
                            >
                              Verified
                            </span>
                          ) : (
                            <span
                              className="rounded-full px-1.5 py-0.5 text-[9px] font-semibold"
                              style={{
                                background: row.copycatWarning ? 'var(--danger-bg)' : 'var(--warn-bg)',
                                color: row.copycatWarning ? 'var(--danger)' : 'var(--warn)',
                              }}
                            >
                              {row.copycatWarning ? 'Copycat Ticker Risk' : 'Unverified CA'}
                            </span>
                          )}
                          {row.category === 'meme' && (
                            <span
                              className="rounded-full px-1.5 py-0.5 text-[9px] font-semibold uppercase"
                              style={{ background: 'var(--accent-soft)', color: 'var(--accent)' }}
                            >
                              meme
                            </span>
                          )}
                        </div>
                        <p className="tabular-mono truncate text-[10.5px]" style={{ color: 'var(--text-muted)' }}>
                          {row.name} · {row.coinType.slice(0, 8)}…{row.coinType.slice(-6)}
                        </p>
                      </div>
                    </button>

                    <div className="flex shrink-0 flex-col items-end gap-0.5 text-right">
                      {row.poolCount > 0 ? (
                        <>
                          <span className="tabular-mono text-[12px] font-semibold" style={{ color: row.totalLiquidityUsd !== null ? 'var(--ok)' : 'var(--text-muted)' }}>
                            {row.totalLiquidityUsd !== null ? formatUsdCompact(row.totalLiquidityUsd) : '—'}
                          </span>
                          <button
                            type="button"
                            onClick={() => setExpandedKey(isExpanded ? null : row.key)}
                            className="text-[10px] font-medium hover:underline"
                            style={{ color: 'var(--accent)' }}
                          >
                            {row.poolCount} pool{row.poolCount === 1 ? '' : 's'} {isExpanded ? '▴' : '▾'}
                          </button>
                        </>
                      ) : (
                        <span className="text-[10px]" style={{ color: 'var(--text-muted)' }}>
                          Curated
                        </span>
                      )}
                    </div>
                  </div>

                  {isExpanded && row.venues.length > 0 && (
                    <div className="space-y-1 border-t px-3 py-2 text-[11px]" style={{ borderColor: 'var(--line)' }}>
                      <p className="text-[10px] font-medium" style={{ color: 'var(--text-muted)' }}>
                        Aggregated venues ({venueLabel}):
                      </p>
                      {row.venues.slice(0, 5).map((v) => (
                        <div key={`${v.dexId}-${v.pairAddress}`} className="flex items-center justify-between gap-2">
                          <span className="tabular-mono font-medium" style={{ color: 'var(--text-secondary)' }}>
                            {v.dexId} · {row.symbol}/{v.quoteSymbol}
                          </span>
                          <span className="tabular-mono" style={{ color: 'var(--ok)' }}>
                            {formatUsdCompact(v.liquidityUsd)}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
};

export const DeepBookPanel: React.FC = () => {
  const poolKey = useCitadelStore((s) => s.selectedPoolKey);
  const setPoolKey = useCitadelStore((s) => s.setPoolKey);
  const setDistrict = useCitadelStore((s) => s.setDistrict);
  const pendingSwapCoinType = useCitadelStore((s) => s.pendingSwapCoinType);
  const setPendingSwapCoinType = useCitadelStore((s) => s.setPendingSwapCoinType);
  const pendingDeepBookPool = useCitadelStore((s) => s.pendingDeepBookPool);
  const setPendingDeepBookPool = useCitadelStore((s) => s.setPendingDeepBookPool);
  const book = useCitadelStore((s) => s.bookSnapshot);
  const deepbookOrigin = useCitadelStore((s) => s.dataOriginMap.deepbook ?? 'LOCAL_SANDBOX');
  const setBookSnapshotDirect = useCitadelStore((s) => s.setBookSnapshotDirect);
  const openTxProposal = useCitadelStore((s) => s.openTxProposal);
  const pushToast = useCitadelStore((s) => s.pushToast);

  const [tab, setTab] = React.useState<'router' | 'canyon' | 'liquidation' | 'yield'>('router');
  const [fromToken, setFromToken] = React.useState<DexTokenSpec>(SUPPORTED_SWAP_TOKENS[0]!);
  const [toToken, setToToken] = React.useState<DexTokenSpec>(SUPPORTED_SWAP_TOKENS[3]!); // LOFI
  const [pickerSlot, setPickerSlot] = React.useState<'from' | 'to' | 'depth' | null>(null);
  const [depthCoin, setDepthCoin] = React.useState<{ token: DexTokenSpec; iconUrl?: string; poolAddressHint?: string } | null>(null);
  const [depthFilter, setDepthFilter] = React.useState<'all' | 'clob' | 'amm'>('all');
  const [ammCoins, setAmmCoins] = React.useState<AmmCoinCandidate[]>([]);
  const [ammVenueFilter, setAmmVenueFilter] = React.useState<string>('all');
  const [ammVisibleCount, setAmmVisibleCount] = React.useState<number>(25);
  const [ammFeedState, setAmmFeedState] = React.useState<'idle' | 'loading' | 'ok' | 'partial' | 'rate_limited'>('idle');
  const ammLoadedRef = React.useRef(false);
  const ammAbortRef = React.useRef<AbortController | null>(null);
  const [amountDraft, setAmountDraft] = React.useState<string>('10');
  const [routingBusy, setRoutingBusy] = React.useState(false);
  const [routeErrorMsg, setRouteErrorMsg] = React.useState<string | null>(null);
  const [routeRateLimited, setRouteRateLimited] = React.useState(false);
  const [liveRoute, setLiveRoute] = React.useState<MultiDexComparisonResult | null>(null);
  const [marketInfo, setMarketInfo] = React.useState<DexScreenerTokenSummary | null>(null);
  const [expandedVenue, setExpandedVenue] = React.useState<string | null>(null);
  const [liveSuiUsd, setLiveSuiUsd] = React.useState<number>(0);

  // Live Swap Size Impact Ladder (0.5x / 1x / 5x / 10x)
  const [ladderBusy, setLadderBusy] = React.useState(false);
  const [impactLadder, setImpactLadder] = React.useState<Array<{
    label: string;
    amountIn: number;
    amountOut: number;
    impactPct: number;
    venue: string;
  }> | null>(null);

  // Live DeepBook v3 pools (all protocol pools!), candles, maker flow & Fill Simulator
  const [allPools, setAllPools] = React.useState<string[]>(QUICK_DEEPBOOK_POOLS);
  const [poolListLoaded, setPoolListLoaded] = React.useState(false);
  const [poolVolumeByKey, setPoolVolumeByKey] = React.useState<Record<string, number | null>>({});
  const [activePoolSet, setActivePoolSet] = React.useState<Set<string>>(new Set());
  const [poolSummaryState, setPoolSummaryState] = React.useState<'loading' | 'ok' | 'unavailable'>('loading');
  const [lastRefreshedMs, setLastRefreshedMs] = React.useState<number>(0);
  const [secondsAgo, setSecondsAgo] = React.useState<number>(0);
  const [poolSearch, setPoolSearch] = React.useState('');
  const [bookBusy, setBookBusy] = React.useState(false);
  const [bookStatus, setBookStatus] = React.useState<'idle' | 'ok' | 'stale' | 'rate_limited' | 'error'>('idle');
  const [bookErrorMsg, setBookErrorMsg] = React.useState<string | null>(null);
  const [bookCachedAtMs, setBookCachedAtMs] = React.useState<number>(0);
  const [simSide, setSimSide] = React.useState<'buy' | 'sell'>('buy');
  const [simSizeDraft, setSimSizeDraft] = React.useState<string>('1000');
  const [ohlcvCandles, setOhlcvCandles] = React.useState<Array<OhlcvCandle | NativeOhlcvCandle>>([]);
  const [candleInterval, setCandleInterval] = React.useState<CandleInterval>('15m');
  const [candleSourceLabel, setCandleSourceLabel] = React.useState<string>('DeepBook v3 Candles');
  const [recentTrades, setRecentTrades] = React.useState<DeepBookTradeFill[]>([]);
  const [tradesPoolKey, setTradesPoolKey] = React.useState<string>('');
  const [showInactivePools, setShowInactivePools] = React.useState<boolean>(false);
  const [orderFlowStats, setOrderFlowStats] = React.useState<{
    canceledSharePct: number;
    cancelToPlaceRatio: number;
    sampleSize: number;
    note: string;
  } | null>(null);
  const lastAutoSizedPoolRef = React.useRef<string>('');
  const bookCacheByPoolRef = React.useRef<Map<string, { at: number; book: typeof book }>>(new Map());

  const fillSim = React.useMemo(
    () => simulateOrderbookFill(book, simSide, Number(simSizeDraft) || 0),
    [book, simSide, simSizeDraft],
  );

  const amountDraftRef = React.useRef(amountDraft);
  amountDraftRef.current = amountDraft;
  const runCounterRef = React.useRef(0);
  const abortRef = React.useRef<AbortController | null>(null);

  const runLiveMultiDex = React.useCallback(async (from: DexTokenSpec, to: DexTokenSpec, amountStr: string) => {
    const parsed = Number(amountStr);
    if (!Number.isFinite(parsed) || parsed <= 0) {
      pushToast({ tone: 'warning', title: 'Invalid Amount', message: 'Enter a positive swap amount.' });
      return;
    }
    if (from.coinType === to.coinType) {
      pushToast({ tone: 'warning', title: 'Same Token Selected', message: 'Choose two different coins.' });
      return;
    }
    abortRef.current?.abort();
    const ac = new AbortController();
    abortRef.current = ac;
    const runId = ++runCounterRef.current;

    setRoutingBusy(true);
    setRouteErrorMsg(null);
    setRouteRateLimited(false);
    setLiveRoute(null);
    setMarketInfo(null);
    setImpactLadder(null);
    try {
      void fetchLiveSuiUsdPrice().then((suiUsd) => {
        if (runCounterRef.current === runId && suiUsd.live) setLiveSuiUsd(suiUsd.price);
      });
      const focusCoin = to.symbol !== 'SUI' && to.symbol !== 'USDC' ? to.coinType : from.coinType;
      void fetchDexScreenerTokenDirect(focusCoin, { signal: ac.signal }).then((info) => {
        if (runCounterRef.current === runId && info?.found) setMarketInfo(info);
      });

      const res = await fetchMultiDexDirect({
        from,
        to,
        amountIn: parsed,
        signal: ac.signal,
        onQuote: (_q, partial) => {
          if (runCounterRef.current !== runId) return;
          setLiveRoute(partial);
        },
      });
      if (runCounterRef.current !== runId) return;
      setLiveRoute(res);
      const anyRateLimited = res.quotes.some((q) => !q.ok && isRateLimitMessage(q.error));
      setRouteRateLimited(anyRateLimited);
      if (res.live) {
        setLastRefreshedMs(Date.now());
        const best = res.quotes.find((q) => q.isBest);
        setExpandedVenue(best?.venueId ?? null);
      } else if (anyRateLimited) {
        setRouteErrorMsg('DEX quote APIs are throttled — click Refresh to reload quotes.');
      } else {
        setRouteErrorMsg('No live DEX routers responded right now.');
      }
    } catch (err) {
      if (runCounterRef.current === runId && !ac.signal.aborted) {
        const msg = err instanceof Error ? err.message : 'Unable to fetch quotes right now.';
        setRouteRateLimited(isRateLimitMessage(msg));
        setRouteErrorMsg(isRateLimitMessage(msg) ? 'DEX quote APIs are throttled — click Refresh to reload quotes.' : msg);
      }
    } finally {
      if (runCounterRef.current === runId) setRoutingBusy(false);
    }
  }, [pushToast]);

  const handleFlipPair = () => {
    const nextFrom = toToken;
    const nextTo = fromToken;
    setFromToken(nextFrom);
    setToToken(nextTo);
    void runLiveMultiDex(nextFrom, nextTo, amountDraft);
  };

  const ladderAbortRef = React.useRef<AbortController | null>(null);
  const runImpactLadder = async () => {
    const baseAmt = Number(amountDraft);
    if (!Number.isFinite(baseAmt) || baseAmt <= 0 || fromToken.coinType === toToken.coinType) return;
    ladderAbortRef.current?.abort();
    const ac = new AbortController();
    ladderAbortRef.current = ac;
    setLadderBusy(true);
    try {
      const steps = [
        { label: '0.5×', amt: Number((baseAmt * 0.5).toPrecision(6)) },
        { label: '1×', amt: baseAmt },
        { label: '5×', amt: Number((baseAmt * 5).toPrecision(6)) },
        { label: '10×', amt: Number((baseAmt * 10).toPrecision(6)) },
      ].filter((s) => Number.isFinite(s.amt) && s.amt > 0);
      // Use aggregator routes only + max concurrency 2 (`36 -> 12` calls) with abort support
      const quotes = await mapWithConcurrency(
        steps,
        2,
        (s) =>
          fetchMultiDexDirect({
            from: fromToken,
            to: toToken,
            amountIn: s.amt,
            aggregatorsOnly: true,
            signal: ac.signal,
          }),
        { signal: ac.signal },
      );
      if (ac.signal.aborted) return;
      const valid = quotes
        .map((q, i) => ({ q, s: steps[i]! }))
        .filter((x) => x.q.live && x.q.bestAmountOut > 0);
      if (valid.length === 0) {
        pushToast({ tone: 'warning', title: 'Impact Ladder Unavailable', message: 'Live DEX routers did not respond.' });
        return;
      }
      const baseRate = valid[0]!.q.bestAmountOut / valid[0]!.s.amt;
      setImpactLadder(
        valid.map(({ q, s }) => {
          const eff = q.bestAmountOut / s.amt;
          const impact = baseRate > 0 ? Math.max(0, ((baseRate - eff) / baseRate) * 100) : 0;
          return {
            label: s.label,
            amountIn: s.amt,
            amountOut: q.bestAmountOut,
            impactPct: Number(impact.toFixed(3)),
            venue: q.bestVenue.replace(' (Cetus v3)', ''),
          };
        }),
      );
    } finally {
      setLadderBusy(false);
    }
  };

  const bookSeqRef = React.useRef(0);
  const handleRefreshLiveBook = React.useCallback(async (overridePool?: string, overrideInterval?: CandleInterval) => {
    const targetPool = overridePool ?? poolKey;
    const targetInterval = overrideInterval ?? candleInterval;
    const seq = ++bookSeqRef.current;
    setBookBusy(true);
    setBookErrorMsg(null);
    if (tradesPoolKey && tradesPoolKey !== targetPool) {
      setRecentTrades([]);
      setOhlcvCandles([]);
      setOrderFlowStats(null);
    }
    try {
      const [res, ohlcvRes, tradesRes, updatesRes] = await Promise.all([
        fetchDeepBookDirect(targetPool, 'mainnet'),
        fetchDeepBookOhlcvLive(targetPool, { network: 'mainnet', interval: targetInterval, limit: 72 }).catch(() => null),
        fetchDeepBookRecentTradesLive(targetPool, 'mainnet', 200).catch(() => []),
        fetchDeepBookOrderUpdatesLive(targetPool, 'mainnet', 60).catch(() => null),
      ]);
      if (bookSeqRef.current !== seq) return;
      if (res.live && res.book) {
        const now = Date.now();
        bookCacheByPoolRef.current.set(targetPool, { at: now, book: res.book });
        setBookSnapshotDirect(res.book, res.dataOrigin);
        setLastRefreshedMs(now);
        setBookCachedAtMs(now);
        setBookStatus('ok');
        setBookErrorMsg(null);
        // Auto-size simulator to ~$1,000 notional whenever switching pools so XBTC_USDC never starts at 5000 XBTC ($247M)!
        if (lastAutoSizedPoolRef.current !== targetPool && res.book.midPrice > 0) {
          lastAutoSizedPoolRef.current = targetPool;
          const isUsdQuote = ['USDC', 'USDT', 'BUCK', 'USDSUI'].includes(res.book.quoteSymbol.toUpperCase());
          const targetNotional = isUsdQuote ? 1000 : 500;
          const rawUnits = targetNotional / res.book.midPrice;
          const formatted =
            rawUnits >= 100
              ? String(Math.round(rawUnits))
              : rawUnits >= 1
                ? rawUnits.toFixed(2)
                : Number(rawUnits.toPrecision(2)).toString();
          setSimSizeDraft(formatted);
        }
      } else {
        const rl = isRateLimitMessage(res.error);
        const cached = bookCacheByPoolRef.current.get(targetPool);
        if (cached) {
          setBookSnapshotDirect(cached.book, 'LIVE_MAINNET');
          setBookCachedAtMs(cached.at);
          setBookStatus(rl ? 'rate_limited' : 'stale');
          setBookErrorMsg(
            rl
              ? `Upstream feed throttled — showing cached snapshot from ${formatCachedAge(cached.at)}. Click Refresh to update.`
              : `Stale (cached ${formatCachedAge(cached.at)}) — DeepBook indexer unreachable`,
          );
        } else {
          setBookStatus(rl ? 'rate_limited' : 'error');
          setBookErrorMsg(
            rl
              ? 'Upstream feed throttled — no cached orderbook for this pool yet. Click Refresh to try again.'
              : res.error ?? 'DeepBook v3 indexer unavailable right now.',
          );
        }
      }
      if (ohlcvRes && ohlcvRes.candles.length > 0) {
        setOhlcvCandles(ohlcvRes.candles);
        setCandleSourceLabel(`DeepBook v3 Candles (${targetInterval})`);
      } else if (tradesRes.length > 0) {
        // buildOhlcvCandlesFromTrades expects SECONDS, not milliseconds!
        setOhlcvCandles(buildOhlcvCandlesFromTrades(tradesRes, CANDLE_INTERVAL_SECONDS[targetInterval]));
        setCandleSourceLabel(`Built from last ${tradesRes.length} live trades (${targetInterval})`);
      } else {
        setOhlcvCandles([]);
        setCandleSourceLabel('No live DeepBook candles returned');
      }
      setRecentTrades(tradesRes);
      setTradesPoolKey(targetPool);
      if (updatesRes && updatesRes.metrics.totalUpdates > 0) {
        const canceledSharePct = Math.round((updatesRes.metrics.canceledCount / updatesRes.metrics.totalUpdates) * 100);
        setOrderFlowStats({
          canceledSharePct,
          cancelToPlaceRatio: updatesRes.metrics.cancelToPlaceRatio,
          sampleSize: updatesRes.metrics.totalUpdates,
          note: updatesRes.metrics.anomalyAlert ?? 'Normal maker flow',
        });
      } else {
        setOrderFlowStats(null);
      }
    } finally {
      if (bookSeqRef.current === seq) setBookBusy(false);
    }
  }, [poolKey, candleInterval, tradesPoolKey, setBookSnapshotDirect]);

  const initRef = React.useRef(false);
  React.useEffect(() => {
    if (initRef.current) return;
    initRef.current = true;
    void fetchDeepBookPoolsDirect('mainnet').then((list) => {
      if (list.length > 0) {
        setAllPools(list.map((p) => p.pool_name));
        setPoolListLoaded(true);
      }
    });
    void fetchDeepBookMarketSummariesLive('mainnet')
      .then((rows) => {
        if (rows.length === 0) {
          setPoolSummaryState('unavailable');
          return;
        }
        const suiRow = rows.find((r) => r.tradingPairs === 'SUI_USDC');
        const suiPrice = suiRow && suiRow.lastPrice > 0 ? suiRow.lastPrice : 0;
        const vols: Record<string, number | null> = {};
        const activeSet = new Set<string>();
        for (const r of rows) {
          if (r.quoteVolume > 0 || r.baseVolume > 0) activeSet.add(r.tradingPairs);
          const quoteSym = r.tradingPairs.split('_')[1]?.toUpperCase() ?? '';
          const quoteUsd =
            quoteSym === 'USDC' || quoteSym === 'USDT' || quoteSym === 'AUSD' || quoteSym === 'BUCK' || quoteSym === 'USDSUI'
              ? 1
              : quoteSym === 'SUI'
                ? suiPrice
                : 0;
          if (r.quoteVolume > 0 && quoteUsd > 0) {
            vols[r.tradingPairs] = r.quoteVolume * quoteUsd;
          } else if (r.quoteVolume === 0 && r.baseVolume === 0) {
            vols[r.tradingPairs] = 0;
          } else {
            // Never assume an unknown quote asset is $1.00 — leave USD volume null!
            vols[r.tradingPairs] = null;
          }
        }
        setPoolVolumeByKey(vols);
        setActivePoolSet(activeSet);
        setPoolSummaryState('ok');
      })
      .catch(() => {
        setPoolSummaryState('unavailable');
      });
    if (pendingDeepBookPool) {
      const target = pendingDeepBookPool;
      setPendingDeepBookPool(null);
      setTab('canyon');
      setPoolKey(target);
      void handleRefreshLiveBook(target);
      return () => abortRef.current?.abort();
    }
    if (pendingSwapCoinType) {
      const targetCoin = pendingSwapCoinType;
      const match = SUPPORTED_SWAP_TOKENS.find(
        (t) => t.coinType.toLowerCase() === targetCoin.toLowerCase(),
      );
      setPendingSwapCoinType(null);
      if (match) {
        const nextFrom = match.symbol === 'SUI' ? SUPPORTED_SWAP_TOKENS[1]! : SUPPORTED_SWAP_TOKENS[0]!;
        setFromToken(nextFrom);
        setToToken(match);
        setTab('router');
        void runLiveMultiDex(nextFrom, match, amountDraftRef.current);
        return () => abortRef.current?.abort();
      }
      if (targetCoin.includes('::')) {
        setTab('router');
        void getCoinMetadataLive(targetCoin, 'mainnet')
          .catch(() => null)
          .then((meta) => {
            const verified = meta !== null && (meta.resolvedFrom === 'graphql_live' || meta.resolvedFrom === 'seed');
            const sym = verified ? (meta.symbol || (targetCoin.split('::')[2] ?? 'COIN').toUpperCase().slice(0, 10)) : (targetCoin.split('::')[2] ?? 'COIN').toUpperCase().slice(0, 10);
            const customTok: DexTokenSpec = {
              symbol: sym,
              coinType: targetCoin,
              decimals: meta?.decimals ?? 9,
              ...(verified ? {} : { decimalsUnverified: true }),
            };
            setFromToken(SUPPORTED_SWAP_TOKENS[0]!);
            setToToken(customTok);
            void runLiveMultiDex(SUPPORTED_SWAP_TOKENS[0]!, customTok, amountDraftRef.current);
          });
        return () => abortRef.current?.abort();
      }
    }
    void runLiveMultiDex(SUPPORTED_SWAP_TOKENS[0]!, SUPPORTED_SWAP_TOKENS[3]!, '10');
    return () => abortRef.current?.abort();
  }, [runLiveMultiDex, handleRefreshLiveBook, pendingDeepBookPool, pendingSwapCoinType, setPendingDeepBookPool, setPendingSwapCoinType, setPoolKey]);

  React.useEffect(() => {
    if (!initRef.current) return;
    if (pendingDeepBookPool) {
      const target = pendingDeepBookPool;
      setPendingDeepBookPool(null);
      setTab('canyon');
      setPoolKey(target);
      void handleRefreshLiveBook(target);
    } else if (pendingSwapCoinType) {
      const targetCoin = pendingSwapCoinType;
      const match = SUPPORTED_SWAP_TOKENS.find(
        (t) => t.coinType.toLowerCase() === targetCoin.toLowerCase(),
      );
      setPendingSwapCoinType(null);
      if (match) {
        const nextFrom = match.symbol === 'SUI' ? SUPPORTED_SWAP_TOKENS[1]! : SUPPORTED_SWAP_TOKENS[0]!;
        setFromToken(nextFrom);
        setToToken(match);
        setTab('router');
        void runLiveMultiDex(nextFrom, match, amountDraftRef.current);
      } else if (targetCoin.includes('::')) {
        setTab('router');
        void getCoinMetadataLive(targetCoin, 'mainnet')
          .catch(() => null)
          .then((meta) => {
            const verified = meta !== null && (meta.resolvedFrom === 'graphql_live' || meta.resolvedFrom === 'seed');
            const sym = verified ? (meta.symbol || (targetCoin.split('::')[2] ?? 'COIN').toUpperCase().slice(0, 10)) : (targetCoin.split('::')[2] ?? 'COIN').toUpperCase().slice(0, 10);
            const customTok: DexTokenSpec = {
              symbol: sym,
              coinType: targetCoin,
              decimals: meta?.decimals ?? 9,
              ...(verified ? {} : { decimalsUnverified: true }),
            };
            setFromToken(SUPPORTED_SWAP_TOKENS[0]!);
            setToToken(customTok);
            void runLiveMultiDex(SUPPORTED_SWAP_TOKENS[0]!, customTok, amountDraftRef.current);
          });
      }
    }
  }, [pendingDeepBookPool, pendingSwapCoinType, setPendingDeepBookPool, setPendingSwapCoinType, setPoolKey, handleRefreshLiveBook, runLiveMultiDex]);

  // Live "Updated Xs ago" ticker + visibility-aware auto-refresh with 429 backoff
  React.useEffect(() => {
    const t = window.setInterval(() => {
      setSecondsAgo(lastRefreshedMs > 0 ? Math.max(0, Math.floor((Date.now() - lastRefreshedMs) / 1000)) : 0);
    }, 1000);
    return () => window.clearInterval(t);
  }, [lastRefreshedMs]);

  React.useEffect(() => {
    if (tab === 'liquidation' || tab === 'yield') return;
    if (tab === 'canyon' && depthCoin) return;
    const isLimited = (tab === 'router' && routeRateLimited) || (tab === 'canyon' && bookStatus === 'rate_limited');
    const delayMs = isLimited ? 30_000 : 12_000;
    const id = window.setInterval(() => {
      if (typeof document !== 'undefined' && document.hidden) return;
      if (tab === 'router' && !routingBusy) {
        void runLiveMultiDex(fromToken, toToken, amountDraftRef.current);
      } else if (tab === 'canyon' && !bookBusy) {
        void handleRefreshLiveBook(poolKey, candleInterval);
      }
    }, delayMs);
    return () => window.clearInterval(id);
  }, [tab, depthCoin, routingBusy, bookBusy, routeRateLimited, bookStatus, fromToken, toToken, poolKey, candleInterval, runLiveMultiDex, handleRefreshLiveBook]);

  // Lazy-hydrate 100+ verified live Sui AMM coins when Orderbook & Pool Depth opens
  // Uses a ref (NOT state in deps!) so starting the fetch never triggers React cleanup `ac.abort()`.
  React.useEffect(() => {
    return () => {
      ammAbortRef.current?.abort();
    };
  }, []);

  React.useEffect(() => {
    if (tab !== 'canyon' || ammLoadedRef.current) return;
    ammLoadedRef.current = true;
    setAmmFeedState('loading');
    const ac = new AbortController();
    ammAbortRef.current = ac;

    const clobBaseSymbols = new Set(
      allPools
        .filter((p) => activePoolSet.has(p) || QUICK_DEEPBOOK_POOLS.includes(p))
        .map((p) => (p.split('_')[0] ?? '').toUpperCase())
        .filter(Boolean),
    );
    const curatedByNorm = new Map<string, DexTokenSpec>();
    const map = new Map<string, AmmCoinCandidate>();

    for (const tok of SUPPORTED_SWAP_TOKENS) {
      const symUp = tok.symbol.toUpperCase();
      if (symUp === 'USDC' || symUp === 'USDT') continue;
      const nk = normalizeCoinTypeLookupKey(tok.coinType);
      curatedByNorm.set(nk, tok);
      map.set(nk, {
        normKey: nk,
        token: tok,
        volume24hUsd: null,
        liquidityUsd: null,
        hasClobPool: clobBaseSymbols.has(symUp),
        source: 'curated',
      });
    }
    setAmmCoins(Array.from(map.values()));

    void Promise.allSettled([
      fetch('/api/edge/market/amm-directory', { headers: { Accept: 'application/json' }, signal: ac.signal })
        .then((r) => (r.ok ? r.json() : null))
        .catch(() => null),
      fetchGeckoScreenerDirect('top_volume', { signal: ac.signal }),
      fetchGeckoScreenerDirect('trending_pools', { signal: ac.signal }),
      fetchRecentDexScreenerSuiPairsDirect({ signal: ac.signal }),
    ]).then(([dirRes, topVolRes, trendingRes, dexRes]) => {
      if (ac.signal.aborted) return;
      const nativeDir = dirRes.status === 'fulfilled' ? (dirRes.value as {
        tokens?: Array<{
          coinType: string;
          symbol: string;
          iconUrl: string | null;
          topPoolAddress: string;
          totalTvlUsd: number;
          totalVolume24hUsd: number;
          venues: string[];
          riskLevel: 'low' | 'mid' | 'high';
        }>;
      } | null) : null;
      const geckoTop = topVolRes.status === 'fulfilled' ? topVolRes.value : [];
      const geckoTrend = trendingRes.status === 'fulfilled' ? trendingRes.value : [];
      const dexRecent = dexRes.status === 'fulfilled' ? dexRes.value : [];

      for (const nt of nativeDir?.tokens ?? []) {
        if (!nt.coinType || !nt.coinType.includes('::')) continue;
        const symUp = nt.symbol.trim().toUpperCase();
        if (!symUp || symUp === 'USDC' || symUp === 'USDT' || symUp === 'WUSDC' || symUp === 'WUSDT') continue;
        const nk = normalizeCoinTypeLookupKey(nt.coinType);
        const curated = curatedByNorm.get(nk);
        const vol = Number.isFinite(nt.totalVolume24hUsd) && nt.totalVolume24hUsd > 0 ? nt.totalVolume24hUsd : null;
        const liq = Number.isFinite(nt.totalTvlUsd) && nt.totalTvlUsd > 0 ? nt.totalTvlUsd : null;
        const existing = map.get(nk);
        if (existing) {
          map.set(nk, {
            ...existing,
            iconUrl: existing.iconUrl || nt.iconUrl || undefined,
            poolAddressHint: existing.poolAddressHint || nt.topPoolAddress,
            volume24hUsd: vol !== null && (existing.volume24hUsd === null || vol > existing.volume24hUsd) ? vol : existing.volume24hUsd,
            liquidityUsd: liq !== null && (existing.liquidityUsd === null || liq > existing.liquidityUsd) ? liq : existing.liquidityUsd,
            venues: nt.venues,
            riskLevel: nt.riskLevel,
            hasClobPool: existing.hasClobPool || clobBaseSymbols.has(symUp),
          });
        } else {
          map.set(nk, {
            normKey: nk,
            token: curated ?? {
              symbol: nt.symbol.trim().slice(0, 12),
              coinType: nt.coinType,
              decimals: 9,
              decimalsUnverified: true,
            },
            iconUrl: nt.iconUrl || undefined,
            poolAddressHint: nt.topPoolAddress,
            volume24hUsd: vol,
            liquidityUsd: liq,
            venues: nt.venues,
            riskLevel: nt.riskLevel,
            hasClobPool: clobBaseSymbols.has(symUp),
            source: 'native_directory',
          });
        }
      }

      const computeMergedRisk = (
        liq: number | null,
        vol: number | null,
        prevRisk?: 'low' | 'mid' | 'high',
      ): 'low' | 'mid' | 'high' | undefined => {
        if (liq === null) return prevRisk;
        if (liq >= 250_000 && (vol ?? 0) >= 25_000) return 'low';
        if (liq >= 25_000 && (vol ?? 0) >= 1_000) return 'mid';
        if (prevRisk === 'low') return 'low';
        if (prevRisk === 'mid') return 'mid';
        return 'high';
      };

      const absorbGecko = (rows: typeof geckoTop, src: 'gecko_top_volume' | 'gecko_trending') => {
        for (const r of rows) {
          if (!r.coinType || !r.coinType.includes('::')) continue;
          if (isPureStablePool(r.pairLabel)) continue;
          if (isSpoofedLiquidityPool(r.liquidityUsd, r.volume24hUsd)) continue;
          const symUp = r.symbol.trim().toUpperCase();
          if (!symUp || symUp === 'USDC' || symUp === 'USDT') continue;
          const nk = normalizeCoinTypeLookupKey(r.coinType);
          const curated = curatedByNorm.get(nk);
          const vol = Number.isFinite(r.volume24hUsd) && r.volume24hUsd > 0 ? r.volume24hUsd : null;
          const liq = Number.isFinite(r.liquidityUsd) && r.liquidityUsd > 0 ? r.liquidityUsd : null;
          const existing = map.get(nk);
          if (existing) {
            const nextVol = vol !== null && (existing.volume24hUsd === null || vol > existing.volume24hUsd) ? vol : existing.volume24hUsd;
            const nextLiq = liq !== null && (existing.liquidityUsd === null || liq > existing.liquidityUsd) ? liq : existing.liquidityUsd;
            map.set(nk, {
              ...existing,
              iconUrl: existing.iconUrl || r.iconUrl,
              poolAddressHint: existing.poolAddressHint || r.poolAddress,
              volume24hUsd: nextVol,
              liquidityUsd: nextLiq,
              riskLevel: computeMergedRisk(nextLiq, nextVol, existing.riskLevel),
              hasClobPool: existing.hasClobPool || clobBaseSymbols.has(symUp),
            });
          } else {
            map.set(nk, {
              normKey: nk,
              token: curated ?? {
                symbol: r.symbol.trim().slice(0, 12),
                coinType: r.coinType,
                decimals: 9,
                decimalsUnverified: true,
              },
              iconUrl: r.iconUrl,
              poolAddressHint: r.poolAddress,
              volume24hUsd: vol,
              liquidityUsd: liq,
              riskLevel: computeMergedRisk(liq, vol),
              hasClobPool: clobBaseSymbols.has(symUp),
              source: src,
            });
          }
        }
      };

      absorbGecko(geckoTop, 'gecko_top_volume');
      absorbGecko(geckoTrend, 'gecko_trending');

      for (const p of dexRecent) {
        if (!p.baseAddress || !p.baseAddress.includes('::')) continue;
        if (isSpoofedLiquidityPool(p.liquidityUsd, p.volume24hUsd)) continue;
        const symUp = p.baseSymbol.trim().toUpperCase();
        if (!symUp || symUp === 'USDC' || symUp === 'USDT' || symUp === 'USDSUI' || symUp === 'AUSD') continue;
        const nk = normalizeCoinTypeLookupKey(p.baseAddress);
        const curated = curatedByNorm.get(nk);
        const vol = Number.isFinite(p.volume24hUsd) && p.volume24hUsd > 0 ? p.volume24hUsd : null;
        const liq = Number.isFinite(p.liquidityUsd) && p.liquidityUsd > 0 ? p.liquidityUsd : null;
        const existing = map.get(nk);
        if (existing) {
          const nextVol = vol !== null && (existing.volume24hUsd === null || vol > existing.volume24hUsd) ? vol : existing.volume24hUsd;
          const nextLiq = liq !== null && (existing.liquidityUsd === null || liq > existing.liquidityUsd) ? liq : existing.liquidityUsd;
          map.set(nk, {
            ...existing,
            iconUrl: existing.iconUrl || p.iconUrl,
            poolAddressHint: existing.poolAddressHint || p.pairAddress,
            volume24hUsd: nextVol,
            liquidityUsd: nextLiq,
            riskLevel: computeMergedRisk(nextLiq, nextVol, existing.riskLevel),
          });
        } else {
          map.set(nk, {
            normKey: nk,
            token: curated ?? {
              symbol: p.baseSymbol.trim().slice(0, 12),
              coinType: p.baseAddress,
              decimals: 9,
              decimalsUnverified: true,
            },
            iconUrl: p.iconUrl,
            poolAddressHint: p.pairAddress,
            volume24hUsd: vol,
            liquidityUsd: liq,
            riskLevel: computeMergedRisk(liq, vol),
            hasClobPool: clobBaseSymbols.has(symUp),
            source: 'dexscreener',
          });
        }
      }

      const sorted = Array.from(map.values()).sort((a, b) => {
        // Put non-zero volume first (null/missing always last), then liquidity nulls last, then curated
        const volCmp = compareNullableDesc(a.volume24hUsd, b.volume24hUsd);
        if (volCmp !== 0) return volCmp;
        const liqCmp = compareNullableDesc(a.liquidityUsd, b.liquidityUsd);
        if (liqCmp !== 0) return liqCmp;
        if ((a.source === 'curated') !== (b.source === 'curated')) return a.source === 'curated' ? -1 : 1;
        return a.token.symbol.localeCompare(b.token.symbol);
      });
      setAmmCoins(sorted);

      const gotNative = (nativeDir?.tokens?.length ?? 0) > 0;
      const gotGecko = geckoTop.length > 0 || geckoTrend.length > 0;
      const gotDex = dexRecent.length > 0;
      if (gotNative || (gotGecko && gotDex)) setAmmFeedState('ok');
      else if (gotGecko || gotDex) setAmmFeedState('partial');
      else setAmmFeedState('rate_limited');
    });

    return undefined;
  }, [tab, allPools, activePoolSet]);

  const sortedPools = React.useMemo(() => {
    return [...allPools].sort((a, b) => {
      if (poolSummaryState === 'ok') {
        const aAct = activePoolSet.has(a);
        const bAct = activePoolSet.has(b);
        if (aAct !== bAct) return aAct ? -1 : 1;
      }
      const va = Object.prototype.hasOwnProperty.call(poolVolumeByKey, a) ? poolVolumeByKey[a]! : null;
      const vb = Object.prototype.hasOwnProperty.call(poolVolumeByKey, b) ? poolVolumeByKey[b]! : null;
      const volCmp = compareNullableDesc(va, vb);
      if (volCmp !== 0) return volCmp;
      const qa = QUICK_DEEPBOOK_POOLS.indexOf(a);
      const qb = QUICK_DEEPBOOK_POOLS.indexOf(b);
      if (qa !== -1 || qb !== -1) return (qa === -1 ? 999 : qa) - (qb === -1 ? 999 : qb);
      return a.localeCompare(b);
    });
  }, [allPools, poolVolumeByKey, activePoolSet, poolSummaryState]);

  const filteredPools = sortedPools.filter((p) => {
    const matchText = !poolSearch.trim() || p.toLowerCase().includes(poolSearch.trim().toLowerCase().replace('/', '_'));
    if (!matchText) return false;
    if (poolSearch.trim() || showInactivePools || poolSummaryState !== 'ok') return true;
    return activePoolSet.has(p);
  });
  const activePoolCount = React.useMemo(
    () => (poolSummaryState === 'ok' ? sortedPools.filter((p) => activePoolSet.has(p)).length : 0),
    [sortedPools, activePoolSet, poolSummaryState],
  );
  const liveClobBaseSymbols = React.useMemo(
    () =>
      new Set(
        allPools
          .filter((p) => activePoolSet.has(p) || (poolSummaryState !== 'ok' && QUICK_DEEPBOOK_POOLS.includes(p)))
          .map((p) => (p.split('_')[0] ?? '').toUpperCase())
          .filter(Boolean),
      ),
    [allPools, activePoolSet, poolSummaryState],
  );
  const filteredAmmCoins = React.useMemo(() => {
    const q = poolSearch.trim().toLowerCase();
    return ammCoins.filter((c) => {
      if (ammVenueFilter !== 'all') {
        const hasV = (c.venues ?? []).some((v) => v.toLowerCase().includes(ammVenueFilter));
        if (!hasV) return false;
      }
      if (!q) return true;
      return c.token.symbol.toLowerCase().includes(q) || c.token.coinType.toLowerCase().includes(q);
    });
  }, [ammCoins, poolSearch, ammVenueFilter]);
  const bookMatchesPool = book.source === 'deepbook_v3_live' && book.poolKey === poolKey;
  const activeTrades = tradesPoolKey === poolKey ? recentTrades : [];
  const tradeNetFlow = React.useMemo(() => {
    let buyQuote = 0;
    let sellQuote = 0;
    for (const t of activeTrades) {
      if (t.side === 'buy') buyQuote += t.quoteVolume;
      else sellQuote += t.quoteVolume;
    }
    const net = buyQuote - sellQuote;
    const total = buyQuote + sellQuote;
    const buyPct = total > 0 ? Math.round((buyQuote / total) * 100) : 50;
    return { buyQuote, sellQuote, net, total, buyPct, count: activeTrades.length };
  }, [activeTrades]);

  const rawTotalDepth = bookMatchesPool ? book.bidDepthNotional + book.askDepthNotional : 0;
  const bidSharePct = rawTotalDepth > 0 ? Math.round((book.bidDepthNotional / rawTotalDepth) * 100) : 50;
  const maxBidQty = Math.max(1, ...(bookMatchesPool ? book.bids.slice(0, 10).map((b) => b.cumulativeQty) : []));
  const maxAskQty = Math.max(1, ...(bookMatchesPool ? book.asks.slice(0, 10).map((a) => a.cumulativeQty) : []));

  return (
    <div className="pointer-events-auto flex w-full flex-col gap-2">
      <BackNavButton label="Back" onFallbackHome={() => setDistrict('sanctuary')} />
      <TokenPickerModal
        open={pickerSlot !== null}
        title={pickerSlot === 'depth' ? 'Pick Any Sui Coin for AMM Depth & Candles' : pickerSlot === 'from' ? 'Select From Token' : 'Select To Token'}
        onSelect={(tok) => {
          if (pickerSlot === 'depth') {
            setDepthCoin({ token: tok });
            setTab('canyon');
            return;
          }
          const nextFrom = pickerSlot === 'from' ? tok : fromToken;
          const nextTo = pickerSlot === 'to' ? tok : toToken;
          if (pickerSlot === 'from') setFromToken(tok);
          else setToToken(tok);
          void runLiveMultiDex(nextFrom, nextTo, amountDraft);
        }}
        onClose={() => setPickerSlot(null)}
      />

      <FrostPanel
        title="Markets & Live DEX Quotes"
        subtitle="Compare live read-only quotes across 8 Sui DEX routes and open the official DEX directly — you always sign in your own wallet."
        action={
          <div className="flex max-w-full flex-wrap items-center gap-2">
            {lastRefreshedMs > 0 && (
              <span className="tabular-mono text-[10.5px]" style={{ color: 'var(--text-muted)' }}>
                Updated {secondsAgo}s ago
              </span>
            )}
            <TruthBadge origin={tab === 'router' && liveRoute?.live ? 'LIVE_MAINNET' : deepbookOrigin} />
          </div>
        }
      >
        <div className="mb-5">
          <SlidingTabs
            value={tab}
            wrapOnMobile
            mobileGridCols={2}
            ariaLabel="Markets view mode"
            onChange={(next) => {
              setTab(next);
              if (next === 'canyon' && (book.source !== 'deepbook_v3_live' || Date.now() - lastRefreshedMs > 12_000)) {
                const defaultPool = allPools.includes(poolKey) ? poolKey : 'SUI_USDC';
                setPoolKey(defaultPool);
                void handleRefreshLiveBook(defaultPool);
              }
            }}
            tabs={[
              { id: 'router', label: 'Compare DEX Prices', mobileLabel: 'Compare' },
              {
                id: 'canyon',
                label: 'Orderbook & Pool Depth',
                mobileLabel: 'Orderbook',
                count: (activePoolCount || allPools.length) + ammCoins.length > 0 ? (activePoolCount || allPools.length) + ammCoins.length : undefined,
              },
              { id: 'liquidation', label: 'Liquidations & Risk', mobileLabel: 'Risk' },
              { id: 'yield', label: 'LP & Yield', mobileLabel: 'LP & Yield' },
            ]}
          />
        </div>

        {tab === 'router' && (
          <div className="space-y-4">
            {/* Coin A -> Coin B Bar with Searchable Memecoin Picker (@container safe!) */}
            <div className="grid grid-cols-1 items-center gap-2 @min-[680px]:grid-cols-[1fr_36px_1fr_auto]">
              <div
                className="flex items-center gap-2 rounded-[4px] px-3 py-2"
                style={{ background: 'var(--glass-inset)', border: '1px solid var(--line-strong)' }}
              >
                <input
                  type="number"
                  min="0.0001"
                  step="any"
                  value={amountDraft}
                  onChange={(e) => setAmountDraft(e.target.value)}
                  aria-label="Swap input amount"
                  className="tabular-mono w-full bg-transparent text-sm font-medium outline-none"
                  style={{ color: 'var(--text-primary)' }}
                />
                <button
                  type="button"
                  onClick={() => setPickerSlot('from')}
                  className="btn-secondary inline-flex shrink-0 items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-semibold"
                >
                  <TokenAvatar symbol={fromToken.symbol} coinType={fromToken.coinType} size={18} />
                  {fromToken.symbol} ▾
                </button>
              </div>

              <button
                type="button"
                onClick={handleFlipPair}
                aria-label="Flip swap pair"
                className="btn-secondary mx-auto inline-flex h-8 w-8 items-center justify-center rounded-[4px]"
              >
                <ArrowRightLeft className="h-3.5 w-3.5" />
              </button>

              <div
                className="flex items-center justify-between gap-2 rounded-[4px] px-3 py-2"
                style={{ background: 'var(--glass-inset)', border: '1px solid var(--line-strong)' }}
              >
                <span className="tabular-mono truncate text-sm font-medium" style={{ color: liveRoute?.bestAmountOut ? 'var(--text-primary)' : 'var(--text-muted)' }}>
                  {liveRoute?.bestAmountOut
                    ? liveRoute.bestAmountOut < 0.01
                      ? liveRoute.bestAmountOut.toPrecision(4)
                      : liveRoute.bestAmountOut.toLocaleString(undefined, { maximumFractionDigits: 4 })
                    : routingBusy ? 'Quoting…' : '—'}
                </span>
                <button
                  type="button"
                  onClick={() => setPickerSlot('to')}
                  className="btn-secondary inline-flex shrink-0 items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-semibold"
                >
                  <TokenAvatar symbol={toToken.symbol} coinType={toToken.coinType} size={18} />
                  {toToken.symbol} ▾
                </button>
              </div>

              <button
                type="button"
                disabled={routingBusy}
                onClick={() => void runLiveMultiDex(fromToken, toToken, amountDraft)}
                className="btn-primary inline-flex h-[42px] items-center justify-center gap-1.5 rounded-[4px] px-5 text-xs font-medium disabled:opacity-75"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${routingBusy ? 'animate-spin' : ''}`} />
                Compare
              </button>
            </div>

            {/* Live DexScreener Market Metrics Row (labeled with exact token symbol!) */}
            {marketInfo?.found && (
              <div
                className="flex flex-wrap items-center justify-between gap-x-5 gap-y-2 py-2.5 text-xs"
                style={{ borderTop: '1px solid var(--glass-border)', borderBottom: '1px solid var(--glass-border)' }}
              >
                <span className="inline-flex items-center gap-1.5 font-semibold" style={{ color: 'var(--text-primary)' }}>
                  <TokenAvatar symbol={marketInfo.symbol} coinType={marketInfo.coinType} iconUrl={marketInfo.iconUrl} size={18} />
                  {marketInfo.symbol}
                </span>
                <span className="tabular-mono">
                  <span style={{ color: 'var(--text-muted)' }}>Price </span>
                  <strong style={{ color: 'var(--text-primary)' }}>
                    <TickFlashValue value={marketInfo.priceUsd} formatted={formatTokenPriceUsd(marketInfo.priceUsd)} />
                  </strong>
                  {marketInfo.priceChange24h !== 0 && (
                    <span className="ml-1.5 text-[11px]" style={{ color: marketInfo.priceChange24h >= 0 ? 'var(--ok)' : 'var(--danger)' }}>
                      {marketInfo.priceChange24h >= 0 ? '+' : ''}{marketInfo.priceChange24h.toFixed(1)}%
                    </span>
                  )}
                </span>
                <span className="tabular-mono">
                  <span style={{ color: 'var(--text-muted)' }}>Liquidity </span>
                  <strong style={{ color: marketInfo.totalLiquidityUsd > 0 ? 'var(--ok)' : 'var(--text-muted)' }}>
                    {marketInfo.totalLiquidityUsd > 0 ? formatUsdCompact(marketInfo.totalLiquidityUsd) : '—'}
                  </strong>
                </span>
                <span className="tabular-mono">
                  <span style={{ color: 'var(--text-muted)' }}>24h Vol </span>
                  <strong style={{ color: marketInfo.totalVolume24hUsd > 0 ? 'var(--text-primary)' : 'var(--text-muted)' }}>
                    {marketInfo.totalVolume24hUsd > 0 ? formatUsdCompact(marketInfo.totalVolume24hUsd) : '—'}
                  </strong>
                </span>
                <span className="tabular-mono">
                  <span style={{ color: 'var(--text-muted)' }}>FDV </span>
                  <span style={{ color: 'var(--text-secondary)' }}>
                    {marketInfo.fdvUsd > 0 ? formatUsdCompact(marketInfo.fdvUsd) : '—'}
                  </span>
                </span>
                {marketInfo.topPairUrl && (
                  <a
                    href={marketInfo.topPairUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 hover:underline"
                    style={{ color: 'var(--accent)' }}
                  >
                    Chart <ExternalLink className="h-3 w-3" />
                  </a>
                )}
              </div>
            )}

            {routeErrorMsg && (
              <div
                className="rounded-lg px-3 py-2 text-[11px]"
                style={{
                  background: routeRateLimited ? 'var(--warn-bg)' : 'var(--danger-bg)',
                  color: routeRateLimited ? 'var(--warn)' : 'var(--danger)',
                  border: `1px solid ${routeRateLimited ? 'var(--warn)' : 'var(--danger)'}`,
                }}
              >
                {routeErrorMsg}
              </div>
            )}
            {routeRateLimited && liveRoute?.live && (
              <div
                className="rounded-lg px-3 py-1.5 text-[10.5px]"
                style={{ background: 'var(--warn-bg)', color: 'var(--warn)', border: '1px solid var(--line)' }}
              >
                Rate-limited on one or more backup routers — showing verified live quotes only.
              </div>
            )}

            {/* Animated Swap Size Impact Ladder */}
            {liveRoute?.live && (
              <div className="space-y-2.5 pt-1">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                    Check real price impact before sizing up your swap:
                  </span>
                  <button
                    type="button"
                    disabled={ladderBusy}
                    onClick={() => void runImpactLadder()}
                    className="btn-secondary rounded-full px-3 py-1 text-[11px] font-medium disabled:opacity-50"
                  >
                    {ladderBusy ? 'Measuring 4 Sizes…' : 'Run Size Impact Ladder'}
                  </button>
                </div>
                {impactLadder && impactLadder.length > 0 && (
                  <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                    {impactLadder.map((pt) => {
                      const barPct = Math.min(100, Math.max(8, pt.impactPct * 14));
                      const barColor = pt.impactPct >= 2 ? 'var(--danger)' : pt.impactPct >= 0.6 ? 'var(--warn)' : 'var(--ok)';
                      return (
                        <div
                          key={pt.label}
                          className="rounded-xl p-2.5 text-[11px]"
                          style={{ background: 'var(--glass-inset)', border: '1px solid var(--glass-border)' }}
                        >
                          <div className="tabular-mono flex items-center justify-between">
                            <span className="font-medium" style={{ color: 'var(--text-primary)' }}>{pt.label}</span>
                            <span style={{ color: barColor }}>-{pt.impactPct}%</span>
                          </div>
                          <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full" style={{ background: 'rgba(255,255,255,0.08)' }}>
                            <div
                              className="h-full rounded-full transition-all duration-500"
                              style={{ width: `${barPct}%`, background: barColor }}
                            />
                          </div>
                          <p className="tabular-mono mt-1.5 text-[10px]" style={{ color: 'var(--text-secondary)' }}>
                            {pt.amountOut.toLocaleString(undefined, { maximumFractionDigits: 2 })} {toToken.symbol} · {pt.venue}
                          </p>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

            {/* Best Route Summary Banner + Pre-Filled Official DEX Deep-Links */}
            {liveRoute?.live && liveRoute.bestAmountOut > 0 && (() => {
              const quotedVenues = liveRoute.quotes.filter((q) => q.ok && q.amountOut > 0);
              const saneVenues = quotedVenues.filter((q) => !q.isOutlier);
              const bestQuote = quotedVenues.find((q) => q.isBest) ?? quotedVenues[0];
              const worstOut = saneVenues.length >= 2 ? Math.min(...saneVenues.map((q) => q.amountOut)) : liveRoute.bestAmountOut;
              const savingsOut = Math.max(0, liveRoute.bestAmountOut - worstOut);
              const fromUpper = fromToken.symbol.toUpperCase();
              const isUsdStable = ['USDC', 'USDT', 'BUCK', 'AUSD', 'USDSUI'].includes(fromUpper);
              const fromUnitUsd =
                fromUpper === 'SUI'
                  ? (liveSuiUsd > 0 ? liveSuiUsd : 0)
                  : isUsdStable
                    ? 1
                    : marketInfo?.found && marketInfo.coinType.toLowerCase() === fromToken.coinType.toLowerCase()
                      ? marketInfo.priceUsd
                      : marketInfo?.found && liveRoute.bestAmountOut > 0 && Number(amountDraft) > 0
                        ? (liveRoute.bestAmountOut * marketInfo.priceUsd) / Number(amountDraft)
                        : 0;
              const advisor = analyzeSwapExecutionRisk({
                route: liveRoute,
                tradeUsd: fromUnitUsd > 0 ? Number(amountDraft) * fromUnitUsd : 0,
                totalPoolLiquidityUsd: marketInfo?.totalLiquidityUsd,
                volatility24hPct: marketInfo?.priceChange24h,
              });
              const bestLink = buildOfficialDexSwapUrl(
                bestQuote?.venueId ?? 'cetus',
                fromToken.coinType,
                toToken.coinType,
                { fromSymbol: fromToken.symbol, toSymbol: toToken.symbol },
              );
              const quickDexes: ReadonlyArray<{ id: string; label: string }> = [
                { id: 'cetus', label: 'Cetus' },
                { id: 'aftermath', label: 'Aftermath' },
                { id: 'momentum', label: 'Momentum' },
                { id: 'magma', label: 'Magma' },
                { id: 'turbos', label: 'Turbos' },
                { id: 'bluefin', label: 'Bluefin' },
                { id: 'flowx', label: 'FlowX' },
              ];
              return (
                <div
                  className="min-w-0 space-y-3 overflow-hidden rounded-lg p-3 sm:p-4"
                  style={{ background: 'var(--surface-inset)', border: '1px solid var(--line-strong)' }}
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0 space-y-1">
                      <div className="text-[11px] font-medium uppercase tracking-[0.06em]" style={{ color: 'var(--ok)' }}>
                        Best Live Quote · {bestQuote?.venueLabel ?? liveRoute.bestVenue}
                      </div>
                      <div className="tabular-mono text-base font-semibold" style={{ color: 'var(--text-primary)' }}>
                        {amountDraft} {fromToken.symbol} →{' '}
                        {liveRoute.bestAmountOut > 0 && liveRoute.bestAmountOut < 0.01
                          ? liveRoute.bestAmountOut.toPrecision(4)
                          : liveRoute.bestAmountOut.toLocaleString(undefined, { maximumFractionDigits: 4 })}{' '}
                        {toToken.symbol}
                      </div>
                      <div className="tabular-mono flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                        <span>{advisor.headline}</span>
                        <span aria-hidden="true" style={{ color: 'var(--text-muted)' }}>·</span>
                        <span>Use {(advisor.recommendedSlippageBps / 100).toFixed(2)}% slippage</span>
                        {savingsOut > 0 && (
                          <>
                            <span aria-hidden="true" style={{ color: 'var(--text-muted)' }}>·</span>
                            <span style={{ color: 'var(--ok)' }}>
                              +{savingsOut < 0.01 ? savingsOut.toPrecision(4) : savingsOut.toLocaleString(undefined, { maximumFractionDigits: 4 })} {toToken.symbol} vs worst quote
                            </span>
                          </>
                        )}
                      </div>
                    </div>

                    <div className="flex max-w-full min-w-0 flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          const amtNum = Number(amountDraft);
                          if (!Number.isFinite(amtNum) || amtNum <= 0) {
                            pushToast({ tone: 'warning', title: 'Invalid Amount', message: 'Enter a positive swap amount.' });
                            return;
                          }
                          const isQuoteFresh = Date.now() - liveRoute.queriedAtMs <= 30_000;
                          const freshPreferredQuote = bestQuote
                            ? isQuoteFresh
                              ? bestQuote
                              : { ...bestQuote, rawAftermathRoute: undefined }
                            : undefined;
                          const formattedEstOut =
                            liveRoute.bestAmountOut > 0 && liveRoute.bestAmountOut < 0.01
                              ? liveRoute.bestAmountOut.toPrecision(4)
                              : liveRoute.bestAmountOut.toFixed(4);
                          openTxProposal({
                            id: `swap_${fromToken.symbol}_${toToken.symbol}_${Date.now()}`,
                            title: `Swap ${amountDraft} ${fromToken.symbol} → ${toToken.symbol}`,
                            subtitle: `0% GLACIER fee · Hardened router PTB (${bestQuote?.venueLabel ?? liveRoute.bestVenue}) verified via canonical BCS + simulator`,
                            kind: 'swap',
                            network: 'mainnet',
                            metadataSummary: {
                              Input: `${amountDraft} ${fromToken.symbol}`,
                              'Est. Out': `${formattedEstOut} ${toToken.symbol}`,
                              'Max Slippage': `${(advisor.recommendedSlippageBps / 100).toFixed(2)}%`,
                              'Platform Fee': '0% (default)',
                            },
                            buildTx: async (senderAddress) => {
                              const compiled = await compileAndSimulateSwapPtb({
                                walletAddress: senderAddress,
                                from: fromToken,
                                to: toToken,
                                amountIn: amtNum,
                                slippageBps: advisor.recommendedSlippageBps,
                                preferredQuote: freshPreferredQuote,
                                waterSplitBps: 0,
                                allowRouterFallback: true,
                              });
                              if (!compiled.ok || !compiled.tx) {
                                throw new Error(
                                  compiled.simulationError ??
                                    compiled.error ??
                                    'Swap PTB failed canonical verification or dry-run.',
                                );
                              }
                              return compiled.tx;
                            },
                            buildTxWithDryRun: async (senderAddress) => {
                              const compiled = await compileAndSimulateSwapPtb({
                                walletAddress: senderAddress,
                                from: fromToken,
                                to: toToken,
                                amountIn: amtNum,
                                slippageBps: advisor.recommendedSlippageBps,
                                preferredQuote: freshPreferredQuote,
                                waterSplitBps: 0,
                                allowRouterFallback: true,
                              });
                              if (!compiled.ok || !compiled.tx) {
                                throw new Error(
                                  compiled.simulationError ??
                                    compiled.error ??
                                    'Swap PTB failed canonical verification or dry-run.',
                                );
                              }
                              return {
                                tx: compiled.tx,
                                dryRun: {
                                  ok: compiled.simulatedSuccess,
                                  network: 'mainnet',
                                  txBytesB64: compiled.txBytesB64,
                                  txBytesSha256: '',
                                  senderAddress,
                                  gasComputationMist: compiled.computationCostMist,
                                  gasStorageMist: compiled.storageCostMist,
                                  netGasMist: compiled.netGasMist,
                                  balanceChanges: compiled.balanceChanges,
                                  ...(compiled.objectTypes ? { objectTypes: compiled.objectTypes } : {}),
                                  ...(compiled.objectChanges ? { objectChanges: compiled.objectChanges } : {}),
                                  error: compiled.simulationError,
                                },
                              };
                            },
                          });
                        }}
                        className="btn-primary inline-flex min-h-9 max-w-full items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-[11.5px] font-semibold sm:px-4 sm:text-[12px]"
                      >
                        Build &amp; Dry-Run Swap (0% fee)
                      </button>
                      <a
                        href={bestLink.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="btn-secondary inline-flex h-9 items-center gap-1.5 rounded-lg px-3 text-[12px] font-medium"
                      >
                        Open {bestLink.label} <ExternalLink className="h-3.5 w-3.5" />
                      </a>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5 pt-1">
                    <span className="mr-1 text-[10.5px]" style={{ color: 'var(--text-muted)' }}>Launch pair directly:</span>
                    {quickDexes.map((dx) => {
                      const dest = buildOfficialDexSwapUrl(dx.id, fromToken.coinType, toToken.coinType, {
                        fromSymbol: fromToken.symbol,
                        toSymbol: toToken.symbol,
                      });
                      return (
                        <a
                          key={dx.id}
                          href={dest.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="btn-secondary inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-[11px] font-medium"
                        >
                          {dx.label} <ExternalLink className="h-2.5 w-2.5 opacity-70" />
                        </a>
                      );
                    })}
                  </div>

                  <RouteComparisonBars quotes={saneVenues} toSymbol={toToken.symbol} />
                </div>
              );
            })()}

            {/* Grouped Quote Comparison Table: Meta-Aggregators vs Direct Single-Pool Depth */}
            {(() => {
              const allQuotes = liveRoute?.quotes ?? [];
              const quotedRows = allQuotes.filter((q) => q.ok && q.amountOut > 0);
              const saneRows = quotedRows.filter((q) => !q.isOutlier);
              const outlierRows = quotedRows.filter((q) => q.isOutlier);
              const aggregatorRows = saneRows.filter((q) => q.venueTier === 'aggregator' || q.venueId === 'cetus_meta' || q.venueId === 'aftermath_sor');
              const directPoolRows = saneRows.filter((q) => !(q.venueTier === 'aggregator' || q.venueId === 'cetus_meta' || q.venueId === 'aftermath_sor'));
              const unquotedRows = allQuotes.filter((q) => !q.ok || q.amountOut <= 0);
              const renderQuoteRow = (q: (typeof quotedRows)[number], showSinglePoolNote = false) => {
                const isExpanded = expandedVenue === q.venueId;
                const dexLink = buildOfficialDexSwapUrl(q.venueId, fromToken.coinType, toToken.coinType, {
                  fromSymbol: fromToken.symbol,
                  toSymbol: toToken.symbol,
                });
                const deepBookPoolMatch =
                  q.venueId === 'deepbook'
                    ? allPools.find(
                        (p) =>
                          p.toUpperCase() === `${fromToken.symbol.toUpperCase()}_${toToken.symbol.toUpperCase()}` ||
                          p.toUpperCase() === `${toToken.symbol.toUpperCase()}_${fromToken.symbol.toUpperCase()}`,
                      )
                    : undefined;
                return (
                  <div
                    key={q.venueId}
                    style={{
                      background: q.isBest ? 'var(--accent-soft)' : 'transparent',
                      borderColor: 'var(--line)',
                    }}
                  >
                    <div className="grid min-h-11 grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)_auto] items-center gap-2 px-1.5 py-2 text-xs sm:h-11 sm:grid-cols-[1.8fr_1.1fr_0.7fr_0.7fr_auto] sm:px-2 sm:py-0">
                      <button
                        type="button"
                        onClick={() => setExpandedVenue(isExpanded ? null : q.venueId)}
                        className="flex min-w-0 flex-col items-start text-left sm:flex-row sm:items-center sm:gap-2"
                      >
                        <span className="flex min-w-0 max-w-full items-center gap-1.5">
                          <span className="truncate font-medium" style={{ color: 'var(--text-primary)' }}>
                            {q.venueLabel}
                            {showSinglePoolNote ? ' (pool)' : ''}
                          </span>
                          {q.isBest && (
                            <span className="tabular-mono shrink-0 text-[10px] font-semibold" style={{ color: 'var(--accent)' }}>BEST</span>
                          )}
                        </span>
                        <span className="tabular-mono text-[10px] sm:hidden" style={{ color: 'var(--text-muted)' }}>
                          {q.avgFeeBps}bps · {q.latencyMs}ms
                        </span>
                      </button>
                      <span className="tabular-mono truncate text-right font-medium" style={{ color: 'var(--text-primary)' }}>
                        {q.amountOut.toLocaleString(undefined, { maximumFractionDigits: 4 })}
                      </span>
                      <span className="tabular-mono hidden text-right text-[11px] sm:inline" style={{ color: 'var(--text-secondary)' }}>
                        {q.avgFeeBps}bps
                      </span>
                      <span className="tabular-mono hidden text-right text-[11px] sm:inline" style={{ color: 'var(--text-muted)' }}>
                        {q.latencyMs}ms
                      </span>
                      <div className="text-right">
                        {deepBookPoolMatch ? (
                          <button
                            type="button"
                            onClick={() => {
                              setPoolKey(deepBookPoolMatch);
                              setTab('canyon');
                              void handleRefreshLiveBook(deepBookPoolMatch);
                            }}
                            className="inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-[10.5px] font-medium transition hover:opacity-80"
                            style={{ background: 'var(--surface)', border: '1px solid var(--line-strong)', color: 'var(--accent)' }}
                          >
                            Book
                          </button>
                        ) : (
                          <a
                            href={dexLink.url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-[10.5px] font-medium transition hover:opacity-80"
                            style={{ background: 'var(--surface)', border: '1px solid var(--line-strong)', color: 'var(--accent)' }}
                          >
                            Trade <ExternalLink className="h-2.5 w-2.5" />
                          </a>
                        )}
                      </div>
                    </div>

                    {isExpanded && q.hops.length > 0 && (
                      <div className="space-y-1 px-2 pb-2.5 pt-1 text-[10px]" style={{ borderTop: '1px solid var(--line)' }}>
                        {q.hops.map((h, i) => (
                          <div key={`${q.venueId}-hop-${i}`} className="tabular-mono flex flex-wrap justify-between gap-2" style={{ color: 'var(--text-secondary)' }}>
                            <span>{h.splitPct > 0 ? `${h.splitPct}%` : 'hop'} · <strong style={{ color: 'var(--text-primary)' }}>{h.protocol}</strong> ({h.fromCoin} → {h.toCoin})</span>
                            <span>fee {h.feeBps}bps</span>
                          </div>
                        ))}
                        <p className="tabular-mono" style={{ color: 'var(--text-muted)' }}>
                          1 {fromToken.symbol} = {q.effectivePrice} {toToken.symbol} · Est. gas {q.gasEstimateSui} SUI{liveSuiUsd > 0 ? ` · SUI $${liveSuiUsd}` : ''}
                        </p>
                      </div>
                    )}
                  </div>
                );
              };
              return (
                <>
                  <div className="divide-y" style={{ borderColor: 'var(--line)' }}>
                    <div
                      className="tabular-mono grid grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)_auto] gap-2 px-1.5 pb-2 text-[10px] uppercase tracking-[0.08em] sm:grid-cols-[1.8fr_1.1fr_0.7fr_0.7fr_auto] sm:px-2"
                      style={{ color: 'var(--text-muted)' }}
                    >
                      <span>Venue</span>
                      <span className="truncate text-right">Output ({toToken.symbol})</span>
                      <span className="hidden text-right sm:inline">Fee</span>
                      <span className="hidden text-right sm:inline">Time</span>
                      <span className="text-right">Open</span>
                    </div>

                    {routingBusy && !liveRoute && (
                      <p className="py-6 text-center text-xs" style={{ color: 'var(--text-secondary)' }}>
                        Streaming live quotes from Sui DEXes…
                      </p>
                    )}

                    {!routingBusy && liveRoute && quotedRows.length === 0 && (
                      <p className="py-6 text-center text-xs" style={{ color: 'var(--text-muted)' }}>
                        No live quote returned for this pair and size right now. Launch a DEX directly above to inspect liquidity.
                      </p>
                    )}

                    {aggregatorRows.length > 0 && (
                      <div className="bg-[var(--surface-inset)] px-2 py-1 text-[10px] font-semibold uppercase tracking-[0.08em]" style={{ color: 'var(--text-secondary)' }}>
                        Meta-Aggregators (matches DEX website default routing)
                      </div>
                    )}
                    {aggregatorRows.map((q) => renderQuoteRow(q, false))}

                    {directPoolRows.length > 0 && (
                      <div className="bg-[var(--surface-inset)] px-2 py-1 text-[10px] font-semibold uppercase tracking-[0.08em]" style={{ color: 'var(--text-secondary)' }}>
                        Single-Venue Direct Pools (excludes cross-DEX aggregator hops)
                      </div>
                    )}
                    {directPoolRows.map((q) => renderQuoteRow(q, true))}
                  </div>

                  {outlierRows.length > 0 && (
                    <details className="rounded-md px-3 py-2 text-[11px]" style={{ background: 'var(--surface-inset)', border: '1px solid var(--line)', color: 'var(--text-secondary)' }}>
                      <summary className="cursor-pointer font-medium" style={{ color: 'var(--warn)' }}>
                        {outlierRows.length} thin single-pool quote(s) hidden ({outlierRows.map((o) => o.venueLabel).join(', ')}) — their websites route via aggregators
                      </summary>
                      <div className="mt-2 divide-y" style={{ borderColor: 'var(--line)' }}>
                        {outlierRows.map((q) => (
                          <div key={q.venueId} className="flex items-center justify-between py-1.5">
                            <span>{q.venueLabel} (single pool only)</span>
                            <span className="tabular-mono" style={{ color: 'var(--text-muted)' }}>
                              {q.amountOut.toLocaleString(undefined, { maximumFractionDigits: 4 })} {toToken.symbol} · {q.outlierReason}
                            </span>
                          </div>
                        ))}
                      </div>
                    </details>
                  )}

                  {unquotedRows.length > 0 && (
                    <p className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                      Unquoted for this pair right now: {unquotedRows.map((u) => u.venueLabel).join(', ')}.
                    </p>
                  )}
                </>
              );
            })()}
          </div>
        )}

        {tab === 'canyon' && (
          <div className="space-y-4">
            {/* Plain 1-line explanation of DeepBook CLOB pool count vs live AMM coins */}
            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]" style={{ color: 'var(--text-muted)' }}>
              <p>
                {poolSummaryState === 'ok'
                  ? `DeepBook v3 has ${activePoolCount} active / ${allPools.length} total CLOB orderbook pools on Sui — AMM-only coins have no limit orderbook, so they show live execution depth, candles & trades.`
                  : poolListLoaded
                    ? `DeepBook v3 has ${allPools.length} total CLOB orderbook pools on Sui (24h summary unavailable right now). AMM-only coins show live execution depth & candles instead.`
                    : 'Loading DeepBook v3 CLOB pools alongside live top Sui AMM coins…'}
              </p>
              {ammFeedState === 'rate_limited' && (
                <span className="shrink-0 rounded px-1.5 py-0.5 text-[10px] font-medium" style={{ background: 'var(--warn-bg)', color: 'var(--warn)' }}>
                  Rate-limited — showing verified Sui list
                </span>
              )}
              {ammFeedState === 'partial' && (
                <span className="shrink-0 rounded px-1.5 py-0.5 text-[10px] font-medium" style={{ background: 'var(--accent-soft)', color: 'var(--accent)' }}>
                  Backup source active
                </span>
              )}
            </div>

            {/* Unified Search + Filter (All / CLOB / AMM) + Any Sui Coin CA */}
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
              <div
                className="flex flex-1 items-center gap-2 rounded-xl px-3 py-2"
                style={{ background: 'var(--glass-inset)', border: '1px solid var(--glass-border)' }}
              >
                <Search className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--accent)' }} />
                <input
                  value={poolSearch}
                  onChange={(e) => setPoolSearch(e.target.value)}
                  placeholder="Search CLOB pairs or top Sui AMM coins…"
                  aria-label="Search DeepBook pairs and Sui AMM coins"
                  className="w-full bg-transparent text-xs outline-none"
                  style={{ color: 'var(--text-primary)' }}
                />
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                {([
                  { id: 'all', label: 'All' },
                  { id: 'clob', label: `CLOB (${activePoolCount || allPools.length})` },
                  { id: 'amm', label: `AMM (${ammCoins.length})` },
                ] as const).map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => setDepthFilter(f.id)}
                    className="tabular-mono rounded-md px-2.5 py-1.5 text-[10.5px] font-medium transition"
                    style={
                      depthFilter === f.id
                        ? { background: 'var(--btn-bg)', color: 'var(--btn-fg)' }
                        : { background: 'var(--surface-inset)', border: '1px solid var(--line)', color: 'var(--text-secondary)' }
                    }
                  >
                    {f.label}
                  </button>
                ))}
                <button
                  type="button"
                  onClick={() => setPickerSlot('depth')}
                  className="btn-secondary inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-[11px] font-medium"
                >
                  <Search className="h-3 w-3" /> Any Sui Coin / CA
                </button>
                {!depthCoin && (
                  <button
                    type="button"
                    disabled={bookBusy}
                    onClick={() => void handleRefreshLiveBook()}
                    className="btn-secondary inline-flex h-8 shrink-0 items-center justify-center gap-1.5 rounded-full px-3 text-[11px] font-medium"
                  >
                    <RefreshCw className={`h-3 w-3 ${bookBusy ? 'animate-spin' : ''}`} />
                    Refresh
                  </button>
                )}
              </div>
            </div>

            {/* CLOB Orderbook Pairs + 25+ Live Top Sui AMM Coins */}
            {(depthFilter === 'all' || depthFilter === 'clob') && (
              <div className="space-y-1.5">
                <div className="flex flex-wrap items-center justify-between gap-2 text-[10px]" style={{ color: 'var(--text-muted)' }}>
                  <span className="font-semibold uppercase tracking-wider">
                    DeepBook v3 Orderbooks · CLOB (Live L2 Orderbook)
                  </span>
                  {activePoolCount > 0 && activePoolCount < allPools.length && !poolSearch.trim() && (
                    <button
                      type="button"
                      onClick={() => setShowInactivePools((v) => !v)}
                      className="text-[10.5px] font-medium hover:underline"
                      style={{ color: 'var(--accent)' }}
                    >
                      {showInactivePools
                        ? `Hide ${allPools.length - activePoolCount} inactive pools`
                        : `Show all ${allPools.length} pools (+${allPools.length - activePoolCount} inactive)`}
                    </button>
                  )}
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  {filteredPools.slice(0, showInactivePools || poolSearch.trim() ? 30 : 12).map((pk) => {
                    const active = !depthCoin && poolKey === pk;
                    const [baseSym] = pk.split('_');
                    const tok = SUPPORTED_SWAP_TOKENS.find((t) => t.symbol.toUpperCase() === (baseSym ?? '').toUpperCase());
                    return (
                      <button
                        key={pk}
                        type="button"
                        title="Real L2 limit orderbook on DeepBook v3"
                        onClick={() => {
                          setDepthCoin(null);
                          setPoolKey(pk);
                          void handleRefreshLiveBook(pk);
                        }}
                        className="tabular-mono inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-[11px] font-medium transition"
                        style={
                          active
                            ? { background: 'var(--btn-bg)', color: 'var(--btn-fg)' }
                            : { background: 'var(--surface-inset)', border: '1px solid var(--line)', color: 'var(--text-secondary)' }
                        }
                      >
                        <TokenAvatar symbol={baseSym ?? pk} coinType={tok?.coinType} size={15} />
                        <span>{pk.replace('_', '/')}</span>
                        <span
                          className="rounded px-1 py-px text-[8.5px] font-semibold uppercase tracking-wide"
                          style={
                            active
                              ? { background: 'rgba(255,255,255,0.18)', color: 'var(--btn-fg)' }
                              : { background: 'var(--ok-bg)', color: 'var(--ok)' }
                          }
                        >
                          CLOB
                        </span>
                      </button>
                    );
                  })}
                  {filteredPools.length === 0 && (
                    <span className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                      No DeepBook CLOB pair matches “{poolSearch}”. Check AMM coins below.
                    </span>
                  )}
                </div>
              </div>
            )}

            {(depthFilter === 'all' || depthFilter === 'amm') && (
              <div className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2 text-[10px]" style={{ color: 'var(--text-muted)' }}>
                  <span className="font-semibold uppercase tracking-wider">
                    Verified Sui AMM Directory ({filteredAmmCoins.length}) · Cetus · Bluefin · Momentum · Turbos
                  </span>
                  <div className="flex flex-wrap items-center gap-1">
                    {['all', 'cetus', 'bluefin', 'momentum', 'turbos'].map((v) => (
                      <button
                        key={v}
                        type="button"
                        onClick={() => {
                          setAmmVenueFilter(v);
                          setAmmVisibleCount(25);
                        }}
                        className="rounded px-1.5 py-0.5 text-[9.5px] font-medium capitalize transition"
                        style={
                          ammVenueFilter === v
                            ? { background: 'var(--accent)', color: 'var(--accent-ink)' }
                            : { background: 'var(--surface-inset)', color: 'var(--text-secondary)' }
                        }
                      >
                        {v === 'all' ? 'All DEXs' : v}
                      </button>
                    ))}
                  </div>
                </div>
                <p className="text-[10px]" style={{ color: 'var(--text-muted)' }}>
                  Showing verified active pools filtered for wrapper, zombie, and spoofed-TVL traps. DeepBook v3 above lists all {allPools.length} Sui Mainnet CLOB orderbooks ({activePoolCount} active).
                </p>
                <div className="flex flex-wrap items-center gap-1.5">
                  {filteredAmmCoins.slice(0, poolSearch.trim() ? 60 : ammVisibleCount).map((entry) => {
                    const selected = depthCoin?.token.coinType.toLowerCase() === entry.token.coinType.toLowerCase();
                    const risk: 'low' | 'mid' | 'high' | null =
                      entry.riskLevel ??
                      (entry.liquidityUsd === null
                        ? null
                        : entry.liquidityUsd >= 250_000 && (entry.volume24hUsd ?? 0) >= 25_000
                          ? 'low'
                          : entry.liquidityUsd >= 25_000
                            ? 'mid'
                            : 'high');
                    const riskLabel = risk === 'low' ? 'Low' : risk === 'mid' ? 'Mid' : risk === 'high' ? 'High' : null;
                    const riskColor = risk === 'low' ? 'var(--ok)' : risk === 'mid' ? 'var(--warn)' : 'var(--danger)';
                    return (
                      <button
                        key={entry.normKey}
                        type="button"
                        aria-label={`${entry.token.symbol} — Live AMM depth curve${riskLabel ? ` (${riskLabel} risk)` : ''}`}
                        title={
                          `${entry.token.symbol}` +
                          (riskLabel ? ` · Liquidity tier (not scam score): ${riskLabel}` : ' · Hydrating liquidity…') +
                          (entry.venues?.length ? ` · Venues: ${entry.venues.join(', ')}` : '') +
                          (entry.hasClobPool || liveClobBaseSymbols.has(entry.token.symbol.toUpperCase())
                            ? ' (also on DeepBook CLOB above)'
                            : '')
                        }
                        onClick={() =>
                          setDepthCoin({
                            token: entry.token,
                            iconUrl: entry.iconUrl,
                            poolAddressHint: entry.poolAddressHint,
                          })
                        }
                        className="inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-[11px] font-medium transition"
                        style={
                          selected
                            ? { background: 'var(--accent)', color: 'var(--accent-ink)' }
                            : { background: 'var(--surface-inset)', border: '1px solid var(--line)', color: 'var(--text-secondary)' }
                        }
                      >
                        <TokenAvatar symbol={entry.token.symbol} coinType={entry.token.coinType} iconUrl={entry.iconUrl} size={15} />
                        <span>{entry.token.symbol}</span>
                        {riskLabel && (
                          <span
                            className="rounded px-1 py-px text-[8.5px] font-semibold uppercase tracking-wide"
                            style={{
                              color: selected ? 'var(--accent-ink)' : riskColor,
                              background: selected ? 'rgba(255,255,255,0.18)' : 'var(--surface)',
                            }}
                          >
                            {riskLabel}
                          </span>
                        )}
                      </button>
                    );
                  })}
                  {filteredAmmCoins.length === 0 && (
                    <span className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                      No listed AMM coin matches “{poolSearch}”. Click “Any Sui Coin / CA” to paste a contract address.
                    </span>
                  )}
                </div>
                {!poolSearch.trim() && filteredAmmCoins.length > ammVisibleCount && (
                  <button
                    type="button"
                    onClick={() => setAmmVisibleCount((n) => n + 25)}
                    className="btn-secondary mt-1 inline-flex h-7 items-center px-3 text-[11px]"
                  >
                    Show 25 more ({filteredAmmCoins.length - ammVisibleCount} remaining)
                  </button>
                )}
              </div>
            )}

            {depthCoin ? (
              <AmmCoinDepthPanel
                coin={depthCoin.token}
                iconUrl={depthCoin.iconUrl}
                poolAddressHint={depthCoin.poolAddressHint}
              />
            ) : (
            <>
            {(bookStatus === 'rate_limited' || bookStatus === 'stale' || bookStatus === 'error') && bookErrorMsg && (
              <div
                className="flex flex-wrap items-center justify-between gap-2 rounded-lg px-3 py-2 text-[11px]"
                style={{
                  background: bookStatus === 'error' ? 'var(--danger-bg)' : 'var(--warn-bg)',
                  color: bookStatus === 'error' ? 'var(--danger)' : 'var(--warn)',
                  border: '1px solid var(--line)',
                }}
              >
                <span>{bookErrorMsg}</span>
                {bookCachedAtMs > 0 && bookMatchesPool && (
                  <span className="tabular-mono text-[10px]">Cached {formatCachedAge(bookCachedAtMs)}</span>
                )}
              </div>
            )}

            {!bookMatchesPool ? (
              <div
                className="rounded-lg px-4 py-8 text-center text-xs"
                style={{ background: 'var(--bg)', border: '1px solid var(--line)', color: 'var(--text-muted)' }}
              >
                {bookBusy
                  ? `Loading live DeepBook v3 orderbook for ${poolKey.replace('_', '/')}…`
                  : bookStatus === 'rate_limited'
                    ? 'Upstream feed throttled — no cached orderbook for this pair yet. Click Refresh to try again.'
                    : `No live orderbook data available for ${poolKey.replace('_', '/')} right now.`}
              </div>
            ) : (
            <>
            {tradeNetFlow.count > 0 && (
              <div
                className="flex flex-wrap items-center justify-between gap-2 rounded-[4px] px-3 py-2 text-[11px]"
                style={{ background: 'var(--surface-inset)', border: '1px solid var(--line)' }}
              >
                <span style={{ color: 'var(--text-secondary)' }}>
                  Executed Net Flow (last {tradeNetFlow.count} fills):{' '}
                  <strong className="tabular-mono" style={{ color: tradeNetFlow.net >= 0 ? 'var(--ok)' : 'var(--danger)' }}>
                    {tradeNetFlow.net >= 0 ? '+' : '-'}{Math.abs(tradeNetFlow.net).toLocaleString(undefined, { maximumFractionDigits: 2 })} {book.quoteSymbol}
                  </strong>
                </span>
                <span className="tabular-mono flex items-center gap-2 text-[10.5px]" style={{ color: 'var(--text-muted)' }}>
                  <span>Buys {tradeNetFlow.buyPct}%</span>
                  <span className="inline-flex h-1.5 w-20 overflow-hidden rounded-full" style={{ background: 'rgba(217,90,102,0.35)' }}>
                    <span className="h-full" style={{ width: `${tradeNetFlow.buyPct}%`, background: 'var(--ok)' }} />
                  </span>
                  <span>Sells {100 - tradeNetFlow.buyPct}%</span>
                </span>
              </div>
            )}

            {/* Compact Mid/Spread + Bid/Ask Imbalance Bar */}
            <div className="space-y-2 py-2" style={{ borderTop: '1px solid var(--line)', borderBottom: '1px solid var(--line)' }}>
              <div className="flex flex-wrap items-center justify-between gap-3 text-xs">
                <span className="tabular-mono">
                  <span style={{ color: 'var(--text-muted)' }}>Mid </span>
                  <strong className="text-sm" style={{ color: 'var(--text-primary)' }}>
                    <TickFlashValue value={book.midPrice} formatted={formatTokenPriceUsd(book.midPrice).replace(/^\$/, '')} />
                  </strong>{' '}
                  <span style={{ color: 'var(--text-muted)' }}>{book.quoteSymbol}</span>
                </span>
                <span className="tabular-mono">
                  <span style={{ color: 'var(--text-muted)' }}>Spread </span>
                  <strong style={{ color: 'var(--accent)' }}>{book.spreadBps.toFixed(1)} bps</strong>
                </span>
                <div className="flex items-center gap-3">
                  {(() => {
                    const baseTok = SUPPORTED_SWAP_TOKENS.find((t) => t.symbol.toUpperCase() === book.baseSymbol.toUpperCase());
                    const quoteTok = SUPPORTED_SWAP_TOKENS.find((t) => t.symbol.toUpperCase() === book.quoteSymbol.toUpperCase());
                    const cetusUrl = baseTok && quoteTok
                      ? buildOfficialDexSwapUrl('cetus', quoteTok.coinType, baseTok.coinType).url
                      : 'https://app.cetus.zone/swap';
                    return (
                      <a
                        href={cetusUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 font-medium hover:underline"
                        style={{ color: 'var(--accent)' }}
                      >
                        Trade {book.baseSymbol}/{book.quoteSymbol} on Cetus <ExternalLink className="h-3 w-3" />
                      </a>
                    );
                  })()}
                  <a
                    href="https://deepbook.tech"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 hover:underline"
                    style={{ color: 'var(--text-secondary)' }}
                  >
                    DeepBook <ExternalLink className="h-3 w-3" />
                  </a>
                </div>
              </div>
              <div className="flex h-1.5 w-full overflow-hidden rounded-full" style={{ background: 'rgba(255, 107, 107, 0.35)' }}>
                <div className="h-full transition-all duration-300" style={{ width: `${bidSharePct}%`, background: 'var(--ok)' }} />
              </div>
              <div className="tabular-mono flex justify-between text-[10px]" style={{ color: 'var(--text-muted)' }}>
                <span>Bids {bidSharePct}%</span>
                <span>Asks {100 - bidSharePct}%</span>
              </div>
            </div>

            {/* Live Order-Fill & Slippage Simulator */}
            <div
              className="space-y-2.5 rounded-[4px] p-3.5 text-xs"
              style={{ background: 'var(--glass-inset)', border: '1px solid var(--line)' }}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1 rounded-[4px] p-0.5" style={{ background: 'var(--bg)', border: '1px solid var(--line)' }}>
                  <button
                    type="button"
                    onClick={() => setSimSide('buy')}
                    className="rounded-[3px] px-3 py-1 text-[11px] font-medium transition"
                    style={simSide === 'buy' ? { background: 'var(--ok)', color: '#0d0e10' } : { color: 'var(--text-secondary)' }}
                  >
                    Buy {book.baseSymbol}
                  </button>
                  <button
                    type="button"
                    onClick={() => setSimSide('sell')}
                    className="rounded-[3px] px-3 py-1 text-[11px] font-medium transition"
                    style={simSide === 'sell' ? { background: 'var(--danger)', color: '#fff' } : { color: 'var(--text-secondary)' }}
                  >
                    Sell {book.baseSymbol}
                  </button>
                </div>
                <div className="flex items-center gap-2 rounded-xl px-3 py-1.5" style={{ background: 'var(--bg)', border: '1px solid var(--glass-border)' }}>
                  <input
                    type="number"
                    min="0"
                    step="any"
                    value={simSizeDraft}
                    onChange={(e) => setSimSizeDraft(e.target.value)}
                    aria-label="Simulated order size"
                    className="tabular-mono w-24 bg-transparent text-right text-xs outline-none"
                    style={{ color: 'var(--text-primary)' }}
                  />
                  <span className="tabular-mono text-[10px]" style={{ color: 'var(--text-muted)' }}>{book.baseSymbol}</span>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3 pt-1 text-[11px] sm:grid-cols-4">
                <div>
                  <span className="block text-[10px] uppercase" style={{ color: 'var(--text-muted)' }}>Avg Fill</span>
                  <strong className="tabular-mono" style={{ color: 'var(--text-primary)' }}>
                    {fillSim.avgFillPrice > 0 ? formatTokenPriceUsd(fillSim.avgFillPrice).replace(/^\$/, '') : '—'}
                  </strong>
                </div>
                <div>
                  <span className="block text-[10px] uppercase" style={{ color: 'var(--text-muted)' }}>Slippage</span>
                  <strong className="tabular-mono" style={{ color: fillSim.slippagePct >= 1 ? 'var(--danger)' : fillSim.slippagePct >= 0.3 ? 'var(--warn)' : 'var(--ok)' }}>
                    {fillSim.slippagePct.toFixed(2)}% ({fillSim.slippageBps} bps)
                  </strong>
                </div>
                <div>
                  <span className="block text-[10px] uppercase" style={{ color: 'var(--text-muted)' }}>Total {book.quoteSymbol}</span>
                  <strong className="tabular-mono" style={{ color: 'var(--text-primary)' }}>
                    {fillSim.quoteTotal.toLocaleString(undefined, { maximumFractionDigits: 2 })}
                  </strong>
                </div>
                <div>
                  <span className="block text-[10px] uppercase" style={{ color: 'var(--text-muted)' }}>Book Depth</span>
                  <strong className="tabular-mono" style={{ color: fillSim.isComplete ? 'var(--ok)' : 'var(--warn)' }}>
                    {fillSim.isComplete ? `Filled · ${fillSim.levelsConsumed} lvls` : `Partial (${fillSim.filledQty.toLocaleString()})`}
                  </strong>
                </div>
              </div>
            </div>

            {/* 60fps Canvas Cumulative Depth & Executed OHLCV Candlestick Charts */}
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              <OrderbookDepthCanvas
                bids={book.bids}
                asks={book.asks}
                midPrice={book.midPrice}
                baseSymbol={book.baseSymbol}
                quoteSymbol={book.quoteSymbol}
              />
              <TradesAndCandlesCanvas
                candles={ohlcvCandles}
                pairLabel={`${book.baseSymbol}/${book.quoteSymbol}`}
                sourceLabel={candleSourceLabel}
                interval={candleInterval}
                emptyLabel={
                  bookStatus === 'rate_limited'
                    ? 'Upstream feed throttled — click Refresh to reload'
                    : bookBusy
                      ? 'Loading live DeepBook candles…'
                      : 'No live DeepBook candles returned for this pool'
                }
                onIntervalChange={(next) => {
                  setCandleInterval(next);
                  const activePool = book.source === 'deepbook_v3_live' && book.poolKey ? book.poolKey : poolKey;
                  void handleRefreshLiveBook(activePool, next);
                }}
              />
            </div>

            {orderFlowStats && (
              <div
                className="flex flex-wrap items-center justify-between gap-2 rounded-[4px] px-3 py-2 text-[11px]"
                style={{ background: 'var(--bg)', border: '1px solid var(--line)' }}
              >
                <span style={{ color: 'var(--text-secondary)' }}>
                  DeepBook Maker Flow ({orderFlowStats.sampleSize} recent events): {orderFlowStats.note}
                </span>
                <span className="tabular-mono" style={{ color: orderFlowStats.canceledSharePct > 65 ? 'var(--warn)' : 'var(--ok)' }}>
                  Canceled {orderFlowStats.canceledSharePct}% of events · {orderFlowStats.cancelToPlaceRatio.toFixed(2)}× cancel/place
                </span>
              </div>
            )}

            {/* Interactive L2 Orderbook with Depth Bars & Highlighted Consumed Levels */}
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="space-y-0.5">
                <div className="tabular-mono flex justify-between pb-1 text-[10px] uppercase" style={{ color: 'var(--text-muted)' }}>
                  <span>Cum Qty</span>
                  <span>Bid ({book.quoteSymbol})</span>
                </div>
                {book.bids.slice(0, 10).map((b, i) => {
                  const pct = Math.min(100, (b.cumulativeQty / maxBidQty) * 100);
                  const consumed = simSide === 'sell' && i < fillSim.levelsConsumed;
                  return (
                    <button
                      key={`bid-${i}`}
                      type="button"
                      onClick={() => { setSimSide('sell'); setSimSizeDraft(b.cumulativeQty >= 100 ? String(Math.round(b.cumulativeQty)) : String(Number(b.cumulativeQty.toFixed(6)))); }}
                      className="tabular-mono relative flex w-full items-center justify-between overflow-hidden rounded px-2 py-1 text-[11px] transition hover:opacity-100"
                      style={{ outline: consumed ? '1px solid rgba(61,214,140,0.45)' : 'none' }}
                    >
                      <span
                        aria-hidden="true"
                        className="pointer-events-none absolute inset-y-0 right-0 transition-all duration-300"
                        style={{ width: `${pct}%`, background: consumed ? 'rgba(61, 214, 140, 0.28)' : 'rgba(61, 214, 140, 0.12)' }}
                      />
                      <span className="relative z-10" style={{ color: 'var(--text-secondary)' }}>{b.cumulativeQty.toLocaleString()}</span>
                      <span className="relative z-10 font-medium" style={{ color: 'var(--ok)' }}>{formatTokenPriceUsd(b.price).replace(/^\$/, '')}</span>
                    </button>
                  );
                })}
              </div>

              <div className="space-y-0.5">
                <div className="tabular-mono flex justify-between pb-1 text-[10px] uppercase" style={{ color: 'var(--text-muted)' }}>
                  <span>Ask ({book.quoteSymbol})</span>
                  <span>Cum Qty</span>
                </div>
                {book.asks.slice(0, 10).map((a, i) => {
                  const pct = Math.min(100, (a.cumulativeQty / maxAskQty) * 100);
                  const consumed = simSide === 'buy' && i < fillSim.levelsConsumed;
                  return (
                    <button
                      key={`ask-${i}`}
                      type="button"
                      onClick={() => { setSimSide('buy'); setSimSizeDraft(a.cumulativeQty >= 100 ? String(Math.round(a.cumulativeQty)) : String(Number(a.cumulativeQty.toFixed(6)))); }}
                      className="tabular-mono relative flex w-full items-center justify-between overflow-hidden rounded px-2 py-1 text-[11px] transition hover:opacity-100"
                      style={{ outline: consumed ? '1px solid rgba(255,107,107,0.45)' : 'none' }}
                    >
                      <span
                        aria-hidden="true"
                        className="pointer-events-none absolute inset-y-0 left-0 transition-all duration-300"
                        style={{ width: `${pct}%`, background: consumed ? 'rgba(255, 107, 107, 0.28)' : 'rgba(255, 107, 107, 0.12)' }}
                      />
                      <span className="relative z-10 font-medium" style={{ color: 'var(--danger)' }}>{formatTokenPriceUsd(a.price).replace(/^\$/, '')}</span>
                      <span className="relative z-10" style={{ color: 'var(--text-secondary)' }}>{a.cumulativeQty.toLocaleString()}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {activeTrades.length > 0 && (
              <div
                className="rounded-[4px] p-3 text-[11px]"
                style={{ background: 'var(--bg)', border: '1px solid var(--line)' }}
              >
                <div className="mb-2 flex items-center justify-between">
                  <span className="font-semibold" style={{ color: 'var(--text-primary)' }}>
                    Live Executed Trade Tape ({activeTrades.length})
                  </span>
                  <span className="tabular-mono text-[10px]" style={{ color: 'var(--text-muted)' }}>
                    DeepBook v3 /trades/{poolKey}
                  </span>
                </div>
                <div className="max-h-36 overflow-y-auto divide-y" style={{ borderColor: 'var(--line)' }}>
                  {activeTrades.slice(0, 12).map((tr, i) => (
                    <div key={`${tr.tradeId ?? tr.timestampMs}-${i}`} className="tabular-mono grid grid-cols-4 gap-2 py-1 text-[10px]">
                      <span style={{ color: tr.side === 'buy' ? 'var(--ok)' : 'var(--danger)' }}>
                        {tr.side.toUpperCase()}
                      </span>
                      <span className="text-right" style={{ color: 'var(--text-primary)' }}>{formatTokenPriceUsd(tr.price).replace(/^\$/, '')}</span>
                      <span className="text-right" style={{ color: 'var(--text-secondary)' }}>
                        {tr.baseVolume < 1
                          ? tr.baseVolume.toLocaleString(undefined, { maximumFractionDigits: 6 })
                          : tr.baseVolume.toLocaleString(undefined, { maximumFractionDigits: 3 })}{' '}
                        {book.baseSymbol}
                      </span>
                      <span className="text-right" style={{ color: 'var(--text-muted)' }}>{new Date(tr.timestampMs).toLocaleTimeString()}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}
            </>
            )}
            </>
            )}
          </div>
        )}

        {tab === 'liquidation' && <LiquidationIntelPanel />}
        {tab === 'yield' && <YieldAndLpPanel />}
      </FrostPanel>
    </div>
  );
};
