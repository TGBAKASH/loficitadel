import React from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';
import {
  DEFAULT_YETI_LOADOUT,
  getArchetypeSpec,
  YETI_FACE_PAD_HEX,
  type YetiAuraTrait,
  type YetiEquippedProps,
  type YetiLoadoutState,
} from '@lofi-citadel/shared-types';
import {
  comicInkCel,
  diamondGrillzSparkle,
  yetiArchetypeFx,
} from '../../shaders';
import {
  YetiAnimationController,
  type YetiMoodState,
} from '../../engine/AnimationDirector';
import { sharedQualityGovernor } from '../../engine/QualityGovernor';

/**
 * Cached GLB asset loader + Canonical `@lofitheyeti` 3D Avatar Engine (`GlbAsset.tsx`).
 * Powers:
 *  - All 12 top-tier archetype shaders on 1 shared rigged GLB (`yetiArchetypeFx`)
 *  - Live 0ms Face Pad color swap (`Blue` / `Pink` / `Purple` / `Cyan` / `Crimson` / `Obsidian` / `Gold`)
 *  - Live 0ms Mouth swap (`diamond_grillz` w/ rainbow shader, `smirk_chill`, `ice_breath`, `zipper`, `bone_mouth`)
 *  - Live 0ms Eye swap (`chill_oval`, `cosmic_glow`, `third_eye`, `matrix_shades`, `energy_scouter`, `snow_goggles`)
 *  - Inverted-hull Comic-Ink Outline (`comicInkCel`) with 1-click toggle to pure Studio PBR!
 *  - Real internal Blender X-Ray skeleton (`yeti_xray_bones_lod0.glb`) for `xray_spectral`!
 *  - All 16 modular Blender 4.2 props + 6 procedural 3D auras!
 */

const gltfCache = new Map<string, Promise<GLTF | null>>();
const sharedLoader = new GLTFLoader(THREE.DefaultLoadingManager);
sharedLoader.setMeshoptDecoder(MeshoptDecoder);

function loadCachedGlb(url: string): Promise<GLTF | null> {
  let promise = gltfCache.get(url);
  if (!promise) {
    promise = new Promise<GLTF | null>((resolve) => {
      sharedLoader.load(
        url,
        (gltf) => resolve(gltf),
        undefined,
        () => resolve(null),
      );
    });
    gltfCache.set(url, promise);
  }
  return promise;
}

export interface GlbModelProps {
  url: string;
  position?: [number, number, number];
  rotation?: [number, number, number];
  scale?: number | [number, number, number];
  activeAction?: string;
  accentOverride?: string;
  fallback?: React.ReactNode;
}

export const GlbModel: React.FC<GlbModelProps> = ({
  url,
  position = [0, 0, 0],
  rotation = [0, 0, 0],
  scale = 1,
  activeAction,
  accentOverride,
  fallback = null,
}) => {
  const [gltf, setGltf] = React.useState<GLTF | null>(null);
  const mixerRef = React.useRef<THREE.AnimationMixer | null>(null);

  React.useEffect(() => {
    let mounted = true;
    void loadCachedGlb(url).then((loaded) => {
      if (mounted) setGltf(loaded);
    });
    return () => {
      mounted = false;
    };
  }, [url]);

  const clonedScene = React.useMemo(() => {
    if (!gltf) return null;
    const obj = gltf.animations.length > 0 ? cloneSkinned(gltf.scene) : gltf.scene.clone(true);
    obj.traverse((child) => {
      if ((child as THREE.Mesh).isMesh) {
        const mesh = child as THREE.Mesh;
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        if (accentOverride && mesh.material) {
          const mat = (mesh.material as THREE.MeshStandardMaterial).clone();
          if (mat.emissive && mat.emissive.r + mat.emissive.g + mat.emissive.b > 0.1) {
            mat.emissive.set(accentOverride);
            mat.emissiveIntensity = 1.6;
          }
          mesh.material = mat;
        }
      }
    });
    return obj;
  }, [gltf, accentOverride]);

  React.useEffect(() => {
    if (!gltf || !clonedScene || gltf.animations.length === 0) return;
    const mixer = new THREE.AnimationMixer(clonedScene);
    mixerRef.current = mixer;
    const match =
      (activeAction && gltf.animations.find((a) => a.name.toLowerCase().includes(activeAction.toLowerCase()))) ||
      gltf.animations[0];
    if (match) {
      const action = mixer.clipAction(match);
      action.reset().fadeIn(0.25).play();
    }
    return () => {
      mixer.stopAllAction();
      mixerRef.current = null;
    };
  }, [gltf, clonedScene, activeAction]);

  useFrame((_state, delta) => {
    mixerRef.current?.update(Math.min(delta, 0.05));
  });

  if (!clonedScene) return <>{fallback}</>;
  return <primitive object={clonedScene} position={position} rotation={rotation} scale={scale} />;
};

/** Procedural 3D background aura ring/halo tied to TradePort `Background Accessory`. */
const YetiAuraHalo: React.FC<{ aura: YetiAuraTrait }> = ({ aura }) => {
  const ref = React.useRef<THREE.Group>(null);
  useFrame(({ clock }, delta) => {
    if (!ref.current) return;
    ref.current.rotation.y += delta * 0.45;
    ref.current.position.y = 1.55 + Math.sin(clock.elapsedTime * 1.4) * 0.06;
  });

  if (aura === 'none') return null;

  if (aura === 'frozen_mandala') {
    return (
      <group ref={ref} position={[0, 1.55, -0.55]}>
        <mesh>
          <torusGeometry args={[1.18, 0.025, 8, 6]} />
          <meshStandardMaterial color="#7DD3FC" emissive="#38BDF8" emissiveIntensity={1.6} />
        </mesh>
        <mesh rotation={[0, 0, Math.PI / 6]}>
          <torusGeometry args={[0.92, 0.02, 8, 6]} />
          <meshStandardMaterial color="#BAE6FD" emissive="#2DD4BF" emissiveIntensity={1.4} />
        </mesh>
      </group>
    );
  }

  if (aura === 'sunburst_gold') {
    return (
      <group ref={ref} position={[0, 1.65, -0.52]}>
        {Array.from({ length: 8 }).map((_, i) => (
          <mesh key={i} rotation={[0, 0, (i * Math.PI) / 4]}>
            <boxGeometry args={[0.07, 2.3, 0.02]} />
            <meshStandardMaterial color="#F59E0B" emissive="#FBBF24" emissiveIntensity={1.3} transparent opacity={0.72} />
          </mesh>
        ))}
      </group>
    );
  }

  if (aura === 'green_candles') {
    return (
      <group ref={ref} position={[0, 1.4, -0.5]}>
        {[-0.95, -0.52, 0.52, 0.95].map((x, i) => (
          <mesh key={i} position={[x, (i % 2 === 0 ? 0.15 : -0.1), 0]}>
            <boxGeometry args={[0.14, 0.72 + (i % 2) * 0.4, 0.08]} />
            <meshStandardMaterial color="#10B981" emissive="#2DD4BF" emissiveIntensity={1.35} />
          </mesh>
        ))}
      </group>
    );
  }

  if (aura === 'blue_flames') {
    return (
      <group ref={ref} position={[0, 1.3, -0.45]}>
        {[-0.78, -0.35, 0.35, 0.78].map((x, i) => (
          <mesh key={i} position={[x, -0.1 + (i % 2) * 0.25, 0]}>
            <coneGeometry args={[0.24, 1.25, 6]} />
            <meshStandardMaterial color="#38BDF8" emissive="#0EA5E9" emissiveIntensity={1.6} transparent opacity={0.62} />
          </mesh>
        ))}
      </group>
    );
  }

  if (aura === 'crescent_moon') {
    return <GlbModel url="/models/prop_crescent_moon_lod0.glb" position={[0, 2.25, -0.38]} scale={1.15} />;
  }

  // aurora_borealis
  return (
    <group ref={ref} position={[0, 1.6, -0.45]}>
      <mesh rotation={[Math.PI / 2, 0, 0]}>
        <torusGeometry args={[1.05, 0.055, 10, 40]} />
        <meshStandardMaterial color="#2DD4BF" emissive="#38BDF8" emissiveIntensity={1.5} transparent opacity={0.68} />
      </mesh>
    </group>
  );
};

export interface CanonicalYetiAvatarProps {
  loadout?: YetiLoadoutState;
  position?: [number, number, number];
  rotation?: [number, number, number];
  scale?: number;
  lod?: 'lod0' | 'lod1' | 'lod2';
  /** Legacy compatibility prop — overrides headGear/backGear when set */
  props?: YetiEquippedProps;
  activeAction?: string;
  showAura?: boolean;
  onClick?: () => void;
}

function classifyPartGroup(name: string): {
  isFur: boolean;
  isSkin: boolean;
  isHorns: boolean;
  eyeKey: string | null;
  mouthKey: string | null;
} {
  const n = name.toLowerCase();
  const isFur = n.includes('torso') || n.includes('furbody') || n.includes('cranium') || n.includes('spike') || n.includes('arm') || n.includes('leg');
  const isSkin = n.includes('facepad') || n.includes('skinparts') || n.includes('browridge') || n.includes('snout') || n.includes('ear') || n.includes('palm') || n.includes('foot') || n.includes('toe');
  const isHorns = n.includes('horn');
  const eyeKey = n.includes('eyechill') || n.includes('eyes_chill')
    ? 'chill_oval'
    : n.includes('eyecos') || n.includes('eyes_cosmic')
      ? 'cosmic_glow'
      : n.includes('eyethird') || n.includes('eyes_thirdeye')
        ? 'third_eye'
        : n.includes('shades') || n.includes('eyes_matrix')
          ? 'matrix_shades'
          : n.includes('scouter') || n.includes('eyes_scouter')
            ? 'energy_scouter'
            : null;
  const mouthKey = n.includes('grillz')
    ? 'diamond_grillz'
    : n.includes('smirk')
      ? 'smirk_chill'
      : n.includes('iceb') || n.includes('icebreath')
        ? 'ice_breath'
        : n.includes('zip')
          ? 'zipper'
          : n.includes('bone')
            ? 'bone_mouth'
            : null;
  return { isFur, isSkin, isHorns, eyeKey, mouthKey };
}

export const CanonicalYetiAvatar: React.FC<CanonicalYetiAvatarProps> = ({
  loadout = DEFAULT_YETI_LOADOUT,
  position = [0, 0, 0],
  rotation = [0, 0, 0],
  scale = 1.35,
  lod = 'lod0',
  props: legacyProps,
  activeAction,
  showAura = true,
  onClick,
}) => {
  const url = `/models/lofi_yeti_${lod}.glb`;
  const [gltf, setGltf] = React.useState<GLTF | null>(null);
  const animCtrlRef = React.useRef<YetiAnimationController | null>(null);
  const furMatRef = React.useRef<THREE.ShaderMaterial | null>(null);
  const grillzMatRef = React.useRef<THREE.ShaderMaterial | null>(null);
  const outlineMatRef = React.useRef<THREE.ShaderMaterial | null>(null);

  const arch = React.useMemo(() => getArchetypeSpec(loadout.archetypeId), [loadout.archetypeId]);
  const padHex = YETI_FACE_PAD_HEX[loadout.facePad] ?? YETI_FACE_PAD_HEX.blue;
  const effectiveAction = activeAction ?? loadout.action ?? 'grillz_flex';

  React.useEffect(() => {
    let mounted = true;
    void loadCachedGlb(url).then((loaded) => {
      if (mounted) setGltf(loaded);
    });
    return () => {
      mounted = false;
    };
  }, [url]);

  const { sceneRoot, disposeFn } = React.useMemo(() => {
    if (!gltf) return { sceneRoot: null, disposeFn: () => {} };
    const root = cloneSkinned(gltf.scene);
    const disposables: Array<{ dispose: () => void }> = [];

    const furShaderMat = new THREE.ShaderMaterial({
      vertexShader: yetiArchetypeFx.VERTEX_SHADER,
      fragmentShader: yetiArchetypeFx.FRAGMENT_SHADER,
      uniforms: {
        uTime: { value: 0 },
        uMode: { value: arch.shaderMode },
        uCelBlend: { value: loadout.renderStyle === 'comic_cel' ? 0.9 : 0.12 },
        uBaseColor: { value: new THREE.Color(arch.furHex) },
        uAccentColor: { value: new THREE.Color(arch.accentHex) },
        uLightDir: { value: new THREE.Vector3(0.45, 0.72, 0.65).normalize() },
      },
      transparent: arch.shaderMode === 1 || arch.shaderMode === 5 || arch.shaderMode === 7,
      depthWrite: arch.shaderMode !== 7,
      skinning: true,
    } as THREE.ShaderMaterialParameters & { skinning?: boolean });
    disposables.push(furShaderMat);
    furMatRef.current = furShaderMat;

    const grillzMat = new THREE.ShaderMaterial({
      vertexShader: diamondGrillzSparkle.VERTEX_SHADER,
      fragmentShader: diamondGrillzSparkle.FRAGMENT_SHADER,
      uniforms: { uTime: { value: 0 } },
      skinning: true,
    } as THREE.ShaderMaterialParameters & { skinning?: boolean });
    disposables.push(grillzMat);
    grillzMatRef.current = grillzMat;

    const outlineMat = new THREE.ShaderMaterial({
      vertexShader: comicInkCel.VERTEX_SHADER,
      fragmentShader: comicInkCel.FRAGMENT_SHADER,
      uniforms: {
        uOutlineWidth: { value: arch.id === 'gold_outline' ? 0.022 : 0.015 },
        uOutlineColor: { value: new THREE.Color(arch.outlineHex) },
        uGlowIntensity: { value: arch.id === 'gold_outline' ? 1.55 : 0.15 },
        uTime: { value: 0 },
      },
      side: THREE.BackSide,
      skinning: true,
    } as THREE.ShaderMaterialParameters & { skinning?: boolean });
    disposables.push(outlineMat);
    outlineMatRef.current = outlineMat;

    const skinColor = new THREE.Color(padHex.hex);
    const lipColor = new THREE.Color(padHex.lipHex);
    const showOutline =
      (loadout.renderStyle === 'comic_cel' || arch.id === 'gold_outline') &&
      lod !== 'lod2' &&
      sharedQualityGovernor.getConfig().resolvedTier !== 'smooth';

    const toOutline: THREE.SkinnedMesh[] = [];

    root.traverse((child) => {
      if (!(child as THREE.Mesh).isMesh) return;
      const mesh = child as THREE.Mesh;
      const groupInfo = classifyPartGroup(mesh.name || mesh.parent?.name || '');

      // Check parent chain too because glTF multi-material splits create sub-meshes named `Grillz_LipFrame_1`
      const matName = Array.isArray(mesh.material)
        ? mesh.material.map((m) => m.name).join(' ').toLowerCase()
        : (mesh.material as THREE.Material)?.name?.toLowerCase() ?? '';

      mesh.castShadow = arch.shaderMode !== 7;
      mesh.receiveShadow = true;

      // Toggle eye meshes
      if (groupInfo.eyeKey) {
        const wantEyes =
          groupInfo.eyeKey === loadout.eyes ||
          (loadout.eyes === 'snow_goggles' && groupInfo.eyeKey === 'chill_oval') ||
          (loadout.eyes === 'third_eye' && groupInfo.eyeKey === 'chill_oval');
        mesh.visible = wantEyes;
      }

      // Toggle mouth meshes
      if (groupInfo.mouthKey) {
        mesh.visible = groupInfo.mouthKey === loadout.mouth;
      }

      // Horns visibility (hidden for diving_helm / faceted_mask / paladin_helm / none)
      if (groupInfo.isHorns) {
        mesh.visible = !['diving_helm', 'paladin_helm', 'none'].includes(loadout.headGear);
      }

      // Assign archetype fur shader, skin palette, lip tint, or diamond grillz sparkle!
      if (matName.includes('lofi_yeti_fur') || (groupInfo.isFur && !groupInfo.isSkin && !matName.includes('obsidian'))) {
        mesh.material = furShaderMat;
        if (showOutline && (mesh as THREE.SkinnedMesh).isSkinnedMesh) {
          toOutline.push(mesh as THREE.SkinnedMesh);
        }
      } else if (matName.includes('lofi_yeti_grillz')) {
        mesh.material = grillzMat;
      } else if (matName.includes('lofi_yeti_lips')) {
        const m = (mesh.material as THREE.MeshStandardMaterial).clone();
        m.color.copy(lipColor);
        m.roughness = 0.28;
        if (arch.shaderMode === 7) {
          m.transparent = true;
          m.opacity = 0.45;
        }
        mesh.material = m;
        disposables.push(m);
      } else if (matName.includes('lofi_yeti_skin')) {
        const m = (mesh.material as THREE.MeshStandardMaterial).clone();
        m.color.copy(skinColor);
        m.roughness = arch.id === 'gold_outline' ? 0.85 : 0.42;
        if (arch.shaderMode === 7) {
          m.transparent = true;
          m.opacity = 0.36;
        }
        mesh.material = m;
        disposables.push(m);
        if (showOutline && (mesh as THREE.SkinnedMesh).isSkinnedMesh && (groupInfo.isSkin || groupInfo.isHorns)) {
          toOutline.push(mesh as THREE.SkinnedMesh);
        }
      } else if (matName.includes('arctic_emission_aqua') && groupInfo.eyeKey === 'cosmic_glow') {
        const m = (mesh.material as THREE.MeshStandardMaterial).clone();
        m.color.set(arch.accentHex);
        m.emissive.set(arch.accentHex);
        m.emissiveIntensity = 1.9;
        mesh.material = m;
        disposables.push(m);
      }
    });

    // Attach inverted-hull ink outlines sharing the live skeleton so animations never drift!
    for (const srcMesh of toOutline) {
      if (!srcMesh.parent || !srcMesh.visible) continue;
      const outlineMesh = new THREE.SkinnedMesh(srcMesh.geometry, outlineMat);
      outlineMesh.bind(srcMesh.skeleton, srcMesh.bindMatrix);
      outlineMesh.name = `${srcMesh.name}_InkOutline`;
      outlineMesh.frustumCulled = false;
      outlineMesh.renderOrder = -1;
      srcMesh.parent.add(outlineMesh);
    }

    return {
      sceneRoot: root,
      disposeFn: () => {
        disposables.forEach((d) => d.dispose());
      },
    };
  }, [gltf, arch, padHex, loadout.eyes, loadout.mouth, loadout.headGear, loadout.renderStyle, lod]);

  React.useEffect(() => disposeFn, [disposeFn]);

  React.useEffect(() => {
    if (!gltf || !sceneRoot || gltf.animations.length === 0) return;
    const ctrl = new YetiAnimationController(sceneRoot, gltf.animations);
    animCtrlRef.current = ctrl;
    ctrl.playClip(effectiveAction, 0.25);
    const actLow = effectiveAction.toLowerCase();
    const mood: YetiMoodState =
      actLow.includes('veto') || actLow.includes('alert')
        ? 'veto'
        : actLow.includes('analyze') || actLow.includes('meditate') || actLow.includes('scan')
          ? 'working'
          : actLow.includes('celebrate') || actLow.includes('victory') || actLow.includes('grillz')
            ? 'success'
            : 'idle';
    if (mood === 'working') ctrl.setMorph('squint_scan', 0.55, 1.0);
    else if (mood === 'veto') {
      ctrl.setMorph('brow_furrow', 0.85, 1.0);
      ctrl.setMorph('snarl_veto', 0.75, 1.0);
    } else if (mood === 'success') {
      ctrl.setMorph('grin_open', 0.65, 1.0);
    }
    return () => {
      ctrl.dispose();
      animCtrlRef.current = null;
    };
  }, [gltf, sceneRoot, effectiveAction]);

  useFrame(({ clock }, delta) => {
    const t = clock.elapsedTime;
    animCtrlRef.current?.update(delta);
    const fu = furMatRef.current?.uniforms;
    if (fu) {
      if (fu.uTime) fu.uTime.value = t;
      if (fu.uMode) fu.uMode.value = arch.shaderMode;
      if (fu.uCelBlend) fu.uCelBlend.value = loadout.renderStyle === 'comic_cel' ? 0.9 : 0.12;
      if (fu.uBaseColor) (fu.uBaseColor.value as THREE.Color).set(arch.furHex);
      if (fu.uAccentColor) (fu.uAccentColor.value as THREE.Color).set(arch.accentHex);
    }
    if (grillzMatRef.current?.uniforms.uTime) grillzMatRef.current.uniforms.uTime.value = t;
    const ou = outlineMatRef.current?.uniforms;
    if (ou) {
      if (ou.uTime) ou.uTime.value = t;
      if (ou.uOutlineColor) (ou.uOutlineColor.value as THREE.Color).set(arch.outlineHex);
      if (ou.uOutlineWidth) ou.uOutlineWidth.value = arch.id === 'gold_outline' ? 0.022 : 0.015;
    }
  });

  // Resolve active props from either new canonical loadout or legacy booleans
  const showCrown = loadout.headGear === 'crown_frost' || Boolean(legacyProps?.crown);
  const showDivingHelm = loadout.headGear === 'diving_helm' || Boolean(legacyProps?.walrusHelm);
  const showFacetedMask = loadout.headGear === 'faceted_mask';
  const showHeadphones = loadout.headGear === 'headphones_vibe';
  const showPaladinHelm = loadout.headGear === 'paladin_helm';
  const showSnowGoggles = loadout.eyes === 'snow_goggles';

  const showSnowboard = loadout.backGear === 'lofi_snowboard';
  const showRoyalCape = loadout.backGear === 'royal_cape';
  const showWalrusTee = loadout.backGear === 'walrus_tee';
  const showWings = loadout.backGear === 'aurora_wings' || Boolean(legacyProps?.auroraWings);
  const showSolarVest = loadout.backGear === 'solar_vest' || Boolean(legacyProps?.solarVest);
  const showChain = loadout.backGear === 'iced_sui_chain';
  const showMug = loadout.backGear === 'sui_tea_mug';
  const showStaff = loadout.backGear === 'cryo_staff' || Boolean(legacyProps?.cryoStaff);

  return (
    <group position={position} rotation={rotation} scale={scale} onClick={onClick}>
      {sceneRoot && <primitive object={sceneRoot} />}

      {/* Real Internal Blender X-Ray Skeleton inside translucent shell (`#3080`!) */}
      {arch.id === 'xray_spectral' && (
        <GlbModel url="/models/yeti_xray_bones_lod0.glb" scale={0.96} />
      )}

      {/* Head Gear */}
      {showCrown && <GlbModel url="/models/prop_crown_frost_lod0.glb" position={[0, 2.74, 0.02]} scale={0.98} />}
      {showDivingHelm && <GlbModel url="/models/prop_diving_helm_lod0.glb" position={[0, 2.38, 0.02]} scale={1.06} />}
      {showFacetedMask && <GlbModel url="/models/prop_faceted_mask_lod0.glb" position={[0, 2.36, 0.06]} scale={1.08} />}
      {showHeadphones && <GlbModel url="/models/prop_headphones_vibe_lod0.glb" position={[0, 2.40, 0.02]} scale={1.02} />}
      {showPaladinHelm && <GlbModel url="/models/prop_paladin_helm_lod0.glb" position={[0, 2.52, 0.02]} scale={1.02} />}
      {showSnowGoggles && <GlbModel url="/models/prop_snow_goggles_lod0.glb" position={[0, 2.40, 0.05]} scale={1.02} />}

      {/* Back & Apparel Accessories */}
      {showSnowboard && <GlbModel url="/models/prop_lofi_snowboard_lod0.glb" position={[0.04, 1.54, -0.44]} rotation={[0.08, 0.05, -0.18]} scale={0.95} />}
      {showRoyalCape && <GlbModel url="/models/prop_royal_cape_lod0.glb" position={[0, 1.98, -0.05]} scale={1.05} />}
      {showWalrusTee && <GlbModel url="/models/prop_walrus_tee_lod0.glb" position={[0, 1.54, 0.0]} scale={1.08} />}
      {showSolarVest && <GlbModel url="/models/prop_solar_vest_lod0.glb" position={[0, 1.54, 0.0]} scale={1.08} />}
      {showWings && <GlbModel url="/models/prop_aurora_wings_lod0.glb" position={[0, 1.72, -0.34]} scale={1.12} />}
      {showChain && <GlbModel url="/models/prop_iced_sui_chain_lod0.glb" position={[0, 1.82, 0.08]} scale={1.04} />}
      {showMug && <GlbModel url="/models/prop_sui_tea_mug_lod0.glb" position={[0.88, 1.02, 0.25]} scale={1.0} />}
      {showStaff && (
        <GlbModel
          url="/models/prop_cryo_staff_lod0.glb"
          position={[0.84, 0.0, 0.26]}
          rotation={[0.06, 0, -0.14]}
          scale={0.92}
        />
      )}

      {/* Background Accessory Aura */}
      {showAura && <YetiAuraHalo aura={loadout.aura} />}
    </group>
  );
};

/** Legacy wrapper keeping existing scene imports compiling while upgrading them to Canonical Yeti! */
export const YetiAvatarWithProps: React.FC<{
  position?: [number, number, number];
  rotation?: [number, number, number];
  scale?: number;
  activeAction?: string;
  props: YetiEquippedProps;
  loadout?: YetiLoadoutState;
}> = ({ position, rotation, scale, activeAction, props, loadout }) => (
  <CanonicalYetiAvatar
    position={position}
    rotation={rotation}
    scale={scale}
    activeAction={activeAction}
    props={props}
    loadout={loadout ?? DEFAULT_YETI_LOADOUT}
  />
);
