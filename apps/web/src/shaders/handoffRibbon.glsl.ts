import * as THREE from 'three';

/**
 * Animated Gradient Data-Flow Ribbon Shader (`handoffRibbon.glsl.ts`).
 * Renders smooth travelling signed-attestation energy packets along Bezier tubes
 * between the 5 Yeti specialists and the Central Tribunal Crystal.
 */

export const VERTEX_SHADER = /* glsl */ `
precision highp float;
varying vec2 vUv;
varying vec3 vNormalView;
void main() {
  vUv = uv;
  vNormalView = normalize(normalMatrix * normal);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

export const FRAGMENT_SHADER = /* glsl */ `
precision highp float;
uniform float uTime;
uniform float uActive;
uniform float uVeto;
uniform vec3 uColorPrimary;
uniform vec3 uColorVeto;
varying vec2 vUv;
varying vec3 vNormalView;

void main() {
  float fresnel = pow(1.0 - abs(vNormalView.z), 1.6);
  float wave = fract(vUv.x * 3.0 - uTime * (1.2 + 1.4 * uActive));
  float pulse = smoothstep(0.0, 0.22, wave) * (1.0 - smoothstep(0.22, 0.72, wave));
  vec3 baseCol = mix(uColorPrimary, uColorVeto, uVeto);
  vec3 col = baseCol * (0.35 + 1.65 * pulse + 0.55 * fresnel);
  float alpha = clamp((0.18 + 0.72 * pulse + 0.25 * fresnel) * (0.35 + 0.65 * uActive), 0.08, 0.96);
  gl_FragColor = vec4(col, alpha);
}
`;

export function createHandoffRibbonUniforms(colorHex = '#6EA8E0') {
  return {
    uTime: { value: 0 },
    uActive: { value: 1 },
    uVeto: { value: 0 },
    uColorPrimary: { value: new THREE.Color(colorHex) },
    uColorVeto: { value: new THREE.Color('#D95A66') },
  };
}
