import type { EcsWorld } from '@pierre/ecs';

import { Position3DDef } from '@pierre/ecs/modules/transform-3d';

import { columnStoreOf, slotIn } from '@/world/columns';
import { EnemyDef, EnemyTag, PoseDef } from '@/world/components';
import { ENEMY_KINDS, kindOfIndex } from '@/world/kinds';

import type { PoseValues } from './evaluate';
import type { PackedMotion } from './motion';

import { MATRIX_FLOATS, poseMatrices } from './evaluate';

/** How many of a crowd of `crowd` enemies are of each kind, as `spawnEnemies` deals them out. */
export function kindCounts(crowd: number): number[] {
  const counts = ENEMY_KINDS.map(() => 0);
  for (let index = 0; index < crowd; index++)
    counts[kindOfIndex(index)]!++;
  return counts;
}

/** Floats per enemy in the `gpu` way's buffer: x, z, facing, scale, then gait phase, gait weight, attack time, hit time. */
export const POSE_FLOATS = 8;

/**
 * Writes an enemy's eight values for the `gpu` way at `offset`, in `POSE_FLOATS` order. The gait phase goes as its
 * fraction, taken here in 64 bits: the sum it comes from grows without end, and a 32-bit float would lose its fraction.
 */
export function packPose(pose: PoseValues, out: Float32Array, offset: number): void {
  out[offset] = pose.x;
  out[offset + 1] = pose.z;
  out[offset + 2] = pose.facing;
  out[offset + 3] = pose.scale;
  out[offset + 4] = pose.gaitPhase - Math.floor(pose.gaitPhase);
  out[offset + 5] = pose.gaitWeight;
  out[offset + 6] = pose.attackTime;
  out[offset + 7] = pose.hitTime;
}

/**
 * Where one kind's enemies are packed: room for `capacity` enemies of `motion`'s pieces, either one 3 x 4 matrix per
 * piece (`matrices`, the `cpu` way) or the eight values of each enemy (`poses`, the `gpu` way).
 */
export type PackTarget = { capacity: number; motion: PackedMotion } & ({ matrices: Float32Array; poses?: never } | { matrices?: never; poses: Float32Array });

/**
 * Packs the world's enemies densely per kind, in the enemy tag's order, writing each one's piece matrices (the `cpu`
 * way) or its eight values (the `gpu` way). A kind given no target holds no enemy; an enemy past its kind's capacity is
 * a bug and throws.
 */
export class CrowdPacker {
  /** Enemies packed per kind by the last `pack`. */
  readonly counts: Int32Array;
  private readonly angles: Float32Array;
  private readonly pose: PoseValues = { attackTime: -1, facing: 0, gaitPhase: 0, gaitWeight: 0, hitTime: -1, scale: 1, x: 0, z: 0 };
  private readonly targets: readonly (PackTarget | null)[];

  constructor(targets: readonly (PackTarget | null)[]) {
    this.targets = targets;
    this.counts = new Int32Array(targets.length);
    let mostPieces = 0;
    for (const target of targets)
      mostPieces = Math.max(mostPieces, target?.motion.pieceCount ?? 0);
    this.angles = new Float32Array(mostPieces * 3);
  }

  pack(world: EcsWorld): void {
    const positions = columnStoreOf(world, Position3DDef);
    const enemies = columnStoreOf(world, EnemyDef);
    const poses = columnStoreOf(world, PoseDef);
    const px = positions.column('x');
    const pz = positions.column('z');
    const kinds = enemies.column('kind');
    const attackTime = poses.column('attackTime');
    const facing = poses.column('facing');
    const gaitPhase = poses.column('gaitPhase');
    const gaitWeight = poses.column('gaitWeight');
    const hitTime = poses.column('hitTime');
    const scale = poses.column('scale');
    const { counts, pose, targets } = this;
    counts.fill(0);

    for (const id of world.getTag(EnemyTag)) {
      const kind = kinds[slotIn(enemies, id)]!;
      const target = targets[kind];
      const slot = counts[kind] ?? 0;
      if (!target || slot >= target.capacity)
        throw new Error(`Enemy ${id} of kind ${kind} does not fit the crowd's room for ${target?.capacity ?? 0} of that kind.`);
      const p = slotIn(positions, id);
      const s = slotIn(poses, id);
      pose.x = px[p]!;
      pose.z = pz[p]!;
      pose.facing = facing[s]!;
      pose.scale = scale[s]!;
      pose.gaitPhase = gaitPhase[s]!;
      pose.gaitWeight = gaitWeight[s]!;
      pose.attackTime = attackTime[s]!;
      pose.hitTime = hitTime[s]!;
      if (target.poses)
        packPose(pose, target.poses, slot * POSE_FLOATS);
      else
        poseMatrices(target.motion, pose, target.matrices, slot * target.motion.pieceCount * MATRIX_FLOATS, this.angles);
      counts[kind] = slot + 1;
    }
  }
}
