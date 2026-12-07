// The pure parts of the idle check, copied from CorniSand's bench/bench-log.ts and tested by gpu-check.test.ts. The check
// itself (sampling nvidia-smi, the process list and the GPU counters) is in idle.ts.

// The GPU counts as busy above this utilization (%), as the median of the samples: Chrome and Discord idle at 2 % with
// bursts up to 13 %, a game loads 60 to 80 %.
export const IDLE_MAX = 20;

// Programs the bench refuses to run beside, by lowercase process name whatever their load, with the name the refusal gives them.
// Wallpaper Engine loads the GPU about as much as Chrome and Discord do, so no threshold tells them apart, and the user
// closes it for a bench anyway.
export const BLOCKING_PROCESSES: Record<string, string> = { wallpaper32: 'Wallpaper Engine', wallpaper64: 'Wallpaper Engine' };

export interface GpuSample {
  name: string;
  driver: string;
  utilization: number;
}

export interface EngineUse {
  name: string;
  percent: number;
  pid: number;
}

export interface ProcessEntry {
  name: string;
  pid: number;
}

// One line of `nvidia-smi --query-gpu=utilization.gpu,driver_version,name --format=csv,noheader,nounits`.
export function parseGpuSample(line: string): GpuSample {
  const [utilization, driver, ...name] = line.split(',').map(part => part.trim());
  const value = Number(utilization);
  if (!Number.isFinite(value) || driver === undefined || driver === '' || name.length === 0)
    throw new Error(`Unexpected nvidia-smi output: "${line}"`);
  return { driver, name: name.join(', '), utilization: value };
}

export function median(values: number[]): number {
  if (values.length === 0)
    throw new Error('median of no values');
  const sorted = [...values].sort((a, b) => a - b);
  const mid = sorted.length >> 1;
  return sorted.length % 2 === 1 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
}

export function isBusy(utilizations: number[], idleMax = IDLE_MAX): boolean {
  return median(utilizations) > idleMax;
}

// Lines of `<counter instance>\t<percent>\t<process name>`, one per `engtype_3D` instance of the Windows GPU counters. The
// instance names start with `pid_<pid>_`. The result sums a process's engines, busiest first, without the idle ones.
export function parseEngineUse(output: string, minPercent = 1): EngineUse[] {
  const byPid = new Map<number, EngineUse>();
  for (const line of output.split(/\r?\n/)) {
    const [instance, percent, name] = line.split('\t');
    const pid = /^pid_(\d+)_/.exec(instance ?? '')?.[1];
    const value = Number(percent);
    if (pid === undefined || !Number.isFinite(value))
      continue;
    const use = byPid.get(Number(pid)) ?? { name: name?.trim() !== undefined && name.trim() !== '' ? name.trim() : `pid ${pid}`, percent: 0, pid: Number(pid) };
    use.percent += value;
    byPid.set(use.pid, use);
  }
  return [...byPid.values()]
    .filter(use => use.percent >= minPercent)
    .map(use => ({ ...use, percent: Math.round(use.percent) }))
    .sort((a, b) => b.percent - a.percent);
}

export function describeBusy(utilizations: number[], uses: EngineUse[]): string {
  const lines = [`The GPU is busy: ${Math.round(median(utilizations))} % utilization (samples ${utilizations.join(', ')}), idle is at most ${IDLE_MAX} %.`];
  if (uses.length > 0)
    lines.push('3D engine use by process:', ...uses.map(use => `  ${use.name} (pid ${use.pid}): ${use.percent} %`));
  return lines.join('\n');
}

// `tasklist /FO CSV /NH`: one `"<image>","<pid>",...` line per process. Names lose their `.exe`, as Get-Process gives them.
export function parseTasklist(output: string): ProcessEntry[] {
  const entries: ProcessEntry[] = [];
  for (const line of output.split(/\r?\n/)) {
    const match = /^"([^"]+)","(\d+)"/.exec(line);
    if (match)
      entries.push({ name: match[1]!.replace(/\.exe$/i, ''), pid: Number(match[2]) });
  }
  return entries;
}

export function findBlockers(processes: ProcessEntry[], blocking = BLOCKING_PROCESSES): ProcessEntry[] {
  const names = new Set(Object.keys(blocking).map(name => name.toLowerCase()));
  return processes.filter(entry => names.has(entry.name.toLowerCase()));
}

export function describeBlockers(blockers: ProcessEntry[], blocking = BLOCKING_PROCESSES): string {
  const label = (name: string): string => blocking[name.toLowerCase()] ?? name;
  return [
    'A program the bench does not run beside is open (whatever its GPU load):',
    ...blockers.map(entry => `  ${label(entry.name)} (${entry.name}, pid ${entry.pid})`),
  ].join('\n');
}
