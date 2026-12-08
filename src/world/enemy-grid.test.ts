import type { EntityId } from '@pierre/ecs';

import { ContinuousHashGrid2D } from '@pierre/ecs/modules/spatial';
import { describe, expect, it } from 'vitest';

import { EnemyGrid, GRID_CELL_M } from './enemy-grid';
import { mixSeed } from './seed';

const COUNT = 120;
const SPAN_M = 30;

/** A repeatable number in [0, 1) from a counter. */
function unit(index: number): number {
  return (mixSeed(7, 1, index, 0) >>> 0) / 2 ** 32;
}

describe('enemyGrid', () => {
  it('finds the same enemies in the same order as the engine grid, through adds and moves', () => {
    const grid = new EnemyGrid();
    const reference = new ContinuousHashGrid2D(GRID_CELL_M);
    const x: number[] = [];
    const z: number[] = [];
    for (let row = 0; row < COUNT; row++) {
      // Negative coordinates too: the cell of a point is a floor, not a truncation.
      x.push((unit(row * 2) - 0.5) * SPAN_M);
      z.push((unit(row * 2 + 1) - 0.5) * SPAN_M);
      grid.add(row, x[row]!, z[row]!);
      reference.add(row as EntityId, x[row]!, z[row]!);
    }

    const out = new Int32Array(COUNT);
    let counter = 1000;
    for (let step = 0; step < 6; step++) {
      for (let row = 0; row < COUNT; row++) {
        const centreX = (unit(counter++) - 0.5) * SPAN_M;
        const centreZ = (unit(counter++) - 0.5) * SPAN_M;
        const half = 0.5 + unit(counter++) * 4;
        const found = grid.collect(centreX - half, centreZ - half, centreX + half, centreZ + half, out);
        const expected = [...reference.queryRect(centreX - half, centreZ - half, centreX + half, centreZ + half)];
        expect([...out.subarray(0, found)]).toEqual(expected);
      }
      for (let row = 0; row < COUNT; row += 2) {
        const toX = x[row]! + (unit(counter++) - 0.5) * 6;
        const toZ = z[row]! + (unit(counter++) - 0.5) * 6;
        grid.move(row, x[row]!, z[row]!, toX, toZ);
        reference.move(row as EntityId, x[row]!, z[row]!, toX, toZ);
        x[row] = toX;
        z[row] = toZ;
      }
    }
  });

  it('finds nothing in an empty region', () => {
    const grid = new EnemyGrid();
    grid.add(0, 0, 0);
    expect(grid.collect(100, 100, 110, 110, new Int32Array(1))).toBe(0);
  });
});
