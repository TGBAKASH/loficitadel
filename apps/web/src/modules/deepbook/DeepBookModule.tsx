import React from 'react';
import {
  Play,
  Pause,
  Droplets,
  ShieldCheck,
  RefreshCw,
  AlertTriangle,
  ArrowRightLeft,
} from 'lucide-react';
import type { DustCoin } from '@lofi-citadel/shared-types';
import {
  SWAP_ROUTE_PAIRS,
  analyzeMultiDexRouteSafety,
  simulateDustForgePtb,
  type DeepCoinSecurityReport,
  type MultiDexComparisonResult,
  type SwapRoutePair,
} from '@lofi-citadel/sui-engine';
import { FrostPanel, TelemetryMetric, DepthTable2D } from '../../design-system';
import {
  fetchDeepBookDirect,
  fetchLiveSuiUsdPrice,
  fetchMultiDexDirect,
  runDeepCoinScanDirect,
} from '../../lib/liveDataClient';
import { downloadShareCardPng } from '../../lib/shareCardPng';
import { TruthBadge } from '../../components/GlobalOverlays';
import { translate } from '../../i18n';
import { citadelBus } from '../../stores/citadelBus';
import { useCitadelStore } from '../../stores/useCitadelStore';

const SAMPLE_DUST: DustCoin[] = [
  { coinObjectId: '0x0001', coinType: '0x1::meme::MEME', symbol: 'MEME', decimals: 9, rawBalance: '500000000', formattedBalance: 0.5, estimatedUsdValue: 1.4, estimatedLofiOut: 22.8, isSuspicious: false, selected: true },
  { coinObjectId: '0x0002', coinType: '0x2::airdrop::BAIT', symbol: 'L\u041eFI-FREE', decimals: 9, rawBalance: '1200000000', formattedBalance: 1.2, estimatedUsdValue: 0.85, estimatedLofiOut: 13.8, isSuspicious: true, selected: false },
  { coinObjectId: '0x0003', coinType: '0x3::small::PBL', symbol: 'PBL', decimals: 6, rawBalance: '4500000', formattedBalance: 4.5, estimatedUsdValue: 2.3, estimatedLofiOut: 37.5, isSuspicious: false, selected: true },
];

export const DeepBookPanel: React.FC = () => {
  const locale = useCitadelStore((s) => s.locale);
  const mode = useCitadelStore((s) => s.mode);
  const poolKey = useCitadelStore((s) => s.selectedPoolKey);
  const setPoolKey = useCitadelStore((s) => s.setPoolKey);
  const book = useCitadelStore((s) => s.bookSnapshot);
  const replayIdx = useCitadelStore((s) => s.replayHourIndex);
  const setReplayIdx = useCitadelStore((s) => s.setReplayHourIndex);
  const replayPlaying = useCitadelStore((s) => s.replayPlaying);
  const setReplayPlaying = useCitadelStore((s) => s.setReplayPlaying);
  const waterSplitBps = useCitadelStore((s) => s.waterSplitBps);
  const setWaterSplitBps = useCitadelStore((s) => s.setWaterSplitBps);
  const setDryRunReceipt = useCitadelStore((s) => s.setDryRunReceipt);
  const setDistrict = useCitadelStore((s) => s.setDistrict);
  const deepbookOrigin = useCitadelStore((s) => s.dataOriginMap.deepbook ?? 'LOCAL_SANDBOX');
  const setBookSnapshotDirect = useCitadelStore((s) => s.setBookSnapshotDirect);
  const pushToast = useCitadelStore((s) => s.pushToast);

  const [tab, setTab] = React.useState<'router' | 'canyon' | 'forge'>('router');
  const [selectedPairId, setSelectedPairId] = React.useState<string>('SUI_LOFI');
  const [amountDraft, setAmountDraft] = React.useState<string>('10');
  const [routingBusy, setRoutingBusy] = React.useState(false);
  const [liveRoute, setLiveRoute] = React.useState<MultiDexComparisonResult | null>(null);
  const [targetTokenAudit, setTargetTokenAudit] = React.useState<DeepCoinSecurityReport | null>(null);
  const [expandedVenue, setExpandedVenue] = React.useState<string | null>(null);
  const [liveSuiUsd, setLiveSuiUsd] = React.useState<number>(0.56);
  const [liveSuiUsdConfirmed, setLiveSuiUsdConfirmed] = React.useState(false);
  const [excludeSpam, setExcludeSpam] = React.useState(true);
  const [anomalyNote, setAnomalyNote] = React.useState<string | null>(null);
  const [curveBusy, setCurveBusy] = React.useState(false);
  const [slippageCurve, setSlippageCurve] = React.useState<Array<{
    multiplier: string;
    amountIn: number;
    bestOut: number;
    effectiveRate: number;
    impactPct: number;
    bestVenue: string;
  }> | null>(null);

  const activePair: SwapRoutePair =
    SWAP_ROUTE_PAIRS.find((p) => p.id === selectedPairId) ?? SWAP_ROUTE_PAIRS[0]!;

  const runLiveMultiDex = React.useCallback(async (pair: SwapRoutePair, amountStr: string) => {
    const parsed = Number(amountStr);
    if (!Number.isFinite(parsed) || parsed <= 0) {
      pushToast({ tone: 'warning', title: 'Invalid Amount', message: 'Enter a positive swap amount.' });
      return;
    }
    setRoutingBusy(true);
    setTargetTokenAudit(null);
    try {
      const scanTarget = pair.to.symbol !== 'SUI' ? pair.to.coinType : pair.from.coinType;
      const [res, suiUsd, safetyRes] = await Promise.all([
        fetchMultiDexDirect({ from: pair.from, to: pair.to, amountIn: parsed }),
        fetchLiveSuiUsdPrice(),
        scanTarget !== '0x2::sui::SUI' ? runDeepCoinScanDirect(scanTarget, 'mainnet').catch(() => null) : Promise.resolve(null),
      ]);
      setLiveRoute(res);
      setLiveSuiUsd(suiUsd.price);
      setLiveSuiUsdConfirmed(suiUsd.live);
      if (safetyRes?.live) setTargetTokenAudit(safetyRes.report);
      if (res.live) {
        const best = res.quotes.find((q) => q.isBest);
        setExpandedVenue(best?.venueId ?? null);
        pushToast({
          tone: res.anomalyWarning ? 'warning' : 'success',
          title: `Live Best Route: ${res.bestVenue}`,
          message: `${parsed} ${pair.from.symbol} → ${res.bestAmountOut.toLocaleString()} ${pair.to.symbol}${res.spreadSavingsPct > 0 ? ` (+${res.spreadSavingsPct}% vs worst)` : ''}`,
        });
      } else {
        pushToast({
          tone: 'warning',
          title: 'Live Routers Unreachable',
          message: 'Public DEX APIs did not respond — nothing faked.',
        });
      }
    } finally {
      setRoutingBusy(false);
    }
  }, [pushToast]);

  const runSlippageCurve = async () => {
    const baseAmt = Number(amountDraft);
    if (!Number.isFinite(baseAmt) || baseAmt <= 0) return;
    setCurveBusy(true);
    try {
      const steps = [
        { label: '0.2×', amt: Math.max(0.1, Number((baseAmt * 0.2).toFixed(4))) },
        { label: '1×', amt: baseAmt },
        { label: '5×', amt: Number((baseAmt * 5).toFixed(4)) },
        { label: '25×', amt: Number((baseAmt * 25).toFixed(4)) },
      ];
      const quotes = await Promise.all(
        steps.map((s) => fetchMultiDexDirect({ from: activePair.from, to: activePair.to, amountIn: s.amt })),
      );
      const valid = quotes
        .map((q, i) => ({ q, s: steps[i]! }))
        .filter((x) => x.q.live && x.q.bestAmountOut > 0);
      if (valid.length === 0) {
        setSlippageCurve(null);
        pushToast({ tone: 'warning', title: 'Curve Unavailable', message: 'Live DEX routers did not return curve quotes.' });
        return;
      }
      const baselineRate = valid[0]!.q.bestAmountOut / valid[0]!.s.amt;
      const rows = valid.map(({ q, s }) => {
        const eff = q.bestAmountOut / s.amt;
        const impact = baselineRate > 0 ? Math.max(0, ((baselineRate - eff) / baselineRate) * 100) : 0;
        return {
          multiplier: s.label,
          amountIn: s.amt,
          bestOut: q.bestAmountOut,
          effectiveRate: eff,
          impactPct: Number(impact.toFixed(3)),
          bestVenue: q.bestVenue.replace(' (Cetus v3)', ''),
        };
      });
      setSlippageCurve(rows);
      pushToast({ tone: 'info', title: 'Live Slippage Curve Ready', message: `Measured price impact across ${rows.length} trade sizes.` });
    } finally {
      setCurveBusy(false);
    }
  };

  // Auto-fetch live multi-DEX comparison & DeepBook SUI_USDC on first open
  const autoFetchedRef = React.useRef(false);
  React.useEffect(() => {
    if (autoFetchedRef.current) return;
    autoFetchedRef.current = true;
    void runLiveMultiDex(SWAP_ROUTE_PAIRS[0]!, '10');
  }, [runLiveMultiDex]);

  const handleRefreshLiveBook = async (overridePool?: string) => {
    const targetPool = overridePool ?? poolKey;
    const res = await fetchDeepBookDirect(targetPool, 'mainnet');
    if (res.live && res.book) {
      setBookSnapshotDirect(res.book, res.dataOrigin);
      setAnomalyNote(
        `${res.anomalyDetected ? 'ANOMALY' : 'HEALTHY'} · imbalance=${res.imbalanceRatio} · whaleWalls=${res.whaleWalls} · spread=${res.book.spreadBps} bps`,
      );
      pushToast({
        tone: res.anomalyDetected ? 'warning' : 'success',
        title: `Live DeepBook v3 (${targetPool})`,
        message: `Mid ${res.book.midPrice.toFixed(5)} ${res.book.quoteSymbol} · ${res.book.spreadBps} bps.`,
      });
    } else {
      setAnomalyNote(`No live DeepBook pool for ${targetPool} (${res.error ?? 'offline'}) — try SUI/USDC or DEEP/SUI.`);
      pushToast({
        tone: 'info',
        title: 'Indexer Unavailable',
        message: res.error ?? 'Showing deterministic 24h canyon snapshot.',
      });
    }
  };

  React.useEffect(() => {
    if (!replayPlaying) return;
    const id = window.setInterval(() => {
      setReplayIdx((replayIdx + 1) % 24);
    }, 650);
    return () => window.clearInterval(id);
  }, [replayPlaying, replayIdx, setReplayIdx]);

  const selectedCoins = SAMPLE_DUST.filter((c) => !(excludeSpam && c.isSuspicious));
  const routeAdvisory = React.useMemo(
    () =>
      liveRoute
        ? analyzeMultiDexRouteSafety(liveRoute, {
            isRegulatedDenyCap: targetTokenAudit?.isRegulated,
            honeypotRetentionPct: targetTokenAudit?.honeypot.tested
              ? targetTokenAudit.honeypot.retentionPct
              : undefined,
          })
        : null,
    [liveRoute, targetTokenAudit],
  );

  return (
    <div className="pointer-events-auto flex w-full flex-col gap-3">
      <FrostPanel
        eyebrow="MULTI-DEX META-ROUTER · DEEPBOOK V3 CLOB"
        title="Live Sui Swap Router & DeepBook Terminal"
        subtitle="Compares real Mainnet quotes head-to-head across Cetus, Turbos, Bluefin, DeepBook v3, FlowX, and Aftermath SOR — zero API keys."
        variant="elevated"
        action={<TruthBadge origin={tab === 'router' && liveRoute?.live ? 'LIVE_MAINNET' : deepbookOrigin} />}
      >
        <div className="mb-3 flex gap-1 rounded-xl bg-[#05090F]/60 p-1">
          {([
            ['router', 'Live Multi-DEX Router'],
            ['canyon', 'DeepBook Orderbook'],
            ['forge', 'Dust → Water Split'],
          ] as const).map(([k, label]) => (
            <button
              key={k}
              type="button"
              onClick={() => setTab(k)}
              className={`flex-1 rounded-lg py-1.5 text-[11px] font-semibold transition ${
                tab === k ? 'bg-[#38BDF8] text-[#05090F]' : 'text-[#7B95B5] hover:text-[#EDF4FC]'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        {tab === 'router' && (
          <div className="space-y-3">
            {/* Token Pair Buttons */}
            <div className="flex flex-wrap gap-1.5">
              {SWAP_ROUTE_PAIRS.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => {
                    setSelectedPairId(p.id);
                    const nextAmt = String(p.defaultAmountIn);
                    setAmountDraft(nextAmt);
                    setSlippageCurve(null);
                    void runLiveMultiDex(p, nextAmt);
                  }}
                  className={`tabular-mono rounded-lg border px-2.5 py-1 text-[10px] font-semibold transition ${
                    selectedPairId === p.id
                      ? 'border-[#38BDF8] bg-[#38BDF8] text-[#05090F]'
                      : 'border-[#BADCFF]/15 bg-[#05090F]/55 text-[#7B95B5] hover:text-[#EDF4FC]'
                  }`}
                >
                  {p.label}
                </button>
              ))}
            </div>

            {/* Amount + Live Fetch CTA */}
            <div className="flex flex-wrap items-center gap-2">
              <div className="flex flex-1 items-center gap-2 rounded-xl border border-[#BADCFF]/15 bg-[#05090F]/70 px-3 py-2">
                <ArrowRightLeft className="h-3.5 w-3.5 shrink-0 text-[#38BDF8]" />
                <input
                  type="number"
                  min="0.01"
                  step="any"
                  value={amountDraft}
                  onChange={(e) => setAmountDraft(e.target.value)}
                  aria-label="Swap input amount"
                  className="tabular-mono w-full bg-transparent text-xs text-[#EDF4FC] outline-none"
                />
                <span className="tabular-mono text-[10px] font-semibold text-[#7B95B5]">{activePair.from.symbol}</span>
              </div>
              <button
                type="button"
                disabled={routingBusy}
                onClick={() => void runLiveMultiDex(activePair, amountDraft)}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#38BDF8] px-4 py-2 text-xs font-semibold text-[#05090F] disabled:opacity-50"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${routingBusy ? 'animate-spin' : ''}`} />
                {routingBusy ? 'Quoting 7 Venues…' : 'Compare Live'}
              </button>
            </div>

            {/* Cross-Aggregator Summary KPIs */}
            {liveRoute && (
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                <TelemetryMetric label="Best Venue" value={liveRoute.bestVenue.replace(' (Cetus v3)', '')} accent="aqua" />
                <TelemetryMetric
                  label={`Best Out (${liveRoute.to.symbol})`}
                  value={liveRoute.bestAmountOut > 0 ? liveRoute.bestAmountOut.toLocaleString(undefined, { maximumFractionDigits: 4 }) : '—'}
                  accent="ice"
                />
                <TelemetryMetric
                  label="Edge vs Worst"
                  value={liveRoute.spreadSavingsPct > 0 ? `+${liveRoute.spreadSavingsPct}%` : '0%'}
                  accent="gold"
                />
                <TelemetryMetric
                  label="Cetus vs Aftermath"
                  value={`${liveRoute.crossAggregatorDeltaPct}%`}
                  caption={liveSuiUsdConfirmed ? `SUI ≈ $${liveSuiUsd}` : 'est. SUI'}
                  accent={liveRoute.crossAggregatorDeltaPct >= 3 ? 'rose' : 'neutral'}
                />
              </div>
            )}

            {liveRoute?.anomalyWarning && (
              <div className="flex items-start gap-2 rounded-xl border border-[#F43F5E]/40 bg-[#F43F5E]/12 px-3 py-2 text-[11px] text-[#EDF4FC]">
                <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#F43F5E]" />
                <span>{liveRoute.anomalyWarning}</span>
              </div>
            )}

            {/* CoW-Style Surplus Proof, Slippage & MEV Risk Advisor */}
            {liveRoute && routeAdvisory && liveRoute.live && (
              <div className="space-y-2.5 rounded-xl border border-[#2DD4BF]/35 bg-[#05090F]/75 p-3.5 text-[11px]">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <ShieldCheck className="h-4 w-4 text-[#2DD4BF]" />
                    <span className="font-semibold text-[#EDF4FC]">
                      Surplus Proof &amp; MEV / Slippage Advisor
                    </span>
                    <span
                      className={`tabular-mono rounded-full px-2 py-0.5 text-[9px] font-bold ${
                        routeAdvisory.mevRisk === 'LOW'
                          ? 'bg-[#2DD4BF]/20 text-[#2DD4BF]'
                          : routeAdvisory.mevRisk === 'MEDIUM'
                            ? 'bg-[#F59E0B]/20 text-[#F59E0B]'
                            : 'bg-[#F43F5E]/20 text-[#F43F5E]'
                      }`}
                    >
                      MEV {routeAdvisory.mevRisk} ({routeAdvisory.mevScore}/100)
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      void downloadShareCardPng({
                        eyebrow: 'Surplus Proof & MEV Receipt',
                        headline: `${routeAdvisory.recommendedVenue} Won`,
                        gradeOrBadge: `+${routeAdvisory.surplusVsWorstPct}%`,
                        accentTone: 'lime',
                        targetSnippet: `${amountDraft} ${activePair.from.symbol} → ${liveRoute.bestAmountOut.toLocaleString()} ${activePair.to.symbol}`,
                        provenanceLabel: 'LIVE MAINNET',
                        metrics: [
                          { label: 'Rec. Slippage', value: `${routeAdvisory.recommendedSlippagePct}%` },
                          { label: 'Min Out', value: String(routeAdvisory.minAmountOutGuaranteed.toLocaleString(undefined, { maximumFractionDigits: 3 })) },
                          { label: 'MEV Risk', value: routeAdvisory.mevRisk },
                          { label: 'Strategy', value: routeAdvisory.strategy === 'SINGLE_SHOT' ? '1-Shot' : `${routeAdvisory.recommendedChunks}x Split` },
                        ],
                        bullets: [
                          routeAdvisory.actionAdvice,
                          `Surplus vs worst pool: +${routeAdvisory.surplusVsWorst.toLocaleString()} ${activePair.to.symbol}`,
                          ...(targetTokenAudit ? [`AEGIS v2 Token Check: Grade ${targetTokenAudit.grade} (${targetTokenAudit.score}/100)`] : []),
                        ],
                        footerNote: 'Cetus v3 + Aftermath SOR · Zero batch wait · loficitadel.tgbakash64.workers.dev',
                      }, `surplus-proof-${activePair.id.toLowerCase()}.png`)
                    }
                    className="rounded-lg border border-[#38BDF8]/40 bg-[#38BDF8]/15 px-2.5 py-1 text-[10px] font-semibold text-[#38BDF8]"
                  >
                    Share Proof PNG
                  </button>
                </div>

                <div className="grid grid-cols-2 gap-2 text-[10px] sm:grid-cols-4">
                  <div className="rounded-lg border border-[#BADCFF]/10 bg-[#05090F]/80 p-2">
                    <p className="text-[#7B95B5]">Recommended Slippage</p>
                    <p className="tabular-mono font-semibold text-[#38BDF8]">{routeAdvisory.recommendedSlippagePct}% ({routeAdvisory.recommendedSlippageBps} bps)</p>
                  </div>
                  <div className="rounded-lg border border-[#BADCFF]/10 bg-[#05090F]/80 p-2">
                    <p className="text-[#7B95B5]">Min Guaranteed Out</p>
                    <p className="tabular-mono font-semibold text-[#EDF4FC]">
                      {routeAdvisory.minAmountOutGuaranteed.toLocaleString(undefined, { maximumFractionDigits: 4 })} {activePair.to.symbol}
                    </p>
                  </div>
                  <div className="rounded-lg border border-[#BADCFF]/10 bg-[#05090F]/80 p-2">
                    <p className="text-[#7B95B5]">Surplus vs Median</p>
                    <p className="tabular-mono font-semibold text-[#2DD4BF]">
                      +{routeAdvisory.surplusVsMedian.toLocaleString(undefined, { maximumFractionDigits: 3 })} ({routeAdvisory.surplusVsMedianPct}%)
                    </p>
                  </div>
                  <div className="rounded-lg border border-[#BADCFF]/10 bg-[#05090F]/80 p-2">
                    <p className="text-[#7B95B5]">Execution Mode</p>
                    <p className="tabular-mono font-semibold text-[#EDF4FC]">
                      {routeAdvisory.strategy === 'SINGLE_SHOT' ? 'Single Swap' : `${routeAdvisory.recommendedChunks}x Split`}
                    </p>
                  </div>
                </div>

                <p className="leading-relaxed text-[#EDF4FC]">{routeAdvisory.actionAdvice}</p>
                {targetTokenAudit && (
                  <p className="tabular-mono text-[10px] text-[#7B95B5]">
                    AEGIS v2 token check ({targetTokenAudit.metadata?.symbol ?? activePair.to.symbol}):{' '}
                    <strong className={targetTokenAudit.score >= 85 ? 'text-[#2DD4BF]' : targetTokenAudit.score >= 60 ? 'text-[#F59E0B]' : 'text-[#F43F5E]'}>
                      Grade {targetTokenAudit.grade} ({targetTokenAudit.score}/100)
                    </strong>
                    {targetTokenAudit.isRegulated ? ' · REGULATED DenyCap active!' : ' · Zero DenyCap freeze authority'}
                  </p>
                )}
                {routeAdvisory && liveRoute.live && (
                  <div className="space-y-2 border-t border-[#BADCFF]/10 pt-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-[10px] text-[#7B95B5]">
                        Price impact changes sharply with order size — test live Mainnet depth across 4 sizes:
                      </span>
                      <button
                        type="button"
                        disabled={curveBusy}
                        onClick={() => void runSlippageCurve()}
                        className="rounded-lg border border-[#BADCFF]/20 bg-[#05090F] px-2.5 py-1 text-[10px] font-semibold text-[#EDF4FC] hover:border-[#38BDF8]/50 disabled:opacity-50"
                      >
                        {curveBusy ? 'Measuring 4 Sizes…' : 'Measure Slippage Curve'}
                      </button>
                    </div>
                    {slippageCurve && slippageCurve.length > 0 && (
                      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                        {slippageCurve.map((pt) => {
                          const barPct = Math.min(100, Math.max(8, pt.impactPct * 12));
                          const tone = pt.impactPct >= 2 ? 'bg-[#F43F5E]' : pt.impactPct >= 0.6 ? 'bg-[#F59E0B]' : 'bg-[#2DD4BF]';
                          return (
                            <div key={pt.multiplier} className="rounded-lg border border-[#BADCFF]/10 bg-[#05090F]/80 p-2 text-[10px]">
                              <div className="flex items-center justify-between tabular-mono">
                                <span className="font-semibold text-[#EDF4FC]">{pt.multiplier} ({pt.amountIn} {activePair.from.symbol})</span>
                                <span className={pt.impactPct >= 2 ? 'text-[#F43F5E]' : pt.impactPct >= 0.6 ? 'text-[#F59E0B]' : 'text-[#2DD4BF]'}>
                                  -{pt.impactPct}%
                                </span>
                              </div>
                              <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-[#0B121D]">
                                <div className={`h-full rounded-full ${tone}`} style={{ width: `${barPct}%` }} />
                              </div>
                              <p className="tabular-mono mt-1 text-[9px] text-[#7B95B5]">
                                {pt.bestOut.toLocaleString(undefined, { maximumFractionDigits: 2 })} {activePair.to.symbol} · {pt.bestVenue}
                              </p>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}

            {/* Venue Race List with Expandable Split/Hop Breakdown */}
            <div className="space-y-1.5">
              {routingBusy && !liveRoute && (
                <p className="py-6 text-center text-xs text-[#7B95B5]">
                  Querying Cetus v3, Turbos, Bluefin, DeepBook v3, FlowX &amp; Aftermath SOR live on Sui Mainnet…
                </p>
              )}
              {(liveRoute?.quotes ?? []).map((q) => {
                const isExpanded = expandedVenue === q.venueId;
                return (
                  <div
                    key={q.venueId}
                    className={`rounded-xl border px-3 py-2.5 text-xs transition ${
                      q.isBest
                        ? 'border-[#38BDF8]/55 bg-[#38BDF8]/10'
                        : 'border-[#BADCFF]/10 bg-[#05090F]/45'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => setExpandedVenue(isExpanded ? null : q.venueId)}
                      className="flex w-full items-center justify-between gap-2 text-left"
                    >
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-semibold text-[#EDF4FC]">{q.venueLabel}</span>
                        {q.isBest && (
                          <span className="tabular-mono rounded-full bg-[#38BDF8] px-2 py-0.5 text-[9px] font-bold text-[#05090F]">
                            BEST
                          </span>
                        )}
                        {q.ok && q.protocolsUsed.length > 0 && (
                          <span className="tabular-mono text-[9px] text-[#7B95B5]">
                            via {q.protocolsUsed.join(' + ')} · {q.hopCount} hop{q.hopCount === 1 ? '' : 's'}
                          </span>
                        )}
                      </div>
                      <div className="text-right tabular-mono">
                        {q.ok ? (
                          <>
                            <span className="font-semibold text-[#EDF4FC]">
                              {q.amountOut.toLocaleString(undefined, { maximumFractionDigits: 4 })} {activePair.to.symbol}
                            </span>
                            <span className="ml-2 text-[10px] text-[#7B95B5]">
                              {q.avgFeeBps}bps · {q.latencyMs}ms
                            </span>
                          </>
                        ) : (
                          <span className="text-[10px] text-[#7B95B5]">
                            {q.error ?? 'No pool'}
                          </span>
                        )}
                      </div>
                    </button>

                    {isExpanded && q.ok && q.hops.length > 0 && (
                      <div className="mt-2 space-y-1 border-t border-[#BADCFF]/10 pt-2">
                        {q.hops.map((h, i) => (
                          <div key={`${q.venueId}-hop-${i}`} className="tabular-mono flex flex-wrap items-center justify-between gap-2 text-[10px] text-[#7B95B5]">
                            <span>
                              {h.splitPct > 0 ? `${h.splitPct}%` : 'hop'} · <strong className="text-[#EDF4FC]">{h.protocol}</strong> ({h.fromCoin} → {h.toCoin})
                            </span>
                            <span>
                              pool {h.poolId.slice(0, 10)}… · fee {h.feeBps}bps
                            </span>
                          </div>
                        ))}
                        <p className="tabular-mono pt-1 text-[10px] text-[#7B95B5]">
                          Effective rate: 1 {activePair.from.symbol} = {q.effectivePrice} {activePair.to.symbol} · Est. gas: {q.gasEstimateSui} SUI · Source: {q.source}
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
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="tabular-mono text-[10px] text-[#7B95B5]">
                {anomalyNote ?? 'Click Fetch Live to read real DeepBook v3 L2 depth on Mainnet'}
              </span>
              <button
                type="button"
                onClick={() => void handleRefreshLiveBook()}
                className="shrink-0 rounded-lg border border-[#2DD4BF]/35 px-3 py-1 text-[10px] font-semibold text-[#2DD4BF]"
              >
                Fetch Live Orderbook
              </button>
            </div>
            <div className="flex gap-1.5">
              {['SUI_USDC', 'DEEP_SUI', 'LOFI_SUI'].map((pk) => (
                <button
                  key={pk}
                  type="button"
                  onClick={() => {
                    setPoolKey(pk);
                    if (pk !== 'LOFI_SUI') void handleRefreshLiveBook(pk);
                  }}
                  className={`tabular-mono flex-1 rounded-lg px-2 py-1 text-[10px] font-semibold transition ${
                    poolKey === pk ? 'bg-[#38BDF8] text-[#05090F]' : 'border border-[#BADCFF]/12 bg-[#05090F]/50 text-[#7B95B5]'
                  }`}
                >
                  {pk.replace('_', '/')}
                </button>
              ))}
            </div>
            <div className="grid grid-cols-2 gap-2">
              <TelemetryMetric label="Mid Price" value={book.midPrice.toFixed(5)} unit={book.quoteSymbol} accent="ice" />
              <TelemetryMetric label="Spread" value={book.spreadBps.toFixed(1)} unit="bps" accent="aqua" />
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setReplayPlaying(!replayPlaying)}
                className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[#2DD4BF]/20 text-[#2DD4BF]"
                aria-label="Play 24h depth replay"
              >
                {replayPlaying ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
              </button>
              <div className="flex-1">
                <div className="mb-0.5 flex justify-between text-[10px] text-[#7B95B5]">
                  <span>{translate(locale, 'deepbook.replay24h')}</span>
                  <span className="tabular-mono text-[#EDF4FC]">T-{23 - replayIdx}h</span>
                </div>
                <input type="range" min={0} max={23} value={replayIdx} aria-label="24-hour orderbook depth replay hour" onChange={(e) => setReplayIdx(Number(e.target.value))} className="w-full accent-[#2DD4BF]" />
              </div>
            </div>
            <DepthTable2D book={book} rows={mode === 'pro' ? 8 : 5} />
          </div>
        )}

        {tab === 'forge' && (
          <div className="space-y-3">
            <p className="text-[11px] text-[#7B95B5]">
              Pricing basis: <strong className="tabular-mono text-[#EDF4FC]">1 SUI = ${liveSuiUsd}</strong> ({liveSuiUsdConfirmed ? 'Live DeepBook SUI_USDC' : 'Estimated'})
            </p>
            <label className="flex cursor-pointer items-center justify-between rounded-lg border border-[#F43F5E]/25 bg-[#F43F5E]/10 px-3 py-2 text-[11px] text-[#EDF4FC]">
              <span>Auto-exclude suspicious bait coins (homoglyph `LОFI-FREE`)</span>
              <input type="checkbox" checked={excludeSpam} onChange={(e) => setExcludeSpam(e.target.checked)} className="accent-[#2DD4BF]" />
            </label>
            <div className="mb-1 flex items-center justify-between text-xs">
              <span className="inline-flex items-center gap-1.5 text-[#EDF4FC]">
                <Droplets className="h-3.5 w-3.5 text-[#2DD4BF]" /> {translate(locale, 'deepbook.waterSplit')}
              </span>
              <span className="tabular-mono font-semibold text-[#2DD4BF]">{(waterSplitBps / 100).toFixed(0)}%</span>
            </div>
            <input type="range" min={100} max={500} step={100} value={waterSplitBps} aria-label="Clean-water donation split percentage" onChange={(e) => setWaterSplitBps(Number(e.target.value))} className="w-full accent-[#2DD4BF]" />
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => {
                  const receipt = simulateDustForgePtb(selectedCoins, waterSplitBps, liveSuiUsd);
                  setDryRunReceipt(receipt);
                  citadelBus.emit({
                    type: 'deepbook.swap_simulated',
                    poolKey,
                    waterDonationSui: receipt.waterDonationSui,
                    litersFunded: receipt.estimatedLitersFunded,
                    siteId: 'pk-thar',
                  });
                  pushToast({
                    tone: 'info',
                    title: 'Dry-Run Simulation Complete',
                    message: `Previewed ${receipt.estimatedLitersFunded.toLocaleString()} L split @ $${liveSuiUsd}/SUI — zero funds moved.`,
                  });
                }}
                className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-[#2DD4BF] px-3 py-2 text-xs font-semibold text-[#05090F]"
              >
                <ShieldCheck className="h-4 w-4" />
                {translate(locale, 'deepbook.simulatePtb')}
              </button>
              <button
                type="button"
                onClick={() => setDistrict('wellspring')}
                className="inline-flex items-center justify-center rounded-xl border border-[#2DD4BF]/40 px-3 py-2 text-xs text-[#2DD4BF]"
                title="Jump to Wellspring to view live Water Arc"
              >
                <Droplets className="h-4 w-4" />
              </button>
            </div>
          </div>
        )}
      </FrostPanel>
    </div>
  );
};
