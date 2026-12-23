export * from './prng/xoshiro128.js';
export * from './noise/simplex3d.js';
export * from './noise/fbm.js';
export * from './noise/voronoi3d.js';
export * from './noise/curlNoise.js';
export * from './geometry/vec.js';
export * from './geometry/polyhedra.js';
export * from './geometry/splines.js';
export * from './geometry/heightmaps.js';
export * from './earth/geodesic.js';
export * from './physics/springs.js';
export * from './physics/forceGraph3d.js';
export * from './coding/galoisField256.js';
export * from './analytics/riskMath.js';

import { createRng } from './prng/xoshiro128.js';
import {
  computeSolarPosition,
  latLonAltToVec3,
  sampleDonationArc,
} from './earth/geodesic.js';
import type { Vec3 } from './geometry/vec.js';

/** Convenience alias returning a deterministic seeded PRNG with `.next()` in [0, 1). */
export function createSeededPrng(seed: number | string | Uint8Array): { next: () => number; int: (min: number, max: number) => number } {
  const rng = createRng(seed);
  return {
    next: () => rng.nextFloat(),
    int: (min: number, max: number) => Math.floor(min + rng.nextFloat() * (max - min + 1)),
  };
}

/** Convenience wrapper returning the Y-up normalized solar direction vector at UTC date. */
export function computeSolarDirection(date: Date | number): Vec3 {
  return computeSolarPosition(date).sunDirectionGlobe;
}

/** Convenience wrapper converting lat/lon degrees onto a Y-up sphere of given radius. */
export function latLonToVec3(latDeg: number, lonDeg: number, radius = 1): Vec3 {
  return latLonAltToVec3(latDeg, lonDeg, 0, radius);
}

/** Convenience wrapper sampling elevated great-circle donation arc points in Y-up space. */
export function sampleGreatCircleArc(
  startLat: number,
  startLon: number,
  endLat: number,
  endLon: number,
  radius = 3.6,
  segments = 32,
  peakAltitude = 0.85,
): Vec3[] {
  return sampleDonationArc(
    { latDeg: startLat, lonDeg: startLon },
    { latDeg: endLat, lonDeg: endLon },
    { globeRadius: radius, segments, maxAltitude: peakAltitude },
  ).samples.map((s) => s.position);
}
