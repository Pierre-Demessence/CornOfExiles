import type { SwitchValues, Timing, Way } from './result';

import { SpikeFailure } from './failure';

export interface Switches {
  /** A cleared canvas only, for the sync check. */
  clear: boolean;
  /** Only time the fixed JS loop and publish it. */
  calibrate: boolean;
  /** Seconds of the measured phase. */
  measureS: number;
  /** Whether a run (warm-up, then measure) starts. */
  run: boolean;
  /** The readout over the scene; off in runs unless asked for. */
  stats: boolean;
  timing: Timing;
  values: SwitchValues;
  warmupS: number;
  way: Way;
}

export const DEFAULT_WARMUP_S = 5;
export const DEFAULT_MEASURE_S = 30;

function bad(message: string): never {
  throw new SpikeFailure('bad-switch', message);
}

function flag(params: URLSearchParams, name: string, fallback: boolean): boolean {
  const value = params.get(name);
  if (value === null)
    return fallback;
  if (value === '1')
    return true;
  if (value === '0')
    return false;
  return bad(`${name} must be 0 or 1, not "${value}".`);
}

function integer(params: URLSearchParams, name: string, fallback: number): number {
  const value = params.get(name);
  if (value === null)
    return fallback;
  const number = Number(value);
  if (value.trim() === '' || !Number.isInteger(number) || number < 0)
    return bad(`${name} must be a whole number of 0 or more, not "${value}".`);
  return number;
}

function seconds(params: URLSearchParams, name: string, fallback: number): number {
  const value = params.get(name);
  if (value === null)
    return fallback;
  const number = Number(value);
  if (value.trim() === '' || !Number.isFinite(number) || number < 0)
    return bad(`${name} must be a number of seconds of 0 or more, not "${value}".`);
  return number;
}

/** Reads the page's URL switches (`?way=gpu&crowd=0&run=1`). A bad value throws a `SpikeFailure`. */
export function parseSwitches(search: string): Switches {
  const params = new URLSearchParams(search);
  const way = params.get('way') ?? 'gpu';
  if (way !== 'cpu' && way !== 'gpu')
    bad(`way must be cpu or gpu, not "${way}".`);
  const timing = params.get('timing') ?? 'deltas';
  if (timing !== 'deltas' && timing !== 'split')
    bad(`timing must be deltas or split, not "${timing}".`);
  const run = flag(params, 'run', false);
  const measureS = seconds(params, 'measure', DEFAULT_MEASURE_S);
  if (run && measureS <= 0)
    bad('measure must be more than 0 seconds in a run.');
  return {
    calibrate: flag(params, 'calibrate', false),
    clear: flag(params, 'clear', false),
    measureS,
    run,
    stats: flag(params, 'stats', !run),
    timing,
    values: {
      crowd: integer(params, 'crowd', 300),
      cut: integer(params, 'cut', 0),
      effects: flag(params, 'effects', true),
      labels: flag(params, 'labels', true),
      seed: integer(params, 'seed', 1),
    },
    warmupS: seconds(params, 'warmup', DEFAULT_WARMUP_S),
    way,
  };
}
