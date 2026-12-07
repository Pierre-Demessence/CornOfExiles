import { LatheGeometry, Vector2 } from 'three/webgpu';

import type { CrowdKind } from './kind';
import type { KindMotion } from './motion';
import type { BodyBuilder, Paint, Ring, V3 } from './shapes';

import { blade, ellipsoid, IDENTITY, laid, placed, tube } from './shapes';

// Skeleton warrior, 1.8 m tall: yellowed bone, a rusted horned helm, a sword in the right hand (-X), eyes that glow.
// Model space: metres, feet on y = 0, front +Z.

/** Segment counts are scaled by this per detail level. */
const DETAIL = [1, 0.75, 0.56] as const;

const BONE: Paint = { color: '#ddd0aa', joint: 0.45, jointReach: 0.09, noise: 0.14, noiseScale: 14 };
const DARK_BONE: Paint = { ...BONE, color: '#b9aa86' };
const RUST: Paint = { color: '#6e4b31', noise: 0.3, noiseScale: 18 };
const HORN: Paint = { color: '#e6dcc0', noise: 0.1, noiseScale: 10 };
const STEEL: Paint = { color: '#c4cdd4', noise: 0.06, noiseScale: 6 };
const BRONZE: Paint = { color: '#94713a', noise: 0.12 };
const GRIP: Paint = { color: '#3a2a1e', noise: 0.1 };
const EYE: Paint = { color: '#9ff9ff', glow: 1 };

const SHOULDER_Y = 1.47;
const HIP_Y = 0.92;

/** Eye sockets on the face, for the dark paint and the glowing eyes. */
const EYES: readonly V3[] = [[0.042, 1.665, 0.1], [-0.042, 1.665, 0.1]];

export const SKELETON_MOTION: KindMotion = {
  attackTimes: [0.22, 0.38, 0.5, 0.62],
  hitTimes: [0.06, 0.16, 0.28],
  pieces: [
    {
      name: 'pelvis',
      attack: { y: [0.12, 0.15, -0.2, -0.12] },
      hit: { x: [-0.12, -0.06, 0] },
      parent: null,
      pivot: [0, 0.95, 0],
      walk: { y: [0.12, 0, 0, 0], z: [0, 0, 0.05, 0] },
    },
    {
      name: 'ribcage',
      attack: { x: [-0.25, -0.3, 0.4, 0.3], y: [0.3, 0.35, -0.3, -0.18] },
      hit: { x: [-0.35, -0.22, -0.06], z: [0.12, 0.06, 0] },
      parent: 'pelvis',
      pivot: [0, 1, 0],
      walk: { x: [0, 0, 0.05, 0.25], y: [-0.16, 0, 0, 0] },
    },
    {
      name: 'skull',
      attack: { x: [-0.15, -0.2, 0.25, 0.12] },
      hit: { x: [-0.75, -0.5, -0.15], z: [0.25, 0.12, 0] },
      parent: 'ribcage',
      pivot: [0, 1.56, 0],
      walk: { y: [0.08, 0.1, 0, 0] },
    },
    {
      name: 'jaw',
      attack: { x: [0.35, 0.45, 0.55, 0.25] },
      hit: { x: [0.55, 0.35, 0.1] },
      parent: 'skull',
      pivot: [0, 1.605, 0.03],
      // Chatter: twice a step.
      walk: { x: [0.06, 0, 0.16, 0] },
    },
    {
      name: 'upperArmL',
      attack: { x: [-0.35, -0.45, 0.25, 0.15], z: [0.2, 0.25, 0.1, 0.05] },
      hit: { z: [0.6, 0.4, 0.12] },
      parent: 'ribcage',
      pivot: [0.2, SHOULDER_Y, 0],
      walk: { x: [0.42, 0.5, 0, 0] },
    },
    {
      name: 'forearmL',
      attack: { x: [-0.3, -0.35, -0.2, -0.1] },
      hit: { x: [-0.5, -0.3, -0.1] },
      parent: 'upperArmL',
      pivot: [0.23, 1.18, -0.02],
      walk: { x: [0.18, 0.55, 0, 0] },
    },
    {
      name: 'upperArmR',
      // The overhead chop: raised behind the head, held, brought down hard, followed through.
      attack: { x: [-2.6, -2.8, -0.45, -0.35], z: [-0.25, -0.3, 0, 0] },
      hit: { z: [-0.6, -0.4, -0.12] },
      parent: 'ribcage',
      pivot: [-0.2, SHOULDER_Y, 0],
      walk: { x: [0.3, 0, 0, 0] },
    },
    {
      name: 'forearmR',
      attack: { x: [-1, -1.1, 0.15, 0.05] },
      hit: { x: [-0.4, -0.25, -0.08] },
      parent: 'upperArmR',
      pivot: [-0.23, 1.18, -0.02],
      walk: { x: [0.1, 0.05, 0, 0] },
    },
    {
      name: 'thighL',
      attack: { x: [0.1, 0.12, -0.3, -0.25] },
      hit: { x: [0.25, 0.15, 0.05] },
      parent: 'pelvis',
      pivot: [0.1, HIP_Y, 0],
      walk: { x: [0.48, 0, 0, 0] },
    },
    {
      name: 'shinL',
      attack: { x: [0.1, 0.12, 0.25, 0.2] },
      hit: { x: [0.2, 0.15, 0.05] },
      parent: 'thighL',
      pivot: [0.11, 0.5, 0.06],
      // The knee bends most in mid-swing; the second harmonic keeps it from locking straight in the stance.
      walk: { x: [0.38, 0.75, 0.16, 0.25] },
    },
    {
      name: 'thighR',
      attack: { x: [-0.1, -0.12, 0.2, 0.15] },
      hit: { x: [0.25, 0.15, 0.05] },
      parent: 'pelvis',
      pivot: [-0.1, HIP_Y, 0],
      walk: { x: [0.48, 0.5, 0, 0] },
    },
    {
      name: 'shinR',
      attack: { x: [0.15, 0.18, 0.1, 0.08] },
      hit: { x: [0.2, 0.15, 0.05] },
      parent: 'thighR',
      pivot: [-0.11, 0.5, 0.06],
      walk: { x: [0.38, 0.25, 0.16, 0.25] },
    },
  ],
};

/** A count of segments at a detail level, never under `min`. */
function lod(count: number, detail: number, min = 3): number {
  return Math.max(min, Math.round(count * DETAIL[detail]!));
}

/** Rings along a straight bone with knobbly ends. */
function boneRings(from: V3, to: V3, end: number, middle: number): Ring[] {
  const at = (t: number): V3 => [from[0] + (to[0] - from[0]) * t, from[1] + (to[1] - from[1]) * t, from[2] + (to[2] - from[2]) * t];
  return [
    { at: at(0), r: end },
    { at: at(0.2), r: middle },
    { at: at(0.8), r: middle },
    { at: at(1), r: end },
  ];
}

/** A rib: an arc around the chest at height `y`, open at the front, dipping toward the sternum. */
function ribRings(y: number, rx: number, rz: number, points: number): Ring[] {
  const rings: Ring[] = [];
  for (let i = 0; i < points; i++) {
    // From the front left, round the back, to the front right; 0 is the spine.
    const angle = -2.5 + (5 * i) / (points - 1);
    const front = Math.abs(angle) / 2.5;
    rings.push({ at: [Math.sin(angle) * rx, y - front * front * 0.06, -Math.cos(angle) * rz + 0.02], r: 0.02 });
  }
  return rings;
}

function buildSkeleton(body: BodyBuilder, detail: number): void {
  const sides = lod(7, detail);
  const fine = lod(14, detail, 6);

  // Pelvis: a wide flat bowl, with the hip sockets.
  body.add('pelvis', ellipsoid(lod(12, detail, 5)), placed([0, 0.96, -0.01], [0.15, 0.075, 0.09]), BONE);
  for (const side of [1, -1])
    body.add('pelvis', ellipsoid(lod(8, detail, 4)), placed([0.1 * side, 0.93, 0], [0.045, 0.045, 0.045]), DARK_BONE);

  // Ribcage: spine, ribs, sternum and collarbones.
  body.add('ribcage', tube([{ at: [0, 0.98, -0.05], r: 0.04 }, { at: [0, 1.25, -0.08], r: 0.035 }, { at: [0, 1.55, -0.03], r: 0.032 }], sides), IDENTITY, BONE);
  const ribPoints = lod(11, detail, 5);
  for (const [i, y] of [1.2, 1.28, 1.36, 1.43].entries())
    body.add('ribcage', tube(ribRings(y, 0.13 + i * 0.012, 0.1 + i * 0.006, ribPoints), lod(5, detail)), IDENTITY, BONE);
  body.add('ribcage', tube([{ at: [0, 1.24, 0.1], r: 0.02 }, { at: [0, 1.45, 0.11], r: 0.024 }], lod(5, detail)), IDENTITY, BONE);
  body.add('ribcage', tube([{ at: [-0.21, SHOULDER_Y + 0.01, -0.01], r: 0.022 }, { at: [0, 1.5, 0.08], r: 0.02 }, { at: [0.21, SHOULDER_Y + 0.01, -0.01], r: 0.022 }], lod(5, detail)), IDENTITY, BONE);

  // Skull: cranium, face with dark sockets, glowing eyes, a rusted helm with two horns.
  const sockets: Paint = {
    ...BONE,
    second: {
      color: '#2a2219',
      mix: p => Math.max(...EYES.map(eye => 1.6 - Math.hypot(p.x - eye[0], p.y - eye[1], p.z - eye[2]) / 0.025)),
    },
  };
  body.add('skull', ellipsoid(fine), placed([0, 1.69, 0.01], [0.1, 0.105, 0.115]), BONE);
  body.add('skull', ellipsoid(lod(10, detail, 5)), placed([0, 1.635, 0.055], [0.078, 0.06, 0.065]), sockets);
  for (const eye of EYES)
    body.add('skull', ellipsoid(lod(6, detail, 4)), placed(eye, [0.02, 0.018, 0.012]), EYE);
  const helm = [new Vector2(0.125, -0.02), new Vector2(0.122, 0.04), new Vector2(0.095, 0.1), new Vector2(0.001, 0.135)];
  body.add('skull', new LatheGeometry(helm, lod(12, detail, 5)), placed([0, 1.7, 0], [1, 1, 1.08]), RUST);
  for (const side of [1, -1]) {
    const horn: Ring[] = [
      { at: [0.1 * side, 1.76, 0], r: 0.03 },
      { at: [0.17 * side, 1.8, 0.02], r: 0.022 },
      { at: [0.21 * side, 1.88, 0.05], r: 0.013 },
      { at: [0.2 * side, 1.95, 0.08], r: 0 },
    ];
    body.add('skull', tube(horn, lod(6, detail)), IDENTITY, HORN);
  }

  // Jaw: a U of bone under the face.
  const jaw: Ring[] = [
    { at: [-0.062, 1.605, 0.02], r: 0.02 },
    { at: [-0.055, 1.57, 0.075], r: 0.022 },
    { at: [0, 1.56, 0.112], r: 0.024 },
    { at: [0.055, 1.57, 0.075], r: 0.022 },
    { at: [0.062, 1.605, 0.02], r: 0.02 },
  ];
  body.add('jaw', tube(jaw, lod(5, detail)), IDENTITY, BONE);

  for (const side of [1, -1]) {
    const s = side === 1 ? 'L' : 'R';
    const shoulder: V3 = [0.2 * side, SHOULDER_Y, 0];
    const elbow: V3 = [0.23 * side, 1.18, -0.02];
    const wrist: V3 = [0.25 * side, 0.95, 0.12];
    const hip: V3 = [0.1 * side, HIP_Y, 0];
    const knee: V3 = [0.11 * side, 0.5, 0.06];
    const ankle: V3 = [0.11 * side, 0.08, -0.02];

    body.add(`upperArm${s}`, ellipsoid(lod(8, detail, 4)), placed(shoulder, [0.048, 0.048, 0.048]), BONE);
    body.add(`upperArm${s}`, tube(boneRings(shoulder, elbow, 0.046, 0.031), sides), IDENTITY, BONE);
    // Forearm: two thin bones side by side, and a bony hand.
    body.add(`forearm${s}`, tube(boneRings(elbow, wrist, 0.036, 0.022), lod(5, detail)), IDENTITY, BONE);
    body.add(`forearm${s}`, tube(boneRings([elbow[0] - 0.02 * side, elbow[1], elbow[2]], [wrist[0] - 0.02 * side, wrist[1], wrist[2]], 0.027, 0.018), lod(5, detail)), IDENTITY, DARK_BONE);
    body.add(`forearm${s}`, ellipsoid(lod(8, detail, 4)), placed([wrist[0], wrist[1] - 0.04, wrist[2] + 0.02], [0.038, 0.055, 0.035]), BONE);

    body.add(`thigh${s}`, tube(boneRings(hip, knee, 0.05, 0.036), sides), IDENTITY, BONE);
    body.add(`thigh${s}`, ellipsoid(lod(8, detail, 4)), placed(knee, [0.045, 0.045, 0.045]), DARK_BONE);
    body.add(`shin${s}`, tube(boneRings(knee, ankle, 0.044, 0.03), sides), IDENTITY, BONE);
    body.add(`shin${s}`, ellipsoid(lod(10, detail, 4)), placed([ankle[0], 0.04, 0.03], [0.05, 0.035, 0.11]), BONE);
  }

  // Rusted pauldron on the left shoulder, the side without the sword.
  body.add('upperArmL', ellipsoid(lod(10, detail, 5)), placed([0.22, SHOULDER_Y + 0.03, 0], [0.085, 0.05, 0.09], [0, 0, -0.35]), RUST);

  // The sword, held in the right hand: pointing forward and up at rest.
  const hand: V3 = [-0.25, 0.91, 0.14];
  const dir: V3 = [0, 0.52, 0.85];
  const at = (t: number): V3 => [hand[0] + dir[0] * t, hand[1] + dir[1] * t, hand[2] + dir[2] * t];
  body.add('forearmR', tube([{ at: at(-0.1), r: 0.026 }, { at: at(-0.08), r: 0.018 }, { at: at(0.08), r: 0.018 }], lod(5, detail)), IDENTITY, GRIP);
  body.add('forearmR', tube([{ at: [hand[0] - 0.11, at(0.09)[1], at(0.09)[2]], r: 0.018 }, { at: [hand[0] + 0.11, at(0.09)[1], at(0.09)[2]], r: 0.018 }], lod(5, detail)), IDENTITY, BRONZE);
  body.add('forearmR', blade(0.86, 0.11), laid(at(0.09), at(1), [1, 0.18]), STEEL);
}

export const SKELETON: CrowdKind = {
  name: 'Skeleton warrior',
  build: buildSkeleton,
  detailLevels: DETAIL.length,
  glow: '#7ff6ff',
  merges: [
    [['jaw', 'skull']],
    [['skull', 'ribcage']],
    [['forearmL', 'upperArmL'], ['forearmR', 'upperArmR']],
    [['shinL', 'thighL'], ['shinR', 'thighR']],
  ],
  metalness: 0.05,
  motion: SKELETON_MOTION,
  roughness: 0.62,
  seed: 11,
};
