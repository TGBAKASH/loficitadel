import React from 'react';
import { AlertTriangle, ExternalLink, RefreshCw, Search, SlidersHorizontal } from 'lucide-react';
import {
  fetchCetusYieldPoolsLive,
  fetchMultiDexYieldPoolsLive,
  formatTokenPriceUsd,
  formatUsdCompact,
  resolveQuoteUsdPriceHint,
  simulateClmmRangeVsHold,
  type CetusPoolSortMode,
  type CetusYieldPoolRow,
  type CetusYieldSnapshot,
  type MultiDexYieldSnapshot,
  type MultiDexYieldVenue,
} from '@lofi-citadel/sui-engine';
import { fetchLiveCoinUsdPrices, fetchLiveSuiUsdPrice } from '../../lib/liveDataClient';
import { verifyCetusPoolIndependently, type CetusPoolDirectCheckResult } from '../../lib/independentVerifier';

/**
 * Compact Cetus Yield Truth Breakdown & Exact Active-L Range vs. HOLD Simulator (`YieldAndLpPanel.tsx`).
 *
 * Anti-congestion design:
 *   - One clean hairline stacked bar per row (`Real Fees` vs `Token Rewards`).
 *   - Clicking any row opens the compact Range vs. HOLD Simulator directly underneath.
 *   - Zero naive `fee_apr * concentrationFactor` APR hype; shows exact active-liquidity share.
 */

type RangePreset = 'narrow' | 'medium' | 'wide' | 'custom';
type YieldVenueTab = 'cetus_clmm' | 'all' | MultiDexYieldVenue;

const VENUE_TABS: readonly { id: YieldVenueTab; label: string }[] = [
  { id: 'cetus_clmm', label: 'Cetus CLMM' },
  { id: 'all', label: 'Other DEXs' },
  { id: 'cetus_dlmm', label: 'Cetus DLMM' },
  { id: 'bluefin', label: 'Bluefin' },
  { id: 'momentum', label: 'Momentum' },
  { id: 'turbos', label: 'Turbos (Exit-Only)' },
];

function descNullsLast(a: number | null | undefined, b: number | null | undefined): number {
  const av = typeof a === 'number' && Number.isFinite(a);
  const bv = typeof b === 'number' && Number.isFinite(b);
  if (av && bv) return b - a;
  if (av) return -1;
  if (bv) return 1;
  return 0;
}

function formatStaleAge(iso?: string | null): string | null {
  if (!iso) return null;
  const ts = Date.parse(iso);
  if (!Number.isFinite(ts) || ts <= 0) return null;
  const sec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (sec < 60) return `${sec}s ago`;
  const mins = Math.floor(sec / 60);
  if (mins < 60) return `${mins}m ago`;
  return `${Math.floor(mins / 60)}h ago`;
}

export const YieldAndLpPanel: React.FC = () => {
  const [venueTab, setVenueTab] = React.useState<YieldVenueTab>('cetus_clmm');
  const [mode, setMode] = React.useState<CetusPoolSortMode>('incentivized');
  const [multiSort, setMultiSort] = React.useState<'tvl' | 'apr' | 'vol'>('tvl');
  const [vaultOnly, setVaultOnly] = React.useState(false);
  const [search, setSearch] = React.useState('');
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [snapshot, setSnapshot] = React.useState<CetusYieldSnapshot | null>(null);
  const [multiSnap, setMultiSnap] = React.useState<MultiDexYieldSnapshot | null>(null);
  const [suiUsd, setSuiUsd] = React.useState<number | null>(null);
  const [externalUsdByCoinType, setExternalUsdByCoinType] = React.useState<Record<string, number>>({});
  const [selectedAddr, setSelectedAddr] = React.useState<string | null>(null);
  const [poolDirectCheck, setPoolDirectCheck] = React.useState<{ poolAddress: string; res: CetusPoolDirectCheckResult } | null>(null);

  // Range vs HOLD Simulator controls
  const [preset, setPreset] = React.useState<RangePreset>('medium');
  const [depositUsd, setDepositUsd] = React.useState<number>(1000);
  const [targetMovePct, setTargetMovePct] = React.useState<number>(0);
  const [days, setDays] = React.useState<number>(30);
  const [customHalfPct, setCustomHalfPct] = React.useState<number>(15);

  const load = React.useCallback(async (nextMode: CetusPoolSortMode, signal?: AbortSignal) => {
    setBusy(true);
    setError(null);
    try {
      const snap = await fetchCetusYieldPoolsLive({
        mode: nextMode,
        limit: nextMode === 'incentivized' ? 25 : 60,
        signal,
      });
      if (signal?.aborted) return;
      setSnapshot(snap);
      setSelectedAddr((cur) =>
        cur && snap.pools.some((p) => p.poolAddress === cur)
          ? cur
          : snap.pools[0]?.poolAddress ?? null,
      );
    } catch (err) {
      if (!signal?.aborted) {
        const msg = err instanceof Error ? err.message : 'Unable to load Cetus pools right now.';
        setError(/429|rate.?limit/i.test(msg) ? 'Upstream yield feed throttled — click Refresh to reload.' : msg);
      }
    } finally {
      if (!signal?.aborted) setBusy(false);
    }
  }, []);

  const loadMulti = React.useCallback(async (venue: 'all' | MultiDexYieldVenue, signal?: AbortSignal) => {
    setBusy(true);
    setError(null);
    try {
      const snap = await fetchMultiDexYieldPoolsLive({ venue, signal });
      if (!signal?.aborted) setMultiSnap(snap);
    } catch (err) {
      if (!signal?.aborted) {
        const msg = err instanceof Error ? err.message : 'Unable to load multi-DEX LP pools right now.';
        setError(/429|rate.?limit/i.test(msg) ? 'Upstream yield feed throttled — click Refresh to reload.' : msg);
      }
    } finally {
      if (!signal?.aborted) setBusy(false);
    }
  }, []);

  React.useEffect(() => {
    const ac = new AbortController();
    if (venueTab === 'cetus_clmm') {
      void load(mode, ac.signal);
    } else {
      void loadMulti(venueTab, ac.signal);
    }
    void fetchLiveSuiUsdPrice()
      .then((r) => {
        if (!ac.signal.aborted && r.live && r.price > 0) setSuiUsd(r.price);
      })
      .catch(() => {});
    return () => ac.abort();
  }, [venueTab, mode, load, loadMulti]);

  const visibleMultiPools = React.useMemo(() => {
    const all = multiSnap?.pools ?? [];
    const q = search.trim().toLowerCase();
    const filtered = all.filter((p) => {
      if (vaultOnly && !p.hasVault) return false;
      if (!q) return true;
      return (
        p.symbol.toLowerCase().includes(q) ||
        p.venueLabel.toLowerCase().includes(q) ||
        p.poolAddress.toLowerCase().includes(q)
      );
    });
    return [...filtered].sort((a, b) => {
      const primary =
        multiSort === 'apr'
          ? descNullsLast(a.totalAprPct, b.totalAprPct)
          : multiSort === 'vol'
            ? descNullsLast(a.volume24hUsd, b.volume24hUsd)
            : descNullsLast(a.tvlUsd, b.tvlUsd);
      return primary !== 0 ? primary : a.symbol.localeCompare(b.symbol);
    });
  }, [multiSnap, vaultOnly, search, multiSort]);

  const visiblePools = React.useMemo(() => {
    const all = snapshot?.pools ?? [];
    const q = search.trim().toLowerCase();
    return all.filter((p) => {
      if (vaultOnly && !p.hasVault) return false;
      if (!q) return true;
      return (
        p.symbol.toLowerCase().includes(q) ||
        p.coinA.symbol.toLowerCase().includes(q) ||
        p.coinB.symbol.toLowerCase().includes(q) ||
        p.poolAddress.toLowerCase().includes(q)
      );
    });
  }, [snapshot, vaultOnly, search]);

  const selectedPool: CetusYieldPoolRow | null = React.useMemo(
    () =>
      visiblePools.find((p) => p.poolAddress === selectedAddr) ??
      snapshot?.pools.find((p) => p.poolAddress === selectedAddr) ??
      visiblePools[0] ??
      null,
    [visiblePools, snapshot, selectedAddr],
  );

  // Direct browser-to-Sui-GraphQL cross-check for the selected Cetus pool (`current_sqrt_price` + reserves)
  React.useEffect(() => {
    if (!selectedPool) {
      setPoolDirectCheck(null);
      return;
    }
    const ac = new AbortController();
    void verifyCetusPoolIndependently(
      {
        poolAddress: selectedPool.poolAddress,
        decimalsA: selectedPool.coinA.decimals,
        decimalsB: selectedPool.coinB.decimals,
        reportedSpotPrice: selectedPool.price,
        reportedBalanceA: selectedPool.coinA.balanceHuman,
        reportedBalanceB: selectedPool.coinB.balanceHuman,
      },
      ac.signal,
    ).then((res) => {
      if (!ac.signal.aborted) {
        setPoolDirectCheck({ poolAddress: selectedPool.poolAddress, res });
      }
    });
    void fetchLiveCoinUsdPrices([
      selectedPool.coinA.address,
      selectedPool.coinB.address,
      '0x0000000000000000000000000000000000000000000000000000000000000002::sui::SUI',
      '0xdba34672e30cb065b1f93e3ab55318768fd6fef66c15942c9f7cb846e2f900e7::usdc::USDC',
      '0x44f838219cf67b058f3b37907b655f226153c18e33dfcd0da559a844fea9b1c1::usdsui::USDSUI',
      '0x41d587e5336f1c86cad50d38a7136db99333bb9bda91cea4ba69115defeb1402::sui_usde::SUI_USDE',
      '0x2053d08c1e2bd02791056171aab0fd12bd7cd7efad2ab8f6b9c8902f14df2ff2::ausd::AUSD',
      '0xce7ff77a83ea0cb6fd39bd8748e2ec89a3f41e8efdc3f4eb123e0ca37b184db2::buck::BUCK',
      '0x375f70cf2ae4c00bf37117d0c85a2c71545e6ee05c4a5c7d282cd66a4504b068::usdt::USDT',
    ], ac.signal).then((marks) => {
      if (!ac.signal.aborted && Object.keys(marks).length > 0) {
        setExternalUsdByCoinType((prev) => ({ ...prev, ...marks }));
      }
    });
    return () => ac.abort();
  }, [selectedPool?.poolAddress, selectedPool?.price]);

  const halfPct =
    preset === 'narrow' ? 10 : preset === 'medium' ? 25 : preset === 'wide' ? 50 : Math.max(1, Math.min(90, customHalfPct));

  const sim = React.useMemo(() => {
    if (!selectedPool || !selectedPool.price || selectedPool.price <= 0) return null;
    const p0 = selectedPool.price;
    const lowerPrice = p0 * (1 - halfPct / 100);
    const upperPrice = p0 * (1 + halfPct / 100);
    const targetPrice = p0 * (1 + targetMovePct / 100);
    const quoteResolution = resolveQuoteUsdPriceHint(selectedPool, suiUsd, externalUsdByCoinType);
    return {
      lowerPrice,
      upperPrice,
      targetPrice,
      quoteUsdPrice: quoteResolution.priceUsd,
      quotePriceSource: quoteResolution.priceSource,
      result: simulateClmmRangeVsHold({
        depositUsd,
        spotPrice: p0,
        lowerPrice,
        upperPrice,
        targetPrice,
        days,
        fee24hUsd: selectedPool.fee24hUsd,
        poolActiveLiquidityRaw: selectedPool.activeLiquidityRaw,
        currentSqrtPriceRaw: selectedPool.currentSqrtPriceRaw,
        decimalsA: selectedPool.coinA.decimals,
        decimalsB: selectedPool.coinB.decimals,
        tickSpacing: selectedPool.tickSpacing,
        isPaused: selectedPool.isPaused,
        quoteUsdPrice: quoteResolution.priceUsd,
        priceSource: quoteResolution.priceSource,
      }),
    };
  }, [selectedPool, halfPct, depositUsd, targetMovePct, days, suiUsd, externalUsdByCoinType]);

  const fmtApr = (v: number | null) => {
    if (v === null) return '—';
    if (v > 0 && v < 0.05) return '<0.1%';
    if (v > 0 && v < 1) return `${v.toFixed(2)}%`;
    return `${v.toFixed(1)}%`;
  };

  return (
    <div className="space-y-4">
      {/* Phase-2 Multi-DEX Venue Switcher (compact single-row, zero new top-level tabs) */}
      <div className="flex flex-wrap items-center gap-1.5 border-b pb-2.5" style={{ borderColor: 'var(--line)' }}>
        {VENUE_TABS.map((vt) => (
          <button
            key={vt.id}
            type="button"
            onClick={() => setVenueTab(vt.id)}
            className="rounded-md px-2.5 py-1 text-[11px] font-medium transition"
            style={
              venueTab === vt.id
                ? { background: 'var(--accent-soft)', color: 'var(--accent)', border: '1px solid var(--accent-line)' }
                : { background: 'transparent', color: 'var(--text-secondary)', border: '1px solid transparent' }
            }
          >
            {vt.label}
          </button>
        ))}
      </div>

      {/* Header Controls */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          {venueTab === 'cetus_clmm'
            ? (
                [
                  { id: 'incentivized', label: `Incentivized${mode === 'incentivized' && snapshot ? ` (${snapshot.totalReported})` : ''}` },
                  { id: 'top_tvl', label: 'Top TVL' },
                  { id: 'top_vol', label: 'Top Vol' },
                ] as const
              ).map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setMode(item.id)}
                  className="rounded-md px-2.5 py-1 text-[11px] font-medium transition"
                  style={
                    mode === item.id
                      ? { background: 'var(--btn-bg)', color: 'var(--btn-fg)' }
                      : { background: 'var(--surface-inset)', color: 'var(--text-secondary)', border: '1px solid var(--line)' }
                  }
                >
                  {item.label}
                </button>
              ))
            : (
                [
                  { id: 'tvl', label: 'Top TVL' },
                  { id: 'vol', label: 'Top Vol' },
                  { id: 'apr', label: 'Top APR' },
                ] as const
              ).map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setMultiSort(item.id)}
                  className="rounded-md px-2.5 py-1 text-[11px] font-medium transition"
                  style={
                    multiSort === item.id
                      ? { background: 'var(--btn-bg)', color: 'var(--btn-fg)' }
                      : { background: 'var(--surface-inset)', color: 'var(--text-secondary)', border: '1px solid var(--line)' }
                  }
                >
                  {item.label}
                </button>
              ))}
          <button
            type="button"
            onClick={() => setVaultOnly((v) => !v)}
            className="rounded-md px-2.5 py-1 text-[11px] font-medium transition"
            style={
              vaultOnly
                ? { background: 'var(--accent-soft)', color: 'var(--accent)', border: '1px solid var(--accent-line)' }
                : { background: 'var(--surface-inset)', color: 'var(--text-secondary)', border: '1px solid var(--line)' }
            }
          >
            {vaultOnly ? 'Vault-backed ✓' : 'All / Vaults'}
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <label
            className="flex items-center gap-1.5 rounded-md px-2.5 py-1 text-[11px]"
            style={{ background: 'var(--surface-inset)', border: '1px solid var(--line)' }}
          >
            <Search className="h-3 w-3 shrink-0" style={{ color: 'var(--text-muted)' }} />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Filter pair…"
              aria-label="Filter LP pools"
              className="w-28 bg-transparent text-[11px] outline-none sm:w-36"
              style={{ color: 'var(--text-primary)' }}
            />
          </label>
          <button
            type="button"
            onClick={() => (venueTab === 'cetus_clmm' ? void load(mode) : void loadMulti(venueTab))}
            className="btn-secondary inline-flex h-7 items-center gap-1 rounded-md px-2.5 text-[11px]"
            disabled={busy}
          >
            <RefreshCw className={`h-3 w-3 ${busy ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        </div>
      </div>

      {/* Provenance & Honest Label Strip */}
      <div className="flex flex-wrap items-center justify-between gap-2 text-[10.5px]" style={{ color: 'var(--text-muted)' }}>
        <div className="flex flex-wrap items-center gap-2">
          <span className="tabular-mono rounded px-1.5 py-0.5 font-medium" style={{ background: 'var(--surface-inset)', color: 'var(--text-secondary)' }}>
            {venueTab === 'cetus_clmm'
              ? 'Cetus CLMM · 24h gross snapshot'
              : `${venueTab === 'all' ? '4 Sui DEXs' : VENUE_TABS.find((v) => v.id === venueTab)?.label} · 24h fees vs. rewards`}
          </span>
          {venueTab === 'cetus_clmm' && snapshot?.stale && (
            <span className="tabular-mono rounded px-1.5 py-0.5 font-semibold" style={{ background: 'var(--warn-bg)', color: 'var(--warn)' }}>
              Stale{formatStaleAge(snapshot.asOfIso) ? ` (cached ${formatStaleAge(snapshot.asOfIso)})` : ' (cached)'}
            </span>
          )}
          {venueTab === 'cetus_clmm' && snapshot?.source === 'cetus_direct' && !snapshot.stale && (
            <span className="tabular-mono rounded px-1.5 py-0.5 font-medium" style={{ background: 'var(--accent-soft)', color: 'var(--accent)' }}>
              Backup source active
            </span>
          )}
          {venueTab !== 'cetus_clmm' && multiSnap && multiSnap.venuesFailed.length > 0 && (
            <span className="tabular-mono rounded px-1.5 py-0.5 font-medium" style={{ background: 'var(--warn-bg)', color: 'var(--warn)' }}>
              Unavailable: {multiSnap.venuesFailed.join(', ')}
            </span>
          )}
          {venueTab !== 'cetus_clmm' && multiSnap?.asOfIso && (
            <span className="tabular-mono text-[10px]" style={{ color: 'var(--text-muted)' }}>
              Updated {formatStaleAge(multiSnap.asOfIso) ?? 'just now'}
            </span>
          )}
          <span>Fees (teal) vs. token subsidies (amber)</span>
        </div>
        <span>Read-only · Zero custody</span>
      </div>

      {error && (
        <div
          className="flex items-center gap-2 rounded-lg p-3 text-[11.5px]"
          style={{ background: 'var(--danger-bg)', color: 'var(--danger)', border: '1px solid var(--danger)' }}
        >
          <AlertTriangle className="h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {venueTab === 'turbos' && (
        <div
          className="flex items-start gap-2 rounded-lg p-3 text-[11.5px]"
          style={{ background: 'var(--warn-bg)', color: 'var(--warn)', border: '1px solid var(--warn)' }}
        >
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>
            <strong>Deprecated Venue (Exit-Only):</strong> Turbos Finance announced an orderly wind-down on Dec 28, 2026. Swaps, new deposits, and launches are disabled; LP withdrawals remain open on app.turbos.finance until Feb 26, 2027. Turbos is excluded from default Other DEXs rankings.
          </span>
        </div>
      )}

      {venueTab !== 'cetus_clmm' ? (
        <div className="space-y-1">
        <p className="text-right text-[10px] sm:hidden" style={{ color: 'var(--text-muted)' }}>Swipe table →</p>
        <div className="overflow-x-auto rounded-lg" style={{ background: 'var(--bg)', border: '1px solid var(--line)' }}>
          <div className="min-w-[660px]">
            <div
              className="tabular-mono grid grid-cols-[1.55fr_0.7fr_0.75fr_1.45fr_0.6fr] gap-3 border-b px-3.5 py-2 text-[10px] font-semibold uppercase tracking-wider"
              style={{ borderColor: 'var(--line)', color: 'var(--text-muted)' }}
            >
              <span>Pool · Venue · Fee</span>
              <span className="text-right">TVL</span>
              <span className="text-right">24h Vol</span>
              <span>Real Fees vs. Rewards APR</span>
              <span className="text-right">Total APR</span>
            </div>
            {busy && !multiSnap && (
              <p className="px-3.5 py-6 text-center text-[11.5px]" style={{ color: 'var(--text-muted)' }}>
                Loading live multi-DEX LP yields…
              </p>
            )}
            {!busy && visibleMultiPools.length === 0 && !error && (
              <p className="px-3.5 py-6 text-center text-[11.5px]" style={{ color: 'var(--text-muted)' }}>
                No matching active pools returned for this filter.
              </p>
            )}
            <div className="divide-y" style={{ borderColor: 'var(--line)' }}>
              {visibleMultiPools.slice(0, 30).map((p) => {
                const feePct = p.feeSharePct ?? 0;
                const rewPct = p.rewardSharePct ?? 0;
                return (
                  <a
                    key={p.id}
                    href={p.poolUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="grid w-full grid-cols-[1.55fr_0.7fr_0.75fr_1.45fr_0.6fr] items-center gap-3 px-3.5 py-2.5 text-left transition hover:opacity-90"
                    title={p.methodologyNote}
                  >
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="truncate text-[12px] font-semibold" style={{ color: 'var(--text-primary)' }}>
                          {p.symbol}
                        </span>
                        <span className="tabular-mono rounded px-1.5 py-0.5 text-[9.5px] font-medium" style={{ background: 'var(--surface-inset)', color: 'var(--text-secondary)' }}>
                          {p.venueLabel}
                        </span>
                        {p.feeTierPct !== null && (
                          <span className="tabular-mono text-[10px]" style={{ color: 'var(--text-muted)' }}>
                            {p.feeTierPct.toFixed(2)}%
                          </span>
                        )}
                        {p.hasVault && (
                          <span className="rounded px-1.5 py-0.5 text-[9.5px] font-medium" style={{ background: 'var(--accent-soft)', color: 'var(--accent)' }}>
                            Vault
                          </span>
                        )}
                        {p.rewardHeavy && (
                          <span className="rounded px-1.5 py-0.5 text-[9.5px] font-medium" style={{ background: 'var(--warn-bg)', color: 'var(--warn)' }}>
                            Reward-heavy
                          </span>
                        )}
                      </div>
                      {p.activeRewardSymbols.length > 0 && (
                        <p className="mt-0.5 truncate text-[9.5px]" style={{ color: 'var(--text-muted)' }}>
                          +{p.activeRewardSymbols.join(', ')}
                        </p>
                      )}
                    </div>
                    <span className="tabular-mono text-right text-[11.5px]" style={{ color: 'var(--text-secondary)' }}>
                      {p.tvlUsd !== null ? formatUsdCompact(p.tvlUsd) : '—'}
                    </span>
                    <span className="tabular-mono text-right text-[11.5px]" style={{ color: 'var(--text-secondary)' }}>
                      {p.volume24hUsd !== null ? formatUsdCompact(p.volume24hUsd) : '—'}
                    </span>
                    <div className="space-y-1">
                      <div className="flex h-2 w-full overflow-hidden rounded-full" style={{ background: 'var(--surface-inset)' }}>
                        {feePct > 0 && <div style={{ width: `${feePct}%`, background: 'var(--ok)' }} title={`Real trading fees: ${fmtApr(p.feeAprPct)}`} />}
                        {rewPct > 0 && <div style={{ width: `${rewPct}%`, background: 'var(--warn)' }} title={`Token incentives: ${fmtApr(p.rewardAprPct)}`} />}
                      </div>
                      <div className="tabular-mono flex items-center justify-between text-[9.5px]">
                        <span style={{ color: 'var(--ok)' }}>Fees {fmtApr(p.feeAprPct)}</span>
                        <span style={{ color: rewPct > 0 ? 'var(--warn)' : 'var(--text-muted)' }}>Rew {fmtApr(p.rewardAprPct)}</span>
                      </div>
                    </div>
                    <span className="tabular-mono inline-flex items-center justify-end gap-1 text-[12px] font-semibold" style={{ color: 'var(--text-primary)' }}>
                      {fmtApr(p.totalAprPct)} <ExternalLink className="h-2.5 w-2.5 opacity-60" />
                    </span>
                  </a>
                );
              })}
            </div>
          </div>
        </div>
        </div>
      ) : (
        <>

      {/* Pool List — Clean Hairline Rows (zero card soup) */}
      <p className="text-right text-[10px] sm:hidden" style={{ color: 'var(--text-muted)' }}>Swipe table →</p>
      <div className="overflow-x-auto rounded-lg" style={{ background: 'var(--bg)', border: '1px solid var(--line)' }}>
        <div className="min-w-[640px]">
          <div
            className="tabular-mono grid grid-cols-[1.45fr_0.75fr_0.75fr_1.45fr_0.6fr] gap-3 border-b px-3.5 py-2 text-[10px] font-semibold uppercase tracking-wider"
            style={{ borderColor: 'var(--line)', color: 'var(--text-muted)' }}
          >
            <span>Pool · Fee Tier</span>
            <span className="text-right">TVL</span>
            <span className="text-right">24h Vol</span>
            <span>Real Fees vs. Rewards APR</span>
            <span className="text-right">Total APR</span>
          </div>

          {busy && !snapshot && (
            <p className="px-3.5 py-6 text-center text-[11.5px]" style={{ color: 'var(--text-muted)' }}>
              Loading live Cetus CLMM pool yields…
            </p>
          )}
          {!busy && visiblePools.length === 0 && !error && (
            <p className="px-3.5 py-6 text-center text-[11.5px]" style={{ color: 'var(--text-muted)' }}>
              No matching active Cetus pools found.
            </p>
          )}

          <div className="divide-y" style={{ borderColor: 'var(--line)' }}>
            {visiblePools.slice(0, 20).map((p) => {
              const active = selectedPool?.poolAddress === p.poolAddress;
              const feePct = p.feeSharePct ?? 0;
              const rewPct = p.rewardSharePct ?? 0;
              return (
                <button
                  key={p.poolAddress}
                  type="button"
                  onClick={() => {
                    setSelectedAddr(p.poolAddress);
                    setTargetMovePct(0);
                  }}
                  className="grid w-full grid-cols-[1.45fr_0.75fr_0.75fr_1.45fr_0.6fr] items-center gap-3 px-3.5 py-2.5 text-left transition"
                  style={{
                    background: active ? 'var(--surface-hover)' : 'transparent',
                  }}
                >
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="truncate text-[12px] font-semibold" style={{ color: 'var(--text-primary)' }}>
                        {p.symbol}
                      </span>
                      {p.feeTierPct !== null && (
                        <span className="tabular-mono rounded px-1 py-0.5 text-[9.5px]" style={{ background: 'var(--surface-inset)', color: 'var(--text-muted)' }}>
                          {p.feeTierPct}%
                        </span>
                      )}
                      {p.hasVault && (
                        <span className="rounded px-1 py-0.5 text-[9px] font-medium" style={{ background: 'var(--accent-soft)', color: 'var(--accent)' }}>
                          Vault
                        </span>
                      )}
                      {p.rewardHeavy && (
                        <span className="rounded px-1 py-0.5 text-[9px] font-medium" style={{ background: 'var(--warn-bg)', color: 'var(--warn)' }}>
                          Reward-heavy
                        </span>
                      )}
                    </div>
                    {p.activeRewards.length > 0 && (
                      <div className="mt-0.5 flex flex-wrap gap-1">
                        {p.activeRewards.map((r) => (
                          <span key={`${p.poolAddress}-${r.coinType}`} className="tabular-mono text-[9.5px]" style={{ color: 'var(--text-muted)' }}>
                            +{r.symbol} {fmtApr(r.aprPct)}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>

                  <span className="tabular-mono text-right text-[11.5px]" style={{ color: 'var(--text-secondary)' }}>
                    {p.tvlUsd !== null ? formatUsdCompact(p.tvlUsd) : '—'}
                  </span>

                  <span className="tabular-mono text-right text-[11.5px]" style={{ color: 'var(--text-secondary)' }}>
                    {p.volume24hUsd !== null ? formatUsdCompact(p.volume24hUsd) : '—'}
                  </span>

                  <div className="space-y-1">
                    <div className="flex h-2 w-full overflow-hidden rounded-full" style={{ background: 'var(--surface-inset)' }}>
                      {feePct > 0 && (
                        <div style={{ width: `${feePct}%`, background: 'var(--ok)' }} title={`Real trading fees: ${fmtApr(p.feeAprPct)}`} />
                      )}
                      {rewPct > 0 && (
                        <div style={{ width: `${rewPct}%`, background: 'var(--warn)' }} title={`Token incentives: ${fmtApr(p.rewardAprPct)}`} />
                      )}
                    </div>
                    <div className="tabular-mono flex items-center justify-between text-[9.5px]">
                      <span style={{ color: 'var(--ok)' }}>Fees {fmtApr(p.feeAprPct)}</span>
                      <span style={{ color: rewPct > 0 ? 'var(--warn)' : 'var(--text-muted)' }}>Rew {fmtApr(p.rewardAprPct)}</span>
                    </div>
                  </div>

                  <span className="tabular-mono text-right text-[12px] font-semibold" style={{ color: 'var(--text-primary)' }}>
                    {fmtApr(p.totalAprPct)}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Compact LP Range vs. HOLD Simulator */}
      {selectedPool && sim && (
        <section
          className="space-y-3 rounded-lg p-4"
          style={{ background: 'var(--bg)', border: '1px solid var(--line-strong)' }}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h4 className="inline-flex items-center gap-1.5 text-[12.5px] font-semibold" style={{ color: 'var(--text-primary)' }}>
                <SlidersHorizontal className="h-3.5 w-3.5" style={{ color: 'var(--accent)' }} />
                LP Range vs. HOLD Simulator — {selectedPool.symbol}
              </h4>
              <p className="mt-0.5 text-[10.5px]" style={{ color: 'var(--text-secondary)' }}>
                Current pool price:{' '}
                <strong className="tabular-mono" style={{ color: 'var(--text-primary)' }}>
                  {selectedPool.price !== null ? formatTokenPriceUsd(selectedPool.price).replace(/^\$/, '') : '—'}
                </strong>{' '}
                {selectedPool.coinB.symbol}/{selectedPool.coinA.symbol}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {poolDirectCheck && poolDirectCheck.poolAddress === selectedPool.poolAddress && poolDirectCheck.res.code !== 'DIRECT_CHECK_UNAVAILABLE' && (
                <span
                  className="tabular-mono rounded px-2 py-0.5 text-[10px] font-medium"
                  style={{
                    background: poolDirectCheck.res.code === 'VERIFIED_MATCH' ? 'var(--ok-bg)' : 'var(--warn-bg)',
                    color: poolDirectCheck.res.code === 'VERIFIED_MATCH' ? 'var(--ok)' : 'var(--warn)',
                  }}
                  title={`On-chain pool verification (${poolDirectCheck.res.checkedAtIso})`}
                >
                  {poolDirectCheck.res.code === 'VERIFIED_MATCH'
                    ? `On-chain Verified · Spot Δ ${poolDirectCheck.res.spotDeltaPct ?? 0}%`
                    : `On-chain Drift · Spot Δ ${poolDirectCheck.res.spotDeltaPct ?? 0}% · Res Δ ${Math.max(poolDirectCheck.res.reserveADeltaPct ?? 0, poolDirectCheck.res.reserveBDeltaPct ?? 0)}%`}
                </span>
              )}
              <span
                className="tabular-mono rounded px-2 py-0.5 text-[10px] font-semibold"
                style={{
                  background:
                    selectedPool.isPaused || sim.result.feeMethod === 'POOL_PAUSED'
                      ? 'var(--danger-bg)'
                      : sim.result.targetStatus === 'IN_RANGE'
                        ? 'var(--ok-bg)'
                        : 'var(--danger-bg)',
                  color:
                    selectedPool.isPaused || sim.result.feeMethod === 'POOL_PAUSED'
                      ? 'var(--danger)'
                      : sim.result.targetStatus === 'IN_RANGE'
                        ? 'var(--ok)'
                        : 'var(--danger)',
                }}
              >
                {selectedPool.isPaused || sim.result.feeMethod === 'POOL_PAUSED'
                  ? 'POOL PAUSED · $0 FEES'
                  : sim.result.targetStatus === 'IN_RANGE'
                    ? 'IN RANGE'
                    : sim.result.targetStatus.replace('_', ' ')}
              </span>
              <a
                href={`https://suiscan.xyz/mainnet/object/${selectedPool.poolAddress}`}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 text-[10.5px] hover:underline"
                style={{ color: 'var(--accent)' }}
              >
                Pool on SuiScan <ExternalLink className="h-2.5 w-2.5" />
              </a>
            </div>
          </div>

          {/* Range Preset + Numeric Controls */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div className="space-y-1">
              <span className="text-[10px] font-medium uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>
                Range Width
              </span>
              <div className="flex flex-wrap gap-1">
                {(['narrow', 'medium', 'wide', 'custom'] as const).map((p) => (
                  <button
                    key={p}
                    type="button"
                    onClick={() => setPreset(p)}
                    className="rounded px-2 py-1 text-[10.5px] font-medium capitalize"
                    style={
                      preset === p
                        ? { background: 'var(--btn-bg)', color: 'var(--btn-fg)' }
                        : { background: 'var(--surface-inset)', color: 'var(--text-secondary)' }
                    }
                  >
                    {p === 'narrow' ? '±10%' : p === 'medium' ? '±25%' : p === 'wide' ? '±50%' : 'Custom'}
                  </button>
                ))}
              </div>
              {preset === 'custom' && (
                <label className="mt-1 flex items-center gap-1.5 text-[10.5px]" style={{ color: 'var(--text-secondary)' }}>
                  ±
                  <input
                    type="number"
                    min={1}
                    max={90}
                    value={customHalfPct}
                    onChange={(e) => setCustomHalfPct(Number(e.target.value) || 15)}
                    className="tabular-mono w-14 rounded px-1.5 py-0.5 outline-none"
                    style={{ background: 'var(--surface-inset)', border: '1px solid var(--line)', color: 'var(--text-primary)' }}
                  />
                  %
                </label>
              )}
            </div>

            <label className="space-y-1 text-[10.5px]">
              <span className="block text-[10px] font-medium uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>
                {sim.result.usdAnchored ? 'Deposit (USD)' : `Deposit (${selectedPool.coinB.symbol})`}
              </span>
              <input
                type="number"
                min={10}
                step={50}
                value={depositUsd}
                onChange={(e) => setDepositUsd(Math.max(10, Number(e.target.value) || 1000))}
                className="tabular-mono w-full rounded px-2.5 py-1.5 text-[11.5px] outline-none"
                style={{ background: 'var(--surface-inset)', border: '1px solid var(--line)', color: 'var(--text-primary)' }}
              />
            </label>

            <label className="space-y-1 text-[10.5px]">
              <span className="block text-[10px] font-medium uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>
                Horizon (Days)
              </span>
              <input
                type="number"
                min={1}
                max={365}
                value={days}
                onChange={(e) => setDays(Math.max(1, Math.min(365, Number(e.target.value) || 30)))}
                className="tabular-mono w-full rounded px-2.5 py-1.5 text-[11.5px] outline-none"
                style={{ background: 'var(--surface-inset)', border: '1px solid var(--line)', color: 'var(--text-primary)' }}
              />
            </label>

            <label className="space-y-1 text-[10.5px]">
              <span className="flex items-center justify-between text-[10px] font-medium uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>
                <span>Target Price Move</span>
                <strong className="tabular-mono" style={{ color: targetMovePct >= 0 ? 'var(--ok)' : 'var(--danger)' }}>
                  {targetMovePct >= 0 ? '+' : ''}{targetMovePct}%
                </strong>
              </span>
              <input
                type="range"
                min={-50}
                max={100}
                step={1}
                value={targetMovePct}
                onChange={(e) => setTargetMovePct(Number(e.target.value))}
                className="w-full"
                style={{ accentColor: 'var(--accent)' }}
              />
            </label>
          </div>

          {/* Results Strip */}
          <div className="grid grid-cols-2 gap-3 border-t pt-3 sm:grid-cols-4" style={{ borderColor: 'var(--line)' }}>
            <div>
              <p className="text-[10px] uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>LP Value (Ex-Fees)</p>
              <p className="tabular-mono mt-0.5 text-[13px] font-semibold" style={{ color: 'var(--text-primary)' }}>
                {sim.result.usdAnchored && sim.result.lpValueUsd !== null
                  ? formatUsdCompact(sim.result.lpValueUsd)
                  : `${sim.result.lpValueQuote.toLocaleString(undefined, { maximumFractionDigits: 4 })} ${selectedPool.coinB.symbol}`}
              </p>
              <p className="tabular-mono text-[9.5px]" style={{ color: 'var(--text-muted)' }}>
                {sim.result.usdAnchored && sim.result.holdValueUsd !== null
                  ? `HOLD: ${formatUsdCompact(sim.result.holdValueUsd)}`
                  : `HOLD: ${sim.result.holdValueQuote.toLocaleString(undefined, { maximumFractionDigits: 4 })} ${selectedPool.coinB.symbol}`}
              </p>
            </div>

            <div>
              <p className="text-[10px] uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>Impermanent Loss</p>
              <p
                className="tabular-mono mt-0.5 text-[13px] font-semibold"
                style={{
                  color:
                    (sim.result.usdAnchored ? (sim.result.ilUsd ?? 0) : sim.result.ilQuote) < -0.0001
                      ? 'var(--danger)'
                      : 'var(--ok)',
                }}
              >
                {sim.result.usdAnchored && sim.result.ilUsd !== null
                  ? `${sim.result.ilUsd >= 0 ? '+' : '-'}${formatUsdCompact(Math.abs(sim.result.ilUsd))} (${sim.result.ilPct.toFixed(2)}%)`
                  : `${sim.result.ilPct.toFixed(2)}%`}
              </p>
              <p className="tabular-mono text-[9.5px]" style={{ color: 'var(--text-muted)' }}>
                {sim.result.usdAnchored
                  ? 'vs. holding initial split'
                  : `${sim.result.ilQuote >= 0 ? '+' : ''}${sim.result.ilQuote.toLocaleString(undefined, { maximumFractionDigits: 4 })} ${selectedPool.coinB.symbol} vs. HOLD`}
              </p>
            </div>

            <div>
              <p className="text-[10px] uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>Est. Fees ({days}d)</p>
              <p className="tabular-mono mt-0.5 text-[13px] font-semibold" style={{ color: sim.result.estFeeUsd !== null && sim.result.estFeeUsd > 0 ? 'var(--ok)' : 'var(--text-secondary)' }}>
                {sim.result.estFeeUsd !== null ? formatUsdCompact(sim.result.estFeeUsd) : 'Unavailable'}
              </p>
              <p className="tabular-mono text-[9.5px]" style={{ color: sim.result.feeMethod === 'POOL_PAUSED' || sim.quotePriceSource === 'unanchored' ? 'var(--warn)' : 'var(--text-muted)' }}>
                {sim.result.feeMethod === 'POOL_PAUSED'
                  ? 'Pool paused — $0 projected fees'
                  : sim.result.activeLiquiditySharePct !== null
                    ? `Active-L ${sim.result.activeLiquiditySharePct.toFixed(3)}% · In-range ~${sim.result.inRangePct.toFixed(0)}% of move`
                    : sim.quotePriceSource === 'unanchored'
                      ? 'Unanchored — no verified USD mark'
                      : 'Needs pool liquidity & USD mark'}
              </p>
            </div>

            <div>
              <p className="text-[10px] uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>Capital Efficiency</p>
              <p className="tabular-mono mt-0.5 text-[13px] font-semibold" style={{ color: 'var(--accent)' }}>
                {sim.result.concentrationFactorVsFullRange.toFixed(1)}×
              </p>
              <p className="tabular-mono text-[9.5px]" style={{ color: 'var(--text-muted)' }}>
                vs. hypothetical full-range
              </p>
            </div>
          </div>

          <p className="tabular-mono text-[9.5px] leading-relaxed" style={{ color: 'var(--text-muted)' }}>
            {sim.result.feeMethod === 'POOL_PAUSED'
              ? 'Pool paused — $0 projected fees. Active time-in-range is forced to 0%; IL and range bounds remain exact.'
              : sim.result.feeMethod === 'INSTANTANEOUS_ACTIVE_L_ESTIMATE'
                ? `INSTANTANEOUS_ACTIVE_L_ESTIMATE — snapshot at current tick scaled by linear spot-to-target in-range overlap (${sim.result.inRangePct.toFixed(1)}%). Excludes tick-crossing dilution, swap/rebalance costs, and gas.`
                : 'Fee estimate unavailable without a verified canonical USD anchor price or active pool liquidity. Relative IL% and range bounds remain exact.'}
            {sim.quotePriceSource === 'trusted_stable_par_fallback' &&
              ' Warning: Using $1.00 par assumption for a verified trusted stablecoin — not a live oracle mark.'}
            {sim.quotePriceSource === 'unanchored' &&
              ` Warning: Quote token ${selectedPool.coinB.symbol} is unanchored — values shown in quote units, not USD.`}
          </p>
        </section>
      )}
        </>
      )}
    </div>
  );
};
