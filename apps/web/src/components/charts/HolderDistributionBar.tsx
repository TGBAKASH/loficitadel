import React from 'react';
import type { LiveHolderAndLpReport } from '@lofi-citadel/sui-engine';

/**
 * Sampled Holder Concentration Segmented Bar (`HolderDistributionBar.tsx`).
 * Displays deployer share, co-funded wallets, and organic sampled holders without claiming
 * global full-chain rankings where Sui public GraphQL is paginated by Coin objectId.
 */

export const HolderDistributionBar: React.FC<{ report: LiveHolderAndLpReport }> = ({ report }) => {
  if (!report.live || report.holders.length === 0) {
    return (
      <div className="rounded-[4px] p-3 text-[11px]" style={{ border: '1px solid var(--line)', color: 'var(--text-muted)' }}>
        No non-zero Coin objects returned in sample window.
      </div>
    );
  }

  const deployerShare = report.holders
    .filter((h) => h.isDeployer)
    .reduce((a, h) => a + h.shareOfSamplePct, 0);
  const linkedShare = report.holders
    .filter((h) => !h.isDeployer && h.deployerCoFunded)
    .reduce((a, h) => a + h.shareOfSamplePct, 0);
  const topOtherShare = Math.max(0, 100 - deployerShare - linkedShare);

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
        <span style={{ color: 'var(--text-secondary)' }}>
          Sampled Holder Concentration ({report.sampledNonZeroHolders} accounts, Gini {report.sampledGini})
        </span>
        <span className="tabular-mono" style={{ color: 'var(--text-muted)' }}>
          HHI {report.sampledHhi}
        </span>
      </div>
      <div
        className="flex h-2.5 w-full overflow-hidden rounded-[3px]"
        style={{ background: 'var(--line)' }}
        role="img"
        aria-label="Sampled holder concentration breakdown"
      >
        {deployerShare > 0 && (
          <div style={{ width: `${deployerShare}%`, background: 'var(--danger)' }} title={`Deployer ${deployerShare.toFixed(1)}%`} />
        )}
        {linkedShare > 0 && (
          <div style={{ width: `${linkedShare}%`, background: 'var(--warn)' }} title={`Deployer-linked ${linkedShare.toFixed(1)}%`} />
        )}
        <div style={{ width: `${topOtherShare}%`, background: 'var(--accent)' }} title={`Other sampled ${topOtherShare.toFixed(1)}%`} />
      </div>
      <div className="flex flex-wrap gap-4 text-[10px]" style={{ color: 'var(--text-secondary)' }}>
        <span className="tabular-mono inline-flex items-center gap-1.5">
          <span className="h-2 w-2 rounded-[2px]" style={{ background: 'var(--danger)' }} />
          Deployer {deployerShare.toFixed(1)}%
        </span>
        <span className="tabular-mono inline-flex items-center gap-1.5">
          <span className="h-2 w-2 rounded-[2px]" style={{ background: 'var(--warn)' }} />
          Co-funded {linkedShare.toFixed(1)}% ({report.deployerSharedFunderCount})
        </span>
        <span className="tabular-mono inline-flex items-center gap-1.5">
          <span className="h-2 w-2 rounded-[2px]" style={{ background: 'var(--accent)' }} />
          Other / Unsampled Holders {topOtherShare.toFixed(1)}%
        </span>
      </div>
    </div>
  );
};
