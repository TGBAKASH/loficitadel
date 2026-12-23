import React from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import type { CitadelDistrictId } from '@lofi-citadel/shared-types';
import { auroraRibbons, curlSnowParticles, beerLambertIce, pqcLatticeShield } from '../../shaders';
import { CanonicalYetiAvatar, GlbModel } from '../shared/GlbAsset';
import { FlowBeam, WorldAnchorCallout } from '../shared/VfxPrimitives';
import { MountainFortress } from './MountainFortress';
import { useCitadelStore } from '../../stores/useCitadelStore';

/**
 * Shared Arctic Atmosphere: procedural muted cobalt-teal aurora curtains +
 * GPU-advected curl-noise snowfield particles.
 */
export const ArcticBackdrop: React.FC<{ particleCount?: number }> = ({ particleCount = 1600 }) => {
  const auroraMat = React.useMemo(
    () =>
      new THREE.ShaderMaterial({
        vertexShader: auroraRibbons.VERTEX_SHADER,
        fragmentShader: auroraRibbons.FRAGMENT_SHADER,
        uniforms: auroraRibbons.createAuroraRibbonsUniforms() as unknown as Record<string, THREE.IUniform>,
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
      }),
    [],
  );

  const snowGeo = React.useMemo(() => {
    const geo = new THREE.BufferGeometry();
    const pos = new Float32Array(particleCount * 3);
    const seed = new Float32Array(particleCount);
    const scale = new Float32Array(particleCount);
    for (let i = 0; i < particleCount; i += 1) {
      pos[i * 3] = (Math.random() - 0.5) * 44;
      pos[i * 3 + 1] = Math.random() * 20;
      pos[i * 3 + 2] = (Math.random() - 0.5) * 44;
      seed[i] = Math.random();
      scale[i] = 0.65 + Math.random() * 1.1;
    }
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('aSeed', new THREE.BufferAttribute(seed, 1));
    geo.setAttribute('aScale', new THREE.BufferAttribute(scale, 1));
    return geo;
  }, [particleCount]);

  const snowMat = React.useMemo(
    () =>
      new THREE.ShaderMaterial({
        vertexShader: curlSnowParticles.VERTEX_SHADER,
        fragmentShader: curlSnowParticles.FRAGMENT_SHADER,
        uniforms: curlSnowParticles.createCurlSnowUniforms([44, 20, 44]) as unknown as Record<string, THREE.IUniform>,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      }),
    [],
  );

  React.useEffect(
    () => () => {
      auroraMat.dispose();
      snowGeo.dispose();
      snowMat.dispose();
    },
    [auroraMat, snowGeo, snowMat],
  );

  useFrame((state) => {
    const t = state.clock.elapsedTime;
    if (auroraMat.uniforms.uTime) auroraMat.uniforms.uTime.value = t;
    if (snowMat.uniforms.uTime) snowMat.uniforms.uTime.value = t;
  });

  return (
    <group userData={{ skipAO: true }}>
      <mesh position={[0, 12, -26]} scale={[1.4, 1.0, 1.0]}>
        <planeGeometry args={[52, 18, 48, 12]} />
        <primitive object={auroraMat} attach="material" />
      </mesh>
      {particleCount > 0 && <points geometry={snowGeo} material={snowMat} />}
    </group>
  );
};

/**
 * Grand Glacial Sanctuary World (Pure Cobalt/Aqua/Gold — zero neon pink!):
 * Syncs the hero Yeti's equipped props from Holo-Vault Trait Atelier +
 * animated FlowBeam conduits to all 5 clickable districts + diegetic pins!
 */
export const SanctuaryWorld: React.FC<{
  onSelectDistrict?: (id: CitadelDistrictId) => void;
}> = ({ onSelectDistrict }) => {
  const crystalRef = React.useRef<THREE.Mesh>(null);
  const equippedProps = useCitadelStore((s) => s.equippedProps);
  const yetiLoadout = useCitadelStore((s) => s.yetiLoadout);
  const showCallouts = useCitadelStore((s) => s.showWorldCallouts);
  const cinemaMode = useCitadelStore((s) => s.cinemaMode);
  const exposureScore = useCitadelStore((s) => s.quantumExposureScore);
  const pqcPosture = useCitadelStore((s) => s.pqcPosture);
  const circuitBreakerPaused = useCitadelStore((s) => s.circuitBreakerPaused);
  const entranceProgress = useCitadelStore((s) => s.entranceProgress);
  const iceMat = React.useMemo(
    () =>
      new THREE.ShaderMaterial({
        vertexShader: beerLambertIce.VERTEX_SHADER,
        fragmentShader: beerLambertIce.FRAGMENT_SHADER,
        uniforms: beerLambertIce.createBeerLambertIceUniforms() as unknown as Record<string, THREE.IUniform>,
        transparent: true,
      }),
    [],
  );

  const latticeMat = React.useMemo(
    () =>
      new THREE.ShaderMaterial({
        vertexShader: pqcLatticeShield.VERTEX_SHADER,
        fragmentShader: pqcLatticeShield.FRAGMENT_SHADER,
        uniforms: pqcLatticeShield.createPqcLatticeUniforms({ exposure: 0.25, opacity: 0.22 }) as unknown as Record<string, THREE.IUniform>,
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
      }),
    [],
  );

  React.useEffect(() => () => {
    iceMat.dispose();
    latticeMat.dispose();
  }, [iceMat, latticeMat]);

  useFrame((state) => {
    const t = state.clock.elapsedTime;
    if (iceMat.uniforms.uTime) iceMat.uniforms.uTime.value = t;
    if (latticeMat.uniforms.uTime) latticeMat.uniforms.uTime.value = t;
    if (latticeMat.uniforms.uExposure) {
      latticeMat.uniforms.uExposure.value = circuitBreakerPaused ? 0.95 : pqcPosture === 'classical' ? exposureScore / 100 : 0.05;
    }
    if (latticeMat.uniforms.uTamper) {
      latticeMat.uniforms.uTamper.value = circuitBreakerPaused ? 0.85 : 0.0;
    }
    if (crystalRef.current) {
      crystalRef.current.rotation.y = t * 0.35;
      crystalRef.current.position.y = 4.65 + Math.sin(t * 1.4) * 0.16;
    }
  });

  const { size } = useThree();
  const isPortrait = size.width / Math.max(1, size.height) < 0.85;
  const xScale = isPortrait ? 0.42 : 1.0;

  const beacons: Array<{ id: CitadelDistrictId; label: string; pos: [number, number, number]; color: string }> = [
    { id: 'walrus', label: 'Walrus', pos: [7.4 * xScale, isPortrait ? 2.5 : 1.9, 2.2], color: '#38BDF8' },
    { id: 'squad', label: 'Yeti Squad', pos: [isPortrait ? -7.2 * xScale : -4.2, isPortrait ? 2.5 : 2.15, isPortrait ? 2.2 : 3.2], color: '#38BDF8' },
    { id: 'deepbook', label: 'DeepBook', pos: [5.4 * xScale, isPortrait ? 3.2 : 1.9, -6.5], color: '#2DD4BF' },
    { id: 'shield', label: 'Yeti Shield', pos: [-5.4 * xScale, isPortrait ? 3.2 : 1.9, -6.5], color: '#F59E0B' },
    { id: 'wellspring', label: 'Wellspring', pos: [0, isPortrait ? 4.3 : 3.35, -8.5], color: '#2DD4BF' },
  ];

  return (
    <group>
      <fog attach="fog" args={['#05090F', 24, 68]} />
      <ArcticBackdrop particleCount={1700} />

      <MountainFortress
        entranceProgress={entranceProgress}
        circuitBreakerPaused={circuitBreakerPaused}
      />

      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.05, 0]} receiveShadow>
        <circleGeometry args={[56, 72]} />
        <meshStandardMaterial color="#091321" roughness={0.86} metalness={0.08} />
      </mesh>

      <GlbModel url="/models/citadel_sanctuary_lod0.glb" position={[0, 0, 0]} scale={0.9} />

      {/* AEGIS-Q Live Quantum Lattice Dome reactive to wallet exposure posture */}
      <GlbModel url="/models/aegis_lattice_dome_lod0.glb" position={[0, 0.1, 0]} scale={1.55} />
      <mesh position={[0, 1.5, 0]} material={latticeMat} userData={{ skipAO: true }}>
        <sphereGeometry args={[8.1, 40, 28, 0, Math.PI * 2, 0, Math.PI * 0.56]} />
      </mesh>

      {/* Hero Canonical Lofi Yeti mirroring live Vault Archetype, Face Pad & Grillz */}
      <CanonicalYetiAvatar
        position={[0, 0.65, 2.8]}
        rotation={[0, 0.12, 0]}
        scale={1.34}
        loadout={yetiLoadout}
        props={equippedProps}
      />

      {/* Ambient Lofi Merch Crowd Guardians (Blue / Pink / Purple pads — low-poly lod2!) */}
      <CanonicalYetiAvatar
        position={[-5.4, 0.0, 4.6]}
        rotation={[0, 0.55, 0]}
        scale={0.86}
        lod="lod2"
        showAura={false}
        loadout={{
          archetypeId: 'classic_dp',
          facePad: 'pink',
          mouth: 'smirk_chill',
          eyes: 'chill_oval',
          headGear: 'headphones_vibe',
          backGear: 'walrus_tee',
          aura: 'none',
          renderStyle: yetiLoadout.renderStyle,
          action: 'idle_breathe',
        }}
      />
      <CanonicalYetiAvatar
        position={[5.6, 0.0, 4.4]}
        rotation={[0, -0.58, 0]}
        scale={0.86}
        lod="lod2"
        showAura={false}
        loadout={{
          archetypeId: 'glitch_snowboard',
          facePad: 'cyan',
          mouth: 'zipper',
          eyes: 'matrix_shades',
          headGear: 'horns_only',
          backGear: 'lofi_snowboard',
          aura: 'none',
          renderStyle: yetiLoadout.renderStyle,
          action: 'snowboard_stance',
        }}
      />
      <CanonicalYetiAvatar
        position={[-3.6, 0.0, -3.9]}
        rotation={[0, 0.35, 0]}
        scale={0.78}
        lod="lod2"
        showAura={false}
        loadout={{
          archetypeId: 'classic_dp',
          facePad: 'purple',
          mouth: 'diamond_grillz',
          eyes: 'chill_oval',
          headGear: 'horns_only',
          backGear: 'none',
          aura: 'none',
          renderStyle: yetiLoadout.renderStyle,
          action: 'grillz_flex',
        }}
      />

      <mesh ref={crystalRef} position={[0, 4.65, 0]} material={iceMat} castShadow>
        <octahedronGeometry args={[1.15, 1]} />
      </mesh>

      {beacons.map((b) => (
        <group key={b.id}>
          <FlowBeam
            from={[0, 4.3, 0]}
            to={b.pos}
            arcHeight={1.1}
            color={b.color}
            radius={0.024}
            speed={0.65}
            opacity={0.55}
          />
          <group
            position={b.pos}
            onClick={() => onSelectDistrict?.(b.id)}
            onPointerOver={() => { document.body.style.cursor = 'pointer'; }}
            onPointerOut={() => { document.body.style.cursor = 'default'; }}
          >
            <mesh>
              <octahedronGeometry args={[0.4, 0]} />
              <meshStandardMaterial color={b.color} emissive={b.color} emissiveIntensity={1.65} roughness={0.18} metalness={0.25} />
            </mesh>
            <WorldAnchorCallout
              position={[0, 0.95, 0]}
              label={b.label}
              color={b.color}
              visible={showCallouts && !cinemaMode}
              onClick={() => onSelectDistrict?.(b.id)}
            />
          </group>
        </group>
      ))}
    </group>
  );
};
