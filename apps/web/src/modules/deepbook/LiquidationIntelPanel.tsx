import React from 'react';
import { Activity, AlertTriangle, Layers, RefreshCw } from 'lucide-react';
import {
  computeMarginLiquidationLevels,
  fetchDeepBookMarginStatesLive,
  fetchDeepBookOnChainLiquidationRatioLive,
  fetchDeepBookPoolsLive,
  formatTokenPriceUsd,
  formatUsdCompact,
  parseNaviPoolsRisk,
  parseScallopMarketRisk,
  type DeepBookMarginPositionState,
  type NormalizedNaviPoolRisk,
  type NormalizedScallopPoolRisk,
} from '@lofi-citadel/sui-engine';

/**
 * Live Sui Liquidations & Lending Risk (`LiquidationIntelPanel.tsx`).
 *
 * Uses strictly keyless live Mainnet feeds (zero fake numbers):
 *   - DeepBook v3 `/margin_manager_states` (live isolated-margin collateral & debt vectors)
 *   - Scallop Protocol `sdk.api.scallop.io/api/market` (HTTP 200, CORS `*` — replaces 403-blocked Perps APIs)
 *   - NAVI Protocol `open-api` lending reserves (LTV / liquidation threshold / bonus)
 */

const DEFAULT_MARGIN_PAIRS = ['SUI_USDC', 'DEEP_USDC', 'WAL_USDC', 'XBTC_USDC'] as const;

async function fetchJsonWithEdgeFallback<T>(edgePath: string, directUrl: string, init?: RequestInit): Promise<T> {
  try {
    const r = await fetch(edgePath);
    if (r.ok) return (await r.json()) as T;
  } catch {
    // Dev server without Worker proxy falls back directly to public HTTPS endpoint
  }
  const res = await fetch(directUrl, init);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return (await res.json()) as T;
}

export const LiquidationIntelPanel: React.FC = () => {
  const [selectedPair, setSelectedPair] = React.useState<string>('SUI_USDC');
  const [rLiq, setRLiq] = React.useState<number>(1.1);
  const [onChainRLiq, setOnChainRLiq] = React.useState<{ ratio: number; source: 'onchain_margin_registry' | 'default_fallback' } | null>(null);
  const [showFullRange, setShowFullRange] = React.useState<boolean>(false);
  const [oiHistoryPoints, setOiHistoryPoints] = React.useState<Array<{ tsIso: string; longDebtUsd: number; shortDebtUsd: number; positionCount: number }>>([]);
  const [oiHistoryStorage, setOiHistoryStorage] = React.useState<string>('unbound');
  const [busy, setBusy] = React.useState<boolean>(false);
  const [error, setError] = React.useState<string | null>(null);

  const [poolIdByName, setPoolIdByName] = React.useState<Record<string, string>>({});
  const [marginStates, setMarginStates] = React.useState<DeepBookMarginPositionState[]>([]);
  const [scallopPools, setScallopPools] = React.useState<NormalizedScallopPoolRisk[]>([]);
  const [scallopTvlUsd, setScallopTvlUsd] = React.useState<number>(0);
  const [scallopSource, setScallopSource] = React.useState<string>('scallop_rest');
  const [scallopFallback, setScallopFallback] = React.useState<{ tvlUsd: number; borrowedUsd: number } | null>(null);
  const [naviPools, setNaviPools] = React.useState<NormalizedNaviPoolRisk[]>([]);
  const [aftermathPerps, setAftermathPerps] = React.useState<Array<{
    symbol: string;
    indexPrice: number;
    openInterestUsd: number;
    fundingPctHr: number | null;
    fundingHours: number | null;
    maxLeverage: number;
    maintMarginPct: number;
  }>>([]);
  const [aftermathTotalMarkets, setAftermathTotalMarkets] = React.useState<number>(0);
  const [suilendInfo, setSuilendInfo] = React.useState<{
    tvlUsd: number;
    borrowedUsd: number;
    change24hPct: number | null;
    onChainPackageLive: boolean;
  } | null>(null);
  const [tvlCliffAlerts, setTvlCliffAlerts] = React.useState<Array<{
    name: string;
    tvlUsd: number;
    change24hPct: number;
  }>>([]);
  const [spotPriceByPair, setSpotPriceByPair] = React.useState<Record<string, number>>({});
  const [updatedAt, setUpdatedAt] = React.useState<string | null>(null);

  const refresh = React.useCallback(async () => {
    setBusy(true);
    setError(null);
    try {
      const [poolsRaw, marginRes, scallopRes, naviRes, summaryRes, suilendEdgeRes, tvlCliffsEdgeRes, aftermathRes] = await Promise.allSettled([
        fetchDeepBookPoolsLive('mainnet'),
        fetchJsonWithEdgeFallback<unknown>(
          '/api/edge/intel/deepbook-margin?maxRiskRatio=100',
          'https://deepbook-indexer.mainnet.mystenlabs.com/margin_manager_states?max_risk_ratio=100',
        ).catch(() => fetchDeepBookMarginStatesLive({ network: 'mainnet', maxRiskRatio: 100 })),
        fetch('/api/edge/intel/scallop-market').then(async (r) => {
          const json = (await r.json()) as Record<string, unknown>;
          if (!r.ok || json.rateLimited) {
            return { rateLimited: true, fallback: json.fallback ?? null };
          }
          return json;
        }),
        fetchJsonWithEdgeFallback<unknown>(
          '/api/edge/intel/navi-pools',
          'https://open-api.naviprotocol.io/api/navi/pools?env=prod',
        ),
        fetchJsonWithEdgeFallback<Array<{ trading_pairs?: string; last_price?: number }>>(
          '/api/edge/deepbook/summary',
          'https://deepbook-indexer.mainnet.mystenlabs.com/summary',
        ),
        fetchJsonWithEdgeFallback<{
          tvlUsd?: number;
          borrowedUsd?: number;
          change24hPct?: number | null;
          onChainPackageLive?: boolean;
          currentChainTvls?: Record<string, number>;
          tvl?: Array<{ totalLiquidityUSD?: number }>;
          chainTvls?: { Sui?: { tvl?: Array<{ totalLiquidityUSD?: number }> } };
        }>('/api/edge/intel/suilend', 'https://api.llama.fi/protocol/suilend'),
        fetchJsonWithEdgeFallback<{
          cliffs?: Array<{ name: string; tvlUsd: number; change24hPct: number }>;
        }>('/api/edge/intel/tvl-cliffs', 'https://api.llama.fi/protocols'),
        fetch('/api/edge/intel/perps').then(async (r) => {
          if (!r.ok) throw new Error(`HTTP ${r.status}`);
          return (await r.json()) as {
            markets?: Array<{
              marketParams?: { baseAssetSymbol?: string; marginRatioInitial?: number; marginRatioMaintenance?: number };
              marketState?: { openInterest?: number };
              indexPrice?: number;
              estimatedFundingRate?: number;
            }>;
          };
        }),
      ]);

      if (poolsRaw.status === 'fulfilled') {
        const map: Record<string, string> = {};
        for (const p of poolsRaw.value) {
          map[p.pool_name] = p.pool_id;
        }
        setPoolIdByName(map);
      }

      if (summaryRes.status === 'fulfilled' && Array.isArray(summaryRes.value)) {
        const spots: Record<string, number> = {};
        for (const s of summaryRes.value) {
          if (s.trading_pairs && Number(s.last_price) > 0) {
            spots[s.trading_pairs] = Number(s.last_price);
          }
        }
        setSpotPriceByPair(spots);
      }

      if (marginRes.status === 'fulfilled') {
        const val = marginRes.value;
        const rows = Array.isArray(val)
          ? val
          : val && typeof val === 'object' && Array.isArray((val as { states?: unknown[] }).states)
            ? (val as { states: Array<Record<string, unknown>> }).states
            : [];
        const normalized: DeepBookMarginPositionState[] = rows
          .map((item) => {
            const r = item as Record<string, unknown>;
            if ('marginManagerId' in r) return item as DeepBookMarginPositionState;
            const bDec = Number(r.base_pyth_decimals ?? 8);
            const qDec = Number(r.quote_pyth_decimals ?? 8);
            const basePriceUsd = Number(r.base_pyth_price ?? 0) > 0 && Number.isFinite(bDec)
              ? Number(r.base_pyth_price) / 10 ** bDec
              : 0;
            const quotePriceUsd = Number(r.quote_pyth_price ?? 0) > 0 && Number.isFinite(qDec)
              ? Number(r.quote_pyth_price) / 10 ** qDec
              : 0;
            return {
              marginManagerId: String(r.margin_manager_id ?? ''),
              poolId: String(r.deepbook_pool_id ?? r.pool_id ?? ''),
              baseAsset: Number(r.base_asset ?? 0) || 0,
              quoteAsset: Number(r.quote_asset ?? 0) || 0,
              baseDebt: Number(r.base_debt ?? 0) || 0,
              quoteDebt: Number(r.quote_debt ?? 0) || 0,
              riskRatio: Number(r.risk_ratio ?? 0) || 0,
              ...(Number(r.current_price ?? 0) > 0 ? { currentPrice: Number(r.current_price) } : {}),
              ...(basePriceUsd > 0 ? { basePriceUsd } : {}),
              ...(quotePriceUsd > 0 ? { quotePriceUsd } : {}),
            };
          })
          .filter((s) => Boolean(s.marginManagerId));
        setMarginStates(normalized);
      }

      if (scallopRes.status === 'fulfilled') {
        const sVal = scallopRes.value as { rateLimited?: boolean; source?: string; fallback?: { tvlUsd?: number; borrowedUsd?: number } | null };
        if (sVal?.rateLimited) {
          setScallopPools([]);
          setScallopSource('defillama_fallback');
          const fbTvl = Number(sVal.fallback?.tvlUsd ?? 0) || 0;
          const fbBorrow = Number(sVal.fallback?.borrowedUsd ?? 0) || 0;
          if (fbTvl > 0) {
            setScallopTvlUsd(fbTvl);
            setScallopFallback({ tvlUsd: fbTvl, borrowedUsd: fbBorrow });
          } else {
            setScallopFallback(null);
          }
        } else {
          const parsed = parseScallopMarketRisk(scallopRes.value);
          setScallopPools(parsed.pools);
          setScallopTvlUsd(parsed.totalTvlUsd);
          setScallopSource(typeof sVal?.source === 'string' ? sVal.source : 'scallop_rest');
          setScallopFallback(null);
        }
      }

      if (naviRes.status === 'fulfilled') {
        setNaviPools(
          parseNaviPoolsRisk(naviRes.value)
            .filter((p) => p.totalSupplyUsd > 0 || p.totalSupply > 0 || p.ltv > 0)
            .sort((a, b) => b.totalSupplyUsd - a.totalSupplyUsd || b.totalSupply - a.totalSupply),
        );
      }

      if (suilendEdgeRes.status === 'fulfilled') {
        const d = suilendEdgeRes.value;
        if (typeof d.tvlUsd === 'number') {
          setSuilendInfo({
            tvlUsd: d.tvlUsd,
            borrowedUsd: Number(d.borrowedUsd ?? 0),
            change24hPct: typeof d.change24hPct === 'number' ? d.change24hPct : null,
            onChainPackageLive: Boolean(d.onChainPackageLive),
          });
        } else {
          const tvlUsd = Number(d.currentChainTvls?.Sui ?? 0) || 0;
          const borrowedUsd = Number(d.currentChainTvls?.['Sui-borrowed'] ?? 0) || 0;
          const suiSeries = d.chainTvls?.Sui?.tvl ?? d.tvl ?? [];
          const last = suiSeries.length > 0 ? Number(suiSeries[suiSeries.length - 1]?.totalLiquidityUSD ?? 0) : 0;
          const prev = suiSeries.length > 1 ? Number(suiSeries[suiSeries.length - 2]?.totalLiquidityUSD ?? 0) : 0;
          const change24hPct = prev > 0 && last > 0 ? ((last - prev) / prev) * 100 : null;
          setSuilendInfo({ tvlUsd, borrowedUsd, change24hPct, onChainPackageLive: false });
        }
      }

      if (tvlCliffsEdgeRes.status === 'fulfilled') {
        const val = tvlCliffsEdgeRes.value as unknown;
        if (val && typeof val === 'object' && Array.isArray((val as { cliffs?: unknown[] }).cliffs)) {
          setTvlCliffAlerts((val as { cliffs: Array<{ name: string; tvlUsd: number; change24hPct: number }> }).cliffs.slice(0, 4));
        } else if (Array.isArray(val)) {
          const list = val as Array<{ name?: string; chains?: string[]; category?: string; tvl?: number; change_1d?: number | null }>;
          const cliffs = list
            .filter(
              (p) =>
                Array.isArray(p.chains) &&
                p.chains.includes('Sui') &&
                (p.category === 'Lending' || p.category === 'CDP' || p.category === 'Dexs') &&
                Number(p.tvl ?? 0) >= 250_000 &&
                typeof p.change_1d === 'number' &&
                p.change_1d <= -25,
            )
            .sort((a, b) => Number(a.change_1d ?? 0) - Number(b.change_1d ?? 0))
            .slice(0, 4)
            .map((p) => ({
              name: String(p.name ?? 'Sui Protocol'),
              tvlUsd: Number(p.tvl ?? 0),
              change24hPct: Number(p.change_1d ?? 0),
            }));
          setTvlCliffAlerts(cliffs);
        }
      }

      if (aftermathRes.status === 'fulfilled' && Array.isArray(aftermathRes.value?.markets)) {
        const all = aftermathRes.value.markets;
        setAftermathTotalMarkets(all.length);
        const parsed = all
          .map((m) => {
            const rawM = m as {
              marketParams?: { baseAssetSymbol?: string; marginRatioInitial?: number; marginRatioMaintenance?: number; fundingFrequencyMs?: string | number };
              marketState?: { openInterest?: number };
              indexPrice?: number;
              estimatedFundingRate?: number;
            };
            const sym = String(rawM.marketParams?.baseAssetSymbol ?? '').trim();
            const px = Number(rawM.indexPrice ?? 0) || 0;
            const oiBase = Number(rawM.marketState?.openInterest ?? 0) || 0;
            const initMargin = Number(rawM.marketParams?.marginRatioInitial ?? 0) || 0;
            const maintMargin = Number(rawM.marketParams?.marginRatioMaintenance ?? 0) || 0;
            const rawFreq = rawM.marketParams?.fundingFrequencyMs;
            const parsedFreqMs =
              rawFreq !== undefined && rawFreq !== null
                ? Number(String(rawFreq).replace(/n$/i, ''))
                : Number.NaN;
            const hasValidFreq = Number.isFinite(parsedFreqMs) && parsedFreqMs > 0;
            const fundingHours = hasValidFreq ? Math.max(0.25, parsedFreqMs / 3_600_000) : null;
            const estFunding = Number(rawM.estimatedFundingRate);
            const fundingPctHr =
              fundingHours !== null && Number.isFinite(estFunding)
                ? (estFunding * 100) / fundingHours
                : null;
            return {
              symbol: sym,
              indexPrice: px,
              openInterestUsd: oiBase * px,
              fundingPctHr,
              fundingHours,
              maxLeverage: initMargin > 0 ? Math.round(1 / initMargin) : 0,
              maintMarginPct: maintMargin * 100,
            };
          })
          .filter((m) => Boolean(m.symbol) && m.indexPrice > 0)
          .sort((a, b) => b.openInterestUsd - a.openInterestUsd)
          .slice(0, 10);
        setAftermathPerps(parsed);
      }

      if (marginRes.status === 'rejected' && scallopRes.status === 'rejected' && naviRes.status === 'rejected') {
        setError('Live margin and lending feeds did not respond right now.');
      } else {
        setUpdatedAt(new Date().toLocaleTimeString());
      }
    } finally {
      setBusy(false);
    }
  }, []);

  React.useEffect(() => {
    void refresh();
    const id = window.setInterval(() => {
      if (typeof document !== 'undefined' && document.hidden) return;
      void refresh();
    }, 30_000);
    return () => window.clearInterval(id);
  }, [refresh]);

  React.useEffect(() => {
    let active = true;
    fetch(`/api/edge/intel/oi-history?pair=${encodeURIComponent(selectedPair)}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((j: { storage?: string; points?: Array<{ tsIso: string; longDebtUsd: number; shortDebtUsd: number; positionCount: number }> } | null) => {
        if (!active || !j) return;
        setOiHistoryStorage(j.storage ?? 'unbound');
        setOiHistoryPoints(Array.isArray(j.points) ? j.points : []);
      })
      .catch(() => {
        if (active) setOiHistoryPoints([]);
      });
    return () => {
      active = false;
    };
  }, [selectedPair]);

  React.useEffect(() => {
    let active = true;
    void fetchDeepBookOnChainLiquidationRatioLive(selectedPair, 'mainnet').then((res) => {
      if (!active) return;
      setOnChainRLiq(res);
      setRLiq(res.ratio);
    });
    return () => {
      active = false;
    };
  }, [selectedPair]);

  // Dynamically surface ALL DeepBook pools that actually hold isolated margin positions
  const poolNameById = React.useMemo(() => {
    const out: Record<string, string> = {};
    for (const [name, id] of Object.entries(poolIdByName)) out[id] = name;
    return out;
  }, [poolIdByName]);

  const activeMarginPairs = React.useMemo(() => {
    const counts = new Map<string, number>();
    for (const s of marginStates) {
      const name = poolNameById[s.poolId];
      if (name) counts.set(name, (counts.get(name) ?? 0) + 1);
    }
    const dynamic = Array.from(counts.entries())
      .sort((a, b) => b[1] - a[1])
      .map(([name, count]) => ({ name, count }));
    if (dynamic.length > 0) return dynamic.slice(0, 8);
    return DEFAULT_MARGIN_PAIRS.map((name) => ({ name, count: 0 }));
  }, [marginStates, poolNameById]);

  const activePoolId = poolIdByName[selectedPair] ?? '';
  const activeSpot = spotPriceByPair[selectedPair] ?? 0;
  const activeQuoteSym = selectedPair.split('_')[1]?.toUpperCase() ?? 'USDC';
  const activeQuotePriceUsd =
    activeQuoteSym === 'SUI'
      ? (spotPriceByPair['SUI_USDC'] ?? 0)
      : ['USDC', 'USDT', 'BUCK', 'AUSD', 'USDSUI'].includes(activeQuoteSym)
        ? 1
        : 0;
  // Never display ALL margin pairs under a single pair heading while poolIdByName is still loading.
  const pairStates = React.useMemo(
    () => (activePoolId ? marginStates.filter((m) => m.poolId === activePoolId) : []),
    [marginStates, activePoolId],
  );

  const activeQuotePriceValid = Number.isFinite(activeQuotePriceUsd) && activeQuotePriceUsd > 0;

  const liqModel = React.useMemo(
    () =>
      activeQuotePriceValid
        ? computeMarginLiquidationLevels(pairStates, {
            liquidationRiskRatio: rLiq,
            quotePriceUsd: activeQuotePriceUsd,
            spotPriceUsd: activeSpot,
            minNotionalUsd: 5,
          })
        : {
            points: [],
            buckets: [],
            longNotionalUsd: 0,
            shortNotionalUsd: 0,
            longCount: 0,
            shortCount: 0,
          },
    [pairStates, rLiq, activeSpot, activeQuotePriceUsd, activeQuotePriceValid],
  );

  // Scope primary chart bars to ±85% of spot so extreme over-collateralized test positions (e.g. +2912%) don't squash real risk clusters
  const { inRangeBuckets, outOfRangeBuckets } = React.useMemo(() => {
    if (activeSpot <= 0) return { inRangeBuckets: liqModel.buckets, outOfRangeBuckets: [] };
    const inR: typeof liqModel.buckets = [];
    const outR: typeof liqModel.buckets = [];
    for (const b of liqModel.buckets) {
      const dist = Math.abs((b.priceLevel - activeSpot) / activeSpot);
      if (dist <= 0.85) inR.push(b);
      else outR.push(b);
    }
    return { inRangeBuckets: inR, outOfRangeBuckets: outR };
  }, [liqModel.buckets, activeSpot]);

  const displayedBuckets = showFullRange ? liqModel.buckets : inRangeBuckets;
  const maxBucketUsd = Math.max(1, ...displayedBuckets.map((b) => b.totalNotionalUsd));

  return (
    <div className="space-y-4">
      {/* Header Controls + Honest Provenance Strip */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5">
          {activeMarginPairs.map(({ name: pair, count }) => {
            const active = selectedPair === pair;
            return (
              <button
                key={pair}
                type="button"
                onClick={() => setSelectedPair(pair)}
                className="tabular-mono inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-[11px] font-medium transition"
                style={
                  active
                    ? { background: 'var(--btn-bg)', color: 'var(--btn-fg)' }
                    : { background: 'var(--surface-inset)', border: '1px solid var(--line)', color: 'var(--text-secondary)' }
                }
              >
                <span>{pair.replace('_', '/')}</span>
                {count > 0 && <span className="opacity-70 text-[10px]">{count}</span>}
              </button>
            );
          })}
        </div>

        <button
          type="button"
          disabled={busy}
          onClick={() => void refresh()}
          className="btn-secondary inline-flex h-8 items-center gap-1.5 rounded-full px-3 text-[11px] font-medium"
        >
          <RefreshCw className={`h-3 w-3 ${busy ? 'animate-spin' : ''}`} />
          {updatedAt ? `Updated ${updatedAt}` : 'Refresh'}
        </button>
      </div>

      <div
        className="flex flex-wrap items-center justify-between gap-3 rounded-lg px-3.5 py-2.5 text-[11px]"
        style={{ background: 'var(--surface-inset)', border: '1px solid var(--line)' }}
      >
        <div className="flex flex-wrap items-center gap-2">
          <span
            className="rounded px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide"
            style={{ background: 'rgba(56,189,248,0.12)', color: 'var(--accent)', border: '1px solid rgba(56,189,248,0.3)' }}
          >
            Reconstructed open positions
          </span>
          <span
            className="rounded px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide"
            style={{ background: 'rgba(217,155,38,0.12)', color: 'var(--warn)', border: '1px solid rgba(217,155,38,0.3)' }}
          >
            Estimated liq level
          </span>
          <span style={{ color: 'var(--text-muted)' }}>
            {oiHistoryPoints.length > 0
              ? `Rolling OI history: ${oiHistoryPoints.length} KV snapshot(s)`
              : oiHistoryStorage === 'kv_backed'
                ? 'Live Mainnet state · KV Cron accumulating 15m OI snapshots.'
                : 'Live Mainnet state (bind GLACIER_KV + 15m Cron to record 24h OI history).'}
          </span>
        </div>

        <label className="tabular-mono flex flex-wrap items-center gap-2 text-[11px]" style={{ color: 'var(--text-primary)' }} title="Stress-test override around DeepBook v3 on-chain MarginRegistry liquidation risk ratio.">
          <span style={{ color: 'var(--text-muted)' }}>
            What-If R_liq
            {onChainRLiq?.source === 'onchain_margin_registry'
              ? ` (on-chain ${onChainRLiq.ratio.toFixed(2)}×)`
              : ''}
          </span>
          <input
            type="range"
            min={1.05}
            max={1.2}
            step={0.01}
            value={rLiq}
            onChange={(e) => setRLiq(Number(e.target.value))}
            aria-label="What-if liquidation risk ratio override"
            className="w-24 accent-[var(--accent)]"
          />
          <strong>{rLiq.toFixed(2)}×</strong>
          {onChainRLiq && Math.abs(rLiq - onChainRLiq.ratio) > 0.001 && (
            <button
              type="button"
              onClick={() => setRLiq(onChainRLiq.ratio)}
              className="rounded px-1.5 py-0.5 text-[9.5px] underline"
              style={{ color: 'var(--accent)' }}
            >
              Reset
            </button>
          )}
        </label>
      </div>

      {error && (
        <div
          className="flex items-center gap-2 rounded-lg px-3 py-2 text-xs"
          style={{ background: 'rgba(217,90,102,0.1)', color: 'var(--danger)', border: '1px solid rgba(217,90,102,0.3)' }}
        >
          <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {tvlCliffAlerts.length > 0 && (
        <div
          className="space-y-1 rounded-lg px-3.5 py-2.5 text-xs"
          style={{ background: 'rgba(217,90,102,0.10)', border: '1px solid rgba(217,90,102,0.36)', color: 'var(--danger)' }}
        >
          <div className="flex items-center gap-1.5 font-semibold">
            <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
            Active 24h TVL Cliff Alert (DefiLlama Live — Possible Drain Risk)
          </div>
          <p className="text-[11px]" style={{ color: 'var(--text-primary)' }}>
            {tvlCliffAlerts.map((c) => `${c.name} (${c.change24hPct.toFixed(1)}% · ${formatUsdCompact(c.tvlUsd)} left)`).join(' · ')}
          </p>
        </div>
      )}

      {/* Suilend (#1 Sui Lending) — Direct Sui GraphQL + DefiLlama Keyless Snapshot */}
      {suilendInfo && suilendInfo.tvlUsd > 0 && (
        <div
          className="flex flex-wrap items-center justify-between gap-3 rounded-lg px-4 py-3 text-xs"
          style={{ background: 'var(--bg)', border: '1px solid var(--line)' }}
        >
          <div className="space-y-0.5">
            <div className="flex items-center gap-2">
              <strong style={{ color: 'var(--text-primary)' }}>Suilend (#1 Sui Lending)</strong>
              <span className="rounded px-1.5 py-0.5 text-[9.5px] font-semibold" style={{ background: 'var(--accent-soft)', color: 'var(--accent)' }}>
                {suilendInfo.onChainPackageLive ? 'Sui GraphQL Core Verified' : 'DefiLlama Live'}
              </span>
            </div>
            <p className="text-[10.5px]" style={{ color: 'var(--text-muted)' }}>
              Direct on-chain package + keyless DefiLlama TVL feed (public Suilend REST returns 403 RBAC).
            </p>
          </div>
          <div className="tabular-mono flex flex-wrap items-center gap-5 text-[11.5px]">
            <span>
              <span style={{ color: 'var(--text-muted)' }}>TVL </span>
              <strong style={{ color: 'var(--text-primary)' }}>{formatUsdCompact(suilendInfo.tvlUsd)}</strong>
            </span>
            {suilendInfo.borrowedUsd > 0 && (
              <span>
                <span style={{ color: 'var(--text-muted)' }}>Borrowed </span>
                <strong style={{ color: 'var(--warn)' }}>{formatUsdCompact(suilendInfo.borrowedUsd)}</strong>
              </span>
            )}
            {suilendInfo.change24hPct !== null && (
              <span style={{ color: suilendInfo.change24hPct >= 0 ? 'var(--ok)' : suilendInfo.change24hPct <= -20 ? 'var(--danger)' : 'var(--warn)' }}>
                24h {suilendInfo.change24hPct >= 0 ? '+' : ''}{suilendInfo.change24hPct.toFixed(1)}%
              </span>
            )}
          </div>
        </div>
      )}

      {/* Summary Strip */}
      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
        <div className="rounded-lg p-3" style={{ background: 'var(--bg)', border: '1px solid var(--line)' }}>
          <span className="block text-[10px] uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>Positions Loaded</span>
          <strong className="tabular-mono text-sm" style={{ color: 'var(--text-primary)' }}>{marginStates.length.toLocaleString()}</strong>
          <span className="block text-[10px]" style={{ color: 'var(--text-muted)' }}>{pairStates.length} in {selectedPair.replace('_', '/')}</span>
        </div>
        <div className="rounded-lg p-3" style={{ background: 'var(--bg)', border: '1px solid var(--line)' }}>
          <span className="block text-[10px] uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>Spot Mid</span>
          <strong className="tabular-mono text-sm" style={{ color: 'var(--text-primary)' }}>
            {activeSpot > 0 ? formatTokenPriceUsd(activeSpot) : '—'}
          </strong>
          <span className="block text-[10px]" style={{ color: 'var(--text-muted)' }}>DeepBook v3</span>
        </div>
        <div className="rounded-lg p-3" style={{ background: 'var(--bg)', border: '1px solid var(--line)' }}>
          <span className="block text-[10px] uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>Long Debt at Risk</span>
          <strong className="tabular-mono text-sm" style={{ color: 'var(--ok)' }}>{formatUsdCompact(liqModel.longNotionalUsd)}</strong>
          <span className="block text-[10px]" style={{ color: 'var(--text-muted)' }}>{liqModel.longCount} long position(s)</span>
        </div>
        <div className="rounded-lg p-3" style={{ background: 'var(--bg)', border: '1px solid var(--line)' }}>
          <span className="block text-[10px] uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>Short Debt at Risk</span>
          <strong className="tabular-mono text-sm" style={{ color: 'var(--danger)' }}>{formatUsdCompact(liqModel.shortNotionalUsd)}</strong>
          <span className="block text-[10px]" style={{ color: 'var(--text-muted)' }}>{liqModel.shortCount} short position(s)</span>
        </div>
      </div>

      {/* Liquidation Walls */}
      <div className="rounded-lg p-4" style={{ background: 'var(--bg)', border: '1px solid var(--line)' }}>
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h4 className="inline-flex items-center gap-1.5 text-xs font-semibold" style={{ color: 'var(--text-primary)' }}>
            <Layers className="h-3.5 w-3.5" style={{ color: 'var(--accent)' }} />
            Estimated Liquidation Clusters ({selectedPair.replace('_', '/')})
          </h4>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setShowFullRange((v) => !v)}
              className="rounded px-2 py-0.5 text-[10px] font-medium"
              style={{
                background: showFullRange ? 'var(--accent-soft)' : 'var(--surface-inset)',
                border: '1px solid var(--line)',
                color: showFullRange ? 'var(--accent)' : 'var(--text-secondary)',
              }}
            >
              {showFullRange ? 'Showing Full Range' : 'Show Full Range'}
            </button>
            <span className="tabular-mono text-[10px]" style={{ color: 'var(--text-muted)' }}>
              Top {Math.min(12, displayedBuckets.length)} · R_liq = {rLiq.toFixed(2)}×
            </span>
          </div>
        </div>

        {!activeQuotePriceValid ? (
          <p className="py-4 text-xs" style={{ color: 'var(--warn)' }}>
            Live USD price for quote asset ({activeQuoteSym}) is unavailable — USD liquidation levels are hidden instead of assuming $1.00.
          </p>
        ) : displayedBuckets.length === 0 ? (
          <p className="py-4 text-xs" style={{ color: 'var(--text-muted)' }}>
            {busy
              ? 'Loading live DeepBook isolated-margin states…'
              : outOfRangeBuckets.length > 0
                ? 'No liquidation clusters within ±85% of current spot price — click Show Full Range above.'
                : 'No non-dust leveraged positions matched this pair.'}
          </p>
        ) : (
          <div className="space-y-1.5">
            {displayedBuckets.slice(0, 12).map((b) => {
              const pct = Math.max(4, Math.min(100, (b.totalNotionalUsd / maxBucketUsd) * 100));
              const isLong = b.side === 'long';
              const distPct = activeSpot > 0 ? ((b.priceLevel - activeSpot) / activeSpot) * 100 : null;
              return (
                <div key={`${b.side}-${b.priceLevel}`} className="tabular-mono grid grid-cols-[76px_54px_1fr_84px_56px] items-center gap-2 text-[11px]">
                  <span className="font-semibold" style={{ color: 'var(--text-primary)' }}>
                    {formatTokenPriceUsd(b.priceLevel)}
                  </span>
                  <span className="text-[10px] font-medium uppercase" style={{ color: isLong ? 'var(--ok)' : 'var(--danger)' }}>
                    {b.side}
                  </span>
                  <div className="h-2.5 overflow-hidden rounded-full" style={{ background: 'var(--surface-inset)' }}>
                    <div
                      className="h-full rounded-full transition-all duration-300"
                      style={{
                        width: `${pct}%`,
                        background: isLong ? 'var(--ok)' : 'var(--danger)',
                        opacity: 0.78,
                      }}
                    />
                  </div>
                  <span className="text-right font-medium" style={{ color: 'var(--text-primary)' }}>
                    {formatUsdCompact(b.totalNotionalUsd)}
                  </span>
                  <span className="text-right text-[10px]" style={{ color: 'var(--text-muted)' }}>
                    {distPct !== null ? `${distPct >= 0 ? '+' : ''}${distPct.toFixed(0)}%` : `${b.positionCount}pos`}
                  </span>
                </div>
              );
            })}
          </div>
        )}
        {outOfRangeBuckets.length > 0 && (
          <details className="mt-3 border-t pt-2 text-[10.5px]" style={{ borderColor: 'var(--line)', color: 'var(--text-muted)' }}>
            <summary className="cursor-pointer hover:underline">
              Tail exposure outside ±85% spot window: {outOfRangeBuckets.reduce((a, b) => a + b.positionCount, 0)} position(s) ·{' '}
              {formatUsdCompact(outOfRangeBuckets.reduce((a, b) => a + b.totalNotionalUsd, 0))} across {outOfRangeBuckets.length} bucket(s)
            </summary>
            <div className="tabular-mono mt-1.5 space-y-1">
              {outOfRangeBuckets.slice(0, 6).map((b) => {
                const distPct = activeSpot > 0 ? ((b.priceLevel - activeSpot) / activeSpot) * 100 : null;
                return (
                  <div key={`far-${b.side}-${b.priceLevel}`} className="flex items-center justify-between gap-2">
                    <span>{b.side.toUpperCase()} · {formatTokenPriceUsd(b.priceLevel)} ({distPct !== null ? `${distPct >= 0 ? '+' : ''}${distPct.toFixed(0)}%` : ''})</span>
                    <span>{formatUsdCompact(b.totalNotionalUsd)} · {b.positionCount} pos</span>
                  </div>
                );
              })}
            </div>
          </details>
        )}
      </div>

      {/* Live Scallop Protocol + NAVI Lending Risk */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <div className="rounded-lg p-3.5" style={{ background: 'var(--bg)', border: '1px solid var(--line)' }}>
          <div className="mb-2 flex items-center justify-between gap-2">
            <h4 className="inline-flex items-center gap-1.5 text-xs font-semibold" style={{ color: 'var(--text-primary)' }}>
              <Activity className="h-3.5 w-3.5" style={{ color: 'var(--accent)' }} />
              Scallop Lending &amp; Borrow Risk
              <span className="rounded px-1.5 py-0.5 text-[9.5px] font-medium" style={{ background: 'var(--accent-soft)', color: 'var(--accent)' }}>
                {scallopSource === 'sui_graphql_onchain' ? 'On-Chain GraphQL' : scallopSource === 'defillama_fallback' ? 'DefiLlama' : 'Live'}
              </span>
            </h4>
            <span className="tabular-mono text-[10px]" style={{ color: 'var(--text-muted)' }}>
              {scallopTvlUsd > 0 ? `TVL ${formatUsdCompact(scallopTvlUsd)} · Util · APY` : 'Util · Borrow APY'}
            </span>
          </div>
          {scallopPools.length === 0 ? (
            scallopFallback ? (
              <div className="space-y-1.5 py-2 text-[11px]">
                <p style={{ color: 'var(--warn)' }}>
                  Scallop reserve API rate-limited (HTTP 429) — showing live DefiLlama aggregate fallback.
                </p>
                <div className="tabular-mono flex flex-wrap gap-4" style={{ color: 'var(--text-primary)' }}>
                  <span>TVL: <strong>{formatUsdCompact(scallopFallback.tvlUsd)}</strong></span>
                  {scallopFallback.borrowedUsd > 0 && (
                    <span>Borrowed: <strong>{formatUsdCompact(scallopFallback.borrowedUsd)}</strong></span>
                  )}
                </div>
              </div>
            ) : (
              <p className="py-3 text-[11px]" style={{ color: 'var(--text-muted)' }}>
                {busy ? 'Loading Scallop market risk…' : 'Scallop feed unavailable right now.'}
              </p>
            )
          ) : (
            <div className="divide-y" style={{ borderColor: 'var(--line)' }}>
              {scallopPools.slice(0, 8).map((m) => (
                <div key={m.coinType || m.symbol} className="tabular-mono grid grid-cols-[1fr_0.9fr_0.65fr_0.75fr] items-center gap-2 py-1.5 text-[11px]">
                  <span className="truncate font-medium" style={{ color: 'var(--text-primary)' }}>{m.symbol}</span>
                  <span className="text-right" style={{ color: 'var(--text-secondary)' }}>
                    {m.supplyUsd > 0 ? formatUsdCompact(m.supplyUsd) : '—'}
                  </span>
                  <span className="text-right" style={{ color: m.utilizationPct >= 80 ? 'var(--danger)' : m.utilizationPct >= 60 ? 'var(--warn)' : 'var(--ok)' }}>
                    {m.utilizationPct.toFixed(1)}%
                  </span>
                  <span className="text-right text-[10px]" style={{ color: 'var(--text-muted)' }}>
                    {m.borrowApyPct.toFixed(1)}% APR
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="rounded-lg p-3.5" style={{ background: 'var(--bg)', border: '1px solid var(--line)' }}>
          <div className="mb-2 flex items-center justify-between gap-2">
            <h4 className="text-xs font-semibold" style={{ color: 'var(--text-primary)' }}>
              NAVI Lending Thresholds (Live)
            </h4>
            <span className="text-[10px]" style={{ color: 'var(--text-muted)' }}>LTV · Liq Threshold</span>
          </div>
          {naviPools.length === 0 ? (
            <p className="py-3 text-[11px]" style={{ color: 'var(--text-muted)' }}>
              {busy ? 'Loading NAVI reserve parameters…' : 'NAVI reserve feed unavailable.'}
            </p>
          ) : (
            <div className="divide-y" style={{ borderColor: 'var(--line)' }}>
              {naviPools.slice(0, 8).map((p) => (
                <div key={p.coinType} className="tabular-mono grid grid-cols-[1fr_0.8fr_0.65fr_0.65fr_0.75fr] items-center gap-1.5 py-1.5 text-[11px]">
                  <span className="truncate font-medium" style={{ color: 'var(--text-primary)' }}>{p.symbol}</span>
                  <span className="text-right" style={{ color: 'var(--text-primary)' }}>
                    {p.totalSupplyUsd > 0 ? formatUsdCompact(p.totalSupplyUsd) : '—'}
                  </span>
                  <span className="text-right" style={{ color: 'var(--text-secondary)' }}>
                    LTV {(p.ltv > 1 ? p.ltv : p.ltv * 100).toFixed(0)}%
                  </span>
                  <span className="text-right" style={{ color: 'var(--warn)' }}>
                    LT {(p.liquidationThreshold > 1 ? p.liquidationThreshold : p.liquidationThreshold * 100).toFixed(0)}%
                  </span>
                  <span className="text-right text-[10px]" style={{ color: 'var(--text-muted)' }}>
                    +{(p.liquidationBonus > 1 ? p.liquidationBonus : p.liquidationBonus * 100).toFixed(0)}%
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Live Aftermath Perpetuals Risk Feed (Worker Edge Proxy — HTTP 200 live) */}
      <div className="rounded-lg p-3.5" style={{ background: 'var(--bg)', border: '1px solid var(--line)' }}>
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
          <h4 className="inline-flex items-center gap-1.5 text-xs font-semibold" style={{ color: 'var(--text-primary)' }}>
            <Layers className="h-3.5 w-3.5" style={{ color: 'var(--accent)' }} />
            Aftermath Perps Markets (Live · {aftermathTotalMarkets || '—'} Listed)
          </h4>
          <span className="tabular-mono text-[10px]" style={{ color: 'var(--text-muted)' }}>
            Top by OI · Index · Est Funding/hr · Max Lev
          </span>
        </div>
        {aftermathPerps.length === 0 ? (
          <p className="py-3 text-[11px]" style={{ color: 'var(--text-muted)' }}>
            {busy ? 'Loading live Aftermath Perps markets…' : 'Aftermath Perps feed unavailable right now.'}
          </p>
        ) : (
          <div className="divide-y" style={{ borderColor: 'var(--line)' }}>
            {aftermathPerps.map((m) => (
              <div key={m.symbol} className="tabular-mono grid grid-cols-[1fr_0.85fr_0.85fr_0.8fr_0.75fr] items-center gap-2 py-1.5 text-[11px]">
                <span className="truncate font-medium" style={{ color: 'var(--text-primary)' }}>{m.symbol}</span>
                <span className="text-right" style={{ color: 'var(--text-secondary)' }}>
                  {formatTokenPriceUsd(m.indexPrice)}
                </span>
                <span className="text-right" style={{ color: 'var(--text-primary)' }}>
                  {m.openInterestUsd > 0 ? formatUsdCompact(m.openInterestUsd) : '—'}
                </span>
                <span className="text-right text-[10px]" style={{ color: m.fundingPctHr === null ? 'var(--text-muted)' : m.fundingPctHr > 0 ? 'var(--ok)' : m.fundingPctHr < 0 ? 'var(--danger)' : 'var(--text-muted)' }}>
                  {m.fundingPctHr === null ? '—' : `${m.fundingPctHr >= 0 ? '+' : ''}${m.fundingPctHr.toFixed(4)}%`}
                </span>
                <span className="text-right text-[10px]" style={{ color: 'var(--text-muted)' }}>
                  {m.maxLeverage > 0 ? `${m.maxLeverage}x` : '—'} / {m.maintMarginPct.toFixed(1)}%
                </span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
