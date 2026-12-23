import React from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { compileBlobCrystal, simulateRedStuff } from '@lofi-citadel/walrus-sdk';
import { beerLambertIce, walrusSliverCrystal } from '../../shaders';
import { GlbModel } from '../shared/GlbAsset';
import { BurstParticles, FlowBeam, WorldAnchorCallout } from '../shared/VfxPrimitives';
import { ArcticBackdrop } from '../sanctuary/SanctuaryWorld';
import { useCitadelStore } from '../../stores/useCitadelStore';

/**
 * 3D Walrus Archive World v2:
 *  - Blender `walrus_vault_lod0.glb` cryo gimbal vault
 *  - Multi-bay Blender **`walrus_node_rack_lod0.glb`** server pillars (click to crash/recover!)
 *  - Live **`FlowBeam` GF(2⁸) reconstruction laser arcs** + `BurstParticles` on repair
 *  - Orbiting **3D DAG Constellation** of EVERY artifact pinned across all districts
 *  - Optional side-by-side **Time-Travel Diff Crystal** & **Quilt Cube** (`walrus_quilt_cube_lod0.glb`)
 */
export const WalrusArchiveWorld: React.FC<{
  blobId: string;
  offlineNodes: readonly number[];
  explode: number;
  onToggleNode: (index: number) => void;
}> = ({ blobId, offlineNodes, explode, onToggleNode }) => {
  const groupRef = React.useRef<THREE.Group>(null);
  const repairPulse = useCitadelStore((s) => s.walrusRepairPulse);
  const artifacts = useCitadelStore((s) => s.artifacts);
  const threats = useCitadelStore((s) => s.threats);
  const walrusViewMode = useCitadelStore((s) => s.walrusViewMode);
  const setActiveBlobId = useCitadelStore((s) => s.setActiveBlobId);
  const showCallouts = useCitadelStore((s) => s.showWorldCallouts);
  const cinemaMode = useCitadelStore((s) => s.cinemaMode);

  const crystal = React.useMemo(() => compileBlobCrystal(blobId), [blobId]);
  const matrix = React.useMemo(
    () =>
      simulateRedStuff(
        blobId,
        new TextEncoder().encode(`walrus-3d-payload::${blobId}`),
        { offlineNodes: [...offlineNodes] },
      ),
    [blobId, offlineNodes],
  );

  const iceMat = React.useMemo(
    () =>
      new THREE.ShaderMaterial({
        vertexShader: beerLambertIce.VERTEX_SHADER,
        fragmentShader: beerLambertIce.FRAGMENT_SHADER,
        uniforms: beerLambertIce.createBeerLambertIceUniforms({
          fractureDensity: crystal.crackDensity,
        }) as unknown as Record<string, THREE.IUniform>,
        transparent: true,
      }),
    [crystal.crackDensity],
  );

  const sliverMat = React.useMemo(
    () =>
      new THREE.ShaderMaterial({
        vertexShader: walrusSliverCrystal.VERTEX_SHADER,
        fragmentShader: walrusSliverCrystal.FRAGMENT_SHADER,
        uniforms: walrusSliverCrystal.createWalrusSliverCrystalUniforms() as unknown as Record<string, THREE.IUniform>,
        transparent: true,
      }),
    [],
  );

  React.useEffect(
    () => () => {
      iceMat.dispose();
      sliverMat.dispose();
    },
    [iceMat, sliverMat],
  );

  useFrame((state) => {
    const t = state.clock.elapsedTime;
    if (iceMat.uniforms.uTime) iceMat.uniforms.uTime.value = t;
    if (sliverMat.uniforms.uTime) sliverMat.uniforms.uTime.value = t;
    if (sliverMat.uniforms.uExplode) sliverMat.uniforms.uExplode.value = explode;
    if (groupRef.current) {
      groupRef.current.rotation.y = t * 0.24;
      groupRef.current.position.y = 3.55 + Math.sin(t * 1.1) * 0.14;
    }
  });

  return (
    <group>
      <ArcticBackdrop particleCount={1000} />

      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.05, 0]} receiveShadow>
        <circleGeometry args={[34, 64]} />
        <meshStandardMaterial color="#070E18" roughness={0.78} metalness={0.18} />
      </mesh>

      <GlbModel url="/models/walrus_vault_lod0.glb" scale={0.95} position={[0, 0, 0]} />

      {walrusViewMode === 'threats' && (
        <group position={[0, 0.2, 0]}>
          <GlbModel url="/models/threat_dna_helix_lod0.glb" scale={1.25} position={[0, 0.1, 0]} />
          {threats.slice(0, 8).map((thr, i) => {
            const ang = (i / Math.max(1, Math.min(8, threats.length))) * Math.PI * 2;
            const pos: [number, number, number] = [Math.cos(ang) * 5.1, 3.2 + (i % 3) * 1.15, Math.sin(ang) * 5.1];
            const col = thr.severity === 'critical' ? '#F43F5E' : thr.severity === 'high' ? '#F59E0B' : '#38BDF8';
            return (
              <group key={thr.id}>
                <FlowBeam from={[0, 3.1, 0]} to={pos} arcHeight={0.55} color={col} radius={0.025} speed={1.2} opacity={0.85} />
                <mesh position={pos} scale={0.42}>
                  <octahedronGeometry args={[1, 0]} />
                  <meshStandardMaterial color={col} emissive={col} emissiveIntensity={1.7} />
                </mesh>
                <WorldAnchorCallout
                  position={[pos[0], pos[1] + 0.65, pos[2]]}
                  label={thr.family.replace('_', ' ').toUpperCase()}
                  color={col}
                  visible={showCallouts && !cinemaMode && i < 4}
                />
              </group>
            );
          })}
        </group>
      )}

      {/* Orbiting Quilt Bundle Cube symbolizing multi-file archives */}
      <GlbModel url="/models/walrus_quilt_cube_lod0.glb" position={[-6.8, 3.6, -3.5]} rotation={[0.3, 0.7, 0.2]} scale={0.68} />

      {/* Central Blob Core Crystal + Explodable Sliver Shell */}
      <group ref={groupRef} position={[0, 3.55, 0]}>
        <mesh material={iceMat} scale={[crystal.radiusScale, crystal.heightScale * 0.85, crystal.radiusScale]}>
          {crystal.polyhedronGenus === 'dodecahedron' ? (
            <dodecahedronGeometry args={[1.05, 1]} />
          ) : (
            <octahedronGeometry args={[1.15, crystal.subdivisions]} />
          )}
        </mesh>

        {crystal.sliverVectors.slice(0, 14).map((vec, i) => {
          const dist = 1.45 + explode * 1.55;
          const isDamaged = offlineNodes.includes(i % matrix.totalNodes);
          return (
            <mesh
              key={i}
              position={[vec[0] * dist, vec[1] * dist, vec[2] * dist]}
              rotation={[vec[1] * 1.6, i * 0.45, vec[0] * 1.2]}
              scale={[0.24, 0.56, 0.24]}
            >
              <octahedronGeometry args={[1, 0]} />
              <meshStandardMaterial
                color={isDamaged ? '#F43F5E' : crystal.primaryColorHex}
                emissive={isDamaged ? '#F43F5E' : crystal.emissiveColorHex}
                emissiveIntensity={isDamaged ? 1.55 : 0.78}
                roughness={0.12}
                metalness={0.15}
                transparent
                opacity={0.86}
              />
            </mesh>
          );
        })}
      </group>

      {/* Reconstruction Particle Burst */}
      <BurstParticles origin={[0, 3.55, 0]} color="#2DD4BF" count={90} trigger={repairPulse} speed={5.2} />

      {/* Interactive 3D Red Stuff Storage Server Racks (`walrus_node_rack_lod0.glb`) */}
      <group position={[0, 0, 0]}>
        {matrix.slivers.slice(0, 16).map((sliver, idx) => {
          const angle = (idx / 16) * Math.PI * 2;
          const rad = 6.9;
          const x = Math.cos(angle) * rad;
          const z = Math.sin(angle) * rad;
          const isOffline = offlineNodes.includes(idx);
          const color = isOffline ? (matrix.recoverable ? '#F59E0B' : '#F43F5E') : '#2DD4BF';
          return (
            <group key={sliver.nodeId}>
              <group
                position={[x, 0, z]}
                rotation={[0, -angle + Math.PI * 0.5, 0]}
                onClick={() => onToggleNode(idx)}
                onPointerOver={() => { document.body.style.cursor = 'pointer'; }}
                onPointerOut={() => { document.body.style.cursor = 'default'; }}
              >
                <GlbModel
                  url="/models/walrus_node_rack_lod0.glb"
                  scale={isOffline ? [0.95, 0.76, 0.95] : 1.0}
                  accentOverride={color}
                />
              </group>
              {isOffline && (
                <FlowBeam
                  from={[x, 1.35, z]}
                  to={[0, 3.55, 0]}
                  arcHeight={1.6}
                  color={color}
                  radius={0.025}
                  speed={1.8}
                  opacity={0.8}
                />
              )}
            </group>
          );
        })}
      </group>

      {/* Live Orbiting DAG Constellation of Cross-District Pinned Artifacts */}
      {artifacts.slice(0, 6).map((art, i) => {
        const ang = (i / Math.max(1, Math.min(6, artifacts.length))) * Math.PI * 2 + 0.4;
        const pos: [number, number, number] = [Math.cos(ang) * 4.8, 6.2 + (i % 2) * 0.85, Math.sin(ang) * 4.8 - 1.0];
        const col =
          art.kind === 'mission' ? '#38BDF8' : art.kind === 'certificate' ? '#2DD4BF' : art.kind === 'replay' ? '#F59E0B' : '#EDF4FC';
        const isCurrent = art.blobId === blobId;
        return (
          <group key={art.blobId}>
            <FlowBeam from={[0, 3.6, 0]} to={pos} arcHeight={0.5} color={col} radius={0.018} speed={0.7} opacity={0.45} />
            <mesh
              position={pos}
              scale={isCurrent ? 0.42 : 0.28}
              onClick={() => setActiveBlobId(art.blobId)}
              onPointerOver={() => { document.body.style.cursor = 'pointer'; }}
              onPointerOut={() => { document.body.style.cursor = 'default'; }}
            >
              <octahedronGeometry args={[1, 0]} />
              <meshStandardMaterial color={col} emissive={col} emissiveIntensity={isCurrent ? 1.9 : 1.0} />
            </mesh>
            <WorldAnchorCallout
              position={[pos[0], pos[1] + 0.65, pos[2]]}
              label={art.kind.toUpperCase()}
              color={col}
              visible={showCallouts && !cinemaMode && i < 4}
              onClick={() => setActiveBlobId(art.blobId)}
            />
          </group>
        );
      })}
    </group>
  );
};
