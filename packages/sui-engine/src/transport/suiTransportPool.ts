import { SuiGraphQLClient } from '@mysten/sui/graphql';
import { SuiGrpcClient } from '@mysten/sui/grpc';
import {
  ALLOWED_EXTERNAL_HOSTS,
  SUI_GRAPHQL_ENDPOINTS,
  SUI_GRPC_ENDPOINTS,
} from '@lofi-citadel/shared-types';
import type { SuiNetwork } from '../clients/dualNetwork.js';

/**
 * 2026 Sui Transport Pool (`suiTransportPool.ts`).
 *
 * Replaces deprecated public JSON-RPC calls with:
 *   1. Official `SuiGraphQLClient` (`graphql.{mainnet,testnet}.sui.io/graphql`)
 *   2. Official `SuiGrpcClient` (`fullnode.{mainnet,testnet}.sui.io:443`) for binary gRPC-Web reads & simulations
 *   3. EWMA latency telemetry, circuit-breaker failover, and jittered exponential retries on 429/5xx
 *   4. Optional user-configured custom GraphQL / gRPC-Web URLs (strictly HTTPS, zero SSRF host literals)
 */

export interface SimulatedObjectChangeOwner {
  readonly kind: 'AddressOwner' | 'ObjectOwner' | 'Shared' | 'Immutable' | 'ConsensusAddressOwner' | 'Unknown';
  readonly address?: string;
}

export interface SimulatedObjectChange {
  readonly objectId: string;
  readonly objectType: string;
  readonly idOperation: 'Unknown' | 'None' | 'Created' | 'Deleted';
  readonly inputState: 'Unknown' | 'DoesNotExist' | 'Exists';
  readonly outputState: 'Unknown' | 'DoesNotExist' | 'ObjectWrite' | 'PackageWrite' | 'AccumulatorWriteV1';
  readonly inputOwner: SimulatedObjectChangeOwner | null;
  readonly outputOwner: SimulatedObjectChangeOwner | null;
}

function normalizeSdkOwner(raw: unknown): SimulatedObjectChangeOwner | null {
  if (!raw || typeof raw !== 'object') return null;
  const o = raw as {
    $kind?: string;
    AddressOwner?: string;
    ObjectOwner?: string;
    ConsensusAddressOwner?: { owner?: string; address?: string };
  };
  switch (o.$kind) {
    case 'AddressOwner':
      return { kind: 'AddressOwner', ...(typeof o.AddressOwner === 'string' ? { address: o.AddressOwner } : {}) };
    case 'ObjectOwner':
      return { kind: 'ObjectOwner', ...(typeof o.ObjectOwner === 'string' ? { address: o.ObjectOwner } : {}) };
    case 'Shared':
      return { kind: 'Shared' };
    case 'Immutable':
      return { kind: 'Immutable' };
    case 'ConsensusAddressOwner': {
      const addr = o.ConsensusAddressOwner?.owner ?? o.ConsensusAddressOwner?.address;
      return { kind: 'ConsensusAddressOwner', ...(typeof addr === 'string' ? { address: addr } : {}) };
    }
    default:
      return { kind: 'Unknown' };
  }
}

export function extractSimulatedObjectChanges(
  changedObjects: ReadonlyArray<{
    objectId: string;
    idOperation?: string;
    inputState?: string;
    outputState?: string;
    inputOwner?: unknown;
    outputOwner?: unknown;
  }> | null | undefined,
  objectTypes: Readonly<Record<string, string>> | null | undefined,
): SimulatedObjectChange[] {
  if (!Array.isArray(changedObjects) || changedObjects.length === 0) return [];
  const lowerTypeMap = new Map<string, string>();
  if (objectTypes && typeof objectTypes === 'object') {
    for (const [k, v] of Object.entries(objectTypes)) {
      if (typeof v === 'string' && v) {
        lowerTypeMap.set(k.toLowerCase(), v);
        const norm = normalizeLookupObjectId(k);
        if (norm) lowerTypeMap.set(norm, v);
      }
    }
  }
  return changedObjects.map((co) => {
    const normId = normalizeLookupObjectId(co.objectId);
    const objectType =
      objectTypes?.[co.objectId] ??
      lowerTypeMap.get(co.objectId.toLowerCase()) ??
      (normId ? lowerTypeMap.get(normId) : undefined) ??
      '';
    return {
      objectId: co.objectId,
      objectType,
      idOperation: (co.idOperation as SimulatedObjectChange['idOperation']) ?? 'Unknown',
      inputState: (co.inputState as SimulatedObjectChange['inputState']) ?? 'Unknown',
      outputState: (co.outputState as SimulatedObjectChange['outputState']) ?? 'Unknown',
      inputOwner: normalizeSdkOwner(co.inputOwner),
      outputOwner: normalizeSdkOwner(co.outputOwner),
    };
  });
}

const MAX_MISSING_OBJECT_TYPE_LOOKUPS = 40;

function normalizeLookupObjectId(raw: string): string | null {
  const clean = raw.trim().toLowerCase();
  if (!/^0x[0-9a-f]{1,64}$/.test(clean)) return null;
  return `0x${clean.slice(2).padStart(64, '0')}`;
}

function isExitedOrDeletedObjectChange(oc: SimulatedObjectChange): boolean {
  if (oc.inputState !== 'Exists') return false;
  if (oc.idOperation === 'Deleted' || oc.outputState === 'DoesNotExist') return true;
  const outOwner = oc.outputOwner;
  const inOwner = oc.inputOwner;
  if (!outOwner) {
    return Boolean(inOwner && (inOwner.kind === 'AddressOwner' || inOwner.kind === 'ConsensusAddressOwner'));
  }
  if (outOwner.kind === 'ObjectOwner' || outOwner.kind === 'Shared' || outOwner.kind === 'Immutable') {
    return true;
  }
  if (
    inOwner &&
    (inOwner.kind === 'AddressOwner' || inOwner.kind === 'ConsensusAddressOwner') &&
    (outOwner.kind === 'AddressOwner' || outOwner.kind === 'ConsensusAddressOwner')
  ) {
    const inAddr = inOwner.address ? normalizeLookupObjectId(inOwner.address) : null;
    const outAddr = outOwner.address ? normalizeLookupObjectId(outOwner.address) : null;
    return inAddr !== outAddr;
  }
  return false;
}

export function findMissingExitedObjectIds(
  objectChanges: readonly SimulatedObjectChange[],
  maxIds = MAX_MISSING_OBJECT_TYPE_LOOKUPS,
): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  const cap = Math.max(0, Math.floor(maxIds));
  if (cap === 0) return out;
  for (const oc of objectChanges) {
    if (oc.objectType.trim().length > 0) continue;
    if (!isExitedOrDeletedObjectChange(oc)) continue;
    const norm = normalizeLookupObjectId(oc.objectId);
    if (!norm || seen.has(norm)) continue;
    seen.add(norm);
    out.push(norm);
    if (out.length >= cap) break;
  }
  return out;
}

export function applyResolvedObjectTypes(
  objectChanges: readonly SimulatedObjectChange[],
  rawObjectTypes: Readonly<Record<string, string>> | undefined,
  resolvedById: ReadonlyMap<string, string>,
): { objectTypes?: Record<string, string>; objectChanges: SimulatedObjectChange[] } {
  const normalizedResolved = new Map<string, string>();
  for (const [id, typeRepr] of resolvedById.entries()) {
    const norm = normalizeLookupObjectId(id);
    const cleanType = typeRepr.trim();
    if (norm && cleanType) normalizedResolved.set(norm, cleanType);
  }
  const mergedTypes: Record<string, string> = rawObjectTypes && typeof rawObjectTypes === 'object' ? { ...rawObjectTypes } : {};
  const nextChanges = objectChanges.map((oc) => {
    if (oc.objectType.trim().length > 0) return oc;
    const norm = normalizeLookupObjectId(oc.objectId);
    const found = norm ? normalizedResolved.get(norm) : undefined;
    if (!found) return oc;
    mergedTypes[oc.objectId] = found;
    return { ...oc, objectType: found };
  });
  const hasTypes = Object.keys(mergedTypes).length > 0 || (rawObjectTypes !== undefined && typeof rawObjectTypes === 'object');
  return {
    ...(hasTypes ? { objectTypes: mergedTypes } : {}),
    objectChanges: nextChanges,
  };
}

export interface TransportNodeHealth {
  readonly id: string;
  readonly kind: 'graphql' | 'grpc';
  readonly network: SuiNetwork;
  readonly url: string;
  readonly healthy: boolean;
  readonly ewmaLatencyMs: number;
  readonly totalRequests: number;
  readonly totalErrors: number;
  readonly consecutiveErrors: number;
  readonly cooldownUntilMs: number;
  readonly lastError?: string;
}

export interface TransportQueryOptions {
  timeoutMs?: number;
  maxRetries?: number;
  signal?: AbortSignal;
}

interface InternalNode {
  id: string;
  kind: 'graphql' | 'grpc';
  network: SuiNetwork;
  url: string;
  healthy: boolean;
  ewmaLatencyMs: number;
  totalRequests: number;
  totalErrors: number;
  consecutiveErrors: number;
  cooldownUntilMs: number;
  lastError?: string;
}

const FAILURE_THRESHOLD = 3;
const COOLDOWN_MS = 25_000;
const MAX_GRAPHQL_CONCURRENCY = 4;

class AsyncSemaphore {
  private active = 0;
  private readonly waiters: Array<() => void> = [];
  constructor(private readonly maxConcurrent: number) {}
  async acquire(): Promise<void> {
    if (this.active < this.maxConcurrent) {
      this.active += 1;
      return;
    }
    await new Promise<void>((resolve) => {
      this.waiters.push(() => {
        this.active += 1;
        resolve();
      });
    });
  }
  release(): void {
    this.active = Math.max(0, this.active - 1);
    const next = this.waiters.shift();
    if (next) next();
  }
}

const graphqlSemaphore = new AsyncSemaphore(MAX_GRAPHQL_CONCURRENCY);
const inflightGraphqlPosts = new Map<
  string,
  Promise<{ data: unknown; latencyMs: number; endpointUrl: string; errors?: Array<{ message?: string }> }>
>();

export function assertValidHttpsEndpoint(
  rawUrl: string,
  options: { requireAllowlist?: boolean } = {},
): string {
  const parsed = new URL(rawUrl.trim());
  if (parsed.protocol !== 'https:') {
    throw new Error(`Disallowed endpoint protocol: ${parsed.protocol}`);
  }
  if (parsed.username || parsed.password) {
    throw new Error('Embedded credentials disallowed in endpoint URL');
  }
  if (parsed.hostname.endsWith('.') || /^(\d{1,3}\.){3}\d{1,3}$|^\[.*\]$/.test(parsed.hostname)) {
    throw new Error(`Disallowed IP literal host: ${parsed.hostname}`);
  }
  if (
    options.requireAllowlist !== false &&
    !ALLOWED_EXTERNAL_HOSTS.includes(parsed.hostname as (typeof ALLOWED_EXTERNAL_HOSTS)[number])
  ) {
    throw new Error(`Endpoint host outside strict allowlist: ${parsed.hostname}`);
  }
  return rawUrl.trim();
}

function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(signal.reason instanceof Error ? signal.reason : new Error('Aborted'));
      return;
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(signal?.reason instanceof Error ? signal.reason : new Error('Aborted'));
    };
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

function isRetryableStatus(status: number): boolean {
  return status === 408 || status === 429 || (status >= 500 && status <= 599);
}

export class SuiTransportPool {
  private readonly nodes: InternalNode[] = [];
  private readonly gqlClients = new Map<string, SuiGraphQLClient>();
  private readonly grpcClients = new Map<string, SuiGrpcClient>();
  private customGraphqlUrls: Partial<Record<SuiNetwork, string>> = {};
  private customGrpcUrls: Partial<Record<SuiNetwork, string>> = {};

  constructor(options?: {
    customMainnetGraphql?: string;
    customTestnetGraphql?: string;
  }) {
    for (const url of SUI_GRAPHQL_ENDPOINTS.mainnet) {
      this.registerNode('graphql', 'mainnet', url);
    }
    for (const url of SUI_GRAPHQL_ENDPOINTS.testnet) {
      this.registerNode('graphql', 'testnet', url);
    }
    for (const url of SUI_GRPC_ENDPOINTS.mainnet) {
      this.registerNode('grpc', 'mainnet', url);
    }
    for (const url of SUI_GRPC_ENDPOINTS.testnet) {
      this.registerNode('grpc', 'testnet', url);
    }

    if (options?.customMainnetGraphql) {
      this.setCustomGraphqlEndpoint('mainnet', options.customMainnetGraphql);
    }
    if (options?.customTestnetGraphql) {
      this.setCustomGraphqlEndpoint('testnet', options.customTestnetGraphql);
    }
  }

  private registerNode(kind: 'graphql' | 'grpc', network: SuiNetwork, url: string): void {
    const clean = assertValidHttpsEndpoint(url, { requireAllowlist: false });
    const id = `${kind}:${network}:${clean}`;
    if (!this.nodes.some((n) => n.id === id)) {
      this.nodes.push({
        id,
        kind,
        network,
        url: clean,
        healthy: true,
        ewmaLatencyMs: 180,
        totalRequests: 0,
        totalErrors: 0,
        consecutiveErrors: 0,
        cooldownUntilMs: 0,
      });
    }
  }

  setCustomGraphqlEndpoint(network: SuiNetwork, rawUrl: string | null): void {
    if (!rawUrl || !rawUrl.trim()) {
      delete this.customGraphqlUrls[network];
      return;
    }
    const clean = assertValidHttpsEndpoint(rawUrl, { requireAllowlist: false });
    this.customGraphqlUrls[network] = clean;
    this.registerNode('graphql', network, clean);
  }

  setCustomGrpcEndpoint(network: SuiNetwork, rawUrl: string | null): void {
    if (!rawUrl || !rawUrl.trim()) {
      delete this.customGrpcUrls[network];
      return;
    }
    const clean = assertValidHttpsEndpoint(rawUrl, { requireAllowlist: false });
    this.customGrpcUrls[network] = clean;
    this.registerNode('grpc', network, clean);
  }

  getActiveGraphqlUrl(network: SuiNetwork): string {
    const override = this.customGraphqlUrls[network];
    if (override) return override;
    const ranked = this.getRankedNodes('graphql', network);
    return ranked[0]?.url ?? SUI_GRAPHQL_ENDPOINTS[network][0];
  }

  getActiveGrpcUrl(network: SuiNetwork): string {
    const override = this.customGrpcUrls[network];
    if (override) return override;
    const ranked = this.getRankedNodes('grpc', network);
    return ranked[0]?.url ?? SUI_GRPC_ENDPOINTS[network][0];
  }

  getGraphQLClient(network: SuiNetwork): SuiGraphQLClient {
    const url = this.getActiveGraphqlUrl(network);
    const key = `${network}:${url}`;
    let client = this.gqlClients.get(key);
    if (!client) {
      client = new SuiGraphQLClient({ url, network });
      this.gqlClients.set(key, client);
    }
    return client;
  }

  getGrpcClient(network: SuiNetwork): SuiGrpcClient {
    const baseUrl = this.getActiveGrpcUrl(network);
    const key = `${network}:${baseUrl}`;
    let client = this.grpcClients.get(key);
    if (!client) {
      client = new SuiGrpcClient({ network, baseUrl });
      this.grpcClients.set(key, client);
    }
    return client;
  }

  private getRankedNodes(kind: 'graphql' | 'grpc', network: SuiNetwork): InternalNode[] {
    const now = Date.now();
    const matching = this.nodes.filter((n) => n.kind === kind && n.network === network);
    for (const n of matching) {
      if (!n.healthy && now >= n.cooldownUntilMs) {
        n.healthy = true;
        n.consecutiveErrors = 0;
      }
    }
    const healthy = matching.filter((n) => n.healthy);
    const pool = healthy.length > 0 ? healthy : matching;
    const overrideUrl = kind === 'graphql' ? this.customGraphqlUrls[network] : this.customGrpcUrls[network];
    return [...pool].sort((a, b) => {
      if (overrideUrl && a.url === overrideUrl) return -1;
      if (overrideUrl && b.url === overrideUrl) return 1;
      return a.ewmaLatencyMs - b.ewmaLatencyMs;
    });
  }

  private recordSuccess(node: InternalNode, latencyMs: number): void {
    node.totalRequests += 1;
    node.consecutiveErrors = 0;
    node.healthy = true;
    node.lastError = undefined;
    node.ewmaLatencyMs = Number((node.ewmaLatencyMs * 0.72 + Math.max(1, latencyMs) * 0.28).toFixed(1));
  }

  private recordFailure(node: InternalNode, errMsg: string): void {
    node.totalRequests += 1;
    node.totalErrors += 1;
    node.consecutiveErrors += 1;
    node.lastError = errMsg.slice(0, 140);
    if (node.consecutiveErrors >= FAILURE_THRESHOLD) {
      node.healthy = false;
      node.cooldownUntilMs = Date.now() + COOLDOWN_MS;
    }
  }

  async graphql<T>(
    network: SuiNetwork,
    query: string,
    variables: Record<string, unknown> = {},
    options: TransportQueryOptions = {},
  ): Promise<{ data: T; latencyMs: number; endpointUrl: string; errors?: Array<{ message?: string }> }> {
    const canCoalesce = !options.signal;
    const customUrl = this.customGraphqlUrls[network] ?? '';
    const coalesceKey = canCoalesce ? `${network}|${customUrl}|${query}|${JSON.stringify(variables)}` : '';
    if (canCoalesce) {
      const existing = inflightGraphqlPosts.get(coalesceKey);
      if (existing) return existing as Promise<{ data: T; latencyMs: number; endpointUrl: string; errors?: Array<{ message?: string }> }>;
    }

    const execute = async (): Promise<{ data: T; latencyMs: number; endpointUrl: string; errors?: Array<{ message?: string }> }> => {
      await graphqlSemaphore.acquire();
      try {
        return await this.graphqlUncoalesced<T>(network, query, variables, options);
      } finally {
        graphqlSemaphore.release();
      }
    };

    if (!canCoalesce) {
      return execute();
    }
    const promise = execute().finally(() => {
      inflightGraphqlPosts.delete(coalesceKey);
    });
    inflightGraphqlPosts.set(coalesceKey, promise as Promise<{ data: unknown; latencyMs: number; endpointUrl: string; errors?: Array<{ message?: string }> }>);
    return promise;
  }

  private async graphqlUncoalesced<T>(
    network: SuiNetwork,
    query: string,
    variables: Record<string, unknown> = {},
    options: TransportQueryOptions = {},
  ): Promise<{ data: T; latencyMs: number; endpointUrl: string; errors?: Array<{ message?: string }> }> {
    const timeoutMs = options.timeoutMs ?? 9000;
    const maxRetries = Math.max(0, Math.min(3, options.maxRetries ?? 2));
    const candidates = this.getRankedNodes('graphql', network);
    let lastError: Error = new Error(`No Sui GraphQL endpoints configured for ${network}`);

    for (let attempt = 0; attempt <= maxRetries; attempt += 1) {
      const node = candidates[attempt % Math.max(1, candidates.length)];
      if (!node) break;

      const controller = new AbortController();
      const timer = setTimeout(
        () => controller.abort(new Error(`Sui GraphQL timed out after ${timeoutMs}ms`)),
        timeoutMs,
      );
      const onUserAbort = () =>
        controller.abort(options.signal?.reason instanceof Error ? options.signal.reason : new Error('Aborted'));
      if (options.signal) {
        if (options.signal.aborted) {
          clearTimeout(timer);
          throw options.signal.reason instanceof Error ? options.signal.reason : new Error('Aborted');
        }
        options.signal.addEventListener('abort', onUserAbort, { once: true });
      }

      const started = Date.now();
      try {
        const res = await fetch(node.url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ query, variables }),
          redirect: 'error',
          signal: controller.signal,
        });
        if (!res.ok) {
          const err = new Error(`Sui GraphQL HTTP ${res.status}`);
          this.recordFailure(node, err.message);
          lastError = err;
          if (isRetryableStatus(res.status) && attempt < maxRetries) {
            await sleep(Math.round(160 * 2 ** attempt + Math.random() * 140), options.signal);
            continue;
          }
          throw err;
        }
        const json = (await res.json()) as { data?: T; errors?: Array<{ message?: string }> };
        if (json.errors?.length && !json.data) {
          const msg = json.errors[0]?.message ?? 'Sui GraphQL query error';
          throw new Error(msg);
        }
        const latencyMs = Math.max(1, Date.now() - started);
        this.recordSuccess(node, latencyMs);
        return {
          data: json.data as T,
          latencyMs,
          endpointUrl: node.url,
          ...(json.errors?.length ? { errors: json.errors } : {}),
        };
      } catch (err) {
        const e = err instanceof Error ? err : new Error(String(err));
        lastError = e;
        if (options.signal?.aborted) throw e;
        this.recordFailure(node, e.message);
        if (attempt < maxRetries) {
          await sleep(Math.round(180 * 2 ** attempt + Math.random() * 120), options.signal);
          continue;
        }
      } finally {
        clearTimeout(timer);
        options.signal?.removeEventListener('abort', onUserAbort);
      }
    }

    throw lastError;
  }

  private async lookupObjectTypesByIds(
    network: SuiNetwork,
    objectIds: readonly string[],
    transport: 'graphql' | 'grpc',
  ): Promise<Map<string, string>> {
    const out = new Map<string, string>();
    if (objectIds.length === 0) return out;
    const bounded = objectIds.slice(0, MAX_MISSING_OBJECT_TYPE_LOOKUPS);
    try {
      if (transport === 'graphql') {
        const query = `query MissingObjectTypes($keys: [ObjectKey!]!) {
          multiGetObjects(keys: $keys) {
            address
            asMoveObject {
              contents {
                type { repr }
              }
            }
          }
        }`;
        const res = await this.graphql<{
          multiGetObjects?: Array<{
            address?: string;
            asMoveObject?: { contents?: { type?: { repr?: string } } | null } | null;
          } | null>;
        }>(network, query, { keys: bounded.map((address) => ({ address })) }, { timeoutMs: 4000, maxRetries: 0 });
        for (const node of res.data?.multiGetObjects ?? []) {
          const norm = node?.address ? normalizeLookupObjectId(node.address) : null;
          const typeRepr = node?.asMoveObject?.contents?.type?.repr?.trim();
          if (norm && typeRepr) out.set(norm, typeRepr);
        }
      } else {
        const grpc = this.getGrpcClient(network);
        const res = await grpc.getObjects({
          objectIds: [...bounded],
          signal: AbortSignal.timeout(4000),
        });
        for (const obj of res.objects ?? []) {
          if (!obj || obj instanceof Error) continue;
          const typed = obj as { objectId?: string; type?: string };
          const norm = typed.objectId ? normalizeLookupObjectId(typed.objectId) : null;
          const typeRepr = typeof typed.type === 'string' ? typed.type.trim() : '';
          if (norm && typeRepr) out.set(norm, typeRepr);
        }
      }
    } catch {
      // Leave missing types unresolved so downstream firewalls fail closed.
    }
    return out;
  }

  private async enrichSimulatedObjectTypes(
    network: SuiNetwork,
    rawObjectTypes: Record<string, string> | undefined,
    objectChanges: SimulatedObjectChange[],
    transport: 'graphql' | 'grpc',
  ): Promise<{ objectTypes?: Record<string, string>; objectChanges: SimulatedObjectChange[] }> {
    const missingIds = findMissingExitedObjectIds(objectChanges, MAX_MISSING_OBJECT_TYPE_LOOKUPS);
    if (missingIds.length === 0) {
      return {
        ...(rawObjectTypes && typeof rawObjectTypes === 'object' ? { objectTypes: rawObjectTypes } : {}),
        objectChanges,
      };
    }
    const resolved = await this.lookupObjectTypesByIds(network, missingIds, transport);
    if (resolved.size === 0) {
      return {
        ...(rawObjectTypes && typeof rawObjectTypes === 'object' ? { objectTypes: rawObjectTypes } : {}),
        objectChanges,
      };
    }
    return applyResolvedObjectTypes(objectChanges, rawObjectTypes, resolved);
  }

  /**
   * Simulates raw BCS transaction bytes against Sui GraphQL (`simulateTransaction`).
   */
  async simulateRawTransaction(
    network: SuiNetwork,
    txBytes: Uint8Array,
  ): Promise<{
    success: boolean;
    error?: string;
    gasComputationMist: string;
    gasStorageMist: string;
    gasRebateMist: string;
    netGasMist: string;
    balanceChanges: Array<{ owner: string; coinType: string; amount: string }>;
    objectTypes?: Record<string, string>;
    objectChanges?: SimulatedObjectChange[];
    latencyMs: number;
  }> {
    const started = Date.now();
    try {
      const client = this.getGraphQLClient(network);
      const sim = await client.simulateTransaction({
        transaction: txBytes,
        include: { effects: true, balanceChanges: true, objectTypes: true },
      });
      const txData = sim.$kind === 'Transaction' ? sim.Transaction : sim.FailedTransaction;
      const gas = txData.effects?.gasUsed;
      const comp = BigInt(gas?.computationCost ?? '0');
      const stor = BigInt(gas?.storageCost ?? '0');
      const reb = BigInt(gas?.storageRebate ?? '0');
      const success = sim.$kind === 'Transaction' && txData.effects?.status.success !== false;
      const rawObjectTypes = (txData as { objectTypes?: Record<string, string> }).objectTypes;
      const rawObjectChanges = extractSimulatedObjectChanges(txData.effects?.changedObjects, rawObjectTypes);
      const enriched = await this.enrichSimulatedObjectTypes(network, rawObjectTypes, rawObjectChanges, 'graphql');

      return {
        success,
        error: success ? undefined : (txData.effects?.status.error?.message ?? 'simulation_failed'),
        gasComputationMist: comp.toString(),
        gasStorageMist: stor.toString(),
        gasRebateMist: reb.toString(),
        netGasMist: (comp + stor - reb).toString(),
        balanceChanges: (txData.balanceChanges ?? []).map((bc) => ({
          owner: bc.address,
          coinType: bc.coinType,
          amount: bc.amount,
        })),
        ...(enriched.objectTypes ? { objectTypes: enriched.objectTypes } : {}),
        objectChanges: enriched.objectChanges,
        latencyMs: Math.max(1, Date.now() - started),
      };
    } catch {
      // Cross-transport failover: official binary gRPC-Web (`fullnode.{mainnet,testnet}.sui.io:443`)
      const grpc = this.getGrpcClient(network);
      const sim = await grpc.simulateTransaction({
        transaction: txBytes,
        include: { effects: true, balanceChanges: true, objectTypes: true },
      });
      const txData = sim.$kind === 'Transaction' ? sim.Transaction : sim.FailedTransaction;
      const gas = txData.effects?.gasUsed;
      const comp = BigInt(gas?.computationCost ?? '0');
      const stor = BigInt(gas?.storageCost ?? '0');
      const reb = BigInt(gas?.storageRebate ?? '0');
      const success = sim.$kind === 'Transaction' && txData.effects?.status.success !== false;
      const rawObjectTypes = (txData as { objectTypes?: Record<string, string> }).objectTypes;
      const rawObjectChanges = extractSimulatedObjectChanges(txData.effects?.changedObjects, rawObjectTypes);
      const enriched = await this.enrichSimulatedObjectTypes(network, rawObjectTypes, rawObjectChanges, 'grpc');

      return {
        success,
        error: success ? undefined : (txData.effects?.status.error?.message ?? 'simulation_failed'),
        gasComputationMist: comp.toString(),
        gasStorageMist: stor.toString(),
        gasRebateMist: reb.toString(),
        netGasMist: (comp + stor - reb).toString(),
        balanceChanges: (txData.balanceChanges ?? []).map((bc) => ({
          owner: bc.address,
          coinType: bc.coinType,
          amount: bc.amount,
        })),
        ...(enriched.objectTypes ? { objectTypes: enriched.objectTypes } : {}),
        objectChanges: enriched.objectChanges,
        latencyMs: Math.max(1, Date.now() - started),
      };
    }
  }

  /**
   * Polls Sui GraphQL until a submitted digest reaches indexed finality (`SUCCESS` / `FAILURE`).
   */
  async waitForTxFinality(
    network: SuiNetwork,
    digest: string,
    timeoutMs = 20_000,
    signal?: AbortSignal,
  ): Promise<{ status: 'SUCCESS' | 'FAILURE' | 'PENDING'; checkpoint: number | null; error?: string }> {
    const deadline = Date.now() + timeoutMs;
    const clean = digest.trim();
    const q = `query TxFinal($d: String!) {
      transaction(digest: $d) {
        effects {
          status
          executionError { message }
          checkpoint { sequenceNumber }
        }
      }
    }`;

    while (Date.now() <= deadline) {
      if (signal?.aborted) break;
      try {
        const res = await this.graphql<{
          transaction?: {
            effects?: {
              status?: string;
              executionError?: { message?: string } | null;
              checkpoint?: { sequenceNumber?: number } | null;
            };
          } | null;
        }>(network, q, { d: clean }, { timeoutMs: 5000, maxRetries: 1, signal });

        const eff = res.data?.transaction?.effects;
        const st = eff?.status?.toUpperCase();
        if (st === 'SUCCESS') {
          return { status: 'SUCCESS', checkpoint: eff?.checkpoint?.sequenceNumber ?? null };
        }
        if (st === 'FAILURE') {
          return {
            status: 'FAILURE',
            checkpoint: eff?.checkpoint?.sequenceNumber ?? null,
            error: eff?.executionError?.message ?? 'Transaction failed on-chain.',
          };
        }
      } catch {
        // Keep polling until deadline
      }
      await sleep(1100, signal);
    }

    return { status: 'PENDING', checkpoint: null };
  }

  /**
   * 3-tier Mainnet balance read failover:
   *   1. Sui GraphQL (`graphql.mainnet.sui.io/graphql`)
   *   2. Binary gRPC-Web (`fullnode.mainnet.sui.io:443`)
   *   3. Official Mysten fullnode JSON-RPC fallback (dead `mainnet.suiet.app` 521 removed)
   */
  async fetchBalanceWithFailover(
    network: SuiNetwork,
    owner: string,
    coinType: string,
  ): Promise<{ totalBalance: string; coinBalance: string; addressBalance: string; source: 'graphql' | 'grpc' | 'jsonrpc_backup' }> {
    try {
      const q = `query Bal($owner: SuiAddress!, $ct: String!) {
        address(address: $owner) {
          balance(coinType: $ct) { totalBalance coinBalance addressBalance }
        }
      }`;
      const res = await this.graphql<{
        address?: { balance?: { totalBalance?: string; coinBalance?: string; addressBalance?: string } | null } | null;
      }>(network, q, { owner, ct: coinType }, { timeoutMs: 6000, maxRetries: 1 });
      const b = res.data?.address?.balance;
      if (b && typeof b.totalBalance === 'string') {
        const total = b.totalBalance;
        const addr = typeof b.addressBalance === 'string' ? b.addressBalance : '0';
        const coin = typeof b.coinBalance === 'string' ? b.coinBalance : (BigInt(total) >= BigInt(addr) ? (BigInt(total) - BigInt(addr)).toString() : total);
        return { totalBalance: total, coinBalance: coin, addressBalance: addr, source: 'graphql' };
      }
    } catch {
      // Fail over to binary gRPC-Web below
    }

    try {
      const grpc = this.getGrpcClient(network);
      const list = await grpc.listBalances({ owner });
      const target = coinType.toLowerCase();
      const hit = (list.balances ?? []).find((b) => String(b.coinType).toLowerCase() === target || (target.endsWith('::sui::sui') && String(b.coinType).toLowerCase().endsWith('::sui::sui')));
      if (hit) {
        return {
          totalBalance: String(hit.balance ?? '0'),
          coinBalance: String(hit.coinBalance ?? '0'),
          addressBalance: String(hit.addressBalance ?? '0'),
          source: 'grpc',
        };
      }
      return { totalBalance: '0', coinBalance: '0', addressBalance: '0', source: 'grpc' };
    } catch {
      // Dead `mainnet.suiet.app` (HTTP 521) removed; fall back to official Mysten fullnode JSON-RPC
    }

    const rpcUrl = network === 'mainnet' ? 'https://fullnode.mainnet.sui.io:443' : 'https://fullnode.testnet.sui.io:443';
    const res = await fetch(rpcUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'suix_getBalance', params: [owner, coinType] }),
      signal: AbortSignal.timeout(6000),
    });
    if (res.ok) {
      const j = (await res.json()) as {
        result?: { totalBalance?: string; fundsInAddressBalance?: string };
      };
      if (j.result && typeof j.result.totalBalance === 'string') {
        const total = j.result.totalBalance;
        const addr = typeof j.result.fundsInAddressBalance === 'string' ? j.result.fundsInAddressBalance : '0';
        const coin = BigInt(total) >= BigInt(addr) ? (BigInt(total) - BigInt(addr)).toString() : total;
        return { totalBalance: total, coinBalance: coin, addressBalance: addr, source: 'jsonrpc_backup' };
      }
    }
    throw new Error(`All balance transports failed for ${network}`);
  }

  getHealthSnapshot(): TransportNodeHealth[] {
    const now = Date.now();
    return this.nodes.map((n) => ({
      id: n.id,
      kind: n.kind,
      network: n.network,
      url: n.url,
      healthy: n.healthy || now >= n.cooldownUntilMs,
      ewmaLatencyMs: n.ewmaLatencyMs,
      totalRequests: n.totalRequests,
      totalErrors: n.totalErrors,
      consecutiveErrors: n.consecutiveErrors,
      cooldownUntilMs: n.cooldownUntilMs,
      lastError: n.lastError,
    }));
  }
}

export const sharedSuiTransport = new SuiTransportPool();
