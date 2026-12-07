import { Position3DDef } from '@pierre/ecs/modules/transform-3d';
import { describe, expect, it } from 'vitest';

import { groundAt, readCamera, ScreenProjector } from '@/world/camera-rig';
import { createSpikeWorld } from '@/world/world';

import type { ViewFrame } from './view-watch';

import { enemiesInView, ViewWatch } from './view-watch';

const GOOD: ViewFrame = { enemiesInView: 300, fieldShareMax: 0.2004, fieldShareMin: 0.1996, fieldsOnScreen: true, labelsInView: 500, labelsMoved: 480 };

describe('viewWatch (AC5)', () => {
  it('counts a run that keeps everything in view, and logs the worst of each', () => {
    const watch = new ViewWatch({ enemies: 300, fields: 5, labels: 500 });
    watch.record(GOOD);
    watch.record({ ...GOOD, fieldShareMax: 0.205, fieldShareMin: 0.196, labelsMoved: 500 });
    expect(watch.reasons()).toEqual([]);
    expect(watch.counts()).toEqual({
      enemies: 300,
      enemiesInViewMin: 300,
      fields: 5,
      fieldShareMax: 0.205,
      fieldShareMin: 0.196,
      fieldsOffScreenFrames: 0,
      labels: 500,
      labelsInViewMin: 500,
      labelsMovedAvg: 490,
      labelsMovedMin: 480,
    });
  });

  it('gives a reason for each condition a frame breaks', () => {
    const watch = new ViewWatch({ enemies: 300, fields: 5, labels: 500 });
    watch.record(GOOD);
    watch.record({ enemiesInView: 298, fieldShareMax: 0.23, fieldShareMin: 0.2, fieldsOnScreen: false, labelsInView: 497, labelsMoved: 500 });
    const reasons = watch.reasons();
    expect(reasons).toHaveLength(4);
    expect(reasons[0]).toContain('298 of 300 enemy centres');
    expect(reasons[1]).toContain('497 of 500 labels');
    expect(reasons[2]).toContain('19.0% to 21.0%');
    expect(reasons[3]).toContain('1 frames');
  });

  it('checks only the costs turned on', () => {
    const watch = new ViewWatch({ enemies: 0, fields: 0, labels: 0 });
    watch.record({ enemiesInView: 0, fieldShareMax: 0, fieldShareMin: Infinity, fieldsOnScreen: false, labelsInView: 0, labelsMoved: 0 });
    expect(watch.reasons()).toEqual([]);
    expect(watch.counts()).toEqual({ enemies: 0, fields: 0, labels: 0 });
  });

  it('logs no worst value and no reason before a frame is measured', () => {
    const watch = new ViewWatch({ enemies: 300, fields: 5, labels: 500 });
    expect(watch.reasons()).toEqual([]);
    expect(watch.counts()).toEqual({ enemies: 300, fields: 5, labels: 500 });
  });
});

describe('enemiesInView', () => {
  it('counts the enemy centres on screen, and drops one moved out of it', () => {
    const spike = createSpikeWorld(1920, 1080, { crowd: 30, effects: false, items: false, seed: 1 });
    spike.scheduler.run({ dtMs: 16, world: spike.world });
    const view = readCamera(spike.world, spike.camera);
    const projector = new ScreenProjector();
    expect(enemiesInView(spike.world, view, projector)).toBe(30);
    spike.world.getStore(Position3DDef).set(spike.enemies[0]!, { x: 200, y: 0, z: 0 });
    expect(enemiesInView(spike.world, view, projector)).toBe(29);
  });

  it('tests the point at half the enemy\'s height, not its spot on the ground', () => {
    const spike = createSpikeWorld(1920, 1080, { crowd: 30, effects: false, items: false, seed: 1 });
    spike.scheduler.run({ dtMs: 16, world: spike.world });
    const view = readCamera(spike.world, spike.camera);
    const projector = new ScreenProjector();
    const positions = spike.world.getStore(Position3DDef);
    // Just below the screen's bottom edge, the spot is off screen but the centre, higher up, is on it.
    const belowBottom = groundAt(view, 960, 1085);
    positions.set(spike.enemies[0]!, { x: belowBottom.x, y: 0, z: belowBottom.z });
    expect(enemiesInView(spike.world, view, projector)).toBe(30);
    // Just inside the screen's top edge, the spot is on screen but the centre is above the edge.
    const belowTop = groundAt(view, 960, 5);
    positions.set(spike.enemies[0]!, { x: belowTop.x, y: 0, z: belowTop.z });
    expect(enemiesInView(spike.world, view, projector)).toBe(29);
  });
});
