import React from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';

/**
 * Shared GPU VFX Primitives (`VfxPrimitives.tsx`):
 *  1. FlowBeam — animated glowing Bezier/arc energy & water-droplet shader tube
 *     used across Walrus DAG edges, Wellspring donation arcs, Shield call pulses,
 *     DeepBook swap flows, and YETI SQUAD agent-to-agent hand-offs!
 *  2. BurstParticles — pooled GPU shatter/spark/droplet emitter.
 *  3. WorldAnchorCallout — crisp toggleable Swiss hairline 3D-to-2D pin label.
 */

const FLOW_VERT = /* glsl */ `
precision highp float;
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

const FLOW_FRAG = /* glsl */ `
precision highp float;
uniform float uTime;
uniform vec3 uColor;
uniform float uSpeed;
uniform float uPulseCount;
uniform float uOpacity;
varying vec2 vUv;
void main() {
  float wave = fract(vUv.x * uPulseCount - uTime * uSpeed);
  float packet = smoothstep(0.0, 0.25, wave) * smoothstep(0.75, 0.25, wave);
  float base = 0.22;
  float glow = base + packet * 1.45;
  float edgeFade = smoothstep(0.0, 0.08, vUv.x) * smoothstep(1.0, 0.92, vUv.x);
  gl_FragColor = vec4(uColor * (0.8 + packet * 1.1), glow * edgeFade * uOpacity);
}
`;

export interface FlowBeamProps {
  from: [number, number, number];
  to: [number, number, number];
  arcHeight?: number;
  color?: string;
  radius?: number;
  speed?: number;
  pulseCount?: number;
  opacity?: number;
}

export const FlowBeam: React.FC<FlowBeamProps> = ({
  from,
  to,
  arcHeight = 1.2,
  color = '#38BDF8',
  radius = 0.032,
  speed = 0.9,
  pulseCount = 2.0,
  opacity = 0.9,
}) => {
  const geo = React.useMemo(() => {
    const a = new THREE.Vector3(...from);
    const b = new THREE.Vector3(...to);
    const mid = a.clone().add(b).multiplyScalar(0.5);
    mid.y += arcHeight;
    const curve = new THREE.QuadraticBezierCurve3(a, mid, b);
    return new THREE.TubeGeometry(curve, 28, radius, 8, false);
  }, [from[0], from[1], from[2], to[0], to[1], to[2], arcHeight, radius]);

  const mat = React.useMemo(
    () =>
      new THREE.ShaderMaterial({
        vertexShader: FLOW_VERT,
        fragmentShader: FLOW_FRAG,
        uniforms: {
          uTime: { value: 0 },
          uColor: { value: new THREE.Color(color) },
          uSpeed: { value: speed },
          uPulseCount: { value: pulseCount },
          uOpacity: { value: opacity },
        },
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      }),
    [color, speed, pulseCount, opacity],
  );

  React.useEffect(
    () => () => {
      geo.dispose();
      mat.dispose();
    },
    [geo, mat],
  );

  useFrame((state) => {
    if (mat.uniforms.uTime) mat.uniforms.uTime.value = state.clock.elapsedTime;
  });

  return <mesh geometry={geo} material={mat} userData={{ skipAO: true }} />;
};

export interface BurstParticlesProps {
  origin: [number, number, number];
  color?: string;
  count?: number;
  trigger: number;
  speed?: number;
  spread?: number;
  size?: number;
  gravity?: number;
}

let cachedGlowTexture: THREE.CanvasTexture | null = null;
function getRadialGlowTexture(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  if (cachedGlowTexture) return cachedGlowTexture;
  const size = 64;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.35, 'rgba(255,255,255,0.72)');
  g.addColorStop(0.7, 'rgba(255,255,255,0.18)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  cachedGlowTexture = new THREE.CanvasTexture(canvas);
  cachedGlowTexture.needsUpdate = true;
  return cachedGlowTexture;
}

export const BurstParticles: React.FC<BurstParticlesProps> = ({
  origin,
  color = '#38BDF8',
  count = 64,
  trigger,
  speed = 4.2,
  spread = 1.0,
  size = 0.14,
  gravity = 3.2,
}) => {
  const pointsRef = React.useRef<THREE.Points>(null);
  const ageRef = React.useRef(99);

  const { geo, velocities, basePos } = React.useMemo(() => {
    const g = new THREE.BufferGeometry();
    const pos = new Float32Array(count * 3);
    const vel = new Float32Array(count * 3);
    for (let i = 0; i < count; i += 1) {
      pos[i * 3] = 0;
      pos[i * 3 + 1] = 0;
      pos[i * 3 + 2] = 0;
      const theta = Math.random() * Math.PI * 2;
      const phi = Math.acos(2 * Math.random() - 1);
      const mag = (0.45 + Math.random() * 0.75) * speed;
      vel[i * 3] = Math.sin(phi) * Math.cos(theta) * mag * spread;
      vel[i * 3 + 1] = Math.abs(Math.cos(phi)) * mag * 0.9 + 1.0;
      vel[i * 3 + 2] = Math.sin(phi) * Math.sin(theta) * mag * spread;
    }
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    return { geo: g, velocities: vel, basePos: pos };
  }, [count, speed, spread]);

  const mat = React.useMemo(
    () =>
      new THREE.PointsMaterial({
        color,
        size: size * 1.65,
        map: getRadialGlowTexture() ?? undefined,
        alphaTest: 0.01,
        transparent: true,
        opacity: 0,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      }),
    [color, size],
  );

  React.useEffect(() => {
    if (trigger > 0) {
      ageRef.current = 0;
    }
  }, [trigger]);

  React.useEffect(
    () => () => {
      geo.dispose();
      mat.dispose();
    },
    [geo, mat],
  );

  useFrame((_state, delta) => {
    if (ageRef.current > 1.6) {
      if (mat.opacity !== 0) mat.opacity = 0;
      return;
    }
    ageRef.current += Math.min(delta, 0.05);
    const t = ageRef.current;
    const attr = geo.getAttribute('position') as THREE.BufferAttribute;
    const arr = attr.array as Float32Array;
    for (let i = 0; i < count; i += 1) {
      arr[i * 3] = (basePos[i * 3] ?? 0) + (velocities[i * 3] ?? 0) * t;
      arr[i * 3 + 1] = (basePos[i * 3 + 1] ?? 0) + (velocities[i * 3 + 1] ?? 0) * t - 0.5 * gravity * t * t;
      arr[i * 3 + 2] = (basePos[i * 3 + 2] ?? 0) + (velocities[i * 3 + 2] ?? 0) * t;
    }
    attr.needsUpdate = true;
    mat.opacity = Math.max(0, 1 - t / 1.4);
  });

  return <points ref={pointsRef} position={origin} geometry={geo} material={mat} userData={{ skipAO: true }} />;
};

export interface WorldAnchorCalloutProps {
  position: [number, number, number];
  label: string;
  value?: string;
  color?: string;
  visible?: boolean;
  onClick?: () => void;
}

export const WorldAnchorCallout: React.FC<WorldAnchorCalloutProps> = ({
  position,
  label,
  value,
  color = '#38BDF8',
  visible = true,
  onClick,
}) => {
  const { camera, size } = useThree();
  const anchorRef = React.useRef<THREE.Group>(null);
  const elRef = React.useRef<HTMLButtonElement | null>(null);
  const dotRef = React.useRef<HTMLSpanElement | null>(null);
  const txtRef = React.useRef<HTMLSpanElement | null>(null);
  const valRef = React.useRef<HTMLSpanElement | null>(null);
  const onClickRef = React.useRef(onClick);
  const visibleRef = React.useRef(visible);
  const projVec = React.useMemo(() => new THREE.Vector3(), []);

  onClickRef.current = onClick;
  visibleRef.current = visible;

  React.useEffect(() => {
    const host = document.getElementById('citadel-callouts');
    if (!host) return;
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className =
      'absolute left-0 top-0 flex items-center gap-1.5 whitespace-nowrap rounded-full border bg-[#05090F]/85 px-2.5 py-0.5 text-[10px] font-medium text-[#EDF4FC] shadow-lg backdrop-blur-md hover:brightness-125';
    btn.style.opacity = '0';
    btn.style.pointerEvents = 'none';
    btn.style.willChange = 'transform, opacity';

    const dot = document.createElement('span');
    dot.className = 'h-1.5 w-1.5 rounded-full';
    btn.appendChild(dot);

    const txt = document.createElement('span');
    btn.appendChild(txt);

    const val = document.createElement('span');
    val.className = 'tabular-mono opacity-85';
    btn.appendChild(val);

    btn.onclick = () => {
      onClickRef.current?.();
    };

    host.appendChild(btn);
    elRef.current = btn;
    dotRef.current = dot;
    txtRef.current = txt;
    valRef.current = val;
    return () => {
      btn.remove();
      if (elRef.current === btn) {
        elRef.current = null;
        dotRef.current = null;
        txtRef.current = null;
        valRef.current = null;
      }
    };
  }, []);

  React.useEffect(() => {
    const btn = elRef.current;
    const dot = dotRef.current;
    const txt = txtRef.current;
    const val = valRef.current;
    if (!btn || !dot || !txt || !val) return;
    btn.style.borderColor = `${color}66`;
    dot.style.backgroundColor = color;
    txt.textContent = label;
    if (value) {
      val.style.display = 'inline';
      val.style.color = color;
      val.textContent = value;
    } else {
      val.style.display = 'none';
      val.textContent = '';
    }
  }, [label, value, color]);

  useFrame(() => {
    const el = elRef.current;
    const anchor = anchorRef.current;
    if (!el || !anchor) return;
    if (!visibleRef.current) {
      el.style.opacity = '0';
      el.style.pointerEvents = 'none';
      return;
    }
    const compact = size.width < 700;
    const nextClass = compact
      ? 'absolute left-0 top-0 flex items-center gap-1 whitespace-nowrap rounded-full border bg-[#05090F]/88 px-1.5 py-0.5 text-[9px] font-medium text-[#EDF4FC] shadow-lg backdrop-blur-md hover:brightness-125'
      : 'absolute left-0 top-0 flex items-center gap-1.5 whitespace-nowrap rounded-full border bg-[#05090F]/85 px-2.5 py-0.5 text-[10px] font-medium text-[#EDF4FC] shadow-lg backdrop-blur-md hover:brightness-125';
    if (el.className !== nextClass) el.className = nextClass;
    const valEl = valRef.current;
    if (valEl) valEl.style.display = compact ? 'none' : (value ? 'inline' : 'none');
    anchor.getWorldPosition(projVec);
    projVec.project(camera);
    const inFront = projVec.z >= -1 && projVec.z <= 1;
    const halfW = Math.max(36, Math.ceil((el.offsetWidth || (compact ? 64 : 92)) / 2) + 6);
    const rightReserve = compact ? 52 : 48; // keep clear of vertical "Agents · 5" drawer tab (w-10 = 40px)
    const minX = halfW;
    const maxX = Math.max(minX, size.width - halfW - rightReserve);
    const x = THREE.MathUtils.clamp((projVec.x * 0.5 + 0.5) * size.width, minX, maxX);
    const y = THREE.MathUtils.clamp((-projVec.y * 0.5 + 0.5) * size.height, 26, Math.max(26, size.height - 64));
    const rawX = (projVec.x * 0.5 + 0.5) * size.width;
    const rawY = (-projVec.y * 0.5 + 0.5) * size.height;
    const inBounds = rawX >= -60 && rawX <= size.width + 60 && rawY >= -30 && rawY <= size.height + 30;
    if (inFront && inBounds) {
      el.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0) translate(-50%, -50%)`;
      el.style.opacity = '1';
      el.style.pointerEvents = onClickRef.current ? 'auto' : 'none';
    } else {
      el.style.opacity = '0';
      el.style.pointerEvents = 'none';
    }
  });

  return <group ref={anchorRef} position={position} />;
};
