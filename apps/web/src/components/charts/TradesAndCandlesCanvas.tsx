import React from 'react';
import {
  CandlestickSeries,
  ColorType,
  CrosshairMode,
  HistogramSeries,
  LineStyle,
  createChart,
  type IChartApi,
  type ISeriesApi,
  type UTCTimestamp,
} from 'lightweight-charts';
import { formatTokenPriceUsd, type NativeOhlcvCandle, type OhlcvCandle } from '@lofi-citadel/sui-engine';

/**
 * TradingView `lightweight-charts` v5 Candlestick + Volume Chart (`TradesAndCandlesCanvas.tsx`).
 * Features:
 *   - All 6 live DeepBook v3 intervals (`1m`, `5m`, `15m`, `1h`, `4h`, `1d`)
 *   - Crisp X-axis timestamps, crosshair price/time inspection, pan & zoom
 *   - Volume histogram + optional outlier wick disclosure badge
 *   - Live Light/Dark & continuous `--dusk-t` theme synchronization + ResizeObserver
 */

export type CandleInterval = '1m' | '5m' | '15m' | '1h' | '4h' | '1d';

export const CANDLE_INTERVAL_SECONDS: Readonly<Record<CandleInterval, number>> = {
  '1m': 60,
  '5m': 300,
  '15m': 900,
  '1h': 3600,
  '4h': 14400,
  '1d': 86400,
};

function isNativeCandle(c: OhlcvCandle | NativeOhlcvCandle): c is NativeOhlcvCandle {
  return 'outlierFlagged' in c;
}

function formatCandlePrice(val: number, pairLabel: string): string {
  const parts = pairLabel.split(/[/_]/).map((s) => s.trim().toUpperCase());
  const quote = parts[1] ?? 'USD';
  const isUsdQuote = quote === 'USD' || quote === 'USDC' || quote === 'USDT' || quote === 'BUCK' || quote === 'AUSD' || quote === 'USDSUI';
  if (isUsdQuote) return formatTokenPriceUsd(val);
  if (!Number.isFinite(val) || val <= 0) return `0 ${quote}`;
  if (val >= 100) return `${val.toLocaleString(undefined, { maximumFractionDigits: 2 })} ${quote}`;
  if (val >= 1) return `${val.toFixed(4)} ${quote}`;
  if (val >= 0.0001) return `${val.toFixed(6).replace(/0+$/, '')} ${quote}`;
  return `${val.toPrecision(3)} ${quote}`;
}

function readThemePalette() {
  const cs = getComputedStyle(document.documentElement);
  const isDark =
    document.documentElement.getAttribute('data-theme') === 'dark' ||
    Number(cs.getPropertyValue('--dusk-t').trim() || '0') >= 0.52;
  return {
    bg: isDark ? '#0b1627' : '#fbfcfe',
    text: cs.getPropertyValue('--text-secondary').trim() || (isDark ? '#a4b8cf' : '#36475c'),
    line: isDark ? 'rgba(188, 214, 236, 0.14)' : 'rgba(11, 22, 38, 0.10)',
    ok: cs.getPropertyValue('--ok').trim() || (isDark ? '#5ec29f' : '#0e684f'),
    danger: cs.getPropertyValue('--danger').trim() || (isDark ? '#e47285' : '#9e253e'),
    volOk: isDark ? 'rgba(94, 194, 159, 0.32)' : 'rgba(14, 104, 79, 0.25)',
    volDanger: isDark ? 'rgba(228, 114, 133, 0.32)' : 'rgba(158, 37, 62, 0.25)',
  };
}

export const TradesAndCandlesCanvas: React.FC<{
  candles: readonly (OhlcvCandle | NativeOhlcvCandle)[];
  pairLabel: string;
  height?: number;
  sourceLabel?: string;
  interval?: CandleInterval;
  onIntervalChange?: (next: CandleInterval) => void;
  emptyLabel?: string;
}> = ({
  candles,
  pairLabel,
  height = 270,
  sourceLabel,
  interval = '15m',
  onIntervalChange,
  emptyLabel = 'Awaiting live candles…',
}) => {
  const containerRef = React.useRef<HTMLDivElement>(null);
  const chartRef = React.useRef<IChartApi | null>(null);
  const candleSeriesRef = React.useRef<ISeriesApi<'Candlestick'> | null>(null);
  const volumeSeriesRef = React.useRef<ISeriesApi<'Histogram'> | null>(null);
  const [hoverText, setHoverText] = React.useState<string | null>(null);
  const [themeTick, setThemeTick] = React.useState(0);

  const outlierCount = React.useMemo(
    () => candles.filter((c) => isNativeCandle(c) && c.outlierFlagged).length,
    [candles],
  );

  // Deduplicate + strictly ascending UTC seconds required by lightweight-charts
  const normalizedData = React.useMemo(() => {
    const bySec = new Map<number, OhlcvCandle | NativeOhlcvCandle>();
    for (const c of candles) {
      if (!Number.isFinite(c.bucketStartMs) || c.bucketStartMs <= 0) continue;
      if (!Number.isFinite(c.open) || !Number.isFinite(c.close) || c.close <= 0) continue;
      const sec = Math.floor(c.bucketStartMs / 1000);
      bySec.set(sec, c);
    }
    const sorted = Array.from(bySec.entries()).sort((a, b) => a[0] - b[0]);
    const candlePoints = sorted.map(([sec, c]) => ({
      time: sec as UTCTimestamp,
      open: c.open,
      high: Math.max(c.open, c.high, c.low, c.close),
      low: Math.min(c.open, c.high, c.low, c.close),
      close: c.close,
    }));
    const rawByTime = new Map<number, OhlcvCandle | NativeOhlcvCandle>(sorted);
    return { sorted, candlePoints, rawByTime };
  }, [candles]);

  // Listen to Light/Dark theme attribute mutations so chart colors update instantly
  React.useEffect(() => {
    const mo = new MutationObserver(() => setThemeTick((n) => n + 1));
    mo.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['data-theme', 'data-scrolled-dusk'],
    });
    return () => mo.disconnect();
  }, []);

  React.useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const pal = readThemePalette();
    const chart = createChart(el, {
      width: Math.max(240, el.clientWidth),
      height,
      layout: {
        background: { type: ColorType.Solid, color: pal.bg },
        textColor: pal.text,
        fontFamily: '"JetBrains Mono", ui-monospace, monospace',
        fontSize: 10,
      },
      grid: {
        vertLines: { color: pal.line, style: LineStyle.Solid },
        horzLines: { color: pal.line, style: LineStyle.Solid },
      },
      crosshair: {
        mode: CrosshairMode.Normal,
        vertLine: { labelVisible: true, color: pal.text, width: 1, style: LineStyle.Dashed },
        horzLine: { labelVisible: true, color: pal.text, width: 1, style: LineStyle.Dashed },
      },
      rightPriceScale: {
        borderColor: pal.line,
        scaleMargins: { top: 0.1, bottom: 0.25 },
      },
      timeScale: {
        borderColor: pal.line,
        timeVisible: true,
        secondsVisible: interval === '1m',
        rightOffset: 4,
      },
    });

    const candleSeries = chart.addSeries(CandlestickSeries, {
      upColor: pal.ok,
      downColor: pal.danger,
      borderVisible: false,
      wickUpColor: pal.ok,
      wickDownColor: pal.danger,
      priceFormat: {
        type: 'custom',
        minMove: 0.000001,
        formatter: (price: number) => formatCandlePrice(price, pairLabel).replace(/ [A-Z]+$/, ''),
      },
    });

    const volSeries = chart.addSeries(HistogramSeries, {
      priceFormat: { type: 'volume' },
      priceScaleId: '',
    });
    volSeries.priceScale().applyOptions({
      scaleMargins: { top: 0.78, bottom: 0 },
    });

    chartRef.current = chart;
    candleSeriesRef.current = candleSeries;
    volumeSeriesRef.current = volSeries;

    const ro = new ResizeObserver(() => {
      if (containerRef.current && chartRef.current) {
        chartRef.current.applyOptions({ width: Math.max(200, containerRef.current.clientWidth) });
      }
    });
    ro.observe(el);

    return () => {
      ro.disconnect();
      chart.remove();
      chartRef.current = null;
      candleSeriesRef.current = null;
      volumeSeriesRef.current = null;
    };
  }, [height, pairLabel]);

  // Sync theme colors seamlessly without recreating the chart
  React.useEffect(() => {
    const chart = chartRef.current;
    if (!chart) return;
    const pal = readThemePalette();
    chart.applyOptions({
      layout: { background: { type: ColorType.Solid, color: pal.bg }, textColor: pal.text },
      grid: { vertLines: { color: pal.line }, horzLines: { color: pal.line } },
      rightPriceScale: { borderColor: pal.line },
      timeScale: { borderColor: pal.line, secondsVisible: interval === '1m' },
    });
    candleSeriesRef.current?.applyOptions({
      upColor: pal.ok,
      downColor: pal.danger,
      wickUpColor: pal.ok,
      wickDownColor: pal.danger,
    });
  }, [themeTick, interval]);

  // Push live candle + volume data and hover readout
  React.useEffect(() => {
    const chart = chartRef.current;
    const cs = candleSeriesRef.current;
    const vs = volumeSeriesRef.current;
    if (!chart || !cs || !vs) return;
    const pal = readThemePalette();
    cs.setData(normalizedData.candlePoints);
    vs.setData(
      normalizedData.sorted.map(([sec, c]) => ({
        time: sec as UTCTimestamp,
        value: Math.max(0, c.volumeBase),
        color: c.close >= c.open ? pal.volOk : pal.volDanger,
      })),
    );
    chart.timeScale().fitContent();

    const onCross = (param: { time?: unknown }) => {
      const t = typeof param.time === 'number' ? param.time : null;
      const raw = t !== null ? normalizedData.rawByTime.get(t) : null;
      if (!raw) {
        setHoverText(null);
        return;
      }
      const tsStr = new Date(raw.bucketStartMs).toLocaleString([], {
        month: 'short',
        day: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      });
      setHoverText(
        `${tsStr} · O ${formatCandlePrice(raw.open, pairLabel)} · H ${formatCandlePrice(raw.high, pairLabel)} · L ${formatCandlePrice(raw.low, pairLabel)} · C ${formatCandlePrice(raw.close, pairLabel)}`,
      );
    };
    chart.subscribeCrosshairMove(onCross);
    return () => {
      chart.unsubscribeCrosshairMove(onCross);
    };
  }, [normalizedData, pairLabel, themeTick]);

  const intervals: readonly CandleInterval[] = ['1m', '5m', '15m', '1h', '4h', '1d'];
  const latest = normalizedData.sorted[normalizedData.sorted.length - 1]?.[1] ?? null;

  return (
    <div className="space-y-1.5 select-none">
      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-medium" style={{ color: 'var(--text-primary)' }}>
            {pairLabel} Price Chart
          </span>
          {sourceLabel && (
            <span className="text-[10px]" style={{ color: 'var(--text-muted)' }}>
              {sourceLabel}
            </span>
          )}
          {outlierCount > 0 && (
            <span
              className="rounded px-1.5 py-0.5 text-[10px]"
              style={{ background: 'var(--warn-bg)', color: 'var(--warn)', border: '1px solid var(--line)' }}
              title="Filtered abnormal single-wick outlier spikes while preserving raw wick data."
            >
              {outlierCount} outlier wick{outlierCount > 1 ? 's' : ''} smoothed
            </span>
          )}
        </div>

        {onIntervalChange && (
          <div className="flex items-center gap-1" role="group" aria-label="Chart candle timeframe">
            {intervals.map((iv) => {
              const active = interval === iv;
              return (
                <button
                  key={iv}
                  type="button"
                  onClick={() => onIntervalChange(iv)}
                  className="tabular-mono rounded px-2 py-0.5 text-[10.5px] font-medium transition"
                  style={
                    active
                      ? { background: 'var(--btn-bg)', color: 'var(--btn-fg)' }
                      : { background: 'var(--surface-inset)', border: '1px solid var(--line)', color: 'var(--text-secondary)' }
                  }
                >
                  {iv}
                </button>
              );
            })}
          </div>
        )}
      </div>

      <div className="tabular-mono truncate text-[10.5px]" style={{ color: 'var(--text-muted)', minHeight: '15px' }}>
        {hoverText ??
          (latest
            ? `Last close ${formatCandlePrice(latest.close, pairLabel)} · Vol ${latest.volumeBase.toLocaleString(undefined, { maximumFractionDigits: 2 })} · Scroll/drag chart to zoom & pan`
            : emptyLabel)}
      </div>

      <div
        ref={containerRef}
        className="w-full overflow-hidden rounded-[4px]"
        style={{
          height: `${height}px`,
          border: '1px solid var(--line)',
          background: 'var(--bg)',
        }}
      />
    </div>
  );
};
