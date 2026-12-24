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
  buildCreateBalanceManagerPtb,
  buildDepositIntoManagerPtb,
  buildOhlcvCandlesFromTrades,
  buildPlaceDeepBookLimitOrderPtb,
  compileAndSimulateSwapPtb,
  discoverUserBalanceManagersLive,
  fetchDeepBookOrderUpdatesLive,
  fetchDeepBookRecentTradesLive,
  fetchWalletCoinInventory,
  formatUsdCompact,
  getCoinMetadataLive,
  getOfficialDexUrl,
  normalizeCoinTypeLookupKey,
  simulateOrderbookFill,
  type DeduplicatedDexTokenMatch,
  type DeepBookTradeFill,
  type DexScreenerTokenSummary,
  type DexTokenSpec,
  type MultiDexComparisonResult,
  type OhlcvCandle,
} from '@lofi-citadel/sui-engine';
import { FrostPanel, SlidingTabs } from '../../design-system';
import { TickFlashValue } from '../../design-system/MotionPrimitives';
import { TokenAvatar } from '../../components/TokenAvatar';
import {
  OrderbookDepthCanvas,
  RouteComparisonBars,
  TradesAndCandlesCanvas,
} from '../../components/charts';
import {
  fetchDeepBookDirect,
  fetchDeepBookPoolsDirect,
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
  const [searching, setSearching] = React.useState(false);
  const [expandedKey, setExpandedKey] = React.useState<string | null>(null);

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
    unifiedMap.set(norm, {
      key: norm,
      coinType: t.coinType,
      symbol: t.symbol,
      name: t.category === 'meme' ? `${t.symbol} (Sui Meme)` : t.symbol,
      decimals: t.decimals,
      category: t.category,
      verified: true,
      copycatWarning: false,
      totalLiquidityUsd: 0,
      poolCount: 0,
      venues: [],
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
      onSelect({ symbol: meta?.symbol ?? sym, coinType: raw, decimals: meta?.decimals ?? 9 });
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
                          onSelect({
                            symbol: meta?.symbol ?? row.symbol,
                            coinType: row.coinType,
                            decimals: seeded?.decimals ?? row.decimals ?? meta?.decimals ?? 9,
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
  const pendingSwapCoinType = useCitadelStore((s) => s.pendingSwapCoinType);
  const setPendingSwapCoinType = useCitadelStore((s) => s.setPendingSwapCoinType);
  const pendingDeepBookPool = useCitadelStore((s) => s.pendingDeepBookPool);
  const setPendingDeepBookPool = useCitadelStore((s) => s.setPendingDeepBookPool);
  const book = useCitadelStore((s) => s.bookSnapshot);
  const deepbookOrigin = useCitadelStore((s) => s.dataOriginMap.deepbook ?? 'LOCAL_SANDBOX');
  const setBookSnapshotDirect = useCitadelStore((s) => s.setBookSnapshotDirect);
  const pushToast = useCitadelStore((s) => s.pushToast);

  const [tab, setTab] = React.useState<'router' | 'canyon'>('router');
  const [fromToken, setFromToken] = React.useState<DexTokenSpec>(SUPPORTED_SWAP_TOKENS[0]!);
  const [toToken, setToToken] = React.useState<DexTokenSpec>(SUPPORTED_SWAP_TOKENS[3]!); // LOFI
  const [pickerSlot, setPickerSlot] = React.useState<'from' | 'to' | null>(null);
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

  // Live DeepBook v3 pools (all 27!), candles, maker flow, BalanceManagers & Fill Simulator
  const [allPools, setAllPools] = React.useState<string[]>(QUICK_DEEPBOOK_POOLS);
  const [poolSearch, setPoolSearch] = React.useState('');
  const [bookBusy, setBookBusy] = React.useState(false);
  const [simSide, setSimSide] = React.useState<'buy' | 'sell'>('buy');
  const [simSizeDraft, setSimSizeDraft] = React.useState<string>('5000');
  const [slippageBps, setSlippageBps] = React.useState<number>(100);
  const [ohlcvCandles, setOhlcvCandles] = React.useState<OhlcvCandle[]>([]);
  const [recentTrades, setRecentTrades] = React.useState<DeepBookTradeFill[]>([]);
  const [walletFromBal, setWalletFromBal] = React.useState<{ formatted: number; symbol: string } | null>(null);
  const [orderFlowStats, setOrderFlowStats] = React.useState<{ cancelRatioPct: number; sampleSize: number; note: string } | null>(null);
  const [balanceManagers, setBalanceManagers] = React.useState<string[]>([]);
  const [selectedManagerId, setSelectedManagerId] = React.useState<string>('');
  const [limitPrice, setLimitPrice] = React.useState<string>('');
  const [limitQty, setLimitQty] = React.useState<string>('10');
  const [limitSide, setLimitSide] = React.useState<'buy' | 'sell'>('buy');
  const walletAddress = useCitadelStore((s) => s.walletAddress);
  const waterSplitBps = useCitadelStore((s) => s.waterSplitBps);
  const setWaterSplitBps = useCitadelStore((s) => s.setWaterSplitBps);
  const openTxProposal = useCitadelStore((s) => s.openTxProposal);
  const networkMode = useCitadelStore((s) => s.networkMode);
  const activeNet: 'mainnet' | 'testnet' = networkMode === 'testnet' ? 'testnet' : 'mainnet';

  const fillSim = React.useMemo(
    () => simulateOrderbookFill(book, simSide, Number(simSizeDraft) || 0),
    [book, simSide, simSizeDraft],
  );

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

  const runImpactLadder = async () => {
    const baseAmt = Number(amountDraft);
    if (!Number.isFinite(baseAmt) || baseAmt <= 0 || fromToken.coinType === toToken.coinType) return;
    setLadderBusy(true);
    try {
      const steps = [
        { label: '0.5×', amt: Math.max(0.1, Number((baseAmt * 0.5).toFixed(4))) },
        { label: '1×', amt: baseAmt },
        { label: '5×', amt: Number((baseAmt * 5).toFixed(4)) },
        { label: '10×', amt: Number((baseAmt * 10).toFixed(4)) },
      ];
      const quotes = await Promise.all(
        steps.map((s) => fetchMultiDexDirect({ from: fromToken, to: toToken, amountIn: s.amt })),
      );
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
  const handleRefreshLiveBook = React.useCallback(async (overridePool?: string) => {
    const targetPool = overridePool ?? poolKey;
    const seq = ++bookSeqRef.current;
    setBookBusy(true);
    try {
      const [res, tradesRes, updatesRes] = await Promise.all([
        fetchDeepBookDirect(targetPool, 'mainnet'),
        fetchDeepBookRecentTradesLive(targetPool, 'mainnet', 80).catch(() => []),
        fetchDeepBookOrderUpdatesLive(targetPool, 'mainnet', 60).catch(() => null),
      ]);
      if (bookSeqRef.current !== seq) return;
      if (res.live && res.book) {
        setBookSnapshotDirect(res.book, res.dataOrigin);
        setLimitPrice((prev) => (prev ? prev : res.book!.midPrice > 0 ? res.book!.midPrice.toFixed(4) : '1.0000'));
      } else {
        pushToast({ tone: 'info', title: `Pool ${targetPool}`, message: res.error ?? 'Indexer unavailable.' });
      }
      setOhlcvCandles(buildOhlcvCandlesFromTrades(tradesRes, 5 * 60_000));
      setRecentTrades(tradesRes.slice(0, 18));
      if (updatesRes && updatesRes.metrics.totalUpdates > 0) {
        setOrderFlowStats({
          cancelRatioPct: Math.round(updatesRes.metrics.cancelToPlaceRatio * 100),
          sampleSize: updatesRes.metrics.totalUpdates,
          note: updatesRes.metrics.anomalyAlert ?? 'Normal maker flow',
        });
      } else {
        setOrderFlowStats(null);
      }
    } finally {
      if (bookSeqRef.current === seq) setBookBusy(false);
    }
  }, [poolKey, setBookSnapshotDirect, pushToast]);

  React.useEffect(() => {
    if (!walletAddress) {
      setBalanceManagers([]);
      setSelectedManagerId('');
      setWalletFromBal(null);
      return;
    }
    void discoverUserBalanceManagersLive(walletAddress, activeNet).then((list) => {
      setBalanceManagers(list);
      if (list[0]) setSelectedManagerId(list[0]);
    });
  }, [walletAddress, activeNet]);

  React.useEffect(() => {
    if (!walletAddress) {
      setWalletFromBal(null);
      return;
    }
    let alive = true;
    void fetchWalletCoinInventory(walletAddress, activeNet, {
      coinTypeFilter: `0x2::coin::Coin<${fromToken.coinType}>`,
      maxPages: 4,
    })
      .then((inv) => {
        if (!alive) return;
        const rawBal = inv.totalBalanceByType.get(normalizeCoinTypeLookupKey(fromToken.coinType)) ?? 0n;
        const uiBal = Number(rawBal) / 10 ** fromToken.decimals;
        setWalletFromBal({ formatted: Number.isFinite(uiBal) ? uiBal : 0, symbol: fromToken.symbol });
      })
      .catch(() => {
        if (alive) setWalletFromBal(null);
      });
    return () => {
      alive = false;
    };
  }, [walletAddress, fromToken.coinType, fromToken.decimals, fromToken.symbol, activeNet]);

  const initRef = React.useRef(false);
  React.useEffect(() => {
    if (initRef.current) return;
    initRef.current = true;
    void fetchDeepBookPoolsDirect('mainnet').then((list) => {
      if (list.length > 0) setAllPools(list.map((p) => p.pool_name).sort());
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
        void runLiveMultiDex(nextFrom, match, amountDraft);
        return () => abortRef.current?.abort();
      }
      if (targetCoin.includes('::')) {
        setTab('router');
        void getCoinMetadataLive(targetCoin, 'mainnet')
          .catch(() => null)
          .then((meta) => {
            const sym = meta?.symbol ?? (targetCoin.split('::')[2] ?? 'COIN').toUpperCase().slice(0, 10);
            const customTok: DexTokenSpec = { symbol: sym, coinType: targetCoin, decimals: meta?.decimals ?? 9 };
            setFromToken(SUPPORTED_SWAP_TOKENS[0]!);
            setToToken(customTok);
            void runLiveMultiDex(SUPPORTED_SWAP_TOKENS[0]!, customTok, amountDraft);
          });
        return () => abortRef.current?.abort();
      }
    }
    void runLiveMultiDex(SUPPORTED_SWAP_TOKENS[0]!, SUPPORTED_SWAP_TOKENS[3]!, '10');
    return () => abortRef.current?.abort();
  }, [runLiveMultiDex, handleRefreshLiveBook, pendingDeepBookPool, pendingSwapCoinType, setPendingDeepBookPool, setPendingSwapCoinType, setPoolKey, amountDraft]);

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
        void runLiveMultiDex(nextFrom, match, amountDraft);
      } else if (targetCoin.includes('::')) {
        setTab('router');
        void getCoinMetadataLive(targetCoin, 'mainnet')
          .catch(() => null)
          .then((meta) => {
            const sym = meta?.symbol ?? (targetCoin.split('::')[2] ?? 'COIN').toUpperCase().slice(0, 10);
            const customTok: DexTokenSpec = { symbol: sym, coinType: targetCoin, decimals: meta?.decimals ?? 9 };
            setFromToken(SUPPORTED_SWAP_TOKENS[0]!);
            setToToken(customTok);
            void runLiveMultiDex(SUPPORTED_SWAP_TOKENS[0]!, customTok, amountDraft);
          });
      }
    }
  }, [pendingDeepBookPool, pendingSwapCoinType, setPendingDeepBookPool, setPendingSwapCoinType, setPoolKey, handleRefreshLiveBook, runLiveMultiDex, amountDraft]);

  const filteredPools = allPools.filter((p) =>
    !poolSearch.trim() || p.toLowerCase().includes(poolSearch.trim().toLowerCase().replace('/', '_')),
  );

  const totalDepth = Math.max(1, book.bidDepthNotional + book.askDepthNotional);
  const bidSharePct = Math.round((book.bidDepthNotional / totalDepth) * 100);
  const maxBidQty = Math.max(1, ...book.bids.slice(0, 10).map((b) => b.cumulativeQty));
  const maxAskQty = Math.max(1, ...book.asks.slice(0, 10).map((a) => a.cumulativeQty));

  return (
    <div className="pointer-events-auto flex w-full flex-col gap-3">
      <TokenPickerModal
        open={pickerSlot !== null}
        title={pickerSlot === 'from' ? 'Select From Token' : 'Select To Token'}
        onSelect={(tok) => {
          const nextFrom = pickerSlot === 'from' ? tok : fromToken;
          const nextTo = pickerSlot === 'to' ? tok : toToken;
          if (pickerSlot === 'from') setFromToken(tok);
          else setToToken(tok);
          void runLiveMultiDex(nextFrom, nextTo, amountDraft);
        }}
        onClose={() => setPickerSlot(null)}
      />

      <FrostPanel
        title="Swap & orderbook"
        subtitle="Compare live quotes across 6 Sui DEXes and DeepBook v3."
        action={<TruthBadge origin={tab === 'router' && liveRoute?.live ? 'LIVE_MAINNET' : deepbookOrigin} />}
      >
        <div className="mb-5">
          <SlidingTabs
            value={tab}
            ariaLabel="Markets view mode"
            onChange={(next) => {
              setTab(next);
              if (next === 'canyon' && book.source !== 'deepbook_v3_live') {
                void handleRefreshLiveBook('SUI_USDC');
              }
            }}
            tabs={[
              { id: 'router', label: 'Swap Router' },
              { id: 'canyon', label: 'DeepBook Orderbook', count: allPools.length },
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
                    ? liveRoute.bestAmountOut.toLocaleString(undefined, { maximumFractionDigits: 4 })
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
                className="btn-primary inline-flex h-[42px] items-center justify-center gap-1.5 rounded-[4px] px-5 text-xs font-medium disabled:opacity-60"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${routingBusy ? 'animate-spin' : ''}`} />
                Compare
              </button>
            </div>

            {walletAddress && walletFromBal && (
              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]" style={{ color: 'var(--text-muted)' }}>
                <span className="tabular-mono">
                  Wallet balance: <strong style={{ color: 'var(--text-primary)' }}>{walletFromBal.formatted.toLocaleString(undefined, { maximumFractionDigits: 4 })} {walletFromBal.symbol}</strong>
                </span>
                <div className="flex items-center gap-1">
                  {([0.25, 0.5, 1] as const).map((frac) => (
                    <button
                      key={frac}
                      type="button"
                      onClick={() => {
                        const reserve = fromToken.symbol === 'SUI' && frac === 1 ? 0.05 : 0;
                        const amt = Math.max(0, Number((walletFromBal.formatted * frac - reserve).toFixed(4)));
                        if (amt > 0) setAmountDraft(String(amt));
                      }}
                      className="btn-secondary tabular-mono h-6 rounded-[3px] px-2 text-[10px]"
                    >
                      {frac === 1 ? 'MAX' : `${Math.round(frac * 100)}%`}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* Live DexScreener Market Metrics Row (zero scores/grades!) */}
            {marketInfo?.found && (
              <div
                className="flex flex-wrap items-center justify-between gap-x-5 gap-y-2 py-2.5 text-xs"
                style={{ borderTop: '1px solid var(--glass-border)', borderBottom: '1px solid var(--glass-border)' }}
              >
                <span className="tabular-mono">
                  <span style={{ color: 'var(--text-muted)' }}>Price </span>
                  <strong style={{ color: 'var(--text-primary)' }}>
                    <TickFlashValue value={marketInfo.priceUsd} formatted={formatUsdCompact(marketInfo.priceUsd)} />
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

            {/* Live MEV / Slippage Advice + Executable Swap PTB Action */}
            {liveRoute?.live && liveRoute.bestAmountOut > 0 && (() => {
              const advisor = analyzeSwapExecutionRisk({
                route: liveRoute,
                tradeUsd: Number(amountDraft) * (fromToken.symbol === 'SUI' && liveSuiUsd > 0 ? liveSuiUsd : 1),
                totalPoolLiquidityUsd: marketInfo?.totalLiquidityUsd,
                volatility24hPct: marketInfo?.priceChange24h,
              });
              const bestQuote = liveRoute.quotes.find((q) => q.isBest) ?? liveRoute.quotes.find((q) => q.ok && q.amountOut > 0);
              return (
                <div
                  className="space-y-3 rounded-[4px] p-3.5"
                  style={{ background: 'var(--bg)', border: '1px solid var(--line-strong)' }}
                >
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="space-y-0.5">
                      <div className="text-[12px] font-medium" style={{ color: 'var(--text-primary)' }}>
                        Execution Plan · {amountDraft} {fromToken.symbol} → {liveRoute.bestAmountOut.toLocaleString(undefined, { maximumFractionDigits: 4 })} {toToken.symbol}
                      </div>
                      <div className="tabular-mono text-[11px]" style={{ color: advisor.executionStyle === 'market_single' ? 'var(--ok)' : 'var(--warn)' }}>
                        {advisor.headline} · Recommended slippage: {advisor.recommendedSlippageBps} bps
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <label className="flex items-center gap-1.5 text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                        <span>Slippage</span>
                        <select
                          value={slippageBps}
                          onChange={(e) => setSlippageBps(Number(e.target.value))}
                          className="tabular-mono rounded-[4px] px-2 py-1 text-[11px]"
                          style={{ background: 'var(--surface)', border: '1px solid var(--line)', color: 'var(--text-primary)' }}
                        >
                          <option value={25}>0.25%</option>
                          <option value={50}>0.50%</option>
                          <option value={100}>1.00%</option>
                          <option value={250}>2.50%</option>
                        </select>
                      </label>

                      <label className="flex items-center gap-1.5 text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                        <span>Water opt-in</span>
                        <select
                          value={waterSplitBps}
                          onChange={(e) => setWaterSplitBps(Number(e.target.value))}
                          className="tabular-mono rounded-[4px] px-2 py-1 text-[11px]"
                          style={{ background: 'var(--surface)', border: '1px solid var(--line)', color: 'var(--text-primary)' }}
                        >
                          <option value={0}>0% (default)</option>
                          <option value={100}>1%</option>
                          <option value={200}>2%</option>
                          <option value={500}>5%</option>
                        </select>
                      </label>

                      <button
                        type="button"
                        onClick={() =>
                          openTxProposal({
                            id: `swap_${Date.now()}`,
                            title: `Swap ${amountDraft} ${fromToken.symbol} → ${toToken.symbol}`,
                            subtitle: `Clear-signed Mainnet PTB via ${liveRoute.bestVenue}`,
                            kind: 'swap',
                            network: 'mainnet',
                            metadataSummary: {
                              Input: `${amountDraft} ${fromToken.symbol}`,
                              'Est Output': `${liveRoute.bestAmountOut.toFixed(4)} ${toToken.symbol}`,
                              Slippage: `${(slippageBps / 100).toFixed(2)}%`,
                              'Water Opt-In': `${(waterSplitBps / 100).toFixed(1)}%`,
                            },
                            buildTx: async (senderAddress) => {
                              const compiled = await compileAndSimulateSwapPtb({
                                walletAddress: senderAddress,
                                from: fromToken,
                                to: toToken,
                                amountIn: Number(amountDraft) || 1,
                                slippageBps,
                                preferredQuote: bestQuote,
                                waterSplitBps,
                              });
                              if (!compiled.ok || !compiled.tx) {
                                throw new Error(compiled.error ?? compiled.simulationError ?? 'Swap PTB simulation failed');
                              }
                              return compiled.tx;
                            },
                          })
                        }
                        className="btn-primary h-8 rounded-[4px] px-4 text-[12px] font-medium"
                      >
                        Simulate &amp; Sign Swap
                      </button>
                    </div>
                  </div>
                  <RouteComparisonBars quotes={liveRoute.quotes} toSymbol={toToken.symbol} />
                </div>
              );
            })()}

            {/* Borderless Quote Comparison Table + Official DEX Links */}
            <div className="divide-y" style={{ borderColor: 'var(--glass-border)' }}>
              <div
                className="tabular-mono grid grid-cols-[1.8fr_1.1fr_0.7fr_0.7fr_auto] gap-2 pb-2 text-[10px] uppercase tracking-[0.08em]"
                style={{ color: 'var(--text-muted)' }}
              >
                <span>Venue</span>
                <span className="text-right">Output ({toToken.symbol})</span>
                <span className="text-right">Fee</span>
                <span className="text-right">Time</span>
                <span className="text-right">DEX</span>
              </div>

              {routingBusy && !liveRoute && (
                <p className="py-6 text-center text-xs" style={{ color: 'var(--text-secondary)' }}>
                  Streaming live quotes from Sui DEXes…
                </p>
              )}

              {(liveRoute?.quotes ?? []).map((q) => {
                const isExpanded = expandedVenue === q.venueId;
                const dexUrl = getOfficialDexUrl(q.venueId);
                return (
                  <div
                    key={q.venueId}
                    style={{
                      background: q.isBest ? 'rgba(92, 225, 230, 0.07)' : 'transparent',
                      borderColor: 'var(--glass-border)',
                    }}
                  >
                    <div className="grid h-11 grid-cols-[1.8fr_1.1fr_0.7fr_0.7fr_auto] items-center gap-2 px-2 text-xs">
                      <button
                        type="button"
                        onClick={() => setExpandedVenue(isExpanded ? null : q.venueId)}
                        className="flex min-w-0 items-center gap-2 text-left"
                      >
                        <span className="truncate font-medium" style={{ color: 'var(--text-primary)' }}>{q.venueLabel}</span>
                        {q.isBest && (
                          <span className="tabular-mono shrink-0 text-[10px] font-semibold" style={{ color: 'var(--accent)' }}>BEST</span>
                        )}
                      </button>
                      <span className="tabular-mono text-right font-medium" style={{ color: q.ok ? 'var(--text-primary)' : 'var(--text-muted)' }}>
                        {q.ok ? q.amountOut.toLocaleString(undefined, { maximumFractionDigits: 4 }) : '—'}
                      </span>
                      <span className="tabular-mono text-right text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                        {q.ok ? `${q.avgFeeBps}bps` : '—'}
                      </span>
                      <span className="tabular-mono text-right text-[11px]" style={{ color: q.ok ? 'var(--text-muted)' : 'var(--danger)' }}>
                        {q.ok ? `${q.latencyMs}ms` : q.error?.includes('Timed out') ? 'timeout' : 'offline'}
                      </span>
                      <div className="text-right">
                        {dexUrl ? (
                          <a
                            href={dexUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[10px] font-medium transition hover:opacity-80"
                            style={{ background: 'var(--glass-inset)', border: '1px solid var(--glass-border)', color: 'var(--accent)' }}
                          >
                            Open <ExternalLink className="h-2.5 w-2.5" />
                          </a>
                        ) : (
                          <span className="text-[10px]" style={{ color: 'var(--text-muted)' }}>—</span>
                        )}
                      </div>
                    </div>

                    {isExpanded && q.ok && q.hops.length > 0 && (
                      <div className="space-y-1 px-2 pb-2.5 pt-1 text-[10px]" style={{ borderTop: '1px solid var(--glass-border)' }}>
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
              })}
            </div>
          </div>
        )}

        {tab === 'canyon' && (
          <div className="space-y-4">
            {/* Search & Select across ALL 27 Live DeepBook Pools */}
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
              <div
                className="flex flex-1 items-center gap-2 rounded-xl px-3 py-2"
                style={{ background: 'var(--glass-inset)', border: '1px solid var(--glass-border)' }}
              >
                <Search className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--accent)' }} />
                <input
                  value={poolSearch}
                  onChange={(e) => setPoolSearch(e.target.value)}
                  placeholder={`Search ${allPools.length} live DeepBook pairs (WAL, NS, IKA, SEND, XBTC…)`}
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

            <div className="flex flex-wrap gap-1.5">
              {(poolSearch.trim() ? filteredPools.slice(0, 14) : filteredPools.slice(0, 12)).map((pk) => {
                const active = poolKey === pk;
                return (
                  <button
                    key={pk}
                    type="button"
                    onClick={() => {
                      setPoolKey(pk);
                      void handleRefreshLiveBook(pk);
                    }}
                    className="tabular-mono rounded-[3px] px-2.5 py-1 text-[11px] font-medium transition"
                    style={
                      active
                        ? { background: 'var(--btn-bg)', color: 'var(--btn-fg)' }
                        : { background: 'var(--glass-inset)', border: '1px solid var(--line)', color: 'var(--text-secondary)' }
                    }
                  >
                    {pk.replace('_', '/')}
                  </button>
                );
              })}
            </div>

            {/* Compact Mid/Spread + Bid/Ask Imbalance Bar */}
            <div className="space-y-2 py-2" style={{ borderTop: '1px solid var(--glass-border)', borderBottom: '1px solid var(--glass-border)' }}>
              <div className="flex flex-wrap items-center justify-between gap-3 text-xs">
                <span className="tabular-mono">
                  <span style={{ color: 'var(--text-muted)' }}>Mid </span>
                  <strong className="text-sm" style={{ color: 'var(--text-primary)' }}>
                    <TickFlashValue value={book.midPrice} formatted={book.midPrice.toFixed(5)} />
                  </strong>{' '}
                  <span style={{ color: 'var(--text-muted)' }}>{book.quoteSymbol}</span>
                </span>
                <span className="tabular-mono">
                  <span style={{ color: 'var(--text-muted)' }}>Spread </span>
                  <strong style={{ color: 'var(--accent)' }}>{book.spreadBps.toFixed(1)} bps</strong>
                </span>
                <a
                  href="https://deepbook.tech"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 hover:underline"
                  style={{ color: 'var(--accent)' }}
                >
                  Open DeepBook <ExternalLink className="h-3 w-3" />
                </a>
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
                    {fillSim.avgFillPrice > 0 ? fillSim.avgFillPrice.toFixed(5) : '—'}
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
                <span className="tabular-mono" style={{ color: orderFlowStats.cancelRatioPct > 65 ? 'var(--warn)' : 'var(--ok)' }}>
                  Cancel ratio: {orderFlowStats.cancelRatioPct}%
                </span>
              </div>
            )}

            {/* Direct On-Chain DeepBook v3 Limit Order & BalanceManager Console */}
            <div
              className="space-y-3 rounded-[4px] p-3.5 text-xs"
              style={{ background: 'var(--bg)', border: '1px solid var(--line)' }}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h4 className="text-[12px] font-semibold" style={{ color: 'var(--text-primary)' }}>
                    DeepBook v3 CLOB Limit Order ({poolKey.replace('_', '/')})
                  </h4>
                  <p className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                    {balanceManagers.length > 0
                      ? `${balanceManagers.length} BalanceManager(s) detected on ${activeNet}`
                      : walletAddress
                        ? `No BalanceManager owned on ${activeNet} — create one below`
                        : 'Preview limit order PTB or connect wallet to use your BalanceManager'}
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  {(selectedManagerId.trim() || balanceManagers[0]) && (
                    <button
                      type="button"
                      onClick={() => {
                        const mgr = selectedManagerId.trim() || balanceManagers[0]!;
                        openTxProposal({
                          id: `db_dep_${Date.now()}`,
                          title: 'Deposit 0.5 SUI to DeepBook BalanceManager',
                          subtitle: `Funds ${mgr.slice(0, 10)}… on ${activeNet} for CLOB limit orders`,
                          kind: 'deepbook_deposit',
                          network: activeNet,
                          buildTx: async (senderAddress) => {
                            const built = await buildDepositIntoManagerPtb({
                              sender: senderAddress,
                              network: activeNet,
                              managerId: mgr,
                              coinKey: 'SUI',
                              amount: 0.5,
                            });
                            if (!built.ok || !built.tx) throw new Error(built.error ?? 'Deposit PTB failed');
                            return built.tx;
                          },
                        });
                      }}
                      className="btn-secondary h-7 rounded-[4px] px-3 text-[11px] font-medium"
                    >
                      + Deposit 0.5 SUI
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() =>
                      openTxProposal({
                        id: `db_mgr_${Date.now()}`,
                        title: 'Create DeepBook v3 BalanceManager',
                        subtitle: `Mints & shares your non-custodial DeepBook Margin/CLOB account on ${activeNet}`,
                        kind: 'deepbook_deposit',
                        network: activeNet,
                        buildTx: async (senderAddress) => {
                          const built = await buildCreateBalanceManagerPtb(senderAddress, activeNet);
                          if (!built.ok || !built.tx) throw new Error(built.error ?? 'Failed to build BalanceManager PTB');
                          return built.tx;
                        },
                        onConfirmed: () => {
                          if (walletAddress) {
                            void discoverUserBalanceManagersLive(walletAddress, activeNet).then(setBalanceManagers);
                          }
                        },
                      })
                    }
                    className="btn-secondary h-7 rounded-[4px] px-3 text-[11px] font-medium"
                  >
                    + Create BalanceManager
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-2 sm:grid-cols-5">
                <select
                  value={limitSide}
                  onChange={(e) => setLimitSide(e.target.value as 'buy' | 'sell')}
                  className="rounded-[4px] px-2.5 py-1.5 text-[11px]"
                  style={{ background: 'var(--surface)', border: '1px solid var(--line)', color: 'var(--text-primary)' }}
                >
                  <option value="buy">Buy Limit (Bid)</option>
                  <option value="sell">Sell Limit (Ask)</option>
                </select>
                <input
                  type="number"
                  step="any"
                  value={limitPrice}
                  onChange={(e) => setLimitPrice(e.target.value)}
                  placeholder="Limit price"
                  className="tabular-mono rounded-[4px] px-2.5 py-1.5 text-[11px] outline-none"
                  style={{ background: 'var(--surface)', border: '1px solid var(--line)', color: 'var(--text-primary)' }}
                />
                <input
                  type="number"
                  step="any"
                  value={limitQty}
                  onChange={(e) => setLimitQty(e.target.value)}
                  placeholder={`Qty (${book.baseSymbol})`}
                  className="tabular-mono rounded-[4px] px-2.5 py-1.5 text-[11px] outline-none"
                  style={{ background: 'var(--surface)', border: '1px solid var(--line)', color: 'var(--text-primary)' }}
                />
                <input
                  value={selectedManagerId}
                  onChange={(e) => setSelectedManagerId(e.target.value)}
                  placeholder="BalanceManager 0x… (optional)"
                  className="tabular-mono rounded-[4px] px-2.5 py-1.5 text-[11px] outline-none"
                  style={{ background: 'var(--surface)', border: '1px solid var(--line)', color: 'var(--text-primary)' }}
                />
                <button
                  type="button"
                  onClick={() => {
                    const priceNum = Number(limitPrice) || book.midPrice || 1;
                    const qtyNum = Number(limitQty) || 10;
                    const mgr = selectedManagerId.trim() || balanceManagers[0];
                    if (!mgr) {
                      pushToast({ tone: 'warning', title: 'BalanceManager Required', message: 'Create or paste a BalanceManager 0x ID first.' });
                      return;
                    }
                    openTxProposal({
                      id: `db_limit_${Date.now()}`,
                      title: `${limitSide.toUpperCase()} Limit ${qtyNum} ${book.baseSymbol} @ ${priceNum}`,
                      subtitle: `DeepBook v3 ${poolKey} · Manager ${mgr.slice(0, 10)}…`,
                      kind: 'deepbook_limit',
                      network: activeNet,
                      metadataSummary: { Pool: poolKey, Price: priceNum, Quantity: qtyNum, Side: limitSide },
                      buildTx: async (senderAddress) => {
                        const built = await buildPlaceDeepBookLimitOrderPtb({
                          sender: senderAddress,
                          network: activeNet,
                          managerId: mgr,
                          poolKey,
                          price: priceNum,
                          quantity: qtyNum,
                          side: limitSide,
                        });
                        if (!built.ok || !built.tx) throw new Error(built.error ?? 'Failed to build Limit Order PTB');
                        return built.tx;
                      },
                    });
                  }}
                  className="btn-primary rounded-[4px] px-3 py-1.5 text-[11px] font-medium"
                >
                  Simulate Limit Order
                </button>
              </div>
            </div>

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
                      onClick={() => { setSimSide('sell'); setSimSizeDraft(String(Math.round(b.cumulativeQty))); }}
                      className="tabular-mono relative flex w-full items-center justify-between overflow-hidden rounded px-2 py-1 text-[11px] transition hover:opacity-100"
                      style={{ outline: consumed ? '1px solid rgba(61,214,140,0.45)' : 'none' }}
                    >
                      <span
                        aria-hidden="true"
                        className="pointer-events-none absolute inset-y-0 right-0 transition-all duration-300"
                        style={{ width: `${pct}%`, background: consumed ? 'rgba(61, 214, 140, 0.28)' : 'rgba(61, 214, 140, 0.12)' }}
                      />
                      <span className="relative z-10" style={{ color: 'var(--text-secondary)' }}>{b.cumulativeQty.toLocaleString()}</span>
                      <span className="relative z-10 font-medium" style={{ color: 'var(--ok)' }}>{b.price.toFixed(5)}</span>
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
                      onClick={() => { setSimSide('buy'); setSimSizeDraft(String(Math.round(a.cumulativeQty))); }}
                      className="tabular-mono relative flex w-full items-center justify-between overflow-hidden rounded px-2 py-1 text-[11px] transition hover:opacity-100"
                      style={{ outline: consumed ? '1px solid rgba(255,107,107,0.45)' : 'none' }}
                    >
                      <span
                        aria-hidden="true"
                        className="pointer-events-none absolute inset-y-0 left-0 transition-all duration-300"
                        style={{ width: `${pct}%`, background: consumed ? 'rgba(255, 107, 107, 0.28)' : 'rgba(255, 107, 107, 0.12)' }}
                      />
                      <span className="relative z-10 font-medium" style={{ color: 'var(--danger)' }}>{a.price.toFixed(5)}</span>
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
                      <span className="text-right" style={{ color: 'var(--text-primary)' }}>{tr.price.toFixed(5)}</span>
                      <span className="text-right" style={{ color: 'var(--text-secondary)' }}>{tr.baseVolume.toLocaleString(undefined, { maximumFractionDigits: 3 })} {book.baseSymbol}</span>
                      <span className="text-right" style={{ color: 'var(--text-muted)' }}>{new Date(tr.timestampMs).toLocaleTimeString()}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </FrostPanel>
    </div>
  );
};
