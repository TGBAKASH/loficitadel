/**
 * Lofi Yeti Subsurface Fur Shader (`subsurfaceFur.glsl.ts`)
 *
 * Implements anisotropic Kajiya-Kay dual-lobe hair/fur specular highlights,
 * soft wrap diffuse subsurface scattering, icy cobalt backlit rim wrap,
 * warm quartz pedestal under-bounce, procedural fiber strand modulation,
 * and gentle frost-tip sparkle glints. Works both on solid sculpted Yeti meshes
 * (`uShellMode = 0.0`) and multi-shell alpha-tested fur layers (`uShellMode = 1.0`).
 *
 * Compatible with Three.js ShaderMaterial (GLSL ES 1.00 / WebGL2 / SwiftShader).
 */

export interface FurShaderUniform<T> {
  value: T;
}

export type Vec3Tuple = [number, number, number];

export interface SubsurfaceFurUniforms {
  [key: string]: FurShaderUniform<unknown>;
  uTime: FurShaderUniform<number>;
  uBaseColor: FurShaderUniform<Vec3Tuple>;
  uRootColor: FurShaderUniform<Vec3Tuple>;
  uTipColor: FurShaderUniform<Vec3Tuple>;
  uRimColor: FurShaderUniform<Vec3Tuple>;
  uScatterColor: FurShaderUniform<Vec3Tuple>;
  uBounceColor: FurShaderUniform<Vec3Tuple>;
  uKeyLightDir: FurShaderUniform<Vec3Tuple>;
  uKeyLightColor: FurShaderUniform<Vec3Tuple>;
  uRimLightDir: FurShaderUniform<Vec3Tuple>;
  uPrimarySpecColor: FurShaderUniform<Vec3Tuple>;
  uSecondarySpecColor: FurShaderUniform<Vec3Tuple>;
  uPrimaryShift: FurShaderUniform<number>;
  uSecondaryShift: FurShaderUniform<number>;
  uPrimaryExponent: FurShaderUniform<number>;
  uSecondaryExponent: FurShaderUniform<number>;
  uWrapAmount: FurShaderUniform<number>;
  uStrandScale: FurShaderUniform<number>;
  uFrostSparkle: FurShaderUniform<number>;
  uFlowDir: FurShaderUniform<Vec3Tuple>;
  uShellMode: FurShaderUniform<number>;
  uShellRatio: FurShaderUniform<number>;
  uFurLength: FurShaderUniform<number>;
  uWindStrength: FurShaderUniform<number>;
}

export interface SubsurfaceFurOptions {
  baseColor?: Vec3Tuple;
  rootColor?: Vec3Tuple;
  tipColor?: Vec3Tuple;
  rimColor?: Vec3Tuple;
  scatterColor?: Vec3Tuple;
  bounceColor?: Vec3Tuple;
  keyLightDir?: Vec3Tuple;
  keyLightColor?: Vec3Tuple;
  rimLightDir?: Vec3Tuple;
  primarySpecColor?: Vec3Tuple;
  secondarySpecColor?: Vec3Tuple;
  primaryShift?: number;
  secondaryShift?: number;
  primaryExponent?: number;
  secondaryExponent?: number;
  wrapAmount?: number;
  strandScale?: number;
  frostSparkle?: number;
  flowDir?: Vec3Tuple;
  shellMode?: number;
  shellRatio?: number;
  furLength?: number;
  windStrength?: number;
}

export const SHADER_META = {
  name: 'subsurfaceFur',
  description:
    'Lofi Yeti anisotropic Kajiya-Kay dual-lobe fur shader with soft wrap diffuse SSS, icy cobalt backlit rim scatter, and frost-tip sparkles.',
  requiredAttributes: ['position', 'normal', 'uv'] as const,
} as const;

export const VERTEX_SHADER = /* glsl */ `
precision highp float;

uniform float uTime;
uniform vec3 uFlowDir;
uniform float uShellMode;
uniform float uShellRatio;
uniform float uFurLength;
uniform float uWindStrength;

varying vec3 vWorldPos;
varying vec3 vLocalPos;
varying vec3 vWorldNormal;
varying vec3 vStrandTangent;
varying vec2 vUv;

vec3 safeNorm(vec3 v) {
  float l = length(v);
  return l > 0.0001 ? v / l : vec3(0.0, 1.0, 0.0);
}

void main() {
  vUv = uv;
  vLocalPos = position;

  float shellH = clamp(uShellRatio, 0.0, 1.0) * step(0.5, uShellMode);
  vec3 flow = safeNorm(uFlowDir);

  // Subtle polar breeze sway proportional to shell distance squared.
  float swayPhase = uTime * 1.9 + position.x * 2.1 + position.y * 1.7 + position.z * 1.3;
  vec3 breeze = vec3(
    sin(swayPhase) * 0.65,
    cos(swayPhase * 0.8) * 0.18,
    cos(swayPhase * 1.15) * 0.55
  ) * uWindStrength * (shellH * shellH);

  // Extrude fur shell cards along surface normal with gentle gravity droop.
  vec3 gravityDroop = flow * (shellH * shellH * 0.35);
  vec3 displaced = position + normal * (shellH * uFurLength) + (gravityDroop + breeze) * uFurLength;

  vec4 worldPosition = modelMatrix * vec4(displaced, 1.0);
  vWorldPos = worldPosition.xyz;

  mat3 worldMat3 = mat3(
    modelMatrix[0].xyz,
    modelMatrix[1].xyz,
    modelMatrix[2].xyz
  );
  vec3 worldN = safeNorm(worldMat3 * normal);
  vWorldNormal = worldN;

  // Project global flow direction onto surface tangent plane for strand alignment.
  vec3 worldFlow = safeNorm(worldMat3 * flow);
  vec3 tangentProj = worldFlow - worldN * dot(worldFlow, worldN);
  if (length(tangentProj) < 0.01) {
    vec3 fallbackAxis = abs(worldN.y) < 0.9 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0);
    tangentProj = cross(worldN, fallbackAxis);
  }
  vStrandTangent = safeNorm(tangentProj);

  gl_Position = projectionMatrix * viewMatrix * worldPosition;
}
`;

export const FRAGMENT_SHADER = /* glsl */ `
precision highp float;

uniform float uTime;
uniform vec3 uBaseColor;
uniform vec3 uRootColor;
uniform vec3 uTipColor;
uniform vec3 uRimColor;
uniform vec3 uScatterColor;
uniform vec3 uBounceColor;
uniform vec3 uKeyLightDir;
uniform vec3 uKeyLightColor;
uniform vec3 uRimLightDir;
uniform vec3 uPrimarySpecColor;
uniform vec3 uSecondarySpecColor;
uniform float uPrimaryShift;
uniform float uSecondaryShift;
uniform float uPrimaryExponent;
uniform float uSecondaryExponent;
uniform float uWrapAmount;
uniform float uStrandScale;
uniform float uFrostSparkle;
uniform float uShellMode;
uniform float uShellRatio;

varying vec3 vWorldPos;
varying vec3 vLocalPos;
varying vec3 vWorldNormal;
varying vec3 vStrandTangent;
varying vec2 vUv;

vec3 safeNorm(vec3 v) {
  float l = length(v);
  return l > 0.0001 ? v / l : vec3(0.0, 1.0, 0.0);
}

float hash21(vec2 p) {
  p = fract(p * vec2(234.34, 435.345));
  p += dot(p, p + 34.23);
  return fract(p.x * p.y);
}

float valueNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  float a = hash21(i);
  float b = hash21(i + vec2(1.0, 0.0));
  float c = hash21(i + vec2(0.0, 1.0));
  float d = hash21(i + vec2(1.0, 1.0));
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}

vec3 shiftTangent(vec3 T, vec3 N, float shift) {
  return safeNorm(T + N * shift);
}

float kajiyaKaySpec(vec3 T, vec3 H, float exponent) {
  float dotTH = clamp(dot(T, H), -1.0, 1.0);
  float sinTH = sqrt(max(1.0 - dotTH * dotTH, 0.0));
  float dirAtten = smoothstep(-1.0, 0.0, dotTH);
  return dirAtten * pow(max(sinTH, 0.0001), exponent);
}

void main() {
  vec3 N = safeNorm(vWorldNormal);
  vec3 V = safeNorm(cameraPosition - vWorldPos);
  vec3 T = safeNorm(vStrandTangent);
  vec3 L = safeNorm(uKeyLightDir);
  vec3 Lrim = safeNorm(uRimLightDir);

  if (dot(N, V) < 0.0) {
    N = -N;
  }

  // Anisotropic multi-frequency strand noise stretched along fur flow axis.
  vec2 strandUv = vec2(vUv.x * uStrandScale, vUv.y * (uStrandScale * 0.24));
  float clump = valueNoise(strandUv * 0.55);
  float strand = valueNoise(strandUv * 2.15 + vec2(0.0, clump * 1.4));
  float fineHair = hash21(floor(strandUv * vec2(8.0, 2.2)));

  float shellH = uShellMode > 0.5 ? clamp(uShellRatio, 0.0, 1.0) : mix(0.35, 1.0, clump * 0.55 + strand * 0.45);

  // Alpha-cutout taper when running as layered fur shells.
  float alpha = 1.0;
  if (uShellMode > 0.5) {
    float density = strand * 0.65 + clump * 0.35;
    float threshold = shellH * 0.86;
    if (density < threshold) {
      discard;
    }
    alpha = clamp((density - threshold) * 4.5, 0.0, 1.0);
  }

  // Root-to-tip fur pigment gradient + ambient self-occlusion inside tufts.
  float ao = mix(0.42, 1.0, smoothstep(0.0, 0.92, shellH));
  vec3 furAlbedo = mix(uRootColor, uBaseColor, smoothstep(0.05, 0.58, shellH));
  furAlbedo = mix(furAlbedo, uTipColor, smoothstep(0.55, 1.0, shellH));
  furAlbedo *= (0.86 + 0.24 * strand);

  // Soft wrap diffuse lighting + cool shadow scatter.
  float ndotlRaw = dot(N, L);
  float wrapDiff = clamp((ndotlRaw + uWrapAmount) / (1.0 + uWrapAmount), 0.0, 1.0);
  float shadowLift = 1.0 - wrapDiff;
  vec3 diffuse = furAlbedo * uKeyLightColor * wrapDiff * ao;
  diffuse += furAlbedo * uScatterColor * shadowLift * 0.44 * ao;

  // Anisotropic Kajiya-Kay dual-lobe highlights shifted by clumped strand height.
  float shiftNoise = (strand - 0.5) * 0.26 + (clump - 0.5) * 0.14;
  vec3 T1 = shiftTangent(T, N, uPrimaryShift + shiftNoise);
  vec3 T2 = shiftTangent(T, N, uSecondaryShift + shiftNoise * 1.15);

  vec3 Hkey = safeNorm(L + V);
  float spec1 = kajiyaKaySpec(T1, Hkey, uPrimaryExponent) * 0.72 * ao;
  float spec2 = kajiyaKaySpec(T2, Hkey, uSecondaryExponent) * 0.46 * (0.45 + 0.55 * ao);

  // Subtle rim Kajiya-Kay grazing sheen.
  vec3 Hrim = safeNorm(Lrim + V);
  float specRim = kajiyaKaySpec(T1, Hrim, max(uSecondaryExponent * 0.7, 4.0)) * 0.34;

  vec3 specular = uPrimarySpecColor * spec1 + uSecondarySpecColor * spec2 + uRimColor * specRim;

  // Backlit icy cobalt rim wrap (separates Yeti fur cleanly against dark sanctuary slate).
  float ndotv = clamp(dot(N, V), 0.0, 1.0);
  float rimTerm = pow(max(1.0 - ndotv, 0.0001), 2.35);
  float backLightMask = smoothstep(-0.35, 0.85, dot(V, -Lrim) * 0.5 + dot(N, Lrim) * 0.5);
  vec3 rimGlow = uRimColor * rimTerm * (0.42 + 0.82 * backLightMask) * (0.55 + 0.45 * shellH);

  // Subsurface forward scatter through fluffy outer ears/scarf/shoulders.
  float sssForward = pow(max(dot(V, -L), 0.0001), 2.6);
  vec3 sss = uScatterColor * sssForward * rimTerm * 0.65;

  // Warm quartz floor bounce illuminating belly and paws subtly.
  float bounceMask = smoothstep(0.28, -0.78, N.y);
  vec3 bounce = furAlbedo * uBounceColor * bounceMask * 0.24 * ao;

  // Gentle frost-tip micro-sparkle glints drifting softly over outer snow-dusted tips.
  float sparkleMask = smoothstep(0.965, 0.999, fineHair) * smoothstep(0.55, 0.98, shellH);
  float twinkle = pow(max(abs(sin(uTime * 2.4 + hash21(vLocalPos.xz * 23.0) * 6.28318)), 0.0001), 6.0);
  vec3 frostGlint = uKeyLightColor * sparkleMask * (0.4 + 1.1 * twinkle) * uFrostSparkle * (0.3 + 0.7 * wrapDiff);

  vec3 finalColor = diffuse + specular + rimGlow + sss + bounce + frostGlint;
  gl_FragColor = vec4(max(finalColor, vec3(0.0)), alpha);
}
`;

/**
 * Typed factory for Lofi Yeti Kajiya-Kay subsurface fur uniforms.
 */
export function createSubsurfaceFurUniforms(
  options: SubsurfaceFurOptions = {},
): SubsurfaceFurUniforms {
  return {
    uTime: { value: 0 },
    // Glacial Porcelain snowy coat #EDF4FC -> soft icy linear white.
    uBaseColor: { value: options.baseColor ?? [0.76, 0.85, 0.95] },
    // Cool slate-cobalt undercoat shadowing between tufts.
    uRootColor: { value: options.rootColor ?? [0.22, 0.34, 0.50] },
    // Bright crisp frost tip.
    uTipColor: { value: options.tipColor ?? [0.91, 0.95, 1.0] },
    // Arctic Cobalt rim #38BDF8 -> linear.
    uRimColor: { value: options.rimColor ?? [0.05, 0.55, 0.95] },
    uScatterColor: { value: options.scatterColor ?? [0.16, 0.52, 0.86] },
    // Quartz Bounce 2800K #FFCE9E -> linear.
    uBounceColor: { value: options.bounceColor ?? [1.0, 0.62, 0.34] },
    uKeyLightDir: { value: options.keyLightDir ?? [0.52, 0.76, 0.38] },
    uKeyLightColor: { value: options.keyLightColor ?? [0.87, 0.93, 1.0] },
    uRimLightDir: { value: options.rimLightDir ?? [-0.64, 0.44, -0.63] },
    uPrimarySpecColor: { value: options.primarySpecColor ?? [0.92, 0.97, 1.0] },
    uSecondarySpecColor: { value: options.secondarySpecColor ?? [0.18, 0.62, 0.96] },
    uPrimaryShift: { value: options.primaryShift ?? -0.14 },
    uSecondaryShift: { value: options.secondaryShift ?? 0.22 },
    uPrimaryExponent: { value: options.primaryExponent ?? 64.0 },
    uSecondaryExponent: { value: options.secondaryExponent ?? 18.0 },
    uWrapAmount: { value: options.wrapAmount ?? 0.58 },
    uStrandScale: { value: options.strandScale ?? 26.0 },
    uFrostSparkle: { value: options.frostSparkle ?? 0.65 },
    uFlowDir: { value: options.flowDir ?? [0.0, -1.0, 0.12] },
    uShellMode: { value: options.shellMode ?? 0.0 },
    uShellRatio: { value: options.shellRatio ?? 0.5 },
    uFurLength: { value: options.furLength ?? 0.055 },
    uWindStrength: { value: options.windStrength ?? 0.18 },
  };
}
