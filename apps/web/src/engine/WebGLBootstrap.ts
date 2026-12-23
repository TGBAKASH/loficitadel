import * as THREE from 'three';

/** Abyssal slate void background from the Arctic Swiss Visual Craft Bible. */
export const ARCTIC_VOID_HEX = 0x05090f;
export const ARCTIC_VOID_CSS = '#05090F';

export type GpuTier = 'ultra' | 'balanced' | 'smooth' | 'software' | 'unsupported';

export interface WebGLCapabilities {
  readonly supported: boolean;
  readonly webgl2: boolean;
  readonly softwareRenderer: boolean;
  readonly vendor: string;
  readonly rendererName: string;
  readonly maxTextureSize: number;
  readonly maxCubeMapSize: number;
  readonly maxAnisotropy: number;
  readonly maxSamples: number;
  readonly floatColorBuffer: boolean;
  readonly halfFloatColorBuffer: boolean;
  readonly depthTextureSupported: boolean;
  readonly astcSupported: boolean;
  readonly bptcSupported: boolean;
  readonly s3tcSupported: boolean;
  readonly etcSupported: boolean;
  readonly tier: GpuTier;
}

export interface ArcticRendererOptions {
  readonly canvas?: HTMLCanvasElement;
  readonly antialias?: boolean;
  readonly alpha?: boolean;
  readonly preserveDrawingBuffer?: boolean;
  readonly powerPreference?: WebGLPowerPreference;
  readonly maxDpr?: number;
  readonly exposure?: number;
  readonly shadows?: boolean;
  readonly clearColor?: number;
  readonly clearAlpha?: number;
}

export type ContextListener = () => void;

export interface ArcticRendererHandle {
  readonly renderer: THREE.WebGLRenderer;
  readonly canvas: HTMLCanvasElement;
  readonly capabilities: WebGLCapabilities;
  readonly maxAnisotropy: number;
  isContextLost(): boolean;
  resize(width: number, height: number, dpr?: number): void;
  setExposure(exposure: number): void;
  setShadowMapEnabled(enabled: boolean): void;
  onContextLost(listener: ContextListener): () => void;
  onContextRestored(listener: ContextListener): () => void;
  dispose(): void;
}

export interface DisposeOptions {
  readonly removeFromParent?: boolean;
  readonly keepTextures?: ReadonlySet<THREE.Texture>;
  readonly disposeEnvironment?: boolean;
  readonly disposeBackground?: boolean;
}

const SOFTWARE_RENDERER_PATTERN =
  /swiftshader|llvmpipe|softpipe|software rasterizer|microsoft basic render driver|mesa offscreen|subzero/i;

const TEXTURE_MATERIAL_KEYS: readonly string[] = [
  'map',
  'normalMap',
  'roughnessMap',
  'metalnessMap',
  'aoMap',
  'emissiveMap',
  'alphaMap',
  'bumpMap',
  'displacementMap',
  'envMap',
  'lightMap',
  'specularMap',
  'specularColorMap',
  'specularIntensityMap',
  'clearcoatMap',
  'clearcoatNormalMap',
  'clearcoatRoughnessMap',
  'transmissionMap',
  'thicknessMap',
  'sheenColorMap',
  'sheenRoughnessMap',
  'iridescenceMap',
  'iridescenceThicknessMap',
  'anisotropyMap',
  'gradientMap',
  'matcap',
];

function createUnsupportedCapabilities(): WebGLCapabilities {
  return {
    supported: false,
    webgl2: false,
    softwareRenderer: false,
    vendor: 'unknown',
    rendererName: 'unavailable',
    maxTextureSize: 0,
    maxCubeMapSize: 0,
    maxAnisotropy: 1,
    maxSamples: 0,
    floatColorBuffer: false,
    halfFloatColorBuffer: false,
    depthTextureSupported: false,
    astcSupported: false,
    bptcSupported: false,
    s3tcSupported: false,
    etcSupported: false,
    tier: 'unsupported',
  };
}

function classifyGpuTier(
  webgl2: boolean,
  softwareRenderer: boolean,
  maxTextureSize: number,
  floatColorBuffer: boolean,
  rendererName: string,
): GpuTier {
  if (!webgl2) {
    return 'unsupported';
  }
  if (softwareRenderer) {
    return 'software';
  }
  const lower = rendererName.toLowerCase();
  const looksIntegratedLowEnd =
    /intel.*(hd|uhd)\s*(4|5|6)\d{2}|mali-g[35]|adreno\s*[345]\d{2}|apple a[89]|apple a1[01]/i.test(
      lower,
    );
  if (maxTextureSize >= 8192 && floatColorBuffer && !looksIntegratedLowEnd) {
    return 'ultra';
  }
  if (maxTextureSize >= 4096) {
    return 'balanced';
  }
  return 'smooth';
}

function queryRendererIdentity(gl: WebGL2RenderingContext): {
  vendor: string;
  rendererName: string;
} {
  const debugExt = gl.getExtension('WEBGL_debug_renderer_info');
  if (debugExt) {
    const rawVendor: unknown = gl.getParameter(debugExt.UNMASKED_VENDOR_WEBGL);
    const rawRenderer: unknown = gl.getParameter(debugExt.UNMASKED_RENDERER_WEBGL);
    return {
      vendor: typeof rawVendor === 'string' && rawVendor.length > 0 ? rawVendor : 'unknown',
      rendererName:
        typeof rawRenderer === 'string' && rawRenderer.length > 0 ? rawRenderer : 'unknown',
    };
  }
  const fallbackVendor: unknown = gl.getParameter(gl.VENDOR);
  const fallbackRenderer: unknown = gl.getParameter(gl.RENDERER);
  return {
    vendor: typeof fallbackVendor === 'string' ? fallbackVendor : 'unknown',
    rendererName: typeof fallbackRenderer === 'string' ? fallbackRenderer : 'unknown',
  };
}

/**
 * Probes WebGL2 capabilities and detects software renderers such as SwiftShader.
 * Safely releases temporary probe contexts to preserve browser WebGL context slots.
 */
export function detectWebGLCapabilities(existingContext?: WebGL2RenderingContext): WebGLCapabilities {
  if (typeof document === 'undefined' && !existingContext) {
    return createUnsupportedCapabilities();
  }

  let gl: WebGL2RenderingContext | null = existingContext ?? null;
  let ownsContext = false;

  if (!gl) {
    try {
      const probeCanvas = document.createElement('canvas');
      probeCanvas.width = 1;
      probeCanvas.height = 1;
      const ctx = probeCanvas.getContext('webgl2', {
        powerPreference: 'high-performance',
        failIfMajorPerformanceCaveat: false,
      });
      if (ctx) {
        gl = ctx;
        ownsContext = true;
      }
    } catch {
      return createUnsupportedCapabilities();
    }
  }

  if (!gl) {
    return createUnsupportedCapabilities();
  }

  try {
    const { vendor, rendererName } = queryRendererIdentity(gl);
    const softwareRenderer = SOFTWARE_RENDERER_PATTERN.test(`${vendor} ${rendererName}`);

    const maxTextureSize = Number(gl.getParameter(gl.MAX_TEXTURE_SIZE)) || 0;
    const maxCubeMapSize = Number(gl.getParameter(gl.MAX_CUBE_MAP_TEXTURE_SIZE)) || 0;
    const maxSamples = Number(gl.getParameter(gl.MAX_SAMPLES)) || 0;

    const anisoExt =
      gl.getExtension('EXT_texture_filter_anisotropic') ??
      gl.getExtension('MOZ_EXT_texture_filter_anisotropic') ??
      gl.getExtension('WEBKIT_EXT_texture_filter_anisotropic');
    const maxAnisotropy = anisoExt
      ? Math.max(1, Number(gl.getParameter(anisoExt.MAX_TEXTURE_MAX_ANISOTROPY_EXT)) || 1)
      : 1;

    const floatColorBuffer = Boolean(gl.getExtension('EXT_color_buffer_float'));
    const halfFloatColorBuffer =
      floatColorBuffer || Boolean(gl.getExtension('EXT_color_buffer_half_float'));

    const astcSupported = Boolean(gl.getExtension('WEBGL_compressed_texture_astc'));
    const bptcSupported = Boolean(gl.getExtension('EXT_texture_compression_bptc'));
    const s3tcSupported = Boolean(gl.getExtension('WEBGL_compressed_texture_s3tc'));
    const etcSupported = Boolean(gl.getExtension('WEBGL_compressed_texture_etc'));

    const tier = classifyGpuTier(true, softwareRenderer, maxTextureSize, floatColorBuffer, rendererName);

    return {
      supported: true,
      webgl2: true,
      softwareRenderer,
      vendor,
      rendererName,
      maxTextureSize,
      maxCubeMapSize,
      maxAnisotropy,
      maxSamples,
      floatColorBuffer,
      halfFloatColorBuffer,
      depthTextureSupported: true,
      astcSupported,
      bptcSupported,
      s3tcSupported,
      etcSupported,
      tier,
    };
  } catch {
    return createUnsupportedCapabilities();
  } finally {
    if (ownsContext) {
      const loseExt = gl.getExtension('WEBGL_lose_context');
      if (loseExt) {
        loseExt.loseContext();
      }
    }
  }
}

/**
 * Configures a Three.js WebGLRenderer with Arctic Swiss color management,
 * AgX tone mapping, SRGB output, PCF soft shadows, and context-recovery hooks.
 */
export function createArcticRenderer(options: ArcticRendererOptions = {}): ArcticRendererHandle {
  THREE.ColorManagement.enabled = true;

  const canvas = options.canvas ?? document.createElement('canvas');
  const gl = canvas.getContext('webgl2', {
    antialias: options.antialias ?? true,
    alpha: options.alpha ?? false,
    depth: true,
    stencil: false,
    premultipliedAlpha: true,
    preserveDrawingBuffer: options.preserveDrawingBuffer ?? false,
    powerPreference: options.powerPreference ?? 'high-performance',
    failIfMajorPerformanceCaveat: false,
  });

  if (!gl) {
    throw new Error('WebGL2 context could not be initialized for Lofi Citadel rendering engine.');
  }

  const capabilities = detectWebGLCapabilities(gl);
  const exposure = options.exposure ?? 1.0;
  const clearColor = options.clearColor ?? ARCTIC_VOID_HEX;
  const clearAlpha = options.clearAlpha ?? (options.alpha ? 0 : 1);
  const shadowsEnabled = options.shadows ?? !capabilities.softwareRenderer;
  const maxDpr = options.maxDpr ?? (capabilities.softwareRenderer ? 1.0 : 2.0);

  const renderer = new THREE.WebGLRenderer({
    canvas,
    context: gl,
    antialias: options.antialias ?? true,
    alpha: options.alpha ?? false,
    preserveDrawingBuffer: options.preserveDrawingBuffer ?? false,
    powerPreference: options.powerPreference ?? 'high-performance',
  });

  const applyRendererState = (): void => {
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.AgXToneMapping;
    renderer.toneMappingExposure = exposure;
    renderer.shadowMap.enabled = shadowsEnabled;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.setClearColor(clearColor, clearAlpha);
  };

  applyRendererState();

  const nativeDpr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1;
  renderer.setPixelRatio(Math.min(nativeDpr, maxDpr));

  const maxAnisotropy = Math.min(capabilities.maxAnisotropy, renderer.capabilities.getMaxAnisotropy());
  let currentExposure = exposure;
  let currentShadows = shadowsEnabled;
  let contextLost = false;
  let disposed = false;

  const lostListeners = new Set<ContextListener>();
  const restoredListeners = new Set<ContextListener>();

  const handleContextLost = (event: Event): void => {
    event.preventDefault();
    contextLost = true;
    console.warn('[WebGLBootstrap] WebGL2 context lost — suspending frame submissions.');
    for (const listener of lostListeners) {
      listener();
    }
  };

  const handleContextRestored = (): void => {
    if (disposed) {
      return;
    }
    contextLost = false;
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.AgXToneMapping;
    renderer.toneMappingExposure = currentExposure;
    renderer.shadowMap.enabled = currentShadows;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.shadowMap.needsUpdate = true;
    renderer.setClearColor(clearColor, clearAlpha);
    console.info('[WebGLBootstrap] WebGL2 context restored — GPU state reapplied.');
    for (const listener of restoredListeners) {
      listener();
    }
  };

  canvas.addEventListener('webglcontextlost', handleContextLost, false);
  canvas.addEventListener('webglcontextrestored', handleContextRestored, false);

  return {
    renderer,
    canvas,
    capabilities,
    maxAnisotropy,
    isContextLost(): boolean {
      return contextLost;
    },
    resize(width: number, height: number, dpr?: number): void {
      if (disposed) {
        return;
      }
      const safeWidth = Math.max(1, Math.floor(width));
      const safeHeight = Math.max(1, Math.floor(height));
      if (dpr !== undefined) {
        renderer.setPixelRatio(Math.max(0.5, Math.min(dpr, maxDpr)));
      }
      renderer.setSize(safeWidth, safeHeight, false);
    },
    setExposure(nextExposure: number): void {
      currentExposure = Math.max(0.1, Math.min(nextExposure, 4.0));
      renderer.toneMappingExposure = currentExposure;
    },
    setShadowMapEnabled(enabled: boolean): void {
      currentShadows = enabled;
      renderer.shadowMap.enabled = enabled;
      renderer.shadowMap.needsUpdate = enabled;
    },
    onContextLost(listener: ContextListener): () => void {
      lostListeners.add(listener);
      return () => {
        lostListeners.delete(listener);
      };
    },
    onContextRestored(listener: ContextListener): () => void {
      restoredListeners.add(listener);
      return () => {
        restoredListeners.delete(listener);
      };
    },
    dispose(): void {
      if (disposed) {
        return;
      }
      disposed = true;
      canvas.removeEventListener('webglcontextlost', handleContextLost, false);
      canvas.removeEventListener('webglcontextrestored', handleContextRestored, false);
      lostListeners.clear();
      restoredListeners.clear();
      renderer.dispose();
    },
  };
}

function isTexture(value: unknown): value is THREE.Texture {
  return value instanceof THREE.Texture;
}

/**
 * Safely disposes a WebGLRenderTarget along with any attached DepthTexture.
 */
export function disposeRenderTarget(target: THREE.WebGLRenderTarget | null | undefined): void {
  if (!target) {
    return;
  }
  if (target.depthTexture) {
    target.depthTexture.dispose();
  }
  target.texture.dispose();
  target.dispose();
}

/**
 * Disposes a Three.js material and all referenced texture maps / ShaderMaterial texture uniforms.
 */
export function disposeMaterial(
  material: THREE.Material,
  disposedTextures: Set<THREE.Texture> = new Set(),
  keepTextures?: ReadonlySet<THREE.Texture>,
): void {
  const record = material as unknown as Record<string, unknown>;
  for (const key of TEXTURE_MATERIAL_KEYS) {
    const candidate = record[key];
    if (isTexture(candidate) && !disposedTextures.has(candidate) && !keepTextures?.has(candidate)) {
      disposedTextures.add(candidate);
      candidate.dispose();
    }
  }

  if (material instanceof THREE.ShaderMaterial) {
    for (const uniform of Object.values(material.uniforms)) {
      const value: unknown = uniform.value;
      if (isTexture(value) && !disposedTextures.has(value) && !keepTextures?.has(value)) {
        disposedTextures.add(value);
        value.dispose();
      } else if (Array.isArray(value)) {
        for (const item of value) {
          if (isTexture(item) && !disposedTextures.has(item) && !keepTextures?.has(item)) {
            disposedTextures.add(item);
            item.dispose();
          }
        }
      }
    }
  }

  material.dispose();
}

/**
 * Recursively disposes all geometries, materials, textures, skeletons, and instanced buffers
 * beneath an Object3D subtree with full deduplication so shared assets are disposed once.
 */
export function disposeObject3D(root: THREE.Object3D, options: DisposeOptions = {}): void {
  const disposedGeometries = new Set<THREE.BufferGeometry>();
  const disposedMaterials = new Set<THREE.Material>();
  const disposedTextures = new Set<THREE.Texture>();
  const disposedSkeletons = new Set<THREE.Skeleton>();

  root.traverse((obj) => {
    const meshLike = obj as THREE.Object3D & {
      geometry?: THREE.BufferGeometry;
      material?: THREE.Material | THREE.Material[];
      skeleton?: THREE.Skeleton;
    };

    if (meshLike.geometry && !disposedGeometries.has(meshLike.geometry)) {
      disposedGeometries.add(meshLike.geometry);
      meshLike.geometry.dispose();
    }

    if (meshLike.material) {
      if (Array.isArray(meshLike.material)) {
        for (const mat of meshLike.material) {
          if (!disposedMaterials.has(mat)) {
            disposedMaterials.add(mat);
            disposeMaterial(mat, disposedTextures, options.keepTextures);
          }
        }
      } else if (!disposedMaterials.has(meshLike.material)) {
        disposedMaterials.add(meshLike.material);
        disposeMaterial(meshLike.material, disposedTextures, options.keepTextures);
      }
    }

    if (meshLike.skeleton && !disposedSkeletons.has(meshLike.skeleton)) {
      disposedSkeletons.add(meshLike.skeleton);
      meshLike.skeleton.dispose();
    }

    if (obj instanceof THREE.InstancedMesh) {
      obj.dispose();
    }
  });

  if (options.removeFromParent && root.parent) {
    root.parent.remove(root);
  }
}

/**
 * Recursively disposes an entire Scene including optional environment and background textures.
 */
export function disposeScene(scene: THREE.Scene, options: DisposeOptions = {}): void {
  disposeObject3D(scene, {
    ...options,
    removeFromParent: false,
  });

  if (options.disposeEnvironment !== false && scene.environment instanceof THREE.Texture) {
    if (!options.keepTextures?.has(scene.environment)) {
      scene.environment.dispose();
    }
    scene.environment = null;
  }

  if (options.disposeBackground !== false && scene.background instanceof THREE.Texture) {
    if (!options.keepTextures?.has(scene.background)) {
      scene.background.dispose();
    }
    scene.background = null;
  }
}
