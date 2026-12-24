import React from 'react';
import type { LiveDexQuote } from '@lofi-citadel/sui-engine';

/**
 * Multi-DEX Output Comparison Bar Chart (`RouteSankeyCanvas.tsx`).
 * Clean proportional bar layout showing real venue outputs, spread delta %, and executable status.
 */

export const RouteComparisonBars: React.FC<{
  quotes: readonly LiveDexQuote[];
  toSymbol: string;
}> = ({ quotes, toSymbol }) => {
  const valid = quotes.filter((q) => q.ok && q.amountOut > 0);
  const maxOut = Math.max(1e-9, ...valid.map((q) => q.amountOut));

  if (quotes.length === 0) {
    return (
      <div className="rounded-[4px] p-3 text-[11px]" style={{ border: '1px solid var(--line)', color: 'var(--text-muted)' }}>
        Request a live multi-DEX quote to compare outputs across Aftermath SOR, Cetus v3, DeepBook v3, Turbos, Bluefin & FlowX.
      </div>
    );
  }

  return (
    <div className="space-y-1.5">
      {quotes.map((q, idx) => {
        const pct = q.ok && q.amountOut > 0 ? Math.max(4, (q.amountOut / maxOut) * 100) : 0;
        const isBest = idx === 0 && q.ok && q.amountOut > 0;
        const deltaPct = maxOut > 0 && q.ok && q.amountOut > 0 ? ((q.amountOut - maxOut) / maxOut) * 100 : 0;
        return (
          <div
            key={q.venueId}
            className="rounded-[4px] px-2.5 py-2"
            style={{
              background: isBest ? 'var(--accent-soft)' : 'var(--bg)',
              border: `1px solid ${isBest ? 'var(--accent-line)' : 'var(--line)'}`,
            }}
          >
            <div className="mb-1 flex items-center justify-between gap-2 text-[11px]">
              <div className="flex items-center gap-2">
                <span className="font-medium" style={{ color: 'var(--text-primary)' }}>
                  {q.venueLabel}
                </span>
                {isBest && (
                  <span
                    className="tabular-mono rounded-[3px] px-1.5 py-0.5 text-[9px] font-semibold uppercase"
                    style={{ background: 'var(--ok-bg)', color: 'var(--ok)' }}
                  >
                    Best
                  </span>
                )}
              </div>
              <div className="flex items-center gap-2">
                <span className="tabular-mono" style={{ color: q.ok ? 'var(--text-primary)' : 'var(--text-muted)' }}>
                  {q.ok && q.amountOut > 0
                    ? `${q.amountOut.toLocaleString(undefined, { maximumFractionDigits: 4 })} ${toSymbol}`
                    : q.error ?? 'No quote'}
                </span>
                {!isBest && q.ok && q.amountOut > 0 && (
                  <span className="tabular-mono text-[10px]" style={{ color: 'var(--warn)' }}>
                    {deltaPct.toFixed(2)}%
                  </span>
                )}
              </div>
            </div>
            <div className="h-1.5 w-full overflow-hidden rounded-[2px]" style={{ background: 'var(--line)' }}>
              <div
                className="h-full rounded-[2px] transition-all duration-200"
                style={{
                  width: `${pct}%`,
                  background: isBest ? 'var(--ok)' : 'var(--accent)',
                }}
              />
            </div>
          </div>
        );
      })}
    </div>
  );
};
