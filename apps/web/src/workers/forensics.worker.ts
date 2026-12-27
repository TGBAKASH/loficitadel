import { layoutForceGraph3D } from '@lofi-citadel/math-physics';
import { analyzeNormalizedMoveModules } from '@lofi-citadel/sui-engine/move-analyzer';

/**
 * Dedicated Forensics Web Worker (`forensics.worker.ts`) with fail-safe error reporting.
 */

export type ForensicsWorkerRequest =
  | {
      id: string;
      kind: 'analyze_modules';
      payload: Parameters<typeof analyzeNormalizedMoveModules>[0];
    }
  | {
      id: string;
      kind: 'layout_graph';
      payload: {
        nodes: Array<{ id: string; mass?: number; radius?: number }>;
        edges: Array<{ source: string; target: string; weight?: number }>;
        iterations?: number;
      };
    };

self.onmessage = (event: MessageEvent<ForensicsWorkerRequest>) => {
  const msg = event.data;
  try {
    if (msg.kind === 'analyze_modules') {
      const result = analyzeNormalizedMoveModules(msg.payload);
      self.postMessage({ id: msg.id, ok: true, result });
      return;
    }
    if (msg.kind === 'layout_graph') {
      const map = layoutForceGraph3D(msg.payload.nodes, msg.payload.edges, {
        iterations: msg.payload.iterations ?? 95,
        seed: 42,
      });
      const positions = Object.fromEntries(map.entries());
      self.postMessage({ id: msg.id, ok: true, result: positions });
      return;
    }
    self.postMessage({ id: (msg as { id?: string }).id ?? '', ok: false, error: 'unknown_op' });
  } catch (err) {
    self.postMessage({
      id: msg?.id ?? '',
      ok: false,
      error: err instanceof Error ? err.message : 'forensics_worker_failed',
    });
  }
};
