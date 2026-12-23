/**
 * 3D Worley / Voronoi cellular noise for procedural crystal facets, fracture lines,
 * and volumetric caustic patterns.
 */

import type { Vec3 } from '../geometry/vec.js';

export type VoronoiMetric = 'euclidean' | 'manhattan' | 'chebyshev';

export interface Voronoi3DOptions {
  /** Seed mixed into every integer lattice cell hash. */
  seed?: number;
  /** Feature point jitter inside each unit cell (`0` = regular lattice, `1` = full). */
  jitter?: number;
  /** Distance metric used to rank nearest feature points. */
  metric?: VoronoiMetric;
  /** Optional positive integer tile period along all axes for seamless noise. */
  period?: number;
}

export interface Voronoi3DSample {
  /** Distance to nearest feature point. */
  f1: number;
  /** Distance to second-nearest feature point. */
  f2: number;
  /** Distance to nearest cell boundary ridge (`f2 - f1`). */
  edgeDistance: number;
  /** Deterministic unsigned 32-bit cell ID of the nearest feature point. */
  cellId: number;
  /** World-space position of the nearest feature point. */
  cellCenter: Vec3;
  /** Displacement vector from sample point to nearest feature point. */
  nearestOffset: Vec3;
}

function hashCell3D(ix: number, iy: number, iz: number, seed: number): number {
  let h = (seed >>> 0) ^ Math.imul(ix | 0, 0x27d4eb2d);
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b) >>> 0;
  h = (h ^ Math.imul(iy | 0, 0x165667b1)) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35) >>> 0;
  h = (h ^ Math.imul(iz | 0, 0x9e3779b1)) >>> 0;
  h = Math.imul(h ^ (h >>> 16), 0x2c1b3c6d) >>> 0;
  return (h ^ (h >>> 15)) >>> 0;
}

function hashToUnit(h: number): number {
  return (h >>> 0) / 4294967296;
}

function wrapPeriodic(v: number, period: number): number {
  const r = v % period;
  return r < 0 ? r + period : r;
}

function computeDistance(dx: number, dy: number, dz: number, metric: VoronoiMetric): number {
  switch (metric) {
    case 'manhattan':
      return Math.abs(dx) + Math.abs(dy) + Math.abs(dz);
    case 'chebyshev':
      return Math.max(Math.abs(dx), Math.abs(dy), Math.abs(dz));
    case 'euclidean':
      return Math.sqrt(dx * dx + dy * dy + dz * dz);
  }
}

/**
 * Evaluates 3D Worley / Voronoi cellular noise at `(x, y, z)`, returning
 * `f1`, `f2`, crystal fracture distance `edgeDistance = f2 - f1`, and deterministic `cellId`.
 */
export function voronoi3D(
  x: number,
  y: number,
  z: number,
  options: Voronoi3DOptions = {},
): Voronoi3DSample {
  const seed = (options.seed ?? 0x4f1bbcdc) >>> 0;
  const jitter = Math.min(1, Math.max(0, options.jitter ?? 1));
  const metric: VoronoiMetric = options.metric ?? 'euclidean';
  const period = options.period !== undefined && options.period > 0 ? Math.floor(options.period) : 0;

  const baseX = Math.floor(x);
  const baseY = Math.floor(y);
  const baseZ = Math.floor(z);

  let f1 = Number.POSITIVE_INFINITY;
  let f2 = Number.POSITIVE_INFINITY;
  let cellId = 0;
  let centerX = baseX + 0.5;
  let centerY = baseY + 0.5;
  let centerZ = baseZ + 0.5;
  let offX = 0;
  let offY = 0;
  let offZ = 0;

  const halfOffset = 0.5 * (1 - jitter);

  for (let dz = -1; dz <= 1; dz++) {
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        const cx = baseX + dx;
        const cy = baseY + dy;
        const cz = baseZ + dz;

        const hx = period > 0 ? wrapPeriodic(cx, period) : cx;
        const hy = period > 0 ? wrapPeriodic(cy, period) : cy;
        const hz = period > 0 ? wrapPeriodic(cz, period) : cz;

        const id = hashCell3D(hx, hy, hz, seed);
        const rx = hashToUnit(hashCell3D(hx, hy, hz, seed ^ 0x9e3779b9));
        const ry = hashToUnit(hashCell3D(hx, hy, hz, seed ^ 0x7f4a7c15));
        const rz = hashToUnit(hashCell3D(hx, hy, hz, seed ^ 0x6c8e9cf5));

        const fx = cx + halfOffset + rx * jitter;
        const fy = cy + halfOffset + ry * jitter;
        const fz = cz + halfOffset + rz * jitter;

        const vx = fx - x;
        const vy = fy - y;
        const vz = fz - z;
        const dist = computeDistance(vx, vy, vz, metric);

        if (dist < f1) {
          f2 = f1;
          f1 = dist;
          cellId = id;
          centerX = fx;
          centerY = fy;
          centerZ = fz;
          offX = vx;
          offY = vy;
          offZ = vz;
        } else if (dist < f2) {
          f2 = dist;
        }
      }
    }
  }

  return {
    f1,
    f2,
    edgeDistance: f2 - f1,
    cellId,
    cellCenter: { x: centerX, y: centerY, z: centerZ },
    nearestOffset: { x: offX, y: offY, z: offZ },
  };
}

/**
 * Returns a smooth `[0, 1]` crystal fracture mask (`1` directly on a cell seam,
 * `0` beyond `width` distance from the nearest fracture edge).
 */
export function voronoiFractureMask3D(
  x: number,
  y: number,
  z: number,
  width = 0.08,
  options: Voronoi3DOptions = {},
): number {
  const sample = voronoi3D(x, y, z, options);
  const w = Math.max(1e-6, width);
  const t = Math.min(1, Math.max(0, 1 - sample.edgeDistance / w));
  return t * t * (3 - 2 * t);
}
