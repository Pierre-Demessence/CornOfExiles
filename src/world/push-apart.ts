import type { EntityId, SchedulableSystem } from '@pierre/ecs';
import type { ContinuousHashGrid2D } from '@pierre/ecs/modules/spatial';

import { Position3DDef } from '@pierre/ecs/modules/transform-3d';

import type { TickContext } from './context';

import { columnStoreOf, slotIn } from './columns';
import { EnemyDef, EnemyTag } from './components';
import { INTERACT_M } from './steering';

/** At most this many passes run each frame. */
export const PUSH_PASSES = 4;
/** A pass that finds no pair overlapping by more than this share of the smaller radius ends the frame's pushing. */
const SETTLED_SHARE = 0.02;
/** Each push moves a pair this much further than the overlap, so four passes get closer to a crowd that is still pressed. */
const RELAX = 1.4;

/**
 * Pushes overlapping enemies apart, up to four passes a frame: each overlapping pair moves along the line between
 * the two centres until they touch, the lighter one (the smaller radius) moving further. The grid is kept in step as
 * enemies move.
 */
export function makePushApartSystem(grid: ContinuousHashGrid2D): SchedulableSystem<TickContext> {
  const near: EntityId[] = [];
  return {
    name: 'push-apart',
    runAfter: ['enemy-move'],
    run(ctx) {
      const { world } = ctx;
      const positions = columnStoreOf(world, Position3DDef);
      const enemies = columnStoreOf(world, EnemyDef);
      const px = positions.column('x');
      const pz = positions.column('z');
      const radii = enemies.column('radius');

      for (let pass = 0; pass < PUSH_PASSES; pass++) {
        let worst = 0;
        for (const id of world.getTag(EnemyTag)) {
          const pi = slotIn(positions, id);
          const ei = slotIn(enemies, id);
          near.length = 0;
          for (const other of grid.queryRect(px[pi]! - INTERACT_M, pz[pi]! - INTERACT_M, px[pi]! + INTERACT_M, pz[pi]! + INTERACT_M)) {
            // Each pair once: the enemy with the lower slot handles it.
            if (slotIn(enemies, other) > ei)
              near.push(other);
          }
          for (const other of near) {
            const pj = slotIn(positions, other);
            const ej = slotIn(enemies, other);
            const ri = radii[ei]!;
            const rj = radii[ej]!;
            let dx = px[pj]! - px[pi]!;
            let dz = pz[pj]! - pz[pi]!;
            let dist = Math.hypot(dx, dz);
            const overlap = ri + rj - dist;
            if (overlap <= 0)
              continue;
            worst = Math.max(worst, overlap / Math.min(ri, rj));
            if (dist < 1e-9) {
              // On top of each other: split along a direction fixed by the pair, not by chance.
              const angle = (ei * 7 + ej * 13) * 0.61803398875 * Math.PI * 2;
              dx = Math.cos(angle);
              dz = Math.sin(angle);
              dist = 1;
            }
            const nx = dx / dist;
            const nz = dz / dist;
            // The share each moves is the other's weight over both (weight is the footprint's area).
            const wi = ri * ri;
            const wj = rj * rj;
            const moveI = RELAX * overlap * wj / (wi + wj);
            const moveJ = RELAX * overlap * wi / (wi + wj);
            const fromIx = px[pi]!;
            const fromIz = pz[pi]!;
            const fromJx = px[pj]!;
            const fromJz = pz[pj]!;
            px[pi] = fromIx - nx * moveI;
            pz[pi] = fromIz - nz * moveI;
            px[pj] = fromJx + nx * moveJ;
            pz[pj] = fromJz + nz * moveJ;
            grid.move(id, fromIx, fromIz, px[pi], pz[pi]);
            grid.move(other, fromJx, fromJz, px[pj], pz[pj]);
          }
        }
        if (worst <= SETTLED_SHARE)
          break;
      }
    },
  };
}
