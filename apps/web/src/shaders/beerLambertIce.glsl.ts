/**
 * Physical Glacial Crystal Shader (`beerLambertIce.glsl.ts`)
 *
 * Implements Beer-Lambert spectral depth absorption, thickness-weighted
 * subsurface scattering wrap, Schlick Fresnel (IOR 1.31), subtle RGB chromatic
 * dispersion refraction across an analytical Arctic studio HDR environment
 * (or optional screen-space refraction texture), dual-octave 3D Voronoi
 * internal micro-fractures, and crisp dual-lobe studio specular highlights.
 *
 * Compatible with Three.js ShaderMaterial (GLSL ES 1.00 / WebGL2 / SwiftShader).
 * Colors are expected in linear RGB space for AgX tone-mapping + HDR bloom.
 */

export interface IceShaderUniform<T> {
  value: T;
}

export type Vec3Tuple = [number, number, number];

export interface BeerLambertIceUniforms {
  [key: string]: IceShaderUniform<unknown>;
  uTime: IceShaderUniform<number>;
  uIor: IceShaderUniform<number>;
  uDispersion: IceShaderUniform<number>;
  uThickness: IceShaderUniform<number>;
  uThicknessPower: IceShaderUniform<number>;
  uAbsorptionSigma: IceShaderUniform<Vec3Tuple>;
  uBaseTint: IceShaderUniform<Vec3Tuple>;
  uScatterColor: IceShaderUniform<Vec3Tuple>;
  uFractureColor: IceShaderUniform<Vec3Tuple>;
  uRimColor: IceShaderUniform<Vec3Tuple>;
  uKeyLightDir: IceShaderUniform<Vec3Tuple>;
  uKeyLightColor: IceShaderUniform<Vec3Tuple>;
  uRimLightDir: IceShaderUniform<Vec3Tuple>;
  uBounceColor: IceShaderUniform<Vec3Tuple>;
  uScatterStrength: IceShaderUniform<number>;
  uFractureScale: IceShaderUniform<number>;
  uFractureDensity: IceShaderUniform<number>;
  uRoughness: IceShaderUniform<number>;
  uOpacity: IceShaderUniform<number>;
  uRefractionStrength: IceShaderUniform<number>;
  uEnvIntensity: IceShaderUniform<number>;
  uHasThicknessMap: IceShaderUniform<boolean>;
  uThicknessMap: IceShaderUniform<unknown>;
  uHasSceneMap: IceShaderUniform<boolean>;
  uSceneMap: IceShaderUniform<unknown>;
}

export interface BeerLambertIceOptions {
  ior?: number;
  dispersion?: number;
  thickness?: number;
  thicknessPower?: number;
  absorptionSigma?: Vec3Tuple;
  baseTint?: Vec3Tuple;
  scatterColor?: Vec3Tuple;
  fractureColor?: Vec3Tuple;
  rimColor?: Vec3Tuple;
  keyLightDir?: Vec3Tuple;
  keyLightColor?: Vec3Tuple;
  rimLightDir?: Vec3Tuple;
  bounceColor?: Vec3Tuple;
  scatterStrength?: number;
  fractureScale?: number;
  fractureDensity?: number;
  roughness?: number;
  opacity?: number;
  refractionStrength?: number;
  envIntensity?: number;
  thicknessMap?: unknown;
  sceneMap?: unknown;
}

export const SHADER_META = {
  name: 'beerLambertIce',
  description:
    'Physical glacial crystal shader with Beer-Lambert absorption, thickness-weighted SSS, Fresnel Schlick (IOR 1.31), RGB chromatic dispersion, and Voronoi internal micro-fractures.',
  requiredAttributes: ['position', 'normal', 'uv'] as const,
} as const;

export const VERTEX_SHADER = /* glsl */ `
precision highp float;

varying vec3 vWorldPos;
varying vec3 vLocalPos;
varying vec3 vWorldNormal;
varying vec2 vUv;
varying vec4 vClipPos;
varying float vViewDepth;

vec3 iceSafeNormalize(vec3 v) {
  float len = length(v);
  return len > 0.0001 ? v / len : vec3(0.0, 1.0, 0.0);
}

void main() {
  vUv = uv;
  vLocalPos = position;

  vec4 worldPosition = modelMatrix * vec4(position, 1.0);
  vWorldPos = worldPosition.xyz;

  mat3 worldMat3 = mat3(
    modelMatrix[0].xyz,
    modelMatrix[1].xyz,
    modelMatrix[2].xyz
  );
  vWorldNormal = iceSafeNormalize(worldMat3 * normal);

  vec4 mvPosition = viewMatrix * worldPosition;
  vViewDepth = -mvPosition.z;
  vClipPos = projectionMatrix * mvPosition;
  gl_Position = vClipPos;
}
`;

export const FRAGMENT_SHADER = /* glsl */ `
precision highp float;

uniform float uTime;
uniform float uIor;
uniform float uDispersion;
uniform float uThickness;
uniform float uThicknessPower;
uniform vec3 uAbsorptionSigma;
uniform vec3 uBaseTint;
uniform vec3 uScatterColor;
uniform vec3 uFractureColor;
uniform vec3 uRimColor;
uniform vec3 uKeyLightDir;
uniform vec3 uKeyLightColor;
uniform vec3 uRimLightDir;
uniform vec3 uBounceColor;
uniform float uScatterStrength;
uniform float uFractureScale;
uniform float uFractureDensity;
uniform float uRoughness;
uniform float uOpacity;
uniform float uRefractionStrength;
uniform float uEnvIntensity;
uniform bool uHasThicknessMap;
uniform sampler2D uThicknessMap;
uniform bool uHasSceneMap;
uniform sampler2D uSceneMap;

varying vec3 vWorldPos;
varying vec3 vLocalPos;
varying vec3 vWorldNormal;
varying vec2 vUv;
varying vec4 vClipPos;
varying float vViewDepth;

vec3 safeNorm(vec3 v) {
  float l = length(v);
  return l > 0.0001 ? v / l : vec3(0.0, 1.0, 0.0);
}

float hash31(vec3 p) {
  p = fract(p * 0.1031);
  p += dot(p, p.yzx + 33.33);
  return fract((p.x + p.y) * p.z);
}

vec3 hash33(vec3 p) {
  p = vec3(
    dot(p, vec3(127.1, 311.7, 74.7)),
    dot(p, vec3(269.5, 183.3, 246.1)),
    dot(p, vec3(113.5, 271.9, 124.6))
  );
  return fract(sin(p) * 43758.5453123);
}

/**
 * Returns vec2(F1, edgeDistance = F2 - F1) for crisp 3D Voronoi crystal veins.
 * Constant 27-tap neighborhood ensures strict GLSL ES 1.00 compatibility.
 */
vec2 voronoiCrack3D(vec3 p) {
  vec3 cell = floor(p);
  vec3 fracP = fract(p);

  float f1 = 8.0;
  float f2 = 8.0;

  for (int z = -1; z <= 1; z++) {
    for (int y = -1; y <= 1; y++) {
      for (int x = -1; x <= 1; x++) {
        vec3 offset = vec3(float(x), float(y), float(z));
        vec3 feature = hash33(cell + offset);
        vec3 delta = offset + feature - fracP;
        float distSq = dot(delta, delta);

        if (distSq < f1) {
          f2 = f1;
          f1 = distSq;
        } else if (distSq < f2) {
          f2 = distSq;
        }
      }
    }
  }

  float d1 = sqrt(max(f1, 0.0));
  float d2 = sqrt(max(f2, 0.0));
  return vec2(d1, d2 - d1);
}

/**
 * Procedural Arctic studio PMREM-style environment matching the Sanctuary
 * twilight ridge, overhead softbox strips, and warm 2800K ground bounce.
 */
vec3 sampleArcticStudioEnv(vec3 dir, float rough) {
  vec3 d = safeNorm(dir);
  float horizon = clamp(d.y * 0.5 + 0.5, 0.0, 1.0);

  vec3 abyssal = vec3(0.006, 0.012, 0.024);
  vec3 midSlate = vec3(0.032, 0.072, 0.132);
  vec3 zenith = vec3(0.078, 0.175, 0.300);
  vec3 env = mix(abyssal, midSlate, smoothstep(0.0, 0.52, horizon));
  env = mix(env, zenith, smoothstep(0.45, 1.0, horizon));

  // Crisp studio softbox strips for unmistakable dielectric ice reflections.
  float stripBand = exp(-pow(abs(d.y - 0.62) * 7.0, 2.0));
  float stripMod = smoothstep(0.15, 0.92, cos(d.x * 5.2 + d.z * 2.1));
  env += vec3(0.95, 1.02, 1.15) * stripBand * stripMod * mix(0.85, 0.30, rough);

  // Secondary cobalt horizon ridge glow.
  float ridge = exp(-pow(abs(d.y - 0.08) * 10.0, 2.0));
  env += vec3(0.06, 0.42, 0.78) * ridge * 0.65;

  // Subtle warm ground pedestal bounce from below.
  float bounceMask = smoothstep(0.12, -0.72, d.y);
  env += uBounceColor * bounceMask * 0.22;

  // Key daylight directional reflection lobe.
  vec3 keyDir = safeNorm(uKeyLightDir);
  float keyDot = max(dot(d, keyDir), 0.0);
  float lobeExp = mix(42.0, 6.0, clamp(rough, 0.0, 1.0));
  env += uKeyLightColor * pow(max(keyDot, 0.0001), lobeExp) * mix(1.45, 0.42, rough);

  return env * uEnvIntensity;
}

float schlickFresnel(float cosTheta, float ior) {
  float r0 = (1.0 - ior) / (1.0 + ior);
  r0 = r0 * r0;
  float inv = clamp(1.0 - cosTheta, 0.0, 1.0);
  float inv2 = inv * inv;
  return r0 + (1.0 - r0) * (inv2 * inv2 * inv);
}

void main() {
  vec3 N = safeNorm(vWorldNormal);
  vec3 V = safeNorm(cameraPosition - vWorldPos);

  // Support DoubleSide rendering cleanly if viewing crystal back faces.
  if (dot(N, V) < 0.0) {
    N = -N;
  }

  vec3 keyDir = safeNorm(uKeyLightDir);
  vec3 rimDir = safeNorm(uRimLightDir);

  float ndotv = clamp(dot(N, V), 0.0, 1.0);

  // 1. Internal dual-octave Voronoi micro-fractures (object-space anchored).
  vec3 fracCoord = vLocalPos * uFractureScale;
  vec2 vA = voronoiCrack3D(fracCoord);
  vec2 vB = voronoiCrack3D(fracCoord * 2.17 + vec3(4.3, -1.9, 2.7));
  float crackA = 1.0 - smoothstep(0.015, 0.085, vA.y);
  float crackB = 1.0 - smoothstep(0.010, 0.070, vB.y);
  float crackMask = clamp((crackA * 0.72 + crackB * 0.45) * uFractureDensity, 0.0, 1.0);

  // Subtle internal shimmer along fracture planes as camera orbits.
  float glintNoise = hash31(floor(fracCoord * 5.0));
  float fractureGlint = crackMask * (0.45 + 0.55 * pow(max(1.0 - ndotv, 0.0001), 2.0));
  fractureGlint += crackMask * pow(max(abs(sin(uTime * 0.65 + glintNoise * 6.28318)), 0.0001), 10.0) * 0.35;

  // Perturb normal slightly along fracture edges for realistic optical facets.
  vec3 facetShift = vec3(vA.x - 0.5, vB.x - 0.5, vA.y - vB.y) * 0.085 * crackMask;
  vec3 Np = safeNorm(N + facetShift);
  float ndotvP = clamp(dot(Np, V), 0.0, 1.0);

  // 2. Thickness estimation & Beer-Lambert spectral absorption.
  float viewThickness = pow(max(1.0 - ndotvP, 0.0001), uThicknessPower) * 0.85 + 0.35;
  float radialThickness = clamp(length(vLocalPos) * 0.55 + 0.25, 0.2, 2.4);
  float thickness = uThickness * mix(radialThickness, viewThickness, 0.62);

  if (uHasThicknessMap) {
    float mapVal = texture2D(uThicknessMap, vUv).r;
    thickness = uThickness * clamp(mapVal * 1.15 + 0.12, 0.05, 2.5);
  }

  vec3 transmittance = exp(-uAbsorptionSigma * max(thickness, 0.02));
  vec3 deepTint = uBaseTint * transmittance;

  // 3. Schlick Fresnel (IOR 1.31 glacial ice) & reflection.
  float fresnel = schlickFresnel(ndotvP, uIor);
  vec3 reflDir = reflect(-V, Np);
  vec3 reflection = sampleArcticStudioEnv(reflDir, uRoughness);

  // 4. Chromatic RGB Snell refraction with subtle dispersion.
  float etaR = 1.0 / max(uIor - uDispersion, 1.01);
  float etaG = 1.0 / max(uIor, 1.01);
  float etaB = 1.0 / max(uIor + uDispersion, 1.01);

  vec3 refrR = refract(-V, Np, etaR);
  vec3 refrG = refract(-V, Np, etaG);
  vec3 refrB = refract(-V, Np, etaB);

  vec3 refractionColor;
  if (uHasSceneMap) {
    vec2 screenUv = (vClipPos.xy / max(vClipPos.w, 0.0001)) * 0.5 + 0.5;
    float distort = uRefractionStrength / max(vViewDepth * 0.35 + 0.65, 0.4);
    vec2 uvR = clamp(screenUv + refrR.xy * distort * (1.0 - uDispersion * 4.0), 0.002, 0.998);
    vec2 uvG = clamp(screenUv + refrG.xy * distort, 0.002, 0.998);
    vec2 uvB = clamp(screenUv + refrB.xy * distort * (1.0 + uDispersion * 4.0), 0.002, 0.998);

    float cr = texture2D(uSceneMap, uvR).r;
    float cg = texture2D(uSceneMap, uvG).g;
    float cb = texture2D(uSceneMap, uvB).b;
    refractionColor = vec3(cr, cg, cb);
  } else {
    float rr = sampleArcticStudioEnv(refrR, uRoughness * 0.65).r;
    float rg = sampleArcticStudioEnv(refrG, uRoughness * 0.65).g;
    float rb = sampleArcticStudioEnv(refrB, uRoughness * 0.65).b;
    refractionColor = vec3(rr, rg, rb);
  }

  // Filter refracted rays through Beer-Lambert glacial volume.
  vec3 refractedVolume = mix(refractionColor, refractionColor * uBaseTint + deepTint * 0.38, 0.65) * transmittance;

  // 5. Thickness-weighted subsurface scattering wrap (back-light + key wrap).
  vec3 sssDir = safeNorm(keyDir + Np * 0.52);
  float sssDot = pow(max(dot(V, -sssDir), 0.0001), 3.2);
  float wrapKey = clamp((dot(Np, keyDir) + 0.55) / 1.55, 0.0, 1.0);
  float sssThin = exp(-thickness * 1.15);
  vec3 sss = uScatterColor * (sssDot * 1.25 + wrapKey * 0.48) * (0.28 + 0.72 * sssThin) * uScatterStrength;

  // Backlit Arctic rim wrap for silhouette separation against #05090F.
  float rimWrap = pow(max(1.0 - ndotvP, 0.0001), 2.8);
  float rimLightBias = 0.42 + 0.58 * clamp(dot(Np, rimDir) * 0.5 + 0.5, 0.0, 1.0);
  vec3 rimGlow = uRimColor * rimWrap * rimLightBias * 0.85;

  // 6. Crisp dual-lobe studio specular highlights.
  vec3 Hkey = safeNorm(keyDir + V);
  vec3 Hrim = safeNorm(rimDir + V);
  float specTightExp = mix(240.0, 28.0, clamp(uRoughness, 0.0, 1.0));
  float specBroadExp = mix(42.0, 8.0, clamp(uRoughness, 0.0, 1.0));

  float specKey = pow(max(dot(Np, Hkey), 0.0001), specTightExp) * 1.65;
  float specSheen = pow(max(dot(Np, Hkey), 0.0001), specBroadExp) * 0.24;
  float specRim = pow(max(dot(Np, Hrim), 0.0001), 96.0) * 0.72;

  vec3 specular = uKeyLightColor * (specKey + specSheen) + uRimColor * specRim;

  // Subtle internal fractures glowing from total internal reflection.
  vec3 fractureLight = uFractureColor * fractureGlint * (0.38 + 0.62 * sssThin);

  // Subtle warm quartz ground bounce on bottom facets.
  vec3 groundBounce = uBounceColor * smoothstep(0.25, -0.85, Np.y) * 0.14;

  // Final energy-balanced glacial radiance (peaks > 1.15 only on tight specular for selective bloom).
  vec3 bodyColor = mix(refractedVolume, reflection, clamp(fresnel * 1.35 + 0.06, 0.0, 0.94));
  vec3 finalColor = bodyColor + sss + rimGlow + fractureLight + groundBounce + specular;

  float alpha = clamp(mix(uOpacity * 0.72, 0.98, fresnel * 0.88 + crackMask * 0.22), 0.0, 1.0);
  gl_FragColor = vec4(max(finalColor, vec3(0.0)), alpha);
}
`;

/**
 * Typed factory for Beer-Lambert glacial crystal uniforms.
 * Defaults match the calibrated Arctic Swiss palette in linear RGB.
 */
export function createBeerLambertIceUniforms(
  options: BeerLambertIceOptions = {},
): BeerLambertIceUniforms {
  return {
    uTime: { value: 0 },
    uIor: { value: options.ior ?? 1.31 },
    uDispersion: { value: options.dispersion ?? 0.012 },
    uThickness: { value: options.thickness ?? 1.15 },
    uThicknessPower: { value: options.thicknessPower ?? 1.35 },
    // Red absorbed quickly, green moderately, cobalt/aqua transmitted farthest.
    uAbsorptionSigma: { value: options.absorptionSigma ?? [1.95, 0.62, 0.22] },
    // Glacial Porcelain #EDF4FC -> linear approx.
    uBaseTint: { value: options.baseTint ?? [0.78, 0.91, 0.99] },
    // Lofi Ice Cobalt #38BDF8 -> linear.
    uScatterColor: { value: options.scatterColor ?? [0.06, 0.56, 0.95] },
    uFractureColor: { value: options.fractureColor ?? [0.55, 0.88, 1.0] },
    // Foundation Aqua-Cobalt rim blend.
    uRimColor: { value: options.rimColor ?? [0.08, 0.68, 0.92] },
    // Glacial Daylight 5200K #F0F7FF -> linear.
    uKeyLightDir: { value: options.keyLightDir ?? [0.52, 0.74, 0.42] },
    uKeyLightColor: { value: options.keyLightColor ?? [0.87, 0.93, 1.0] },
    uRimLightDir: { value: options.rimLightDir ?? [-0.62, 0.48, -0.62] },
    // Warm Quartz Bounce 2800K #FFCE9E -> linear.
    uBounceColor: { value: options.bounceColor ?? [1.0, 0.62, 0.34] },
    uScatterStrength: { value: options.scatterStrength ?? 0.75 },
    uFractureScale: { value: options.fractureScale ?? 2.8 },
    uFractureDensity: { value: options.fractureDensity ?? 0.78 },
    uRoughness: { value: options.roughness ?? 0.09 },
    uOpacity: { value: options.opacity ?? 0.9 },
    uRefractionStrength: { value: options.refractionStrength ?? 0.045 },
    uEnvIntensity: { value: options.envIntensity ?? 1.05 },
    uHasThicknessMap: { value: Boolean(options.thicknessMap) },
    uThicknessMap: { value: options.thicknessMap ?? null },
    uHasSceneMap: { value: Boolean(options.sceneMap) },
    uSceneMap: { value: options.sceneMap ?? null },
  };
}
