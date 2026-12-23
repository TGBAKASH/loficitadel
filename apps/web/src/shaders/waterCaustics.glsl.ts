/**
 * Dual-Octave Gerstner Water & Projected Caustics Shader (`waterCaustics.glsl.ts`)
 * Clean Water Basin & Wellspring pool shader calibrated at IOR 1.333.
 */

export interface WaterUniform<T> {
  value: T;
}

export interface WaterCausticsUniforms {
  [key: string]: WaterUniform<unknown>;
  uTime: WaterUniform<number>;
  uDeepColor: WaterUniform<[number, number, number]>;
  uShallowColor: WaterUniform<[number, number, number]>;
  uCausticColor: WaterUniform<[number, number, number]>;
  uSkyColor: WaterUniform<[number, number, number]>;
  uSunDir: WaterUniform<[number, number, number]>;
  uWaveHeight: WaterUniform<number>;
  uOpacity: WaterUniform<number>;
  uCausticIntensity: WaterUniform<number>;
}

export const SHADER_META = {
  name: 'waterCaustics',
  description: 'Dual-octave Gerstner ripples with animated refracted basin caustics and Fresnel.',
  requiredAttributes: ['position', 'normal', 'uv'],
} as const;

export const VERTEX_SHADER = /* glsl */ `
precision highp float;

uniform float uTime;
uniform float uWaveHeight;

varying vec3 vWorldPos;
varying vec3 vNormal;
varying vec2 vUv;
varying float vWaveCrest;

void main() {
  vUv = uv;
  vec3 pos = position;

  float w1 = sin(pos.x * 1.45 + uTime * 1.65) * cos(pos.z * 1.15 - uTime * 1.10);
  float w2 = sin(pos.x * 2.85 - pos.z * 2.20 + uTime * 2.35) * 0.45;
  float h = (w1 + w2) * uWaveHeight;
  pos.y += h;
  vWaveCrest = h;

  float dHx = (1.45 * cos(pos.x * 1.45 + uTime * 1.65) * cos(pos.z * 1.15 - uTime * 1.10)
             + 2.85 * 0.45 * cos(pos.x * 2.85 - pos.z * 2.20 + uTime * 2.35)) * uWaveHeight;
  float dHz = (-1.15 * sin(pos.x * 1.45 + uTime * 1.65) * sin(pos.z * 1.15 - uTime * 1.10)
             - 2.20 * 0.45 * cos(pos.x * 2.85 - pos.z * 2.20 + uTime * 2.35)) * uWaveHeight;

  vec3 localN = normalize(vec3(-dHx, 1.0, -dHz));
  vec4 worldPos = modelMatrix * vec4(pos, 1.0);
  vWorldPos = worldPos.xyz;
  vNormal = normalize(mat3(modelMatrix) * localN);
  gl_Position = projectionMatrix * viewMatrix * worldPos;
}
`;

export const FRAGMENT_SHADER = /* glsl */ `
precision highp float;

uniform float uTime;
uniform vec3 uDeepColor;
uniform vec3 uShallowColor;
uniform vec3 uCausticColor;
uniform vec3 uSkyColor;
uniform vec3 uSunDir;
uniform float uOpacity;
uniform float uCausticIntensity;

varying vec3 vWorldPos;
varying vec3 vNormal;
varying vec2 vUv;
varying float vWaveCrest;

float causticPattern(vec2 p, float t) {
  vec2 a = p * 4.2 + vec2(t * 0.32, -t * 0.24);
  vec2 b = p * 5.6 - vec2(t * 0.22, t * 0.35);
  float c1 = abs(sin(a.x + sin(a.y * 1.7 + t)) * cos(a.y + cos(a.x * 1.5 - t * 0.8)));
  float c2 = abs(sin(b.x * 1.2 - cos(b.y + t * 0.6)) * cos(b.y * 1.3 + sin(b.x - t)));
  float net = pow(max(1.0 - min(c1, c2), 0.0), 4.5);
  return net;
}

void main() {
  vec3 N = normalize(vNormal);
  vec3 V = normalize(cameraPosition - vWorldPos);
  vec3 L = normalize(uSunDir);
  vec3 H = normalize(L + V);

  float fresnel = 0.02 + 0.98 * pow(max(1.0 - max(dot(N, V), 0.0), 0.0), 4.2);
  float radial = length(vUv - 0.5) * 2.0;
  float depthMix = clamp(radial * 0.65 + 0.25, 0.0, 1.0);

  vec3 baseWater = mix(uShallowColor, uDeepColor, depthMix);
  float caustics = causticPattern(vUv * 2.8 + N.xz * 0.14, uTime);
  baseWater += uCausticColor * caustics * uCausticIntensity * (1.0 - depthMix * 0.45);

  float spec = pow(max(dot(N, H), 0.0), 110.0) * 1.45;
  vec3 col = mix(baseWater, uSkyColor, fresnel * 0.62) + vec3(0.82, 0.96, 1.0) * spec;
  col += uCausticColor * max(vWaveCrest, 0.0) * 1.2;

  gl_FragColor = vec4(col, clamp(uOpacity + fresnel * 0.22, 0.0, 0.96));
}
`;

export function createWaterCausticsUniforms(
  overrides: Partial<{ waveHeight: number; opacity: number; causticIntensity: number }> = {},
): WaterCausticsUniforms {
  return {
    uTime: { value: 0 },
    uDeepColor: { value: [0.015, 0.08, 0.14] },
    uShallowColor: { value: [0.03, 0.24, 0.30] },
    uCausticColor: { value: [0.12, 0.56, 0.58] },
    uSkyColor: { value: [0.10, 0.28, 0.48] },
    uSunDir: { value: [0.48, 0.78, 0.39] },
    uWaveHeight: { value: overrides.waveHeight ?? 0.04 },
    uOpacity: { value: overrides.opacity ?? 0.84 },
    uCausticIntensity: { value: overrides.causticIntensity ?? 0.46 },
  };
}
