import React from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Box,
  CheckCircle2,
  Copy,
  Database,
  ExternalLink,
  ShieldAlert,
  ShieldCheck,
  Terminal,
} from 'lucide-react';
import { formatUsdCompact } from '@lofi-citadel/sui-engine';
import type { BotCard, BotProvenance } from '../../lib/copilotEngine';

function fmtDepthSize(val: number): string {
  if (!Number.isFinite(val) || val <= 0) return '0';
  if (val >= 1000) return Math.round(val).toLocaleString();
  if (val >= 1) return val.toFixed(2).replace(/\.?0+$/, '');
  return val.toPrecision(3);
}

function fmtBookPrice(val: number): string {
  if (!Number.isFinite(val) || val <= 0) return '—';
  if (val >= 1000) return val.toLocaleString(undefined, { maximumFractionDigits: 2 });
  if (val >= 1) return val.toFixed(4);
  if (val >= 0.0001) return val.toFixed(6).replace(/0+$/, '');
  return val.toPrecision(3);
}

export interface BotCardActions {
  onOpenInspector: (target: string, network: 'mainnet' | 'testnet') => void;
  onOpenSwarm: (target: string, network: 'mainnet' | 'testnet') => void;
  onOpenRefund: (address: string) => void;
  onOpenSwap: (coinType: string) => void;
  onOpenOrderbook: (poolName: string) => void;
  onSimulateSwapPtb?: (card: Extract<BotCard, { kind: 'multi_dex_route' }>) => void;
  onSimulateDonatePtb?: (amount: number, symbol: 'SUI' | 'LOFI' | 'USDC') => void;
  onNavigate: (district: 'walrus' | 'wellspring' | 'deepbook' | 'shield' | 'squad' | 'sdk' | 'ops' | 'vault') => void;
  onRunCommand: (cmd: string) => void;
  onCopy: (label: string, text: string) => void;
  onPinProof: (title: string, payload: unknown) => void;
}

function fmtPrice(price: number | null): string {
  if (price === null || !Number.isFinite(price) || price <= 0) return '—';
  if (price >= 1) return `$${price.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 4 })}`;
  if (price >= 0.0001) return `$${price.toFixed(6).replace(/0+$/, '')}`;
  const str = price.toFixed(12).replace(/0+$/, '');
  const m = /^0\.(0+)(\d+)/.exec(str);
  if (m) {
    const subs = '₀₁₂₃₄₅₆₇₈₉';
    const sub = String(m[1]!.length).split('').map((d) => subs[Number(d)] ?? d).join('');
    return `$0.0${sub}${m[2]!.slice(0, 4)}`;
  }
  return `$${price.toPrecision(3)}`;
}

const ProvenanceTag: React.FC<{ value: BotProvenance }> = ({ value }) => {
  const color = value === 'LIVE' ? 'var(--ok)' : value === 'DEMO' ? 'var(--warn)' : 'var(--text-muted)';
  return (
    <span className="tabular-mono inline-flex items-center gap-1 text-[10px] font-medium uppercase tracking-[0.06em]" style={{ color }}>
      <span className="h-1.5 w-1.5 rounded-full" style={{ background: color }} />
      {value === 'DEMO' ? 'OFFLINE' : value}
    </span>
  );
};

export const BotCardView: React.FC<{ card: BotCard; actions: BotCardActions }> = ({ card, actions }) => {
  if (card.kind === 'security_blocked') {
    return (
      <div className="rounded-[4px] border p-3 text-[12px]" style={{ borderColor: 'var(--danger)', background: 'var(--bg)' }}>
        <div className="flex items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5 font-medium" style={{ color: 'var(--danger)' }}>
            <ShieldAlert className="h-3.5 w-3.5" /> Blocked by PromptGuard
          </span>
          <ProvenanceTag value="LOCAL" />
        </div>
        <p className="mt-1.5 leading-relaxed" style={{ color: 'var(--text-secondary)' }}>{card.reason}</p>
        <div className="tabular-mono mt-2 truncate text-[11px]" style={{ color: 'var(--text-muted)' }}>
          {card.rawPreview}
        </div>
      </div>
    );
  }

  if (card.kind === 'help') {
    return (
      <div className="space-y-1.5 text-[12px]">
        <div className="flex items-center justify-between pb-1" style={{ borderBottom: '1px solid var(--line)' }}>
          <span className="inline-flex items-center gap-1.5 font-medium" style={{ color: 'var(--text-primary)' }}>
            <Terminal className="h-3.5 w-3.5" style={{ color: 'var(--text-secondary)' }} /> Commands
          </span>
          <ProvenanceTag value="LOCAL" />
        </div>
        <div className="divide-y" style={{ borderColor: 'var(--line)' }}>
          {card.commands.map((c) => (
            <button
              key={c.cmd}
              type="button"
              onClick={() => actions.onRunCommand(c.example)}
              className="flex w-full items-start justify-between gap-2 py-1.5 text-left transition hover:bg-white/5"
            >
              <div className="min-w-0">
                <div className="tabular-mono text-[11px] font-medium" style={{ color: 'var(--accent)' }}>{c.usage}</div>
                <div className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>{c.description}</div>
              </div>
              <ArrowRight className="mt-0.5 h-3 w-3 shrink-0" style={{ color: 'var(--text-muted)' }} />
            </button>
          ))}
        </div>
      </div>
    );
  }

  if (card.kind === 'coin_verdict') {
    const tone = card.status === 'verified' ? 'var(--ok)' : card.status === 'risk' ? 'var(--danger)' : 'var(--warn)';
    const Icon = card.status === 'verified' ? ShieldCheck : card.status === 'risk' ? ShieldAlert : AlertTriangle;
    return (
      <div className="space-y-2.5 text-[12px]">
        <div className="flex items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-1.5">
            <Icon className="h-3.5 w-3.5 shrink-0" style={{ color: tone }} />
            <span className="truncate font-medium" style={{ color: 'var(--text-primary)' }}>{card.label}</span>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <span className="tabular-mono text-[10px] uppercase" style={{ color: 'var(--text-muted)' }}>{card.network}</span>
            <ProvenanceTag value={card.provenance} />
          </div>
        </div>

        <div className="grid grid-cols-3 gap-2 py-2" style={{ borderTop: '1px solid var(--line)', borderBottom: '1px solid var(--line)' }}>
          <div>
            <div className="text-[10px]" style={{ color: 'var(--text-muted)' }}>Price</div>
            <div className="tabular-mono text-[12px] font-medium" style={{ color: 'var(--text-primary)' }}>{fmtPrice(card.priceUsd)}</div>
          </div>
          <div>
            <div className="text-[10px]" style={{ color: 'var(--text-muted)' }}>Liquidity</div>
            <div className="tabular-mono text-[12px] font-medium" style={{ color: 'var(--text-primary)' }}>
              {card.liquidityUsd !== null ? formatUsdCompact(card.liquidityUsd) : '—'}
            </div>
          </div>
          <div>
            <div className="text-[10px]" style={{ color: 'var(--text-muted)' }}>24h Vol</div>
            <div className="tabular-mono text-[12px] font-medium" style={{ color: 'var(--text-primary)' }}>
              {card.volume24hUsd !== null ? formatUsdCompact(card.volume24hUsd) : '—'}
            </div>
          </div>
        </div>

        <ul className="space-y-1 text-[11px]" style={{ color: 'var(--text-secondary)' }}>
          <li>· {card.authLabel}</li>
          <li>· {card.supplyLine} · {card.freezeLine}</li>
          <li>· {card.exitLine}{card.poolCount > 0 ? ` · ${card.poolCount} pools` : ''}</li>
        </ul>

        <div className="flex flex-wrap gap-1.5 pt-0.5">
          <button
            type="button"
            onClick={() => actions.onOpenInspector(card.target, card.network)}
            className="btn-primary rounded-[4px] px-2.5 py-1 text-[11px] font-medium"
          >
            Open Inspector
          </button>
          <button
            type="button"
            onClick={() => actions.onOpenSwarm(card.target, card.network)}
            className="btn-secondary inline-flex items-center gap-1 rounded-[4px] px-2.5 py-1 text-[11px] font-medium"
          >
            <Box className="h-3 w-3" /> 3D Swarm
          </button>
          {card.target.includes('::') && (
            <button
              type="button"
              onClick={() => actions.onOpenSwap(card.target)}
              className="btn-secondary rounded-[4px] px-2.5 py-1 text-[11px] font-medium"
            >
              Swap
            </button>
          )}
          <button
            type="button"
            onClick={() => actions.onPinProof(`Audit ${card.symbol}`, { target: card.target, auth: card.authLabel, supply: card.supplyLine, exit: card.exitLine })}
            className="btn-secondary inline-flex items-center gap-1 rounded-[4px] px-2 py-1 text-[11px]"
            title="Pin summary to Walrus Archive"
          >
            <Database className="h-3 w-3" /> Pin
          </button>
        </div>
      </div>
    );
  }

  if (card.kind === 'wallet_audit') {
    return (
      <div className="space-y-2 text-[12px]">
        <div className="flex items-center justify-between gap-2">
          <span className="tabular-mono truncate font-medium" style={{ color: 'var(--text-primary)' }}>
            Wallet {card.address.slice(0, 8)}…{card.address.slice(-6)}
          </span>
          <ProvenanceTag value={card.provenance} />
        </div>
        {card.isExample && (
          <div className="text-[11px]" style={{ color: 'var(--warn)' }}>
            Public Lofi Treasury — enter any 0x address to scan yours.
          </div>
        )}
        <div className="grid grid-cols-3 gap-2 py-2" style={{ borderTop: '1px solid var(--line)', borderBottom: '1px solid var(--line)' }}>
          <div>
            <div className="text-[10px]" style={{ color: 'var(--text-muted)' }}>Claimable</div>
            <div className="tabular-mono font-medium" style={{ color: 'var(--ok)' }}>{card.reclaimableSui.toFixed(5)} SUI</div>
          </div>
          <div>
            <div className="text-[10px]" style={{ color: 'var(--text-muted)' }}>Empty / Dupes</div>
            <div className="tabular-mono font-medium" style={{ color: 'var(--text-primary)' }}>{card.emptyCoinCount} / {card.duplicateGroups}</div>
          </div>
          <div>
            <div className="text-[10px]" style={{ color: 'var(--text-muted)' }}>Admin Keys</div>
            <div className="tabular-mono font-medium" style={{ color: card.hotCapCount > 0 ? 'var(--warn)' : 'var(--text-primary)' }}>
              {card.hotCapCount}
            </div>
          </div>
        </div>
        <div className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
          {card.sampledObjects} objects checked · {card.protectedCount} protected items locked from cleanup.
        </div>
        <div className="flex flex-wrap gap-1.5">
          <button
            type="button"
            onClick={() => actions.onOpenRefund(card.address)}
            className="btn-primary rounded-[4px] px-2.5 py-1 text-[11px] font-medium"
          >
            Open Rent Refund
          </button>
          <button
            type="button"
            onClick={() => actions.onCopy('Address', card.address)}
            className="btn-secondary inline-flex items-center gap-1 rounded-[4px] px-2 py-1 text-[11px]"
          >
            <Copy className="h-3 w-3" /> Copy
          </button>
        </div>
      </div>
    );
  }

  if (card.kind === 'url_safety') {
    const isRisk = card.report.verdict === 'PHISHING_RISK';
    const isOk = card.report.verdict === 'OFFICIAL';
    const tone = isRisk ? 'var(--danger)' : isOk ? 'var(--ok)' : 'var(--warn)';
    const isEdge = card.report.intelSources?.ruleEngine === 'EDGE_SERVER_V2';
    return (
      <div className="space-y-1.5 text-[12px]">
        <div className="flex items-center justify-between gap-2">
          <span className="truncate font-medium" style={{ color: tone }}>
            {isOk ? 'Official Site' : isRisk ? 'Phishing Warning' : 'Review Required'} · {card.report.hostname}
          </span>
          <ProvenanceTag value={isEdge ? 'LIVE' : 'LOCAL'} />
        </div>
        <p className="text-[11px] leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
          {card.report.recommendation}
        </p>
        {card.report.intelSources?.rdapDomainAgeDays !== null && card.report.intelSources?.rdapDomainAgeDays !== undefined && (
          <div className="tabular-mono text-[10px]" style={{ color: 'var(--text-secondary)' }}>
            Domain age (IANA RDAP): {card.report.intelSources.rdapDomainAgeDays} day(s)
          </div>
        )}
        <div className="text-[10px]" style={{ color: 'var(--text-muted)' }}>
          {isEdge
            ? 'Checked via server-side edge intel (RDAP + blocklist) — attacker URL never fetched.'
            : 'Syntax-only fallback (edge worker offline) — untrusted URL never fetched.'}
        </div>
        {card.report.compromisedFrontendGuard && (
          <div className="rounded px-2 py-1 text-[10px]" style={{ background: 'var(--surface-inset)', color: 'var(--text-muted)' }}>
            {card.report.compromisedFrontendGuard}
          </div>
        )}
      </div>
    );
  }

  if (card.kind === 'tx_forensics') {
    return (
      <div className="space-y-2 text-[12px]">
        <div className="flex items-center justify-between gap-2">
          <span className="font-medium" style={{ color: 'var(--text-primary)' }}>
            Tx · {card.report.status} ({card.network})
          </span>
          <ProvenanceTag value={card.provenance} />
        </div>
        <div className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
          {card.report.plainEnglish[0] ?? `Status: ${card.report.status}`}
        </div>
        <div className="tabular-mono text-[11px]" style={{ color: 'var(--text-muted)' }}>
          Net gas: {card.report.netGasSui.toFixed(5)} SUI · {card.report.moveCalls.length} Move call(s)
        </div>
      </div>
    );
  }

  if (card.kind === 'multi_dex_route') {
    return (
      <div className="space-y-2 text-[12px]">
        <div className="flex items-center justify-between gap-2">
          <span className="font-medium" style={{ color: 'var(--text-primary)' }}>
            {card.amountIn} {card.fromSymbol} → {card.toSymbol}
          </span>
          <ProvenanceTag value={card.provenance} />
        </div>
        <div className="divide-y" style={{ borderTop: '1px solid var(--line)', borderBottom: '1px solid var(--line)', borderColor: 'var(--line)' }}>
          {card.quotes.slice(0, 5).map((q, idx) => (
            <div key={q.venue} className="flex items-center justify-between py-1 text-[11px]">
              <span style={{ color: idx === 0 && q.ok ? 'var(--text-primary)' : 'var(--text-secondary)' }}>
                {q.venue}{idx === 0 && q.ok ? ' (best)' : ''}
              </span>
              <span className="tabular-mono" style={{ color: q.ok ? (idx === 0 ? 'var(--ok)' : 'var(--text-primary)') : 'var(--text-muted)' }}>
                {q.ok && q.out > 0 ? `${q.out.toLocaleString(undefined, { maximumFractionDigits: 4 })} ${card.toSymbol}` : '—'}
              </span>
            </div>
          ))}
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="tabular-mono text-[10px]" style={{ color: 'var(--text-muted)' }}>
            Best: {card.bestVenue}
          </span>
          <div className="flex items-center gap-1.5">
            {actions.onSimulateSwapPtb && (
              <button
                type="button"
                onClick={() => actions.onSimulateSwapPtb?.(card)}
                className="btn-primary rounded-[4px] px-2.5 py-1 text-[11px] font-medium"
              >
                Simulate & Sign
              </button>
            )}
            <button
              type="button"
              onClick={() => actions.onOpenSwap(card.toCoinType)}
              className="btn-secondary rounded-[4px] px-2.5 py-1 text-[11px] font-medium"
            >
              Load in Markets
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (card.kind === 'orderbook_depth') {
    const maxCum = Math.max(1, ...card.ladder.flatMap((r) => [r.bidCum, r.askCum]));
    return (
      <div className="space-y-2 text-[12px]">
        <div className="flex items-center justify-between gap-2">
          <span className="font-medium" style={{ color: 'var(--text-primary)' }}>
            Depth · {card.displayPair}
          </span>
          <ProvenanceTag value={card.provenance} />
        </div>
        <div className="flex flex-wrap items-center justify-between gap-1 text-[10px]" style={{ color: 'var(--text-secondary)' }}>
          <span className="tabular-mono">Mid {fmtPrice(card.midPrice)} · {card.spreadBps.toFixed(1)} bps</span>
          <span className="tabular-mono">{card.levelCount} levels · ±{card.coveragePct.toFixed(2)}% fetched</span>
        </div>
        <div className="space-y-1 py-1.5" style={{ borderTop: '1px solid var(--line)', borderBottom: '1px solid var(--line)' }}>
          {card.ladder.slice(0, 6).map((r, i) => (
            <div key={i} className="grid grid-cols-[1fr_auto_1fr] items-center gap-1.5 text-[10px]">
              <div className="flex items-center justify-end gap-1">
                <span className="tabular-mono" style={{ color: 'var(--ok)' }}>
                  {r.bidBps !== null ? fmtDepthSize(r.bidCum) : '—'}
                </span>
                <div className="flex h-1.5 w-14 justify-end overflow-hidden rounded-[2px]" style={{ background: 'var(--bg)' }}>
                  <div className="h-full" style={{ width: `${(r.bidCum / maxCum) * 100}%`, background: 'var(--ok)' }} />
                </div>
              </div>
              <span className="tabular-mono w-10 text-center text-[9px]" style={{ color: 'var(--text-muted)' }}>
                {r.bidBps !== null || r.askBps !== null ? `${Math.max(r.bidBps ?? 0, r.askBps ?? 0)}bp` : '—'}
              </span>
              <div className="flex items-center gap-1">
                <div className="flex h-1.5 w-14 overflow-hidden rounded-[2px]" style={{ background: 'var(--bg)' }}>
                  <div className="h-full" style={{ width: `${(r.askCum / maxCum) * 100}%`, background: 'var(--danger)' }} />
                </div>
                <span className="tabular-mono" style={{ color: 'var(--danger)' }}>
                  {r.askBps !== null ? fmtDepthSize(r.askCum) : '—'}
                </span>
              </div>
            </div>
          ))}
        </div>
        <div className="flex items-center justify-between text-[10px]" style={{ color: 'var(--text-muted)' }}>
          <span className="tabular-mono">
            Top {formatUsdCompact(card.topNotionalQuote)} · Book {formatUsdCompact(card.totalNotionalQuote)} · {card.whaleWalls} wall(s)
          </span>
          <button
            type="button"
            onClick={() => actions.onOpenOrderbook(card.poolName)}
            className="btn-secondary rounded-[4px] px-2 py-0.5 text-[10px]"
          >
            Open Book
          </button>
        </div>
      </div>
    );
  }

  if (card.kind === 'gas_price') {
    return (
      <div className="space-y-1.5 text-[12px]">
        <div className="flex items-center justify-between gap-2">
          <span className="font-medium" style={{ color: 'var(--text-primary)' }}>
            Sui Gas · {card.network}
          </span>
          <ProvenanceTag value={card.provenance} />
        </div>
        <div className="grid grid-cols-3 gap-2 py-1.5 text-[11px]" style={{ borderTop: '1px solid var(--line)', borderBottom: '1px solid var(--line)' }}>
          <div>
            <div className="text-[10px]" style={{ color: 'var(--text-muted)' }}>Ref Price</div>
            <div className="tabular-mono font-medium" style={{ color: 'var(--text-primary)' }}>{card.refGasMist} MIST</div>
          </div>
          <div>
            <div className="text-[10px]" style={{ color: 'var(--text-muted)' }}>Transfer est.</div>
            <div className="tabular-mono font-medium" style={{ color: 'var(--text-primary)' }}>~{card.estTransferSui.toFixed(5)}</div>
          </div>
          <div>
            <div className="text-[10px]" style={{ color: 'var(--text-muted)' }}>Swap est.</div>
            <div className="tabular-mono font-medium" style={{ color: 'var(--text-primary)' }}>~{card.estSwapSui.toFixed(5)}</div>
          </div>
        </div>
        {card.epochId && (
          <div className="tabular-mono text-[10px]" style={{ color: 'var(--text-muted)' }}>Epoch #{card.epochId} · compute only (excl. storage)</div>
        )}
      </div>
    );
  }

  if (card.kind === 'hotcaps_audit') {
    return (
      <div className="space-y-2 text-[12px]">
        <div className="flex items-center justify-between gap-2">
          <span className="tabular-mono truncate font-medium" style={{ color: 'var(--text-primary)' }}>
            Admin Keys · {card.address.slice(0, 8)}…{card.address.slice(-6)}
          </span>
          <ProvenanceTag value={card.provenance} />
        </div>
        {card.isExample && (
          <div className="text-[11px]" style={{ color: 'var(--warn)' }}>
            Enter any 0x address to check your own wallet.
          </div>
        )}
        <div className="py-1.5 text-[11px]" style={{ borderTop: '1px solid var(--line)', borderBottom: '1px solid var(--line)' }}>
          {card.hotCaps.length === 0 ? (
            <span style={{ color: 'var(--ok)' }}>No exposed UpgradeCap, AdminCap, or TreasuryCap in {card.sampledObjects} sampled objects.</span>
          ) : (
            <div className="space-y-1">
              {card.hotCaps.slice(0, 6).map((c) => (
                <div key={c.objectId} className="tabular-mono flex items-center justify-between gap-2">
                  <span style={{ color: c.severity === 'high' ? 'var(--danger)' : 'var(--warn)' }}>{c.kind}</span>
                  <span style={{ color: 'var(--text-muted)' }}>{c.objectId.slice(0, 10)}…{c.objectId.slice(-6)}</span>
                </div>
              ))}
            </div>
          )}
        </div>
        <button
          type="button"
          onClick={() => actions.onOpenRefund(card.address)}
          className="btn-secondary rounded-[4px] px-2.5 py-1 text-[11px]"
        >
          Inspect Wallet Objects
        </button>
      </div>
    );
  }

  if (card.kind === 'walrus_proof') {
    return (
      <div className="space-y-2 text-[12px]">
        <div className="flex items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5 font-medium" style={{ color: 'var(--text-primary)' }}>
            <Database className="h-3.5 w-3.5" style={{ color: 'var(--ok)' }} />
            {card.action === 'prove' ? 'Receipt Anchored (Walrus Testnet)' : 'Blob Verified (Walrus Testnet)'}
          </span>
          <ProvenanceTag value={card.provenance} />
        </div>
        <div className="space-y-1 py-1.5 text-[11px]" style={{ borderTop: '1px solid var(--line)', borderBottom: '1px solid var(--line)' }}>
          <div className="flex justify-between gap-2">
            <span style={{ color: 'var(--text-muted)' }}>Blob ID</span>
            <span className="tabular-mono truncate" style={{ color: 'var(--text-primary)' }}>{card.blobId}</span>
          </div>
          <div className="flex justify-between gap-2">
            <span style={{ color: 'var(--text-muted)' }}>SHA-256</span>
            <span className="tabular-mono truncate" style={{ color: 'var(--text-secondary)' }}>{card.sha256.slice(0, 18)}…</span>
          </div>
          <div className="flex justify-between gap-2">
            <span style={{ color: 'var(--text-muted)' }}>Size</span>
            <span className="tabular-mono" style={{ color: 'var(--text-secondary)' }}>
              {card.sizeBytes} bytes{card.endEpoch ? ` · epoch ${card.endEpoch}` : ''}
            </span>
          </div>
        </div>
        {card.preview && (
          <div className="tabular-mono truncate text-[10px]" style={{ color: 'var(--text-muted)' }}>
            {card.preview}
          </div>
        )}
        <div className="flex flex-wrap gap-1.5">
          <button
            type="button"
            onClick={() => actions.onCopy('Blob ID', card.blobId)}
            className="btn-secondary inline-flex items-center gap-1 rounded-[4px] px-2 py-1 text-[11px]"
          >
            <Copy className="h-3 w-3" /> Copy ID
          </button>
          <button
            type="button"
            onClick={() => actions.onRunCommand(`/walrus ${card.blobId}`)}
            className="btn-secondary rounded-[4px] px-2 py-1 text-[11px]"
          >
            Re-verify
          </button>
          {card.operatorUrl && (
            <a
              href={card.operatorUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="btn-secondary inline-flex items-center gap-1 rounded-[4px] px-2 py-1 text-[11px]"
            >
              Raw <ExternalLink className="h-3 w-3" />
            </a>
          )}
        </div>
      </div>
    );
  }

  if (card.kind === 'orderbook_snapshot') {
    return (
      <div className="space-y-2 text-[12px]">
        <div className="flex items-center justify-between gap-2">
          <span className="font-medium" style={{ color: 'var(--text-primary)' }}>
            DeepBook {card.displayPair}
          </span>
          <ProvenanceTag value={card.provenance} />
        </div>
        <div className="flex items-center justify-between text-[11px]" style={{ color: 'var(--text-secondary)' }}>
          <span className="tabular-mono">Mid {fmtPrice(card.midPrice)}</span>
          <span className="tabular-mono">Spread {card.spreadBps.toFixed(1)} bps</span>
        </div>
        <div className="grid grid-cols-2 gap-2 py-1.5 text-[11px]" style={{ borderTop: '1px solid var(--line)', borderBottom: '1px solid var(--line)' }}>
          <div className="space-y-0.5">
            <div className="text-[10px]" style={{ color: 'var(--text-muted)' }}>Bids</div>
            {card.bids.map((b, i) => (
              <div key={i} className="tabular-mono flex justify-between">
                <span style={{ color: 'var(--ok)' }}>{fmtBookPrice(b.price)}</span>
                <span style={{ color: 'var(--text-muted)' }}>{fmtDepthSize(b.size)}</span>
              </div>
            ))}
          </div>
          <div className="space-y-0.5">
            <div className="text-[10px]" style={{ color: 'var(--text-muted)' }}>Asks</div>
            {card.asks.map((a, i) => (
              <div key={i} className="tabular-mono flex justify-between">
                <span style={{ color: 'var(--danger)' }}>{fmtBookPrice(a.price)}</span>
                <span style={{ color: 'var(--text-muted)' }}>{fmtDepthSize(a.size)}</span>
              </div>
            ))}
          </div>
        </div>
        <button
          type="button"
          onClick={() => actions.onOpenOrderbook(card.poolName)}
          className="btn-primary rounded-[4px] px-2.5 py-1 text-[11px] font-medium"
        >
          Open Full Orderbook
        </button>
      </div>
    );
  }

  if (card.kind === 'token_compare') {
    const rows = [
      { label: 'Price', l: fmtPrice(card.left.priceUsd), r: fmtPrice(card.right.priceUsd) },
      { label: 'Liquidity', l: card.left.liquidityUsd !== null ? formatUsdCompact(card.left.liquidityUsd) : '—', r: card.right.liquidityUsd !== null ? formatUsdCompact(card.right.liquidityUsd) : '—' },
      { label: '24h Vol', l: card.left.volume24hUsd !== null ? formatUsdCompact(card.left.volume24hUsd) : '—', r: card.right.volume24hUsd !== null ? formatUsdCompact(card.right.volume24hUsd) : '—' },
      { label: 'FDV', l: card.left.fdvUsd !== null ? formatUsdCompact(card.left.fdvUsd) : '—', r: card.right.fdvUsd !== null ? formatUsdCompact(card.right.fdvUsd) : '—' },
      { label: 'Pools', l: String(card.left.poolCount), r: String(card.right.poolCount) },
    ];
    return (
      <div className="space-y-2 text-[12px]">
        <div className="flex items-center justify-between gap-2">
          <span className="font-medium" style={{ color: 'var(--text-primary)' }}>
            {card.left.symbol} vs {card.right.symbol}
          </span>
          <ProvenanceTag value={card.provenance} />
        </div>
        <table className="w-full text-[11px]">
          <thead>
            <tr style={{ borderBottom: '1px solid var(--line)', color: 'var(--text-muted)' }}>
              <th className="py-1 text-left font-normal">Metric</th>
              <th className="py-1 text-right font-medium">{card.left.symbol}</th>
              <th className="py-1 text-right font-medium">{card.right.symbol}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.label} style={{ borderBottom: '1px solid var(--line)' }}>
                <td className="py-1" style={{ color: 'var(--text-muted)' }}>{row.label}</td>
                <td className="tabular-mono py-1 text-right" style={{ color: 'var(--text-primary)' }}>{row.l}</td>
                <td className="tabular-mono py-1 text-right" style={{ color: 'var(--text-primary)' }}>{row.r}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    );
  }

  if (card.kind === 'market_price') {
    return (
      <div className="space-y-1.5 text-[12px]">
        <div className="flex items-center justify-between gap-2">
          <span className="font-medium" style={{ color: 'var(--text-primary)' }}>{card.symbol} Price</span>
          <ProvenanceTag value={card.provenance} />
        </div>
        <div className="tabular-mono text-[18px] font-medium" style={{ color: 'var(--text-primary)' }}>
          {fmtPrice(card.priceUsd)}
        </div>
        <div className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
          {card.dexId ? `Source: ${card.dexId}` : 'Sui live feed'}
          {card.liquidityUsd ? ` · ${formatUsdCompact(card.liquidityUsd)} liq` : ''}
          {card.volume24hUsd ? ` · ${formatUsdCompact(card.volume24hUsd)} 24h vol` : ''}
        </div>
      </div>
    );
  }

  if (card.kind === 'foundation_status') {
    return (
      <div className="space-y-2 text-[12px]">
        <div className="flex items-center justify-between gap-2">
          <span className="font-medium" style={{ color: 'var(--text-primary)' }}>Lofi Foundation ({card.network})</span>
          <ProvenanceTag value={card.provenance} />
        </div>
        <div className="tabular-mono text-[16px] font-medium" style={{ color: 'var(--text-primary)' }}>
          {card.suiBalance.toLocaleString(undefined, { maximumFractionDigits: 2 })} SUI
        </div>
        <div className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
          {card.ownedObjects} recent tx(s) sampled · {card.note}
        </div>
        <div className="flex flex-wrap gap-1.5">
          <button
            type="button"
            onClick={() => actions.onOpenRefund(card.address)}
            className="btn-secondary rounded-[4px] px-2.5 py-1 text-[11px]"
          >
            Scan Rebates
          </button>
          <a
            href={`https://suiscan.xyz/${card.network}/account/${card.address}`}
            target="_blank"
            rel="noopener noreferrer"
            className="btn-secondary inline-flex items-center gap-1 rounded-[4px] px-2.5 py-1 text-[11px]"
          >
            Suiscan <ExternalLink className="h-3 w-3" />
          </a>
        </div>
      </div>
    );
  }

  if (card.kind === 'mission_dispatch') {
    return (
      <div className="space-y-1.5 text-[12px]">
        <div className="flex items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5 font-medium" style={{ color: 'var(--text-primary)' }}>
            <CheckCircle2 className="h-3.5 w-3.5" style={{ color: 'var(--ok)' }} /> {card.title}
          </span>
          <ProvenanceTag value={card.provenance} />
        </div>
        <p className="text-[11px] leading-relaxed" style={{ color: 'var(--text-secondary)' }}>{card.summary}</p>
        <button
          type="button"
          onClick={() => actions.onNavigate('squad')}
          className="btn-primary rounded-[4px] px-2.5 py-1 text-[11px] font-medium"
        >
          Open AI Debate Room
        </button>
      </div>
    );
  }

  if (card.kind === 'holders_report') {
    return (
      <div className="space-y-2 text-[12px]">
        <div className="flex items-center justify-between gap-2">
          <span className="font-medium" style={{ color: 'var(--text-primary)' }}>
            Holders · {card.symbol}
          </span>
          <ProvenanceTag value={card.provenance} />
        </div>
        <div className="tabular-mono text-[11px]" style={{ color: 'var(--text-secondary)' }}>
          {card.report.supplyBasis === 'total_supply' ? 'Real % of total supply' : 'Sample only (total supply unverified)'} · Sampled {card.report.sampledNonZeroHolders} accounts · Gini {card.report.sampledGini} · LP {formatUsdCompact(card.report.liquiditySummary.totalLiquidityUsd)}
        </div>
        <div className="divide-y" style={{ borderTop: '1px solid var(--line)', borderBottom: '1px solid var(--line)', borderColor: 'var(--line)' }}>
          {card.report.holders.slice(0, 5).map((h) => {
            const isTotal = card.report.supplyBasis === 'total_supply';
            const pct = isTotal
              ? (h.shareOfTotalSupplyPctOrNull !== undefined ? (h.shareOfTotalSupplyPctOrNull ?? 0) : h.shareOfTotalSupplyPct)
              : h.shareOfSamplePct;
            const tag = h.entityLabel ?? h.providerLabel ?? (h.isDeployer ? 'deployer' : h.primaryCategory === 'UNKNOWN_UNVERIFIED' ? 'unverified' : '');
            return (
              <div key={h.address} className="flex items-center justify-between gap-2 py-1 text-[11px]">
                <span className="tabular-mono truncate" style={{ color: h.isDeployer ? 'var(--warn)' : h.isPool ? 'var(--accent)' : 'var(--text-secondary)' }}>
                  {h.suins ?? `${h.address.slice(0, 8)}…${h.address.slice(-6)}`}
                  {tag ? ` (${tag})` : ''}
                </span>
                <span className="tabular-mono shrink-0" style={{ color: 'var(--text-primary)' }}>
                  {pct.toFixed(1)}% {isTotal ? 'total' : 'sample'}
                </span>
              </div>
            );
          })}
        </div>
      </div>
    );
  }

  if (card.kind === 'bytecode_report') {
    return (
      <div className="space-y-1.5 text-[12px]">
        <div className="flex items-center justify-between gap-2">
          <span className="tabular-mono font-medium" style={{ color: 'var(--text-primary)' }}>
            Move ABI · {card.report.packageId.slice(0, 10)}… (v{card.report.version})
          </span>
          <ProvenanceTag value={card.provenance} />
        </div>
        <div className="tabular-mono text-[11px]" style={{ color: 'var(--text-secondary)' }}>
          {card.report.modules.length} module(s) · {(card.report.totalBytes / 1024).toFixed(1)} KB
        </div>
        <div className="text-[11px]" style={{ color: card.report.friendEntryTraps.length + card.report.freezeCapabilityEntryFns.length > 0 ? 'var(--warn)' : 'var(--ok)' }}>
          Mint entry fns: {card.report.mintCapabilityEntryFns.length} · Freeze entry fns: {card.report.freezeCapabilityEntryFns.length} · Friend traps: {card.report.friendEntryTraps.length}
        </div>
      </div>
    );
  }

  if (card.kind === 'upgradecap_report') {
    return (
      <div className="space-y-1.5 text-[12px]">
        <div className="flex items-center justify-between gap-2">
          <span className="font-medium" style={{ color: 'var(--text-primary)' }}>
            UpgradeCap · v{card.report.latestVersion} ({card.report.versionCount} version(s))
          </span>
          <ProvenanceTag value={card.provenance} />
        </div>
        <div className="text-[11px]" style={{ color: card.report.status === 'IMMUTABLE_BURNED' ? 'var(--ok)' : 'var(--warn)' }}>
          {card.report.policyLabel}
        </div>
        <div className="tabular-mono text-[10px]" style={{ color: 'var(--text-muted)' }}>
          Owner: {card.report.upgradeCapOwnerSuins ?? card.report.upgradeCapOwnerAddress?.slice(0, 14) ?? card.report.upgradeCapOwnerKind}
        </div>
      </div>
    );
  }

  if (card.kind === 'suins_result') {
    return (
      <div className="space-y-1.5 text-[12px]">
        <div className="flex items-center justify-between gap-2">
          <span className="font-medium" style={{ color: 'var(--text-primary)' }}>SuiNS ({card.network})</span>
          <ProvenanceTag value={card.provenance} />
        </div>
        <div className="tabular-mono text-[11px]" style={{ color: 'var(--text-primary)' }}>
          {card.domain ?? 'No primary .sui name'}
        </div>
        <div className="tabular-mono text-[11px] truncate" style={{ color: 'var(--text-secondary)' }}>
          {card.address ?? 'Unresolved address'}
        </div>
        {card.address && (
          <div className="flex gap-1.5">
            <button type="button" onClick={() => actions.onOpenInspector(card.address!, card.network)} className="btn-secondary rounded-[4px] px-2 py-0.5 text-[10px]">
              Inspect Address
            </button>
            <button type="button" onClick={() => actions.onCopy('Address', card.address!)} className="btn-secondary rounded-[4px] px-2 py-0.5 text-[10px]">
              Copy
            </button>
          </div>
        )}
      </div>
    );
  }

  if (card.kind === 'water_donate_ready') {
    return (
      <div className="space-y-2 text-[12px]">
        <div className="flex items-center justify-between gap-2">
          <span className="font-medium" style={{ color: 'var(--text-primary)' }}>
            Clean-Water Donation ({card.amount} {card.symbol})
          </span>
          <ProvenanceTag value="LOCAL" />
        </div>
        <div className="tabular-mono text-[11px]" style={{ color: 'var(--text-secondary)' }}>
          Recipient: {card.treasury.slice(0, 12)}…{card.treasury.slice(-8)}
        </div>
        {actions.onSimulateDonatePtb && (
          <button
            type="button"
            onClick={() => actions.onSimulateDonatePtb?.(card.amount, card.symbol)}
            className="btn-primary rounded-[4px] px-2.5 py-1 text-[11px] font-medium"
          >
            Simulate & Sign Donation
          </button>
        )}
      </div>
    );
  }

  if (card.kind === 'navigate_notice') {
    return (
      <div className="flex items-center justify-between gap-2 text-[12px]">
        <span style={{ color: 'var(--text-secondary)' }}>{card.message}</span>
        <ProvenanceTag value="LOCAL" />
      </div>
    );
  }

  return (
    <div className="space-y-2 text-[12px]">
      <p className="leading-relaxed" style={{ color: 'var(--text-secondary)' }}>{card.text}</p>
      {card.suggestions && card.suggestions.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {card.suggestions.map((s) => (
            <button
              key={s}
              type="button"
              onClick={() => actions.onRunCommand(s)}
              className="btn-secondary tabular-mono rounded-[4px] px-2 py-0.5 text-[10px]"
            >
              {s}
            </button>
          ))}
        </div>
      )}
    </div>
  );
};
