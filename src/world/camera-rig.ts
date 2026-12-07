import type { EcsWorld, EntityId } from '@pierre/ecs';
import type { Camera3D, CameraPose } from '@pierre/ecs/modules/camera-3d';

import { Camera3DDef, getCameraPose } from '@pierre/ecs/modules/camera-3d';

// The camera of the spike page: pitch and field of view are fixed, the distance is tuned until the crowd, the items and
// the fields stay in view all along the target's path.
export const CAMERA_PITCH_DEG = 55;
export const CAMERA_FOV_DEG = 40;
export const CAMERA_DISTANCE_M = 35;

export interface CameraView {
  lens: Camera3D;
  pose: CameraPose;
}

/** The camera entity's lens and pose, as the rig system last wrote them. */
export function readCamera(world: EcsWorld, camera: EntityId): CameraView {
  const lens = world.getStore(Camera3DDef).get(camera);
  if (!lens)
    throw new Error('The camera entity has no lens.');
  return { lens, pose: getCameraPose(world, camera) };
}
