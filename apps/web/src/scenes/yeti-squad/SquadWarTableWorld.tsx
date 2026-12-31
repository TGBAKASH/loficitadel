import React from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { SQUAD_AGENTS, type SquadAgentId } from '@lofi-citadel/shared-types';
import { GlbModel } from '../shared/GlbAsset';
import { BurstParticles, FlowBeam, WorldAnchorCallout } from '../shared/VfxPrimitives';
import { ArcticBackdrop } from '../sanctuary/SanctuaryWorld';
import { handoffRibbon, pqcLatticeShield, warTableRunes } from '../../shaders';
import { sharedQualityGovernor } from '../../engine/QualityGovernor';
import {
  ASTRA_FILL_HEX,
  ASTRA_KEY_HEX,
  ASTRA_SSS_RIM_HEX,
  createYetiOutlineMaterial,
  createYetiToonSssMaterial,
} from '../../shaders/yetiInkShader';
import { useCitadelStore } from '../../stores/useCitadelStore';

const TRIBUNAL_STATION_DEGREES: Record<SquadAgentId, number> = {
  glacier: 126,
  archivist: 172,
  ripple: 214,
  router: 54,
  sentinel: 8,
};

const AGENT_RIM_HEX: Record<SquadAgentId, string> = {
  glacier: '#4D7EAF',
  sentinel: '#B05C74',
  router: '#A5844A',
  archivist: '#766FA1',
  ripple: '#4B8E8A',
};

function agentPos(angleDeg: number, radius = 6.2, y = 0.36): [number, number, number] {
  const rad = (angleDeg * Math.PI) / 180;
  // Mirror Blender +Y -> glTF -Z so every specialist lands squarely on its alcove pedestal
  return [Math.cos(rad) * radius, y, -Math.sin(rad) * radius];
}

const sharedGltfLoader = new GLTFLoader(THREE.DefaultLoadingManager);
sharedGltfLoader.setMeshoptDecoder(MeshoptDecoder);
const specialistCache = new Map<string, Promise<GLTF | null>>();

function loadSpecialistGlb(url: string): Promise<GLTF | null> {
  let p = specialistCache.get(url);
  if (!p) {
    p = new Promise((resolve) => {
      sharedGltfLoader.load(url, resolve, undefined, () => resolve(null));
    });
    specialistCache.set(url, p);
  }
  return p;
}

export function preloadTribunalSpecialists(): void {
  SQUAD_AGENTS.forEach((a) => {
    void loadSpecialistGlb(`/models/tribunal_agent_${a.id}_lod0.glb`);
  });
}

// Kick off eager decode as soon as the 3D War Table chunk loads
preloadTribunalSpecialists();

/**
 * Astra 6 Canonical Yeti Specialist Actor (`CanonicalYetiActor`):
 *  - Applies unified inverted-hull comic ink outline (#1B2430, clamp(0.0015*d, 0.001, 0.004))
 *  - Applies 3-step half-Lambert Toon-SSS shader (0.35 / 0.65, #B05C74 rim)
 *  - Animation crossfades: 180ms idle/locomotion, 120ms alert/veto/combat
 *  - Blink pulse every 3.5–6.0s for 90ms
 *  - Clamped head/neck look-at (damp 0.12s, ±55° yaw, ±25° pitch)
 *  - Secondary spring physics (stiffness 180, damping 22)
 */
const _worldHeadTmp = new THREE.Vector3();

const CanonicalYetiActor: React.FC<{
  agentId: SquadAgentId;
  activeAction: string;
  isCombat: boolean;
  isActive: boolean;
  isVeto: boolean;
  lookTarget: [number, number, number];
  scaleBase: number;
  skipOutline?: boolean;
  hitStopUntilRef: React.MutableRefObject<number>;
}> = ({ agentId, activeAction, isCombat, isActive, isVeto, lookTarget, scaleBase, skipOutline = false, hitStopUntilRef }) => {
  const [gltf, setGltf] = React.useState<GLTF | null>(null);
  const mixerRef = React.useRef<THREE.AnimationMixer | null>(null);
  const activeClipRef = React.useRef<THREE.AnimationAction | null>(null);
  const rootRef = React.useRef<THREE.Group>(null);
  const headBoneRef = React.useRef<THREE.Bone | null>(null);
  const headRestRotRef = React.useRef<{ x: number; y: number }>({ x: 0, y: 0 });
  const eyeMatsRef = React.useRef<THREE.ShaderMaterial[]>([]);
  const blinkTimerRef = React.useRef({ nextAt: 2.4 + Math.random() * 2.5, closeUntil: 0 });
  const springRef = React.useRef({ y: 0, vy: 0, pitch: 0, yaw: 0 });
  const recoilRef = React.useRef(0);

  React.useEffect(() => {
    let alive = true;
    void loadSpecialistGlb(`/models/tribunal_agent_${agentId}_lod0.glb`).then((res) => {
      if (alive) setGltf(res);
    });
    return () => { alive = false; };
  }, [agentId]);

  React.useEffect(() => {
    if (isVeto) recoilRef.current = 0.25;
  }, [isVeto]);

  const built = React.useMemo(() => {
    if (!gltf) return null;
    const obj = cloneSkinned(gltf.scene);
    const outlineMat = createYetiOutlineMaterial();
    const toonMats: THREE.ShaderMaterial[] = [];
    const eyeMats: THREE.ShaderMaterial[] = [];
    let headBone: THREE.Bone | null = null;
    const hullAddList: Array<{ parent: THREE.Object3D; hull: THREE.Object3D }> = [];

    obj.traverse((child) => {
      if ((child as THREE.Bone).isBone && child.name.toLowerCase() === 'head') {
        headBone = child as THREE.Bone;
      }
      if (!(child as THREE.Mesh).isMesh) return;
      const mesh = child as THREE.Mesh;
      mesh.castShadow = true;
      mesh.receiveShadow = true;

      const origMat = mesh.material as THREE.MeshStandardMaterial | undefined;
      const baseColor = origMat?.color ? origMat.color.clone() : new THREE.Color('#EDF2F4');
      const isEye = /sclera|eyechill/i.test(mesh.name);
      const isEmissive = Boolean(origMat?.emissive && origMat.emissive.r + origMat.emissive.g + origMat.emissive.b > 0.2);

      const toon = createYetiToonSssMaterial({
        baseColor,
        rimColor: AGENT_RIM_HEX[agentId],
        emissiveColor: isEmissive && origMat?.emissive ? origMat.emissive : '#000000',
        emissiveStrength: isEmissive ? 0.55 : 0.0,
        isEye,
      });
      toonMats.push(toon);
      if (isEye) eyeMats.push(toon);
      mesh.material = toon;

      // Clone inverted-hull ink outline sharing skinning skeleton for skinned meshes (skip on smooth/software GL)
      if (!skipOutline) {
        if ((mesh as THREE.SkinnedMesh).isSkinnedMesh) {
          const sm = mesh as THREE.SkinnedMesh;
          const hull = new THREE.SkinnedMesh(sm.geometry, outlineMat);
          hull.bind(sm.skeleton, sm.bindMatrix);
          hull.frustumCulled = false;
          hullAddList.push({ parent: sm.parent ?? obj, hull });
        } else {
          const hull = new THREE.Mesh(mesh.geometry, outlineMat);
          hull.position.copy(mesh.position);
          hull.rotation.copy(mesh.rotation);
          hull.scale.copy(mesh.scale);
          hullAddList.push({ parent: mesh.parent ?? obj, hull });
        }
      }
    });

    for (const item of hullAddList) {
      item.parent.add(item.hull);
    }

    // Ground the rig strictly flush at local y = 0 so feet rest directly on top of the alcove pedestal
    obj.updateMatrixWorld(true);
    const bounds = new THREE.Box3().setFromObject(obj);
    if (Number.isFinite(bounds.min.y) && Math.abs(bounds.min.y) < 5) {
      obj.position.y = -bounds.min.y;
    }

    const headRestRot = headBone
      ? { x: (headBone as THREE.Bone).rotation.x, y: (headBone as THREE.Bone).rotation.y }
      : { x: 0, y: 0 };

    return { obj, outlineMat, toonMats, eyeMats, headBone, headRestRot };
  }, [gltf, agentId, skipOutline]);

  React.useEffect(() => {
    if (!built) return;
    headBoneRef.current = built.headBone;
    headRestRotRef.current = built.headRestRot;
    eyeMatsRef.current = built.eyeMats;
    return () => {
      built.outlineMat.dispose();
      built.toonMats.forEach((m) => m.dispose());
    };
  }, [built]);

  React.useEffect(() => {
    if (!gltf || !built || gltf.animations.length === 0) return;
    const mixer = mixerRef.current ?? new THREE.AnimationMixer(built.obj);
    mixerRef.current = mixer;

    const match =
      gltf.animations.find((a) => a.name.toLowerCase().includes(activeAction.toLowerCase())) ||
      gltf.animations.find((a) => a.name.toLowerCase().includes('idle')) ||
      gltf.animations[0];

    if (match) {
      const next = mixer.clipAction(match);
      const fadeSec = isCombat ? 0.12 : 0.18; // Astra 6: 120ms combat / 180ms locomotion
      if (activeClipRef.current && activeClipRef.current !== next) {
        activeClipRef.current.fadeOut(fadeSec);
      }
      next.reset().fadeIn(fadeSec).play();
      activeClipRef.current = next;
    }
  }, [gltf, built, activeAction, isCombat]);

  React.useEffect(() => () => {
    mixerRef.current?.stopAllAction();
    mixerRef.current = null;
  }, []);

  useFrame((state, rawDelta) => {
    const t = state.clock.elapsedTime;
    const nowMs = performance.now();
    // Respect Astra 6 70ms hit-stop freeze on Veto impact
    const dt = nowMs < hitStopUntilRef.current ? 0.0 : Math.min(rawDelta, 0.05);
    mixerRef.current?.update(dt);

    // Keep feet glued flush to the pedestal (no vertical hover bob); only horizontal veto recoil
    const sp = springRef.current;
    if (rootRef.current) {
      const recoilZ = recoilRef.current > 0 ? -Math.sin((recoilRef.current / 0.25) * Math.PI) * 0.18 : 0;
      if (recoilRef.current > 0) recoilRef.current = Math.max(0, recoilRef.current - rawDelta);
      rootRef.current.position.set(0, 0, recoilZ);
      rootRef.current.scale.setScalar(scaleBase * (isActive ? 1.04 : 0.96));
    }

    // Randomized blink every 3.5–6.0s for 90ms
    const bl = blinkTimerRef.current;
    if (t >= bl.nextAt) {
      bl.closeUntil = t + 0.09;
      bl.nextAt = t + 3.5 + Math.random() * 2.5;
    }
    const blinking = t < bl.closeUntil ? 1.0 : 0.0;
    for (const em of eyeMatsRef.current) {
      if (em.uniforms.uBlinkFactor) em.uniforms.uBlinkFactor.value = blinking;
    }

    // Clamped head look-at (damp 0.12s, ±55° yaw, ±25° pitch)
    if (headBoneRef.current && rootRef.current) {
      headBoneRef.current.getWorldPosition(_worldHeadTmp);
      const dx = lookTarget[0] - _worldHeadTmp.x;
      const dy = lookTarget[1] - _worldHeadTmp.y;
      const dz = lookTarget[2] - _worldHeadTmp.z;
      const maxYaw = (55 * Math.PI) / 180;
      const maxPitch = (25 * Math.PI) / 180;
      const desiredYaw = THREE.MathUtils.clamp(Math.atan2(dx, dz) * 0.15, -maxYaw, maxYaw);
      const desiredPitch = THREE.MathUtils.clamp(-Math.atan2(dy, Math.hypot(dx, dz)) * 0.35, -maxPitch, maxPitch);
      const k = 1 - Math.exp(-rawDelta / 0.12);
      sp.yaw += (desiredYaw - sp.yaw) * k;
      sp.pitch += (desiredPitch - sp.pitch) * k;
      headBoneRef.current.rotation.y = headRestRotRef.current.y + sp.yaw * 0.35;
      headBoneRef.current.rotation.x = headRestRotRef.current.x + sp.pitch * 0.35;
    }
  });

  if (!built) {
    return (
      <group>
        <mesh position={[0, 0.55, 0]}>
          <cylinderGeometry args={[0.26, 0.34, 0.9, 12]} />
          <meshStandardMaterial
            color={AGENT_RIM_HEX[agentId]}
            emissive={AGENT_RIM_HEX[agentId]}
            emissiveIntensity={0.75}
            transparent
            opacity={0.42}
            wireframe
          />
        </mesh>
      </group>
    );
  }
  return (
    <group ref={rootRef}>
      <primitive object={built.obj} />
    </group>
  );
};

/**
 * YETI SQUAD — Astra 6 Styled Tribunal Chamber & Canonical @lofitheyeti Diorama (`SquadWarTableWorld.tsx`):
 *  - Chamber colors: walls #202A36, floor #141B24, rim #4D7EAF
 *  - Lighting rig: warm key #FFE8C7 (3200K), cool fill #6F8FB5, practical #B05C74
 *  - Sentinel Veto: 70ms hit-stop, 0.18s camera shake (decay 8), 0.25s recoil
 */
/**
 * Animated 3D Liquidity & Volume Pool Pillar (`PoolLiquidityPillar`).
 * Smoothly lerps its height from 0 to target height, glows by 24h turnover ratio,
 * and syncs click selection directly with the 2D Swarm HUD card.
 */
const PoolLiquidityPillar: React.FC<{
  x: number;
  z: number;
  targetHeight: number;
  volRatio: number;
  dexId: string;
  liquidityUsd: number;
  selected: boolean;
  isTop: boolean;
  showLabel: boolean;
  onSelect: () => void;
}> = ({ x, z, targetHeight, volRatio, dexId, liquidityUsd, selected, isTop, showLabel, onSelect }) => {
  const meshRef = React.useRef<THREE.Mesh>(null);
  const currentScaleY = React.useRef(0.05);

  useFrame((_, delta) => {
    currentScaleY.current = THREE.MathUtils.lerp(currentScaleY.current, 1.0, Math.min(1, delta * 5.2));
    if (meshRef.current) {
      const h = Math.max(0.08, targetHeight * currentScaleY.current);
      meshRef.current.scale.y = currentScaleY.current;
      meshRef.current.position.y = h / 2;
    }
  });

  const color = selected ? '#F5B955' : isTop ? '#5CE1E6' : '#4D7EAF';
  const emissive = selected ? '#F5B955' : isTop ? '#22D3EE' : '#3B82F6';

  return (
    <group position={[x, 0.16, z]} onClick={(e) => { e.stopPropagation(); onSelect(); }}>
      <mesh ref={meshRef} position={[0, targetHeight / 2, 0]} castShadow>
        <boxGeometry args={[selected ? 0.46 : 0.38, targetHeight, selected ? 0.46 : 0.38]} />
        <meshStandardMaterial
          color={color}
          emissive={emissive}
          emissiveIntensity={selected ? 1.35 : 0.42 + volRatio * 0.65}
          roughness={0.2}
          metalness={0.55}
          transparent
          opacity={selected ? 0.96 : 0.85}
        />
      </mesh>
      <WorldAnchorCallout
        position={[0, targetHeight + 0.5, 0]}
        label={dexId.toUpperCase()}
        value={`$${liquidityUsd >= 1e6 ? `${(liquidityUsd / 1e6).toFixed(1)}M` : `${(liquidityUsd / 1e3).toFixed(0)}K`}`}
        color={color}
        visible={showLabel}
      />
    </group>
  );
};

/**
 * Glowing Data Packet Orb (`FlyingPacketOrb`) that physically flies along a
 * high parabolic arc between the sending Yeti and receiving Yeti/crystal core.
 */
const FlyingPacketOrb: React.FC<{
  from: [number, number, number];
  to: [number, number, number];
  color: string;
  arcHeight?: number;
  simplified?: boolean;
}> = ({ from, to, color, arcHeight = 2.4, simplified = false }) => {
  const orbRef = React.useRef<THREE.Mesh>(null);
  const haloRef = React.useRef<THREE.Mesh>(null);
  const tail1Ref = React.useRef<THREE.Mesh>(null);
  const tail2Ref = React.useRef<THREE.Mesh>(null);
  const progressRef = React.useRef(0.15);

  const curve = React.useMemo(() => {
    const p0 = new THREE.Vector3(from[0], from[1] + 1.5, from[2]);
    const p2 = new THREE.Vector3(to[0], to[1] + 1.5, to[2]);
    const mid = new THREE.Vector3().addVectors(p0, p2).multiplyScalar(0.5);
    mid.y += arcHeight;
    return new THREE.QuadraticBezierCurve3(p0, mid, p2);
  }, [from, to, arcHeight]);

  useFrame((_, delta) => {
    progressRef.current = (progressRef.current + delta * 0.92) % 1;
    const t = progressRef.current;
    const pos = curve.getPoint(t);
    const pulse = 0.88 + Math.sin(t * Math.PI) * 0.25;
    if (orbRef.current) {
      orbRef.current.position.copy(pos);
      orbRef.current.scale.setScalar(pulse);
      orbRef.current.lookAt(curve.getPoint(Math.min(1, t + 0.04)));
    }
    if (haloRef.current) {
      haloRef.current.position.copy(pos);
      haloRef.current.scale.setScalar(pulse * 1.15);
    }
    if (tail1Ref.current) {
      tail1Ref.current.position.copy(curve.getPoint(Math.max(0, t - 0.06)));
    }
    if (tail2Ref.current) {
      tail2Ref.current.position.copy(curve.getPoint(Math.max(0, t - 0.12)));
    }
  });

  return (
    <group userData={{ skipAO: true }}>
      <mesh ref={orbRef}>
        <octahedronGeometry args={[0.10, 0]} />
        <meshBasicMaterial color="#FFFFFF" />
      </mesh>
      <mesh ref={haloRef}>
        <sphereGeometry args={[0.17, 10, 10]} />
        <meshBasicMaterial color={color} transparent opacity={0.34} blending={THREE.AdditiveBlending} depthWrite={false} />
      </mesh>
      {!simplified && (
        <>
          <mesh ref={tail1Ref}>
            <sphereGeometry args={[0.065, 10, 10]} />
            <meshBasicMaterial color={color} transparent opacity={0.42} blending={THREE.AdditiveBlending} depthWrite={false} />
          </mesh>
          <mesh ref={tail2Ref}>
            <sphereGeometry args={[0.04, 8, 8]} />
            <meshBasicMaterial color={color} transparent opacity={0.24} blending={THREE.AdditiveBlending} depthWrite={false} />
          </mesh>
        </>
      )}
    </group>
  );
};

/**
 * Animated Gradient Signed-Attestation Handoff Ribbon (`GlslHandoffTube`).
 * Connects specialist positions using `handoffRibbon.glsl.ts`.
 */
const GlslHandoffTube: React.FC<{
  from: [number, number, number];
  to: [number, number, number];
  color: string;
  isVeto: boolean;
}> = ({ from, to, color, isVeto }) => {
  const geo = React.useMemo(() => {
    const p0 = new THREE.Vector3(from[0], from[1] + 1.4, from[2]);
    const p2 = new THREE.Vector3(to[0], to[1] + 1.4, to[2]);
    const mid = new THREE.Vector3().addVectors(p0, p2).multiplyScalar(0.5);
    mid.y += 1.65;
    const curve = new THREE.QuadraticBezierCurve3(p0, mid, p2);
    return new THREE.TubeGeometry(curve, 32, 0.055, 8, false);
  }, [from, to]);

  const mat = React.useMemo(
    () =>
      new THREE.ShaderMaterial({
        vertexShader: handoffRibbon.VERTEX_SHADER,
        fragmentShader: handoffRibbon.FRAGMENT_SHADER,
        uniforms: handoffRibbon.createHandoffRibbonUniforms(color) as unknown as Record<string, THREE.IUniform>,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      }),
    [color],
  );

  React.useEffect(() => () => {
    geo.dispose();
    mat.dispose();
  }, [geo, mat]);

  useFrame((state) => {
    if (mat.uniforms.uTime) mat.uniforms.uTime.value = state.clock.elapsedTime;
    if (mat.uniforms.uVeto) mat.uniforms.uVeto.value = isVeto ? 1.0 : 0.0;
  });

  return <mesh geometry={geo} material={mat} userData={{ skipAO: true }} />;
};

/**
 * Single Focused 3D Speech Pop-Up Card (`HandoffSpeechPopUp`).
 * Creates the DOM card ONCE and updates text/accent in place so switching steps
 * NEVER destroys or hides the card between frames (zero flicker even on low-FPS GPUs).
 */
const HandoffSpeechPopUp: React.FC<{
  position: [number, number, number];
  from: string;
  to: string;
  topic: string;
  detail: string;
  badge: string;
  accentColor: string;
  visible: boolean;
}> = ({ position, from, to, topic, detail, badge, accentColor, visible }) => {
  const { camera, size } = useThree();
  const anchorRef = React.useRef<THREE.Group>(null);
  const cardRef = React.useRef<HTMLDivElement | null>(null);
  const routeRef = React.useRef<HTMLSpanElement | null>(null);
  const badgeRef = React.useRef<HTMLSpanElement | null>(null);
  const titleRef = React.useRef<HTMLDivElement | null>(null);
  const subRef = React.useRef<HTMLDivElement | null>(null);
  const visibleRef = React.useRef(visible);
  const projVec = React.useMemo(() => new THREE.Vector3(), []);
  visibleRef.current = visible;

  React.useEffect(() => {
    const host = document.getElementById('citadel-callouts');
    if (!host) return;
    const card = document.createElement('div');
    card.style.position = 'absolute';
    card.style.left = '0';
    card.style.top = '0';
    card.style.zIndex = '40';
    card.style.width = '232px';
    card.style.padding = '10px 12px';
    card.style.borderRadius = '4px';
    card.style.background = 'rgba(13, 14, 16, 0.95)';
    card.style.pointerEvents = 'none';
    card.style.opacity = '0';
    card.style.willChange = 'transform, opacity';

    const header = document.createElement('div');
    header.style.display = 'flex';
    header.style.alignItems = 'center';
    header.style.justifyContent = 'space-between';
    header.style.gap = '8px';
    header.style.marginBottom = '4px';

    const route = document.createElement('span');
    route.className = 'tabular-mono';
    route.style.fontSize = '10px';
    route.style.fontWeight = '700';
    route.style.letterSpacing = '0.06em';

    const pill = document.createElement('span');
    pill.className = 'tabular-mono';
    pill.style.fontSize = '9px';
    pill.style.fontWeight = '700';
    pill.style.padding = '2px 6px';
    pill.style.borderRadius = '999px';

    header.appendChild(route);
    header.appendChild(pill);

    const title = document.createElement('div');
    title.style.fontSize = '12px';
    title.style.fontWeight = '600';
    title.style.color = '#F4F7FA';
    title.style.lineHeight = '1.3';

    const sub = document.createElement('div');
    sub.style.fontSize = '10.5px';
    sub.style.color = '#A9B6C4';
    sub.style.marginTop = '3px';
    sub.style.lineHeight = '1.35';

    card.appendChild(header);
    card.appendChild(title);
    card.appendChild(sub);

    host.appendChild(card);
    cardRef.current = card;
    routeRef.current = route;
    badgeRef.current = pill;
    titleRef.current = title;
    subRef.current = sub;
    return () => {
      card.remove();
      if (cardRef.current === card) {
        cardRef.current = null;
        routeRef.current = null;
        badgeRef.current = null;
        titleRef.current = null;
        subRef.current = null;
      }
    };
  }, []);

  React.useEffect(() => {
    const card = cardRef.current;
    const route = routeRef.current;
    const pill = badgeRef.current;
    const title = titleRef.current;
    const sub = subRef.current;
    if (!card || !route || !pill || !title || !sub) return;
    card.style.border = `1px solid ${accentColor}`;
    card.style.boxShadow = '0 10px 28px rgba(0,0,0,0.45)';
    route.style.color = accentColor;
    route.textContent = `${from.toUpperCase()} → ${to === 'all' ? 'ALL' : to.toUpperCase()}`;
    pill.style.background = `${accentColor}26`;
    pill.style.color = accentColor;
    pill.textContent = badge;
    title.textContent = topic;
    sub.textContent = detail;
  }, [from, to, topic, detail, badge, accentColor]);

  useFrame(() => {
    const el = cardRef.current;
    const anchor = anchorRef.current;
    if (!el || !anchor) return;
    if (!visibleRef.current) {
      el.style.opacity = '0';
      return;
    }
    anchor.getWorldPosition(projVec);
    projVec.project(camera);
    const inFront = projVec.z >= -1 && projVec.z <= 1;
    const rawX = (projVec.x * 0.5 + 0.5) * size.width;
    const rawY = (-projVec.y * 0.5 + 0.5) * size.height;
    let x = THREE.MathUtils.clamp(rawX, 140, Math.max(140, size.width - 140));
    const y = THREE.MathUtils.clamp(rawY, 76, Math.max(76, size.height - 150));
    // Keep speech popup cleanly clear of the top-left Swarm Verdict Card + pillar caption on desktop
    if (size.width >= 900 && x - 116 < 400 && y - 92 < 310) {
      x = Math.min(size.width - 140, Math.max(x, 520));
    }
    if (inFront) {
      el.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0) translate(-50%, -100%)`;
      el.style.opacity = '1';
    } else {
      el.style.opacity = '0';
    }
  });

  return <group ref={anchorRef} position={position} />;
};

export const SquadWarTableWorld: React.FC = () => {
  const mission = useCitadelStore((s) => s.squadMission);
  const playbackIdx = useCitadelStore((s) => s.squadPlaybackIndex);
  const showCallouts = useCitadelStore((s) => s.showWorldCallouts);
  const cinemaMode = useCitadelStore((s) => s.cinemaMode);
  const tamperIndex = useCitadelStore((s) => s.squadTamperIndex);
  const swarm = useCitadelStore((s) => s.swarmInvestigation);
  const { camera } = useThree();
  const [visibleAgents, setVisibleAgents] = React.useState(1);
  const [qTier, setQTier] = React.useState(() => sharedQualityGovernor.getConfig().resolvedTier);
  React.useEffect(() => {
    return sharedQualityGovernor.subscribe((cfg) => {
      setQTier((prev) => (prev === cfg.resolvedTier ? prev : cfg.resolvedTier));
    });
  }, []);
  const isSmooth = qTier === 'smooth' || qTier === '2d';

  // Stagger-mount the 5 specialist Yeti rigs 1 per animation frame so shader compile never stalls!
  React.useEffect(() => {
    if (visibleAgents >= SQUAD_AGENTS.length) return;
    const raf = window.requestAnimationFrame(() => {
      setVisibleAgents((n) => Math.min(SQUAD_AGENTS.length, n + 1));
    });
    return () => window.cancelAnimationFrame(raf);
  }, [visibleAgents]);

  const coreRef = React.useRef<THREE.Mesh>(null);
  const droneRefs = React.useRef<Record<string, THREE.Group | null>>({});
  const hitStopUntilRef = React.useRef(0);
  const shakeRef = React.useRef({ t: 0, active: false });
  const camBasePosRef = React.useRef(new THREE.Vector3());

  const swarmActive = swarm.status === 'running' || swarm.status === 'done';
  const activeHandoff =
    swarmActive && swarm.handoffs.length > 0 && swarm.activeHandoffIndex >= 0
      ? swarm.handoffs[Math.min(swarm.activeHandoffIndex, swarm.handoffs.length - 1)] ?? null
      : null;
  const visiblePosts = mission ? mission.posts.slice(0, playbackIdx + 1) : [];
  const activePost = visiblePosts[visiblePosts.length - 1];
  const isTampered = tamperIndex !== null || mission?.integrityValid === false;
  const isVetoNow = Boolean(
    isTampered ||
      (swarmActive && swarm.verdict === 'risk') ||
      (!swarmActive && activePost?.kind === 'veto') ||
      (!swarmActive && mission?.vetoed && playbackIdx === (mission?.posts.length ?? 1) - 1),
  );
  const coreColor = isVetoNow
    ? '#B05C74'
    : swarmActive && (swarm.verdict === 'verified' || swarm.verdict === 'tradeable')
      ? '#3DD68C'
      : swarmActive && swarm.verdict === 'caution'
        ? '#F5B955'
        : mission?.verdict === 'SAFE'
          ? '#4B8E8A'
          : '#4D7EAF';

  // Trigger Astra 6 Sentinel Veto hit-stop (70ms) + camera shake (0.18s, decay 8)
  const prevVetoRef = React.useRef(false);
  React.useEffect(() => {
    if (isVetoNow && !prevVetoRef.current) {
      hitStopUntilRef.current = performance.now() + 70;
      shakeRef.current = { t: 0.18, active: true };
      camBasePosRef.current.copy(camera.position);
    }
    prevVetoRef.current = isVetoNow;
  }, [isVetoNow, camera]);

  const shieldMat = React.useMemo(
    () =>
      new THREE.ShaderMaterial({
        vertexShader: pqcLatticeShield.VERTEX_SHADER,
        fragmentShader: pqcLatticeShield.FRAGMENT_SHADER,
        uniforms: pqcLatticeShield.createPqcLatticeUniforms({
          exposure: 0.1,
          tamper: 0.0,
          opacity: 0.42,
        }) as unknown as Record<string, THREE.IUniform>,
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
      }),
    [],
  );

  const runesMat = React.useMemo(
    () =>
      new THREE.ShaderMaterial({
        vertexShader: warTableRunes.VERTEX_SHADER,
        fragmentShader: warTableRunes.FRAGMENT_SHADER,
        uniforms: warTableRunes.createWarTableRunesUniforms() as unknown as Record<string, THREE.IUniform>,
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
      }),
    [],
  );

  React.useEffect(() => () => {
    shieldMat.dispose();
    runesMat.dispose();
  }, [shieldMat, runesMat]);

  const agentCoords = React.useMemo(() => {
    const map = {} as Record<SquadAgentId, [number, number, number]>;
    SQUAD_AGENTS.forEach((a) => {
      map[a.id] = agentPos(TRIBUNAL_STATION_DEGREES[a.id], 6.2, 0.36);
    });
    return map;
  }, []);

  const agentStatus = React.useMemo(() => {
    const status: Record<SquadAgentId, { label: string; color: string; action: string; combat: boolean }> = {
      glacier: { label: 'WAIT', color: '#5E6A75', action: 'idle_breathe', combat: false },
      sentinel: { label: 'WAIT', color: '#5E6A75', action: 'idle_breathe', combat: false },
      router: { label: 'WAIT', color: '#5E6A75', action: 'idle_breathe', combat: false },
      archivist: { label: 'WAIT', color: '#5E6A75', action: 'idle_breathe', combat: false },
      ripple: { label: 'WAIT', color: '#5E6A75', action: 'idle_breathe', combat: false },
    };
    if (swarmActive) {
      if (swarm.handoffs.length > 0 && swarm.activeHandoffIndex >= 0) {
        const upTo = swarm.handoffs.slice(0, swarm.activeHandoffIndex + 1);
        for (const ho of upTo) {
          if (ho.status === 'risk') status[ho.from] = { label: 'RISK', color: '#E06C75', action: 'shield_alert', combat: true };
          else if (ho.status === 'warn') status[ho.from] = { label: 'WARN', color: '#F5B955', action: 'meditate_think', combat: false };
          else status[ho.from] = { label: 'OK', color: '#3DD68C', action: 'grillz_flex', combat: false };
        }
        if (activeHandoff) {
          status[activeHandoff.from] = {
            label: swarm.handoffPlaying ? 'SENT' : activeHandoff.status === 'risk' ? 'RISK' : 'ACTIVE',
            color: activeHandoff.status === 'risk' ? '#E06C75' : activeHandoff.status === 'warn' ? '#F5B955' : '#5CE1E6',
            action: activeHandoff.status === 'risk' ? 'shield_alert' : 'strike_combo',
            combat: true,
          };
          if (activeHandoff.to !== 'all' && status[activeHandoff.to].label === 'WAIT') {
            status[activeHandoff.to] = { label: 'NEXT', color: '#7DD3FC', action: 'meditate_think', combat: false };
          }
        }
        return status;
      }
      for (const ev of swarm.events) {
        if (ev.status === 'risk') status[ev.agent] = { label: 'RISK', color: '#E06C75', action: 'shield_alert', combat: true };
        else if (ev.status === 'warn') status[ev.agent] = { label: 'WARN', color: '#F5B955', action: 'meditate_think', combat: false };
        else if (ev.status === 'ok') status[ev.agent] = { label: 'OK', color: '#3DD68C', action: 'grillz_flex', combat: false };
        else status[ev.agent] = { label: 'SCAN', color: '#5CE1E6', action: 'strike_combo', combat: true };
      }
      if (swarm.status === 'running' && swarm.activeAgent) {
        status[swarm.activeAgent] = { label: 'SCAN', color: '#5CE1E6', action: 'strike_combo', combat: true };
      }
      return status;
    }
    for (const p of visiblePosts) {
      if (p.kind === 'veto') status[p.from] = { label: 'VETO', color: '#B05C74', action: 'shield_alert', combat: true };
      else if (p.status === 'verified') status[p.from] = { label: 'DONE', color: '#4B8E8A', action: 'grillz_flex', combat: false };
      else if (p.status === 'needs_you') status[p.from] = { label: 'YOU', color: '#A5844A', action: 'meditate_think', combat: false };
      else status[p.from] = { label: 'WORK', color: '#4D7EAF', action: 'strike_combo', combat: true };
    }
    return status;
  }, [swarmActive, swarm.events, swarm.status, swarm.activeAgent, swarm.handoffs, swarm.activeHandoffIndex, swarm.handoffPlaying, activeHandoff, visiblePosts]);

  useFrame((state, delta) => {
    const t = state.clock.elapsedTime;
    if (shieldMat.uniforms.uTime) shieldMat.uniforms.uTime.value = t;
    if (shieldMat.uniforms.uTamper) shieldMat.uniforms.uTamper.value = isTampered ? 1.0 : 0.0;
    if (shieldMat.uniforms.uExposure) shieldMat.uniforms.uExposure.value = isVetoNow && !isTampered ? 0.65 : 0.08;
    if (runesMat.uniforms.uTime) runesMat.uniforms.uTime.value = t;
    if (runesMat.uniforms.uHealth) runesMat.uniforms.uHealth.value = isVetoNow || isTampered ? 0.15 : 1.0;
    if (runesMat.uniforms.uVetoPulse) runesMat.uniforms.uVetoPulse.value = isVetoNow ? 1.0 : 0.0;

    if (coreRef.current) {
      coreRef.current.rotation.y = t * 0.45;
      coreRef.current.position.y = 1.95 + Math.sin(t * 1.5) * 0.09;
    }

    SQUAD_AGENTS.forEach((a) => {
      const grp = droneRefs.current[a.id];
      if (!grp) return;
      const base = agentCoords[a.id];
      grp.position.set(base[0], base[1], base[2]);
      // Pure Y-axis yaw toward center crystal so bodies stay strictly upright (0° tilt)
      grp.lookAt(0, base[1], 0);
    });

    // Camera shake decay (0.18s duration, decay=8)
    const sh = shakeRef.current;
    if (sh.active) {
      sh.t -= delta;
      if (sh.t <= 0) {
        sh.active = false;
        camera.position.copy(camBasePosRef.current);
      } else {
        const strength = 0.085 * Math.exp(-8 * (0.18 - sh.t));
        camera.position.set(
          camBasePosRef.current.x + (Math.random() - 0.5) * strength,
          camBasePosRef.current.y + (Math.random() - 0.5) * strength * 0.6,
          camBasePosRef.current.z,
        );
      }
    }
  });

  const beams: Array<{ key: string; from: [number, number, number]; to: [number, number, number]; color: string }> = [];
  const packetOrbs: Array<{ key: string; from: [number, number, number]; to: [number, number, number]; color: string }> = [];
  const showPackets = swarm.status === 'running' || swarm.handoffPlaying;
  if (activeHandoff) {
    const fromP = agentCoords[activeHandoff.from];
    const hoColor =
      activeHandoff.status === 'risk'
        ? '#E06C75'
        : activeHandoff.status === 'warn'
          ? '#F5B955'
          : activeHandoff.status === 'ok'
            ? '#3DD68C'
            : '#5CE1E6';
    if (activeHandoff.to === 'all') {
      beams.push({ key: `ho-core-${activeHandoff.id}`, from: fromP, to: [0, 1.95, 0], color: hoColor });
      if (showPackets) packetOrbs.push({ key: `orb-core-${activeHandoff.id}`, from: fromP, to: [0, 1.95, 0], color: hoColor });
      SQUAD_AGENTS.filter((a) => a.id !== activeHandoff.from).forEach((t) => {
        beams.push({ key: `ho-${activeHandoff.id}-${t.id}`, from: fromP, to: agentCoords[t.id], color: hoColor });
        if (showPackets) packetOrbs.push({ key: `orb-${activeHandoff.id}-${t.id}`, from: fromP, to: agentCoords[t.id], color: hoColor });
      });
    } else {
      const toP = agentCoords[activeHandoff.to];
      beams.push({ key: `ho-${activeHandoff.id}`, from: fromP, to: toP, color: hoColor });
      if (showPackets) packetOrbs.push({ key: `orb-${activeHandoff.id}`, from: fromP, to: toP, color: hoColor });
    }
  } else if (swarmActive && swarm.activeAgent) {
    const fromP = agentCoords[swarm.activeAgent];
    beams.push({
      key: `swarm-${swarm.activeAgent}-core`,
      from: fromP,
      to: [0, 1.95, 0],
      color: swarm.verdict === 'risk' ? ASTRA_SSS_RIM_HEX : '#5CE1E6',
    });
    if (showPackets) {
      packetOrbs.push({
        key: `orb-swarm-${swarm.activeAgent}`,
        from: fromP,
        to: [0, 1.95, 0],
        color: swarm.verdict === 'risk' ? ASTRA_SSS_RIM_HEX : '#5CE1E6',
      });
    }
  } else if (activePost) {
    const fromSpec = SQUAD_AGENTS.find((a) => a.id === activePost.from) ?? SQUAD_AGENTS[0]!;
    const fromP = agentCoords[fromSpec.id] ?? [0, 1.95, 0];
    if (activePost.to === 'all') {
      SQUAD_AGENTS.filter((a) => a.id !== fromSpec.id).forEach((target) => {
        beams.push({ key: `${activePost.id}-${target.id}`, from: fromP, to: agentCoords[target.id], color: AGENT_RIM_HEX[fromSpec.id] });
      });
    } else if (activePost.to === 'user') {
      beams.push({ key: `${activePost.id}-core`, from: fromP, to: [0, 1.95, 0], color: coreColor });
    } else {
      const toCoord = agentCoords[activePost.to] ?? agentCoords.archivist;
      beams.push({
        key: `${activePost.id}-${activePost.to}`,
        from: fromP,
        to: toCoord,
        color: activePost.kind === 'veto' ? ASTRA_SSS_RIM_HEX : AGENT_RIM_HEX[fromSpec.id],
      });
    }
  }

  // Live 3D log(liquidity) & volume pillars around the central crystal (max 6 pools)
  const poolPillars = React.useMemo(() => {
    const list = swarm.pools.slice(0, 6);
    if (list.length === 0) return [];
    const maxLog = Math.max(...list.map((p) => Math.log10(Math.max(10, p.liquidityUsd))), 1);
    return list.map((p, idx) => {
      const angle = (idx / list.length) * Math.PI * 2 + Math.PI / 6;
      const radius = 3.15;
      const h = Math.max(0.45, (Math.log10(Math.max(10, p.liquidityUsd)) / maxLog) * 2.25);
      return {
        ...p,
        x: Math.cos(angle) * radius,
        z: Math.sin(angle) * radius,
        height: h,
        volRatio: Math.min(1, p.volume24hUsd / Math.max(1, p.liquidityUsd)),
      };
    });
  }, [swarm.pools]);

  return (
    <group>
      {/* Astra 6 Chamber Palette: walls #202A36, floor #141B24, rim #4D7EAF */}
      <color attach="background" args={['#202A36']} />
      <fog attach="fog" args={['#202A36', 18, 46]} />
      <ArcticBackdrop particleCount={900} />

      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.05, 0]} receiveShadow>
        <circleGeometry args={[48, 72]} />
        <meshStandardMaterial color="#141B24" roughness={0.78} metalness={0.1} />
      </mesh>

      {/* Tribunal Chamber + Astra 6 Lighting Rig (Key #FFE8C7 3200K, Fill #6F8FB5, Practical #B05C74) */}
      <GlbModel url="/models/tribunal_chamber_lod0.glb" position={[0, 0, 0]} scale={1.0} />
      <directionalLight position={[8, 12, 6]} color={ASTRA_KEY_HEX} intensity={2.4} castShadow />
      <hemisphereLight args={[ASTRA_FILL_HEX, '#141B24', 1.1]} />
      <pointLight position={[0, 3.2, 0]} color={isVetoNow ? ASTRA_SSS_RIM_HEX : ASTRA_KEY_HEX} intensity={isVetoNow ? 26 : 16} distance={18} decay={2} />
      <pointLight position={[-6, 4.2, -4]} color={ASTRA_SSS_RIM_HEX} intensity={10} distance={18} decay={2} />
      <pointLight position={[0, 8.5, 2.0]} color="#4D7EAF" intensity={18} distance={26} decay={2} />

      {/* Verdict Crystal + Integrity Lattice */}
      <mesh ref={coreRef} position={[0, 1.95, 0]} castShadow>
        <octahedronGeometry args={[0.56, 1]} />
        <meshStandardMaterial
          color={coreColor}
          emissive={coreColor}
          emissiveIntensity={isVetoNow ? 2.0 : 1.15}
          roughness={0.14}
          metalness={0.22}
          transparent
          opacity={0.92}
        />
      </mesh>
      <mesh position={[0, 1.95, 0]} material={shieldMat} userData={{ skipAO: true }}>
        <sphereGeometry args={[1.05, 28, 20]} />
      </mesh>
      <mesh position={[0, 0.14, 0]} rotation={[-Math.PI / 2, 0, 0]} material={runesMat} userData={{ skipAO: true }}>
        <planeGeometry args={[5.8, 5.8]} />
      </mesh>

      <BurstParticles origin={[0, 1.95, 0]} color={coreColor} count={isSmooth ? 18 : 70} trigger={playbackIdx + swarm.events.length + (isVetoNow ? 50 : 1)} speed={4.2} />

      {/* Live 3D Animated Liquidity & Volume Pillars around War Table */}
      {poolPillars.map((pp, i) => (
        <PoolLiquidityPillar
          key={`${pp.dexId}-${pp.pairLabel}-${i}`}
          x={pp.x}
          z={pp.z}
          targetHeight={pp.height}
          volRatio={pp.volRatio}
          dexId={pp.dexId}
          liquidityUsd={pp.liquidityUsd}
          selected={swarm.selectedPoolIndex === i}
          isTop={i === 0}
          showLabel={showCallouts && !cinemaMode && (swarm.selectedPoolIndex === i || (!activeHandoff && i === 0))}
          onSelect={() => {
            useCitadelStore.getState().setSwarmSelectedPool(
              swarm.selectedPoolIndex === i ? null : i,
            );
          }}
        />
      ))}
      {swarm.selectedPoolIndex !== null && poolPillars[swarm.selectedPoolIndex] && (
        <FlowBeam
          key={`router-to-pool-${swarm.selectedPoolIndex}`}
          from={agentCoords.router}
          to={[
            poolPillars[swarm.selectedPoolIndex]!.x,
            poolPillars[swarm.selectedPoolIndex]!.height + 0.1,
            poolPillars[swarm.selectedPoolIndex]!.z,
          ]}
          arcHeight={1.1}
          color="#F5B955"
          radius={0.045}
          speed={1.8}
          opacity={0.95}
        />
      )}

      {SQUAD_AGENTS.map((a) => (
        <FlowBeam key={`idle-${a.id}`} from={agentCoords[a.id]} to={[0, 1.55, 0]} arcHeight={0.35} color={AGENT_RIM_HEX[a.id]} radius={0.015} speed={0.4} opacity={0.3} />
      ))}
      {beams.map((b) => (
        <React.Fragment key={b.key}>
          <FlowBeam from={b.from} to={b.to} arcHeight={1.65} color={b.color} radius={0.04} speed={2.2} opacity={0.85} />
          {!isSmooth && <GlslHandoffTube from={b.from} to={b.to} color={b.color} isVeto={isVetoNow} />}
        </React.Fragment>
      ))}
      {packetOrbs.map((o) => (
        <FlyingPacketOrb key={o.key} from={o.from} to={o.to} color={o.color} arcHeight={1.95} simplified={isSmooth} />
      ))}

      {activeHandoff && (
        <HandoffSpeechPopUp
          position={[
            agentCoords[activeHandoff.from][0],
            agentCoords[activeHandoff.from][1] + 3.55,
            agentCoords[activeHandoff.from][2],
          ]}
          from={activeHandoff.from}
          to={activeHandoff.to}
          topic={activeHandoff.topic}
          detail={activeHandoff.detail}
          badge={activeHandoff.badge}
          accentColor={
            activeHandoff.status === 'risk'
              ? '#E06C75'
              : activeHandoff.status === 'warn'
                ? '#F5B955'
                : activeHandoff.status === 'ok'
                  ? '#3DD68C'
                  : '#5CE1E6'
          }
          visible={showCallouts && !cinemaMode}
        />
      )}

      {SQUAD_AGENTS.slice(0, visibleAgents).map((a) => {
        const isActive = activeHandoff
          ? activeHandoff.from === a.id
          : swarmActive
            ? swarm.activeAgent === a.id
            : activePost?.from === a.id || activePost?.to === a.id;
        const st = agentStatus[a.id];
        return (
          <group
            key={a.id}
            ref={(el) => { droneRefs.current[a.id] = el; }}
            position={agentCoords[a.id]}
          >
            {isActive && (
              <mesh position={[0, 3.2, 0]} userData={{ skipAO: true }}>
                <cylinderGeometry args={[0.18, 1.05, 6.4, 24, 1, true]} />
                <meshBasicMaterial
                  color={st.color}
                  transparent
                  opacity={0.14}
                  side={THREE.DoubleSide}
                  blending={THREE.AdditiveBlending}
                  depthWrite={false}
                />
              </mesh>
            )}
            <CanonicalYetiActor
              agentId={a.id}
              activeAction={st.action}
              isCombat={st.combat}
              isActive={isActive}
              isVeto={isVetoNow && a.id === 'sentinel'}
              lookTarget={[0, 1.95, 0]}
              scaleBase={isActive ? 1.09 : 1.0}
              skipOutline={isSmooth}
              hitStopUntilRef={hitStopUntilRef}
            />
            <mesh position={[0, 0.04, 0]} rotation={[-Math.PI / 2, 0, 0]}>
              <ringGeometry args={[isActive ? 0.72 : 0.68, isActive ? 0.96 : 0.84, 36]} />
              <meshStandardMaterial color={st.color} emissive={st.color} emissiveIntensity={isActive ? 2.4 : 0.65} side={THREE.DoubleSide} />
            </mesh>
            <WorldAnchorCallout
              position={[0, 2.75, 0]}
              label={a.codename}
              value={st.label}
              color={isActive ? st.color : AGENT_RIM_HEX[a.id]}
              visible={showCallouts && !cinemaMode && (!activeHandoff ? true : a.id === activeHandoff.to || (activeHandoff.to === 'all' && a.id === 'sentinel'))}
            />
          </group>
        );
      })}
    </group>
  );
};
