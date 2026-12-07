import type { PerspectiveCamera } from 'three/webgpu';

import type { CameraView } from '@/world/camera-rig';

/** Copies the engine camera's pose and lens onto the Three.js camera, as ProcPlanet's `syncThreeCamera` does. */
export function syncThreeCamera(view: CameraView, threeCamera: PerspectiveCamera): void {
  const { lens, pose } = view;
  threeCamera.position.set(pose.position.x, pose.position.y, pose.position.z);
  threeCamera.quaternion.set(pose.rotation.x, pose.rotation.y, pose.rotation.z, pose.rotation.w);
  threeCamera.fov = (lens.fovY * 180) / Math.PI;
  threeCamera.aspect = lens.viewportW / lens.viewportH;
  threeCamera.near = lens.near;
  threeCamera.far = lens.far;
  threeCamera.updateProjectionMatrix();
}
