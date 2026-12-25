import React from 'react';
import type { RedTeamResult } from '@lofi-citadel/sui-engine';

/**
 * Ice-Vein Firewall Visualizer (`IceVeinFirewallCanvas.tsx`).
 *
 * Signature GLACIER visualization for `/tribunal`:
 *   An untrusted transaction pulse travels left-to-right along a crystalline ice
 *   vein toward the warm amber signing hearth. When the deterministic firewall
 *   blocks an attack, the vein freezes solid and shatters the pulse into blue
 *   frost shards at the exact policy gate!
 */
export const IceVeinFirewallCanvas: React.FC<{
  activeAttack?: RedTeamResult | null;
  blockedCount?: number;
  totalCount?: number;
}> = ({ activeAttack, blockedCount = 0, totalCount = 15 }) => {
  const canvasRef = React.useRef<HTMLCanvasElement>(null);

  React.useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const resize = () => {
      const r = canvas.getBoundingClientRect();
      canvas.width = Math.max(320, Math.round(r.width * dpr));
      canvas.height = Math.max(150, Math.round(r.height * dpr));
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();

    const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
    let raf = 0;
    const startedAt = performance.now();

    const shards = Array.from({ length: 18 }, (_, i) => ({
      ang: (i / 18) * Math.PI * 2 + (i % 3) * 0.21,
      spd: 0.45 + (i % 5) * 0.24,
      len: 4 + (i % 4) * 3,
    }));

    const draw = (now: number) => {
      const w = canvas.width / dpr;
      const h = canvas.height / dpr;
      const cy = h * 0.52;
      const startX = 48;
      const gateX = w * 0.62;
      const hearthX = w - 58;

      ctx.clearRect(0, 0, w, h);

      // Background deep fjord gradient
      const bg = ctx.createLinearGradient(0, 0, w, 0);
      bg.addColorStop(0, '#07101d');
      bg.addColorStop(0.62, '#0d1d31');
      bg.addColorStop(1, '#121c2a');
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, w, h);

      // Subtle vertical elevation gridlines
      ctx.strokeStyle = 'rgba(188, 214, 236, 0.08)';
      ctx.lineWidth = 1;
      for (let gx = 48; gx < w; gx += 72) {
        ctx.beginPath();
        ctx.moveTo(gx, 14);
        ctx.lineTo(gx, h - 14);
        ctx.stroke();
      }

      // Main ice vein path (cracked subtle angular polyline)
      const pts: Array<[number, number]> = [
        [startX, cy],
        [w * 0.2, cy - 10],
        [w * 0.36, cy + 9],
        [w * 0.5, cy - 4],
        [gateX, cy],
        [hearthX, cy],
      ];

      // Left vein (active signal path)
      ctx.beginPath();
      ctx.moveTo(pts[0]![0], pts[0]![1]);
      for (let i = 1; i <= 4; i++) ctx.lineTo(pts[i]![0], pts[i]![1]);
      ctx.strokeStyle = activeAttack ? 'rgba(228, 114, 133, 0.45)' : 'rgba(124, 196, 223, 0.42)';
      ctx.lineWidth = 2;
      ctx.stroke();

      // Right vein (protected path to signing hearth — untouched when blocked!)
      ctx.beginPath();
      ctx.moveTo(gateX, cy);
      ctx.lineTo(hearthX, cy);
      ctx.setLineDash([4, 5]);
      ctx.strokeStyle = activeAttack?.blocked ? 'rgba(188, 214, 236, 0.22)' : 'rgba(229, 154, 60, 0.52)';
      ctx.lineWidth = 1.5;
      ctx.stroke();
      ctx.setLineDash([]);

      // Animated pulse racing along vein -> freezing at gateX
      const t = reduced ? 0.65 : ((now - startedAt) % 2600) / 2600;
      const isBlocked = Boolean(activeAttack?.blocked);
      const pulsePhase = Math.min(1, t / 0.58);
      const px = isBlocked ? startX + (gateX - startX) * pulsePhase : startX + (hearthX - startX) * t;
      const py = cy + Math.sin(px * 0.045) * 4;

      const pGrad = ctx.createRadialGradient(px, py, 1, px, py, 16);
      if (isBlocked) {
        pGrad.addColorStop(0, '#fb7185');
        pGrad.addColorStop(1, 'rgba(251, 113, 133, 0)');
      } else {
        pGrad.addColorStop(0, '#7cc4df');
        pGrad.addColorStop(1, 'rgba(124, 196, 223, 0)');
      }
      ctx.fillStyle = pGrad;
      ctx.beginPath();
      ctx.arc(px, py, 16, 0, Math.PI * 2);
      ctx.fill();

      // Impact frost shards at gate when attack is frozen!
      if (isBlocked && (reduced || t >= 0.56)) {
        const burst = reduced ? 0.55 : Math.min(1, (t - 0.56) / 0.34);
        ctx.strokeStyle = `rgba(124, 196, 223, ${(1 - burst * 0.72).toFixed(3)})`;
        ctx.lineWidth = 1.4;
        for (const s of shards) {
          const r0 = 8 + burst * 28 * s.spd;
          const r1 = r0 + s.len;
          ctx.beginPath();
          ctx.moveTo(gateX + Math.cos(s.ang) * r0, cy + Math.sin(s.ang) * r0);
          ctx.lineTo(gateX + Math.cos(s.ang) * r1, cy + Math.sin(s.ang) * r1);
          ctx.stroke();
        }
      }

      // Deterministic Policy Gate diamond
      ctx.save();
      ctx.translate(gateX, cy);
      ctx.rotate(Math.PI / 4);
      ctx.fillStyle = isBlocked ? 'rgba(124, 196, 223, 0.22)' : 'rgba(255, 255, 255, 0.08)';
      ctx.strokeStyle = isBlocked ? '#7cc4df' : 'rgba(188, 214, 236, 0.5)';
      ctx.lineWidth = 1.8;
      ctx.fillRect(-13, -13, 26, 26);
      ctx.strokeRect(-13, -13, 26, 26);
      ctx.restore();

      // Signing Hearth warm amber glow (right)
      const hGlow = ctx.createRadialGradient(hearthX, cy, 2, hearthX, cy, 34);
      hGlow.addColorStop(0, 'rgba(229, 154, 60, 0.85)');
      hGlow.addColorStop(0.5, 'rgba(229, 154, 60, 0.16)');
      hGlow.addColorStop(1, 'rgba(229, 154, 60, 0)');
      ctx.fillStyle = hGlow;
      ctx.beginPath();
      ctx.arc(hearthX, cy, 34, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#f2b461';
      ctx.beginPath();
      ctx.arc(hearthX, cy, 5, 0, Math.PI * 2);
      ctx.fill();

      // Crisp architectural labels
      ctx.font = '500 10px "Plus Jakarta Sans", system-ui, sans-serif';
      ctx.fillStyle = '#8ea4bc';
      ctx.textAlign = 'left';
      ctx.fillText('AI PROPOSAL', startX - 18, 26);
      ctx.textAlign = 'center';
      ctx.fillStyle = '#7cc4df';
      ctx.fillText(
        isBlocked ? `FROZEN · ${activeAttack?.expectedViolationCode ?? 'DENY'}` : 'POLICY GATE',
        gateX,
        26,
      );
      ctx.textAlign = 'right';
      ctx.fillStyle = '#e59a3c';
      ctx.fillText('SIGNING HEARTH', hearthX + 26, 26);

      ctx.font = '500 11px "JetBrains Mono", monospace';
      ctx.textAlign = 'left';
      ctx.fillStyle = '#f1f5fa';
      ctx.fillText(
        activeAttack ? activeAttack.title : `${blockedCount} / ${totalCount} attacks verified blocked`,
        18,
        h - 16,
      );

      if (!reduced) raf = requestAnimationFrame(draw);
    };

    raf = requestAnimationFrame(draw);
    window.addEventListener('resize', resize);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('resize', resize);
    };
  }, [activeAttack, blockedCount, totalCount]);

  return (
    <canvas
      ref={canvasRef}
      aria-label="Ice-vein deterministic firewall visualizer"
      className="h-[168px] w-full border"
      style={{ borderColor: 'var(--fjord-line)', borderRadius: '3px' }}
    />
  );
};
