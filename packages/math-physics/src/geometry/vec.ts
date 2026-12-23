/**
 * Zero-dependency vector, quaternion, and column-major 4x4 matrix math primitives.
 * Provides both immutable functional helpers and zero-allocation `*Into` / `*Mut` variants.
 */

export interface Vec2 {
  x: number;
  y: number;
}

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface Vec4 {
  x: number;
  y: number;
  z: number;
  w: number;
}

export interface Quat {
  x: number;
  y: number;
  z: number;
  w: number;
}

/** Column-major 4x4 transformation matrix (OpenGL / WebGL / Three.js convention). */
export type Mat4 = Float64Array;

const EPSILON = 1e-12;

export function clamp(value: number, min: number, max: number): number {
  return value < min ? min : value > max ? max : value;
}

export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

// ============================================================================
// Vec2
// ============================================================================

export function vec2(x = 0, y = 0): Vec2 {
  return { x, y };
}

export function vec2Clone(v: Vec2): Vec2 {
  return { x: v.x, y: v.y };
}

export function vec2Add(a: Vec2, b: Vec2): Vec2 {
  return { x: a.x + b.x, y: a.y + b.y };
}

export function vec2Sub(a: Vec2, b: Vec2): Vec2 {
  return { x: a.x - b.x, y: a.y - b.y };
}

export function vec2Scale(v: Vec2, s: number): Vec2 {
  return { x: v.x * s, y: v.y * s };
}

export function vec2Dot(a: Vec2, b: Vec2): number {
  return a.x * b.x + a.y * b.y;
}

/** 2D scalar cross product (z-component of `a x b`). */
export function vec2Cross(a: Vec2, b: Vec2): number {
  return a.x * b.y - a.y * b.x;
}

export function vec2LengthSq(v: Vec2): number {
  return v.x * v.x + v.y * v.y;
}

export function vec2Length(v: Vec2): number {
  return Math.hypot(v.x, v.y);
}

export function vec2Distance(a: Vec2, b: Vec2): number {
  return Math.hypot(b.x - a.x, b.y - a.y);
}

export function vec2Normalize(v: Vec2): Vec2 {
  const len = Math.hypot(v.x, v.y);
  if (len <= EPSILON) return { x: 0, y: 0 };
  const inv = 1 / len;
  return { x: v.x * inv, y: v.y * inv };
}

export function vec2Lerp(a: Vec2, b: Vec2, t: number): Vec2 {
  return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
}

export function vec2Rotate(v: Vec2, angleRad: number): Vec2 {
  const c = Math.cos(angleRad);
  const s = Math.sin(angleRad);
  return { x: v.x * c - v.y * s, y: v.x * s + v.y * c };
}

export function vec2Perp(v: Vec2): Vec2 {
  return { x: -v.y, y: v.x };
}

// ============================================================================
// Vec3
// ============================================================================

export function vec3(x = 0, y = 0, z = 0): Vec3 {
  return { x, y, z };
}

export function vec3Clone(v: Vec3): Vec3 {
  return { x: v.x, y: v.y, z: v.z };
}

export function vec3Set(out: Vec3, x: number, y: number, z: number): Vec3 {
  out.x = x;
  out.y = y;
  out.z = z;
  return out;
}

export function vec3Copy(out: Vec3, src: Vec3): Vec3 {
  out.x = src.x;
  out.y = src.y;
  out.z = src.z;
  return out;
}

export function vec3Add(a: Vec3, b: Vec3): Vec3 {
  return { x: a.x + b.x, y: a.y + b.y, z: a.z + b.z };
}

export function vec3AddInto(out: Vec3, a: Vec3, b: Vec3): Vec3 {
  out.x = a.x + b.x;
  out.y = a.y + b.y;
  out.z = a.z + b.z;
  return out;
}

export function vec3AddScaled(a: Vec3, b: Vec3, scale: number): Vec3 {
  return { x: a.x + b.x * scale, y: a.y + b.y * scale, z: a.z + b.z * scale };
}

export function vec3AddScaledMut(target: Vec3, delta: Vec3, scale: number): Vec3 {
  target.x += delta.x * scale;
  target.y += delta.y * scale;
  target.z += delta.z * scale;
  return target;
}

export function vec3Sub(a: Vec3, b: Vec3): Vec3 {
  return { x: a.x - b.x, y: a.y - b.y, z: a.z - b.z };
}

export function vec3SubInto(out: Vec3, a: Vec3, b: Vec3): Vec3 {
  out.x = a.x - b.x;
  out.y = a.y - b.y;
  out.z = a.z - b.z;
  return out;
}

export function vec3Scale(v: Vec3, s: number): Vec3 {
  return { x: v.x * s, y: v.y * s, z: v.z * s };
}

export function vec3ScaleMut(v: Vec3, s: number): Vec3 {
  v.x *= s;
  v.y *= s;
  v.z *= s;
  return v;
}

export function vec3Negate(v: Vec3): Vec3 {
  return { x: -v.x, y: -v.y, z: -v.z };
}

export function vec3Dot(a: Vec3, b: Vec3): number {
  return a.x * b.x + a.y * b.y + a.z * b.z;
}

export function vec3Cross(a: Vec3, b: Vec3): Vec3 {
  return {
    x: a.y * b.z - a.z * b.y,
    y: a.z * b.x - a.x * b.z,
    z: a.x * b.y - a.y * b.x,
  };
}

export function vec3CrossInto(out: Vec3, a: Vec3, b: Vec3): Vec3 {
  const ax = a.x;
  const ay = a.y;
  const az = a.z;
  const bx = b.x;
  const by = b.y;
  const bz = b.z;
  out.x = ay * bz - az * by;
  out.y = az * bx - ax * bz;
  out.z = ax * by - ay * bx;
  return out;
}

export function vec3LengthSq(v: Vec3): number {
  return v.x * v.x + v.y * v.y + v.z * v.z;
}

export function vec3Length(v: Vec3): number {
  return Math.sqrt(v.x * v.x + v.y * v.y + v.z * v.z);
}

export function vec3DistanceSq(a: Vec3, b: Vec3): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const dz = b.z - a.z;
  return dx * dx + dy * dy + dz * dz;
}

export function vec3Distance(a: Vec3, b: Vec3): number {
  return Math.sqrt(vec3DistanceSq(a, b));
}

export function vec3Normalize(v: Vec3): Vec3 {
  const len = vec3Length(v);
  if (len <= EPSILON) return { x: 0, y: 0, z: 0 };
  const inv = 1 / len;
  return { x: v.x * inv, y: v.y * inv, z: v.z * inv };
}

export function vec3NormalizeMut(v: Vec3): Vec3 {
  const len = vec3Length(v);
  if (len <= EPSILON) {
    v.x = 0;
    v.y = 0;
    v.z = 0;
    return v;
  }
  const inv = 1 / len;
  v.x *= inv;
  v.y *= inv;
  v.z *= inv;
  return v;
}

export function vec3Lerp(a: Vec3, b: Vec3, t: number): Vec3 {
  return {
    x: a.x + (b.x - a.x) * t,
    y: a.y + (b.y - a.y) * t,
    z: a.z + (b.z - a.z) * t,
  };
}

/** Spherical linear interpolation between two unit direction vectors. */
export function vec3Slerp(a: Vec3, b: Vec3, t: number): Vec3 {
  const ua = vec3Normalize(a);
  const ub = vec3Normalize(b);
  const dot = clamp(vec3Dot(ua, ub), -1, 1);

  if (dot > 0.999995) {
    return vec3Normalize(vec3Lerp(ua, ub, t));
  }
  if (dot < -0.999995) {
    // Choose a deterministic orthogonal axis for antipodal interpolation.
    const axis = Math.abs(ua.x) < 0.9 ? vec3(1, 0, 0) : vec3(0, 1, 0);
    const ortho = vec3Normalize(vec3Cross(ua, axis));
    const angle = Math.PI * t;
    return vec3Add(vec3Scale(ua, Math.cos(angle)), vec3Scale(ortho, Math.sin(angle)));
  }

  const theta = Math.acos(dot);
  const sinTheta = Math.sin(theta);
  const wA = Math.sin((1 - t) * theta) / sinTheta;
  const wB = Math.sin(t * theta) / sinTheta;
  return {
    x: ua.x * wA + ub.x * wB,
    y: ua.y * wA + ub.y * wB,
    z: ua.z * wA + ub.z * wB,
  };
}

export function vec3Reflect(incident: Vec3, unitNormal: Vec3): Vec3 {
  const d = 2 * vec3Dot(incident, unitNormal);
  return {
    x: incident.x - unitNormal.x * d,
    y: incident.y - unitNormal.y * d,
    z: incident.z - unitNormal.z * d,
  };
}

export function vec3Project(v: Vec3, onto: Vec3): Vec3 {
  const denom = vec3LengthSq(onto);
  if (denom <= EPSILON) return { x: 0, y: 0, z: 0 };
  return vec3Scale(onto, vec3Dot(v, onto) / denom);
}

export function vec3Angle(a: Vec3, b: Vec3): number {
  const denom = Math.sqrt(vec3LengthSq(a) * vec3LengthSq(b));
  if (denom <= EPSILON) return 0;
  return Math.acos(clamp(vec3Dot(a, b) / denom, -1, 1));
}

export function vec3Min(a: Vec3, b: Vec3): Vec3 {
  return { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), z: Math.min(a.z, b.z) };
}

export function vec3Max(a: Vec3, b: Vec3): Vec3 {
  return { x: Math.max(a.x, b.x), y: Math.max(a.y, b.y), z: Math.max(a.z, b.z) };
}

export function vec3Clamp(v: Vec3, min: Vec3, max: Vec3): Vec3 {
  return {
    x: clamp(v.x, min.x, max.x),
    y: clamp(v.y, min.y, max.y),
    z: clamp(v.z, min.z, max.z),
  };
}

// ============================================================================
// Vec4
// ============================================================================

export function vec4(x = 0, y = 0, z = 0, w = 0): Vec4 {
  return { x, y, z, w };
}

export function vec4Add(a: Vec4, b: Vec4): Vec4 {
  return { x: a.x + b.x, y: a.y + b.y, z: a.z + b.z, w: a.w + b.w };
}

export function vec4Sub(a: Vec4, b: Vec4): Vec4 {
  return { x: a.x - b.x, y: a.y - b.y, z: a.z - b.z, w: a.w - b.w };
}

export function vec4Scale(v: Vec4, s: number): Vec4 {
  return { x: v.x * s, y: v.y * s, z: v.z * s, w: v.w * s };
}

export function vec4Dot(a: Vec4, b: Vec4): number {
  return a.x * b.x + a.y * b.y + a.z * b.z + a.w * b.w;
}

export function vec4Length(v: Vec4): number {
  return Math.sqrt(vec4Dot(v, v));
}

export function vec4Normalize(v: Vec4): Vec4 {
  const len = vec4Length(v);
  if (len <= EPSILON) return { x: 0, y: 0, z: 0, w: 0 };
  const inv = 1 / len;
  return { x: v.x * inv, y: v.y * inv, z: v.z * inv, w: v.w * inv };
}

export function vec4Lerp(a: Vec4, b: Vec4, t: number): Vec4 {
  return {
    x: a.x + (b.x - a.x) * t,
    y: a.y + (b.y - a.y) * t,
    z: a.z + (b.z - a.z) * t,
    w: a.w + (b.w - a.w) * t,
  };
}

// ============================================================================
// Quat
// ============================================================================

export function quat(x = 0, y = 0, z = 0, w = 1): Quat {
  return { x, y, z, w };
}

export function quatIdentity(): Quat {
  return { x: 0, y: 0, z: 0, w: 1 };
}

export function quatClone(q: Quat): Quat {
  return { x: q.x, y: q.y, z: q.z, w: q.w };
}

export function quatDot(a: Quat, b: Quat): number {
  return a.x * b.x + a.y * b.y + a.z * b.z + a.w * b.w;
}

export function quatNormalize(q: Quat): Quat {
  const len = Math.sqrt(q.x * q.x + q.y * q.y + q.z * q.z + q.w * q.w);
  if (len <= EPSILON) return quatIdentity();
  const inv = 1 / len;
  return { x: q.x * inv, y: q.y * inv, z: q.z * inv, w: q.w * inv };
}

export function quatConjugate(q: Quat): Quat {
  return { x: -q.x, y: -q.y, z: -q.z, w: q.w };
}

export function quatInverse(q: Quat): Quat {
  const n2 = q.x * q.x + q.y * q.y + q.z * q.z + q.w * q.w;
  if (n2 <= EPSILON) return quatIdentity();
  const inv = 1 / n2;
  return { x: -q.x * inv, y: -q.y * inv, z: -q.z * inv, w: q.w * inv };
}

export function quatMultiply(a: Quat, b: Quat): Quat {
  return {
    x: a.w * b.x + a.x * b.w + a.y * b.z - a.z * b.y,
    y: a.w * b.y - a.x * b.z + a.y * b.w + a.z * b.x,
    z: a.w * b.z + a.x * b.y - a.y * b.x + a.z * b.w,
    w: a.w * b.w - a.x * b.x - a.y * b.y - a.z * b.z,
  };
}

export function quatFromAxisAngle(axis: Vec3, angleRad: number): Quat {
  const u = vec3Normalize(axis);
  const half = angleRad * 0.5;
  const s = Math.sin(half);
  return quatNormalize({ x: u.x * s, y: u.y * s, z: u.z * s, w: Math.cos(half) });
}

export function quatToAxisAngle(q: Quat): { axis: Vec3; angle: number } {
  const uq = quatNormalize(q);
  const w = clamp(uq.w, -1, 1);
  const angle = 2 * Math.acos(w);
  const s = Math.sqrt(Math.max(0, 1 - w * w));
  if (s < 1e-6) {
    return { axis: { x: 1, y: 0, z: 0 }, angle: 0 };
  }
  return { axis: { x: uq.x / s, y: uq.y / s, z: uq.z / s }, angle };
}

/** Intrinsic XYZ Euler angles (radians) to unit quaternion. */
export function quatFromEuler(rx: number, ry: number, rz: number): Quat {
  const cx = Math.cos(rx * 0.5);
  const sx = Math.sin(rx * 0.5);
  const cy = Math.cos(ry * 0.5);
  const sy = Math.sin(ry * 0.5);
  const cz = Math.cos(rz * 0.5);
  const sz = Math.sin(rz * 0.5);
  return quatNormalize({
    x: sx * cy * cz + cx * sy * sz,
    y: cx * sy * cz - sx * cy * sz,
    z: cx * cy * sz + sx * sy * cz,
    w: cx * cy * cz - sx * sy * sz,
  });
}

/** Shortest-arc quaternion rotating direction `from` onto direction `to`. */
export function quatFromUnitVectors(from: Vec3, to: Vec3): Quat {
  const f = vec3Normalize(from);
  const t = vec3Normalize(to);
  const r = vec3Dot(f, t) + 1;
  if (r < 1e-6) {
    const ortho = Math.abs(f.x) > Math.abs(f.z) ? vec3(-f.y, f.x, 0) : vec3(0, -f.z, f.y);
    return quatNormalize({ x: ortho.x, y: ortho.y, z: ortho.z, w: 0 });
  }
  const c = vec3Cross(f, t);
  return quatNormalize({ x: c.x, y: c.y, z: c.z, w: r });
}

export function quatRotateVec3(q: Quat, v: Vec3): Vec3 {
  const uvx = q.y * v.z - q.z * v.y;
  const uvy = q.z * v.x - q.x * v.z;
  const uvz = q.x * v.y - q.y * v.x;
  const uuvx = q.y * uvz - q.z * uvy;
  const uuvy = q.z * uvx - q.x * uvz;
  const uuvz = q.x * uvy - q.y * uvx;
  return {
    x: v.x + 2 * (q.w * uvx + uuvx),
    y: v.y + 2 * (q.w * uvy + uuvy),
    z: v.z + 2 * (q.w * uvz + uuvz),
  };
}

export function quatNlerp(a: Quat, b: Quat, t: number): Quat {
  const sign = quatDot(a, b) < 0 ? -1 : 1;
  return quatNormalize({
    x: a.x + (b.x * sign - a.x) * t,
    y: a.y + (b.y * sign - a.y) * t,
    z: a.z + (b.z * sign - a.z) * t,
    w: a.w + (b.w * sign - a.w) * t,
  });
}

export function quatSlerp(a: Quat, b: Quat, t: number): Quat {
  const qa = quatNormalize(a);
  let qb = quatNormalize(b);
  let cosHalf = quatDot(qa, qb);
  if (cosHalf < 0) {
    cosHalf = -cosHalf;
    qb = { x: -qb.x, y: -qb.y, z: -qb.z, w: -qb.w };
  }
  if (cosHalf > 0.99995) {
    return quatNlerp(qa, qb, t);
  }
  const halfTheta = Math.acos(clamp(cosHalf, -1, 1));
  const sinHalf = Math.sqrt(1 - cosHalf * cosHalf);
  const wA = Math.sin((1 - t) * halfTheta) / sinHalf;
  const wB = Math.sin(t * halfTheta) / sinHalf;
  return {
    x: qa.x * wA + qb.x * wB,
    y: qa.y * wA + qb.y * wB,
    z: qa.z * wA + qb.z * wB,
    w: qa.w * wA + qb.w * wB,
  };
}

/** Quaternion exponential map from a half-angle rotation vector `v = (axis * theta / 2)`. */
export function quatExp(v: Vec3): Quat {
  const theta = vec3Length(v);
  if (theta < 1e-8) {
    return quatNormalize({ x: v.x, y: v.y, z: v.z, w: 1 });
  }
  const s = Math.sin(theta) / theta;
  return { x: v.x * s, y: v.y * s, z: v.z * s, w: Math.cos(theta) };
}

/** Quaternion logarithm map returning the shortest half-angle rotation vector. */
export function quatLog(q: Quat): Vec3 {
  let uq = quatNormalize(q);
  if (uq.w < 0) {
    uq = { x: -uq.x, y: -uq.y, z: -uq.z, w: -uq.w };
  }
  const vLen = Math.sqrt(uq.x * uq.x + uq.y * uq.y + uq.z * uq.z);
  if (vLen < 1e-8) {
    return { x: uq.x, y: uq.y, z: uq.z };
  }
  const theta = Math.atan2(vLen, clamp(uq.w, -1, 1));
  const s = theta / vLen;
  return { x: uq.x * s, y: uq.y * s, z: uq.z * s };
}

// ============================================================================
// Mat4 (column-major Float64Array[16])
// ============================================================================

export function mat4Identity(): Mat4 {
  const m = new Float64Array(16);
  m[0] = 1;
  m[5] = 1;
  m[10] = 1;
  m[15] = 1;
  return m;
}

export function mat4Multiply(a: Mat4, b: Mat4): Mat4 {
  const out = new Float64Array(16);
  for (let col = 0; col < 4; col++) {
    const b0 = b[col * 4] ?? 0;
    const b1 = b[col * 4 + 1] ?? 0;
    const b2 = b[col * 4 + 2] ?? 0;
    const b3 = b[col * 4 + 3] ?? 0;
    for (let row = 0; row < 4; row++) {
      out[col * 4 + row] =
        (a[row] ?? 0) * b0 +
        (a[4 + row] ?? 0) * b1 +
        (a[8 + row] ?? 0) * b2 +
        (a[12 + row] ?? 0) * b3;
    }
  }
  return out;
}

export function mat4Transpose(m: Mat4): Mat4 {
  const out = new Float64Array(16);
  for (let r = 0; r < 4; r++) {
    for (let c = 0; c < 4; c++) {
      out[c * 4 + r] = m[r * 4 + c] ?? 0;
    }
  }
  return out;
}

export function mat4Translation(t: Vec3): Mat4 {
  const m = mat4Identity();
  m[12] = t.x;
  m[13] = t.y;
  m[14] = t.z;
  return m;
}

export function mat4Scale(s: Vec3): Mat4 {
  const m = mat4Identity();
  m[0] = s.x;
  m[5] = s.y;
  m[10] = s.z;
  return m;
}

export function mat4FromQuat(q: Quat): Mat4 {
  const u = quatNormalize(q);
  const { x, y, z, w } = u;
  const x2 = x + x;
  const y2 = y + y;
  const z2 = z + z;
  const xx = x * x2;
  const xy = x * y2;
  const xz = x * z2;
  const yy = y * y2;
  const yz = y * z2;
  const zz = z * z2;
  const wx = w * x2;
  const wy = w * y2;
  const wz = w * z2;

  const m = new Float64Array(16);
  m[0] = 1 - (yy + zz);
  m[1] = xy + wz;
  m[2] = xz - wy;
  m[3] = 0;
  m[4] = xy - wz;
  m[5] = 1 - (xx + zz);
  m[6] = yz + wx;
  m[7] = 0;
  m[8] = xz + wy;
  m[9] = yz - wx;
  m[10] = 1 - (xx + yy);
  m[11] = 0;
  m[12] = 0;
  m[13] = 0;
  m[14] = 0;
  m[15] = 1;
  return m;
}

export function mat4Compose(position: Vec3, rotation: Quat, scale: Vec3): Mat4 {
  const m = mat4FromQuat(rotation);
  m[0] = (m[0] ?? 0) * scale.x;
  m[1] = (m[1] ?? 0) * scale.x;
  m[2] = (m[2] ?? 0) * scale.x;
  m[4] = (m[4] ?? 0) * scale.y;
  m[5] = (m[5] ?? 0) * scale.y;
  m[6] = (m[6] ?? 0) * scale.y;
  m[8] = (m[8] ?? 0) * scale.z;
  m[9] = (m[9] ?? 0) * scale.z;
  m[10] = (m[10] ?? 0) * scale.z;
  m[12] = position.x;
  m[13] = position.y;
  m[14] = position.z;
  return m;
}

export function mat4LookAt(eye: Vec3, target: Vec3, up: Vec3): Mat4 {
  const zAxis = vec3Normalize(vec3Sub(eye, target));
  const xAxis = vec3Normalize(vec3Cross(up, zAxis));
  const yAxis = vec3Cross(zAxis, xAxis);

  const m = new Float64Array(16);
  m[0] = xAxis.x;
  m[1] = yAxis.x;
  m[2] = zAxis.x;
  m[3] = 0;
  m[4] = xAxis.y;
  m[5] = yAxis.y;
  m[6] = zAxis.y;
  m[7] = 0;
  m[8] = xAxis.z;
  m[9] = yAxis.z;
  m[10] = zAxis.z;
  m[11] = 0;
  m[12] = -vec3Dot(xAxis, eye);
  m[13] = -vec3Dot(yAxis, eye);
  m[14] = -vec3Dot(zAxis, eye);
  m[15] = 1;
  return m;
}

export function mat4Perspective(fovYRad: number, aspect: number, near: number, far: number): Mat4 {
  const f = 1 / Math.tan(fovYRad * 0.5);
  const nf = 1 / (near - far);
  const m = new Float64Array(16);
  m[0] = f / aspect;
  m[5] = f;
  m[10] = (far + near) * nf;
  m[11] = -1;
  m[14] = 2 * far * near * nf;
  return m;
}

export function mat4Determinant(m: Mat4): number {
  const a00 = m[0] ?? 0, a01 = m[1] ?? 0, a02 = m[2] ?? 0, a03 = m[3] ?? 0;
  const a10 = m[4] ?? 0, a11 = m[5] ?? 0, a12 = m[6] ?? 0, a13 = m[7] ?? 0;
  const a20 = m[8] ?? 0, a21 = m[9] ?? 0, a22 = m[10] ?? 0, a23 = m[11] ?? 0;
  const a30 = m[12] ?? 0, a31 = m[13] ?? 0, a32 = m[14] ?? 0, a33 = m[15] ?? 0;

  const b00 = a00 * a11 - a01 * a10;
  const b01 = a00 * a12 - a02 * a10;
  const b02 = a00 * a13 - a03 * a10;
  const b03 = a01 * a12 - a02 * a11;
  const b04 = a01 * a13 - a03 * a11;
  const b05 = a02 * a13 - a03 * a12;
  const b06 = a20 * a31 - a21 * a30;
  const b07 = a20 * a32 - a22 * a30;
  const b08 = a20 * a33 - a23 * a30;
  const b09 = a21 * a32 - a22 * a31;
  const b10 = a21 * a33 - a23 * a31;
  const b11 = a22 * a33 - a23 * a32;

  return b00 * b11 - b01 * b10 + b02 * b09 + b03 * b08 - b04 * b07 + b05 * b06;
}

export function mat4Invert(m: Mat4): Mat4 | null {
  const a00 = m[0] ?? 0, a01 = m[1] ?? 0, a02 = m[2] ?? 0, a03 = m[3] ?? 0;
  const a10 = m[4] ?? 0, a11 = m[5] ?? 0, a12 = m[6] ?? 0, a13 = m[7] ?? 0;
  const a20 = m[8] ?? 0, a21 = m[9] ?? 0, a22 = m[10] ?? 0, a23 = m[11] ?? 0;
  const a30 = m[12] ?? 0, a31 = m[13] ?? 0, a32 = m[14] ?? 0, a33 = m[15] ?? 0;

  const b00 = a00 * a11 - a01 * a10;
  const b01 = a00 * a12 - a02 * a10;
  const b02 = a00 * a13 - a03 * a10;
  const b03 = a01 * a12 - a02 * a11;
  const b04 = a01 * a13 - a03 * a11;
  const b05 = a02 * a13 - a03 * a12;
  const b06 = a20 * a31 - a21 * a30;
  const b07 = a20 * a32 - a22 * a30;
  const b08 = a20 * a33 - a23 * a30;
  const b09 = a21 * a32 - a22 * a31;
  const b10 = a21 * a33 - a23 * a31;
  const b11 = a22 * a33 - a23 * a32;

  const det = b00 * b11 - b01 * b10 + b02 * b09 + b03 * b08 - b04 * b07 + b05 * b06;
  if (Math.abs(det) <= 1e-15) return null;
  const invDet = 1 / det;

  const out = new Float64Array(16);
  out[0] = (a11 * b11 - a12 * b10 + a13 * b09) * invDet;
  out[1] = (a02 * b10 - a01 * b11 - a03 * b09) * invDet;
  out[2] = (a31 * b05 - a32 * b04 + a33 * b03) * invDet;
  out[3] = (a22 * b04 - a21 * b05 - a23 * b03) * invDet;
  out[4] = (a12 * b08 - a10 * b11 - a13 * b07) * invDet;
  out[5] = (a00 * b11 - a02 * b08 + a03 * b07) * invDet;
  out[6] = (a32 * b02 - a30 * b05 - a33 * b01) * invDet;
  out[7] = (a20 * b05 - a22 * b02 + a23 * b01) * invDet;
  out[8] = (a10 * b10 - a11 * b08 + a13 * b06) * invDet;
  out[9] = (a01 * b08 - a00 * b10 - a03 * b06) * invDet;
  out[10] = (a30 * b04 - a31 * b02 + a33 * b00) * invDet;
  out[11] = (a21 * b02 - a20 * b04 - a23 * b00) * invDet;
  out[12] = (a11 * b07 - a10 * b09 - a12 * b06) * invDet;
  out[13] = (a00 * b09 - a01 * b07 + a02 * b06) * invDet;
  out[14] = (a31 * b01 - a30 * b03 - a32 * b00) * invDet;
  out[15] = (a20 * b03 - a21 * b01 + a22 * b00) * invDet;
  return out;
}

export function mat4TransformPoint(m: Mat4, p: Vec3): Vec3 {
  const w = (m[3] ?? 0) * p.x + (m[7] ?? 0) * p.y + (m[11] ?? 0) * p.z + (m[15] ?? 1);
  const invW = Math.abs(w) > EPSILON ? 1 / w : 1;
  return {
    x: ((m[0] ?? 0) * p.x + (m[4] ?? 0) * p.y + (m[8] ?? 0) * p.z + (m[12] ?? 0)) * invW,
    y: ((m[1] ?? 0) * p.x + (m[5] ?? 0) * p.y + (m[9] ?? 0) * p.z + (m[13] ?? 0)) * invW,
    z: ((m[2] ?? 0) * p.x + (m[6] ?? 0) * p.y + (m[10] ?? 0) * p.z + (m[14] ?? 0)) * invW,
  };
}

export function mat4TransformDirection(m: Mat4, d: Vec3): Vec3 {
  return {
    x: (m[0] ?? 0) * d.x + (m[4] ?? 0) * d.y + (m[8] ?? 0) * d.z,
    y: (m[1] ?? 0) * d.x + (m[5] ?? 0) * d.y + (m[9] ?? 0) * d.z,
    z: (m[2] ?? 0) * d.x + (m[6] ?? 0) * d.y + (m[10] ?? 0) * d.z,
  };
}
