/**
 * Zero-Re-Render Damped-Spring GPU Scroll Engine (`scrollEngine.ts`).
 *
 * Why it feels dramatically smoother than React `onScroll -> setState`:
 *   - Runs exclusively inside a self-stopping `requestAnimationFrame` loop outside React.
 *   - Smooths raw scroll position via frame-rate-independent exponential damping
 *     (`1 - Math.exp(-lambda * dt)`), so mouse-wheel notches glide like butter while
 *     trackpad/touch gestures stay snappy and immediate.
 *   - Computes normalized scroll velocity (`--sv`, clamped -1..1) for subtle physical
 *     momentum on mountain ridges, aurora ribbons, and horizon sheen.
 *   - Writes compositor-friendly CSS variables directly on `<html>`:
 *       `--sy`           0..1   smoothed scroll progress
 *       `--hero-exit`    0..1   hero foreground glide/fade (0..38% of scroll)
 *       `--dusk-t`       0..1   smooth sunlit -> twilight dusk ramp
 *       `--igloo-fade`   0..1   sunlit plate -> glowing twilight plate opacity
 *       `--igloo-night`  0..1   midnight fjord darkening veil
 *       `--igloo-hearth` 0..0.85 warm amber doorway glow radiance
 *       `--igloo-scale`  1..1.065 cinematic camera push-in
 *       `--sv`          -1..1   smoothed scroll velocity
 *   - Stops automatically within `0.0002` of rest (0% idle CPU/GPU usage).
 *   - Fully respects `prefers-reduced-motion: reduce` (instant snap, zero wobble).
 */

export interface ScrollZoneState {
  readonly zoneIndex: number; // 0: Sunlit, 1: Shelf, 2: Ledger, 3: Dusk
  readonly duskT: number;
  readonly isDusk: boolean;
}

export interface ScrollEngineHandle {
  /** Immediately sync targets (e.g. after route switch or resize). */
  reset: (options?: { isDark?: boolean; isHome?: boolean }) => void;
  /** Smoothly scroll container to a specific element offset with ease-out-quint inertia. */
  scrollToElement: (el: HTMLElement, offsetPx?: number, durationMs?: number) => void;
  /** Latest instantaneous dusk factor (for cross-page mood carryover, zero React state). */
  getDuskT: () => number;
  /** Clean up listeners & cancel pending frame. */
  destroy: () => void;
}

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp01((x - edge0) / Math.max(1e-6, edge1 - edge0));
  return t * t * (3 - 2 * t);
}

function zoneFromProgress(p: number): number {
  if (p >= 0.72) return 3;
  if (p >= 0.44) return 2;
  if (p >= 0.16) return 1;
  return 0;
}

export function attachScrollEngine(
  container: HTMLElement,
  options: {
    isHome: boolean;
    isDark: boolean;
    onZoneChange?: (zone: ScrollZoneState) => void;
  },
): ScrollEngineHandle {
  const root = document.documentElement;
  const reducedMotion =
    typeof window !== 'undefined' &&
    Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);

  let isHome = options.isHome;
  let isDark = options.isDark;

  let targetP = 0;
  let currentP = 0;
  let lastRawP = 0;
  let targetV = 0;
  let currentV = 0;
  let lastTs = 0;
  let lastDuskAttr = '';
  let lastZoneIdx = -1;
  let latestDuskT = isDark ? 1 : 0;
  let rafId: number | null = null;
  let smoothScrollRaf: number | null = null;

  // Cache lightweight DOM nodes for 120fps direct readout updates (zero React re-renders)
  const applyVars = (p: number, v: number) => {
    const heroExit = isHome ? smoothstep(0.0, 0.34, p) : 0;
    const duskT = isDark ? 1 : isHome ? smoothstep(0.24, 0.76, p) : 0;
    const iglooFade = isDark ? 1 : isHome ? smoothstep(0.06, 0.56, p) : 0;
    const iglooNight = isDark
      ? isHome
        ? 0.26 + smoothstep(0.2, 1.0, p) * 0.22
        : 0.24
      : isHome
        ? smoothstep(0.46, 0.96, p) * 0.44
        : 0;
    const iglooHearth = isDark
      ? isHome
        ? 0.52 + smoothstep(0.0, 1.0, p) * 0.30
        : 0.56
      : isHome
        ? smoothstep(0.18, 0.85, p) * 0.82
        : 0;
    const iglooScale = isHome ? 1 + smoothstep(0.0, 1.0, p) * 0.06 : 1.03;

    latestDuskT = duskT;

    root.style.setProperty('--sy', p.toFixed(4));
    root.style.setProperty('--hero-exit', heroExit.toFixed(4));
    root.style.setProperty('--dusk-t', duskT.toFixed(4));
    root.style.setProperty('--igloo-fade', iglooFade.toFixed(4));
    root.style.setProperty('--igloo-night', iglooNight.toFixed(4));
    root.style.setProperty('--igloo-hearth', iglooHearth.toFixed(4));
    root.style.setProperty('--igloo-scale', iglooScale.toFixed(4));
    root.style.setProperty('--sv', v.toFixed(4));

    const duskFlag = duskT >= 0.5 ? '1' : '0';
    if (duskFlag !== lastDuskAttr) {
      lastDuskAttr = duskFlag;
      root.setAttribute('data-scrolled-dusk', duskFlag);
    }

    // Direct 120fps update for the elevation depth meter text if present
    const meterEl = document.getElementById('glacier-depth-meter');
    if (meterEl) {
      const m = Math.round(p * -240);
      meterEl.textContent = m === 0 ? '0m' : `${m}m`;
    }

    const zIdx = zoneFromProgress(p);
    if (zIdx !== lastZoneIdx) {
      lastZoneIdx = zIdx;
      options.onZoneChange?.({ zoneIndex: zIdx, duskT, isDusk: duskT >= 0.5 });
    }
  };

  const readProgress = (): number => {
    const maxScroll = Math.max(1, container.scrollHeight - container.clientHeight);
    return clamp01(container.scrollTop / maxScroll);
  };

  const tick = (ts: number) => {
    if (lastTs === 0) lastTs = ts;
    const dt = Math.min(0.05, Math.max(0.001, (ts - lastTs) / 1000));
    lastTs = ts;

    if (reducedMotion) {
      currentP = targetP;
      currentV = 0;
      applyVars(currentP, 0);
      rafId = null;
      lastTs = 0;
      return;
    }

    // Exponentially damped spring-like smoothing (lambda=11: velvety, zero sluggishness)
    const alphaP = 1 - Math.exp(-11.5 * dt);
    const alphaV = 1 - Math.exp(-9.0 * dt);
    currentP += (targetP - currentP) * alphaP;
    currentV += (targetV - currentV) * alphaV;
    // Decay velocity naturally toward zero between wheel ticks
    targetV *= Math.exp(-12.0 * dt);

    applyVars(currentP, currentV);

    if (Math.abs(targetP - currentP) > 0.00025 || Math.abs(currentV) > 0.002) {
      rafId = window.requestAnimationFrame(tick);
    } else {
      currentP = targetP;
      currentV = 0;
      applyVars(currentP, 0);
      rafId = null;
      lastTs = 0;
    }
  };

  const scheduleTick = () => {
    if (rafId === null) {
      lastTs = 0;
      rafId = window.requestAnimationFrame(tick);
    }
  };

  const onScroll = () => {
    const p = readProgress();
    const delta = p - lastRawP;
    lastRawP = p;
    targetP = p;
    // Normalize instantaneous velocity to -1..1 range for subtle physical sway
    targetV = Math.max(-1, Math.min(1, delta * 28));
    scheduleTick();
  };

  const onResize = () => {
    targetP = readProgress();
    lastRawP = targetP;
    scheduleTick();
  };

  const cancelSmoothScroll = () => {
    if (smoothScrollRaf !== null) {
      window.cancelAnimationFrame(smoothScrollRaf);
      smoothScrollRaf = null;
    }
  };

  // Cancel programmatic jump if user manually touches wheel/pointer
  container.addEventListener('wheel', cancelSmoothScroll, { passive: true });
  container.addEventListener('touchstart', cancelSmoothScroll, { passive: true });
  container.addEventListener('scroll', onScroll, { passive: true });
  window.addEventListener('resize', onResize, { passive: true });

  // Apply initial state immediately with zero transition flash
  targetP = readProgress();
  currentP = targetP;
  lastRawP = targetP;
  applyVars(currentP, 0);

  return {
    reset: (next) => {
      if (typeof next?.isDark === 'boolean') isDark = next.isDark;
      if (typeof next?.isHome === 'boolean') isHome = next.isHome;
      cancelSmoothScroll();
      targetP = readProgress();
      currentP = targetP;
      lastRawP = targetP;
      currentV = 0;
      targetV = 0;
      lastZoneIdx = -1;
      applyVars(currentP, 0);
    },
    scrollToElement: (el, offsetPx = 0, durationMs = 760) => {
      cancelSmoothScroll();
      const containerRect = container.getBoundingClientRect();
      const elRect = el.getBoundingClientRect();
      const startTop = container.scrollTop;
      const destTop = Math.max(0, startTop + (elRect.top - containerRect.top) - offsetPx);
      if (reducedMotion || Math.abs(destTop - startTop) < 2) {
        container.scrollTop = destTop;
        return;
      }
      const started = performance.now();
      const step = (now: number) => {
        const t = clamp01((now - started) / durationMs);
        // Ease-out quint: crisp immediate lift, silky feather-soft landing
        const eased = 1 - Math.pow(1 - t, 5);
        container.scrollTop = startTop + (destTop - startTop) * eased;
        if (t < 1) {
          smoothScrollRaf = window.requestAnimationFrame(step);
        } else {
          smoothScrollRaf = null;
        }
      };
      smoothScrollRaf = window.requestAnimationFrame(step);
    },
    getDuskT: () => latestDuskT,
    destroy: () => {
      cancelSmoothScroll();
      if (rafId !== null) window.cancelAnimationFrame(rafId);
      container.removeEventListener('wheel', cancelSmoothScroll);
      container.removeEventListener('touchstart', cancelSmoothScroll);
      container.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', onResize);
    },
  };
}
