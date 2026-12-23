/**
 * GPU-Advected Divergence-Free Curl Snowfield Shader (`curlSnowParticles.glsl.ts`)
 * Soft bokeh drifting ice crystals advected smoothly without CPU particle loops.
 */

export interface SnowUniform<T> {
  value: T;
}

export interface CurlSnowUniforms {
  [key: string]: SnowUniform<unknown>;
  uTime: SnowUniform<number>;
  uBounds: SnowUniform<[number, number, number]>;
  uPointSize: SnowUniform<number>;
  uWindStrength: SnowUniform<number>;
  uColor: SnowUniform<[number, number, number]>;
  uOpacity: SnowUniform<number>;
}

export const SHADER_META = {
  name: 'curlSnowParticles',
  description: 'GPU-instanced drifting ice crystals with analytical curl-like swirl and soft bokeh.',
  requiredAttributes: ['position', 'aSeed', 'aScale'],
} as const;

export const VERTEX_SHADER = /* glsl */ `
precision highp float;

attribute float aSeed;
attribute float aScale;

uniform float uTime;
uniform vec3 uBounds;
uniform float uPointSize;
uniform float uWindStrength;

varying float vAlpha;
varying float vGlint;

void main() {
  vec3 p = position;
  float t = uTime * (0.18 + aSeed * 0.24);

  // Analytical divergence-free swirl advection
  float sx = sin(p.y * 0.28 + t * 1.1 + aSeed * 6.2831);
  float sz = cos(p.x * 0.24 - t * 0.9 + aSeed * 12.566);
  float sy = sin(p.z * 0.22 + t * 0.7);

  p.x += sx * uWindStrength * 2.2;
  p.z += sz * uWindStrength * 2.2;
  p.y -= mod(uTime * (0.55 + aSeed * 0.95) + aSeed * uBounds.y, uBounds.y);
  p.y += uBounds.y * 0.5 + sy * 0.35;

  // Soft wrap within bounds box
  p.x = mod(p.x + uBounds.x * 0.5, uBounds.x) - uBounds.x * 0.5;
  p.z = mod(p.z + uBounds.z * 0.5, uBounds.z) - uBounds.z * 0.5;

  vec4 mvPosition = modelViewMatrix * vec4(p, 1.0);
  float dist = max(-mvPosition.z, 1.0);
  gl_PointSize = clamp((uPointSize * aScale * 38.0) / dist, 1.0, 22.0);
  vGlint = 0.55 + 0.45 * sin(uTime * 3.8 + aSeed * 43.0);
  vAlpha = smoothstep(55.0, 8.0, dist) * smoothstep(0.5, 2.2, dist);

  gl_Position = projectionMatrix * mvPosition;
}
`;

export const FRAGMENT_SHADER = /* glsl */ `
precision highp float;

uniform vec3 uColor;
uniform float uOpacity;

varying float vAlpha;
varying float vGlint;

void main() {
  vec2 c = gl_PointCoord - 0.5;
  float r = length(c) * 2.0;
  if (r > 1.0) discard;
  float soft = pow(max(1.0 - r, 0.0), 2.1);
  vec3 tint = mix(vec3(0.55, 0.80, 1.0), uColor, vGlint);
  gl_FragColor = vec4(tint * (0.9 + 0.45 * vGlint), soft * vAlpha * uOpacity);
}
`;

export function createCurlSnowUniforms(
  bounds: [number, number, number] = [44, 20, 44],
): CurlSnowUniforms {
  return {
    uTime: { value: 0 },
    uBounds: { value: bounds },
    uPointSize: { value: 2.2 },
    uWindStrength: { value: 0.9 },
    uColor: { value: [0.92, 0.96, 1.0] },
    uOpacity: { value: 0.72 },
  };
}
