/**
 * Offscreen Ping-Pong FBO Ripple Wave Equation Shader (`rippleDisplacement.glsl.ts`)
 * Drives Sanctuary pool footprint ripples & Wellspring donation water drops.
 */

export interface RippleUniform<T> {
  value: T;
}

export interface RippleDisplacementUniforms {
  [key: string]: RippleUniform<unknown>;
  uPrevState: RippleUniform<unknown>;
  uTexelSize: RippleUniform<[number, number]>;
  uDamping: RippleUniform<number>;
  uDropPos: RippleUniform<[number, number]>;
  uDropRadius: RippleUniform<number>;
  uDropStrength: RippleUniform<number>;
}

export const SHADER_META = {
  name: 'rippleDisplacement',
  description: 'Ping-pong FBO 2D wave-equation heightfield propagation for water drops and footsteps.',
  requiredAttributes: ['position', 'uv'],
} as const;

export const VERTEX_SHADER = /* glsl */ `
precision highp float;

varying vec2 vUv;

void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`;

export const FRAGMENT_SHADER = /* glsl */ `
precision highp float;

uniform sampler2D uPrevState;
uniform vec2 uTexelSize;
uniform float uDamping;
uniform vec2 uDropPos;
uniform float uDropRadius;
uniform float uDropStrength;

varying vec2 vUv;

void main() {
  vec4 center = texture2D(uPrevState, vUv);
  float curr = center.r;
  float prev = center.g;

  float left  = texture2D(uPrevState, vUv + vec2(-uTexelSize.x, 0.0)).r;
  float right = texture2D(uPrevState, vUv + vec2( uTexelSize.x, 0.0)).r;
  float up    = texture2D(uPrevState, vUv + vec2(0.0,  uTexelSize.y)).r;
  float down  = texture2D(uPrevState, vUv + vec2(0.0, -uTexelSize.y)).r;

  float next = ((left + right + up + down) * 0.5 - prev) * uDamping;

  if (uDropStrength > 0.0001) {
    float dist = length(vUv - uDropPos);
    float drop = smoothstep(uDropRadius, 0.0, dist) * uDropStrength;
    next += drop;
  }

  next = clamp(next, -1.0, 1.0);
  gl_FragColor = vec4(next, curr, (right - left) * 0.5, (up - down) * 0.5);
}
`;

export function createRippleDisplacementUniforms(
  resolution = 256,
): RippleDisplacementUniforms {
  const step = 1 / Math.max(16, resolution);
  return {
    uPrevState: { value: null },
    uTexelSize: { value: [step, step] },
    uDamping: { value: 0.985 },
    uDropPos: { value: [-10, -10] },
    uDropRadius: { value: 0.03 },
    uDropStrength: { value: 0 },
  };
}
