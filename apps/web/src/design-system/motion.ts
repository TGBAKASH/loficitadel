/**
 * Matte Precision Motion System (`motion.ts`).
 * Short, intentional transitions (`120-200ms`) anchored in Linear/Vercel discipline,
 * strictly honoring `prefers-reduced-motion`.
 */

export const MOTION_TIMING = {
  microMs: 120,
  panelMs: 180,
  drawerMs: 220,
  curveCrisp: 'cubic-bezier(0.22, 1, 0.36, 1)',
  curveSilk: 'cubic-bezier(0.16, 1, 0.3, 1)',
} as const;

export function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}
