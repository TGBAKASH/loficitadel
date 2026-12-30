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
  fetchLiveSuiUsdPrice,
  fetchMultiDexDirect,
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
    totalLiquidityUsd: number;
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
      totalLiquidityUsd: hydrated?.totalLiquidityUsd ?? 0,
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
      existing.totalLiquidityUsd = live.totalLiquidityUsd;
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
        totalLiquidityUsd: live.totalLiquidityUsd,
        poolCount: live.poolCount,
        venues: live.venues,
      });
    }
  }

  const unifiedRows = Array.from(unifiedMap.values()).sort((a, b) => {
    if (a.verified !== b.verified) return a.verified ? -1 : 1;
    return b.totalLiquidityUsd - a.totalLiquidityUsd;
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
              placeholder="Search any Sui coin, memecoin (BLUB, FUD…) or paste 0x…"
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
                          <span className="tabular-mono text-[12px] font-semibold" style={{ color: 'var(--ok)' }}>
                            {formatUsdCompact(row.totalLiquidityUsd)}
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
  const [depthCoin, setDepthCoin] = React.useState<DexTokenSpec | null>(null);
  const [amountDraft, setAmountDraft] = React.useState<string>('10');
  const [routingBusy, setRoutingBusy] = React.useState(false);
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

  // Live DeepBook v3 pools (all 27!), candles, maker flow & Fill Simulator
  const [allPools, setAllPools] = React.useState<string[]>(QUICK_DEEPBOOK_POOLS);
  const [poolVolumeByKey, setPoolVolumeByKey] = React.useState<Record<string, number>>({});
  const [lastRefreshedMs, setLastRefreshedMs] = React.useState<number>(0);
  const [secondsAgo, setSecondsAgo] = React.useState<number>(0);
  const [poolSearch, setPoolSearch] = React.useState('');
  const [bookBusy, setBookBusy] = React.useState(false);
  const [simSide, setSimSide] = React.useState<'buy' | 'sell'>('buy');
  const [simSizeDraft, setSimSizeDraft] = React.useState<string>('1000');
  const [ohlcvCandles, setOhlcvCandles] = React.useState<Array<OhlcvCandle | NativeOhlcvCandle>>([]);
  const [candleInterval, setCandleInterval] = React.useState<CandleInterval>('15m');
  const [candleSourceLabel, setCandleSourceLabel] = React.useState<string>('DeepBook v3 Candles');
  const [recentTrades, setRecentTrades] = React.useState<DeepBookTradeFill[]>([]);
  const [showInactivePools, setShowInactivePools] = React.useState<boolean>(false);
  const [orderFlowStats, setOrderFlowStats] = React.useState<{
    canceledSharePct: number;
    cancelToPlaceRatio: number;
    sampleSize: number;
    note: string;
  } | null>(null);
  const lastAutoSizedPoolRef = React.useRef<string>('');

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
      if (res.live) {
        setLastRefreshedMs(Date.now());
        const best = res.quotes.find((q) => q.isBest);
        setExpandedVenue(best?.venueId ?? null);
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
    try {
      const [res, ohlcvRes, tradesRes, updatesRes] = await Promise.all([
        fetchDeepBookDirect(targetPool, 'mainnet'),
        fetchDeepBookOhlcvLive(targetPool, { network: 'mainnet', interval: targetInterval, limit: 72 }).catch(() => null),
        fetchDeepBookRecentTradesLive(targetPool, 'mainnet', 200).catch(() => []),
        fetchDeepBookOrderUpdatesLive(targetPool, 'mainnet', 60).catch(() => null),
      ]);
      if (bookSeqRef.current !== seq) return;
      if (res.live && res.book) {
        setBookSnapshotDirect(res.book, res.dataOrigin);
        setLastRefreshedMs(Date.now());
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
        pushToast({ tone: 'info', title: `Pool ${targetPool}`, message: res.error ?? 'Indexer unavailable.' });
      }
      if (ohlcvRes && ohlcvRes.candles.length > 0) {
        setOhlcvCandles(ohlcvRes.candles);
        setCandleSourceLabel(`DeepBook v3 Candles (${targetInterval})`);
      } else if (tradesRes.length > 0) {
        // Fix critical unit bug: buildOhlcvCandlesFromTrades expects SECONDS, not milliseconds!
        setOhlcvCandles(buildOhlcvCandlesFromTrades(tradesRes, CANDLE_INTERVAL_SECONDS[targetInterval]));
        setCandleSourceLabel(`Built from last ${tradesRes.length} live trades (${targetInterval})`);
      } else {
        setOhlcvCandles([]);
        setCandleSourceLabel('No live candles available');
      }
      setRecentTrades(tradesRes);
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
  }, [poolKey, candleInterval, setBookSnapshotDirect, pushToast]);

  const initRef = React.useRef(false);
  React.useEffect(() => {
    if (initRef.current) return;
    initRef.current = true;
    void fetchDeepBookPoolsDirect('mainnet').then((list) => {
      if (list.length > 0) setAllPools(list.map((p) => p.pool_name));
    });
    void fetchDeepBookMarketSummariesLive('mainnet')
      .then((rows) => {
        if (rows.length === 0) return;
        const suiRow = rows.find((r) => r.tradingPairs === 'SUI_USDC');
        const suiPrice = suiRow && suiRow.lastPrice > 0 ? suiRow.lastPrice : 0;
        const vols: Record<string, number> = {};
        for (const r of rows) {
          const quoteSym = r.tradingPairs.split('_')[1]?.toUpperCase() ?? '';
          const quoteUsd =
            quoteSym === 'USDC' || quoteSym === 'USDT' || quoteSym === 'AUSD' || quoteSym === 'BUCK' || quoteSym === 'USDSUI'
              ? 1
              : quoteSym === 'SUI'
                ? suiPrice
                : 0;
          vols[r.tradingPairs] = r.quoteVolume * (quoteUsd > 0 ? quoteUsd : 0);
        }
        setPoolVolumeByKey(vols);
      })
      .catch(() => {});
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

  // Live "Updated Xs ago" ticker + visibility-aware 10s auto-refresh for active Quote / Orderbook tab!
  React.useEffect(() => {
    const t = window.setInterval(() => {
      setSecondsAgo(lastRefreshedMs > 0 ? Math.max(0, Math.floor((Date.now() - lastRefreshedMs) / 1000)) : 0);
    }, 1000);
    return () => window.clearInterval(t);
  }, [lastRefreshedMs]);

  React.useEffect(() => {
    if (tab === 'liquidation' || tab === 'yield') return;
    const id = window.setInterval(() => {
      if (typeof document !== 'undefined' && document.hidden) return;
      if (tab === 'router' && !routingBusy) {
        void runLiveMultiDex(fromToken, toToken, amountDraftRef.current);
      } else if (tab === 'canyon' && !bookBusy) {
        void handleRefreshLiveBook(poolKey, candleInterval);
      }
    }, 10_000);
    return () => window.clearInterval(id);
  }, [tab, routingBusy, bookBusy, fromToken, toToken, poolKey, candleInterval, runLiveMultiDex, handleRefreshLiveBook]);

  const sortedPools = React.useMemo(() => {
    return [...allPools].sort((a, b) => {
      const va = poolVolumeByKey[a] ?? -1;
      const vb = poolVolumeByKey[b] ?? -1;
      if (vb !== va) return vb - va;
      const qa = QUICK_DEEPBOOK_POOLS.indexOf(a);
      const qb = QUICK_DEEPBOOK_POOLS.indexOf(b);
      if (qa !== -1 || qb !== -1) return (qa === -1 ? 999 : qa) - (qb === -1 ? 999 : qb);
      return a.localeCompare(b);
    });
  }, [allPools, poolVolumeByKey]);

  const filteredPools = sortedPools.filter((p) => {
    const matchText = !poolSearch.trim() || p.toLowerCase().includes(poolSearch.trim().toLowerCase().replace('/', '_'));
    if (!matchText) return false;
    if (poolSearch.trim() || showInactivePools || Object.keys(poolVolumeByKey).length === 0) return true;
    return (poolVolumeByKey[p] ?? 0) > 0;
  });
  const activePoolCount = React.useMemo(
    () => sortedPools.filter((p) => (poolVolumeByKey[p] ?? 0) > 0).length,
    [sortedPools, poolVolumeByKey],
  );
  const tradeNetFlow = React.useMemo(() => {
    let buyQuote = 0;
    let sellQuote = 0;
    for (const t of recentTrades) {
      if (t.side === 'buy') buyQuote += t.quoteVolume;
      else sellQuote += t.quoteVolume;
    }
    const net = buyQuote - sellQuote;
    const total = buyQuote + sellQuote;
    const buyPct = total > 0 ? Math.round((buyQuote / total) * 100) : 50;
    return { buyQuote, sellQuote, net, total, buyPct, count: recentTrades.length };
  }, [recentTrades]);

  const rawTotalDepth = book.bidDepthNotional + book.askDepthNotional;
  const bidSharePct = rawTotalDepth > 0 ? Math.round((book.bidDepthNotional / rawTotalDepth) * 100) : 50;
  const maxBidQty = Math.max(1, ...book.bids.slice(0, 10).map((b) => b.cumulativeQty));
  const maxAskQty = Math.max(1, ...book.asks.slice(0, 10).map((a) => a.cumulativeQty));

  return (
    <div className="pointer-events-auto flex w-full flex-col gap-2">
      <BackNavButton label="Back" onFallbackHome={() => setDistrict('sanctuary')} />
      <TokenPickerModal
        open={pickerSlot !== null}
        title={pickerSlot === 'depth' ? 'Pick Any Sui Coin for AMM Depth & Candles' : pickerSlot === 'from' ? 'Select From Token' : 'Select To Token'}
        onSelect={(tok) => {
          if (pickerSlot === 'depth') {
            setDepthCoin(tok);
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
        subtitle="Compare real read-only prices across 8 Sui DEX routes and open the official DEX directly — zero third-party swap custody."
        action={
          <div className="flex items-center gap-2">
            {lastRefreshedMs > 0 && (
              <span className="tabular-mono text-[10.5px]" style={{ color: 'var(--text-muted)' }}>
                Updated {secondsAgo}s ago · Auto 10s
              </span>
            )}
            <TruthBadge origin={tab === 'router' && liveRoute?.live ? 'LIVE_MAINNET' : deepbookOrigin} />
          </div>
        }
      >
        <div className="mb-5">
          <SlidingTabs
            value={tab}
            ariaLabel="Markets view mode"
            onChange={(next) => {
              setTab(next);
              if (next === 'canyon' && (book.source !== 'deepbook_v3_live' || Date.now() - lastRefreshedMs > 10_000)) {
                const defaultPool = allPools.includes(poolKey) ? poolKey : 'SUI_USDC';
                setPoolKey(defaultPool);
                void handleRefreshLiveBook(defaultPool);
              }
            }}
            tabs={[
              { id: 'router', label: 'Compare DEX Prices' },
              { id: 'canyon', label: 'Orderbook & Pool Depth', count: activePoolCount > 0 ? activePoolCount : undefined },
              { id: 'liquidation', label: 'Liquidations & Risk' },
              { id: 'yield', label: 'LP & Yield' },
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
                  <strong style={{ color: 'var(--ok)' }}>{formatUsdCompact(marketInfo.totalLiquidityUsd)}</strong>
                </span>
                <span className="tabular-mono">
                  <span style={{ color: 'var(--text-muted)' }}>24h Vol </span>
                  <strong style={{ color: 'var(--text-primary)' }}>{formatUsdCompact(marketInfo.totalVolume24hUsd)}</strong>
                </span>
                <span className="tabular-mono">
                  <span style={{ color: 'var(--text-muted)' }}>FDV </span>
                  <span style={{ color: 'var(--text-secondary)' }}>{formatUsdCompact(marketInfo.fdvUsd)}</span>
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
                  className="space-y-3 rounded-lg p-4"
                  style={{ background: 'var(--surface-inset)', border: '1px solid var(--line-strong)' }}
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="space-y-1">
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
                      <div className="tabular-mono flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                        <span>{advisor.headline}</span>
                        <span>Use {(advisor.recommendedSlippageBps / 100).toFixed(2)}% slippage</span>
                        {savingsOut > 0 && (
                          <span style={{ color: 'var(--ok)' }}>
                            +{savingsOut < 0.01 ? savingsOut.toPrecision(4) : savingsOut.toLocaleString(undefined, { maximumFractionDigits: 4 })} {toToken.symbol} vs worst quote
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="flex shrink-0 flex-wrap items-center gap-2">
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
                                  error: compiled.simulationError,
                                },
                              };
                            },
                          });
                        }}
                        className="btn-primary inline-flex h-9 items-center gap-1.5 rounded-lg px-4 text-[12px] font-semibold"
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
                    <div className="grid h-11 grid-cols-[1.8fr_1.1fr_0.7fr_0.7fr_auto] items-center gap-2 px-2 text-xs">
                      <button
                        type="button"
                        onClick={() => setExpandedVenue(isExpanded ? null : q.venueId)}
                        className="flex min-w-0 items-center gap-2 text-left"
                      >
                        <span className="truncate font-medium" style={{ color: 'var(--text-primary)' }}>
                          {q.venueLabel}
                          {showSinglePoolNote ? ' (pool)' : ''}
                        </span>
                        {q.isBest && (
                          <span className="tabular-mono shrink-0 text-[10px] font-semibold" style={{ color: 'var(--accent)' }}>BEST</span>
                        )}
                      </button>
                      <span className="tabular-mono text-right font-medium" style={{ color: 'var(--text-primary)' }}>
                        {q.amountOut.toLocaleString(undefined, { maximumFractionDigits: 4 })}
                      </span>
                      <span className="tabular-mono text-right text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                        {q.avgFeeBps}bps
                      </span>
                      <span className="tabular-mono text-right text-[11px]" style={{ color: 'var(--text-muted)' }}>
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
                      className="tabular-mono grid grid-cols-[1.8fr_1.1fr_0.7fr_0.7fr_auto] gap-2 pb-2 text-[10px] uppercase tracking-[0.08em]"
                      style={{ color: 'var(--text-muted)' }}
                    >
                      <span>Venue</span>
                      <span className="text-right">Output ({toToken.symbol})</span>
                      <span className="text-right">Fee</span>
                      <span className="text-right">Time</span>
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
            {/* Switch between True DeepBook CLOB Orderbooks & ANY Top Sui Coin AMM Depth/Candles */}
            <div className="flex flex-wrap items-center justify-between gap-2 pb-1">
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setDepthCoin(null)}
                  className="rounded-md px-2.5 py-1 text-[11px] font-medium transition"
                  style={
                    !depthCoin
                      ? { background: 'var(--btn-bg)', color: 'var(--btn-fg)' }
                      : { background: 'var(--surface-inset)', border: '1px solid var(--line)', color: 'var(--text-secondary)' }
                  }
                >
                  DeepBook CLOB ({activePoolCount > 0 ? `${activePoolCount} active` : allPools.length})
                </button>
                {SUPPORTED_SWAP_TOKENS.filter((t) => ['LOFI', 'CETUS', 'BLUB', 'SCA', 'BUCK', 'AFSUI', 'WAL', 'DEEP'].includes(t.symbol)).map((tok) => {
                  const selected = depthCoin?.coinType.toLowerCase() === tok.coinType.toLowerCase();
                  return (
                    <button
                      key={tok.coinType}
                      type="button"
                      onClick={() => setDepthCoin(tok)}
                      className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium transition"
                      style={
                        selected
                          ? { background: 'var(--accent)', color: 'var(--accent-ink)' }
                          : { background: 'var(--surface-inset)', border: '1px solid var(--line)', color: 'var(--text-secondary)' }
                      }
                    >
                      <TokenAvatar symbol={tok.symbol} coinType={tok.coinType} size={14} />
                      {tok.symbol}
                    </button>
                  );
                })}
              </div>
              <button
                type="button"
                onClick={() => setPickerSlot('depth')}
                className="btn-secondary inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-[11px] font-medium"
              >
                <Search className="h-3 w-3" /> Any Sui Coin / CA
              </button>
            </div>

            {depthCoin ? (
              <AmmCoinDepthPanel coin={depthCoin} />
            ) : (
            <>
            {/* Search & Select across Active DeepBook CLOB Pools */}
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
              <div
                className="flex flex-1 items-center gap-2 rounded-xl px-3 py-2"
                style={{ background: 'var(--glass-inset)', border: '1px solid var(--glass-border)' }}
              >
                <Search className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--accent)' }} />
                <input
                  value={poolSearch}
                  onChange={(e) => setPoolSearch(e.target.value)}
                  placeholder={`Search ${activePoolCount || allPools.length} active DeepBook pairs (or pick any Sui coin above)…`}
                  aria-label="Search DeepBook pools"
                  className="w-full bg-transparent text-xs outline-none"
                  style={{ color: 'var(--text-primary)' }}
                />
              </div>
              <button
                type="button"
                disabled={bookBusy}
                onClick={() => void handleRefreshLiveBook()}
                className="btn-secondary inline-flex h-9 shrink-0 items-center justify-center gap-1.5 rounded-full px-4 text-xs font-medium"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${bookBusy ? 'animate-spin' : ''}`} />
                Refresh
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              {(poolSearch.trim() ? filteredPools.slice(0, 14) : filteredPools.slice(0, showInactivePools ? 27 : 12)).map((pk) => {
                const active = poolKey === pk;
                const [baseSym] = pk.split('_');
                const tok = SUPPORTED_SWAP_TOKENS.find((t) => t.symbol.toUpperCase() === (baseSym ?? '').toUpperCase());
                return (
                  <button
                    key={pk}
                    type="button"
                    onClick={() => {
                      setPoolKey(pk);
                      void handleRefreshLiveBook(pk);
                    }}
                    className="tabular-mono inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-[11px] font-medium transition"
                    style={
                      active
                        ? { background: 'var(--btn-bg)', color: 'var(--btn-fg)' }
                        : { background: 'var(--surface-inset)', border: '1px solid var(--line)', color: 'var(--text-secondary)' }
                    }
                  >
                    <TokenAvatar symbol={baseSym ?? pk} coinType={tok?.coinType} size={16} />
                    {pk.replace('_', '/')}
                  </button>
                );
              })}
              {activePoolCount > 0 && activePoolCount < allPools.length && !poolSearch.trim() && (
                <button
                  type="button"
                  onClick={() => setShowInactivePools((v) => !v)}
                  className="rounded-md px-2.5 py-1 text-[10.5px] font-medium transition hover:underline"
                  style={{ color: 'var(--accent)' }}
                >
                  {showInactivePools
                    ? `Hide ${allPools.length - activePoolCount} inactive pairs`
                    : `Show ${allPools.length - activePoolCount} inactive pairs`}
                </button>
              )}
            </div>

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

            {recentTrades.length > 0 && (
              <div
                className="rounded-[4px] p-3 text-[11px]"
                style={{ background: 'var(--bg)', border: '1px solid var(--line)' }}
              >
                <div className="mb-2 flex items-center justify-between">
                  <span className="font-semibold" style={{ color: 'var(--text-primary)' }}>
                    Live Executed Trade Tape ({recentTrades.length})
                  </span>
                  <span className="tabular-mono text-[10px]" style={{ color: 'var(--text-muted)' }}>
                    DeepBook v3 /trades/{poolKey}
                  </span>
                </div>
                <div className="max-h-36 overflow-y-auto divide-y" style={{ borderColor: 'var(--line)' }}>
                  {recentTrades.slice(0, 12).map((tr, i) => (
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
          </div>
        )}

        {tab === 'liquidation' && <LiquidationIntelPanel />}
        {tab === 'yield' && <YieldAndLpPanel />}
      </FrostPanel>
    </div>
  );
};
