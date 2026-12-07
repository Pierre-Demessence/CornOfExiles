import type { CrowdKind } from './kind';
import type { AttackChannel, HitChannel, KindMotion, PieceMotion, WalkChannel } from './motion';
import type { BodyBuilder, Paint, Ring, V3 } from './shapes';

import { ellipsoid, IDENTITY, placed, tube } from './shapes';

// Cave spider, 1.4 m across: dark violet chitin, a banded abdomen with a red mark, ivory fangs, eyes that glow red.
// Eight legs of two segments in an alternating four-leg gait. Model space: metres, ground y = 0, front +Z.

const DETAIL = [1, 0.82, 0.74] as const;

const CHITIN: Paint = { color: '#3d2c47', joint: 0.4, jointReach: 0.07, noise: 0.18, noiseScale: 16 };
const LEG: Paint = { color: '#33263a', joint: 0.5, jointReach: 0.06, noise: 0.12, noiseScale: 20 };
const FANG: Paint = { color: '#e4d6b0', joint: 0.5, jointReach: 0.05, noise: 0.08 };
const EYE: Paint = { color: '#ff4a3a', glow: 1 };

const BODY_CENTRE: V3 = [0, 0.4, 0.1];
const ABDOMEN_CENTRE: V3 = [0, 0.47, -0.34];
/** Where the body turns when it rears: its back end, so the front lifts. */
const BODY_PIVOT: V3 = [0, 0.38, -0.06];

/** Legs, front to back, as their angle from straight ahead (radians) on the left side; the right side mirrors them. */
const LEG_ANGLES = [0.55, 1.2, 1.85, 2.5] as const;
/** Horizontal reach from the body's centre of the hip, the knee and the tip, and the knee's height. */
const HIP_REACH = 0.13;
const KNEE_REACH = 0.4;
const TIP_REACH = 0.68;
const KNEE_Y = 0.62;
const HIP_Y = 0.4;

interface LegFrame {
  name: string;
  hip: V3;
  knee: V3;
  /** Horizontal direction out from the body. */
  out: readonly [number, number];
  /** The side, +1 left (+X), -1 right. */
  side: number;
  tip: V3;
  /** Which half of the gait it steps in: 0 or 0.5 of a cycle. */
  step: number;
}

function legFrames(): LegFrame[] {
  const legs: LegFrame[] = [];
  for (const side of [1, -1]) {
    LEG_ANGLES.forEach((angle, i) => {
      const out: [number, number] = [Math.sin(angle) * side, Math.cos(angle)];
      const at = (reach: number, y: number): V3 => [BODY_CENTRE[0] + out[0] * reach, y, BODY_CENTRE[2] + out[1] * reach * 0.85];
      legs.push({
        hip: at(HIP_REACH, HIP_Y),
        knee: at(KNEE_REACH, KNEE_Y - i * 0.02),
        name: `leg${side === 1 ? 'L' : 'R'}${i + 1}`,
        out,
        side,
        // L1, R2, L3, R4 step together, then R1, L2, R3, L4.
        step: (i + (side === 1 ? 0 : 1)) % 2 === 0 ? 0 : 0.5,
        tip: at(TIP_REACH, 0.04),
      });
    });
  }
  return legs;
}

const LEGS = legFrames();

/**
 * Amounts about x and z that lift a leg pointing `out`: the axis across the leg, `out × up`. A swing forward is a turn
 * about +Y, signed so the tip moves to +Z.
 */
function liftAxes(out: readonly [number, number]): { x: number; z: number } {
  return { x: -out[1], z: out[0] };
}

function walkOf(amount: number, phase: number): WalkChannel {
  return [amount, phase, 0, 0];
}

/**
 * A wave that is mostly on one side of rest: its peak is 0.75 of `amount` (at a quarter cycle after `phase`), its
 * trough a third of that. A leg lifted by it barely dips below its rest height in the stance.
 */
function oneSided(amount: number, phase: number): WalkChannel {
  // 0.5 sin(x) - 0.25 cos(2x), with x = 2π(g + phase).
  return [amount * 0.5, phase, amount * 0.25, 2 * phase - 0.25];
}

function scaled<T extends readonly number[]>(values: T, by: number): T {
  return values.map(v => v * by) as unknown as T;
}

function legMotion(leg: LegFrame, index: number): PieceMotion[] {
  const lift = liftAxes(leg.out);
  // Forward swing is a turn about +Y of minus the side's sign: the tip of a left leg (+X) moves to +Z for a negative turn.
  const forward = -Math.sign(leg.out[0]);
  const front = index === 0;
  // The swing leads the lift by a quarter cycle: the leg rises as it swings forward and comes down at the front.
  const swing = walkOf(0.32 * forward, leg.step + 0.5);
  const raise = 0.45;
  const liftPhase = leg.step + 0.75;
  // Rearing: the front pair rises high and paws; the others brace. Splayed on a hit: every leg flattens outward.
  const rear: AttackChannel = front ? [0.7, 0.85, -0.3, -0.15] : [0.1, 0.12, -0.08, 0];
  const splay: HitChannel = [-0.55, -0.4, -0.12];
  const upper: PieceMotion = {
    name: `${leg.name}Upper`,
    attack: { x: scaled(rear, lift.x), z: scaled(rear, lift.z) },
    hit: { x: scaled(splay, lift.x), y: scaled([0.35, 0.25, 0.08] as const, forward * (index < 2 ? 1 : -1)), z: scaled(splay, lift.z) },
    parent: 'body',
    pivot: leg.hip,
    walk: { x: oneSided(raise * lift.x, liftPhase), y: swing, z: oneSided(raise * lift.z, liftPhase) },
  };
  // The lower segment folds in as the leg lifts, and reaches out as it comes down.
  const fold = 0.4;
  const curl: AttackChannel = front ? [-0.5, -0.6, 0.4, 0.2] : [0, 0, 0, 0];
  const lower: PieceMotion = {
    name: `${leg.name}Lower`,
    attack: { x: scaled(curl, lift.x), z: scaled(curl, lift.z) },
    hit: { x: scaled([0.75, 0.55, 0.15] as const, lift.x), z: scaled([0.75, 0.55, 0.15] as const, lift.z) },
    parent: `${leg.name}Upper`,
    pivot: leg.knee,
    walk: { x: oneSided(-fold * lift.x, liftPhase), z: oneSided(-fold * lift.z, liftPhase) },
  };
  return [upper, lower];
}

export const SPIDER_MOTION: KindMotion = {
  attackTimes: [0.25, 0.42, 0.52, 0.66],
  hitTimes: [0.05, 0.15, 0.27],
  pieces: [
    {
      name: 'body',
      // Rears back on its hind legs, then drives the fangs down.
      attack: { x: [-0.42, -0.5, 0.18, 0.06] },
      hit: { x: [0.12, 0.06, 0], z: [0.15, -0.08, 0.02] },
      parent: null,
      pivot: BODY_PIVOT,
      walk: { x: [0, 0, 0.03, 0.25], z: [0.04, 0, 0, 0] },
    },
    {
      name: 'abdomen',
      attack: { x: [0.3, 0.35, -0.1, -0.05] },
      hit: { x: [-0.2, -0.1, 0] },
      parent: 'body',
      pivot: [0, 0.42, -0.1],
      walk: { x: [0, 0, 0.06, 0], y: [0.08, 0.25, 0, 0] },
    },
    {
      name: 'fangL',
      attack: { x: [-0.2, -0.3, 0.6, 0.3], z: [0.35, 0.4, -0.2, -0.1] },
      hit: { z: [0.3, 0.2, 0.05] },
      parent: 'body',
      pivot: [0.05, 0.33, 0.3],
      walk: { x: [0, 0, 0.12, 0] },
    },
    {
      name: 'fangR',
      attack: { x: [-0.2, -0.3, 0.6, 0.3], z: [-0.35, -0.4, 0.2, 0.1] },
      hit: { z: [-0.3, -0.2, -0.05] },
      parent: 'body',
      pivot: [-0.05, 0.33, 0.3],
      walk: { x: [0, 0, 0.12, 0.5] },
    },
    ...LEGS.flatMap((leg, i) => legMotion(leg, i % 4)),
  ],
};

function lod(count: number, detail: number, min = 3): number {
  return Math.max(min, Math.round(count * DETAIL[detail]!));
}

/** Rings from `from` to `to` through `points` steps, the radius tapering from `r0` to `r1`, bowed by `bow` metres up. */
function segmentRings(from: V3, to: V3, r0: number, r1: number, points: number, bow: number): Ring[] {
  const rings: Ring[] = [];
  for (let i = 0; i < points; i++) {
    const t = i / (points - 1);
    const lift = Math.sin(t * Math.PI) * bow;
    rings.push({ at: [from[0] + (to[0] - from[0]) * t, from[1] + (to[1] - from[1]) * t + lift, from[2] + (to[2] - from[2]) * t], r: r0 + (r1 - r0) * t });
  }
  return rings;
}

function buildSpider(body: BodyBuilder, detail: number): void {
  const fine = lod(16, detail, 6);

  // Cephalothorax: a domed shell, with a cluster of glowing eyes at the front.
  body.add('body', ellipsoid(fine), placed(BODY_CENTRE, [0.19, 0.12, 0.22]), CHITIN);
  for (const [x, y, z, r] of [[0.045, 0.47, 0.29, 0.026], [-0.045, 0.47, 0.29, 0.026], [0.09, 0.45, 0.26, 0.017], [-0.09, 0.45, 0.26, 0.017]] as const)
    body.add('body', ellipsoid(lod(6, detail, 4)), placed([x, y, z], [r, r, r]), EYE);

  // Abdomen: banded, with a red hourglass on top.
  const banded: Paint = {
    ...CHITIN,
    color: '#45304d',
    second: {
      color: '#c8402a',
      mix: (p, n) => {
        const across = Math.abs(p.x) / 0.06;
        const along = Math.abs(p.z - ABDOMEN_CENTRE[2]) / 0.2;
        const hourglass = n.y > 0.3 ? 1.4 - across - Math.max(0, 0.9 - along) * 0.9 : 0;
        const band = Math.sin((p.z - ABDOMEN_CENTRE[2]) * 30) > 0.75 && n.y > 0 ? 0.55 : 0;
        return Math.max(hourglass, band);
      },
    },
  };
  body.add('abdomen', ellipsoid(lod(18, detail, 6)), placed(ABDOMEN_CENTRE, [0.26, 0.21, 0.33], [-0.2, 0, 0]), banded);

  for (const side of [1, -1]) {
    const s = side === 1 ? 'L' : 'R';
    const fang: Ring[] = [
      { at: [0.05 * side, 0.34, 0.29], r: 0.035 },
      { at: [0.055 * side, 0.27, 0.36], r: 0.028 },
      { at: [0.04 * side, 0.18, 0.38], r: 0.016 },
      { at: [0.02 * side, 0.12, 0.34], r: 0 },
    ];
    body.add(`fang${s}`, tube(fang, lod(7, detail, 4)), IDENTITY, FANG);
  }

  const sides = lod(6, detail);
  const points = lod(5, detail, 3);
  for (const leg of LEGS) {
    body.add(`${leg.name}Upper`, tube(segmentRings(leg.hip, leg.knee, 0.04, 0.028, points, 0.04), sides), IDENTITY, LEG);
    body.add(`${leg.name}Upper`, ellipsoid(lod(6, detail, 4)), placed(leg.knee, [0.033, 0.033, 0.033]), CHITIN);
    body.add(`${leg.name}Lower`, tube(segmentRings(leg.knee, leg.tip, 0.027, 0, points + 1, 0.05), sides), IDENTITY, LEG);
  }
}

export const SPIDER: CrowdKind = {
  name: 'Cave spider',
  build: buildSpider,
  detailLevels: DETAIL.length,
  glow: '#ff3a2a',
  merges: [
    LEGS.map(leg => [`${leg.name}Lower`, `${leg.name}Upper`] as const),
    [['fangL', 'body'], ['fangR', 'body']],
    [['legL2Upper', 'legL1Upper'], ['legR2Upper', 'legR1Upper']],
    [['legL4Upper', 'legL3Upper'], ['legR4Upper', 'legR3Upper']],
  ],
  metalness: 0.15,
  motion: SPIDER_MOTION,
  roughness: 0.42,
  seed: 23,
};
