import React from 'react';
import { Activity, AlertTriangle, Layers, RefreshCw } from 'lucide-react';
import {
  computeMarginLiquidationLevels,
  fetchDeepBookMarginStatesLive,
  fetchDeepBookOnChainLiquidationRatioLive,
  fetchDeepBookPoolsLive,
  formatTokenPriceUsd,
  formatUsdCompact,
  parseAftermathPerpMarkets,
  parseNaviPoolsRisk,
  type DeepBookMarginPositionState,
  type NormalizedNaviPoolRisk,
  type NormalizedPerpMarket,
} from '@lofi-citadel/sui-engine';

/**
 * Live Sui Liquidation Heatmap + Perps & Lending Risk (`LiquidationIntelPanel.tsx`).
 *
 * Uses strictly keyless live Mainnet feeds (zero fake numbers):
 *   - DeepBook v3 `/margin_manager_states` (live isolated-margin collateral & debt vectors)
 *   - Aftermath Perps `all-markets` (replaces shut-down Bluefin Perps!)
 *   - NAVI Protocol `open-api` lending reserves (LTV / liquidation threshold / bonus)
 *
 * Explicitly labels estimated liquidation prices vs. observed open positions and notes
 * that historical open-interest snapshots are unavailable on public APIs.
 */

const FEATURED_MARGIN_PAIRS = ['SUI_USDC', 'WAL_USDC', 'DEEP_USDC', 'XBTC_USDC'] as const;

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
  const [perps, setPerps] = React.useState<NormalizedPerpMarket[]>([]);
  const [naviPools, setNaviPools] = React.useState<NormalizedNaviPoolRisk[]>([]);
  const [spotPriceByPair, setSpotPriceByPair] = React.useState<Record<string, number>>({});
  const [updatedAt, setUpdatedAt] = React.useState<string | null>(null);

  const refresh = React.useCallback(async () => {
    setBusy(true);
    setError(null);
    try {
      const [poolsRaw, marginRes, perpsRes, naviRes, summaryRes] = await Promise.allSettled([
        fetchDeepBookPoolsLive('mainnet'),
        fetchJsonWithEdgeFallback<unknown>(
          '/api/edge/intel/deepbook-margin?maxRiskRatio=100',
          'https://deepbook-indexer.mainnet.mystenlabs.com/margin_manager_states?max_risk_ratio=100',
        ).catch(() => fetchDeepBookMarginStatesLive({ network: 'mainnet', maxRiskRatio: 100 })),
        fetchJsonWithEdgeFallback<unknown>(
          '/api/edge/intel/perps',
          'https://aftermath.finance/api/perpetuals/all-markets',
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              collateralCoinType:
                '0xdba34672e30cb065b1f93e3ab55318768fd6fef66c15942c9f7cb846e2f900e7::usdc::USDC',
            }),
          },
        ),
        fetchJsonWithEdgeFallback<unknown>(
          '/api/edge/intel/navi-pools',
          'https://open-api.naviprotocol.io/api/navi/pools?env=prod',
        ),
        fetchJsonWithEdgeFallback<Array<{ trading_pairs?: string; last_price?: number }>>(
          '/api/edge/deepbook/summary',
          'https://deepbook-indexer.mainnet.mystenlabs.com/summary',
        ),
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

      if (perpsRes.status === 'fulfilled') {
        setPerps(
          parseAftermathPerpMarkets(perpsRes.value).sort(
            (a, b) => b.openInterestUsd - a.openInterestUsd || b.openInterest - a.openInterest,
          ),
        );
      }

      if (naviRes.status === 'fulfilled') {
        setNaviPools(
          parseNaviPoolsRisk(naviRes.value)
            .filter((p) => p.totalSupplyUsd > 0 || p.totalSupply > 0 || p.ltv > 0)
            .sort((a, b) => b.totalSupplyUsd - a.totalSupplyUsd || b.totalSupply - a.totalSupply),
        );
      }

      if (marginRes.status === 'rejected' && perpsRes.status === 'rejected' && naviRes.status === 'rejected') {
        setError('Live margin/perps/lending feeds did not respond right now.');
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

  const activePoolId = poolIdByName[selectedPair] ?? '';
  const activeSpot = spotPriceByPair[selectedPair] ?? 0;
  // Never display ALL margin pairs under a single pair heading while poolIdByName is still loading.
  const pairStates = React.useMemo(
    () => (activePoolId ? marginStates.filter((m) => m.poolId === activePoolId) : []),
    [marginStates, activePoolId],
  );

  const liqModel = React.useMemo(
    () =>
      computeMarginLiquidationLevels(pairStates, {
        liquidationRiskRatio: rLiq,
        quotePriceUsd: 1,
        spotPriceUsd: activeSpot,
        minNotionalUsd: 5,
      }),
    [pairStates, rLiq, activeSpot],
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
          {FEATURED_MARGIN_PAIRS.map((pair) => {
            const active = selectedPair === pair;
            return (
              <button
                key={pair}
                type="button"
                onClick={() => setSelectedPair(pair)}
                className="tabular-mono rounded-md px-2.5 py-1 text-[11px] font-medium transition"
                style={
                  active
                    ? { background: 'var(--btn-bg)', color: 'var(--btn-fg)' }
                    : { background: 'var(--surface-inset)', border: '1px solid var(--line)', color: 'var(--text-secondary)' }
                }
              >
                {pair.replace('_', '/')}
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

        {displayedBuckets.length === 0 ? (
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

      {/* Live Aftermath Perps + NAVI Lending Risk */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <div className="rounded-lg p-3.5" style={{ background: 'var(--bg)', border: '1px solid var(--line)' }}>
          <div className="mb-2 flex items-center justify-between gap-2">
            <h4 className="inline-flex items-center gap-1.5 text-xs font-semibold" style={{ color: 'var(--text-primary)' }}>
              <Activity className="h-3.5 w-3.5" style={{ color: 'var(--accent)' }} />
              Aftermath Perps (Live)
            </h4>
            <span className="text-[10px]" style={{ color: 'var(--text-muted)' }}>Replaces closed Bluefin Perps</span>
          </div>
          {perps.length === 0 ? (
            <p className="py-3 text-[11px]" style={{ color: 'var(--text-muted)' }}>
              {busy ? 'Loading perp markets…' : 'Perps feed unavailable.'}
            </p>
          ) : (
            <div className="divide-y" style={{ borderColor: 'var(--line)' }}>
              {perps.slice(0, 8).map((m) => (
                <div key={m.marketId} className="tabular-mono grid grid-cols-[1.1fr_1fr_1fr_auto] items-center gap-2 py-1.5 text-[11px]">
                  <span className="truncate font-medium" style={{ color: 'var(--text-primary)' }}>{m.symbol}</span>
                  <span className="text-right" style={{ color: 'var(--text-secondary)' }}>
                    {m.indexPriceUsd > 0 ? formatTokenPriceUsd(m.indexPriceUsd) : '—'}
                  </span>
                  <span className="text-right" style={{ color: 'var(--text-muted)' }}>
                    OI {m.openInterestUsd > 0 ? formatUsdCompact(m.openInterestUsd) : m.openInterest.toFixed(2)}
                  </span>
                  <span
                    className="text-right text-[10px]"
                    style={{ color: m.estimatedFundingRate >= 0 ? 'var(--ok)' : 'var(--danger)' }}
                  >
                    {(m.estimatedFundingRate * 100).toFixed(4)}%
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
    </div>
  );
};
