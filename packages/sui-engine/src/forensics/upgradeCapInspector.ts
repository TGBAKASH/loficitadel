import type { SuiNetwork } from '../clients/dualNetwork.js';
import { padSuiHex64 } from '../live/protocolRegistry.js';
import { sharedSuiTransport } from '../transport/suiTransportPool.js';
import { sharedSuiBatcher } from '../transport/graphqlBatcher.js';
import { batchResolveSuinsReverse } from '../transport/suinsResolver.js';

/**
 * Live `0x2::package::UpgradeCap` & Cross-Version Diff Inspector (`upgradeCapInspector.ts`).
 *
 * Unlike naive bytecode scanners that search for an `UpgradeCap` struct inside the
 * package itself (which is always false for standard Move packages because `UpgradeCap`
 * lives in `0x2::package`), this inspector:
 *   1. Locates the genesis publish transaction of `packageId`.
 *   2. Extracts the exact created `0x2::package::UpgradeCap` object ID from `objectChanges`.
 *   3. Reads that `UpgradeCap` live on-chain to verify if it was burned (`make_immutable`),
 *      restricted (`policy: 128/192`), transferred to a multisig/Shared object, or held by an EOA.
 *   4. Fetches all historical versions via GraphQL `packageVersions` and computes function/struct diffs.
 */

export type UpgradeAuthorityStatus =
  | 'IMMUTABLE_BURNED'
  | 'POLICY_DEP_ONLY'
  | 'POLICY_ADDITIVE_ONLY'
  | 'OBJECT_MULTISIG_OR_TIMELOCK'
  | 'HOT_EOA_UPGRADEABLE'
  | 'UNKNOWN';

export interface UpgradeCapInspection {
  readonly live: boolean;
  readonly network: SuiNetwork;
  readonly packageId: string;
  readonly latestVersion: number;
  readonly versionCount: number;
  readonly publishDigest: string | null;
  readonly publishTimestampIso: string | null;
  readonly deployerAddress: string | null;
  readonly deployerSuins: string | null;
  readonly upgradeCapId: string | null;
  readonly upgradeCapExists: boolean;
  readonly upgradeCapOwnerKind: 'Immutable' | 'AddressOwner' | 'ObjectOwner' | 'Shared' | 'Deleted' | 'Unknown';
  readonly upgradeCapOwnerAddress: string | null;
  readonly upgradeCapOwnerSuins: string | null;
  readonly policyCode: number | null;
  readonly policyLabel: string;
  readonly status: UpgradeAuthorityStatus;
  readonly recentlyUpgradedHotEoa: boolean;
  readonly versionDiffs: PackageVersionDiffEntry[];
}

export interface PackageVersionDiffEntry {
  readonly fromVersion: number;
  readonly toVersion: number;
  readonly toAddress: string;
  readonly addedModules: string[];
  readonly removedModules: string[];
  readonly addedEntryFunctions: string[];
  readonly addedPublicFunctions: string[];
  readonly signatureChanges: string[];
}

function policyLabelFromCode(code: number | null, status: UpgradeAuthorityStatus): string {
  if (status === 'IMMUTABLE_BURNED') return 'Immutable (UpgradeCap burned / destroyed)';
  if (code === 192) return 'Dependency-Only Upgrades (policy 192)';
  if (code === 128) return 'Additive-Only Upgrades (policy 128)';
  if (code === 0) return 'Compatible Upgrades Allowed (policy 0)';
  return 'Unverified Upgrade Policy';
}

export async function inspectUpgradeCapAndVersionsLive(
  packageId: string,
  network: SuiNetwork = 'mainnet',
): Promise<UpgradeCapInspection> {
  const cleanPkg = padSuiHex64(packageId);

  try {
    const firstQuery = `query PkgUpgrade($id: SuiAddress!) {
      packageVersions(first: 10, address: $id) {
        nodes {
          address
          version
          modules(first: 30) {
            nodes {
              name
              functions(first: 45) {
                nodes {
                  name
                  isEntry
                  visibility
                  parameters { repr }
                }
              }
            }
          }
        }
      }
      transactions(first: 1, filter: { affectedObject: $id }) {
        nodes {
          digest
          sender { address }
          effects {
            timestamp
            objectChanges {
              nodes {
                idCreated
                address
                outputState {
                  address
                  asMoveObject { contents { type { repr } } }
                }
              }
            }
          }
        }
      }
    }`;

    const res = await sharedSuiTransport.graphql<{
      packageVersions?: {
        nodes?: Array<{
          address: string;
          version: number;
          modules?: {
            nodes?: Array<{
              name: string;
              functions?: {
                nodes?: Array<{
                  name: string;
                  isEntry?: boolean;
                  visibility?: string;
                  parameters?: Array<{ repr?: string }>;
                }>;
              };
            }>;
          };
        }>;
      };
      transactions?: {
        nodes?: Array<{
          digest?: string;
          sender?: { address?: string };
          effects?: {
            timestamp?: string;
            objectChanges?: {
              nodes?: Array<{
                idCreated?: boolean;
                address?: string;
                outputState?: {
                  address?: string;
                  asMoveObject?: { contents?: { type?: { repr?: string } } };
                };
              }>;
            };
          };
        }>;
      };
    }>(network, firstQuery, { id: cleanPkg }, { timeoutMs: 8500 });

    const tx = res.data?.transactions?.nodes?.[0];
    const deployerAddress = tx?.sender?.address ?? null;
    const publishDigest = tx?.digest ?? null;
    const publishTimestampIso = tx?.effects?.timestamp ?? null;

    let upgradeCapId: string | null = null;
    for (const oc of tx?.effects?.objectChanges?.nodes ?? []) {
      const repr = oc.outputState?.asMoveObject?.contents?.type?.repr ?? '';
      if (repr.includes('::package::UpgradeCap')) {
        upgradeCapId = oc.address ?? oc.outputState?.address ?? null;
        break;
      }
    }

    let upgradeCapExists = false;
    let upgradeCapOwnerKind: UpgradeCapInspection['upgradeCapOwnerKind'] = 'Unknown';
    let upgradeCapOwnerAddress: string | null = null;
    let policyCode: number | null = null;

    if (upgradeCapId) {
      const capObj = await sharedSuiBatcher.getObject(network, upgradeCapId);
      if (!capObj) {
        upgradeCapExists = false;
        upgradeCapOwnerKind = 'Deleted';
      } else {
        upgradeCapExists = true;
        const okind = capObj.ownerKind;
        upgradeCapOwnerKind =
          okind === 'Immutable' || okind === 'AddressOwner' || okind === 'ObjectOwner' || okind === 'Shared'
            ? okind
            : 'Unknown';
        upgradeCapOwnerAddress = capObj.ownerAddress ?? null;
        const rawPolicy = capObj.json?.policy;
        policyCode = rawPolicy !== undefined && rawPolicy !== null ? Number(rawPolicy) : null;
      }
    }

    const suinsTargets = [deployerAddress, upgradeCapOwnerAddress].filter(
      (a): a is string => Boolean(a),
    );
    const suinsMap =
      suinsTargets.length > 0
        ? await batchResolveSuinsReverse(suinsTargets, network)
        : new Map<string, string>();
    const deployerSuins = deployerAddress ? (suinsMap.get(padSuiHex64(deployerAddress).toLowerCase()) ?? null) : null;
    const ownerSuins = upgradeCapOwnerAddress ? (suinsMap.get(padSuiHex64(upgradeCapOwnerAddress).toLowerCase()) ?? null) : null;

    let status: UpgradeAuthorityStatus = 'UNKNOWN';
    if (upgradeCapId && (!upgradeCapExists || upgradeCapOwnerKind === 'Immutable')) {
      status = 'IMMUTABLE_BURNED';
    } else if (policyCode === 192) {
      status = 'POLICY_DEP_ONLY';
    } else if (policyCode === 128) {
      status = 'POLICY_ADDITIVE_ONLY';
    } else if (upgradeCapOwnerKind === 'ObjectOwner' || upgradeCapOwnerKind === 'Shared') {
      status = 'OBJECT_MULTISIG_OR_TIMELOCK';
    } else if (upgradeCapOwnerKind === 'AddressOwner') {
      status = 'HOT_EOA_UPGRADEABLE';
    }

    // Build structural diffs across all published versions sorted ascending
    const versions = [...(res.data?.packageVersions?.nodes ?? [])].sort((a, b) => a.version - b.version);
    const versionDiffs: PackageVersionDiffEntry[] = [];

    for (let i = 1; i < versions.length; i += 1) {
      const prev = versions[i - 1]!;
      const curr = versions[i]!;
      const prevMods = new Map((prev.modules?.nodes ?? []).map((m) => [m.name, m]));
      const currMods = new Map((curr.modules?.nodes ?? []).map((m) => [m.name, m]));

      const addedModules = [...currMods.keys()].filter((k) => !prevMods.has(k));
      const removedModules = [...prevMods.keys()].filter((k) => !currMods.has(k));
      const addedEntryFunctions: string[] = [];
      const addedPublicFunctions: string[] = [];
      const signatureChanges: string[] = [];

      for (const [mName, cm] of currMods.entries()) {
        const pm = prevMods.get(mName);
        const prevFns = new Map((pm?.functions?.nodes ?? []).map((f) => [f.name, f]));
        for (const cf of cm.functions?.nodes ?? []) {
          const pf = prevFns.get(cf.name);
          if (!pf) {
            if (cf.isEntry) addedEntryFunctions.push(`${mName}::${cf.name}`);
            else if (cf.visibility === 'PUBLIC') addedPublicFunctions.push(`${mName}::${cf.name}`);
          } else {
            const pSig = (pf.parameters ?? []).map((p) => p.repr ?? '').join(',');
            const cSig = (cf.parameters ?? []).map((p) => p.repr ?? '').join(',');
            if (pSig !== cSig || Boolean(pf.isEntry) !== Boolean(cf.isEntry)) {
              signatureChanges.push(`${mName}::${cf.name}`);
            }
          }
        }
      }

      versionDiffs.push({
        fromVersion: prev.version,
        toVersion: curr.version,
        toAddress: curr.address,
        addedModules,
        removedModules,
        addedEntryFunctions,
        addedPublicFunctions,
        signatureChanges,
      });
    }

    const latestVersion = versions.length > 0 ? versions[versions.length - 1]!.version : 1;
    const versionCount = Math.max(1, versions.length);
    const recentlyUpgradedHotEoa = status === 'HOT_EOA_UPGRADEABLE' && (versionCount > 1 || latestVersion > 1);

    return {
      live: true,
      network,
      packageId: cleanPkg,
      latestVersion,
      versionCount,
      publishDigest,
      publishTimestampIso,
      deployerAddress,
      deployerSuins,
      upgradeCapId,
      upgradeCapExists,
      upgradeCapOwnerKind,
      upgradeCapOwnerAddress,
      upgradeCapOwnerSuins: ownerSuins,
      policyCode,
      policyLabel: policyLabelFromCode(policyCode, status),
      status,
      recentlyUpgradedHotEoa,
      versionDiffs,
    };
  } catch {
    return {
      live: false,
      network,
      packageId: cleanPkg,
      latestVersion: 1,
      versionCount: 1,
      publishDigest: null,
      publishTimestampIso: null,
      deployerAddress: null,
      deployerSuins: null,
      upgradeCapId: null,
      upgradeCapExists: false,
      upgradeCapOwnerKind: 'Unknown',
      upgradeCapOwnerAddress: null,
      upgradeCapOwnerSuins: null,
      policyCode: null,
      policyLabel: 'Could not query package publish history',
      status: 'UNKNOWN',
      recentlyUpgradedHotEoa: false,
      versionDiffs: [],
    };
  }
}
