/**
 * DeepBook v3 L2 Orderbook Depth Canyon Shader (`depthTerrain.glsl.ts`)
 * Renders bid (aqua/cobalt) vs ask (amber/gold) heightmap contours with
 * crisp anti-aliased iso-lines and an interactive cursor slippage laser plane.
 */

export interface DepthUniform<T> {
  value: T;
}

export interface DepthTerrainUniforms {
  [key: string]: DepthUniform<unknown>;
  uTime: DepthUniform<number>;
  uMaxHeight: DepthUniform<number>;
  uBidLow: DepthUniform<[number, number, number]>;
  uBidHigh: DepthUniform<[number, number, number]>;
  uAskLow: DepthUniform<[number, number, number]>;
  uAskHigh: DepthUniform<[number, number, number]>;
  uContourColor: DepthUniform<[number, number, number]>;
  uLaserX: DepthUniform<number>;
  uLaserZ: DepthUniform<number>;
  uLaserActive: DepthUniform<boolean>;
  uScrubZ: DepthUniform<number>;
}

export const SHADER_META = {
  name: 'depthTerrain',
  description: 'DeepBook L2 depth canyon shader with iso-contours, bid/ask ramp, and slippage laser.',
  requiredAttributes: ['position', 'normal', 'uv', 'aSide'],
} as const;

export const VERTEX_SHADER = /* glsl */ `
precision highp float;

attribute float aSide;

varying vec3 vWorldPos;
varying vec3 vNormal;
varying vec2 vUv;
varying float vHeight;
varying float vSide;

void main() {
  vUv = uv;
  vHeight = position.y;
  vSide = aSide;
  vec4 worldPosition = modelMatrix * vec4(position, 1.0);
  vWorldPos = worldPosition.xyz;
  vNormal = normalize(mat3(modelMatrix) * normal);
  gl_Position = projectionMatrix * viewMatrix * worldPosition;
}
`;

export const FRAGMENT_SHADER = /* glsl */ `
precision highp float;

uniform float uTime;
uniform float uMaxHeight;
uniform vec3 uBidLow;
uniform vec3 uBidHigh;
uniform vec3 uAskLow;
uniform vec3 uAskHigh;
uniform vec3 uContourColor;
uniform float uLaserX;
uniform float uLaserZ;
uniform bool uLaserActive;
uniform float uScrubZ;

varying vec3 vWorldPos;
varying vec3 vNormal;
varying vec2 vUv;
varying float vHeight;
varying float vSide;

void main() {
  float hNorm = clamp(vHeight / max(uMaxHeight, 0.001), 0.0, 1.0);
  vec3 bidColor = mix(uBidLow, uBidHigh, pow(max(hNorm, 0.0), 0.72));
  vec3 askColor = mix(uAskLow, uAskHigh, pow(max(hNorm, 0.0), 0.72));
  float sideBlend = smoothstep(-0.18, 0.18, vSide);
  vec3 albedo = mix(bidColor, askColor, sideBlend);

  vec3 N = normalize(vNormal);
  vec3 L = normalize(vec3(0.45, 0.85, 0.35));
  vec3 V = normalize(cameraPosition - vWorldPos);
  float diff = 0.34 + 0.78 * max(dot(N, L), 0.0);
  float rim = pow(max(1.0 - max(dot(N, V), 0.0), 0.0), 3.0);

  vec3 color = albedo * diff;
  color += mix(vec3(0.18, 0.83, 0.75), vec3(0.96, 0.62, 0.04), sideBlend) * rim * 0.36;

  // Crisp Swiss elevation iso-contours
  float contourFreq = fract(hNorm * 12.0);
  float line = 1.0 - smoothstep(0.03, 0.09, min(contourFreq, 1.0 - contourFreq));
  color += uContourColor * line * 0.32;

  // Subtle time-axis scanline grid
  float gridX = 1.0 - smoothstep(0.015, 0.055, min(fract(vUv.x * 20.0), 1.0 - fract(vUv.x * 20.0)));
  float gridZ = 1.0 - smoothstep(0.015, 0.055, min(fract(vUv.y * 16.0), 1.0 - fract(vUv.y * 16.0)));
  color += vec3(0.28, 0.52, 0.75) * max(gridX, gridZ) * 0.14;

  // Active 24h timeline scrubber slice highlight
  float scrubDist = abs(vUv.y - uScrubZ);
  float scrubGlow = exp(-scrubDist * scrubDist * 900.0);
  color += vec3(0.92, 0.96, 1.0) * scrubGlow * 1.1;

  // Interactive slippage laser intersection
  if (uLaserActive) {
    float lx = abs(vUv.x - uLaserX);
    float lz = abs(vUv.y - uLaserZ);
    float laser = exp(-lx * lx * 1400.0) + exp(-lz * lz * 1400.0);
    float pulse = 0.85 + 0.15 * sin(uTime * 6.0);
    color += vec3(0.22, 0.74, 0.97) * laser * 0.85 * pulse;
  }

  gl_FragColor = vec4(color, 0.96);
}
`;

export function createDepthTerrainUniforms(maxHeight = 5.5): DepthTerrainUniforms {
  return {
    uTime: { value: 0 },
    uMaxHeight: { value: maxHeight },
    uBidLow: { value: [0.02, 0.16, 0.24] },
    uBidHigh: { value: [0.18, 0.84, 0.75] },
    uAskLow: { value: [0.22, 0.11, 0.03] },
    uAskHigh: { value: [0.96, 0.62, 0.06] },
    uContourColor: { value: [0.78, 0.92, 1.0] },
    uLaserX: { value: 0.5 },
    uLaserZ: { value: 0.5 },
    uLaserActive: { value: false },
    uScrubZ: { value: 0.98 },
  };
}
