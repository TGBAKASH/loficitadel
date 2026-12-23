/**
 * AEGIS-Q Post-Quantum Lattice Shield Shader (`pqcLatticeShield.glsl.ts`).
 * Renders an iridescent geodesic hexagonal energy barrier reacting live to:
 *  - `uExposure` (0.0 = cryo aqua locked, 1.0 = amber warning / exposed key)
 *  - `uTamper` (0.0 = intact, 1.0 = sharp rose integrity-fault flash)
 * Pure Arctic Swiss palette — zero neon pink slop!
 */

export const VERTEX_SHADER = /* glsl */ `
precision highp float;
varying vec3 vNormalWorld;
varying vec3 vViewDir;
varying vec2 vUv;
varying vec3 vLocalPos;

void main() {
  vUv = uv;
  vLocalPos = position;
  vec4 worldPos = modelMatrix * vec4(position, 1.0);
  vNormalWorld = normalize(mat3(modelMatrix) * normal);
  vViewDir = normalize(cameraPosition - worldPos.xyz);
  gl_Position = projectionMatrix * viewMatrix * worldPos;
}
`;

export const FRAGMENT_SHADER = /* glsl */ `
precision highp float;
uniform float uTime;
uniform float uExposure;
uniform float uTamper;
uniform float uOpacity;

varying vec3 vNormalWorld;
varying vec3 vViewDir;
varying vec2 vUv;
varying vec3 vLocalPos;

float hexDist(vec2 p) {
  p = abs(p);
  float c = dot(p, normalize(vec2(1.0, 1.73205)));
  return max(c, p.x);
}

void main() {
  vec3 N = normalize(vNormalWorld);
  vec3 V = normalize(vViewDir);
  float fresnel = pow(1.0 - max(dot(N, V), 0.0), 2.8);

  vec2 gridUv = vUv * vec2(18.0, 9.0);
  vec2 r = vec2(1.0, 1.73205);
  vec2 h = r * 0.5;
  vec2 a = mod(gridUv, r) - h;
  vec2 b = mod(gridUv - h, r) - h;
  vec2 gv = dot(a, a) < dot(b, b) ? a : b;
  float edge = smoothstep(0.42, 0.49, hexDist(gv));

  float scan = smoothstep(0.0, 0.25, sin(vLocalPos.y * 2.2 - uTime * (1.2 + uTamper * 4.5)));
  vec3 shieldedCol = mix(vec3(0.176, 0.831, 0.749), vec3(0.220, 0.741, 0.973), 0.5 + 0.5 * scan);
  vec3 warnCol = vec3(0.961, 0.620, 0.043);
  vec3 tamperCol = vec3(0.957, 0.247, 0.369);

  vec3 baseCol = mix(shieldedCol, warnCol, clamp(uExposure, 0.0, 1.0));
  baseCol = mix(baseCol, tamperCol, clamp(uTamper, 0.0, 1.0));

  float pulse = 0.72 + 0.28 * sin(uTime * 2.2 + vLocalPos.y * 1.4);
  float alpha = (fresnel * 0.72 + edge * (0.28 + scan * 0.22)) * pulse * uOpacity;
  gl_FragColor = vec4(baseCol * (1.0 + edge * 0.65), clamp(alpha, 0.0, 0.85));
}
`;

export function createPqcLatticeUniforms(opts: {
  exposure?: number;
  tamper?: number;
  opacity?: number;
} = {}) {
  return {
    uTime: { value: 0 },
    uExposure: { value: opts.exposure ?? 0.2 },
    uTamper: { value: opts.tamper ?? 0.0 },
    uOpacity: { value: opts.opacity ?? 0.55 },
  };
}
