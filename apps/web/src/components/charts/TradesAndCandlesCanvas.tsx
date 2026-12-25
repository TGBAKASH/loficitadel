import React from 'react';
import { formatTokenPriceUsd, type OhlcvCandle } from '@lofi-citadel/sui-engine';

/**
 * Real-Time DeepBook OHLCV Candlestick + Volume Canvas (`TradesAndCandlesCanvas.tsx`).
 * Built exclusively from real on-chain trade executions via `/trades/{pool}`.
 */

export const TradesAndCandlesCanvas: React.FC<{
  candles: readonly OhlcvCandle[];
  pairLabel: string;
  height?: number;
}> = ({ candles, pairLabel, height = 210 }) => {
  const canvasRef = React.useRef<HTMLCanvasElement>(null);
  const [hovered, setHovered] = React.useState<OhlcvCandle | null>(null);

  React.useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;

    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = Math.floor(rect.width);
    const h = Math.floor(rect.height);
    if (canvas.width !== w * dpr || canvas.height !== h * dpr) {
      canvas.width = w * dpr;
      canvas.height = h * dpr;
    }
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const cs = getComputedStyle(document.documentElement);
    const bg = cs.getPropertyValue('--bg').trim() || '#0d0e10';
    const line = cs.getPropertyValue('--line').trim() || '#262a2f';
    const muted = cs.getPropertyValue('--text-muted').trim() || '#6f767f';
    const ok = cs.getPropertyValue('--ok').trim() || '#46a874';
    const danger = cs.getPropertyValue('--danger').trim() || '#d95a66';

    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);

    if (candles.length === 0) {
      ctx.fillStyle = muted;
      ctx.font = '11px Inter, sans-serif';
      ctx.fillText('Awaiting live trade executions to populate candles…', 14, h / 2);
      return;
    }

    const pad = { l: 10, r: 68, t: 12, b: 18 };
    const plotW = Math.max(10, w - pad.l - pad.r);
    const plotH = Math.max(10, h - pad.t - pad.b);
    const candleAreaH = plotH * 0.76;
    const volAreaTop = pad.t + candleAreaH + 6;
    const volAreaH = plotH * 0.20;

    let minP = Infinity;
    let maxP = -Infinity;
    let maxVol = 1e-9;
    for (const c of candles) {
      minP = Math.min(minP, c.low);
      maxP = Math.max(maxP, c.high);
      maxVol = Math.max(maxVol, c.volumeBase);
    }
    const pSpan = Math.max(1e-8, maxP - minP);
    const yPrice = (p: number) => pad.t + candleAreaH - ((p - minP) / pSpan) * candleAreaH;

    // Gridlines
    ctx.strokeStyle = line;
    ctx.lineWidth = 1;
    ctx.font = '10px "JetBrains Mono", ui-monospace, monospace';
    ctx.fillStyle = muted;
    for (let i = 0; i <= 2; i++) {
      const gy = Math.round(pad.t + (candleAreaH * i) / 2) + 0.5;
      ctx.beginPath();
      ctx.moveTo(pad.l, gy);
      ctx.lineTo(w - pad.r, gy);
      ctx.stroke();
      const val = maxP - (pSpan * i) / 2;
      ctx.fillText(formatTokenPriceUsd(val), w - pad.r + 6, gy + 3);
    }

    const slotW = plotW / Math.max(1, candles.length);
    const bodyW = Math.max(3, Math.min(14, slotW * 0.62));

    candles.forEach((c, idx) => {
      const cx = pad.l + idx * slotW + slotW * 0.5;
      const up = c.close >= c.open;
      const col = up ? ok : danger;

      // Wick
      ctx.strokeStyle = col;
      ctx.lineWidth = 1.25;
      ctx.beginPath();
      ctx.moveTo(cx, yPrice(c.high));
      ctx.lineTo(cx, yPrice(c.low));
      ctx.stroke();

      // Body
      const topY = yPrice(Math.max(c.open, c.close));
      const botY = yPrice(Math.min(c.open, c.close));
      ctx.fillStyle = col;
      ctx.fillRect(cx - bodyW / 2, topY, bodyW, Math.max(2, botY - topY));

      // Volume bar
      const vh = Math.max(2, (c.volumeBase / maxVol) * volAreaH);
      ctx.fillStyle = up ? 'rgba(70,168,116,0.45)' : 'rgba(217,90,102,0.45)';
      ctx.fillRect(cx - bodyW / 2, volAreaTop + (volAreaH - vh), bodyW, vh);
    });
  }, [candles]);

  const handleMove = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (candles.length === 0) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - rect.left - 10;
    const plotW = Math.max(1, rect.width - 78);
    const idx = Math.floor((x / plotW) * candles.length);
    setHovered(candles[Math.max(0, Math.min(candles.length - 1, idx))] ?? null);
  };

  const active = hovered ?? candles[candles.length - 1] ?? null;

  return (
    <div className="select-none">
      <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2 text-[11px]">
        <span style={{ color: 'var(--text-secondary)' }}>Live Executed OHLCV ({pairLabel})</span>
        {active && (
          <span className="tabular-mono" style={{ color: 'var(--text-primary)' }}>
            O {formatTokenPriceUsd(active.open)} · H {formatTokenPriceUsd(active.high)} · L {formatTokenPriceUsd(active.low)} · C {formatTokenPriceUsd(active.close)} · Vol {active.volumeBase >= 1000 ? active.volumeBase.toLocaleString(undefined, { maximumFractionDigits: 0 }) : active.volumeBase.toFixed(1)}
          </span>
        )}
      </div>
      <canvas
        ref={canvasRef}
        onMouseMove={handleMove}
        onMouseLeave={() => setHovered(null)}
        style={{ width: '100%', height: `${height}px`, display: 'block', borderRadius: '4px', border: '1px solid var(--line)' }}
      />
    </div>
  );
};
