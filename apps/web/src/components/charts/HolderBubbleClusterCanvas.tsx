import React from 'react';
import type { LiveHolderAndLpReport } from '@lofi-citadel/sui-engine';

interface BubbleNode {
  address: string;
  label: string;
  suins?: string | null;
  balanceFormatted: number;
  shareOfSamplePct: number;
  isDeployer: boolean;
  deployerCoFunded: boolean;
  x: number;
  y: number;
  r: number;
}

/**
 * Interactive Insider Bubble Cluster Canvas (`HolderBubbleClusterCanvas.tsx`).
 *
 * Visualizes top sampled Sui token holders and co-funding links between the
 * contract deployer and insider wallets (Bubblemaps-style). Supports hover
 * tooltips and click-to-inspect directly into the Citadel Check bar.
 */
export const HolderBubbleClusterCanvas: React.FC<{
  report: LiveHolderAndLpReport;
  network?: 'mainnet' | 'testnet';
  onSelectAddress?: (address: string) => void;
  height?: number;
}> = ({ report, network = 'mainnet', onSelectAddress, height = 270 }) => {
  const containerRef = React.useRef<HTMLDivElement>(null);
  const canvasRef = React.useRef<HTMLCanvasElement>(null);
  const [size, setSize] = React.useState<{ w: number; h: number }>({ w: 620, h: height });
  const [hovered, setHovered] = React.useState<BubbleNode | null>(null);
  const [cursor, setCursor] = React.useState<{ x: number; y: number }>({ x: 0, y: 0 });

  React.useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const measure = () => {
      const nextW = Math.max(260, Math.floor(el.getBoundingClientRect().width));
      setSize((prev) => (prev.w === nextW && prev.h === height ? prev : { w: nextW, h: height }));
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [height]);

  const layout = React.useMemo(() => {
    const holders = report.holders.slice(0, 22);
    const cx = size.w / 2;
    const cy = size.h / 2;
    const nodes: BubbleNode[] = holders.map((h, i) => {
      const r = Math.max(11, Math.min(42, Math.sqrt(Math.max(0.4, h.shareOfSamplePct)) * 5.6));
      const goldenAngle = i * 2.399963229728653; // ~137.5 deg
      const ringRadius = i === 0 ? 0 : Math.min(size.w * 0.38, size.h * 0.36) * Math.sqrt((i + 0.5) / Math.max(1, holders.length));
      const short = `${h.address.slice(0, 6)}…${h.address.slice(-4)}`;
      return {
        address: h.address,
        label: h.suins ?? short,
        suins: h.suins,
        balanceFormatted: h.balanceFormatted,
        shareOfSamplePct: h.shareOfSamplePct,
        isDeployer: h.isDeployer,
        deployerCoFunded: h.deployerCoFunded,
        x: cx + Math.cos(goldenAngle) * ringRadius * 1.18,
        y: cy + Math.sin(goldenAngle) * ringRadius * 0.92,
        r,
      };
    });

    // Deterministic collision relaxation so bubbles sit cleanly without stacking
    for (let iter = 0; iter < 42; iter += 1) {
      for (let i = 0; i < nodes.length; i += 1) {
        const a = nodes[i]!;
        for (let j = i + 1; j < nodes.length; j += 1) {
          const b = nodes[j]!;
          const dx = b.x - a.x;
          const dy = b.y - a.y;
          const dist = Math.hypot(dx, dy) || 0.001;
          const minDist = a.r + b.r + 5;
          if (dist < minDist) {
            const push = (minDist - dist) * 0.5;
            const nx = dx / dist;
            const ny = dy / dist;
            a.x -= nx * push;
            a.y -= ny * push;
            b.x += nx * push;
            b.y += ny * push;
          }
        }
        // Keep softly inside canvas bounds
        const pad = a.r + 10;
        a.x = Math.max(pad, Math.min(size.w - pad, a.x));
        a.y = Math.max(pad, Math.min(size.h - pad, a.y));
      }
    }

    const deployerNode = nodes.find((n) => n.isDeployer) ?? null;
    const links: Array<{ from: BubbleNode; to: BubbleNode }> = [];
    if (deployerNode) {
      for (const n of nodes) {
        if (!n.isDeployer && n.deployerCoFunded) {
          links.push({ from: deployerNode, to: n });
        }
      }
    } else {
      // Connect co-funded peers in a chain when deployer isn't among top 22
      const coFunded = nodes.filter((n) => n.deployerCoFunded);
      for (let i = 1; i < coFunded.length; i += 1) {
        links.push({ from: coFunded[0]!, to: coFunded[i]! });
      }
    }
    return { nodes, links };
  }, [report.holders, size.w, size.h]);

  React.useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = Math.floor(size.w * dpr);
    canvas.height = Math.floor(size.h * dpr);
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const cs = getComputedStyle(document.documentElement);
    const isLight = document.documentElement.dataset.theme === 'light';
    const bg = cs.getPropertyValue('--surface-inset').trim() || (isLight ? '#f4f6f9' : '#11151b');
    const line = cs.getPropertyValue('--line').trim() || (isLight ? '#dfe5ee' : '#262d38');
    const textPrimary = cs.getPropertyValue('--text-primary').trim() || (isLight ? '#111827' : '#edf2f7');
    const muted = cs.getPropertyValue('--text-muted').trim() || '#64748b';
    const danger = cs.getPropertyValue('--danger').trim() || '#dc2626';
    const warn = cs.getPropertyValue('--warn').trim() || '#d97706';
    const accent = cs.getPropertyValue('--accent').trim() || '#0284c7';
    const ok = cs.getPropertyValue('--ok').trim() || '#059669';

    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, size.w, size.h);

    // Faint concentric radial reference rings
    ctx.strokeStyle = line;
    ctx.lineWidth = 1;
    for (const frac of [0.22, 0.4]) {
      ctx.beginPath();
      ctx.ellipse(size.w / 2, size.h / 2, size.w * frac * 0.92, size.h * frac * 0.92, 0, 0, Math.PI * 2);
      ctx.stroke();
    }

    if (layout.nodes.length === 0) {
      ctx.fillStyle = muted;
      ctx.font = '12px Inter, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('No holder cluster data indexed for this coin yet.', size.w / 2, size.h / 2);
      return;
    }

    // Co-funded insider links (dashed vermilion/amber)
    ctx.save();
    ctx.setLineDash([5, 4]);
    for (const link of layout.links) {
      const active =
        hovered && (hovered.address === link.from.address || hovered.address === link.to.address);
      ctx.strokeStyle = active ? danger : isLight ? 'rgba(217, 119, 6, 0.65)' : 'rgba(245, 158, 11, 0.6)';
      ctx.lineWidth = active ? 2.2 : 1.4;
      ctx.beginPath();
      ctx.moveTo(link.from.x, link.from.y);
      ctx.lineTo(link.to.x, link.to.y);
      ctx.stroke();
    }
    ctx.restore();

    // Draw holder bubbles
    for (const node of layout.nodes) {
      const isHovered = hovered?.address === node.address;
      const strokeCol = node.isDeployer
        ? danger
        : node.deployerCoFunded
          ? warn
          : node.shareOfSamplePct >= 10
            ? accent
            : ok;

      const fillAlpha = node.isDeployer
        ? isLight ? 'rgba(220, 38, 38, 0.16)' : 'rgba(220, 38, 38, 0.28)'
        : node.deployerCoFunded
          ? isLight ? 'rgba(217, 119, 6, 0.18)' : 'rgba(245, 158, 11, 0.25)'
          : node.shareOfSamplePct >= 10
            ? isLight ? 'rgba(2, 132, 199, 0.14)' : 'rgba(56, 189, 248, 0.20)'
            : isLight ? 'rgba(5, 150, 105, 0.11)' : 'rgba(61, 214, 140, 0.16)';

      ctx.beginPath();
      ctx.arc(node.x, node.y, isHovered ? node.r + 2.5 : node.r, 0, Math.PI * 2);
      ctx.fillStyle = fillAlpha;
      ctx.fill();
      ctx.lineWidth = isHovered ? 2.6 : node.isDeployer || node.deployerCoFunded ? 2 : 1.25;
      ctx.strokeStyle = strokeCol;
      ctx.stroke();

      // Label inside larger bubbles
      if (node.r >= 17) {
        ctx.fillStyle = textPrimary;
        ctx.font = `600 ${node.r >= 26 ? 10 : 9}px "JetBrains Mono", ui-monospace, monospace`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(`${node.shareOfSamplePct.toFixed(node.shareOfSamplePct >= 10 ? 0 : 1)}%`, node.x, node.y - (node.r >= 26 ? 4 : 0));
        if (node.r >= 26) {
          ctx.fillStyle = muted;
          ctx.font = '500 8.5px Inter, sans-serif';
          const shortTag = node.isDeployer ? 'DEPLOYER' : node.deployerCoFunded ? 'LINKED' : node.suins ? node.suins.slice(0, 8) : `#${layout.nodes.indexOf(node) + 1}`;
          ctx.fillText(shortTag, node.x, node.y + 8);
        }
      }
    }
  }, [layout, hovered, size.w, size.h]);

  const findHit = (e: React.MouseEvent<HTMLCanvasElement>): BubbleNode | null => {
    const rect = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    for (let i = layout.nodes.length - 1; i >= 0; i -= 1) {
      const n = layout.nodes[i]!;
      if (Math.hypot(x - n.x, y - n.y) <= n.r + 3) return n;
    }
    return null;
  };

  return (
    <div ref={containerRef} className="relative select-none space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
        <span className="font-medium" style={{ color: 'var(--text-primary)' }}>
          Interactive Insider Bubble Map ({layout.nodes.length} top sampled holders)
        </span>
        <div className="flex flex-wrap items-center gap-3 text-[10px]" style={{ color: 'var(--text-muted)' }}>
          <span className="inline-flex items-center gap-1">
            <span className="h-2 w-2 rounded-full" style={{ background: 'var(--danger)' }} /> Deployer
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="h-2 w-2 rounded-full" style={{ background: 'var(--warn)' }} /> Co-funded
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="h-2 w-2 rounded-full" style={{ background: 'var(--accent)' }} /> Whale (≥10%)
          </span>
        </div>
      </div>

      <div className="relative overflow-hidden rounded-lg" style={{ border: '1px solid var(--line)' }}>
        <canvas
          ref={canvasRef}
          onMouseMove={(e) => {
            const rect = e.currentTarget.getBoundingClientRect();
            setCursor({ x: e.clientX - rect.left, y: e.clientY - rect.top });
            setHovered(findHit(e));
          }}
          onMouseLeave={() => setHovered(null)}
          onClick={(e) => {
            const hit = findHit(e);
            if (hit) {
              if (onSelectAddress) onSelectAddress(hit.address);
              else window.open(`https://suiscan.xyz/${network}/account/${hit.address}`, '_blank', 'noopener,noreferrer');
            }
          }}
          style={{
            width: '100%',
            height: `${height}px`,
            display: 'block',
            cursor: hovered ? 'pointer' : 'default',
          }}
        />
        {hovered && (
          <div
            className="pointer-events-none absolute z-20 w-56 rounded-lg p-2.5 text-[10.5px]"
            style={{
              left: Math.min(Math.max(8, cursor.x + 12), Math.max(8, size.w - 232)),
              top: Math.min(Math.max(8, cursor.y - 12), Math.max(8, height - 96)),
              background: 'var(--surface)',
              border: '1px solid var(--line-strong)',
              boxShadow: 'var(--shadow-elevated)',
              color: 'var(--text-primary)',
            }}
          >
            <div className="flex items-center justify-between gap-2">
              <strong className="tabular-mono truncate">{hovered.label}</strong>
              <span
                className="shrink-0 rounded px-1.5 py-0.5 text-[9px] font-semibold"
                style={{
                  background: hovered.isDeployer ? 'var(--danger-bg)' : hovered.deployerCoFunded ? 'var(--warn-bg)' : 'var(--accent-soft)',
                  color: hovered.isDeployer ? 'var(--danger)' : hovered.deployerCoFunded ? 'var(--warn)' : 'var(--accent)',
                }}
              >
                {hovered.isDeployer ? 'Deployer' : hovered.deployerCoFunded ? 'Co-funded' : 'Holder'}
              </span>
            </div>
            <p className="tabular-mono mt-1" style={{ color: 'var(--text-secondary)' }}>
              {hovered.balanceFormatted.toLocaleString(undefined, { maximumFractionDigits: 2 })} · {hovered.shareOfSamplePct.toFixed(2)}% of sample
            </p>
            <p className="mt-1 text-[9.5px]" style={{ color: 'var(--text-muted)' }}>
              {onSelectAddress ? 'Click bubble to inspect wallet' : 'Click bubble to open on SuiScan'}
            </p>
          </div>
        )}
      </div>
    </div>
  );
};
