/**
 * Walrus Red Stuff Sliver Crystal Shader (`walrusSliverCrystal.glsl.ts`)
 *
 * Drives the erasure-coded 2D sliver shards orbiting inside the 3D Walrus Archive.
 * Supports:
 * - Per-shard radial explode offset via `aRadialDir` + `aShardIndex` attributes
 * - Deterministic Rodrigues axis tumble & hover levitation during explosion
 * - Cryptographic byte-entropy heatmap rim ramp (`uEntropy`)
 * - Hover X-ray wireframe barycentric edge glow (`uHover`, zero `fwidth` dependency)
 * - Damaged / offline storage node desaturation & Risk Rose pulse (`uDamaged`)
 * - Live Red Stuff reconstruction holographic scanline shimmer (`uReconstructing`)
 *
 * Compatible with Three.js ShaderMaterial (GLSL ES 1.00 / WebGL2 / SwiftShader).
 */

export interface SliverShaderUniform<T> {
  value: T;
}

export type Vec3Tuple = [number, number, number];

export interface WalrusSliverCrystalUniforms {
  [key: string]: SliverShaderUniform<unknown>;
  uTime: SliverShaderUniform<number>;
  uExplode: SliverShaderUniform<number>;
  uExplodeDistance: SliverShaderUniform<number>;
  uEntropy: SliverShaderUniform<number>;
  uHover: SliverShaderUniform<number>;
  uDamaged: SliverShaderUniform<number>;
  uReconstructing: SliverShaderUniform<number>;
  uWireframeWidth: SliverShaderUniform<number>;
  uBaseColor: SliverShaderUniform<Vec3Tuple>;
  uLowEntropyColor: SliverShaderUniform<Vec3Tuple>;
  uMidEntropyColor: SliverShaderUniform<Vec3Tuple>;
  uHighEntropyColor: SliverShaderUniform<Vec3Tuple>;
  uDamagedColor: SliverShaderUniform<Vec3Tuple>;
  uReconstructColor: SliverShaderUniform<Vec3Tuple>;
  uKeyLightDir: SliverShaderUniform<Vec3Tuple>;
  uKeyLightColor: SliverShaderUniform<Vec3Tuple>;
  uOpacity: SliverShaderUniform<number>;
}

export interface WalrusSliverCrystalOptions {
  explode?: number;
  explodeDistance?: number;
  entropy?: number;
  hover?: number;
  damaged?: number;
  reconstructing?: number;
  wireframeWidth?: number;
  baseColor?: Vec3Tuple;
  lowEntropyColor?: Vec3Tuple;
  midEntropyColor?: Vec3Tuple;
  highEntropyColor?: Vec3Tuple;
  damagedColor?: Vec3Tuple;
  reconstructColor?: Vec3Tuple;
  keyLightDir?: Vec3Tuple;
  keyLightColor?: Vec3Tuple;
  opacity?: number;
}

export const SHADER_META = {
  name: 'walrusSliverCrystal',
  description:
    'Walrus Red Stuff shard shader with per-shard radial explode displacement, entropy heatmap rim, hover X-ray barycentric wireframe glow, damaged node pulse, and reconstruction shimmer.',
  requiredAttributes: ['position', 'normal', 'uv', 'aRadialDir', 'aShardIndex', 'aBarycentric'] as const,
} as const;

export const VERTEX_SHADER = /* glsl */ `
precision highp float;

attribute vec3 aRadialDir;
attribute float aShardIndex;
attribute vec3 aBarycentric;

uniform float uTime;
uniform float uExplode;
uniform float uExplodeDistance;
uniform float uHover;
uniform float uDamaged;
uniform float uReconstructing;

varying vec3 vWorldPos;
varying vec3 vLocalPos;
varying vec3 vWorldNormal;
varying vec2 vUv;
varying vec3 vBarycentric;
varying float vShardIndex;
varying float vExplodeFactor;
varying float vPulsePhase;

vec3 safeNorm(vec3 v) {
  float l = length(v);
  return l > 0.0001 ? v / l : vec3(0.0, 1.0, 0.0);
}

/**
 * Rodrigues rotation around unit axis by angle radians.
 * Avoids GLSL ES 1.00 mat3(mat4) incompatibilities while staying exact.
 */
vec3 rotateAroundAxis(vec3 v, vec3 axis, float angle) {
  float s = sin(angle);
  float c = cos(angle);
  return v * c + cross(axis, v) * s + axis * dot(axis, v) * (1.0 - c);
}

void main() {
  vUv = uv;
  vBarycentric = aBarycentric;
  vShardIndex = aShardIndex;

  float seed = aShardIndex * 1.6180339;
  vPulsePhase = seed;

  vec3 radial = safeNorm(aRadialDir);
  float explodeCurve = clamp(uExplode, 0.0, 1.0);
  // Smooth ease-out cubic feel on radial displacement.
  float invE = 1.0 - explodeCurve;
  float easedExplode = 1.0 - invE * invE * invE;
  vExplodeFactor = easedExplode;

  // Per-shard deterministic axis wobble when exploded or reconstructing.
  vec3 rotAxis = safeNorm(vec3(
    sin(seed * 2.71 + 0.4),
    cos(seed * 1.93 + 1.1),
    sin(seed * 3.47 - 0.8)
  ));
  float tumbleAngle = easedExplode * (0.28 + 0.24 * sin(uTime * 0.8 + seed))
    + uReconstructing * 0.18 * sin(uTime * 4.2 + seed * 3.0);

  vec3 localP = rotateAroundAxis(position, rotAxis, tumbleAngle);
  vec3 localN = rotateAroundAxis(normal, rotAxis, tumbleAngle);

  // Subtle living hover & idle breathing drift.
  float floatWave = sin(uTime * 1.45 + seed * 2.3) * 0.032 * (0.35 + easedExplode * 0.65);
  float hoverLift = uHover * 0.065;
  float damageJitter = uDamaged * sin(uTime * 14.0 + seed * 9.0) * 0.008;

  // Reconstruction convergence wave: slight orbital spiral back toward origin.
  vec3 reconTangent = safeNorm(cross(radial, vec3(0.0, 1.0, 0.0)));
  vec3 reconOffset = reconTangent * sin(uTime * 5.0 + seed * 4.0) * 0.04 * uReconstructing;

  float distVariance = 0.72 + 0.56 * fract(sin(seed * 12.9898) * 43758.5453);
  vec3 offset = radial * (easedExplode * uExplodeDistance * distVariance + hoverLift + damageJitter)
    + vec3(0.0, floatWave, 0.0)
    + reconOffset;

  vec3 displacedPos = localP + offset;
  vLocalPos = displacedPos;

  vec4 worldPosition = modelMatrix * vec4(displacedPos, 1.0);
  vWorldPos = worldPosition.xyz;

  mat3 worldMat3 = mat3(
    modelMatrix[0].xyz,
    modelMatrix[1].xyz,
    modelMatrix[2].xyz
  );
  vWorldNormal = safeNorm(worldMat3 * localN);

  gl_Position = projectionMatrix * viewMatrix * worldPosition;
}
`;

export const FRAGMENT_SHADER = /* glsl */ `
precision highp float;

uniform float uTime;
uniform float uEntropy;
uniform float uHover;
uniform float uDamaged;
uniform float uReconstructing;
uniform float uWireframeWidth;
uniform vec3 uBaseColor;
uniform vec3 uLowEntropyColor;
uniform vec3 uMidEntropyColor;
uniform vec3 uHighEntropyColor;
uniform vec3 uDamagedColor;
uniform vec3 uReconstructColor;
uniform vec3 uKeyLightDir;
uniform vec3 uKeyLightColor;
uniform float uOpacity;

varying vec3 vWorldPos;
varying vec3 vLocalPos;
varying vec3 vWorldNormal;
varying vec2 vUv;
varying vec3 vBarycentric;
varying float vShardIndex;
varying float vExplodeFactor;
varying float vPulsePhase;

vec3 safeNorm(vec3 v) {
  float l = length(v);
  return l > 0.0001 ? v / l : vec3(0.0, 1.0, 0.0);
}

float hash21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

float crystalFacetNoise(vec2 uv) {
  vec2 i = floor(uv);
  vec2 f = fract(uv);
  f = f * f * (3.0 - 2.0 * f);
  float a = hash21(i);
  float b = hash21(i + vec2(1.0, 0.0));
  float c = hash21(i + vec2(0.0, 1.0));
  float d = hash21(i + vec2(1.0, 1.0));
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}

vec3 entropyRamp(float e) {
  float t = clamp(e, 0.0, 1.0);
  vec3 lowToMid = mix(uLowEntropyColor, uMidEntropyColor, smoothstep(0.0, 0.55, t));
  return mix(lowToMid, uHighEntropyColor, smoothstep(0.45, 1.0, t));
}

float schlickFresnel(float ndotv) {
  float r0 = 0.018;
  float inv = clamp(1.0 - ndotv, 0.0, 1.0);
  float inv2 = inv * inv;
  return r0 + (1.0 - r0) * (inv2 * inv2 * inv);
}

void main() {
  vec3 N = safeNorm(vWorldNormal);
  vec3 V = safeNorm(cameraPosition - vWorldPos);
  if (dot(N, V) < 0.0) {
    N = -N;
  }

  vec3 L = safeNorm(uKeyLightDir);
  vec3 H = safeNorm(L + V);

  float ndotv = clamp(dot(N, V), 0.0, 1.0);
  float ndotl = clamp((dot(N, L) + 0.35) / 1.35, 0.0, 1.0);
  float fresnel = schlickFresnel(ndotv);

  // Subtle crystalline micro-pattern across shard surface.
  float nA = crystalFacetNoise(vUv * 8.0 + vShardIndex * 0.73);
  float nB = crystalFacetNoise(vUv * 18.0 - vShardIndex * 1.19);
  float internalGrain = nA * 0.65 + nB * 0.35;

  // Beer-Lambert shard absorption tint.
  float thickness = 0.55 + (1.0 - ndotv) * 0.95;
  vec3 absorption = exp(-vec3(1.75, 0.58, 0.20) * thickness);
  vec3 coreColor = uBaseColor * absorption * (0.42 + 0.78 * ndotl);
  coreColor += vec3(0.03, 0.14, 0.24) * internalGrain * 0.45;

  // Entropy heatmap rim ramp (subtle shift per shard so neighboring slivers read clearly).
  float shardEntropy = clamp(uEntropy + (fract(vShardIndex * 0.37) - 0.5) * 0.18, 0.0, 1.0);
  vec3 heatColor = entropyRamp(shardEntropy);
  float rimFactor = pow(max(1.0 - ndotv, 0.0001), 2.2);
  vec3 entropyRim = heatColor * rimFactor * (0.85 + 0.45 * vExplodeFactor);

  // Crisp dielectric crystal specular highlight.
  float spec = pow(max(dot(N, H), 0.0001), 112.0) * 1.55;
  float sheen = pow(max(dot(N, H), 0.0001), 20.0) * 0.18;
  vec3 specular = uKeyLightColor * (spec + sheen);

  // Barycentric X-ray wireframe glow (no dFdx/fwidth needed — WebGL1/SwiftShader safe).
  float barySum = vBarycentric.x + vBarycentric.y + vBarycentric.z;
  float minBary;
  if (barySum > 0.01) {
    minBary = min(vBarycentric.x, min(vBarycentric.y, vBarycentric.z));
  } else {
    // Graceful UV perimeter edge fallback if a geometry omits barycentric data.
    vec2 uvEdge = min(vUv, 1.0 - vUv);
    minBary = min(uvEdge.x, uvEdge.y);
  }

  float edgeWidth = max(uWireframeWidth, 0.005) * (1.0 + uHover * 0.85);
  float wireLine = 1.0 - smoothstep(edgeWidth * 0.35, edgeWidth * 1.45, minBary);
  float hoverPulse = 0.72 + 0.28 * sin(uTime * 5.2 + vPulsePhase * 2.0);
  float baseEdgeGlow = wireLine * (0.16 + 0.32 * vExplodeFactor);
  float hoverEdgeGlow = wireLine * uHover * 1.65 * hoverPulse;

  // Combine intact crystal lighting.
  vec3 color = coreColor * (1.0 - uHover * 0.45)
    + entropyRim
    + specular * (1.0 - uHover * 0.25)
    + heatColor * (baseEdgeGlow + hoverEdgeGlow);

  // Reconstructing holographic scanline shimmer when recovering missing slivers.
  if (uReconstructing > 0.001) {
    float scanWave = sin(vWorldPos.y * 14.0 - uTime * 9.5 + vShardIndex * 0.85);
    float scanBand = smoothstep(0.58, 0.99, scanWave);
    float lattice = smoothstep(0.3, 0.95, sin(vUv.x * 38.0 + uTime * 4.0) * sin(vUv.y * 38.0 - uTime * 3.0));
    float reconGlow = (scanBand * 0.95 + lattice * 0.35 + wireLine * 0.75) * uReconstructing;
    color = mix(color, color * 0.65 + uReconstructColor * 0.9, clamp(uReconstructing * 0.48, 0.0, 0.65));
    color += uReconstructColor * reconGlow * 1.1;
  }

  // Damaged / offline storage node: desaturate slate core + Risk Rose warning pulse.
  if (uDamaged > 0.001) {
    float luma = dot(color, vec3(0.299, 0.587, 0.114));
    vec3 deadSlate = vec3(luma * 0.36, luma * 0.38, luma * 0.44);
    float alertPulse = 0.5 + 0.5 * sin(uTime * 6.4 + vPulsePhase * 1.7);
    float crackMask = smoothstep(0.62, 0.88, internalGrain);
    vec3 hazardGlow = uDamagedColor * (wireLine * (0.9 + 0.85 * alertPulse) + rimFactor * 0.85 * alertPulse + crackMask * 0.25);
    color = mix(color, deadSlate + hazardGlow, clamp(uDamaged, 0.0, 1.0));
  }

  // X-ray hover translucency exposes internal sliver wire structure cleanly.
  float xrayAlpha = mix(uOpacity * (0.76 + fresnel * 0.24), clamp(wireLine * 0.95 + rimFactor * 0.55 + 0.22, 0.0, 0.98), uHover * 0.72);
  float damageAlpha = mix(xrayAlpha, max(0.38, wireLine * 0.95), uDamaged * 0.65);

  gl_FragColor = vec4(max(color, vec3(0.0)), clamp(damageAlpha, 0.0, 1.0));
}
`;

/**
 * Typed factory for Walrus Red Stuff sliver crystal uniforms.
 */
export function createWalrusSliverCrystalUniforms(
  options: WalrusSliverCrystalOptions = {},
): WalrusSliverCrystalUniforms {
  return {
    uTime: { value: 0 },
    uExplode: { value: options.explode ?? 0 },
    uExplodeDistance: { value: options.explodeDistance ?? 1.45 },
    uEntropy: { value: options.entropy ?? 0.52 },
    uHover: { value: options.hover ?? 0 },
    uDamaged: { value: options.damaged ?? 0 },
    uReconstructing: { value: options.reconstructing ?? 0 },
    uWireframeWidth: { value: options.wireframeWidth ?? 0.032 },
    uBaseColor: { value: options.baseColor ?? [0.68, 0.88, 0.99] },
    // Arctic Cobalt #38BDF8 -> linear.
    uLowEntropyColor: { value: options.lowEntropyColor ?? [0.04, 0.51, 0.94] },
    // Clean Aqua #2DD4BF -> linear.
    uMidEntropyColor: { value: options.midEntropyColor ?? [0.03, 0.66, 0.52] },
    // Mystic Gold #F59E0B -> linear.
    uHighEntropyColor: { value: options.highEntropyColor ?? [0.91, 0.34, 0.02] },
    // Risk Rose #F43F5E -> linear.
    uDamagedColor: { value: options.damagedColor ?? [0.91, 0.06, 0.12] },
    // Bright aqua-cobalt reconstruction beacon.
    uReconstructColor: { value: options.reconstructColor ?? [0.09, 0.85, 0.78] },
    uKeyLightDir: { value: options.keyLightDir ?? [0.55, 0.72, 0.42] },
    uKeyLightColor: { value: options.keyLightColor ?? [0.87, 0.93, 1.0] },
    uOpacity: { value: options.opacity ?? 0.92 },
  };
}
