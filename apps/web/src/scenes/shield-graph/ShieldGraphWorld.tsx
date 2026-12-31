import React from 'react';
import { useFrame } from '@react-three/fiber';
import type * as THREE from 'three';
import type { HolderConcentrationReport, MoveCapabilityAudit, RiskSeverity } from '@lofi-citadel/shared-types';
import { GlbModel } from '../shared/GlbAsset';
import { FlowBeam, WorldAnchorCallout } from '../shared/VfxPrimitives';
import { ArcticBackdrop } from '../sanctuary/SanctuaryWorld';
import { useCitadelStore } from '../../stores/useCitadelStore';

const RISK_COLORS: Record<RiskSeverity, string> = {
  safe: '#2DD4BF',
  info: '#38BDF8',
  low: '#7DD3FC',
  medium: '#F59E0B',
  high: '#FB7185',
  critical: '#F43F5E',
};

/**
 * Yeti Shield 3D Bytecode X-Ray & Whale Cluster World v2:
 *  - Blender **`shield_scanner_ring_lod0.glb`** dual gimbal containment ring
 *  - Orbiting **`shield_sentinel_drone_lod0.glb`** beaming an X-Ray laser onto selected nodes
 *  - Clickable capability nodes driving the Shield Inspector panel!
 */
export const ShieldGraphWorld: React.FC<{
  audit: MoveCapabilityAudit;
  clusters: HolderConcentrationReport;
  viewMode: 'capabilities' | 'whales';
}> = ({ audit, clusters, viewMode }) => {
  const groupRef = React.useRef<THREE.Group>(null);
  const droneRef = React.useRef<THREE.Group>(null);
  const selectedNodeId = useCitadelStore((s) => s.shieldSelectedNodeId);
  const setSelectedNodeId = useCitadelStore((s) => s.setShieldSelectedNodeId);
  const pqcPosture = useCitadelStore((s) => s.pqcPosture);
  const showCallouts = useCitadelStore((s) => s.showWorldCallouts);
  const cinemaMode = useCitadelStore((s) => s.cinemaMode);

  useFrame((state) => {
    const t = state.clock.elapsedTime;
    if (groupRef.current) groupRef.current.rotation.y = t * 0.14;
    if (droneRef.current) {
      droneRef.current.position.set(Math.cos(t * 0.85) * 4.4, 2.2 + Math.sin(t * 1.4) * 0.65, Math.sin(t * 0.85) * 4.4);
      droneRef.current.lookAt(0, 1.4, 0);
    }
  });

  return (
    <group>
      <color attach="background" args={['#0c1626']} />
      <fog attach="fog" args={['#0c1626', 18, 48]} />
      <ambientLight intensity={0.85} color="#cbd5e1" />
      <directionalLight position={[8, 12, 10]} intensity={2.1} color="#e0f2fe" />
      <pointLight position={[-6, 4, 6]} intensity={14} distance={24} decay={2} color="#38bdf8" />
      <pointLight position={[6, 2, -4]} intensity={10} distance={22} decay={2} color="#2dd4bf" />
      <ArcticBackdrop particleCount={550} />
      <GlbModel
        url="/models/shield_scanner_ring_lod0.glb"
        position={[0, 1.4, 0]}
        scale={0.86}
        accentOverride={pqcPosture === 'cold_slhdsa' ? '#2DD4BF' : pqcPosture === 'hybrid_mldsa65' ? '#38BDF8' : '#F59E0B'}
      />
      {/* Rotating Blender Quantum Key Totem representing live Sui Upgrade 145 posture */}
      <GlbModel
        url="/models/quantum_key_totem_lod0.glb"
        position={[5.4, -0.45, -0.6]}
        scale={pqcPosture === 'cold_slhdsa' ? 1.08 : 0.9}
        accentOverride={pqcPosture === 'classical' ? '#F59E0B' : '#2DD4BF'}
      />

      <group ref={droneRef}>
        <GlbModel url="/models/shield_sentinel_drone_lod0.glb" scale={0.9} />
      </group>

      <group ref={groupRef} position={[0, 1.4, 0]} scale={0.86}>
        {viewMode === 'capabilities' ? (
          <>
            {audit.graph.edges.map((e) => {
              const a = audit.graph.nodes.find((n) => n.id === e.source);
              const b = audit.graph.nodes.find((n) => n.id === e.target);
              if (!a || !b) return null;
              return (
                <FlowBeam
                  key={`${e.source}->${e.target}`}
                  from={[a.x ?? 0, a.y ?? 0, a.z ?? 0]}
                  to={[b.x ?? 0, b.y ?? 0, b.z ?? 0]}
                  arcHeight={0.2}
                  color={RISK_COLORS[b.riskLevel]}
                  radius={0.022}
                  speed={0.9}
                  opacity={0.62}
                />
              );
            })}
            {audit.graph.nodes.map((node) => {
              const color = RISK_COLORS[node.riskLevel];
              const isSelected = node.id === selectedNodeId;
              const radius = (node.kind === 'package' ? 0.72 : node.kind === 'module' ? 0.45 : 0.32) * (isSelected ? 1.25 : 1);
              return (
                <group key={node.id} position={[node.x ?? 0, node.y ?? 0, node.z ?? 0]}>
                  <mesh
                    onClick={() => setSelectedNodeId(node.id)}
                    onPointerOver={() => { document.body.style.cursor = 'pointer'; }}
                    onPointerOut={() => { document.body.style.cursor = 'default'; }}
                  >
                    {node.kind === 'capability' ? (
                      <octahedronGeometry args={[radius * 1.15, 0]} />
                    ) : (
                      <sphereGeometry args={[radius, 24, 24]} />
                    )}
                    <meshStandardMaterial
                      color={color}
                      emissive={color}
                      emissiveIntensity={isSelected ? 2.1 : node.riskLevel === 'critical' ? 1.7 : 0.85}
                      roughness={0.22}
                      metalness={0.45}
                    />
                  </mesh>
                  <WorldAnchorCallout
                    position={[0, radius + 0.42, 0]}
                    label={node.label}
                    color={color}
                    visible={showCallouts && !cinemaMode && (node.kind === 'package' || node.kind === 'capability' || isSelected)}
                    onClick={() => setSelectedNodeId(node.id)}
                  />
                </group>
              );
            })}
          </>
        ) : (
          clusters.clusters.map((cluster) => {
            const rad = 0.42 + Math.sqrt(Math.max(1, cluster.combinedSharePct)) * 0.19;
            const color = cluster.suspicious ? '#F43F5E' : '#2DD4BF';
            return (
              <group key={cluster.clusterId} position={cluster.position}>
                <mesh>
                  <sphereGeometry args={[rad, 32, 32]} />
                  <meshStandardMaterial
                    color={color}
                    emissive={color}
                    emissiveIntensity={cluster.suspicious ? 1.35 : 0.48}
                    roughness={0.14}
                    metalness={0.25}
                    transparent
                    opacity={0.78}
                  />
                </mesh>
                <WorldAnchorCallout
                  position={[0, rad + 0.35, 0]}
                  label={cluster.isMixedClassification ? 'MIXED CLUSTER' : cluster.suspicious ? 'CLUSTER' : cluster.label.slice(0, 14).toUpperCase()}
                  value={`${cluster.combinedSharePct}% ${cluster.denominatorBasis === 'sample_only' ? '(sample)' : ''}`.trim()}
                  color={color}
                  visible={showCallouts && !cinemaMode}
                />
              </group>
            );
          })
        )}
      </group>
    </group>
  );
};
