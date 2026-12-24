import * as THREE from 'three';

/**
 * Split-Pane & Frustum Offset Camera Choreographer (`CameraChoreographer.ts`).
 *
 * Uses `PerspectiveCamera.setViewOffset` for stage overlay occlusion AND
 * aspect-aware distance pullback when narrow Split 3D panes compress horizontal FOV
 * so rings, archways, and canyon walls never clip at left/right borders!
 */

export interface CameraPresetTarget {
  readonly position: [number, number, number];
  readonly target: [number, number, number];
  readonly fov?: number;
}

export function computeAspectFitPosition(
  pos: [number, number, number],
  target: [number, number, number],
  aspect: number,
): [number, number, number] {
  if (!Number.isFinite(aspect) || aspect <= 0 || aspect >= 1.08) return pos;
  const pull = THREE.MathUtils.clamp(1.08 / Math.max(0.55, aspect), 1.0, 1.42);
  const tx = target[0];
  const ty = target[1];
  const tz = target[2];
  return [
    tx + (pos[0] - tx) * pull,
    ty + (pos[1] - ty) * Math.min(1.22, 1 + (pull - 1) * 0.55),
    tz + (pos[2] - tz) * pull,
  ];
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
