import type { SuiNetwork } from '../clients/dualNetwork.js';
import { padSuiHex64 } from '../live/protocolRegistry.js';
import { sharedSuiTransport } from '../transport/suiTransportPool.js';
import {
  analyzeNormalizedMoveModules,
  type InspectedMoveFunction,
  type InspectedMoveModule,
  type InspectedMoveStruct,
  type MoveBytecodeAuditReport,
} from './moveBytecodePure.js';

export {
  analyzeNormalizedMoveModules,
  type InspectedMoveFunction,
  type InspectedMoveModule,
  type InspectedMoveStruct,
  type MoveBytecodeAuditReport,
};

/**
 * Move Normalized ABI & Bytecode Capability Inspector (`moveBytecodeInspector.ts`).
 * Re-exports pure analyzer from `moveBytecodePure.ts` so browser workers stay tiny.
 */

export async function inspectMoveBytecodeLive(
  packageId: string,
  network: SuiNetwork = 'mainnet',
  analyzeFn: (
    params: Parameters<typeof analyzeNormalizedMoveModules>[0],
  ) => MoveBytecodeAuditReport | Promise<MoveBytecodeAuditReport> = analyzeNormalizedMoveModules,
): Promise<MoveBytecodeAuditReport> {
  const cleanPkg = padSuiHex64(packageId);
  try {
    const res = await sharedSuiTransport.graphql<{
      package?: {
        version?: number;
        modules?: {
          pageInfo?: { hasNextPage?: boolean };
          nodes?: Array<{
            name: string;
            bytes?: string | null;
            fileFormatVersion?: number;
            structs?: {
              pageInfo?: { hasNextPage?: boolean };
              nodes?: Array<{
                name: string;
                abilities?: string[];
                fields?: Array<{ name: string; type?: { repr?: string } }>;
              }>;
            };
            functions?: {
              pageInfo?: { hasNextPage?: boolean };
              nodes?: Array<{
                name: string;
                isEntry?: boolean;
                visibility?: string;
                parameters?: Array<{ repr?: string }>;
                return?: Array<{ repr?: string }>;
              }>;
            };
          }>;
        };
      };
    }>(
      network,
      `query BytecodeInspect($id: SuiAddress!) {
        package(address: $id) {
          version
          modules(first: 50) {
            pageInfo { hasNextPage }
            nodes {
              name
              bytes
              fileFormatVersion
              structs(first: 50) {
                pageInfo { hasNextPage }
                nodes {
                  name
                  abilities
                  fields {
                    name
                    type { repr }
                  }
                }
              }
              functions(first: 50) {
                pageInfo { hasNextPage }
                nodes {
                  name
                  isEntry
                  visibility
                  parameters { repr }
                  return { repr }
                }
              }
            }
          }
        }
      }`,
      { id: cleanPkg },
      { timeoutMs: 9000 },
    );

    const modNodes = res.data?.package?.modules?.nodes ?? [];
    if (modNodes.length === 0) {
      return {
        live: false,
        network,
        packageId: cleanPkg,
        version: 0,
        totalBytes: 0,
        modules: [],
        mintCapabilityEntryFns: [],
        freezeCapabilityEntryFns: [],
        upgradeCapabilityEntryFns: [],
        friendEntryTraps: [],
        coinDrainRiskFns: [],
        mutableGetterFns: [],
        publicFlashWithoutReceiptFns: [],
        unauthedOracleMutatorFns: [],
        vaultAccountingMutatorFns: [],
        exploitDetectorNote: 'STATIC_ABI_HEURISTIC — NOT FORMAL PROOF (no modules retrieved)',
        otwStructs: [],
      };
    }

    const truncated = Boolean(
      res.data?.package?.modules?.pageInfo?.hasNextPage ||
      modNodes.some((m) => m.structs?.pageInfo?.hasNextPage || m.functions?.pageInfo?.hasNextPage),
    );

    const report = await analyzeFn({
      packageId: cleanPkg,
      network,
      version: Number(res.data?.package?.version ?? 1),
      rawModules: modNodes.map((m) => ({
        name: m.name,
        bytes: m.bytes,
        fileFormatVersion: m.fileFormatVersion,
        structs: (m.structs?.nodes ?? []).map((s) => ({
          name: s.name,
          abilities: s.abilities,
          fields: s.fields ?? [],
        })),
        functions: m.functions?.nodes ?? [],
      })),
    });
    return truncated ? { ...report, truncated: true } : report;
  } catch {
    return {
      live: false,
      network,
      packageId: cleanPkg,
      version: 0,
      totalBytes: 0,
      modules: [],
      mintCapabilityEntryFns: [],
      freezeCapabilityEntryFns: [],
      upgradeCapabilityEntryFns: [],
      friendEntryTraps: [],
      coinDrainRiskFns: [],
      mutableGetterFns: [],
      publicFlashWithoutReceiptFns: [],
      unauthedOracleMutatorFns: [],
      vaultAccountingMutatorFns: [],
      exploitDetectorNote: 'STATIC_ABI_HEURISTIC — NOT FORMAL PROOF (inspection error)',
      otwStructs: [],
    };
  }
}
