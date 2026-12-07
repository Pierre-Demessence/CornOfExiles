import type { EcsWorld, EntityId, SchedulableSystem } from '@pierre/ecs';

import { Position3DDef } from '@pierre/ecs/modules/transform-3d';

import { radiusForShare } from '@/effects/share';

import type { TickContext } from './context';

import { groundAt, restView } from './camera-rig';
import { FieldDef } from './components';

/** Each spell field covers this share of the screen. */
export const FIELD_SHARE = 0.2;

/**
 * Where each field's centre lies on screen, as shares of the screen's width and height, with the target at the
 * centre: one on the target and four around it, overlapping it and each other, each wholly on screen. The order is
 * the fields' kinds: fire, frost, arcane, poison, storm (their looks are in `src/effects/looks.ts`).
 */
export const FIELD_SPOTS: readonly (readonly [number, number])[] = [
  [0.5, 0.5],
  [0.29, 0.42],
  [0.71, 0.42],
  [0.36, 0.6],
  [0.64, 0.6],
];

/**
 * Spawns the five spell fields. Each keeps its offset from the target, so the camera, which follows the target
 * without smoothing, always sees it in the same place; its radius is set once for `FIELD_SHARE` of a viewport of
 * `viewportW` x `viewportH`.
 */
export function spawnFields(world: EcsWorld, viewportW: number, viewportH: number): EntityId[] {
  const view = restView(viewportW, viewportH);
  const fields = world.getStore(FieldDef);
  const positions = world.getStore(Position3DDef);
  return FIELD_SPOTS.map(([sx, sy], kind) => {
    const offset = groundAt(view, sx * viewportW, sy * viewportH);
    const id = world.createEntity();
    fields.set(id, { kind, offsetX: offset.x, offsetZ: offset.z, radius: radiusForShare(view, offset.x, offset.z, FIELD_SHARE) });
    positions.set(id, { x: offset.x, y: 0, z: offset.z });
    return id;
  });
}

/** Keeps each field at its offset from the target. */
export function makeFieldFollowSystem(target: EntityId): SchedulableSystem<TickContext> {
  return {
    name: 'field-follow',
    runAfter: ['target-path'],
    run(ctx) {
      const { world } = ctx;
      const anchor = world.getStore(Position3DDef).get(target)!;
      const positions = world.getStore(Position3DDef);
      for (const [id, field] of world.query(FieldDef))
        positions.set(id, { x: anchor.x + field.offsetX, y: 0, z: anchor.z + field.offsetZ });
    },
  };
}
