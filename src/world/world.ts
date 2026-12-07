import type { EntityId, TagDef } from '@pierre/ecs';

import { EcsWorld, Scheduler } from '@pierre/ecs';
import { Camera3DDef, makeCamera3D, makeCameraRigSystem, makeOrbitRig, OrbitRigDef } from '@pierre/ecs/modules/camera-3d';
import { Position3DDef, Rotation3DDef } from '@pierre/ecs/modules/transform-3d';

import { CAMERA_DISTANCE_M, CAMERA_FOV_DEG, CAMERA_PITCH_DEG } from './camera-rig';

// Tag names share the save namespace with component names, so neither is the bare 'camera3d' or 'target'.
export const CameraTag: TagDef = { name: 'spikeCamera' };
export const TargetTag: TagDef = { name: 'spikeTarget' };

export interface TickContext {
  dtMs: number;
  world: EcsWorld;
}

export interface SpikeWorld {
  camera: EntityId;
  scheduler: Scheduler<TickContext>;
  target: EntityId;
  world: EcsWorld;
}

/**
 * The world of the spike page: the target the camera follows (still until M1.3 gives it a path) and the camera with
 * its orbit rig. Enemies, items and spell fields join it in later items.
 */
export function createSpikeWorld(viewportW: number, viewportH: number): SpikeWorld {
  const world = new EcsWorld();
  world.registerComponent(Position3DDef);
  world.registerComponent(Rotation3DDef);
  world.registerComponent(Camera3DDef);
  world.registerComponent(OrbitRigDef);
  world.registerTag(CameraTag);
  world.registerTag(TargetTag);

  const target = world.createEntity();
  world.getStore(Position3DDef).set(target, { x: 0, y: 0, z: 0 });
  world.getTag(TargetTag).add(target);

  // Orbit rig, no smoothing: the camera stays at the same offset from the target, so the fields' screen shares stay constant.
  const camera = world.createEntity();
  world.getStore(Camera3DDef).set(camera, makeCamera3D({
    far: 400,
    fovY: (CAMERA_FOV_DEG * Math.PI) / 180,
    near: 1,
    viewportH,
    viewportW,
  }));
  world.getStore(OrbitRigDef).set(camera, makeOrbitRig({
    distance: CAMERA_DISTANCE_M,
    maxDistance: CAMERA_DISTANCE_M,
    minDistance: CAMERA_DISTANCE_M,
    // Negative pitch raises the camera to look down on the target.
    pitch: -(CAMERA_PITCH_DEG * Math.PI) / 180,
    smoothing: 0,
  }));
  world.getTag(CameraTag).add(camera);

  const scheduler = new Scheduler<TickContext>();
  scheduler.add(makeCameraRigSystem<TickContext>({ cameraTag: CameraTag, targetTag: TargetTag }));
  return { camera, scheduler, target, world };
}
