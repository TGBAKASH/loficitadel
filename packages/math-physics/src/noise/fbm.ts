/**
 * Multi-octave fractal noise generators in 2D and 3D:
 * - Fractional Brownian Motion (fBM)
 * - Ridged Multifractal (Musgrave)
 * - Billowed Turbulence
 * - Domain-Warped fBM (single & double warp stages)
 */

import { SimplexNoise } from './simplex3d.js';

export interface FbmOptions {
  /** Number of octaves accumulated (`>= 1`). */
  octaves?: number;
  /** Frequency multiplier per octave (typically `2.0` - `2.15`). */
  lacunarity?: number;
  /** Amplitude multiplier per octave / persistence (typically `0.5`). */
  gain?: number;
  /** Base sampling frequency. */
  frequency?: number;
  /** Base amplitude multiplier. */
  amplitude?: number;
  /** When `true`, normalizes output by total octave amplitude weight. */
  normalize?: boolean;
  /** Optional seeded `SimplexNoise` instance. */
  noise?: SimplexNoise;
}

export interface RidgedOptions extends FbmOptions {
  /** Vertical ridge offset (`1.0` default produces crisp peaks). */
  ridgeOffset?: number;
  /** Exponent sharpening ridge crests (`2.0` default). */
  ridgePower?: number;
  /** Weight feedback multiplier controlling valley smoothness. */
  weightGain?: number;
}

export interface DomainWarpOptions extends FbmOptions {
  /** Displacement strength of the warp vector field. */
  warpStrength?: number;
  /** Use two sequential warping passes (Inigo Quilez double-domain warp). */
  doubleWarp?: boolean;
}

export interface DomainWarpResult2D {
  value: number;
  warpedX: number;
  warpedY: number;
}

export interface DomainWarpResult3D {
  value: number;
  warpedX: number;
  warpedY: number;
  warpedZ: number;
}

const DEFAULT_NOISE = new SimplexNoise(0x9e3779b9);

// Irrational-like channel decorrelation offsets for vector warping.
const WARP_OFF_1 = 5.2;
const WARP_OFF_2 = 1.3;
const WARP_OFF_3 = 9.7;
const WARP_OFF_4 = 3.1;
const WARP_OFF_5 = 7.4;
const WARP_OFF_6 = 2.8;

/** 2D Fractional Brownian Motion (fBM). */
export function fbm2D(x: number, y: number, options: FbmOptions = {}): number {
  const noise = options.noise ?? DEFAULT_NOISE;
  const octaves = Math.max(1, Math.floor(options.octaves ?? 5));
  const lacunarity = options.lacunarity ?? 2.02;
  const gain = options.gain ?? 0.5;
  let freq = options.frequency ?? 1;
  let amp = options.amplitude ?? 1;
  const normalize = options.normalize ?? true;

  let sum = 0;
  let maxAmp = 0;

  for (let i = 0; i < octaves; i++) {
    sum += amp * noise.noise2D(x * freq, y * freq);
    maxAmp += amp;
    freq *= lacunarity;
    amp *= gain;
  }

  return normalize && maxAmp > 0 ? sum / maxAmp : sum;
}

/** 3D Fractional Brownian Motion (fBM). */
export function fbm3D(x: number, y: number, z: number, options: FbmOptions = {}): number {
  const noise = options.noise ?? DEFAULT_NOISE;
  const octaves = Math.max(1, Math.floor(options.octaves ?? 5));
  const lacunarity = options.lacunarity ?? 2.02;
  const gain = options.gain ?? 0.5;
  let freq = options.frequency ?? 1;
  let amp = options.amplitude ?? 1;
  const normalize = options.normalize ?? true;

  let sum = 0;
  let maxAmp = 0;

  for (let i = 0; i < octaves; i++) {
    sum += amp * noise.noise3D(x * freq, y * freq, z * freq);
    maxAmp += amp;
    freq *= lacunarity;
    amp *= gain;
  }

  return normalize && maxAmp > 0 ? sum / maxAmp : sum;
}

/** 2D Musgrave ridged multifractal noise (sharp mountain ridges & crystal veins). */
export function ridgedMultifractal2D(x: number, y: number, options: RidgedOptions = {}): number {
  const noise = options.noise ?? DEFAULT_NOISE;
  const octaves = Math.max(1, Math.floor(options.octaves ?? 5));
  const lacunarity = options.lacunarity ?? 2.1;
  const gain = options.gain ?? 0.5;
  const ridgeOffset = options.ridgeOffset ?? 1.0;
  const ridgePower = options.ridgePower ?? 2.0;
  const weightGain = options.weightGain ?? 2.0;
  const normalize = options.normalize ?? true;

  let freq = options.frequency ?? 1;
  let amp = options.amplitude ?? 1;
  let weight = 1;
  let sum = 0;
  let maxAmp = 0;

  for (let i = 0; i < octaves; i++) {
    let signal = ridgeOffset - Math.abs(noise.noise2D(x * freq, y * freq));
    signal = Math.max(0, signal);
    signal = Math.pow(signal, ridgePower) * weight;
    weight = Math.min(1, Math.max(0, signal * weightGain));

    sum += signal * amp;
    maxAmp += amp;
    freq *= lacunarity;
    amp *= gain;
  }

  return normalize && maxAmp > 0 ? sum / maxAmp : sum;
}

/** 3D Musgrave ridged multifractal noise. */
export function ridgedMultifractal3D(
  x: number,
  y: number,
  z: number,
  options: RidgedOptions = {},
): number {
  const noise = options.noise ?? DEFAULT_NOISE;
  const octaves = Math.max(1, Math.floor(options.octaves ?? 5));
  const lacunarity = options.lacunarity ?? 2.1;
  const gain = options.gain ?? 0.5;
  const ridgeOffset = options.ridgeOffset ?? 1.0;
  const ridgePower = options.ridgePower ?? 2.0;
  const weightGain = options.weightGain ?? 2.0;
  const normalize = options.normalize ?? true;

  let freq = options.frequency ?? 1;
  let amp = options.amplitude ?? 1;
  let weight = 1;
  let sum = 0;
  let maxAmp = 0;

  for (let i = 0; i < octaves; i++) {
    let signal = ridgeOffset - Math.abs(noise.noise3D(x * freq, y * freq, z * freq));
    signal = Math.max(0, signal);
    signal = Math.pow(signal, ridgePower) * weight;
    weight = Math.min(1, Math.max(0, signal * weightGain));

    sum += signal * amp;
    maxAmp += amp;
    freq *= lacunarity;
    amp *= gain;
  }

  return normalize && maxAmp > 0 ? sum / maxAmp : sum;
}

/** 2D billowed turbulence (`sum amp * |n|`). Returns values nominally in `[0, 1]` when normalized. */
export function billowed2D(x: number, y: number, options: FbmOptions = {}): number {
  const noise = options.noise ?? DEFAULT_NOISE;
  const octaves = Math.max(1, Math.floor(options.octaves ?? 5));
  const lacunarity = options.lacunarity ?? 2.0;
  const gain = options.gain ?? 0.5;
  let freq = options.frequency ?? 1;
  let amp = options.amplitude ?? 1;
  const normalize = options.normalize ?? true;

  let sum = 0;
  let maxAmp = 0;

  for (let i = 0; i < octaves; i++) {
    sum += amp * Math.abs(noise.noise2D(x * freq, y * freq));
    maxAmp += amp;
    freq *= lacunarity;
    amp *= gain;
  }

  return normalize && maxAmp > 0 ? sum / maxAmp : sum;
}

/** 3D billowed turbulence (`sum amp * |n|`). */
export function billowed3D(x: number, y: number, z: number, options: FbmOptions = {}): number {
  const noise = options.noise ?? DEFAULT_NOISE;
  const octaves = Math.max(1, Math.floor(options.octaves ?? 5));
  const lacunarity = options.lacunarity ?? 2.0;
  const gain = options.gain ?? 0.5;
  let freq = options.frequency ?? 1;
  let amp = options.amplitude ?? 1;
  const normalize = options.normalize ?? true;

  let sum = 0;
  let maxAmp = 0;

  for (let i = 0; i < octaves; i++) {
    sum += amp * Math.abs(noise.noise3D(x * freq, y * freq, z * freq));
    maxAmp += amp;
    freq *= lacunarity;
    amp *= gain;
  }

  return normalize && maxAmp > 0 ? sum / maxAmp : sum;
}

/** 2D domain-warped fBM (optionally double-warped per Inigo Quilez's formulation). */
export function domainWarp2D(x: number, y: number, options: DomainWarpOptions = {}): DomainWarpResult2D {
  const strength = options.warpStrength ?? 1.25;
  const doubleWarp = options.doubleWarp ?? true;
  const baseOpts: FbmOptions = {
    octaves: options.octaves ?? 4,
    lacunarity: options.lacunarity ?? 2.02,
    gain: options.gain ?? 0.5,
    frequency: options.frequency ?? 1,
    amplitude: 1,
    normalize: true,
    noise: options.noise ?? DEFAULT_NOISE,
  };

  const qx = fbm2D(x, y, baseOpts);
  const qy = fbm2D(x + WARP_OFF_1, y + WARP_OFF_2, baseOpts);

  let wx = x + strength * qx;
  let wy = y + strength * qy;

  if (doubleWarp) {
    const rx = fbm2D(wx + WARP_OFF_3, wy + WARP_OFF_4, baseOpts);
    const ry = fbm2D(wx + WARP_OFF_5, wy + WARP_OFF_6, baseOpts);
    wx = x + strength * rx;
    wy = y + strength * ry;
  }

  const finalAmp = options.amplitude ?? 1;
  const value = finalAmp * fbm2D(wx, wy, baseOpts);
  return { value, warpedX: wx, warpedY: wy };
}

/** 3D domain-warped fBM (optionally double-warped for organic volumetric flows). */
export function domainWarp3D(
  x: number,
  y: number,
  z: number,
  options: DomainWarpOptions = {},
): DomainWarpResult3D {
  const strength = options.warpStrength ?? 1.15;
  const doubleWarp = options.doubleWarp ?? false;
  const baseOpts: FbmOptions = {
    octaves: options.octaves ?? 4,
    lacunarity: options.lacunarity ?? 2.02,
    gain: options.gain ?? 0.5,
    frequency: options.frequency ?? 1,
    amplitude: 1,
    normalize: true,
    noise: options.noise ?? DEFAULT_NOISE,
  };

  const qx = fbm3D(x, y, z, baseOpts);
  const qy = fbm3D(x + WARP_OFF_1, y + WARP_OFF_2, z + WARP_OFF_3, baseOpts);
  const qz = fbm3D(x + WARP_OFF_4, y + WARP_OFF_5, z + WARP_OFF_6, baseOpts);

  let wx = x + strength * qx;
  let wy = y + strength * qy;
  let wz = z + strength * qz;

  if (doubleWarp) {
    const rx = fbm3D(wx + 2.3, wy + 8.1, wz + 4.7, baseOpts);
    const ry = fbm3D(wx + 6.9, wy + 1.7, wz + 5.9, baseOpts);
    const rz = fbm3D(wx + 4.1, wy + 3.6, wz + 9.2, baseOpts);
    wx = x + strength * rx;
    wy = y + strength * ry;
    wz = z + strength * rz;
  }

  const finalAmp = options.amplitude ?? 1;
  const value = finalAmp * fbm3D(wx, wy, wz, baseOpts);
  return { value, warpedX: wx, warpedY: wy, warpedZ: wz };
}
