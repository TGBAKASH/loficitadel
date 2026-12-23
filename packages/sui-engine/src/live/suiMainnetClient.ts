import { LOFI_FOUNDATION_TREASURY, MYSTIC_YETI_NFT_TYPE, SUI_COIN_TYPE } from '@lofi-citadel/shared-types';
import { DualNetworkSuiClient, type SuiNetwork } from '../clients/dualNetwork.js';
import type { NormalizedMoveInput } from '../shield/bytecodeAuditor.js';

/**
 * Live Sui Mainnet / Testnet Read Spine (`suiMainnetClient.ts`):
 * Uses **official Sui GraphQL endpoints** (`https://graphql.testnet.sui.io/graphql` and
 * `https://graphql.mainnet.sui.io/graphql`) because legacy public JSON-RPC fullnode endpoints
 * were deprecated in late 2026! Keeps `dryRunRawTxBytesLive` ready for gRPC/JSON-RPC custom nodes.
 */

const GRAPHQL_URL: Record<SuiNetwork, string> = {
  mainnet: 'https://graphql.mainnet.sui.io/graphql',
  testnet: 'https://graphql.testnet.sui.io/graphql',
};

export interface LiveAddressExposure {
  address: string;
  network: SuiNetwork;
  suiBalanceMist: string;
  suiBalance: number;
  outboundTxCount: number;
  hasOutboundTx: boolean;
  publicKeyLikelyExposed: boolean;
  coinTypesCount: number;
  recentDigests: string[];
  latencyMs: number;
}

export interface LiveDryRunResult {
  success: boolean;
  status: string;
  error?: string;
  gasComputationMist: string;
  gasStorageMist: string;
  gasRebateMist: string;
  balanceChanges: Array<{ owner: string; coinType: string; amount: string }>;
  objectChangesCount: number;
  createdCount: number;
  mutatedCount: number;
  deletedCount: number;
  latencyMs: number;
}

export interface LiveFoundationSummary {
  treasuryAddress: string;
  network: SuiNetwork;
  suiBalance: number;
  recentTxDigests: string[];
  totalSampledTxs: number;
  latencyMs: number;
}

export interface LiveOwnedMysticYeti {
  objectId: string;
  name: string;
  imageUrl: string;
  attributes: Record<string, string>;
}

export async function fetchWalletMysticYetisLive(
  address: string,
  network: SuiNetwork = 'mainnet',
): Promise<{ items: LiveOwnedMysticYeti[]; latencyMs: number }> {
  const started = Date.now();
  const q = `query Yetis($addr: SuiAddress!) {
    objects(first: 12, filter: { owner: $addr, type: "${MYSTIC_YETI_NFT_TYPE}" }) {
      nodes {
        address
        asMoveObject {
          contents {
            json
          }
        }
        display {
          key
          value
        }
      }
    }
  }`;
  const data = await graphqlQuery<{
    objects?: {
      nodes?: Array<{
        address?: string;
        asMoveObject?: { contents?: { json?: Record<string, unknown> } };
        display?: Array<{ key?: string; value?: string }>;
      }>;
    };
  }>(network, q, { addr: address });

  const items: LiveOwnedMysticYeti[] = [];
  for (const node of data?.objects?.nodes ?? []) {
    if (!node.address) continue;
    const displayMap: Record<string, string> = {};
    for (const d of node.display ?? []) {
      if (d.key && d.value) displayMap[d.key] = d.value;
    }
    const rawJson = node.asMoveObject?.contents?.json ?? {};
    const attrs: Record<string, string> = {};
    const rawAttrs = rawJson.attributes as { fields?: { contents?: Array<{ fields?: { key?: string; value?: string } }> } } | Record<string, string> | undefined;
    if (rawAttrs && typeof rawAttrs === 'object' && 'fields' in rawAttrs && rawAttrs.fields && typeof rawAttrs.fields === 'object' && 'contents' in rawAttrs.fields) {
      const list = rawAttrs.fields.contents;
      if (Array.isArray(list)) {
        for (const entry of list) {
          if (entry.fields?.key && entry.fields?.value) attrs[entry.fields.key] = String(entry.fields.value);
        }
      }
    } else if (rawAttrs && typeof rawAttrs === 'object') {
      for (const [k, v] of Object.entries(rawAttrs)) {
        if (typeof v === 'string' || typeof v === 'number') attrs[k] = String(v);
      }
    }
    for (const [k, v] of Object.entries(displayMap)) {
      if (!attrs[k] && !['name', 'image_url', 'description'].includes(k)) attrs[k] = v;
    }
    items.push({
      objectId: node.address,
      name: displayMap.name ?? String(rawJson.name ?? `Mystic Yeti ${node.address.slice(0, 8)}`),
      imageUrl: displayMap.image_url ?? '',
      attributes: attrs,
    });
  }
  return { items, latencyMs: Math.max(1, Date.now() - started) };
}

async function graphqlQuery<T>(
  network: SuiNetwork,
  query: string,
  variables: Record<string, unknown> = {},
  timeoutMs = 7000,
): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(GRAPHQL_URL[network], {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ query, variables }),
      redirect: 'error',
      signal: controller.signal,
    });
    if (!res.ok) throw new Error(`Sui GraphQL HTTP ${res.status}`);
    const json = (await res.json()) as { data?: T; errors?: Array<{ message?: string }> };
    if (json.errors?.length && !json.data) {
      throw new Error(json.errors[0]?.message ?? 'Sui GraphQL query error');
    }
    return json.data as T;
  } finally {
    clearTimeout(timer);
  }
}

const defaultClient = new DualNetworkSuiClient({ timeoutMs: 7000 });

export async function fetchNormalizedPackageLive(
  packageId: string,
  network: SuiNetwork = 'testnet',
  _client: DualNetworkSuiClient = defaultClient,
): Promise<{ input: NormalizedMoveInput; rawModuleCount: number; latencyMs: number }> {
  const started = Date.now();
  const q = `query Pkg($id: SuiAddress!) {
    package(address: $id) {
      modules(first: 25) {
        nodes {
          name
          structs(first: 25) { nodes { name } }
          functions(first: 30) { nodes { name isEntry visibility } }
        }
      }
    }
  }`;
  const data = await graphqlQuery<{
    package?: {
      modules?: {
        nodes?: Array<{
          name: string;
          structs?: { nodes?: Array<{ name: string }> };
          functions?: { nodes?: Array<{ name: string; isEntry?: boolean; visibility?: string }> };
        }>;
      };
    };
  }>(network, q, { id: packageId });

  const modNodes = data?.package?.modules?.nodes ?? [];
  if (modNodes.length === 0) {
    throw new Error(`No Move modules returned via GraphQL for ${packageId} on ${network}`);
  }

  const modules: NormalizedMoveInput['modules'] = {};
  let hasTreasury = false;
  let hasUpgrade = false;
  for (const mod of modNodes) {
    const structs: Record<string, { abilities?: { abilities?: string[] } }> = {};
    for (const s of mod.structs?.nodes ?? []) {
      structs[s.name] = {};
      if (s.name.includes('TreasuryCap')) hasTreasury = true;
      if (s.name.includes('UpgradeCap')) hasUpgrade = true;
    }
    const exposedFunctions: Record<string, { isEntry?: boolean; visibility?: string }> = {};
    for (const f of mod.functions?.nodes ?? []) {
      exposedFunctions[f.name] = { isEntry: Boolean(f.isEntry), visibility: f.visibility };
    }
    modules[mod.name] = { structs, exposedFunctions };
  }

  return {
    input: {
      packageId,
      modules,
      treasuryCapBurned: !hasTreasury,
      upgradeCapImmutable: !hasUpgrade,
    },
    rawModuleCount: modNodes.length,
    latencyMs: Math.max(1, Date.now() - started),
  };
}

export async function fetchAddressExposureLive(
  address: string,
  network: SuiNetwork = 'testnet',
  _client: DualNetworkSuiClient = defaultClient,
): Promise<LiveAddressExposure> {
  const started = Date.now();
  const q = `query Exp($addr: SuiAddress!) {
    address(address: $addr) {
      balance(coinType: "${SUI_COIN_TYPE}") { totalBalance }
      balances(first: 20) { nodes { coinType { repr } } }
    }
    transactions(first: 15, filter: { sentAddress: $addr }) {
      nodes { digest }
    }
  }`;
  const data = await graphqlQuery<{
    address?: {
      balance?: { totalBalance?: string };
      balances?: { nodes?: Array<{ coinType?: { repr?: string } }> };
    };
    transactions?: { nodes?: Array<{ digest?: string }> };
  }>(network, q, { addr: address });

  const mist = data?.address?.balance?.totalBalance ?? '0';
  const digests = (data?.transactions?.nodes ?? []).map((n) => n.digest ?? '').filter(Boolean);
  return {
    address,
    network,
    suiBalanceMist: mist,
    suiBalance: Number(BigInt(mist)) / 1e9,
    outboundTxCount: digests.length,
    hasOutboundTx: digests.length > 0,
    publicKeyLikelyExposed: digests.length > 0,
    coinTypesCount: data?.address?.balances?.nodes?.length ?? 0,
    recentDigests: digests.slice(0, 6),
    latencyMs: Math.max(1, Date.now() - started),
  };
}

export async function fetchWalletBalancesLive(
  address: string,
  network: SuiNetwork = 'testnet',
  _client: DualNetworkSuiClient = defaultClient,
): Promise<Array<{ coinType: string; totalBalance: string; coinObjectCount: number }>> {
  const q = `query Bal($addr: SuiAddress!) {
    address(address: $addr) {
      balances(first: 30) {
        nodes { coinType { repr } totalBalance }
      }
    }
  }`;
  const data = await graphqlQuery<{
    address?: { balances?: { nodes?: Array<{ coinType?: { repr?: string }; totalBalance?: string }> } };
  }>(network, q, { addr: address });
  return (data?.address?.balances?.nodes ?? []).map((n) => ({
    coinType: n.coinType?.repr ?? SUI_COIN_TYPE,
    totalBalance: n.totalBalance ?? '0',
    coinObjectCount: 1,
  }));
}

export async function dryRunRawTxBytesLive(
  txBytesB64: string,
  network: SuiNetwork = 'testnet',
  client: DualNetworkSuiClient = defaultClient,
): Promise<LiveDryRunResult> {
  const started = Date.now();
  const res = await client.rpcCall<{
    effects?: {
      status?: { status?: string; error?: string };
      gasUsed?: { computationCost?: string; storageCost?: string; storageRebate?: string };
      created?: unknown[];
      mutated?: unknown[];
      deleted?: unknown[];
    };
    balanceChanges?: Array<{ owner?: { AddressOwner?: string } | string; coinType?: string; amount?: string }>;
    objectChanges?: unknown[];
  }>(network, 'sui_dryRunTransactionBlock', [txBytesB64]);

  const eff = res?.effects;
  const statusStr = eff?.status?.status ?? 'unknown';
  return {
    success: statusStr === 'success',
    status: statusStr,
    error: eff?.status?.error,
    gasComputationMist: eff?.gasUsed?.computationCost ?? '0',
    gasStorageMist: eff?.gasUsed?.storageCost ?? '0',
    gasRebateMist: eff?.gasUsed?.storageRebate ?? '0',
    balanceChanges: (res?.balanceChanges ?? []).map((b) => ({
      owner: typeof b.owner === 'string' ? b.owner : b.owner?.AddressOwner ?? 'shared',
      coinType: b.coinType ?? SUI_COIN_TYPE,
      amount: b.amount ?? '0',
    })),
    objectChangesCount: res?.objectChanges?.length ?? 0,
    createdCount: eff?.created?.length ?? 0,
    mutatedCount: eff?.mutated?.length ?? 0,
    deletedCount: eff?.deleted?.length ?? 0,
    latencyMs: Math.max(1, Date.now() - started),
  };
}

export async function fetchFoundationTreasuryLive(
  network: SuiNetwork = 'mainnet',
  _client: DualNetworkSuiClient = defaultClient,
): Promise<LiveFoundationSummary> {
  const started = Date.now();
  const q = `query Fnd($addr: SuiAddress!) {
    address(address: $addr) {
      balance(coinType: "${SUI_COIN_TYPE}") { totalBalance }
    }
    transactions(first: 8, filter: { affectedAddress: $addr }) {
      nodes { digest }
    }
  }`;
  const data = await graphqlQuery<{
    address?: { balance?: { totalBalance?: string } };
    transactions?: { nodes?: Array<{ digest?: string }> };
  }>(network, q, { addr: LOFI_FOUNDATION_TREASURY });
  const mist = data?.address?.balance?.totalBalance ?? '0';
  const digests = (data?.transactions?.nodes ?? []).map((n) => n.digest ?? '').filter(Boolean);
  return {
    treasuryAddress: LOFI_FOUNDATION_TREASURY,
    network,
    suiBalance: Number(BigInt(mist)) / 1e9,
    recentTxDigests: digests,
    totalSampledTxs: digests.length,
    latencyMs: Math.max(1, Date.now() - started),
  };
}
