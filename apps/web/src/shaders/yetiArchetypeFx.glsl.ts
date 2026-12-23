/**
 * Unified Top-Tier Yeti Archetype VFX Shader (`yetiArchetypeFx.glsl.ts`).
 * Powers ALL 12 TradePort/X-inspired Lofi Yeti archetypes on ONE shared rigged GLB:
 *   mode 0 = Classic / Matte Comic Cel (3-band crisp graphic shading!)
 *   mode 1 = Liquid Water (#17) — animated caustic ripples + translucent cyan sheen
 *   mode 2 = Volcanic Inferno (#3930) — blazing orange-gold rising flame tongues
 *   mode 3 = Obsidian Magma (#1630) — dark basalt plates + molten voronoi lava veins
 *   mode 4 = Glitch Snowboard (#3565) — pitch-black fur + RGB pixel-glitch fractures
 *   mode 5 = Cryo Crystal (#2384) — faceted glacial ice Fresnel + frost fractures
 *   mode 6 = Gold Outline Void (#3545) — pure void black + razor metallic gold rim
 *   mode 7 = X-Ray Spectral (#3080) — translucent cyan X-ray shell exposing real bones!
 */

export const VERTEX_SHADER = /* glsl */ `
precision highp float;
#ifdef USE_SKINNING
#include <skinning_pars_vertex>
#endif

varying vec3 vNormalWorld;
varying vec3 vViewDir;
varying vec3 vLocalPos;
varying vec2 vUv;

void main() {
  vUv = uv;
  vLocalPos = position;
  vec3 transformed = position;
  vec3 objectNormal = normalize(normal);
  #ifdef USE_SKINNING
    #include <skinbase_vertex>
    #include <skinnormal_vertex>
    #include <skinning_vertex>
  #endif
  vec4 worldPos = modelMatrix * vec4(transformed, 1.0);
  vNormalWorld = normalize(mat3(modelMatrix) * objectNormal);
  vViewDir = normalize(cameraPosition - worldPos.xyz);
  gl_Position = projectionMatrix * viewMatrix * worldPos;
}
`;

export const FRAGMENT_SHADER = /* glsl */ `
precision highp float;
uniform float uTime;
uniform float uMode;
uniform float uCelBlend;
uniform vec3 uBaseColor;
uniform vec3 uAccentColor;
uniform vec3 uLightDir;

varying vec3 vNormalWorld;
varying vec3 vViewDir;
varying vec3 vLocalPos;
varying vec2 vUv;

float hash21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

float noise2(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(hash21(i), hash21(i + vec2(1.0, 0.0)), u.x),
    mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), u.x),
    u.y
  );
}

float fbm(vec2 p) {
  float v = 0.0;
  float a = 0.5;
  for (int i = 0; i < 4; i++) {
    v += a * noise2(p);
    p *= 2.03;
    a *= 0.5;
  }
  return v;
}

void main() {
  vec3 N = normalize(vNormalWorld);
  vec3 V = normalize(vViewDir);
  vec3 L = normalize(uLightDir);
  float ndl = max(dot(N, L), 0.0);
  float fresnel = pow(1.0 - max(dot(N, V), 0.0), 2.4);

  // Crisp 3-band graphic cel ramp blended with soft diffuse
  float cel = ndl > 0.62 ? 1.0 : (ndl > 0.24 ? 0.72 : 0.44);
  float shade = mix(0.32 + 0.68 * ndl, cel, clamp(uCelBlend, 0.0, 1.0));

  vec3 col = uBaseColor * shade;
  float alpha = 1.0;

  if (uMode > 0.5 && uMode < 1.5) {
    // Mode 1: Liquid Water (#17) — vivid deep-Sui translucent aqua-blue caustics
    float caustic = fbm(vLocalPos.xz * 4.2 + vec2(uTime * 0.45, -uTime * 0.6));
    float ripple = smoothstep(0.38, 0.74, caustic + 0.18 * sin(vLocalPos.y * 8.0 - uTime * 3.2));
    col = mix(vec3(0.02, 0.24, 0.58), vec3(0.08, 0.64, 0.90), shade) + uAccentColor * ripple * 0.48;
    col += vec3(0.62, 0.92, 1.0) * fresnel * 0.52;
    alpha = 0.88;
  } else if (uMode > 1.5 && uMode < 2.5) {
    // Mode 2: Volcanic Inferno (#3930)
    float flame = fbm(vec2(vLocalPos.x * 4.2, vLocalPos.y * 3.4 - uTime * 2.2));
    float core = smoothstep(0.25, 0.85, flame + (vLocalPos.y - 0.8) * 0.15);
    col = mix(vec3(0.88, 0.20, 0.04), vec3(1.0, 0.86, 0.22), core) * (0.8 + 0.4 * shade);
    col += vec3(1.0, 0.94, 0.55) * fresnel * 0.75;
  } else if (uMode > 2.5 && uMode < 3.5) {
    // Mode 3: Obsidian Magma (#1630)
    float cell = abs(fbm(vLocalPos.xy * 4.5 + vLocalPos.z * 3.2) - 0.5);
    float crack = 1.0 - smoothstep(0.02, 0.095, cell);
    float pulse = 0.75 + 0.25 * sin(uTime * 3.0 + vLocalPos.y * 3.0);
    col = mix(vec3(0.07, 0.08, 0.11) * (0.5 + 0.8 * shade), vec3(1.0, 0.34, 0.08) * 1.45 * pulse, crack);
    col += vec3(0.95, 0.26, 0.14) * fresnel * 0.42;
  } else if (uMode > 3.5 && uMode < 4.5) {
    // Mode 4: Glitch Snowboard RGB (#3565)
    vec2 cellUv = floor(vec2(vLocalPos.x * 9.0, vLocalPos.y * 9.0));
    float band = floor(vLocalPos.y * 7.0 + sin(uTime * 3.2) * 1.5);
    float trigger = step(0.84, hash21(cellUv + floor(uTime * 5.0)));
    float rowTrig = step(0.92, hash21(vec2(band, floor(uTime * 7.0))));
    vec3 gCol = hash21(cellUv * 1.7) > 0.66
      ? vec3(0.22, 0.74, 0.98)
      : (hash21(cellUv * 2.3) > 0.5 ? vec3(0.96, 0.62, 0.05) : vec3(0.18, 0.84, 0.72));
    col = vec3(0.05, 0.065, 0.095) * (0.65 + 0.65 * shade);
    col = mix(col, gCol * 1.25, max(trigger * 0.9, rowTrig * 0.75));
    col += vec3(0.22, 0.74, 0.98) * fresnel * 0.35;
  } else if (uMode > 4.5 && uMode < 5.5) {
    // Mode 5: Cryo Crystal (#2384)
    float frac = fbm(vLocalPos.xy * 6.5 - vLocalPos.z * 4.5);
    float facet = smoothstep(0.45, 0.72, frac);
    col = mix(vec3(0.32, 0.68, 0.94), vec3(0.88, 0.97, 1.0), shade * 0.7 + facet * 0.35);
    col += vec3(0.76, 0.94, 1.0) * fresnel * 0.85;
    alpha = 0.82;
  } else if (uMode > 5.5 && uMode < 6.5) {
    // Mode 6: Gold Outline Void (#3545)
    float sharpRim = smoothstep(0.54, 0.78, fresnel);
    col = mix(vec3(0.02, 0.026, 0.042), vec3(0.98, 0.72, 0.14) * 1.45, sharpRim);
  } else if (uMode > 6.5) {
    // Mode 7: X-Ray Spectral (#3080) — translucent cyan shell showing real bones inside!
    float scan = 0.85 + 0.15 * sin(vLocalPos.y * 16.0 - uTime * 3.0);
    col = vec3(0.18, 0.78, 0.98) * (0.45 + fresnel * 1.35) * scan;
    alpha = clamp(0.14 + fresnel * 0.62, 0.12, 0.72);
  } else {
    // Mode 0: Classic / Matte Comic Cel with crisp icy rim highlight
    col += vec3(0.85, 0.93, 1.0) * fresnel * 0.18;
  }

  gl_FragColor = vec4(col, alpha);
}
`;
