import { describe, expect, it } from 'vitest';

import { SpikeFailure } from './failure';
import { DEFAULT_MEASURE_S, DEFAULT_WARMUP_S, parseSwitches } from './switches';

describe('parseSwitches', () => {
  it('has the plan\'s defaults: the gpu way, 300 enemies, everything on, a readout, no run', () => {
    expect(parseSwitches('')).toEqual({
      calibrate: false,
      clear: false,
      measureS: DEFAULT_MEASURE_S,
      run: false,
      stats: true,
      timing: 'deltas',
      values: { crowd: 300, cut: 0, effects: true, labels: true, seed: 1 },
      warmupS: DEFAULT_WARMUP_S,
      way: 'gpu',
    });
    expect(DEFAULT_WARMUP_S).toBe(5);
    expect(DEFAULT_MEASURE_S).toBe(30);
  });

  it('reads every switch of the page', () => {
    const switches = parseSwitches('?way=gpu&crowd=0&cut=4&labels=0&effects=0&seed=7&stats=1&timing=split&run=1&warmup=0.5&measure=2&clear=1');
    expect(switches).toMatchObject({
      clear: true,
      measureS: 2,
      run: true,
      stats: true,
      timing: 'split',
      values: { crowd: 0, cut: 4, effects: false, labels: false, seed: 7 },
      warmupS: 0.5,
      way: 'gpu',
    });
  });

  it('turns the readout off in a run unless asked for', () => {
    expect(parseSwitches('?run=1').stats).toBe(false);
    expect(parseSwitches('?run=1&stats=1').stats).toBe(true);
  });

  it('reads the calibration load', () => {
    expect(parseSwitches('?calibrate=1').calibrate).toBe(true);
  });

  it.each([
    ['?way=both', /way must be cpu or gpu/],
    ['?timing=fast', /timing must be/],
    ['?crowd=-1', /crowd must be/],
    ['?crowd=1.5', /crowd must be/],
    ['?cut=-1', /cut must be/],
    ['?labels=yes', /labels must be 0 or 1/],
    ['?run=1&measure=0', /measure must be more than 0/],
    ['?warmup=abc', /warmup must be a number/],
  ])('rejects %s with a message that names the switch', (search, message) => {
    expect(() => parseSwitches(search)).toThrow(SpikeFailure);
    expect(() => parseSwitches(search)).toThrow(message);
  });

  it('publishes a bad switch as a bad-switch error', () => {
    try {
      parseSwitches('?way=both');
    }
    catch (error) {
      expect((error as SpikeFailure).toError().code).toBe('bad-switch');
    }
    expect.assertions(1);
  });
});
