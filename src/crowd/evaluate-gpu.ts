import type { Node, StorageBufferNode } from 'three/webgpu';

import { attribute, cos, dot, float, Fn, fract, If, instanceIndex, int, normalGeometry, normalLocal, positionGeometry, select, sin, uint, uniformArray, vec3, vec4 } from 'three/tsl';
import { Vector4 } from 'three/webgpu';

import type { PackedMotion } from './motion';

import { ATTACK_KEYS, HIT_KEYS, MAX_DEPTH } from './motion';

// The `gpu` way: the vertex stage evaluates its piece's pose from the enemy's eight values (`packPose` in `pack.ts`)
// and the kind's tables, the ones `poseMatrices` in `evaluate.ts` reads, along the same curves and with the gait phase
// wrapped the same way. It turns the vertex level by level up its chain where `poseMatrices` composes matrices from the
// root down: the same transform, which differs only by 32-bit rounding, far below a pixel (`ways.browser.test.ts`).

/** Where a keyed curve stands for the whole vertex: which keys its segment runs between (as one-hot picks), and the eased share. */
interface CurveSpot {
  /** Picks the segment's first point from a channel's keys; all zero for rest. */
  from: Node<'vec4'>;
  s: Node<'float'>;
  /** Picks the segment's last point. */
  to: Node<'vec4'>;
}

/** The one-hot pick of key `index` of a channel's (up to four) keys, or all zero for rest. */
function pick(index: number, keys: number): Node<'vec4'> {
  if (index < 0 || index >= keys)
    return vec4(0, 0, 0, 0);
  return vec4(index === 0 ? 1 : 0, index === 1 ? 1 : 0, index === 2 ? 1 : 0, index === 3 ? 1 : 0);
}

/**
 * As `locate` in `evaluate.ts`: the curve's points are rest at 0 s, the keys at `times`, rest at `duration`, and `t`
 * falls in the first segment whose end it is below. Outside the curve (`t < 0` or from its end on) it rests.
 */
function locate(times: Float32Array, duration: number, t: Node<'float'>): CurveSpot {
  const keys = times.length;
  const bounds = [0, ...times, duration];
  // Built from the last segment back, so the first segment whose end `t` is below wins.
  let start: Node<'float'> = float(bounds[keys]);
  let end: Node<'float'> = float(duration);
  let from = pick(keys - 1, keys);
  let to = pick(keys, keys);
  for (let segment = keys - 1; segment >= 0; segment--) {
    const before = t.lessThan(bounds[segment + 1]!);
    start = select(before, float(bounds[segment]), start);
    end = select(before, float(bounds[segment + 1]), end);
    from = select(before, pick(segment - 1, keys), from);
    to = select(before, pick(segment, keys), to);
  }
  const inside = t.greaterThanEqual(0).and(t.lessThan(duration));
  const u = t.sub(start).div(end.sub(start));
  const eased = u.mul(u).mul(float(3).sub(u.mul(2)));
  return {
    from: select(inside, from, vec4(0, 0, 0, 0)).toVar(),
    s: select(inside, eased, float(0)).toVar(),
    to: select(inside, to, vec4(0, 0, 0, 0)).toVar(),
  };
}

/** A channel's keyed value at `spot`, as `curveValue` in `evaluate.ts`: from + (to − from) × s. */
function curveValue(keys: Node<'vec4'>, spot: CurveSpot): Node<'float'> {
  const from = dot(keys, spot.from);
  const to = dot(keys, spot.to);
  return from.add(to.sub(from).mul(spot.s));
}

function vectors(count: number, at: (index: number, component: number) => number): Vector4[] {
  return Array.from({ length: count }, (_, index) => new Vector4(at(index, 0), at(index, 1), at(index, 2), at(index, 3)));
}

/**
 * The vertex position of the `gpu` way, for a kind's material: reads the instance's eight values from `poses` (two
 * vec4 per enemy: x, z, facing, scale; gait phase, gait weight, attack time, hit time), turns the vertex by its piece
 * and each ancestor up to the root (at most `MAX_DEPTH` levels), then places it; it also turns the normal
 * (`normalLocal`). The kind's tables sit in uniform arrays: per piece its pivot and parent, per channel (x, y, z per
 * piece) its walk coefficients, attack keys and hit keys.
 */
export function gpuPosePosition(motion: PackedMotion, poses: StorageBufferNode<'vec4'>): Node<'vec3'> {
  const channels = motion.pieceCount * 3;
  const { attack, hit, parents, pivots, walk } = motion;
  const bones = uniformArray<'vec4'>(vectors(motion.pieceCount, (p, k) => k < 3 ? pivots[p * 3 + k]! : parents[p]!), 'vec4');
  const walkTable = uniformArray<'vec4'>(vectors(channels, (c, k) => walk[c * 4 + k]!), 'vec4');
  const attackTable = uniformArray<'vec4'>(vectors(channels, (c, k) => attack[c * ATTACK_KEYS + k]!), 'vec4');
  const hitTable = uniformArray<'vec4'>(vectors(channels, (c, k) => k < HIT_KEYS ? hit[c * HIT_KEYS + k]! : 0), 'vec4');
  const read = poses.toReadOnly();

  return Fn(() => {
    const first = instanceIndex.mul(uint(2));
    const place = read.element(first).toVar();
    const gait = read.element(first.add(uint(1))).toVar();

    // The gait phase is wrapped to its fraction before the 2π, as `channelAngles` does.
    const theta = float(Math.PI * 2).mul(fract(gait.x)).toVar();
    const w = gait.y;
    const trig = vec4(sin(theta).mul(w), cos(theta).mul(w), sin(theta.mul(2)).mul(w), cos(theta.mul(2)).mul(w)).toVar();
    const attackSpot = locate(motion.attackTimes, motion.attackDuration, gait.z);
    const hitSpot = locate(motion.hitTimes, motion.hitDuration, gait.w);
    const angle = (channel: Node<'int'>): Node<'float'> =>
      dot(walkTable.element(channel), trig)
        .add(curveValue(attackTable.element(channel), attackSpot))
        .add(curveValue(hitTable.element(channel), hitSpot));

    const piece = int(attribute('piece', 'float')).toVar();
    const position = positionGeometry.toVar();
    const normal = normalGeometry.toVar();
    // Unrolled: the piece's own turn first, then each ancestor's; past the root (parent -1) a level does nothing.
    for (let level = 0; level < MAX_DEPTH; level++) {
      If(piece.greaterThanEqual(0), () => {
        const bone = bones.element(piece).toVar();
        const c = piece.mul(3);
        const ax = angle(c).toVar();
        const ay = angle(c.add(1)).toVar();
        const az = angle(c.add(2)).toVar();
        const sx = sin(ax);
        const cx = cos(ax);
        const sy = sin(ay);
        const cy = cos(ay);
        const sz = sin(az);
        const cz = cos(az);
        // R = Rx · Ry · Rz, by rows as in `poseMatrices`.
        const r0 = vec3(cy.mul(cz), cy.negate().mul(sz), sy).toVar();
        const r1 = vec3(sx.mul(sy).mul(cz).add(cx.mul(sz)), sx.negate().mul(sy).mul(sz).add(cx.mul(cz)), sx.negate().mul(cy)).toVar();
        const r2 = vec3(cx.negate().mul(sy).mul(cz).add(sx.mul(sz)), cx.mul(sy).mul(sz).add(sx.mul(cz)), cx.mul(cy)).toVar();
        // Turning about the pivot.
        const pivot = bone.xyz;
        const local = position.sub(pivot);
        position.assign(vec3(dot(r0, local), dot(r1, local), dot(r2, local)).add(pivot));
        normal.assign(vec3(dot(r0, normal), dot(r1, normal), dot(r2, normal)));
        piece.assign(int(bone.w));
      });
    }

    // The placement: scale, then the facing about +Y, taking (0, 0, 1) to (sin f, 0, cos f), then (x, 0, z).
    const scale = place.w;
    const fs = sin(place.z).mul(scale).toVar();
    const fc = cos(place.z).mul(scale).toVar();
    // Uniform scale only, so the placed normal needs no inverse transpose.
    normalLocal.assign(vec3(fc.mul(normal.x).add(fs.mul(normal.z)), scale.mul(normal.y), fs.negate().mul(normal.x).add(fc.mul(normal.z))).normalize());
    return vec3(
      fc.mul(position.x).add(fs.mul(position.z)).add(place.x),
      scale.mul(position.y),
      fs.negate().mul(position.x).add(fc.mul(position.z)).add(place.y),
    );
  })();
}
