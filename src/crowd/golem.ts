import type { CrowdKind } from './kind';
import type { KindMotion } from './motion';
import type { BodyBuilder, Paint, V3 } from './shapes';

import { placed, rock } from './shapes';

// Stone golem, 2.6 m tall: rough rock lumps, a little moss on what faces up, glowing eyes, core and back rune. Short thick legs, a
// massive hunched chest and long arms ending in fists. Model space: metres, feet on y = 0, front +Z.

/** Icosahedron subdivisions per detail level for the chest, the mid-sized rocks, the limbs and the smallest bits. */
const DETAIL = [
  { big: 3, mid: 2, small: 2, tiny: 1 },
  { big: 2, mid: 2, small: 1, tiny: 1 },
  { big: 2, mid: 1, small: 0, tiny: 0 },
] as const;

function moss(amount: number): Paint['second'] {
  return {
    color: '#4d6436',
    mix: (_p, n) => (n.y - 0.72) * 4 * amount,
  };
}

const STONE: Paint = { color: '#958571', joint: 0.45, jointReach: 0.22, noise: 0.2, noiseScale: 5, second: moss(0.55) };
const DARK_STONE: Paint = { ...STONE, color: '#73675a', second: moss(0.35) };
const GLOW: Paint = { color: '#ffb347', glow: 1 };

const HIP_Y = 1.12;
const SHOULDER: V3 = [0.72, 2.12, 0];

export const GOLEM_MOTION: KindMotion = {
  attackTimes: [0.28, 0.42, 0.52, 0.66],
  hitTimes: [0.07, 0.17, 0.29],
  pieces: [
    {
      name: 'hips',
      attack: { x: [-0.05, -0.08, 0.12, 0.1] },
      hit: { y: [0.15, 0.1, 0.03] },
      parent: null,
      pivot: [0, 1.15, 0],
      // The heavy stomp: the hips roll onto the planted leg.
      walk: { y: [0.1, 0, 0, 0], z: [0.08, 0.25, 0, 0] },
    },
    {
      name: 'torso',
      // The two-fist slam: lean back as the fists rise, then crash forward.
      attack: { x: [-0.3, -0.35, 0.5, 0.42] },
      // The torso twist: wrenched round by the blow, then back.
      hit: { x: [-0.12, -0.08, 0], y: [0.55, 0.35, 0.1] },
      parent: 'hips',
      pivot: [0, 1.35, 0],
      walk: { x: [0, 0, 0.05, 0.25], y: [-0.08, 0, 0, 0], z: [0.12, 0.75, 0, 0] },
    },
    {
      name: 'head',
      attack: { x: [-0.2, -0.25, 0.25, 0.15] },
      hit: { x: [-0.35, -0.2, -0.05], y: [0.2, 0.15, 0.05] },
      parent: 'torso',
      pivot: [0, 2.28, 0.18],
      walk: { z: [0.05, 0.25, 0, 0] },
    },
    {
      name: 'upperArmL',
      attack: { x: [-2.5, -2.65, -0.7, -0.6], z: [0.2, 0.25, 0.05, 0] },
      hit: { z: [0.35, 0.25, 0.08] },
      parent: 'torso',
      pivot: SHOULDER,
      walk: { x: [0.25, 0.5, 0, 0] },
    },
    {
      name: 'forearmL',
      attack: { x: [-0.6, -0.7, -0.1, -0.15] },
      hit: { x: [-0.3, -0.2, -0.05] },
      parent: 'upperArmL',
      pivot: [0.82, 1.5, 0.05],
      walk: { x: [0.12, 0.55, 0, 0] },
    },
    {
      name: 'upperArmR',
      attack: { x: [-2.5, -2.65, -0.7, -0.6], z: [-0.2, -0.25, -0.05, 0] },
      hit: { z: [-0.35, -0.25, -0.08] },
      parent: 'torso',
      pivot: [-SHOULDER[0], SHOULDER[1], SHOULDER[2]],
      walk: { x: [0.25, 0, 0, 0] },
    },
    {
      name: 'forearmR',
      attack: { x: [-0.6, -0.7, -0.1, -0.15] },
      hit: { x: [-0.3, -0.2, -0.05] },
      parent: 'upperArmR',
      pivot: [-0.82, 1.5, 0.05],
      walk: { x: [0.12, 0.05, 0, 0] },
    },
    {
      name: 'thighL',
      attack: { x: [0.05, 0.08, -0.2, -0.18] },
      hit: { x: [0.1, 0.06, 0.02] },
      parent: 'hips',
      pivot: [0.3, HIP_Y, 0],
      walk: { x: [0.36, 0, 0, 0], z: [0.06, 0.25, 0, 0] },
    },
    {
      name: 'shinL',
      attack: { x: [0.05, 0.08, 0.2, 0.18] },
      hit: { x: [0.1, 0.06, 0.02] },
      parent: 'thighL',
      pivot: [0.32, 0.62, 0.05],
      walk: { x: [0.32, 0.75, 0.12, 0.25] },
    },
    {
      name: 'thighR',
      attack: { x: [-0.05, -0.08, 0.15, 0.12] },
      hit: { x: [0.1, 0.06, 0.02] },
      parent: 'hips',
      pivot: [-0.3, HIP_Y, 0],
      walk: { x: [0.36, 0.5, 0, 0], z: [0.06, 0.25, 0, 0] },
    },
    {
      name: 'shinR',
      attack: { x: [0.08, 0.1, 0.1, 0.08] },
      hit: { x: [0.1, 0.06, 0.02] },
      parent: 'thighR',
      pivot: [-0.32, 0.62, 0.05],
      walk: { x: [0.32, 0.25, 0.12, 0.25] },
    },
  ],
};

function buildGolem(body: BodyBuilder, detail: number): void {
  const { big, mid, small, tiny } = DETAIL[detail]!;
  let seed = 0;
  // Each rock gets its own noise, so no two lumps look alike.
  const lump = (d: number, roughness = 0.22) => rock(d, roughness, (seed += 7));

  body.add('hips', lump(mid), placed([0, 1.18, -0.02], [0.44, 0.26, 0.3]), DARK_STONE);

  // Torso: a massive hunched chest, shoulder boulders, and a glowing core in the chest's front.
  body.add('torso', lump(big, 0.18), placed([0, 1.82, 0.02], [0.62, 0.52, 0.44], [0.25, 0, 0]), STONE);
  body.add('torso', lump(small), placed([0, 1.45, -0.02], [0.36, 0.2, 0.28]), DARK_STONE);
  for (const side of [1, -1])
    body.add('torso', lump(mid), placed([0.6 * side, 2.18, -0.02], [0.3, 0.24, 0.28], [0, 0, 0.3 * side]), STONE);
  body.add('torso', lump(tiny, 0.1), placed([0, 1.9, 0.43], [0.13, 0.15, 0.06]), GLOW);
  // A rune on the back, so a golem walking away still shows its glow.
  body.add('torso', lump(tiny, 0.1), placed([0, 2, -0.4], [0.12, 0.15, 0.06], [-0.3, 0, 0]), GLOW);

  // Head: a small rock sunk between the shoulders, eyes burning in a dark brow.
  body.add('head', lump(mid), placed([0, 2.42, 0.28], [0.22, 0.19, 0.21]), STONE);
  for (const side of [1, -1])
    body.add('head', lump(0, 0.05), placed([0.08 * side, 2.43, 0.47], [0.04, 0.025, 0.03]), GLOW);

  for (const side of [1, -1]) {
    const s = side === 1 ? 'L' : 'R';
    // Arms: long enough that the fists hang near the knees.
    body.add(`upperArm${s}`, lump(small), placed([0.8 * side, 1.8, 0.02], [0.22, 0.44, 0.22], [0, 0, 0.12 * side]), STONE);
    body.add(`forearm${s}`, lump(small), placed([0.86 * side, 1.18, 0.1], [0.2, 0.4, 0.2], [-0.2, 0, -0.05 * side]), STONE);
    body.add(`forearm${s}`, lump(mid, 0.15), placed([0.88 * side, 0.78, 0.18], [0.26, 0.24, 0.26]), DARK_STONE);
    // Legs: short and thick, a flat foot under each.
    body.add(`thigh${s}`, lump(small), placed([0.32 * side, 0.9, 0.02], [0.24, 0.3, 0.25]), STONE);
    body.add(`shin${s}`, lump(small), placed([0.33 * side, 0.42, 0.05], [0.21, 0.27, 0.22]), STONE);
    body.add(`shin${s}`, lump(tiny, 0.12), placed([0.34 * side, 0.1, 0.12], [0.23, 0.11, 0.3]), DARK_STONE);
  }
}

export const GOLEM: CrowdKind = {
  name: 'Stone golem',
  build: buildGolem,
  detailLevels: DETAIL.length,
  glow: '#ffa236',
  merges: [
    [['head', 'torso']],
    [['forearmL', 'upperArmL'], ['forearmR', 'upperArmR']],
    [['shinL', 'thighL'], ['shinR', 'thighR']],
  ],
  metalness: 0,
  motion: GOLEM_MOTION,
  roughness: 0.92,
  seed: 37,
};
