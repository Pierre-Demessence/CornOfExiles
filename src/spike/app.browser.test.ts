import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { buildKind, FULL } from '@/crowd/kind';
import { CROWD_KINDS } from '@/crowd/kinds';
import { MARKER_TRIANGLES } from '@/crowd/marker';
import { kindCounts } from '@/crowd/pack';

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
/** The crowd is drawn twice: in the view and in the sun's shadow pass. */
const CROWD_PASSES = 2;

/** The triangles a crowd of `crowd` adds to a frame, from the kinds' builders. */
function crowdTriangles(crowd: number): number {
  const counts = kindCounts(crowd);
  return CROWD_PASSES * CROWD_KINDS.reduce((sum, kind, index) => sum + counts[index]! * buildKind(kind, FULL).triangles, 0);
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
    // The bare scene, the target's marker and the default crowd of 300 in both passes.
    expect(result.counts.frameTriangles).toBe(BARE_TRIANGLES + MARKER_TRIANGLES + crowdTriangles(300));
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

  it('draws a cleared canvas only for the sync check, and echoes the switches in its result', async () => {
    const result = resultOf(await mount(`?${SHORT}&clear=1&crowd=0&labels=0&effects=0&seed=3`).outcome);

    expect(result.switches).toEqual({ crowd: 0, effects: false, labels: false, seed: 3 });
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
