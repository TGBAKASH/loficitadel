import { fromBase64 } from '@mysten/sui/utils';
import { LOFI_FOUNDATION_TREASURY, MYSTIC_YETI_NFT_TYPE, SUI_COIN_TYPE } from '@lofi-citadel/shared-types';
import { DualNetworkSuiClient, type SuiNetwork } from '../clients/dualNetwork.js';
import type { NormalizedMoveInput } from '../shield/bytecodeAuditor.js';
import { sharedSuiTransport } from '../transport/suiTransportPool.js';

/**
 * Live Sui Mainnet / Testnet Read Spine (`suiMainnetClient.ts`):
 * Uses **official 2026 Sui GraphQL + gRPC-Web transport pool** via `sharedSuiTransport`
 * (`graphql.{mainnet,testnet}.sui.io/graphql`), with EWMA latency tracking and zero deprecated JSON-RPC calls!
 */

export interface LiveAddressExposure {
  address: string;
  network: SuiNetwork;
  suiBalanceMist: string;
  suiBalance: number;
  suiCoinBalanceMist?: string;
  suiAddressBalanceMist?: string;
  outboundTxCount: number;
  hasOutboundTx: boolean;
  publicKeyLikelyExposed: boolean;
  coinTypesCount: number;
  recentDigests: string[];
  latencyMs: number;
}

export interface UnifiedWalletBalance {
  coinType: string;
  totalBalance: string;
  coinBalance: string;
  addressBalance: string;
  addressBalanceSharePct: number;
  source: 'grpc_unified' | 'graphql_total';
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
  suiCoinBalance?: number;
  suiAddressBalance?: number;
  addressBalanceSharePct?: number;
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
  const res = await sharedSuiTransport.graphql<T>(network, query, variables, {
    timeoutMs,
    maxRetries: 1,
  });
  return res.data;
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

export async function fetchWalletBalancesUnifiedLive(
  address: string,
  network: SuiNetwork = 'mainnet',
  limit = 40,
): Promise<UnifiedWalletBalance[]> {
  try {
    const grpc = sharedSuiTransport.getGrpcClient(network);
    const res = await grpc.listBalances({ owner: address.trim(), limit });
    if (Array.isArray(res?.balances) && res.balances.length > 0) {
      return res.balances.map((b) => {
        const total = BigInt(b.balance ?? '0');
        const coin = BigInt(b.coinBalance ?? '0');
        const addr = BigInt(b.addressBalance ?? '0');
        const share = total > 0n ? Number(((Number(addr) / Number(total)) * 100).toFixed(2)) : 0;
        return {
          coinType: b.coinType,
          totalBalance: total.toString(),
          coinBalance: coin.toString(),
          addressBalance: addr.toString(),
          addressBalanceSharePct: share,
          source: 'grpc_unified' as const,
        };
      });
    }
  } catch {
    // Fallback to GraphQL totalBalance (which sums coin + address balance on 2026 Sui nodes)
  }

  const gqlRows = await fetchWalletBalancesLive(address, network);
  return gqlRows.map((r) => ({
    coinType: r.coinType,
    totalBalance: r.totalBalance,
    coinBalance: r.totalBalance,
    addressBalance: '0',
    addressBalanceSharePct: 0,
    source: 'graphql_total' as const,
  }));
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
  const [data, unifiedBalances] = await Promise.all([
    graphqlQuery<{
      address?: {
        balance?: { totalBalance?: string };
        balances?: { nodes?: Array<{ coinType?: { repr?: string } }> };
      };
      transactions?: { nodes?: Array<{ digest?: string }> };
    }>(network, q, { addr: address }),
    fetchWalletBalancesUnifiedLive(address, network, 25).catch(() => []),
  ]);

  const suiUnified = unifiedBalances.find((b) => b.coinType.toLowerCase().endsWith('::sui::sui'));
  const mist = suiUnified?.totalBalance ?? data?.address?.balance?.totalBalance ?? '0';
  const digests = (data?.transactions?.nodes ?? []).map((n) => n.digest ?? '').filter(Boolean);
  return {
    address,
    network,
    suiBalanceMist: mist,
    suiBalance: Number(BigInt(mist)) / 1e9,
    suiCoinBalanceMist: suiUnified?.coinBalance,
    suiAddressBalanceMist: suiUnified?.addressBalance,
    outboundTxCount: digests.length,
    hasOutboundTx: digests.length > 0,
    publicKeyLikelyExposed: digests.length > 0,
    coinTypesCount: Math.max(data?.address?.balances?.nodes?.length ?? 0, unifiedBalances.length),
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
  network: SuiNetwork = 'mainnet',
  _client: DualNetworkSuiClient = defaultClient,
): Promise<LiveDryRunResult> {
  const rawBytes = fromBase64(txBytesB64.trim());
  const sim = await sharedSuiTransport.simulateRawTransaction(network, rawBytes);
  return {
    success: sim.success,
    status: sim.success ? 'success' : 'failure',
    error: sim.error,
    gasComputationMist: sim.gasComputationMist,
    gasStorageMist: sim.gasStorageMist,
    gasRebateMist: sim.gasRebateMist,
    balanceChanges: sim.balanceChanges,
    objectChangesCount: sim.balanceChanges.length,
    createdCount: 0,
    mutatedCount: sim.balanceChanges.length,
    deletedCount: 0,
    latencyMs: sim.latencyMs,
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
  const [data, unifiedBalances] = await Promise.all([
    graphqlQuery<{
      address?: { balance?: { totalBalance?: string } };
      transactions?: { nodes?: Array<{ digest?: string }> };
    }>(network, q, { addr: LOFI_FOUNDATION_TREASURY }),
    fetchWalletBalancesUnifiedLive(LOFI_FOUNDATION_TREASURY, network, 10).catch(() => []),
  ]);
  const suiUnified = unifiedBalances.find((b) => b.coinType.toLowerCase().endsWith('::sui::sui'));
  const mist = suiUnified?.totalBalance ?? data?.address?.balance?.totalBalance ?? '0';
  const digests = (data?.transactions?.nodes ?? []).map((n) => n.digest ?? '').filter(Boolean);
  return {
    treasuryAddress: LOFI_FOUNDATION_TREASURY,
    network,
    suiBalance: Number(BigInt(mist)) / 1e9,
    suiCoinBalance: suiUnified ? Number(BigInt(suiUnified.coinBalance)) / 1e9 : undefined,
    suiAddressBalance: suiUnified ? Number(BigInt(suiUnified.addressBalance)) / 1e9 : undefined,
    addressBalanceSharePct: suiUnified?.addressBalanceSharePct,
    recentTxDigests: digests,
    totalSampledTxs: digests.length,
    latencyMs: Math.max(1, Date.now() - started),
  };
}
