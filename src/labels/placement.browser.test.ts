import { Position3DDef } from '@pierre/ecs/modules/transform-3d';
import { afterEach, describe, expect, it } from 'vitest';

import type { SpikeWorld } from '@/world/world';

import { readCamera, ScreenProjector } from '@/world/camera-rig';
import { ItemDef } from '@/world/components';
import { createSpikeWorld } from '@/world/world';

import './labels.css';
import { GEM_TOP_M } from './gems';
import { OVERLAY_HEIGHT, OVERLAY_WIDTH } from './overlay';
import { LabelPlacer } from './placement';

// The unit test of the placement (`placement.test.ts`) models a label's width as 12 px per character plus 24 px of
// padding, since jsdom lays nothing out. Here the browser lays the real labels out, and the page's case is run again
// with their real widths.

const SEEDS = [1, 2, 3, 4, 5, 6, 7];
const STEPS = 30 * 60;

let overlay: HTMLDivElement | undefined;

afterEach(() => {
  overlay?.remove();
  overlay = undefined;
});

/** The labels of the world's items as the page lays them out, before any scale: widths and heights rounded up, as the label pass rounds them. */
function layOut(spike: SpikeWorld): { heights: Float32Array; lengths: number[]; widths: Float32Array } {
  overlay = document.createElement('div');
  overlay.className = 'spike-labels';
  document.body.append(overlay);
  const names = spike.world.getStore(ItemDef);
  const labels = spike.items.map((id) => {
    const label = document.createElement('div');
    label.className = 'spike-label';
    label.textContent = names.get(id)!.name;
    overlay!.append(label);
    return label;
  });
  const widths = Float32Array.from(labels, label => Math.ceil(label.getBoundingClientRect().width));
  const heights = Float32Array.from(labels, label => Math.ceil(label.getBoundingClientRect().height));
  const lengths = labels.map(label => label.textContent.length);
  overlay.remove();
  overlay = undefined;
  return { heights, lengths, widths };
}

/** The fewest labels wholly on screen in any frame of 30 s of the path at 60 fps, with labels `stretch` times their width. */
function fewestOnScreen(spike: SpikeWorld, widths: Float32Array, heights: Float32Array, stretch: number): number {
  const stretched = widths.map(width => Math.ceil(width * stretch));
  const placer = new LabelPlacer(stretched, heights, OVERLAY_WIDTH, OVERLAY_HEIGHT);
  const positions = spike.world.getStore(Position3DDef);
  const projector = new ScreenProjector();
  const xs = new Float32Array(widths.length);
  const ys = new Float32Array(widths.length);
  let fewest = Infinity;
  for (let step = 0; step < STEPS; step++) {
    spike.scheduler.run({ dtMs: 1000 / 60, world: spike.world });
    projector.set(readCamera(spike.world, spike.camera));
    spike.items.forEach((id, i) => {
      const position = positions.get(id)!;
      projector.project(position.x, GEM_TOP_M, position.z);
      xs[i] = projector.x;
      ys[i] = projector.y;
    });
    projector.project(0, GEM_TOP_M, 0);
    fewest = Math.min(fewest, placer.place(xs, ys, projector.y));
  }
  return fewest;
}

describe('the labels with the browser\'s real text widths (AC5)', () => {
  it.each(SEEDS)('keeps all 500 labels of the world\'s items on screen through 30 s of the path (seed %i)', (seed) => {
    const spike = createSpikeWorld(OVERLAY_WIDTH, OVERLAY_HEIGHT, { crowd: 0, effects: false, items: true, seed });
    const { heights, lengths, widths } = layOut(spike);
    expect(widths).toHaveLength(500);
    const real = widths.reduce((sum, width) => sum + width, 0);
    const model = lengths.reduce((sum, length) => sum + length * 12 + 24, 0);
    const perCharacter = lengths.map((length, i) => (widths[i]! - 24) / length);
    // eslint-disable-next-line no-console -- the plan's decision line quotes the real widths.
    console.info(`seed ${seed}: labels ${(perCharacter.reduce((sum, value) => sum + value, 0) / perCharacter.length).toFixed(2)} px per character on average, ${Math.max(...perCharacter).toFixed(2)} at most; their widths add up to ${(real / model * 100).toFixed(1)}% of the model's`);
    expect(fewestOnScreen(spike, widths, heights, 1)).toBe(500);
  }, 60_000);

  // Measured once: labels 6% wider than the real ones still all fit on seeds 1 to 7; 10% wider loses up to 2.
  it('keeps all 500 labels on screen with each label 6% wider than the browser draws it (seed 3, the tightest)', () => {
    const { heights, widths } = layOut(createSpikeWorld(OVERLAY_WIDTH, OVERLAY_HEIGHT, { crowd: 0, effects: false, items: true, seed: 3 }));
    const spike = createSpikeWorld(OVERLAY_WIDTH, OVERLAY_HEIGHT, { crowd: 0, effects: false, items: true, seed: 3 });
    expect(fewestOnScreen(spike, widths, heights, 1.06)).toBe(500);
  }, 60_000);
});
