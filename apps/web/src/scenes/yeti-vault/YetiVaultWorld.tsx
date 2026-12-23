import React from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { computeLegendsXp } from '@lofi-citadel/sui-engine';
import { getArchetypeSpec } from '@lofi-citadel/shared-types';
import { CanonicalYetiAvatar, GlbModel } from '../shared/GlbAsset';
import { BurstParticles } from '../shared/VfxPrimitives';
import { ArcticBackdrop } from '../sanctuary/SanctuaryWorld';
import { beerLambertIce } from '../../shaders';
import { computeLevelFromXp } from '../../lib/missionEngine';
import { useCitadelStore } from '../../stores/useCitadelStore';
import { useMissionStore } from '../../stores/useMissionStore';

/**
 * Mystic Yetis Holo-Vault 3D World v3 (Canonical `@lofitheyeti` + TradePort):
 *  - Hero **CanonicalYetiAvatar** mirroring all 12 archetypes & 10 real TradePort trait slots!
 *  - 3D **Frozen → Thaw Reveal Monolith** encasing the Yeti until thawed!
 *  - Rotating **Dynamic `YetiPass` 3D slab** engraved with real archetype, XP, water & lore rank!
 */
export const YetiVaultWorld: React.FC<{ activeTier?: 'og' | 'sage' | 'legend' | 'mystic' }> = ({
  activeTier = 'mystic',
}) => {
  const passRef = React.useRef<THREE.Group>(null);
  const iceShellRef = React.useRef<THREE.Mesh>(null);
  const yetiLoadout = useCitadelStore((s) => s.yetiLoadout);
  const equippedProps = useCitadelStore((s) => s.equippedProps);
  const vaultThawed = useCitadelStore((s) => s.vaultThawed);
  const vaultThawSeed = useCitadelStore((s) => s.vaultThawSeed);
  const persona = useCitadelStore((s) => s.persona);
  const xpBonus = useCitadelStore((s) => s.xpBonus);
  const missionXp = useMissionStore((s) => s.profile.totalXp);
  const waterLiters = useCitadelStore((s) => s.cumulativeWaterLiters);
  const artifacts = useCitadelStore((s) => s.artifacts);
  const streakDays = useCitadelStore((s) => s.streakDays);

  const arch = React.useMemo(() => getArchetypeSpec(yetiLoadout.archetypeId), [yetiLoadout.archetypeId]);

  const iceMat = React.useMemo(
    () =>
      new THREE.ShaderMaterial({
        vertexShader: beerLambertIce.VERTEX_SHADER,
        fragmentShader: beerLambertIce.FRAGMENT_SHADER,
        uniforms: beerLambertIce.createBeerLambertIceUniforms() as unknown as Record<string, THREE.IUniform>,
        transparent: true,
        depthWrite: false,
      }),
    [],
  );

  React.useEffect(() => () => iceMat.dispose(), [iceMat]);

  const totalXp =
    computeLegendsXp({
      lofiBalance: persona.lofiBalance,
      mysticTiers: persona.mysticCount > 0 ? ['Tier 1', 'Tier 2'] : [],
      donatedSui: persona.donatedSui,
      auditsPinned: artifacts.filter((a) => a.kind === 'audit').length,
      walrusPins: artifacts.length,
      trialsWon: 4,
    }) + xpBonus;
  const missionRank = React.useMemo(() => computeLevelFromXp(missionXp), [missionXp]);

  const passTexture = React.useMemo(() => {
    const canvas = document.createElement('canvas');
    canvas.width = 512;
    canvas.height = 768;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.fillStyle = '#07111F';
      ctx.fillRect(0, 0, 512, 768);
      ctx.strokeStyle = '#38BDF8';
      ctx.lineWidth = 10;
      ctx.strokeRect(20, 20, 472, 728);
      ctx.strokeStyle = '#F59E0B';
      ctx.lineWidth = 3;
      ctx.strokeRect(36, 36, 440, 696);

      ctx.fillStyle = '#38BDF8';
      ctx.font = 'bold 24px monospace';
      ctx.fillText('LOFI CITADEL · YETIPASS', 54, 96);
      ctx.fillStyle = '#EDF4FC';
      ctx.font = 'bold 48px sans-serif';
      ctx.fillText(persona.suins, 54, 174);

      ctx.fillStyle = '#7DD3FC';
      ctx.font = 'bold 22px monospace';
      ctx.fillText(arch.name.toUpperCase(), 54, 222);

      ctx.fillStyle = '#F59E0B';
      ctx.font = 'bold 34px monospace';
      ctx.fillText(`${totalXp.toLocaleString()} XP`, 54, 286);

      ctx.fillStyle = '#2DD4BF';
      ctx.font = 'bold 26px monospace';
      ctx.fillText(`WATER: ${waterLiters.toLocaleString()} L`, 54, 360);
      ctx.fillStyle = '#7B95B5';
      ctx.font = '24px monospace';
      ctx.fillText(`CRYSTALS: ${artifacts.length}`, 54, 412);
      ctx.fillText(`STREAK: ${streakDays} DAYS`, 54, 462);
      ctx.fillStyle = '#EDF4FC';
      ctx.font = 'bold 22px monospace';
      ctx.fillText(
        `LVL ${missionRank.level} · ${missionRank.title.toUpperCase()}`,
        54,
        548,
      );
      ctx.fillStyle = '#38BDF8';
      ctx.font = '18px monospace';
      ctx.fillText(`NFT: ${arch.tier.toUpperCase()} · ${yetiLoadout.renderStyle.toUpperCase()}`, 54, 678);
    }
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.needsUpdate = true;
    return tex;
  }, [persona.suins, totalXp, waterLiters, artifacts.length, streakDays, arch.name, arch.tier, yetiLoadout.renderStyle, missionRank.level, missionRank.title]);

  React.useEffect(() => () => passTexture.dispose(), [passTexture]);

  useFrame((state) => {
    const t = state.clock.elapsedTime;
    if (iceMat.uniforms.uTime) iceMat.uniforms.uTime.value = t;
    if (passRef.current) {
      passRef.current.rotation.y = Math.sin(t * 0.65) * 0.34;
      passRef.current.position.y = 2.65 + Math.sin(t * 1.3) * 0.14;
    }
    if (iceShellRef.current) {
      iceShellRef.current.rotation.y = t * 0.25;
    }
  });

  const tiers: Array<{ key: 'og' | 'sage' | 'legend' | 'mystic'; pos: [number, number, number]; color: string }> = [
    { key: 'og', pos: [-5.2, 0, -2.6], color: '#38BDF8' },
    { key: 'sage', pos: [-2.0, 0, -3.5], color: '#2DD4BF' },
    { key: 'legend', pos: [2.0, 0, -3.5], color: '#818CF8' },
    { key: 'mystic', pos: [5.2, 0, -2.6], color: '#F59E0B' },
  ];

  return (
    <group>
      <fog attach="fog" args={['#05090F', 18, 44]} />
      <ArcticBackdrop particleCount={850} />
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.05, 0]} receiveShadow>
        <circleGeometry args={[46, 72]} />
        <meshStandardMaterial color="#070E18" roughness={0.82} metalness={0.18} />
      </mesh>

      {/* Vaulted Museum Gallery Colonnade & Golden Cornice Ring */}
      <group position={[0, 0, -1.2]}>
        {[-7.2, -3.9, 0, 3.9, 7.2].map((px, i) => (
          <group key={px} position={[px, 0, -5.8 - Math.abs(px) * 0.08]}>
            <mesh position={[0, 3.4, 0]}>
              <cylinderGeometry args={[0.32, 0.42, 6.8, 8]} />
              <meshStandardMaterial color="#0D1829" roughness={0.44} metalness={0.55} />
            </mesh>
            <mesh position={[0, 3.2, 0.36]}>
              <boxGeometry args={[0.08, 5.4, 0.06]} />
              <meshStandardMaterial color={i === 2 ? '#F59E0B' : '#38BDF8'} emissive={i === 2 ? '#F59E0B' : '#38BDF8'} emissiveIntensity={1.25} />
            </mesh>
          </group>
        ))}
        <mesh position={[0, 6.85, -6.1]}>
          <boxGeometry args={[16.8, 0.42, 1.0]} />
          <meshStandardMaterial color="#102036" roughness={0.4} metalness={0.62} />
        </mesh>
        <mesh position={[0, 6.58, -5.58]}>
          <boxGeometry args={[16.2, 0.08, 0.08]} />
          <meshStandardMaterial color="#F59E0B" emissive="#F59E0B" emissiveIntensity={1.4} />
        </mesh>
        <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.01, -0.4]}>
          <ringGeometry args={[6.4, 6.85, 64]} />
          <meshStandardMaterial color="#F59E0B" emissive="#F59E0B" emissiveIntensity={0.45} roughness={0.35} metalness={0.7} />
        </mesh>
      </group>

      {tiers.map((t) => (
        <group key={t.key} position={t.pos} scale={t.key === activeTier ? 0.88 : 0.76}>
          <GlbModel url={`/models/yeti_pedestal_${t.key}_lod0.glb`} accentOverride={t.color} />
          <pointLight color={t.color} intensity={t.key === activeTier ? 2.8 : 1.0} distance={7} position={[0, 1.8, 0]} />
        </group>
      ))}

      {/* Clean Hero Pedestal grounding the Canonical Yeti Avatar */}
      <GlbModel url="/models/yeti_pedestal_og_lod0.glb" position={[0, 0, 0.8]} scale={1.12} accentOverride={arch.accentHex} />
      <CanonicalYetiAvatar
        position={[0, 0.62, 0.8]}
        scale={1.34}
        loadout={yetiLoadout}
        props={equippedProps}
      />

      {/* 3D Frozen Reveal Ice Monolith hiding silhouette until user triggers Thaw & Reveal! */}
      {!vaultThawed && (
        <mesh ref={iceShellRef} position={[0, 2.55, 0.8]} material={iceMat} userData={{ skipAO: true }}>
          <octahedronGeometry args={[2.55, 1]} />
        </mesh>
      )}

      <BurstParticles
        origin={[0, 2.65, 0.8]}
        color={vaultThawed ? arch.accentHex : '#7DD3FC'}
        count={72}
        trigger={xpBonus + (vaultThawed ? vaultThawSeed.length * 13 : 0)}
        speed={4.2}
      />

      {/* Floating Engraved Dynamic YetiPass 3D Slab */}
      <group ref={passRef} position={[4.1, 2.35, 0.9]} scale={0.76}>
        <GlbModel url="/models/yetipass_slab_lod0.glb" />
        <mesh position={[0, 1.25, 0.11]}>
          <planeGeometry args={[1.38, 2.04]} />
          <meshStandardMaterial map={passTexture} emissiveMap={passTexture} emissive="#FFFFFF" emissiveIntensity={0.28} roughness={0.25} />
        </mesh>
      </group>
    </group>
  );
};
