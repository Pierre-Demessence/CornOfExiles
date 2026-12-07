import { worldToScreen } from '@pierre/ecs/modules/camera-3d';
import { makeSeededRng } from '@pierre/ecs/modules/rng';
import { Position3DDef } from '@pierre/ecs/modules/transform-3d';
import { describe, expect, it } from 'vitest';

import { readCamera } from '@/world/camera-rig';
import { ItemDef } from '@/world/components';
import { createSpikeWorld } from '@/world/world';

import { GEM_TOP_M } from './gems';
import { LABEL_GAP_PX, LabelPlacer } from './placement';

const W = 3840;
const H = 2160;
/**
 * A label's box as the page draws it: 36 px tall, and as wide as its text plus 24 px of padding. Headless Chromium on
 * Windows draws the items' names at 11.7 to 11.9 px per character on average (up to 15.5 for a short name of wide
 * letters), so this model's widths add up to 2 to 3% more than the real ones. `placement.browser.test.ts` runs the
 * page's case again with the real widths.
 */
const LABEL_H = 36;
const labelWidth = (name: string): number => Math.round(name.length * 12 + 24);

interface Frame {
  heights: Float32Array;
  placer: LabelPlacer;
  widths: Float32Array;
  xs: Float32Array;
  ys: Float32Array;
}

function overlapping(frame: Frame): [number, number][] {
  const { heights, placer, widths } = frame;
  const pairs: [number, number][] = [];
  for (let i = 0; i < widths.length; i++) {
    for (let j = i + 1; j < widths.length; j++) {
      if (placer.left[i]! < placer.left[j]! + widths[j]! && placer.left[j]! < placer.left[i]! + widths[i]!
        && placer.top[i]! < placer.top[j]! + heights[j]! && placer.top[j]! < placer.top[i]! + heights[i]!) {
        pairs.push([i, j]);
      }
    }
  }
  return pairs;
}

/** Labels whose centre is off their item's x by more than half a pixel, or that are neither above nor below it. */
function offCentre(frame: Frame): number[] {
  const { heights, placer, widths, xs, ys } = frame;
  const bad: number[] = [];
  for (let i = 0; i < widths.length; i++) {
    const centred = Math.abs(placer.left[i]! + widths[i]! / 2 - xs[i]!) <= 0.5;
    const above = placer.top[i]! + heights[i]! <= ys[i]! - LABEL_GAP_PX;
    const below = placer.top[i]! >= ys[i]! + LABEL_GAP_PX;
    if (!centred || !(above || below))
      bad.push(i);
  }
  return bad;
}

function randomFrame(count: number, seed: number): Frame {
  const rand = makeSeededRng(seed);
  const widths = Float32Array.from({ length: count }, () => Math.round(60 + rand() * 400));
  const heights = Float32Array.from({ length: count }, () => LABEL_H);
  return {
    heights,
    placer: new LabelPlacer(widths, heights, W, H),
    widths,
    xs: Float32Array.from({ length: count }, () => rand() * W),
    ys: Float32Array.from({ length: count }, () => rand() * H),
  };
}

describe('labelPlacer (AC9)', () => {
  it('puts a lone label just above its item, centred on it', () => {
    const widths = Float32Array.of(200);
    const heights = Float32Array.of(LABEL_H);
    const placer = new LabelPlacer(widths, heights, W, H);
    expect(placer.place(Float32Array.of(1000), Float32Array.of(1000))).toBe(1);
    expect(placer.left[0]).toBe(900);
    const bottom = placer.top[0]! + LABEL_H;
    expect(bottom).toBeLessThanOrEqual(1000 - LABEL_GAP_PX);
    // On the nearest row above: less than one row higher than the gap asks.
    expect(bottom).toBeGreaterThan(1000 - LABEL_GAP_PX - LABEL_H);
  });

  it('puts a label below its item where above would leave the screen\'s top', () => {
    const placer = new LabelPlacer(Float32Array.of(200), Float32Array.of(LABEL_H), W, H);
    expect(placer.place(Float32Array.of(500), Float32Array.of(20))).toBe(1);
    expect(placer.top[0]).toBeGreaterThanOrEqual(20 + LABEL_GAP_PX);
  });

  it('stacks labels of items at the same point, each clear of the others', () => {
    const count = 8;
    const frame: Frame = {
      heights: new Float32Array(count).fill(LABEL_H),
      placer: undefined as unknown as LabelPlacer,
      widths: new Float32Array(count).fill(240),
      xs: new Float32Array(count).fill(1900),
      ys: new Float32Array(count).fill(1000),
    };
    frame.placer = new LabelPlacer(frame.widths, frame.heights, W, H);
    expect(frame.placer.place(frame.xs, frame.ys, 7)).toBe(count);
    expect(overlapping(frame)).toEqual([]);
    expect(offCentre(frame)).toEqual([]);
  });

  it.each([1, 2, 3])('never overlaps two labels and keeps each centred above or below its item, however crowded (seed %i)', (seed) => {
    // 900 labels on random points, more than the screen holds: some leave it, but none overlap.
    const frame = randomFrame(900, seed);
    const inView = frame.placer.place(frame.xs, frame.ys, seed * 13.7);
    expect(inView).toBeLessThan(900);
    expect(overlapping(frame)).toEqual([]);
    expect(offCentre(frame)).toEqual([]);
    // The next frame, the points move a little: the kept order is re-sorted and the result still holds.
    const rand = makeSeededRng(seed + 100);
    for (let i = 0; i < frame.xs.length; i++) {
      frame.xs[i]! += (rand() - 0.5) * 40;
      frame.ys[i]! += (rand() - 0.5) * 40;
    }
    frame.placer.place(frame.xs, frame.ys, seed * 13.7 + 9);
    expect(overlapping(frame)).toEqual([]);
    expect(offCentre(frame)).toEqual([]);
  });

  // The page's case (AC5): the world's 500 items, seen from the camera along the whole path, with boxes about the
  // size the page draws. Every label lies wholly on screen in every frame.
  it.each([1, 2, 3, 4, 5, 6, 7])('keeps all 500 labels of the world\'s items on screen through 30 s of the path (seed %i)', (seed) => {
    const spike = createSpikeWorld(W, H, { crowd: 0, effects: false, items: true, seed });
    const names = spike.world.getStore(ItemDef);
    const positions = spike.world.getStore(Position3DDef);
    const widths = Float32Array.from(spike.items, id => labelWidth(names.get(id)!.name));
    const heights = new Float32Array(spike.items.length).fill(LABEL_H);
    const frame: Frame = { heights, placer: new LabelPlacer(widths, heights, W, H), widths, xs: new Float32Array(widths.length), ys: new Float32Array(widths.length) };
    let fewest = Infinity;
    for (let step = 0; step < 30 * 60; step++) {
      spike.scheduler.run({ dtMs: 1000 / 60, world: spike.world });
      const view = readCamera(spike.world, spike.camera);
      spike.items.forEach((id, i) => {
        const { x, z } = positions.get(id)!;
        const point = worldToScreen({ x, y: GEM_TOP_M, z }, view.lens, view.pose)!;
        frame.xs[i] = point.x;
        frame.ys[i] = point.y;
      });
      const anchor = worldToScreen({ x: 0, y: GEM_TOP_M, z: 0 }, view.lens, view.pose)!;
      fewest = Math.min(fewest, frame.placer.place(frame.xs, frame.ys, anchor.y));
    }
    expect(fewest).toBe(500);
    expect(overlapping(frame)).toEqual([]);
    expect(offCentre(frame)).toEqual([]);
  }, 60_000);
});
