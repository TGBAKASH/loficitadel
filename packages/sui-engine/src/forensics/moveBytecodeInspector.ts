import type { SuiNetwork } from '../clients/dualNetwork.js';
import { padSuiHex64 } from '../live/protocolRegistry.js';
import { sharedSuiTransport } from '../transport/suiTransportPool.js';

/**
 * Move Normalized ABI & Bytecode Capability Inspector (`moveBytecodeInspector.ts`).
 *
 * Inspects exact Move function signatures, parameter types, struct abilities/fields,
 * and compiled bytecode module sizes returned by Sui GraphQL rather than relying on
 * function-name regexes alone.
 */

export interface InspectedMoveFunction {
  readonly moduleName: string;
  readonly name: string;
  readonly isEntry: boolean;
  readonly visibility: string;
  readonly parameterTypes: string[];
  readonly returnTypes: string[];
  readonly riskTags: string[];
}

export interface InspectedMoveStruct {
  readonly moduleName: string;
  readonly name: string;
  readonly abilities: string[];
  readonly fields: Array<{ name: string; type: string }>;
  readonly isCap: boolean;
}

export interface InspectedMoveModule {
  readonly name: string;
  readonly fileFormatVersion: number;
  readonly bytecodeSizeBytes: number;
  readonly structs: InspectedMoveStruct[];
  readonly functions: InspectedMoveFunction[];
}

export interface MoveBytecodeAuditReport {
  readonly live: boolean;
  readonly network: SuiNetwork;
  readonly packageId: string;
  readonly version: number;
  readonly totalBytes: number;
  readonly truncated?: boolean;
  readonly modules: InspectedMoveModule[];
  readonly mintCapabilityEntryFns: string[];
  readonly freezeCapabilityEntryFns: string[];
  readonly upgradeCapabilityEntryFns: string[];
  readonly friendEntryTraps: string[];
  readonly coinDrainRiskFns: string[];
  readonly otwStructs: Array<{ moduleName: string; name: string; validDropOnly: boolean }>;
}

const CAP_PARAM_PATTERNS: Array<{ re: RegExp; tag: string; kind: 'mint' | 'freeze' | 'upgrade' | 'drain' | 'admin' }> = [
  { re: /::coin::TreasuryCap\b/, tag: 'Accepts TreasuryCap<T>', kind: 'mint' },
  { re: /::coin::DenyCap(V2)?\b/, tag: 'Accepts DenyCap / DenyCapV2', kind: 'freeze' },
  { re: /::package::UpgradeCap\b/, tag: 'Accepts UpgradeCap', kind: 'upgrade' },
  { re: /(AdminCap|MintCap|SuperAdminCap|GovernanceCap|OwnerCap)\b/i, tag: 'Requires Privileged Cap', kind: 'admin' },
];

export function analyzeNormalizedMoveModules(params: {
  packageId: string;
  network: SuiNetwork;
  version: number;
  rawModules: Array<{
    name: string;
    bytes?: string | null;
    fileFormatVersion?: number;
    structs?: Array<{
      name: string;
      abilities?: string[];
      fields?: Array<{ name: string; type?: { repr?: string } }>;
    }>;
    functions?: Array<{
      name: string;
      isEntry?: boolean;
      visibility?: string;
      parameters?: Array<{ repr?: string }>;
      return?: Array<{ repr?: string }>;
    }>;
  }>;
}): MoveBytecodeAuditReport {
  const mintCapabilityEntryFns: string[] = [];
  const freezeCapabilityEntryFns: string[] = [];
  const upgradeCapabilityEntryFns: string[] = [];
  const friendEntryTraps: string[] = [];
  const coinDrainRiskFns: string[] = [];
  const otwStructs: MoveBytecodeAuditReport['otwStructs'] = [];

  let totalBytes = 0;
  const modules: InspectedMoveModule[] = params.rawModules.map((rm) => {
    const b64Len = rm.bytes ? Math.floor((rm.bytes.length * 3) / 4) : 0;
    totalBytes += b64Len;

    const structs: InspectedMoveStruct[] = (rm.structs ?? []).map((s) => {
      const abilities = s.abilities ?? [];
      const fields = (s.fields ?? []).map((f) => ({ name: f.name, type: f.type?.repr ?? 'unknown' }));
      if (s.name.toLowerCase() === rm.name.toLowerCase()) {
        otwStructs.push({
          moduleName: rm.name,
          name: s.name,
          validDropOnly: abilities.length === 1 && abilities[0] === 'DROP',
        });
      }
      const isCap = /Cap\b|Publisher\b/.test(s.name) || fields.some((f) => /Cap\b|UID/.test(f.type) && s.name.endsWith('Cap'));
      return { moduleName: rm.name, name: s.name, abilities, fields, isCap };
    });

    const functions: InspectedMoveFunction[] = (rm.functions ?? []).map((fn) => {
      const parameterTypes = (fn.parameters ?? []).map((p) => p.repr ?? '');
      const returnTypes = (fn.return ?? []).map((r) => r.repr ?? '');
      const riskTags: string[] = [];
      const qual = `${rm.name}::${fn.name}`;
      const externallyCallable = Boolean(fn.isEntry) || fn.visibility === 'PUBLIC';

      if (fn.isEntry && fn.visibility === 'FRIEND') {
        riskTags.push('public(package) entry bypass');
        friendEntryTraps.push(qual);
      }

      let hasPrivCapParam = false;
      for (const p of parameterTypes) {
        for (const pat of CAP_PARAM_PATTERNS) {
          if (pat.re.test(p)) {
            if (!riskTags.includes(pat.tag)) riskTags.push(pat.tag);
            if (externallyCallable) {
              if (pat.kind === 'mint' && !mintCapabilityEntryFns.includes(qual)) mintCapabilityEntryFns.push(qual);
              if (pat.kind === 'freeze' && !freezeCapabilityEntryFns.includes(qual)) freezeCapabilityEntryFns.push(qual);
              if (pat.kind === 'upgrade' && !upgradeCapabilityEntryFns.includes(qual)) upgradeCapabilityEntryFns.push(qual);
            }
            if (pat.kind === 'admin') hasPrivCapParam = true;
          }
        }
      }

      // Flag privileged admin methods taking Coin/Balance/Pool liquidity directly
      if (
        externallyCallable &&
        hasPrivCapParam &&
        parameterTypes.some((p) => /::coin::Coin<|::balance::Balance<|Pool</i.test(p)) &&
        /withdraw|drain|sweep|emergency|rug/i.test(fn.name)
      ) {
        riskTags.push('Privileged vault/liquidity withdrawal');
        coinDrainRiskFns.push(qual);
      }

      return {
        moduleName: rm.name,
        name: fn.name,
        isEntry: Boolean(fn.isEntry),
        visibility: fn.visibility ?? 'PRIVATE',
        parameterTypes,
        returnTypes,
        riskTags,
      };
    });

    return {
      name: rm.name,
      fileFormatVersion: rm.fileFormatVersion ?? 6,
      bytecodeSizeBytes: b64Len,
      structs,
      functions,
    };
  });

  return {
    live: true,
    network: params.network,
    packageId: params.packageId,
    version: params.version,
    totalBytes,
    modules,
    mintCapabilityEntryFns,
    freezeCapabilityEntryFns,
    upgradeCapabilityEntryFns,
    friendEntryTraps,
    coinDrainRiskFns,
    otwStructs,
  };
}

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
              functions(first: 100) {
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
      otwStructs: [],
    };
  }
}
