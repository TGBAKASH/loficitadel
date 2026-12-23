/**
 * Pure HTML5 Canvas Shareable Card Exporter (`shareCardPng.ts`).
 * Renders a crisp 1200x630 Deep Midnight Teal · Soft Pearl · Neon Lime PNG card
 * for X, Telegram, or Discord — zero third-party deps, zero server uploads!
 */

export interface ShareCardSpec {
  readonly eyebrow: string;
  readonly headline: string;
  readonly gradeOrBadge: string;
  readonly accentTone: 'lime' | 'teal' | 'amber' | 'rose';
  readonly targetSnippet: string;
  readonly provenanceLabel: string;
  readonly metrics: ReadonlyArray<{ label: string; value: string }>;
  readonly bullets: readonly string[];
  readonly footerNote: string;
}

const ACCENT_HEX: Record<ShareCardSpec['accentTone'], string> = {
  lime: '#B6F92B',
  teal: '#2DD4BF',
  amber: '#FBBF24',
  rose: '#FB7185',
};

function drawRoundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

export function renderShareCardBlob(spec: ShareCardSpec): Promise<Blob | null> {
  const width = 1200;
  const height = 630;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return Promise.resolve(null);

  const accent = ACCENT_HEX[spec.accentTone];

  // Background Deep Midnight Teal gradient
  const bg = ctx.createLinearGradient(0, 0, width, height);
  bg.addColorStop(0, '#072228');
  bg.addColorStop(0.55, '#041418');
  bg.addColorStop(1, '#020B0E');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, width, height);

  // Subtle corner glow
  const glow = ctx.createRadialGradient(width - 140, 80, 10, width - 140, 80, 420);
  glow.addColorStop(0, `${accent}30`);
  glow.addColorStop(1, 'rgba(4,20,24,0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, width, height);

  // Outer card frame
  drawRoundRect(ctx, 42, 42, width - 84, height - 84, 28);
  ctx.fillStyle = 'rgba(11, 39, 46, 0.92)';
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = '#16424B';
  ctx.stroke();

  // Top Eyebrow & Brand
  ctx.fillStyle = accent;
  ctx.font = '700 18px Inter, Helvetica, Arial, sans-serif';
  ctx.fillText(spec.eyebrow.toUpperCase(), 84, 108);

  ctx.fillStyle = '#8FB2B4';
  ctx.font = '600 16px "JetBrains Mono", monospace';
  ctx.textAlign = 'right';
  ctx.fillText(`LOFI CITADEL · ${spec.provenanceLabel}`, width - 84, 108);
  ctx.textAlign = 'left';

  // Grade / Verdict Badge Box
  drawRoundRect(ctx, width - 294, 146, 210, 128, 22);
  ctx.fillStyle = '#06191F';
  ctx.fill();
  ctx.lineWidth = 2.5;
  ctx.strokeStyle = accent;
  ctx.stroke();

  ctx.fillStyle = accent;
  ctx.textAlign = 'center';
  ctx.font = '700 50px "JetBrains Mono", monospace';
  ctx.fillText(spec.gradeOrBadge, width - 189, 228);
  ctx.textAlign = 'left';

  // Headline & Target
  ctx.fillStyle = '#EEF5F2';
  ctx.font = '700 42px Inter, Helvetica, Arial, sans-serif';
  ctx.fillText(spec.headline.slice(0, 34), 84, 200);

  ctx.fillStyle = '#8FB2B4';
  ctx.font = '500 20px "JetBrains Mono", monospace';
  ctx.fillText(spec.targetSnippet.slice(0, 56), 84, 246);

  // Metrics row
  const metricCount = Math.min(4, spec.metrics.length);
  if (metricCount > 0) {
    const gap = 18;
    const totalW = width - 168;
    const cardW = (totalW - gap * (metricCount - 1)) / metricCount;
    spec.metrics.slice(0, metricCount).forEach((m, i) => {
      const mx = 84 + i * (cardW + gap);
      drawRoundRect(ctx, mx, 304, cardW, 96, 16);
      ctx.fillStyle = '#06191F';
      ctx.fill();
      ctx.lineWidth = 1;
      ctx.strokeStyle = '#16424B';
      ctx.stroke();

      ctx.fillStyle = '#8FB2B4';
      ctx.font = '600 14px Inter, Helvetica, Arial, sans-serif';
      ctx.fillText(m.label.toUpperCase().slice(0, 20), mx + 20, 336);

      ctx.fillStyle = '#EEF5F2';
      ctx.font = '700 26px "JetBrains Mono", monospace';
      ctx.fillText(m.value.slice(0, 16), mx + 20, 376);
    });
  }

  // Bullets
  let by = 446;
  ctx.font = '500 19px Inter, Helvetica, Arial, sans-serif';
  for (const b of spec.bullets.slice(0, 3)) {
    ctx.fillStyle = accent;
    ctx.beginPath();
    ctx.arc(92, by - 6, 4.5, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#EEF5F2';
    ctx.fillText(b.slice(0, 88), 110, by);
    by += 34;
  }

  // Footer
  ctx.fillStyle = '#5E868A';
  ctx.font = '500 15px "JetBrains Mono", monospace';
  ctx.fillText(spec.footerNote.slice(0, 96), 84, height - 66);

  return new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
}

export async function downloadShareCardPng(spec: ShareCardSpec, filename: string): Promise<boolean> {
  const blob = await renderShareCardBlob(spec);
  if (!blob) return false;
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename.endsWith('.png') ? filename : `${filename}.png`;
  a.click();
  URL.revokeObjectURL(url);
  return true;
}
