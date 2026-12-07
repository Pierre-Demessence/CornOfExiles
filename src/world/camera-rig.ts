import type { EcsWorld, EntityId } from '@pierre/ecs';
import type { Camera3D, CameraPose } from '@pierre/ecs/modules/camera-3d';

import { Camera3DDef, camera3DViewProjection, getCameraPose, makeCamera3D, orbitPose, screenPointToRay } from '@pierre/ecs/modules/camera-3d';

// The camera of the spike page: pitch and field of view are fixed, the distance is tuned until the crowd, the items and
// the fields stay in view all along the target's path.
export const CAMERA_PITCH_DEG = 55;
export const CAMERA_FOV_DEG = 40;
// 48 m keeps the centre (half its height up) of every enemy of the 300-enemy crowd on screen, 29 px of 1080 or more
// inside the edges in the worst frame (50 ms frames; 55 px or more at 4 to 33 ms; see `world.test.ts`). The items and
// the fields are laid out for it at load, so they stay in view at any distance.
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

/**
 * The camera as the rig places it with the target at the origin, on a viewport of `viewportW` x `viewportH`: what
 * moves with the target (the view of the ground, the items' area, the fields' sizes) is worked out from it once.
 */
export function restView(viewportW: number, viewportH: number): CameraView {
  const lens = makeCamera3D({
    far: 400,
    fovY: (CAMERA_FOV_DEG * Math.PI) / 180,
    near: 1,
    viewportH,
    viewportW,
  });
  const pose = orbitPose({ x: 0, y: 0, z: 0 }, 0, -(CAMERA_PITCH_DEG * Math.PI) / 180, CAMERA_DISTANCE_M);
  return { lens, pose };
}

/**
 * Projects world points to screen pixels like the engine's `worldToScreen`, without allocating: the per-frame passes
 * (labels, field outlines, the in-view checks) project hundreds of points a frame, and the spike measures what the game
 * would pay. `set` takes the frame's view; `project` writes `x`, `y` and `depth` and returns false behind the camera.
 */
export class ScreenProjector {
  depth = 0;
  x = 0;
  y = 0;
  private m: readonly number[] = [];
  private viewportH = 1;
  private viewportW = 1;

  set(view: CameraView): void {
    this.m = camera3DViewProjection(view.lens, view.pose);
    this.viewportW = view.lens.viewportW;
    this.viewportH = view.lens.viewportH;
  }

  project(x: number, y: number, z: number): boolean {
    const m = this.m;
    const w = m[3]! * x + m[7]! * y + m[11]! * z + m[15]!;
    if (w <= 0)
      return false;
    this.depth = w;
    this.x = ((m[0]! * x + m[4]! * y + m[8]! * z + m[12]!) / w + 1) / 2 * this.viewportW;
    this.y = (1 - (m[1]! * x + m[5]! * y + m[9]! * z + m[13]!) / w) / 2 * this.viewportH;
    return true;
  }
}

/** The ground point (y = 0) under screen point (`x`, `y`) of `view`. */
export function groundAt(view: CameraView, x: number, y: number): { x: number; z: number } {
  const ray = screenPointToRay(x, y, view.lens, view.pose);
  const t = -ray.origin.y / ray.dir.y;
  return { x: ray.origin.x + ray.dir.x * t, z: ray.origin.z + ray.dir.z * t };
}

/** How far in front of the camera, along its view axis, the ground point `z` metres toward the viewer from the target lies. */
export function groundDepth(z: number): number {
  return CAMERA_DISTANCE_M - z * Math.cos((CAMERA_PITCH_DEG * Math.PI) / 180);
}

/** Where the rig puts the camera, with the target at the origin and the lens a viewport of `aspect` wide to 1 high. */
export function groundFootprint(aspect: number): GroundFootprint {
  const view = restView(aspect, 1);
  const farRight = groundAt(view, aspect, 0);
  const nearRight = groundAt(view, aspect, 1);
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
