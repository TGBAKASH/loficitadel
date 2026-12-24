import React from 'react';
import { FrostPanel, SlidingTabs } from '../../design-system';
import { useCitadelStore } from '../../stores/useCitadelStore';
import { UniversalCheckBar } from './UniversalCheckBar';
import { IncineratorPanel } from '../incinerator/IncineratorPanel';

/**
 * Flat Editorial Security Workspace (`YetiShieldModule.tsx`).
 * Clean underlined tabs, zero glowing pill bars, zero redundant eyebrows.
 */
export const YetiShieldPanel: React.FC<{ onOpenSwarm3D?: () => void }> = ({ onOpenSwarm3D }) => {
  const storeTab = useCitadelStore((s) => s.shieldTab);
  const setStoreTab = useCitadelStore((s) => s.setShieldTab);
  const activeTab: 'inspector' | 'cleaner' = storeTab === 'cleaner' ? 'cleaner' : 'inspector';

  const handleLaunch3DSwarm = () => {
    if (onOpenSwarm3D) {
      onOpenSwarm3D();
    } else {
      useCitadelStore.getState().setDistrict('squad');
    }
  };

  return (
    <div className="pointer-events-auto flex w-full flex-col gap-3">
      <FrostPanel
        title={activeTab === 'cleaner' ? 'Rent refund' : 'Check a token or link'}
        subtitle={
          activeTab === 'cleaner'
            ? 'Close empty coins and merge split balances to get locked SUI back. 0% fee.'
            : 'Paste a coin address, wallet, website URL, or transaction hash.'
        }
      >
        <div className="mb-5">
          <SlidingTabs
            value={activeTab}
            ariaLabel="Security workspace tabs"
            onChange={(next) => setStoreTab(next === 'cleaner' ? 'cleaner' : 'deep')}
            tabs={[
              { id: 'inspector', label: 'Universal Inspector' },
              { id: 'cleaner', label: 'Sui Rent Reclaimer' },
            ]}
          />
        </div>

        {activeTab === 'inspector' ? (
          <UniversalCheckBar onLaunch3DSwarm={handleLaunch3DSwarm} />
        ) : (
          <IncineratorPanel />
        )}
      </FrostPanel>
    </div>
  );
};
