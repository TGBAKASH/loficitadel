import type { SuiNetwork } from '../clients/dualNetwork.js';
import { sharedSuiTransport, type SuiTransportPool } from './suiTransportPool.js';

/**
 * 15ms Micro-Batching Sui GraphQL DataLoader (`graphqlBatcher.ts`).
 *
 * Coalesces concurrent UI/agent object & transaction reads into single
 * GraphQL `multiGetObjects`, `multiGetTransactions`, and aliased queries so
 * opening any dashboard screen never triggers dozens of duplicate HTTP calls.
 */

export interface BatchedObjectNode {
  readonly address: string;
  readonly version: number;
  readonly digest: string;
  readonly storageRebate: string;
  readonly ownerKind: string;
  readonly ownerAddress?: string;
  readonly typeRepr?: string;
  readonly json?: Record<string, unknown> | null;
}

export interface BatchedTxNode {
  readonly digest: string;
  readonly sender?: string;
  readonly status?: string;
  readonly timestamp?: string;
  readonly checkpoint?: number;
}

interface PendingItem<K, V> {
  key: K;
  resolve: (value: V | null) => void;
  reject: (err: unknown) => void;
}

const CHUNK_SIZE = 40;
const FLUSH_WINDOW_MS = 15;

export class SuiGraphqlBatcher {
  private readonly pool: SuiTransportPool;
  private readonly objectQueues = new Map<SuiNetwork, PendingItem<string, BatchedObjectNode>[]>();
  private readonly txQueues = new Map<SuiNetwork, PendingItem<string, BatchedTxNode>[]>();
  private readonly timers = new Map<string, ReturnType<typeof setTimeout>>();

  constructor(pool: SuiTransportPool = sharedSuiTransport) {
    this.pool = pool;
  }

  getObject(network: SuiNetwork, objectId: string): Promise<BatchedObjectNode | null> {
    const clean = objectId.trim().toLowerCase();
    return new Promise((resolve, reject) => {
      const q = this.objectQueues.get(network) ?? [];
      q.push({ key: clean, resolve, reject });
      this.objectQueues.set(network, q);
      this.scheduleFlush(`obj:${network}`, () => void this.flushObjects(network));
    });
  }

  async getObjects(network: SuiNetwork, objectIds: readonly string[]): Promise<Map<string, BatchedObjectNode>> {
    const unique = Array.from(new Set(objectIds.map((id) => id.trim().toLowerCase()).filter(Boolean)));
    const settled = await Promise.all(unique.map((id) => this.getObject(network, id)));
    const out = new Map<string, BatchedObjectNode>();
    unique.forEach((id, idx) => {
      const hit = settled[idx];
      if (hit) out.set(id, hit);
    });
    return out;
  }

  getTransaction(network: SuiNetwork, digest: string): Promise<BatchedTxNode | null> {
    const clean = digest.trim();
    return new Promise((resolve, reject) => {
      const q = this.txQueues.get(network) ?? [];
      q.push({ key: clean, resolve, reject });
      this.txQueues.set(network, q);
      this.scheduleFlush(`tx:${network}`, () => void this.flushTransactions(network));
    });
  }

  private scheduleFlush(timerKey: string, runner: () => void): void {
    if (this.timers.has(timerKey)) return;
    const t = setTimeout(() => {
      this.timers.delete(timerKey);
      runner();
    }, FLUSH_WINDOW_MS);
    this.timers.set(timerKey, t);
  }

  private async flushObjects(network: SuiNetwork): Promise<void> {
    const queue = this.objectQueues.get(network) ?? [];
    if (queue.length === 0) return;
    this.objectQueues.set(network, []);

    const byId = new Map<string, PendingItem<string, BatchedObjectNode>[]>();
    for (const item of queue) {
      const list = byId.get(item.key) ?? [];
      list.push(item);
      byId.set(item.key, list);
    }

    const keys = [...byId.keys()];
    for (let i = 0; i < keys.length; i += CHUNK_SIZE) {
      const chunk = keys.slice(i, i + CHUNK_SIZE);
      try {
        const res = await this.pool.graphql<{
          multiGetObjects?: Array<{
            address?: string;
            version?: number | string;
            digest?: string;
            storageRebate?: string | number | null;
            owner?: { __typename?: string; address?: { address?: string } };
            asMoveObject?: {
              contents?: {
                type?: { repr?: string };
                json?: Record<string, unknown> | null;
              };
            };
          } | null>;
        }>(
          network,
          `query MultiObj($keys: [ObjectKey!]!) {
            multiGetObjects(keys: $keys) {
              address
              version
              digest
              storageRebate
              owner {
                __typename
                ... on AddressOwner { address { address } }
                ... on ObjectOwner { address { address } }
              }
              asMoveObject {
                contents {
                  type { repr }
                  json
                }
              }
            }
          }`,
          { keys: chunk.map((address) => ({ address })) },
        );

        const foundMap = new Map<string, BatchedObjectNode>();
        for (const raw of res.data?.multiGetObjects ?? []) {
          if (!raw?.address) continue;
          const node: BatchedObjectNode = {
            address: raw.address,
            version: Number(raw.version ?? 0),
            digest: raw.digest ?? '',
            storageRebate: String(raw.storageRebate ?? '0'),
            ownerKind: raw.owner?.__typename ?? 'Unknown',
            ownerAddress: raw.owner?.address?.address,
            typeRepr: raw.asMoveObject?.contents?.type?.repr,
            json: raw.asMoveObject?.contents?.json ?? null,
          };
          foundMap.set(raw.address.toLowerCase(), node);
        }

        for (const k of chunk) {
          const hit = foundMap.get(k) ?? null;
          for (const p of byId.get(k) ?? []) p.resolve(hit);
        }
      } catch (err) {
        for (const k of chunk) {
          for (const p of byId.get(k) ?? []) p.reject(err);
        }
      }
    }
  }

  private async flushTransactions(network: SuiNetwork): Promise<void> {
    const queue = this.txQueues.get(network) ?? [];
    if (queue.length === 0) return;
    this.txQueues.set(network, []);

    const byDigest = new Map<string, PendingItem<string, BatchedTxNode>[]>();
    for (const item of queue) {
      const list = byDigest.get(item.key) ?? [];
      list.push(item);
      byDigest.set(item.key, list);
    }

    const keys = [...byDigest.keys()];
    for (let i = 0; i < keys.length; i += CHUNK_SIZE) {
      const chunk = keys.slice(i, i + CHUNK_SIZE);
      try {
        const res = await this.pool.graphql<{
          multiGetTransactions?: Array<{
            digest?: string;
            sender?: { address?: string };
            effects?: {
              status?: string;
              timestamp?: string;
              checkpoint?: { sequenceNumber?: number };
            };
          } | null>;
        }>(
          network,
          `query MultiTx($keys: [String!]!) {
            multiGetTransactions(keys: $keys) {
              digest
              sender { address }
              effects {
                status
                timestamp
                checkpoint { sequenceNumber }
              }
            }
          }`,
          { keys: chunk },
        );

        const foundMap = new Map<string, BatchedTxNode>();
        for (const raw of res.data?.multiGetTransactions ?? []) {
          if (!raw?.digest) continue;
          foundMap.set(raw.digest, {
            digest: raw.digest,
            sender: raw.sender?.address,
            status: raw.effects?.status,
            timestamp: raw.effects?.timestamp,
            checkpoint: raw.effects?.checkpoint?.sequenceNumber,
          });
        }

        for (const k of chunk) {
          const hit = foundMap.get(k) ?? null;
          for (const p of byDigest.get(k) ?? []) p.resolve(hit);
        }
      } catch (err) {
        for (const k of chunk) {
          for (const p of byDigest.get(k) ?? []) p.reject(err);
        }
      }
    }
  }
}

export const sharedSuiBatcher = new SuiGraphqlBatcher();
