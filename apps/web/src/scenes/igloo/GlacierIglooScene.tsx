import React from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import { useGLTF } from '@react-three/drei';
import * as THREE from 'three';
import {
  FRAGMENT_SHADER as IGLOO_HEARTH_FRAGMENT_SHADER,
  VERTEX_SHADER as IGLOO_HEARTH_VERTEX_SHADER,
} from '../../shaders/iglooHearthIce.glsl';

/**
 * Interactive 3D Ice-Block Igloo Scene (`GlacierIglooScene.tsx`).
 *
 * Mounts Blender 4.2 `glacier_igloo_lod0.glb` (or `lod1` on low-power GPUs),
 * attaches our custom GLSL hearth-transmission ice shader, gently pushes nearby
 * snow flakes away from the cursor, and smoothly dollies the camera through
 * the arched ice tunnel when the user clicks to enter.
 */
export const GlacierIglooScene: React.FC<{
  hovered: boolean;
  entered: boolean;
  duskProgress: number;
  lowPower: boolean;
  onEnterRequest: () => void;
  onHoverChange: (v: boolean) => void;
}> = ({ hovered, entered, duskProgress, lowPower, onEnterRequest, onHoverChange }) => {
  const { scene } = useGLTF(lowPower ? '/models/glacier_igloo_lod1.glb' : '/models/glacier_igloo_lod0.glb');
  const cloned = React.useMemo(() => scene.clone(true), [scene]);
  const { camera } = useThree();
  const groupRef = React.useRef<THREE.Group>(null);
  const hearthLightRef = React.useRef<THREE.PointLight>(null);
  const pointerWorld = React.useRef(new THREE.Vector3(0, 1.0, 2.2));
  const hoverSmooth = React.useRef(0);
  const duskSmooth = React.useRef(duskProgress);
  const targetCam = React.useRef(new THREE.Vector3(4.2, 2.1, 6.2));
  const targetLook = React.useRef(new THREE.Vector3(0, 0.92, 0.0));
  const curLook = React.useRef(new THREE.Vector3(0, 0.92, 0.0));

  const iceMat = React.useMemo(
    () =>
      new THREE.ShaderMaterial({
        vertexShader: IGLOO_HEARTH_VERTEX_SHADER,
        fragmentShader: IGLOO_HEARTH_FRAGMENT_SHADER,
        transparent: true,
        depthWrite: true,
        uniforms: {
          uTime: { value: 0 },
          uWarmth: { value: 1.0 },
          uDusk: { value: duskProgress },
          uHover: { value: 0 },
          uHearthPos: { value: new THREE.Vector3(0, 0.45, -0.1) },
          uPointerWorld: { value: new THREE.Vector3(0, 1.0, 2.2) },
        },
      }),
    [],
  );

  React.useEffect(() => {
    cloned.traverse((child) => {
      if ((child as THREE.Mesh).isMesh) {
        const mesh = child as THREE.Mesh;
        if (mesh.name.includes('Igloo_Blocks')) {
          mesh.material = iceMat;
        }
        if (mesh.name.includes('Igloo_SnowBase')) {
          mesh.material = new THREE.MeshStandardMaterial({
            color: new THREE.Color('#dbe6f0'),
            roughness: 0.88,
            metalness: 0.02,
          });
        }
        if (mesh.name.includes('Igloo_HearthCore')) {
          mesh.material = new THREE.MeshBasicMaterial({ color: new THREE.Color('#f4a948') });
        }
      }
    });
    return () => {
      iceMat.dispose();
      cloned.traverse((child) => {
        if ((child as THREE.Mesh).isMesh) {
          const mesh = child as THREE.Mesh;
          if (mesh.material && mesh.material !== iceMat) {
            const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
            mats.forEach((m) => m.dispose());
          }
        }
      });
    };
  }, [cloned, iceMat]);

  // Controlled snow drift field that subtly avoids the user's pointer!
  const snowCount = lowPower ? 140 : 260;
  const snowGeo = React.useMemo(() => {
    const g = new THREE.BufferGeometry();
    const pos = new Float32Array(snowCount * 3);
    for (let i = 0; i < snowCount; i++) {
      pos[i * 3] = (Math.random() - 0.5) * 11;
      pos[i * 3 + 1] = Math.random() * 5.2 - 0.2;
      pos[i * 3 + 2] = (Math.random() - 0.5) * 10;
    }
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    return g;
  }, [snowCount]);
  React.useEffect(() => () => snowGeo.dispose(), [snowGeo]);

  const snowRef = React.useRef<THREE.Points>(null);

  useFrame((state, delta) => {
    const dt = Math.min(delta, 0.05);
    const t = state.clock.elapsedTime;
    hoverSmooth.current = THREE.MathUtils.lerp(hoverSmooth.current, hovered ? 1 : 0, dt * 4.5);
    duskSmooth.current = THREE.MathUtils.lerp(duskSmooth.current, duskProgress, dt * 3.0);

    iceMat.uniforms.uTime!.value = t;
    iceMat.uniforms.uDusk!.value = duskSmooth.current;
    iceMat.uniforms.uHover!.value = hoverSmooth.current;
    iceMat.uniforms.uWarmth!.value = (entered ? 1.65 : 0.95) + hoverSmooth.current * 0.65;
    (iceMat.uniforms.uPointerWorld!.value as THREE.Vector3).lerp(pointerWorld.current, dt * 8);

    if (hearthLightRef.current) {
      const flicker = 0.93 + 0.07 * Math.sin(t * 2.8 + Math.sin(t * 1.4));
      hearthLightRef.current.intensity = ((entered ? 15 : 8.5) + hoverSmooth.current * 5.5 + duskSmooth.current * 4.5) * flicker;
    }

    // Smooth camera dolly: outside ridge -> glides cleanly into arched ice tunnel when entered!
    if (entered) {
      targetCam.current.set(0.0, 1.05, 2.35);
      targetLook.current.set(0.0, 0.65, -0.45);
    } else {
      const swayX = Math.sin(t * 0.18) * 0.35 + (hovered ? -0.45 : 0);
      targetCam.current.set(3.85 + swayX, 1.98 - hoverSmooth.current * 0.25, 5.95 - hoverSmooth.current * 0.7);
      targetLook.current.set(0.0, 0.88, 0.15);
    }
    camera.position.lerp(targetCam.current, dt * 2.8);
    curLook.current.lerp(targetLook.current, dt * 3.2);
    camera.lookAt(curLook.current);

    // Subtle snow drift + cursor repulsion
    const pts = snowRef.current;
    if (pts) {
      const attr = pts.geometry.getAttribute('position') as THREE.BufferAttribute;
      const arr = attr.array as Float32Array;
      const px = pointerWorld.current.x;
      const py = pointerWorld.current.y;
      const pz = pointerWorld.current.z;
      for (let i = 0; i < snowCount; i++) {
        const ix = i * 3;
        let x = arr[ix]!;
        let y = arr[ix + 1]! - dt * (0.28 + (i % 5) * 0.04);
        let z = arr[ix + 2]!;
        x += Math.sin(t * 0.45 + i * 0.19) * dt * 0.18;
        if (hovered) {
          const dx = x - px;
          const dy = y - py;
          const dz = z - pz;
          const dist2 = dx * dx + dy * dy + dz * dz;
          if (dist2 < 2.25 && dist2 > 0.001) {
            const push = (1.5 - Math.sqrt(dist2)) * dt * 1.4;
            x += dx * push;
            z += dz * push;
          }
        }
        if (y < -0.4) {
          y = 5.0;
          x = (Math.random() - 0.5) * 11;
          z = (Math.random() - 0.5) * 10;
        }
        arr[ix] = x;
        arr[ix + 1] = y;
        arr[ix + 2] = z;
      }
      attr.needsUpdate = true;
    }
  });

  React.useEffect(() => {
    return () => {
      snowGeo.dispose();
    };
  }, [snowGeo]);

  return (
    <group
      ref={groupRef}
      onPointerOver={(e) => {
        e.stopPropagation();
        onHoverChange(true);
      }}
      onPointerMove={(e) => {
        pointerWorld.current.copy(e.point);
      }}
      onPointerOut={() => onHoverChange(false)}
      onClick={(e) => {
        e.stopPropagation();
        onEnterRequest();
      }}
    >
      <ambientLight intensity={0.75 - duskProgress * 0.35} color={duskProgress > 0.5 ? '#5c7c9e' : '#e4eef7'} />
      <directionalLight
        position={[-5, 7, 5]}
        intensity={1.5 - duskProgress * 0.85}
        color={duskProgress > 0.5 ? '#84b2d8' : '#fff8ee'}
      />
      <pointLight
        ref={hearthLightRef}
        position={[0, 0.52, -0.05]}
        color="#f4a63a"
        distance={8}
        decay={1.8}
        intensity={9.0}
      />
      <primitive object={cloned} position={[0, -0.08, 0]} />
      <points ref={snowRef} geometry={snowGeo}>
        <pointsMaterial
          size={lowPower ? 0.05 : 0.045}
          color={duskProgress > 0.45 ? '#c7dced' : '#ffffff'}
          transparent
          opacity={0.72}
          depthWrite={false}
        />
      </points>
    </group>
  );
};
