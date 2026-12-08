import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { buildKind, cutAt } from '@/crowd/kind';
import { CROWD_KINDS } from '@/crowd/kinds';
import { MARKER_TRIANGLES } from '@/crowd/marker';
import { kindCounts } from '@/crowd/pack';
import { CROWD_PASSES } from '@/crowd/pass';
import { FIELD_TRIANGLES } from '@/effects/fields';
import { GEM_TRIANGLES } from '@/labels/gems';
import { LABEL_GAP_PX } from '@/labels/placement';

import type { SpikeHandle } from './app';
import type { Outcome, RunResult } from './result';

import { mountSpike } from './app';

// These run in headless Chromium with WebGPU on the machine's graphics card. The buffer is small so a run is quick; the
// bench runs the real 3840 x 2160 one.
const SIZE = { height: 270, width: 480 };
const SHORT = 'run=1&warmup=0.3&measure=1';

let root: HTMLDivElement;
let handle: SpikeHandle | undefined;

beforeEach(() => {
  root = document.createElement('div');
  document.body.append(root);
});

afterEach(() => {
  handle?.dispose();
  handle = undefined;
  root.remove();
  // `delete` restores the page's own `navigator.gpu` after a test hid it.
  delete (navigator as { gpu?: unknown }).gpu;
});

function mount(search: string): SpikeHandle {
  handle = mountSpike(root, search, SIZE);
  return handle;
}

/** The ground's two triangles and the background's one. */
const BARE_TRIANGLES = 3;
/** The 500 items' gems, drawn once (they cast no shadow). */
const ITEM_TRIANGLES = 500 * GEM_TRIANGLES;
/** The five spell fields, drawn once. */
const FIELDS_TRIANGLES = 5 * FIELD_TRIANGLES;

/** The triangles a crowd of `crowd` adds to a frame, from the kinds' builders, each cut by `cut` rungs of its ladder. */
function crowdTriangles(crowd: number, cut = 0): number {
  const counts = kindCounts(crowd);
  return CROWD_PASSES * CROWD_KINDS.reduce((sum, kind, index) => sum + counts[index]! * buildKind(kind, cutAt(kind, cut, 'pieces')).triangles, 0);
}

/** The moving pieces a crowd of `crowd` draws over both passes, each kind cut by `cut` rungs of its ladder. */
function crowdPieces(crowd: number, cut = 0): number {
  const counts = kindCounts(crowd);
  return CROWD_PASSES * CROWD_KINDS.reduce((sum, kind, index) => sum + counts[index]! * buildKind(kind, cutAt(kind, cut, 'pieces')).pieces, 0);
}

function resultOf(outcome: Outcome): RunResult {
  if (outcome.kind !== 'result')
    throw new Error(`Expected a result, got ${JSON.stringify(outcome)}`);
  return outcome.result;
}

describe('the spike page without WebGPU (AC2)', () => {
  it('shows an error and publishes it instead of a result when navigator.gpu is hidden', async () => {
    Object.defineProperty(navigator, 'gpu', { configurable: true, value: undefined });
    const outcome = await mount(`?${SHORT}`).outcome;

    expect(outcome.kind).toBe('error');
    expect(outcome.kind === 'error' && outcome.error.code).toBe('webgl-fallback');
    expect(root.querySelector('.spike-error')?.textContent).toContain('WebGL 2');
    // What the bench reads: the error as JSON, and no result next to it.
    expect(window.__spike?.outcome).toEqual(outcome);
    expect(window.__spike?.outcome?.kind).toBe('error');
  });
});

describe('the spike page on this machine\'s WebGPU device', () => {
  it('publishes a bad switch as an error and shows it', async () => {
    const outcome = await mount('?way=sideways').outcome;

    expect(outcome.kind === 'error' && outcome.error.code).toBe('bad-switch');
    expect(root.querySelector('.spike-error')?.textContent).toContain('way must be cpu or gpu');
  });

  it('times a fixed loop for the calibration load without starting a renderer', async () => {
    const outcome = await mount('?calibrate=1').outcome;

    expect(outcome.kind).toBe('loop');
    expect(outcome.kind === 'loop' && outcome.loopMs).toBeGreaterThan(0);
    expect(root.querySelector('canvas')).toBeNull();
  });

  it('runs by frame deltas: logs the chip, the way, the 1% low and the frame\'s counts', async () => {
    const result = resultOf(await mount(`?${SHORT}&timing=deltas&way=cpu`).outcome);

    expect(result.chip.vendor).not.toBe('');
    expect(result.chip.architecture).not.toBe('');
    expect(result.way).toBe('cpu');
    expect(result.timing).toBe('deltas');
    expect(result.timingNote).toBeNull();
    expect(result.frames).toBeGreaterThan(10);
    expect(result.low1Fps).toBeGreaterThan(0);
    expect(result.low1Fps).toBeLessThanOrEqual(result.medianFps);
    expect(result.measureMs).toBe(1000);
    expect(result.warmupMs).toBe(300);
    expect(result.loopMs).toBeGreaterThan(0);
    // The bare scene, the target's marker, the default crowd of 300 in both passes, the items' gems and the fields.
    expect(result.counts.frameTriangles).toBe(BARE_TRIANGLES + MARKER_TRIANGLES + crowdTriangles(300) + ITEM_TRIANGLES + FIELDS_TRIANGLES);
    expect(result.counted).toBe(true);
    expect(JSON.parse(JSON.stringify(window.__spike?.outcome))).toEqual({ kind: 'result', result });
  });

  it('runs by the larger of GPU time and main-thread time, with every frame\'s two times in', async () => {
    const result = resultOf(await mount(`?${SHORT}&timing=split&way=gpu`).outcome);

    expect(result.timestampQuery).toBe(true);
    expect(result.timing).toBe('split');
    expect(result.timingNote).toContain('compositing');
    expect(result.way).toBe('gpu');
    expect(result.frames).toBeGreaterThan(10);
    expect(result.incompleteFrames).toBe(0);
    expect(result.low1Fps).toBeGreaterThan(0);
    expect(result.counted).toBe(true);
  });

  it('draws the crowd in six draws whatever its size and way: three kinds, in the view and the shadow pass (AC6)', async () => {
    const runOf = async (crowd: number, way = 'cpu'): Promise<RunResult> => {
      const result = resultOf(await mount(`?${SHORT}&crowd=${crowd}&labels=0&effects=0&way=${way}`).outcome);
      handle?.dispose();
      handle = undefined;
      return result;
    };
    const none = await runOf(0);
    const few = await runOf(30);
    const full = await runOf(300);
    const fullGpu = await runOf(300, 'gpu');

    expect(none.counts.frameTriangles).toBe(BARE_TRIANGLES + MARKER_TRIANGLES);
    const added = (run: RunResult, count: 'frameDraws' | 'frameTriangles'): number => (run.counts[count] ?? Number.NaN) - (none.counts[count] ?? Number.NaN);
    expect(added(few, 'frameDraws')).toBe(6);
    expect(added(full, 'frameDraws')).toBe(6);
    expect(added(few, 'frameTriangles')).toBe(crowdTriangles(30));
    expect(added(full, 'frameTriangles')).toBe(crowdTriangles(300));
    expect(added(fullGpu, 'frameDraws')).toBe(6);
    expect(added(fullGpu, 'frameTriangles')).toBe(crowdTriangles(300));
  });

  it('cuts every kind by `cut` rungs of its ladder, in either way, and counts what is left (AC13)', async () => {
    for (const way of ['cpu', 'gpu']) {
      for (const cut of [1, 99]) {
        const result = resultOf(await mount(`?${SHORT}&cut=${cut}&labels=0&effects=0&way=${way}`).outcome);
        handle?.dispose();
        handle = undefined;
        expect(result.switches.cut).toBe(cut);
        expect(result.counts.crowdPieces).toBe(crowdPieces(300, cut));
        expect(result.counts.crowdTriangles).toBe(crowdTriangles(300, cut));
        expect(result.counts.frameTriangles).toBe(BARE_TRIANGLES + MARKER_TRIANGLES + crowdTriangles(300, cut));
      }
    }
    expect(crowdPieces(300, 99)).toBeLessThan(crowdPieces(300, 1));
    expect(crowdPieces(300, 1)).toBeLessThan(crowdPieces(300));
  });

  it('keeps every enemy, every label and each field in view, and logs the worst frame and the crowd\'s numbers (AC5)', async () => {
    const result = resultOf(await mount(`?${SHORT}`).outcome);

    expect(result.reasons).toEqual([]);
    expect(result.counted).toBe(true);
    expect(result.counts).toMatchObject({
      crowdPieces: crowdPieces(300),
      crowdTriangles: crowdTriangles(300),
      enemies: 300,
      enemiesInViewMin: 300,
      fields: 5,
      fieldsOffScreenFrames: 0,
      labels: 500,
      labelsInViewMin: 500,
    });
    expect(result.counts.fieldShareMin).toBeGreaterThanOrEqual(0.19);
    expect(result.counts.fieldShareMax).toBeLessThanOrEqual(0.21);
    // The labels' DOM cost: how many got a new position per measured frame, at most all 500.
    const movedMin = result.counts.labelsMovedMin ?? Number.NaN;
    const movedAvg = result.counts.labelsMovedAvg ?? Number.NaN;
    expect(movedMin).toBeGreaterThanOrEqual(0);
    expect(movedAvg).toBeGreaterThanOrEqual(movedMin);
    expect(movedAvg).toBeGreaterThan(0);
    expect(movedAvg).toBeLessThanOrEqual(500);
  });

  it('removes only its cost with each switch: no enemy, no item and label, or no field (AC10)', async () => {
    const runOf = async (switches: string): Promise<{ labels: number; result: RunResult }> => {
      const result = resultOf(await mount(`?${SHORT}&${switches}`).outcome);
      const labels = root.querySelectorAll('.spike-label').length;
      handle?.dispose();
      handle = undefined;
      return { labels, result };
    };
    const all = await runOf('crowd=300');
    const noCrowd = await runOf('crowd=0');
    const noLabels = await runOf('labels=0');
    const noEffects = await runOf('effects=0');
    const draws = (run: { result: RunResult }): number => run.result.counts.frameDraws ?? Number.NaN;
    const triangles = (run: { result: RunResult }): number => run.result.counts.frameTriangles ?? Number.NaN;

    expect(all.labels).toBe(500);
    // The crowd: its six draws and triangles, and no enemy; the labels and the fields stay.
    expect(draws(all) - draws(noCrowd)).toBe(6);
    expect(triangles(all) - triangles(noCrowd)).toBe(crowdTriangles(300));
    expect(noCrowd.result.counts).toMatchObject({ crowdPieces: 0, crowdTriangles: 0, enemies: 0, fields: 5, labels: 500 });
    expect(noCrowd.labels).toBe(500);
    // The labels: the gems' one draw and every label, and nothing else.
    expect(draws(all) - draws(noLabels)).toBe(1);
    expect(triangles(all) - triangles(noLabels)).toBe(ITEM_TRIANGLES);
    expect(noLabels.labels).toBe(0);
    expect(noLabels.result.counts).toMatchObject({ enemies: 300, fields: 5, labels: 0 });
    // The fields: their five draws, and nothing else.
    expect(draws(all) - draws(noEffects)).toBe(5);
    expect(triangles(all) - triangles(noEffects)).toBe(FIELDS_TRIANGLES);
    expect(noEffects.labels).toBe(500);
    expect(noEffects.result.counts).toMatchObject({ enemies: 300, fields: 0, labels: 500 });
    for (const run of [noCrowd, noLabels, noEffects])
      expect(run.result.counted).toBe(true);
  });

  it('draws the labels as boxes that never overlap, each centred above or below its item on screen (AC9)', async () => {
    handle = mount(`?${SHORT}&crowd=0&effects=0`);
    await handle.outcome;
    const pass = handle.labels()!;
    const overlay = pass.element.getBoundingClientRect();
    const scale = overlay.width / 3840;
    const boxes = [...pass.element.querySelectorAll('.spike-label')].map(label => label.getBoundingClientRect());
    expect(boxes).toHaveLength(500);
    const { xs, ys } = pass.anchors;
    let overlaps = 0;
    let offCentre = 0;
    // Boxes may touch; a centre may be off by one overlay pixel, scaled onto the page, since boxes land on whole pixels.
    const EPSILON = 1e-3;
    const slack = scale;
    boxes.forEach((box, i) => {
      for (let j = i + 1; j < boxes.length; j++) {
        const other = boxes[j]!;
        if (box.left < other.right - EPSILON && other.left < box.right - EPSILON && box.top < other.bottom - EPSILON && other.top < box.bottom - EPSILON)
          overlaps++;
      }
      const itemX = overlay.left + xs[i]! * scale;
      const itemY = overlay.top + ys[i]! * scale;
      const centred = Math.abs((box.left + box.right) / 2 - itemX) <= slack;
      const above = box.bottom <= itemY - LABEL_GAP_PX * scale + slack;
      const below = box.top >= itemY + LABEL_GAP_PX * scale - slack;
      if (!centred || !(above || below))
        offCentre++;
    });
    expect(overlaps).toBe(0);
    expect(offCentre).toBe(0);
  });

  it('draws a cleared canvas only for the sync check, and echoes the switches in its result', async () => {
    const result = resultOf(await mount(`?${SHORT}&clear=1&crowd=0&labels=0&effects=0&seed=3`).outcome);

    expect(result.switches).toEqual({ crowd: 0, cut: 0, effects: false, labels: false, seed: 3 });
    expect(result.medianFps).toBeGreaterThan(0);
    // Only the background's one triangle: the ground is not in the scene.
    expect(result.counts.frameTriangles).toBe(1);
  });

  it('shows the speed readout over the scene unless a run turns it off', async () => {
    handle = mount('?stats=1');
    await new Promise(resolve => setTimeout(resolve, 500));
    expect(root.querySelector('.spike-readout')).not.toBeNull();
    handle.dispose();

    handle = mount(`?${SHORT}`);
    await handle.outcome;
    expect(root.querySelector('.spike-readout')).toBeNull();
  });
});
