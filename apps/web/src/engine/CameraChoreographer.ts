import * as THREE from 'three';

/**
 * Split-Pane & Frustum Offset Camera Choreographer (`CameraChoreographer.ts`).
 *
 * Uses `PerspectiveCamera.setViewOffset` so when desktop shows Split 3D mode
 * (2D terminal inspector panel on the left, live 3D world on the right), the active
 * 3D focal subject centers cleanly in the unobstructed viewport instead of getting
 * clipped behind the frosted panel!
 */

export interface CameraPresetTarget {
  readonly position: [number, number, number];
  readonly target: [number, number, number];
  readonly fov?: number;
}

export function applySplitViewportFrustum(
  camera: THREE.PerspectiveCamera,
  width: number,
  height: number,
  leftPanelOcclusionRatio: number,
): void {
  if (width <= 0 || height <= 0) return;
  const clamped = Math.max(0, Math.min(0.45, leftPanelOcclusionRatio));
  if (clamped < 0.02) {
    camera.clearViewOffset();
    camera.updateProjectionMatrix();
    return;
  }
  // Shift virtual principal point rightwards so world origin lands centered in visible right pane
  const shiftX = -width * clamped * 0.5;
  camera.setViewOffset(width, height, shiftX, 0, width, height);
  camera.updateProjectionMatrix();
}

export function dampCameraToPreset(
  camera: THREE.PerspectiveCamera,
  controlsTarget: THREE.Vector3,
  preset: CameraPresetTarget,
  deltaSec: number,
  smoothing = 4.2,
): void {
  const alpha = 1 - Math.exp(-smoothing * Math.min(0.05, Math.max(0.001, deltaSec)));
  camera.position.x = THREE.MathUtils.lerp(camera.position.x, preset.position[0], alpha);
  camera.position.y = THREE.MathUtils.lerp(camera.position.y, preset.position[1], alpha);
  camera.position.z = THREE.MathUtils.lerp(camera.position.z, preset.position[2], alpha);

  controlsTarget.x = THREE.MathUtils.lerp(controlsTarget.x, preset.target[0], alpha);
  controlsTarget.y = THREE.MathUtils.lerp(controlsTarget.y, preset.target[1], alpha);
  controlsTarget.z = THREE.MathUtils.lerp(controlsTarget.z, preset.target[2], alpha);

  if (preset.fov && Math.abs(camera.fov - preset.fov) > 0.1) {
    camera.fov = THREE.MathUtils.lerp(camera.fov, preset.fov, alpha);
    camera.updateProjectionMatrix();
  }
}
