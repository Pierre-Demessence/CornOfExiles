import type { SchedulableSystem } from '@pierre/ecs';

import { Position3DDef } from '@pierre/ecs/modules/transform-3d';

import type { TickContext } from './context';
import type { EnemyGrid } from './enemy-grid';

import { columnStoreOf } from './columns';
import { EnemyDef } from './components';
import { EnemyRows } from './enemy-rows';
import { INTERACT_M, SQUARE_SLACK } from './steering';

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
export function makePushApartSystem(grid: EnemyGrid): SchedulableSystem<TickContext> {
  const rows = new EnemyRows();
  let near = new Int32Array(0);
  return {
    name: 'push-apart',
    runAfter: ['enemy-move'],
    run(ctx) {
      const { world } = ctx;
      const count = rows.refresh(world);
      if (near.length < count)
        near = new Int32Array(count);
      const { position: positionSlot } = rows;
      const positions = columnStoreOf(world, Position3DDef);
      const enemies = columnStoreOf(world, EnemyDef);
      const px = positions.column('x');
      const pz = positions.column('z');
      const radii = enemies.column('radius');

      for (let pass = 0; pass < PUSH_PASSES; pass++) {
        let worst = 0;
        for (let ei = 0; ei < count; ei++) {
          const pi = positionSlot[ei]!;
          const found = grid.collect(px[pi]! - INTERACT_M, pz[pi]! - INTERACT_M, px[pi]! + INTERACT_M, pz[pi]! + INTERACT_M, near);
          for (let k = 0; k < found; k++) {
            const ej = near[k]!;
            // Each pair once: the enemy with the lower row handles it.
            if (ej <= ei)
              continue;
            const pj = positionSlot[ej]!;
            const ri = radii[ei]!;
            const rj = radii[ej]!;
            let dx = px[pj]! - px[pi]!;
            let dz = pz[pj]! - pz[pi]!;
            // Most of what the grid returns is clear of the enemy: skip it before the exact distance, which `Math.hypot` makes slow.
            const touching = ri + rj;
            if (dx * dx + dz * dz > touching * touching + SQUARE_SLACK)
              continue;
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
            grid.move(ei, fromIx, fromIz, px[pi], pz[pi]);
            grid.move(ej, fromJx, fromJz, px[pj], pz[pj]);
          }
        }
        if (worst <= SETTLED_SHARE)
          break;
      }
    },
  };
}
