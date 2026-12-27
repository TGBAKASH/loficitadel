import { layoutForceGraph3D } from '@lofi-citadel/math-physics';
import {
  analyzeNormalizedMoveModules,
  type MoveBytecodeAuditReport,
} from '@lofi-citadel/sui-engine/move-analyzer';

/**
 * Promise-based client wrapper around `forensics.worker.ts` with 15s timeouts,
 * `onerror` pending-map rejection, and automatic main-thread fallback.
 */

const WORKER_TIMEOUT_MS = 15_000;

let workerInstance: Worker | null = null;
const pending = new Map<
  string,
  {
    resolve: (val: unknown) => void;
    reject: (err: unknown) => void;
    timer: ReturnType<typeof setTimeout>;
  }
>();

function rejectAllPending(reason: Error): void {
  for (const [id, entry] of pending.entries()) {
    clearTimeout(entry.timer);
    pending.delete(id);
    entry.reject(reason);
  }
}

function getWorker(): Worker | null {
  if (typeof window === 'undefined' || typeof Worker === 'undefined') return null;
  if (!workerInstance) {
    try {
      workerInstance = new Worker(new URL('../workers/forensics.worker.ts', import.meta.url), {
        type: 'module',
      });
      workerInstance.onmessage = (
        ev: MessageEvent<{ id: string; ok: boolean; result?: unknown; error?: string }>,
      ) => {
        const entry = pending.get(ev.data.id);
        if (!entry) return;
        clearTimeout(entry.timer);
        pending.delete(ev.data.id);
        if (ev.data.ok) entry.resolve(ev.data.result);
        else entry.reject(new Error(ev.data.error ?? 'forensics_worker_error'));
      };
      workerInstance.onerror = (err) => {
        workerInstance = null;
        rejectAllPending(new Error(err.message || 'Forensics worker crashed'));
      };
    } catch {
      return null;
    }
  }
  return workerInstance;
}

export async function runMoveBytecodeAnalysisOffThread(
  input: Parameters<typeof analyzeNormalizedMoveModules>[0],
): Promise<MoveBytecodeAuditReport> {
  const w = getWorker();
  if (!w) return analyzeNormalizedMoveModules(input);
  const id = crypto.randomUUID();
  return new Promise<MoveBytecodeAuditReport>((resolve, reject) => {
    const timer = setTimeout(() => {
      pending.delete(id);
      reject(new Error('Forensics worker timed out.'));
    }, WORKER_TIMEOUT_MS);
    pending.set(id, {
      resolve: (v) => resolve(v as MoveBytecodeAuditReport),
      reject,
      timer,
    });
    w.postMessage({ id, kind: 'analyze_modules', payload: input });
  });
}

export async function runForceGraphLayoutOffThread(
  nodes: Array<{ id: string; mass?: number; radius?: number }>,
  edges: Array<{ source: string; target: string; weight?: number }>,
): Promise<Record<string, [number, number, number]>> {
  const w = getWorker();
  if (!w) {
    return Object.fromEntries(
      layoutForceGraph3D(nodes, edges, { iterations: 95, seed: 42 }).entries(),
    );
  }
  const id = crypto.randomUUID();
  return new Promise<Record<string, [number, number, number]>>((resolve, reject) => {
    const timer = setTimeout(() => {
      pending.delete(id);
      reject(new Error('Forensics worker timed out.'));
    }, WORKER_TIMEOUT_MS);
    pending.set(id, {
      resolve: (v) => resolve(v as Record<string, [number, number, number]>),
      reject,
      timer,
    });
    w.postMessage({ id, kind: 'layout_graph', payload: { nodes, edges, iterations: 95 } });
  });
}
