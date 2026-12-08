/* eslint-disable no-console -- the bench is a command-line tool: its output is the console. */
import type { Browser, BrowserContext, Page } from 'playwright';
import type { PreviewServer } from 'vite';

import { execFileSync } from 'node:child_process';
import { appendFileSync, mkdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import process from 'node:process';
import { chromium } from 'playwright';
import { build, preview } from 'vite';

import type { Outcome, RunResult, Way } from '../src/spike/result.ts';
import type { BenchOptions, ChipId, Cost, Luid, RunLine, RunSpec, VideoController } from './measure.ts';

import { median } from './gpu-check.ts';
import { busyReason, Refusal, requireIdle, sampleGpu } from './idle.ts';
import {
  buildLine,
  calibrateUrl,
  chipOfVendor,
  chipProblemAction,
  CHIPS,
  driverOf,
  interpretOutcome,
  luidSwitch,
  notRunLine,
  parseAdapterScript,
  parseBenchArgs,
  repeatsFor,
  RUNS,
  runUrl,
  serializeLine,
  slowdown,
  summaryLines,
  switchesWithout,
  SYNC_FLAGS,
  syncVerdict,
  tableRows,
  timingFor,
} from './measure.ts';

// The bench CLI: `npm run bench -- [options]`. Every option narrows; none is needed.
//   --run rtx,rtx-slow,igpu   which runs: the RTX 4080 at full speed and slowed 4x (gated), the integrated chip (recorded)
//   --way cpu,gpu             which ways of animating enemies
//   --switches crowd=0,labels=0,effects=0   page switches (crowd, cut, labels, effects, seed), commas or ampersands
//   --warmup <s> --measure <s>   phase lengths in seconds (5 and 30 by default)
// A gated run that fails is repeated once per cost it had on (crowd, labels, effects), with that cost off, and the
// summary says which removal passes.
// It refuses while Wallpaper Engine runs or the RTX 4080 is busy. The plan is docs/plans/m1-stack-check.md (Bench,
// Reading frame times); the speed rules are in docs/technical/speed.md once M1.7 writes it.

const ROOT = resolve(import.meta.dirname, '..');
const LOG = join(ROOT, 'bench', 'results.jsonl');
const BASE = 'http://localhost:5183';
const SYNC_CHECK_WARMUP_S = 1;
const SYNC_CHECK_MEASURE_S = 3;
// Long enough for the page to load slowed 4x and to compile its shaders, on top of the run's own phases.
const LOAD_ALLOWANCE_MS = 120_000;

interface Visit {
  browser: Browser;
  context: BrowserContext;
  page: Page;
}

interface ChipTarget {
  controllers: VideoController[];
  luid: Luid;
}

function git(args: string[]): string {
  return execFileSync('git', args, { cwd: ROOT, encoding: 'utf8' }).trim();
}

/** A browser on one adapter: visible and maximized on the primary display for a run, headless for the adapter probe. */
async function openBrowser(luid: Luid, options: { syncFlags: boolean; visible: boolean }): Promise<Visit> {
  const args = ['--enable-unsafe-webgpu', luidSwitch(luid)];
  if (options.syncFlags)
    args.push(...SYNC_FLAGS);
  if (options.visible)
    args.push('--start-maximized', '--window-position=0,0');
  const browser = await chromium.launch({ args, channel: 'chromium', headless: !options.visible });
  const context = await browser.newContext({ viewport: options.visible ? null : { height: 720, width: 1280 } });
  const page = await context.newPage();
  page.on('pageerror', error => console.error(`  page error: ${error.message}`));
  return { browser, context, page };
}

async function readOutcome(page: Page, timeoutMs: number): Promise<Outcome> {
  await page.waitForFunction('window.__spike?.outcome !== undefined', null, { polling: 250, timeout: timeoutMs });
  return JSON.parse(await page.evaluate<string>('JSON.stringify(window.__spike.outcome)')) as Outcome;
}

/** Which adapter id is which chip: a short headless launch per id, reading `adapterInfo`. */
async function findChips(needed: ChipId[]): Promise<Map<ChipId, ChipTarget>> {
  const output = execFileSync('pwsh', ['-NoProfile', '-NonInteractive', '-File', join(import.meta.dirname, 'gpu-adapters.ps1')], { encoding: 'utf8', timeout: 30_000 });
  const { controllers, luids } = parseAdapterScript(output);
  const found = new Map<ChipId, ChipTarget>();
  for (const luid of luids) {
    if (needed.every(chip => found.has(chip)))
      break;
    let visit: Visit | undefined;
    try {
      visit = await openBrowser(luid, { syncFlags: false, visible: false });
      await visit.page.goto(calibrateUrl(BASE));
      const vendor = await visit.page.evaluate<string>('navigator.gpu.requestAdapter().then(adapter => (adapter ? adapter.info.vendor : ""))');
      const chip = chipOfVendor(vendor);
      if (chip !== undefined && !found.has(chip))
        found.set(chip, { controllers, luid });
    }
    catch {
      // An adapter that cannot start WebGPU (the software one) is not a chip of the bench.
    }
    finally {
      await visit?.browser.close();
    }
  }
  return found;
}

type SyncReading
  = | { cause: 'chip' | 'page'; kind: 'refused'; message: string }
    | { fps: number; kind: 'rate' };

/** A launch of the clear-only page, with or without the sync flags: its median frame rate, or why the launch is refused. */
async function clearFrameRate(chip: ChipId, luid: Luid, syncFlags: boolean): Promise<SyncReading> {
  const visit = await openBrowser(luid, { syncFlags, visible: true });
  try {
    await visit.page.goto(runUrl({ base: BASE, clear: true, measureS: SYNC_CHECK_MEASURE_S, timing: 'deltas', warmupS: SYNC_CHECK_WARMUP_S, way: 'cpu' }));
    const outcome = await readOutcome(visit.page, (SYNC_CHECK_WARMUP_S + SYNC_CHECK_MEASURE_S) * 1000 + LOAD_ALLOWANCE_MS);
    const interpreted = interpretOutcome(outcome, chip);
    if (interpreted.kind === 'refused')
      return { cause: interpreted.cause, kind: 'refused', message: interpreted.message };
    return { fps: interpreted.result.medianFps, kind: 'rate' };
  }
  finally {
    await visit.browser.close();
  }
}

/** Idle before, `work`, idle after: a busy GPU or a blocking program at either end voids the run. */
async function whileIdle<T>(work: () => Promise<T>): Promise<{ idle: { after: number; before: number }; value: T }> {
  const before = await requireIdle();
  const value = await work();
  const after = await sampleGpu();
  const reason = busyReason(after);
  if (reason !== undefined)
    throw new Refusal(`${reason}\nThis was found after the run, so its numbers are void; nothing was logged.`);
  return { idle: { after: median(after.utilizations), before: before.idle }, value };
}

interface ChipRuns {
  chip: ChipId;
  runs: RunSpec[];
}

// A change counts as dirty unless it is the log itself, which every run appends to.
const isDirty = (): boolean => git(['status', '--porcelain', '--', '.', ':(exclude)bench/results.jsonl']) !== '';

async function main(): Promise<void> {
  let options: BenchOptions;
  try {
    options = parseBenchArgs(process.argv.slice(2));
  }
  catch (error) {
    throw new Refusal(`${(error as Error).message}
Usage: npm run bench -- [--run rtx,rtx-slow,igpu] [--way cpu,gpu] [--switches crowd=0,labels=0,effects=0] [--warmup <s>] [--measure <s>]`);
  }
  // Refuse at once when the PC is not idle, before building anything.
  await requireIdle();

  const commit = git(['rev-parse', 'HEAD']);
  // Taken for each line, since a bench takes minutes and the tree can change under it.
  const stamp = (): { commit: string; date: string; dirty: boolean } => ({ commit, date: new Date().toISOString(), dirty: isDirty() });

  console.log('Building and serving the page on port 5183.');
  await build({ logLevel: 'warn', root: ROOT });
  const server: PreviewServer = await preview({ logLevel: 'warn', root: ROOT });
  const lines: RunLine[] = [];
  try {
    const selected = options.runs.map(id => RUNS[id]);
    const byChip: ChipRuns[] = (['rtx', 'igpu'] as const)
      .map(chip => ({ chip, runs: selected.filter(run => run.chip === chip) }))
      .filter(entry => entry.runs.length > 0);
    const targets = await findChips(byChip.map(entry => entry.chip));
    // A gated chip that cannot be chosen stops the bench before anything is logged.
    for (const { chip } of byChip) {
      if (!targets.has(chip) && chipProblemAction(chip, 'missing') === 'refuse')
        throw new Refusal(`No adapter of ${CHIPS[chip].name} started WebGPU, so the chip cannot be chosen; nothing was logged.`);
    }
    mkdirSync(join(ROOT, 'bench'), { recursive: true });
    const log = (line: RunLine): void => {
      appendFileSync(LOG, serializeLine(line));
      lines.push(line);
    };
    const logNotRun = (runs: RunSpec[], reason: string, browser: string): void => {
      for (const run of runs) {
        for (const way of options.ways) {
          console.log(`${run.id} ${way}: not run, ${reason}`);
          log(notRunLine({ ...stamp(), browser, run, way }, reason));
        }
      }
    };

    for (const { chip, runs } of byChip) {
      const target = targets.get(chip);
      if (target === undefined) {
        logNotRun(runs, `no adapter of ${CHIPS[chip].name} started WebGPU, so the chip cannot be chosen.`, 'not started');
        continue;
      }
      const driver = driverOf(chip, target.controllers) ?? 'unknown';

      console.log(`\n${CHIPS[chip].name}: sync check (clear-only page, ${SYNC_CHECK_MEASURE_S} s with the sync flags, ${SYNC_CHECK_MEASURE_S} s without).`);
      const { value: sync } = await whileIdle(async () => {
        const withFlags = await clearFrameRate(chip, target.luid, true);
        if (withFlags.kind === 'refused')
          return withFlags;
        const without = await clearFrameRate(chip, target.luid, false);
        if (without.kind === 'refused')
          return without;
        const answer = syncVerdict(withFlags.fps, without.fps);
        console.log(`  median ${Math.round(withFlags.fps)} fps with the flags, ${Math.round(without.fps)} without: display sync ${answer}.`);
        return { kind: 'verdict' as const, verdict: answer };
      });
      if (sync.kind === 'refused') {
        if (chipProblemAction(chip, sync.cause) === 'refuse')
          throw new Refusal(`${sync.message} Nothing was logged for this run.`);
        logNotRun(runs, sync.message, 'not started');
        continue;
      }
      const { verdict } = sync;
      const timing = timingFor(verdict);

      /** One run of one way with `switches`, logged; `costOff` names the cost a repeat turned off. */
      const measure = async (run: RunSpec, way: Way, switches: string, costOff: Cost | null): Promise<RunLine> => {
        console.log(`\n${run.id} ${way}${costOff === null ? '' : ` with the ${costOff} off`} (${timing}, target ${run.targetFps} fps${run.throttle > 1 ? `, CPU slowed ${run.throttle}x` : ''}).`);
        const done = await whileIdle(async () => {
          const visit = await openBrowser(target.luid, { syncFlags: verdict === 'off', visible: true });
          try {
            let plainLoopMs: number | null = null;
            if (run.throttle > 1) {
              await visit.page.goto(calibrateUrl(BASE));
              const calibration = await readOutcome(visit.page, LOAD_ALLOWANCE_MS);
              if (calibration.kind !== 'loop')
                throw new Refusal('The calibration page did not time its loop.');
              plainLoopMs = calibration.loopMs;
              const client = await visit.context.newCDPSession(visit.page);
              await client.send('Emulation.setCPUThrottlingRate', { rate: run.throttle });
            }
            const url = runUrl({ base: BASE, measureS: options.measureS, switches, timing, warmupS: options.warmupS, way });
            await visit.page.goto(url);
            const outcome = await readOutcome(visit.page, ((options.warmupS ?? 5) + (options.measureS ?? 30)) * 1000 * run.throttle + LOAD_ALLOWANCE_MS);
            return { browserVersion: `Chromium ${visit.browser.version()}`, outcome, plainLoopMs };
          }
          finally {
            await visit.browser.close();
          }
        });
        const { browserVersion, outcome, plainLoopMs } = done.value;
        const interpreted = interpretOutcome(outcome, chip);
        if (interpreted.kind === 'refused') {
          if (chipProblemAction(chip, interpreted.cause) === 'refuse')
            throw new Refusal(`${interpreted.message} Nothing was logged for this run.`);
          console.log(`  not run: ${interpreted.message}`);
          const line = notRunLine({ ...stamp(), browser: browserVersion, costOff, run, way }, interpreted.message);
          log(line);
          return line;
        }
        const result: RunResult = interpreted.result;
        const measured = plainLoopMs === null ? null : slowdown(result.loopMs, plainLoopMs);
        const line = buildLine({
          ...stamp(),
          browser: browserVersion,
          chipName: CHIPS[chip].name,
          costOff,
          driver,
          idle: done.idle,
          run,
          slowdown: measured,
          way,
        }, result);
        log(line);
        console.log(`  1% low ${line.low1Fps?.toFixed(1)} fps over ${line.frames} frames${line.counted ? '' : `, not counted: ${line.reasons.join(' ')}`}.`);
        return line;
      };

      for (const run of runs) {
        for (const way of options.ways) {
          const line = await measure(run, way, options.switches, null);
          // A failing gated run is repeated once per cost it had on, with that cost off, to name what fails (AC10).
          for (const cost of repeatsFor(line))
            await measure(run, way, switchesWithout(options.switches, cost), cost);
        }
      }
    }
  }
  finally {
    await server.close();
  }

  if (lines.length === 0)
    return;
  console.log('\n1% low over the measured phase; margin = 1000 / target fps - 1000 / 1% low, in ms (positive: headroom).');
  console.table(tableRows(lines));
  for (const text of summaryLines(lines))
    console.log(text);
  console.log(`Logged to ${LOG}`);
}

main().catch((error: unknown) => {
  if (error instanceof Refusal)
    console.error(error.message);
  else
    console.error(error);
  process.exitCode = 1;
});
