import { compileBlobCrystal } from '@lofi-citadel/walrus-sdk';
import type { CrystalGeometry } from '@lofi-citadel/shared-types';

/**
 * Zero-dependency embeddable SVG/Canvas Crystal widget mounting utility
 * (`@lofi-citadel/embed-walrus-3d`). Works in React, Vue, Svelte, or plain HTML.
 */

export interface MountCrystalOptions {
  blobId: string;
  size?: number;
  explode?: number;
  autoRotate?: boolean;
  theme?: 'arctic' | 'minimal';
}

export interface CrystalWidgetHandle {
  readonly blueprint: CrystalGeometry;
  setExplode(factor: number): void;
  setBlobId(blobId: string): void;
  dispose(): void;
}

function safeHex6(raw: string, fallback: string): string {
  return /^#[0-9a-fA-F]{6}$/.test(raw) ? raw : fallback;
}

export function mountWalrusCrystal(
  container: HTMLElement,
  options: MountCrystalOptions,
): CrystalWidgetHandle {
  const size = options.size ?? 240;
  let explode = Math.max(0, Math.min(1, options.explode ?? 0));
  let angle = 0;
  let disposed = false;
  let blueprint = compileBlobCrystal(options.blobId);

  const canvas = document.createElement('canvas');
  canvas.width = size * 2;
  canvas.height = size * 2;
  canvas.style.width = `${size}px`;
  canvas.style.height = `${size}px`;
  canvas.style.borderRadius = '16px';
  canvas.style.background = options.theme === 'minimal' ? 'transparent' : '#05090F';
  container.replaceChildren(canvas);

  const ctx = canvas.getContext('2d');
  let rafId = 0;

  const draw = (): void => {
    if (disposed || !ctx) return;
    const w = canvas.width;
    const h = canvas.height;
    const cx = w * 0.5;
    const cy = h * 0.5;
    ctx.clearRect(0, 0, w, h);

    const emissive = safeHex6(blueprint.emissiveColorHex, '#7CC4DF');
    const primary = safeHex6(blueprint.primaryColorHex, '#0F4C75');
    const secondary = safeHex6(blueprint.secondaryColorHex, '#38BDF8');
    const grad = ctx.createRadialGradient(cx, cy, w * 0.04, cx, cy, w * 0.45);
    grad.addColorStop(0, `${emissive}55`);
    grad.addColorStop(0.55, `${primary}22`);
    grad.addColorStop(1, 'transparent');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);

    const r = w * 0.25 * blueprint.radiusScale;
    const offset = explode * w * 0.14;

    blueprint.sliverVectors.slice(0, 12).forEach((vec, idx) => {
      const a = angle + (idx / 12) * Math.PI * 2;
      const sx = cx + Math.cos(a) * (r * 0.2 + offset) + vec[0] * offset * 0.4;
      const sy = cy + Math.sin(a) * (r * 0.22 + offset) * 0.72 + vec[1] * offset * 0.3;
      const len = r * (0.45 + (idx % 3) * 0.18);

      ctx.save();
      ctx.translate(sx, sy);
      ctx.rotate(a + Math.PI * 0.5);
      ctx.beginPath();
      ctx.moveTo(0, -len);
      ctx.lineTo(len * 0.32, 0);
      ctx.lineTo(0, len * 0.48);
      ctx.lineTo(-len * 0.32, 0);
      ctx.closePath();
      ctx.fillStyle = idx % 2 === 0 ? `${primary}aa` : `${secondary}88`;
      ctx.strokeStyle = '#EDF4FC88';
      ctx.lineWidth = 2;
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    });

    if (options.autoRotate !== false) {
      angle += 0.012;
      rafId = requestAnimationFrame(draw);
    }
  };

  draw();

  return {
    get blueprint() {
      return blueprint;
    },
    setExplode(factor: number) {
      explode = Math.max(0, Math.min(1, factor));
      if (options.autoRotate === false) draw();
    },
    setBlobId(blobId: string) {
      blueprint = compileBlobCrystal(blobId);
      if (options.autoRotate === false) draw();
    },
    dispose() {
      disposed = true;
      cancelAnimationFrame(rafId);
      canvas.remove();
    },
  };
}
