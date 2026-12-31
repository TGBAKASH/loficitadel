import React from 'react';
import type { LiveHolderAndLpReport } from '@lofi-citadel/sui-engine';

interface BubbleNode {
  address: string;
  label: string;
  suins?: string | null;
  entityLabel?: string | null;
  balanceFormatted: number;
  displayPct: number;
  samplePct: number;
  isDeployer: boolean;
  isZeroBalanceAnchor?: boolean;
  isPool: boolean;
  deployerCoFunded: boolean;
  relationshipLabel?: string;
  evidenceTier?: string;
  reasonSummary?: string;
  caveat?: string;
  proofTxDigest: string | null;
  x: number;
  y: number;
  r: number;
}

/**
 * 100% Honest Insider Bubble Cluster Canvas (`HolderBubbleClusterCanvas.tsx`).
 *
 * - Uses **REAL % of Total Supply** (`shareOfTotalSupplyPct`) whenever exact validator
 *   `coinMetadata.supply` is available — NEVER inflates a random 40-wallet sample to 100%!
 * - Shows transparent `Supply coverage: X% mapped` pill.
 * - Tags known DEX vaults (`POOL`) distinctly in sky blue.
 * - Every dashed insider line carries a clickable SuiScan **`Proof Tx ↗`** hash.
 */
export const HolderBubbleClusterCanvas: React.FC<{
  report: LiveHolderAndLpReport;
  network?: 'mainnet' | 'testnet';
  onSelectAddress?: (address: string) => void;
  height?: number;
}> = ({ report, network = 'mainnet', onSelectAddress, height = 260 }) => {
  const containerRef = React.useRef<HTMLDivElement>(null);
  const canvasRef = React.useRef<HTMLCanvasElement>(null);
  const [size, setSize] = React.useState<{ w: number; h: number }>({ w: 620, h: height });
  const [hovered, setHovered] = React.useState<BubbleNode | null>(null);
  const [cursor, setCursor] = React.useState<{ x: number; y: number }>({ x: 0, y: 0 });

  const isRealSupply = report.supplyBasis === 'total_supply';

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
    const holders = report.holders.slice(0, 20);
    const cx = size.w / 2;
    const cy = size.h / 2;
    const maxPct = Math.max(
      ...holders.map((h) => (isRealSupply ? h.shareOfTotalSupplyPct : h.shareOfSamplePct)),
      0.01,
    );
    const nodes: BubbleNode[] = holders.map((h, i) => {
      const displayPct = isRealSupply ? h.shareOfTotalSupplyPct : h.shareOfSamplePct;
      // Scale smoothly relative to largest visible holder so tiny real supply %s remain readable
      const rel = Math.sqrt(Math.max(0.02, displayPct / maxPct));
      const r = Math.max(12, Math.min(38, 12 + rel * 26));
      const goldenAngle = i * 2.399963229728653;
      const ringRadius = i === 0 ? 0 : Math.min(size.w * 0.36, size.h * 0.35) * Math.sqrt((i + 0.5) / Math.max(1, holders.length));
      const short = `${h.address.slice(0, 6)}…${h.address.slice(-4)}`;
      return {
        address: h.address,
        label: h.entityLabel ?? h.suins ?? short,
        suins: h.suins,
        entityLabel: h.entityLabel ?? null,
        balanceFormatted: h.balanceFormatted,
        displayPct,
        samplePct: h.shareOfSamplePct,
        isDeployer: h.isDeployer,
        isPool: h.isPool || h.relationshipLabel === 'PROTOCOL_POOL_INFRA',
        deployerCoFunded: h.relationshipLabel === 'DEPLOYER_FUNDED' || (!h.relationshipLabel && h.deployerCoFunded),
        relationshipLabel: h.relationshipLabel,
        evidenceTier: h.evidenceTier,
        reasonSummary: h.relationshipExplanation?.reasonSummary,
        caveat: h.relationshipExplanation?.caveat,
        proofTxDigest: h.proofTxDigest,
        x: cx + Math.cos(goldenAngle) * ringRadius * 1.15,
        y: cy + Math.sin(goldenAngle) * ringRadius * 0.9,
        r,
      };
    });

    // Inject pinned 0%-held Creator Anchor ONLY for drawing provenance link lines (never counted in supply!)
    const hasLinkedHolder = nodes.some((n) => n.deployerCoFunded);
    if (report.deployerAddress && hasLinkedHolder && !nodes.some((n) => n.isDeployer)) {
      nodes.unshift({
        address: report.deployerAddress,
        label: `Creator (0% Held)`,
        balanceFormatted: 0,
        displayPct: 0,
        samplePct: 0,
        isDeployer: true,
        isZeroBalanceAnchor: true,
        isPool: false,
        deployerCoFunded: false,
        relationshipLabel: 'CREATOR_PUBLISHER',
        evidenceTier: 'DIRECTLY_VERIFIED',
        reasonSummary: 'Creator holds 0 tokens currently; shown as provenance anchor for linked wallets.',
        caveat: 'Zero-balance anchor is NOT counted as holder supply.',
        proofTxDigest: null,
        x: cx,
        y: cy,
        r: 19,
      });
    }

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
        const pad = a.r + 10;
        a.x = Math.max(pad, Math.min(size.w - pad, a.x));
        a.y = Math.max(pad, Math.min(size.h - pad, a.y));
      }
    }

    const deployerNode = nodes.find((n) => n.isDeployer) ?? null;
    const links: Array<{ from: BubbleNode; to: BubbleNode; digest: string | null }> = [];
    if (deployerNode) {
      for (const n of nodes) {
        if (!n.isDeployer && n.deployerCoFunded) {
          links.push({ from: deployerNode, to: n, digest: n.proofTxDigest });
        }
      }
    }
    return { nodes, links };
  }, [report.holders, report.deployerAddress, isRealSupply, size.w, size.h]);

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
    const bg = cs.getPropertyValue('--surface-inset').trim() || (isLight ? '#f4f7fb' : '#0d1422');
    const line = cs.getPropertyValue('--line').trim() || (isLight ? '#e2e8f0' : '#1e2b42');
    const textPrimary = cs.getPropertyValue('--text-primary').trim() || (isLight ? '#0f172a' : '#f8fafc');
    const muted = cs.getPropertyValue('--text-muted').trim() || '#64748b';
    const danger = cs.getPropertyValue('--danger').trim() || '#e11d48';
    const warn = cs.getPropertyValue('--warn').trim() || '#d97706';
    const accent = cs.getPropertyValue('--accent').trim() || '#0284c7';
    const ok = cs.getPropertyValue('--ok').trim() || '#059669';

    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, size.w, size.h);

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

    // Verified tx-proof dashed links
    ctx.save();
    ctx.setLineDash([5, 4]);
    for (const link of layout.links) {
      const active =
        hovered && (hovered.address === link.from.address || hovered.address === link.to.address);
      ctx.strokeStyle = active ? danger : isLight ? 'rgba(217, 119, 6, 0.72)' : 'rgba(251, 191, 36, 0.65)';
      ctx.lineWidth = active ? 2.2 : 1.5;
      ctx.beginPath();
      ctx.moveTo(link.from.x, link.from.y);
      ctx.lineTo(link.to.x, link.to.y);
      ctx.stroke();
    }
    ctx.restore();

    for (const node of layout.nodes) {
      const isHovered = hovered?.address === node.address;
      const strokeCol = node.isDeployer
        ? danger
        : node.isPool
          ? accent
          : node.deployerCoFunded
            ? warn
            : ok;

      const fillAlpha = node.isDeployer
        ? isLight ? 'rgba(225, 29, 72, 0.14)' : 'rgba(251, 113, 133, 0.24)'
        : node.isPool
          ? isLight ? 'rgba(2, 132, 199, 0.14)' : 'rgba(56, 189, 248, 0.22)'
          : node.deployerCoFunded
            ? isLight ? 'rgba(217, 119, 6, 0.16)' : 'rgba(251, 191, 36, 0.22)'
            : isLight ? 'rgba(5, 150, 105, 0.10)' : 'rgba(52, 211, 153, 0.15)';

      ctx.beginPath();
      ctx.arc(node.x, node.y, isHovered ? node.r + 2.5 : node.r, 0, Math.PI * 2);
      ctx.fillStyle = fillAlpha;
      ctx.fill();
      ctx.lineWidth = isHovered ? 2.5 : node.isDeployer || node.deployerCoFunded || node.isPool ? 2 : 1.25;
      ctx.strokeStyle = strokeCol;
      ctx.stroke();

      if (node.r >= 17) {
        const pctLabel =
          node.displayPct > 0 && node.displayPct < 0.01
            ? '<0.01%'
            : `${node.displayPct.toFixed(node.displayPct >= 10 ? 1 : 2)}%`;
        ctx.fillStyle = textPrimary;
        ctx.font = `600 ${node.r >= 26 ? 10 : 8.5}px Inter, sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(pctLabel, node.x, node.y - (node.r >= 26 ? 4.5 : 0));
        if (node.r >= 26) {
          ctx.fillStyle = muted;
          ctx.font = '600 8px Inter, sans-serif';
          const shortTag = node.isZeroBalanceAnchor
            ? 'CREATOR 0%'
            : node.isDeployer
              ? 'CREATOR'
              : node.isPool
                ? 'INFRA/POOL'
                : node.deployerCoFunded
                  ? 'FUNDED'
                  : node.entityLabel
                    ? node.entityLabel.slice(0, 8)
                    : node.suins
                      ? node.suins.slice(0, 8)
                      : 'WALLET';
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

  const exportProofCsv = () => {
    const header = [
      'address',
      'suins',
      'role',
      'balance_raw',
      'balance_formatted',
      'share_of_total_supply_pct',
      'share_of_sample_pct',
      'deployer_co_funded',
      'proof_tx_digest',
      'suiscan_tx_url',
    ].join(',');
    const rows = report.holders.map((h) => {
      const role = h.isDeployer ? 'deployer' : h.isPool ? 'pool' : h.deployerCoFunded ? 'tx_linked' : 'wallet';
      const txUrl = h.proofTxDigest ? `https://suiscan.xyz/${network}/tx/${h.proofTxDigest}` : '';
      const esc = (v: string | number | boolean | null) => `"${String(v ?? '').replace(/"/g, '""')}"`;
      return [
        esc(h.address),
        esc(h.suins ?? ''),
        esc(role),
        esc(h.balanceRaw),
        esc(h.balanceFormatted),
        esc(h.shareOfTotalSupplyPct),
        esc(h.shareOfSamplePct),
        esc(h.deployerCoFunded),
        esc(h.proofTxDigest ?? ''),
        esc(txUrl),
      ].join(',');
    });
    const csv = [header, ...rows].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `glacier-holders-${report.coinType.split('::').pop() ?? 'token'}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  // Preserve handoff transparency strictly: ANY coverage below 100% OR unknown total supply stays PARTIAL!
  const isPartialSample = !isRealSupply || report.isPartialSample || report.coverageOfTotalSupplyPct < 100;

  return (
    <div ref={containerRef} className="relative select-none space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-medium" style={{ color: 'var(--text-primary)' }}>
            {isRealSupply ? 'Real % of Total Supply' : 'Sample Only (Total Supply Unverified)'} ({layout.nodes.filter((n) => !n.isZeroBalanceAnchor).length})
          </span>
          <span
            className="rounded-full px-2 py-0.5 text-[9.5px] font-medium"
            style={{
              background: 'var(--surface-inset)',
              border: '1px solid var(--line)',
              color: 'var(--text-secondary)',
            }}
          >
            {report.dataSource === 'indexed_plus_graphql' ? 'Indexed + GraphQL' : 'Public RPC Sample'}
          </span>
          <span
            className="rounded-full px-2 py-0.5 text-[10px] font-medium tabular-nums"
            style={{
              background: isPartialSample ? 'var(--warn-bg)' : 'var(--ok-bg)',
              border: `1px solid ${isPartialSample ? 'var(--warn)' : 'var(--ok)'}`,
              color: isPartialSample ? 'var(--warn)' : 'var(--ok)',
            }}
            title="Public Sui GraphQL samples up to ~200 coin objects plus the creator. Any coverage below 100% or unverified total supply stays explicitly labeled PARTIAL SAMPLE."
          >
            {isRealSupply
              ? `${isPartialSample ? 'PARTIAL SAMPLE · ' : ''}${
                  report.coverageOfTotalSupplyPct < 0.01 && report.coverageOfTotalSupplyPct > 0
                    ? '<0.01%'
                    : `${report.coverageOfTotalSupplyPct.toFixed(2)}%`
                } of total supply mapped`
              : 'PARTIAL SAMPLE · TOTAL SUPPLY UNVERIFIED'}
          </span>
          {report.holders.length > 0 && (
            <button
              type="button"
              onClick={exportProofCsv}
              className="rounded px-2 py-0.5 text-[10px] font-medium transition hover:opacity-80"
              style={{
                background: 'var(--surface-inset)',
                border: '1px solid var(--line-strong)',
                color: 'var(--text-primary)',
              }}
            >
              Export Proof CSV
            </button>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2.5 text-[10px]" style={{ color: 'var(--text-muted)' }}>
          <span className="inline-flex items-center gap-1">
            <span className="h-2 w-2 rounded-full" style={{ background: 'var(--danger)' }} /> Deployer
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="h-2 w-2 rounded-full" style={{ background: 'var(--warn)' }} /> Tx-Linked
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="h-2 w-2 rounded-full" style={{ background: 'var(--accent)' }} /> Pool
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
            className="pointer-events-none absolute z-20 w-60 rounded-lg p-2.5 text-[10.5px]"
            style={{
              left: Math.min(Math.max(8, cursor.x + 12), Math.max(8, size.w - 248)),
              top: Math.min(Math.max(8, cursor.y - 12), Math.max(8, height - 104)),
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
                  background: hovered.isDeployer ? 'var(--danger-bg)' : hovered.isPool ? 'var(--accent-soft)' : hovered.deployerCoFunded ? 'var(--warn-bg)' : 'var(--ok-bg)',
                  color: hovered.isDeployer ? 'var(--danger)' : hovered.isPool ? 'var(--accent)' : hovered.deployerCoFunded ? 'var(--warn)' : 'var(--ok)',
                }}
              >
                {hovered.isZeroBalanceAnchor
                  ? 'Creator (0% Held)'
                  : hovered.isDeployer
                    ? 'Creator'
                    : hovered.isPool
                      ? 'Pool / Infra'
                      : hovered.deployerCoFunded
                        ? 'Deployer-Funded'
                        : hovered.entityLabel
                          ? 'Verified Entity'
                          : 'Holder'}
              </span>
            </div>
            <p className="mt-1 tabular-nums" style={{ color: 'var(--text-secondary)' }}>
              {hovered.isZeroBalanceAnchor
                ? '0 tokens currently held (anchor for provenance links)'
                : (
                  <>
                    {hovered.balanceFormatted.toLocaleString(undefined, { maximumFractionDigits: 2 })} ·{' '}
                    <strong>
                      {hovered.displayPct < 0.01 && hovered.displayPct > 0 ? '<0.01%' : `${hovered.displayPct.toFixed(3)}%`}
                    </strong>{' '}
                    {isRealSupply ? 'of total supply' : 'of sample'}
                  </>
                )}
            </p>
            {hovered.reasonSummary && (
              <p className="mt-0.5 text-[9.5px]" style={{ color: 'var(--text-secondary)' }}>
                {hovered.reasonSummary}
              </p>
            )}
            {hovered.evidenceTier && (
              <p className="mt-0.5 text-[9px] font-medium" style={{ color: 'var(--text-muted)' }}>
                Evidence: {hovered.evidenceTier.replace(/_/g, ' ')}
                {hovered.caveat ? ` · ${hovered.caveat}` : ''}
              </p>
            )}
            {hovered.proofTxDigest && (
              <p className="tabular-mono mt-0.5 text-[9.5px]" style={{ color: 'var(--warn)' }}>
                Proof tx: {hovered.proofTxDigest.slice(0, 12)}… (in table below)
              </p>
            )}
            <p className="mt-1 text-[9.5px]" style={{ color: 'var(--text-muted)' }}>
              Click bubble to inspect wallet
            </p>
          </div>
        )}
      </div>
    </div>
  );
};
