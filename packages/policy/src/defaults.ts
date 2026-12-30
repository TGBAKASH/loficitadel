import type { AgentGrant, AgentId, VaultPolicy } from './types.js';

export const ALL_AGENT_IDS: AgentId[] = ['GLACIER', 'SENTINEL', 'ROUTER', 'ARCHIVIST', 'RIPPLE'];

export const SUI_DECIMALS = 9;
export const USDC_DECIMALS = 6;

export function defaultGrants(): AgentGrant[] {
  return ALL_AGENT_IDS.map((agentId) => ({
    agentId,
    enabled: true,
    revoked: false,
  }));
}

export interface VaultSeed {
  vaultId: string;
  owner: string;
  allowedRecipients: string[];
  allowedPackages: string[];
}

export function createDefaultPolicy(seed: VaultSeed): VaultPolicy {
  return {
    vaultId: seed.vaultId,
    owner: seed.owner,
    paused: false,
    allowedAssets: ['SUI', 'USDC'],
    allowedRecipients: seed.allowedRecipients,
    allowedPackages: seed.allowedPackages,
    maxPerTx: {
      SUI: '1000000000', // 1 SUI
      USDC: '50000000', // 50 USDC
    },
    dailyMax: {
      SUI: '2000000000', // 2 SUI
      USDC: '100000000', // 100 USDC
    },
    humanApprovalAbove: {
      SUI: '500000000', // 0.5 SUI
      USDC: '25000000', // 25 USDC
    },
    requireSimulation: true,
    agents: defaultGrants(),
    updatedAt: 0,
  };
}
