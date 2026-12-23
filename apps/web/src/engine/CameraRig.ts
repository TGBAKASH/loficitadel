import * as THREE from 'three';

/**
 * District Camera Rig (`CameraRig.ts`)
 * Smooth Catmull-Rom spline rail tour, critically damped spring transitions,
 * bounding-box framing solver, collision clamp, and hit-stop shake impulse.
 */

export interface CameraKeyframe {
  readonly id: string;
  readonly position: [number, number, number];
  readonly target: [number, number, number];
  readonly fov?: number;
}

export const SANCTUARY_TOUR_KEYFRAMES: readonly CameraKeyframe[] = [
  { id: 'overview', position: [0, 9.5, 22], target: [0, 1.5, 0], fov: 46 },
  { id: 'walrus-spire', position: [12, 4.8, 12], target: [7, 2.2, 0], fov: 42 },
  { id: 'vault-gate', position: [-10, 4.4, 10], target: [-6.5, 2.0, -2], fov: 42 },
  { id: 'wellspring-court', position: [0, 5.2, -16], target: [0, 1.6, -5], fov: 44 },
  { id: 'hero-close', position: [2.8, 2.8, 7.6], target: [0, 1.7, 0], fov: 38 },
];

export class CitadelCameraRig {
  private readonly targetPos = new THREE.Vector3(0, 8, 20);
  private readonly targetLook = new THREE.Vector3(0, 1.4, 0);
  private readonly posVel = new THREE.Vector3();
  private readonly lookVel = new THREE.Vector3();
  private readonly desiredPos = new THREE.Vector3(0, 8, 20);
  private readonly desiredLook = new THREE.Vector3(0, 1.4, 0);
  private readonly shakeOffset = new THREE.Vector3();

  private shakeMagnitude = 0;
  private tourCurve: THREE.CatmullRomCurve3 | null = null;
  private tourLookCurve: THREE.CatmullRomCurve3 | null = null;
  private tourActive = false;
  private tourProgress = 0;
  private tourDurationSec = 26;

  setTarget(position: [number, number, number], target: [number, number, number]): void {
    this.tourActive = false;
    this.desiredPos.set(position[0], Math.max(1.2, position[1]), position[2]);
    this.desiredLook.set(target[0], target[1], target[2]);
  }

  frameObject(object: THREE.Object3D, fovDeg = 45, padding = 1.45): void {
    const box = new THREE.Box3().setFromObject(object);
    if (box.isEmpty()) return;
    const center = box.getCenter(new THREE.Vector3());
    const size = box.getSize(new THREE.Vector3());
    const maxDim = Math.max(size.x, size.y, size.z);
    const fovRad = THREE.MathUtils.degToRad(fovDeg);
    const dist = (maxDim / (2 * Math.tan(fovRad / 2))) * padding;
    this.setTarget([center.x + dist * 0.45, center.y + dist * 0.35, center.z + dist], [center.x, center.y, center.z]);
  }

  startTour(keyframes: readonly CameraKeyframe[] = SANCTUARY_TOUR_KEYFRAMES, durationSec = 26): void {
    if (keyframes.length < 2) return;
    this.tourCurve = new THREE.CatmullRomCurve3(
      keyframes.map((k) => new THREE.Vector3(...k.position)),
      true,
      'centripetal',
    );
    this.tourLookCurve = new THREE.CatmullRomCurve3(
      keyframes.map((k) => new THREE.Vector3(...k.target)),
      true,
      'centripetal',
    );
    this.tourDurationSec = Math.max(8, durationSec);
    this.tourProgress = 0;
    this.tourActive = true;
  }

  stopTour(): void {
    this.tourActive = false;
  }

  addShake(intensity: number): void {
    this.shakeMagnitude = Math.min(1.2, this.shakeMagnitude + intensity);
  }

  update(camera: THREE.PerspectiveCamera, lookAtOut: THREE.Vector3, deltaSec: number): void {
    const dt = Math.min(deltaSec, 0.05);

    if (this.tourActive && this.tourCurve && this.tourLookCurve) {
      this.tourProgress = (this.tourProgress + dt / this.tourDurationSec) % 1;
      this.tourCurve.getPointAt(this.tourProgress, this.desiredPos);
      this.tourLookCurve.getPointAt(this.tourProgress, this.desiredLook);
    }

    // Critically damped spring step (snappy arrival on district change)
    const omega = 8.4;
    const exp = Math.exp(-omega * dt);
    const dampVec = (cur: THREE.Vector3, vel: THREE.Vector3, dst: THREE.Vector3): void => {
      const dx = cur.x - dst.x;
      const dy = cur.y - dst.y;
      const dz = cur.z - dst.z;
      const tx = (vel.x + omega * dx) * dt;
      const ty = (vel.y + omega * dy) * dt;
      const tz = (vel.z + omega * dz) * dt;
      vel.x = (vel.x - omega * tx) * exp;
      vel.y = (vel.y - omega * ty) * exp;
      vel.z = (vel.z - omega * tz) * exp;
      cur.x = dst.x + (dx + tx) * exp;
      cur.y = dst.y + (dy + ty) * exp;
      cur.z = dst.z + (dz + tz) * exp;
    };

    dampVec(this.targetPos, this.posVel, this.desiredPos);
    dampVec(this.targetLook, this.lookVel, this.desiredLook);

    // Decay hit-stop camera shake
    if (this.shakeMagnitude > 0.002) {
      const t = performance.now() * 0.06;
      this.shakeOffset.set(
        Math.sin(t * 2.1) * this.shakeMagnitude * 0.25,
        Math.cos(t * 3.3) * this.shakeMagnitude * 0.2,
        Math.sin(t * 1.7) * this.shakeMagnitude * 0.15,
      );
      this.shakeMagnitude *= Math.exp(-10 * dt);
    } else {
      this.shakeOffset.set(0, 0, 0);
      this.shakeMagnitude = 0;
    }

    camera.position.copy(this.targetPos).add(this.shakeOffset);
    camera.position.y = Math.max(1.0, camera.position.y);
    lookAtOut.copy(this.targetLook);
    camera.lookAt(lookAtOut);
  }
}
