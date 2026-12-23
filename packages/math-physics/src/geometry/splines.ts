/**
 * Splines, constant-speed arc-length lookup parameterization, cubic Bezier curves,
 * elevated great-circle arcs, and a complete easing function library.
 */

import {
  clamp,
  vec3,
  vec3Add,
  vec3Cross,
  vec3Distance,
  vec3Dot,
  vec3Length,
  vec3Normalize,
  vec3Scale,
  vec3Slerp,
  vec3Sub,
  type Vec3,
} from './vec.js';

export interface SplineFrame {
  position: Vec3;
  tangent: Vec3;
  normal: Vec3;
  binormal: Vec3;
}

export interface ArcLengthSample {
  u: number;
  distance: number;
}

function getVec3OrThrow(points: readonly Vec3[], idx: number): Vec3 {
  const p = points[idx];
  if (!p) {
    throw new Error(`Missing control point at index ${idx}`);
  }
  return p;
}

function knotDelta(p0: Vec3, p1: Vec3, alpha: number): number {
  const d = vec3Distance(p0, p1);
  return Math.max(1e-6, Math.pow(d, alpha));
}

/**
 * Evaluates a single segment of a generalized Catmull-Rom curve between `p1` and `p2`
 * using the Barry & Goldman pyramidal formulation.
 *
 * `alpha = 0.0` (uniform), `alpha = 0.5` (centripetal — prevents cusps/loops),
 * `alpha = 1.0` (chordal).
 */
export function evaluateCatmullRomSegment(
  p0: Vec3,
  p1: Vec3,
  p2: Vec3,
  p3: Vec3,
  localT: number,
  alpha = 0.5,
): Vec3 {
  const t0 = 0;
  const t1 = t0 + knotDelta(p0, p1, alpha);
  const t2 = t1 + knotDelta(p1, p2, alpha);
  const t3 = t2 + knotDelta(p2, p3, alpha);
  const t = t1 + (t2 - t1) * clamp(localT, 0, 1);

  const a1 = lerpWeighted(p0, p1, t0, t1, t);
  const a2 = lerpWeighted(p1, p2, t1, t2, t);
  const a3 = lerpWeighted(p2, p3, t2, t3, t);

  const b1 = lerpWeighted(a1, a2, t0, t2, t);
  const b2 = lerpWeighted(a2, a3, t1, t3, t);

  return lerpWeighted(b1, b2, t1, t2, t);
}

function lerpWeighted(a: Vec3, b: Vec3, ta: number, tb: number, t: number): Vec3 {
  const denom = tb - ta;
  if (Math.abs(denom) < 1e-12) {
    return { x: a.x, y: a.y, z: a.z };
  }
  const wa = (tb - t) / denom;
  const wb = (t - ta) / denom;
  return {
    x: a.x * wa + b.x * wb,
    y: a.y * wa + b.y * wb,
    z: a.z * wa + b.z * wb,
  };
}

/**
 * Centripetal Catmull-Rom 3D spline with precomputed arc-length lookup table
 * for smooth constant-speed camera rails and ribbons.
 */
export class CentripetalCatmullRomSpline {
  readonly points: readonly Vec3[];
  readonly closed: boolean;
  readonly alpha: number;
  readonly arcTable: readonly ArcLengthSample[];
  readonly totalLength: number;

  constructor(points: readonly Vec3[], options: { closed?: boolean; alpha?: number; lutSegments?: number } = {}) {
    if (points.length < 2) {
      throw new Error('Catmull-Rom spline requires at least 2 control points');
    }
    this.points = points.map((p) => ({ x: p.x, y: p.y, z: p.z }));
    this.closed = options.closed ?? false;
    this.alpha = clamp(options.alpha ?? 0.5, 0, 1);

    const segCount = this.closed ? this.points.length : this.points.length - 1;
    const lutSegments = Math.max(segCount * 8, options.lutSegments ?? segCount * 24);
    const table: ArcLengthSample[] = [];
    let cumulative = 0;
    let prev = this.getPointAtParam(0);
    table.push({ u: 0, distance: 0 });

    for (let i = 1; i <= lutSegments; i++) {
      const u = i / lutSegments;
      const cur = this.getPointAtParam(u);
      cumulative += vec3Distance(prev, cur);
      table.push({ u, distance: cumulative });
      prev = cur;
    }

    this.arcTable = table;
    this.totalLength = cumulative;
  }

  /** Evaluates position directly at spline parameter `u` in `[0, 1]`. */
  getPointAtParam(u: number): Vec3 {
    const n = this.points.length;
    const clampedU = this.closed ? ((u % 1) + 1) % 1 : clamp(u, 0, 1);
    const segCount = this.closed ? n : n - 1;
    const scaled = clampedU * segCount;
    const segIndex = Math.min(segCount - 1, Math.floor(scaled));
    const localT = scaled - segIndex;

    if (this.closed) {
      const p0 = getVec3OrThrow(this.points, (segIndex - 1 + n) % n);
      const p1 = getVec3OrThrow(this.points, segIndex % n);
      const p2 = getVec3OrThrow(this.points, (segIndex + 1) % n);
      const p3 = getVec3OrThrow(this.points, (segIndex + 2) % n);
      return evaluateCatmullRomSegment(p0, p1, p2, p3, localT, this.alpha);
    }

    const p1 = getVec3OrThrow(this.points, segIndex);
    const p2 = getVec3OrThrow(this.points, segIndex + 1);
    // Extrapolate virtual endpoint ghosts for open curves.
    const p0 =
      segIndex > 0 ? getVec3OrThrow(this.points, segIndex - 1) : vec3Sub(vec3Scale(p1, 2), p2);
    const p3 =
      segIndex + 2 < n ? getVec3OrThrow(this.points, segIndex + 2) : vec3Sub(vec3Scale(p2, 2), p1);
    return evaluateCatmullRomSegment(p0, p1, p2, p3, localT, this.alpha);
  }

  /** Maps arc length distance `s` (in world units) to spline parameter `u` via binary search. */
  distanceToParam(distance: number): number {
    if (this.totalLength <= 1e-12) return 0;
    const clampedS = this.closed
      ? ((distance % this.totalLength) + this.totalLength) % this.totalLength
      : clamp(distance, 0, this.totalLength);

    let lo = 0;
    let hi = this.arcTable.length - 1;
    while (lo < hi - 1) {
      const mid = (lo + hi) >>> 1;
      const sample = this.arcTable[mid];
      if (sample && sample.distance <= clampedS) {
        lo = mid;
      } else {
        hi = mid;
      }
    }

    const a = this.arcTable[lo];
    const b = this.arcTable[hi];
    if (!a || !b) return 0;
    const span = b.distance - a.distance;
    const frac = span > 1e-12 ? (clampedS - a.distance) / span : 0;
    return a.u + (b.u - a.u) * frac;
  }

  /** Constant-speed position lookup at world-space distance `s`. */
  getPointAtDistance(distance: number): Vec3 {
    return this.getPointAtParam(this.distanceToParam(distance));
  }

  /** Constant-speed position lookup at normalized arc fraction `t` in `[0, 1]`. */
  getPointAtArcFraction(t: number): Vec3 {
    const f = this.closed ? ((t % 1) + 1) % 1 : clamp(t, 0, 1);
    return this.getPointAtDistance(f * this.totalLength);
  }

  /** Normalized unit tangent at spline parameter `u` via central finite differences. */
  getTangentAtParam(u: number, h = 1e-4): Vec3 {
    const u0 = this.closed ? u - h : Math.max(0, u - h);
    const u1 = this.closed ? u + h : Math.min(1, u + h);
    return vec3Normalize(vec3Sub(this.getPointAtParam(u1), this.getPointAtParam(u0)));
  }

  /** Normalized unit tangent at normalized arc fraction `t` in `[0, 1]`. */
  getTangentAtArcFraction(t: number, h = 1e-4): Vec3 {
    return this.getTangentAtParam(this.distanceToParam(t * this.totalLength), h);
  }

  /** Samples uniformly spaced points along arc length. */
  sampleUniform(count: number): Vec3[] {
    const n = Math.max(2, Math.floor(count));
    const out: Vec3[] = [];
    const denom = this.closed ? n : n - 1;
    for (let i = 0; i < n; i++) {
      out.push(this.getPointAtArcFraction(i / denom));
    }
    return out;
  }

  /** Computes twist-minimized parallel-transport (Bishop) frames along the curve. */
  computeFrames(segmentCount: number): SplineFrame[] {
    const count = Math.max(2, Math.floor(segmentCount));
    const positions: Vec3[] = [];
    const tangents: Vec3[] = [];
    const denom = this.closed ? count : count - 1;

    for (let i = 0; i < count; i++) {
      const f = i / denom;
      positions.push(this.getPointAtArcFraction(f));
      tangents.push(this.getTangentAtArcFraction(f));
    }

    const t0 = tangents[0] ?? vec3(0, 0, 1);
    const refUp = Math.abs(vec3Dot(t0, vec3(0, 1, 0))) < 0.9 ? vec3(0, 1, 0) : vec3(1, 0, 0);
    let normal = vec3Normalize(vec3Cross(vec3Cross(t0, refUp), t0));
    if (vec3Length(normal) < 1e-6) {
      normal = vec3(0, 1, 0);
    }

    const frames: SplineFrame[] = [];
    for (let i = 0; i < count; i++) {
      const pos = positions[i] ?? vec3();
      const tan = tangents[i] ?? vec3(0, 0, 1);
      if (i > 0) {
        const prevTan = tangents[i - 1] ?? tan;
        const axis = vec3Cross(prevTan, tan);
        const axisLen = vec3Length(axis);
        if (axisLen > 1e-7) {
          const uAxis = vec3Scale(axis, 1 / axisLen);
          const angle = Math.acos(clamp(vec3Dot(prevTan, tan), -1, 1));
          // Rodrigues rotation formula.
          const c = Math.cos(angle);
          const s = Math.sin(angle);
          const cross = vec3Cross(uAxis, normal);
          const dot = vec3Dot(uAxis, normal);
          normal = vec3Normalize(
            vec3Add(
              vec3Add(vec3Scale(normal, c), vec3Scale(cross, s)),
              vec3Scale(uAxis, dot * (1 - c)),
            ),
          );
        }
      }
      const binormal = vec3Normalize(vec3Cross(tan, normal));
      normal = vec3Normalize(vec3Cross(binormal, tan));
      frames.push({ position: pos, tangent: tan, normal, binormal });
    }
    return frames;
  }
}

// ============================================================================
// Cubic Bezier Curves
// ============================================================================

export function evaluateCubicBezier(p0: Vec3, p1: Vec3, p2: Vec3, p3: Vec3, t: number): Vec3 {
  const u = 1 - t;
  const u2 = u * u;
  const t2 = t * t;
  const w0 = u2 * u;
  const w1 = 3 * u2 * t;
  const w2 = 3 * u * t2;
  const w3 = t2 * t;
  return {
    x: p0.x * w0 + p1.x * w1 + p2.x * w2 + p3.x * w3,
    y: p0.y * w0 + p1.y * w1 + p2.y * w2 + p3.y * w3,
    z: p0.z * w0 + p1.z * w1 + p2.z * w2 + p3.z * w3,
  };
}

export function cubicBezierTangent(p0: Vec3, p1: Vec3, p2: Vec3, p3: Vec3, t: number): Vec3 {
  const u = 1 - t;
  const a = 3 * u * u;
  const b = 6 * u * t;
  const c = 3 * t * t;
  return {
    x: a * (p1.x - p0.x) + b * (p2.x - p1.x) + c * (p3.x - p2.x),
    y: a * (p1.y - p0.y) + b * (p2.y - p1.y) + c * (p3.y - p2.y),
    z: a * (p1.z - p0.z) + b * (p2.z - p1.z) + c * (p3.z - p2.z),
  };
}

export function cubicBezierSecondDerivative(p0: Vec3, p1: Vec3, p2: Vec3, p3: Vec3, t: number): Vec3 {
  const u = 1 - t;
  const a = 6 * u;
  const b = 6 * t;
  return {
    x: a * (p2.x - 2 * p1.x + p0.x) + b * (p3.x - 2 * p2.x + p1.x),
    y: a * (p2.y - 2 * p1.y + p0.y) + b * (p3.y - 2 * p2.y + p1.y),
    z: a * (p2.z - 2 * p1.z + p0.z) + b * (p3.z - 2 * p2.z + p1.z),
  };
}

export function sampleCubicBezier(
  p0: Vec3,
  p1: Vec3,
  p2: Vec3,
  p3: Vec3,
  segments = 32,
): Vec3[] {
  const n = Math.max(1, Math.floor(segments));
  const out: Vec3[] = [];
  for (let i = 0; i <= n; i++) {
    out.push(evaluateCubicBezier(p0, p1, p2, p3, i / n));
  }
  return out;
}

/**
 * Samples an elevated spherical great-circle arc between two surface points around `center`.
 * Altitude rises smoothly as `sin(pi * t)` to `peakAltitude` above `radius`.
 */
export function sampleGreatCircleArc3D(
  start: Vec3,
  end: Vec3,
  options: {
    radius?: number;
    peakAltitude?: number;
    segments?: number;
    center?: Vec3;
  } = {},
): Vec3[] {
  const center = options.center ?? vec3(0, 0, 0);
  const startRel = vec3Sub(start, center);
  const endRel = vec3Sub(end, center);
  const baseRadius = options.radius ?? (vec3Length(startRel) + vec3Length(endRel)) * 0.5;
  const dirA = vec3Normalize(startRel);
  const dirB = vec3Normalize(endRel);
  const angle = Math.acos(clamp(vec3Dot(dirA, dirB), -1, 1));
  const peakAltitude = options.peakAltitude ?? baseRadius * Math.max(0.08, angle * 0.35);
  const segments = Math.max(2, Math.floor(options.segments ?? 48));

  const out: Vec3[] = [];
  for (let i = 0; i <= segments; i++) {
    const t = i / segments;
    const dir = vec3Slerp(dirA, dirB, t);
    const elevation = Math.sin(Math.PI * t) * peakAltitude;
    out.push(vec3Add(center, vec3Scale(dir, baseRadius + elevation)));
  }
  return out;
}

// ============================================================================
// Easing Library
// ============================================================================

export type EasingFn = (t: number) => number;

export const easings = {
  linear: (t: number): number => clamp(t, 0, 1),
  smoothstep: (t: number): number => {
    const x = clamp(t, 0, 1);
    return x * x * (3 - 2 * x);
  },
  smootherstep: (t: number): number => {
    const x = clamp(t, 0, 1);
    return x * x * x * (x * (x * 6 - 15) + 10);
  },
  inQuad: (t: number): number => {
    const x = clamp(t, 0, 1);
    return x * x;
  },
  outQuad: (t: number): number => {
    const x = clamp(t, 0, 1);
    return 1 - (1 - x) * (1 - x);
  },
  inOutQuad: (t: number): number => {
    const x = clamp(t, 0, 1);
    return x < 0.5 ? 2 * x * x : 1 - Math.pow(-2 * x + 2, 2) / 2;
  },
  inCubic: (t: number): number => {
    const x = clamp(t, 0, 1);
    return x * x * x;
  },
  outCubic: (t: number): number => {
    const x = clamp(t, 0, 1);
    return 1 - Math.pow(1 - x, 3);
  },
  inOutCubic: (t: number): number => {
    const x = clamp(t, 0, 1);
    return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
  },
  inQuart: (t: number): number => {
    const x = clamp(t, 0, 1);
    return x * x * x * x;
  },
  outQuart: (t: number): number => {
    const x = clamp(t, 0, 1);
    return 1 - Math.pow(1 - x, 4);
  },
  inOutQuart: (t: number): number => {
    const x = clamp(t, 0, 1);
    return x < 0.5 ? 8 * x * x * x * x : 1 - Math.pow(-2 * x + 2, 4) / 2;
  },
  inQuint: (t: number): number => {
    const x = clamp(t, 0, 1);
    return x * x * x * x * x;
  },
  outQuint: (t: number): number => {
    const x = clamp(t, 0, 1);
    return 1 - Math.pow(1 - x, 5);
  },
  inOutQuint: (t: number): number => {
    const x = clamp(t, 0, 1);
    return x < 0.5 ? 16 * x * x * x * x * x : 1 - Math.pow(-2 * x + 2, 5) / 2;
  },
  inSine: (t: number): number => {
    const x = clamp(t, 0, 1);
    return 1 - Math.cos((x * Math.PI) / 2);
  },
  outSine: (t: number): number => {
    const x = clamp(t, 0, 1);
    return Math.sin((x * Math.PI) / 2);
  },
  inOutSine: (t: number): number => {
    const x = clamp(t, 0, 1);
    return -(Math.cos(Math.PI * x) - 1) / 2;
  },
  inExpo: (t: number): number => {
    const x = clamp(t, 0, 1);
    return x === 0 ? 0 : Math.pow(2, 10 * x - 10);
  },
  outExpo: (t: number): number => {
    const x = clamp(t, 0, 1);
    return x === 1 ? 1 : 1 - Math.pow(2, -10 * x);
  },
  inOutExpo: (t: number): number => {
    const x = clamp(t, 0, 1);
    if (x === 0) return 0;
    if (x === 1) return 1;
    return x < 0.5 ? Math.pow(2, 20 * x - 10) / 2 : (2 - Math.pow(2, -20 * x + 10)) / 2;
  },
  inCirc: (t: number): number => {
    const x = clamp(t, 0, 1);
    return 1 - Math.sqrt(Math.max(0, 1 - x * x));
  },
  outCirc: (t: number): number => {
    const x = clamp(t, 0, 1);
    return Math.sqrt(Math.max(0, 1 - Math.pow(x - 1, 2)));
  },
  inOutCirc: (t: number): number => {
    const x = clamp(t, 0, 1);
    return x < 0.5
      ? (1 - Math.sqrt(Math.max(0, 1 - Math.pow(2 * x, 2)))) / 2
      : (Math.sqrt(Math.max(0, 1 - Math.pow(-2 * x + 2, 2))) + 1) / 2;
  },
  inBack: (t: number): number => {
    const x = clamp(t, 0, 1);
    const c1 = 1.70158;
    const c3 = c1 + 1;
    return c3 * x * x * x - c1 * x * x;
  },
  outBack: (t: number): number => {
    const x = clamp(t, 0, 1);
    const c1 = 1.70158;
    const c3 = c1 + 1;
    return 1 + c3 * Math.pow(x - 1, 3) + c1 * Math.pow(x - 1, 2);
  },
  inOutBack: (t: number): number => {
    const x = clamp(t, 0, 1);
    const c1 = 1.70158;
    const c2 = c1 * 1.525;
    return x < 0.5
      ? (Math.pow(2 * x, 2) * ((c2 + 1) * 2 * x - c2)) / 2
      : (Math.pow(2 * x - 2, 2) * ((c2 + 1) * (x * 2 - 2) + c2) + 2) / 2;
  },
  outElastic: (t: number): number => {
    const x = clamp(t, 0, 1);
    if (x === 0 || x === 1) return x;
    const c4 = (2 * Math.PI) / 3;
    return Math.pow(2, -10 * x) * Math.sin((x * 10 - 0.75) * c4) + 1;
  },
  outBounce: (t: number): number => {
    let x = clamp(t, 0, 1);
    const n1 = 7.5625;
    const d1 = 2.75;
    if (x < 1 / d1) {
      return n1 * x * x;
    } else if (x < 2 / d1) {
      x -= 1.5 / d1;
      return n1 * x * x + 0.75;
    } else if (x < 2.5 / d1) {
      x -= 2.25 / d1;
      return n1 * x * x + 0.9375;
    }
    x -= 2.625 / d1;
    return n1 * x * x + 0.984375;
  },
} as const;

/**
 * Constructs a CSS-style cubic-bezier easing curve `cubic-bezier(x1, y1, x2, y2)`
 * solved via Newton-Raphson with bisection fallback.
 */
export function createCubicBezierEasing(x1: number, y1: number, x2: number, y2: number): EasingFn {
  const cx = 3 * x1;
  const bx = 3 * (x2 - x1) - cx;
  const ax = 1 - cx - bx;

  const cy = 3 * y1;
  const by = 3 * (y2 - y1) - cy;
  const ay = 1 - cy - by;

  const sampleX = (u: number) => ((ax * u + bx) * u + cx) * u;
  const sampleY = (u: number) => ((ay * u + by) * u + cy) * u;
  const sampleDX = (u: number) => (3 * ax * u + 2 * bx) * u + cx;

  return (t: number): number => {
    const x = clamp(t, 0, 1);
    if (x === 0 || x === 1) return x;
    let u = x;
    let lo = 0;
    let hi = 1;
    for (let i = 0; i < 8; i++) {
      const err = sampleX(u) - x;
      if (Math.abs(err) < 1e-7) return sampleY(u);
      const dx = sampleDX(u);
      if (Math.abs(dx) < 1e-6) break;
      if (err > 0) hi = u;
      else lo = u;
      u -= err / dx;
      if (u < lo || u > hi) {
        u = 0.5 * (lo + hi);
      }
    }
    for (let i = 0; i < 16; i++) {
      const mid = 0.5 * (lo + hi);
      if (sampleX(mid) < x) lo = mid;
      else hi = mid;
    }
    return sampleY(0.5 * (lo + hi));
  };
}
