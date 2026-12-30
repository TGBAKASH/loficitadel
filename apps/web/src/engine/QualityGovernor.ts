/**
 * Adaptive GPU Quality Governor (`QualityGovernor.ts`)
 * Samples rolling p95 frame times every 120 frames and automatically tunes
 * DPR, shadow resolution, bloom, AO, refraction, particle budget, and LOD.
 */

export type QualityPreset = 'auto' | 'ultra' | 'balanced' | 'smooth' | '2d';
export type ResolvedQualityTier = 'ultra' | 'balanced' | 'smooth' | '2d';
export type QualityProfile = QualityConfig;

export interface QualityConfig {
  readonly preset: QualityPreset;
  readonly resolvedTier: ResolvedQualityTier;
  readonly dpr: number;
  readonly shadowMapSize: number;
  readonly bloomEnabled: boolean;
  readonly aoEnabled: boolean;
  readonly refractionEnabled: boolean;
  readonly directRenderOnly: boolean;
  readonly particleCount: number;
  readonly maxLod: 0 | 1 | 2;
  readonly fpsEstimate: number;
  readonly p95FrameMs: number;
}

type QualityListener = (config: QualityConfig) => void;

const TIER_PROFILES: Record<ResolvedQualityTier, Omit<QualityConfig, 'preset' | 'resolvedTier' | 'fpsEstimate' | 'p95FrameMs' | 'directRenderOnly'>> = {
  ultra: {
    dpr: 2,
    shadowMapSize: 2048,
    bloomEnabled: true,
    aoEnabled: true,
    refractionEnabled: true,
    particleCount: 16000,
    maxLod: 0,
  },
  balanced: {
    dpr: 1.5,
    shadowMapSize: 1024,
    bloomEnabled: true,
    aoEnabled: false,
    refractionEnabled: true,
    particleCount: 8000,
    maxLod: 1,
  },
  smooth: {
    dpr: 1.0,
    shadowMapSize: 0,
    bloomEnabled: false,
    aoEnabled: false,
    refractionEnabled: false,
    particleCount: 600,
    maxLod: 2,
  },
  '2d': {
    dpr: 1.0,
    shadowMapSize: 0,
    bloomEnabled: false,
    aoEnabled: false,
    refractionEnabled: false,
    particleCount: 0,
    maxLod: 2,
  },
};

export function detectInitialQualityTier(prefersReducedMotion = false): ResolvedQualityTier {
  if (prefersReducedMotion) return '2d';
  if (typeof navigator === 'undefined') return 'balanced';
  const cores = navigator.hardwareConcurrency ?? 8;
  const memGb = (navigator as unknown as { deviceMemory?: number }).deviceMemory ?? 8;
  if (cores <= 4 || memGb <= 4) return 'smooth';
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2') || canvas.getContext('webgl');
    if (gl) {
      const dbg = gl.getExtension('WEBGL_debug_renderer_info');
      const rendererName = dbg ? String(gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) ?? '') : '';
      gl.getExtension('WEBGL_lose_context')?.loseContext();
      if (/intel.*(uhd|hd\s|iris)|vega\s?[3-8]|swiftshader|llvmpipe|mesa|mali-/i.test(rendererName)) {
        return 'smooth';
      }
      if (/rtx\s?(30|40|50)|radeon\s?rx\s?(6|7|8)|apple\s?m[2-4]/i.test(rendererName)) {
        return 'ultra';
      }
    }
  } catch {
    // ignore WebGL probe errors
  }
  return 'balanced';
}

export class QualityGovernor {
  private preset: QualityPreset;
  private resolvedTier: ResolvedQualityTier;
  private readonly samples = new Float32Array(120);
  private sampleIndex = 0;
  private sampleCount = 0;
  private framesSinceEval = 0;
  private p95FrameMs = 0;
  private fpsEstimate = 0;
  private readonly listeners = new Set<QualityListener>();

  constructor(initialPreset: QualityPreset = 'auto', prefersReducedMotion = false) {
    this.preset = prefersReducedMotion ? '2d' : initialPreset;
    this.resolvedTier =
      this.preset === 'auto' ? detectInitialQualityTier(prefersReducedMotion) : this.preset;
  }

  setPreset(preset: QualityPreset): void {
    this.preset = preset;
    if (preset !== 'auto') {
      this.resolvedTier = preset;
    } else if (this.resolvedTier === '2d') {
      this.resolvedTier = 'balanced';
    }
    this.emit();
  }

  recordFrame(deltaMs: number): void {
    if (deltaMs <= 0 || deltaMs > 250) return;
    this.samples[this.sampleIndex] = deltaMs;
    this.sampleIndex = (this.sampleIndex + 1) % this.samples.length;
    if (this.sampleCount < this.samples.length) this.sampleCount += 1;
    this.framesSinceEval += 1;

    if (this.framesSinceEval < 120 || this.sampleCount < 30) return;
    this.framesSinceEval = 0;

    const sorted = Array.from(this.samples.subarray(0, this.sampleCount)).sort((a, b) => a - b);
    const p95Idx = Math.min(sorted.length - 1, Math.floor(sorted.length * 0.95));
    this.p95FrameMs = sorted[p95Idx] ?? 16.6;
    const avg = sorted.reduce((acc, v) => acc + v, 0) / sorted.length;
    this.fpsEstimate = Math.min(120, Math.round(1000 / Math.max(avg, 1)));

    if (this.preset === 'auto') {
      let nextTier: ResolvedQualityTier = this.resolvedTier;
      if (this.p95FrameMs > 38) {
        nextTier = 'smooth';
      } else if (this.p95FrameMs > 24 && this.resolvedTier === 'ultra') {
        nextTier = 'balanced';
      } else if (this.p95FrameMs < 13.5 && this.resolvedTier === 'balanced') {
        nextTier = 'ultra';
      } else if (this.p95FrameMs < 18 && this.resolvedTier === 'smooth') {
        nextTier = 'balanced';
      }
      if (nextTier !== this.resolvedTier) {
        this.resolvedTier = nextTier;
      }
    }
    this.emit();
  }

  getConfig(): QualityConfig {
    const profile = TIER_PROFILES[this.resolvedTier];
    const nativeDpr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1;
    return {
      preset: this.preset,
      resolvedTier: this.resolvedTier,
      dpr: Math.min(profile.dpr, nativeDpr),
      shadowMapSize: profile.shadowMapSize,
      bloomEnabled: profile.bloomEnabled,
      aoEnabled: profile.aoEnabled,
      refractionEnabled: profile.refractionEnabled,
      directRenderOnly: this.resolvedTier === 'smooth' || this.resolvedTier === '2d',
      particleCount: profile.particleCount,
      maxLod: profile.maxLod,
      fpsEstimate: this.fpsEstimate,
      p95FrameMs: Number(this.p95FrameMs.toFixed(1)),
    };
  }

  subscribe(listener: QualityListener): () => void {
    this.listeners.add(listener);
    listener(this.getConfig());
    return () => {
      this.listeners.delete(listener);
    };
  }

  private emit(): void {
    const cfg = this.getConfig();
    for (const listener of this.listeners) {
      listener(cfg);
    }
  }
}

export const sharedQualityGovernor = new QualityGovernor('auto');
