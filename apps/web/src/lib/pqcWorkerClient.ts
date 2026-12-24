import {
  generateMlDsa65Keypair,
  signAgentChain,
  verifyAgentChain,
  type ChainableAgentEntry,
  type ChainVerifyResult,
  type PqcSigningKeypair,
  type SignedAgentChainLink,
} from '@lofi-citadel/pqc-core';
import { simulateRedStuff } from '@lofi-citadel/walrus-sdk';
import type { RedStuffMatrix } from '@lofi-citadel/shared-types';

/**
 * Main-thread bridge for `pqc.worker.ts` with transparent Vitest/SSR synchronous fallback.
 */

let worker: Worker | null = null;
let nextId = 1;
const pending = new Map<
  number,
  { resolve: (v: unknown) => void; reject: (e: Error) => void; timer: ReturnType<typeof setTimeout> }
>();

let fallbackKp: PqcSigningKeypair | null = null;

function getPqcWorker(): Worker | null {
  if (typeof window === 'undefined' || typeof Worker === 'undefined') return null;
  if (worker) return worker;
  try {
    worker = new Worker(new URL('../workers/pqc.worker.ts', import.meta.url), {
      type: 'module',
    });
    worker.onmessage = (event: MessageEvent<{ id: number; ok: boolean; result?: unknown; error?: string }>) => {
      const msg = event.data;
      const entry = pending.get(msg.id);
      if (!entry) return;
      clearTimeout(entry.timer);
      pending.delete(msg.id);
      if (msg.ok) entry.resolve(msg.result);
      else entry.reject(new Error(msg.error ?? 'pqc_worker_error'));
    };
    worker.onerror = (ev) => {
      for (const [id, entry] of pending) {
        clearTimeout(entry.timer);
        pending.delete(id);
        entry.reject(new Error(ev.message || 'pqc_worker_crashed'));
      }
      worker = null;
    };
    return worker;
  } catch {
    return null;
  }
}

function callWorker<T>(op: string, payload: Record<string, unknown>, timeoutMs = 15_000): Promise<T> | null {
  const w = getPqcWorker();
  if (!w) return null;
  const id = nextId++;
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      pending.delete(id);
      reject(new Error(`PQC worker timed out after ${timeoutMs}ms (${op})`));
    }, timeoutMs);
    pending.set(id, {
      resolve: (v) => resolve(v as T),
      reject,
      timer,
    });
    w.postMessage({ id, op, ...payload });
  });
}

export async function signAgentChainOffThread<T extends ChainableAgentEntry>(
  entries: readonly T[],
): Promise<{
  publicKeyB64: string;
  links: Array<T & SignedAgentChainLink>;
  rootHashHex: string;
}> {
  const workerCall = callWorker<{
    publicKeyB64: string;
    links: Array<T & SignedAgentChainLink>;
    rootHashHex: string;
  }>('sign_agent_chain', { entries: [...entries] as ChainableAgentEntry[] });
  if (workerCall) {
    try {
      return await workerCall;
    } catch {
      // Fallback below
    }
  }
  if (!fallbackKp) fallbackKp = generateMlDsa65Keypair();
  return signAgentChain(entries, fallbackKp);
}

export async function verifyAgentChainOffThread(
  links: ReadonlyArray<ChainableAgentEntry & Partial<SignedAgentChainLink>>,
  expectedSignerPubKeyB64?: string,
): Promise<ChainVerifyResult> {
  const workerCall = callWorker<ChainVerifyResult>('verify_agent_chain', {
    links: [...links],
    expectedSignerPubKeyB64,
  });
  if (workerCall) {
    try {
      return await workerCall;
    } catch {
      // Fallback below
    }
  }
  return verifyAgentChain(links, expectedSignerPubKeyB64);
}

export async function simulateRedStuffOffThread(
  blobId: string,
  payloadBytes: Uint8Array,
  offlineNodes: number[],
): Promise<RedStuffMatrix> {
  const workerCall = callWorker<RedStuffMatrix>('simulate_redstuff', {
    blobId,
    payloadBytes,
    offlineNodes,
  });
  if (workerCall) {
    try {
      return await workerCall;
    } catch {
      // Fallback below
    }
  }
  return simulateRedStuff(blobId, payloadBytes, { offlineNodes });
}

export async function benchmarkPqcOffThread(payloadText: string): Promise<{
  mlDsa65: { valid: boolean; ms: number; sigBytes: number; pubBytes: number };
  slhDsa128f: { valid: boolean; ms: number; sigBytes: number; pubBytes: number };
}> {
  const workerCall = callWorker<{
    mlDsa65: { valid: boolean; ms: number; sigBytes: number; pubBytes: number };
    slhDsa128f: { valid: boolean; ms: number; sigBytes: number; pubBytes: number };
  }>('benchmark_and_sign_sample', { payloadText });
  if (workerCall) return workerCall;
  throw new Error('PQC benchmark requires Web Worker runtime.');
}
