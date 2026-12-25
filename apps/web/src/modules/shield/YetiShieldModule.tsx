import React from 'react';
import { FrostPanel, SlidingTabs } from '../../design-system';
import { BackNavButton } from '../../components/ScrollMotion';
import { useCitadelStore } from '../../stores/useCitadelStore';
import { UniversalCheckBar } from './UniversalCheckBar';
import { IncineratorPanel } from '../incinerator/IncineratorPanel';
import { PresignFirewallPanel } from './PresignFirewallPanel';

/**
 * Glacier Security Workspace (`YetiShieldModule.tsx`):
 *  - Universal Inspector (tokens, direct-chain pool X-ray, bubble map proofs, exit cliff, wallets)
 *  - Sui Rent Reclaimer (0% fee storage deposit recovery)
 *  - Pre-Sign Tx Firewall (direct Sui validator dry-run before signing)
 */
export const YetiShieldPanel: React.FC<{ onOpenSwarm3D?: () => void }> = ({ onOpenSwarm3D }) => {
  const storeTab = useCitadelStore((s) => s.shieldTab);
  const setStoreTab = useCitadelStore((s) => s.setShieldTab);
  const setDistrict = useCitadelStore((s) => s.setDistrict);
  const activeTab: 'inspector' | 'cleaner' | 'firewall' =
    storeTab === 'cleaner' ? 'cleaner' : storeTab === 'firewall' ? 'firewall' : 'inspector';

  const handleLaunch3DSwarm = () => {
    if (onOpenSwarm3D) {
      onOpenSwarm3D();
    } else {
      useCitadelStore.getState().setDistrict('squad');
    }
  };

  return (
    <div className="pointer-events-auto flex w-full flex-col gap-2">
      <BackNavButton label="Back" onFallbackHome={() => setDistrict('sanctuary')} />
      <FrostPanel
        title={
          activeTab === 'cleaner'
            ? 'Rent refund'
            : activeTab === 'firewall'
              ? 'Pre-sign transaction firewall'
              : 'Check a token, pool, or wallet'
        }
        subtitle={
          activeTab === 'cleaner'
            ? 'Close empty coins and merge split balances to get locked SUI back. 0% fee.'
            : activeTab === 'firewall'
              ? 'Simulate any unsigned transaction on Sui validators before clicking Approve.'
              : 'Direct-chain pool cash X-ray, real-supply bubble map, wash-trade detection & exit cliff test.'
        }
      >
        <div className="mb-5">
          <SlidingTabs
            value={activeTab}
            ariaLabel="Security workspace tabs"
            onChange={(next) =>
              setStoreTab(next === 'cleaner' ? 'cleaner' : next === 'firewall' ? 'firewall' : 'deep')
            }
            tabs={[
              { id: 'inspector', label: 'Inspector' },
              { id: 'firewall', label: 'Pre-Sign' },
              { id: 'cleaner', label: 'Rent Refund' },
            ]}
          />
        </div>

        {activeTab === 'inspector' ? (
          <UniversalCheckBar onLaunch3DSwarm={handleLaunch3DSwarm} />
        ) : activeTab === 'firewall' ? (
          <PresignFirewallPanel />
        ) : (
          <IncineratorPanel />
        )}
      </FrostPanel>
    </div>
  );
};
