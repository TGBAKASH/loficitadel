/**
 * Divergence-free 2D and 3D curl noise for smooth incompressible advection
 * (snowfall, aurora ribbons, water currents, and orbital spore streams).
 *
 * Uses three decorrelated offset Simplex scalar potentials `(Px, Py, Pz)` and
 * evaluates `curl(P) = (∂Pz/∂y - ∂Py/∂z, ∂Px/∂z - ∂Pz/∂x, ∂Py/∂x - ∂Px/∂y)`
 * via central finite-difference Jacobian (with an analytic gradient option too).
 */

import type { Vec2, Vec3 } from '../geometry/vec.js';
import { fbm3D, type FbmOptions } from './fbm.js';
import { SimplexNoise } from './simplex3d.js';

export interface CurlNoiseOptions {
  /** Spatial scaling frequency applied to sample coordinates. */
  frequency?: number;
  /** Central finite-difference step size `h`. */
  epsilon?: number;
  /** Optional seeded `SimplexNoise` instance. */
  noise?: SimplexNoise;
}

export interface CurlFbmOptions extends CurlNoiseOptions {
  octaves?: number;
  lacunarity?: number;
  gain?: number;
}

const DEFAULT_NOISE = new SimplexNoise(0x27d4eb2d);

// Large decorrelated offsets so the 3 vector-potential channels are statistically independent.
const OFFSET_Y_X = 123.456;
const OFFSET_Y_Y = -78.901;
const OFFSET_Y_Z = 45.678;

const OFFSET_Z_X = -211.334;
const OFFSET_Z_Y = 94.112;
const OFFSET_Z_Z = -153.887;

function evalPotentials(
  noise: SimplexNoise,
  x: number,
  y: number,
  z: number,
): [number, number, number] {
  const px = noise.noise3D(x, y, z);
  const py = noise.noise3D(x + OFFSET_Y_X, y + OFFSET_Y_Y, z + OFFSET_Y_Z);
  const pz = noise.noise3D(x + OFFSET_Z_X, y + OFFSET_Z_Y, z + OFFSET_Z_Z);
  return [px, py, pz];
}

/**
 * Computes divergence-free 3D curl noise via central finite-difference Jacobian
 * of three offset Simplex noise potentials.
 */
export function curlNoise3D(
  x: number,
  y: number,
  z: number,
  options: CurlNoiseOptions = {},
): Vec3 {
  const noise = options.noise ?? DEFAULT_NOISE;
  const freq = options.frequency ?? 1;
  const eps = Math.max(1e-5, options.epsilon ?? 1e-3);
  const inv2Eps = 1 / (2 * eps);

  const sx = x * freq;
  const sy = y * freq;
  const sz = z * freq;

  const [, pyXp, pzXp] = evalPotentials(noise, sx + eps, sy, sz);
  const [, pyXm, pzXm] = evalPotentials(noise, sx - eps, sy, sz);

  const [pxYp, , pzYp] = evalPotentials(noise, sx, sy + eps, sz);
  const [pxYm, , pzYm] = evalPotentials(noise, sx, sy - eps, sz);

  const [pxZp, pyZp] = evalPotentials(noise, sx, sy, sz + eps);
  const [pxZm, pyZm] = evalPotentials(noise, sx, sy, sz - eps);

  const dPzDy = (pzYp - pzYm) * inv2Eps;
  const dPyDz = (pyZp - pyZm) * inv2Eps;

  const dPxDz = (pxZp - pxZm) * inv2Eps;
  const dPzDx = (pzXp - pzXm) * inv2Eps;

  const dPyDx = (pyXp - pyXm) * inv2Eps;
  const dPxDy = (pxYp - pxYm) * inv2Eps;

  return {
    x: dPzDy - dPyDz,
    y: dPxDz - dPzDx,
    z: dPyDx - dPxDy,
  };
}

/**
 * Computes exact divergence-free 3D curl noise using the analytic gradients
 * of three offset Simplex noise potentials (single evaluation per axis, zero FD error).
 */
export function curlNoise3DAnalytic(
  x: number,
  y: number,
  z: number,
  options: Omit<CurlNoiseOptions, 'epsilon'> = {},
): Vec3 {
  const noise = options.noise ?? DEFAULT_NOISE;
  const freq = options.frequency ?? 1;
  const sx = x * freq;
  const sy = y * freq;
  const sz = z * freq;

  const gx = noise.noise3DWithGrad(sx, sy, sz);
  const gy = noise.noise3DWithGrad(sx + OFFSET_Y_X, sy + OFFSET_Y_Y, sz + OFFSET_Y_Z);
  const gz = noise.noise3DWithGrad(sx + OFFSET_Z_X, sy + OFFSET_Z_Y, sz + OFFSET_Z_Z);

  return {
    x: gz.dy - gy.dz,
    y: gx.dz - gz.dx,
    z: gy.dx - gx.dy,
  };
}

/** Multi-octave 3D curl noise via finite-difference Jacobian of three fBM potentials. */
export function curlNoise3DFbm(
  x: number,
  y: number,
  z: number,
  options: CurlFbmOptions = {},
): Vec3 {
  const noise = options.noise ?? DEFAULT_NOISE;
  const freq = options.frequency ?? 1;
  const eps = Math.max(1e-5, options.epsilon ?? 1e-3);
  const inv2Eps = 1 / (2 * eps);
  const fbmOpts: FbmOptions = {
    octaves: options.octaves ?? 3,
    lacunarity: options.lacunarity ?? 2.0,
    gain: options.gain ?? 0.5,
    frequency: 1,
    amplitude: 1,
    normalize: true,
    noise,
  };

  const sx = x * freq;
  const sy = y * freq;
  const sz = z * freq;

  const pyXp = fbm3D(sx + eps + OFFSET_Y_X, sy + OFFSET_Y_Y, sz + OFFSET_Y_Z, fbmOpts);
  const pyXm = fbm3D(sx - eps + OFFSET_Y_X, sy + OFFSET_Y_Y, sz + OFFSET_Y_Z, fbmOpts);
  const pzXp = fbm3D(sx + eps + OFFSET_Z_X, sy + OFFSET_Z_Y, sz + OFFSET_Z_Z, fbmOpts);
  const pzXm = fbm3D(sx - eps + OFFSET_Z_X, sy + OFFSET_Z_Y, sz + OFFSET_Z_Z, fbmOpts);

  const pxYp = fbm3D(sx, sy + eps, sz, fbmOpts);
  const pxYm = fbm3D(sx, sy - eps, sz, fbmOpts);
  const pzYp = fbm3D(sx + OFFSET_Z_X, sy + eps + OFFSET_Z_Y, sz + OFFSET_Z_Z, fbmOpts);
  const pzYm = fbm3D(sx + OFFSET_Z_X, sy - eps + OFFSET_Z_Y, sz + OFFSET_Z_Z, fbmOpts);

  const pxZp = fbm3D(sx, sy, sz + eps, fbmOpts);
  const pxZm = fbm3D(sx, sy, sz - eps, fbmOpts);
  const pyZp = fbm3D(sx + OFFSET_Y_X, sy + OFFSET_Y_Y, sz + eps + OFFSET_Y_Z, fbmOpts);
  const pyZm = fbm3D(sx + OFFSET_Y_X, sy + OFFSET_Y_Y, sz - eps + OFFSET_Y_Z, fbmOpts);

  return {
    x: (pzYp - pzYm - (pyZp - pyZm)) * inv2Eps,
    y: (pxZp - pxZm - (pzXp - pzXm)) * inv2Eps,
    z: (pyXp - pyXm - (pxYp - pxYm)) * inv2Eps,
  };
}

/** 2D divergence-free curl velocity from scalar potential: `(∂P/∂y, -∂P/∂x)`. */
export function curlNoise2D(
  x: number,
  y: number,
  options: CurlNoiseOptions = {},
): Vec2 {
  const noise = options.noise ?? DEFAULT_NOISE;
  const freq = options.frequency ?? 1;
  const eps = Math.max(1e-5, options.epsilon ?? 1e-3);
  const inv2Eps = 1 / (2 * eps);

  const sx = x * freq;
  const sy = y * freq;

  const dPdY = (noise.noise2D(sx, sy + eps) - noise.noise2D(sx, sy - eps)) * inv2Eps;
  const dPdX = (noise.noise2D(sx + eps, sy) - noise.noise2D(sx - eps, sy)) * inv2Eps;
  return { x: dPdY, y: -dPdX };
}

/** Estimates numerical divergence `∇·F` of a 3D vector field via central finite differences. */
export function estimateDivergence3D(
  field: (x: number, y: number, z: number) => Vec3,
  x: number,
  y: number,
  z: number,
  epsilon = 1e-3,
): number {
  const inv2Eps = 1 / (2 * epsilon);
  const dFx = (field(x + epsilon, y, z).x - field(x - epsilon, y, z).x) * inv2Eps;
  const dFy = (field(x, y + epsilon, z).y - field(x, y - epsilon, z).y) * inv2Eps;
  const dFz = (field(x, y, z + epsilon).z - field(x, y, z - epsilon).z) * inv2Eps;
  return dFx + dFy + dFz;
}
