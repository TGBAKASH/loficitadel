import React from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';

/**
 * Layered Alpine Mountain Fortress & Animated Entrance Gates (`MountainFortress.tsx`).
 * Upgrades the Sanctuary from a dome on a flat disc into a dramatic snowy mountain citadel:
 *  - Multi-ring jagged alpine mountain amphitheater (basalt cliffs + snow-capped ridges)
 *  - Twin animated entrance blast gates with glowing cryo-rune conduits
 *  - Dissolving hexagonal energy barrier reacting to `entranceProgress` (0 = closed, 1 = open)
 *  - Soft volumetric aurora god-ray light shafts framing the central crystal
 *  - Flanking glacial obelisk towers along the causeway
 */
export const MountainFortress: React.FC<{
  entranceProgress: number;
  circuitBreakerPaused?: boolean;
}> = ({ entranceProgress, circuitBreakerPaused = false }) => {
  const gateFrameRef = React.useRef<THREE.Group>(null);
  const leftGateRef = React.useRef<THREE.Group>(null);
  const rightGateRef = React.useRef<THREE.Group>(null);
  const barrierMatRef = React.useRef<THREE.MeshBasicMaterial>(null);
  const shaftsRef = React.useRef<THREE.Group>(null);
  const smoothOpenRef = React.useRef(entranceProgress);

  const peaksGeo = React.useMemo(() => {
    const segU = 72;
    const segV = 12;
    const geo = new THREE.BufferGeometry();
    const positions = new Float32Array((segU + 1) * (segV + 1) * 3);
    const colors = new Float32Array((segU + 1) * (segV + 1) * 3);
    const indices: number[] = [];

    const basalt = new THREE.Color('#0B1524');
    const slate = new THREE.Color('#182C46');
    const snow = new THREE.Color('#D5E8FA');
    const tmp = new THREE.Color();

    for (let v = 0; v <= segV; v += 1) {
      const vt = v / segV;
      const baseRadius = 22 + vt * 24;
      for (let u = 0; u <= segU; u += 1) {
        const ut = u / segU;
        const theta = ut * Math.PI * 2;
        // Keep the front approach corridor (around +Z, theta ≈ PI/2) slightly lower for clear aerial entry
        const approachGap = Math.exp(-Math.pow(Math.sin(theta - Math.PI * 0.5) * 0.5 + 0.5, 4) * 3.5);
        const ridge =
          Math.abs(Math.sin(theta * 5.0 + 0.4)) * 7.5 +
          Math.abs(Math.cos(theta * 11.0 - 0.8)) * 4.2 +
          Math.sin(theta * 19.0) * 1.4;
        const peakShape = Math.sin(vt * Math.PI);
        const height =
          peakShape * (6.5 + ridge * 1.25) * (1.0 - 0.55 * approachGap) +
          (vt > 0.72 ? (vt - 0.72) * 14.0 : 0);

        const r = baseRadius + Math.sin(theta * 7.0 + vt * 4.0) * 1.6;
        const x = Math.cos(theta) * r;
        const z = Math.sin(theta) * r;
        const y = Math.max(-0.4, height - 1.2);

        const idx = v * (segU + 1) + u;
        positions[idx * 3] = x;
        positions[idx * 3 + 1] = y;
        positions[idx * 3 + 2] = z;

        const snowFactor = THREE.MathUtils.clamp((y - 3.6) / 8.5, 0, 1);
        tmp.copy(basalt).lerp(slate, THREE.MathUtils.clamp(vt * 1.2, 0, 1)).lerp(snow, snowFactor);
        colors[idx * 3] = tmp.r;
        colors[idx * 3 + 1] = tmp.g;
        colors[idx * 3 + 2] = tmp.b;
      }
    }

    for (let v = 0; v < segV; v += 1) {
      for (let u = 0; u < segU; u += 1) {
        const a = v * (segU + 1) + u;
        const b = a + 1;
        const c = (v + 1) * (segU + 1) + u;
        const d = c + 1;
        indices.push(a, c, b, b, c, d);
      }
    }

    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    geo.setIndex(indices);
    geo.computeVertexNormals();
    return geo;
  }, []);

  const causewayGeo = React.useMemo(() => {
    const geo = new THREE.BoxGeometry(5.2, 0.35, 16);
    return geo;
  }, []);

  React.useEffect(() => () => {
    peaksGeo.dispose();
    causewayGeo.dispose();
  }, [peaksGeo, causewayGeo]);

  useFrame((state, delta) => {
    const dt = Math.min(delta, 0.05);
    smoothOpenRef.current =
      entranceProgress >= 0.99
        ? 1
        : THREE.MathUtils.lerp(smoothOpenRef.current, entranceProgress, 1 - Math.exp(-8.0 * dt));
    const openAmt = THREE.MathUtils.clamp((smoothOpenRef.current - 0.16) / 0.56, 0, 1);
    const eased = 1 - Math.pow(1 - openAmt, 3);

    if (leftGateRef.current) {
      leftGateRef.current.position.x = -2.18 - eased * 4.9;
    }
    if (rightGateRef.current) {
      rightGateRef.current.position.x = 2.18 + eased * 4.9;
    }
    if (gateFrameRef.current) {
      // Once inside the Citadel, retract the foreground entrance gate completely
      // so the gothic Sanctuary arches & hero Yeti stay 100% unobstructed.
      const retract = THREE.MathUtils.clamp((smoothOpenRef.current - 0.68) / 0.32, 0, 1);
      gateFrameRef.current.position.y = -retract * 10.5;
      gateFrameRef.current.visible = retract < 0.98;
    }
    if (barrierMatRef.current) {
      const pulse = 0.22 + Math.sin(state.clock.elapsedTime * 3.2) * 0.08;
      barrierMatRef.current.opacity = Math.max(0, (1 - eased) * pulse);
    }
    if (shaftsRef.current) {
      shaftsRef.current.rotation.y = state.clock.elapsedTime * 0.06;
    }
  });

  const accent = circuitBreakerPaused ? '#F43F5E' : '#38BDF8';
  const secondary = circuitBreakerPaused ? '#FB7185' : '#2DD4BF';
  const obeliskZ = [10.5, 14.5, 18.5];

  return (
    <group>
      {/* Layered snowy alpine amphitheater ring */}
      <mesh geometry={peaksGeo} position={[0, -0.2, 0]} receiveShadow>
        <meshStandardMaterial vertexColors roughness={0.88} metalness={0.05} side={THREE.DoubleSide} />
      </mesh>

      {/* Elevated Citadel Approach Causeway */}
      <mesh geometry={causewayGeo} position={[0, 0.08, 13.5]} receiveShadow>
        <meshStandardMaterial color="#0D192B" roughness={0.55} metalness={0.35} />
      </mesh>
      <mesh position={[-2.5, 0.28, 13.5]}>
        <boxGeometry args={[0.14, 0.08, 15.8]} />
        <meshStandardMaterial color={accent} emissive={accent} emissiveIntensity={1.6} />
      </mesh>
      <mesh position={[2.5, 0.28, 13.5]}>
        <boxGeometry args={[0.14, 0.08, 15.8]} />
        <meshStandardMaterial color={accent} emissive={accent} emissiveIntensity={1.6} />
      </mesh>

      {/* Flanking Fortress Obelisk Towers */}
      {obeliskZ.map((z, idx) => (
        <React.Fragment key={z}>
          {([-4.6, 4.6] as const).map((x) => (
            <group key={`${x}-${z}`} position={[x, 0, z]}>
              <mesh position={[0, 2.2 + idx * 0.35, 0]} castShadow>
                <cylinderGeometry args={[0.32, 0.62, 4.4 + idx * 0.7, 6]} />
                <meshStandardMaterial color="#101D30" roughness={0.42} metalness={0.58} />
              </mesh>
              <mesh position={[0, 4.6 + idx * 0.7, 0]}>
                <octahedronGeometry args={[0.32, 0]} />
                <meshStandardMaterial
                  color={idx === 0 ? '#F59E0B' : secondary}
                  emissive={idx === 0 ? '#F59E0B' : secondary}
                  emissiveIntensity={1.9}
                />
              </mesh>
            </group>
          ))}
        </React.Fragment>
      ))}

      {/* Twin Animated Fortress Blast Gates — open-crown chamfered pylons (no boxy lintel) */}
      <group ref={gateFrameRef} position={[0, 0, 11.4]}>
        {/* Tapered hexagonal obsidian bastion pylons */}
        <mesh position={[-5.4, 3.8, 0]} castShadow>
          <cylinderGeometry args={[0.78, 1.35, 7.6, 6]} />
          <meshStandardMaterial color="#0D192B" roughness={0.44} metalness={0.58} />
        </mesh>
        <mesh position={[5.4, 3.8, 0]} castShadow>
          <cylinderGeometry args={[0.78, 1.35, 7.6, 6]} />
          <meshStandardMaterial color="#0D192B" roughness={0.44} metalness={0.58} />
        </mesh>
        {/* Twin diagonal angled crown wings anchored cleanly on top of the bastion pylons */}
        <mesh position={[-3.45, 7.12, 0]} rotation={[0, 0, 0.28]} castShadow>
          <boxGeometry args={[4.4, 0.64, 1.0]} />
          <meshStandardMaterial color="#122238" roughness={0.38} metalness={0.68} />
        </mesh>
        <mesh position={[3.45, 7.12, 0]} rotation={[0, 0, -0.28]} castShadow>
          <boxGeometry args={[4.4, 0.64, 1.0]} />
          <meshStandardMaterial color="#122238" roughness={0.38} metalness={0.68} />
        </mesh>
        <mesh position={[-3.45, 6.76, 0.56]} rotation={[0, 0, 0.28]}>
          <boxGeometry args={[4.1, 0.09, 0.08]} />
          <meshStandardMaterial color="#F59E0B" emissive="#F59E0B" emissiveIntensity={1.6} />
        </mesh>
        <mesh position={[3.45, 6.76, 0.56]} rotation={[0, 0, -0.28]}>
          <boxGeometry args={[4.1, 0.09, 0.08]} />
          <meshStandardMaterial color="#F59E0B" emissive="#F59E0B" emissiveIntensity={1.6} />
        </mesh>

        {/* Left sliding cryo gate (offset Z to eliminate center-seam z-fighting) */}
        <group ref={leftGateRef} position={[-2.18, 3.1, 0.02]}>
          <mesh castShadow>
            <boxGeometry args={[4.0, 6.0, 0.44]} />
            <meshStandardMaterial color="#0F2036" roughness={0.34} metalness={0.7} />
          </mesh>
          <mesh position={[1.72, 0, 0.28]}>
            <boxGeometry args={[0.14, 5.0, 0.08]} />
            <meshStandardMaterial color={accent} emissive={accent} emissiveIntensity={2.0} />
          </mesh>
          <mesh position={[-0.3, 0.35, 0.28]}>
            <boxGeometry args={[2.1, 0.1, 0.08]} />
            <meshStandardMaterial color={secondary} emissive={secondary} emissiveIntensity={1.4} />
          </mesh>
        </group>

        {/* Right sliding cryo gate */}
        <group ref={rightGateRef} position={[2.18, 3.1, -0.02]}>
          <mesh castShadow>
            <boxGeometry args={[4.0, 6.0, 0.44]} />
            <meshStandardMaterial color="#0F2036" roughness={0.34} metalness={0.7} />
          </mesh>
          <mesh position={[-1.72, 0, 0.28]}>
            <boxGeometry args={[0.14, 5.0, 0.08]} />
            <meshStandardMaterial color={accent} emissive={accent} emissiveIntensity={2.0} />
          </mesh>
          <mesh position={[0.3, 0.35, 0.28]}>
            <boxGeometry args={[2.1, 0.1, 0.08]} />
            <meshStandardMaterial color={secondary} emissive={secondary} emissiveIntensity={1.4} />
          </mesh>
        </group>

        {/* Dissolving energy barrier field */}
        <mesh position={[0, 3.1, 0.32]} userData={{ skipAO: true }}>
          <planeGeometry args={[8.6, 6.0]} />
          <meshBasicMaterial
            ref={barrierMatRef}
            color={accent}
            transparent
            opacity={0.18}
            depthWrite={false}
            side={THREE.DoubleSide}
            blending={THREE.AdditiveBlending}
          />
        </mesh>
      </group>

      {/* Volumetric Aurora God-Ray Light Shafts */}
      <group ref={shaftsRef} position={[0, 5.4, 0]} userData={{ skipAO: true }}>
        <mesh position={[0, 0, 0]} rotation={[0.04, 0, 0.08]}>
          <cylinderGeometry args={[1.1, 4.8, 12, 24, 1, true]} />
          <meshBasicMaterial
            color={accent}
            transparent
            opacity={0.045}
            depthWrite={false}
            side={THREE.DoubleSide}
            blending={THREE.AdditiveBlending}
          />
        </mesh>
        <mesh position={[0, 0.6, 0]} rotation={[-0.06, 0.8, -0.05]}>
          <cylinderGeometry args={[0.6, 3.1, 10, 20, 1, true]} />
          <meshBasicMaterial
            color={secondary}
            transparent
            opacity={0.038}
            depthWrite={false}
            side={THREE.DoubleSide}
            blending={THREE.AdditiveBlending}
          />
        </mesh>
      </group>
    </group>
  );
};
