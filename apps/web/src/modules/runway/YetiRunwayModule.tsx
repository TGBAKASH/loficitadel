import React from 'react';
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Crown,
  Flame,
  Gem,
  Glasses,
  Headphones,
  Link2,
  Pause,
  Play,
  Plus,
  Shield,
  Shirt,
  ShoppingBag,
  Sparkles,
  Trash2,
  Wand2,
  X,
} from 'lucide-react';
import { useCitadelStore } from '../../stores/useCitadelStore';
import { RUNWAY_LOOKS, type RunwayLook, type RunwayPiece } from './runwayData';
import './runway.css';

interface BagEntry {
  lookIndex: number;
  pieceId: string;
  pieceName: string;
  lookName: string;
  option: string;
  points: number;
  qty: number;
}

const BAG_STORAGE_KEY = 'runway-yeti-loadout-v1';

function readBag(): BagEntry[] {
  try {
    const raw = window.localStorage.getItem(BAG_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((e): e is BagEntry => e && typeof e.pieceId === 'string' && typeof e.qty === 'number' && e.qty >= 1)
      .slice(0, 40);
  } catch {
    return [];
  }
}

function saveBag(entries: BagEntry[]) {
  try {
    window.localStorage.setItem(BAG_STORAGE_KEY, JSON.stringify(entries));
  } catch {
    // ignore storage quota failures
  }
}

const PieceIcon: React.FC<{ kind: string; className?: string }> = ({ kind, className = 'h-6 w-6 text-[#4D7EAF]' }) => {
  switch (kind) {
    case 'crown': return <Crown className={className} />;
    case 'gem': return <Gem className={className} />;
    case 'headphones': return <Headphones className={className} />;
    case 'link': return <Link2 className={className} />;
    case 'flame': return <Flame className={className} />;
    case 'shield': return <Shield className={className} />;
    case 'glasses': return <Glasses className={className} />;
    case 'wand': return <Wand2 className={className} />;
    case 'shirt': return <Shirt className={className} />;
    default: return <Sparkles className={className} />;
  }
};

interface BodySpring {
  index: number;
  lookIndex: number;
  x: number;
  g: number;
  v: number;
  trip: boolean;
  from: number;
  el: HTMLDivElement | null;
  lastBlur: number;
}

const N_LOOKS = RUNWAY_LOOKS.length; // 6
const N_BODIES = N_LOOKS * 2; // 12 (originals + clones)
const SPRING_K = 95;
const SPRING_C = 2 * Math.sqrt(SPRING_K); // ~19.49 critically damped
const STEP_RAD = (2 * Math.PI) / N_BODIES; // 30 deg
const AUTO_SPEED_MS = 5000;

function wrapMod(n: number, m: number): number {
  return ((n % m) + m) % m;
}

function wrapAngle(a: number): number {
  let r = a % (2 * Math.PI);
  if (r > Math.PI) r -= 2 * Math.PI;
  if (r <= -Math.PI) r += 2 * Math.PI;
  return r;
}

/**
 * Yeti Runway — Faithful "Try the Look" 3D Ring Carousel adapted for canonical LOFI Yetis.
 * Implements spring physics (K=95, C=2√K), 12-body infinite ring, depth blur, inertia cursor,
 * 5s autoplay progress ticks, FLIP lightbox with numbered hot-linked pins, inline variant pickers,
 * localStorage loadout bag, and direct sync to the 3D Studio / Holo-Vault loadout.
 */
export const YetiRunwayModule: React.FC<{ onOpenChamber3D?: () => void }> = ({ onOpenChamber3D }) => {
  const applyYetiArchetype = useCitadelStore((s) => s.applyYetiArchetype);
  const setDistrict = useCitadelStore((s) => s.setDistrict);
  const pushToast = useCitadelStore((s) => s.pushToast);

  const rootRef = React.useRef<HTMLDivElement>(null);
  const stageRef = React.useRef<HTMLDivElement>(null);
  const cursorRef = React.useRef<HTMLSpanElement>(null);
  const modelRefs = React.useRef<Array<HTMLDivElement | null>>([]);

  const [activeIndex, setActiveIndex] = React.useState(0);
  const [still, setStill] = React.useState(false);
  const [playing, setPlaying] = React.useState(() =>
    typeof window !== 'undefined' ? !window.matchMedia('(prefers-reduced-motion: reduce)').matches : true,
  );
  const [engaged, setEngaged] = React.useState(false);
  const [panelHover, setPanelHover] = React.useState(false);
  const [lightboxOpen, setLightboxOpen] = React.useState(false);
  const [hotPin, setHotPin] = React.useState<number | null>(null);
  const [sweepKey, setSweepKey] = React.useState(0);
  const [tickRunKey, setTickRunKey] = React.useState(0);
  const [dragging, setDragging] = React.useState(false);
  const [hasFinePointer, setHasFinePointer] = React.useState(false);
  const [footOffsets, setFootOffsets] = React.useState<Record<number, number>>({});
  const [decodedMap, setDecodedMap] = React.useState<Record<string, boolean>>({});

  // Panel / picker / bag state
  const [openPickers, setOpenPickers] = React.useState<Record<string, boolean>>({});
  const [selectedOpts, setSelectedOpts] = React.useState<Record<string, string>>({});
  const [bag, setBag] = React.useState<BagEntry[]>(() => (typeof window !== 'undefined' ? readBag() : []));
  const [addedIds, setAddedIds] = React.useState<Record<string, boolean>>(() => {
    if (typeof window === 'undefined') return {};
    const initial: Record<string, boolean> = {};
    for (const item of readBag()) initial[item.pieceId] = true;
    return initial;
  });
  const [bagOpen, setBagOpen] = React.useState(false);

  // Live animation refs (no React re-render per frame!)
  const stateRef = React.useRef({
    target: 0,
    cur: typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : -0.35,
    vel: 0,
    index: 0,
    W: 720,
    H: 540,
    isPhone: false,
    dragging: false,
    still: false,
    rafId: 0,
    lastTime: 0,
    wheelAcc: 0,
    wheelLockUntil: 0,
    dragStartX: 0,
    dragStartY: 0,
    dragTargetStart: 0,
    dragPointerId: -1,
    dragMoved: false,
    suppressClickUntil: 0,
    samples: [] as Array<{ x: number; t: number }>,
  });
  const bodiesRef = React.useRef<BodySpring[]>(
    Array.from({ length: N_BODIES }, (_, i) => ({
      index: i,
      lookIndex: i % N_LOOKS,
      x: i,
      g: i,
      v: 0,
      trip: false,
      from: i,
      el: null,
      lastBlur: -1,
    })),
  );
  const cursorStateRef = React.useRef({ tx: 0, ty: 0, x: 0, y: 0, raf: 0, active: false });

  React.useEffect(() => {
    setHasFinePointer(window.matchMedia('(hover: hover) and (pointer: fine)').matches);
  }, []);

  // Preload & probe image foot alpha offsets once
  React.useEffect(() => {
    let alive = true;
    RUNWAY_LOOKS.forEach((look) => {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.decoding = 'async';
      img.src = look.image640;
      const done = () => {
        if (!alive) return;
        setDecodedMap((m) => (m[look.image640] ? m : { ...m, [look.image640]: true }));
        try {
          const canvas = document.createElement('canvas');
          const cw = 48;
          const ch = 85;
          canvas.width = cw;
          canvas.height = ch;
          const ctx = canvas.getContext('2d');
          if (!ctx) return;
          ctx.drawImage(img, 0, 0, cw, ch);
          const data = ctx.getImageData(0, 0, cw, ch).data;
          let bottomRow = ch - 1;
          for (let y = ch - 1; y >= 0; y--) {
            let found = false;
            for (let x = 0; x < cw; x++) {
              if (data[(y * cw + x) * 4 + 3]! > 25) {
                found = true;
                break;
              }
            }
            if (found) {
              bottomRow = y;
              break;
            }
          }
          const emptyFrac = Math.max(0, Math.min(0.16, (ch - 1 - bottomRow) / ch));
          setFootOffsets((prev) => ({ ...prev, [look.index]: emptyFrac }));
        } catch {
          // ignore tainted canvas errors
        }
      };
      img.decode().then(done).catch(() => {
        if (img.naturalWidth > 0) done();
      });
    });
    return () => {
      alive = false;
    };
  }, []);

  const renderAll = React.useCallback(() => {
    const st = stateRef.current;
    const { W, H, isPhone, cur, still: isStill } = st;
    if (W <= 0 || H <= 0) return;

    const fs = isPhone ? 1 : 1.08;
    const modelH = isPhone
      ? Math.max(200, Math.round(H - 24 - 18))
      : Math.max(200, Math.round((H - 34 - 22) / fs));
    if (stageRef.current) {
      stageRef.current.style.setProperty('--rw-model-h', `${modelH}px`);
      stageRef.current.style.setProperty('--rw-fs', String(fs));
      stageRef.current.style.setProperty('--rw-hx', isPhone ? `${Math.round(0.32 * W)}px` : `${Math.round(0.5 * W)}px`);
      stageRef.current.style.setProperty('--rw-hy', isPhone ? '22px' : '34px');
    }

    const bodyW = modelH * 0.5625;
    if (!isPhone) {
      const cx = 0.5 * W;
      const R = 0.56 * W;
      const P = 1.65 * W;
      const floor = H - 34;
      const horizon = 0.36 * H;

      for (const b of bodiesRef.current) {
        const el = modelRefs.current[b.index];
        if (!el) continue;
        const phi = wrapAngle((b.index - cur) * STEP_RAD);
        const z = R * (1 - Math.cos(phi));
        const persp = P / (P + z);
        const sl = Math.abs(phi) / STEP_RAD;
        const scale = persp * (1 + (fs - 1) * Math.max(0, Math.min(1, 1 - sl)));
        const x = cx + R * Math.sin(phi) * persp;
        const feet = horizon + (floor - horizon) * persp;
        const bottom = H - feet;
        const blur = sl <= 1 ? 1.8 * sl : Math.min(1.8 + (sl - 1) * 2.0, 6.2);
        let opacity = Math.max(0, Math.min(1, (Math.cos(phi) + 0.55) / 0.3));
        if (isStill && sl < 0.025) opacity = 0;
        if (x + (bodyW * scale) / 2 < -8 || x - (bodyW * scale) / 2 > W + 8) opacity = 0;

        el.style.transform = `translate3d(${x.toFixed(1)}px, ${-bottom.toFixed(1)}px, 0) translateX(-50%) scale(${scale.toFixed(4)})`;
        el.style.opacity = opacity.toFixed(3);
        el.style.zIndex = String(Math.round(scale * 1000));
        el.style.visibility = opacity < 0.01 ? 'hidden' : 'visible';
        el.style.pointerEvents = opacity < 0.5 ? 'none' : 'auto';
        const br = Math.round(blur * 10) / 10;
        if (br !== b.lastBlur) {
          b.lastBlur = br;
          el.style.filter = br > 0.05 ? `blur(${br}px)` : '';
        }
      }
    } else {
      // Classic diagonal phone line
      const ax = 0.32;
      const ay = 22;
      const sx = 0.32;
      const sy = 22;
      const sr = 0.76;
      for (const b of bodiesRef.current) {
        const el = modelRefs.current[b.index];
        if (!el) continue;
        const k = wrapMod(b.index - cur, N_BODIES);
        const x = W * (ax + sx * k);
        const bottom = ay + sy * k;
        const scale = Math.pow(sr, k);
        let opacity = k <= 3 ? Math.max(0, 1 - 0.14 * k) : Math.max(0, 0.58 * (4 - k));
        if (isStill && k < 0.04) opacity = 0;
        if (k > 3.5 || x + (bodyW * scale) / 2 < -8 || x - (bodyW * scale) / 2 > W + 8) opacity = 0;
        const blur = Math.min(0.9 * k, 3.2);
        el.style.transform = `translate3d(${x.toFixed(1)}px, ${-bottom.toFixed(1)}px, 0) translateX(-50%) scale(${scale.toFixed(4)})`;
        el.style.opacity = opacity.toFixed(3);
        el.style.zIndex = String(1000 - Math.round(10 * k));
        el.style.visibility = opacity < 0.01 ? 'hidden' : 'visible';
        el.style.pointerEvents = opacity < 0.5 ? 'none' : 'auto';
        const br = Math.round(blur * 10) / 10;
        if (br !== b.lastBlur) {
          b.lastBlur = br;
          el.style.filter = br > 0.05 ? `blur(${br}px)` : '';
        }
      }
    }
  }, []);

  const kickLoop = React.useCallback(() => {
    const st = stateRef.current;
    if (st.rafId) return;
    st.lastTime = 0;
    const tick = (now: number) => {
      const dt = st.lastTime ? Math.min(0.034, (now - st.lastTime) / 1000) : 1 / 60;
      st.lastTime = now;
      const h = dt / 3;
      for (let i = 0; i < 3; i++) {
        const acc = -SPRING_K * (st.cur - st.target) - SPRING_C * st.vel;
        st.vel += acc * h;
        st.cur += st.vel * h;
      }
      const settled = !st.dragging && Math.abs(st.cur - st.target) <= 0.012 && Math.abs(st.vel) <= 0.04;
      if (settled) {
        st.cur = st.target;
        st.vel = 0;
        st.still = true;
        setStill(true);
        renderAll();
        st.rafId = 0;
        return;
      }
      if (st.still) {
        st.still = false;
        setStill(false);
      }
      renderAll();
      st.rafId = window.requestAnimationFrame(tick);
    };
    st.rafId = window.requestAnimationFrame(tick);
  }, [renderAll]);

  const moveTo = React.useCallback(
    (nextTarget: number, silent = false) => {
      const st = stateRef.current;
      st.target = nextTarget;
      st.still = false;
      setStill(false);
      const nextIdx = wrapMod(Math.round(nextTarget), N_LOOKS);
      if (nextIdx !== st.index) {
        st.index = nextIdx;
        setActiveIndex(nextIdx);
        setHotPin(null);
        setLightboxOpen(false);
        setTickRunKey((k) => k + 1);
        if (!silent) setSweepKey((k) => k + 1);
      }
      kickLoop();
    },
    [kickLoop],
  );

  const nextLook = React.useCallback(() => moveTo(Math.round(stateRef.current.target) + 1), [moveTo]);
  const prevLook = React.useCallback(() => moveTo(Math.round(stateRef.current.target) - 1), [moveTo]);
  const goLook = React.useCallback(
    (i: number) => {
      let d = wrapMod(i - stateRef.current.index, N_LOOKS);
      if (d > 3) d -= N_LOOKS;
      moveTo(Math.round(stateRef.current.target) + d);
    },
    [moveTo],
  );

  // Measure stage & run initial entrance turn
  React.useEffect(() => {
    const stage = stageRef.current;
    if (!stage) return;
    const measure = () => {
      const rect = stage.getBoundingClientRect();
      stateRef.current.W = rect.width;
      stateRef.current.H = rect.height;
      stateRef.current.isPhone = window.innerWidth <= 900;
      renderAll();
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(stage);
    window.addEventListener('resize', measure);
    kickLoop();
    return () => {
      ro.disconnect();
      window.removeEventListener('resize', measure);
      if (stateRef.current.rafId) window.cancelAnimationFrame(stateRef.current.rafId);
    };
  }, [kickLoop, renderAll]);

  // Autoplay 5s cycle
  React.useEffect(() => {
    if (!playing || engaged || panelHover || lightboxOpen || dragging) return;
    const timer = window.setTimeout(() => {
      if (!document.hidden) nextLook();
    }, AUTO_SPEED_MS);
    return () => window.clearTimeout(timer);
  }, [playing, engaged, panelHover, lightboxOpen, dragging, activeIndex, tickRunKey, nextLook]);

  // Keyboard Escape for lightbox / bag
  React.useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (lightboxOpen) setLightboxOpen(false);
        else if (bagOpen) setBagOpen(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [lightboxOpen, bagOpen]);

  // Pointer drag / swipe handlers
  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    if ((e.target as HTMLElement).closest('button[data-rw-pin]')) return;
    const st = stateRef.current;
    st.dragStartX = e.clientX;
    st.dragStartY = e.clientY;
    st.dragTargetStart = st.target;
    st.dragPointerId = e.pointerId;
    st.dragMoved = false;
    st.samples = [{ x: e.clientX, t: performance.now() }];
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    // Update custom inertia cursor
    if (hasFinePointer && stageRef.current && cursorRef.current && e.pointerType === 'mouse') {
      const rect = stageRef.current.getBoundingClientRect();
      const cs = cursorStateRef.current;
      cs.tx = e.clientX - rect.left;
      cs.ty = e.clientY - rect.top;
      const targetEl = e.target as HTMLElement;
      cursorRef.current.classList.toggle('is-view', Boolean(targetEl.closest('[data-rw-zoom]')) && !stateRef.current.dragging);
      cursorRef.current.classList.toggle('is-link', Boolean(targetEl.closest('[data-rw-go], [data-rw-pin]')) && !stateRef.current.dragging);
      if (!cs.active) {
        cs.x = cs.tx;
        cs.y = cs.ty;
        cs.active = true;
        cursorRef.current.classList.add('is-on');
      }
      if (!cs.raf) {
        const lerpStep = () => {
          const el = cursorRef.current;
          if (!el) { cs.raf = 0; return; }
          cs.x += (cs.tx - cs.x) * 0.18;
          cs.y += (cs.ty - cs.y) * 0.18;
          el.style.transform = `translate3d(${cs.x.toFixed(1)}px, ${cs.y.toFixed(1)}px, 0)`;
          if (Math.abs(cs.tx - cs.x) > 0.25 || Math.abs(cs.ty - cs.y) > 0.25) {
            cs.raf = window.requestAnimationFrame(lerpStep);
          } else {
            cs.raf = 0;
          }
        };
        cs.raf = window.requestAnimationFrame(lerpStep);
      }
    }

    const st = stateRef.current;
    if (st.dragPointerId !== e.pointerId) return;
    if (e.pointerType === 'mouse' && e.buttons === 0) {
      st.dragPointerId = -1;
      st.dragging = false;
      setDragging(false);
      return;
    }
    const dx = e.clientX - st.dragStartX;
    const dy = e.clientY - st.dragStartY;
    if (!st.dragMoved) {
      if (Math.abs(dy) > 10 && Math.abs(dy) > Math.abs(dx)) {
        st.dragPointerId = -1;
        return;
      }
      if (Math.abs(dx) > 8 && Math.abs(dx) > 1.2 * Math.abs(dy)) {
        st.dragMoved = true;
        st.dragging = true;
        setDragging(true);
        (e.currentTarget as HTMLDivElement).setPointerCapture(e.pointerId);
      }
    }
    if (st.dragMoved) {
      const unit = st.isPhone ? Math.max(90, st.W * 0.5) : Math.max(120, st.W * 0.3);
      st.target = st.dragTargetStart - dx / unit;
      st.samples.push({ x: e.clientX, t: performance.now() });
      if (st.samples.length > 6) st.samples.shift();
      kickLoop();
    }
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    const st = stateRef.current;
    if (st.dragPointerId !== e.pointerId) return;
    st.dragPointerId = -1;
    if (!st.dragMoved) return;
    st.dragging = false;
    setDragging(false);
    st.suppressClickUntil = performance.now() + 80;
    const dx = e.clientX - st.dragStartX;
    const first = st.samples[0]!;
    const last = st.samples[st.samples.length - 1]!;
    const vx = last.t > first.t ? (last.x - first.x) / (last.t - first.t) : 0;
    const from = Math.round(st.dragTargetStart);
    const unit = st.isPhone ? Math.max(90, st.W * 0.5) : Math.max(120, st.W * 0.3);
    if (st.isPhone) {
      if (Math.abs(dx) > 30 || Math.abs(vx) > 0.3) moveTo(from + (dx > 0 ? -1 : 1));
      else moveTo(from);
    } else {
      let dest = Math.round(st.target - (vx * 160) / unit);
      if (dest === from && Math.abs(vx) > 0.3) dest = from + (vx > 0 ? -1 : 1);
      dest = Math.max(from - 2, Math.min(from + 2, dest));
      moveTo(dest);
    }
  };

  const handleWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    if (Math.abs(e.deltaX) <= Math.abs(e.deltaY)) return;
    e.preventDefault();
    const st = stateRef.current;
    const now = performance.now();
    if (now < st.wheelLockUntil) return;
    st.wheelAcc += e.deltaX;
    if (Math.abs(st.wheelAcc) > 45) {
      if (st.wheelAcc > 0) nextLook();
      else prevLook();
      st.wheelAcc = 0;
      st.wheelLockUntil = now + 520;
    }
  };

  const activeLook: RunwayLook = RUNWAY_LOOKS[activeIndex]!;

  const getSelectedOption = (piece: RunwayPiece) => selectedOpts[piece.id] ?? piece.options[0]!;

  const addPieceToBag = (look: RunwayLook, piece: RunwayPiece) => {
    const opt = getSelectedOption(piece);
    setBag((prev) => {
      const idx = prev.findIndex((b) => b.pieceId === piece.id && b.option === opt);
      const next = [...prev];
      if (idx >= 0) next[idx] = { ...next[idx]!, qty: Math.min(20, next[idx]!.qty + 1) };
      else {
        next.push({
          lookIndex: look.index,
          pieceId: piece.id,
          pieceName: piece.name,
          lookName: look.name,
          option: opt,
          points: piece.points,
          qty: 1,
        });
      }
      saveBag(next);
      return next;
    });
    setAddedIds((prev) => ({ ...prev, [piece.id]: true }));
    setOpenPickers((prev) => ({ ...prev, [piece.id]: false }));
    setEngaged(true);
    setPlaying(false);
    pushToast({ tone: 'success', title: 'Trait Saved to Loadout', message: `${piece.name} (${opt})` });
  };

  const addFullLook = (look: RunwayLook) => {
    setBag((prev) => {
      const next = [...prev];
      for (const piece of look.pieces) {
        const opt = getSelectedOption(piece);
        const idx = next.findIndex((b) => b.pieceId === piece.id && b.option === opt);
        if (idx >= 0) next[idx] = { ...next[idx]!, qty: Math.min(20, next[idx]!.qty + 1) };
        else {
          next.push({
            lookIndex: look.index,
            pieceId: piece.id,
            pieceName: piece.name,
            lookName: look.name,
            option: opt,
            points: piece.points,
            qty: 1,
          });
        }
      }
      saveBag(next);
      return next;
    });
    applyYetiArchetype(look.archetypeId, `${look.tier} · ${look.name}`);
    setEngaged(true);
    setPlaying(false);
    pushToast({ tone: 'success', title: `Equipped "${look.name}"`, message: '3 traits saved to loadout & synced to 3D Studio.' });
  };

  const totalBagCount = bag.reduce((s, e) => s + e.qty, 0);
  const totalBagPoints = bag.reduce((s, e) => s + e.points * e.qty, 0);

  return (
    <div
      ref={rootRef}
      className={`rw ${still ? 'rw--still' : ''} ${dragging ? 'is-dragging' : ''} ${hasFinePointer ? 'rw--cursor' : ''}`}
    >
      <div className="rw__grid">
        {/* LEFT STAGE COLUMN */}
        <div className="rw__left">
          <div className="rw__head">
            <div>
              <p className="mb-1 text-[10px] font-medium uppercase tracking-[0.16em] text-[#4D7EAF]">
                LOFI Yeti Lookbook · Interactive 3D Ring
              </p>
              <h2 className="rw__title">Customize Style.</h2>
              <p className="rw__sub">
                Six canonical LOFI Yetis rendered in studio depth. Drag the ring, click the front Yeti to inspect trait pins, or save a custom loadout.
              </p>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  setEngaged(true);
                  setPlaying(false);
                  setLightboxOpen(true);
                }}
                aria-label={`Inspect pins for ${activeLook.name}`}
                className="inline-flex h-9 items-center gap-1.5 rounded-full border border-[#8D959C] bg-[#EDE8DC] px-3.5 text-xs font-medium text-[#3B6794] transition hover:border-[#4D7EAF]"
              >
                <Sparkles className="h-3.5 w-3.5" />
                <span>View look</span>
              </button>
              <button
                type="button"
                onClick={() => setBagOpen(true)}
                className="inline-flex h-9 items-center gap-2 rounded-full border border-[#D4CFC2] bg-[#FFFDF7] px-3.5 text-xs font-medium text-[#1B2430] transition hover:border-[#8D959C]"
                aria-label="Open loadout bag"
              >
                <ShoppingBag className="h-3.5 w-3.5 text-[#4D7EAF]" />
                <span>Loadout</span>
                <span className="tabular-mono rounded-full bg-[#4D7EAF] px-1.5 py-0.5 text-[10px] font-semibold text-[#F7F4EC]">
                  {totalBagCount}
                </span>
              </button>
            </div>
          </div>

          <div
            ref={stageRef}
            className={`rw__stage ${sweepKey > 0 ? 'is-sweep' : ''}`}
            tabIndex={0}
            role="region"
            aria-roledescription="carousel"
            aria-label="Avatar Gallery — use arrow keys or drag to switch styles"
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onPointerCancel={handlePointerUp}
            onPointerLeave={() => {
              cursorRef.current?.classList.remove('is-on', 'is-link', 'is-view');
              cursorStateRef.current.active = false;
              if (cursorStateRef.current.raf) {
                cancelAnimationFrame(cursorStateRef.current.raf);
                cursorStateRef.current.raf = 0;
              }
            }}
            onWheel={handleWheel}
            onKeyDown={(e) => {
              if (e.key === 'ArrowRight') { e.preventDefault(); nextLook(); }
              else if (e.key === 'ArrowLeft') { e.preventDefault(); prevLook(); }
            }}
          >
            {/* 12 Queue Bodies (6 originals + 6 clones) */}
            <div className="rw__actors">
              {bodiesRef.current.map((body) => {
                const look = RUNWAY_LOOKS[body.lookIndex]!;
                return (
                  <div
                    key={body.index}
                    ref={(el) => { modelRefs.current[body.index] = el; }}
                    className="rw__model"
                    data-rw-model={body.index}
                  >
                    <span className="rw__shadow" />
                    <div className="rw__figure">
                      <div
                        className="rw__art"
                        style={{ '--rw-foot': String(footOffsets[look.index] ?? 0) } as React.CSSProperties}
                      >
                        <img
                          src={look.image640}
                          srcSet={`${look.image640} 640w, ${look.image1080} 1080w`}
                          sizes="(min-width: 1600px) 480px, (min-width: 900px) 380px, 280px"
                          alt={look.name}
                          draggable={false}
                          loading={body.index >= N_LOOKS ? 'lazy' : 'eager'}
                          className={decodedMap[look.image640] ? 'is-decoded' : ''}
                        />
                        <button
                          type="button"
                          className="rw__hit"
                          data-rw-go={body.index}
                          aria-label={`Look ${look.code}: ${look.name}`}
                          onClick={() => {
                            if (performance.now() < stateRef.current.suppressClickUntil) return;
                            const diff = wrapAngle((body.index - stateRef.current.cur) * STEP_RAD) / STEP_RAD;
                            if (Math.abs(diff) < 0.25) {
                              setEngaged(true);
                              setPlaying(false);
                              setLightboxOpen(true);
                            } else {
                              moveTo(Math.round(stateRef.current.target + diff));
                            }
                          }}
                        />
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Active Front Hero (sharp swap when settled) */}
            <div className="rw__heroes">
              {RUNWAY_LOOKS.map((look) => {
                const isOn = look.index === activeIndex;
                return (
                  <div key={look.index} className={`rw__hero ${isOn ? 'is-on' : ''}`} aria-hidden={!isOn}>
                    <span className="rw__shadow" />
                    <div className="rw__figure">
                      <div
                        className="rw__art"
                        style={{ '--rw-foot': String(footOffsets[look.index] ?? 0) } as React.CSSProperties}
                      >
                        <img
                          src={look.image640}
                          srcSet={`${look.image640} 640w, ${look.image1080} 1080w`}
                          sizes="(min-width: 1600px) 480px, (min-width: 900px) 380px, 280px"
                          alt={look.name}
                          draggable={false}
                          className={decodedMap[look.image640] ? 'is-decoded' : ''}
                        />
                        <button
                          type="button"
                          className="rw__zoom"
                          data-rw-zoom
                          tabIndex={isOn ? 0 : -1}
                          aria-label={`Zoom ${look.name}`}
                          onClick={() => {
                            if (performance.now() < stateRef.current.suppressClickUntil) return;
                            setEngaged(true);
                            setPlaying(false);
                            setLightboxOpen(true);
                          }}
                        />
                      </div>
                    </div>
                    <span className="rw__hero-label">
                      {look.code} · {look.name} · <span className="text-[#4D7EAF]">{look.tier}</span>
                    </span>
                  </div>
                );
              })}
            </div>

            {/* Soft light sweep */}
            <span className="rw__sweep" key={`sweep-${sweepKey}`} />

            {/* Custom Inertia Cursor */}
            {hasFinePointer && (
              <span ref={cursorRef} className="rw__cursor" aria-hidden="true">
                <span className="rw__cursor-in">
                  <span className="rw__cursor-label rw__cursor-drag">Drag</span>
                  <span className="rw__cursor-label rw__cursor-view">View</span>
                </span>
              </span>
            )}
          </div>

          {/* Controls Row: Prev, 01–06 Autoplay Ticks, Play/Pause, Next */}
          <div className="rw__controls">
            <button type="button" className="rw__icon" data-rw-prev onClick={prevLook} aria-label="Previous look">
              <ChevronLeft className="h-5 w-5" />
            </button>
            <div className="rw__ticks">
              {RUNWAY_LOOKS.map((look) => {
                const isCur = look.index === activeIndex;
                const isPast = look.index < activeIndex;
                const isRun = isCur && playing && !engaged && !panelHover && !lightboxOpen && !dragging;
                return (
                  <button
                    key={`${look.index}-${isRun ? tickRunKey : 's'}`}
                    type="button"
                    className={`rw__tick ${isPast ? 'is-past' : ''} ${isRun ? 'is-run' : ''}`}
                    aria-current={isCur ? 'true' : 'false'}
                    aria-label={`Look ${look.code}: ${look.name}`}
                    onClick={() => goLook(look.index)}
                  >
                    <span className="rw__tick-bar" />
                    <span className="rw__tick-label">
                      {look.code}
                      <span className="rw__tick-name">&nbsp;&nbsp;{look.name}</span>
                    </span>
                  </button>
                );
              })}
            </div>
            <button
              type="button"
              className="rw__icon"
              aria-pressed={playing && !engaged}
              aria-label={playing && !engaged ? 'Pause autoplay' : 'Play autoplay'}
              onClick={() => {
                if (!playing || engaged) {
                  setEngaged(false);
                  setPlaying(true);
                  setTickRunKey((k) => k + 1);
                } else {
                  setPlaying(false);
                }
              }}
            >
              {playing && !engaged ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4" />}
            </button>
            <button type="button" className="rw__icon" data-rw-next onClick={nextLook} aria-label="Next look">
              <ChevronRight className="h-5 w-5" />
            </button>
          </div>

          {/* View Look Lightbox Popup with 3 Numbered Pins */}
          {lightboxOpen && (
            <div
              className="rw__lb"
              role="dialog"
              aria-modal="true"
              aria-label={`Inspect ${activeLook.name}`}
              onClick={(e) => {
                if (e.target === e.currentTarget) setLightboxOpen(false);
              }}
            >
              <button
                type="button"
                onClick={() => setLightboxOpen(false)}
                aria-label="Close look inspector"
                className="absolute right-5 top-5 inline-flex h-10 w-10 items-center justify-center rounded-full border border-[#D4CFC2] bg-[#FFFDF7] text-[#1B2430] hover:border-[#4D7EAF]"
              >
                <X className="h-4 w-4" />
              </button>
              <div className="absolute left-6 top-5">
                <p className="tabular-mono text-[10px] uppercase tracking-[0.16em] text-[#4D7EAF]">
                  Look {activeLook.code} · {activeLook.statRarity}
                </p>
                <h3 className="text-xl font-medium text-[#1B2430]">{activeLook.name}</h3>
                <p className="text-xs text-[#43505C]">Tap a numbered pin to highlight its trait in the right panel.</p>
              </div>
              <div className="rw__lb-figure">
                <img
                  src={activeLook.image1080}
                  alt={activeLook.name}
                  className="h-full w-full object-contain object-bottom"
                />
                {activeLook.pieces.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    data-rw-pin={p.pinNumber}
                    data-tip={p.name}
                    aria-label={`${p.pinNumber}: ${p.name}`}
                    style={{ left: `${p.pinX}%`, top: `${p.pinY}%` }}
                    className={`rw__pin ${hotPin === p.pinNumber ? 'is-hot' : ''}`}
                    onClick={() => {
                      setHotPin(p.pinNumber);
                      setOpenPickers((prev) => ({ ...prev, [p.id]: true }));
                      setLightboxOpen(false);
                    }}
                  >
                    <span className="rw__pin-dot">{p.pinNumber}</span>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* RIGHT PANEL: "In this look" */}
        <aside
          className="rw__panel"
          onPointerEnter={(e) => e.pointerType === 'mouse' && setPanelHover(true)}
          onPointerLeave={() => setPanelHover(false)}
        >
          <div className="rw__panel-inner">
            <div className="rw__panel-head">
              <div>
                <h3 className="rw__panel-title">In this look</h3>
                <p className="mt-1 text-[11px] text-[#43505C]">{activeLook.subtitle}</p>
              </div>
              <span className="rw__label">3 traits</span>
            </div>

            <div className="rw__look-panel">
              <div className="flex items-center gap-3 border-b border-[#D4CFC2] px-[26px] py-2.5 text-[11px]">
                <span className="text-[#43505C]">Power <strong className="tabular-mono text-[#1B2430]">{activeLook.statPower}</strong></span>
                <span className="text-[#43505C]">Defense <strong className="tabular-mono text-[#1B2430]">{activeLook.statDefense}</strong></span>
                <span className="ml-auto rounded-full border border-[#8D959C] bg-[#EDE8DC] px-2 py-0.5 text-[10px] font-medium text-[#3B6794]">
                  {activeLook.tier}
                </span>
              </div>

              <ul className="rw__items" role="list">
                {activeLook.pieces.map((piece) => {
                  const isPicking = Boolean(openPickers[piece.id]);
                  const isAdded = Boolean(addedIds[piece.id]);
                  const isHot = hotPin === piece.pinNumber;
                  const currentOpt = getSelectedOption(piece);
                  return (
                    <li
                      key={piece.id}
                      className={`rw__item ${isHot ? 'is-hot' : ''} ${isPicking ? 'is-picking' : ''} ${isAdded ? 'is-added' : ''}`}
                      onPointerEnter={() => setHotPin(piece.pinNumber)}
                      onPointerLeave={() => setHotPin(null)}
                    >
                      <div className="rw__media">
                        {piece.tag && <span className="rw__tag">{piece.tag}</span>}
                        <PieceIcon kind={piece.thumbIcon} className="h-7 w-7 text-[var(--accent)]" />
                        <span className="rw__num">{piece.pinNumber}</span>
                      </div>
                      <div className="rw__info">
                        <span className="rw__type">{piece.category}</span>
                        <span className="rw__name">{piece.name}</span>
                        <span className="rw__price">{piece.points} Glacier XP · {currentOpt}</span>
                      </div>
                      <button
                        type="button"
                        className="rw__add"
                        aria-expanded={isPicking}
                        aria-label={isAdded ? `Saved: ${piece.name}` : `Configure ${piece.name}`}
                        onClick={() => {
                          setEngaged(true);
                          setPlaying(false);
                          setOpenPickers((prev) => ({ ...prev, [piece.id]: !prev[piece.id] }));
                        }}
                      >
                        {isAdded && !isPicking ? <Check className="h-4 w-4" /> : <Plus className="h-4 w-4 transition-transform" />}
                      </button>

                      {isPicking && (
                        <div className="rw__picker">
                          <p className="text-[11px] leading-snug" style={{ color: 'var(--text-secondary)' }}>{piece.description}</p>
                          <fieldset className="m-0 border-0 p-0">
                            <legend className="mb-1.5 text-[11px] font-medium" style={{ color: 'var(--text-primary)' }}>
                              {piece.optionLabel}
                            </legend>
                            <div className="flex flex-wrap gap-1.5">
                              {piece.options.map((opt) => (
                                <label key={opt} className="rw__pill">
                                  <input
                                    type="radio"
                                    name={`opt-${piece.id}`}
                                    checked={currentOpt === opt}
                                    onChange={() => {
                                      setSelectedOpts((prev) => ({ ...prev, [piece.id]: opt }));
                                      setEngaged(true);
                                      setPlaying(false);
                                    }}
                                  />
                                  <span className="rw__pill-label">{opt}</span>
                                </label>
                              ))}
                            </div>
                          </fieldset>
                          <button
                            type="button"
                            className="rw__confirm"
                            onClick={() => addPieceToBag(activeLook, piece)}
                          >
                            Save trait to loadout
                          </button>
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>

              <div className="rw__bundle">
                <div className="mb-2.5 flex items-baseline justify-between">
                  <div>
                    <p className="text-xs font-medium" style={{ color: 'var(--text-primary)' }}>Complete the look</p>
                    <p className="text-[10px]" style={{ color: 'var(--text-secondary)' }}>Bundle all 3 traits · 10% XP bonus</p>
                  </div>
                  <div className="text-right tabular-mono">
                    <s className="mr-1.5 text-[11px]" style={{ color: 'var(--text-muted)' }}>{activeLook.bundlePoints} XP</s>
                    <strong className="text-sm font-semibold" style={{ color: 'var(--accent)' }}>{activeLook.bundleDiscountedPoints} XP</strong>
                  </div>
                </div>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => addFullLook(activeLook)}
                    className="btn-primary flex-1 rounded-lg py-2.5 text-xs font-semibold transition"
                  >
                    Equip full look
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      applyYetiArchetype(activeLook.archetypeId, `${activeLook.tier} · ${activeLook.name}`);
                      if (onOpenChamber3D) {
                        onOpenChamber3D();
                      } else {
                        setDistrict('squad');
                      }
                    }}
                    className="btn-secondary rounded-lg px-3 py-2.5 text-xs font-medium transition"
                    title="View this equipped Yeti in the Debate Room"
                  >
                    Debate Room
                  </button>
                </div>
              </div>
            </div>
          </div>
        </aside>
      </div>

      {/* Loadout Shortlist Bag Dialog */}
      {bagOpen && (
        <div
          className="fixed inset-0 z-[2500] flex items-center justify-center bg-black/80 p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Saved Yeti Loadout Bag"
          onClick={() => setBagOpen(false)}
        >
          <div
            className="frost-panel-elevated animate-citadel-in w-full max-w-md rounded-xl p-5"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-3 flex items-center justify-between border-b border-[#D4CFC2] pb-3">
              <div>
                <p className="text-[10px] uppercase tracking-[0.14em] text-[#4D7EAF]">Saved Shortlist</p>
                <h3 className="text-base font-semibold text-[#1B2430]">Your Yeti Loadout ({totalBagCount})</h3>
              </div>
              <button
                type="button"
                onClick={() => setBagOpen(false)}
                aria-label="Close loadout bag"
                className="text-[#43505C] hover:text-[#1B2430]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {bag.length === 0 ? (
              <p className="py-8 text-center text-xs text-[#43505C]">
                No traits saved yet. Click <strong>+</strong> on any trait or hit <strong>Equip full look</strong>.
              </p>
            ) : (
              <>
                <div className="max-h-72 space-y-2 overflow-y-auto pr-1">
                  {bag.map((item) => (
                    <div
                      key={`${item.pieceId}-${item.option}`}
                      className="flex items-center justify-between gap-3 rounded-lg border border-[#D4CFC2] bg-[#F7F4EC] px-3 py-2.5"
                    >
                      <div className="min-w-0">
                        <p className="truncate text-xs font-medium text-[#1B2430]">{item.pieceName}</p>
                        <p className="text-[10px] text-[#43505C]">
                          {item.lookName} · {item.option} · ×{item.qty}
                        </p>
                      </div>
                      <div className="flex items-center gap-2">
                        <span className="tabular-mono text-xs text-[#3B6794]">{item.points * item.qty} XP</span>
                        <button
                          type="button"
                          aria-label={`Remove ${item.pieceName}`}
                          onClick={() => {
                            setBag((prev) => {
                              const next = prev.filter((b) => !(b.pieceId === item.pieceId && b.option === item.option));
                              saveBag(next);
                              return next;
                            });
                          }}
                          className="text-[#43505C] hover:text-[#8B3850]"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
                <div className="mt-4 flex items-center justify-between border-t border-[#D4CFC2] pt-3">
                  <span className="text-xs text-[#43505C]">Total Loadout Value</span>
                  <strong className="tabular-mono text-sm text-[#3B6794]">{totalBagPoints} XP</strong>
                </div>
                <div className="mt-3 flex gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setBag([]);
                      saveBag([]);
                    }}
                    className="rounded-lg border border-[#D4CFC2] px-3 py-2 text-xs text-[#43505C] hover:text-[#1B2430]"
                  >
                    Clear All
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const blob = new Blob([JSON.stringify(bag, null, 2)], { type: 'application/json' });
                      const url = URL.createObjectURL(blob);
                      const a = document.createElement('a');
                      a.href = url;
                      a.download = 'lofi-yeti-loadout.json';
                      a.click();
                      URL.revokeObjectURL(url);
                      pushToast({ tone: 'success', title: 'Loadout Exported', message: 'Downloaded lofi-yeti-loadout.json.' });
                    }}
                    className="gold-cta flex-1 rounded-lg py-2 text-xs font-semibold"
                  >
                    Export JSON
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
