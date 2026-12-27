import React from 'react';
import type { OrderbookLevel } from '@lofi-citadel/shared-types';

/**
 * 60fps HiDPI Canvas Orderbook Cumulative Depth Visualizer (`OrderbookDepthCanvas.tsx`).
 * Replaces multi-node SVG staircases with pixel-crisp retina `<canvas>` geometry,
 * crosshair price/notional inspection, and Matte Precision colors.
 */

function formatOrderbookPrice(val: number): string {
  if (!Number.isFinite(val) || val <= 0) return '—';
  if (val >= 1000) return val.toLocaleString(undefined, { maximumFractionDigits: 2 });
  if (val >= 1) return val.toFixed(4);
  if (val >= 0.0001) return val.toFixed(6).replace(/0+$/, '');
  return val.toPrecision(3);
}

export const OrderbookDepthCanvas: React.FC<{
  bids: readonly OrderbookLevel[];
  asks: readonly OrderbookLevel[];
  midPrice: number;
  baseSymbol: string;
  quoteSymbol: string;
  height?: number;
}> = ({ bids, asks, midPrice, baseSymbol, quoteSymbol, height = 210 }) => {
  const canvasRef = React.useRef<HTMLCanvasElement>(null);
  const [hoverInfo, setHoverInfo] = React.useState<{
    side: 'bid' | 'ask';
    price: number;
    cumQty: number;
    notional: number;
    x: number;
  } | null>(null);
  const [resizeTick, setResizeTick] = React.useState(0);

  React.useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ro = new ResizeObserver(() => setResizeTick((n) => n + 1));
    ro.observe(canvas);
    const mo = new MutationObserver(() => setResizeTick((n) => n + 1));
    mo.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['data-theme', 'data-scrolled-dusk'],
    });
    return () => {
      ro.disconnect();
      mo.disconnect();
    };
  }, []);

  const points = React.useMemo(() => {
    // Clip far outlier resting orders (e.g. $9,999,999 asks on XBTC_USDC) beyond ±25% of midPrice
    // so the readable orderbook depth stays centered around real liquidity.
    const lowBound = midPrice > 0 ? midPrice * 0.75 : 0;
    const highBound = midPrice > 0 ? midPrice * 1.25 : Infinity;
    const cleanBids = [...bids]
      .filter((b) => b.price > 0 && b.quantity > 0 && b.price >= lowBound)
      .sort((a, b) => b.price - a.price)
      .slice(0, 32);
    const cleanAsks = [...asks]
      .filter((a) => a.price > 0 && a.quantity > 0 && a.price <= highBound)
      .sort((a, b) => a.price - b.price)
      .slice(0, 32);

    let bAcc = 0;
    const bidCurve = cleanBids
      .map((l) => {
        bAcc += l.quantity;
        return { price: l.price, cumQty: bAcc, notional: l.price * bAcc };
      })
      .reverse();

    let aAcc = 0;
    const askCurve = cleanAsks.map((l) => {
      aAcc += l.quantity;
      return { price: l.price, cumQty: aAcc, notional: l.price * aAcc };
    });

    const minP = bidCurve[0]?.price ?? (midPrice > 0 ? midPrice * 0.96 : 0.9);
    const maxP = askCurve[askCurve.length - 1]?.price ?? (midPrice > 0 ? midPrice * 1.04 : 1.1);
    const maxQ = Math.max(1, bAcc, aAcc);
    return { bidCurve, askCurve, minP, maxP, maxQ };
  }, [bids, asks, midPrice]);

  const draw = React.useCallback(
    (mouseX: number | null) => {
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
      const textMuted = cs.getPropertyValue('--text-muted').trim() || '#6f767f';
      const ok = cs.getPropertyValue('--ok').trim() || '#46a874';
      const danger = cs.getPropertyValue('--danger').trim() || '#d95a66';
      const accent = cs.getPropertyValue('--accent').trim() || '#6ea8e0';

      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, w, h);

      const pad = { l: 8, r: 8, t: 16, b: 22 };
      const plotW = w - pad.l - pad.r;
      const plotH = h - pad.t - pad.b;

      const spanP = Math.max(1e-9, points.maxP - points.minP);
      const px = (price: number) => pad.l + ((price - points.minP) / spanP) * plotW;
      const py = (q: number) => pad.t + plotH - (q / points.maxQ) * plotH;

      // Grid horizontals
      ctx.strokeStyle = line;
      ctx.lineWidth = 1;
      for (let i = 1; i <= 3; i++) {
        const gy = Math.round(pad.t + (plotH * i) / 4) + 0.5;
        ctx.beginPath();
        ctx.moveTo(pad.l, gy);
        ctx.lineTo(w - pad.r, gy);
        ctx.stroke();
      }

      // Bid step-area fill + stroke
      if (points.bidCurve.length > 0) {
        ctx.beginPath();
        const firstX = px(points.bidCurve[0]!.price);
        ctx.moveTo(firstX, pad.t + plotH);
        for (const pt of points.bidCurve) {
          ctx.lineTo(px(pt.price), py(pt.cumQty));
        }
        const lastBidX = px(points.bidCurve[points.bidCurve.length - 1]!.price);
        ctx.lineTo(lastBidX, pad.t + plotH);
        ctx.closePath();
        ctx.fillStyle = 'rgba(70, 168, 116, 0.16)';
        ctx.fill();

        ctx.beginPath();
        points.bidCurve.forEach((pt, idx) => {
          const x = px(pt.price);
          const y = py(pt.cumQty);
          if (idx === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        });
        ctx.strokeStyle = ok;
        ctx.lineWidth = 1.6;
        ctx.stroke();
      }

      // Ask step-area fill + stroke
      if (points.askCurve.length > 0) {
        ctx.beginPath();
        const firstX = px(points.askCurve[0]!.price);
        ctx.moveTo(firstX, pad.t + plotH);
        for (const pt of points.askCurve) {
          ctx.lineTo(px(pt.price), py(pt.cumQty));
        }
        const lastAskX = px(points.askCurve[points.askCurve.length - 1]!.price);
        ctx.lineTo(lastAskX, pad.t + plotH);
        ctx.closePath();
        ctx.fillStyle = 'rgba(217, 90, 102, 0.16)';
        ctx.fill();

        ctx.beginPath();
        points.askCurve.forEach((pt, idx) => {
          const x = px(pt.price);
          const y = py(pt.cumQty);
          if (idx === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        });
        ctx.strokeStyle = danger;
        ctx.lineWidth = 1.6;
        ctx.stroke();
      }

      // Mid-price hairline
      if (midPrice > points.minP && midPrice < points.maxP) {
        const mx = Math.round(px(midPrice)) + 0.5;
        ctx.setLineDash([3, 3]);
        ctx.strokeStyle = accent;
        ctx.beginPath();
        ctx.moveTo(mx, pad.t);
        ctx.lineTo(mx, pad.t + plotH);
        ctx.stroke();
        ctx.setLineDash([]);
      }

      // Footer labels
      ctx.fillStyle = textMuted;
      ctx.font = '10px "JetBrains Mono", ui-monospace, monospace';
      ctx.fillText(formatOrderbookPrice(points.minP), pad.l, h - 6);
      const midStr = midPrice > 0 ? formatOrderbookPrice(midPrice) : '—';
      ctx.fillText(`Mid ${midStr}`, Math.max(pad.l + 40, w / 2 - 28), h - 6);
      const maxStr = formatOrderbookPrice(points.maxP);
      ctx.fillText(maxStr, Math.max(pad.l + 80, w - pad.r - maxStr.length * 6.2), h - 6);

      if (mouseX !== null) {
        const cx = Math.max(pad.l, Math.min(w - pad.r, mouseX));
        ctx.strokeStyle = textMuted;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(cx, pad.t);
        ctx.lineTo(cx, pad.t + plotH);
        ctx.stroke();
      }
    },
    [points, midPrice],
  );

  React.useEffect(() => {
    const raf = requestAnimationFrame(() => draw(hoverInfo?.x ?? null));
    return () => cancelAnimationFrame(raf);
  }, [draw, hoverInfo?.x, resizeTick]);

  const handleMouseMove = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const padL = 8;
    const plotW = Math.max(1, rect.width - 16);
    const ratio = Math.max(0, Math.min(1, (x - padL) / plotW));
    const targetP = points.minP + ratio * Math.max(1e-9, points.maxP - points.minP);

    if (targetP <= midPrice || points.askCurve.length === 0) {
      let best = points.bidCurve[0];
      let bestDist = Infinity;
      for (const pt of points.bidCurve) {
        const d = Math.abs(pt.price - targetP);
        if (d < bestDist) {
          bestDist = d;
          best = pt;
        }
      }
      if (best) setHoverInfo({ side: 'bid', ...best, x });
    } else {
      let best = points.askCurve[0];
      let bestDist = Infinity;
      for (const pt of points.askCurve) {
        const d = Math.abs(pt.price - targetP);
        if (d < bestDist) {
          bestDist = d;
          best = pt;
        }
      }
      if (best) setHoverInfo({ side: 'ask', ...best, x });
    }
  };

  return (
    <div className="relative select-none">
      <div className="mb-1.5 flex items-center justify-between text-[11px]">
        <span style={{ color: 'var(--text-secondary)' }}>
          Cumulative Orderbook Depth ({baseSymbol}/{quoteSymbol})
        </span>
        {hoverInfo ? (
          <span
            className="tabular-mono"
            style={{ color: hoverInfo.side === 'bid' ? 'var(--ok)' : 'var(--danger)' }}
          >
            {hoverInfo.side.toUpperCase()} {formatOrderbookPrice(hoverInfo.price)} · {Math.round(hoverInfo.cumQty).toLocaleString()} {baseSymbol}
          </span>
        ) : (
          <span className="tabular-mono" style={{ color: 'var(--text-muted)' }}>
            Peak {Math.round(points.maxQ).toLocaleString()} {baseSymbol}
          </span>
        )}
      </div>
      <canvas
        ref={canvasRef}
        onMouseMove={handleMouseMove}
        onMouseLeave={() => setHoverInfo(null)}
        style={{ width: '100%', height: `${height}px`, display: 'block', borderRadius: '4px', border: '1px solid var(--line)' }}
      />
    </div>
  );
};
