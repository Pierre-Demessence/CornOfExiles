import type { EcsWorld, EntityId } from '@pierre/ecs';
import type { Camera3D, CameraPose } from '@pierre/ecs/modules/camera-3d';

import { Camera3DDef, getCameraPose, makeCamera3D, orbitPose, screenPointToRay } from '@pierre/ecs/modules/camera-3d';

// The camera of the spike page: pitch and field of view are fixed, the distance is tuned until the crowd, the items and
// the fields stay in view all along the target's path.
export const CAMERA_PITCH_DEG = 55;
export const CAMERA_FOV_DEG = 40;
// 48 m keeps every enemy centre of the 300-enemy crowd in view for 30 s (it needs 44.3 m at 60 fps and 46.7 m at 50 ms frames; see `world.test.ts`); the
// items and the fields are checked against it by M1.6.
export const CAMERA_DISTANCE_M = 48;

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

/**
 * The ground the camera sees, relative to the target it orbits (the ground point at the screen's centre): a trapezoid
 * whose edges are the screen's top (`farZ`, negative) and bottom (`nearZ`, positive; z grows toward the viewer).
 */
export interface GroundFootprint {
  farHalfWidth: number;
  farZ: number;
  nearHalfWidth: number;
  nearZ: number;
}

/** Where the rig puts the camera, with the target at the origin and the lens a viewport of `aspect` wide to 1 high. */
export function groundFootprint(aspect: number): GroundFootprint {
  const lens = makeCamera3D({
    far: 400,
    fovY: (CAMERA_FOV_DEG * Math.PI) / 180,
    near: 1,
    viewportH: 1,
    viewportW: aspect,
  });
  const pose = orbitPose({ x: 0, y: 0, z: 0 }, 0, -(CAMERA_PITCH_DEG * Math.PI) / 180, CAMERA_DISTANCE_M);
  const onGround = (x: number, y: number): { x: number; z: number } => {
    const ray = screenPointToRay(x, y, lens, pose);
    const t = -ray.origin.y / ray.dir.y;
    return { x: ray.origin.x + ray.dir.x * t, z: ray.origin.z + ray.dir.z * t };
  };
  const farRight = onGround(aspect, 0);
  const nearRight = onGround(aspect, 1);
  return {
    farHalfWidth: farRight.x,
    farZ: farRight.z,
    nearHalfWidth: nearRight.x,
    nearZ: nearRight.z,
  };
}

/** Half the width of the visible ground at `z` (relative to the target), or 0 beyond the screen's top and bottom. */
export function halfWidthAt(footprint: GroundFootprint, z: number): number {
  if (z < footprint.farZ || z > footprint.nearZ)
    return 0;
  const f = (z - footprint.farZ) / (footprint.nearZ - footprint.farZ);
  return footprint.farHalfWidth + (footprint.nearHalfWidth - footprint.farHalfWidth) * f;
}
