import React from 'react';
import { Activity, AlertTriangle, Layers, RefreshCw } from 'lucide-react';
import {
  computeMarginLiquidationLevels,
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

type FeedFetchResult<T> = {
  data: T;
  stale: boolean;
  asOfIso: string | null;
  rateLimited: boolean;
  usedBackup: boolean;
};

function formatCachedAgeShort(iso?: string | null): string | null {
  if (!iso) return null;
  const ts = Date.parse(iso);
  if (!Number.isFinite(ts) || ts <= 0) return null;
  const sec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (sec < 60) return `${sec}s ago`;
  const mins = Math.floor(sec / 60);
  if (mins < 60) return `${mins}m ago`;
  return `${Math.floor(mins / 60)}h ago`;
}

async function fetchJsonWithEdgeFallback<T>(edgePath: string, directUrl: string, init?: RequestInit): Promise<FeedFetchResult<T>> {
  let edgeRateLimited = false;
  try {
    const r = await fetch(edgePath, init);
    if (r.status === 429) {
      edgeRateLimited = true;
    } else if (r.ok) {
      const data = (await r.json()) as T;
      const bodyRec = data && typeof data === 'object' ? (data as Record<string, unknown>) : null;
      return {
        data,
        stale: r.headers.get('X-Glacier-Stale') === '1' || bodyRec?.stale === true,
        asOfIso: r.headers.get('X-Glacier-As-Of') || (typeof bodyRec?.asOfIso === 'string' ? bodyRec.asOfIso : null),
        rateLimited: bodyRec?.rateLimited === true,
        usedBackup: false,
      };
    }
  } catch {
    // Dev server without Worker proxy falls back directly to public HTTPS endpoint
  }
  if (edgeRateLimited) {
    throw new Error('HTTP 429 rate-limited');
  }
  const res = await fetch(directUrl, init);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return {
    data: (await res.json()) as T,
    stale: false,
    asOfIso: new Date().toISOString(),
    rateLimited: false,
    usedBackup: true,
  };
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
  const [anyRateLimited, setAnyRateLimited] = React.useState<boolean>(false);
  const [staleFeeds, setStaleFeeds] = React.useState<Array<{ label: string; asOfIso: string | null }>>([]);
  const [backupFeeds, setBackupFeeds] = React.useState<string[]>([]);
  const [marginStatus, setMarginStatus] = React.useState<'idle' | 'ok' | 'rate_limited' | 'error'>('idle');
  const [naviStatus, setNaviStatus] = React.useState<'idle' | 'ok' | 'rate_limited' | 'error'>('idle');
  const [aftermathStatus, setAftermathStatus] = React.useState<'idle' | 'ok' | 'rate_limited' | 'error'>('idle');
  const [scallopRateLimited, setScallopRateLimited] = React.useState<boolean>(false);
  const [scallopStaleIso, setScallopStaleIso] = React.useState<string | null>(null);
  const refreshSeqRef = React.useRef<number>(0);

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
    const seq = ++refreshSeqRef.current;
    setBusy(true);
    setError(null);
    const nextStale: Array<{ label: string; asOfIso: string | null }> = [];
    const nextBackup: string[] = [];
    let rlHit = false;
    try {
      const [poolsRaw, marginRes, scallopRes, naviRes, summaryRes, suilendEdgeRes, tvlCliffsEdgeRes, aftermathRes] = await Promise.allSettled([
        fetchDeepBookPoolsLive('mainnet'),
        fetchJsonWithEdgeFallback<unknown>(
          '/api/edge/intel/deepbook-margin?maxRiskRatio=100',
          'https://deepbook-indexer.mainnet.mystenlabs.com/margin_manager_states?max_risk_ratio=100',
        ),
        fetch('/api/edge/intel/scallop-market').then(async (r) => {
          const hdrStale = r.headers.get('X-Glacier-Stale') === '1';
          const hdrAsOf = r.headers.get('X-Glacier-As-Of');
          const json = (await r.json().catch(() => ({}))) as Record<string, unknown>;
          if (r.status === 429 || json.rateLimited) {
            return { rateLimited: true, fallback: json.fallback ?? null, stale: hdrStale, asOfIso: hdrAsOf };
          }
          if (!r.ok) throw new Error(`HTTP ${r.status}`);
          return { ...json, stale: hdrStale || json.stale === true, asOfIso: hdrAsOf || (typeof json.asOfIso === 'string' ? json.asOfIso : null) };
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
          const hdrStale = r.headers.get('X-Glacier-Stale') === '1';
          const hdrAsOf = r.headers.get('X-Glacier-As-Of');
          if (!r.ok) throw new Error(`HTTP ${r.status}`);
          const data = (await r.json()) as {
            markets?: Array<{
              marketParams?: { baseAssetSymbol?: string; marginRatioInitial?: number; marginRatioMaintenance?: number };
              marketState?: { openInterest?: number };
              indexPrice?: number;
              estimatedFundingRate?: number;
            }>;
          };
          return { data, stale: hdrStale, asOfIso: hdrAsOf };
        }),
      ]);
      if (refreshSeqRef.current !== seq) return;

      if (poolsRaw.status === 'fulfilled') {
        const map: Record<string, string> = {};
        for (const p of poolsRaw.value) {
          map[p.pool_name] = p.pool_id;
        }
        setPoolIdByName(map);
      }

      if (summaryRes.status === 'fulfilled' && Array.isArray(summaryRes.value.data)) {
        if (summaryRes.value.stale) nextStale.push({ label: 'DeepBook summary', asOfIso: summaryRes.value.asOfIso });
        if (summaryRes.value.usedBackup) nextBackup.push('DeepBook summary');
        const spots: Record<string, number> = {};
        for (const s of summaryRes.value.data) {
          if (s.trading_pairs && Number(s.last_price) > 0) {
            spots[s.trading_pairs] = Number(s.last_price);
          }
        }
        setSpotPriceByPair(spots);
      }

      if (marginRes.status === 'fulfilled') {
        if (marginRes.value.stale) nextStale.push({ label: 'Margin', asOfIso: marginRes.value.asOfIso });
        if (marginRes.value.usedBackup) nextBackup.push('DeepBook margin');
        const val = marginRes.value.data;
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
        setMarginStatus('ok');
      } else {
        const isRl = /429|rate.?limit/i.test(String(marginRes.reason ?? ''));
        if (isRl) rlHit = true;
        setMarginStatus(isRl ? 'rate_limited' : 'error');
      }

      if (scallopRes.status === 'fulfilled') {
        const sVal = scallopRes.value as {
          rateLimited?: boolean;
          source?: string;
          stale?: boolean;
          asOfIso?: string | null;
          fallback?: { tvlUsd?: number; borrowedUsd?: number } | null;
        };
        if (sVal?.stale) {
          setScallopStaleIso(sVal.asOfIso ?? null);
          nextStale.push({ label: 'Scallop', asOfIso: sVal.asOfIso ?? null });
        } else {
          setScallopStaleIso(null);
        }
        if (sVal?.rateLimited) {
          rlHit = true;
          setScallopRateLimited(true);
          setScallopPools([]);
          setScallopSource('defillama_fallback');
          const fbTvl = Number(sVal.fallback?.tvlUsd ?? 0) || 0;
          const fbBorrow = Number(sVal.fallback?.borrowedUsd ?? 0) || 0;
          if (fbTvl > 0) {
            setScallopTvlUsd(fbTvl);
            setScallopFallback({ tvlUsd: fbTvl, borrowedUsd: fbBorrow });
            nextBackup.push('Scallop (DefiLlama)');
          } else {
            setScallopFallback(null);
          }
        } else {
          setScallopRateLimited(false);
          const parsed = parseScallopMarketRisk(scallopRes.value);
          setScallopPools(parsed.pools);
          setScallopTvlUsd(parsed.totalTvlUsd);
          setScallopSource(typeof sVal?.source === 'string' ? sVal.source : 'scallop_rest');
          setScallopFallback(null);
        }
      } else {
        const isRl = /429|rate.?limit/i.test(String(scallopRes.reason ?? ''));
        if (isRl) {
          rlHit = true;
          setScallopRateLimited(true);
        }
      }

      if (naviRes.status === 'fulfilled') {
        if (naviRes.value.stale) nextStale.push({ label: 'NAVI', asOfIso: naviRes.value.asOfIso });
        if (naviRes.value.usedBackup) nextBackup.push('NAVI');
        setNaviPools(
          parseNaviPoolsRisk(naviRes.value.data)
            .filter((p) => p.totalSupplyUsd > 0 || p.totalSupply > 0 || p.ltv > 0)
            .sort((a, b) => {
              const aSup = a.totalSupplyUsd > 0 ? a.totalSupplyUsd : null;
              const bSup = b.totalSupplyUsd > 0 ? b.totalSupplyUsd : null;
              if (aSup !== null && bSup !== null && bSup !== aSup) return bSup - aSup;
              if (aSup !== null && bSup === null) return -1;
              if (aSup === null && bSup !== null) return 1;
              return b.totalSupply - a.totalSupply;
            }),
        );
        setNaviStatus('ok');
      } else {
        const isRl = /429|rate.?limit/i.test(String(naviRes.reason ?? ''));
        if (isRl) rlHit = true;
        setNaviStatus(isRl ? 'rate_limited' : 'error');
      }

      if (suilendEdgeRes.status === 'fulfilled') {
        if (suilendEdgeRes.value.stale) nextStale.push({ label: 'Suilend', asOfIso: suilendEdgeRes.value.asOfIso });
        if (suilendEdgeRes.value.usedBackup) nextBackup.push('Suilend');
        const d = suilendEdgeRes.value.data;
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
        const val = tvlCliffsEdgeRes.value.data as unknown;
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

      if (aftermathRes.status === 'fulfilled' && Array.isArray(aftermathRes.value.data?.markets)) {
        if (aftermathRes.value.stale) nextStale.push({ label: 'Aftermath Perps', asOfIso: aftermathRes.value.asOfIso });
        const all = aftermathRes.value.data.markets;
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
          .sort((a, b) => {
            const aOi = a.openInterestUsd > 0 ? a.openInterestUsd : null;
            const bOi = b.openInterestUsd > 0 ? b.openInterestUsd : null;
            if (aOi !== null && bOi !== null) return bOi - aOi;
            if (aOi !== null) return -1;
            if (bOi !== null) return 1;
            return a.symbol.localeCompare(b.symbol);
          })
          .slice(0, 10);
        setAftermathPerps(parsed);
        setAftermathStatus('ok');
      } else if (aftermathRes.status === 'rejected') {
        const isRl = /429|rate.?limit/i.test(String(aftermathRes.reason ?? ''));
        if (isRl) rlHit = true;
        setAftermathStatus(isRl ? 'rate_limited' : 'error');
      }

      setAnyRateLimited(rlHit);
      setStaleFeeds(nextStale);
      setBackupFeeds(nextBackup);

      if (marginRes.status === 'rejected' && scallopRes.status === 'rejected' && naviRes.status === 'rejected') {
        setError(rlHit ? 'Upstream feed throttled — click Refresh to reload.' : 'Live margin and lending feeds did not respond right now.');
      } else {
        setUpdatedAt(new Date().toLocaleTimeString());
      }
    } finally {
      if (refreshSeqRef.current === seq) setBusy(false);
    }
  }, []);

  React.useEffect(() => {
    void refresh();
    return () => {
      refreshSeqRef.current += 1;
    };
  }, [refresh]);

  React.useEffect(() => {
    const id = window.setInterval(() => {
      if (typeof document !== 'undefined' && document.hidden) return;
      void refresh();
    }, anyRateLimited ? 60_000 : 30_000);
    return () => window.clearInterval(id);
  }, [refresh, anyRateLimited]);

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
              ? `Rolling OI history: ${oiHistoryPoints.length} snapshot(s)`
              : oiHistoryStorage === 'kv_backed'
                ? 'Live Mainnet state · 15m OI history is accumulating.'
                : 'Live Mainnet state · 24h OI history activates once KV snapshots are configured.'}
          </span>
        </div>

        <label className="tabular-mono flex flex-wrap items-center gap-2 text-[11px]" style={{ color: 'var(--text-primary)' }} title="Stress-test override around DeepBook v3 on-chain MarginRegistry liquidation risk ratio.">
          <span style={{ color: 'var(--text-muted)' }}>
            Stress-test R_liq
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

      {(staleFeeds.length > 0 || backupFeeds.length > 0 || anyRateLimited) && (
        <div
          className="flex flex-wrap items-center gap-2 rounded-lg px-3 py-2 text-[11px]"
          style={{ background: 'var(--warn-bg)', color: 'var(--warn)', border: '1px solid var(--line)' }}
        >
          {anyRateLimited && <span className="font-semibold">Upstream feed throttled — click Refresh to reload.</span>}
          {staleFeeds.map((s) => {
            const age = formatCachedAgeShort(s.asOfIso);
            return (
              <span key={s.label} className="rounded px-1.5 py-0.5 text-[10px]" style={{ background: 'var(--bg)', border: '1px solid var(--line)' }}>
                {s.label}: Stale{age ? ` (cached ${age})` : ''}
              </span>
            );
          })}
          {backupFeeds.length > 0 && (
            <span className="rounded px-1.5 py-0.5 text-[10px]" style={{ background: 'var(--accent-soft)', color: 'var(--accent)' }}>
              Backup source active: {backupFeeds.join(', ')}
            </span>
          )}
        </div>
      )}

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
              On-chain Sui package check + DefiLlama TVL (Suilend’s public API is restricted).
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
          <strong className="tabular-mono text-sm" style={{ color: marginStatus === 'ok' ? 'var(--text-primary)' : 'var(--text-muted)' }}>
            {marginStatus === 'ok' ? marginStates.length.toLocaleString() : marginStatus === 'rate_limited' ? 'Limit' : '—'}
          </strong>
          <span className="block text-[10px]" style={{ color: 'var(--text-muted)' }}>
            {marginStatus === 'ok' ? `${pairStates.length} in ${selectedPair.replace('_', '/')}` : marginStatus === 'rate_limited' ? 'Rate-limited' : busy ? 'Loading…' : 'Unavailable'}
          </span>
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
          <strong className="tabular-mono text-sm" style={{ color: marginStatus === 'ok' && activeQuotePriceValid ? 'var(--ok)' : 'var(--text-muted)' }}>
            {marginStatus === 'ok' && activeQuotePriceValid ? formatUsdCompact(liqModel.longNotionalUsd) : '—'}
          </strong>
          <span className="block text-[10px]" style={{ color: 'var(--text-muted)' }}>
            {marginStatus === 'ok' && activeQuotePriceValid ? `${liqModel.longCount} long position(s)` : 'Awaiting live data'}
          </span>
        </div>
        <div className="rounded-lg p-3" style={{ background: 'var(--bg)', border: '1px solid var(--line)' }}>
          <span className="block text-[10px] uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>Short Debt at Risk</span>
          <strong className="tabular-mono text-sm" style={{ color: marginStatus === 'ok' && activeQuotePriceValid ? 'var(--danger)' : 'var(--text-muted)' }}>
            {marginStatus === 'ok' && activeQuotePriceValid ? formatUsdCompact(liqModel.shortNotionalUsd) : '—'}
          </strong>
          <span className="block text-[10px]" style={{ color: 'var(--text-muted)' }}>
            {marginStatus === 'ok' && activeQuotePriceValid ? `${liqModel.shortCount} short position(s)` : 'Awaiting live data'}
          </span>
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
          <div className="space-y-2 sm:space-y-1.5">
            {displayedBuckets.slice(0, 12).map((b) => {
              const pct = Math.max(4, Math.min(100, (b.totalNotionalUsd / maxBucketUsd) * 100));
              const isLong = b.side === 'long';
              const distPct = activeSpot > 0 ? ((b.priceLevel - activeSpot) / activeSpot) * 100 : null;
              return (
                <div
                  key={`${b.side}-${b.priceLevel}`}
                  className="tabular-mono flex flex-col gap-1 text-[11px] sm:grid sm:grid-cols-[76px_54px_1fr_84px_56px] sm:items-center sm:gap-2"
                >
                  <div className="flex items-center justify-between gap-2 sm:contents">
                    <div className="flex items-center gap-2 sm:contents">
                      <span className="font-semibold" style={{ color: 'var(--text-primary)' }}>
                        {formatTokenPriceUsd(b.priceLevel)}
                      </span>
                      <span className="text-[10px] font-medium uppercase" style={{ color: isLong ? 'var(--ok)' : 'var(--danger)' }}>
                        {b.side}
                      </span>
                    </div>
                    <div className="flex items-center gap-2 sm:hidden">
                      <span className="font-medium" style={{ color: 'var(--text-primary)' }}>
                        {formatUsdCompact(b.totalNotionalUsd)}
                      </span>
                      <span className="min-w-[36px] text-right text-[10px]" style={{ color: 'var(--text-muted)' }}>
                        {distPct !== null ? `${distPct >= 0 ? '+' : ''}${distPct.toFixed(0)}%` : `${b.positionCount}pos`}
                      </span>
                    </div>
                  </div>
                  <div className="h-2 w-full overflow-hidden rounded-full sm:h-2.5" style={{ background: 'var(--surface-inset)' }}>
                    <div
                      className="h-full rounded-full transition-all duration-300"
                      style={{
                        width: `${pct}%`,
                        background: isLong ? 'var(--ok)' : 'var(--danger)',
                        opacity: 0.78,
                      }}
                    />
                  </div>
                  <span className="hidden text-right font-medium sm:inline" style={{ color: 'var(--text-primary)' }}>
                    {formatUsdCompact(b.totalNotionalUsd)}
                  </span>
                  <span className="hidden text-right text-[10px] sm:inline" style={{ color: 'var(--text-muted)' }}>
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
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <h4 className="inline-flex flex-wrap items-center gap-1.5 text-xs font-semibold" style={{ color: 'var(--text-primary)' }}>
              <Activity className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--accent)' }} />
              <span>Scallop Lending &amp; Borrow Risk</span>
              <span className="shrink-0 whitespace-nowrap rounded px-1.5 py-0.5 text-[9.5px] font-medium" style={{ background: scallopStaleIso ? 'var(--warn-bg)' : 'var(--accent-soft)', color: scallopStaleIso ? 'var(--warn)' : 'var(--accent)' }}>
                {scallopSource === 'sui_graphql_onchain'
                  ? 'On-Chain GraphQL'
                  : scallopSource === 'defillama_fallback'
                    ? 'Backup source active'
                    : scallopStaleIso
                      ? `Stale${formatCachedAgeShort(scallopStaleIso) ? ` (${formatCachedAgeShort(scallopStaleIso)})` : ''}`
                      : 'Live'}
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
                  Scallop reserve API throttled — showing DefiLlama backup totals. Click Refresh to update.
                </p>
                <div className="tabular-mono flex flex-wrap gap-4" style={{ color: 'var(--text-primary)' }}>
                  <span>TVL: <strong>{formatUsdCompact(scallopFallback.tvlUsd)}</strong></span>
                  {scallopFallback.borrowedUsd > 0 && (
                    <span>Borrowed: <strong>{formatUsdCompact(scallopFallback.borrowedUsd)}</strong></span>
                  )}
                </div>
              </div>
            ) : (
              <p className="py-3 text-[11px]" style={{ color: scallopRateLimited ? 'var(--warn)' : 'var(--text-muted)' }}>
                {busy
                  ? 'Loading Scallop market risk…'
                  : scallopRateLimited
                    ? 'Upstream feed throttled — click Refresh to reload.'
                    : 'Scallop feed unavailable right now.'}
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
                  <span className="text-right" style={{ color: !Number.isFinite(m.utilizationPct) ? 'var(--text-muted)' : m.utilizationPct >= 80 ? 'var(--danger)' : m.utilizationPct >= 60 ? 'var(--warn)' : 'var(--ok)' }}>
                    {Number.isFinite(m.utilizationPct) ? `${m.utilizationPct.toFixed(1)}%` : '—'}
                  </span>
                  <span className="text-right text-[10px]" style={{ color: 'var(--text-muted)' }}>
                    {Number.isFinite(m.borrowApyPct) ? `${m.borrowApyPct.toFixed(1)}% APY` : '—'}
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
            <p className="py-3 text-[11px]" style={{ color: naviStatus === 'rate_limited' ? 'var(--warn)' : 'var(--text-muted)' }}>
              {busy
                ? 'Loading NAVI reserve parameters…'
                : naviStatus === 'rate_limited'
                  ? 'Upstream feed throttled — click Refresh to reload.'
                  : 'NAVI reserve feed unavailable.'}
            </p>
          ) : (
            <div className="divide-y" style={{ borderColor: 'var(--line)' }}>
              {naviPools.slice(0, 8).map((p) => (
                <div
                  key={p.coinType}
                  className="tabular-mono grid grid-cols-[minmax(0,1fr)_auto_auto_auto] items-center gap-x-2.5 gap-y-0.5 py-2 text-[10.5px] sm:grid-cols-[1fr_0.8fr_0.65fr_0.65fr_0.75fr] sm:gap-1.5 sm:py-1.5 sm:text-[11px]"
                >
                  <div className="min-w-0 sm:contents">
                    <span className="block truncate font-medium" style={{ color: 'var(--text-primary)' }}>{p.symbol}</span>
                    <span className="block text-[9.5px] sm:hidden" style={{ color: 'var(--text-muted)' }}>
                      {p.totalSupplyUsd > 0 ? formatUsdCompact(p.totalSupplyUsd) : '—'}
                    </span>
                  </div>
                  <span className="hidden text-right sm:inline" style={{ color: 'var(--text-primary)' }}>
                    {p.totalSupplyUsd > 0 ? formatUsdCompact(p.totalSupplyUsd) : '—'}
                  </span>
                  <span className="whitespace-nowrap text-right" style={{ color: 'var(--text-secondary)' }}>
                    {Number.isFinite(p.ltv) ? `LTV ${(p.ltv > 1 ? p.ltv : p.ltv * 100).toFixed(0)}%` : 'LTV —'}
                  </span>
                  <span className="whitespace-nowrap text-right" style={{ color: 'var(--warn)' }}>
                    {Number.isFinite(p.liquidationThreshold) ? `LT ${(p.liquidationThreshold > 1 ? p.liquidationThreshold : p.liquidationThreshold * 100).toFixed(0)}%` : 'LT —'}
                  </span>
                  <span className="whitespace-nowrap text-right text-[10px]" style={{ color: 'var(--text-muted)' }}>
                    {Number.isFinite(p.liquidationBonus) ? `+${(p.liquidationBonus > 1 ? p.liquidationBonus : p.liquidationBonus * 100).toFixed(0)}%` : '—'}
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
          <p className="py-3 text-[11px]" style={{ color: aftermathStatus === 'rate_limited' ? 'var(--warn)' : 'var(--text-muted)' }}>
            {busy
              ? 'Loading live Aftermath Perps markets…'
              : aftermathStatus === 'rate_limited'
                ? 'Upstream feed throttled — click Refresh to reload.'
                : 'Aftermath Perps feed unavailable right now.'}
          </p>
        ) : (
          <div className="divide-y" style={{ borderColor: 'var(--line)' }}>
            {aftermathPerps.map((m) => (
              <div
                key={m.symbol}
                className="tabular-mono grid grid-cols-[minmax(0,1.1fr)_minmax(0,0.85fr)_auto] items-center gap-x-2.5 gap-y-0.5 py-2 text-[10.5px] sm:grid-cols-[1fr_0.85fr_0.85fr_0.8fr_0.75fr] sm:gap-2 sm:py-1.5 sm:text-[11px]"
              >
                <div className="min-w-0 sm:contents">
                  <span className="block truncate font-medium" style={{ color: 'var(--text-primary)' }}>{m.symbol}</span>
                  <span className="block text-[9.5px] sm:hidden" style={{ color: 'var(--text-secondary)' }}>
                    {formatTokenPriceUsd(m.indexPrice)} · {m.openInterestUsd > 0 ? formatUsdCompact(m.openInterestUsd) : '—'}
                  </span>
                </div>
                <span className="hidden text-right sm:inline" style={{ color: 'var(--text-secondary)' }}>
                  {formatTokenPriceUsd(m.indexPrice)}
                </span>
                <span className="hidden text-right sm:inline" style={{ color: 'var(--text-primary)' }}>
                  {m.openInterestUsd > 0 ? formatUsdCompact(m.openInterestUsd) : '—'}
                </span>
                <span className="whitespace-nowrap text-right text-[10px]" style={{ color: m.fundingPctHr === null ? 'var(--text-muted)' : m.fundingPctHr > 0 ? 'var(--ok)' : m.fundingPctHr < 0 ? 'var(--danger)' : 'var(--text-muted)' }}>
                  {m.fundingPctHr === null ? '—' : `${m.fundingPctHr >= 0 ? '+' : ''}${m.fundingPctHr.toFixed(4)}%`}
                </span>
                <span className="whitespace-nowrap text-right text-[10px]" style={{ color: 'var(--text-muted)' }}>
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
