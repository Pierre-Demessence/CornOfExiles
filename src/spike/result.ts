// What the spike page publishes on `window.__spike.outcome`, and what the bench reads. Plain data with no DOM types and
// only relative imports, so the bench (plain Node) imports this file as it is.

export type Way = 'cpu' | 'gpu';

/** `deltas`: the time between animation frames. `split`: the larger of a frame's GPU time and main-thread time. */
export type Timing = 'deltas' | 'split';

export interface Chip {
  architecture: string;
  description: string;
  device: string;
  vendor: string;
}

export interface SwitchValues {
  crowd: number;
  /** How many rungs of each kind's pieces-first cut ladder the crowd is cut by (0: full); past a kind's last rung, its last. */
  cut: number;
  effects: boolean;
  labels: boolean;
  seed: number;
}

export interface RunResult {
  /** Mean frames per second over the measured phase. */
  avgFps: number;
  chip: Chip;
  /** Counts of what was drawn and in view, by name (`counts` in `src/spike/app.ts` and `ViewWatch.counts`; the bench's `RunLine.counts` lists them). */
  counts: Record<string, number>;
  /** False when the run cannot count; `reasons` says why. */
  counted: boolean;
  /** Frames of the measured phase whose GPU time never arrived. */
  incompleteFrames: number;
  /** A fixed JS loop timed at page load, for the slow-down of a throttled run. */
  loopMs: number;
  /** The frame rate through the measured phase's median frame. */
  medianFps: number;
  /** The measured phase's frame count. */
  frames: number;
  /** The 1% low in frames per second. */
  low1Fps: number;
  measureMs: number;
  reasons: string[];
  switches: SwitchValues;
  /** What the timing method leaves out, when it leaves something out. */
  timing: Timing;
  timingNote: string | null;
  /** Whether the device offers `timestamp-query`. */
  timestampQuery: boolean;
  warmupMs: number;
  way: Way;
}

export type SpikeErrorCode
  = | 'bad-switch'
    | 'compat-mode'
    | 'device-lost'
    | 'init-failed'
    | 'no-webgpu'
    | 'run-failed'
    | 'webgl-fallback';

export interface SpikeError {
  code: SpikeErrorCode;
  message: string;
}

export type Outcome
  = | { error: SpikeError; kind: 'error' }
    | { kind: 'loop'; loopMs: number }
    | { kind: 'result'; result: RunResult };
