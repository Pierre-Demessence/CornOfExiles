import { Euler, Matrix4 } from 'three/webgpu';
import { describe, expect, it } from 'vitest';

import type { PoseValues } from './evaluate';
import type { KindMotion } from './motion';

import { channelAngles, MATRIX_FLOATS, poseMatrices } from './evaluate';
import { CROWD_KINDS } from './kinds';
import { packMotion } from './motion';

const REST: PoseValues = { attackTime: -1, facing: 0, gaitPhase: 0, gaitWeight: 0, hitTime: -1, scale: 1, x: 0, z: 0 };

/** A two-piece chain: a root that walks and an arm that attacks and takes hits. */
const CHAIN: KindMotion = {
  attackTimes: [0.2, 0.4, 0.5, 0.6],
  hitTimes: [0.1, 0.2, 0.3],
  pieces: [
    { name: 'root', parent: null, pivot: [0, 1, 0], walk: { y: [0.5, 0, 0.2, 0.25] } },
    { name: 'arm', attack: { x: [-1, -2, 0.5, 0.25] }, hit: { z: [0.3, 0.6, 0.1] }, parent: 'root', pivot: [0.5, 1, 0] },
  ],
};

function apply(m: Float32Array, piece: number, p: readonly [number, number, number]): [number, number, number] {
  const o = piece * MATRIX_FLOATS;
  return [0, 1, 2].map(row => m[o + row * 4]! * p[0] + m[o + row * 4 + 1]! * p[1] + m[o + row * 4 + 2]! * p[2] + m[o + row * 4 + 3]!) as [number, number, number];
}

function matrices(motion: KindMotion, pose: Partial<PoseValues>): Float32Array {
  const packed = packMotion(motion);
  const out = new Float32Array(packed.pieceCount * MATRIX_FLOATS);
  poseMatrices(packed, { ...REST, ...pose }, out, 0, new Float32Array(packed.pieceCount * 3));
  return out;
}

function angles(motion: KindMotion, pose: Partial<PoseValues>): Float32Array {
  const packed = packMotion(motion);
  const out = new Float32Array(packed.pieceCount * 3);
  channelAngles(packed, { ...REST, ...pose }, out);
  return out;
}

describe('the cpu way\'s pose evaluator', () => {
  it('leaves every piece at rest when nothing plays, placed by position, facing and scale', () => {
    const m = matrices(CHAIN, { facing: Math.PI / 2, scale: 2, x: 3, z: -4 });
    // Facing a quarter turn: the model's front (+Z) points along +X.
    for (const piece of [0, 1]) {
      const [x, y, z] = apply(m, piece, [0, 0, 1]);
      expect(x).toBeCloseTo(5);
      expect(y).toBeCloseTo(0);
      expect(z).toBeCloseTo(-4);
    }
  });

  it('plays each attack and hit key at its time, eases between them, and is at rest outside them', () => {
    expect(angles(CHAIN, { attackTime: 0.4 })[3]).toBeCloseTo(-2);
    expect(angles(CHAIN, { attackTime: 0.6 })[3]).toBeCloseTo(0.25);
    expect(angles(CHAIN, { attackTime: 0.45 })[3]).toBeCloseTo(-0.75);
    expect(angles(CHAIN, { attackTime: 0 })[3]).toBeCloseTo(0);
    expect(angles(CHAIN, { attackTime: 0.79999 })[3]).toBeCloseTo(0, 3);
    expect(angles(CHAIN, { attackTime: -1 })[3]).toBe(0);
    expect(angles(CHAIN, { hitTime: 0.2 })[5]).toBeCloseTo(0.6);
    expect(angles(CHAIN, { hitTime: 0.4 })[5]).toBe(0);
  });

  it('walks by two harmonics of the gait phase, times the gait weight', () => {
    // 0.5 sin(2π g) + 0.2 sin(4π g + π/2) at g = 0.25: 0.5 - 0.2.
    expect(angles(CHAIN, { gaitPhase: 0.25, gaitWeight: 1 })[1]).toBeCloseTo(0.3);
    expect(angles(CHAIN, { gaitPhase: 0.25, gaitWeight: 0.5 })[1]).toBeCloseTo(0.15);
    expect(angles(CHAIN, { gaitPhase: 1.25, gaitWeight: 1 })[1]).toBeCloseTo(0.3);
  });

  it('turns a piece about its own pivot after its parent: the pivot stays on the parent', () => {
    const pose = { attackTime: 0.3, gaitPhase: 0.3, gaitWeight: 1, hitTime: 0.15 };
    const m = matrices(CHAIN, pose);
    const onRoot = apply(m, 0, [0.5, 1, 0]);
    const onArm = apply(m, 1, [0.5, 1, 0]);
    onArm.forEach((value, i) => expect(value).toBeCloseTo(onRoot[i]!));
    // ...while a point away from the pivot moves with the arm's own turn.
    const tipRoot = apply(m, 0, [0.5, 0, 0]);
    const tipArm = apply(m, 1, [0.5, 0, 0]);
    expect(Math.hypot(tipArm[0] - tipRoot[0], tipArm[1] - tipRoot[1], tipArm[2] - tipRoot[2])).toBeGreaterThan(0.5);
  });

  it('matches the chain placement · parent · T(pivot) · R(Euler XYZ) · T(-pivot), built with Three.js matrices', () => {
    const pose: PoseValues = { attackTime: 0.45, facing: 0.7, gaitPhase: 3.3, gaitWeight: 0.8, hitTime: 0.15, scale: 1.05, x: 2, z: -1 };
    const m = matrices(CHAIN, pose);
    const turn = angles(CHAIN, pose);
    const local = (piece: number, pivot: readonly [number, number, number]): Matrix4 => new Matrix4()
      .makeTranslation(...pivot)
      .multiply(new Matrix4().makeRotationFromEuler(new Euler(turn[piece * 3], turn[piece * 3 + 1], turn[piece * 3 + 2], 'XYZ')))
      .multiply(new Matrix4().makeTranslation(-pivot[0], -pivot[1], -pivot[2]));
    const placement = new Matrix4()
      .makeTranslation(pose.x, 0, pose.z)
      .multiply(new Matrix4().makeRotationY(pose.facing))
      .multiply(new Matrix4().makeScale(pose.scale, pose.scale, pose.scale));
    const expected = placement.multiply(local(0, CHAIN.pieces[0]!.pivot)).multiply(local(1, CHAIN.pieces[1]!.pivot));
    // Three.js stores columns; the buffer stores rows of (rotation-scale, translation).
    for (let row = 0; row < 3; row++) {
      for (let column = 0; column < 4; column++)
        expect(m[MATRIX_FLOATS + row * 4 + column]).toBeCloseTo(expected.elements[column * 4 + row]!, 5);
    }
  });

  it('keeps every piece of every kind rigid: rotation rows stay orthogonal at the enemy\'s scale', () => {
    for (const kind of CROWD_KINDS) {
      const packed = packMotion(kind.motion);
      const out = new Float32Array(packed.pieceCount * MATRIX_FLOATS);
      poseMatrices(packed, { ...REST, attackTime: 0.45, facing: 1, gaitPhase: 0.7, gaitWeight: 0.8, hitTime: 0.12, scale: 1.08 }, out, 0, new Float32Array(packed.pieceCount * 3));
      for (let p = 0; p < packed.pieceCount; p++) {
        const row = (r: number): number[] => [0, 1, 2].map(c => out[p * MATRIX_FLOATS + r * 4 + c]!);
        for (let a = 0; a < 3; a++) {
          for (let b = 0; b < 3; b++) {
            const dot = row(a).reduce((sum, v, i) => sum + v * row(b)[i]!, 0);
            expect(dot).toBeCloseTo(a === b ? 1.08 ** 2 : 0, 4);
          }
        }
      }
    }
  });
});
