import * as THREE from 'three';

/**
 * Consecrated Policy & Enclave Seal Rune Ring Shader (`warTableRunes.glsl.ts`).
 * Projects crisp geometric cryptographic ticks & Sentinel threat ripples on the
 * War Table ring, modulating smoothly without noisy strobe bloom.
 */

export const VERTEX_SHADER = /* glsl */ `
precision highp float;
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

export const FRAGMENT_SHADER = /* glsl */ `
precision highp float;
uniform float uTime;
uniform float uHealth;
uniform float uVetoPulse;
uniform vec3 uAccent;
uniform vec3 uAlert;
varying vec2 vUv;

void main() {
  vec2 p = vUv * 2.0 - 1.0;
  float r = length(p);
  float ang = atan(p.y, p.x);

  float outerRing = smoothstep(0.015, 0.0, abs(r - 0.92));
  float innerRing = smoothstep(0.012, 0.0, abs(r - 0.64));
  float ticks = step(0.84, cos(ang * 32.0 + uTime * 0.25)) * smoothstep(0.04, 0.0, abs(r - 0.78));
  float sweep = exp(-6.0 * abs(fract((ang + 3.14159265) / 6.2831853 - uTime * 0.14) - 0.5)) * step(0.55, r) * step(r, 0.95);

  float ringMask = clamp(outerRing + innerRing + ticks * 0.8 + sweep * 0.55, 0.0, 1.0);
  vec3 tint = mix(uAlert, uAccent, clamp(uHealth, 0.0, 1.0));
  tint = mix(tint, uAlert, uVetoPulse * 0.75);

  if (ringMask < 0.02) discard;
  gl_FragColor = vec4(tint * (0.75 + 0.45 * sweep), ringMask * 0.85);
}
`;

export function createWarTableRunesUniforms() {
  return {
    uTime: { value: 0 },
    uHealth: { value: 1.0 },
    uVetoPulse: { value: 0.0 },
    uAccent: { value: new THREE.Color('#6EA8E0') },
    uAlert: { value: new THREE.Color('#D95A66') },
  };
}
