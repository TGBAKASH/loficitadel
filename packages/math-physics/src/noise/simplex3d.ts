/**
 * Authentic 2D & 3D Simplex Noise (Stefan Gustavson algorithm) with deterministic
 * seeded permutation tables and exact analytic gradient output.
 */

import { Xoshiro128StarStar } from '../prng/xoshiro128.js';

export interface NoiseSample2D {
  value: number;
  dx: number;
  dy: number;
}

export interface NoiseSample3D {
  value: number;
  dx: number;
  dy: number;
  dz: number;
}

const F2 = 0.5 * (Math.sqrt(3) - 1);
const G2 = (3 - Math.sqrt(3)) / 6;

const F3 = 1 / 3;
const G3 = 1 / 6;

// 12 edge directions of a cube centered at the origin.
const GRAD3: readonly (readonly [number, number, number])[] = [
  [1, 1, 0],
  [-1, 1, 0],
  [1, -1, 0],
  [-1, -1, 0],
  [1, 0, 1],
  [-1, 0, 1],
  [1, 0, -1],
  [-1, 0, -1],
  [0, 1, 1],
  [0, -1, 1],
  [0, 1, -1],
  [0, -1, -1],
];

const ZERO_GRAD: readonly [number, number, number] = [0, 0, 0];

/** Builds a doubled 512-entry seeded permutation table plus `mod 12` table. */
export function buildPermutationTable(seed: number | string = 1337): {
  perm: Uint8Array;
  permMod12: Uint8Array;
} {
  const rng = typeof seed === 'string' ? Xoshiro128StarStar.fromString(seed) : new Xoshiro128StarStar(seed);
  const base = Array.from({ length: 256 }, (_, i) => i);
  rng.shuffle(base);

  const perm = new Uint8Array(512);
  const permMod12 = new Uint8Array(512);
  for (let i = 0; i < 512; i++) {
    const v = base[i & 255] ?? 0;
    perm[i] = v;
    permMod12[i] = v % 12;
  }
  return { perm, permMod12 };
}

/**
 * Seeded 2D & 3D Simplex Noise generator with optional exact analytic derivatives.
 * Output values are nominally bounded in `[-1, 1]`.
 */
export class SimplexNoise {
  private readonly perm: Uint8Array;
  private readonly permMod12: Uint8Array;

  constructor(seed: number | string = 1337) {
    const tables = buildPermutationTable(seed);
    this.perm = tables.perm;
    this.permMod12 = tables.permMod12;
  }

  /** Evaluates 2D Simplex Noise at `(x, y)`. */
  noise2D(x: number, y: number): number {
    const s = (x + y) * F2;
    const i = Math.floor(x + s);
    const j = Math.floor(y + s);
    const t = (i + j) * G2;
    const x0 = x - (i - t);
    const y0 = y - (j - t);

    let i1: number;
    let j1: number;
    if (x0 > y0) {
      i1 = 1;
      j1 = 0;
    } else {
      i1 = 0;
      j1 = 1;
    }

    const x1 = x0 - i1 + G2;
    const y1 = y0 - j1 + G2;
    const x2 = x0 - 1 + 2 * G2;
    const y2 = y0 - 1 + 2 * G2;

    const ii = i & 255;
    const jj = j & 255;
    const gi0 = this.permMod12[ii + (this.perm[jj] ?? 0)] ?? 0;
    const gi1 = this.permMod12[ii + i1 + (this.perm[jj + j1] ?? 0)] ?? 0;
    const gi2 = this.permMod12[ii + 1 + (this.perm[jj + 1] ?? 0)] ?? 0;

    let n0 = 0;
    let t0 = 0.5 - x0 * x0 - y0 * y0;
    if (t0 > 0) {
      const g = GRAD3[gi0] ?? ZERO_GRAD;
      t0 *= t0;
      n0 = t0 * t0 * (g[0] * x0 + g[1] * y0);
    }

    let n1 = 0;
    let t1 = 0.5 - x1 * x1 - y1 * y1;
    if (t1 > 0) {
      const g = GRAD3[gi1] ?? ZERO_GRAD;
      t1 *= t1;
      n1 = t1 * t1 * (g[0] * x1 + g[1] * y1);
    }

    let n2 = 0;
    let t2 = 0.5 - x2 * x2 - y2 * y2;
    if (t2 > 0) {
      const g = GRAD3[gi2] ?? ZERO_GRAD;
      t2 *= t2;
      n2 = t2 * t2 * (g[0] * x2 + g[1] * y2);
    }

    return 70 * (n0 + n1 + n2);
  }

  /** Evaluates 2D Simplex Noise together with exact analytic gradient `(dx, dy)`. */
  noise2DWithGrad(x: number, y: number): NoiseSample2D {
    const s = (x + y) * F2;
    const i = Math.floor(x + s);
    const j = Math.floor(y + s);
    const t = (i + j) * G2;
    const x0 = x - (i - t);
    const y0 = y - (j - t);

    let i1: number;
    let j1: number;
    if (x0 > y0) {
      i1 = 1;
      j1 = 0;
    } else {
      i1 = 0;
      j1 = 1;
    }

    const x1 = x0 - i1 + G2;
    const y1 = y0 - j1 + G2;
    const x2 = x0 - 1 + 2 * G2;
    const y2 = y0 - 1 + 2 * G2;

    const ii = i & 255;
    const jj = j & 255;
    const gi0 = this.permMod12[ii + (this.perm[jj] ?? 0)] ?? 0;
    const gi1 = this.permMod12[ii + i1 + (this.perm[jj + j1] ?? 0)] ?? 0;
    const gi2 = this.permMod12[ii + 1 + (this.perm[jj + 1] ?? 0)] ?? 0;

    let value = 0;
    let dx = 0;
    let dy = 0;

    const t0 = 0.5 - x0 * x0 - y0 * y0;
    if (t0 > 0) {
      const g = GRAD3[gi0] ?? ZERO_GRAD;
      const t2 = t0 * t0;
      const t3 = t2 * t0;
      const t4 = t2 * t2;
      const dot = g[0] * x0 + g[1] * y0;
      value += t4 * dot;
      const k = -8 * t3 * dot;
      dx += k * x0 + t4 * g[0];
      dy += k * y0 + t4 * g[1];
    }

    const t1 = 0.5 - x1 * x1 - y1 * y1;
    if (t1 > 0) {
      const g = GRAD3[gi1] ?? ZERO_GRAD;
      const t2 = t1 * t1;
      const t3 = t2 * t1;
      const t4 = t2 * t2;
      const dot = g[0] * x1 + g[1] * y1;
      value += t4 * dot;
      const k = -8 * t3 * dot;
      dx += k * x1 + t4 * g[0];
      dy += k * y1 + t4 * g[1];
    }

    const t2c = 0.5 - x2 * x2 - y2 * y2;
    if (t2c > 0) {
      const g = GRAD3[gi2] ?? ZERO_GRAD;
      const t2 = t2c * t2c;
      const t3 = t2 * t2c;
      const t4 = t2 * t2;
      const dot = g[0] * x2 + g[1] * y2;
      value += t4 * dot;
      const k = -8 * t3 * dot;
      dx += k * x2 + t4 * g[0];
      dy += k * y2 + t4 * g[1];
    }

    return { value: 70 * value, dx: 70 * dx, dy: 70 * dy };
  }

  /** Evaluates 3D Simplex Noise at `(x, y, z)`. */
  noise3D(x: number, y: number, z: number): number {
    const s = (x + y + z) * F3;
    const i = Math.floor(x + s);
    const j = Math.floor(y + s);
    const k = Math.floor(z + s);
    const t = (i + j + k) * G3;
    const x0 = x - (i - t);
    const y0 = y - (j - t);
    const z0 = z - (k - t);

    let i1: number, j1: number, k1: number;
    let i2: number, j2: number, k2: number;

    if (x0 >= y0) {
      if (y0 >= z0) {
        i1 = 1; j1 = 0; k1 = 0; i2 = 1; j2 = 1; k2 = 0;
      } else if (x0 >= z0) {
        i1 = 1; j1 = 0; k1 = 0; i2 = 1; j2 = 0; k2 = 1;
      } else {
        i1 = 0; j1 = 0; k1 = 1; i2 = 1; j2 = 0; k2 = 1;
      }
    } else {
      if (y0 < z0) {
        i1 = 0; j1 = 0; k1 = 1; i2 = 0; j2 = 1; k2 = 1;
      } else if (x0 < z0) {
        i1 = 0; j1 = 1; k1 = 0; i2 = 0; j2 = 1; k2 = 1;
      } else {
        i1 = 0; j1 = 1; k1 = 0; i2 = 1; j2 = 1; k2 = 0;
      }
    }

    const x1 = x0 - i1 + G3;
    const y1 = y0 - j1 + G3;
    const z1 = z0 - k1 + G3;
    const x2 = x0 - i2 + 2 * G3;
    const y2 = y0 - j2 + 2 * G3;
    const z2 = z0 - k2 + 2 * G3;
    const x3 = x0 - 1 + 3 * G3;
    const y3 = y0 - 1 + 3 * G3;
    const z3 = z0 - 1 + 3 * G3;

    const ii = i & 255;
    const jj = j & 255;
    const kk = k & 255;
    const gi0 = this.permMod12[ii + (this.perm[jj + (this.perm[kk] ?? 0)] ?? 0)] ?? 0;
    const gi1 = this.permMod12[ii + i1 + (this.perm[jj + j1 + (this.perm[kk + k1] ?? 0)] ?? 0)] ?? 0;
    const gi2 = this.permMod12[ii + i2 + (this.perm[jj + j2 + (this.perm[kk + k2] ?? 0)] ?? 0)] ?? 0;
    const gi3 = this.permMod12[ii + 1 + (this.perm[jj + 1 + (this.perm[kk + 1] ?? 0)] ?? 0)] ?? 0;

    let n0 = 0;
    let t0 = 0.6 - x0 * x0 - y0 * y0 - z0 * z0;
    if (t0 > 0) {
      const g = GRAD3[gi0] ?? ZERO_GRAD;
      t0 *= t0;
      n0 = t0 * t0 * (g[0] * x0 + g[1] * y0 + g[2] * z0);
    }

    let n1 = 0;
    let t1 = 0.6 - x1 * x1 - y1 * y1 - z1 * z1;
    if (t1 > 0) {
      const g = GRAD3[gi1] ?? ZERO_GRAD;
      t1 *= t1;
      n1 = t1 * t1 * (g[0] * x1 + g[1] * y1 + g[2] * z1);
    }

    let n2 = 0;
    let t2 = 0.6 - x2 * x2 - y2 * y2 - z2 * z2;
    if (t2 > 0) {
      const g = GRAD3[gi2] ?? ZERO_GRAD;
      t2 *= t2;
      n2 = t2 * t2 * (g[0] * x2 + g[1] * y2 + g[2] * z2);
    }

    let n3 = 0;
    let t3 = 0.6 - x3 * x3 - y3 * y3 - z3 * z3;
    if (t3 > 0) {
      const g = GRAD3[gi3] ?? ZERO_GRAD;
      t3 *= t3;
      n3 = t3 * t3 * (g[0] * x3 + g[1] * y3 + g[2] * z3);
    }

    return 32 * (n0 + n1 + n2 + n3);
  }

  /** Evaluates 3D Simplex Noise together with exact analytic gradient `(dx, dy, dz)`. */
  noise3DWithGrad(x: number, y: number, z: number): NoiseSample3D {
    const s = (x + y + z) * F3;
    const i = Math.floor(x + s);
    const j = Math.floor(y + s);
    const k = Math.floor(z + s);
    const t = (i + j + k) * G3;
    const x0 = x - (i - t);
    const y0 = y - (j - t);
    const z0 = z - (k - t);

    let i1: number, j1: number, k1: number;
    let i2: number, j2: number, k2: number;

    if (x0 >= y0) {
      if (y0 >= z0) {
        i1 = 1; j1 = 0; k1 = 0; i2 = 1; j2 = 1; k2 = 0;
      } else if (x0 >= z0) {
        i1 = 1; j1 = 0; k1 = 0; i2 = 1; j2 = 0; k2 = 1;
      } else {
        i1 = 0; j1 = 0; k1 = 1; i2 = 1; j2 = 0; k2 = 1;
      }
    } else {
      if (y0 < z0) {
        i1 = 0; j1 = 0; k1 = 1; i2 = 0; j2 = 1; k2 = 1;
      } else if (x0 < z0) {
        i1 = 0; j1 = 1; k1 = 0; i2 = 0; j2 = 1; k2 = 1;
      } else {
        i1 = 0; j1 = 1; k1 = 0; i2 = 1; j2 = 1; k2 = 0;
      }
    }

    const x1 = x0 - i1 + G3;
    const y1 = y0 - j1 + G3;
    const z1 = z0 - k1 + G3;
    const x2 = x0 - i2 + 2 * G3;
    const y2 = y0 - j2 + 2 * G3;
    const z2 = z0 - k2 + 2 * G3;
    const x3 = x0 - 1 + 3 * G3;
    const y3 = y0 - 1 + 3 * G3;
    const z3 = z0 - 1 + 3 * G3;

    const ii = i & 255;
    const jj = j & 255;
    const kk = k & 255;
    const gi0 = this.permMod12[ii + (this.perm[jj + (this.perm[kk] ?? 0)] ?? 0)] ?? 0;
    const gi1 = this.permMod12[ii + i1 + (this.perm[jj + j1 + (this.perm[kk + k1] ?? 0)] ?? 0)] ?? 0;
    const gi2 = this.permMod12[ii + i2 + (this.perm[jj + j2 + (this.perm[kk + k2] ?? 0)] ?? 0)] ?? 0;
    const gi3 = this.permMod12[ii + 1 + (this.perm[jj + 1 + (this.perm[kk + 1] ?? 0)] ?? 0)] ?? 0;

    let value = 0;
    let dx = 0;
    let dy = 0;
    let dz = 0;

    const corners: readonly (readonly [number, number, number, number])[] = [
      [x0, y0, z0, gi0],
      [x1, y1, z1, gi1],
      [x2, y2, z2, gi2],
      [x3, y3, z3, gi3],
    ];

    for (let c = 0; c < 4; c++) {
      const corner = corners[c];
      if (!corner) continue;
      const cx = corner[0];
      const cy = corner[1];
      const cz = corner[2];
      const gi = corner[3];
      const tc = 0.6 - cx * cx - cy * cy - cz * cz;
      if (tc > 0) {
        const g = GRAD3[gi] ?? ZERO_GRAD;
        const t2 = tc * tc;
        const t3 = t2 * tc;
        const t4 = t2 * t2;
        const dot = g[0] * cx + g[1] * cy + g[2] * cz;
        value += t4 * dot;
        const coeff = -8 * t3 * dot;
        dx += coeff * cx + t4 * g[0];
        dy += coeff * cy + t4 * g[1];
        dz += coeff * cz + t4 * g[2];
      }
    }

    return {
      value: 32 * value,
      dx: 32 * dx,
      dy: 32 * dy,
      dz: 32 * dz,
    };
  }
}

const DEFAULT_SIMPLEX = new SimplexNoise(0x51a7f01);

export function simplex2D(x: number, y: number, noise: SimplexNoise = DEFAULT_SIMPLEX): number {
  return noise.noise2D(x, y);
}

export function simplex3D(x: number, y: number, z: number, noise: SimplexNoise = DEFAULT_SIMPLEX): number {
  return noise.noise3D(x, y, z);
}

export function simplex2DWithGrad(
  x: number,
  y: number,
  noise: SimplexNoise = DEFAULT_SIMPLEX,
): NoiseSample2D {
  return noise.noise2DWithGrad(x, y);
}

export function simplex3DWithGrad(
  x: number,
  y: number,
  z: number,
  noise: SimplexNoise = DEFAULT_SIMPLEX,
): NoiseSample3D {
  return noise.noise3DWithGrad(x, y, z);
}
