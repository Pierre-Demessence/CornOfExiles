import type { PackedMotion } from './motion';

import { ATTACK_KEYS, HIT_KEYS } from './motion';

/** Floats per piece in the matrix buffer: a 3 x 4 matrix as three rows of (rotation-scale row, translation). */
export const MATRIX_FLOATS = 12;

/** The eight values an enemy's whole pose follows from. */
export interface PoseValues {
  /** Seconds into the attack, or -1. */
  attackTime: number;
  facing: number;
  gaitPhase: number;
  gaitWeight: number;
  /** Seconds into the hit, or -1. */
  hitTime: number;
  scale: number;
  x: number;
  z: number;
}

/** Where a keyed curve stands at one time: between point `segment` and the next, eased by `s`; segment -1 is rest. */
interface CurveSpot {
  s: number;
  segment: number;
}

/**
 * A keyed curve's points are rest (0) at time 0, the keys at their times, and rest again at `duration`; between two
 * points it eases with smoothstep. Finds the segment `t` falls in.
 */
function locate(times: Float32Array, duration: number, t: number, out: CurveSpot): void {
  out.segment = -1;
  out.s = 0;
  if (t < 0 || t >= duration)
    return;
  const keys = times.length;
  let start = 0;
  for (let segment = 0; segment <= keys; segment++) {
    const end = segment < keys ? times[segment]! : duration;
    if (t < end) {
      const u = (t - start) / (end - start);
      out.segment = segment;
      out.s = u * u * (3 - 2 * u);
      return;
    }
    start = end;
  }
}

/** The curve's value for one channel's keys at `spot`: rest before the first key and after the last. */
function curveValue(keys: Float32Array, offset: number, count: number, spot: CurveSpot): number {
  const { s, segment } = spot;
  if (segment < 0)
    return 0;
  const from = segment === 0 ? 0 : keys[offset + segment - 1]!;
  const to = segment === count ? 0 : keys[offset + segment]!;
  return from + (to - from) * s;
}

/** The root's parent: the enemy's placement. Its zero entries stay zero. */
const placement = new Float32Array(MATRIX_FLOATS);
const attackSpot: CurveSpot = { s: 0, segment: -1 };
const hitSpot: CurveSpot = { s: 0, segment: -1 };

/** The angle of every channel, x, y, z per piece, for one pose: walk plus attack plus hit. */
export function channelAngles(motion: PackedMotion, pose: PoseValues, out: Float32Array): void {
  // The gait phase is a sum that grows without end; only its fraction matters, and taking it first keeps the sines
  // as accurate late in a run as early, in 32-bit floats on the GPU too.
  const theta = Math.PI * 2 * (pose.gaitPhase - Math.floor(pose.gaitPhase));
  const w = pose.gaitWeight;
  const sin1 = Math.sin(theta) * w;
  const cos1 = Math.cos(theta) * w;
  const sin2 = Math.sin(2 * theta) * w;
  const cos2 = Math.cos(2 * theta) * w;
  locate(motion.attackTimes, motion.attackDuration, pose.attackTime, attackSpot);
  locate(motion.hitTimes, motion.hitDuration, pose.hitTime, hitSpot);
  const { attack, hit, walk } = motion;
  const channels = motion.pieceCount * 3;
  for (let c = 0; c < channels; c++) {
    const k = c * 4;
    out[c] = walk[k]! * sin1 + walk[k + 1]! * cos1 + walk[k + 2]! * sin2 + walk[k + 3]! * cos2
      + curveValue(attack, c * ATTACK_KEYS, ATTACK_KEYS, attackSpot)
      + curveValue(hit, c * HIT_KEYS, HIT_KEYS, hitSpot);
  }
}

/**
 * Writes one enemy's piece matrices, `MATRIX_FLOATS` per piece from `offset`: each piece turns by its channels about
 * its pivot, after its parent's turn; the whole is then scaled, turned to the facing and placed at (x, 0, z).
 * `angles` is scratch of three floats per piece.
 */
export function poseMatrices(motion: PackedMotion, pose: PoseValues, out: Float32Array, offset: number, angles: Float32Array): void {
  channelAngles(motion, pose, angles);
  const { parents, pivots } = motion;
  const fs = Math.sin(pose.facing) * pose.scale;
  const fc = Math.cos(pose.facing) * pose.scale;
  for (let p = 0; p < motion.pieceCount; p++) {
    const sx = Math.sin(angles[p * 3]!);
    const cx = Math.cos(angles[p * 3]!);
    const sy = Math.sin(angles[p * 3 + 1]!);
    const cy = Math.cos(angles[p * 3 + 1]!);
    const sz = Math.sin(angles[p * 3 + 2]!);
    const cz = Math.cos(angles[p * 3 + 2]!);
    // R = Rx · Ry · Rz
    const r00 = cy * cz;
    const r01 = -cy * sz;
    const r02 = sy;
    const r10 = sx * sy * cz + cx * sz;
    const r11 = -sx * sy * sz + cx * cz;
    const r12 = -sx * cy;
    const r20 = -cx * sy * cz + sx * sz;
    const r21 = cx * sy * sz + sx * cz;
    const r22 = cx * cy;
    // Turning about the pivot: t = pivot - R · pivot.
    const px = pivots[p * 3]!;
    const py = pivots[p * 3 + 1]!;
    const pz = pivots[p * 3 + 2]!;
    const t0 = px - (r00 * px + r01 * py + r02 * pz);
    const t1 = py - (r10 * px + r11 * py + r12 * pz);
    const t2 = pz - (r20 * px + r21 * py + r22 * pz);

    // The parent's matrix: the enemy's placement for the root (scale, then facing about +Y, then position).
    const parent = parents[p]!;
    const a = parent < 0 ? placement : out;
    const q = parent < 0 ? 0 : offset + parent * MATRIX_FLOATS;
    if (parent < 0) {
      placement[0] = fc;
      placement[2] = fs;
      placement[3] = pose.x;
      placement[5] = pose.scale;
      placement[8] = -fs;
      placement[10] = fc;
      placement[11] = pose.z;
    }
    const a00 = a[q]!;
    const a01 = a[q + 1]!;
    const a02 = a[q + 2]!;
    const a03 = a[q + 3]!;
    const a10 = a[q + 4]!;
    const a11 = a[q + 5]!;
    const a12 = a[q + 6]!;
    const a13 = a[q + 7]!;
    const a20 = a[q + 8]!;
    const a21 = a[q + 9]!;
    const a22 = a[q + 10]!;
    const a23 = a[q + 11]!;
    const o = offset + p * MATRIX_FLOATS;
    out[o] = a00 * r00 + a01 * r10 + a02 * r20;
    out[o + 1] = a00 * r01 + a01 * r11 + a02 * r21;
    out[o + 2] = a00 * r02 + a01 * r12 + a02 * r22;
    out[o + 3] = a00 * t0 + a01 * t1 + a02 * t2 + a03;
    out[o + 4] = a10 * r00 + a11 * r10 + a12 * r20;
    out[o + 5] = a10 * r01 + a11 * r11 + a12 * r21;
    out[o + 6] = a10 * r02 + a11 * r12 + a12 * r22;
    out[o + 7] = a10 * t0 + a11 * t1 + a12 * t2 + a13;
    out[o + 8] = a20 * r00 + a21 * r10 + a22 * r20;
    out[o + 9] = a20 * r01 + a21 * r11 + a22 * r21;
    out[o + 10] = a20 * r02 + a21 * r12 + a22 * r22;
    out[o + 11] = a20 * t0 + a21 * t1 + a22 * t2 + a23;
  }
}
