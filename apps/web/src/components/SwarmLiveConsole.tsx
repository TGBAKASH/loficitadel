import React from 'react';
import {
  ArrowRight,
  Check,
  CheckCircle2,
  Copy,
  ExternalLink,
  Loader2,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import { formatTokenPriceUsd, formatUsdCompact } from '@lofi-citadel/sui-engine';
import type { SwarmHandoffMessage, SwarmInvestigationState } from '../stores/useCitadelStore';
import { TokenAvatar } from './TokenAvatar';

const AGENT_META: Record<
  SwarmHandoffMessage['from'] | 'all',
  { label: string; role: string; color: string }
> = {
  glacier: { label: 'Coordinator', role: 'Final Summary', color: '#7cc4df' },
  sentinel: { label: 'Security', role: 'Contract Powers', color: '#e59a3c' },
  router: { label: 'Liquidity', role: 'Pool Depth & Routes', color: '#60a5fa' },
  archivist: { label: 'Proofs', role: 'Saved Evidence', color: '#a78bfa' },
  ripple: { label: 'Sell Test', role: 'Exit Check', color: '#5ec29f' },
  all: { label: 'Complete', role: 'Final Result', color: '#5ec29f' },
};

const STATUS_STYLES: Record<
  SwarmHandoffMessage['status'],
  { color: string; bg: string; border: string }
> = {
  ok: { color: '#5ec29f', bg: 'rgba(94, 194, 159, 0.14)', border: 'rgba(94, 194, 159, 0.36)' },
  warn: { color: '#e5a44c', bg: 'rgba(229, 164, 76, 0.14)', border: 'rgba(229, 164, 76, 0.36)' },
  risk: { color: '#f07d92', bg: 'rgba(240, 125, 146, 0.16)', border: 'rgba(240, 125, 146, 0.42)' },
  working: { color: '#7cc4df', bg: 'rgba(124, 196, 223, 0.14)', border: 'rgba(124, 196, 223, 0.36)' },
};

/** Build a richer plain-English context sentence for the left console than the short 3D popup. */
function buildDetailedExplanation(
  ho: SwarmHandoffMessage,
  swarm: SwarmInvestigationState,
): string {
  const from = ho.from;
  if (from === 'glacier') {
    return `Started live investigation on Sui ${swarm.network}. Splitting contract safety, DEX liquidity, package age, and sell-back simulation across the 4 specialists.`;
  }
  if (from === 'sentinel') {
    if (swarm.officialContract?.status === 'verified_official') {
      return `Matched the official ${swarm.officialContract.protocolName ?? 'ecosystem'} contract registry on Sui ${swarm.network}. ${ho.detail}.`;
    }
    if (swarm.officialContract?.status === 'impersonator_suspect') {
      return `Warning: ${swarm.officialContract.reason} ${ho.detail}.`;
    }
    return `Checked on-chain mint authority (TreasuryCap), freeze authority (DenyCap), and contract authenticity. ${ho.detail}.`;
  }
  if (from === 'router') {
    if (swarm.pools.length > 0) {
      const top = swarm.pools[0]!;
      return `Indexed ${swarm.pools.length} live pool(s) led by ${top.dexId.toUpperCase()} (${top.pairLabel}) with ${formatUsdCompact(top.liquidityUsd)} depth. ${ho.detail}.`;
    }
    return `Searched Sui DEX venues for live trading depth. ${ho.detail}.`;
  }
  if (from === 'archivist') {
    return `Verified Move package bytecode history and deployment timeline on-chain. ${ho.detail}.`;
  }
  if (from === 'ripple') {
    if (swarm.exitRetentionPct !== null) {
      const health =
        swarm.exitRetentionPct >= 95
          ? 'Clean exit — no sell trap or hidden transfer tax detected.'
          : swarm.exitRetentionPct >= 85
            ? 'Tradeable with moderate swap slippage/fees on exit.'
            : 'Heavy loss on simulated round-trip exit — inspect thin pools before swapping.';
      return `Simulated buying and immediately selling back via live Sui routers (${ho.detail}). ${health}`;
    }
    return `Completed final synthesis across all specialist checks. ${ho.detail}.`;
  }
  return ho.detail;
}

/**
 * Rich Left-Side Swarm Investigation Console (`SwarmLiveConsole.tsx`).
 *
 * Always shows significantly more detail than the small floating 3D Yeti transfer popup:
 *   1. Verdict header + live price / liquidity / 24h volume strip
 *   2. Active Transfer Spotlight Card (keyed animation on every packet transfer!)
 *   3. Interactive clickable handoff timeline (steps 1..N)
 *   4. Compact metrics & clean actions (`Swap`, `Full Report`, `Replay`)
 */
export const SwarmLiveConsole: React.FC<{
  swarm: SwarmInvestigationState;
  onSelectStep: (idx: number) => void;
  onReplay: () => void;
  onSwap: () => void;
  onFullReport: () => void;
}> = ({ swarm, onSelectStep, onReplay, onSwap, onFullReport }) => {
  const [copied, setCopied] = React.useState(false);
  const activeRowRef = React.useRef<HTMLButtonElement | null>(null);
  const isRunning = swarm.status === 'running';
  const totalSteps = swarm.handoffs.length;
  const activeIdx =
    totalSteps > 0 ? Math.max(0, Math.min(swarm.activeHandoffIndex, totalSteps - 1)) : -1;
  const activeHo = activeIdx >= 0 ? swarm.handoffs[activeIdx] : undefined;

  React.useEffect(() => {
    activeRowRef.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }, [activeIdx]);

  const handleCopySummary = () => {
    const shareText = [
      `Glacier Audit · ${swarm.title} (${swarm.network})`,
      ...swarm.summaryLines.map((l) => `- ${l}`),
      swarm.target ? `Target: ${swarm.target}` : '',
    ]
      .filter(Boolean)
      .join('\n');
    void navigator.clipboard?.writeText(shareText).catch(() => {});
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1800);
  };
  const activeStyle = activeHo ? STATUS_STYLES[activeHo.status] : STATUS_STYLES.working;
  const verdictTone = isRunning
    ? STATUS_STYLES.working
    : swarm.verdict === 'risk'
      ? STATUS_STYLES.risk
      : swarm.verdict === 'caution'
        ? STATUS_STYLES.warn
        : STATUS_STYLES.ok;
  const verdictLabel = isRunning
    ? `Live Scan · ${AGENT_META[swarm.activeAgent ?? 'glacier'].label}`
    : swarm.verdict === 'risk'
      ? 'High Risk'
      : swarm.verdict === 'caution'
        ? 'Review Permissions'
        : swarm.verdict === 'verified'
          ? 'Verified Official'
          : 'Tradeable';

  const VerdictIcon = isRunning
    ? Loader2
    : swarm.verdict === 'risk' || swarm.verdict === 'caution'
      ? ShieldAlert
      : ShieldCheck;

  const progressPct =
    totalSteps > 0 ? Math.round(((activeIdx + 1) / totalSteps) * 100) : isRunning ? 22 : 100;

  const displaySym = swarm.title.includes('(')
    ? swarm.title.split('(')[0]!.trim()
    : swarm.title.split(' ')[0]?.trim() || 'SUI';

  return (
    <div
      className="pointer-events-auto flex max-h-[42dvh] w-full flex-col overflow-hidden rounded-xl shadow-2xl lg:max-h-[calc(100dvh-256px)]"
      style={{
        background: 'rgba(9, 16, 28, 0.86)',
        border: `1px solid ${verdictTone.border}`,
        backdropFilter: 'blur(20px) saturate(145%)',
        WebkitBackdropFilter: 'blur(20px) saturate(145%)',
        color: '#f1f5fa',
      }}
    >
      {/* Top hairline progress beam locked to active handoff */}
      <div className="h-[2px] w-full shrink-0 overflow-hidden" style={{ background: 'rgba(188, 214, 236, 0.1)' }}>
        <div
          className="h-full origin-left transition-transform duration-500 ease-out"
          style={{
            transform: `scaleX(${Math.max(0.06, progressPct / 100)})`,
            background: `linear-gradient(90deg, #7cc4df, ${activeStyle.color})`,
          }}
        />
      </div>

      <div className="flex-1 space-y-3 overflow-y-auto p-3.5">
        {/* Header: Verdict + Token Identity + Price Strip */}
        <div className="flex items-start gap-2.5">
          {(swarm.kind === 'coin_type' || swarm.kind === 'ticker') && (
            <TokenAvatar
              symbol={displaySym}
              coinType={swarm.target.includes('::') ? swarm.target : undefined}
              size={30}
            />
          )}
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-1.5">
              <span
                className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[9.5px] font-semibold uppercase tracking-[0.08em]"
                style={{ background: verdictTone.bg, color: verdictTone.color, border: `1px solid ${verdictTone.border}` }}
              >
                <VerdictIcon className={`h-2.5 w-2.5 ${isRunning ? 'animate-spin' : ''}`} />
                {verdictLabel}
              </span>
              <span className="tabular-mono text-[10px] uppercase" style={{ color: '#849bb5' }}>
                {swarm.network}
              </span>
            </div>
            <h3 className="font-editorial mt-1 truncate text-[19px] leading-tight text-[#f6f8fb]">
              {swarm.title}
            </h3>
            {swarm.priceUsd > 0 && (
              <p className="tabular-mono mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[10.5px]" style={{ color: '#b4c7dc' }}>
                <span className="font-semibold text-[#f1f5fa]">{formatTokenPriceUsd(swarm.priceUsd)}</span>
                {swarm.priceChange24h !== 0 && (
                  <span style={{ color: swarm.priceChange24h >= 0 ? '#5ec29f' : '#f07d92' }}>
                    {swarm.priceChange24h >= 0 ? '+' : ''}{swarm.priceChange24h.toFixed(1)}%
                  </span>
                )}
                <span style={{ color: '#849bb5' }}>·</span>
                <span>{formatUsdCompact(swarm.totalLiquidityUsd)} liq</span>
                <span style={{ color: '#849bb5' }}>·</span>
                <span>{formatUsdCompact(swarm.totalVolume24hUsd)} vol</span>
              </p>
            )}
          </div>
        </div>

        {/* ACTIVE TRANSFER SPOTLIGHT (more detail than the floating 3D popup!) */}
        {activeHo ? (
          <div
            key={`${swarm.target}-${activeHo.id}`}
            className="swarm-transfer-enter relative overflow-hidden rounded-lg p-3"
            style={{
              background: 'rgba(18, 29, 46, 0.88)',
              border: `1px solid ${activeStyle.border}`,
              boxShadow: `inset 3px 0 0 ${activeStyle.color}`,
            }}
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex min-w-0 items-center gap-1 text-[10px] font-semibold uppercase tracking-[0.06em]">
                <span style={{ color: AGENT_META[activeHo.from].color }}>{AGENT_META[activeHo.from].label}</span>
                <ArrowRight className="h-2.5 w-2.5 shrink-0 text-slate-400" />
                <span style={{ color: AGENT_META[activeHo.to].color }}>{AGENT_META[activeHo.to].label}</span>
                <span className="hidden truncate font-normal normal-case tracking-normal sm:inline" style={{ color: '#849bb5' }}>
                  · {AGENT_META[activeHo.from].role}
                </span>
              </div>
              <span
                className="shrink-0 rounded px-1.5 py-0.5 text-[9.5px] font-semibold uppercase"
                style={{ background: activeStyle.bg, color: activeStyle.color }}
              >
                {activeHo.badge}
              </span>
            </div>

            <p className="mt-1.5 text-[13px] font-semibold leading-snug text-[#f6f8fb]">
              {activeHo.topic}
            </p>
            <p className="mt-1 text-[11px] leading-relaxed" style={{ color: '#c1d1e3' }}>
              {buildDetailedExplanation(activeHo, swarm)}
            </p>
          </div>
        ) : (
          <div
            className="rounded-lg p-3 text-[11.5px] leading-relaxed"
            style={{ background: 'rgba(18, 29, 46, 0.78)', border: '1px solid rgba(188, 214, 236, 0.14)', color: '#c1d1e3' }}
          >
            <span className="inline-flex items-center gap-1.5 font-medium text-[#7cc4df]">
              <Sparkles className="h-3 w-3" /> Starting 5-step safety check…
            </span>
            <p className="mt-1">Dispatching contract caps, DEX liquidity, package history, and exit simulation.</p>
          </div>
        )}

        {/* Key Numeric Metrics Strip */}
        <div
          className="grid grid-cols-3 gap-2 border-y py-2.5 text-[10.5px]"
          style={{ borderColor: 'rgba(188, 214, 236, 0.13)' }}
        >
          <div>
            <span className="block text-[9px] uppercase tracking-[0.08em]" style={{ color: '#849bb5' }}>Sell Test</span>
            <strong
              className="tabular-mono mt-0.5 block text-[12px]"
              style={{
                color:
                  swarm.exitRetentionPct === null
                    ? '#849bb5'
                    : swarm.exitRetentionPct >= 92
                      ? '#5ec29f'
                      : '#e5a44c',
              }}
              title={swarm.exitRetentionPct === null && !isRunning ? 'Sell-back quote unavailable for this target' : undefined}
            >
              {swarm.exitRetentionPct !== null ? `${swarm.exitRetentionPct}%` : isRunning ? '…' : 'Unavail.'}
            </strong>
          </div>
          <div>
            <span className="block text-[9px] uppercase tracking-[0.08em]" style={{ color: '#849bb5' }}>Pools</span>
            <strong className="tabular-mono mt-0.5 block text-[12px]" style={{ color: '#f1f5fa' }}>
              {swarm.pools.length > 0 ? `${swarm.pools.length} live` : isRunning ? '…' : '0'}
            </strong>
          </div>
          <div>
            <span className="block text-[9px] uppercase tracking-[0.08em]" style={{ color: '#849bb5' }}>Transfer</span>
            <strong className="tabular-mono mt-0.5 block text-[12px]" style={{ color: '#7cc4df' }}>
              {totalSteps > 0 ? `${activeIdx + 1} / ${totalSteps}` : '…'}
            </strong>
          </div>
        </div>

        {/* Interactive Clickable Handoff Timeline */}
        {totalSteps > 0 && (
          <div className="space-y-1">
            <div className="flex items-center justify-between text-[9.5px] uppercase tracking-[0.1em]" style={{ color: '#849bb5' }}>
              <span>Live Transfer Log</span>
              <span>Click any step</span>
            </div>
            <div className="space-y-1">
              {swarm.handoffs.map((ho, idx) => {
                const isActive = idx === activeIdx;
                const isDone = idx < activeIdx || swarm.status === 'done';
                const st = STATUS_STYLES[ho.status];
                return (
                  <button
                    key={ho.id}
                    ref={isActive ? activeRowRef : undefined}
                    type="button"
                    onClick={() => onSelectStep(idx)}
                    className="flex w-full items-center justify-between gap-2 rounded-md px-2 py-1.5 text-left transition-all duration-150"
                    style={{
                      background: isActive ? 'rgba(124, 196, 223, 0.14)' : 'rgba(255, 255, 255, 0.02)',
                      border: `1px solid ${isActive ? 'rgba(124, 196, 223, 0.36)' : 'rgba(188, 214, 236, 0.08)'}`,
                    }}
                  >
                    <span className="flex min-w-0 items-center gap-2">
                      {isActive ? (
                        <span className="h-2 w-2 shrink-0 rounded-full animate-pulse" style={{ background: st.color }} />
                      ) : isDone ? (
                        <CheckCircle2 className="h-3 w-3 shrink-0" style={{ color: st.color }} />
                      ) : (
                        <span className="h-2 w-2 shrink-0 rounded-full bg-slate-600" />
                      )}
                      <span className="min-w-0">
                        <span className="tabular-mono flex items-center gap-1 text-[9.5px] font-semibold uppercase" style={{ color: '#9bb2cb' }}>
                          {idx + 1}. {ho.from} → {ho.to}
                        </span>
                        <span className="block truncate text-[11px] font-medium" style={{ color: isActive ? '#f6f8fb' : '#cbd5e1' }}>
                          {ho.topic}
                        </span>
                      </span>
                    </span>
                    <span
                      className="shrink-0 rounded px-1.5 py-0.5 text-[9px] font-semibold uppercase"
                      style={{ background: st.bg, color: st.color }}
                    >
                      {ho.badge}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* Top 3 Live DEX Pools (synced to 3D pillars) */}
        {swarm.pools.length > 0 && (
          <div className="space-y-1 border-t pt-2.5" style={{ borderColor: 'rgba(188, 214, 236, 0.13)' }}>
            <div className="flex items-center justify-between text-[9.5px] uppercase tracking-[0.1em]" style={{ color: '#849bb5' }}>
              <span>Top Live Pools</span>
              <span>Depth</span>
            </div>
            <div className="space-y-1">
              {swarm.pools.slice(0, 3).map((pool, i) => (
                <a
                  key={`${pool.dexId}-${pool.pairLabel}-${i}`}
                  href={pool.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex items-center justify-between gap-2 rounded-md px-2 py-1 text-[10.5px] transition hover:bg-white/10"
                  style={{ background: 'rgba(255,255,255,0.025)', border: '1px solid rgba(188, 214, 236, 0.08)' }}
                >
                  <span className="truncate font-medium text-[#e2e8f0]">
                    {pool.dexId.replace(/-finance|-sui$/i, '').toUpperCase()} · {pool.pairLabel}
                  </span>
                  <span className="tabular-mono inline-flex shrink-0 items-center gap-1 font-semibold text-[#5ec29f]">
                    {formatUsdCompact(pool.liquidityUsd)}
                    <ExternalLink className="h-2.5 w-2.5 opacity-60" />
                  </span>
                </a>
              ))}
            </div>
          </div>
        )}

        {/* Action Buttons pinned cleanly in footer so Swap / Full Report never scroll off or collide */}
      </div>
      <div
        className="flex shrink-0 flex-wrap items-center gap-1.5 px-3.5 py-2.5"
        style={{
          background: 'rgba(7, 13, 24, 0.92)',
          borderTop: '1px solid rgba(188, 214, 236, 0.13)',
        }}
      >
        {(swarm.kind === 'coin_type' || swarm.kind === 'ticker') && (
          <button
            type="button"
            onClick={onSwap}
            className="btn-hearth inline-flex h-8 items-center gap-1.5 px-3 text-[11.5px]"
          >
            Swap
          </button>
        )}
        <button
          type="button"
          onClick={onFullReport}
          className="inline-flex h-8 items-center gap-1.5 rounded-[3px] border px-3 text-[11.5px] font-medium text-[#f1f5fa] transition hover:bg-white/10"
          style={{ borderColor: 'rgba(188, 214, 236, 0.28)', background: 'rgba(255,255,255,0.06)' }}
        >
          Full Report <ExternalLink className="h-3 w-3 opacity-80" />
        </button>
        <button
          type="button"
          onClick={handleCopySummary}
          title="Copy verification summary"
          className="inline-flex h-8 items-center gap-1 rounded-[3px] px-2 text-[11.5px] font-medium text-[#a4b8cf] transition hover:bg-white/10 hover:text-white"
        >
          {copied ? <Check className="h-3 w-3 text-[#5ec29f]" /> : <Copy className="h-3 w-3" />}
          <span>{copied ? 'Copied' : 'Copy'}</span>
        </button>
        {totalSteps > 0 && (
          <button
            type="button"
            onClick={onReplay}
            className="ml-auto inline-flex h-8 items-center gap-1 rounded-[3px] px-2 text-[11.5px] font-medium text-[#a4b8cf] transition hover:bg-white/10 hover:text-white"
          >
            <RotateCcw className="h-3 w-3" /> Replay
          </button>
        )}
      </div>
    </div>
  );
};
