import type { EntityId, SchedulableSystem } from '@pierre/ecs';

import { Position3DDef, Velocity3DDef } from '@pierre/ecs/modules/transform-3d';

import type { TickContext } from './context';

import { ClockDef, PathWalkerDef } from './components';
import { pathAt, TARGET_SPEED } from './path';

/** Advances the world's clock by the step. */
export function makeClockSystem(clockId: EntityId): SchedulableSystem<TickContext> {
  return {
    name: 'clock',
    run(ctx) {
      const clock = ctx.world.getStore(ClockDef).get(clockId)!;
      clock.seconds += ctx.dtMs / 1000;
    },
  };
}

const sample = { dirX: 0, dirZ: 0, x: 0, z: 0 };

/** Walks the target along its figure-eight at constant speed; its velocity is the path's direction times that speed. */
export function makeTargetPathSystem(target: EntityId): SchedulableSystem<TickContext> {
  return {
    name: 'target-path',
    runAfter: ['clock'],
    run(ctx) {
      const { world } = ctx;
      const walker = world.getStore(PathWalkerDef).get(target)!;
      walker.distance += TARGET_SPEED * ctx.dtMs / 1000;
      pathAt(walker.distance, sample);
      world.getStore(Position3DDef).set(target, { x: sample.x, y: 0, z: sample.z });
      world.getStore(Velocity3DDef).set(target, { vx: sample.dirX * TARGET_SPEED, vy: 0, vz: sample.dirZ * TARGET_SPEED });
    },
  };
}
