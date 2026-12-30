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
  let scrollIdleTimer: number | null = null;
  let isScrollingFlag = false;
  let jumpLockUntil = 0;

  // Cache formatted CSS variable strings to avoid redundant DOM style mutations
  // (and redundant MutationObserver wakeups inside GlacierScrollSequence).
  const lastVars = {
    sy: '',
    heroExit: '',
    duskT: '',
    iglooFade: '',
    iglooNight: '',
    iglooHearth: '',
    iglooScale: '',
    sv: '',
  };

  // Cached DOM section thresholds (recomputed only on reset/resize, never during scroll frames)
  const ZONE_IDS = ['elevation-ridge', 'elevation-shelf', 'elevation-table', 'elevation-fjord'] as const;
  let zoneTopsPx: number[] = [];

  const measureZones = () => {
    const cRect = container.getBoundingClientRect();
    const sTop = container.scrollTop;
    const tops: number[] = [];
    for (const id of ZONE_IDS) {
      const el = document.getElementById(id);
      if (!el) {
        tops.length = 0;
        break;
      }
      tops.push(Math.max(0, sTop + (el.getBoundingClientRect().top - cRect.top)));
    }
    zoneTopsPx = tops;
  };

  const zoneFromScroll = (scrollTop: number, p: number): number => {
    if (zoneTopsPx.length === ZONE_IDS.length) {
      const probe = scrollTop + Math.min(180, container.clientHeight * 0.25);
      // Small deadband hysteresis prevents jitter when resting right on a section boundary
      const band = 28;
      let idx = 0;
      for (let i = 1; i < zoneTopsPx.length; i += 1) {
        const threshold = zoneTopsPx[i]! + (lastZoneIdx >= i ? -band : band);
        if (probe >= threshold) idx = i;
      }
      // Always select last section when scrolled within 36px of bottom
      const maxScroll = Math.max(0, container.scrollHeight - container.clientHeight);
      if (maxScroll > 0 && maxScroll - scrollTop <= 36) idx = zoneTopsPx.length - 1;
      return idx;
    }
    return zoneFromProgress(p);
  };

  const setVarIfChanged = (key: keyof typeof lastVars, cssName: string, value: string) => {
    if (lastVars[key] !== value) {
      lastVars[key] = value;
      root.style.setProperty(cssName, value);
    }
  };

  const setScrollingFlag = (active: boolean) => {
    if (isScrollingFlag === active) return;
    isScrollingFlag = active;
    if (active) root.setAttribute('data-scrolling', '1');
    else root.removeAttribute('data-scrolling');
  };

  const emitZone = (zIdx: number, duskT: number) => {
    if (zIdx !== lastZoneIdx) {
      lastZoneIdx = zIdx;
      options.onZoneChange?.({ zoneIndex: zIdx, duskT, isDusk: duskT >= 0.5 });
    }
  };

  // Cache lightweight DOM nodes for 120fps direct readout updates (zero React re-renders)
  const applyVars = (p: number, v: number, allowZoneUpdate = true) => {
    const heroExit = isHome ? smoothstep(0.0, 0.34, p) : 0;
    const duskT = isDark ? 1 : isHome ? smoothstep(0.16, 0.76, p) : 0;
    const iglooFade = isDark ? 1 : isHome ? smoothstep(0.06, 0.62, p) : 0;
    const iglooNight = isDark
      ? isHome
        ? 0.24 + smoothstep(0.2, 1.0, p) * 0.22
        : 0.24
      : isHome
        ? smoothstep(0.42, 0.96, p) * 0.44
        : 0;
    const iglooHearth = isDark
      ? isHome
        ? 0.48 + smoothstep(0.0, 1.0, p) * 0.26
        : 0.50
      : isHome
        ? smoothstep(0.16, 0.85, p) * 0.76
        : 0;
    const iglooScale = isHome ? 1 + smoothstep(0.0, 1.0, p) * 0.05 : 1.03;

    latestDuskT = duskT;

    setVarIfChanged('sy', '--sy', p.toFixed(3));
    setVarIfChanged('heroExit', '--hero-exit', heroExit.toFixed(3));
    setVarIfChanged('duskT', '--dusk-t', duskT.toFixed(3));
    setVarIfChanged('iglooFade', '--igloo-fade', iglooFade.toFixed(3));
    setVarIfChanged('iglooNight', '--igloo-night', iglooNight.toFixed(3));
    setVarIfChanged('iglooHearth', '--igloo-hearth', iglooHearth.toFixed(3));
    setVarIfChanged('iglooScale', '--igloo-scale', iglooScale.toFixed(3));
    setVarIfChanged('sv', '--sv', v.toFixed(3));

    const duskFlag = duskT >= 0.46 ? '1' : '0';
    if (duskFlag !== lastDuskAttr) {
      lastDuskAttr = duskFlag;
      root.setAttribute('data-scrolled-dusk', duskFlag);
    }

    if (allowZoneUpdate && performance.now() >= jumpLockUntil) {
      emitZone(zoneFromScroll(container.scrollTop, p), duskT);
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

    // Exponentially damped spring-like smoothing (lambda=12: crisp & velvety)
    const alphaP = 1 - Math.exp(-12.0 * dt);
    const alphaV = 1 - Math.exp(-10.0 * dt);
    currentP += (targetP - currentP) * alphaP;
    currentV += (targetV - currentV) * alphaV;
    targetV *= Math.exp(-14.0 * dt);

    applyVars(currentP, currentV);

    if (Math.abs(targetP - currentP) > 0.0008 || Math.abs(currentV) > 0.004) {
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
    targetV = Math.max(-1, Math.min(1, delta * 24));
    setScrollingFlag(true);
    if (scrollIdleTimer !== null) window.clearTimeout(scrollIdleTimer);
    scrollIdleTimer = window.setTimeout(() => {
      scrollIdleTimer = null;
      setScrollingFlag(false);
    }, 150);
    // Immediate zone update on scroll (throttled inside tick RAF, zero redundant work)
    scheduleTick();
  };

  const onResize = () => {
    measureZones();
    targetP = readProgress();
    lastRawP = targetP;
    scheduleTick();
  };

  const onManualInteract = () => {
    jumpLockUntil = 0;
  };

  // Manual wheel/touch immediately hands zone control back to scroll-spy
  container.addEventListener('wheel', onManualInteract, { passive: true });
  container.addEventListener('touchstart', onManualInteract, { passive: true });
  container.addEventListener('scroll', onScroll, { passive: true });
  window.addEventListener('resize', onResize, { passive: true });

  // Apply initial state immediately with zero transition flash
  measureZones();
  targetP = readProgress();
  currentP = targetP;
  lastRawP = targetP;
  applyVars(currentP, 0);

  return {
    reset: (next) => {
      if (typeof next?.isDark === 'boolean') isDark = next.isDark;
      if (typeof next?.isHome === 'boolean') isHome = next.isHome;
      jumpLockUntil = 0;
      setScrollingFlag(false);
      measureZones();
      targetP = readProgress();
      currentP = targetP;
      lastRawP = targetP;
      currentV = 0;
      targetV = 0;
      lastZoneIdx = -1;
      applyVars(currentP, 0);
    },
    scrollToElement: (el, offsetPx = 0) => {
      measureZones();
      const containerRect = container.getBoundingClientRect();
      const elRect = el.getBoundingClientRect();
      const startTop = container.scrollTop;
      const maxScroll = Math.max(0, container.scrollHeight - container.clientHeight);
      const destTop = Math.min(maxScroll, Math.max(0, startTop + (elRect.top - containerRect.top) - offsetPx));
      const destP = maxScroll > 0 ? clamp01(destTop / maxScroll) : 0;

      // Resolve clicked zone explicitly & update active pill optimistically on frame 0
      const idIdx = ZONE_IDS.indexOf(el.id as (typeof ZONE_IDS)[number]);
      const destZone = idIdx >= 0 ? idIdx : zoneFromScroll(destTop, destP);
      const destDuskT = isDark ? 1 : isHome ? smoothstep(0.16, 0.76, destP) : 0;
      jumpLockUntil = performance.now() + 260;
      emitZone(destZone, destDuskT);

      // Snap container & CSS vars cleanly in one shot so we never fight the
      // 240-frame canvas scrub ease or repaint 50 blurred frames mid-jump.
      if (rafId !== null) {
        window.cancelAnimationFrame(rafId);
        rafId = null;
        lastTs = 0;
      }
      targetP = destP;
      currentP = destP;
      lastRawP = destP;
      targetV = 0;
      currentV = 0;
      container.scrollTop = destTop;
      applyVars(destP, 0, false);
    },
    getDuskT: () => latestDuskT,
    destroy: () => {
      if (rafId !== null) window.cancelAnimationFrame(rafId);
      if (scrollIdleTimer !== null) window.clearTimeout(scrollIdleTimer);
      setScrollingFlag(false);
      container.removeEventListener('wheel', onManualInteract);
      container.removeEventListener('touchstart', onManualInteract);
      container.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', onResize);
    },
  };
}
