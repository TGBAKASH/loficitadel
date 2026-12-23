import React from 'react';
import { FrostPanel } from '../../design-system';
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
        title={activeTab === 'cleaner' ? 'Sui Rent Reclaimer' : 'Security Inspector'}
        subtitle={
          activeTab === 'cleaner'
            ? 'Close empty coins and merge duplicate copies to recover locked SUI storage deposits.'
            : 'Check any coin contract, wallet address, website URL, or transaction digest before signing.'
        }
      >
        <div
          className="mb-6 flex items-center gap-6"
          style={{ borderBottom: '1px solid var(--line)' }}
        >
          <button
            type="button"
            onClick={() => setStoreTab('deep')}
            className="border-b-2 pb-2.5 text-[13px] font-medium transition-colors"
            style={{
              color: activeTab === 'inspector' ? 'var(--text-primary)' : 'var(--text-secondary)',
              borderBottomColor: activeTab === 'inspector' ? 'var(--text-primary)' : 'transparent',
            }}
          >
            Universal Inspector
          </button>
          <button
            type="button"
            onClick={() => setStoreTab('cleaner')}
            className="border-b-2 pb-2.5 text-[13px] font-medium transition-colors"
            style={{
              color: activeTab === 'cleaner' ? 'var(--text-primary)' : 'var(--text-secondary)',
              borderBottomColor: activeTab === 'cleaner' ? 'var(--text-primary)' : 'transparent',
            }}
          >
            Sui Rent Reclaimer
          </button>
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
