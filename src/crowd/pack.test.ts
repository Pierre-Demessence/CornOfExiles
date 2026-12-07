import { Position3DDef } from '@pierre/ecs/modules/transform-3d';
import { describe, expect, it } from 'vitest';

import type { SpikeWorld } from '@/world/world';

import { EnemyDef, EnemyTag, PoseDef } from '@/world/components';
import { createSpikeWorld } from '@/world/world';

import type { PackTarget } from './pack';

import { MATRIX_FLOATS, poseMatrices } from './evaluate';
import { CROWD_KINDS } from './kinds';
import { packMotion } from './motion';
import { CrowdPacker, kindCounts, POSE_FLOATS } from './pack';

const CROWD = 30;

function steppedWorld(): SpikeWorld {
  const spike = createSpikeWorld(1920, 1080, { crowd: CROWD, effects: false, items: false, seed: 1 });
  // Two seconds in: enemies walk, and some attack or take a hit.
  for (let frame = 0; frame < 120; frame++)
    spike.scheduler.run({ dtMs: 1000 / 60, world: spike.world });
  return spike;
}

function targets(capacities: readonly number[]): ((PackTarget & { matrices: Float32Array }) | null)[] {
  return CROWD_KINDS.map((kind, index) => {
    const capacity = capacities[index]!;
    if (capacity === 0)
      return null;
    const motion = packMotion(kind.motion);
    return { capacity, matrices: new Float32Array(capacity * motion.pieceCount * MATRIX_FLOATS), motion };
  });
}

describe('kindCounts', () => {
  it('deals a crowd out as the spawn does: kinds in turn, the first kinds one more when it does not divide', () => {
    expect(kindCounts(0)).toEqual([0, 0, 0]);
    expect(kindCounts(30)).toEqual([10, 10, 10]);
    expect(kindCounts(31)).toEqual([11, 10, 10]);
    expect(kindCounts(302)).toEqual([101, 101, 100]);
  });
});

describe('the crowd packer', () => {
  it('packs each kind\'s enemies densely, in tag order, each with its own pose\'s matrices', () => {
    const spike = steppedWorld();
    const packing = targets(kindCounts(CROWD));
    const packer = new CrowdPacker(packing);
    packer.pack(spike.world);

    expect([...packer.counts]).toEqual(kindCounts(CROWD));
    const slots = [0, 0, 0];
    const positions = spike.world.getStore(Position3DDef);
    const poses = spike.world.getStore(PoseDef);
    for (const id of spike.world.getTag(EnemyTag)) {
      const kind = spike.world.getStore(EnemyDef).get(id)!.kind;
      const target = packing[kind]!;
      const size = target.motion.pieceCount * MATRIX_FLOATS;
      const alone = new Float32Array(size);
      const { x, z } = positions.get(id)!;
      poseMatrices(target.motion, { ...poses.get(id)!, x, z }, alone, 0, new Float32Array(target.motion.pieceCount * 3));
      const slot = slots[kind]!++;
      expect(target.matrices.subarray(slot * size, (slot + 1) * size)).toEqual(alone);
    }
  });

  it('packs each enemy\'s eight values for the gpu way, its gait phase as the fraction', () => {
    const spike = steppedWorld();
    const capacities = kindCounts(CROWD);
    const packing = CROWD_KINDS.map((kind, index) => {
      const capacity = capacities[index]!;
      return { capacity, motion: packMotion(kind.motion), poses: new Float32Array(capacity * POSE_FLOATS) };
    });
    new CrowdPacker(packing).pack(spike.world);

    const slots = [0, 0, 0];
    const positions = spike.world.getStore(Position3DDef);
    const poses = spike.world.getStore(PoseDef);
    let wrapped = 0;
    for (const id of spike.world.getTag(EnemyTag)) {
      const kind = spike.world.getStore(EnemyDef).get(id)!.kind;
      const slot = slots[kind]!++;
      const { x, z } = positions.get(id)!;
      const pose = poses.get(id)!;
      wrapped += pose.gaitPhase >= 1 ? 1 : 0;
      const expected = [x, z, pose.facing, pose.scale, pose.gaitPhase - Math.floor(pose.gaitPhase), pose.gaitWeight, pose.attackTime, pose.hitTime];
      expect(packing[kind]!.poses.subarray(slot * POSE_FLOATS, (slot + 1) * POSE_FLOATS)).toEqual(Float32Array.from(expected));
    }
    // Two seconds of walking take some enemies past a whole gait cycle, so the wrap is exercised.
    expect(wrapped).toBeGreaterThan(0);
  });

  it('counts afresh on every pack', () => {
    const spike = steppedWorld();
    const packer = new CrowdPacker(targets(kindCounts(CROWD)));
    packer.pack(spike.world);
    packer.pack(spike.world);
    expect([...packer.counts]).toEqual(kindCounts(CROWD));
  });

  it('throws when a kind has more enemies than room, or none at all', () => {
    const spike = steppedWorld();
    expect(() => new CrowdPacker(targets([9, 10, 10])).pack(spike.world)).toThrow(/does not fit/);
    expect(() => new CrowdPacker(targets([10, 0, 10])).pack(spike.world)).toThrow(/does not fit/);
  });
});
