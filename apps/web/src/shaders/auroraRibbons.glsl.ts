/**
 * Arctic Aurora Curtains Shader (`auroraRibbons.glsl.ts`)
 *
 * Volumetric-feeling atmospheric ribbon shader calibrated strictly to muted
 * Arctic Cobalt (`#38BDF8`) and Foundation Clean Aqua (`#2DD4BF`) over deep
 * slate night sky (zero garish neon). Uses smooth curl-like 3D simplex noise
 * displacement, magnetic field ray striations, altitude shimmer, and smooth
 * vertical/edge fade so overlapping curtain folds blend organically.
 *
 * Compatible with Three.js ShaderMaterial (GLSL ES 1.00 / WebGL2 / SwiftShader).
 */

export interface AuroraShaderUniform<T> {
  value: T;
}

export type Vec3Tuple = [number, number, number];

export interface AuroraRibbonsUniforms {
  [key: string]: AuroraShaderUniform<unknown>;
  uTime: AuroraShaderUniform<number>;
  uColorCobalt: AuroraShaderUniform<Vec3Tuple>;
  uColorAqua: AuroraShaderUniform<Vec3Tuple>;
  uColorZenith: AuroraShaderUniform<Vec3Tuple>;
  uSpeed: AuroraShaderUniform<number>;
  uNoiseScale: AuroraShaderUniform<number>;
  uWaveAmplitude: AuroraShaderUniform<number>;
  uIntensity: AuroraShaderUniform<number>;
  uOpacity: AuroraShaderUniform<number>;
  uRayDensity: AuroraShaderUniform<number>;
  uShimmerSpeed: AuroraShaderUniform<number>;
}

export interface AuroraRibbonsOptions {
  colorCobalt?: Vec3Tuple;
  colorAqua?: Vec3Tuple;
  colorZenith?: Vec3Tuple;
  speed?: number;
  noiseScale?: number;
  waveAmplitude?: number;
  intensity?: number;
  opacity?: number;
  rayDensity?: number;
  shimmerSpeed?: number;
}

export const SHADER_META = {
  name: 'auroraRibbons',
  description:
    'Muted Arctic cobalt and aqua volumetric atmospheric aurora curtain ribbons displaced by smooth curl-like simplex noise.',
  requiredAttributes: ['position', 'normal', 'uv'] as const,
} as const;

export const VERTEX_SHADER = /* glsl */ `
precision highp float;

uniform float uTime;
uniform float uSpeed;
uniform float uNoiseScale;
uniform float uWaveAmplitude;

varying vec2 vUv;
varying vec3 vWorldPos;
varying vec3 vWorldNormal;
varying float vCurtainHeight;
varying float vWarpSignal;

vec3 mod289v3(vec3 x) {
  return x - floor(x * (1.0 / 289.0)) * 289.0;
}

vec4 mod289v4(vec4 x) {
  return x - floor(x * (1.0 / 289.0)) * 289.0;
}

vec4 permute(vec4 x) {
  return mod289v4(((x * 34.0) + 1.0) * x);
}

vec4 taylorInvSqrt(vec4 r) {
  return 1.79284291400159 - 0.85373472095314 * r;
}

/**
 * 3D Simplex Noise (Ashima Arts, GLSL ES 1.00 safe).
 */
float snoise3(vec3 v) {
  const vec2 C = vec2(1.0 / 6.0, 1.0 / 3.0);
  const vec4 D = vec4(0.0, 0.5, 1.0, 2.0);

  vec3 i = floor(v + dot(v, C.yyy));
  vec3 x0 = v - i + dot(i, C.xxx);

  vec3 g = step(x0.yzx, x0.xyz);
  vec3 l = 1.0 - g;
  vec3 i1 = min(g.xyz, l.zxy);
  vec3 i2 = max(g.xyz, l.zxy);

  vec3 x1 = x0 - i1 + C.xxx;
  vec3 x2 = x0 - i2 + C.yyy;
  vec3 x3 = x0 - D.yyy;

  i = mod289v3(i);
  vec4 p = permute(
    permute(
      permute(i.z + vec4(0.0, i1.z, i2.z, 1.0)) + i.y + vec4(0.0, i1.y, i2.y, 1.0)
    ) + i.x + vec4(0.0, i1.x, i2.x, 1.0)
  );

  float n_ = 0.142857142857;
  vec3 ns = n_ * D.wyz - D.xzx;

  vec4 j = p - 49.0 * floor(p * ns.z * ns.z);
  vec4 x_ = floor(j * ns.z);
  vec4 y_ = floor(j - 7.0 * x_);

  vec4 x = x_ * ns.x + ns.yyyy;
  vec4 y = y_ * ns.x + ns.yyyy;
  vec4 h = 1.0 - abs(x) - abs(y);

  vec4 b0 = vec4(x.xy, y.xy);
  vec4 b1 = vec4(x.zw, y.zw);

  vec4 s0 = floor(b0) * 2.0 + 1.0;
  vec4 s1 = floor(b1) * 2.0 + 1.0;
  vec4 sh = -step(h, vec4(0.0));

  vec4 a0 = b0.xzyw + s0.xzyw * sh.xxyy;
  vec4 a1 = b1.xzyw + s1.xzyw * sh.zzww;

  vec3 p0 = vec3(a0.xy, h.x);
  vec3 p1 = vec3(a0.zw, h.y);
  vec3 p2 = vec3(a1.xy, h.z);
  vec3 p3 = vec3(a1.zw, h.w);

  vec4 norm = taylorInvSqrt(vec4(dot(p0, p0), dot(p1, p1), dot(p2, p2), dot(p3, p3)));
  p0 *= norm.x;
  p1 *= norm.y;
  p2 *= norm.z;
  p3 *= norm.w;

  vec4 m = max(0.6 - vec4(dot(x0, x0), dot(x1, x1), dot(x2, x2), dot(x3, x3)), 0.0);
  m = m * m;
  return 42.0 * dot(m * m, vec4(dot(p0, x0), dot(p1, x1), dot(p2, x2), dot(p3, x3)));
}

vec3 curlLikeOffset(vec3 p, float t) {
  float eps = 0.25;
  float nA = snoise3(vec3(p.x, p.y, t));
  float nB = snoise3(vec3(p.x + 17.3, p.y + eps, t * 0.85 + 9.1));
  float nC = snoise3(vec3(p.x - 11.7, p.y - eps, t * 1.15 - 4.2));
  return vec3(nB - nC, nA * 0.32, nA + nC * 0.55);
}

vec3 safeNorm(vec3 v) {
  float l = length(v);
  return l > 0.0001 ? v / l : vec3(0.0, 1.0, 0.0);
}

void main() {
  vUv = uv;
  vCurtainHeight = clamp(uv.y, 0.0, 1.0);

  float t = uTime * uSpeed;
  vec3 sampleCoord = vec3(position.x * uNoiseScale, position.z * uNoiseScale, position.y * uNoiseScale * 0.35);
  vec3 curlVec = curlLikeOffset(sampleCoord * 0.14 + vec3(t * 0.18, 0.0, -t * 0.11), t * 0.28);

  // Ribbon drapes sway more dramatically higher in the upper atmosphere.
  float swayWeight = 0.35 + 0.65 * vCurtainHeight;
  vec3 displaced = position
    + normal * (curlVec.z * uWaveAmplitude * swayWeight)
    + vec3(curlVec.x * uWaveAmplitude * 0.38 * swayWeight, curlVec.y * uWaveAmplitude * 0.18, 0.0);

  vWarpSignal = curlVec.z;

  vec4 worldPosition = modelMatrix * vec4(displaced, 1.0);
  vWorldPos = worldPosition.xyz;

  mat3 worldMat3 = mat3(
    modelMatrix[0].xyz,
    modelMatrix[1].xyz,
    modelMatrix[2].xyz
  );
  vWorldNormal = safeNorm(worldMat3 * normal);

  gl_Position = projectionMatrix * viewMatrix * worldPosition;
}
`;

export const FRAGMENT_SHADER = /* glsl */ `
precision highp float;

uniform float uTime;
uniform vec3 uColorCobalt;
uniform vec3 uColorAqua;
uniform vec3 uColorZenith;
uniform float uSpeed;
uniform float uNoiseScale;
uniform float uIntensity;
uniform float uOpacity;
uniform float uRayDensity;
uniform float uShimmerSpeed;

varying vec2 vUv;
varying vec3 vWorldPos;
varying vec3 vWorldNormal;
varying float vCurtainHeight;
varying float vWarpSignal;

vec3 safeNorm(vec3 v) {
  float l = length(v);
  return l > 0.0001 ? v / l : vec3(0.0, 1.0, 0.0);
}

vec3 mod289v3(vec3 x) {
  return x - floor(x * (1.0 / 289.0)) * 289.0;
}

vec4 mod289v4(vec4 x) {
  return x - floor(x * (1.0 / 289.0)) * 289.0;
}

vec4 permute(vec4 x) {
  return mod289v4(((x * 34.0) + 1.0) * x);
}

vec4 taylorInvSqrt(vec4 r) {
  return 1.79284291400159 - 0.85373472095314 * r;
}

float snoise3(vec3 v) {
  const vec2 C = vec2(1.0 / 6.0, 1.0 / 3.0);
  const vec4 D = vec4(0.0, 0.5, 1.0, 2.0);

  vec3 i = floor(v + dot(v, C.yyy));
  vec3 x0 = v - i + dot(i, C.xxx);

  vec3 g = step(x0.yzx, x0.xyz);
  vec3 l = 1.0 - g;
  vec3 i1 = min(g.xyz, l.zxy);
  vec3 i2 = max(g.xyz, l.zxy);

  vec3 x1 = x0 - i1 + C.xxx;
  vec3 x2 = x0 - i2 + C.yyy;
  vec3 x3 = x0 - D.yyy;

  i = mod289v3(i);
  vec4 p = permute(
    permute(
      permute(i.z + vec4(0.0, i1.z, i2.z, 1.0)) + i.y + vec4(0.0, i1.y, i2.y, 1.0)
    ) + i.x + vec4(0.0, i1.x, i2.x, 1.0)
  );

  float n_ = 0.142857142857;
  vec3 ns = n_ * D.wyz - D.xzx;

  vec4 j = p - 49.0 * floor(p * ns.z * ns.z);
  vec4 x_ = floor(j * ns.z);
  vec4 y_ = floor(j - 7.0 * x_);

  vec4 x = x_ * ns.x + ns.yyyy;
  vec4 y = y_ * ns.x + ns.yyyy;
  vec4 h = 1.0 - abs(x) - abs(y);

  vec4 b0 = vec4(x.xy, y.xy);
  vec4 b1 = vec4(x.zw, y.zw);

  vec4 s0 = floor(b0) * 2.0 + 1.0;
  vec4 s1 = floor(b1) * 2.0 + 1.0;
  vec4 sh = -step(h, vec4(0.0));

  vec4 a0 = b0.xzyw + s0.xzyw * sh.xxyy;
  vec4 a1 = b1.xzyw + s1.xzyw * sh.zzww;

  vec3 p0 = vec3(a0.xy, h.x);
  vec3 p1 = vec3(a0.zw, h.y);
  vec3 p2 = vec3(a1.xy, h.z);
  vec3 p3 = vec3(a1.zw, h.w);

  vec4 norm = taylorInvSqrt(vec4(dot(p0, p0), dot(p1, p1), dot(p2, p2), dot(p3, p3)));
  p0 *= norm.x;
  p1 *= norm.y;
  p2 *= norm.z;
  p3 *= norm.w;

  vec4 m = max(0.6 - vec4(dot(x0, x0), dot(x1, x1), dot(x2, x2), dot(x3, x3)), 0.0);
  m = m * m;
  return 42.0 * dot(m * m, vec4(dot(p0, x0), dot(p1, x1), dot(p2, x2), dot(p3, x3)));
}

void main() {
  float h = clamp(vCurtainHeight, 0.0, 1.0);
  float t = uTime * uSpeed;

  // Domain-warped curtain rays stretched vertically like real polar auroral arcs.
  float warp = snoise3(vec3(vUv.x * 3.8 * uNoiseScale + t * 0.14, h * 0.75, t * 0.22));
  float rayA = snoise3(vec3(vUv.x * uRayDensity + warp * 0.65, h * 0.55 - t * 0.16, t * 0.18));
  float rayB = snoise3(vec3(vUv.x * (uRayDensity * 2.15) - warp * 0.45, h * 0.9 - t * 0.24, t * 0.31 + 5.7));
  float rays = clamp((rayA * 0.62 + rayB * 0.38) * 0.5 + 0.5, 0.0, 1.0);
  rays = pow(max(rays, 0.0001), 1.45);

  // Subtle horizontal altitude shimmer packets traveling along magnetic arcs.
  float shimmerWave = snoise3(vec3(vUv.x * 5.5 - uTime * uShimmerSpeed * 0.28, h * 2.2, uTime * uShimmerSpeed * 0.2));
  float shimmer = 0.72 + 0.28 * shimmerWave;

  // Vertical emission profile: sharp glowing lower edge, feathered diffuse zenith fade.
  float bottomFade = smoothstep(0.0, 0.17, h);
  float topFade = 1.0 - smoothstep(0.28, 0.98, h);
  float lowerCore = exp(-pow((h - 0.18) * 5.2, 2.0));
  float verticalProfile = bottomFade * (topFade * 0.78 + lowerCore * 0.85);

  // Soft lateral end fades so ribbon ends melt invisibly into the sky dome.
  float horizontalFade = smoothstep(0.0, 0.14, vUv.x) * (1.0 - smoothstep(0.86, 1.0, vUv.x));

  // Soft camera-grazing fade prevents hard fold seams on crossed ribbons.
  vec3 N = safeNorm(vWorldNormal);
  vec3 V = safeNorm(cameraPosition - vWorldPos);
  float viewFade = pow(max(abs(dot(N, V)), 0.0001), 0.45);

  // Palette progression: muted Clean Aqua base -> Arctic Cobalt body -> deep slate zenith.
  vec3 curtainColor = mix(uColorAqua, uColorCobalt, smoothstep(0.10, 0.58, h + warp * 0.08));
  curtainColor = mix(curtainColor, uColorZenith, smoothstep(0.55, 0.98, h));

  // Brighter aqua concentration along lower ionized curtain crest.
  curtainColor += uColorAqua * lowerCore * rays * 0.55;
  curtainColor *= (0.78 + 0.36 * clamp(vWarpSignal * 0.5 + 0.5, 0.0, 1.0));

  float alpha = verticalProfile * horizontalFade * (0.28 + 0.92 * rays) * shimmer * viewFade * uOpacity;
  vec3 finalColor = curtainColor * alpha * uIntensity;

  gl_FragColor = vec4(max(finalColor, vec3(0.0)), clamp(alpha, 0.0, 1.0));
}
`;

/**
 * Typed factory for muted Arctic cobalt-aqua aurora curtain ribbon uniforms.
 */
export function createAuroraRibbonsUniforms(
  options: AuroraRibbonsOptions = {},
): AuroraRibbonsUniforms {
  return {
    uTime: { value: 0 },
    // Lofi Ice Cobalt #38BDF8 -> linear.
    uColorCobalt: { value: options.colorCobalt ?? [0.04, 0.49, 0.92] },
    // Foundation Clean Aqua #2DD4BF -> linear.
    uColorAqua: { value: options.colorAqua ?? [0.03, 0.64, 0.51] },
    // Deep Arctic zenith slate-blue fade (zero purple AI slop).
    uColorZenith: { value: options.colorZenith ?? [0.02, 0.14, 0.34] },
    uSpeed: { value: options.speed ?? 0.38 },
    uNoiseScale: { value: options.noiseScale ?? 0.85 },
    uWaveAmplitude: { value: options.waveAmplitude ?? 1.85 },
    uIntensity: { value: options.intensity ?? 1.18 },
    uOpacity: { value: options.opacity ?? 0.72 },
    uRayDensity: { value: options.rayDensity ?? 9.5 },
    uShimmerSpeed: { value: options.shimmerSpeed ?? 0.9 },
  };
}
