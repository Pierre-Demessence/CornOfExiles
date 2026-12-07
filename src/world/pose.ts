import type { EntityId, SchedulableSystem } from '@pierre/ecs';

import { Position3DDef, Velocity3DDef } from '@pierre/ecs/modules/transform-3d';

import type { TickContext } from './context';

import { columnStoreOf, slotIn } from './columns';
import { EnemyDef, EnemyTag, PoseDef } from './components';
import { ENEMY_KINDS } from './kinds';

/** How fast the walk fades in and out with the speed, per second. */
const GAIT_RESPONSE = 8;
/** The fastest an enemy turns to face the target, in radians per second. */
const TURN_RATE = 8;

/**
 * Finishes each enemy's pose once it has stopped moving for the frame: the gait phase advances with the distance
 * actually walked (so feet do not slide), the gait weight follows the speed (and is 0 during an attack), and the enemy
 * turns toward the target.
 */
export function makePoseSystem(target: EntityId): SchedulableSystem<TickContext> {
  return {
    name: 'enemy-pose',
    runAfter: ['push-apart'],
    run(ctx) {
      const { world } = ctx;
      const dt = ctx.dtMs / 1000;
      const follow = Math.min(1, GAIT_RESPONSE * dt);
      const positions = columnStoreOf(world, Position3DDef);
      const velocities = columnStoreOf(world, Velocity3DDef);
      const enemies = columnStoreOf(world, EnemyDef);
      const poses = columnStoreOf(world, PoseDef);
      const px = positions.column('x');
      const pz = positions.column('z');
      const vx = velocities.column('vx');
      const vz = velocities.column('vz');
      const kinds = enemies.column('kind');
      const fromX = enemies.column('fromX');
      const fromZ = enemies.column('fromZ');
      const attackTime = poses.column('attackTime');
      const facing = poses.column('facing');
      const gaitPhase = poses.column('gaitPhase');
      const gaitWeight = poses.column('gaitWeight');
      const targetSlot = slotIn(positions, target);
      const goalX = px[targetSlot]!;
      const goalZ = pz[targetSlot]!;

      for (const id of world.getTag(EnemyTag)) {
        const p = slotIn(positions, id);
        const v = slotIn(velocities, id);
        const e = slotIn(enemies, id);
        const s = slotIn(poses, id);
        const kind = ENEMY_KINDS[kinds[e]!]!;

        gaitPhase[s] = gaitPhase[s]! + Math.hypot(px[p]! - fromX[e]!, pz[p]! - fromZ[e]!) / kind.stride;
        const wanted = attackTime[s]! >= 0 ? 0 : Math.min(1, Math.hypot(vx[v]!, vz[v]!) / kind.speed);
        gaitWeight[s] = gaitWeight[s]! + (wanted - gaitWeight[s]!) * follow;

        const dx = goalX - px[p]!;
        const dz = goalZ - pz[p]!;
        if (dx * dx + dz * dz > 1e-4) {
          let turn = Math.atan2(dx, dz) - facing[s]!;
          turn -= Math.PI * 2 * Math.round(turn / (Math.PI * 2));
          const step = TURN_RATE * dt;
          facing[s] = facing[s]! + Math.max(-step, Math.min(step, turn));
        }
      }
    },
  };
}
