import { FrameStats } from '@pierre/ecs/modules/stats';

import type { Timing } from './result';

export type Phase = 'done' | 'measure' | 'warmup';

/** Said in the result of a `split` run: the main-thread time ends before the browser composites the frame. */
export const SPLIT_NOTE = 'The browser\'s compositing is not in the frame time: main-thread time ends at a message run after paint, and the GPU time is the page\'s own passes.';

/** A frame's time for a timing method: the delta between animation frames, or the larger of its GPU and main-thread times. */
export function frameTimeMs(method: Timing, deltaMs: number, gpuMs: number, mainMs: number): number {
  return method === 'deltas' ? deltaMs : Math.max(gpuMs, mainMs);
}

/** Splits a run into a warm-up and a measured phase by the frames' own timestamps, from the first frame. */
export class PhaseTracker {
  private readonly measureMs: number;
  private startMs: number | null = null;
  private readonly warmupMs: number;

  constructor(warmupMs: number, measureMs: number) {
    this.warmupMs = warmupMs;
    this.measureMs = measureMs;
  }

  /** The phase a frame at `timeMs` (the animation frame's timestamp) falls in. */
  at(timeMs: number): Phase {
    this.startMs ??= timeMs;
    const elapsed = timeMs - this.startMs;
    if (elapsed < this.warmupMs)
      return 'warmup';
    return elapsed < this.warmupMs + this.measureMs ? 'measure' : 'done';
  }
}

function medianOf(sorted: Float64Array): number {
  const mid = sorted.length >> 1;
  return sorted.length % 2 === 1 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
}

export interface FrameSummary {
  avgFps: number;
  /** Frames whose second time never arrived; they are left out of the numbers. */
  frames: number;
  incomplete: number;
  low1Fps: number;
  medianFps: number;
}

/**
 * Every frame of the measured phase, in preallocated arrays so recording a frame allocates nothing. A `deltas` frame is
 * complete when it begins; a `split` frame needs its main-thread time and its GPU time, which arrive after it.
 */
export class FrameLog {
  private count = 0;
  private readonly deltas: Float64Array;
  private readonly frameIds: Float64Array;
  private readonly gpu: Float64Array;
  private readonly main: Float64Array;
  private readonly starts: Float64Array;
  readonly method: Timing;

  constructor(capacity: number, method: Timing) {
    this.method = method;
    this.deltas = new Float64Array(capacity);
    this.frameIds = new Float64Array(capacity);
    this.gpu = new Float64Array(capacity).fill(Number.NaN);
    this.main = new Float64Array(capacity).fill(Number.NaN);
    this.starts = new Float64Array(capacity);
  }

  /** Starts a frame; its index, or -1 when the log is full (the run is then void: it counted more frames than it was sized for). */
  begin(frameId: number, deltaMs: number, startMs = 0): number {
    if (this.count >= this.deltas.length)
      return -1;
    const index = this.count++;
    this.frameIds[index] = frameId;
    this.deltas[index] = deltaMs;
    this.starts[index] = startMs;
    return index;
  }

  get capacity(): number {
    return this.deltas.length;
  }

  get frames(): number {
    return this.count;
  }

  private indexOf(frameId: number): number {
    let low = 0;
    let high = this.count - 1;
    while (low <= high) {
      const mid = (low + high) >> 1;
      const id = this.frameIds[mid]!;
      if (id === frameId)
        return mid;
      if (id < frameId)
        low = mid + 1;
      else
        high = mid - 1;
    }
    return -1;
  }

  /** Adds the GPU time of one pass of a frame: a frame's GPU time is the sum over all its passes. */
  addGpu(frameId: number, ms: number): void {
    const index = this.indexOf(frameId);
    if (index < 0)
      return;
    this.gpu[index] = Number.isNaN(this.gpu[index]!) ? ms : this.gpu[index]! + ms;
  }

  /** Ends a frame's main-thread time at `endMs`, measured from the `startMs` it began with. */
  endMain(index: number, endMs: number): void {
    if (index >= 0 && index < this.count)
      this.main[index] = endMs - this.starts[index]!;
  }

  private isComplete(index: number): boolean {
    return this.method === 'deltas' || (!Number.isNaN(this.gpu[index]!) && !Number.isNaN(this.main[index]!));
  }

  /** Frames of the log still waiting for a time. */
  get pending(): number {
    let pending = 0;
    for (let i = 0; i < this.count; i++) {
      if (!this.isComplete(i))
        pending++;
    }
    return pending;
  }

  /** The measured numbers: a fresh `FrameStats` sized for every frame (its window never evicts), and the median. */
  summarize(): FrameSummary {
    const stats = new FrameStats({ historySize: Math.max(1, this.count), windowMs: Number.MAX_SAFE_INTEGER });
    const times = new Float64Array(this.count);
    let used = 0;
    let incomplete = 0;
    for (let i = 0; i < this.count; i++) {
      if (!this.isComplete(i)) {
        incomplete++;
        continue;
      }
      const ms = frameTimeMs(this.method, this.deltas[i]!, this.gpu[i]!, this.main[i]!);
      // FrameStats ignores a frame time of 0 or less (the first animation frame has no delta).
      if (!(ms > 0))
        continue;
      stats.sample(ms);
      times[used++] = ms;
    }
    const sorted = times.subarray(0, used).sort();
    const medianMs = used === 0 ? 0 : medianOf(sorted);
    return {
      avgFps: stats.avgFps,
      frames: used,
      incomplete,
      low1Fps: stats.low1Fps,
      medianFps: medianMs > 0 ? 1000 / medianMs : 0,
    };
  }
}

/** Frames to size a log for: a generous ceiling on the frame rate (2000 fps) over the measured seconds. */
export function logCapacity(measureS: number): number {
  return Math.max(1000, Math.ceil(measureS * 2000));
}

/** Past this many remembered pass ids, the ones the pool no longer holds are forgotten. */
export const SEEN_PRUNE_AT = 4096;

/**
 * Adds the GPU time of each pass in the pool's last resolve (pass id to ms, ids like `r:<n>:<context>:f<frame>`) to its
 * frame in `log`, once per pass: several callers can wait on one resolve, and a pass's id is unique, so `seen` keeps a
 * pass from counting twice. A pass of a frame the log does not hold (a warm-up frame) is ignored.
 */
export function harvestGpuTimes(timestamps: ReadonlyMap<string, number> | undefined, log: FrameLog, seen: Set<string>, pruneAt = SEEN_PRUNE_AT): void {
  if (!timestamps)
    return;
  for (const [uid, ms] of timestamps) {
    if (seen.has(uid))
      continue;
    seen.add(uid);
    const frame = /:f(\d+)$/.exec(uid)?.[1];
    if (frame !== undefined)
      log.addGpu(Number(frame), ms);
  }
  if (seen.size > pruneAt) {
    for (const uid of seen) {
      if (!timestamps.has(uid))
        seen.delete(uid);
    }
  }
}
