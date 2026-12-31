import React from 'react';
import { ExternalLink, X } from 'lucide-react';
import {
  SUPPLY_CATEGORY_LABELS,
  padSuiHex64,
  type LiveHolderAndLpReport,
  type SampledCoinHolder,
  type SupplyCategory,
} from '@lofi-citadel/sui-engine';

interface BubbleNode {
  address: string;
  label: string;
  suins?: string | null;
  entityLabel?: string | null;
  balanceFormatted: number;
  displayPct: number;
  samplePct: number;
  totalSupplyPctOrNull: number | null;
  isDeployer: boolean;
  isZeroBalanceAnchor?: boolean;
  isPool: boolean;
  deployerCoFunded: boolean;
  primaryCategory: SupplyCategory;
  verificationStatus: string;
  confidenceLevel: string;
  evidenceSource: string;
  evidenceRef: string | null;
  classificationReason: string;
  providerLabel: string | null;
  relationshipLabel?: string;
  evidenceTier?: string;
  caveat?: string;
  proofTxDigest: string | null;
  holder: SampledCoinHolder | null;
  x: number;
  y: number;
  r: number;
}

const NODE_PALETTE: Readonly<Record<SupplyCategory, { stroke: string; fillDark: string; fillLight: string; tag: string }>> = {
  DEPLOYER_CREATOR: { stroke: '#e11d48', fillDark: 'rgba(251, 113, 133, 0.24)', fillLight: 'rgba(225, 29, 72, 0.14)', tag: 'CREATOR' },
  TEAM_INSIDER: { stroke: '#e11d48', fillDark: 'rgba(244, 63, 94, 0.24)', fillLight: 'rgba(225, 29, 72, 0.14)', tag: 'INSIDER' },
  DEX_LIQUIDITY_POOL: { stroke: '#0284c7', fillDark: 'rgba(56, 189, 248, 0.22)', fillLight: 'rgba(2, 132, 199, 0.14)', tag: 'LP POOL' },
  PROTOCOL_TREASURY: { stroke: '#0d9488', fillDark: 'rgba(45, 212, 191, 0.20)', fillLight: 'rgba(13, 148, 136, 0.14)', tag: 'TREASURY' },
  LOCKED_VESTING_CONTRACT: { stroke: '#0f766e', fillDark: 'rgba(20, 184, 166, 0.20)', fillLight: 'rgba(15, 118, 110, 0.14)', tag: 'LOCKED' },
  CEX_CUSTODY: { stroke: '#6366f1', fillDark: 'rgba(129, 140, 248, 0.20)', fillLight: 'rgba(99, 102, 241, 0.14)', tag: 'CEX' },
  BRIDGE_ESCROW: { stroke: '#7c3aed', fillDark: 'rgba(167, 139, 250, 0.20)', fillLight: 'rgba(124, 58, 237, 0.14)', tag: 'BRIDGE' },
  STAKING_REWARD_CONTRACT: { stroke: '#2563eb', fillDark: 'rgba(96, 165, 250, 0.20)', fillLight: 'rgba(37, 99, 235, 0.14)', tag: 'STAKING' },
  BURN_DEAD_ADDRESS: { stroke: '#64748b', fillDark: 'rgba(148, 163, 184, 0.18)', fillLight: 'rgba(100, 116, 139, 0.12)', tag: 'BURNED' },
  PROTOCOL_SYSTEM_CONTRACT: { stroke: '#0ea5e9', fillDark: 'rgba(56, 189, 248, 0.18)', fillLight: 'rgba(14, 165, 233, 0.12)', tag: 'PROTOCOL' },
  INDIVIDUAL_PUBLIC_HOLDER: { stroke: '#059669', fillDark: 'rgba(52, 211, 153, 0.16)', fillLight: 'rgba(5, 150, 105, 0.10)', tag: 'HOLDER' },
  UNKNOWN_UNVERIFIED: { stroke: '#94a3b8', fillDark: 'rgba(148, 163, 184, 0.18)', fillLight: 'rgba(100, 116, 139, 0.10)', tag: 'UNKNOWN' },
};

function formatPct(pct: number | null | undefined): string {
  if (pct === null || pct === undefined || !Number.isFinite(pct)) return 'Unverified';
  if (pct > 0 && pct < 0.01) return '<0.01%';
  return `${pct.toFixed(pct >= 10 ? 2 : 3)}%`;
}

/**
 * Explainable Holder Attribution Bubble Cluster Canvas (`HolderBubbleClusterCanvas.tsx`).
 *
 * - Distinguishes all 12 primary supply categories visually instead of painting every large wallet red.
 * - Uses REAL % of Total Supply when verified; explicitly labels Sample Only when total supply is unknown.
 * - Clicking any bubble OR cluster opens an inline inspector showing full evidence, confidence,
 *   why Glacier classified it that way, connected wallets, and what the connection proves vs does NOT prove.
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
  const [selectedNode, setSelectedNode] = React.useState<BubbleNode | null>(null);
  const [selectedClusterId, setSelectedClusterId] = React.useState<string | null>(null);
  const [cursor, setCursor] = React.useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [themeVersion, setThemeVersion] = React.useState(0);

  React.useEffect(() => {
    const obs = new MutationObserver(() => setThemeVersion((v) => v + 1));
    obs.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
    return () => obs.disconnect();
  }, []);

  const isRealSupply = report.supplyBasis === 'total_supply';

  React.useEffect(() => {
    setSelectedNode(null);
    setSelectedClusterId(null);
  }, [report.coinType]);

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
      ...holders.map((h) =>
        isRealSupply
          ? (h.shareOfTotalSupplyPctOrNull !== undefined ? (h.shareOfTotalSupplyPctOrNull ?? 0) : h.shareOfTotalSupplyPct)
          : h.shareOfSamplePct,
      ),
      0.01,
    );
    const nodes: BubbleNode[] = holders.map((h, i) => {
      const totalOrNull = isRealSupply
        ? (h.shareOfTotalSupplyPctOrNull !== undefined ? h.shareOfTotalSupplyPctOrNull : h.shareOfTotalSupplyPct)
        : null;
      const displayPct = isRealSupply ? (totalOrNull ?? 0) : h.shareOfSamplePct;
      const rel = Math.sqrt(Math.max(0.02, displayPct / maxPct));
      const r = Math.max(13, Math.min(39, 13 + rel * 26));
      const goldenAngle = i * 2.399963229728653;
      const ringRadius = i === 0 ? 0 : Math.min(size.w * 0.36, size.h * 0.35) * Math.sqrt((i + 0.5) / Math.max(1, holders.length));
      const short = `${h.address.slice(0, 6)}…${h.address.slice(-4)}`;
      const cat: SupplyCategory = h.primaryCategory ?? (h.isPool ? 'DEX_LIQUIDITY_POOL' : h.isDeployer ? 'DEPLOYER_CREATOR' : 'UNKNOWN_UNVERIFIED');
      return {
        address: h.address,
        label: h.entityLabel ?? h.providerLabel ?? h.suins ?? short,
        suins: h.suins,
        entityLabel: h.entityLabel ?? null,
        balanceFormatted: h.balanceFormatted,
        displayPct,
        samplePct: h.shareOfSamplePct,
        totalSupplyPctOrNull: totalOrNull,
        isDeployer: h.isDeployer,
        isPool: h.isPool || cat === 'DEX_LIQUIDITY_POOL',
        deployerCoFunded: h.relationshipLabel === 'DEPLOYER_FUNDED' || (!h.relationshipLabel && h.deployerCoFunded),
        primaryCategory: cat,
        verificationStatus: h.verificationStatus ?? 'UNVERIFIED',
        confidenceLevel: h.confidenceLevel ?? 'NONE',
        evidenceSource: h.evidenceSource ?? 'None',
        evidenceRef: h.evidenceRef ?? null,
        classificationReason: h.classificationReason ?? h.relationshipExplanation.reasonSummary,
        providerLabel: h.providerLabel ?? null,
        relationshipLabel: h.relationshipLabel,
        evidenceTier: h.evidenceTier,
        caveat: h.relationshipExplanation?.caveat,
        proofTxDigest: h.proofTxDigest,
        holder: h,
        x: cx + Math.cos(goldenAngle) * ringRadius * 1.15,
        y: cy + Math.sin(goldenAngle) * ringRadius * 0.9,
        r,
      };
    });

    // Pin 0%-held Creator Anchor ONLY for drawing provenance link lines (never counted in supply!)
    const hasLinkedHolder = nodes.some((n) => n.deployerCoFunded);
    if (report.deployerAddress && hasLinkedHolder && !nodes.some((n) => n.isDeployer)) {
      nodes.unshift({
        address: report.deployerAddress,
        label: 'Creator (0% Held)',
        balanceFormatted: 0,
        displayPct: 0,
        samplePct: 0,
        totalSupplyPctOrNull: isRealSupply ? 0 : null,
        isDeployer: true,
        isZeroBalanceAnchor: true,
        isPool: false,
        deployerCoFunded: false,
        primaryCategory: 'DEPLOYER_CREATOR',
        verificationStatus: 'ONCHAIN_VERIFIED',
        confidenceLevel: 'HIGH',
        evidenceSource: 'On-Chain Package Publish',
        evidenceRef: report.deployerAddress,
        classificationReason: 'Creator currently holds 0 tokens; shown solely as provenance anchor for linked wallets.',
        providerLabel: null,
        relationshipLabel: 'CREATOR_PUBLISHER',
        evidenceTier: 'DIRECTLY_VERIFIED',
        caveat: 'Zero-balance anchor is NOT counted as holder supply.',
        proofTxDigest: null,
        holder: null,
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

    // Verified tx-proof dashed links (heuristic funding edges)
    ctx.save();
    ctx.setLineDash([5, 4]);
    for (const link of layout.links) {
      const active =
        (hovered && (hovered.address === link.from.address || hovered.address === link.to.address)) ||
        (selectedNode && (selectedNode.address === link.from.address || selectedNode.address === link.to.address));
      ctx.strokeStyle = active ? danger : isLight ? 'rgba(217, 119, 6, 0.72)' : 'rgba(251, 191, 36, 0.65)';
      ctx.lineWidth = active ? 2.2 : 1.5;
      ctx.beginPath();
      ctx.moveTo(link.from.x, link.from.y);
      ctx.lineTo(link.to.x, link.to.y);
      ctx.stroke();
    }
    ctx.restore();

    for (const node of layout.nodes) {
      const isHovered = hovered?.address === node.address || selectedNode?.address === node.address;
      const palette = NODE_PALETTE[node.primaryCategory] ?? NODE_PALETTE.UNKNOWN_UNVERIFIED;
      const strokeCol = node.deployerCoFunded ? warn : palette.stroke;
      const fillCol = node.deployerCoFunded
        ? (isLight ? 'rgba(217, 119, 6, 0.16)' : 'rgba(251, 191, 36, 0.22)')
        : (isLight ? palette.fillLight : palette.fillDark);

      ctx.save();
      if (node.primaryCategory === 'UNKNOWN_UNVERIFIED' && !node.deployerCoFunded) {
        ctx.setLineDash([3, 3]);
      }
      ctx.beginPath();
      ctx.arc(node.x, node.y, isHovered ? node.r + 2.5 : node.r, 0, Math.PI * 2);
      ctx.fillStyle = fillCol;
      ctx.fill();
      ctx.lineWidth = isHovered ? 2.6 : node.primaryCategory !== 'INDIVIDUAL_PUBLIC_HOLDER' ? 2 : 1.25;
      ctx.strokeStyle = strokeCol;
      ctx.stroke();
      ctx.restore();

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
            : node.deployerCoFunded
              ? 'FUNDED?'
              : node.primaryCategory === 'CEX_CUSTODY' && node.holder?.exchangeName
                ? node.holder.exchangeName.toUpperCase().slice(0, 8)
                : palette.tag;
          ctx.fillText(shortTag, node.x, node.y + 8);
        }
      }
    }
  }, [layout, hovered, selectedNode, size.w, size.h, themeVersion]);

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
      'primary_category',
      'secondary_labels',
      'verification_status',
      'confidence_level',
      'entity_or_provider_label',
      'balance_raw',
      'balance_formatted',
      'share_of_total_supply_pct',
      'share_of_observed_sample_pct',
      'supply_basis',
      'deployer_co_funded_heuristic',
      'evidence_source',
      'evidence_ref',
      'last_verified_checkpoint',
      'last_verified_at',
      'classification_reason',
      'suiscan_tx_url',
    ].join(',');
    const rows = report.holders.map((h) => {
      const txUrl = h.proofTxDigest ? `https://suiscan.xyz/${network}/tx/${h.proofTxDigest}` : '';
      const esc = (v: string | number | boolean | null | undefined) => {
        const raw = String(v ?? '');
        const safe = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
        return `"${safe.replace(/"/g, '""')}"`;
      };
      return [
        esc(h.address),
        esc(h.suins ?? ''),
        esc(h.primaryCategory ?? 'UNKNOWN_UNVERIFIED'),
        esc((h.secondaryLabels ?? []).join('; ')),
        esc(h.verificationStatus ?? 'UNVERIFIED'),
        esc(h.confidenceLevel ?? 'NONE'),
        esc(h.entityLabel ?? h.providerLabel ?? ''),
        esc(h.balanceRaw),
        esc(h.balanceFormatted),
        esc(isRealSupply ? (h.shareOfTotalSupplyPctOrNull !== undefined ? (h.shareOfTotalSupplyPctOrNull ?? '') : h.shareOfTotalSupplyPct) : ''),
        esc(h.shareOfSamplePct),
        esc(report.supplyBasis),
        esc(h.deployerCoFunded),
        esc(h.evidenceSource ?? ''),
        esc(h.evidenceRef ?? h.proofTxDigest ?? ''),
        esc(h.lastVerifiedCheckpoint ?? ''),
        esc(h.lastVerifiedAtIso ?? ''),
        esc(h.classificationReason ?? h.relationshipExplanation.reasonSummary),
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

  // Preserve strict partial-coverage transparency: ANY coverage below 100% OR unknown total supply stays PARTIAL!
  const isPartialSample = !isRealSupply || report.isPartialSample || report.coverageOfTotalSupplyPct < 100;

  const multiMemberClusters = report.concentrationReport.clusters.filter(
    (c) => (c.members?.length ?? c.addresses.length) > 1,
  );
  const activeCluster = selectedClusterId
    ? multiMemberClusters.find((c) => c.clusterId === selectedClusterId) ?? null
    : null;

  const relatedClustersForNode = selectedNode
    ? report.concentrationReport.clusters.filter((c) =>
        c.addresses.some((a) => padSuiHex64(a) === padSuiHex64(selectedNode.address)),
      )
    : [];

  return (
    <div ref={containerRef} className="relative select-none space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-medium" style={{ color: 'var(--text-primary)' }}>
            {isRealSupply ? 'Real % of Total Supply' : 'Sample Only (Total Supply Unverified)'}{' '}
            ({report.holders.length > 20
              ? `20 largest shown of ${report.holders.length}`
              : `${layout.nodes.filter((n) => !n.isZeroBalanceAnchor).length} shown`})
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
            title="Any coverage below 100% or unverified total supply stays explicitly labeled PARTIAL SAMPLE."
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
        <div className="flex flex-wrap items-center gap-2 text-[9.5px]" style={{ color: 'var(--text-muted)' }}>
          <span className="inline-flex items-center gap-1"><span className="h-2 w-2 rounded-full" style={{ background: '#e11d48' }} /> Creator/Team</span>
          <span className="inline-flex items-center gap-1"><span className="h-2 w-2 rounded-full" style={{ background: '#0284c7' }} /> LP Pool</span>
          <span className="inline-flex items-center gap-1"><span className="h-2 w-2 rounded-full" style={{ background: '#0d9488' }} /> Treasury/Lock</span>
          <span className="inline-flex items-center gap-1"><span className="h-2 w-2 rounded-full" style={{ background: '#6366f1' }} /> CEX</span>
          <span className="inline-flex items-center gap-1"><span className="h-2 w-2 rounded-full border border-dashed" style={{ borderColor: '#94a3b8' }} /> Unknown</span>
          <span className="inline-flex items-center gap-1"><span className="h-2 w-2 rounded-full" style={{ background: '#d97706' }} /> Funded?</span>
        </div>
      </div>

      {/* Multi-member cluster pills (click to inspect aggregate + individual member breakdown!) */}
      {multiMemberClusters.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5 text-[10px]">
          <span style={{ color: 'var(--text-muted)' }}>Grouped Relationships:</span>
          {multiMemberClusters.map((c) => {
            const active = selectedClusterId === c.clusterId;
            return (
              <button
                key={c.clusterId}
                type="button"
                onClick={() => {
                  setSelectedNode(null);
                  setSelectedClusterId((prev) => (prev === c.clusterId ? null : c.clusterId));
                }}
                className="tabular-mono rounded-md px-2 py-0.5 font-medium transition hover:opacity-85"
                style={{
                  background: active ? 'var(--surface)' : c.suspicious ? 'var(--warn-bg)' : 'var(--surface-inset)',
                  border: `1px solid ${active ? 'var(--accent)' : c.suspicious ? 'var(--warn)' : 'var(--line)'}`,
                  color: c.suspicious ? 'var(--warn)' : 'var(--text-primary)',
                }}
              >
                {c.label}: {formatPct(isRealSupply ? (c.shareOfTotalSupplyPct ?? c.combinedSharePct) : c.shareOfObservedSamplePct ?? c.combinedSharePct)}
                {c.isMixedClassification ? ' · MIXED' : ''}
              </button>
            );
          })}
        </div>
      )}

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
              setSelectedClusterId(null);
              setSelectedNode((prev) => (prev?.address === hit.address ? null : hit));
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
            className="pointer-events-none absolute z-20 w-64 rounded-lg p-2.5 text-[10.5px]"
            style={{
              left: Math.min(Math.max(8, cursor.x + 12), Math.max(8, size.w - 264)),
              top: Math.min(Math.max(8, cursor.y - 12), Math.max(8, height - 118)),
              background: 'var(--surface)',
              border: '1px solid var(--line-strong)',
              boxShadow: 'var(--shadow-elevated)',
              color: 'var(--text-primary)',
            }}
          >
            <div className="flex items-center justify-between gap-2">
              <strong className="tabular-mono truncate">{hovered.label}</strong>
              <span
                className="shrink-0 rounded px-1.5 py-0.5 text-[8.5px] font-semibold"
                style={{
                  background: 'var(--surface-inset)',
                  border: '1px solid var(--line)',
                  color: NODE_PALETTE[hovered.primaryCategory]?.stroke ?? 'var(--text-secondary)',
                }}
              >
                {hovered.isZeroBalanceAnchor ? 'Creator 0%' : SUPPLY_CATEGORY_LABELS[hovered.primaryCategory]}
              </span>
            </div>
            <p className="mt-1 tabular-nums" style={{ color: 'var(--text-secondary)' }}>
              {hovered.isZeroBalanceAnchor
                ? '0 tokens held (anchor for provenance links)'
                : (
                  <>
                    {hovered.balanceFormatted.toLocaleString(undefined, { maximumFractionDigits: 2 })} ·{' '}
                    <strong>{formatPct(isRealSupply ? hovered.totalSupplyPctOrNull : hovered.samplePct)}</strong>{' '}
                    {isRealSupply ? 'of total supply' : 'of observed sample'}
                  </>
                )}
            </p>
            <p className="mt-0.5 text-[9.5px]" style={{ color: 'var(--text-secondary)' }}>
              {hovered.classificationReason}
            </p>
            <p className="mt-0.5 text-[9px] font-medium" style={{ color: 'var(--text-muted)' }}>
              {hovered.verificationStatus.replace(/_/g, ' ')} · Confidence: {hovered.confidenceLevel} · Click to inspect
            </p>
          </div>
        )}
      </div>

      {/* Inline Selected Bubble Inspector */}
      {selectedNode && (
        <div
          className="space-y-2 rounded-lg p-3 text-[11px]"
          style={{ background: 'var(--surface-inset)', border: '1px solid var(--line-strong)' }}
        >
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <div className="flex flex-wrap items-center gap-1.5">
                <strong className="tabular-mono text-[11.5px]" style={{ color: 'var(--text-primary)' }}>
                  {selectedNode.label}
                </strong>
                <span
                  className="rounded px-1.5 py-0.5 text-[9px] font-semibold"
                  style={{
                    background: 'var(--surface)',
                    border: `1px solid ${NODE_PALETTE[selectedNode.primaryCategory]?.stroke ?? 'var(--line)'}`,
                    color: NODE_PALETTE[selectedNode.primaryCategory]?.stroke ?? 'var(--text-primary)',
                  }}
                >
                  {SUPPLY_CATEGORY_LABELS[selectedNode.primaryCategory]}
                </span>
                <span
                  className="rounded px-1.5 py-0.5 text-[9px] font-medium"
                  style={{ background: 'var(--surface)', border: '1px solid var(--line)', color: 'var(--text-secondary)' }}
                >
                  {selectedNode.verificationStatus.replace(/_/g, ' ')} · {selectedNode.confidenceLevel}
                </span>
              </div>
              <p className="tabular-mono mt-0.5 break-all text-[10px]" style={{ color: 'var(--text-muted)' }}>
                {selectedNode.address}
              </p>
            </div>
            <div className="flex items-center gap-2">
              {onSelectAddress && (
                <button
                  type="button"
                  onClick={() => onSelectAddress(selectedNode.address)}
                  className="rounded px-2 py-0.5 text-[10px] font-medium"
                  style={{ background: 'var(--accent-soft)', color: 'var(--accent)' }}
                >
                  Scan Wallet
                </button>
              )}
              <a
                href={`https://suiscan.xyz/${network}/account/${selectedNode.address}`}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-0.5 text-[10px] hover:underline"
                style={{ color: 'var(--accent)' }}
              >
                SuiScan <ExternalLink className="h-2.5 w-2.5" />
              </a>
              <button
                type="button"
                onClick={() => setSelectedNode(null)}
                aria-label="Close bubble details"
                style={{ color: 'var(--text-muted)' }}
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2 text-[10.5px] sm:grid-cols-3">
            <div>
              <span style={{ color: 'var(--text-muted)' }}>Balance</span>
              <div className="tabular-mono font-semibold" style={{ color: 'var(--text-primary)' }}>
                {selectedNode.balanceFormatted.toLocaleString(undefined, { maximumFractionDigits: 4 })}
              </div>
            </div>
            <div>
              <span style={{ color: 'var(--text-muted)' }}>% of Total Supply</span>
              <div className="tabular-mono font-semibold" style={{ color: 'var(--text-primary)' }}>
                {isRealSupply ? formatPct(selectedNode.totalSupplyPctOrNull) : 'Unavailable'}
              </div>
            </div>
            <div>
              <span style={{ color: 'var(--text-muted)' }}>% of Observed Sample</span>
              <div className="tabular-mono font-semibold" style={{ color: 'var(--text-secondary)' }}>
                {formatPct(selectedNode.samplePct)}
              </div>
            </div>
          </div>

          <div className="space-y-1 border-t pt-2 text-[10.5px]" style={{ borderColor: 'var(--line)' }}>
            <p style={{ color: 'var(--text-primary)' }}>
              <strong>Why classified this way:</strong> {selectedNode.classificationReason}
            </p>
            <p className="tabular-mono text-[10px]" style={{ color: 'var(--text-secondary)' }}>
              <strong>Evidence:</strong> {selectedNode.evidenceSource}
              {selectedNode.evidenceRef ? ` · Ref: ${selectedNode.evidenceRef}` : ''}
              {selectedNode.holder?.lastVerifiedCheckpoint ? ` · Checkpoint #${selectedNode.holder.lastVerifiedCheckpoint}` : ''}
              {selectedNode.holder?.lastVerifiedAtIso ? ` · ${selectedNode.holder.lastVerifiedAtIso.slice(0, 19)}Z` : ''}
            </p>
            {selectedNode.holder?.secondaryLabels && selectedNode.holder.secondaryLabels.length > 0 && (
              <div className="flex flex-wrap gap-1 pt-0.5">
                {selectedNode.holder.secondaryLabels.map((lbl) => (
                  <span
                    key={lbl}
                    className="rounded px-1.5 py-0.5 text-[9px]"
                    style={{ background: 'var(--surface)', border: '1px solid var(--line)', color: 'var(--text-muted)' }}
                  >
                    {lbl.replace(/_/g, ' ')}
                  </span>
                ))}
              </div>
            )}
            {selectedNode.holder?.poolDetails && (
              <p className="text-[10px]" style={{ color: 'var(--accent)' }}>
                <strong>LP Review:</strong> {selectedNode.holder.poolDetails.withdrawalNote}
                {selectedNode.holder.poolDetails.lpPositionCount !== null ? ` (LP positions: ${selectedNode.holder.poolDetails.lpPositionCount})` : ''}
              </p>
            )}
            {selectedNode.holder?.treasuryDetails && (
              <p className="text-[10px]" style={{ color: 'var(--warn)' }}>
                <strong>Treasury Authority:</strong> {selectedNode.holder.treasuryDetails.note}
              </p>
            )}
            {selectedNode.holder?.lockDetails && (
              <p className="text-[10px]" style={{ color: selectedNode.holder.lockDetails.verified ? 'var(--ok)' : 'var(--warn)' }}>
                <strong>Lock Status ({selectedNode.holder.lockDetails.verified ? 'Verified' : 'UNVERIFIED'}):</strong>{' '}
                {selectedNode.holder.lockDetails.note}
                {selectedNode.holder.lockDetails.unlockSchedule ? ` Schedule: ${selectedNode.holder.lockDetails.unlockSchedule}.` : ''}
                {selectedNode.holder.lockDetails.adminPrivileges ? ` Admin: ${selectedNode.holder.lockDetails.adminPrivileges}.` : ''}
              </p>
            )}
            {selectedNode.proofTxDigest && (
              <a
                href={`https://suiscan.xyz/${network}/tx/${selectedNode.proofTxDigest}`}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 text-[10px] hover:underline"
                style={{ color: 'var(--warn)' }}
              >
                Inspect Funding Proof Tx {selectedNode.proofTxDigest.slice(0, 12)}… <ExternalLink className="h-2.5 w-2.5" />
              </a>
            )}
            {relatedClustersForNode.length > 0 && (
              <div className="space-y-1.5 pt-1 text-[10px]" style={{ color: 'var(--text-secondary)' }}>
                {relatedClustersForNode.map((rc) => {
                  const peers = rc.addresses.filter((a) => padSuiHex64(a) !== padSuiHex64(selectedNode.address));
                  return (
                    <div key={rc.clusterId} className="space-y-0.5 rounded px-2 py-1.5" style={{ background: 'var(--surface)', border: '1px solid var(--line)' }}>
                      <p>
                        <strong>Connection ({rc.label}):</strong> {rc.provesWhat ?? rc.relationshipBasis}{' '}
                        <span style={{ color: 'var(--text-muted)' }}>
                          Does NOT prove: {rc.doesNotProveWhat ?? 'Single-person ownership.'}
                        </span>
                      </p>
                      {peers.length > 0 && (
                        <div className="flex flex-wrap items-center gap-1">
                          <span style={{ color: 'var(--text-muted)' }}>Connected wallets ({peers.length}):</span>
                          {peers.slice(0, 6).map((peerAddr) => (
                            <button
                              key={peerAddr}
                              type="button"
                              onClick={() => onSelectAddress?.(peerAddr)}
                              className="tabular-mono rounded px-1 py-0.5 hover:underline"
                              style={{ background: 'var(--surface-inset)', color: 'var(--accent)' }}
                            >
                              {peerAddr.slice(0, 6)}…{peerAddr.slice(-4)}
                            </button>
                          ))}
                          {peers.length > 6 && (
                            <span style={{ color: 'var(--text-muted)' }}>+{peers.length - 6} more</span>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Inline Selected Cluster Inspector (Aggregate + Individual Members) */}
      {activeCluster && (
        <div
          className="space-y-2 rounded-lg p-3 text-[11px]"
          style={{ background: 'var(--surface-inset)', border: '1px solid var(--accent)' }}
        >
          <div className="flex items-start justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <strong style={{ color: 'var(--text-primary)' }}>{activeCluster.label}</strong>
              <span className="tabular-mono rounded px-1.5 py-0.5 text-[9.5px] font-semibold" style={{ background: 'var(--surface)', color: 'var(--text-primary)' }}>
                Aggregate: {formatPct(isRealSupply ? (activeCluster.shareOfTotalSupplyPct ?? activeCluster.combinedSharePct) : activeCluster.shareOfObservedSamplePct ?? activeCluster.combinedSharePct)}{' '}
                {isRealSupply ? 'of total supply' : 'of sample'}
              </span>
              {activeCluster.isMixedClassification && (
                <span className="rounded px-1.5 py-0.5 text-[9px] font-semibold" style={{ background: 'var(--warn-bg)', color: 'var(--warn)' }}>
                  Mixed Classifications
                </span>
              )}
              <span className="rounded px-1.5 py-0.5 text-[9px]" style={{ background: 'var(--surface)', color: 'var(--text-muted)' }}>
                Common ownership {activeCluster.commonOwnershipProven ? 'PROVEN' : 'NOT proven'}
              </span>
            </div>
            <button type="button" onClick={() => setSelectedClusterId(null)} aria-label="Close cluster details" className="shrink-0 p-0.5" style={{ color: 'var(--text-muted)' }}>
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
          <p className="text-[10px]" style={{ color: 'var(--text-secondary)' }}>
            <strong>What this connection proves:</strong> {activeCluster.provesWhat ?? activeCluster.relationshipBasis}{' '}
            <strong>What it does NOT prove:</strong> {activeCluster.doesNotProveWhat ?? 'Common beneficial ownership.'}
          </p>
          <div className="divide-y text-[10.5px]" style={{ borderColor: 'var(--line)' }}>
            {(activeCluster.members ?? []).map((m) => (
              <div key={m.address} className="space-y-0.5 py-1.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => onSelectAddress?.(m.address)}
                      className="tabular-mono truncate hover:underline"
                      style={{ color: 'var(--text-primary)' }}
                    >
                      {m.address.slice(0, 8)}…{m.address.slice(-6)}
                    </button>
                    <span className="rounded px-1.5 py-0.5 text-[9px]" style={{ background: 'var(--surface)', color: 'var(--text-secondary)' }}>
                      {SUPPLY_CATEGORY_LABELS[(m.primaryCategory as SupplyCategory) ?? 'UNKNOWN_UNVERIFIED'] ?? m.primaryCategory}
                    </span>
                    <span className="text-[9px]" style={{ color: 'var(--text-muted)' }}>
                      {m.verificationStatus?.replace(/_/g, ' ')}
                    </span>
                    <a
                      href={`https://suiscan.xyz/${network}/account/${m.address}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-0.5 text-[9px] hover:underline"
                      style={{ color: 'var(--accent)' }}
                    >
                      SuiScan <ExternalLink className="h-2.5 w-2.5" />
                    </a>
                  </div>
                  <span className="tabular-mono shrink-0 font-medium" style={{ color: 'var(--text-primary)' }}>
                    {typeof m.balanceFormatted === 'number'
                      ? `${m.balanceFormatted.toLocaleString(undefined, { maximumFractionDigits: 2 })} · `
                      : ''}
                    {isRealSupply ? `${formatPct(m.shareOfTotalSupplyPct)} total` : `${formatPct(m.shareOfObservedSamplePct)} sample`}
                  </span>
                </div>
                {(m.edgeReason || m.evidenceSource) && (
                  <p className="text-[9.5px]" style={{ color: 'var(--text-muted)' }}>
                    {m.edgeReason ? `${m.edgeReason}` : ''}
                    {m.evidenceSource ? ` · Source: ${m.evidenceSource}` : ''}
                  </p>
                )}
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
