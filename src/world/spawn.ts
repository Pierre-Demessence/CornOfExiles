import type { EcsWorld, EntityId } from '@pierre/ecs';

import { makeSeededRng, shuffle } from '@pierre/ecs/modules/rng';
import { Position3DDef, Velocity3DDef } from '@pierre/ecs/modules/transform-3d';

import { groundFootprint, halfWidthAt } from './camera-rig';
import { EnemyDef, EnemyTag, ItemDef, PoseDef } from './components';
import { ENEMY_KINDS, kindOfIndex, SCALE_SPREAD } from './kinds';
import { itemName } from './names';
import { PATH_HALF_X, PATH_HALF_Z } from './path';
import { firstAttackAt, firstHitAt } from './script';
import { mixSeed, STREAM_ENEMY_SPAWN, STREAM_ITEM_NAME, STREAM_ITEM_SPOT } from './seed';

/** Enemies scatter within this many metres of the path's centre. */
export const SPAWN_RADIUS_M = 12;
/** Items on the ground, one label each. */
export const ITEM_COUNT = 500;

/** A rectangle on the ground, in world metres. */
export interface GroundRect {
  x0: number;
  x1: number;
  z0: number;
  z1: number;
}

/**
 * The ground that stays in view along the whole path, as a rectangle: the footprint's trapezoid shrunk by the path's
 * reach and by `margin` metres all round, so an item and the label above it keep clear of the screen's edges.
 */
export function stableArea(aspect: number, margin: number): GroundRect {
  const footprint = groundFootprint(aspect);
  const z0 = footprint.farZ + PATH_HALF_Z + margin;
  const z1 = footprint.nearZ - PATH_HALF_Z - margin;
  // The trapezoid is narrowest at the bottom, but test both ends of the span against both ends of the path's depth.
  let half = Infinity;
  for (const z of [z0, z1]) {
    for (const shift of [-PATH_HALF_Z, PATH_HALF_Z])
      half = Math.min(half, halfWidthAt(footprint, z - shift));
  }
  half -= PATH_HALF_X + margin;
  return { x0: -half, x1: half, z0, z1 };
}

/** Spawns `count` enemies, scattered over the spawn disc; enemy i is the same whatever the count. */
export function spawnEnemies(world: EcsWorld, seed: number, count: number): EntityId[] {
  const ids: EntityId[] = [];
  const enemies = world.getStore(EnemyDef);
  const poses = world.getStore(PoseDef);
  const positions = world.getStore(Position3DDef);
  const velocities = world.getStore(Velocity3DDef);
  const tag = world.getTag(EnemyTag);
  for (let index = 0; index < count; index++) {
    const rand = makeSeededRng(mixSeed(seed, STREAM_ENEMY_SPAWN, index));
    const kind = kindOfIndex(index);
    const radius = SPAWN_RADIUS_M * Math.sqrt(rand());
    const angle = rand() * Math.PI * 2;
    const scale = 1 + (rand() * 2 - 1) * SCALE_SPREAD;
    const facing = rand() * Math.PI * 2;
    const x = Math.cos(angle) * radius;
    const z = Math.sin(angle) * radius;

    const id = world.createEntity();
    positions.set(id, { x, y: 0, z });
    velocities.set(id, { vx: 0, vy: 0, vz: 0 });
    enemies.set(id, {
      attackAt: firstAttackAt(seed, index),
      attackCount: 0,
      fromX: x,
      fromZ: z,
      hitAt: firstHitAt(seed, index),
      hitCount: 0,
      index,
      kind,
      radius: ENEMY_KINDS[kind]!.radius * scale,
    });
    poses.set(id, { attackTime: -1, facing, gaitPhase: 0, gaitWeight: 0, hitTime: -1, scale });
    tag.add(id);
    ids.push(id);
  }
  return ids;
}

/**
 * Spawns `count` items on a jittered grid over `area`: the grid has the fewest cells (about square) that hold them
 * all, a seeded choice of cells keeps `count`, and each item sits within 40% of a cell from its cell's centre.
 */
export function spawnItems(world: EcsWorld, seed: number, count: number, area: GroundRect): EntityId[] {
  const width = area.x1 - area.x0;
  const depth = area.z1 - area.z0;
  const columns = Math.max(1, Math.ceil(Math.sqrt(count * width / depth)));
  const rows = Math.max(1, Math.ceil(count / columns));
  const cellW = width / columns;
  const cellD = depth / rows;
  const spotRand = makeSeededRng(mixSeed(seed, STREAM_ITEM_SPOT));
  const nameRand = makeSeededRng(mixSeed(seed, STREAM_ITEM_NAME));
  const cells = shuffle(Array.from({ length: columns * rows }, (_, i) => i), spotRand).slice(0, count).sort((a, b) => a - b);

  const positions = world.getStore(Position3DDef);
  const items = world.getStore(ItemDef);
  const ids: EntityId[] = [];
  for (const cell of cells) {
    const column = cell % columns;
    const row = Math.floor(cell / columns);
    const x = area.x0 + (column + 0.5 + (spotRand() - 0.5) * 0.8) * cellW;
    const z = area.z0 + (row + 0.5 + (spotRand() - 0.5) * 0.8) * cellD;
    const id = world.createEntity();
    positions.set(id, { x, y: 0, z });
    items.set(id, { name: itemName(nameRand) });
    ids.push(id);
  }
  return ids;
}
