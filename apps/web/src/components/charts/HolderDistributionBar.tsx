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

  const hasExactSupply = report.supplyBasis === 'total_supply';
  const shareOf = (h: LiveHolderAndLpReport['holders'][number]) =>
    hasExactSupply ? h.shareOfTotalSupplyPct : h.shareOfSamplePct;

  const isInfraOrEntity = (h: LiveHolderAndLpReport['holders'][number]) =>
    h.isPool ||
    h.isVerifiedEntity ||
    h.relationshipLabel === 'PROTOCOL_POOL_INFRA' ||
    h.relationshipLabel === 'VERIFIED_ENTITY';

  const deployerShare = report.holders
    .filter((h) => !isInfraOrEntity(h) && (h.isDeployer || h.relationshipLabel === 'CREATOR_PUBLISHER'))
    .reduce((a, h) => a + shareOf(h), 0);
  const linkedShare = report.holders
    .filter(
      (h) =>
        !isInfraOrEntity(h) &&
        !h.isDeployer &&
        (h.relationshipLabel === 'DEPLOYER_FUNDED' || (!h.relationshipLabel && h.deployerCoFunded)),
    )
    .reduce((a, h) => a + shareOf(h), 0);
  const infraShare = report.holders.filter((h) => isInfraOrEntity(h)).reduce((a, h) => a + shareOf(h), 0);
  const independentShare = report.holders
    .filter(
      (h) =>
        !isInfraOrEntity(h) &&
        !h.isDeployer &&
        h.relationshipLabel !== 'CREATOR_PUBLISHER' &&
        h.relationshipLabel !== 'DEPLOYER_FUNDED' &&
        !(!h.relationshipLabel && h.deployerCoFunded),
    )
    .reduce((a, h) => a + shareOf(h), 0);

  const mappedTotal = deployerShare + linkedShare + infraShare + independentShare;
  const uncoveredShare = hasExactSupply ? Math.max(0, 100 - mappedTotal) : 0;
  const showUncovered = hasExactSupply && (report.isPartialSample || uncoveredShare > 0);
  const displayUncovered = showUncovered && uncoveredShare === 0 ? 0.001 : uncoveredShare;

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
        <span style={{ color: 'var(--text-secondary)' }}>
          {hasExactSupply
            ? `Real % of Total Supply (${report.sampledNonZeroHolders} sampled accounts · Gini ${report.sampledGini})`
            : `Sample Only — Total Supply Unverified (${report.sampledNonZeroHolders} accounts · Gini ${report.sampledGini})`}
        </span>
        <span className="tabular-mono" style={{ color: 'var(--text-muted)' }}>
          HHI {report.sampledHhi}
        </span>
      </div>
      <div
        className="flex h-2.5 w-full overflow-hidden rounded-[3px]"
        style={{ background: 'var(--line)' }}
        role="img"
        aria-label={hasExactSupply ? 'Total supply holder breakdown including uncovered supply' : 'Sample-only holder concentration breakdown'}
      >
        {deployerShare > 0 && (
          <div style={{ width: `${deployerShare}%`, background: 'var(--danger)' }} title={`Creator ${deployerShare.toFixed(2)}%`} />
        )}
        {linkedShare > 0 && (
          <div style={{ width: `${linkedShare}%`, background: 'var(--warn)' }} title={`Deployer-Funded (Heuristic) ${linkedShare.toFixed(2)}%`} />
        )}
        {infraShare > 0 && (
          <div style={{ width: `${infraShare}%`, background: 'var(--accent)' }} title={`Pools / Vaults / Verified Entities ${infraShare.toFixed(2)}%`} />
        )}
        {independentShare > 0 && (
          <div style={{ width: `${independentShare}%`, background: 'var(--ok)' }} title={`Independent / Unattributed Sampled ${independentShare.toFixed(2)}%`} />
        )}
        {showUncovered && (
          <div
            style={{
              width: `${Math.min(100, displayUncovered)}%`,
              background: 'repeating-linear-gradient(45deg, var(--line-strong), var(--line-strong) 4px, transparent 4px, transparent 8px)',
            }}
            title={`Uncovered Supply ${uncoveredShare.toFixed(2)}%`}
          />
        )}
      </div>
      <div className="flex flex-wrap gap-3.5 text-[10px]" style={{ color: 'var(--text-secondary)' }}>
        <span className="tabular-mono inline-flex items-center gap-1.5">
          <span className="h-2 w-2 rounded-[2px]" style={{ background: 'var(--danger)' }} />
          Creator {deployerShare.toFixed(2)}%
        </span>
        <span className="tabular-mono inline-flex items-center gap-1.5">
          <span className="h-2 w-2 rounded-[2px]" style={{ background: 'var(--warn)' }} />
          Deployer-Funded {linkedShare.toFixed(2)}% ({report.deployerSharedFunderCount})
        </span>
        <span className="tabular-mono inline-flex items-center gap-1.5">
          <span className="h-2 w-2 rounded-[2px]" style={{ background: 'var(--accent)' }} />
          Pools / Entities {infraShare.toFixed(2)}%
        </span>
        <span className="tabular-mono inline-flex items-center gap-1.5">
          <span className="h-2 w-2 rounded-[2px]" style={{ background: 'var(--ok)' }} />
          Other Sampled {independentShare.toFixed(2)}%
        </span>
        {showUncovered && (
          <span className="tabular-mono inline-flex items-center gap-1.5" style={{ color: 'var(--text-muted)' }}>
            <span className="h-2 w-2 rounded-[2px]" style={{ background: 'var(--line-strong)' }} />
            Uncovered Supply {uncoveredShare > 0 && uncoveredShare < 0.01 ? '<0.01%' : `${uncoveredShare.toFixed(2)}%`}
          </span>
        )}
      </div>
    </div>
  );
};
