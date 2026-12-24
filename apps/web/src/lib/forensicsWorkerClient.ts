import { layoutForceGraph3D } from '@lofi-citadel/math-physics';
import {
  analyzeNormalizedMoveModules,
  type MoveBytecodeAuditReport,
} from '@lofi-citadel/sui-engine';

/**
 * Promise-based client wrapper around `forensics.worker.ts` with automatic
 * synchronous main-thread fallback in non-Worker test environments.
 */

let workerInstance: Worker | null = null;
const pending = new Map<string, { resolve: (val: unknown) => void; reject: (err: unknown) => void }>();

function getWorker(): Worker | null {
  if (typeof window === 'undefined' || typeof Worker === 'undefined') return null;
  if (!workerInstance) {
    try {
      workerInstance = new Worker(new URL('../workers/forensics.worker.ts', import.meta.url), {
        type: 'module',
      });
      workerInstance.onmessage = (ev: MessageEvent<{ id: string; ok: boolean; result: unknown }>) => {
        const entry = pending.get(ev.data.id);
        if (!entry) return;
        pending.delete(ev.data.id);
        entry.resolve(ev.data.result);
      };
      workerInstance.onerror = () => {
        workerInstance = null;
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
    pending.set(id, {
      resolve: (v) => resolve(v as MoveBytecodeAuditReport),
      reject,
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
    pending.set(id, {
      resolve: (v) => resolve(v as Record<string, [number, number, number]>),
      reject,
    });
    w.postMessage({ id, kind: 'layout_graph', payload: { nodes, edges, iterations: 95 } });
  });
}
