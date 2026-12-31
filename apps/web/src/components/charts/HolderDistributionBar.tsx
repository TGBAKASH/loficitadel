import React from 'react';
import { ExternalLink, ChevronDown, ChevronUp } from 'lucide-react';
import {
  ALL_SUPPLY_CATEGORIES,
  SUPPLY_CATEGORY_LABELS,
  bigIntSharePct,
  padSuiHex64,
  type LiveHolderAndLpReport,
  type SampledCoinHolder,
  type SupplyCategory,
} from '@lofi-citadel/sui-engine';

const CATEGORY_COLORS: Readonly<Record<SupplyCategory, string>> = {
  DEPLOYER_CREATOR: 'var(--danger)',
  TEAM_INSIDER: '#e11d48',
  DEX_LIQUIDITY_POOL: 'var(--accent)',
  PROTOCOL_TREASURY: '#0d9488',
  LOCKED_VESTING_CONTRACT: '#0f766e',
  CEX_CUSTODY: '#6366f1',
  BRIDGE_ESCROW: '#7c3aed',
  STAKING_REWARD_CONTRACT: '#2563eb',
  BURN_DEAD_ADDRESS: '#64748b',
  PROTOCOL_SYSTEM_CONTRACT: '#38bdf8',
  INDIVIDUAL_PUBLIC_HOLDER: 'var(--ok)',
  UNKNOWN_UNVERIFIED: '#94a3b8',
};

const VERIFICATION_BADGE_LABELS: Readonly<Record<string, { label: string; color: string; bg: string }>> = {
  ONCHAIN_VERIFIED: { label: 'On-Chain Verified', color: 'var(--ok)', bg: 'var(--ok-bg)' },
  REGISTRY_VERIFIED: { label: 'Registry Verified', color: 'var(--accent)', bg: 'var(--accent-soft)' },
  PROVIDER_LABELLED: { label: 'Provider-Labelled', color: '#6366f1', bg: 'rgba(99, 102, 241, 0.12)' },
  HEURISTIC_INFERRED: { label: 'Inferred / Heuristic', color: 'var(--warn)', bg: 'var(--warn-bg)' },
  UNVERIFIED: { label: 'Unverified', color: 'var(--text-muted)', bg: 'var(--surface-inset)' },
};

function fmtPct(pct: number | null | undefined, rawBalance?: string | null): string {
  if (pct === null || pct === undefined || !Number.isFinite(pct)) return 'Unverified';
  if (pct > 0 && pct < 0.01) return '<0.01%';
  if (pct === 0 && rawBalance && /^\d+$/.test(rawBalance) && BigInt(rawBalance) > 0n) return '<0.01%';
  return `${pct.toFixed(2)}%`;
}

/**
 * Reconciled Supply Attribution Bar & Clickable Category Explorer (`HolderDistributionBar.tsx`).
 *
 * Displays all populated primary supply categories (mutually exclusive — zero double-counting!),
 * explicit denominator (`% of total supply` vs `% of observed sample only`), classified vs
 * unclassified vs unobserved remainder, and expands individual addresses when a category is clicked.
 */
export const HolderDistributionBar: React.FC<{
  report: LiveHolderAndLpReport;
  network?: 'mainnet' | 'testnet';
  onSelectAddress?: (address: string) => void;
}> = ({ report, network = 'mainnet', onSelectAddress }) => {
  const [selectedCategory, setSelectedCategory] = React.useState<SupplyCategory | null>(null);
  const hasExactSupply = report.supplyBasis === 'total_supply';
  const breakdown = report.supplyBreakdown;

  // Build populated category rows unconditionally before any early return (Rules of Hooks).
  const categoryRows = React.useMemo(() => {
    if (!report.live || report.holders.length === 0) return [];
    if (breakdown) {
      return breakdown.categories.filter((c) => c.addressCount > 0);
    }
    const grouped = new Map<SupplyCategory, SampledCoinHolder[]>();
    for (const h of report.holders) {
      const cat: SupplyCategory = h.primaryCategory ?? (h.isPool ? 'DEX_LIQUIDITY_POOL' : h.isDeployer ? 'DEPLOYER_CREATOR' : 'UNKNOWN_UNVERIFIED');
      const list = grouped.get(cat) ?? [];
      list.push(h);
      grouped.set(cat, list);
    }
    return Array.from(grouped.entries()).map(([cat, list]) => ({
      category: cat,
      label: SUPPLY_CATEGORY_LABELS[cat],
      addressCount: list.length,
      addresses: list.map((x) => x.address),
      balanceRaw: list.reduce((a, x) => a + BigInt(x.balanceRaw || '0'), 0n).toString(),
      balanceFormatted: list.reduce((a, x) => a + x.balanceFormatted, 0),
      shareOfTotalSupplyPct: hasExactSupply
        ? Number(
            list
              .reduce(
                (a, x) =>
                  a +
                  (x.shareOfTotalSupplyPctOrNull !== undefined
                    ? (x.shareOfTotalSupplyPctOrNull ?? 0)
                    : x.shareOfTotalSupplyPct),
                0,
              )
              .toFixed(4),
          )
        : null,
      shareOfObservedSamplePct: Number(list.reduce((a, x) => a + x.shareOfSamplePct, 0).toFixed(2)),
    }));
  }, [report.live, breakdown, report.holders, hasExactSupply]);

  const holderByNorm = React.useMemo(() => {
    const m = new Map<string, SampledCoinHolder>();
    for (const h of report.holders) {
      m.set(padSuiHex64(h.address), h);
    }
    return m;
  }, [report.holders]);

  if (!report.live || report.holders.length === 0) {
    return (
      <div className="rounded-[4px] p-3 text-[11px]" style={{ border: '1px solid var(--line)', color: 'var(--text-muted)' }}>
        No non-zero Coin objects returned in sample window.
      </div>
    );
  }

  const hasValidTotalBigInt = Boolean(
    hasExactSupply &&
    breakdown?.totalSupplyRaw &&
    /^\d+$/.test(breakdown.totalSupplyRaw) &&
    BigInt(breakdown.totalSupplyRaw) > 0n,
  );
  const totalBarPct = categoryRows.reduce(
    (a, r) => a + (hasExactSupply ? (r.shareOfTotalSupplyPct ?? 0) : r.shareOfObservedSamplePct),
    0,
  );
  const unobservedPct = hasValidTotalBigInt && breakdown?.unobservedRemainderRaw && /^\d+$/.test(breakdown.unobservedRemainderRaw)
    ? bigIntSharePct(BigInt(breakdown.unobservedRemainderRaw), BigInt(breakdown.totalSupplyRaw!), 4)
    : hasExactSupply
      ? Math.max(0, 100 - totalBarPct)
      : 0;
  const unknownObservedPct = hasValidTotalBigInt && breakdown?.unclassifiedObservedRaw && /^\d+$/.test(breakdown.unclassifiedObservedRaw)
    ? bigIntSharePct(BigInt(breakdown.unclassifiedObservedRaw), BigInt(breakdown.totalSupplyRaw!), 4)
    : null;
  const showUnobserved = hasExactSupply && (report.isPartialSample || unobservedPct > 0);
  const displayUnobserved = showUnobserved && unobservedPct === 0 ? 0.001 : unobservedPct;
  const populatedSet = new Set(categoryRows.map((r) => r.category));
  const emptyCategories = ALL_SUPPLY_CATEGORIES.filter((cat) => !populatedSet.has(cat));

  const selectedRow = selectedCategory ? categoryRows.find((r) => r.category === selectedCategory) ?? null : null;
  const selectedHolders = selectedRow
    ? selectedRow.addresses
        .map((a) => holderByNorm.get(padSuiHex64(a)))
        .filter((x): x is SampledCoinHolder => Boolean(x))
    : [];

  return (
    <div className="space-y-2.5">
      {/* Reconciled Summary Strip */}
      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
        <span style={{ color: 'var(--text-secondary)' }}>
          {hasExactSupply
            ? `Real % of Total Supply (${report.sampledNonZeroHolders} accounts${report.indexedHolderCount ? ` of ${report.indexedHolderCount.toLocaleString()}` : ''} · Gini ${report.sampledGini})`
            : `Sample Only — Total Supply Unverified (${report.sampledNonZeroHolders} accounts · Gini ${report.sampledGini})`}
        </span>
        <div className="tabular-mono flex flex-wrap items-center gap-2 text-[10px]" style={{ color: 'var(--text-muted)' }}>
          {hasExactSupply && <span>Total: {report.totalSupplyFormatted.toLocaleString(undefined, { maximumFractionDigits: 0 })}</span>}
          {breakdown && (
            <span
              className="rounded px-1.5 py-0.5 font-medium"
              style={{
                background:
                  breakdown.attributionConfidence === 'HIGH'
                    ? 'var(--ok-bg)'
                    : breakdown.attributionConfidence === 'INSUFFICIENT'
                      ? 'var(--warn-bg)'
                      : 'var(--surface-inset)',
                color:
                  breakdown.attributionConfidence === 'HIGH'
                    ? 'var(--ok)'
                    : breakdown.attributionConfidence === 'INSUFFICIENT'
                      ? 'var(--warn)'
                      : 'var(--text-secondary)',
              }}
              title={breakdown.attributionConfidenceReason}
            >
              Attribution: {breakdown.attributionConfidence}
            </span>
          )}
          <span>HHI {report.sampledHhi}</span>
        </div>
      </div>

      {/* Explicit Supply Reconciliation Metrics */}
      {breakdown && (
        <div className="grid grid-cols-2 gap-1.5 text-[10px] sm:grid-cols-4">
          <div className="rounded px-2 py-1.5" style={{ background: 'var(--surface-inset)', border: '1px solid var(--line)' }}>
            <div style={{ color: 'var(--text-muted)' }}>Mapped Coverage</div>
            <div className="tabular-mono font-semibold" style={{ color: 'var(--text-primary)' }}>
              {hasExactSupply ? fmtPct(breakdown.coverageOfTotalSupplyPct) : 'Sample only'}
            </div>
          </div>
          <div className="rounded px-2 py-1.5" style={{ background: 'var(--surface-inset)', border: '1px solid var(--line)' }}>
            <div style={{ color: 'var(--text-muted)' }}>Classified Supply</div>
            <div className="tabular-mono font-semibold" style={{ color: 'var(--ok)' }}>
              {hasExactSupply ? fmtPct(breakdown.classifiedPctOfTotalSupply) : `${breakdown.classifiedPctOfObservedSample.toFixed(1)}% of sample`}
            </div>
          </div>
          <div className="rounded px-2 py-1.5" style={{ background: 'var(--surface-inset)', border: '1px solid var(--line)' }}>
            <div style={{ color: 'var(--text-muted)' }}>Unknown (Observed)</div>
            <div className="tabular-mono font-semibold" style={{ color: 'var(--warn)' }}>
              {unknownObservedPct !== null
                ? fmtPct(unknownObservedPct)
                : `${Math.max(0, 100 - breakdown.classifiedPctOfObservedSample).toFixed(1)}% of sample`}
            </div>
          </div>
          <div className="rounded px-2 py-1.5" style={{ background: 'var(--surface-inset)', border: '1px solid var(--line)' }}>
            <div style={{ color: 'var(--text-muted)' }}>Unobserved Remainder</div>
            <div className="tabular-mono font-semibold" style={{ color: 'var(--text-secondary)' }}>
              {hasExactSupply ? fmtPct(unobservedPct) : 'Supply unknown'}
            </div>
          </div>
        </div>
      )}

      {/* Segmented Reconciled Bar */}
      <div
        className="flex h-3 w-full overflow-hidden rounded-[4px]"
        style={{ background: 'var(--line)' }}
        role="img"
        aria-label={hasExactSupply ? 'Reconciled total supply category breakdown' : 'Sample-only category breakdown'}
      >
        {categoryRows.map((row) => {
          const w = hasExactSupply ? (row.shareOfTotalSupplyPct ?? 0) : row.shareOfObservedSamplePct;
          if (w <= 0) return null;
          return (
            <button
              key={row.category}
              type="button"
              onClick={() => setSelectedCategory((prev) => (prev === row.category ? null : row.category))}
              style={{ width: `${Math.min(100, w)}%`, background: CATEGORY_COLORS[row.category] }}
              className="h-full transition-opacity hover:opacity-80"
              title={`${row.label}: ${fmtPct(w)} ${hasExactSupply ? 'of total supply' : 'of observed sample'} (${row.addressCount} addr) — click for details`}
            />
          );
        })}
        {showUnobserved && (
          <div
            style={{
              width: `${Math.min(100, displayUnobserved)}%`,
              background: 'repeating-linear-gradient(45deg, var(--line-strong), var(--line-strong) 4px, transparent 4px, transparent 8px)',
            }}
            title={`Unobserved Remainder: ${fmtPct(unobservedPct)} of total supply`}
          />
        )}
      </div>

      {/* Clickable Category Pills */}
      <div className="flex flex-wrap gap-1.5 text-[10px]">
        {categoryRows.map((row) => {
          const active = selectedCategory === row.category;
          const pct = hasExactSupply ? row.shareOfTotalSupplyPct : row.shareOfObservedSamplePct;
          return (
            <button
              key={row.category}
              type="button"
              onClick={() => setSelectedCategory((prev) => (prev === row.category ? null : row.category))}
              className="tabular-mono inline-flex items-center gap-1.5 rounded-md px-2 py-1 transition hover:opacity-90"
              style={{
                background: active ? 'var(--surface)' : 'var(--surface-inset)',
                border: `1px solid ${active ? CATEGORY_COLORS[row.category] : 'var(--line)'}`,
                color: 'var(--text-primary)',
              }}
            >
              <span className="h-2 w-2 rounded-[2px]" style={{ background: CATEGORY_COLORS[row.category] }} />
              <span>{row.label}</span>
              <strong>{fmtPct(pct, row.balanceRaw)}</strong>
              <span style={{ color: 'var(--text-muted)' }}>({row.addressCount})</span>
              {active ? <ChevronUp className="h-2.5 w-2.5" /> : <ChevronDown className="h-2.5 w-2.5" />}
            </button>
          );
        })}
        {showUnobserved && (
          <span
            className="tabular-mono inline-flex items-center gap-1.5 rounded-md px-2 py-1"
            style={{ background: 'var(--surface-inset)', border: '1px solid var(--line)', color: 'var(--text-muted)' }}
          >
            <span className="h-2 w-2 rounded-[2px]" style={{ background: 'var(--line-strong)' }} />
            Unobserved {fmtPct(unobservedPct)}
          </span>
        )}
      </div>

      {/* Reconciliation & No-Double-Count Note */}
      <p className="text-[10px]" style={{ color: 'var(--text-muted)' }}>
        {hasExactSupply
          ? breakdown?.isReconciled
            ? 'Categories are mutually exclusive (each address counted once via exact BigInt balance) and reconcile against total supply.'
            : 'Accounting warning: observed balances exceed reported total supply snapshot — re-check live data.'
          : 'Total supply is unavailable — percentages below are shares of the observed sample set ONLY, never total supply.'}
        {breakdown && breakdown.duplicateAddressesCollapsed > 0
          ? ` Deduplicated ${breakdown.duplicateAddressesCollapsed} duplicate address row(s).`
          : ''}
        {' '}Click any category above to inspect its exact addresses and evidence.
      </p>
      {emptyCategories.length > 0 && (
        <p className="text-[9.5px]" style={{ color: 'var(--text-muted)' }}>
          0% observed in current top-{report.holders.length} set: {emptyCategories.map((c) => SUPPLY_CATEGORY_LABELS[c]).join(' · ')}.
        </p>
      )}

      {/* Expandable Category Address Drawer */}
      {selectedRow && (
        <div
          className="space-y-2 rounded-lg p-3 text-[11px]"
          style={{ background: 'var(--surface-inset)', border: `1px solid ${CATEGORY_COLORS[selectedRow.category]}` }}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className="h-2.5 w-2.5 rounded-sm" style={{ background: CATEGORY_COLORS[selectedRow.category] }} />
              <strong style={{ color: 'var(--text-primary)' }}>{selectedRow.label}</strong>
              <span className="tabular-mono text-[10px]" style={{ color: 'var(--text-muted)' }}>
                {selectedRow.addressCount} address(es) · {selectedRow.balanceFormatted.toLocaleString(undefined, { maximumFractionDigits: 2 })} tokens
              </span>
            </div>
            <button
              type="button"
              onClick={() => setSelectedCategory(null)}
              className="text-[10px] hover:underline"
              style={{ color: 'var(--text-muted)' }}
            >
              Close
            </button>
          </div>
          <div className="max-h-56 divide-y overflow-y-auto pr-1" style={{ borderColor: 'var(--line)' }}>
            {selectedHolders.map((h) => {
              const badge = VERIFICATION_BADGE_LABELS[h.verificationStatus ?? 'UNVERIFIED'] ?? VERIFICATION_BADGE_LABELS.UNVERIFIED!;
              return (
                <div key={h.address} className="space-y-1 py-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => onSelectAddress?.(h.address)}
                        className="tabular-mono truncate font-medium hover:underline"
                        style={{ color: 'var(--text-primary)' }}
                      >
                        {h.entityLabel ?? h.providerLabel ?? h.suins ?? `${h.address.slice(0, 8)}…${h.address.slice(-6)}`}
                      </button>
                      <span
                        className="rounded px-1.5 py-0.5 text-[9px] font-semibold"
                        style={{ background: badge.bg, color: badge.color }}
                      >
                        {badge.label}
                      </span>
                      {h.evidenceStale && (
                        <span className="rounded px-1.5 py-0.5 text-[9px] font-semibold" style={{ background: 'var(--warn-bg)', color: 'var(--warn)' }}>
                          Stale
                        </span>
                      )}
                      <a
                        href={`https://suiscan.xyz/${network}/account/${h.address}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-0.5 text-[9.5px] hover:underline"
                        style={{ color: 'var(--accent)' }}
                      >
                        SuiScan <ExternalLink className="h-2.5 w-2.5" />
                      </a>
                    </div>
                    <span className="tabular-mono shrink-0 text-[10.5px] font-semibold" style={{ color: 'var(--text-primary)' }}>
                      {h.balanceFormatted.toLocaleString(undefined, { maximumFractionDigits: 2 })} ·{' '}
                      {hasExactSupply
                        ? `${fmtPct(h.shareOfTotalSupplyPctOrNull !== undefined ? h.shareOfTotalSupplyPctOrNull : h.shareOfTotalSupplyPct, h.balanceRaw)} total`
                        : `${fmtPct(h.shareOfSamplePct, h.balanceRaw)} sample`}
                    </span>
                  </div>
                  <p className="text-[10px] leading-snug" style={{ color: 'var(--text-secondary)' }}>
                    {h.classificationReason ?? h.relationshipExplanation.reasonSummary}
                  </p>
                  <p className="tabular-mono text-[9.5px]" style={{ color: 'var(--text-muted)' }}>
                    Source: {h.evidenceSource ?? 'None'}
                    {h.evidenceRef ? ` · Ref: ${h.evidenceRef.slice(0, 18)}…` : ''}
                    {h.lastVerifiedCheckpoint ? ` · cp #${h.lastVerifiedCheckpoint}` : ''}
                    {h.confidenceLevel ? ` · Confidence: ${h.confidenceLevel}` : ''}
                  </p>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
};
