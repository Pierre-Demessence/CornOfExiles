import { describe, expect, it } from 'vitest';

import { timeLoop } from './loop-timer';
import { FrameLog, frameTimeMs, harvestGpuTimes, logCapacity, PhaseTracker } from './timing';

describe('frameTimeMs', () => {
  it('is the animation-frame delta for the deltas method, whatever the other times are', () => {
    expect(frameTimeMs('deltas', 16.7, 3, 4)).toBe(16.7);
  });

  it('is the larger of the GPU time and the main-thread time for the split method', () => {
    expect(frameTimeMs('split', 16.7, 3, 4)).toBe(4);
    expect(frameTimeMs('split', 16.7, 9, 4)).toBe(9);
  });
});

describe('phaseTracker', () => {
  it('warms up for the first seconds, measures for the next, then is done', () => {
    const phases = new PhaseTracker(5000, 30_000);
    expect(phases.at(0)).toBe('warmup');
    expect(phases.at(4999)).toBe('warmup');
    expect(phases.at(5000)).toBe('measure');
    expect(phases.at(34_999)).toBe('measure');
    expect(phases.at(35_000)).toBe('done');
  });

  it('counts from the first frame it sees', () => {
    const phases = new PhaseTracker(1000, 2000);
    expect(phases.at(10_000)).toBe('warmup');
    expect(phases.at(11_000)).toBe('measure');
  });
});

describe('frameLog', () => {
  it('takes the 1% low from the frame deltas of the measured frames', () => {
    const log = new FrameLog(1000, 'deltas');
    // 99 frames of 10 ms and one of 50 ms: the 99th percentile is the 10 ms frame, so the 1% low is the worst 1%'s edge.
    for (let i = 0; i < 99; i++)
      log.begin(i, 10);
    log.begin(99, 50);
    const summary = log.summarize();
    expect(summary.frames).toBe(100);
    expect(summary.low1Fps).toBeCloseTo(100, 5);
    expect(summary.medianFps).toBeCloseTo(100, 5);
    expect(summary.incomplete).toBe(0);
  });

  it('sees a slow frame in the 1% low once it is 1% of the frames', () => {
    const log = new FrameLog(1000, 'deltas');
    for (let i = 0; i < 98; i++)
      log.begin(i, 10);
    log.begin(98, 50);
    log.begin(99, 50);
    expect(log.summarize().low1Fps).toBeCloseTo(20, 5);
  });

  it('ignores the first frame of a page, which has no delta', () => {
    const log = new FrameLog(10, 'deltas');
    log.begin(0, 0);
    log.begin(1, 10);
    expect(log.summarize().frames).toBe(1);
  });

  it('times a split frame by the larger of its GPU and main-thread times, which arrive after it', () => {
    const log = new FrameLog(10, 'split');
    const a = log.begin(100, 16.7, 1000);
    const b = log.begin(101, 16.7, 1016.7);
    log.endMain(a, 1004);
    log.endMain(b, 1020.7);
    expect(log.pending).toBe(2);
    log.addGpu(100, 8);
    log.addGpu(101, 2);
    expect(log.pending).toBe(0);
    const summary = log.summarize();
    // Frame a: max(8, 4) = 8 ms. Frame b: max(2, 4) = 4 ms.
    expect(summary.frames).toBe(2);
    expect(summary.low1Fps).toBeCloseTo(125, 5);
    expect(summary.medianFps).toBeCloseTo(1000 / 6, 5);
  });

  it('leaves a frame that never got its GPU time out and counts it as incomplete', () => {
    const log = new FrameLog(10, 'split');
    const a = log.begin(1, 16.7, 0);
    log.begin(2, 16.7, 0);
    log.endMain(a, 5);
    log.addGpu(1, 6);
    const summary = log.summarize();
    expect(summary.frames).toBe(1);
    expect(summary.incomplete).toBe(1);
  });

  it('sums the GPU times of a frame\'s passes and ignores an unknown frame id', () => {
    const log = new FrameLog(10, 'split');
    const a = log.begin(7, 16.7, 0);
    log.endMain(a, 1);
    // The shadow pass and the view pass of one frame.
    log.addGpu(7, 3);
    log.addGpu(7, 2);
    log.addGpu(8, 5);
    expect(log.summarize().low1Fps).toBeCloseTo(1000 / 5, 5);
  });

  it('reports a full log by returning -1', () => {
    const log = new FrameLog(2, 'deltas');
    expect(log.begin(0, 10)).toBe(0);
    expect(log.begin(1, 10)).toBe(1);
    expect(log.begin(2, 10)).toBe(-1);
    expect(log.frames).toBe(2);
  });

  it('sizes the log for every frame of the measured seconds', () => {
    expect(logCapacity(30)).toBe(60_000);
    expect(logCapacity(0.1)).toBe(1000);
  });
});

describe('timeLoop', () => {
  it('measures the loop with the clock it is given', () => {
    const times = [100, 140];
    expect(timeLoop(() => times.shift() ?? 0)).toBe(40);
  });
});

describe('harvestGpuTimes', () => {
  function splitLog(): FrameLog {
    const log = new FrameLog(10, 'split');
    for (const id of [10, 11]) {
      const index = log.begin(id, 16.7, 0);
      log.endMain(index, 1);
    }
    return log;
  }

  it('adds the passes of a frame, so the frame time covers its shadow pass and its view pass', () => {
    const log = splitLog();
    harvestGpuTimes(new Map([['r:1:5:f10', 2], ['r:2:6:f10', 3], ['r:1:5:f11', 1]]), log, new Set());
    expect(log.pending).toBe(0);
    // Frame 10: 2 + 3 = 5 ms. Frame 11: 1 ms against 1 ms of main thread.
    expect(log.summarize().low1Fps).toBeCloseTo(1000 / 5, 5);
  });

  it('counts a pass once when the same resolve is harvested twice', () => {
    const log = splitLog();
    const seen = new Set<string>();
    const pool = new Map([['r:1:5:f10', 2], ['r:1:5:f11', 1]]);
    harvestGpuTimes(pool, log, seen);
    harvestGpuTimes(pool, log, seen);
    expect(log.summarize().low1Fps).toBeCloseTo(1000 / 2, 5);
  });

  it('adds the new passes of a later resolve and ignores a frame the log does not hold', () => {
    const log = splitLog();
    const seen = new Set<string>();
    harvestGpuTimes(new Map([['r:1:5:f3', 40], ['r:1:5:f10', 2]]), log, seen);
    harvestGpuTimes(new Map([['r:1:5:f11', 4]]), log, seen);
    expect(log.pending).toBe(0);
    // The warm-up frame 3 left no trace: the slowest frame is 11 at 4 ms.
    expect(log.summarize().low1Fps).toBeCloseTo(1000 / 4, 5);
  });

  it('does nothing without a pool or for an id that is not a frame pass', () => {
    const log = splitLog();
    harvestGpuTimes(undefined, log, new Set());
    harvestGpuTimes(new Map([['something-else', 9]]), log, new Set());
    expect(log.pending).toBe(2);
  });

  it('forgets the ids the pool no longer holds past the limit, and keeps the ones it still holds', () => {
    const log = splitLog();
    const seen = new Set<string>();
    harvestGpuTimes(new Map([['r:1:5:f10', 2], ['r:1:5:f11', 1]]), log, seen);
    // A new resolve holds one of them again, plus a new pass; the limit of 2 is passed.
    harvestGpuTimes(new Map([['r:1:5:f11', 1], ['r:1:5:f12', 3]]), log, seen, 2);
    expect(seen.has('r:1:5:f11')).toBe(true);
    expect(seen.has('r:1:5:f12')).toBe(true);
    expect(seen.has('r:1:5:f10')).toBe(false);
    // The kept id is not counted again if its resolve is read once more.
    harvestGpuTimes(new Map([['r:1:5:f11', 1]]), log, seen, 2);
    expect(log.summarize().low1Fps).toBeCloseTo(1000 / 2, 5);
  });
});
