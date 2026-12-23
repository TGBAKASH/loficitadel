/**
 * Physical Rayleigh + Mie Atmosphere Halo Shader (`rayleighAtmosphere.glsl.ts`)
 *
 * Designed for the outer `BackSide` additive shell wrapping the Wellspring 3D
 * Earth globe. Computes a constant-step optical depth integral along each view
 * ray through the spherical atmosphere shell, blending wavelength-weighted
 * Rayleigh scattering with Henyey-Greenstein Mie forward scattering driven by
 * the live UTC `uSunDirection` vector.
 *
 * Compatible with Three.js ShaderMaterial (GLSL ES 1.00 / WebGL2 / SwiftShader).
 */

export interface AtmosphereShaderUniform<T> {
  value: T;
}

export type Vec3Tuple = [number, number, number];

export interface RayleighAtmosphereUniforms {
  [key: string]: AtmosphereShaderUniform<unknown>;
  uSunDirection: AtmosphereShaderUniform<Vec3Tuple>;
  uPlanetCenter: AtmosphereShaderUniform<Vec3Tuple>;
  uPlanetRadius: AtmosphereShaderUniform<number>;
  uAtmosphereRadius: AtmosphereShaderUniform<number>;
  uRayleighCoeffs: AtmosphereShaderUniform<Vec3Tuple>;
  uMieCoeff: AtmosphereShaderUniform<number>;
  uMieG: AtmosphereShaderUniform<number>;
  uScaleHeightRayleigh: AtmosphereShaderUniform<number>;
  uScaleHeightMie: AtmosphereShaderUniform<number>;
  uSunIntensity: AtmosphereShaderUniform<number>;
  uTwilightTint: AtmosphereShaderUniform<Vec3Tuple>;
  uOpacity: AtmosphereShaderUniform<number>;
}

export interface RayleighAtmosphereOptions {
  sunDirection?: Vec3Tuple;
  planetCenter?: Vec3Tuple;
  planetRadius?: number;
  atmosphereRadius?: number;
  rayleighCoeffs?: Vec3Tuple;
  mieCoeff?: number;
  mieG?: number;
  scaleHeightRayleigh?: number;
  scaleHeightMie?: number;
  sunIntensity?: number;
  twilightTint?: Vec3Tuple;
  opacity?: number;
}

export const SHADER_META = {
  name: 'rayleighAtmosphere',
  description:
    'Physical limb-scattering Rayleigh + Henyey-Greenstein Mie atmosphere halo shell (BackSide additive) reacting to live solar direction for day/twilight scattering.',
  requiredAttributes: ['position', 'normal'] as const,
} as const;

export const VERTEX_SHADER = /* glsl */ `
precision highp float;

varying vec3 vWorldPos;
varying vec3 vWorldNormal;

vec3 safeNorm(vec3 v) {
  float l = length(v);
  return l > 0.0001 ? v / l : vec3(0.0, 1.0, 0.0);
}

void main() {
  vec4 worldPosition = modelMatrix * vec4(position, 1.0);
  vWorldPos = worldPosition.xyz;

  mat3 worldMat3 = mat3(
    modelMatrix[0].xyz,
    modelMatrix[1].xyz,
    modelMatrix[2].xyz
  );
  vWorldNormal = safeNorm(worldMat3 * normal);

  gl_Position = projectionMatrix * viewMatrix * worldPosition;
}
`;

export const FRAGMENT_SHADER = /* glsl */ `
precision highp float;

uniform vec3 uSunDirection;
uniform vec3 uPlanetCenter;
uniform float uPlanetRadius;
uniform float uAtmosphereRadius;
uniform vec3 uRayleighCoeffs;
uniform float uMieCoeff;
uniform float uMieG;
uniform float uScaleHeightRayleigh;
uniform float uScaleHeightMie;
uniform float uSunIntensity;
uniform vec3 uTwilightTint;
uniform float uOpacity;

varying vec3 vWorldPos;
varying vec3 vWorldNormal;

vec3 safeNorm(vec3 v) {
  float l = length(v);
  return l > 0.0001 ? v / l : vec3(0.0, 1.0, 0.0);
}

/**
 * Analytic ray-sphere intersection relative to origin-centered sphere.
 * Returns vec2(tNear, tFar); returns vec2(-1.0) on miss.
 */
vec2 raySphereIntersect(vec3 ro, vec3 rd, float radius) {
  float b = dot(ro, rd);
  float c = dot(ro, ro) - radius * radius;
  float disc = b * b - c;
  if (disc < 0.0) {
    return vec2(-1.0, -1.0);
  }
  float sq = sqrt(max(disc, 0.0));
  return vec2(-b - sq, -b + sq);
}

float phaseRayleigh(float cosTheta) {
  return 0.05968310365 * (1.0 + cosTheta * cosTheta);
}

float phaseMieHG(float cosTheta, float g) {
  float g2 = g * g;
  float denom = max(1.0 + g2 - 2.0 * g * cosTheta, 0.001);
  return 0.07957747154 * ((1.0 - g2) / pow(max(denom, 0.0001), 1.5));
}

void main() {
  vec3 ro = cameraPosition - uPlanetCenter;
  vec3 rd = safeNorm(vWorldPos - cameraPosition);
  vec3 sunDir = safeNorm(uSunDirection);

  float rInner = max(uPlanetRadius, 0.1);
  float rOuter = max(uAtmosphereRadius, rInner + 0.02);
  float shellDepth = max(rOuter - rInner, 0.001);

  vec2 atmoHit = raySphereIntersect(ro, rd, rOuter);
  if (atmoHit.y < 0.0) {
    discard;
  }

  float tStart = max(atmoHit.x, 0.0);
  float tEnd = atmoHit.y;

  // Clip ray against inner solid planet sphere so night limb occlusion stays physical.
  vec2 groundHit = raySphereIntersect(ro, rd, rInner);
  float hitsGround = step(0.0, groundHit.x);
  tEnd = mix(tEnd, min(tEnd, groundHit.x), hitsGround);

  float segLength = max(tEnd - tStart, 0.0);
  if (segLength <= 0.0001) {
    discard;
  }

  float mu = dot(rd, sunDir);
  float pr = phaseRayleigh(mu);
  float pm = phaseMieHG(mu, clamp(uMieG, -0.95, 0.95));

  const int PRIMARY_STEPS = 8;
  float dt = segLength / float(PRIMARY_STEPS);

  float opticalDepthR = 0.0;
  float opticalDepthM = 0.0;
  vec3 accumR = vec3(0.0);
  vec3 accumM = vec3(0.0);

  for (int i = 0; i < PRIMARY_STEPS; i++) {
    float t = tStart + (float(i) + 0.5) * dt;
    vec3 samplePos = ro + rd * t;
    float radiusSample = length(samplePos);
    float altitude = max(radiusSample - rInner, 0.0);
    float normAlt = altitude / shellDepth;

    float densityR = exp(-normAlt / max(uScaleHeightRayleigh, 0.05));
    float densityM = exp(-normAlt / max(uScaleHeightMie, 0.03));

    opticalDepthR += densityR * dt;
    opticalDepthM += densityM * dt;

    // Lightweight solar path attenuation estimate (analytic slant depth).
    vec3 radialUp = safeNorm(samplePos);
    float sunDot = dot(radialUp, sunDir);
    float daylight = smoothstep(-0.32, 0.25, sunDot);
    float sunOpticalR = (1.0 - smoothstep(-0.22, 0.65, sunDot)) * shellDepth * 1.85;
    float sunOpticalM = (1.0 - smoothstep(-0.18, 0.55, sunDot)) * shellDepth * 0.95;

    vec3 tau = uRayleighCoeffs * (opticalDepthR + sunOpticalR)
      + vec3(uMieCoeff) * (opticalDepthM + sunOpticalM) * 1.1;
    vec3 transmittance = exp(-tau);

    // Subtle twilight amber-cobalt shift right along the solar terminator band.
    float twilightBand = exp(-pow((sunDot + 0.02) * 5.2, 2.0));
    vec3 solarSpectrum = mix(vec3(1.0), uTwilightTint, twilightBand * 0.72) * daylight;

    accumR += densityR * transmittance * solarSpectrum * dt;
    accumM += densityM * transmittance * solarSpectrum * dt;
  }

  vec3 scatter = (accumR * uRayleighCoeffs * pr + accumM * uMieCoeff * pm) * uSunIntensity;

  // Soft outer rim feather so BackSide sphere silhouette vanishes seamlessly into void.
  vec3 outerNormal = safeNorm(vWorldNormal);
  float limbFactor = clamp(1.0 - abs(dot(outerNormal, -rd)), 0.0, 1.0);
  float outerFeather = smoothstep(0.0, 0.78, 1.0 - limbFactor * 0.15);

  // Subtle ambient Arctic blue glow on extreme night-side rim for readable silhouette.
  float nightRim = pow(max(limbFactor, 0.0001), 3.4) * 0.14;
  vec3 finalRadiance = scatter * outerFeather + uRayleighCoeffs * nightRim;

  // Gentle soft compression keeping bright Mie halo controlled under AgX tone mapping.
  finalRadiance = finalRadiance / (vec3(1.0) + finalRadiance * 0.35);

  float alpha = clamp(length(finalRadiance) * 0.95 * uOpacity, 0.0, 1.0);
  gl_FragColor = vec4(max(finalRadiance * uOpacity, vec3(0.0)), alpha);
}
`;

/**
 * Typed factory for Wellspring Earth Rayleigh + Mie atmosphere halo uniforms.
 */
export function createRayleighAtmosphereUniforms(
  options: RayleighAtmosphereOptions = {},
): RayleighAtmosphereUniforms {
  return {
    uSunDirection: { value: options.sunDirection ?? [0.82, 0.28, 0.49] },
    uPlanetCenter: { value: options.planetCenter ?? [0.0, 0.0, 0.0] },
    uPlanetRadius: { value: options.planetRadius ?? 2.0 },
    uAtmosphereRadius: { value: options.atmosphereRadius ?? 2.24 },
    // Normalized Rayleigh spectral coefficients weighted toward Arctic Cobalt.
    uRayleighCoeffs: { value: options.rayleighCoeffs ?? [0.19, 0.56, 1.38] },
    uMieCoeff: { value: options.mieCoeff ?? 0.065 },
    uMieG: { value: options.mieG ?? 0.76 },
    uScaleHeightRayleigh: { value: options.scaleHeightRayleigh ?? 0.28 },
    uScaleHeightMie: { value: options.scaleHeightMie ?? 0.14 },
    uSunIntensity: { value: options.sunIntensity ?? 4.8 },
    // Subtle twilight amber-cobalt warmth along the terminator.
    uTwilightTint: { value: options.twilightTint ?? [1.35, 0.62, 0.26] },
    uOpacity: { value: options.opacity ?? 0.92 },
  };
}
