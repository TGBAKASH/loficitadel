import React from 'react';

/**
 * Astra 6.3 pointer-tracked specular sheen & subtle 4deg perspective tilt.
 * Gracefully disabled when `prefers-reduced-motion: reduce` is active.
 */
export function useGlassTilt(maxDeg = 3.5) {
  const ref = React.useRef<HTMLDivElement>(null);

  const onMouseMove = React.useCallback(
    (e: React.MouseEvent<HTMLDivElement>) => {
      const el = ref.current;
      if (!el) return;
      if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
      const rect = el.getBoundingClientRect();
      const px = (e.clientX - rect.left) / Math.max(1, rect.width);
      const py = (e.clientY - rect.top) / Math.max(1, rect.height);
      const ry = (px - 0.5) * maxDeg * 2;
      const rx = (0.5 - py) * maxDeg * 2;
      el.style.transform = `perspective(900px) rotateX(${rx.toFixed(2)}deg) rotateY(${ry.toFixed(2)}deg)`;
      el.style.setProperty('--sheen-x', `${(px * 100).toFixed(1)}%`);
      el.style.setProperty('--sheen-y', `${(py * 100).toFixed(1)}%`);
      el.style.setProperty('--sheen-o', '1');
    },
    [maxDeg],
  );

  const onMouseLeave = React.useCallback(() => {
    const el = ref.current;
    if (!el) return;
    el.style.transform = 'perspective(900px) rotateX(0deg) rotateY(0deg)';
    el.style.setProperty('--sheen-o', '0');
  }, []);

  return { ref, onMouseMove, onMouseLeave };
}
