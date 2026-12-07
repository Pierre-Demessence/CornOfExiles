import { ATTACK_S, HIT_S } from '@/world/script';

// Motion is data: plain tables that both ways read, the TypeScript evaluator (`cpu`) and the TSL one (`gpu`), so the
// two draw the same pose from the same eight values.

export type Axis = 'x' | 'y' | 'z';
export const AXES: readonly Axis[] = ['x', 'y', 'z'];

/**
 * One rotation channel's walk: the amplitude (radians) and phase (cycles) of the gait's first harmonic, then of its
 * second. The angle is `amp1 sin(2π(g + phase1)) + amp2 sin(4π g + 2π phase2)` for the gait phase g, times the gait weight.
 */
export type WalkChannel = readonly [amp1: number, phase1: number, amp2: number, phase2: number];
/** A channel's angle at the four attack keys, in radians; the curve starts and ends at rest. */
export type AttackChannel = readonly [number, number, number, number];
/** A channel's angle at the three hit keys, in radians; the curve starts and ends at rest. */
export type HitChannel = readonly [number, number, number];

/**
 * One moving piece: it turns whole about its pivot, a point of the rest pose in model space (metres, +Y up, front
 * +Z), after its parent has moved it. The rotation is `Rx · Ry · Rz` (Three.js's Euler order `XYZ`), about axes of
 * the rest pose.
 */
export interface PieceMotion {
  name: string;
  attack?: Partial<Record<Axis, AttackChannel>>;
  hit?: Partial<Record<Axis, HitChannel>>;
  /** The piece it hangs from, before it in the list; null for the root. */
  parent: string | null;
  pivot: readonly [number, number, number];
  walk?: Partial<Record<Axis, WalkChannel>>;
}

export interface KindMotion {
  /** Seconds into the attack at which its four keys sit, rising, within `ATTACK_S`. */
  attackTimes: readonly [number, number, number, number];
  /** Seconds into the hit at which its three keys sit, rising, within `HIT_S`. */
  hitTimes: readonly [number, number, number];
  /** Parents come before their children. */
  pieces: readonly PieceMotion[];
}

export const ATTACK_KEYS = 4;
export const HIT_KEYS = 3;
/** The deepest chain from a root to a piece, the root included; the `gpu` way walks at most this many levels. */
export const MAX_DEPTH = 4;

/**
 * A kind's motion as flat typed arrays, per piece in order: what the evaluators read. A walk channel is stored as the
 * coefficients of `sin θ, cos θ, sin 2θ, cos 2θ` with θ = 2π × gait phase.
 */
export interface PackedMotion {
  /** `ATTACK_KEYS` values per channel, channels x, y, z per piece. */
  attack: Float32Array;
  /** The attack's length and key times, in seconds. */
  attackDuration: number;
  attackTimes: Float32Array;
  /** `HIT_KEYS` values per channel. */
  hit: Float32Array;
  hitDuration: number;
  hitTimes: Float32Array;
  /** Index of each piece's parent, -1 for the root. */
  parents: Int32Array;
  pieceCount: number;
  /** x, y, z per piece. */
  pivots: Float32Array;
  /** Four walk coefficients per channel. */
  walk: Float32Array;
}

/** Throws when the table breaks an evaluator's assumption: a parent after its child, a chain too deep, keys out of order. */
export function checkMotion(motion: KindMotion): void {
  const depth = new Map<string, number>();
  for (const piece of motion.pieces) {
    if (depth.has(piece.name))
      throw new Error(`Piece ${piece.name} is listed twice.`);
    let level = 1;
    if (piece.parent !== null) {
      const parentDepth = depth.get(piece.parent);
      if (parentDepth === undefined)
        throw new Error(`Piece ${piece.name} comes before its parent ${piece.parent}.`);
      level = parentDepth + 1;
    }
    if (level > MAX_DEPTH)
      throw new Error(`Piece ${piece.name} hangs ${level} levels deep, more than ${MAX_DEPTH}.`);
    depth.set(piece.name, level);
  }
  const rising = (times: readonly number[], end: number): boolean => times.every((t, i) => t > (i === 0 ? 0 : times[i - 1]!) && t < end);
  if (!rising(motion.attackTimes, ATTACK_S))
    throw new Error('The attack keys must rise within the attack.');
  if (!rising(motion.hitTimes, HIT_S))
    throw new Error('The hit keys must rise within the hit.');
}

/** Packs a kind's motion into the flat arrays both evaluators read. */
export function packMotion(motion: KindMotion): PackedMotion {
  checkMotion(motion);
  const count = motion.pieces.length;
  const index = new Map(motion.pieces.map((piece, i) => [piece.name, i]));
  const packed: PackedMotion = {
    attack: new Float32Array(count * 3 * ATTACK_KEYS),
    attackDuration: ATTACK_S,
    attackTimes: Float32Array.from(motion.attackTimes),
    hit: new Float32Array(count * 3 * HIT_KEYS),
    hitDuration: HIT_S,
    hitTimes: Float32Array.from(motion.hitTimes),
    parents: new Int32Array(count),
    pieceCount: count,
    pivots: new Float32Array(count * 3),
    walk: new Float32Array(count * 3 * 4),
  };
  motion.pieces.forEach((piece, i) => {
    packed.parents[i] = piece.parent === null ? -1 : index.get(piece.parent)!;
    packed.pivots.set(piece.pivot, i * 3);
    AXES.forEach((axis, a) => {
      const channel = i * 3 + a;
      const walk = piece.walk?.[axis];
      if (walk) {
        const [amp1, phase1, amp2, phase2] = walk;
        // a sin(θ + 2πp) = a cos(2πp) sin θ + a sin(2πp) cos θ
        packed.walk.set([
          amp1 * Math.cos(Math.PI * 2 * phase1),
          amp1 * Math.sin(Math.PI * 2 * phase1),
          amp2 * Math.cos(Math.PI * 2 * phase2),
          amp2 * Math.sin(Math.PI * 2 * phase2),
        ], channel * 4);
      }
      const attack = piece.attack?.[axis];
      if (attack)
        packed.attack.set(attack, channel * ATTACK_KEYS);
      const hit = piece.hit?.[axis];
      if (hit)
        packed.hit.set(hit, channel * HIT_KEYS);
    });
  });
  return packed;
}
