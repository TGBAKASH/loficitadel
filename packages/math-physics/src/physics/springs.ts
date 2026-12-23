/**
 * Analytically solved & semi-implicit critically damped second-order spring integrators
 * (1D, 3D, angular/quaternion), physical spring presets, and deterministic shard
 * explode/snap choreography controller.
 */

import {
  clamp,
  quatExp,
  quatIdentity,
  quatInverse,
  quatLog,
  quatMultiply,
  quatNormalize,
  vec3,
  vec3Add,
  vec3Length,
  vec3Scale,
  vec3Sub,
  type Quat,
  type Vec3,
} from '../geometry/vec.js';
import { Xoshiro128StarStar } from '../prng/xoshiro128.js';

export interface SpringParams {
  /** Spring constant `k` (`N/m`). */
  stiffness: number;
  /** Viscous damping coefficient `c` (`N·s/m`). Critical damping is `2 * sqrt(k * m)`. */
  damping: number;
  /** Mass `m` (`kg`). */
  mass: number;
}

export type SpringPresetName = 'snappy' | 'glacial' | 'heavy' | 'elastic';

/** Physical spring presets tuned for UI camera snaps, glacial floating shards, heavy doors, and bouncy accents. */
export const SPRING_PRESETS: Record<SpringPresetName, SpringParams> = {
  snappy: { stiffness: 360, damping: 38, mass: 1 },
  glacial: { stiffness: 32, damping: 11.3, mass: 1 },
  heavy: { stiffness: 120, damping: 31, mass: 2 },
  elastic: { stiffness: 260, damping: 14, mass: 1 },
};

/** Constructs physical spring parameters from natural frequency `omega0` (rad/s) and damping ratio `zeta`. */
export function springFromFrequencyDamping(
  naturalFreqRadPerSec: number,
  dampingRatio = 1,
  mass = 1,
): SpringParams {
  const m = Math.max(1e-6, mass);
  const w = Math.max(1e-6, naturalFreqRadPerSec);
  const z = Math.max(0, dampingRatio);
  return {
    mass: m,
    stiffness: m * w * w,
    damping: 2 * z * Math.sqrt(m * m * w * w),
  };
}

export interface SpringState1D {
  position: number;
  velocity: number;
}

export interface SpringState3D {
  position: Vec3;
  velocity: Vec3;
}

export interface QuatSpringState {
  orientation: Quat;
  /** Angular velocity vector in world space (rad/s). */
  angularVelocity: Vec3;
}

/**
 * Exact closed-form analytical solution for a 1D damped harmonic oscillator:
 * `m x'' + c x' + k (x - target) = 0`.
 *
 * Unconditionally stable for arbitrarily large `dt` across all three regimes:
 * critically damped (`ζ ≈ 1`), underdamped (`ζ < 1`), and overdamped (`ζ > 1`).
 */
export function stepSpring1DExact(
  state: SpringState1D,
  target: number,
  params: SpringParams,
  dt: number,
): SpringState1D {
  if (dt <= 0) return { position: state.position, velocity: state.velocity };

  const m = Math.max(1e-8, params.mass);
  const k = Math.max(0, params.stiffness);
  const c = Math.max(0, params.damping);
  if (k === 0) {
    // Pure viscous decay with zero stiffness.
    if (c === 0) {
      return { position: state.position + state.velocity * dt, velocity: state.velocity };
    }
    const gamma = c / m;
    const e = Math.exp(-gamma * dt);
    return {
      position: state.position + (state.velocity / gamma) * (1 - e),
      velocity: state.velocity * e,
    };
  }

  const omega0 = Math.sqrt(k / m);
  const zeta = c / (2 * Math.sqrt(k * m));
  const x0 = state.position - target;
  const v0 = state.velocity;

  if (Math.abs(zeta - 1) < 1e-4) {
    // Critically damped regime.
    const e = Math.exp(-omega0 * dt);
    const a = x0;
    const b = v0 + omega0 * x0;
    const x = (a + b * dt) * e;
    const v = (b - omega0 * (a + b * dt)) * e;
    return { position: target + x, velocity: v };
  }

  if (zeta < 1) {
    // Underdamped oscillatory regime.
    const omegaD = omega0 * Math.sqrt(1 - zeta * zeta);
    const e = Math.exp(-zeta * omega0 * dt);
    const cos = Math.cos(omegaD * dt);
    const sin = Math.sin(omegaD * dt);
    const b = (v0 + zeta * omega0 * x0) / omegaD;
    const x = e * (x0 * cos + b * sin);
    const v =
      e *
      ((b * omegaD - zeta * omega0 * x0) * cos - (x0 * omegaD + zeta * omega0 * b) * sin);
    return { position: target + x, velocity: v };
  }

  // Overdamped regime.
  const disc = Math.sqrt(zeta * zeta - 1);
  const r1 = -omega0 * (zeta - disc);
  const r2 = -omega0 * (zeta + disc);
  const c2 = (v0 - r1 * x0) / (r2 - r1);
  const c1 = x0 - c2;
  const e1 = Math.exp(r1 * dt);
  const e2 = Math.exp(r2 * dt);
  const x = c1 * e1 + c2 * e2;
  const v = c1 * r1 * e1 + c2 * r2 * e2;
  return { position: target + x, velocity: v };
}

/** Semi-implicit (symplectic) Euler integrator for 1D spring with internal substepping. */
export function stepSpring1DSemiImplicit(
  state: SpringState1D,
  target: number,
  params: SpringParams,
  dt: number,
  maxSubstep = 1 / 120,
): SpringState1D {
  if (dt <= 0) return { position: state.position, velocity: state.velocity };
  const m = Math.max(1e-8, params.mass);
  const steps = Math.max(1, Math.ceil(dt / Math.max(1e-5, maxSubstep)));
  const h = dt / steps;
  let pos = state.position;
  let vel = state.velocity;

  for (let i = 0; i < steps; i++) {
    const force = -params.stiffness * (pos - target) - params.damping * vel;
    vel += (force / m) * h;
    pos += vel * h;
  }

  return { position: pos, velocity: vel };
}

/** Exact analytical 3D spring step (independent axes share identical eigenvalues). */
export function stepSpring3DExact(
  state: SpringState3D,
  target: Vec3,
  params: SpringParams,
  dt: number,
): SpringState3D {
  const sx = stepSpring1DExact({ position: state.position.x, velocity: state.velocity.x }, target.x, params, dt);
  const sy = stepSpring1DExact({ position: state.position.y, velocity: state.velocity.y }, target.y, params, dt);
  const sz = stepSpring1DExact({ position: state.position.z, velocity: state.velocity.z }, target.z, params, dt);
  return {
    position: { x: sx.position, y: sy.position, z: sz.position },
    velocity: { x: sx.velocity, y: sy.velocity, z: sz.velocity },
  };
}

/** Semi-implicit Euler 3D spring integrator with internal substepping. */
export function stepSpring3DSemiImplicit(
  state: SpringState3D,
  target: Vec3,
  params: SpringParams,
  dt: number,
  maxSubstep = 1 / 120,
): SpringState3D {
  if (dt <= 0) {
    return {
      position: { ...state.position },
      velocity: { ...state.velocity },
    };
  }
  const m = Math.max(1e-8, params.mass);
  const steps = Math.max(1, Math.ceil(dt / Math.max(1e-5, maxSubstep)));
  const h = dt / steps;
  let px = state.position.x, py = state.position.y, pz = state.position.z;
  let vx = state.velocity.x, vy = state.velocity.y, vz = state.velocity.z;

  for (let i = 0; i < steps; i++) {
    const fx = -params.stiffness * (px - target.x) - params.damping * vx;
    const fy = -params.stiffness * (py - target.y) - params.damping * vy;
    const fz = -params.stiffness * (pz - target.z) - params.damping * vz;
    vx += (fx / m) * h;
    vy += (fy / m) * h;
    vz += (fz / m) * h;
    px += vx * h;
    py += vy * h;
    pz += vz * h;
  }

  return { position: { x: px, y: py, z: pz }, velocity: { x: vx, y: vy, z: vz } };
}

/**
 * Steps a quaternion angular spring toward `target` using shortest-arc Lie-algebra
 * error (`2 * log(target * q^-1)`) integrated via substepped semi-implicit Euler.
 */
export function stepQuatSpring(
  state: QuatSpringState,
  target: Quat,
  params: SpringParams,
  dt: number,
  maxSubstep = 1 / 120,
): QuatSpringState {
  if (dt <= 0) {
    return {
      orientation: quatNormalize(state.orientation),
      angularVelocity: { ...state.angularVelocity },
    };
  }

  const m = Math.max(1e-8, params.mass);
  const steps = Math.max(1, Math.ceil(dt / Math.max(1e-5, maxSubstep)));
  const h = dt / steps;
  const qTarget = quatNormalize(target);
  let q = quatNormalize(state.orientation);
  let omega = { ...state.angularVelocity };

  for (let i = 0; i < steps; i++) {
    const errQ = quatMultiply(qTarget, quatInverse(q));
    // `quatLog` returns half-angle vector -> multiply by 2 for full rotation error in radians.
    const rotError = vec3Scale(quatLog(errQ), 2);
    const torque = vec3Sub(
      vec3Scale(rotError, params.stiffness),
      vec3Scale(omega, params.damping),
    );
    omega = vec3Add(omega, vec3Scale(torque, h / m));
    const dq = quatExp(vec3Scale(omega, h * 0.5));
    q = quatNormalize(quatMultiply(dq, q));
  }

  return { orientation: q, angularVelocity: omega };
}

// ============================================================================
// Shard Explode / Snap Choreography Controller
// ============================================================================

export interface ShardDefinition {
  restPosition: Vec3;
  restRotation?: Quat;
  restScale?: number;
  explodeDirection?: Vec3;
  explodeDistance?: number;
  tumbleAxis?: Vec3;
  tumbleAngleRad?: number;
  delaySeconds?: number;
}

export interface ShardTransformState {
  index: number;
  position: Vec3;
  rotation: Quat;
  scale: number;
  settleError: number;
}

interface InternalShard {
  restPosition: Vec3;
  restRotation: Quat;
  restScale: number;
  explodedPosition: Vec3;
  explodedRotation: Quat;
  delaySeconds: number;
  posSpring: SpringState3D;
  rotSpring: QuatSpringState;
  scaleSpring: SpringState1D;
  targetPosition: Vec3;
  targetRotation: Quat;
  targetScale: number;
  pendingPosition: Vec3;
  pendingRotation: Quat;
  pendingScale: number;
  delayRemaining: number;
}

/**
 * Coordinates spring-driven explode/assemble/snap choreography across an arbitrary
 * set of crystal shards with staggered launch delays and deterministic tumbling.
 */
export class ShardChoreographyController {
  private readonly shards: InternalShard[];
  private activeParams: SpringParams;
  private mode: 'assembled' | 'exploded' | 'custom' = 'assembled';
  private elapsedSeconds = 0;

  constructor(
    definitions: readonly ShardDefinition[],
    options: {
      seed?: number | string;
      preset?: SpringPresetName;
      params?: SpringParams;
      defaultExplodeDistance?: number;
      maxStaggerSeconds?: number;
    } = {},
  ) {
    const rng =
      typeof options.seed === 'string'
        ? Xoshiro128StarStar.fromString(options.seed)
        : new Xoshiro128StarStar(options.seed ?? 0x54a2d);
    const defaultDist = options.defaultExplodeDistance ?? 1.8;
    const maxStagger = Math.max(0, options.maxStaggerSeconds ?? 0.25);

    this.activeParams = options.params ?? SPRING_PRESETS[options.preset ?? 'snappy'];

    this.shards = definitions.map((def) => {
      const restPos = { ...def.restPosition };
      const restRot = quatNormalize(def.restRotation ?? quatIdentity());
      const restScale = def.restScale ?? 1;
      const radialLen = vec3Length(restPos);
      const fallbackDir = radialLen > 1e-6 ? vec3Scale(restPos, 1 / radialLen) : rng.unitSphere();
      const explodeDir = def.explodeDirection ?? fallbackDir;
      const explodeDist = def.explodeDistance ?? defaultDist * rng.range(0.65, 1.35);
      const explodedPosition = vec3Add(restPos, vec3Scale(explodeDir, explodeDist));

      const tumbleAxis = def.tumbleAxis ?? rng.unitSphere();
      const tumbleAngle = def.tumbleAngleRad ?? rng.range(0.45, 2.2);
      const half = tumbleAngle * 0.5;
      const axisLen = Math.max(1e-8, vec3Length(tumbleAxis));
      const sinH = Math.sin(half) / axisLen;
      const tumbleQ: Quat = quatNormalize({
        x: tumbleAxis.x * sinH,
        y: tumbleAxis.y * sinH,
        z: tumbleAxis.z * sinH,
        w: Math.cos(half),
      });
      const explodedRotation = quatNormalize(quatMultiply(tumbleQ, restRot));

      const delaySeconds = def.delaySeconds ?? (maxStagger > 0 ? rng.range(0, maxStagger) : 0);

      return {
        restPosition: restPos,
        restRotation: restRot,
        restScale,
        explodedPosition,
        explodedRotation,
        delaySeconds,
        posSpring: { position: { ...restPos }, velocity: vec3() },
        rotSpring: { orientation: { ...restRot }, angularVelocity: vec3() },
        scaleSpring: { position: restScale, velocity: 0 },
        targetPosition: { ...restPos },
        targetRotation: { ...restRot },
        targetScale: restScale,
        pendingPosition: { ...restPos },
        pendingRotation: { ...restRot },
        pendingScale: restScale,
        delayRemaining: 0,
      };
    });
  }

  get currentMode(): 'assembled' | 'exploded' | 'custom' {
    return this.mode;
  }

  setSpringParams(params: SpringParams | SpringPresetName): void {
    this.activeParams = typeof params === 'string' ? SPRING_PRESETS[params] : params;
  }

  /** Commands all shards to explode outward with staggered delays. */
  explode(preset: SpringPresetName | SpringParams = 'elastic', scaleMultiplier = 1): void {
    this.mode = 'exploded';
    this.setSpringParams(preset);
    for (const s of this.shards) {
      s.pendingPosition = { ...s.explodedPosition };
      s.pendingRotation = { ...s.explodedRotation };
      s.pendingScale = s.restScale * scaleMultiplier;
      s.delayRemaining = s.delaySeconds;
    }
  }

  /** Snaps all shards sharply back to their crystal rest pose. */
  snap(preset: SpringPresetName | SpringParams = 'snappy', staggered = true): void {
    this.mode = 'assembled';
    this.setSpringParams(preset);
    for (const s of this.shards) {
      s.pendingPosition = { ...s.restPosition };
      s.pendingRotation = { ...s.restRotation };
      s.pendingScale = s.restScale;
      s.delayRemaining = staggered ? s.delaySeconds * 0.6 : 0;
    }
  }

  /** Interpolates shard target poses between assembled (`0`) and exploded (`1`). */
  setProgressTarget(progress: number): void {
    const p = clamp(progress, 0, 1);
    this.mode = p === 0 ? 'assembled' : p === 1 ? 'exploded' : 'custom';
    for (const s of this.shards) {
      const targetPos = vec3Add(
        s.restPosition,
        vec3Scale(vec3Sub(s.explodedPosition, s.restPosition), p),
      );
      const rel = quatLog(quatMultiply(s.explodedRotation, quatInverse(s.restRotation)));
      const targetRot = quatNormalize(quatMultiply(quatExp(vec3Scale(rel, p)), s.restRotation));
      s.pendingPosition = targetPos;
      s.pendingRotation = targetRot;
      s.pendingScale = s.restScale;
      s.targetPosition = targetPos;
      s.targetRotation = targetRot;
      s.targetScale = s.restScale;
      s.delayRemaining = 0;
    }
  }

  /** Advances every shard spring by `dt` seconds and returns updated transforms. */
  update(dt: number): ShardTransformState[] {
    const clampedDt = Math.max(0, dt);
    this.elapsedSeconds += clampedDt;
    const out: ShardTransformState[] = [];

    for (let i = 0; i < this.shards.length; i++) {
      const s = this.shards[i];
      if (!s) continue;

      if (s.delayRemaining > 0) {
        s.delayRemaining = Math.max(0, s.delayRemaining - clampedDt);
        if (s.delayRemaining === 0) {
          s.targetPosition = { ...s.pendingPosition };
          s.targetRotation = { ...s.pendingRotation };
          s.targetScale = s.pendingScale;
        }
      } else {
        s.targetPosition = { ...s.pendingPosition };
        s.targetRotation = { ...s.pendingRotation };
        s.targetScale = s.pendingScale;
      }

      s.posSpring = stepSpring3DExact(s.posSpring, s.targetPosition, this.activeParams, clampedDt);
      s.rotSpring = stepQuatSpring(s.rotSpring, s.targetRotation, this.activeParams, clampedDt);
      s.scaleSpring = stepSpring1DExact(s.scaleSpring, s.targetScale, this.activeParams, clampedDt);

      const posErr = vec3Length(vec3Sub(s.posSpring.position, s.targetPosition));
      const velErr = vec3Length(s.posSpring.velocity);
      const rotErr = vec3Length(quatLog(quatMultiply(s.targetRotation, quatInverse(s.rotSpring.orientation)))) * 2;
      const settleError = posErr + velErr * 0.1 + rotErr * 0.25;

      out.push({
        index: i,
        position: { ...s.posSpring.position },
        rotation: { ...s.rotSpring.orientation },
        scale: s.scaleSpring.position,
        settleError,
      });
    }

    return out;
  }

  get totalElapsedSeconds(): number {
    return this.elapsedSeconds;
  }

  isSettled(epsilon = 1e-3): boolean {
    for (const s of this.shards) {
      if (s.delayRemaining > 0) return false;
      const posErr = vec3Length(vec3Sub(s.posSpring.position, s.targetPosition));
      const velErr = vec3Length(s.posSpring.velocity);
      const rotErr = vec3Length(quatLog(quatMultiply(s.targetRotation, quatInverse(s.rotSpring.orientation)))) * 2;
      if (posErr > epsilon || velErr > epsilon || rotErr > epsilon) return false;
    }
    return true;
  }
}
