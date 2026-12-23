/**
 * Astronomical UTC Solar Terminator Earth Shader (`earthDayNight.glsl.ts`)
 *
 * Blends daylight bathymetry/topography, twilight atmospheric scattering band,
 * and warm amber city-lights emission on the night hemisphere. Works both with
 * optional external equirectangular textures AND with crisp built-in procedural
 * continent/ocean shading when offline or air-gapped.
 */

export interface EarthUniform<T> {
  value: T;
}

export interface EarthDayNightUniforms {
  [key: string]: EarthUniform<unknown>;
  uTime: EarthUniform<number>;
  uSunDir: EarthUniform<[number, number, number]>;
  uHasTextures: EarthUniform<boolean>;
  uDayMap: EarthUniform<unknown>;
  uNightMap: EarthUniform<unknown>;
  uOceanDeep: EarthUniform<[number, number, number]>;
  uOceanShelf: EarthUniform<[number, number, number]>;
  uLandColor: EarthUniform<[number, number, number]>;
  uIceColor: EarthUniform<[number, number, number]>;
  uCityColor: EarthUniform<[number, number, number]>;
  uTwilightColor: EarthUniform<[number, number, number]>;
  uCloudOpacity: EarthUniform<number>;
}

export const SHADER_META = {
  name: 'earthDayNight',
  description: 'UTC solar terminator Earth globe with procedural fallback and warm night city lights.',
  requiredAttributes: ['position', 'normal', 'uv'],
} as const;

export const VERTEX_SHADER = /* glsl */ `
precision highp float;

varying vec3 vWorldNormal;
varying vec3 vWorldPos;
varying vec3 vLocalPos;
varying vec2 vUv;

void main() {
  vUv = uv;
  vLocalPos = normalize(position);
  vec4 worldPosition = modelMatrix * vec4(position, 1.0);
  vWorldPos = worldPosition.xyz;
  vWorldNormal = normalize(mat3(modelMatrix) * normal);
  gl_Position = projectionMatrix * viewMatrix * worldPosition;
}
`;

export const FRAGMENT_SHADER = /* glsl */ `
precision highp float;

uniform float uTime;
uniform vec3 uSunDir;
uniform bool uHasTextures;
uniform sampler2D uDayMap;
uniform sampler2D uNightMap;
uniform vec3 uOceanDeep;
uniform vec3 uOceanShelf;
uniform vec3 uLandColor;
uniform vec3 uIceColor;
uniform vec3 uCityColor;
uniform vec3 uTwilightColor;
uniform float uCloudOpacity;

varying vec3 vWorldNormal;
varying vec3 vWorldPos;
varying vec3 vLocalPos;
varying vec2 vUv;

float hash31(vec3 p) {
  p = fract(p * 0.1031);
  p += dot(p, p.yzx + 33.33);
  return fract((p.x + p.y) * p.z);
}

float noise3(vec3 p) {
  vec3 i = floor(p);
  vec3 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  float n000 = hash31(i);
  float n100 = hash31(i + vec3(1.0, 0.0, 0.0));
  float n010 = hash31(i + vec3(0.0, 1.0, 0.0));
  float n110 = hash31(i + vec3(1.0, 1.0, 0.0));
  float n001 = hash31(i + vec3(0.0, 0.0, 1.0));
  float n101 = hash31(i + vec3(1.0, 0.0, 1.0));
  float n011 = hash31(i + vec3(0.0, 1.0, 1.0));
  float n111 = hash31(i + vec3(1.0, 1.0, 1.0));
  return mix(
    mix(mix(n000, n100, f.x), mix(n010, n110, f.x), f.y),
    mix(mix(n001, n101, f.x), mix(n011, n111, f.x), f.y),
    f.z
  );
}

float fbm(vec3 p) {
  float value = 0.0;
  float amp = 0.5;
  for (int i = 0; i < 4; i++) {
    value += amp * noise3(p);
    p *= 2.07;
    amp *= 0.48;
  }
  return value;
}

void main() {
  vec3 N = normalize(vWorldNormal);
  vec3 L = normalize(uSunDir);
  vec3 V = normalize(cameraPosition - vWorldPos);
  float ndl = dot(N, L);
  float dayMix = smoothstep(-0.18, 0.22, ndl);
  float twilight = exp(-pow((ndl + 0.03) * 6.0, 2.0));
  float nightMix = 1.0 - dayMix;

  float lat = abs(vLocalPos.y);
  float polarMask = smoothstep(0.76, 0.90, lat);

  vec3 dayAlbedo;
  vec3 nightLights;

  if (uHasTextures) {
    dayAlbedo = texture2D(uDayMap, vUv).rgb;
    nightLights = texture2D(uNightMap, vUv).rgb;
  } else {
    float cont = fbm(vLocalPos * 2.9 + vec3(1.4, 0.2, 2.1));
    float detail = fbm(vLocalPos * 8.4 - vec3(0.7, 1.2, 0.5));
    float elevation = cont * 0.78 + detail * 0.22;
    float landMask = smoothstep(0.49, 0.53, elevation);
    float shelfMask = smoothstep(0.38, 0.50, elevation);

    vec3 ocean = mix(uOceanDeep, uOceanShelf, shelfMask);
    vec3 land = mix(uLandColor * 0.85, uLandColor * 1.25, smoothstep(0.52, 0.78, elevation));
    dayAlbedo = mix(ocean, land, landMask);
    dayAlbedo = mix(dayAlbedo, uIceColor, polarMask * 0.92);

    // Subtle crisp lat/lon Swiss graticule lines
    float lonLine = abs(fract(vUv.x * 24.0) - 0.5);
    float latLine = abs(fract(vUv.y * 12.0) - 0.5);
    float grid = 1.0 - smoothstep(0.488, 0.498, max(lonLine, latLine));
    dayAlbedo += vec3(0.06, 0.14, 0.22) * (1.0 - grid) * 0.35;

    float cityField = smoothstep(0.60, 0.80, fbm(vLocalPos * 16.0 + vec3(2.3, 1.1, 0.4)));
    float bandWeight = smoothstep(0.82, 0.25, lat);
    nightLights = uCityColor * cityField * landMask * bandWeight * 1.35;
  }

  // Animated wispy cloud layer
  float cloud = smoothstep(0.54, 0.78, fbm(vLocalPos * 4.5 + vec3(uTime * 0.015, 0.0, uTime * 0.008)));
  vec3 cloudTint = mix(vec3(0.06, 0.10, 0.16), vec3(0.90, 0.96, 1.0), dayMix);

  // Specular glint on oceans
  vec3 H = normalize(L + V);
  float spec = pow(max(dot(N, H), 0.0), 42.0) * dayMix * 0.45;
  float fresnel = pow(max(1.0 - max(dot(N, V), 0.0), 0.0), 3.4);

  vec3 dayCol = dayAlbedo * (0.28 + 1.08 * max(ndl, 0.0)) + vec3(0.55, 0.82, 1.0) * spec;
  vec3 nightCol = dayAlbedo * 0.09 + nightLights * 1.45;
  vec3 color = mix(nightCol, dayCol, dayMix);
  color += uTwilightColor * twilight * 0.38;
  color = mix(color, cloudTint, cloud * uCloudOpacity);
  color += vec3(0.22, 0.74, 0.97) * fresnel * (0.28 + 0.42 * dayMix);

  gl_FragColor = vec4(color, 1.0);
}
`;

export function createEarthDayNightUniforms(
  overrides: Partial<{
    sunDir: [number, number, number];
    cloudOpacity: number;
  }> = {},
): EarthDayNightUniforms {
  return {
    uTime: { value: 0 },
    uSunDir: { value: overrides.sunDir ?? [0.72, 0.35, 0.59] },
    uHasTextures: { value: false },
    uDayMap: { value: null },
    uNightMap: { value: null },
    uOceanDeep: { value: [0.02, 0.06, 0.12] },
    uOceanShelf: { value: [0.05, 0.16, 0.28] },
    uLandColor: { value: [0.11, 0.22, 0.29] },
    uIceColor: { value: [0.78, 0.89, 0.97] },
    uCityColor: { value: [0.98, 0.68, 0.24] },
    uTwilightColor: { value: [0.96, 0.48, 0.22] },
    uCloudOpacity: { value: overrides.cloudOpacity ?? 0.22 },
  };
}
