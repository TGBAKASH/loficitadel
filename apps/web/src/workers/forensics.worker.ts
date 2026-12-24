import { layoutForceGraph3D } from '@lofi-citadel/math-physics';
import { analyzeNormalizedMoveModules } from '@lofi-citadel/sui-engine';

/**
 * Dedicated Forensics Web Worker (`forensics.worker.ts`).
 * Executes CPU-intensive Move ABI risk tagging and 3D force-directed graph
 * layout off the main thread so WebGL2 and Canvas charts stay locked at 60fps.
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
  }
};
