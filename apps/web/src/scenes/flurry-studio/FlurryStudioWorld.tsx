import React from 'react';
import { CanonicalYetiAvatar, GlbModel } from '../shared/GlbAsset';
import { ArcticBackdrop } from '../sanctuary/SanctuaryWorld';
import { useCitadelStore } from '../../stores/useCitadelStore';

/**
 * Lofi Flurry Studio 3D Photo-Booth v2:
 *  - 4 REAL Blender 4.2 sculpted environments (`GlacierPeak`, `stage_tokyo_alley`, `stage_solar_ridge`, `stage_lunar_deck`)
 *  - Live Hero Yeti wearing modular **Holo-Vault Trait Atelier** props!
 *  - Live 3-point lighting rig sliders wired into StudioEnvironmentController & PostFX DOF!
 */
export const FlurryStudioWorld: React.FC<{
  stage: 'GlacierPeak' | 'TokyoAlley' | 'SolarWellSite' | 'LunarOrbit';
  pose: string;
}> = ({ stage, pose }) => {
  const equippedProps = useCitadelStore((s) => s.equippedProps);
  const yetiLoadout = useCitadelStore((s) => s.yetiLoadout);
  const lighting = useCitadelStore((s) => s.flurryLighting);

  return (
    <group>
      <ArcticBackdrop particleCount={stage === 'LunarOrbit' ? 1400 : 750} />

      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.04, 0]}>
        <circleGeometry args={[34, 64]} />
        <meshBasicMaterial color="#05090F" />
      </mesh>

      {stage === 'TokyoAlley' && <GlbModel url="/models/stage_tokyo_alley_lod0.glb" position={[0, 0, -0.4]} scale={1.0} />}
      {stage === 'SolarWellSite' && (
        <>
          <GlbModel url="/models/stage_solar_ridge_lod0.glb" position={[0, 0, -0.2]} scale={1.0} />
          <GlbModel url="/models/solar_well_lod1.glb" position={[-3.4, 0, -2.5]} scale={0.55} />
        </>
      )}
      {stage === 'LunarOrbit' && <GlbModel url="/models/stage_lunar_deck_lod0.glb" position={[0, 0, 0]} scale={1.05} />}
      {stage === 'GlacierPeak' && (
        <group>
          <mesh position={[0, 4.4, -6.4]}>
            <torusGeometry args={[4.4, 0.075, 16, 72]} />
            <meshStandardMaterial color={lighting.rimColor} emissive={lighting.rimColor} emissiveIntensity={1.55} />
          </mesh>
          {/* Sleek grounded basalt studio turntable plinth */}
          <mesh position={[0, -0.02, 0]} receiveShadow>
            <cylinderGeometry args={[4.2, 4.8, 0.12, 48]} />
            <meshStandardMaterial color="#0A1422" roughness={0.62} metalness={0.45} />
          </mesh>
          <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.045, 0]}>
            <ringGeometry args={[2.25, 2.34, 64]} />
            <meshStandardMaterial color={lighting.rimColor} emissive={lighting.rimColor} emissiveIntensity={1.15} roughness={0.3} />
          </mesh>
          {/* Faceted Alpine Glacier Peaks Amphitheater Backdrop */}
          {([
            [-10.2, 2.2, -13.5, 4.6, 8.8, 0.3],
            [-5.6, 3.0, -16.2, 5.4, 11.4, 1.1],
            [-0.4, 3.8, -18.5, 6.2, 13.6, 0.5],
            [5.2, 2.9, -15.8, 5.2, 10.6, 2.0],
            [10.4, 2.0, -13.2, 4.4, 8.2, 0.8],
          ] as const).map(([x, y, z, r, h, rotY], idx) => (
            <group key={idx} position={[x, y, z]} rotation={[0, rotY, 0]}>
              <mesh>
                <coneGeometry args={[r, h, 7]} />
                <meshStandardMaterial color="#0C1829" roughness={0.9} metalness={0.08} flatShading />
              </mesh>
              <mesh position={[0, h * 0.295, 0]}>
                <coneGeometry args={[r * 0.425, h * 0.42, 7]} />
                <meshStandardMaterial color="#9AC0E2" roughness={0.82} metalness={0.05} flatShading />
              </mesh>
            </group>
          ))}
        </group>
      )}

      <GlbModel url="/models/yeti_pedestal_og_lod0.glb" position={[0, 0, 0]} scale={0.95} />
      <CanonicalYetiAvatar
        position={[0, 0.56, 0]}
        scale={1.36}
        activeAction={pose}
        loadout={yetiLoadout}
        props={equippedProps}
      />

      <pointLight color={lighting.rimColor} intensity={lighting.rimIntensity * 2.1} distance={14} position={[-3.5, 4.2, -3.5]} />
      <pointLight color="#FFCE9E" intensity={lighting.bounceIntensity * 3.2} distance={10} position={[3.2, 2.4, 3.8]} />
    </group>
  );
};
