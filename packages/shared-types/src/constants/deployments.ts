import { CITADEL_TESTNET_DEPLOYMENTS } from './lofi.js';

export type CitadelMovePackageName =
  | 'glacier_guard'
  | 'citadel_core'
  | 'aegis_vault'
  | 'yeti_tribunal'
  | 'deepbook_forge'
  | 'water_steward'
  | 'walrus_oracle'
  | 'yeti_legends'
  | 'glacial_trials'
  | 'kiosk_bridge';

export interface PublishedPackageRecord {
  readonly packageId: string | null;
  readonly txDigest: string | null;
  readonly upgradeCapId: string | null;
  readonly primarySharedObjectId?: string | null;
  readonly status: 'LIVE_ON_CHAIN' | 'READY_FOR_PUBLISH' | 'QUARANTINED_PROTOTYPE';
}

export interface NetworkDeploymentManifest {
  readonly network: 'mainnet' | 'testnet';
  readonly deployer: string | null;
  readonly packages: Record<CitadelMovePackageName, PublishedPackageRecord>;
}

/**
 * Honest deployment registry separating real published Sui Testnet contracts
 * from un-published Mainnet packages until `move/scripts/publish-mainnet.mjs --publish`
 * executes with funded Mainnet gas.
 *
 * Note: Zero-deploy Mainnet features (Aftermath SOR swaps, DeepBook v3 CLOB,
 * Incinerator coin merges/burns, Walrus Mainnet storage, SuiNS, and direct
 * `LOFI_FOUNDATION_TREASURY` clean-water transfers) execute natively on Sui
 * Mainnet without waiting on custom Citadel package publication.
 */
export const CITADEL_DEPLOYMENTS: Record<'mainnet' | 'testnet', NetworkDeploymentManifest> = {
  mainnet: {
    network: 'mainnet',
    deployer: null,
    packages: {
      glacier_guard: { packageId: null, txDigest: null, upgradeCapId: null, status: 'READY_FOR_PUBLISH' },
      citadel_core: { packageId: null, txDigest: null, upgradeCapId: null, status: 'QUARANTINED_PROTOTYPE' },
      aegis_vault: { packageId: null, txDigest: null, upgradeCapId: null, status: 'QUARANTINED_PROTOTYPE' },
      yeti_tribunal: { packageId: null, txDigest: null, upgradeCapId: null, status: 'QUARANTINED_PROTOTYPE' },
      deepbook_forge: { packageId: null, txDigest: null, upgradeCapId: null, status: 'QUARANTINED_PROTOTYPE' },
      water_steward: { packageId: null, txDigest: null, upgradeCapId: null, status: 'QUARANTINED_PROTOTYPE' },
      walrus_oracle: { packageId: null, txDigest: null, upgradeCapId: null, status: 'QUARANTINED_PROTOTYPE' },
      yeti_legends: { packageId: null, txDigest: null, upgradeCapId: null, status: 'QUARANTINED_PROTOTYPE' },
      glacial_trials: { packageId: null, txDigest: null, upgradeCapId: null, status: 'QUARANTINED_PROTOTYPE' },
      kiosk_bridge: { packageId: null, txDigest: null, upgradeCapId: null, status: 'QUARANTINED_PROTOTYPE' },
    },
  },
  testnet: {
    network: 'testnet',
    deployer: CITADEL_TESTNET_DEPLOYMENTS.deployer,
    packages: {
      glacier_guard: { packageId: null, txDigest: null, upgradeCapId: null, status: 'READY_FOR_PUBLISH' },
      citadel_core: {
        packageId: CITADEL_TESTNET_DEPLOYMENTS.packages.citadel_core.packageId,
        txDigest: CITADEL_TESTNET_DEPLOYMENTS.packages.citadel_core.txDigest,
        upgradeCapId: CITADEL_TESTNET_DEPLOYMENTS.packages.citadel_core.upgradeCapId,
        primarySharedObjectId: CITADEL_TESTNET_DEPLOYMENTS.packages.citadel_core.protocolConfigId,
        status: 'LIVE_ON_CHAIN',
      },
      aegis_vault: {
        packageId: CITADEL_TESTNET_DEPLOYMENTS.packages.aegis_vault.packageId,
        txDigest: CITADEL_TESTNET_DEPLOYMENTS.packages.aegis_vault.txDigest,
        upgradeCapId: CITADEL_TESTNET_DEPLOYMENTS.packages.aegis_vault.upgradeCapId,
        primarySharedObjectId: CITADEL_TESTNET_DEPLOYMENTS.packages.aegis_vault.demoPolicyVaultId,
        status: 'LIVE_ON_CHAIN',
      },
      yeti_tribunal: {
        packageId: CITADEL_TESTNET_DEPLOYMENTS.packages.yeti_tribunal.packageId,
        txDigest: CITADEL_TESTNET_DEPLOYMENTS.packages.yeti_tribunal.txDigest,
        upgradeCapId: CITADEL_TESTNET_DEPLOYMENTS.packages.yeti_tribunal.upgradeCapId,
        primarySharedObjectId: CITADEL_TESTNET_DEPLOYMENTS.packages.yeti_tribunal.enclaveConfigId,
        status: 'LIVE_ON_CHAIN',
      },
      deepbook_forge: { packageId: null, txDigest: null, upgradeCapId: null, status: 'READY_FOR_PUBLISH' },
      water_steward: { packageId: null, txDigest: null, upgradeCapId: null, status: 'READY_FOR_PUBLISH' },
      walrus_oracle: { packageId: null, txDigest: null, upgradeCapId: null, status: 'READY_FOR_PUBLISH' },
      yeti_legends: { packageId: null, txDigest: null, upgradeCapId: null, status: 'READY_FOR_PUBLISH' },
      glacial_trials: { packageId: null, txDigest: null, upgradeCapId: null, status: 'READY_FOR_PUBLISH' },
      kiosk_bridge: { packageId: null, txDigest: null, upgradeCapId: null, status: 'READY_FOR_PUBLISH' },
    },
  },
};

export function getDeploymentPackageRecord(
  network: 'mainnet' | 'testnet',
  pkgName: CitadelMovePackageName,
): PublishedPackageRecord {
  return CITADEL_DEPLOYMENTS[network].packages[pkgName];
}

export function hasLivePackageDeployment(
  network: 'mainnet' | 'testnet',
  pkgName: CitadelMovePackageName,
): boolean {
  const rec = CITADEL_DEPLOYMENTS[network].packages[pkgName];
  return rec.status === 'LIVE_ON_CHAIN' && Boolean(rec.packageId);
}
