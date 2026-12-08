import type { EntityId } from '@pierre/ecs';

import { ContinuousHashGrid2D } from '@pierre/ecs/modules/spatial';

/** Cell size of the enemy grid. */
export const GRID_CELL_M = 2.5;

/**
 * Where the enemies stand, by cell: the engine's `ContinuousHashGrid2D`, holding each enemy's row in the `Enemy` store
 * instead of its entity id, so a neighbour found here reaches its columns with no lookup. `collect` stands in for the
 * grid's `queryRect`: a generator costs more than the pair test that follows it once 300 enemies press together.
 * A row stays valid only while no enemy is deleted (the store moves rows on a delete); a delete must rebuild the grid.
 */
export class EnemyGrid {
  private readonly cells = new ContinuousHashGrid2D(GRID_CELL_M);

  add(row: number, x: number, z: number): void {
    this.cells.add(row as EntityId, x, z);
  }

  /**
   * Writes to `out` the rows of the enemies in the cells that the rectangle touches, in the order `queryRect` gives
   * them (cell rows from the lowest z, cells from the lowest x, each cell in the order its enemies arrived), and
   * returns how many. `out` holds one entry per enemy at least.
   */
  collect(minX: number, minZ: number, maxX: number, maxZ: number, out: Int32Array): number {
    const { cellSize, grid } = this.cells;
    const firstX = Math.floor(minX / cellSize);
    const lastX = Math.floor(maxX / cellSize);
    const lastZ = Math.floor(maxZ / cellSize);
    let count = 0;
    for (let cellZ = Math.floor(minZ / cellSize); cellZ <= lastZ; cellZ++) {
      for (let cellX = firstX; cellX <= lastX; cellX++) {
        const cell = grid.getAt(cellX, cellZ);
        if (cell === undefined)
          continue;
        for (const row of cell)
          out[count++] = row;
      }
    }
    return count;
  }

  move(row: number, fromX: number, fromZ: number, toX: number, toZ: number): void {
    this.cells.move(row as EntityId, fromX, fromZ, toX, toZ);
  }
}
