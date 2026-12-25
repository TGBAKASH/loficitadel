/**
 * Custom GLSL Ice & Warm Hearth Transmission Shader (`iglooHearthIce.glsl.ts`).
 *
 * Powers the interactive Blender 4.2 spiral-block Igloo:
 *   - Translucent glacial ice base tone shifting subtly with daylight -> dusk (`uDusk`)
 *   - Subsurface amber hearth glow radiating from inside the dome (`uHearthPos`, `uWarmth`)
 *   - Cursor-proximity block illumination & Fresnel crystalline rim frost (`uPointerWorld`)
 *   - Zero neon pink/purple — strictly arctic steel, frosted silver, and warm hearth amber (#E59A3C)
 */

export const VERTEX_SHADER = /* glsl */ `
  varying vec3 vWorldPos;
  varying vec3 vWorldNormal;
  varying vec3 vViewDir;

  void main() {
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vWorldPos = wp.xyz;
    vWorldNormal = normalize(mat3(modelMatrix) * normal);
    vViewDir = normalize(cameraPosition - wp.xyz);
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

export const FRAGMENT_SHADER = /* glsl */ `
  precision highp float;
  uniform float uTime;
  uniform float uWarmth;
  uniform float uDusk;
  uniform float uHover;
  uniform vec3 uHearthPos;
  uniform vec3 uPointerWorld;

  varying vec3 vWorldPos;
  varying vec3 vWorldNormal;
  varying vec3 vViewDir;

  float hash(vec3 p) {
    p = fract(p * 0.3183099 + vec3(0.1, 0.2, 0.3));
    p *= 17.0;
    return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
  }

  void main() {
    vec3 N = normalize(vWorldNormal);
    vec3 V = normalize(vViewDir);
    float fresnel = pow(1.0 - max(dot(N, V), 0.0), 3.0);

    // Subtle cool alpine sky reflection + daylight/dusk base ice shift
    vec3 dayIce = vec3(0.84, 0.91, 0.96);
    vec3 duskIce = vec3(0.24, 0.39, 0.56);
    vec3 baseIce = mix(dayIce, duskIce, uDusk);

    // Cool directional arctic key light
    vec3 sunDir = normalize(vec3(-0.55, 0.72, 0.42));
    float diff = max(dot(N, sunDir), 0.0);
    vec3 litIce = baseIce * (0.48 + 0.52 * diff);

    // Interior warm amber hearth scattering through the lower translucent blocks
    vec3 toHearth = uHearthPos - vWorldPos;
    float dHearth = length(toHearth);
    float flicker = 0.94 + 0.06 * sin(uTime * 3.1 + sin(uTime * 1.7));
    float hearthAtten = exp(-dHearth * 0.72) * (0.45 + 0.55 * max(0.0, 1.0 - vWorldPos.y * 0.38));
    float inwardBias = 0.35 + 0.65 * (1.0 - max(dot(N, normalize(-toHearth)), 0.0));
    vec3 hearthAmber = vec3(0.95, 0.62, 0.22);
    vec3 warmCore = hearthAmber * hearthAtten * inwardBias * uWarmth * flicker * (0.65 + 0.75 * uDusk);

    // Cursor-proximity delicate ice shimmer & frost refraction on hover
    float dPtr = length(vWorldPos - uPointerWorld);
    float ptrGlow = exp(-dPtr * 1.15) * uHover;
    vec3 frostTint = vec3(0.68, 0.87, 0.96);
    float sparkle = pow(max(0.0, hash(floor(vWorldPos * 11.0 + uTime * 0.15))), 8.0) * ptrGlow;

    vec3 rimCol = mix(vec3(0.95, 0.98, 1.0), vec3(0.55, 0.80, 0.92), uDusk);
    vec3 color = litIce + warmCore + rimCol * fresnel * (0.36 + 0.25 * uHover) + frostTint * (ptrGlow * 0.22 + sparkle * 0.65);

    float alpha = clamp(0.84 + fresnel * 0.14 - hearthAtten * 0.08, 0.72, 0.97);
    gl_FragColor = vec4(color, alpha);
  }
`;
