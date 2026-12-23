/**
 * Authentic GF(2^8) Galois Field Arithmetic, Reed-Solomon Erasure Coding,
 * and 2D Red-Stuff-Style Row/Column Sliver Reconstruction (`galoisField256.ts`).
 *
 * Primitive polynomial: x^8 + x^4 + x^3 + x^2 + 1 (0x11d), generator alpha = 2.
 * Powers the live interactive Walrus Archive Red Stuff 3D node-crash simulator.
 */

const GF_PRIMITIVE = 0x11d;
const EXP_TABLE = new Uint8Array(512);
const LOG_TABLE = new Uint8Array(256);

(function initTables(): void {
  let x = 1;
  for (let i = 0; i < 255; i += 1) {
    EXP_TABLE[i] = x;
    EXP_TABLE[i + 255] = x;
    LOG_TABLE[x] = i;
    x <<= 1;
    if (x & 0x100) {
      x ^= GF_PRIMITIVE;
    }
  }
  LOG_TABLE[0] = 0;
})();

export function gfAdd(a: number, b: number): number {
  return (a ^ b) & 0xff;
}

export function gfSub(a: number, b: number): number {
  return (a ^ b) & 0xff;
}

export function gfMul(a: number, b: number): number {
  if (a === 0 || b === 0) return 0;
  const la = LOG_TABLE[a & 0xff] ?? 0;
  const lb = LOG_TABLE[b & 0xff] ?? 0;
  return EXP_TABLE[la + lb] ?? 0;
}

export function gfDiv(a: number, b: number): number {
  if (b === 0) throw new Error('GF(256) division by zero');
  if (a === 0) return 0;
  const la = LOG_TABLE[a & 0xff] ?? 0;
  const lb = LOG_TABLE[b & 0xff] ?? 0;
  return EXP_TABLE[(la + 255 - lb) % 255] ?? 0;
}

export function gfInv(a: number): number {
  if (a === 0) throw new Error('GF(256) zero has no multiplicative inverse');
  return EXP_TABLE[255 - (LOG_TABLE[a & 0xff] ?? 0)] ?? 1;
}

export function gfPow(a: number, n: number): number {
  if (n === 0) return 1;
  if (a === 0) return 0;
  const la = LOG_TABLE[a & 0xff] ?? 0;
  const exp = ((la * n) % 255 + 255) % 255;
  return EXP_TABLE[exp] ?? 0;
}

export function gfPolyEval(coeffs: Uint8Array, x: number): number {
  let result = 0;
  for (let i = coeffs.length - 1; i >= 0; i -= 1) {
    result = gfAdd(gfMul(result, x), coeffs[i] ?? 0);
  }
  return result;
}

/**
 * Constructs a systematic Cauchy-based encoding matrix of size (k + m) x k:
 *  - top k rows are the identity matrix (data shards kept verbatim)
 *  - bottom m rows are Cauchy parity rows: 1 / (x_i ^ y_j), guaranteeing EVERY
 *    k x k submatrix is invertible over GF(2^8)!
 */
export function buildSystematicCauchyMatrix(k: number, m: number): Uint8Array[] {
  if (k <= 0 || m <= 0 || k + m > 255) {
    throw new Error(`Invalid Reed-Solomon parameters: k=${k}, m=${m}`);
  }
  const rows: Uint8Array[] = [];
  for (let i = 0; i < k; i += 1) {
    const row = new Uint8Array(k);
    row[i] = 1;
    rows.push(row);
  }
  for (let p = 0; p < m; p += 1) {
    const row = new Uint8Array(k);
    const x = k + p;
    for (let j = 0; j < k; j += 1) {
      row[j] = gfInv(gfAdd(x, j));
    }
    rows.push(row);
  }
  return rows;
}

export function invertMatrixGF256(matrix: readonly Uint8Array[]): Uint8Array[] {
  const n = matrix.length;
  const aug: Uint8Array[] = matrix.map((r, i) => {
    const row = new Uint8Array(n * 2);
    for (let j = 0; j < n; j += 1) {
      row[j] = r[j] ?? 0;
    }
    row[n + i] = 1;
    return row;
  });

  for (let col = 0; col < n; col += 1) {
    let pivotRow = -1;
    for (let r = col; r < n; r += 1) {
      if ((aug[r]?.[col] ?? 0) !== 0) {
        pivotRow = r;
        break;
      }
    }
    if (pivotRow === -1) {
      throw new Error('GF(256) matrix is singular and cannot be inverted');
    }
    if (pivotRow !== col) {
      const tmp = aug[col]!;
      aug[col] = aug[pivotRow]!;
      aug[pivotRow] = tmp;
    }

    const pRow = aug[col]!;
    const pivotVal = pRow[col] ?? 1;
    const inv = gfInv(pivotVal);
    for (let c = 0; c < n * 2; c += 1) {
      pRow[c] = gfMul(pRow[c] ?? 0, inv);
    }

    for (let r = 0; r < n; r += 1) {
      if (r === col) continue;
      const row = aug[r]!;
      const factor = row[col] ?? 0;
      if (factor === 0) continue;
      for (let c = 0; c < n * 2; c += 1) {
        row[c] = gfSub(row[c] ?? 0, gfMul(factor, pRow[c] ?? 0));
      }
    }
  }

  return aug.map((r) => r.slice(n, n * 2));
}

export interface ReedSolomonResult {
  k: number;
  m: number;
  shardSize: number;
  originalLength: number;
  shards: Uint8Array[];
}

export function reedSolomonEncode(data: Uint8Array, k: number, m: number): ReedSolomonResult {
  const shardSize = Math.max(1, Math.ceil(data.length / k));
  const dataShards: Uint8Array[] = [];
  for (let i = 0; i < k; i += 1) {
    const shard = new Uint8Array(shardSize);
    const start = i * shardSize;
    const slice = data.subarray(start, Math.min(data.length, start + shardSize));
    shard.set(slice);
    dataShards.push(shard);
  }

  const matrix = buildSystematicCauchyMatrix(k, m);
  const parityShards: Uint8Array[] = [];
  for (let p = 0; p < m; p += 1) {
    const coeffRow = matrix[k + p]!;
    const parity = new Uint8Array(shardSize);
    for (let j = 0; j < k; j += 1) {
      const c = coeffRow[j] ?? 0;
      if (c === 0) continue;
      const src = dataShards[j]!;
      for (let b = 0; b < shardSize; b += 1) {
        parity[b] = gfAdd(parity[b] ?? 0, gfMul(c, src[b] ?? 0));
      }
    }
    parityShards.push(parity);
  }

  return {
    k,
    m,
    shardSize,
    originalLength: data.length,
    shards: [...dataShards, ...parityShards],
  };
}

export function reedSolomonDecode(
  availableShards: readonly (Uint8Array | null)[],
  k: number,
  m: number,
  originalLength: number,
): Uint8Array {
  if (availableShards.length !== k + m) {
    throw new Error(`Expected ${k + m} shard slots, received ${availableShards.length}`);
  }

  const chosenIndices: number[] = [];
  for (let i = 0; i < availableShards.length && chosenIndices.length < k; i += 1) {
    if (availableShards[i] !== null && availableShards[i] !== undefined) {
      chosenIndices.push(i);
    }
  }
  if (chosenIndices.length < k) {
    throw new Error(`Insufficient surviving shards: need ${k}, have ${chosenIndices.length}`);
  }

  const shardSize = availableShards[chosenIndices[0]!]!.length;
  const fullMatrix = buildSystematicCauchyMatrix(k, m);
  const subMatrix = chosenIndices.map((idx) => fullMatrix[idx]!);
  const inv = invertMatrixGF256(subMatrix);

  const recovered = new Uint8Array(k * shardSize);
  for (let r = 0; r < k; r += 1) {
    const invRow = inv[r]!;
    const dstOffset = r * shardSize;
    for (let j = 0; j < k; j += 1) {
      const coeff = invRow[j] ?? 0;
      if (coeff === 0) continue;
      const src = availableShards[chosenIndices[j]!]!;
      for (let b = 0; b < shardSize; b += 1) {
        recovered[dstOffset + b] = gfAdd(
          recovered[dstOffset + b] ?? 0,
          gfMul(coeff, src[b] ?? 0),
        );
      }
    }
  }

  return recovered.slice(0, originalLength);
}

export interface RedStuff2DGrid {
  dataRows: number;
  dataCols: number;
  parityRows: number;
  parityCols: number;
  totalRows: number;
  totalCols: number;
  cellSize: number;
  originalLength: number;
  /** Row-major grid of (dataRows + parityRows) * (dataCols + parityCols) slivers */
  cells: Uint8Array[];
}

export interface RedStuff2DRecoveryResult {
  recoverable: boolean;
  reconstructedCells: number;
  remainingMissing: number;
  data: Uint8Array;
  verifiedMatch: boolean;
  iterations: number;
}

/**
 * Encodes bytes into a true 2D Red-Stuff-style erasure matrix with both
 * row-wise and column-wise systematic Cauchy Reed-Solomon parity!
 */
export function encodeRedStuff2D(
  data: Uint8Array,
  dataRows = 4,
  dataCols = 4,
  parityRows = 2,
  parityCols = 2,
): RedStuff2DGrid {
  const totalDataCells = dataRows * dataCols;
  const cellSize = Math.max(1, Math.ceil(data.length / totalDataCells));
  const totalRows = dataRows + parityRows;
  const totalCols = dataCols + parityCols;
  const cells: Uint8Array[] = Array.from({ length: totalRows * totalCols }, () => new Uint8Array(cellSize));

  for (let r = 0; r < dataRows; r += 1) {
    for (let c = 0; c < dataCols; c += 1) {
      const idx = r * dataCols + c;
      const start = idx * cellSize;
      const slice = data.subarray(start, Math.min(data.length, start + cellSize));
      cells[r * totalCols + c]!.set(slice);
    }
  }

  // Row parity for data rows
  const rowMat = buildSystematicCauchyMatrix(dataCols, parityCols);
  for (let r = 0; r < dataRows; r += 1) {
    for (let p = 0; p < parityCols; p += 1) {
      const coeffRow = rowMat[dataCols + p]!;
      const out = cells[r * totalCols + dataCols + p]!;
      for (let c = 0; c < dataCols; c += 1) {
        const coef = coeffRow[c] ?? 0;
        const src = cells[r * totalCols + c]!;
        for (let b = 0; b < cellSize; b += 1) {
          out[b] = gfAdd(out[b] ?? 0, gfMul(coef, src[b] ?? 0));
        }
      }
    }
  }

  // Column parity across ALL columns (data + row-parity -> full 2D parity cross!)
  const colMat = buildSystematicCauchyMatrix(dataRows, parityRows);
  for (let c = 0; c < totalCols; c += 1) {
    for (let p = 0; p < parityRows; p += 1) {
      const coeffRow = colMat[dataRows + p]!;
      const out = cells[(dataRows + p) * totalCols + c]!;
      for (let r = 0; r < dataRows; r += 1) {
        const coef = coeffRow[r] ?? 0;
        const src = cells[r * totalCols + c]!;
        for (let b = 0; b < cellSize; b += 1) {
          out[b] = gfAdd(out[b] ?? 0, gfMul(coef, src[b] ?? 0));
        }
      }
    }
  }

  return {
    dataRows,
    dataCols,
    parityRows,
    parityCols,
    totalRows,
    totalCols,
    cellSize,
    originalLength: data.length,
    cells,
  };
}

/**
 * Iteratively recovers erased slivers in a 2D Red Stuff grid by alternating
 * row Reed-Solomon repair and column Reed-Solomon repair until convergence.
 */
export function recoverRedStuff2D(
  grid: RedStuff2DGrid,
  offlineCellIndices: ReadonlySet<number>,
  expectedOriginal?: Uint8Array,
): RedStuff2DRecoveryResult {
  const work: Array<Uint8Array | null> = grid.cells.map((cell, i) =>
    offlineCellIndices.has(i) ? null : cell.slice(),
  );

  let reconstructedCells = 0;
  let iterations = 0;

  for (let pass = 0; pass < 8; pass += 1) {
    let repairedThisPass = 0;
    iterations += 1;

    // Row repair
    for (let r = 0; r < grid.totalRows; r += 1) {
      const rowSlots: Array<Uint8Array | null> = [];
      let present = 0;
      let missing = 0;
      for (let c = 0; c < grid.totalCols; c += 1) {
        const slot = work[r * grid.totalCols + c] ?? null;
        rowSlots.push(slot);
        if (slot) present += 1;
        else missing += 1;
      }
      if (missing > 0 && present >= grid.dataCols) {
        const recovered = reedSolomonDecode(
          rowSlots,
          grid.dataCols,
          grid.parityCols,
          grid.dataCols * grid.cellSize,
        );
        const reEncoded = reedSolomonEncode(recovered, grid.dataCols, grid.parityCols);
        for (let c = 0; c < grid.totalCols; c += 1) {
          if (work[r * grid.totalCols + c] === null) {
            work[r * grid.totalCols + c] = reEncoded.shards[c]!;
            repairedThisPass += 1;
            reconstructedCells += 1;
          }
        }
      }
    }

    // Column repair
    for (let c = 0; c < grid.totalCols; c += 1) {
      const colSlots: Array<Uint8Array | null> = [];
      let present = 0;
      let missing = 0;
      for (let r = 0; r < grid.totalRows; r += 1) {
        const slot = work[r * grid.totalCols + c] ?? null;
        colSlots.push(slot);
        if (slot) present += 1;
        else missing += 1;
      }
      if (missing > 0 && present >= grid.dataRows) {
        const recovered = reedSolomonDecode(
          colSlots,
          grid.dataRows,
          grid.parityRows,
          grid.dataRows * grid.cellSize,
        );
        const reEncoded = reedSolomonEncode(recovered, grid.dataRows, grid.parityRows);
        for (let r = 0; r < grid.totalRows; r += 1) {
          if (work[r * grid.totalCols + c] === null) {
            work[r * grid.totalCols + c] = reEncoded.shards[r]!;
            repairedThisPass += 1;
            reconstructedCells += 1;
          }
        }
      }
    }

    if (repairedThisPass === 0) break;
  }

  let dataComplete = true;
  let remainingMissing = 0;
  for (let r = 0; r < grid.dataRows; r += 1) {
    for (let c = 0; c < grid.dataCols; c += 1) {
      if (work[r * grid.totalCols + c] === null) {
        dataComplete = false;
        remainingMissing += 1;
      }
    }
  }

  const out = new Uint8Array(grid.dataRows * grid.dataCols * grid.cellSize);
  if (dataComplete) {
    for (let r = 0; r < grid.dataRows; r += 1) {
      for (let c = 0; c < grid.dataCols; c += 1) {
        const src = work[r * grid.totalCols + c]!;
        const dst = (r * grid.dataCols + c) * grid.cellSize;
        out.set(src, dst);
      }
    }
  }
  const finalData = out.slice(0, grid.originalLength);

  let verifiedMatch = dataComplete;
  if (dataComplete && expectedOriginal) {
    if (finalData.length !== expectedOriginal.length) {
      verifiedMatch = false;
    } else {
      for (let i = 0; i < finalData.length; i += 1) {
        if (finalData[i] !== expectedOriginal[i]) {
          verifiedMatch = false;
          break;
        }
      }
    }
  }

  return {
    recoverable: dataComplete,
    reconstructedCells,
    remainingMissing,
    data: finalData,
    verifiedMatch,
    iterations,
  };
}
