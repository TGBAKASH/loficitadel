import React from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import {
  computeSolarDirection,
  latLonToVec3,
  sampleGreatCircleArc,
} from '@lofi-citadel/math-physics';
import { FOUNDATION_SITES } from '@lofi-citadel/shared-types';
import { earthDayNight, rayleighAtmosphere, waterCaustics } from '../../shaders';
import { GlbModel } from '../shared/GlbAsset';
import { BurstParticles, FlowBeam, WorldAnchorCallout } from '../shared/VfxPrimitives';
import { useCitadelStore } from '../../stores/useCitadelStore';

export const SOLAR_STAGES: readonly { label: string; pos: [number, number, number]; info: string }[] = [
  { label: 'PV Array', pos: [-1.8, 2.4, 0.2], info: 'Monocrystalline solar panels harvest daytime irradiance cleanly with zero diesel cost.' },
  { label: 'Inverter', pos: [-0.4, 1.0, 0.6], info: 'MPPT solar inverter regulates DC→AC pump power smoothly across cloud transients.' },
  { label: 'Borehole Pump', pos: [-1.8, -1.1, 0.2], info: 'Submersible stainless pump draws fresh aquifer water to the surface.' },
  { label: 'Filtration Tanks', pos: [1.1, 1.3, 0.6], info: 'Dual sediment + carbon vessels strip turbidity and minerals.' },
  { label: 'UV Chamber', pos: [2.2, 1.2, 0.6], info: 'UV-C sterilization neutralizes pathogens without chemical taste.' },
  { label: 'Gravity Tank', pos: [2.6, 4.4, -0.6], info: 'Overhead storage buffers clean water for 24/7 community tap pressure.' },
  { label: 'Brass Tap Stand', pos: [0.3, 0.35, 2.25], info: 'Shared gravity taps serve village families & terracotta/brass jugs.' },
];

/**
 * The Wellspring v2:
 *  - Real UTC solar-terminator Earth globe + orbiting **`well_satellite_node_lod0.glb`**
 *  - Live donation arc pulses fired directly from DeepBook Dust Forge splits!
 *  - Zoomable Pakistan Solar Well Cutaway with **7 clickable stages**, animated **water & electron FlowBeams**,
 *    **`well_village_jug_lod0.glb`**, and Day/Night solar output control!
 */
export const WellspringWorld: React.FC<{
  showCutaway: boolean;
  selectedSiteId: string;
  onSelectSite?: (siteId: string) => void;
}> = ({ showCutaway, selectedSiteId, onSelectSite }) => {
  const globeRef = React.useRef<THREE.Group>(null);
  const satRef = React.useRef<THREE.Group>(null);
  const solarStageIndex = useCitadelStore((s) => s.solarStageIndex);
  const setSolarStageIndex = useCitadelStore((s) => s.setSolarStageIndex);
  const solarHourUtc = useCitadelStore((s) => s.solarHourUtc);
  const waterArcPulse = useCitadelStore((s) => s.waterArcPulse);
  const showCallouts = useCitadelStore((s) => s.showWorldCallouts);
  const cinemaMode = useCitadelStore((s) => s.cinemaMode);

  const sunDate = React.useMemo(() => {
    const d = new Date();
    d.setUTCHours(solarHourUtc, 0, 0, 0);
    return d;
  }, [solarHourUtc]);
  const sunDir = React.useMemo(() => computeSolarDirection(sunDate), [sunDate]);

  const earthMat = React.useMemo(
    () =>
      new THREE.ShaderMaterial({
        vertexShader: earthDayNight.VERTEX_SHADER,
        fragmentShader: earthDayNight.FRAGMENT_SHADER,
        uniforms: earthDayNight.createEarthDayNightUniforms({
          sunDir: [sunDir.x, sunDir.y, sunDir.z],
        }) as unknown as Record<string, THREE.IUniform>,
      }),
    [],
  );

  React.useEffect(() => {
    if (earthMat.uniforms.uSunDir) {
      earthMat.uniforms.uSunDir.value = [sunDir.x, sunDir.y, sunDir.z];
    }
  }, [earthMat, sunDir]);

  const atmoMat = React.useMemo(
    () =>
      new THREE.ShaderMaterial({
        vertexShader: rayleighAtmosphere.VERTEX_SHADER,
        fragmentShader: rayleighAtmosphere.FRAGMENT_SHADER,
        uniforms: rayleighAtmosphere.createRayleighAtmosphereUniforms() as unknown as Record<string, THREE.IUniform>,
        transparent: true,
        depthWrite: false,
        side: THREE.BackSide,
        blending: THREE.AdditiveBlending,
      }),
    [],
  );

  const waterMat = React.useMemo(
    () =>
      new THREE.ShaderMaterial({
        vertexShader: waterCaustics.VERTEX_SHADER,
        fragmentShader: waterCaustics.FRAGMENT_SHADER,
        uniforms: waterCaustics.createWaterCausticsUniforms() as unknown as Record<string, THREE.IUniform>,
        transparent: true,
      }),
    [],
  );

  const arcGeos = React.useMemo(() => {
    const origin = FOUNDATION_SITES[0]!;
    return FOUNDATION_SITES.slice(1).map((site) => {
      const pts = sampleGreatCircleArc(origin.lat, origin.lon, site.lat, site.lon, 3.6, 40, 0.95);
      const curve = new THREE.CatmullRomCurve3(pts.map((p) => new THREE.Vector3(p.x, p.y, p.z)));
      return { id: site.id, geo: new THREE.TubeGeometry(curve, 36, 0.032, 8, false) };
    });
  }, []);

  React.useEffect(
    () => () => {
      earthMat.dispose();
      atmoMat.dispose();
      waterMat.dispose();
      arcGeos.forEach((a) => a.geo.dispose());
    },
    [earthMat, atmoMat, waterMat, arcGeos],
  );

  useFrame((state) => {
    const t = state.clock.elapsedTime;
    if (earthMat.uniforms.uTime) earthMat.uniforms.uTime.value = t;
    if (waterMat.uniforms.uTime) waterMat.uniforms.uTime.value = t;
    if (globeRef.current && !showCutaway) {
      globeRef.current.rotation.y = t * 0.08 + 0.5;
    }
    if (satRef.current && !showCutaway) {
      satRef.current.position.set(Math.cos(t * 0.48) * 4.85, Math.sin(t * 0.35) * 1.4, Math.sin(t * 0.48) * 4.85);
      satRef.current.lookAt(0, 0, 0);
    }
  });

  if (showCutaway) {
    const activeStage = SOLAR_STAGES[solarStageIndex] ?? SOLAR_STAGES[0]!;
    const daylightFactor = Math.max(0.15, Math.sin(((solarHourUtc - 5) / 14) * Math.PI));
    return (
      <group key="cutaway-solar-well">
        <mesh key="cutaway-floor" rotation={[-Math.PI / 2, 0, 0]} position={[0, -2.55, 0]}>
          <circleGeometry args={[36, 64]} />
          <meshBasicMaterial color="#050A12" />
        </mesh>

        <group position={[0.4, 0, 0]} rotation={[0, -0.5, 0]} scale={0.95}>
          <GlbModel url="/models/solar_well_lod0.glb" />
          <GlbModel url="/models/well_village_jug_lod0.glb" position={[2.35, 0, -2.2]} scale={0.9} />

          {/* Animated Solar Electron Flow (Gold) -> Pump -> Water Flow (Aqua) */}
          <FlowBeam from={[-1.6, 2.0, -0.9]} to={[-0.4, 0.8, 0.6]} arcHeight={0.4} color="#F59E0B" radius={0.026} speed={0.8 + daylightFactor * 1.4} opacity={daylightFactor} />
          <FlowBeam from={[-0.4, 0.6, 0.6]} to={[-1.8, -1.4, 0.2]} arcHeight={0.3} color="#F59E0B" radius={0.022} speed={0.8 + daylightFactor} opacity={daylightFactor} />
          <FlowBeam from={[-1.8, -1.5, 0.2]} to={[1.1, 1.3, 0.6]} arcHeight={0.6} color="#2DD4BF" radius={0.032} speed={0.9 + daylightFactor} />
          <FlowBeam from={[1.1, 1.3, 0.6]} to={[2.7, 4.1, -0.75]} arcHeight={0.6} color="#2DD4BF" radius={0.032} speed={0.9 + daylightFactor} />
          <FlowBeam from={[2.7, 3.8, -0.75]} to={[1.2, 0.9, -2.1]} arcHeight={0.5} color="#38BDF8" radius={0.03} speed={1.1} />

          <BurstParticles origin={[1.15, 0.35, -2.25]} color="#2DD4BF" count={36} trigger={waterArcPulse + solarStageIndex + 1} speed={2.2} size={0.09} />

          {SOLAR_STAGES.map((st, idx) => (
            <WorldAnchorCallout
              key={st.label}
              position={[st.pos[0], st.pos[1] + 0.35, st.pos[2]]}
              label={`${idx + 1}. ${st.label}`}
              color={idx === solarStageIndex ? '#F59E0B' : '#2DD4BF'}
              visible={showCallouts && !cinemaMode && (idx === solarStageIndex || idx % 2 === 0)}
              onClick={() => setSolarStageIndex(idx)}
            />
          ))}
        </group>

        <group position={[0.4, -2.28, 0]} rotation={[0, -0.5, 0]}>
          {/* Fitted architectural basalt cutaway plinth matching solar_well_lod0 footprint (7.79 x 5.89) */}
          <mesh position={[0, -0.14, 0]}>
            <boxGeometry args={[8.1, 0.34, 6.2]} />
            <meshStandardMaterial color="#0E1726" roughness={0.78} metalness={0.28} />
          </mesh>
          <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.04, 0]} material={waterMat}>
            <planeGeometry args={[7.8, 5.9, 24, 18]} />
          </mesh>
        </group>

        <pointLight color="#2DD4BF" intensity={1.05} distance={14} position={[2.2, 2.4, 3.0]} />
        <pointLight color="#FFCE9E" intensity={1.2 + daylightFactor * 2.2} distance={12} position={[-2.4, 4.2, 2.0]} />
        <pointLight color="#F59E0B" intensity={1.2} distance={6} position={activeStage.pos} />
      </group>
    );
  }

  return (
    <group key="earth-globe" ref={globeRef}>
      <mesh material={earthMat}>
        <sphereGeometry args={[3.55, 64, 64]} />
      </mesh>
      <mesh material={atmoMat} scale={1.12}>
        <sphereGeometry args={[3.55, 48, 48]} />
      </mesh>

      <group ref={satRef}>
        <GlbModel url="/models/well_satellite_node_lod0.glb" scale={0.75} />
      </group>

      <BurstParticles origin={[0, 3.9, 0]} color="#2DD4BF" count={70} trigger={waterArcPulse} speed={3.4} />

      {FOUNDATION_SITES.map((site) => {
        const v = latLonToVec3(site.lat, site.lon, 3.66);
        const isSelected = site.id === selectedSiteId;
        const color = site.solarPowered ? '#2DD4BF' : '#F59E0B';
        return (
          <group
            key={site.id}
            position={[v.x, v.y, v.z]}
            onClick={() => onSelectSite?.(site.id)}
            onPointerOver={() => { document.body.style.cursor = 'pointer'; }}
            onPointerOut={() => { document.body.style.cursor = 'default'; }}
          >
            <mesh>
              <sphereGeometry args={[isSelected ? 0.17 : 0.11, 16, 16]} />
              <meshStandardMaterial color={color} emissive={color} emissiveIntensity={isSelected ? 2.3 : 1.4} />
            </mesh>
            <WorldAnchorCallout
              position={[0, 0.42, 0]}
              label={site.country}
              value={`${(site.dailyLiters / 1000).toFixed(1)}K L/d`}
              color={color}
              visible={showCallouts && !cinemaMode && (isSelected || site.id === 'pk-thar')}
              onClick={() => onSelectSite?.(site.id)}
            />
          </group>
        );
      })}

      {arcGeos.map((arc) => (
        <mesh key={arc.id} geometry={arc.geo}>
          <meshStandardMaterial color="#38BDF8" emissive="#2DD4BF" emissiveIntensity={1.25} transparent opacity={0.82} />
        </mesh>
      ))}
    </group>
  );
};
