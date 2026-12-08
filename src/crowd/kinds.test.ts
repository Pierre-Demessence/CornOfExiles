import { describe, expect, it } from 'vitest';

import { ENEMY_KINDS } from '@/world/kinds';

import { buildKind, cutAt, cutLadder, FULL } from './kind';
import { CROWD_KINDS, PLANNED } from './kinds';
import { MAX_DEPTH } from './motion';

/** The ladder's last rung for every kind (AC13). */
const FLOOR = { pieces: 6, triangles: 1000 };

describe('the enemy kinds\' builders (AC6)', () => {
  it('match the world\'s kinds one for one', () => {
    expect(CROWD_KINDS.map(kind => kind.name)).toEqual(ENEMY_KINDS.map(kind => kind.name));
  });

  for (const [index, kind] of CROWD_KINDS.entries()) {
    it(`builds the ${kind.name} with the plan's pieces and triangles, within 10%`, () => {
      const built = buildKind(kind, FULL);
      const planned = PLANNED[index]!;
      expect(built.pieces).toBe(planned.pieces);
      expect(built.motion.pieceCount).toBe(planned.pieces);
      expect(Math.abs(built.triangles / planned.triangles - 1)).toBeLessThanOrEqual(0.1);
      expect(built.geometry.getIndex()!.count / 3).toBe(built.triangles);
    });

    it(`builds the ${kind.name} as tall as the world's kind says, within 2 cm`, () => {
      const { geometry } = buildKind(kind, FULL);
      geometry.computeBoundingBox();
      expect(Math.abs(geometry.boundingBox!.max.y - ENEMY_KINDS[index]!.height)).toBeLessThanOrEqual(0.02);
    });

    it(`gives every vertex of the ${kind.name} a piece that exists, and every piece a shape`, () => {
      const built = buildKind(kind, FULL);
      const piece = built.geometry.getAttribute('piece');
      const used = new Set<number>();
      for (let i = 0; i < piece.count; i++)
        used.add(piece.getX(i));
      expect([...used].sort((a, b) => a - b)).toEqual(Array.from({ length: built.pieces }, (_, i) => i));
    });

    it(`keeps every chain of the ${kind.name} within ${MAX_DEPTH} levels, parents first`, () => {
      const { parents } = buildKind(kind, FULL).motion;
      parents.forEach((parent, i) => {
        expect(parent).toBeLessThan(i);
        let depth = 1;
        for (let p = parent; p >= 0; p = parents[p]!)
          depth++;
        expect(depth).toBeLessThanOrEqual(MAX_DEPTH);
      });
    });
  }
});

describe('the cut ladders (AC13)', () => {
  for (const kind of CROWD_KINDS) {
    it(`ends the ${kind.name}'s ladder at six pieces and at most 1,000 triangles, whichever comes first`, () => {
      const detailFirst = cutLadder(kind, 'detail');
      const piecesFirst = cutLadder(kind, 'pieces');
      expect(detailFirst.at(-1)).toEqual(piecesFirst.at(-1));
      const floor = buildKind(kind, detailFirst.at(-1)!);
      expect(floor.pieces).toBe(FLOOR.pieces);
      expect(floor.triangles).toBeLessThanOrEqual(FLOOR.triangles);
      expect(floor.triangles).toBeGreaterThan(FLOOR.triangles * 0.8);
    });

    it(`cuts the ${kind.name}'s shape detail first or its pieces first, each rung no bigger than the one before`, () => {
      for (const first of ['detail', 'pieces'] as const) {
        const rungs = [FULL, ...cutLadder(kind, first)].map(cut => buildKind(kind, cut));
        const changed = first === 'detail' ? 'triangles' : 'pieces';
        expect(rungs[1]![changed]).toBeLessThan(rungs[0]![changed]);
        for (let i = 1; i < rungs.length; i++) {
          expect(rungs[i]!.pieces).toBeLessThanOrEqual(rungs[i - 1]!.pieces);
          expect(rungs[i]!.triangles).toBeLessThanOrEqual(rungs[i - 1]!.triangles);
        }
      }
    });
  }

  for (const kind of CROWD_KINDS) {
    it(`takes the ${kind.name}'s cut by rungs: full at 0, then the ladder, then its last rung for good`, () => {
      const ladder = cutLadder(kind, 'pieces');
      expect(cutAt(kind, 0, 'pieces')).toEqual(FULL);
      expect(cutAt(kind, 1, 'pieces')).toEqual(ladder[0]);
      expect(cutAt(kind, ladder.length, 'pieces')).toEqual(ladder.at(-1));
      expect(cutAt(kind, 99, 'pieces')).toEqual(ladder.at(-1));
      expect(cutAt(kind, 1, 'detail')).toEqual(cutLadder(kind, 'detail')[0]);
    });
  }
});
