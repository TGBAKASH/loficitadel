import React from 'react';
import { FrostPanel } from '../../design-system';
import { useCitadelStore } from '../../stores/useCitadelStore';
import { UniversalCheckBar } from './UniversalCheckBar';
import { IncineratorPanel } from '../incinerator/IncineratorPanel';

/**
 * Lean, Honest Security Workspace (`YetiShieldModule.tsx`).
 *
 * Removed ALL dummy/academic bloat per user review:
 *   - No Guardrail Vault showcase
 *   - No Advanced tabs (Quantum / PQC Bench / Move X-Ray / Tx Firewall)
 *   - No hardcoded fake "LОFI Voucher" demo
 *   - No AI-slop grades (`A+`, `100/100`, `F 0`)
 *
 * Keeps only 2 real, live Sui tools:
 *   1. Universal Inspector (live Sui GraphQL + DexScreener + Official Contract Check + 5-Yeti 3D Swarm)
 *   2. Sui Rent Reclaimer (real 99.99% storage rebate PTB dry-run & claim)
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
        eyebrow="LIVE SUI VERIFICATION"
        title={activeTab === 'cleaner' ? 'Sui Rent Reclaimer' : 'Universal Security Inspector'}
        subtitle={
          activeTab === 'cleaner'
            ? 'Reclaim 99.99% Sui Storage Fund deposits from empty or fragmented coins. Official Walrus & Lofi contracts are protected.'
            : 'Check any coin CA, memecoin, wallet address, website URL, or tx digest live — powered by the 5-Yeti 3D Swarm.'
        }
        variant="elevated"
      >
        <div
          className="mb-4 flex gap-1 rounded-full p-1"
          style={{ background: 'var(--glass-inset)', border: '1px solid var(--glass-border)' }}
        >
          <button
            type="button"
            onClick={() => setStoreTab('deep')}
            className="flex-1 rounded-full py-1.5 text-xs font-medium transition"
            style={
              activeTab === 'inspector'
                ? { background: 'var(--accent)', color: 'var(--accent-ink)' }
                : { color: 'var(--text-secondary)' }
            }
          >
            Universal Inspector
          </button>
          <button
            type="button"
            onClick={() => setStoreTab('cleaner')}
            className="flex-1 rounded-full py-1.5 text-xs font-medium transition"
            style={
              activeTab === 'cleaner'
                ? { background: 'var(--accent)', color: 'var(--accent-ink)' }
                : { color: 'var(--text-secondary)' }
            }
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
