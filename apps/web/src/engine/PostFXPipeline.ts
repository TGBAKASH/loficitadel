import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { type QualityProfile } from './QualityGovernor';
import { ARCTIC_VOID_HEX, disposeRenderTarget } from './WebGLBootstrap';

export interface BloomConfig {
  readonly enabled: boolean;
  readonly threshold: number;
  readonly strength: number;
  readonly radius: number;
}

export interface AoConfig {
  readonly enabled: boolean;
  readonly radius: number;
  readonly intensity: number;
  readonly bias: number;
  readonly edgeAccent: number;
  readonly maxDistance: number;
}

export interface DofConfig {
  readonly enabled: boolean;
  readonly focusDistance: number;
  readonly focusRange: number;
  readonly maxBlurPx: number;
  readonly bokehBoost: number;
}

export interface FinishConfig {
  readonly chromaticAberration: number;
  readonly vignetteStrength: number;
  readonly vignetteSoftness: number;
  readonly ditherAmount: number;
  readonly vignetteColorHex: number;
}

export interface PostFXPipelineOptions {
  readonly width: number;
  readonly height: number;
  readonly dpr?: number;
  readonly floatBuffers?: boolean;
  readonly msaaSamples?: number;
  readonly bloom?: Partial<BloomConfig>;
  readonly ao?: Partial<AoConfig>;
  readonly dof?: Partial<DofConfig>;
  readonly finish?: Partial<FinishConfig>;
  readonly directRenderOnly?: boolean;
}

const FULLSCREEN_VERTEX = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

/**
 * Half-Resolution Screen-Space Horizon AO + Depth-Edge Accent shader.
 * Reads packed view-space normals from MeshNormalMaterial and hardware depth from DepthTexture.
 */
const HALF_RES_AO_FRAGMENT = /* glsl */ `
#include <packing>

uniform sampler2D tNormal;
uniform sampler2D tDepth;
uniform mat4 uProjMatrix;
uniform mat4 uInvProjMatrix;
uniform vec2 uResolution;
uniform float uCameraNear;
uniform float uCameraFar;
uniform float uRadius;
uniform float uIntensity;
uniform float uBias;
uniform float uEdgeAccent;
uniform float uMaxDistance;

varying vec2 vUv;

float interleavedGradientNoise(vec2 p) {
  return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715))));
}

vec3 reconstructViewPos(vec2 uv, float depth) {
  vec4 ndc = vec4(uv * 2.0 - 1.0, depth * 2.0 - 1.0, 1.0);
  vec4 view = uInvProjMatrix * ndc;
  return view.xyz / max(view.w, 1e-5);
}

float linearizeDepth(float depth) {
  float viewZ = perspectiveDepthToViewZ(depth, uCameraNear, uCameraFar);
  return -viewZ;
}

void main() {
  float centerDepth = texture2D(tDepth, vUv).r;
  if (centerDepth >= 0.9999) {
    gl_FragColor = vec4(1.0, 1.0, 1.0, 1.0);
    return;
  }

  vec3 viewPos = reconstructViewPos(vUv, centerDepth);
  float linearDepth = -viewPos.z;
  float distFade = 1.0 - smoothstep(uMaxDistance * 0.6, uMaxDistance, linearDepth);
  if (distFade <= 0.001) {
    gl_FragColor = vec4(1.0, linearDepth / max(uCameraFar, 1.0), 0.0, 1.0);
    return;
  }

  vec3 normalSample = texture2D(tNormal, vUv).xyz * 2.0 - 1.0;
  float nLen = length(normalSample);
  vec3 viewNormal = nLen > 1e-4 ? normalSample / nLen : vec3(0.0, 0.0, 1.0);

  vec2 texel = 1.0 / max(uResolution, vec2(1.0));
  float projectedRadius = (uRadius * uProjMatrix[1][1]) / max(linearDepth, 0.25);
  vec2 radiusUv = clamp(vec2(projectedRadius * (uResolution.y / uResolution.x), projectedRadius) * 0.5, texel * 1.5, vec2(0.065));

  float jitter = interleavedGradientNoise(gl_FragCoord.xy) * 6.2831853;
  float occlusion = 0.0;
  const int DIRECTIONS = 8;
  const int STEPS = 3;

  for (int i = 0; i < DIRECTIONS; i++) {
    float angle = jitter + float(i) * (6.2831853 / float(DIRECTIONS));
    vec2 dir = vec2(cos(angle), sin(angle));
    float maxHorizon = 0.0;

    for (int s = 1; s <= STEPS; s++) {
      float frac = (float(s) - 0.25) / float(STEPS);
      vec2 sampleUv = clamp(vUv + dir * radiusUv * frac, vec2(0.001), vec2(0.999));
      float sampleDepth = texture2D(tDepth, sampleUv).r;
      if (sampleDepth >= 0.9999) {
        continue;
      }
      vec3 samplePos = reconstructViewPos(sampleUv, sampleDepth);
      vec3 diff = samplePos - viewPos;
      float dist = length(diff);
      if (dist > 1e-4 && dist < uRadius * 2.6) {
        float ndotv = dot(viewNormal, diff / dist) - uBias;
        float falloff = 1.0 - smoothstep(uRadius * 0.35, uRadius * 2.6, dist);
        maxHorizon = max(maxHorizon, max(ndotv, 0.0) * falloff);
      }
    }
    occlusion += maxHorizon;
  }

  float ao = 1.0 - clamp((occlusion / float(DIRECTIONS)) * uIntensity * distFade, 0.0, 0.88);

  // Subtle depth-edge architectural crevice accent for crisp Arctic Swiss masonry bevels
  float dR = linearizeDepth(texture2D(tDepth, clamp(vUv + vec2(texel.x, 0.0), 0.0, 1.0)).r);
  float dL = linearizeDepth(texture2D(tDepth, clamp(vUv - vec2(texel.x, 0.0), 0.0, 1.0)).r);
  float dU = linearizeDepth(texture2D(tDepth, clamp(vUv + vec2(0.0, texel.y), 0.0, 1.0)).r);
  float dD = linearizeDepth(texture2D(tDepth, clamp(vUv - vec2(0.0, texel.y), 0.0, 1.0)).r);
  float grad = (abs(dR - dL) + abs(dU - dD)) / max(linearDepth, 1.0);
  float edge = smoothstep(0.035, 0.14, grad) * uEdgeAccent * distFade;
  ao = clamp(ao - edge, 0.12, 1.0);

  gl_FragColor = vec4(ao, linearDepth / max(uCameraFar, 1.0), edge, 1.0);
}
`;

/**
 * Bilateral-aware upsample shader that applies the half-res AO buffer onto full-res HDR color
 * without halos across sharp geometry silhouettes.
 */
const AO_COMPOSITE_SHADER = {
  uniforms: {
    tDiffuse: { value: null as THREE.Texture | null },
    tAo: { value: null as THREE.Texture | null },
    uAoTexelSize: { value: new THREE.Vector2(1 / 640, 1 / 360) },
    uMixStrength: { value: 1.0 },
  },
  vertexShader: FULLSCREEN_VERTEX,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform sampler2D tAo;
    uniform vec2 uAoTexelSize;
    uniform float uMixStrength;

    varying vec2 vUv;

    void main() {
      vec4 baseColor = texture2D(tDiffuse, vUv);
      vec2 centerMeta = texture2D(tAo, vUv).rg;
      float centerDepth = centerMeta.g;

      float weightSum = 1.0;
      float aoSum = centerMeta.r;

      vec2 offsets[4];
      offsets[0] = vec2(-uAoTexelSize.x, 0.0);
      offsets[1] = vec2( uAoTexelSize.x, 0.0);
      offsets[2] = vec2(0.0, -uAoTexelSize.y);
      offsets[3] = vec2(0.0,  uAoTexelSize.y);

      for (int i = 0; i < 4; i++) {
        vec2 tap = texture2D(tAo, clamp(vUv + offsets[i], 0.0, 1.0)).rg;
        float depthDelta = abs(tap.g - centerDepth);
        float w = exp(-depthDelta * 180.0);
        aoSum += tap.r * w;
        weightSum += w;
      }

      float ao = mix(1.0, aoSum / weightSum, uMixStrength);
      // Slight cool slate tint in deep crevices so shadows match #05090F void
      vec3 tintedAo = mix(vec3(0.66, 0.78, 0.94) * ao, vec3(1.0), smoothstep(0.35, 1.0, ao));
      gl_FragColor = vec4(baseColor.rgb * mix(vec3(ao), tintedAo, 0.35), baseColor.a);
    }
  `,
};

/**
 * Optional Flurry Studio Bokeh Depth-of-Field ShaderPass using a 16-tap golden-angle Vogel disk.
 * Reuses the half-res hardware depth texture from the AO pre-pass when available.
 */
const BOKEH_DOF_SHADER = {
  uniforms: {
    tDiffuse: { value: null as THREE.Texture | null },
    tDepth: { value: null as THREE.Texture | null },
    uResolution: { value: new THREE.Vector2(1280, 720) },
    uCameraNear: { value: 0.1 },
    uCameraFar: { value: 500.0 },
    uFocusDistance: { value: 12.0 },
    uFocusRange: { value: 6.5 },
    uMaxBlurPx: { value: 6.0 },
    uBokehBoost: { value: 0.35 },
  },
  vertexShader: FULLSCREEN_VERTEX,
  fragmentShader: /* glsl */ `
    #include <packing>

    uniform sampler2D tDiffuse;
    uniform sampler2D tDepth;
    uniform vec2 uResolution;
    uniform float uCameraNear;
    uniform float uCameraFar;
    uniform float uFocusDistance;
    uniform float uFocusRange;
    uniform float uMaxBlurPx;
    uniform float uBokehBoost;

    varying vec2 vUv;

    float getLinearDepth(vec2 uv) {
      float d = texture2D(tDepth, clamp(uv, 0.0, 1.0)).r;
      return -perspectiveDepthToViewZ(d, uCameraNear, uCameraFar);
    }

    void main() {
      float centerDepth = getLinearDepth(vUv);
      float coc = clamp((abs(centerDepth - uFocusDistance) - uFocusRange * 0.25) / max(uFocusRange, 0.5), 0.0, 1.0);
      vec4 centerCol = texture2D(tDiffuse, vUv);
      if (coc <= 0.015 || uMaxBlurPx <= 0.05) {
        gl_FragColor = centerCol;
        return;
      }

      vec2 texel = (1.0 / max(uResolution, vec2(1.0))) * (uMaxBlurPx * coc);
      vec3 acc = centerCol.rgb;
      float weightSum = 1.0;

      const int TAPS = 16;
      const float GOLDEN_ANGLE = 2.39996323;

      for (int i = 1; i <= TAPS; i++) {
        float r = sqrt(float(i) / float(TAPS));
        float theta = float(i) * GOLDEN_ANGLE;
        vec2 offset = vec2(cos(theta), sin(theta)) * r * texel;
        vec2 sampleUv = clamp(vUv + offset, 0.0, 1.0);

        float sampleDepth = getLinearDepth(sampleUv);
        float sampleCoc = clamp((abs(sampleDepth - uFocusDistance) - uFocusRange * 0.25) / max(uFocusRange, 0.5), 0.0, 1.0);
        // Reject sharp foreground leaking into out-of-focus background
        float depthGuard = sampleDepth + 0.35 < centerDepth ? sampleCoc : 1.0;
        vec3 s = texture2D(tDiffuse, sampleUv).rgb;
        float luma = dot(s, vec3(0.2126, 0.7152, 0.0722));
        float bokehWeight = (1.0 + max(luma - 0.85, 0.0) * uBokehBoost) * depthGuard;
        acc += s * bokehWeight;
        weightSum += bokehWeight;
      }

      gl_FragColor = vec4(acc / weightSum, centerCol.a);
    }
  `,
};

/**
 * Linear-HDR finishing pass: Arctic slate vignette, radial chromatic micro-aberration (0.0004),
 * and subtle anti-banding dither before AgX OutputPass.
 */
const FINISH_VIGNETTE_CHROMATIC_SHADER = {
  uniforms: {
    tDiffuse: { value: null as THREE.Texture | null },
    uChromaticAberration: { value: 0.0004 },
    uVignetteStrength: { value: 0.26 },
    uVignetteSoftness: { value: 0.68 },
    uVignetteColor: { value: new THREE.Color(ARCTIC_VOID_HEX) },
    uDitherAmount: { value: 0.0018 },
  },
  vertexShader: FULLSCREEN_VERTEX,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float uChromaticAberration;
    uniform float uVignetteStrength;
    uniform float uVignetteSoftness;
    uniform vec3 uVignetteColor;
    uniform float uDitherAmount;

    varying vec2 vUv;

    float hashDither(vec2 p) {
      return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453) - 0.5;
    }

    void main() {
      vec2 centered = vUv - 0.5;
      float dist2 = dot(centered, centered);
      vec2 shift = centered * uChromaticAberration * (0.4 + dist2 * 2.4);

      vec4 base = texture2D(tDiffuse, vUv);
      float r = uChromaticAberration > 0.0 ? texture2D(tDiffuse, clamp(vUv + shift, 0.0, 1.0)).r : base.r;
      float b = uChromaticAberration > 0.0 ? texture2D(tDiffuse, clamp(vUv - shift, 0.0, 1.0)).b : base.b;
      vec3 color = vec3(r, base.g, b);

      float vig = smoothstep(0.22, 0.22 + max(uVignetteSoftness, 0.05), dist2 * 2.15);
      color = mix(color, uVignetteColor, vig * uVignetteStrength);

      color += hashDither(gl_FragCoord.xy) * uDitherAmount;
      color = max(color, vec3(0.0));

      gl_FragColor = vec4(color, base.a);
    }
  `,
};

const DEFAULT_BLOOM: BloomConfig = {
  enabled: true,
  threshold: 1.15,
  strength: 0.35,
  radius: 0.45,
};

const DEFAULT_AO: AoConfig = {
  enabled: true,
  radius: 1.35,
  intensity: 0.92,
  bias: 0.08,
  edgeAccent: 0.2,
  maxDistance: 65,
};

const DEFAULT_DOF: DofConfig = {
  enabled: false,
  focusDistance: 12.0,
  focusRange: 6.5,
  maxBlurPx: 6.0,
  bokehBoost: 0.4,
};

const DEFAULT_FINISH: FinishConfig = {
  chromaticAberration: 0.0004,
  vignetteStrength: 0.26,
  vignetteSoftness: 0.68,
  ditherAmount: 0.0018,
  vignetteColorHex: ARCTIC_VOID_HEX,
};

function shouldSkipForAO(object: THREE.Object3D): boolean {
  if (object.userData['skipAO'] === true) {
    return true;
  }
  if (
    object instanceof THREE.Points ||
    object instanceof THREE.Line ||
    object instanceof THREE.Sprite
  ) {
    return true;
  }
  const meshLike = object as THREE.Mesh;
  if (meshLike.material) {
    const mats = Array.isArray(meshLike.material) ? meshLike.material : [meshLike.material];
    for (const mat of mats) {
      if (mat.transparent && mat.depthWrite === false) {
        return true;
      }
      if (mat.side === THREE.BackSide && !(mat instanceof THREE.MeshStandardMaterial)) {
        return true;
      }
    }
  }
  return false;
}

/**
 * Real WebGL2 post-processing pipeline built strictly on official `three/examples/jsm` passes:
 * RenderPass -> Half-Res Horizon AO & Depth-Edge Accent -> Selective HDR Bloom ->
 * Optional Flurry Studio Bokeh DOF -> Vignette/Chromatic Micro-Aberration -> AgX OutputPass.
 *
 * Gracefully degrades to direct `renderer.render()` in smooth/2D modes or after context loss.
 */
export class PostFXPipeline {
  private readonly renderer: THREE.WebGLRenderer;
  private composer: EffectComposer;
  private composerTarget: THREE.WebGLRenderTarget;
  private readonly renderPass: RenderPass;
  private readonly aoCompositePass: ShaderPass;
  private readonly bloomPass: UnrealBloomPass;
  private readonly dofPass: ShaderPass;
  private readonly finishPass: ShaderPass;
  private readonly outputPass: OutputPass;

  // Dedicated half-res G-buffer (normals + hardware depth) & AO evaluation quad
  private gBufferTarget: THREE.WebGLRenderTarget;
  private aoTarget: THREE.WebGLRenderTarget;
  private readonly normalOverrideMat: THREE.MeshNormalMaterial;
  private readonly aoQuadScene: THREE.Scene;
  private readonly aoQuadCamera: THREE.OrthographicCamera;
  private readonly aoQuadMaterial: THREE.ShaderMaterial;
  private readonly aoQuadMesh: THREE.Mesh;

  private readonly bloomConfig: { -readonly [K in keyof BloomConfig]: BloomConfig[K] };
  private readonly aoConfig: { -readonly [K in keyof AoConfig]: AoConfig[K] };
  private readonly dofConfig: { -readonly [K in keyof DofConfig]: DofConfig[K] };
  private readonly finishConfig: { -readonly [K in keyof FinishConfig]: FinishConfig[K] };

  private width: number;
  private height: number;
  private dpr: number;
  private readonly useFloatBuffers: boolean;
  private readonly msaaSamples: number;
  private directRenderOnly: boolean;
  private disposed = false;

  constructor(renderer: THREE.WebGLRenderer, options: PostFXPipelineOptions) {
    this.renderer = renderer;
    this.width = Math.max(1, Math.floor(options.width));
    this.height = Math.max(1, Math.floor(options.height));
    this.dpr = Math.max(0.5, options.dpr ?? 1);
    this.useFloatBuffers = options.floatBuffers ?? true;
    this.msaaSamples = Math.max(0, options.msaaSamples ?? 0);
    this.directRenderOnly = options.directRenderOnly ?? false;

    this.bloomConfig = { ...DEFAULT_BLOOM, ...options.bloom };
    this.aoConfig = { ...DEFAULT_AO, ...options.ao };
    this.dofConfig = { ...DEFAULT_DOF, ...options.dof };
    this.finishConfig = { ...DEFAULT_FINISH, ...options.finish };

    const bufferW = Math.max(1, Math.floor(this.width * this.dpr));
    const bufferH = Math.max(1, Math.floor(this.height * this.dpr));
    const halfW = Math.max(1, Math.floor(bufferW * 0.5));
    const halfH = Math.max(1, Math.floor(bufferH * 0.5));

    this.composerTarget = this.createHdrTarget(bufferW, bufferH, this.msaaSamples);
    this.composer = new EffectComposer(renderer, this.composerTarget);
    this.composer.setPixelRatio(this.dpr);
    this.composer.setSize(this.width, this.height);

    this.gBufferTarget = this.createGBufferTarget(halfW, halfH);
    this.aoTarget = this.createAoTarget(halfW, halfH);

    this.normalOverrideMat = new THREE.MeshNormalMaterial({
      side: THREE.FrontSide,
    });

    this.aoQuadScene = new THREE.Scene();
    this.aoQuadCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    this.aoQuadMaterial = new THREE.ShaderMaterial({
      uniforms: {
        tNormal: { value: this.gBufferTarget.texture },
        tDepth: { value: this.gBufferTarget.depthTexture },
        uProjMatrix: { value: new THREE.Matrix4() },
        uInvProjMatrix: { value: new THREE.Matrix4() },
        uResolution: { value: new THREE.Vector2(halfW, halfH) },
        uCameraNear: { value: 0.1 },
        uCameraFar: { value: 500.0 },
        uRadius: { value: this.aoConfig.radius },
        uIntensity: { value: this.aoConfig.intensity },
        uBias: { value: this.aoConfig.bias },
        uEdgeAccent: { value: this.aoConfig.edgeAccent },
        uMaxDistance: { value: this.aoConfig.maxDistance },
      },
      vertexShader: FULLSCREEN_VERTEX,
      fragmentShader: HALF_RES_AO_FRAGMENT,
      depthTest: false,
      depthWrite: false,
    });
    this.aoQuadMesh = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.aoQuadMaterial);
    this.aoQuadScene.add(this.aoQuadMesh);

    this.renderPass = new RenderPass(new THREE.Scene(), new THREE.PerspectiveCamera());

    this.aoCompositePass = new ShaderPass(AO_COMPOSITE_SHADER);
    this.aoCompositePass.uniforms['tAo']!.value = this.aoTarget.texture;
    (this.aoCompositePass.uniforms['uAoTexelSize']!.value as THREE.Vector2).set(1 / halfW, 1 / halfH);
    this.aoCompositePass.enabled = this.aoConfig.enabled;

    this.bloomPass = new UnrealBloomPass(
      new THREE.Vector2(bufferW, bufferH),
      this.bloomConfig.strength,
      this.bloomConfig.radius,
      this.bloomConfig.threshold,
    );
    this.bloomPass.enabled = this.bloomConfig.enabled;

    this.dofPass = new ShaderPass(BOKEH_DOF_SHADER);
    this.dofPass.uniforms['tDepth']!.value = this.gBufferTarget.depthTexture;
    (this.dofPass.uniforms['uResolution']!.value as THREE.Vector2).set(bufferW, bufferH);
    this.dofPass.enabled = this.dofConfig.enabled;
    this.syncDofUniforms();

    this.finishPass = new ShaderPass(FINISH_VIGNETTE_CHROMATIC_SHADER);
    this.syncFinishUniforms();

    this.outputPass = new OutputPass();

    this.composer.addPass(this.renderPass);
    this.composer.addPass(this.aoCompositePass);
    this.composer.addPass(this.bloomPass);
    this.composer.addPass(this.dofPass);
    this.composer.addPass(this.finishPass);
    this.composer.addPass(this.outputPass);
  }

  private createHdrTarget(width: number, height: number, samples: number): THREE.WebGLRenderTarget {
    return new THREE.WebGLRenderTarget(width, height, {
      type: this.useFloatBuffers ? THREE.HalfFloatType : THREE.UnsignedByteType,
      format: THREE.RGBAFormat,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      depthBuffer: true,
      stencilBuffer: false,
      samples,
    });
  }

  private createGBufferTarget(width: number, height: number): THREE.WebGLRenderTarget {
    const depthTexture = new THREE.DepthTexture(width, height, THREE.UnsignedIntType);
    depthTexture.format = THREE.DepthFormat;
    depthTexture.minFilter = THREE.NearestFilter;
    depthTexture.magFilter = THREE.NearestFilter;

    return new THREE.WebGLRenderTarget(width, height, {
      type: THREE.UnsignedByteType,
      format: THREE.RGBAFormat,
      minFilter: THREE.NearestFilter,
      magFilter: THREE.NearestFilter,
      depthBuffer: true,
      stencilBuffer: false,
      depthTexture,
    });
  }

  private createAoTarget(width: number, height: number): THREE.WebGLRenderTarget {
    return new THREE.WebGLRenderTarget(width, height, {
      type: THREE.UnsignedByteType,
      format: THREE.RGBAFormat,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      depthBuffer: false,
      stencilBuffer: false,
    });
  }

  private syncDofUniforms(): void {
    this.dofPass.uniforms['uFocusDistance']!.value = this.dofConfig.focusDistance;
    this.dofPass.uniforms['uFocusRange']!.value = this.dofConfig.focusRange;
    this.dofPass.uniforms['uMaxBlurPx']!.value = this.dofConfig.maxBlurPx;
    this.dofPass.uniforms['uBokehBoost']!.value = this.dofConfig.bokehBoost;
    this.dofPass.enabled = this.dofConfig.enabled;
  }

  private syncFinishUniforms(): void {
    this.finishPass.uniforms['uChromaticAberration']!.value = this.finishConfig.chromaticAberration;
    this.finishPass.uniforms['uVignetteStrength']!.value = this.finishConfig.vignetteStrength;
    this.finishPass.uniforms['uVignetteSoftness']!.value = this.finishConfig.vignetteSoftness;
    (this.finishPass.uniforms['uVignetteColor']!.value as THREE.Color).setHex(
      this.finishConfig.vignetteColorHex,
    );
    this.finishPass.uniforms['uDitherAmount']!.value = this.finishConfig.ditherAmount;
  }

  private renderHalfResDepthAndAo(
    scene: THREE.Scene,
    camera: THREE.PerspectiveCamera | THREE.OrthographicCamera,
  ): void {
    const prevOverride = scene.overrideMaterial;
    const prevBackground = scene.background;
    const prevAutoUpdateShadow = this.renderer.shadowMap.autoUpdate;
    const prevClearColor = new THREE.Color();
    this.renderer.getClearColor(prevClearColor);
    const prevClearAlpha = this.renderer.getClearAlpha();
    const prevTarget = this.renderer.getRenderTarget();

    const hiddenObjects: THREE.Object3D[] = [];
    scene.traverse((obj) => {
      if (obj.visible && shouldSkipForAO(obj)) {
        obj.visible = false;
        hiddenObjects.push(obj);
      }
    });

    try {
      this.renderer.shadowMap.autoUpdate = false;
      scene.overrideMaterial = this.normalOverrideMat;
      scene.background = null;
      this.renderer.setClearColor(0x8080ff, 1);
      this.renderer.setRenderTarget(this.gBufferTarget);
      this.renderer.clear(true, true, false);
      this.renderer.render(scene, camera);
    } finally {
      for (const obj of hiddenObjects) {
        obj.visible = true;
      }
      scene.overrideMaterial = prevOverride;
      scene.background = prevBackground;
      this.renderer.shadowMap.autoUpdate = prevAutoUpdateShadow;
      this.renderer.setClearColor(prevClearColor, prevClearAlpha);
    }

    if (this.aoConfig.enabled) {
      const uniforms = this.aoQuadMaterial.uniforms;
      (uniforms['uProjMatrix']!.value as THREE.Matrix4).copy(camera.projectionMatrix);
      (uniforms['uInvProjMatrix']!.value as THREE.Matrix4).copy(camera.projectionMatrixInverse);
      uniforms['uCameraNear']!.value = camera.near;
      uniforms['uCameraFar']!.value = camera.far;
      uniforms['uRadius']!.value = this.aoConfig.radius;
      uniforms['uIntensity']!.value = this.aoConfig.intensity;
      uniforms['uBias']!.value = this.aoConfig.bias;
      uniforms['uEdgeAccent']!.value = this.aoConfig.edgeAccent;
      uniforms['uMaxDistance']!.value = this.aoConfig.maxDistance;

      this.renderer.setRenderTarget(this.aoTarget);
      this.renderer.clear(true, false, false);
      this.renderer.render(this.aoQuadScene, this.aoQuadCamera);
    }

    this.renderer.setRenderTarget(prevTarget);
  }

  public setBloomConfig(partial: Partial<BloomConfig>): void {
    Object.assign(this.bloomConfig, partial);
    this.bloomPass.enabled = this.bloomConfig.enabled;
    this.bloomPass.threshold = this.bloomConfig.threshold;
    this.bloomPass.strength = this.bloomConfig.strength;
    this.bloomPass.radius = this.bloomConfig.radius;
  }

  public setAoConfig(partial: Partial<AoConfig>): void {
    Object.assign(this.aoConfig, partial);
    this.aoCompositePass.enabled = this.aoConfig.enabled;
  }

  public setDofConfig(partial: Partial<DofConfig>): void {
    Object.assign(this.dofConfig, partial);
    this.syncDofUniforms();
  }

  public setFinishConfig(partial: Partial<FinishConfig>): void {
    Object.assign(this.finishConfig, partial);
    this.syncFinishUniforms();
  }

  public setDirectRenderOnly(enabled: boolean): void {
    this.directRenderOnly = enabled;
  }

  /** Applies live QualityGovernor settings cleanly without recreating composer passes. */
  public applyQualityProfile(profile: QualityProfile): void {
    this.directRenderOnly = profile.directRenderOnly;
    this.bloomConfig.enabled = profile.bloomEnabled;
    this.bloomPass.enabled = profile.bloomEnabled;
    this.aoConfig.enabled = profile.aoEnabled;
    this.aoCompositePass.enabled = profile.aoEnabled;
    this.resize(this.width, this.height, profile.dpr);
  }

  public resize(width: number, height: number, dpr?: number): void {
    if (this.disposed) {
      return;
    }
    const nextW = Math.max(1, Math.floor(width));
    const nextH = Math.max(1, Math.floor(height));
    const nextDpr = dpr !== undefined ? Math.max(0.5, dpr) : this.dpr;
    if (nextW === this.width && nextH === this.height && Math.abs(nextDpr - this.dpr) < 1e-4) {
      return;
    }

    this.width = nextW;
    this.height = nextH;
    this.dpr = nextDpr;

    const bufferW = Math.max(1, Math.floor(nextW * nextDpr));
    const bufferH = Math.max(1, Math.floor(nextH * nextDpr));
    const halfW = Math.max(1, Math.floor(bufferW * 0.5));
    const halfH = Math.max(1, Math.floor(bufferH * 0.5));

    this.composer.setPixelRatio(nextDpr);
    this.composer.setSize(nextW, nextH);
    this.bloomPass.resolution.set(bufferW, bufferH);

    disposeRenderTarget(this.gBufferTarget);
    disposeRenderTarget(this.aoTarget);
    this.gBufferTarget = this.createGBufferTarget(halfW, halfH);
    this.aoTarget = this.createAoTarget(halfW, halfH);

    this.aoQuadMaterial.uniforms['tNormal']!.value = this.gBufferTarget.texture;
    this.aoQuadMaterial.uniforms['tDepth']!.value = this.gBufferTarget.depthTexture;
    (this.aoQuadMaterial.uniforms['uResolution']!.value as THREE.Vector2).set(halfW, halfH);

    this.aoCompositePass.uniforms['tAo']!.value = this.aoTarget.texture;
    (this.aoCompositePass.uniforms['uAoTexelSize']!.value as THREE.Vector2).set(1 / halfW, 1 / halfH);

    this.dofPass.uniforms['tDepth']!.value = this.gBufferTarget.depthTexture;
    (this.dofPass.uniforms['uResolution']!.value as THREE.Vector2).set(bufferW, bufferH);
  }

  public render(
    scene: THREE.Scene,
    camera: THREE.PerspectiveCamera | THREE.OrthographicCamera,
    contextLost = false,
  ): void {
    if (this.disposed || contextLost) {
      return;
    }

    if (this.directRenderOnly) {
      this.renderer.setRenderTarget(null);
      this.renderer.render(scene, camera);
      return;
    }

    this.renderPass.scene = scene;
    this.renderPass.camera = camera;

    if (this.aoConfig.enabled || this.dofConfig.enabled) {
      this.renderHalfResDepthAndAo(scene, camera);
      this.dofPass.uniforms['uCameraNear']!.value = camera.near;
      this.dofPass.uniforms['uCameraFar']!.value = camera.far;
    }

    this.composer.render();
  }

  public dispose(): void {
    if (this.disposed) {
      return;
    }
    this.disposed = true;

    disposeRenderTarget(this.gBufferTarget);
    disposeRenderTarget(this.aoTarget);
    disposeRenderTarget(this.composerTarget);

    this.aoQuadMesh.geometry.dispose();
    this.aoQuadMaterial.dispose();
    this.normalOverrideMat.dispose();

    this.bloomPass.dispose();
    this.aoCompositePass.dispose();
    this.dofPass.dispose();
    this.finishPass.dispose();
    this.outputPass.dispose();
    this.composer.dispose();
  }
}
