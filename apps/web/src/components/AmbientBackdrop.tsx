import React from 'react';

interface DustParticle {
  x: number;
  y: number;
  r: number;
  vy: number;
  vx: number;
  alpha: number;
  phase: number;
}

/**
 * Living atmospheric backdrop behind the Cinematic Glass Deck (Astra 6.3 spec).
 *  - Fixed `inset:0; z-index:0; contain:strict; pointer-events:none`
 *  - 3 drifting GPU-composited aurora/mesh orbs (`blur(80px)`, 18s/24s drift)
 *  - 72 ultra-subtle snow dust particles (DPR cap 2, alpha 0.08–0.22, pauses when hidden)
 *  - Fully hidden under `prefers-reduced-motion: reduce` via `.aurora, .dust`
 */
export const AmbientBackdrop: React.FC = () => {
  const canvasRef = React.useRef<HTMLCanvasElement>(null);

  React.useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let rafId = 0;
    let width = 0;
    let height = 0;
    let running = !document.hidden;

    const particles: DustParticle[] = [];
    const COUNT = 72;

    const seed = () => {
      particles.length = 0;
      for (let i = 0; i < COUNT; i++) {
        // 12–28s full-height fall speed
        const fallSec = 12 + Math.random() * 16;
        particles.push({
          x: Math.random() * width,
          y: Math.random() * height,
          r: 0.7 + Math.random() * 1.1,
          vy: height / (fallSec * 60),
          vx: (Math.random() - 0.5) * 0.2,
          alpha: 0.08 + Math.random() * 0.14,
          phase: Math.random() * Math.PI * 2,
        });
      }
    };

    const resize = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      width = window.innerWidth;
      height = window.innerHeight;
      canvas.width = Math.max(1, Math.floor(width * dpr));
      canvas.height = Math.max(1, Math.floor(height * dpr));
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      seed();
    };

    resize();
    window.addEventListener('resize', resize);

    let lastTime = performance.now();
    const tick = (now: number) => {
      if (!running) {
        rafId = 0;
        return;
      }
      const dt = Math.min((now - lastTime) / 16.666, 2.5);
      lastTime = now;
      const isLight = document.documentElement.getAttribute('data-theme') === 'light';
      ctx.clearRect(0, 0, width, height);
      ctx.fillStyle = isLight ? '#1B2430' : '#F5F7FA';

      for (let i = 0; i < particles.length; i++) {
        const p = particles[i]!;
        p.y += p.vy * dt;
        p.x += (p.vx + Math.sin(now * 0.0005 + p.phase) * 0.16) * dt;
        if (p.y > height + 4) {
          p.y = -4;
          p.x = Math.random() * width;
        }
        if (p.x > width + 4) p.x = -4;
        if (p.x < -4) p.x = width + 4;

        ctx.globalAlpha = isLight ? p.alpha * 0.48 : p.alpha;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
        ctx.fill();
      }
      rafId = window.requestAnimationFrame(tick);
    };

    const onVisibility = () => {
      running = !document.hidden;
      if (running && !rafId) {
        lastTime = performance.now();
        rafId = window.requestAnimationFrame(tick);
      }
    };
    document.addEventListener('visibilitychange', onVisibility);
    rafId = window.requestAnimationFrame(tick);

    return () => {
      running = false;
      if (rafId) window.cancelAnimationFrame(rafId);
      window.removeEventListener('resize', resize);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, []);

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 z-0 overflow-hidden"
      style={{ contain: 'strict' }}
    >
      {/* Drifting Aurora / Mesh Light Orbs */}
      <div className="aurora aurora-a" />
      <div className="aurora aurora-b" />
      <div className="aurora aurora-c" />
      {/* Ultra-subtle Snow Dust Particles */}
      <canvas ref={canvasRef} className="dust absolute inset-0 h-full w-full" />
    </div>
  );
};
