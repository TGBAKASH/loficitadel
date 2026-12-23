import React from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { buildOrderbookCanyonMesh } from '@lofi-citadel/math-physics';
import type { L2BookSnapshot } from '@lofi-citadel/shared-types';
import { depthTerrain } from '../../shaders';
import { acousticDirector } from '../../engine';
import { GlbModel } from '../shared/GlbAsset';
import { FlowBeam, WorldAnchorCallout } from '../shared/VfxPrimitives';
import { ArcticBackdrop } from '../sanctuary/SanctuaryWorld';
import { useCitadelStore } from '../../stores/useCitadelStore';

/**
 * DeepBook v3 Glacier Terminal 3D Depth Canyon v2:
 *  - Sculpted Blender **`deepbook_terminal_dais_lod0.glb`** trading pit rim
 *  - Blender **`deepbook_whale_monolith_lod0.glb`** whale-wall monolith markers
 *  - Audio-reactive slippage laser ticks (sonifies orderbook depth!)
 *  - Swap flow ribbons & toggleable diegetic whale-wall callout pins
 */
export const DeepBookWorld: React.FC<{
  frames: readonly { snapshot: L2BookSnapshot }[];
  activeFrameIndex: number;
}> = ({ frames, activeFrameIndex }) => {
  const laserPos = React.useRef<{ x: number; z: number; active: boolean }>({ x: 0.5, z: 0.5, active: false });
  const lastTickRef = React.useRef(0);
  const showCallouts = useCitadelStore((s) => s.showWorldCallouts);
  const cinemaMode = useCitadelStore((s) => s.cinemaMode);

  const canyonGeo = React.useMemo(() => {
    const bidMatrix = frames.map((f) => f.snapshot.bids.map((l) => l.cumulativeQty));
    const askMatrix = frames.map((f) => f.snapshot.asks.map((l) => l.cumulativeQty));
    const data = buildOrderbookCanyonMesh(bidMatrix, askMatrix, 16, 12, 5.2);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(data.positions, 3));
    geo.setAttribute('normal', new THREE.BufferAttribute(data.normals, 3));
    geo.setAttribute('uv', new THREE.BufferAttribute(data.uvs, 2));
    geo.setAttribute('aSide', new THREE.BufferAttribute(data.sideAttribute, 1));
    geo.setIndex(new THREE.BufferAttribute(data.indices, 1));
    return geo;
  }, [frames]);

  const terrainMat = React.useMemo(
    () =>
      new THREE.ShaderMaterial({
        vertexShader: depthTerrain.VERTEX_SHADER,
        fragmentShader: depthTerrain.FRAGMENT_SHADER,
        uniforms: depthTerrain.createDepthTerrainUniforms(5.2) as unknown as Record<string, THREE.IUniform>,
        side: THREE.DoubleSide,
      }),
    [],
  );

  React.useEffect(
    () => () => {
      canyonGeo.dispose();
      terrainMat.dispose();
    },
    [canyonGeo, terrainMat],
  );

  useFrame((state) => {
    if (terrainMat.uniforms.uTime) terrainMat.uniforms.uTime.value = state.clock.elapsedTime;
    if (terrainMat.uniforms.uScrubZ) {
      terrainMat.uniforms.uScrubZ.value = activeFrameIndex / Math.max(1, frames.length - 1);
    }
    if (terrainMat.uniforms.uLaserActive) terrainMat.uniforms.uLaserActive.value = laserPos.current.active;
    if (terrainMat.uniforms.uLaserX) terrainMat.uniforms.uLaserX.value = laserPos.current.x;
    if (terrainMat.uniforms.uLaserZ) terrainMat.uniforms.uLaserZ.value = laserPos.current.z;
  });

  const activeBook = frames[activeFrameIndex]?.snapshot;
  const scrubZ = (activeFrameIndex / Math.max(1, frames.length - 1) - 0.5) * 12;

  return (
    <group>
      <fog attach="fog" args={['#05090F', 24, 54]} />
      <ArcticBackdrop particleCount={600} />
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.18, 0]}>
        <planeGeometry args={[68, 68]} />
        <meshStandardMaterial color="#050B14" roughness={0.85} metalness={0.2} />
      </mesh>
      <gridHelper args={[24, 16, '#1E3A5F', '#0C1B2E']} position={[0, -0.12, 0]} />

      <GlbModel url="/models/deepbook_terminal_dais_lod0.glb" position={[0, 0, 0]} />

      <mesh
        geometry={canyonGeo}
        material={terrainMat}
        position={[0, 0.04, 0]}
        onPointerMove={(e) => {
          if (e.uv) {
            laserPos.current = { x: e.uv.x, z: e.uv.y, active: true };
            const now = performance.now();
            if (now - lastTickRef.current > 110) {
              lastTickRef.current = now;
              acousticDirector.playLaserTick(e.uv.x, Math.abs(e.uv.x - 0.5) > 0.34);
            }
          }
        }}
        onPointerOut={() => {
          laserPos.current.active = false;
        }}
      />

      {/* Glowing Liquidity Swap Flow Ribbons */}
      <FlowBeam from={[-7.2, 3.8, scrubZ]} to={[0, 1.0, scrubZ]} arcHeight={1.4} color="#2DD4BF" radius={0.032} speed={1.1} />
      <FlowBeam from={[7.2, 3.8, scrubZ]} to={[0, 1.0, scrubZ]} arcHeight={1.4} color="#F59E0B" radius={0.032} speed={1.1} />

      <mesh position={[0, 0.18, 0]}>
        <boxGeometry args={[0.08, 0.12, 12.8]} />
        <meshStandardMaterial color="#EDF4FC" emissive="#38BDF8" emissiveIntensity={1.6} />
      </mesh>
      <mesh position={[0, 0.24, scrubZ]}>
        <boxGeometry args={[16.8, 0.06, 0.08]} />
        <meshStandardMaterial color="#EDF4FC" emissive="#EDF4FC" emissiveIntensity={1.8} />
      </mesh>

      {activeBook?.bids
        .filter((b) => b.isWhaleWall)
        .map((lvl, i) => (
          <group key={`bw-${i}`} position={[-3.4 - i * 2.4, 0, scrubZ]}>
            <GlbModel url="/models/deepbook_whale_monolith_lod0.glb" accentOverride="#2DD4BF" scale={0.95} />
            <WorldAnchorCallout
              position={[0, 6.2, 0]}
              label="BID WALL"
              value={lvl.price.toFixed(4)}
              color="#2DD4BF"
              visible={showCallouts && !cinemaMode && i === 0}
            />
          </group>
        ))}
      {activeBook?.asks
        .filter((a) => a.isWhaleWall)
        .map((lvl, i) => (
          <group key={`aw-${i}`} position={[3.4 + i * 2.4, 0, scrubZ]}>
            <GlbModel url="/models/deepbook_whale_monolith_lod0.glb" accentOverride="#F59E0B" scale={0.95} />
            <WorldAnchorCallout
              position={[0, 6.2, 0]}
              label="ASK WALL"
              value={lvl.price.toFixed(4)}
              color="#F59E0B"
              visible={showCallouts && !cinemaMode && i === 0}
            />
          </group>
        ))}
    </group>
  );
};
