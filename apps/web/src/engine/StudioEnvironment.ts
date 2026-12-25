import * as THREE from 'three';
import { HDRLoader } from 'three/examples/jsm/loaders/HDRLoader.js';
import { sharedQualityGovernor } from './QualityGovernor';
import { ARCTIC_VOID_HEX, disposeObject3D, disposeRenderTarget } from './WebGLBootstrap';

export type DistrictId =
  | 'sanctuary'
  | 'walrus'
  | 'vault'
  | 'deepbook'
  | 'wellspring'
  | 'shield'
  | 'flurry'
  | 'trials';

export interface LightConfig {
  readonly color: number;
  readonly kelvin: number;
  readonly intensity: number;
  readonly position: readonly [number, number, number];
}

export interface StudioPalette {
  readonly zenithHex: number;
  readonly midSkyHex: number;
  readonly horizonHex: number;
  readonly ridgeHex: number;
  readonly groundHex: number;
  readonly warmHorizonHex: number;
  readonly ceilingStripHex: number;
  readonly ceilingStripIntensity: number;
  readonly rimStripHex: number;
  readonly rimStripIntensity: number;
  readonly bounceCardHex: number;
  readonly bounceCardIntensity: number;
  readonly sigma: number;
}

export interface DistrictLightingPreset {
  readonly id: DistrictId;
  readonly key: LightConfig;
  readonly rim: LightConfig;
  readonly bounce: LightConfig;
  readonly accent: {
    readonly color: number;
    readonly intensity: number;
    readonly position: readonly [number, number, number];
    readonly distance: number;
    readonly decay: number;
  };
  readonly backgroundHex: number;
  readonly fogHex: number;
  readonly fogDensity: number;
  readonly envIntensity: number;
  readonly exposure: number;
  readonly shadowExtent: number;
  readonly shadowBias: number;
  readonly shadowNormalBias: number;
  readonly palette: StudioPalette;
}

/**
 * Converts a correlated color temperature in Kelvin (1500K–15000K) to a linear THREE.Color
 * using Tanner Helland's blackbody approximation.
 */
export function kelvinToColor(kelvin: number, target = new THREE.Color()): THREE.Color {
  const temp = Math.max(1000, Math.min(kelvin, 40000)) / 100;
  let r: number;
  let g: number;
  let b: number;

  if (temp <= 66) {
    r = 255;
    g = 99.4708025861 * Math.log(temp) - 161.1195681661;
    b = temp <= 19 ? 0 : 138.5177312231 * Math.log(temp - 10) - 305.0447927307;
  } else {
    r = 329.698727446 * Math.pow(temp - 60, -0.1332047592);
    g = 288.1221695283 * Math.pow(temp - 60, -0.0755148492);
    b = 255;
  }

  return target.setRGB(
    THREE.MathUtils.clamp(r / 255, 0, 1),
    THREE.MathUtils.clamp(g / 255, 0, 1),
    THREE.MathUtils.clamp(b / 255, 0, 1),
    THREE.SRGBColorSpace,
  );
}

/** Baseline calibrated Kelvin anchors matching the Arctic Swiss Visual Craft Bible. */
export const STUDIO_KELVIN_ANCHORS = {
  key: 5200,
  keyHex: 0xf0f7ff,
  rim: 8500,
  rimHex: 0x38bdf8,
  bounce: 2800,
  bounceHex: 0xffce9e,
  aquaHex: 0x2dd4bf,
  goldHex: 0xf59e0b,
  roseHex: 0xf43f5e,
} as const;

const BASE_PALETTE: StudioPalette = {
  zenithHex: 0x070e18,
  midSkyHex: 0x102238,
  horizonHex: 0x2d5379,
  ridgeHex: 0x091320,
  groundHex: 0x060b12,
  warmHorizonHex: 0x3b2a22,
  ceilingStripHex: 0xf0f7ff,
  ceilingStripIntensity: 3.4,
  rimStripHex: 0x38bdf8,
  rimStripIntensity: 2.6,
  bounceCardHex: 0xffce9e,
  bounceCardIntensity: 0.72,
  sigma: 0.025,
};

/**
 * Calibrated 3-point + practical accent lighting presets for every Lofi Citadel district.
 * Zero flat AmbientLight — depth emerges strictly from 5200K key / 8500K cobalt rim / 2800K warm bounce.
 */
export const DISTRICT_LIGHTING_PRESETS: Readonly<Record<DistrictId, DistrictLightingPreset>> = {
  sanctuary: {
    id: 'sanctuary',
    key: { color: 0xf0f7ff, kelvin: 5200, intensity: 2.6, position: [18, 26, 20] },
    rim: { color: 0x38bdf8, kelvin: 8500, intensity: 1.8, position: [-22, 14, -18] },
    bounce: { color: 0xffce9e, kelvin: 2800, intensity: 0.45, position: [4, -6, 12] },
    accent: { color: 0x2dd4bf, intensity: 1.2, position: [0, 3.2, 0], distance: 26, decay: 2 },
    backgroundHex: ARCTIC_VOID_HEX,
    fogHex: 0x08111c,
    fogDensity: 0.0085,
    envIntensity: 1.0,
    exposure: 1.02,
    shadowExtent: 34,
    shadowBias: -0.00035,
    shadowNormalBias: 0.025,
    palette: BASE_PALETTE,
  },
  walrus: {
    id: 'walrus',
    key: { color: 0xeaf4ff, kelvin: 5200, intensity: 2.45, position: [14, 18, 16] },
    rim: { color: 0x38bdf8, kelvin: 8500, intensity: 2.05, position: [-16, 10, -14] },
    bounce: { color: 0xffce9e, kelvin: 2800, intensity: 0.38, position: [0, -5, 10] },
    accent: { color: 0x38bdf8, intensity: 2.1, position: [0, 2.8, 0], distance: 18, decay: 2 },
    backgroundHex: 0x04080e,
    fogHex: 0x060d18,
    fogDensity: 0.011,
    envIntensity: 1.25,
    exposure: 1.04,
    shadowExtent: 18,
    shadowBias: -0.0003,
    shadowNormalBias: 0.02,
    palette: {
      ...BASE_PALETTE,
      horizonHex: 0x245685,
      ceilingStripIntensity: 4.1,
      rimStripIntensity: 3.1,
      sigma: 0.018,
    },
  },
  vault: {
    id: 'vault',
    key: { color: 0xf4f6ff, kelvin: 5200, intensity: 2.55, position: [12, 20, 14] },
    rim: { color: 0x38bdf8, kelvin: 8500, intensity: 1.75, position: [-15, 12, -16] },
    bounce: { color: 0xffce9e, kelvin: 2800, intensity: 0.56, position: [2, -4, 11] },
    accent: { color: 0xf59e0b, intensity: 1.8, position: [0, 3.6, 2], distance: 20, decay: 2 },
    backgroundHex: 0x06090e,
    fogHex: 0x080c14,
    fogDensity: 0.01,
    envIntensity: 1.15,
    exposure: 1.0,
    shadowExtent: 20,
    shadowBias: -0.00032,
    shadowNormalBias: 0.022,
    palette: {
      ...BASE_PALETTE,
      warmHorizonHex: 0x5c3d1e,
      bounceCardHex: 0xffbe76,
      bounceCardIntensity: 1.05,
    },
  },
  deepbook: {
    id: 'deepbook',
    key: { color: 0xe8f3ff, kelvin: 5200, intensity: 2.4, position: [20, 22, 10] },
    rim: { color: 0x38bdf8, kelvin: 8500, intensity: 1.9, position: [-18, 12, -16] },
    bounce: { color: 0xffce9e, kelvin: 2800, intensity: 0.35, position: [-6, -4, 14] },
    accent: { color: 0x2dd4bf, intensity: 1.5, position: [-6, 4.5, 4], distance: 28, decay: 2 },
    backgroundHex: ARCTIC_VOID_HEX,
    fogHex: 0x060e17,
    fogDensity: 0.0095,
    envIntensity: 0.95,
    exposure: 1.0,
    shadowExtent: 26,
    shadowBias: -0.00035,
    shadowNormalBias: 0.025,
    palette: {
      ...BASE_PALETTE,
      midSkyHex: 0x0b1f30,
      horizonHex: 0x1c4a6b,
      ceilingStripIntensity: 3.1,
    },
  },
  wellspring: {
    id: 'wellspring',
    key: { color: 0xf2f8ff, kelvin: 5200, intensity: 2.75, position: [22, 14, 16] },
    rim: { color: 0x38bdf8, kelvin: 8500, intensity: 1.65, position: [-20, 8, -18] },
    bounce: { color: 0xffce9e, kelvin: 2800, intensity: 0.5, position: [6, -6, 12] },
    accent: { color: 0x2dd4bf, intensity: 1.9, position: [0, 2.5, 6], distance: 24, decay: 2 },
    backgroundHex: 0x04070d,
    fogHex: 0x050b14,
    fogDensity: 0.0045,
    envIntensity: 1.05,
    exposure: 1.06,
    shadowExtent: 22,
    shadowBias: -0.0003,
    shadowNormalBias: 0.02,
    palette: {
      ...BASE_PALETTE,
      zenithHex: 0x04070d,
      midSkyHex: 0x0b1d2e,
      horizonHex: 0x22607a,
      rimStripHex: 0x2dd4bf,
      rimStripIntensity: 2.2,
    },
  },
  shield: {
    id: 'shield',
    key: { color: 0xeff6ff, kelvin: 5200, intensity: 2.35, position: [15, 21, 17] },
    rim: { color: 0x38bdf8, kelvin: 8500, intensity: 1.95, position: [-18, 12, -14] },
    bounce: { color: 0xffce9e, kelvin: 2800, intensity: 0.4, position: [0, -6, 12] },
    accent: { color: 0xf43f5e, intensity: 1.25, position: [6, 4.0, -4], distance: 22, decay: 2 },
    backgroundHex: 0x05080f,
    fogHex: 0x070b14,
    fogDensity: 0.01,
    envIntensity: 0.95,
    exposure: 1.0,
    shadowExtent: 22,
    shadowBias: -0.00035,
    shadowNormalBias: 0.022,
    palette: {
      ...BASE_PALETTE,
      warmHorizonHex: 0x3b1b24,
      ceilingStripIntensity: 3.0,
    },
  },
  flurry: {
    id: 'flurry',
    key: { color: 0xf5f9ff, kelvin: 5200, intensity: 2.85, position: [10, 14, 14] },
    rim: { color: 0x38bdf8, kelvin: 8500, intensity: 1.9, position: [-12, 9, -10] },
    bounce: { color: 0xffce9e, kelvin: 2800, intensity: 0.62, position: [0, -3, 10] },
    accent: { color: 0xf0f7ff, intensity: 1.4, position: [-5, 5, 6], distance: 18, decay: 2 },
    backgroundHex: 0x060b12,
    fogHex: 0x070d16,
    fogDensity: 0.006,
    envIntensity: 1.35,
    exposure: 1.08,
    shadowExtent: 14,
    shadowBias: -0.00025,
    shadowNormalBias: 0.016,
    palette: {
      ...BASE_PALETTE,
      ceilingStripIntensity: 4.8,
      rimStripIntensity: 3.2,
      bounceCardIntensity: 1.15,
      sigma: 0.015,
    },
  },
  trials: {
    id: 'trials',
    key: { color: 0xeef5ff, kelvin: 5200, intensity: 2.7, position: [16, 20, 15] },
    rim: { color: 0x38bdf8, kelvin: 8500, intensity: 2.25, position: [-18, 12, -16] },
    bounce: { color: 0xffce9e, kelvin: 2800, intensity: 0.52, position: [0, -4, 12] },
    accent: { color: 0xf59e0b, intensity: 2.0, position: [0, 2.2, 0], distance: 26, decay: 2 },
    backgroundHex: 0x04070d,
    fogHex: 0x07101c,
    fogDensity: 0.009,
    envIntensity: 1.1,
    exposure: 1.04,
    shadowExtent: 24,
    shadowBias: -0.00032,
    shadowNormalBias: 0.022,
    palette: {
      ...BASE_PALETTE,
      horizonHex: 0x264c78,
      warmHorizonHex: 0x4d301e,
      ceilingStripIntensity: 3.8,
      rimStripIntensity: 3.4,
    },
  },
};

export interface StudioEnvironmentMapHandle {
  readonly texture: THREE.Texture;
  readonly renderTarget: THREE.WebGLRenderTarget;
  dispose(): void;
}

const DOME_VERTEX_SHADER = /* glsl */ `
varying vec3 vWorldDir;
void main() {
  vec4 worldPos = modelMatrix * vec4(position, 1.0);
  vWorldDir = normalize(worldPos.xyz);
  gl_Position = projectionMatrix * viewMatrix * worldPos;
}
`;

const DOME_FRAGMENT_SHADER = /* glsl */ `
uniform vec3 uZenith;
uniform vec3 uMidSky;
uniform vec3 uHorizon;
uniform vec3 uRidge;
uniform vec3 uGround;
uniform vec3 uWarmHorizon;

varying vec3 vWorldDir;

float ridgeSilhouette(float angle) {
  float r = sin(angle * 3.0 + 0.4) * 0.035;
  r += sin(angle * 7.0 - 1.1) * 0.018;
  r += sin(angle * 15.0 + 2.3) * 0.009;
  return 0.02 + max(r, -0.015);
}

void main() {
  vec3 d = normalize(vWorldDir);
  float elev = d.y;
  float azim = atan(d.z, d.x);

  // Smooth twilight atmospheric sky ramp
  float up = clamp(elev, 0.0, 1.0);
  vec3 sky = mix(uHorizon, uMidSky, smoothstep(0.0, 0.28, up));
  sky = mix(sky, uZenith, smoothstep(0.18, 0.92, up));

  // Subtle warm quartz kiss along the key-side horizon
  float warmMask = pow(max(0.0, dot(normalize(vec2(d.x, d.z)), normalize(vec2(0.75, 0.66)))), 3.0);
  float horizonBand = exp(-abs(elev - 0.04) * 14.0);
  sky += uWarmHorizon * warmMask * horizonBand * 0.75;

  // Distant alpine ridge band so specular metals & ice see grounded horizon contrast
  float ridgeHeight = ridgeSilhouette(azim);
  float ridgeMask = smoothstep(ridgeHeight + 0.025, ridgeHeight - 0.015, elev);
  vec3 lower = mix(uRidge, uGround, smoothstep(0.0, -0.35, elev));

  vec3 col = mix(sky, lower, ridgeMask);

  // Soft zenith glow simulating diffused polar cloud canopy
  col += uMidSky * pow(max(elev, 0.0), 4.0) * 0.25;

  gl_FragColor = vec4(col, 1.0);
}
`;

const SOFTBOX_VERTEX_SHADER = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

const SOFTBOX_FRAGMENT_SHADER = /* glsl */ `
uniform vec3 uColor;
uniform float uIntensity;
uniform float uEdgeSoftness;

varying vec2 vUv;

void main() {
  vec2 centered = abs(vUv - 0.5) * 2.0;
  float edge = max(centered.x, centered.y);
  float falloff = 1.0 - smoothstep(1.0 - uEdgeSoftness, 1.0, edge);
  float core = exp(-dot(centered, centered) * 1.15);
  float alpha = falloff * (0.42 + 0.58 * core);
  gl_FragColor = vec4(uColor * uIntensity * alpha, 1.0);
}
`;

function createSoftboxPanel(
  width: number,
  height: number,
  colorHex: number,
  intensity: number,
  edgeSoftness: number,
  position: readonly [number, number, number],
  lookAtTarget: readonly [number, number, number],
): THREE.Mesh {
  const geo = new THREE.PlaneGeometry(width, height);
  const mat = new THREE.ShaderMaterial({
    uniforms: {
      uColor: { value: new THREE.Color(colorHex) },
      uIntensity: { value: intensity },
      uEdgeSoftness: { value: edgeSoftness },
    },
    vertexShader: SOFTBOX_VERTEX_SHADER,
    fragmentShader: SOFTBOX_FRAGMENT_SHADER,
    side: THREE.DoubleSide,
    depthWrite: true,
    toneMapped: false,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.set(position[0], position[1], position[2]);
  mesh.lookAt(lookAtTarget[0], lookAtTarget[1], lookAtTarget[2]);
  return mesh;
}

/**
 * Synthesizes an offscreen procedural HDR studio dome with overcast softbox ceiling strips,
 * twilight ridge silhouette, cobalt rim reflectors, and warm quartz bounce floor, then bakes it
 * into a PMREM texture with zero external `.hdr` downloads.
 */
export function buildStudioEnvironmentMap(
  renderer: THREE.WebGLRenderer,
  palette: StudioPalette = BASE_PALETTE,
): StudioEnvironmentMapHandle {
  const envScene = new THREE.Scene();

  const domeGeo = new THREE.SphereGeometry(60, 48, 24);
  const domeMat = new THREE.ShaderMaterial({
    uniforms: {
      uZenith: { value: new THREE.Color(palette.zenithHex) },
      uMidSky: { value: new THREE.Color(palette.midSkyHex) },
      uHorizon: { value: new THREE.Color(palette.horizonHex) },
      uRidge: { value: new THREE.Color(palette.ridgeHex) },
      uGround: { value: new THREE.Color(palette.groundHex) },
      uWarmHorizon: { value: new THREE.Color(palette.warmHorizonHex) },
    },
    vertexShader: DOME_VERTEX_SHADER,
    fragmentShader: DOME_FRAGMENT_SHADER,
    side: THREE.BackSide,
    depthWrite: false,
    toneMapped: false,
  });
  envScene.add(new THREE.Mesh(domeGeo, domeMat));

  // Architectural ceiling softbox strips for crisp specular ribbons on ice & anodized aluminum
  const stripMain = createSoftboxPanel(
    36,
    5.5,
    palette.ceilingStripHex,
    palette.ceilingStripIntensity,
    0.45,
    [4, 24, 6],
    [0, 0, 0],
  );
  const stripLeft = createSoftboxPanel(
    28,
    4.0,
    palette.ceilingStripHex,
    palette.ceilingStripIntensity * 0.72,
    0.55,
    [-12, 21, -8],
    [0, 0, 0],
  );
  const stripRight = createSoftboxPanel(
    24,
    3.6,
    palette.rimStripHex,
    palette.ceilingStripIntensity * 0.45,
    0.5,
    [14, 19, -10],
    [0, 0, 0],
  );

  // High-elevation 8500K cobalt rim softbox reflectors
  const rimMain = createSoftboxPanel(
    22,
    12,
    palette.rimStripHex,
    palette.rimStripIntensity,
    0.55,
    [-26, 9, -18],
    [0, 2, 0],
  );
  const rimBack = createSoftboxPanel(
    18,
    8,
    palette.rimStripHex,
    palette.rimStripIntensity * 0.65,
    0.6,
    [10, 7, -28],
    [0, 2, 0],
  );

  // Warm 2800K quartz ground-bounce card for organic Yeti & pedestal contrast
  const bounceCard = createSoftboxPanel(
    22,
    10,
    palette.bounceCardHex,
    palette.bounceCardIntensity,
    0.65,
    [12, -10, 18],
    [0, 4, 0],
  );

  // Subtle cool snow floor reflector panel directly below
  const coolFloor = createSoftboxPanel(
    42,
    42,
    palette.horizonHex,
    0.26,
    0.65,
    [0, -22, 0],
    [0, 0, 0],
  );

  envScene.add(stripMain, stripLeft, stripRight, rimMain, rimBack, bounceCard, coolFloor);

  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();
  const renderTarget = pmrem.fromScene(envScene, palette.sigma, 0.1, 140);

  // Cleanup temporary baking scene immediately
  disposeObject3D(envScene);
  pmrem.dispose();

  let disposed = false;
  return {
    texture: renderTarget.texture,
    renderTarget,
    dispose(): void {
      if (disposed) {
        return;
      }
      disposed = true;
      disposeRenderTarget(renderTarget);
    },
  };
}

interface SmoothLightTarget {
  keyColor: THREE.Color;
  keyIntensity: number;
  keyPos: THREE.Vector3;
  rimColor: THREE.Color;
  rimIntensity: number;
  rimPos: THREE.Vector3;
  bounceColor: THREE.Color;
  bounceIntensity: number;
  bouncePos: THREE.Vector3;
  accentColor: THREE.Color;
  accentIntensity: number;
  accentPos: THREE.Vector3;
  accentDistance: number;
  bgColor: THREE.Color;
  fogColor: THREE.Color;
  fogDensity: number;
  envIntensity: number;
  exposure: number;
}

function setSceneEnvironmentIntensity(scene: THREE.Scene, value: number): void {
  const sceneWithEnv = scene as THREE.Scene & { environmentIntensity?: number };
  if ('environmentIntensity' in sceneWithEnv) {
    sceneWithEnv.environmentIntensity = value;
  }
}

const CYCLES_HDRI_URL = '/env/citadel_studio.hdr';
const CYCLES_HDRI_DISTRICTS: ReadonlySet<DistrictId> = new Set(['sanctuary', 'flurry', 'vault']);

/**
 * Manages the Arctic Swiss 3-point + practical accent lighting rig and cached procedural
 * PMREM HDRI maps across all 8 Citadel districts with smooth dimmer interpolation.
 * On showcase districts (`sanctuary`, `flurry`, `vault`), upgrades reflections seamlessly
 * to our real Cycles-rendered studio HDRI (`/env/citadel_studio.hdr`) once loaded.
 */
export class StudioEnvironmentController {
  public readonly group = new THREE.Group();
  public readonly keyLight: THREE.DirectionalLight;
  public readonly rimLight: THREE.DirectionalLight;
  public readonly bounceLight: THREE.DirectionalLight;
  public readonly accentLight: THREE.PointLight;

  private readonly renderer: THREE.WebGLRenderer;
  private readonly envCache = new Map<DistrictId, StudioEnvironmentMapHandle>();
  private cyclesHdriHandle: StudioEnvironmentMapHandle | null = null;
  private cyclesHdriRequested = false;
  private attachedScene: THREE.Scene | null = null;
  private currentDistrict: DistrictId = 'sanctuary';
  private shadowMapSize = 2048;
  private transitionSpeed = 3.2;
  private fog: THREE.FogExp2 | null = null;
  private readonly bgColor = new THREE.Color(ARCTIC_VOID_HEX);
  private currentExposure = 1.02;
  private currentEnvIntensity = 1.0;
  private readonly targetState: SmoothLightTarget;
  private disposed = false;

  constructor(
    renderer: THREE.WebGLRenderer,
    initialDistrict: DistrictId = 'sanctuary',
    shadowMapSize: 2048 | 1024 | 0 = 2048,
  ) {
    this.renderer = renderer;
    this.currentDistrict = initialDistrict;
    this.shadowMapSize = shadowMapSize;
    this.group.name = 'ArcticStudioLightingRig';

    const preset = DISTRICT_LIGHTING_PRESETS[initialDistrict];

    this.keyLight = new THREE.DirectionalLight(preset.key.color, preset.key.intensity);
    this.keyLight.name = 'KeyLight_5200K';
    this.keyLight.position.set(preset.key.position[0], preset.key.position[1], preset.key.position[2]);
    this.keyLight.castShadow = shadowMapSize > 0;
    this.configureShadowCamera(preset, shadowMapSize);

    this.rimLight = new THREE.DirectionalLight(preset.rim.color, preset.rim.intensity);
    this.rimLight.name = 'RimLight_8500K';
    this.rimLight.position.set(preset.rim.position[0], preset.rim.position[1], preset.rim.position[2]);
    this.rimLight.castShadow = false;

    this.bounceLight = new THREE.DirectionalLight(preset.bounce.color, preset.bounce.intensity);
    this.bounceLight.name = 'BounceLight_2800K';
    this.bounceLight.position.set(
      preset.bounce.position[0],
      preset.bounce.position[1],
      preset.bounce.position[2],
    );
    this.bounceLight.castShadow = false;

    this.accentLight = new THREE.PointLight(
      preset.accent.color,
      preset.accent.intensity,
      preset.accent.distance,
      preset.accent.decay,
    );
    this.accentLight.name = 'DistrictPracticalAccent';
    this.accentLight.position.set(
      preset.accent.position[0],
      preset.accent.position[1],
      preset.accent.position[2],
    );
    this.accentLight.castShadow = false;

    this.group.add(this.keyLight, this.rimLight, this.bounceLight, this.accentLight);

    this.bgColor.setHex(preset.backgroundHex);
    this.currentExposure = preset.exposure;
    this.currentEnvIntensity = preset.envIntensity;

    this.targetState = {
      keyColor: new THREE.Color(preset.key.color),
      keyIntensity: preset.key.intensity,
      keyPos: new THREE.Vector3(...preset.key.position),
      rimColor: new THREE.Color(preset.rim.color),
      rimIntensity: preset.rim.intensity,
      rimPos: new THREE.Vector3(...preset.rim.position),
      bounceColor: new THREE.Color(preset.bounce.color),
      bounceIntensity: preset.bounce.intensity,
      bouncePos: new THREE.Vector3(...preset.bounce.position),
      accentColor: new THREE.Color(preset.accent.color),
      accentIntensity: preset.accent.intensity,
      accentPos: new THREE.Vector3(...preset.accent.position),
      accentDistance: preset.accent.distance,
      bgColor: new THREE.Color(preset.backgroundHex),
      fogColor: new THREE.Color(preset.fogHex),
      fogDensity: preset.fogDensity,
      envIntensity: preset.envIntensity,
      exposure: preset.exposure,
    };
  }

  private configureShadowCamera(preset: DistrictLightingPreset, size: number): void {
    const ext = preset.shadowExtent;
    const cam = this.keyLight.shadow.camera;
    cam.left = -ext;
    cam.right = ext;
    cam.top = ext;
    cam.bottom = -ext;
    cam.near = 1.0;
    cam.far = 110.0;
    cam.updateProjectionMatrix();

    this.keyLight.shadow.bias = preset.shadowBias;
    this.keyLight.shadow.normalBias = preset.shadowNormalBias;
    this.keyLight.shadow.radius = 2.6;

    if (size > 0) {
      if (this.keyLight.shadow.mapSize.x !== size || this.keyLight.shadow.mapSize.y !== size) {
        if (this.keyLight.shadow.map) {
          this.keyLight.shadow.map.dispose();
          this.keyLight.shadow.map = null;
        }
        this.keyLight.shadow.mapSize.set(size, size);
      }
      this.keyLight.castShadow = true;
    } else {
      this.keyLight.castShadow = false;
      if (this.keyLight.shadow.map) {
        this.keyLight.shadow.map.dispose();
        this.keyLight.shadow.map = null;
      }
    }
  }

  private getOrBuildEnv(district: DistrictId): StudioEnvironmentMapHandle {
    if (CYCLES_HDRI_DISTRICTS.has(district) && this.cyclesHdriHandle) {
      return this.cyclesHdriHandle;
    }
    const cached = this.envCache.get(district);
    if (cached) {
      return cached;
    }
    const handle = buildStudioEnvironmentMap(
      this.renderer,
      DISTRICT_LIGHTING_PRESETS[district].palette,
    );
    this.envCache.set(district, handle);
    return handle;
  }

  private ensureCyclesStudioHdriLoaded(): void {
    if (this.cyclesHdriRequested || this.disposed || typeof window === 'undefined') {
      return;
    }
    // Skip downloading 2.44 MB HDRI on small/integrated PCs — procedural PMREM renders instantaneously (0 KB)
    if (sharedQualityGovernor.getConfig().resolvedTier !== 'ultra') {
      return;
    }
    this.cyclesHdriRequested = true;
    const loader = new HDRLoader();
    loader.load(
      CYCLES_HDRI_URL,
      (hdrTex) => {
        if (this.disposed) {
          hdrTex.dispose();
          return;
        }
        try {
          const pmrem = new THREE.PMREMGenerator(this.renderer);
          pmrem.compileEquirectangularShader();
          const rt = pmrem.fromEquirectangular(hdrTex);
          hdrTex.dispose();
          pmrem.dispose();
          let disposed = false;
          this.cyclesHdriHandle = {
            texture: rt.texture,
            renderTarget: rt,
            dispose(): void {
              if (disposed) return;
              disposed = true;
              disposeRenderTarget(rt);
            },
          };
          if (this.attachedScene && CYCLES_HDRI_DISTRICTS.has(this.currentDistrict)) {
            this.attachedScene.environment = rt.texture;
          }
        } catch {
          hdrTex.dispose();
        }
      },
      undefined,
      () => {
        // Keep procedural PMREM silently if HDRI is unavailable (e.g. offline/minimal host).
      },
    );
  }

  public attachToScene(scene: THREE.Scene, withFog = true): void {
    if (this.disposed) {
      return;
    }
    this.attachedScene = scene;
    if (this.group.parent !== scene) {
      scene.add(this.group);
    }
    const env = this.getOrBuildEnv(this.currentDistrict);
    scene.environment = env.texture;
    setSceneEnvironmentIntensity(scene, this.currentEnvIntensity);
    scene.background = this.bgColor;
    this.ensureCyclesStudioHdriLoaded();

    if (withFog) {
      const preset = DISTRICT_LIGHTING_PRESETS[this.currentDistrict];
      this.fog = new THREE.FogExp2(preset.fogHex, preset.fogDensity);
      scene.fog = this.fog;
    }
    this.renderer.toneMappingExposure = this.currentExposure;
  }

  public getDistrict(): DistrictId {
    return this.currentDistrict;
  }

  public getEnvironmentTexture(district: DistrictId = this.currentDistrict): THREE.Texture {
    return this.getOrBuildEnv(district).texture;
  }

  public setPreset(district: DistrictId, immediate = false): void {
    if (this.disposed) {
      return;
    }
    this.currentDistrict = district;
    const preset = DISTRICT_LIGHTING_PRESETS[district];

    this.targetState.keyColor.setHex(preset.key.color);
    this.targetState.keyIntensity = preset.key.intensity;
    this.targetState.keyPos.set(...preset.key.position);

    this.targetState.rimColor.setHex(preset.rim.color);
    this.targetState.rimIntensity = preset.rim.intensity;
    this.targetState.rimPos.set(...preset.rim.position);

    this.targetState.bounceColor.setHex(preset.bounce.color);
    this.targetState.bounceIntensity = preset.bounce.intensity;
    this.targetState.bouncePos.set(...preset.bounce.position);

    this.targetState.accentColor.setHex(preset.accent.color);
    this.targetState.accentIntensity = preset.accent.intensity;
    this.targetState.accentPos.set(...preset.accent.position);
    this.targetState.accentDistance = preset.accent.distance;

    this.targetState.bgColor.setHex(preset.backgroundHex);
    this.targetState.fogColor.setHex(preset.fogHex);
    this.targetState.fogDensity = preset.fogDensity;
    this.targetState.envIntensity = preset.envIntensity;
    this.targetState.exposure = preset.exposure;

    this.configureShadowCamera(preset, this.shadowMapSize);

    if (this.attachedScene) {
      const env = this.getOrBuildEnv(district);
      this.attachedScene.environment = env.texture;
    }

    if (immediate) {
      this.snapToTarget();
    }
  }

  public setShadowMapSize(size: 2048 | 1024 | 0): void {
    if (this.disposed || this.shadowMapSize === size) {
      return;
    }
    this.shadowMapSize = size;
    this.configureShadowCamera(DISTRICT_LIGHTING_PRESETS[this.currentDistrict], size);
    this.renderer.shadowMap.needsUpdate = size > 0;
  }

  public setTransitionSpeed(speed: number): void {
    this.transitionSpeed = Math.max(0.25, Math.min(speed, 20.0));
  }

  /** Rebuilds cached PMREM textures (required after a WebGL2 context loss/restore). */
  public rebuildEnvironments(): void {
    if (this.disposed) {
      return;
    }
    for (const handle of this.envCache.values()) {
      handle.dispose();
    }
    this.envCache.clear();
    if (this.cyclesHdriHandle) {
      this.cyclesHdriHandle.dispose();
      this.cyclesHdriHandle = null;
    }
    this.cyclesHdriRequested = false;

    const env = this.getOrBuildEnv(this.currentDistrict);
    if (this.attachedScene) {
      this.attachedScene.environment = env.texture;
      setSceneEnvironmentIntensity(this.attachedScene, this.currentEnvIntensity);
    }
    this.ensureCyclesStudioHdriLoaded();
    if (this.shadowMapSize > 0) {
      if (this.keyLight.shadow.map) {
        this.keyLight.shadow.map.dispose();
        this.keyLight.shadow.map = null;
      }
      this.renderer.shadowMap.needsUpdate = true;
    }
  }

  public snapToTarget(): void {
    this.keyLight.color.copy(this.targetState.keyColor);
    this.keyLight.intensity = this.targetState.keyIntensity;
    this.keyLight.position.copy(this.targetState.keyPos);

    this.rimLight.color.copy(this.targetState.rimColor);
    this.rimLight.intensity = this.targetState.rimIntensity;
    this.rimLight.position.copy(this.targetState.rimPos);

    this.bounceLight.color.copy(this.targetState.bounceColor);
    this.bounceLight.intensity = this.targetState.bounceIntensity;
    this.bounceLight.position.copy(this.targetState.bouncePos);

    this.accentLight.color.copy(this.targetState.accentColor);
    this.accentLight.intensity = this.targetState.accentIntensity;
    this.accentLight.position.copy(this.targetState.accentPos);
    this.accentLight.distance = this.targetState.accentDistance;

    this.bgColor.copy(this.targetState.bgColor);
    if (this.fog) {
      this.fog.color.copy(this.targetState.fogColor);
      this.fog.density = this.targetState.fogDensity;
    }
    this.currentEnvIntensity = this.targetState.envIntensity;
    this.currentExposure = this.targetState.exposure;
    if (this.attachedScene) {
      setSceneEnvironmentIntensity(this.attachedScene, this.currentEnvIntensity);
    }
    this.renderer.toneMappingExposure = this.currentExposure;
  }

  /** Smoothly interpolates light rig parameters toward the active district preset. */
  public update(deltaSeconds: number): void {
    if (this.disposed || deltaSeconds <= 0) {
      return;
    }
    const alpha = 1 - Math.exp(-this.transitionSpeed * Math.min(deltaSeconds, 0.1));

    this.keyLight.color.lerp(this.targetState.keyColor, alpha);
    this.keyLight.intensity = THREE.MathUtils.lerp(
      this.keyLight.intensity,
      this.targetState.keyIntensity,
      alpha,
    );
    this.keyLight.position.lerp(this.targetState.keyPos, alpha);

    this.rimLight.color.lerp(this.targetState.rimColor, alpha);
    this.rimLight.intensity = THREE.MathUtils.lerp(
      this.rimLight.intensity,
      this.targetState.rimIntensity,
      alpha,
    );
    this.rimLight.position.lerp(this.targetState.rimPos, alpha);

    this.bounceLight.color.lerp(this.targetState.bounceColor, alpha);
    this.bounceLight.intensity = THREE.MathUtils.lerp(
      this.bounceLight.intensity,
      this.targetState.bounceIntensity,
      alpha,
    );
    this.bounceLight.position.lerp(this.targetState.bouncePos, alpha);

    this.accentLight.color.lerp(this.targetState.accentColor, alpha);
    this.accentLight.intensity = THREE.MathUtils.lerp(
      this.accentLight.intensity,
      this.targetState.accentIntensity,
      alpha,
    );
    this.accentLight.position.lerp(this.targetState.accentPos, alpha);
    this.accentLight.distance = THREE.MathUtils.lerp(
      this.accentLight.distance,
      this.targetState.accentDistance,
      alpha,
    );

    this.bgColor.lerp(this.targetState.bgColor, alpha);
    if (this.fog) {
      this.fog.color.lerp(this.targetState.fogColor, alpha);
      this.fog.density = THREE.MathUtils.lerp(
        this.fog.density,
        this.targetState.fogDensity,
        alpha,
      );
    }

    this.currentEnvIntensity = THREE.MathUtils.lerp(
      this.currentEnvIntensity,
      this.targetState.envIntensity,
      alpha,
    );
    this.currentExposure = THREE.MathUtils.lerp(
      this.currentExposure,
      this.targetState.exposure,
      alpha,
    );

    if (this.attachedScene) {
      setSceneEnvironmentIntensity(this.attachedScene, this.currentEnvIntensity);
    }
    this.renderer.toneMappingExposure = this.currentExposure;
  }

  public dispose(): void {
    if (this.disposed) {
      return;
    }
    this.disposed = true;
    if (this.keyLight.shadow.map) {
      this.keyLight.shadow.map.dispose();
      this.keyLight.shadow.map = null;
    }
    if (this.group.parent) {
      this.group.parent.remove(this.group);
    }
    if (this.attachedScene) {
      this.attachedScene.environment = null;
      if (this.attachedScene.fog === this.fog) {
        this.attachedScene.fog = null;
      }
      this.attachedScene = null;
    }
    for (const handle of this.envCache.values()) {
      handle.dispose();
    }
    this.envCache.clear();
    if (this.cyclesHdriHandle) {
      this.cyclesHdriHandle.dispose();
      this.cyclesHdriHandle = null;
    }
  }
}
