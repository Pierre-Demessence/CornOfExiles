import type { EcsWorld } from '@pierre/ecs';

import { Position3DDef, Velocity3DDef } from '@pierre/ecs/modules/transform-3d';

import { columnStoreOf, slotIn } from './columns';
import { EnemyDef, PoseDef } from './components';

/**
 * Where each enemy's other components sit, by the enemy's row in the `Enemy` store (0 up to the enemy count): the hot
 * loops read the `Position3D`, `Velocity3D` and `Pose` columns at these slots instead of looking an entity up for every
 * neighbour. Refreshed at the start of each run. The `EnemyGrid` keeps these rows from the world's creation, so both
 * hold only while no enemy is deleted: a store moves rows on a delete, and a delete must then rebuild the grid.
 */
export class EnemyRows {
  pose = new Int32Array(0);
  position = new Int32Array(0);
  velocity = new Int32Array(0);

  /** Reads the slots from the world; returns how many enemies there are. */
  refresh(world: EcsWorld): number {
    const positions = columnStoreOf(world, Position3DDef);
    const velocities = columnStoreOf(world, Velocity3DDef);
    const enemies = columnStoreOf(world, EnemyDef);
    const poses = columnStoreOf(world, PoseDef);
    if (this.position.length < enemies.size) {
      this.pose = new Int32Array(enemies.size);
      this.position = new Int32Array(enemies.size);
      this.velocity = new Int32Array(enemies.size);
    }
    let row = 0;
    for (const id of enemies.keys()) {
      this.pose[row] = slotIn(poses, id);
      this.position[row] = slotIn(positions, id);
      this.velocity[row] = slotIn(velocities, id);
      row++;
    }
    return row;
  }
}
