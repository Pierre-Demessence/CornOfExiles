import { describe, expect, it } from 'vitest';

import type { Outcome, RunResult } from '../src/spike/result.ts';
import type { Cost, LineContext, RunLine } from './measure.ts';

import {
  buildLine,
  calibrateUrl,
  chipMismatch,
  chipOfVendor,
  chipProblemAction,
  costsOn,
  driverOf,
  interpretOutcome,
  isGatedChip,
  luidSwitch,
  marginMs,
  notRunLine,
  parseAdapterScript,
  parseBenchArgs,
  parseLuid,
  removalLines,
  repeatsFor,
  RUNS,
  runUrl,
  slowdown,
  slowdownCounts,
  summaryLines,
  switchesWithout,
  syncVerdict,
  tableRows,
  timingFor,
  verdictOf,
  wayMargins,
  winner,
} from './measure.ts';

const NVIDIA = { architecture: 'lovelace', description: '', device: '', vendor: 'nvidia' };
const INTEL = { architecture: 'gen-12lp', description: '', device: '', vendor: 'intel' };

function result(overrides: Partial<RunResult> = {}): RunResult {
  return {
    avgFps: 90,
    chip: NVIDIA,
    counted: true,
    counts: { frameDraws: 4, frameTriangles: 1000 },
    frames: 1800,
    incompleteFrames: 0,
    loopMs: 40,
    low1Fps: 70,
    measureMs: 30_000,
    medianFps: 95,
    reasons: [],
    switches: { crowd: 300, cut: 0, effects: true, labels: true, seed: 1 },
    timestampQuery: true,
    timing: 'deltas',
    timingNote: null,
    warmupMs: 5000,
    way: 'cpu',
    ...overrides,
  };
}

function context(run: keyof typeof RUNS, way: 'cpu' | 'gpu', overrides: Partial<LineContext> = {}): LineContext {
  return {
    browser: 'Chromium 150',
    chipName: 'NVIDIA GeForce RTX 4080',
    commit: 'abc1234',
    date: '2026-12-07T10:00:00.000Z',
    dirty: false,
    driver: '32.0.16.2101',
    idle: { after: 3, before: 2 },
    run: RUNS[run],
    slowdown: run === 'rtx-slow' ? 4 : null,
    way,
    ...overrides,
  };
}

function line(run: keyof typeof RUNS, way: 'cpu' | 'gpu', low1Fps: number, overrides: Partial<RunResult> = {}): RunLine {
  return buildLine(context(run, way), result({ low1Fps, way, ...overrides }));
}

/** A repeat of a run with `cost` off: the switches say so, and so does the line. */
function repeat(run: keyof typeof RUNS, way: 'cpu' | 'gpu', cost: Cost, low1Fps: number): RunLine {
  const switches = { ...result().switches, ...(cost === 'crowd' ? { crowd: 0 } : { [cost]: false }) };
  return buildLine(context(run, way, { costOff: cost }), result({ low1Fps, switches, way }));
}

describe('chip match', () => {
  it('reads an adapter id from a counter instance as two decimal halves', () => {
    expect(parseLuid('luid_0x00000000_0x0001A52F_phys_0')).toEqual({ high: 0, low: 107_823 });
    expect(parseLuid('luid_0x00000001_0x00000010_phys_0')).toEqual({ high: 1, low: 16 });
    expect(parseLuid('pid_12_engtype_3D')).toBeUndefined();
    expect(luidSwitch({ high: 0, low: 107_823 })).toBe('--use-adapter-luid=0,107823');
  });

  it('lists each adapter once and the controllers with their drivers', () => {
    const output = [
      'luid_0x00000000_0x0001A52F_phys_0',
      'luid_0x00000000_0x00023159_phys_0',
      'luid_0x00000000_0x0001A52F_phys_0',
      'controllers',
      '[{"Name":"Intel(R) UHD Graphics 770","DriverVersion":"32.0.101.7088"},{"Name":"NVIDIA GeForce RTX 4080","DriverVersion":"32.0.16.2101"}]',
    ].join('\r\n');
    const parsed = parseAdapterScript(output);
    expect(parsed.luids).toHaveLength(2);
    expect(driverOf('rtx', parsed.controllers)).toBe('32.0.16.2101');
    expect(driverOf('igpu', parsed.controllers)).toBe('32.0.101.7088');
    expect(parseAdapterScript('luid_0x00000000_0x00000001_phys_0\ncontrollers\n{"Name":"NVIDIA X","DriverVersion":"1"}').controllers).toHaveLength(1);
  });

  it('tells the chips apart by the adapter\'s vendor', () => {
    expect(chipOfVendor('nvidia')).toBe('rtx');
    expect(chipOfVendor('Intel')).toBe('igpu');
    expect(chipOfVendor('microsoft')).toBeUndefined();
  });

  it('stops the bench for a problem with the RTX 4080 and only logs the integrated chip as not run', () => {
    expect(isGatedChip('rtx')).toBe(true);
    expect(isGatedChip('igpu')).toBe(false);
    // A window on the wrong chip, or no adapter that starts WebGPU.
    expect(chipProblemAction('rtx', 'chip')).toBe('refuse');
    expect(chipProblemAction('rtx', 'missing')).toBe('refuse');
    expect(chipProblemAction('igpu', 'chip')).toBe('not-run');
    expect(chipProblemAction('igpu', 'missing')).toBe('not-run');
    // An error the page reports is a refusal on either chip.
    expect(chipProblemAction('igpu', 'page')).toBe('refuse');
  });

  it('refuses a run whose page got another chip', () => {
    expect(chipMismatch('rtx', NVIDIA)).toBeUndefined();
    expect(chipMismatch('igpu', INTEL)).toBeUndefined();
    expect(chipMismatch('rtx', INTEL)).toContain('not on NVIDIA GeForce RTX 4080');
    expect(chipMismatch('igpu', { ...INTEL, vendor: '' })).toContain('unknown');
  });
});

describe('sync verdict', () => {
  it('calls sync off when the flags lift the median frame rate past 1.5 times', () => {
    expect(syncVerdict(1200, 75)).toBe('off');
    expect(syncVerdict(113, 75)).toBe('off');
  });

  it('calls sync on when the flags change little or nothing', () => {
    expect(syncVerdict(75, 75)).toBe('on');
    expect(syncVerdict(112, 75)).toBe('on');
    expect(syncVerdict(0, 75)).toBe('on');
    expect(syncVerdict(75, 0)).toBe('on');
  });

  it('times by deltas where sync is off and by GPU and main-thread time where it is on', () => {
    expect(timingFor('off')).toBe('deltas');
    expect(timingFor('on')).toBe('split');
  });
});

describe('slow-down', () => {
  it('is the throttled loop time over the plain one', () => {
    expect(slowdown(160, 40)).toBe(4);
    expect(slowdown(100, 0)).toBeNaN();
  });

  it('counts from 3x', () => {
    expect(slowdownCounts(3)).toBe(true);
    expect(slowdownCounts(3.9)).toBe(true);
    expect(slowdownCounts(2.99)).toBe(false);
    expect(slowdownCounts(Number.NaN)).toBe(false);
  });

  it('keeps a slowed run that measured under 3x out of the count, with the reason', () => {
    const slow = buildLine(context('rtx-slow', 'cpu', { slowdown: 2.4 }), result({ low1Fps: 40 }));
    expect(slow.counted).toBe(false);
    expect(slow.margin).toBeNull();
    expect(slow.reasons.join(' ')).toContain('2.40x');
    expect(buildLine(context('rtx-slow', 'cpu', { slowdown: 3.6 }), result({ low1Fps: 40 })).counted).toBe(true);
    expect(buildLine(context('rtx-slow', 'cpu', { slowdown: null }), result({ low1Fps: 40 })).counted).toBe(false);
  });
});

describe('the page\'s outcome', () => {
  const error: Outcome = { error: { code: 'webgl-fallback', message: 'No WebGPU device.' }, kind: 'error' };

  it('writes no line for an error: the bench refuses with the page\'s reason', () => {
    const interpreted = interpretOutcome(error, 'rtx');
    expect(interpreted.kind).toBe('refused');
    expect(interpreted.kind === 'refused' && interpreted.message).toContain('webgl-fallback');
    expect(interpreted.kind === 'refused' && interpreted.message).toContain('Nothing was logged');
  });

  it('refuses a result from the wrong chip and a calibration answer', () => {
    expect(interpretOutcome({ kind: 'result', result: result({ chip: INTEL }) }, 'rtx').kind).toBe('refused');
    expect(interpretOutcome({ kind: 'loop', loopMs: 40 }, 'rtx').kind).toBe('refused');
  });

  it('passes a result from the run\'s chip on', () => {
    const outcome: Outcome = { kind: 'result', result: result() };
    expect(interpretOutcome(outcome, 'rtx')).toEqual({ kind: 'result', result: outcome.result });
  });

  it('logs the page\'s counts as they came, the labels\' DOM cost included', () => {
    const counts = { frameDraws: 18, frameTriangles: 900_000, labels: 500, labelsInViewMin: 500, labelsMovedAvg: 492.5, labelsMovedMin: 470 };
    expect(buildLine(context('rtx', 'cpu'), result({ counts })).counts).toEqual(counts);
  });

  it('keeps a result the page marked as not counting out of the count, with its reasons', () => {
    const built = buildLine(context('rtx', 'cpu'), result({ counted: false, reasons: ['no timestamp-query'] }));
    expect(built.counted).toBe(false);
    expect(built.reasons).toEqual(['no timestamp-query']);
  });
});

describe('margin and table', () => {
  it('is 1000 / target fps minus 1000 / the 1% low', () => {
    expect(marginMs(60, 100)).toBeCloseTo(16.667 - 10, 3);
    expect(marginMs(30, 20)).toBeCloseTo(33.333 - 50, 3);
    expect(marginMs(60, 0)).toBe(Number.NEGATIVE_INFINITY);
  });

  it('passes at the target and fails under it', () => {
    expect(verdictOf(line('rtx', 'cpu', 60))).toBe('pass');
    expect(verdictOf(line('rtx', 'cpu', 59))).toBe('fail');
    expect(verdictOf(line('rtx', 'cpu', 70, { counted: false }))).toBe('not counted');
  });

  it('lists each run and way with its 1% low, verdict and margin', () => {
    const rows = tableRows([line('rtx', 'cpu', 100), line('rtx-slow', 'gpu', 25)]);
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({ 'cut': 0, 'low 1% (fps)': 100, 'margin (ms)': 6.67, 'run': 'rtx', 'target (fps)': 60, 'verdict': 'pass', 'way': 'cpu' });
    expect(rows[1]).toMatchObject({ 'margin (ms)': -6.67, 'run': 'rtx-slow', 'target (fps)': 30, 'verdict': 'fail', 'way': 'gpu' });
  });

  it('shows the cut a run had', () => {
    const cut = line('rtx-slow', 'cpu', 25, { switches: { crowd: 300, cut: 3, effects: true, labels: true, seed: 1 } });
    expect(tableRows([cut])[0]).toMatchObject({ cut: 3 });
  });

  it('shows a run that did not run, with no numbers', () => {
    const rows = tableRows([notRunLine(context('igpu', 'cpu'), 'no adapter')]);
    expect(rows[0]).toMatchObject({ 'cut': '-', 'low 1% (fps)': '-', 'margin (ms)': '-', 'run': 'igpu', 'verdict': 'not counted' });
  });
});

describe('winner', () => {
  // cpu: rtx 100 fps (margin 6.67), rtx-slow 40 fps (margin 8.33): tighter 6.67.
  // gpu: rtx 200 fps (margin 11.67), rtx-slow 50 fps (margin 13.33): tighter 11.67.
  const lines = [
    line('rtx', 'cpu', 100),
    line('rtx-slow', 'cpu', 40),
    line('rtx', 'gpu', 200),
    line('rtx-slow', 'gpu', 50),
  ];

  it('takes each way\'s tighter gated margin', () => {
    const margins = wayMargins(lines);
    expect(margins.find(entry => entry.way === 'cpu')?.tighter).toBeCloseTo(6.667, 3);
    expect(margins.find(entry => entry.way === 'gpu')?.tighter).toBeCloseTo(11.667, 3);
  });

  it('names the way with the largest tighter margin among those passing both gated runs', () => {
    expect(winner(lines)).toBe('gpu');
  });

  it('leaves out a way that fails a gated run, however large its other margin', () => {
    const failing = [...lines.slice(0, 3), line('rtx-slow', 'gpu', 20)];
    expect(winner(failing)).toBe('cpu');
  });

  it('names no winner when no way passes both gated runs, a gated run is missing, or the margins tie', () => {
    expect(winner([line('rtx', 'cpu', 50), line('rtx-slow', 'cpu', 40)])).toBeUndefined();
    expect(winner([line('rtx', 'cpu', 100)])).toBeUndefined();
    expect(winner([line('rtx', 'cpu', 100), line('rtx-slow', 'cpu', 40), line('rtx', 'gpu', 100), line('rtx-slow', 'gpu', 40)])).toBeUndefined();
  });

  it('ignores the integrated chip: it is recorded, not gated', () => {
    expect(winner([...lines, line('igpu', 'cpu', 5)])).toBe('gpu');
  });

  it('prints the tighter margin per way and the winner', () => {
    const text = summaryLines(lines);
    expect(text.join('\n')).toContain('cpu: tighter gated margin 6.67 ms, passes both gated runs');
    expect(text).toContain('Winner: gpu');
    expect(summaryLines([]).at(-1)).toContain('Winner: none');
  });
});

describe('a failing gated run, repeated with one cost off (AC10)', () => {
  it('repeats a counted gated run that fails, once per cost it had on', () => {
    expect(repeatsFor(line('rtx', 'cpu', 50))).toEqual(['crowd', 'labels', 'effects']);
    expect(repeatsFor(line('rtx-slow', 'gpu', 20, { switches: { crowd: 0, cut: 0, effects: true, labels: false, seed: 1 } }))).toEqual(['effects']);
  });

  it('does not repeat a passing run, a run that does not count, the recorded chip\'s run or a repeat', () => {
    expect(repeatsFor(line('rtx', 'cpu', 100))).toEqual([]);
    expect(repeatsFor(line('rtx', 'cpu', 50, { counted: false, reasons: ['Only 498 of 500 labels lay wholly on screen in the worst frame; every one must.'] }))).toEqual([]);
    expect(repeatsFor(line('igpu', 'cpu', 20))).toEqual([]);
    expect(repeatsFor(repeat('rtx', 'cpu', 'labels', 50))).toEqual([]);
    expect(repeatsFor(notRunLine(context('rtx', 'cpu'), 'no adapter'))).toEqual([]);
  });

  it('reads the costs a run had on from its switches', () => {
    expect(costsOn({ crowd: 300, cut: 0, effects: true, labels: true, seed: 1 })).toEqual(['crowd', 'labels', 'effects']);
    expect(costsOn({ crowd: 0, cut: 0, effects: false, labels: true, seed: 1 })).toEqual(['labels']);
  });

  it('turns one cost off in the bench\'s switches, keeping the others', () => {
    expect(new URLSearchParams(switchesWithout('', 'crowd')).get('crowd')).toBe('0');
    expect(Object.fromEntries(new URLSearchParams(switchesWithout('seed=4&labels=0', 'effects')))).toEqual({ effects: '0', labels: '0', seed: '4' });
  });

  it('prints which removal passes, and leaves the repeats out of the winner', () => {
    const lines = [
      line('rtx', 'cpu', 50),
      repeat('rtx', 'cpu', 'crowd', 90),
      repeat('rtx', 'cpu', 'labels', 55),
      repeat('rtx', 'cpu', 'effects', 75),
      line('rtx-slow', 'cpu', 40),
    ];
    expect(removalLines(lines)).toEqual(['rtx cpu fails; repeated: crowd off pass (5.56 ms), labels off fail (-1.52 ms), effects off pass (3.33 ms). Removing crowd or effects passes.']);
    expect(summaryLines(lines)).toContain(removalLines(lines)[0]);
    // The repeats pass, but the run as asked failed: cpu does not pass both gated runs.
    expect(wayMargins(lines).find(entry => entry.way === 'cpu')).toMatchObject({ passesBoth: false });
    expect(winner(lines)).toBeUndefined();
    expect(tableRows(lines).map(row => row['cost off'])).toEqual(['-', 'crowd', 'labels', 'effects', '-']);
  });

  it('says so when no single removal passes', () => {
    expect(removalLines([line('rtx', 'gpu', 30), repeat('rtx', 'gpu', 'crowd', 40)])[0]).toContain('No single removal passes.');
  });
});

describe('options and the page URL', () => {
  it('runs everything by default and narrows by option', () => {
    expect(parseBenchArgs([])).toEqual({ measureS: undefined, runs: ['igpu', 'rtx', 'rtx-slow'], switches: '', warmupS: undefined, ways: ['cpu', 'gpu'] });
    expect(parseBenchArgs(['--run', 'rtx,rtx-slow', '--way', 'cpu', '--switches', 'crowd=0&labels=0&effects=0', '--warmup', '2', '--measure', '5'])).toEqual({
      measureS: 5,
      runs: ['rtx', 'rtx-slow'],
      switches: 'crowd=0&labels=0&effects=0',
      warmupS: 2,
      ways: ['cpu'],
    });
  });

  it('reads switches separated by commas as well, since npm hands an ampersand to cmd.exe', () => {
    expect(parseBenchArgs(['--switches', 'crowd=0,labels=0,effects=0']).switches).toBe('crowd=0&labels=0&effects=0');
  });

  it('rejects an unknown run, way, switch or length', () => {
    expect(() => parseBenchArgs(['--run', 'gtx'])).toThrow(/Unknown run/);
    expect(() => parseBenchArgs(['--way', 'both'])).toThrow(/Unknown way/);
    expect(() => parseBenchArgs(['--switches', 'timing=split'])).toThrow(/Unknown switch/);
    expect(parseBenchArgs(['--switches', 'cut=99']).switches).toBe('cut=99');
    expect(() => parseBenchArgs(['--measure=-1'])).toThrow(/seconds/);
    expect(() => parseBenchArgs(['--nope'])).toThrow();
  });

  it('builds a run URL with no readout and the narrowing switches', () => {
    const url = new URL(runUrl({ base: 'http://localhost:5183', measureS: 5, switches: 'crowd=0&labels=0', timing: 'split', warmupS: 2, way: 'gpu' }));
    expect(url.pathname).toBe('/spike.html');
    expect(Object.fromEntries(url.searchParams)).toEqual({ crowd: '0', labels: '0', measure: '5', run: '1', stats: '0', timing: 'split', warmup: '2', way: 'gpu' });
    expect(new URL(runUrl({ base: 'http://x', clear: true, timing: 'deltas', way: 'cpu' })).searchParams.get('clear')).toBe('1');
    expect(calibrateUrl('http://x')).toBe('http://x/spike.html?calibrate=1');
  });
});
