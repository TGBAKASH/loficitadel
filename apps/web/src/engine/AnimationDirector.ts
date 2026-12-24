import * as THREE from 'three';

/**
 * Runtime Skeletal IK, Procedural Blink & Facial Morph Director (`AnimationDirector.ts`).
 *
 * Bridges Blender 4.2's 14 baked NLA actions (`idle_breathe`, `walk_cycle`,
 * `turn_left_scan`, `reach_console`, `analyze_scan`, `veto_slam`, `victory_leap`,
 * `grillz_flex`, etc.) and 12 facial morph targets (`blink_L`, `blink_R`,
 * `brow_furrow`, `snarl_veto`, `squint_scan`, `grin_open`, etc.) with live
 * Three.js bone aim + smooth damped cross-fades at 60fps.
 */

export type YetiMoodState = 'idle' | 'working' | 'alert' | 'veto' | 'success';

const _headWorld = new THREE.Vector3();
const _targetLocal = new THREE.Vector3();
const _tmpQuat = new THREE.Quaternion();
const _euler = new THREE.Euler();

export class YetiAnimationController {
  private readonly root: THREE.Object3D;
  private readonly mixer: THREE.AnimationMixer;
  private readonly actions = new Map<string, THREE.AnimationAction>();
  private readonly morphMeshes: THREE.Mesh[] = [];
  private headBone: THREE.Bone | null = null;
  private spineBone: THREE.Bone | null = null;
  private rightArmBone: THREE.Bone | null = null;
  private currentClipName: string | null = null;
  private nextBlinkAt = 2.4;
  private blinkTimer = 0;

  constructor(root: THREE.Object3D, animations: readonly THREE.AnimationClip[]) {
    this.root = root;
    this.mixer = new THREE.AnimationMixer(root);

    for (const clip of animations) {
      const action = this.mixer.clipAction(clip);
      this.actions.set(clip.name.toLowerCase(), action);
    }

    root.traverse((obj) => {
      if ((obj as THREE.Mesh).isMesh) {
        const mesh = obj as THREE.Mesh;
        if (mesh.morphTargetDictionary && mesh.morphTargetInfluences) {
          this.morphMeshes.push(mesh);
        }
      }
      if ((obj as THREE.Bone).isBone) {
        const n = obj.name.toLowerCase();
        if (n === 'head' || n.endsWith('.head')) this.headBone = obj as THREE.Bone;
        else if (n === 'spine' || n === 'chest') this.spineBone = obj as THREE.Bone;
        else if (n === 'upperarm.r' || n === 'upperarm_r') this.rightArmBone = obj as THREE.Bone;
      }
    });
  }

  hasClip(name: string): boolean {
    return this.actions.has(name.toLowerCase());
  }

  playClip(clipName: string, fadeSec = 0.28): void {
    const key = clipName.toLowerCase();
    if (this.currentClipName === key) return;

    const target =
      this.actions.get(key) ??
      Array.from(this.actions.entries()).find(([k]) => k.includes(key))?.[1] ??
      this.actions.get('idle_breathe');

    if (!target) return;
    target.reset();
    target.enabled = true;
    target.setEffectiveTimeScale(1);
    target.setEffectiveWeight(1);

    const prev = this.currentClipName ? this.actions.get(this.currentClipName) : null;
    if (prev && prev !== target) {
      target.play();
      prev.crossFadeTo(target, fadeSec, true);
    } else {
      target.play();
    }
    this.currentClipName = target.getClip().name.toLowerCase();
  }

  setMorph(name: string, value: number, lerpAlpha = 0.2): void {
    const clamped = Math.max(0, Math.min(1, value));
    for (const mesh of this.morphMeshes) {
      const idx = mesh.morphTargetDictionary?.[name];
      if (idx !== undefined && mesh.morphTargetInfluences) {
        const cur = mesh.morphTargetInfluences[idx] ?? 0;
        mesh.morphTargetInfluences[idx] = THREE.MathUtils.lerp(cur, clamped, lerpAlpha);
      }
    }
  }

  applyMood(mood: YetiMoodState): void {
    if (mood === 'veto') {
      if (this.hasClip('veto_slam')) this.playClip('veto_slam');
      else this.playClip('shield_alert');
      this.setMorph('brow_furrow', 0.9, 0.35);
      this.setMorph('snarl_veto', 0.85, 0.35);
      this.setMorph('grin_open', 0.0, 0.35);
    } else if (mood === 'working') {
      if (this.hasClip('analyze_scan')) this.playClip('analyze_scan');
      else this.playClip('meditate_think');
      this.setMorph('squint_scan', 0.65, 0.25);
      this.setMorph('brow_furrow', 0.3, 0.25);
      this.setMorph('snarl_veto', 0.0, 0.25);
    } else if (mood === 'success') {
      if (this.hasClip('victory_leap')) this.playClip('victory_leap');
      else this.playClip('celebrate_water');
      this.setMorph('grin_open', 0.75, 0.25);
      this.setMorph('brow_raise', 0.5, 0.25);
      this.setMorph('snarl_veto', 0.0, 0.3);
    } else if (mood === 'alert') {
      this.playClip('shield_alert');
      this.setMorph('brow_furrow', 0.6, 0.25);
    } else {
      this.playClip('idle_breathe');
      this.setMorph('brow_furrow', 0.0, 0.15);
      this.setMorph('snarl_veto', 0.0, 0.15);
      this.setMorph('squint_scan', 0.0, 0.15);
      this.setMorph('grin_open', 0.0, 0.15);
    }
  }

  update(delta: number, lookTargetWorld?: THREE.Vector3 | null, reachIntensity = 0): void {
    const dt = Math.min(0.05, Math.max(0.001, delta));
    this.mixer.update(dt);

    // Organic natural blink every 2.8 - 5.2s
    this.blinkTimer += dt;
    let blinkWeight = 0;
    if (this.blinkTimer >= this.nextBlinkAt) {
      const tInBlink = this.blinkTimer - this.nextBlinkAt;
      if (tInBlink < 0.16) {
        blinkWeight = Math.sin((tInBlink / 0.16) * Math.PI);
      } else {
        this.blinkTimer = 0;
        this.nextBlinkAt = 2.6 + Math.random() * 2.8;
      }
    }
    this.setMorph('blink_L', blinkWeight, 0.65);
    this.setMorph('blink_R', blinkWeight, 0.65);

    // Procedural damped head/spine IK aim toward focus crystal or attack target
    if (lookTargetWorld && this.headBone && this.headBone.parent) {
      this.headBone.getWorldPosition(_headWorld);
      _targetLocal.copy(lookTargetWorld);
      this.headBone.parent.worldToLocal(_targetLocal);
      const dx = _targetLocal.x;
      const dy = _targetLocal.y;
      const dz = Math.max(0.2, -_targetLocal.z);
      const yaw = THREE.MathUtils.clamp(Math.atan2(dx, dz), -0.42, 0.42);
      const pitch = THREE.MathUtils.clamp(Math.atan2(-dy, dz), -0.25, 0.25);
      _euler.set(pitch, yaw, 0, 'YXZ');
      _tmpQuat.setFromEuler(_euler);
      this.headBone.quaternion.slerp(_tmpQuat, Math.min(1, dt * 6));
    }

    if (reachIntensity > 0.05 && this.rightArmBone) {
      _euler.set(-0.65 * reachIntensity, 0, 0.2 * reachIntensity);
      _tmpQuat.setFromEuler(_euler);
      this.rightArmBone.quaternion.slerp(_tmpQuat, Math.min(1, dt * 5));
    }

    if (this.spineBone && reachIntensity > 0.05) {
      _euler.set(0.12 * reachIntensity, 0, 0);
      _tmpQuat.setFromEuler(_euler);
      this.spineBone.quaternion.slerp(_tmpQuat, Math.min(1, dt * 4));
    }
  }

  dispose(): void {
    this.mixer.stopAllAction();
    this.mixer.uncacheRoot(this.root);
  }
}
