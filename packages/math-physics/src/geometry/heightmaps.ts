/**
 * Heightmaps, Bilinear/Bicubic Interpolation, Orderbook Depth Canyon Mesh
 * Generator, and Marching Squares Contour Extractor (`heightmaps.ts`).
 */

export interface DepthCanyonMesh {
  positions: Float32Array;
  normals: Float32Array;
  uvs: Float32Array;
  sideAttribute: Float32Array;
  indices: Uint32Array;
  width: number;
  depth: number;
  maxHeight: number;
}

export interface ContourSegment {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  level: number;
}

export function sampleBilinear(
  grid: Float32Array | number[],
  cols: number,
  rows: number,
  u: number,
  v: number,
): number {
  const x = Math.max(0, Math.min(cols - 1.0001, u * (cols - 1)));
  const y = Math.max(0, Math.min(rows - 1.0001, v * (rows - 1)));
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const fx = x - x0;
  const fy = y - y0;

  const at = (cx: number, cy: number): number => grid[cy * cols + cx] ?? 0;
  const top = at(x0, y0) * (1 - fx) + at(x0 + 1, y0) * fx;
  const bot = at(x0, y0 + 1) * (1 - fx) + at(x0 + 1, y0 + 1) * fx;
  return top * (1 - fy) + bot * fy;
}

function cubicHermite(p0: number, p1: number, p2: number, p3: number, t: number): number {
  const a0 = -0.5 * p0 + 1.5 * p1 - 1.5 * p2 + 0.5 * p3;
  const a1 = p0 - 2.5 * p1 + 2.0 * p2 - 0.5 * p3;
  const a2 = -0.5 * p0 + 0.5 * p2;
  const a3 = p1;
  return ((a0 * t + a1) * t + a2) * t + a3;
}

export function sampleBicubic(
  grid: Float32Array | number[],
  cols: number,
  rows: number,
  u: number,
  v: number,
): number {
  const x = Math.max(0, Math.min(cols - 1, u * (cols - 1)));
  const y = Math.max(0, Math.min(rows - 1, v * (rows - 1)));
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;

  const clamped = (cx: number, cy: number): number => {
    const ccx = Math.max(0, Math.min(cols - 1, cx));
    const ccy = Math.max(0, Math.min(rows - 1, cy));
    return grid[ccy * cols + ccx] ?? 0;
  };

  const rowsInterp: number[] = [];
  for (let dy = -1; dy <= 2; dy += 1) {
    rowsInterp.push(
      cubicHermite(
        clamped(ix - 1, iy + dy),
        clamped(ix, iy + dy),
        clamped(ix + 1, iy + dy),
        clamped(ix + 2, iy + dy),
        fx,
      ),
    );
  }
  return cubicHermite(
    rowsInterp[0] ?? 0,
    rowsInterp[1] ?? 0,
    rowsInterp[2] ?? 0,
    rowsInterp[3] ?? 0,
    fy,
  );
}

/**
 * Generates a continuous 3D L2 Orderbook depth canyon heightmap mesh where:
 *  - X spans bid side (negative) through spread notch (0) to ask side (positive)
 *  - Z spans historical time slices (24h replay axis)
 *  - Y encodes logarithmic cumulative liquidity depth
 */
export function buildOrderbookCanyonMesh(
  bidMatrix: readonly (readonly number[])[],
  askMatrix: readonly (readonly number[])[],
  worldWidth = 18,
  worldDepth = 14,
  maxWorldHeight = 5.5,
): DepthCanyonMesh {
  const timeSlices = Math.max(2, Math.min(bidMatrix.length, askMatrix.length));
  const halfLevels = Math.max(2, Math.min(bidMatrix[0]?.length ?? 2, askMatrix[0]?.length ?? 2));
  const totalCols = halfLevels * 2;

  let peak = 1e-6;
  let minDepth = Number.POSITIVE_INFINITY;
  for (let t = 0; t < timeSlices; t += 1) {
    const bids = bidMatrix[t] ?? [];
    const asks = askMatrix[t] ?? [];
    for (let l = 0; l < halfLevels; l += 1) {
      const bv = Math.max(0, bids[l] ?? 0);
      const av = Math.max(0, asks[l] ?? 0);
      peak = Math.max(peak, bv, av);
      if (bv > 0) minDepth = Math.min(minDepth, bv);
      if (av > 0) minDepth = Math.min(minDepth, av);
    }
  }
  if (!Number.isFinite(minDepth)) minDepth = 0;
  const span = Math.max(1e-6, peak - minDepth);

  const vCount = timeSlices * totalCols;
  const positions = new Float32Array(vCount * 3);
  const uvs = new Float32Array(vCount * 2);
  const sideAttribute = new Float32Array(vCount);

  for (let t = 0; t < timeSlices; t += 1) {
    const vNorm = timeSlices > 1 ? t / (timeSlices - 1) : 0;
    const z = (vNorm - 0.5) * worldDepth;
    const bids = bidMatrix[t] ?? [];
    const asks = askMatrix[t] ?? [];

    for (let c = 0; c < totalCols; c += 1) {
      const uNorm = totalCols > 1 ? c / (totalCols - 1) : 0;
      const x = (uNorm - 0.5) * worldWidth;
      const isBid = c < halfLevels;
      const rawDepth = isBid
        ? (bids[halfLevels - 1 - c] ?? 0)
        : (asks[c - halfLevels] ?? 0);
      // Anchor spread notch near the dais floor (0.12m) and rise smoothly to whale walls (maxWorldHeight)
      const norm = Math.max(0, Math.min(1, (Math.max(0, rawDepth) - minDepth) / span));
      const y = 0.12 + Math.pow(norm, 0.58) * Math.max(0.2, maxWorldHeight - 0.12);

      const idx = t * totalCols + c;
      positions[idx * 3] = x;
      positions[idx * 3 + 1] = y;
      positions[idx * 3 + 2] = z;
      uvs[idx * 2] = uNorm;
      uvs[idx * 2 + 1] = vNorm;
      sideAttribute[idx] = isBid ? -1 : 1;
    }
  }

  const quadCount = (timeSlices - 1) * (totalCols - 1);
  const indices = new Uint32Array(quadCount * 6);
  let ptr = 0;
  for (let t = 0; t < timeSlices - 1; t += 1) {
    for (let c = 0; c < totalCols - 1; c += 1) {
      const a = t * totalCols + c;
      const b = a + 1;
      const d = (t + 1) * totalCols + c;
      const e = d + 1;
      indices[ptr++] = a;
      indices[ptr++] = d;
      indices[ptr++] = b;
      indices[ptr++] = b;
      indices[ptr++] = d;
      indices[ptr++] = e;
    }
  }

  const normals = new Float32Array(vCount * 3);
  for (let i = 0; i < indices.length; i += 3) {
    const i0 = (indices[i] ?? 0) * 3;
    const i1 = (indices[i + 1] ?? 0) * 3;
    const i2 = (indices[i + 2] ?? 0) * 3;
    const ax = positions[i0] ?? 0;
    const ay = positions[i0 + 1] ?? 0;
    const az = positions[i0 + 2] ?? 0;
    const e1x = (positions[i1] ?? 0) - ax;
    const e1y = (positions[i1 + 1] ?? 0) - ay;
    const e1z = (positions[i1 + 2] ?? 0) - az;
    const e2x = (positions[i2] ?? 0) - ax;
    const e2y = (positions[i2 + 1] ?? 0) - ay;
    const e2z = (positions[i2 + 2] ?? 0) - az;
    const nx = e1y * e2z - e1z * e2y;
    const ny = e1z * e2x - e1x * e2z;
    const nz = e1x * e2y - e1y * e2x;
    for (const k of [i0, i1, i2]) {
      normals[k] = (normals[k] ?? 0) + nx;
      normals[k + 1] = (normals[k + 1] ?? 0) + ny;
      normals[k + 2] = (normals[k + 2] ?? 0) + nz;
    }
  }
  for (let i = 0; i < normals.length; i += 3) {
    const len = Math.hypot(normals[i] ?? 0, normals[i + 1] ?? 1, normals[i + 2] ?? 0) || 1;
    normals[i] = (normals[i] ?? 0) / len;
    normals[i + 1] = (normals[i + 1] ?? 1) / len;
    normals[i + 2] = (normals[i + 2] ?? 0) / len;
  }

  return {
    positions,
    normals,
    uvs,
    sideAttribute,
    indices,
    width: worldWidth,
    depth: worldDepth,
    maxHeight: maxWorldHeight,
  };
}

/**
 * Marching-squares iso-contour line segment extractor for crisp Swiss map overlays.
 */
export function extractContours(
  grid: Float32Array | number[],
  cols: number,
  rows: number,
  levels: readonly number[],
): ContourSegment[] {
  const segments: ContourSegment[] = [];
  const interp = (a: number, b: number, level: number): number => {
    const diff = b - a;
    if (Math.abs(diff) < 1e-8) return 0.5;
    return Math.max(0, Math.min(1, (level - a) / diff));
  };

  for (const level of levels) {
    for (let y = 0; y < rows - 1; y += 1) {
      for (let x = 0; x < cols - 1; x += 1) {
        const tl = grid[y * cols + x] ?? 0;
        const tr = grid[y * cols + x + 1] ?? 0;
        const br = grid[(y + 1) * cols + x + 1] ?? 0;
        const bl = grid[(y + 1) * cols + x] ?? 0;

        const mask =
          (tl >= level ? 8 : 0) |
          (tr >= level ? 4 : 0) |
          (br >= level ? 2 : 0) |
          (bl >= level ? 1 : 0);
        if (mask === 0 || mask === 15) continue;

        const top: [number, number] = [x + interp(tl, tr, level), y];
        const right: [number, number] = [x + 1, y + interp(tr, br, level)];
        const bottom: [number, number] = [x + interp(bl, br, level), y + 1];
        const left: [number, number] = [x, y + interp(tl, bl, level)];

        const pushSeg = (p: [number, number], q: [number, number]): void => {
          segments.push({ x1: p[0], y1: p[1], x2: q[0], y2: q[1], level });
        };

        switch (mask) {
          case 1: case 14: pushSeg(left, bottom); break;
          case 2: case 13: pushSeg(bottom, right); break;
          case 3: case 12: pushSeg(left, right); break;
          case 4: case 11: pushSeg(top, right); break;
          case 5: pushSeg(left, top); pushSeg(bottom, right); break;
          case 6: case 9: pushSeg(top, bottom); break;
          case 7: case 8: pushSeg(left, top); break;
          case 10: pushSeg(top, right); pushSeg(left, bottom); break;
          default: break;
        }
      }
    }
  }
  return segments;
}
