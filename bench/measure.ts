import { parseArgs } from 'node:util';

import type { Chip, Outcome, RunResult, SwitchValues, Timing, Way } from '../src/spike/result.ts';

// The pure parts of the bench (bench.ts), tested by measure.test.ts: which chip a run is for and which adapter is which,
// the sync verdict, the slow-down, what to do with the page's outcome, the margin, the table and the winner, and the
// repeats of a failing gated run with one cost off.

export type ChipId = 'igpu' | 'rtx';
export type RunId = 'igpu' | 'rtx' | 'rtx-slow';

export interface ChipSpec {
  /** The name Windows gives the chip; the line logs it, since Dawn's description names only the driver. */
  name: string;
  /** The `GPUAdapterInfo.vendor` the page reads when it runs on this chip. */
  vendor: string;
}

export const CHIPS: Record<ChipId, ChipSpec> = {
  igpu: { name: 'Intel UHD Graphics 770', vendor: 'intel' },
  rtx: { name: 'NVIDIA GeForce RTX 4080', vendor: 'nvidia' },
};

export interface RunSpec {
  chip: ChipId;
  /** Counts toward the winner. The integrated chip's run is recorded only. */
  id: RunId;
  gated: boolean;
  /** The frame rate the run must reach, as a 1% low. */
  targetFps: number;
  /** CDP `Emulation.setCPUThrottlingRate`: 1 is off. */
  throttle: number;
}

export const RUNS: Record<RunId, RunSpec> = {
  'igpu': { chip: 'igpu', gated: false, id: 'igpu', targetFps: 60, throttle: 1 },
  'rtx': { chip: 'rtx', gated: true, id: 'rtx', targetFps: 60, throttle: 1 },
  'rtx-slow': { chip: 'rtx', gated: true, id: 'rtx-slow', targetFps: 30, throttle: 4 },
};

export const RUN_IDS = Object.keys(RUNS) as RunId[];
export const WAYS: Way[] = ['cpu', 'gpu'];

/** The windows' flags that switch the display's sync off, as far as Chromium lets them. */
export const SYNC_FLAGS = ['--disable-gpu-vsync', '--disable-frame-rate-limit'];

/** Sync counts as off when the run with the flags beats the one without by this factor. */
export const SYNC_RATIO = 1.5;

/** A throttled run counts only when the measured slow-down reaches this. */
export const MIN_SLOWDOWN = 3;

// ---- chips ----

export interface Luid {
  high: number;
  low: number;
}

/** `luid_0x00000000_0x0001A52F_phys_0` (a `GPU Adapter Memory` counter instance) as its two decimal halves. */
export function parseLuid(instance: string): Luid | undefined {
  const match = /luid_0x([0-9a-f]{8})_0x([0-9a-f]{8})/i.exec(instance);
  if (!match)
    return undefined;
  return { high: Number.parseInt(match[1]!, 16), low: Number.parseInt(match[2]!, 16) };
}

/** The distinct adapter ids in the output of `gpu-adapters.ps1`, one counter instance per line. */
export function parseAdapterList(output: string): Luid[] {
  const seen = new Set<string>();
  const adapters: Luid[] = [];
  for (const line of output.split(/\r?\n/)) {
    const luid = parseLuid(line);
    if (!luid)
      continue;
    const key = `${luid.high},${luid.low}`;
    if (!seen.has(key)) {
      seen.add(key);
      adapters.push(luid);
    }
  }
  return adapters;
}

/** The output of `gpu-adapters.ps1`: the adapter ids, then a `controllers` line and the video controllers as JSON. */
export function parseAdapterScript(output: string): { controllers: VideoController[]; luids: Luid[] } {
  const marker = output.search(/^controllers\s*$/m);
  const ids = marker < 0 ? output : output.slice(0, marker);
  const json = marker < 0 ? '' : output.slice(marker).replace(/^controllers\s*/, '').trim();
  // ConvertTo-Json gives a bare object, not an array, for a single controller.
  const parsed: unknown = json === '' ? [] : JSON.parse(json);
  const controllers = (Array.isArray(parsed) ? parsed : [parsed]) as VideoController[];
  return { controllers, luids: parseAdapterList(ids) };
}

/** Chromium's launch switch that starts WebGPU on one adapter. */
export function luidSwitch(luid: Luid): string {
  return `--use-adapter-luid=${luid.high},${luid.low}`;
}

/** Which of the two chips a page's `adapterInfo` reports, by its vendor. */
export function chipOfVendor(vendor: string): ChipId | undefined {
  const lower = vendor.toLowerCase();
  return (Object.keys(CHIPS) as ChipId[]).find(id => CHIPS[id].vendor === lower);
}

/** A chip is gated when one of its runs counts toward the winner: a problem with it stops the bench. */
export function isGatedChip(chip: ChipId): boolean {
  return RUN_IDS.some(id => RUNS[id].chip === chip && RUNS[id].gated);
}

/**
 * What the bench does when a chip cannot be used: stop with a refusal and log nothing for a gated chip (the RTX 4080),
 * or log its runs as not run and go on for a recorded one (the integrated chip). `cause` is `missing` when no adapter
 * of the chip starts WebGPU, `chip` when a window lands on another chip, `page` for an error the page reported (always a refusal).
 */
export function chipProblemAction(chip: ChipId, cause: 'chip' | 'missing' | 'page'): 'not-run' | 'refuse' {
  return cause !== 'page' && !isGatedChip(chip) ? 'not-run' : 'refuse';
}

/** The refusal when a run's page got a chip other than the run's, or `undefined` when it is the run's. */
export function chipMismatch(expected: ChipId, got: Chip): string | undefined {
  if (chipOfVendor(got.vendor) === expected)
    return undefined;
  const gotName = `${got.vendor || 'unknown'} ${got.architecture}`.trim();
  return `The page ran on ${gotName}, not on ${CHIPS[expected].name} (${CHIPS[expected].vendor}); this run does not count.`;
}

export interface VideoController {
  DriverVersion: string;
  Name: string;
}

/** The Windows driver version of a chip's video controller (`Win32_VideoController`), matched by the vendor in its name. */
export function driverOf(chip: ChipId, controllers: VideoController[]): string | undefined {
  const keyword = chip === 'rtx' ? 'nvidia' : 'intel';
  return controllers.find(controller => controller.Name.toLowerCase().includes(keyword))?.DriverVersion;
}

// ---- sync and slow-down ----

/** `off` when the sync flags lift the frame rate (the display's sync is off on that chip), else `on`. */
export function syncVerdict(withFlagsFps: number, withoutFlagsFps: number): 'off' | 'on' {
  if (!(withFlagsFps > 0) || !(withoutFlagsFps > 0))
    return 'on';
  return withFlagsFps > SYNC_RATIO * withoutFlagsFps ? 'off' : 'on';
}

/** The timing method a chip's runs use: frame deltas where sync is off, else the larger of GPU and main-thread time. */
export function timingFor(verdict: 'off' | 'on'): Timing {
  return verdict === 'off' ? 'deltas' : 'split';
}

/** How much slower the throttled page ran the fixed loop than the unthrottled one. */
export function slowdown(throttledMs: number, plainMs: number): number {
  return plainMs > 0 ? throttledMs / plainMs : Number.NaN;
}

export const slowdownCounts = (measured: number): boolean => measured >= MIN_SLOWDOWN;

// ---- the page's outcome ----

export type Interpreted
  = | { cause: 'chip' | 'page'; kind: 'refused'; message: string }
    | { kind: 'result'; result: RunResult };

/**
 * What the bench does with the page's outcome: an error, a result from another chip than the run's or a calibration
 * answer in place of a result is a refusal (nothing is logged); a result goes on to its line.
 */
export function interpretOutcome(outcome: Outcome, expected: ChipId): Interpreted {
  if (outcome.kind === 'error')
    return { cause: 'page', kind: 'refused', message: `The page reported an error (${outcome.error.code}): ${outcome.error.message} Nothing was logged for this run.` };
  if (outcome.kind === 'loop')
    return { cause: 'page', kind: 'refused', message: 'The page timed its loop and published no result. Nothing was logged for this run.' };
  const mismatch = chipMismatch(expected, outcome.result.chip);
  if (mismatch !== undefined)
    return { cause: 'chip', kind: 'refused', message: mismatch };
  return { kind: 'result', result: outcome.result };
}

// ---- the log line ----

export interface RunLine {
  avgFps: number | null;
  browser: string;
  chip: { architecture: string; driver: string; name: string; vendor: string };
  commit: string;
  /** The cost this repeat of a failing gated run turned off, or `null` for a run as asked. */
  costOff: Cost | null;
  /** False for a run that cannot count (see `reasons`) or that did not run. */
  counted: boolean;
  /**
   * What the page counted, by name: the frame's draws and triangles (`frameDraws`, `frameTriangles`), the crowd's
   * moving pieces and triangles over both passes (`crowdPieces`, `crowdTriangles`), how many enemies, labels and
   * fields the run has, and the worst of the measured frames: the fewest enemies and labels in view
   * (`enemiesInViewMin`, `labelsInViewMin`), the fields' smallest and largest screen share (`fieldShareMin`,
   * `fieldShareMax`) and the frames in which a field left the screen (`fieldsOffScreenFrames`); and the labels' DOM
   * cost, the fewest and the average labels moved per measured frame (`labelsMovedMin`, `labelsMovedAvg`).
   */
  counts: Record<string, number>;
  date: string;
  dirty: boolean;
  frames: number;
  idle: { after: number; before: number } | null;
  low1Fps: number | null;
  /** 1000 / target fps - 1000 / 1% low, in ms: positive is headroom. */
  margin: number | null;
  reasons: string[];
  run: RunId;
  /** The measured slow-down of a throttled run. */
  slowdown: number | null;
  switches: SwitchValues | null;
  targetFps: number;
  timing: Timing | null;
  timingNote: string | null;
  way: Way;
}

/** 1000 / target fps - 1000 / 1% low, in milliseconds. */
export function marginMs(targetFps: number, low1Fps: number): number {
  if (!(low1Fps > 0))
    return Number.NEGATIVE_INFINITY;
  return 1000 / targetFps - 1000 / low1Fps;
}

export interface LineContext {
  browser: string;
  chipName: string;
  commit: string;
  /** The cost a repeat turned off; absent for a run as asked. */
  costOff?: Cost | null;
  date: string;
  dirty: boolean;
  driver: string;
  idle: { after: number; before: number };
  run: RunSpec;
  slowdown: number | null;
  way: Way;
}

/** The line for a result: counts only when the page's result counts and, for a throttled run, the slow-down reached 3x. */
export function buildLine(context: LineContext, result: RunResult): RunLine {
  const reasons = [...result.reasons];
  if (context.run.throttle > 1) {
    if (context.slowdown === null || !slowdownCounts(context.slowdown))
      reasons.push(`The measured slow-down was ${context.slowdown === null ? 'not measured' : `${context.slowdown.toFixed(2)}x`}, under the ${MIN_SLOWDOWN}x a slowed run needs.`);
  }
  const counted = result.counted && reasons.length === 0;
  return {
    avgFps: result.avgFps,
    browser: context.browser,
    chip: { architecture: result.chip.architecture, driver: context.driver, name: context.chipName, vendor: result.chip.vendor },
    commit: context.commit,
    costOff: context.costOff ?? null,
    counted,
    counts: result.counts,
    date: context.date,
    dirty: context.dirty,
    frames: result.frames,
    idle: context.idle,
    low1Fps: result.low1Fps,
    margin: counted ? marginMs(context.run.targetFps, result.low1Fps) : null,
    reasons,
    run: context.run.id,
    slowdown: context.slowdown,
    switches: result.switches,
    targetFps: context.run.targetFps,
    timing: result.timing,
    timingNote: result.timingNote,
    way: context.way,
  };
}

/** The line of a run that could not run at all (the chip cannot be chosen in a visible window), logged with its reason. */
export function notRunLine(context: Pick<LineContext, 'browser' | 'commit' | 'costOff' | 'date' | 'dirty' | 'run' | 'way'>, reason: string): RunLine {
  return {
    avgFps: null,
    browser: context.browser,
    chip: { architecture: '', driver: '', name: CHIPS[context.run.chip].name, vendor: CHIPS[context.run.chip].vendor },
    commit: context.commit,
    costOff: context.costOff ?? null,
    counted: false,
    counts: {},
    date: context.date,
    dirty: context.dirty,
    frames: 0,
    idle: null,
    low1Fps: null,
    margin: null,
    reasons: [`Not run: ${reason}`],
    run: context.run.id,
    slowdown: null,
    switches: null,
    targetFps: context.run.targetFps,
    timing: null,
    timingNote: null,
    way: context.way,
  };
}

export const serializeLine = (line: RunLine): string => `${JSON.stringify(line)}\n`;

// ---- table and winner ----

export type Verdict = 'fail' | 'not counted' | 'pass';

export interface TableRow {
  'chip': string;
  'cost off': string;
  'cut': number | string;
  'low 1% (fps)': number | string;
  'margin (ms)': number | string;
  'run': RunId;
  'target (fps)': number;
  'timing': string;
  'verdict': Verdict;
  'way': Way;
}

export function verdictOf(line: RunLine): Verdict {
  if (!line.counted || line.low1Fps === null || line.margin === null)
    return 'not counted';
  return line.margin >= 0 ? 'pass' : 'fail';
}

const round = (value: number, digits: number): number => Number(value.toFixed(digits));

/** Per run and way: the 1% low, pass or fail and the margin. */
export function tableRows(lines: RunLine[]): TableRow[] {
  return lines.map(line => ({
    'chip': line.chip.name,
    'cost off': line.costOff ?? '-',
    'cut': line.switches === null ? '-' : line.switches.cut,
    'low 1% (fps)': line.low1Fps === null ? '-' : round(line.low1Fps, 1),
    'margin (ms)': line.margin === null ? '-' : round(line.margin, 2),
    'run': line.run,
    'target (fps)': line.targetFps,
    'timing': line.timing ?? '-',
    'verdict': verdictOf(line),
    'way': line.way,
  }));
}

export interface WayMargin {
  /** The smaller of the two gated margins, or `null` unless both gated runs exist and count. */
  passesBoth: boolean;
  tighter: number | null;
  way: Way;
}

const GATED = RUN_IDS.filter(id => RUNS[id].gated);

/**
 * Per way: its tighter gated margin and whether it passes both gated runs. A run listed twice counts by its last line;
 * a repeat with a cost off never counts toward the winner.
 */
export function wayMargins(lines: RunLine[]): WayMargin[] {
  return WAYS.map((way) => {
    const margins = GATED.map((id) => {
      const line = lines.findLast(candidate => candidate.way === way && candidate.run === id && candidate.costOff === null);
      return line === undefined || verdictOf(line) === 'not counted' ? undefined : line;
    });
    if (margins.includes(undefined))
      return { passesBoth: false, tighter: null, way };
    const found = margins as RunLine[];
    return {
      passesBoth: found.every(line => verdictOf(line) === 'pass'),
      tighter: Math.min(...found.map(line => line.margin!)),
      way,
    };
  });
}

/**
 * The way with the largest tighter margin among those passing both gated runs. `undefined` when no way passes both and
 * on an exact tie, which names no winner.
 */
export function winner(lines: RunLine[]): Way | undefined {
  const passing = wayMargins(lines).filter((entry): entry is WayMargin & { tighter: number } => entry.passesBoth && entry.tighter !== null);
  if (passing.length === 0)
    return undefined;
  const best = Math.max(...passing.map(entry => entry.tighter));
  const ties = passing.filter(entry => entry.tighter === best);
  return ties.length === 1 ? ties[0]!.way : undefined;
}

/** The lines under the table: per way its tighter gated margin, then the winner, then what each failing run's repeats found. */
export function summaryLines(lines: RunLine[]): string[] {
  const text = wayMargins(lines).map(entry => `${entry.way}: tighter gated margin ${entry.tighter === null ? 'n/a (a gated run is missing or does not count)' : `${round(entry.tighter, 2)} ms`}${entry.passesBoth ? ', passes both gated runs' : ''}`);
  const chosen = winner(lines);
  text.push(chosen === undefined ? 'Winner: none (no way passes both gated runs, or the tighter margins tie).' : `Winner: ${chosen}`);
  text.push(...removalLines(lines));
  return text;
}

// ---- a failing gated run, repeated with one cost off ----

/** The page's three costs, each with a switch that removes it alone (AC10). */
export type Cost = 'crowd' | 'effects' | 'labels';
export const COSTS: readonly Cost[] = ['crowd', 'labels', 'effects'];

/** The costs a run had on, from its switches. */
export function costsOn(switches: SwitchValues): Cost[] {
  return COSTS.filter(cost => (cost === 'crowd' ? switches.crowd > 0 : switches[cost]));
}

/**
 * The costs to repeat a line's run without, one repeat each: every cost the run had on, when the run is gated, counted
 * and failed, and is not itself a repeat. None otherwise.
 */
export function repeatsFor(line: RunLine): Cost[] {
  if (line.costOff !== null || !RUNS[line.run].gated || verdictOf(line) !== 'fail' || line.switches === null)
    return [];
  return costsOn(line.switches);
}

/** The bench's switches (`crowd=300&labels=1`) with `cost` turned off. */
export function switchesWithout(switches: string, cost: Cost): string {
  const params = new URLSearchParams(switches);
  params.set(cost, '0');
  return params.toString();
}

/** For each failing gated run that was repeated: which removal passes, with its margin, and which does not. */
export function removalLines(lines: RunLine[]): string[] {
  const text: string[] = [];
  for (const failed of lines) {
    if (repeatsFor(failed).length === 0)
      continue;
    const repeats = lines.filter(line => line.costOff !== null && line.run === failed.run && line.way === failed.way);
    if (repeats.length === 0)
      continue;
    const parts = repeats.map((line) => {
      const verdict = verdictOf(line);
      return `${line.costOff} off ${verdict}${verdict === 'not counted' ? '' : ` (${round(line.margin!, 2)} ms)`}`;
    });
    const passing = repeats.filter(line => verdictOf(line) === 'pass').map(line => line.costOff);
    text.push(`${failed.run} ${failed.way} fails; repeated: ${parts.join(', ')}. ${passing.length > 0 ? `Removing ${passing.join(' or ')} passes.` : 'No single removal passes.'}`);
  }
  return text;
}

// ---- options and the page's URL ----

export interface BenchOptions {
  /** Seconds of the measured phase; `undefined` keeps the page's default. */
  measureS: number | undefined;
  runs: RunId[];
  /** Extra URL switches (`crowd=0&labels=0`), validated against the page's names. */
  switches: string;
  warmupS: number | undefined;
  ways: Way[];
}

const SWITCH_NAMES = new Set(['crowd', 'cut', 'effects', 'labels', 'seed']);

function list<T extends string>(value: string | undefined, allowed: readonly T[], what: string): T[] {
  if (value === undefined)
    return [...allowed];
  const items = value.split(',').map(item => item.trim()).filter(item => item !== '');
  for (const item of items) {
    if (!allowed.includes(item as T))
      throw new Error(`Unknown ${what} "${item}"; use ${allowed.join(', ')}.`);
  }
  if (items.length === 0)
    throw new Error(`--${what} names nothing.`);
  return items as T[];
}

function seconds(value: string | undefined, name: string): number | undefined {
  if (value === undefined)
    return undefined;
  const number = Number(value);
  if (!Number.isFinite(number) || number < 0)
    throw new Error(`--${name} must be a number of seconds of 0 or more, not "${value}".`);
  return number;
}

/** `npm run bench -- --run rtx,rtx-slow --way cpu --switches crowd=0,labels=0 --warmup 2 --measure 5`; every option narrows. */
export function parseBenchArgs(argv: string[]): BenchOptions {
  const { values } = parseArgs({
    args: argv,
    options: {
      measure: { type: 'string' },
      run: { type: 'string' },
      switches: { type: 'string' },
      warmup: { type: 'string' },
      way: { type: 'string' },
    },
    strict: true,
  });
  // Commas too: an ampersand in an npm script argument is a command separator for cmd.exe.
  const switches = (values.switches ?? '').replaceAll(',', '&');
  for (const [name, value] of new URLSearchParams(switches)) {
    if (!SWITCH_NAMES.has(name))
      throw new Error(`Unknown switch "${name}"; use ${[...SWITCH_NAMES].join(', ')}.`);
    if (value === '')
      throw new Error(`Switch "${name}" has no value.`);
  }
  return {
    measureS: seconds(values.measure, 'measure'),
    runs: list(values.run, RUN_IDS, 'run'),
    switches,
    warmupS: seconds(values.warmup, 'warmup'),
    ways: list(values.way, WAYS, 'way'),
  };
}

export interface PageUrl {
  base: string;
  /** A clear-only canvas run (the sync check) or the real scene. */
  clear?: boolean;
  measureS?: number;
  switches?: string;
  timing: Timing;
  warmupS?: number;
  way: Way;
}

/** The URL of a run: no readout, a run of the given way and timing, the narrowing switches and the phase lengths. */
export function runUrl(page: PageUrl): string {
  const params = new URLSearchParams({ run: '1', stats: '0', timing: page.timing, way: page.way });
  for (const [name, value] of new URLSearchParams(page.switches ?? ''))
    params.set(name, value);
  if (page.clear)
    params.set('clear', '1');
  if (page.warmupS !== undefined)
    params.set('warmup', String(page.warmupS));
  if (page.measureS !== undefined)
    params.set('measure', String(page.measureS));
  return `${page.base}/spike.html?${params.toString()}`;
}

/** The URL that only times the fixed JS loop. */
export const calibrateUrl = (base: string): string => `${base}/spike.html?calibrate=1`;
