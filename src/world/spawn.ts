import type { EcsWorld, EntityId } from '@pierre/ecs';

import { worldToScreen } from '@pierre/ecs/modules/camera-3d';
import { makeSeededRng, shuffle } from '@pierre/ecs/modules/rng';
import { Position3DDef, Velocity3DDef } from '@pierre/ecs/modules/transform-3d';

import { CAMERA_FOV_DEG, groundAt, groundDepth, groundFootprint, halfWidthAt, restView } from './camera-rig';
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

/**
 * Where the items lie: a trapezoid on the ground, in world metres, from its far edge (`z0`, the screen's top side) to
 * its near edge (`z1`), centred on x = 0 with the half-widths `half0` and `half1` at those edges.
 */
export interface ItemArea {
  half0: number;
  half1: number;
  z0: number;
  z1: number;
}

/** The area's half-width at `z`, between its far and near edges. */
export function areaHalfWidth(area: ItemArea, z: number): number {
  return area.half0 + (area.half1 - area.half0) * (z - area.z0) / (area.z1 - area.z0);
}

/**
 * The ground that stays in view along the whole path, on a viewport of `viewportW` x `viewportH`: the footprint's
 * trapezoid with the target anywhere on its path, shrunk by `edgeM` metres at the top and bottom and by `sideShare`
 * of the viewport's height at the sides, so a label centred on an item near a side still fits on screen.
 */
export function stableArea(viewportW: number, viewportH: number, edgeM: number, sideShare: number): ItemArea {
  const footprint = groundFootprint(viewportW / viewportH);
  const z0 = footprint.farZ + PATH_HALF_Z + edgeM;
  const z1 = footprint.nearZ - PATH_HALF_Z - edgeM;
  // Pixels per metre at depth d are focal / d, so a margin of fixed pixels is a margin in metres that grows with depth.
  const focalShare = 0.5 / Math.tan((CAMERA_FOV_DEG * Math.PI) / 360);
  const usable = (z: number): number => halfWidthAt(footprint, z) - sideShare * groundDepth(z) / focalShare;
  // Both are linear in z, so the narrowest the path ever makes the view at either edge bounds a straight side.
  const half = (z: number): number => Math.min(usable(z - PATH_HALF_Z), usable(z + PATH_HALF_Z)) - PATH_HALF_X;
  return { half0: half(z0), half1: half(z1), z0, z1 };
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

/** When a cell size gives fewer cells than items, the next try shrinks it by this factor. */
const CELL_SHRINK = 0.98;

/**
 * Spawns `count` items on a jittered grid over `area`, even on screen rather than on the ground: rows of equal screen
 * height (the far ones are deeper on the ground), and in each row about square cells across the area's width. A seeded
 * choice of cells keeps `count`, and each item sits within 40% of a cell from its cell's centre. Even on screen, the
 * labels above the items are spread as evenly as they can be, which is what lets 500 of them fit without overlapping.
 */
export function spawnItems(world: EcsWorld, seed: number, count: number, area: ItemArea, viewportW: number, viewportH: number): EntityId[] {
  const view = restView(viewportW, viewportH);
  const screenY = (z: number): number => worldToScreen({ x: 0, y: 0, z }, view.lens, view.pose)!.y;
  const widthPx = (z: number): number => 2 * worldToScreen({ x: areaHalfWidth(area, z), y: 0, z }, view.lens, view.pose)!.x - viewportW;
  const yFar = screenY(area.z0);
  const yNear = screenY(area.z1);
  const span = yNear - yFar;
  const zAt = (y: number): number => groundAt(view, viewportW / 2, y).z;

  let cell = Math.sqrt(span * (widthPx(area.z0) + widthPx(area.z1)) / 2 / count);
  let rowCells: number[] = [];
  let rowH = span;
  for (;;) {
    const rows = Math.max(1, Math.round(span / cell));
    rowH = span / rows;
    rowCells = Array.from({ length: rows }, (_, row) => Math.max(1, Math.round(widthPx(zAt(yFar + (row + 0.5) * rowH)) / rowH)));
    if (rowCells.reduce((sum, n) => sum + n, 0) >= count)
      break;
    cell *= CELL_SHRINK;
  }
  const firstOfRow = rowCells.map((_, row) => rowCells.slice(0, row).reduce((sum, n) => sum + n, 0));
  const total = firstOfRow.at(-1)! + rowCells.at(-1)!;

  const spotRand = makeSeededRng(mixSeed(seed, STREAM_ITEM_SPOT));
  const nameRand = makeSeededRng(mixSeed(seed, STREAM_ITEM_NAME));
  const cells = shuffle(Array.from({ length: total }, (_, i) => i), spotRand).slice(0, count).sort((a, b) => a - b);

  const positions = world.getStore(Position3DDef);
  const items = world.getStore(ItemDef);
  const ids: EntityId[] = [];
  let row = 0;
  for (const index of cells) {
    while (row + 1 < rowCells.length && index >= firstOfRow[row + 1]!)
      row++;
    const columns = rowCells[row]!;
    const column = index - firstOfRow[row]!;
    const z = zAt(yFar + (row + 0.5 + (spotRand() - 0.5) * 0.8) * rowH);
    const half = areaHalfWidth(area, z);
    const x = -half + (column + 0.5 + (spotRand() - 0.5) * 0.8) * (2 * half / columns);
    const id = world.createEntity();
    positions.set(id, { x, y: 0, z });
    items.set(id, { name: itemName(nameRand) });
    ids.push(id);
  }
  return ids;
}
