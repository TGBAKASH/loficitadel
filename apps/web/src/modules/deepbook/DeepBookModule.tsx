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
  SUPPORTED_SWAP_TOKENS,
  analyzeMultiDexRouteSafety,
  simulateDustForgePtb,
  type DeepCoinSecurityReport,
  type DexTokenSpec,
  type MultiDexComparisonResult,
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
  const [fromToken, setFromToken] = React.useState<DexTokenSpec>(SUPPORTED_SWAP_TOKENS[0]!);
  const [toToken, setToToken] = React.useState<DexTokenSpec>(SUPPORTED_SWAP_TOKENS[3]!); // LOFI
  const [customCoinDraft, setCustomCoinDraft] = React.useState<string>('');
  const [showCustomCoin, setShowCustomCoin] = React.useState<boolean>(false);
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

  const runCounterRef = React.useRef(0);
  const runLiveMultiDex = React.useCallback(async (from: DexTokenSpec, to: DexTokenSpec, amountStr: string) => {
    const parsed = Number(amountStr);
    if (!Number.isFinite(parsed) || parsed <= 0) {
      pushToast({ tone: 'warning', title: 'Invalid Amount', message: 'Enter a positive swap amount.' });
      return;
    }
    if (from.coinType === to.coinType) {
      pushToast({ tone: 'warning', title: 'Same Token Selected', message: 'Choose two different coins to compare routes.' });
      return;
    }
    const runId = ++runCounterRef.current;
    setRoutingBusy(true);
    setTargetTokenAudit(null);
    setLiveRoute(null);
    try {
      // Non-blocking side queries so DEX quotes stream in immediately!
      void fetchLiveSuiUsdPrice().then((suiUsd) => {
        if (runCounterRef.current !== runId) return;
        setLiveSuiUsd(suiUsd.price);
        setLiveSuiUsdConfirmed(suiUsd.live);
      });
      const scanTarget = to.symbol !== 'SUI' ? to.coinType : from.coinType;
      if (scanTarget !== '0x2::sui::SUI') {
        void runDeepCoinScanDirect(scanTarget, 'mainnet')
          .then((safetyRes) => {
            if (runCounterRef.current !== runId) return;
            if (safetyRes.live) setTargetTokenAudit(safetyRes.report);
          })
          .catch(() => null);
      }

      const res = await fetchMultiDexDirect({
        from,
        to,
        amountIn: parsed,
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
        pushToast({
          tone: res.anomalyWarning ? 'warning' : 'success',
          title: `Live Best Route: ${res.bestVenue}`,
          message: `${parsed} ${from.symbol} → ${res.bestAmountOut.toLocaleString()} ${to.symbol}${res.spreadSavingsPct > 0 ? ` (+${res.spreadSavingsPct}% vs worst)` : ''}`,
        });
      } else {
        pushToast({
          tone: 'warning',
          title: 'Live Routers Unreachable',
          message: 'Public DEX APIs did not respond — nothing faked.',
        });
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
    setSlippageCurve(null);
    void runLiveMultiDex(nextFrom, nextTo, amountDraft);
  };

  const handleApplyCustomCoin = (slot: 'from' | 'to') => {
    const raw = customCoinDraft.trim();
    if (!/^0x[0-9a-fA-F]{1,64}::[A-Za-z_][A-Za-z0-9_]*::[A-Za-z_][A-Za-z0-9_]*$/.test(raw)) {
      pushToast({ tone: 'warning', title: 'Invalid Coin Type', message: 'Use format 0x...::module::SYMBOL' });
      return;
    }
    const parts = raw.split('::');
    const symbol = (parts[2] ?? 'COIN').toUpperCase().slice(0, 10);
    const custom: DexTokenSpec = { symbol, coinType: raw, decimals: 9 };
    const nextFrom = slot === 'from' ? custom : fromToken;
    const nextTo = slot === 'to' ? custom : toToken;
    if (slot === 'from') setFromToken(custom);
    else setToToken(custom);
    setShowCustomCoin(false);
    setCustomCoinDraft('');
    setSlippageCurve(null);
    void runLiveMultiDex(nextFrom, nextTo, amountDraft);
  };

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
        steps.map((s) => fetchMultiDexDirect({ from: fromToken, to: toToken, amountIn: s.amt })),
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

  // Auto-fetch live multi-DEX comparison on first open
  const autoFetchedRef = React.useRef(false);
  React.useEffect(() => {
    if (autoFetchedRef.current) return;
    autoFetchedRef.current = true;
    void runLiveMultiDex(SUPPORTED_SWAP_TOKENS[0]!, SUPPORTED_SWAP_TOKENS[3]!, '10');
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
        <div className="mb-3 flex gap-1 rounded-xl bg-[#F7F4EC] p-1">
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
                tab === k ? 'bg-[#4D7EAF] text-[#FFFDF7]' : 'text-[#43505C] hover:text-[#1B2430]'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        {tab === 'router' && (
          <div className="space-y-4">
            {/* Astra 6.3 Coin-A -> Coin-B Pair Bar with Flip + Custom Coin */}
            <div className="grid grid-cols-1 items-center gap-2 sm:grid-cols-[1fr_36px_1fr_auto]">
              <div
                className="flex items-center gap-2 rounded-2xl px-3.5 py-2.5"
                style={{ background: 'var(--glass-inset)', border: '1px solid var(--glass-border)' }}
              >
                <input
                  type="number"
                  min="0.01"
                  step="any"
                  value={amountDraft}
                  onChange={(e) => setAmountDraft(e.target.value)}
                  aria-label="Swap input amount"
                  className="tabular-mono w-full bg-transparent text-sm font-medium outline-none"
                  style={{ color: 'var(--text-primary)' }}
                />
                <select
                  aria-label="From coin"
                  value={fromToken.coinType}
                  onChange={(e) => {
                    const found = SUPPORTED_SWAP_TOKENS.find((t) => t.coinType === e.target.value);
                    if (found) {
                      setFromToken(found);
                      setSlippageCurve(null);
                      void runLiveMultiDex(found, toToken, amountDraft);
                    }
                  }}
                  className="tabular-mono shrink-0 rounded-full px-2.5 py-1 text-xs font-semibold outline-none"
                  style={{ background: 'var(--glass-bg-strong)', color: 'var(--text-primary)', border: '1px solid var(--glass-border)' }}
                >
                  {SUPPORTED_SWAP_TOKENS.map((t) => (
                    <option key={t.coinType} value={t.coinType}>{t.symbol}</option>
                  ))}
                  {!SUPPORTED_SWAP_TOKENS.some((t) => t.coinType === fromToken.coinType) && (
                    <option value={fromToken.coinType}>{fromToken.symbol}</option>
                  )}
                </select>
              </div>

              <button
                type="button"
                onClick={handleFlipPair}
                aria-label="Flip swap pair"
                title="Swap direction"
                className="btn-secondary mx-auto inline-flex h-9 w-9 items-center justify-center rounded-full"
              >
                <ArrowRightLeft className="h-3.5 w-3.5" />
              </button>

              <div
                className="flex items-center justify-between gap-2 rounded-2xl px-3.5 py-2.5"
                style={{ background: 'var(--glass-inset)', border: '1px solid var(--glass-border)' }}
              >
                <span className="tabular-mono truncate text-sm font-medium" style={{ color: liveRoute?.bestAmountOut ? 'var(--text-primary)' : 'var(--text-muted)' }}>
                  {liveRoute?.bestAmountOut
                    ? liveRoute.bestAmountOut.toLocaleString(undefined, { maximumFractionDigits: 4 })
                    : routingBusy ? 'Quoting…' : '—'}
                </span>
                <select
                  aria-label="To coin"
                  value={toToken.coinType}
                  onChange={(e) => {
                    const found = SUPPORTED_SWAP_TOKENS.find((t) => t.coinType === e.target.value);
                    if (found) {
                      setToToken(found);
                      setSlippageCurve(null);
                      void runLiveMultiDex(fromToken, found, amountDraft);
                    }
                  }}
                  className="tabular-mono shrink-0 rounded-full px-2.5 py-1 text-xs font-semibold outline-none"
                  style={{ background: 'var(--glass-bg-strong)', color: 'var(--text-primary)', border: '1px solid var(--glass-border)' }}
                >
                  {SUPPORTED_SWAP_TOKENS.map((t) => (
                    <option key={t.coinType} value={t.coinType}>{t.symbol}</option>
                  ))}
                  {!SUPPORTED_SWAP_TOKENS.some((t) => t.coinType === toToken.coinType) && (
                    <option value={toToken.coinType}>{toToken.symbol}</option>
                  )}
                </select>
              </div>

              <button
                type="button"
                disabled={routingBusy}
                onClick={() => void runLiveMultiDex(fromToken, toToken, amountDraft)}
                className="btn-primary inline-flex h-11 items-center justify-center gap-1.5 rounded-full px-5 text-xs font-semibold disabled:opacity-60"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${routingBusy ? 'animate-spin' : ''}`} />
                {routingBusy ? 'Quoting…' : 'Compare'}
              </button>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
              <button
                type="button"
                onClick={() => setShowCustomCoin((v) => !v)}
                className="transition hover:opacity-80"
                style={{ color: 'var(--accent)' }}
              >
                {showCustomCoin ? 'Cancel custom coin' : '+ Paste any 0x... coin type'}
              </button>
              <span className="tabular-mono" style={{ color: 'var(--text-muted)' }}>
                {liveSuiUsdConfirmed ? `SUI ≈ $${liveSuiUsd}` : 'Live Mainnet · zero API keys'}
              </span>
            </div>

            {showCustomCoin && (
              <div className="flex flex-wrap items-center gap-2">
                <input
                  value={customCoinDraft}
                  onChange={(e) => setCustomCoinDraft(e.target.value)}
                  placeholder="0x...::module::SYMBOL"
                  aria-label="Custom Sui coin type"
                  className="tabular-mono flex-1 rounded-xl px-3 py-2 text-xs outline-none"
                  style={{ background: 'var(--glass-inset)', border: '1px solid var(--glass-border)', color: 'var(--text-primary)' }}
                />
                <button type="button" onClick={() => handleApplyCustomCoin('from')} className="btn-secondary rounded-full px-3 py-1.5 text-[11px] font-medium">Set From</button>
                <button type="button" onClick={() => handleApplyCustomCoin('to')} className="btn-primary rounded-full px-3 py-1.5 text-[11px] font-semibold">Set To</button>
              </div>
            )}

            {/* Compact Single-Line Summary Strip (replaces 4 giant KPI boxes!) */}
            {liveRoute && liveRoute.live && (
              <div
                className="flex flex-wrap items-center justify-between gap-x-5 gap-y-2 py-2.5 text-xs"
                style={{ borderTop: '1px solid var(--glass-border)', borderBottom: '1px solid var(--glass-border)' }}
              >
                <span>
                  <span style={{ color: 'var(--text-muted)' }}>Best </span>
                  <strong className="font-semibold" style={{ color: 'var(--text-primary)' }}>
                    {liveRoute.bestVenue.replace(' (Cetus v3)', '')}
                  </strong>
                </span>
                <span className="tabular-mono">
                  <span style={{ color: 'var(--text-muted)' }}>Out </span>
                  <strong style={{ color: 'var(--ok)' }}>
                    {liveRoute.bestAmountOut.toLocaleString(undefined, { maximumFractionDigits: 4 })} {toToken.symbol}
                  </strong>
                </span>
                <span className="tabular-mono" style={{ color: 'var(--text-secondary)' }}>
                  +{liveRoute.spreadSavingsPct}% vs worst
                </span>
              </div>
            )}

            {liveRoute?.anomalyWarning && (
              <div className="flex items-start gap-2 rounded-xl border border-[#B05C74]/40 bg-[#B05C74]/12 px-3 py-2 text-[11px] text-[#1B2430]">
                <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#B05C74]" />
                <span>{liveRoute.anomalyWarning}</span>
              </div>
            )}

            {/* CoW-Style Surplus Proof, Slippage & MEV Risk Advisor */}
            {liveRoute && routeAdvisory && liveRoute.live && (
              <div className="space-y-2.5 rounded-xl border border-[#3D7672]/35 bg-[#F7F4EC] p-3.5 text-[11px]">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <ShieldCheck className="h-4 w-4 text-[#3D7672]" />
                    <span className="font-semibold text-[#1B2430]">
                      Surplus Proof &amp; MEV / Slippage Advisor
                    </span>
                    <span
                      className={`tabular-mono rounded-full px-2 py-0.5 text-[9px] font-bold ${
                        routeAdvisory.mevRisk === 'LOW'
                          ? 'bg-[#3D7672]/20 text-[#3D7672]'
                          : routeAdvisory.mevRisk === 'MEDIUM'
                            ? 'bg-[#A5844A]/20 text-[#A5844A]'
                            : 'bg-[#B05C74]/20 text-[#B05C74]'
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
                        targetSnippet: `${amountDraft} ${fromToken.symbol} → ${liveRoute.bestAmountOut.toLocaleString()} ${toToken.symbol}`,
                        provenanceLabel: 'LIVE MAINNET',
                        metrics: [
                          { label: 'Rec. Slippage', value: `${routeAdvisory.recommendedSlippagePct}%` },
                          { label: 'Min Out', value: String(routeAdvisory.minAmountOutGuaranteed.toLocaleString(undefined, { maximumFractionDigits: 3 })) },
                          { label: 'MEV Risk', value: routeAdvisory.mevRisk },
                          { label: 'Strategy', value: routeAdvisory.strategy === 'SINGLE_SHOT' ? '1-Shot' : `${routeAdvisory.recommendedChunks}x Split` },
                        ],
                        bullets: [
                          routeAdvisory.actionAdvice,
                          `Surplus vs worst pool: +${routeAdvisory.surplusVsWorst.toLocaleString()} ${toToken.symbol}`,
                          ...(targetTokenAudit ? [`AEGIS v2 Token Check: Grade ${targetTokenAudit.grade} (${targetTokenAudit.score}/100)`] : []),
                        ],
                        footerNote: 'Cetus v3 + Aftermath SOR · Zero batch wait · loficitadel.tgbakash64.workers.dev',
                      }, `surplus-proof-${fromToken.symbol.toLowerCase()}-${toToken.symbol.toLowerCase()}.png`)
                    }
                    className="rounded-lg border border-[#4D7EAF]/40 bg-[#4D7EAF]/15 px-2.5 py-1 text-[10px] font-semibold text-[#4D7EAF]"
                  >
                    Share Proof PNG
                  </button>
                </div>

                <div className="grid grid-cols-2 gap-2 text-[10px] sm:grid-cols-4">
                  <div className="rounded-lg border border-[#D4CFC2] bg-[#F7F4EC] p-2">
                    <p className="text-[#43505C]">Recommended Slippage</p>
                    <p className="tabular-mono font-semibold text-[#4D7EAF]">{routeAdvisory.recommendedSlippagePct}% ({routeAdvisory.recommendedSlippageBps} bps)</p>
                  </div>
                  <div className="rounded-lg border border-[#D4CFC2] bg-[#F7F4EC] p-2">
                    <p className="text-[#43505C]">Min Guaranteed Out</p>
                    <p className="tabular-mono font-semibold text-[#1B2430]">
                      {routeAdvisory.minAmountOutGuaranteed.toLocaleString(undefined, { maximumFractionDigits: 4 })} {toToken.symbol}
                    </p>
                  </div>
                  <div className="rounded-lg border border-[#D4CFC2] bg-[#F7F4EC] p-2">
                    <p className="text-[#43505C]">Surplus vs Median</p>
                    <p className="tabular-mono font-semibold text-[#3D7672]">
                      +{routeAdvisory.surplusVsMedian.toLocaleString(undefined, { maximumFractionDigits: 3 })} ({routeAdvisory.surplusVsMedianPct}%)
                    </p>
                  </div>
                  <div className="rounded-lg border border-[#D4CFC2] bg-[#F7F4EC] p-2">
                    <p className="text-[#43505C]">Execution Mode</p>
                    <p className="tabular-mono font-semibold text-[#1B2430]">
                      {routeAdvisory.strategy === 'SINGLE_SHOT' ? 'Single Swap' : `${routeAdvisory.recommendedChunks}x Split`}
                    </p>
                  </div>
                </div>

                <p className="leading-relaxed text-[#1B2430]">{routeAdvisory.actionAdvice}</p>
                {targetTokenAudit && (
                  <p className="tabular-mono text-[10px] text-[#43505C]">
                    AEGIS v2 token check ({targetTokenAudit.metadata?.symbol ?? toToken.symbol}):{' '}
                    <strong className={targetTokenAudit.score >= 85 ? 'text-[#3D7672]' : targetTokenAudit.score >= 60 ? 'text-[#A5844A]' : 'text-[#B05C74]'}>
                      Grade {targetTokenAudit.grade} ({targetTokenAudit.score}/100)
                    </strong>
                    {targetTokenAudit.isRegulated ? ' · REGULATED DenyCap active!' : ' · Zero DenyCap freeze authority'}
                  </p>
                )}
                {routeAdvisory && liveRoute.live && (
                  <div className="space-y-2 border-t border-[#D4CFC2] pt-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-[10px] text-[#43505C]">
                        Price impact changes sharply with order size — test live Mainnet depth across 4 sizes:
                      </span>
                      <button
                        type="button"
                        disabled={curveBusy}
                        onClick={() => void runSlippageCurve()}
                        className="rounded-lg border border-[#D4CFC2] bg-[#F7F4EC] px-2.5 py-1 text-[10px] font-semibold text-[#1B2430] hover:border-[#4D7EAF]/50 disabled:opacity-50"
                      >
                        {curveBusy ? 'Measuring 4 Sizes…' : 'Measure Slippage Curve'}
                      </button>
                    </div>
                    {slippageCurve && slippageCurve.length > 0 && (
                      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                        {slippageCurve.map((pt) => {
                          const barPct = Math.min(100, Math.max(8, pt.impactPct * 12));
                          const tone = pt.impactPct >= 2 ? 'bg-[#B05C74]' : pt.impactPct >= 0.6 ? 'bg-[#A5844A]' : 'bg-[#3D7672]';
                          return (
                            <div key={pt.multiplier} className="rounded-lg border border-[#D4CFC2] bg-[#F7F4EC] p-2 text-[10px]">
                              <div className="flex items-center justify-between tabular-mono">
                                <span className="font-semibold text-[#1B2430]">{pt.multiplier} ({pt.amountIn} {fromToken.symbol})</span>
                                <span className={pt.impactPct >= 2 ? 'text-[#B05C74]' : pt.impactPct >= 0.6 ? 'text-[#A5844A]' : 'text-[#3D7672]'}>
                                  -{pt.impactPct}%
                                </span>
                              </div>
                              <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-[#FFFDF7]">
                                <div className={`h-full rounded-full ${tone}`} style={{ width: `${barPct}%` }} />
                              </div>
                              <p className="tabular-mono mt-1 text-[9px] text-[#43505C]">
                                {pt.bestOut.toLocaleString(undefined, { maximumFractionDigits: 2 })} {toToken.symbol} · {pt.bestVenue}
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

            {/* Astra 6.3 Borderless Quote Comparison Table */}
            <div className="divide-y" style={{ borderColor: 'var(--glass-border)' }}>
              <div
                className="tabular-mono grid grid-cols-[2fr_1.1fr_0.8fr_0.8fr] gap-2 pb-2 text-[10px] uppercase tracking-[0.08em]"
                style={{ color: 'var(--text-muted)' }}
              >
                <span>DEX Venue</span>
                <span className="text-right">Output ({toToken.symbol})</span>
                <span className="text-right">Fee</span>
                <span className="text-right">Latency</span>
              </div>
              {routingBusy && !liveRoute && (
                <p className="py-6 text-center text-xs" style={{ color: 'var(--text-secondary)' }}>
                  Streaming live quotes from Cetus v3, Turbos, Bluefin, DeepBook v3, FlowX &amp; Aftermath SOR…
                </p>
              )}
              {(liveRoute?.quotes ?? []).map((q) => {
                const isExpanded = expandedVenue === q.venueId;
                return (
                  <div
                    key={q.venueId}
                    className="transition-colors"
                    style={{
                      background: q.isBest ? 'rgba(125, 249, 255, 0.06)' : 'transparent',
                      borderColor: 'var(--glass-border)',
                    }}
                  >
                    <button
                      type="button"
                      onClick={() => setExpandedVenue(isExpanded ? null : q.venueId)}
                      className="grid h-11 w-full grid-cols-[2fr_1.1fr_0.8fr_0.8fr] items-center gap-2 px-2 text-left text-xs"
                    >
                      <span className="flex min-w-0 items-center gap-2 truncate">
                        <span className="truncate font-medium" style={{ color: 'var(--text-primary)' }}>{q.venueLabel}</span>
                        {q.isBest && (
                          <span className="tabular-mono shrink-0 text-[10px] font-semibold" style={{ color: 'var(--accent)' }}>
                            BEST
                          </span>
                        )}
                      </span>
                      <span className="tabular-mono text-right font-medium" style={{ color: q.ok ? 'var(--text-primary)' : 'var(--text-muted)' }}>
                        {q.ok ? q.amountOut.toLocaleString(undefined, { maximumFractionDigits: 4 }) : '—'}
                      </span>
                      <span className="tabular-mono text-right text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                        {q.ok ? `${q.avgFeeBps}bps` : '—'}
                      </span>
                      <span className="tabular-mono text-right text-[11px]" style={{ color: q.ok ? 'var(--text-muted)' : 'var(--danger)' }}>
                        {q.ok ? `${q.latencyMs}ms` : q.error?.includes('Timed out') ? 'timeout' : 'offline'}
                      </span>
                    </button>

                    {isExpanded && q.ok && q.hops.length > 0 && (
                      <div className="space-y-1 px-2 pb-2.5 pt-1" style={{ borderTop: '1px solid var(--glass-border)' }}>
                        {q.hops.map((h, i) => (
                          <div key={`${q.venueId}-hop-${i}`} className="tabular-mono flex flex-wrap items-center justify-between gap-2 text-[10px]" style={{ color: 'var(--text-secondary)' }}>
                            <span>
                              {h.splitPct > 0 ? `${h.splitPct}%` : 'hop'} · <strong style={{ color: 'var(--text-primary)' }}>{h.protocol}</strong> ({h.fromCoin} → {h.toCoin})
                            </span>
                            <span>
                              pool {h.poolId.slice(0, 10)}… · fee {h.feeBps}bps
                            </span>
                          </div>
                        ))}
                        <p className="tabular-mono pt-1 text-[10px]" style={{ color: 'var(--text-muted)' }}>
                          Rate: 1 {fromToken.symbol} = {q.effectivePrice} {toToken.symbol} · Gas ≈ {q.gasEstimateSui} SUI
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
              <span className="tabular-mono text-[10px] text-[#43505C]">
                {anomalyNote ?? 'Click Fetch Live to read real DeepBook v3 L2 depth on Mainnet'}
              </span>
              <button
                type="button"
                onClick={() => void handleRefreshLiveBook()}
                className="shrink-0 rounded-lg border border-[#3D7672]/35 px-3 py-1 text-[10px] font-semibold text-[#3D7672]"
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
                    poolKey === pk ? 'bg-[#4D7EAF] text-[#FFFDF7]' : 'border border-[#D4CFC2] bg-[#F7F4EC] text-[#43505C]'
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
                className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[#3D7672]/20 text-[#3D7672]"
                aria-label="Play 24h depth replay"
              >
                {replayPlaying ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
              </button>
              <div className="flex-1">
                <div className="mb-0.5 flex justify-between text-[10px] text-[#43505C]">
                  <span>{translate(locale, 'deepbook.replay24h')}</span>
                  <span className="tabular-mono text-[#1B2430]">T-{23 - replayIdx}h</span>
                </div>
                <input type="range" min={0} max={23} value={replayIdx} aria-label="24-hour orderbook depth replay hour" onChange={(e) => setReplayIdx(Number(e.target.value))} className="w-full accent-[#3D7672]" />
              </div>
            </div>
            <DepthTable2D book={book} rows={mode === 'pro' ? 8 : 5} />
          </div>
        )}

        {tab === 'forge' && (
          <div className="space-y-3">
            <p className="text-[11px] text-[#43505C]">
              Pricing basis: <strong className="tabular-mono text-[#1B2430]">1 SUI = ${liveSuiUsd}</strong> ({liveSuiUsdConfirmed ? 'Live DeepBook SUI_USDC' : 'Estimated'})
            </p>
            <label className="flex cursor-pointer items-center justify-between rounded-lg border border-[#B05C74]/25 bg-[#B05C74]/10 px-3 py-2 text-[11px] text-[#1B2430]">
              <span>Auto-exclude suspicious bait coins (homoglyph `LОFI-FREE`)</span>
              <input type="checkbox" checked={excludeSpam} onChange={(e) => setExcludeSpam(e.target.checked)} className="accent-[#3D7672]" />
            </label>
            <div className="mb-1 flex items-center justify-between text-xs">
              <span className="inline-flex items-center gap-1.5 text-[#1B2430]">
                <Droplets className="h-3.5 w-3.5 text-[#3D7672]" /> {translate(locale, 'deepbook.waterSplit')}
              </span>
              <span className="tabular-mono font-semibold text-[#3D7672]">{(waterSplitBps / 100).toFixed(0)}%</span>
            </div>
            <input type="range" min={100} max={500} step={100} value={waterSplitBps} aria-label="Clean-water donation split percentage" onChange={(e) => setWaterSplitBps(Number(e.target.value))} className="w-full accent-[#3D7672]" />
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
                className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-[#3D7672] px-3 py-2 text-xs font-semibold text-[#F7F4EC]"
              >
                <ShieldCheck className="h-4 w-4" />
                {translate(locale, 'deepbook.simulatePtb')}
              </button>
              <button
                type="button"
                onClick={() => setDistrict('wellspring')}
                className="inline-flex items-center justify-center rounded-xl border border-[#3D7672]/40 px-3 py-2 text-xs text-[#3D7672]"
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
