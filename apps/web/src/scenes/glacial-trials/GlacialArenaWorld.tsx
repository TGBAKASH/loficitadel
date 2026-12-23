import React from 'react';
import { useFrame } from '@react-three/fiber';
import type * as THREE from 'three';
import { getArchetypeSpec, type YetiArchetypeId, type YetiStance } from '@lofi-citadel/shared-types';
import { CanonicalYetiAvatar, GlbModel } from '../shared/GlbAsset';
import { BurstParticles, FlowBeam } from '../shared/VfxPrimitives';
import { ArcticBackdrop } from '../sanctuary/SanctuaryWorld';
import { useCitadelStore } from '../../stores/useCitadelStore';

const STANCE_COLORS: Record<YetiStance, string> = {
  Cryo: '#38BDF8',
  Gale: '#2DD4BF',
  Tectonic: '#F59E0B',
  Aurora: '#818CF8',
};

const HEX_COORDS: Array<[number, number]> = [];
for (let q = -2; q <= 2; q += 1) {
  for (let r = -2; r <= 2; r += 1) {
    if (Math.abs(q + r) <= 2) {
      HEX_COORDS.push([q * 1.98 + r * 0.99, r * 1.72]);
    }
  }
}

/**
 * Glacial Trials 3D Elemental Duel Arena v2:
 *  - Uses the real Blender **`arena_tile_lod0.glb`** hexagonal battlefloor!
 *  - 4 sculpted elemental shrines (`cryo`/`gale`/`tectonic`/`aurora`)
 *  - Dual rigged Yetis (player wears live **Vault Trait Atelier** props!)
 *  - Animated elemental projectile **`FlowBeam`**, **`BurstParticles` shatter**, & shockwave ring!
 */
const BOSS_LADDER_IDS: YetiArchetypeId[] = [
  'cryo_crystal',
  'glitch_snowboard',
  'obsidian_magma',
  'xray_spectral',
  'paladin_gold',
];

export const GlacialArenaWorld: React.FC<{
  playerStance: YetiStance;
  clashPulse: number;
}> = ({ playerStance, clashPulse }) => {
  const waveRef = React.useRef<THREE.Mesh>(null);
  const pulseRef = React.useRef(0);
  const equippedProps = useCitadelStore((s) => s.equippedProps);
  const yetiLoadout = useCitadelStore((s) => s.yetiLoadout);
  const bossIdx = useCitadelStore((s) => s.bossLadderIndex);
  const aiStance = useCitadelStore((s) => s.activeAiStance);
  const bossSpec = getArchetypeSpec(BOSS_LADDER_IDS[bossIdx % BOSS_LADDER_IDS.length]!);

  React.useEffect(() => {
    if (clashPulse > 0) pulseRef.current = 1;
  }, [clashPulse]);

  useFrame((_state, delta) => {
    if (pulseRef.current > 0 && waveRef.current) {
      pulseRef.current = Math.max(0, pulseRef.current - delta * 1.25);
      const s = 0.5 + (1 - pulseRef.current) * 6.8;
      waveRef.current.scale.set(s, s, 1);
      const mat = waveRef.current.material as THREE.MeshStandardMaterial;
      mat.opacity = pulseRef.current * 0.9;
    }
  });

  const shrines: Array<{ elem: string; pos: [number, number, number] }> = [
    { elem: 'cryo', pos: [-5.8, 0, -4.2] },
    { elem: 'gale', pos: [5.8, 0, -4.2] },
    { elem: 'tectonic', pos: [-5.8, 0, 4.2] },
    { elem: 'aurora', pos: [5.8, 0, 4.2] },
  ];

  const accent = STANCE_COLORS[playerStance];
  const aiColor = STANCE_COLORS[aiStance];

  return (
    <group>
      <ArcticBackdrop particleCount={1100} />

      {/* Real Blender 4.2 Hexagonal Ice Battlefloor (`arena_tile_lod0.glb`) */}
      <group position={[0, -0.26, 0]}>
        {HEX_COORDS.map(([x, z], idx) => (
          <GlbModel key={idx} url="/models/arena_tile_lod0.glb" position={[x, 0, z]} scale={1.0} />
        ))}
      </group>

      {shrines.map((s) => (
        <GlbModel key={s.elem} url={`/models/arena_shrine_${s.elem}_lod0.glb`} position={s.pos} scale={0.95} />
      ))}

      {/* Dual Elemental Clash Projectiles */}
      <FlowBeam from={[-2.1, 2.0, 0]} to={[0, 2.0, 0]} arcHeight={0.55} color={accent} radius={0.055} speed={2.1} opacity={clashPulse > 0 ? 0.95 : 0.3} />
      <FlowBeam from={[2.1, 2.0, 0]} to={[0, 2.0, 0]} arcHeight={0.55} color={aiColor} radius={0.055} speed={2.1} opacity={clashPulse > 0 ? 0.95 : 0.3} />

      <BurstParticles origin={[0, 2.0, 0]} color={accent} count={95} trigger={clashPulse} speed={5.6} />

      <mesh ref={waveRef} rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.08, 0]}>
        <ringGeometry args={[0.8, 1.05, 48]} />
        <meshStandardMaterial color={accent} emissive={accent} emissiveIntensity={2.0} transparent opacity={0} />
      </mesh>

      <CanonicalYetiAvatar
        position={[-2.8, 0, 0]}
        rotation={[0, Math.PI * 0.48, 0]}
        scale={1.3}
        activeAction={clashPulse > 0 ? 'strike_combo' : 'shield_alert'}
        loadout={yetiLoadout}
        props={equippedProps}
      />
      <CanonicalYetiAvatar
        position={[2.8, 0, 0]}
        rotation={[0, -Math.PI * 0.48, 0]}
        scale={1.32}
        activeAction={clashPulse > 0 ? 'shield_alert' : bossSpec.defaultAction}
        loadout={{
          archetypeId: bossSpec.id,
          facePad: bossSpec.defaultFacePad,
          mouth: bossSpec.defaultMouth,
          eyes: bossSpec.defaultEyes,
          headGear: bossSpec.defaultHeadGear,
          backGear: bossSpec.defaultBackGear,
          aura: bossSpec.defaultAura,
          renderStyle: yetiLoadout.renderStyle,
          action: bossSpec.defaultAction,
        }}
      />

      <pointLight color={accent} intensity={4.0} distance={14} position={[-2.4, 2.8, 1.8]} />
      <pointLight color={aiColor} intensity={2.6} distance={12} position={[2.8, 2.8, 1.8]} />
    </group>
  );
};
