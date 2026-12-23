import * as THREE from 'three';
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { disposeObject3D } from './WebGLBootstrap';

export type LodLevel = 0 | 1 | 2;

export interface AssetLodSet {
  readonly id: string;
  readonly lod0: string;
  readonly lod1?: string;
  readonly lod2?: string;
}

export interface LoadModelOptions {
  readonly lod?: LodLevel;
  readonly signal?: AbortSignal;
  readonly timeoutMs?: number;
  readonly centerXZ?: boolean;
  readonly groundY?: boolean;
  readonly castShadow?: boolean;
  readonly receiveShadow?: boolean;
  readonly maxAnisotropy?: number;
  readonly pin?: boolean;
}

export interface StreamedAsset {
  readonly cacheKey: string;
  readonly url: string;
  readonly lod: LodLevel;
  readonly group: THREE.Group;
  readonly animations: readonly THREE.AnimationClip[];
  readonly boundingBox: THREE.Box3;
  readonly estimatedBytes: number;
  readonly triangleCount: number;
  release(): void;
}

export interface AssetStreamerOptions {
  readonly dracoDecoderPath?: string;
  readonly maxCacheBytes?: number;
  readonly defaultTimeoutMs?: number;
  readonly defaultAnisotropy?: number;
}

export interface AssetStreamerStats {
  readonly entryCount: number;
  readonly inFlightCount: number;
  readonly totalBytes: number;
  readonly maxCacheBytes: number;
  readonly missingUrlCount: number;
  readonly pinnedCount: number;
}

interface CacheEntry {
  readonly key: string;
  readonly url: string;
  readonly lod: LodLevel;
  readonly gltf: GLTF;
  readonly estimatedBytes: number;
  readonly triangleCount: number;
  readonly sourceBounds: THREE.Box3;
  lastAccess: number;
  refCount: number;
}

interface InFlightRecord {
  readonly promise: Promise<CacheEntry>;
  readonly controller: AbortController;
  waiters: number;
}

const ANISO_MAPS: readonly string[] = [
  'map',
  'normalMap',
  'roughnessMap',
  'metalnessMap',
  'emissiveMap',
  'aoMap',
  'bumpMap',
  'clearcoatMap',
  'clearcoatNormalMap',
  'sheenColorMap',
];

function estimateTextureBytes(tex: THREE.Texture): number {
  const img = tex.image as { width?: number; height?: number } | null | undefined;
  const w = img?.width ?? 0;
  const h = img?.height ?? 0;
  if (w <= 0 || h <= 0) {
    return 0;
  }
  const mipFactor = tex.generateMipmaps ? 1.334 : 1.0;
  return Math.round(w * h * 4 * mipFactor);
}

function measureGltfResources(scene: THREE.Object3D): {
  bytes: number;
  triangles: number;
  bounds: THREE.Box3;
} {
  const geometries = new Set<THREE.BufferGeometry>();
  const textures = new Set<THREE.Texture>();
  let bytes = 0;
  let triangles = 0;

  scene.traverse((obj) => {
    const meshLike = obj as THREE.Mesh;
    if (meshLike.geometry && !geometries.has(meshLike.geometry)) {
      const geo = meshLike.geometry;
      geometries.add(geo);
      for (const attr of Object.values(geo.attributes)) {
        bytes += attr.array.byteLength;
      }
      if (geo.index) {
        bytes += geo.index.array.byteLength;
        triangles += Math.floor(geo.index.count / 3);
      } else {
        const pos = geo.getAttribute('position');
        if (pos) {
          triangles += Math.floor(pos.count / 3);
        }
      }
      for (const morphAttrs of Object.values(geo.morphAttributes)) {
        for (const mAttr of morphAttrs) {
          bytes += mAttr.array.byteLength;
        }
      }
    }

    if (meshLike.material) {
      const mats = Array.isArray(meshLike.material) ? meshLike.material : [meshLike.material];
      for (const mat of mats) {
        const rec = mat as unknown as Record<string, unknown>;
        for (const key of ANISO_MAPS) {
          const val = rec[key];
          if (val instanceof THREE.Texture && !textures.has(val)) {
            textures.add(val);
            bytes += estimateTextureBytes(val);
          }
        }
      }
    }
  });

  const bounds = new THREE.Box3().setFromObject(scene);
  return { bytes: Math.max(bytes, 1024), triangles, bounds };
}

function upgradeAnisotropy(root: THREE.Object3D, maxAnisotropy: number): void {
  const clamped = Math.max(1, Math.min(maxAnisotropy, 16));
  const seen = new Set<THREE.Texture>();

  root.traverse((obj) => {
    const meshLike = obj as THREE.Mesh;
    if (!meshLike.material) {
      return;
    }
    const mats = Array.isArray(meshLike.material) ? meshLike.material : [meshLike.material];
    for (const mat of mats) {
      const rec = mat as unknown as Record<string, unknown>;
      for (const key of ANISO_MAPS) {
        const tex = rec[key];
        if (tex instanceof THREE.Texture && !seen.has(tex)) {
          seen.add(tex);
          tex.anisotropy = Math.max(tex.anisotropy, clamped);
          tex.needsUpdate = true;
        }
      }
    }
  });
}

function resolveLodUrl(source: string | AssetLodSet, requested: LodLevel): {
  url: string;
  lod: LodLevel;
  key: string;
} {
  if (typeof source === 'string') {
    return { url: source, lod: requested, key: `${source}::lod${requested}` };
  }
  if (requested === 2 && source.lod2) {
    return { url: source.lod2, lod: 2, key: `${source.id}::lod2` };
  }
  if (requested >= 1 && source.lod1) {
    return { url: source.lod1, lod: 1, key: `${source.id}::lod1` };
  }
  if (source.lod0) {
    return { url: source.lod0, lod: 0, key: `${source.id}::lod0` };
  }
  const fallback = source.lod1 ?? source.lod2 ?? source.id;
  return { url: fallback, lod: requested, key: `${source.id}::lod${requested}` };
}

/**
 * Selects optimal LOD tier from camera distance and QualityGovernor's `maxLod` ceiling.
 */
export function selectLodForDistance(
  distance: number,
  maxLod: LodLevel = 0,
  thresholds: readonly [number, number] = [18, 42],
): LodLevel {
  const raw: LodLevel = distance >= thresholds[1] ? 2 : distance >= thresholds[0] ? 1 : 0;
  return (raw < maxLod ? maxLod : raw) as LodLevel;
}

/**
 * Singleton-capable GLTF/DRACO asset streamer featuring LOD0–LOD2 caching,
 * AbortController cancellation, in-flight request deduplication, LRU GPU byte budgeting,
 * bounding-box auto-centering/grounding, anisotropy upgrade, and silent optional fallback loading.
 */
export class AssetStreamer {
  private readonly gltfLoader: GLTFLoader;
  private readonly dracoLoader: DRACOLoader;
  private readonly cache = new Map<string, CacheEntry>();
  private readonly inFlight = new Map<string, InFlightRecord>();
  private readonly missingUrls = new Set<string>();
  private readonly maxCacheBytes: number;
  private readonly defaultTimeoutMs: number;
  private defaultAnisotropy: number;
  private totalBytes = 0;
  private disposed = false;

  constructor(options: AssetStreamerOptions = {}) {
    this.maxCacheBytes = options.maxCacheBytes ?? 64 * 1024 * 1024;
    this.defaultTimeoutMs = options.defaultTimeoutMs ?? 15000;
    this.defaultAnisotropy = options.defaultAnisotropy ?? 8;

    this.dracoLoader = new DRACOLoader();
    this.dracoLoader.setDecoderPath(options.dracoDecoderPath ?? '/draco/');
    this.dracoLoader.preload();

    this.gltfLoader = new GLTFLoader();
    this.gltfLoader.setDRACOLoader(this.dracoLoader);
  }

  public setDefaultAnisotropy(maxAnisotropy: number): void {
    this.defaultAnisotropy = Math.max(1, Math.min(maxAnisotropy, 16));
  }

  public clearNegativeCache(): void {
    this.missingUrls.clear();
  }

  private evictIfNeeded(incomingBytes = 0): void {
    if (this.totalBytes + incomingBytes <= this.maxCacheBytes) {
      return;
    }

    const evictable = Array.from(this.cache.values())
      .filter((entry) => entry.refCount <= 0)
      .sort((a, b) => a.lastAccess - b.lastAccess);

    for (const entry of evictable) {
      if (this.totalBytes + incomingBytes <= this.maxCacheBytes) {
        break;
      }
      this.cache.delete(entry.key);
      this.totalBytes = Math.max(0, this.totalBytes - entry.estimatedBytes);
      disposeObject3D(entry.gltf.scene);
    }
  }

  private async fetchAndParse(
    key: string,
    url: string,
    lod: LodLevel,
    signal: AbortSignal,
    maxAnisotropy: number,
  ): Promise<CacheEntry> {
    const response = await fetch(url, { signal });
    if (!response.ok) {
      throw new Error(`Asset fetch failed (${response.status}): ${url}`);
    }

    // Protect against Vite/SPA dev-server returning index.html (200 OK) for missing .glb files
    const contentType = response.headers.get('content-type') ?? '';
    if (contentType.includes('text/html')) {
      throw new Error(`Asset URL returned HTML instead of GLB/GLTF: ${url}`);
    }

    const arrayBuffer = await response.arrayBuffer();
    if (signal.aborted) {
      throw new DOMException('Asset load aborted', 'AbortError');
    }

    // Basic binary GLB magic header check ("glTF" = 0x46546c67) when extension is .glb
    if (url.toLowerCase().split('?')[0]?.endsWith('.glb') && arrayBuffer.byteLength >= 4) {
      const magic = new DataView(arrayBuffer).getUint32(0, true);
      if (magic !== 0x46546c67) {
        throw new Error(`Invalid GLB magic header at ${url}`);
      }
    }

    const basePath = url.includes('/') ? url.slice(0, url.lastIndexOf('/') + 1) : '';
    const gltf = await new Promise<GLTF>((resolve, reject) => {
      const onAbort = (): void => {
        reject(new DOMException('Asset parse aborted', 'AbortError'));
      };
      signal.addEventListener('abort', onAbort, { once: true });

      this.gltfLoader.parse(
        arrayBuffer,
        basePath,
        (parsed) => {
          signal.removeEventListener('abort', onAbort);
          resolve(parsed);
        },
        (error) => {
          signal.removeEventListener('abort', onAbort);
          reject(error instanceof Error ? error : new Error(String(error)));
        },
      );
    });

    upgradeAnisotropy(gltf.scene, maxAnisotropy);
    const { bytes, triangles, bounds } = measureGltfResources(gltf.scene);

    this.evictIfNeeded(bytes);

    const entry: CacheEntry = {
      key,
      url,
      lod,
      gltf,
      estimatedBytes: bytes,
      triangleCount: triangles,
      sourceBounds: bounds,
      lastAccess: performance.now(),
      refCount: 0,
    };

    this.cache.set(key, entry);
    this.totalBytes += bytes;
    return entry;
  }

  private async acquireEntry(
    key: string,
    url: string,
    lod: LodLevel,
    options: LoadModelOptions,
  ): Promise<CacheEntry> {
    if (this.disposed) {
      throw new Error('AssetStreamer has been disposed.');
    }

    const cached = this.cache.get(key);
    if (cached) {
      cached.lastAccess = performance.now();
      return cached;
    }

    const externalSignal = options.signal;
    if (externalSignal?.aborted) {
      throw new DOMException('Asset load aborted before start', 'AbortError');
    }

    let record = this.inFlight.get(key);
    if (!record) {
      const controller = new AbortController();
      const timeoutMs = options.timeoutMs ?? this.defaultTimeoutMs;
      const timer = setTimeout(() => {
        controller.abort(new DOMException('Asset load timed out', 'TimeoutError'));
      }, timeoutMs);

      const promise = this.fetchAndParse(
        key,
        url,
        lod,
        controller.signal,
        options.maxAnisotropy ?? this.defaultAnisotropy,
      ).finally(() => {
        clearTimeout(timer);
        this.inFlight.delete(key);
      });

      record = { promise, controller, waiters: 0 };
      this.inFlight.set(key, record);
    }

    record.waiters += 1;
    const currentRecord = record;

    if (!externalSignal) {
      try {
        return await currentRecord.promise;
      } finally {
        currentRecord.waiters = Math.max(0, currentRecord.waiters - 1);
      }
    }

    return await new Promise<CacheEntry>((resolve, reject) => {
      const handleAbort = (): void => {
        currentRecord.waiters = Math.max(0, currentRecord.waiters - 1);
        if (currentRecord.waiters === 0) {
          currentRecord.controller.abort(externalSignal.reason);
        }
        reject(new DOMException('Asset load aborted by caller', 'AbortError'));
      };

      externalSignal.addEventListener('abort', handleAbort, { once: true });
      currentRecord.promise.then(
        (entry) => {
          externalSignal.removeEventListener('abort', handleAbort);
          currentRecord.waiters = Math.max(0, currentRecord.waiters - 1);
          resolve(entry);
        },
        (error: unknown) => {
          externalSignal.removeEventListener('abort', handleAbort);
          currentRecord.waiters = Math.max(0, currentRecord.waiters - 1);
          reject(error);
        },
      );
    });
  }

  private instantiateEntry(entry: CacheEntry, options: LoadModelOptions): StreamedAsset {
    entry.lastAccess = performance.now();
    entry.refCount += 1;

    const cloned = cloneSkinned(entry.gltf.scene);
    const wrapper = new THREE.Group();
    wrapper.name = `StreamedAsset:${entry.key}`;

    // Compute local bounds and apply auto-centering/grounding cleanly
    cloned.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(cloned);
    if (!box.isEmpty()) {
      const center = new THREE.Vector3();
      box.getCenter(center);
      if (options.centerXZ !== false) {
        cloned.position.x -= center.x;
        cloned.position.z -= center.z;
      }
      if (options.groundY !== false) {
        cloned.position.y -= box.min.y;
      }
    }

    cloned.traverse((obj) => {
      if (obj instanceof THREE.Mesh) {
        if (options.castShadow !== undefined) {
          obj.castShadow = options.castShadow;
        }
        if (options.receiveShadow !== undefined) {
          obj.receiveShadow = options.receiveShadow;
        }
      }
    });

    wrapper.add(cloned);
    wrapper.updateMatrixWorld(true);
    const finalBounds = new THREE.Box3().setFromObject(wrapper);
    wrapper.userData['assetKey'] = entry.key;
    wrapper.userData['triangleCount'] = entry.triangleCount;
    wrapper.userData['originalBounds'] = entry.sourceBounds.clone();

    let released = false;
    return {
      cacheKey: entry.key,
      url: entry.url,
      lod: entry.lod,
      group: wrapper,
      animations: entry.gltf.animations,
      boundingBox: finalBounds,
      estimatedBytes: entry.estimatedBytes,
      triangleCount: entry.triangleCount,
      release: (): void => {
        if (released) {
          return;
        }
        released = true;
        entry.refCount = Math.max(0, entry.refCount - 1);
        entry.lastAccess = performance.now();
        if (!options.pin) {
          this.evictIfNeeded(0);
        }
      },
    };
  }

  public async loadModel(
    source: string | AssetLodSet,
    options: LoadModelOptions = {},
  ): Promise<StreamedAsset> {
    const { url, lod, key } = resolveLodUrl(source, options.lod ?? 0);
    const entry = await this.acquireEntry(key, url, lod, options);
    return this.instantiateEntry(entry, options);
  }

  /**
   * Loads an optional `.glb`/`.gltf` model and returns `null` silently on missing files,
   * HTML SPA fallbacks, aborts, or parse errors so procedural sculpted rigs kick in cleanly.
   */
  public async loadOptionalModel(
    source: string | AssetLodSet,
    options: LoadModelOptions = {},
  ): Promise<StreamedAsset | null> {
    const { url, lod, key } = resolveLodUrl(source, options.lod ?? 0);
    if (this.disposed || this.missingUrls.has(url)) {
      return null;
    }

    try {
      const entry = await this.acquireEntry(key, url, lod, options);
      return this.instantiateEntry(entry, options);
    } catch (error) {
      if (!(error instanceof DOMException && error.name === 'AbortError')) {
        this.missingUrls.add(url);
      }
      return null;
    }
  }

  public abort(key: string): void {
    const active = this.inFlight.get(key);
    if (active) {
      active.controller.abort(new DOMException('Cancelled explicitly', 'AbortError'));
      this.inFlight.delete(key);
    }
  }

  public abortAll(): void {
    for (const active of this.inFlight.values()) {
      active.controller.abort(new DOMException('AssetStreamer abortAll', 'AbortError'));
    }
    this.inFlight.clear();
  }

  public trimCache(targetBytes = this.maxCacheBytes * 0.5): void {
    const evictable = Array.from(this.cache.values())
      .filter((entry) => entry.refCount <= 0)
      .sort((a, b) => a.lastAccess - b.lastAccess);

    for (const entry of evictable) {
      if (this.totalBytes <= targetBytes) {
        break;
      }
      this.cache.delete(entry.key);
      this.totalBytes = Math.max(0, this.totalBytes - entry.estimatedBytes);
      disposeObject3D(entry.gltf.scene);
    }
  }

  public getStats(): AssetStreamerStats {
    let pinnedCount = 0;
    for (const entry of this.cache.values()) {
      if (entry.refCount > 0) {
        pinnedCount += 1;
      }
    }
    return {
      entryCount: this.cache.size,
      inFlightCount: this.inFlight.size,
      totalBytes: this.totalBytes,
      maxCacheBytes: this.maxCacheBytes,
      missingUrlCount: this.missingUrls.size,
      pinnedCount,
    };
  }

  public dispose(): void {
    if (this.disposed) {
      return;
    }
    this.disposed = true;
    this.abortAll();
    for (const entry of this.cache.values()) {
      disposeObject3D(entry.gltf.scene);
    }
    this.cache.clear();
    this.missingUrls.clear();
    this.totalBytes = 0;
    this.dracoLoader.dispose();
  }
}

let singletonStreamer: AssetStreamer | null = null;

export function getAssetStreamer(options?: AssetStreamerOptions): AssetStreamer {
  if (!singletonStreamer) {
    singletonStreamer = new AssetStreamer(options);
  }
  return singletonStreamer;
}

export function resetAssetStreamer(): void {
  if (singletonStreamer) {
    singletonStreamer.dispose();
    singletonStreamer = null;
  }
}
