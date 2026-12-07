import type { EntityId, SchedulableSystem } from '@pierre/ecs';
import type { ContinuousHashGrid2D } from '@pierre/ecs/modules/spatial';
import type { Neighbor, WeightedForce } from '@pierre/ecs/modules/steering';

import { combine, seek, separation, truncate } from '@pierre/ecs/modules/steering';
import { Position3DDef, Velocity3DDef } from '@pierre/ecs/modules/transform-3d';

import type { TickContext } from './context';

import { columnStoreOf, slotIn } from './columns';
import { EnemyDef, EnemyTag, PoseDef } from './components';
import { ENEMY_KINDS } from './kinds';

/** Cell size of the enemy grid. */
export const GRID_CELL_M = 2.5;
/** Half the side of the square searched around an enemy: more than two radii side by side plus the longest margin (2.3 m), and at most three cells wide. */
export const INTERACT_M = 2.4;
/** An enemy steers away from a neighbour once their footprints come within this many metres of touching. */
const MARGIN_M = 0.25;
/** A neighbour is in the way when the angle between it and the target is within the acos of this (about 70 degrees). */
const IN_THE_WAY = 0.35;
/** The least share of its speed an enemy keeps when a neighbour is in its way, so a crowd still creeps forward. */
const FREE_FLOOR = 0.25;
/** How strongly keeping apart weighs against walking toward the target. */
const SEPARATION_WEIGHT = 1.5;
/** How fast the velocity follows the steering force, per second. */
const RESPONSE = 10;

/**
 * Sets each enemy's velocity: it walks toward the target (`seek`) and keeps apart from near neighbours (`separation`
 * over the grid's neighbours), stands once within its kind's reach of the target, and stands still while it attacks.
 * Also notes where the enemy stood, for the distance it walks by the end of the frame.
 */
export function makeSteeringSystem(target: EntityId, grid: ContinuousHashGrid2D): SchedulableSystem<TickContext> {
  const pos = { x: 0, y: 0 };
  const vel = { x: 0, y: 0 };
  const goal = { x: 0, y: 0 };
  const still = { x: 0, y: 0 };
  const forces: WeightedForce[] = [
    { force: { x: 0, y: 0 }, weight: 1 },
    { force: { x: 0, y: 0 }, weight: SEPARATION_WEIGHT },
  ];
  const near: EntityId[] = [];
  const neighbors: Neighbor[] = [];
  const neighborPool: Neighbor[] = [];
  return {
    name: 'enemy-steer',
    runAfter: ['target-path', 'enemy-script'],
    run(ctx) {
      const { world } = ctx;
      const response = Math.min(1, RESPONSE * ctx.dtMs / 1000);
      const positions = columnStoreOf(world, Position3DDef);
      const velocities = columnStoreOf(world, Velocity3DDef);
      const enemies = columnStoreOf(world, EnemyDef);
      const poses = columnStoreOf(world, PoseDef);
      const px = positions.column('x');
      const pz = positions.column('z');
      const vx = velocities.column('vx');
      const vz = velocities.column('vz');
      const kinds = enemies.column('kind');
      const radii = enemies.column('radius');
      const fromX = enemies.column('fromX');
      const fromZ = enemies.column('fromZ');
      const attackTime = poses.column('attackTime');
      const targetSlot = slotIn(positions, target);
      goal.x = px[targetSlot]!;
      goal.y = pz[targetSlot]!;

      for (const id of world.getTag(EnemyTag)) {
        const p = slotIn(positions, id);
        const v = slotIn(velocities, id);
        const e = slotIn(enemies, id);
        fromX[e] = px[p]!;
        fromZ[e] = pz[p]!;
        if (attackTime[slotIn(poses, id)]! >= 0) {
          vx[v] = 0;
          vz[v] = 0;
          continue;
        }

        const kind = ENEMY_KINDS[kinds[e]!]!;
        pos.x = px[p]!;
        pos.y = pz[p]!;
        vel.x = vx[v]!;
        vel.y = vz[v]!;
        const toGoal = Math.hypot(goal.x - pos.x, goal.y - pos.y);
        const headX = toGoal > 0 ? (goal.x - pos.x) / toGoal : 0;
        const headZ = toGoal > 0 ? (goal.y - pos.y) / toGoal : 0;

        near.length = 0;
        for (const other of grid.queryRect(pos.x - INTERACT_M, pos.y - INTERACT_M, pos.x + INTERACT_M, pos.y + INTERACT_M)) {
          if (other !== id)
            near.push(other);
        }
        let count = 0;
        // The slowing starts a couple of steps before touching, so a long frame cannot carry an enemy into its neighbour.
        const margin = Math.max(MARGIN_M, 2 * kind.speed * ctx.dtMs / 1000);
        let tightest = margin;
        // How much of its speed the enemy may use: it slows to a stop as it closes on a neighbour in its way.
        let free = 1;
        for (const other of near) {
          const op = slotIn(positions, other);
          const dx = px[op]! - pos.x;
          const dz = pz[op]! - pos.y;
          const dist = Math.hypot(dx, dz);
          const gap = dist - radii[e]! - radii[slotIn(enemies, other)]!;
          if (gap >= margin)
            continue;
          tightest = Math.min(tightest, gap);
          if (dx * headX + dz * headZ > IN_THE_WAY * dist)
            free = Math.min(free, Math.max(FREE_FLOOR, gap / margin));
          let neighbor = neighborPool[count];
          if (!neighbor) {
            neighbor = { position: { x: 0, y: 0 }, velocity: { x: 0, y: 0 } };
            neighborPool[count] = neighbor;
          }
          neighbor.position.x = px[op]!;
          neighbor.position.y = pz[op]!;
          neighbors[count] = neighbor;
          count++;
        }
        neighbors.length = count;

        if (toGoal <= kind.reach + radii[e]!) {
          still.x = -vel.x;
          still.y = -vel.y;
          forces[0]!.force = still;
        }
        else {
          forces[0]!.force = seek(pos, goal, vel, kind.speed * free);
        }
        // The pull away grows from nothing at the margin to full strength at touching, so a crowd does not jitter.
        forces[1]!.weight = SEPARATION_WEIGHT * Math.min(1, 1 - tightest / margin);
        forces[1]!.force = separation(pos, neighbors, vel, kind.speed);

        const push = combine(forces, kind.speed * 2);
        // Clamped to what the way ahead allows, so an enemy whose way is blocked stops at once instead of drifting on.
        const limit = kind.speed * free;
        const next = truncate({ x: vel.x + push.x * response, y: vel.y + push.y * response }, limit);
        vx[v] = next.x;
        vz[v] = next.y;
      }
    },
  };
}
