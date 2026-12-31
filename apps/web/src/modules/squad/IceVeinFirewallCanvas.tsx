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
  const [theme, setTheme] = React.useState<'light' | 'dark'>(() =>
    typeof document !== 'undefined' && document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light',
  );

  React.useEffect(() => {
    if (typeof document === 'undefined') return;
    const sync = () => {
      setTheme(document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light');
    };
    sync();
    const obs = new MutationObserver(sync);
    obs.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
    return () => obs.disconnect();
  }, []);

  React.useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const isDark = theme === 'dark';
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

      // Theme-true background gradient
      const bg = ctx.createLinearGradient(0, 0, w, 0);
      if (isDark) {
        bg.addColorStop(0, '#07101d');
        bg.addColorStop(0.62, '#0d1d31');
        bg.addColorStop(1, '#121c2a');
      } else {
        bg.addColorStop(0, '#f4f7fb');
        bg.addColorStop(0.62, '#eaf1f8');
        bg.addColorStop(1, '#f8f5ef');
      }
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, w, h);

      // Subtle vertical elevation gridlines
      ctx.strokeStyle = isDark ? 'rgba(188, 214, 236, 0.08)' : 'rgba(15, 76, 117, 0.07)';
      ctx.lineWidth = 1;
      for (let gx = 48; gx < w; gx += 72) {
        ctx.beginPath();
        ctx.moveTo(gx, 14);
        ctx.lineTo(gx, h - 14);
        ctx.stroke();
      }

      const pts: Array<[number, number]> = [
        [startX, cy],
        [w * 0.2, cy - 10],
        [w * 0.36, cy + 9],
        [w * 0.5, cy - 4],
        [gateX, cy],
        [hearthX, cy],
      ];

      ctx.beginPath();
      ctx.moveTo(pts[0]![0], pts[0]![1]);
      for (let i = 1; i <= 4; i++) ctx.lineTo(pts[i]![0], pts[i]![1]);
      ctx.strokeStyle = activeAttack
        ? isDark ? 'rgba(228, 114, 133, 0.55)' : 'rgba(190, 18, 60, 0.45)'
        : isDark ? 'rgba(124, 196, 223, 0.48)' : 'rgba(15, 76, 117, 0.42)';
      ctx.lineWidth = 2;
      ctx.stroke();

      ctx.beginPath();
      ctx.moveTo(gateX, cy);
      ctx.lineTo(hearthX, cy);
      ctx.setLineDash([4, 5]);
      ctx.strokeStyle = activeAttack?.blocked
        ? isDark ? 'rgba(188, 214, 236, 0.22)' : 'rgba(11, 22, 38, 0.18)'
        : isDark ? 'rgba(229, 154, 60, 0.56)' : 'rgba(180, 102, 18, 0.52)';
      ctx.lineWidth = 1.5;
      ctx.stroke();
      ctx.setLineDash([]);

      const t = reduced ? 0.65 : ((now - startedAt) % 2600) / 2600;
      const isBlocked = Boolean(activeAttack?.blocked);
      const pulsePhase = Math.min(1, t / 0.58);
      const px = isBlocked ? startX + (gateX - startX) * pulsePhase : startX + (hearthX - startX) * t;
      const py = cy + Math.sin(px * 0.045) * 4;

      const pGrad = ctx.createRadialGradient(px, py, 1, px, py, 16);
      if (isBlocked) {
        pGrad.addColorStop(0, isDark ? '#fb7185' : '#e11d48');
        pGrad.addColorStop(1, 'rgba(225, 29, 72, 0)');
      } else {
        pGrad.addColorStop(0, isDark ? '#7cc4df' : '#0f4c75');
        pGrad.addColorStop(1, 'rgba(15, 76, 117, 0)');
      }
      ctx.fillStyle = pGrad;
      ctx.beginPath();
      ctx.arc(px, py, 16, 0, Math.PI * 2);
      ctx.fill();

      if (isBlocked && (reduced || t >= 0.56)) {
        const burst = reduced ? 0.55 : Math.min(1, (t - 0.56) / 0.34);
        ctx.strokeStyle = isDark
          ? `rgba(124, 196, 223, ${(1 - burst * 0.72).toFixed(3)})`
          : `rgba(15, 76, 117, ${(1 - burst * 0.68).toFixed(3)})`;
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

      ctx.save();
      ctx.translate(gateX, cy);
      ctx.rotate(Math.PI / 4);
      ctx.fillStyle = isBlocked
        ? isDark ? 'rgba(124, 196, 223, 0.22)' : 'rgba(15, 76, 117, 0.14)'
        : isDark ? 'rgba(255, 255, 255, 0.08)' : 'rgba(255, 255, 255, 0.75)';
      ctx.strokeStyle = isBlocked
        ? isDark ? '#7cc4df' : '#0f4c75'
        : isDark ? 'rgba(188, 214, 236, 0.5)' : 'rgba(15, 76, 117, 0.45)';
      ctx.lineWidth = 1.8;
      ctx.fillRect(-13, -13, 26, 26);
      ctx.strokeRect(-13, -13, 26, 26);
      ctx.restore();

      const hGlow = ctx.createRadialGradient(hearthX, cy, 2, hearthX, cy, 34);
      hGlow.addColorStop(0, isDark ? 'rgba(229, 154, 60, 0.85)' : 'rgba(196, 120, 26, 0.65)');
      hGlow.addColorStop(0.5, 'rgba(229, 154, 60, 0.16)');
      hGlow.addColorStop(1, 'rgba(229, 154, 60, 0)');
      ctx.fillStyle = hGlow;
      ctx.beginPath();
      ctx.arc(hearthX, cy, 34, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = isDark ? '#f2b461' : '#c06f10';
      ctx.beginPath();
      ctx.arc(hearthX, cy, 5, 0, Math.PI * 2);
      ctx.fill();

      // Clear plain-English architectural labels
      ctx.font = '600 10px "Plus Jakarta Sans", system-ui, sans-serif';
      ctx.fillStyle = isDark ? '#8ea4bc' : '#42566e';
      ctx.textAlign = 'left';
      ctx.fillText('UNSIGNED TX', startX - 18, 26);
      ctx.textAlign = 'center';
      ctx.fillStyle = isDark ? '#7cc4df' : '#0f4c75';
      ctx.fillText(
        isBlocked ? `BLOCKED · ${activeAttack?.expectedViolationCode ?? 'DENY'}` : 'CHECK RULE',
        gateX,
        26,
      );
      ctx.textAlign = 'right';
      ctx.fillStyle = isDark ? '#e59a3c' : '#a85d0a';
      ctx.fillText('YOUR WALLET', hearthX + 26, 26);

      ctx.font = '500 11px "JetBrains Mono", monospace';
      ctx.textAlign = 'left';
      ctx.fillStyle = isDark ? '#f1f5fa' : '#0b1626';
      ctx.fillText(
        activeAttack ? activeAttack.title : `${blockedCount} / ${totalCount} local safety checks blocked`,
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
  }, [activeAttack, blockedCount, totalCount, theme]);

  return (
    <canvas
      ref={canvasRef}
      aria-label="Pre-sign check simulator visualizer"
      className="h-[168px] w-full border"
      style={{ borderColor: 'var(--line-strong)', borderRadius: '4px' }}
    />
  );
};
