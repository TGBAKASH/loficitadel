import { BlobIdSchema } from '@lofi-citadel/shared-types';
import { WalrusNodePool } from './nodePool.js';

/**
 * Hardened Walrus HTTP Client (`PUT /v1/blobs`, `GET /v1/blobs/:id`)
 * with strict base64url Blob ID validation, epoch bounds, streaming byte caps,
 * `redirect: 'error'`, AbortController timeouts, and automatic failover.
 */

export interface WalrusStoreResult {
  blobId: string;
  alreadyCertified: boolean;
  endEpoch: number;
  sizeBytes: number;
  endpointUsed: string;
}

export interface WalrusFetchResult {
  blobId: string;
  bytes: Uint8Array;
  contentType: string;
  endpointUsed: string;
  latencyMs: number;
}

export interface WalrusHttpOptions {
  network?: 'testnet' | 'mainnet';
  timeoutMs?: number;
  maxBytes?: number;
  pool?: WalrusNodePool;
}

async function readBoundedStream(res: Response, maxBytes: number): Promise<Uint8Array> {
  const contentLen = Number(res.headers.get('content-length') ?? '0');
  if (Number.isFinite(contentLen) && contentLen > maxBytes) {
    try { await res.body?.cancel(); } catch { /* ignore */ }
    throw new Error(`Blob exceeds ${maxBytes} byte cap.`);
  }
  if (!res.body) {
    const buf = new Uint8Array(await res.arrayBuffer());
    if (buf.byteLength > maxBytes) throw new Error(`Downloaded blob exceeds ${maxBytes} byte cap.`);
    return buf;
  }
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      if (!value) continue;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel();
        throw new Error(`Downloaded blob exceeds ${maxBytes} byte cap.`);
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const out = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return out;
}

export class WalrusHttpClient {
  private readonly network: 'testnet' | 'mainnet';
  private readonly timeoutMs: number;
  private readonly maxBytes: number;
  readonly pool: WalrusNodePool;

  constructor(options: WalrusHttpOptions = {}) {
    this.network = options.network ?? 'testnet';
    this.timeoutMs = options.timeoutMs ?? 12_000;
    this.maxBytes = options.maxBytes ?? 16 * 1024 * 1024;
    this.pool = options.pool ?? new WalrusNodePool();
  }

  async storeBlob(
    payload: Uint8Array,
    epochs = 5,
    contentType = 'application/octet-stream',
  ): Promise<WalrusStoreResult> {
    if (payload.byteLength === 0) throw new Error('Cannot store empty Walrus payload.');
    if (payload.byteLength > this.maxBytes) {
      throw new Error(`Payload exceeds ${this.maxBytes} byte safety cap.`);
    }
    if (!Number.isInteger(epochs) || epochs < 1 || epochs > 53) {
      throw new Error('Walrus storage epochs must be an integer between 1 and 53.');
    }

    const endpoints = this.pool.getRankedEndpoints(this.network, 'publisher');
    let lastError: unknown = new Error('No Walrus publishers configured.');

    for (const ep of endpoints) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), this.timeoutMs);
      const started = Date.now();
      try {
        const res = await fetch(`${ep.url}/v1/blobs?epochs=${encodeURIComponent(String(epochs))}`, {
          method: 'PUT',
          headers: { 'Content-Type': contentType },
          body: new Uint8Array(payload),
          signal: controller.signal,
          redirect: 'error',
        });
        if (!res.ok) {
          throw new Error(`Walrus publisher HTTP ${res.status}`);
        }
        const json = (await res.json()) as {
          newlyCreated?: { blobObject?: { blobId?: string; storage?: { endEpoch?: number } } };
          alreadyCertified?: { blobId?: string; endEpoch?: number };
        };
        const blobId =
          json.newlyCreated?.blobObject?.blobId ?? json.alreadyCertified?.blobId ?? '';
        const endEpoch =
          json.newlyCreated?.blobObject?.storage?.endEpoch ??
          json.alreadyCertified?.endEpoch ??
          epochs;
        if (!blobId) throw new Error('Missing blobId in Walrus response.');
        this.pool.recordSuccess(ep.id, Date.now() - started);
        return {
          blobId,
          alreadyCertified: Boolean(json.alreadyCertified),
          endEpoch,
          sizeBytes: payload.byteLength,
          endpointUsed: ep.url,
        };
      } catch (err) {
        this.pool.recordFailure(ep.id);
        lastError = err;
      } finally {
        clearTimeout(timer);
      }
    }
    throw lastError instanceof Error ? lastError : new Error(String(lastError));
  }

  async fetchBlob(blobId: string): Promise<WalrusFetchResult> {
    const parsed = BlobIdSchema.safeParse(blobId);
    if (!parsed.success) {
      throw new Error(`Invalid Walrus Blob ID rejected: ${blobId}`);
    }

    const endpoints = this.pool.getRankedEndpoints(this.network, 'aggregator');
    let lastError: unknown = new Error('No Walrus aggregators configured.');

    for (const ep of endpoints) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), this.timeoutMs);
      const started = Date.now();
      try {
        const res = await fetch(`${ep.url}/v1/blobs/${encodeURIComponent(parsed.data)}`, {
          method: 'GET',
          signal: controller.signal,
          redirect: 'error',
        });
        if (!res.ok) throw new Error(`Walrus aggregator HTTP ${res.status}`);
        const buf = await readBoundedStream(res, this.maxBytes);
        const latencyMs = Date.now() - started;
        this.pool.recordSuccess(ep.id, latencyMs);
        return {
          blobId: parsed.data,
          bytes: buf,
          contentType: res.headers.get('content-type') ?? 'application/octet-stream',
          endpointUsed: ep.url,
          latencyMs,
        };
      } catch (err) {
        this.pool.recordFailure(ep.id);
        lastError = err;
      } finally {
        clearTimeout(timer);
      }
    }
    throw lastError instanceof Error ? lastError : new Error(String(lastError));
  }
}
