import * as THREE from 'three';

/**
 * Astra 6 Stylized Comic-Vinyl Shaders (`yetiInkShader.ts`).
 *
 * Implements the exact `@lofitheyeti` designer-vinyl shader spec:
 *  - Inverted-hull comic ink outline: width = clamp(0.0015 * dist, 0.001, 0.004), color #1B2430
 *  - Half-Lambert 3-step toon-SSS hybrid ramp at thresholds 0.35 / 0.65
 *  - Warm subsurface rim tint: #B05C74 * (1 - NdotL)^2 * 0.18
 *  - Skinning-safe vertex shaders so outlines & shading follow all 20 Yeti bones smoothly.
 */

export const ASTRA_INK_HEX = '#1B2430';
export const ASTRA_SSS_RIM_HEX = '#B05C74';
export const ASTRA_KEY_HEX = '#FFE8C7';
export const ASTRA_FILL_HEX = '#6F8FB5';

const OUTLINE_VERTEX = /* glsl */ `
uniform float uOutlineMin;
uniform float uOutlineMax;
uniform float uOutlineFactor;

#ifdef USE_SKINNING
  #include <skinning_pars_vertex>
#endif

void main() {
  vec3 objectNormal = normalize(normal);
  vec3 transformed = position;

  #ifdef USE_SKINNING
    #include <skinbase_vertex>
    #include <skinnormal_vertex>
    #include <skinning_vertex>
  #endif

  vec4 mvBase = modelViewMatrix * vec4(transformed, 1.0);
  float dist = max(length(mvBase.xyz), 0.1);
  float width = clamp(uOutlineFactor * dist, uOutlineMin, uOutlineMax);
  transformed += objectNormal * width;

  vec4 mvPos = modelViewMatrix * vec4(transformed, 1.0);
  gl_Position = projectionMatrix * mvPos;
}
`;

const OUTLINE_FRAGMENT = /* glsl */ `
uniform vec3 uInkColor;
void main() {
  gl_FragColor = vec4(uInkColor, 1.0);
}
`;

const TOON_SSS_VERTEX = /* glsl */ `
varying vec3 vWorldNormal;
varying vec3 vWorldPos;

#ifdef USE_SKINNING
  #include <skinning_pars_vertex>
#endif

void main() {
  vec3 objectNormal = normalize(normal);
  vec3 transformed = position;

  #ifdef USE_SKINNING
    #include <skinbase_vertex>
    #include <skinnormal_vertex>
    #include <skinning_vertex>
  #endif

  vec4 worldPos = modelMatrix * vec4(transformed, 1.0);
  vWorldPos = worldPos.xyz;
  vWorldNormal = normalize(mat3(modelMatrix) * objectNormal);
  gl_Position = projectionMatrix * viewMatrix * worldPos;
}
`;

const TOON_SSS_FRAGMENT = /* glsl */ `
uniform vec3 uBaseColor;
uniform vec3 uShadowTint;
uniform vec3 uSssTint;
uniform vec3 uKeyColor;
uniform vec3 uKeyDir;
uniform vec3 uRimColor;
uniform float uBlinkFactor;
uniform float uIsEye;
uniform float uEmissiveStrength;
uniform vec3 uEmissiveColor;

varying vec3 vWorldNormal;
varying vec3 vWorldPos;

void main() {
  vec3 N = normalize(vWorldNormal);
  vec3 L = normalize(uKeyDir);
  vec3 V = normalize(cameraPosition - vWorldPos);

  float NdotL = clamp(dot(N, L), 0.0, 1.0);
  float halfLambert = dot(N, L) * 0.5 + 0.5;

  // 3-step stylized toon ramp at exact Astra 6 thresholds 0.35 / 0.65
  float band = halfLambert < 0.35 ? 0.42 : (halfLambert < 0.65 ? 0.78 : 1.04);

  // Mix cool shadow tint in the dark band, warm key tint on lit vinyl surface
  vec3 litColor = mix(uBaseColor * uShadowTint, uBaseColor * uKeyColor, band);

  // Exact Astra 6 warm subsurface rim formula: #B05C74 * (1 - NdotL)^2 * 0.18
  float sssWeight = pow(1.0 - NdotL, 2.0) * 0.18;
  litColor += uSssTint * sssWeight;

  // Subtle silhouette Fresnel edge highlight for vinyl separation against #202A36 chamber
  float fresnel = pow(1.0 - max(dot(N, V), 0.0), 3.2);
  litColor += uRimColor * fresnel * 0.24;

  // Blink override for sclera meshes
  if (uIsEye > 0.5 && uBlinkFactor > 0.5) {
    litColor = uShadowTint * 0.85;
  }

  litColor += uEmissiveColor * uEmissiveStrength;
  gl_FragColor = vec4(litColor, 1.0);
}
`;

export function createYetiOutlineMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    vertexShader: OUTLINE_VERTEX,
    fragmentShader: OUTLINE_FRAGMENT,
    uniforms: {
      uOutlineFactor: { value: 0.0015 },
      uOutlineMin: { value: 0.001 },
      uOutlineMax: { value: 0.004 },
      uInkColor: { value: new THREE.Color(ASTRA_INK_HEX) },
    },
    side: THREE.BackSide,
    depthWrite: true,
  });
}

export function createYetiToonSssMaterial(opts: {
  baseColor: THREE.ColorRepresentation;
  shadowTint?: THREE.ColorRepresentation;
  rimColor?: THREE.ColorRepresentation;
  emissiveColor?: THREE.ColorRepresentation;
  emissiveStrength?: number;
  isEye?: boolean;
}): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    vertexShader: TOON_SSS_VERTEX,
    fragmentShader: TOON_SSS_FRAGMENT,
    uniforms: {
      uBaseColor: { value: new THREE.Color(opts.baseColor) },
      uShadowTint: { value: new THREE.Color(opts.shadowTint ?? '#7B8FA6') },
      uSssTint: { value: new THREE.Color(ASTRA_SSS_RIM_HEX) },
      uKeyColor: { value: new THREE.Color(ASTRA_KEY_HEX) },
      uKeyDir: { value: new THREE.Vector3(0.42, 0.78, 0.46).normalize() },
      uRimColor: { value: new THREE.Color(opts.rimColor ?? '#4D7EAF') },
      uBlinkFactor: { value: 0.0 },
      uIsEye: { value: opts.isEye ? 1.0 : 0.0 },
      uEmissiveColor: { value: new THREE.Color(opts.emissiveColor ?? '#000000') },
      uEmissiveStrength: { value: opts.emissiveStrength ?? 0.0 },
    },
  });
}
