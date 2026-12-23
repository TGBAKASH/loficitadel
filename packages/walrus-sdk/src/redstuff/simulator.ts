import {
  encodeRedStuff2D,
  recoverRedStuff2D,
  sha256Hex,
} from '@lofi-citadel/math-physics';
import type { RedStuffMatrix, SliverDescriptor } from '@lofi-citadel/shared-types';

/**
 * Real GF(2^8) 2D Red Stuff Erasure-Coding Simulator (`simulator.ts`).
 * Builds interactive sliver matrices matching the 3D Walrus Archive node rack.
 */

export interface SimulationOptions {
  dataRows?: number;
  dataCols?: number;
  parityRows?: number;
  parityCols?: number;
  offlineNodes?: number[];
}

export function simulateRedStuff(
  blobId: string,
  payloadBytes: Uint8Array,
  options: SimulationOptions = {},
): RedStuffMatrix {
  const started = performance.now();
  const dataRows = options.dataRows ?? 4;
  const dataCols = options.dataCols ?? 4;
  const parityRows = options.parityRows ?? 2;
  const parityCols = options.parityCols ?? 2;

  const grid = encodeRedStuff2D(payloadBytes, dataRows, dataCols, parityRows, parityCols);
  const offlineSet = new Set(options.offlineNodes ?? []);
  const recovery = recoverRedStuff2D(grid, offlineSet, payloadBytes);
  const totalNodes = grid.totalRows * grid.totalCols;

  const slivers: SliverDescriptor[] = [];
  for (let r = 0; r < grid.totalRows; r += 1) {
    for (let c = 0; c < grid.totalCols; c += 1) {
      const idx = r * grid.totalCols + c;
      const cell = grid.cells[idx]!;
      const isParityRow = r >= dataRows;
      const isParityCol = c >= dataCols;
      const axis = isParityRow && isParityCol
        ? 'parity'
        : isParityRow || isParityCol
          ? 'secondary'
          : 'primary';

      const angle = (c / grid.totalCols) * Math.PI * 2;
      const elev = ((r / Math.max(1, grid.totalRows - 1)) - 0.5) * 1.4;
      const rad = Math.sqrt(Math.max(0.1, 1 - elev * elev * 0.4));
      const isOffline = offlineSet.has(idx);

      slivers.push({
        index: idx,
        row: r,
        col: c,
        axis,
        nodeId: `walrus-node-${String(idx + 1).padStart(2, '0')}`,
        byteSize: cell.byteLength,
        checksumHex: sha256Hex(cell).slice(0, 16),
        status: isOffline ? (recovery.recoverable ? 'reconstructing' : 'offline') : 'online',
        radialVector: [
          Number((Math.cos(angle) * rad).toFixed(4)),
          Number(elev.toFixed(4)),
          Number((Math.sin(angle) * rad).toFixed(4)),
        ],
      });
    }
  }

  const dataCells = dataRows * dataCols;
  const elapsedMs = Math.max(0.1, Number((performance.now() - started).toFixed(2)));

  return {
    blobId,
    dataRows,
    dataCols,
    parityRows,
    parityCols,
    totalNodes,
    offlineNodes: [...offlineSet].sort((a, b) => a - b),
    recoverable: recovery.recoverable,
    redundancyRatio: Number((totalNodes / dataCells).toFixed(2)),
    reconstructedCount: recovery.reconstructedCells,
    originalByteSize: payloadBytes.byteLength,
    slivers,
    verifiedMatch: recovery.verifiedMatch,
    recoveryStepsMs: elapsedMs,
  };
}
