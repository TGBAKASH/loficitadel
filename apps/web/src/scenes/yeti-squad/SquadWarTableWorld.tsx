import React from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { SQUAD_AGENTS, type SquadAgentId } from '@lofi-citadel/shared-types';
import { GlbModel } from '../shared/GlbAsset';
import { BurstParticles, FlowBeam, WorldAnchorCallout } from '../shared/VfxPrimitives';
import { ArcticBackdrop } from '../sanctuary/SanctuaryWorld';
import { pqcLatticeShield } from '../../shaders';
import { useCitadelStore } from '../../stores/useCitadelStore';

const TRIBUNAL_STATION_DEGREES: Record<SquadAgentId, number> = {
  glacier: 126,
  archivist: 172,
  ripple: 214,
  router: 54,
  sentinel: 8,
};

function agentPos(angleDeg: number, radius = 5.4, y = 0.0): [number, number, number] {
  const rad = (angleDeg * Math.PI) / 180;
  return [Math.cos(rad) * radius, y, Math.sin(rad) * radius];
}

/**
 * YETI SQUAD — Live Autonomous 3D Mission Swarm War Table (`SquadWarTableWorld.tsx`):
 *  - Sculpted Blender **`squad_war_table_lod0.glb`** holographic command table
 *  - 5 orbiting **`squad_drone_avatar_lod0.glb`** specialists (`GLACIER`, `SENTINEL`, `ROUTER`, `ARCHIVIST`, `RIPPLE`)
 *  - Animated **`FlowBeam` hand-off energy packets** firing between exact active `@mention` agents!
 *  - Live **Verdict Core Crystal** shifting cobalt/aqua/rose (`SAFE`/`READY`/`AVOID` veto!)
 *  - `BurstParticles` flare on `SENTINEL VETO` or mission completion!
 */
export const SquadWarTableWorld: React.FC = () => {
  const mission = useCitadelStore((s) => s.squadMission);
  const playbackIdx = useCitadelStore((s) => s.squadPlaybackIndex);
  const showCallouts = useCitadelStore((s) => s.showWorldCallouts);
  const cinemaMode = useCitadelStore((s) => s.cinemaMode);
  const tamperIndex = useCitadelStore((s) => s.squadTamperIndex);

  const coreRef = React.useRef<THREE.Mesh>(null);
  const droneRefs = React.useRef<Record<string, THREE.Group | null>>({});

  const visiblePosts = mission ? mission.posts.slice(0, playbackIdx + 1) : [];
  const activePost = visiblePosts[visiblePosts.length - 1];
  const isTampered = tamperIndex !== null || mission?.integrityValid === false;
  const isVetoNow = isTampered || activePost?.kind === 'veto' || (mission?.vetoed && playbackIdx === (mission?.posts.length ?? 1) - 1);
  const coreColor = isVetoNow ? '#F43F5E' : mission?.verdict === 'SAFE' ? '#2DD4BF' : '#38BDF8';

  const shieldMat = React.useMemo(
    () =>
      new THREE.ShaderMaterial({
        vertexShader: pqcLatticeShield.VERTEX_SHADER,
        fragmentShader: pqcLatticeShield.FRAGMENT_SHADER,
        uniforms: pqcLatticeShield.createPqcLatticeUniforms({ exposure: 0.1, tamper: 0.0, opacity: 0.42 }) as unknown as Record<string, THREE.IUniform>,
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
      }),
    [],
  );

  React.useEffect(() => () => shieldMat.dispose(), [shieldMat]);

  const agentCoords = React.useMemo(() => {
    const map: Record<SquadAgentId, [number, number, number]> = {
      glacier: [0, 2.5, 0],
      sentinel: [0, 2.5, 0],
      router: [0, 2.5, 0],
      archivist: [0, 2.5, 0],
      ripple: [0, 2.5, 0],
    };
    SQUAD_AGENTS.forEach((a) => {
      map[a.id] = agentPos(TRIBUNAL_STATION_DEGREES[a.id], 5.15, 0.08);
    });
    return map;
  }, []);

  const agentStatus = React.useMemo(() => {
    const status: Record<SquadAgentId, { label: string; color: string }> = {
      glacier: { label: 'WAIT', color: '#7B95B5' },
      sentinel: { label: 'WAIT', color: '#7B95B5' },
      router: { label: 'WAIT', color: '#7B95B5' },
      archivist: { label: 'WAIT', color: '#7B95B5' },
      ripple: { label: 'WAIT', color: '#7B95B5' },
    };
    for (const p of visiblePosts) {
      if (p.kind === 'veto') status[p.from] = { label: 'VETO', color: '#F43F5E' };
      else if (p.status === 'verified') status[p.from] = { label: 'DONE', color: '#2DD4BF' };
      else if (p.status === 'needs_you') status[p.from] = { label: 'YOU', color: '#F59E0B' };
      else status[p.from] = { label: 'WORK', color: '#38BDF8' };
    }
    return status;
  }, [visiblePosts]);

  useFrame((state) => {
    const t = state.clock.elapsedTime;
    if (shieldMat.uniforms.uTime) shieldMat.uniforms.uTime.value = t;
    if (shieldMat.uniforms.uTamper) shieldMat.uniforms.uTamper.value = isTampered ? 1.0 : 0.0;
    if (shieldMat.uniforms.uExposure) shieldMat.uniforms.uExposure.value = isVetoNow && !isTampered ? 0.65 : 0.08;
    if (coreRef.current) {
      coreRef.current.rotation.y = t * 0.45;
      coreRef.current.position.y = 1.95 + Math.sin(t * 1.5) * 0.1;
    }
    SQUAD_AGENTS.forEach((a, idx) => {
      const grp = droneRefs.current[a.id];
      if (!grp) return;
      const base = agentCoords[a.id];
      const isActive = activePost?.from === a.id || activePost?.to === a.id;
      grp.position.set(base[0], base[1] + Math.sin(t * 1.4 + idx * 1.2) * (isActive ? 0.06 : 0.02), base[2]);
      grp.lookAt(0, 1.5, 0);
    });
  });

  // Active hand-off beams
  const beams: Array<{ key: string; from: [number, number, number]; to: [number, number, number]; color: string }> = [];
  if (activePost) {
    const fromSpec = SQUAD_AGENTS.find((a) => a.id === activePost.from)!;
    const fromP = agentCoords[activePost.from];
    if (activePost.to === 'all') {
      SQUAD_AGENTS.filter((a) => a.id !== activePost.from).forEach((target) => {
        beams.push({
          key: `${activePost.id}-${target.id}`,
          from: fromP,
          to: agentCoords[target.id],
          color: fromSpec.colorHex,
        });
      });
    } else if (activePost.to === 'user') {
      beams.push({ key: `${activePost.id}-core`, from: fromP, to: [0, 1.95, 0], color: coreColor });
    } else {
      beams.push({
        key: `${activePost.id}-${activePost.to}`,
        from: fromP,
        to: agentCoords[activePost.to],
        color: activePost.kind === 'veto' ? '#F43F5E' : fromSpec.colorHex,
      });
    }
  }

  return (
    <group>
      <fog attach="fog" args={['#05090F', 18, 46]} />
      <ArcticBackdrop particleCount={1200} />
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.05, 0]} receiveShadow>
        <circleGeometry args={[48, 72]} />
        <meshStandardMaterial color="#070F1B" roughness={0.86} metalness={0.12} />
      </mesh>

      {/* Monumental Glacial Noir Blender 4.2 Tribunal Chamber + Alpine Ring */}
      <GlbModel url="/models/tribunal_chamber_lod0.glb" position={[0, 0, 0]} scale={1.0} />
      <pointLight position={[0, 3.2, 0]} color={isVetoNow ? '#E04A4F' : '#F2B84B'} intensity={isVetoNow ? 26 : 16} distance={18} decay={2} />
      <pointLight position={[0, 8.5, 2.0]} color="#9FD3E5" intensity={18} distance={26} decay={2} />

      {/* Central Floating Verdict Core Crystal wrapped in compact ML-DSA-65 Integrity Lattice */}
      <mesh ref={coreRef} position={[0, 1.95, 0]} castShadow>
        <octahedronGeometry args={[0.56, 1]} />
        <meshStandardMaterial
          color={coreColor}
          emissive={coreColor}
          emissiveIntensity={isVetoNow ? 2.1 : 1.25}
          roughness={0.12}
          metalness={0.25}
          transparent
          opacity={0.92}
        />
      </mesh>
      <mesh position={[0, 1.95, 0]} material={shieldMat} userData={{ skipAO: true }}>
        <sphereGeometry args={[1.05, 28, 20]} />
      </mesh>

      <BurstParticles
        origin={[0, 1.95, 0]}
        color={coreColor}
        count={80}
        trigger={playbackIdx + (isVetoNow ? 50 : 1)}
        speed={4.5}
      />

      {/* Ambient table links + active blazing hand-off FlowBeams */}
      {SQUAD_AGENTS.map((a) => (
        <FlowBeam
          key={`idle-${a.id}`}
          from={agentCoords[a.id]}
          to={[0, 1.55, 0]}
          arcHeight={0.35}
          color={a.colorHex}
          radius={0.015}
          speed={0.4}
          opacity={0.28}
        />
      ))}
      {beams.map((b) => (
        <FlowBeam key={b.key} from={b.from} to={b.to} arcHeight={1.25} color={b.color} radius={0.048} speed={1.9} opacity={0.95} />
      ))}

      {/* 5 Distinct Sculpted Glacial Noir Specialist Agents (`tribunal_agent_*.glb`) */}
      {SQUAD_AGENTS.map((a) => {
        const isActive = activePost?.from === a.id || activePost?.to === a.id;
        const st = agentStatus[a.id];
        return (
          <group
            key={a.id}
            ref={(el) => {
              droneRefs.current[a.id] = el;
            }}
            position={agentCoords[a.id]}
          >
            <GlbModel
              url={`/models/tribunal_agent_${a.id}_lod0.glb`}
              position={[0, 0, 0]}
              scale={isActive ? 1.05 : 0.94}
            />
            <mesh position={[0, 0.04, 0]} rotation={[-Math.PI / 2, 0, 0]}>
              <ringGeometry args={[0.68, 0.84, 36]} />
              <meshStandardMaterial color={st.color} emissive={st.color} emissiveIntensity={isActive ? 2.0 : 0.65} side={THREE.DoubleSide} />
            </mesh>
            <WorldAnchorCallout
              position={[0, 2.65, 0]}
              label={a.codename}
              value={st.label}
              color={a.colorHex}
              visible={showCallouts && !cinemaMode}
            />
          </group>
        );
      })}
    </group>
  );
};
