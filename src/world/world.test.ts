import { worldToScreen } from '@pierre/ecs/modules/camera-3d';
import { Position3DDef, Velocity3DDef } from '@pierre/ecs/modules/transform-3d';
import { describe, expect, it } from 'vitest';

import { polygonArea } from '@/effects/share';

import type { SpikeWorld, SpikeWorldOptions } from './world';

import { readCamera, restView, ScreenProjector } from './camera-rig';
import { EnemyDef, ItemDef, PoseDef } from './components';
import { ENEMY_KINDS } from './kinds';
import { PATH_LENGTH, pathAt, TARGET_SPEED } from './path';
import { areaHalfWidth, stableArea } from './spawn';
import { createSpikeWorld } from './world';

/** The items' side margin the world uses, as a share of the screen's height. */
const SIDE_SHARE = 240 / 2160;
/** An enemy walks when its gait weight reaches this share of full: a crowd pressed together creeps, but it creeps. */
const WALKING = 0.15;
/** A stride at least half of full speed: what a free enemy shows, and a pressed one rarely does. */
const STRIDING = 0.5;
/** Two enemies may overlap by this share of the smaller radius, from `SETTLED_S` on. */
const MAX_OVERLAP = 0.1;
const SETTLED_S = 10;
/** Every enemy walks, attacks and plays a hit within this many seconds. */
const SCRIPT_S = 15;

function makeWorld(options: Partial<SpikeWorldOptions> = {}): SpikeWorld {
  return createSpikeWorld(1920, 1080, { crowd: 300, effects: true, items: true, seed: 1, ...options });
}

function step(spike: SpikeWorld, dtMs: number): void {
  spike.scheduler.run({ dtMs, world: spike.world });
}

/** The worst overlap between two enemies, as a share of the smaller radius (-Infinity when none touch). */
function worstOverlap(xs: Float64Array, zs: Float64Array, radii: Float64Array): number {
  let worst = -Infinity;
  for (let i = 0; i < xs.length; i++) {
    for (let j = i + 1; j < xs.length; j++) {
      const dx = xs[i]! - xs[j]!;
      const dz = zs[i]! - zs[j]!;
      const reach = radii[i]! + radii[j]!;
      // Cheap reject: only pairs closer than their radii can overlap.
      if (dx * dx + dz * dz >= reach * reach)
        continue;
      worst = Math.max(worst, (reach - Math.hypot(dx, dz)) / Math.min(radii[i]!, radii[j]!));
    }
  }
  return worst;
}

interface Watch {
  attacked: Set<number>;
  /** Share of the crowd with a gait weight of `WALKING` or more, averaged over the frames of 10 to 15 s. */
  creepingShare: number;
  hit: Set<number>;
  /** Frames in which an enemy's centre (at half its height) lay off the screen. */
  outOfViewFrames: number;
  /** Enemies that reached a gait weight of `STRIDING` at some point from 10 to 15 s. */
  striders: Set<number>;
  walked: Set<number>;
  worstOverlapAfterSettled: number;
}

/** Runs `seconds` of frames, watching what AC7 and the camera ask about. `frameMs(n)` is the n-th frame's step. */
function watch(spike: SpikeWorld, seconds: number, frameMs: (frame: number) => number): Watch {
  const positions = spike.world.getStore(Position3DDef);
  const enemies = spike.world.getStore(EnemyDef);
  const poses = spike.world.getStore(PoseDef);
  const projector = new ScreenProjector();
  const radii = Float64Array.from(spike.enemies, id => enemies.get(id)!.radius);
  const xs = new Float64Array(spike.enemies.length);
  const zs = new Float64Array(spike.enemies.length);
  const seen: Watch = {
    attacked: new Set(),
    creepingShare: 0,
    hit: new Set(),
    outOfViewFrames: 0,
    striders: new Set(),
    walked: new Set(),
    worstOverlapAfterSettled: -Infinity,
  };
  let elapsedMs = 0;
  let creepingSum = 0;
  let creepingFrames = 0;
  for (let frame = 0; elapsedMs < seconds * 1000; frame++) {
    const dtMs = frameMs(frame);
    elapsedMs += dtMs;
    step(spike, dtMs);
    const settled = elapsedMs >= SETTLED_S * 1000;
    const scripted = elapsedMs <= SCRIPT_S * 1000;
    const window = settled && scripted;
    const view = readCamera(spike.world, spike.camera);
    projector.set(view);
    let creeping = 0;
    let outOfView = false;
    spike.enemies.forEach((id, i) => {
      const pose = poses.get(id)!;
      const p = positions.get(id)!;
      xs[i] = p.x;
      zs[i] = p.z;
      // The enemy's centre: half its kind's height, times its scale, above its spot.
      const centreY = ENEMY_KINDS[enemies.get(id)!.kind]!.height / 2 * pose.scale;
      if (!projector.project(p.x, centreY, p.z) || projector.x < 0 || projector.x > view.lens.viewportW || projector.y < 0 || projector.y > view.lens.viewportH)
        outOfView = true;
      if (pose.gaitWeight >= WALKING) {
        creeping++;
        if (scripted)
          seen.walked.add(id);
      }
      if (window && pose.gaitWeight >= STRIDING)
        seen.striders.add(id);
      if (scripted && pose.attackTime >= 0)
        seen.attacked.add(id);
      if (scripted && pose.hitTime >= 0)
        seen.hit.add(id);
    });
    if (outOfView)
      seen.outOfViewFrames++;
    if (window) {
      creepingSum += creeping / spike.enemies.length;
      creepingFrames++;
    }
    if (settled)
      seen.worstOverlapAfterSettled = Math.max(seen.worstOverlapAfterSettled, worstOverlap(xs, zs, radii));
  }
  seen.creepingShare = creepingFrames > 0 ? creepingSum / creepingFrames : 0;
  return seen;
}

interface FramePattern {
  name: string;
  seconds: number;
  frameMs: (frame: number) => number;
}

// The page caps a step at 50 ms; 4 ms is a fast screen, 33 ms a slow one, and the uneven pattern cycles 6 to 50 ms.
const PATTERNS: FramePattern[] = [
  { frameMs: () => 1000 / 60, name: '60 fps', seconds: 30 },
  { frameMs: () => 4, name: '4 ms frames', seconds: 15 },
  { frameMs: () => 33, name: '33 ms frames', seconds: 20 },
  { frameMs: () => 50, name: '50 ms frames', seconds: 20 },
  { frameMs: frame => 6 + ((frame * 37) % 45), name: 'uneven 6 to 50 ms frames', seconds: 20 },
];
const SEEDS = [1, 5];

describe('aC7: the script of a seeded world', () => {
  describe.each(PATTERNS.flatMap(pattern => SEEDS.map(seed => ({ pattern, seed }))))('seed $seed at $pattern.name', ({ pattern, seed }) => {
    it('keeps enemies apart from 10 s on and every enemy centre in the camera\'s view', () => {
      const seen = watch(makeWorld({ seed }), pattern.seconds, pattern.frameMs);
      expect(seen.worstOverlapAfterSettled).toBeLessThanOrEqual(MAX_OVERLAP);
      expect(seen.outOfViewFrames).toBe(0);
    }, 120_000);
  });

  it.each(SEEDS)('has every enemy walk, attack and play a hit within 15 s (seed %i, 60 fps)', (seed) => {
    const spike = makeWorld({ seed });
    const seen = watch(spike, SCRIPT_S, () => 1000 / 60);
    expect(spike.enemies).toHaveLength(300);
    expect(seen.walked.size).toBe(300);
    expect(seen.attacked.size).toBe(300);
    expect(seen.hit.size).toBe(300);
  }, 60_000);

  // Measured from 10 to 15 s: 2% of the crowd ever strides (seeds 1 to 3), and 46% to 57% creep at any moment. The
  // pressed crowd does not stride: most of it stands in the pile, which is what the look check of M1.7 will show.
  it.each(SEEDS)('has part of the pressed crowd creeping at any moment, and a few striding (seed %i)', (seed) => {
    const seen = watch(makeWorld({ seed }), 15, () => 1000 / 60);
    expect(seen.creepingShare).toBeGreaterThan(0.3);
    expect(seen.striders.size).toBeGreaterThanOrEqual(3);
  }, 60_000);

  it('gives the same world from the same seed and frame times, and another from another seed', () => {
    const frames = (frame: number): number => 10 + ((frame * 13) % 30);
    const snapshot = (spike: SpikeWorld): number[] => {
      const positions = spike.world.getStore(Position3DDef);
      const poses = spike.world.getStore(PoseDef);
      return [...spike.enemies, spike.target].flatMap((id) => {
        const p = positions.get(id)!;
        const pose = poses.get(id);
        return [p.x, p.z, ...(pose ? [pose.facing, pose.gaitPhase, pose.gaitWeight, pose.attackTime, pose.hitTime, pose.scale] : [])];
      });
    };
    const run = (seed: number): number[] => {
      const spike = makeWorld({ seed });
      for (let frame = 0; frame < 400; frame++)
        step(spike, frames(frame));
      return snapshot(spike);
    };
    expect(run(7)).toEqual(run(7));
    expect(run(7)).not.toEqual(run(8));
  }, 60_000);
});

describe('the spawn', () => {
  it('scatters enemies within 12 m of the path\'s centre, in even kinds, scaled within 8% of 1', () => {
    const spike = makeWorld();
    const positions = spike.world.getStore(Position3DDef);
    const enemies = spike.world.getStore(EnemyDef);
    const poses = spike.world.getStore(PoseDef);
    const perKind = [0, 0, 0];
    for (const id of spike.enemies) {
      const p = positions.get(id)!;
      expect(Math.hypot(p.x, p.z)).toBeLessThanOrEqual(12);
      const enemy = enemies.get(id)!;
      perKind[enemy.kind]!++;
      const scale = poses.get(id)!.scale;
      expect(Math.abs(scale - 1)).toBeLessThanOrEqual(0.08);
      expect(enemy.radius).toBeCloseTo(ENEMY_KINDS[enemy.kind]!.radius * scale, 9);
    }
    expect(perKind).toEqual([100, 100, 100]);
  });

  it('gives enemy i the same spawn and script whatever the crowd count, and the same items with or without a crowd', () => {
    const small = makeWorld({ crowd: 30 });
    const full = makeWorld({ crowd: 300 });
    const read = (spike: SpikeWorld, i: number): unknown[] => {
      const id = spike.enemies[i]!;
      return [spike.world.getStore(Position3DDef).get(id), spike.world.getStore(EnemyDef).get(id), spike.world.getStore(PoseDef).get(id)].map(v => ({ ...v }));
    };
    for (let i = 0; i < 30; i++)
      expect(read(small, i)).toEqual(read(full, i));
    const names = (spike: SpikeWorld): string[] => spike.items.map(id => spike.world.getStore(ItemDef).get(id)!.name);
    expect(names(makeWorld({ crowd: 0 }))).toEqual(names(full));
  });

  it('has no enemies at crowd 0 and no items with the labels off, and still steps', () => {
    const none = makeWorld({ crowd: 0, items: false });
    expect(none.enemies).toHaveLength(0);
    expect(none.items).toHaveLength(0);
    step(none, 16);
  });

  it('puts 500 items with names of one to four words inside the area that stays in view', () => {
    const spike = makeWorld();
    const positions = spike.world.getStore(Position3DDef);
    const area = stableArea(1920, 1080, 1, SIDE_SHARE);
    expect(spike.items).toHaveLength(500);
    for (const id of spike.items) {
      const spot = positions.get(id)!;
      expect(spot.z).toBeGreaterThanOrEqual(area.z0);
      expect(spot.z).toBeLessThanOrEqual(area.z1);
      expect(Math.abs(spot.x)).toBeLessThanOrEqual(areaHalfWidth(area, spot.z) + 1e-9);
      expect(spot.y).toBe(0);
      const words = spike.world.getStore(ItemDef).get(id)!.name.split(' ');
      expect(words.length).toBeGreaterThanOrEqual(1);
      expect(words.length).toBeLessThanOrEqual(4);
    }
  });

  it('spreads the items on a jittered grid that is even on screen, not on the ground', () => {
    const spike = makeWorld();
    const positions = spike.world.getStore(Position3DDef);
    const area = stableArea(1920, 1080, 1, SIDE_SHARE);
    const view = restView(1920, 1080);
    const onScreen = (x: number, z: number): { x: number; y: number } => worldToScreen({ x, y: 0, z }, view.lens, view.pose)!;
    const spots = spike.items.map((id) => {
      const { x, z } = positions.get(id)!;
      return onScreen(x, z);
    });
    // The area's outline on screen, and its share of the screen's height in thirds.
    const corners = [onScreen(-area.half0, area.z0), onScreen(area.half0, area.z0), onScreen(area.half1, area.z1), onScreen(-area.half1, area.z1)];
    const areaPx = polygonArea(corners.map(c => c.x), corners.map(c => c.y));
    const top = corners[0]!.y;
    const bottom = corners[2]!.y;
    const third = (bottom - top) / 3;
    const widthAt = (y: number): number => {
      const f = (y - top) / (bottom - top);
      return (corners[1]!.x - corners[0]!.x) * (1 - f) + (corners[2]!.x - corners[3]!.x) * f;
    };
    const density = (band: number): number => {
      const y0 = top + band * third;
      const count = spots.filter(spot => spot.y >= y0 && spot.y < y0 + third).length;
      return count / (third * widthAt(y0 + third / 2));
    };
    // Even on screen: the far third holds as many items per pixel as the near third, within a fifth.
    expect(density(0) / density(2)).toBeGreaterThan(0.8);
    expect(density(0) / density(2)).toBeLessThan(1.25);
    // Jittered, not random: no two items sit closer than an eighth of a cell, so none sit on top of each other.
    const cell = Math.sqrt(areaPx / 500);
    let closest = Infinity;
    for (let i = 0; i < spots.length; i++) {
      for (let j = i + 1; j < spots.length; j++)
        closest = Math.min(closest, Math.hypot(spots[i]!.x - spots[j]!.x, spots[i]!.y - spots[j]!.y));
    }
    expect(closest).toBeGreaterThan(cell / 8);
  });

  it('puts the items in an area that is wider than the path, deeper than it is wide, and wider at the far edge', () => {
    const area = stableArea(1920, 1080, 1, SIDE_SHARE);
    expect(area.half1 * 2).toBeGreaterThan(10);
    expect(area.half0).toBeGreaterThan(area.half1);
    expect(area.z1 - area.z0).toBeGreaterThan(area.half1 * 2);
  });
});

describe('the target and the camera', () => {
  it('walks its figure-eight at 4 m/s and the camera follows at a fixed offset', () => {
    const spike = makeWorld({ crowd: 0, items: false });
    const positions = spike.world.getStore(Position3DDef);
    const velocities = spike.world.getStore(Velocity3DDef);
    step(spike, 1000 / 60);
    const first = readCamera(spike.world, spike.camera).pose.position;
    const firstTarget = { ...positions.get(spike.target)! };
    const offset = { x: first.x - firstTarget.x, y: first.y - firstTarget.y, z: first.z - firstTarget.z };
    let walked = 0;
    let previous = firstTarget;
    for (let frame = 0; frame < 600; frame++) {
      step(spike, 1000 / 60);
      const now = { ...positions.get(spike.target)! };
      walked += Math.hypot(now.x - previous.x, now.z - previous.z);
      previous = now;
      const camera = readCamera(spike.world, spike.camera).pose.position;
      expect(camera.x - now.x).toBeCloseTo(offset.x, 6);
      expect(camera.y - now.y).toBeCloseTo(offset.y, 6);
      expect(camera.z - now.z).toBeCloseTo(offset.z, 6);
      const v = velocities.get(spike.target)!;
      expect(Math.hypot(v.vx, v.vz)).toBeCloseTo(TARGET_SPEED, 6);
    }
    // The path is a polyline, so the chord of each step is a hair shorter than the arc.
    expect(walked).toBeCloseTo(TARGET_SPEED * 10, 1);
    const expected = pathAt(TARGET_SPEED * (601 / 60));
    expect(previous.x).toBeCloseTo(expected.x, 6);
    expect(previous.z).toBeCloseTo(expected.z, 6);
    expect(PATH_LENGTH).toBeGreaterThan(15);
  });
});

describe('the enemies', () => {
  it('stand still while they attack', () => {
    const spike = makeWorld({ crowd: 30 });
    const velocities = spike.world.getStore(Velocity3DDef);
    const poses = spike.world.getStore(PoseDef);
    let attackFrames = 0;
    for (let frame = 0; frame < 600; frame++) {
      step(spike, 1000 / 60);
      for (const id of spike.enemies) {
        if (poses.get(id)!.attackTime >= 0) {
          attackFrames++;
          const v = velocities.get(id)!;
          expect(Math.hypot(v.vx, v.vz)).toBe(0);
        }
      }
    }
    expect(attackFrames).toBeGreaterThan(0);
  });

  it('attack about every 2.5 s and take a hit about every 3 s', () => {
    const spike = makeWorld({ crowd: 30 });
    const poses = spike.world.getStore(PoseDef);
    const attackStarts = new Map<number, number[]>();
    const hitStarts = new Map<number, number[]>();
    const previous = new Map<number, { attack: number; hit: number }>();
    for (let frame = 0; frame < 60 * 60; frame++) {
      step(spike, 1000 / 60);
      const t = (frame + 1) / 60;
      for (const id of spike.enemies) {
        const pose = poses.get(id)!;
        const before = previous.get(id) ?? { attack: -1, hit: -1 };
        if (pose.attackTime >= 0 && before.attack < 0)
          attackStarts.set(id, [...attackStarts.get(id) ?? [], t]);
        if (pose.hitTime >= 0 && before.hit < 0)
          hitStarts.set(id, [...hitStarts.get(id) ?? [], t]);
        previous.set(id, { attack: pose.attackTime, hit: pose.hitTime });
      }
    }
    const gaps = (starts: Map<number, number[]>): number[] => [...starts.values()].flatMap(times => times.slice(1).map((time, i) => time - times[i]!));
    const mean = (values: number[]): number => values.reduce((sum, value) => sum + value, 0) / values.length;
    expect(mean(gaps(attackStarts))).toBeGreaterThan(2.3);
    expect(mean(gaps(attackStarts))).toBeLessThan(2.7);
    expect(mean(gaps(hitStarts))).toBeGreaterThan(2.8);
    expect(mean(gaps(hitStarts))).toBeLessThan(3.2);
  }, 60_000);
});
