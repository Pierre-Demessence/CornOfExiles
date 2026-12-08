import type { EntityId } from '@pierre/ecs';

import { EcsWorld, Scheduler } from '@pierre/ecs';
import { Camera3DDef, makeCamera3D, makeCameraRigSystem, makeOrbitRig, OrbitRigDef } from '@pierre/ecs/modules/camera-3d';
import { makeVelocityIntegration3DSystem } from '@pierre/ecs/modules/motion-3d';
import { Position3DDef, Rotation3DDef, Velocity3DDef } from '@pierre/ecs/modules/transform-3d';

import type { TickContext } from './context';

import { CAMERA_DISTANCE_M, CAMERA_FOV_DEG, CAMERA_PITCH_DEG } from './camera-rig';
import { columnStoreOf, slotIn } from './columns';
import { CameraTag, ClockDef, EnemyDef, EnemyTag, FieldDef, ItemDef, PathWalkerDef, PoseDef, TargetTag } from './components';
import { EnemyGrid } from './enemy-grid';
import { makeFieldFollowSystem, spawnFields } from './fields';
import { makePoseSystem } from './pose';
import { makePushApartSystem } from './push-apart';
import { makeScriptSystem } from './script';
import { ITEM_COUNT, spawnEnemies, spawnItems, stableArea } from './spawn';
import { makeSteeringSystem } from './steering';
import { makeClockSystem, makeTargetPathSystem } from './target';

export interface SpikeWorldOptions {
  /** How many enemies spawn (the page's `crowd`). */
  crowd: number;
  /** Whether the five spell fields spawn (the page's `effects`). */
  effects: boolean;
  /** Whether the 500 items spawn (the page's `labels`). */
  items: boolean;
  /** The page's `?seed=`: fixes spawns, scales, item spots and names, and each enemy's attack and hit times. */
  seed: number;
}

export const DEFAULT_WORLD_OPTIONS: SpikeWorldOptions = { crowd: 300, effects: true, items: true, seed: 1 };

/** Metres kept clear of the screen's top and bottom edges around the items. */
const ITEM_EDGE_M = 1;
/**
 * Kept clear of the screen's sides around the items, as a share of the screen's height: half the widest label (about
 * 230 px of the 3840 x 2160 label overlay), so a label centred on its item stays on screen.
 */
const ITEM_SIDE_SHARE = 240 / 2160;

export interface SpikeWorld {
  camera: EntityId;
  clock: EntityId;
  enemies: EntityId[];
  fields: EntityId[];
  items: EntityId[];
  scheduler: Scheduler<TickContext>;
  target: EntityId;
  world: EcsWorld;
}

/**
 * The world of the spike page: the target walking its figure-eight, the camera following it, the enemies chasing it,
 * the items on the ground and the spell fields around the target. A step of `dtMs` is made by running the scheduler
 * with a `TickContext`.
 */
export function createSpikeWorld(viewportW: number, viewportH: number, options: SpikeWorldOptions = DEFAULT_WORLD_OPTIONS): SpikeWorld {
  const world = new EcsWorld();
  world.registerComponent(Position3DDef);
  world.registerComponent(Rotation3DDef);
  world.registerComponent(Velocity3DDef);
  world.registerComponent(Camera3DDef);
  world.registerComponent(OrbitRigDef);
  world.registerComponent(EnemyDef);
  world.registerComponent(PoseDef);
  world.registerComponent(ItemDef);
  world.registerComponent(PathWalkerDef);
  world.registerComponent(ClockDef);
  world.registerComponent(FieldDef);
  world.registerTag(CameraTag);
  world.registerTag(TargetTag);
  world.registerTag(EnemyTag);

  const clock = world.createEntity();
  world.getStore(ClockDef).set(clock, { seconds: 0, seed: options.seed });

  const target = world.createEntity();
  world.getStore(Position3DDef).set(target, { x: 0, y: 0, z: 0 });
  world.getStore(Velocity3DDef).set(target, { vx: 0, vy: 0, vz: 0 });
  world.getStore(PathWalkerDef).set(target, { distance: 0 });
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

  const enemies = spawnEnemies(world, options.seed, options.crowd);
  const items = options.items ? spawnItems(world, options.seed, ITEM_COUNT, stableArea(viewportW, viewportH, ITEM_EDGE_M, ITEM_SIDE_SHARE), viewportW, viewportH) : [];
  const fields = options.effects ? spawnFields(world, viewportW, viewportH) : [];

  // The grid holds each enemy's row in the Enemy store: a neighbour it finds reaches its columns with no lookup.
  const grid = new EnemyGrid();
  const enemyRows = columnStoreOf(world, EnemyDef);
  const positions = world.getStore(Position3DDef);
  for (const id of enemies) {
    const { x, z } = positions.get(id)!;
    grid.add(slotIn(enemyRows, id), x, z);
  }

  const scheduler = new Scheduler<TickContext>();
  scheduler.add(makeClockSystem(clock));
  scheduler.add(makeTargetPathSystem(target));
  scheduler.add(makeFieldFollowSystem(target));
  scheduler.add(makeCameraRigSystem<TickContext>({ cameraTag: CameraTag, runAfter: ['target-path'], targetTag: TargetTag }));
  scheduler.add(makeScriptSystem(clock));
  scheduler.add(makeSteeringSystem(target, grid));
  scheduler.add(makeVelocityIntegration3DSystem<TickContext>({
    name: 'enemy-move',
    onMove: (_ctx, id, prev, next) => grid.move(slotIn(enemyRows, id), prev.x, prev.z, next.x, next.z),
    runAfter: ['enemy-steer'],
    tag: EnemyTag,
  }));
  scheduler.add(makePushApartSystem(grid));
  scheduler.add(makePoseSystem(target));
  return { camera, clock, enemies, fields, items, scheduler, target, world };
}
