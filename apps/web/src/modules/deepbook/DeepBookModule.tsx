import React from 'react';
import {
  Play,
  Pause,
  Droplets,
  ShieldCheck,
} from 'lucide-react';
import type { DustCoin } from '@lofi-citadel/shared-types';
import { compareDexRoutes, simulateDustForgePtb } from '@lofi-citadel/sui-engine';
import { FrostPanel, TelemetryMetric, DepthTable2D } from '../../design-system';
import { fetchDeepBookAnalyticsLive, fetchLiveDeepBookOrderbook } from '../../lib/apiClient';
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
  const networkMode = useCitadelStore((s) => s.networkMode);
  const deepbookOrigin = useCitadelStore((s) => s.dataOriginMap.deepbook ?? 'LOCAL_SANDBOX');
  const setBookSnapshotDirect = useCitadelStore((s) => s.setBookSnapshotDirect);
  const pushToast = useCitadelStore((s) => s.pushToast);

  const [tab, setTab] = React.useState<'canyon' | 'forge' | 'router'>('canyon');
  const [excludeSpam, setExcludeSpam] = React.useState(true);
  const [swapSize, setSwapSize] = React.useState(10_000);
  const [anomalyNote, setAnomalyNote] = React.useState<string | null>(null);

  const handleRefreshLiveBook = async () => {
    if (networkMode === 'sandbox') {
      setAnomalyNote('Sandbox mode active — switch to Testnet or Mainnet to query live indexer.');
      pushToast({ tone: 'info', title: 'Sandbox Mode', message: 'Switch network pill to Testnet/Mainnet for live reads.' });
      return;
    }
    const net = networkMode;
    const [res, an] = await Promise.all([
      fetchLiveDeepBookOrderbook(poolKey, net),
      fetchDeepBookAnalyticsLive(poolKey, net),
    ]);
    if (res?.live && res.book) {
      setBookSnapshotDirect(res.book, res.dataOrigin);
      setAnomalyNote(
        an?.live
          ? `${an.anomalyDetected ? 'ANOMALY' : 'NORMAL'} · imb=${an.imbalanceRatio} · walls=${an.whaleWalls}`
          : null,
      );
      pushToast({ tone: 'success', title: `Live DeepBook (${net})`, message: `${poolKey} spread ${res.book.spreadBps} bps.` });
    } else {
      setAnomalyNote('Indexer offline — deterministic 24h snapshot (modeled).');
      pushToast({ tone: 'info', title: 'Indexer Unavailable', message: 'Showing deterministic 24h canyon snapshot.' });
    }
  };

  React.useEffect(() => {
    if (!replayPlaying) return;
    const id = window.setInterval(() => {
      setReplayIdx((replayIdx + 1) % 24);
    }, 650);
    return () => window.clearInterval(id);
  }, [replayPlaying, replayIdx, setReplayIdx]);

  const quotes = React.useMemo(() => compareDexRoutes(book, swapSize), [book, swapSize]);
  const selectedCoins = SAMPLE_DUST.filter((c) => !(excludeSpam && c.isSuspicious));

  return (
    <div className="pointer-events-auto flex w-full max-w-md flex-col gap-3 pr-0.5 sm:pr-1">
      <FrostPanel
        eyebrow="DEEPBOOK V3 CLOB · 3D DEPTH CANYON"
        title={translate(locale, 'deepbook.title')}
        subtitle={translate(locale, 'deepbook.subtitle')}
        variant="elevated"
        action={<TruthBadge origin={deepbookOrigin} />}
      >
        <div className="mb-2 flex items-center justify-between gap-2">
          <span className="tabular-mono truncate text-[9px] text-[#7B95B5]">
            {anomalyNote ?? 'Analytic depth + modeled DEX routing'}
          </span>
          <button type="button" onClick={() => void handleRefreshLiveBook()} className="shrink-0 rounded-lg border border-[#2DD4BF]/35 px-2 py-0.5 text-[9px] font-semibold text-[#2DD4BF]">
            Fetch Live Indexer
          </button>
        </div>
        <div className="mb-3 flex gap-1 rounded-xl bg-[#05090F]/60 p-1">
          {([
            ['canyon', 'Canyon'],
            ['router', 'DEX Router'],
            ['forge', 'Dust → Water'],
          ] as const).map(([k, label]) => (
            <button
              key={k}
              type="button"
              onClick={() => setTab(k)}
              className={`flex-1 rounded-lg py-1 text-[10px] font-semibold transition ${
                tab === k ? 'bg-[#2DD4BF] text-[#05090F]' : 'text-[#7B95B5] hover:text-[#EDF4FC]'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="flex gap-1.5">
          {['LOFI_SUI', 'DEEP_SUI', 'SUI_USDC'].map((pk) => (
            <button
              key={pk}
              type="button"
              onClick={() => setPoolKey(pk)}
              className={`tabular-mono flex-1 rounded-lg px-2 py-1 text-[10px] font-semibold transition ${
                poolKey === pk ? 'bg-[#38BDF8] text-[#05090F]' : 'border border-[#BADCFF]/12 bg-[#05090F]/50 text-[#7B95B5]'
              }`}
            >
              {pk.replace('_', '/')}
            </button>
          ))}
        </div>

        <div className="mt-3 grid grid-cols-2 gap-2">
          <TelemetryMetric label="Mid Price" value={book.midPrice.toFixed(5)} unit={book.quoteSymbol} accent="ice" />
          <TelemetryMetric label="Spread" value={book.spreadBps.toFixed(1)} unit="bps" accent="aqua" />
        </div>

        {tab === 'canyon' && (
          <div className="mt-3 space-y-2.5">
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
            {mode === 'pro' && <DepthTable2D book={book} rows={5} />}
          </div>
        )}

        {tab === 'router' && (
          <div className="mt-3 space-y-2">
            <div className="flex justify-between text-[10px] text-[#7B95B5]">
              <span>Swap Size ({book.baseSymbol})</span>
              <span className="tabular-mono text-[#38BDF8]">{swapSize.toLocaleString()}</span>
            </div>
            <input type="range" min={1000} max={100000} step={1000} value={swapSize} aria-label="DEX router swap size" onChange={(e) => setSwapSize(Number(e.target.value))} className="w-full accent-[#38BDF8]" />
            <div className="space-y-1">
              {quotes.map((q) => (
                <div
                  key={q.venue}
                  className={`flex items-center justify-between rounded-lg border px-2.5 py-1.5 text-[11px] ${
                    q.isBest ? 'border-[#2DD4BF]/40 bg-[#2DD4BF]/10' : 'border-[#BADCFF]/10 bg-[#05090F]/45'
                  }`}
                >
                  <span className="font-medium text-[#EDF4FC]">
                    {q.venue} {q.isBest && <span className="ml-1 text-[9px] text-[#2DD4BF]">BEST</span>}
                  </span>
                  <span className="tabular-mono text-[#EDF4FC]">
                    {q.expectedOutput.toFixed(2)} ({q.feeBps}bps)
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}

        {tab === 'forge' && (
          <div className="mt-3 space-y-2.5">
            <label className="flex cursor-pointer items-center justify-between rounded-lg border border-[#F43F5E]/25 bg-[#F43F5E]/10 px-2.5 py-1.5 text-[11px] text-[#EDF4FC]">
              <span>Auto-exclude suspicious bait coins</span>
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
                  const receipt = simulateDustForgePtb(selectedCoins, waterSplitBps);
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
                    message: `Previewed ${receipt.estimatedLitersFunded.toLocaleString()} L split — zero funds moved.`,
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
