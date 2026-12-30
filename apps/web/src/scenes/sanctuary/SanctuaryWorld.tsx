import React from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import type { CitadelDistrictId } from '@lofi-citadel/shared-types';
import { beerLambertIce, auroraRibbons, curlSnowParticles } from '../../shaders';
import { CanonicalYetiAvatar, GlbModel } from '../shared/GlbAsset';
import { FlowBeam, WorldAnchorCallout } from '../shared/VfxPrimitives';
import { MountainFortress } from './MountainFortress';
import { sharedQualityGovernor } from '../../engine/QualityGovernor';
import { useCitadelStore } from '../../stores/useCitadelStore';

/**
 * Shared Arctic Atmosphere: procedural muted cobalt-teal aurora curtains +
 * GPU-advected curl-noise snowfield particles.
 */
export const ArcticBackdrop: React.FC<{ particleCount?: number }> = ({ particleCount = 1600 }) => {
  const [qTier, setQTier] = React.useState(() => sharedQualityGovernor.getConfig().resolvedTier);
  React.useEffect(() => {
    return sharedQualityGovernor.subscribe((cfg) => {
      setQTier((prev) => (prev === cfg.resolvedTier ? prev : cfg.resolvedTier));
    });
  }, []);

  const effectiveParticles =
    qTier === '2d'
      ? 0
      : qTier === 'smooth'
        ? Math.min(particleCount, 200)
        : qTier === 'balanced'
          ? Math.round(particleCount * 0.55)
          : particleCount;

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

  React.useEffect(() => {
    snowGeo.setDrawRange(0, Math.min(particleCount, effectiveParticles));
  }, [snowGeo, particleCount, effectiveParticles]);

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
      {effectiveParticles > 0 && <points geometry={snowGeo} material={snowMat} />}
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
  const circuitBreakerPaused = useCitadelStore((s) => s.circuitBreakerPaused);
  const entranceActive = useCitadelStore((s) => s.entranceActive);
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

  React.useEffect(() => () => {
    iceMat.dispose();
  }, [iceMat]);

  useFrame((state) => {
    const t = state.clock.elapsedTime;
    if (iceMat.uniforms.uTime) iceMat.uniforms.uTime.value = t;
    if (crystalRef.current) {
      crystalRef.current.rotation.y = t * 0.35;
      crystalRef.current.position.y = 6.1 + Math.sin(t * 1.4) * 0.14;
    }
  });

  const { size } = useThree();
  const isPortrait = size.width / Math.max(1, size.height) < 0.85;
  const xScale = isPortrait ? 0.42 : 1.0;

  const beacons: Array<{ id: CitadelDistrictId; label: string; pos: [number, number, number]; color: string }> = [
    { id: 'walrus', label: 'Walrus', pos: [7.4 * xScale, isPortrait ? 2.5 : 1.9, 2.2], color: '#38BDF8' },
    { id: 'squad', label: 'Yeti Squad', pos: [isPortrait ? -7.2 * xScale : -4.2, isPortrait ? 2.5 : 2.15, isPortrait ? 2.2 : 3.2], color: '#38BDF8' },
    { id: 'deepbook', label: 'DeepBook', pos: [5.4 * xScale, isPortrait ? 3.2 : 1.9, -6.5], color: '#2DD4BF' },
    { id: 'shield', label: 'Glacier Check', pos: [-5.4 * xScale, isPortrait ? 3.2 : 1.9, -6.5], color: '#F59E0B' },
    { id: 'wellspring', label: 'Wellspring', pos: [0, isPortrait ? 4.3 : 3.35, -8.5], color: '#2DD4BF' },
  ];

  React.useEffect(() => {
    return () => {
      document.body.style.cursor = '';
    };
  }, []);

  return (
    <group>
      <fog attach="fog" args={['#05090F', 24, 68]} />
      <ArcticBackdrop particleCount={1500} />

      <MountainFortress
        entranceProgress={entranceActive ? entranceProgress : 1}
        circuitBreakerPaused={circuitBreakerPaused}
      />

      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.05, 0]} receiveShadow>
        <circleGeometry args={[56, 72]} />
        <meshStandardMaterial color="#091321" roughness={0.86} metalness={0.08} />
      </mesh>

      <GlbModel url="/models/citadel_sanctuary_lod0.glb" position={[0, 0, 0]} rotation={[0, -Math.PI / 10, 0]} scale={0.9} />

      {/* Hero & Guardians share ONE cached LOD1 rig (saves 3.3MB duplicate download on load!) */}
      <CanonicalYetiAvatar
        position={[0, 1.404, 2.55]}
        rotation={[0, 0.0, 0]}
        scale={1.2}
        lod="lod1"
        loadout={yetiLoadout}
        props={equippedProps}
      />

      {/* Two symmetrical Lofi Guardians grounded cleanly on upper dais clear of obelisk and arches */}
      <CanonicalYetiAvatar
        position={[-2.5, 1.404, 2.15]}
        rotation={[0, 0.35, 0]}
        scale={0.86}
        lod="lod1"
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
        position={[2.5, 1.404, 2.15]}
        rotation={[0, -0.35, 0]}
        scale={0.86}
        lod="lod1"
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

      <mesh ref={crystalRef} position={[0, 6.1, -0.6]} material={iceMat} castShadow>
        <octahedronGeometry args={[1.0, 1]} />
      </mesh>

      {beacons.map((b) => (
        <group key={b.id}>
          <FlowBeam
            from={[0, 5.7, -0.6]}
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
