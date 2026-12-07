import { execFileSync } from 'node:child_process';
import { join } from 'node:path';

import type { EngineUse, ProcessEntry } from './gpu-check.ts';

import { describeBlockers, describeBusy, findBlockers, isBusy, median, parseEngineUse, parseGpuSample, parseTasklist } from './gpu-check.ts';

// The idle check of the bench, copied from CorniSand's bench/bench.ts: the RTX 4080 is idle and no blocking program runs.

const SAMPLE_COUNT = 8;
const SAMPLE_INTERVAL_MS = 250;

// A run that must not happen or whose numbers are void: printed without a stack trace, exit code 1.
export class Refusal extends Error {}

export const sleep = async (ms: number): Promise<void> => new Promise(done => setTimeout(done, ms));

export interface GpuReading {
  name: string;
  driver: string;
  utilizations: number[];
}

// About 2 s of nvidia-smi samples. Only the RTX 4080's load is checked, so a machine without nvidia-smi refuses.
export async function sampleGpu(): Promise<GpuReading> {
  const utilizations: number[] = [];
  let last: ReturnType<typeof parseGpuSample> | undefined;
  for (let i = 0; i < SAMPLE_COUNT; i++) {
    let output: string;
    try {
      output = execFileSync('nvidia-smi', ['--query-gpu=utilization.gpu,driver_version,name', '--format=csv,noheader,nounits'], { encoding: 'utf8', timeout: 10_000 });
    }
    catch (error) {
      throw new Refusal(`nvidia-smi did not answer (${(error as Error).message}); only RTX 4080 numbers count, so the bench does not run here.`);
    }
    // One line per GPU; the NVIDIA card is the only one nvidia-smi lists.
    last = parseGpuSample(output.split(/\r?\n/)[0] ?? '');
    utilizations.push(last.utilization);
    if (i < SAMPLE_COUNT - 1)
      await sleep(SAMPLE_INTERVAL_MS);
  }
  return { driver: last!.driver, name: last!.name, utilizations };
}

// Best effort: the processes using the 3D engine, from the Windows GPU counters; empty when they do not answer.
function engineUse(): EngineUse[] {
  try {
    const output = execFileSync('pwsh', ['-NoProfile', '-NonInteractive', '-File', join(import.meta.dirname, 'gpu-engines.ps1')], { encoding: 'utf8', timeout: 20_000 });
    return parseEngineUse(output);
  }
  catch {
    return [];
  }
}

// The running programs the bench refuses to run beside. Not best effort: a check that cannot run refuses, as nvidia-smi does.
function runningBlockers(): ProcessEntry[] {
  let output: string;
  try {
    output = execFileSync('tasklist', ['/FO', 'CSV', '/NH'], { encoding: 'utf8', timeout: 20_000 });
  }
  catch (error) {
    throw new Refusal(`tasklist did not answer (${(error as Error).message}), so the bench cannot tell whether Wallpaper Engine runs.`);
  }
  return findBlockers(parseTasklist(output));
}

// What keeps a reading from counting as idle, named, or undefined when it is idle.
export function busyReason(reading: GpuReading): string | undefined {
  const blockers = runningBlockers();
  if (blockers.length > 0)
    return describeBlockers(blockers);
  if (isBusy(reading.utilizations))
    return describeBusy(reading.utilizations, engineUse());
  return undefined;
}

// The idle reading (median utilization), or a refusal that names the load.
export async function requireIdle(): Promise<GpuReading & { idle: number }> {
  const reading = await sampleGpu();
  const reason = busyReason(reading);
  if (reason !== undefined)
    throw new Refusal(`${reason}\nClose what uses the GPU and run it again.`);
  return { ...reading, idle: median(reading.utilizations) };
}
