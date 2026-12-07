import { describe, expect, it } from 'vitest';

import {
  describeBlockers,
  describeBusy,
  findBlockers,
  isBusy,
  median,
  parseEngineUse,
  parseGpuSample,
  parseTasklist,
} from './gpu-check.ts';

// Copied from CorniSand's tests/bench-log.test.ts, the "GPU check" block.
describe('gPU check', () => {
  it('parses an nvidia-smi line', () => {
    expect(parseGpuSample('63, 621.01, NVIDIA GeForce RTX 4080')).toEqual({
      driver: '621.01',
      name: 'NVIDIA GeForce RTX 4080',
      utilization: 63,
    });
  });

  it('rejects output that is not a sample', () => {
    expect(() => parseGpuSample('No devices were found')).toThrow(/Unexpected nvidia-smi output/);
  });

  it('takes the median, so one spike among idle samples does not make the GPU busy', () => {
    expect(median([5, 1, 3])).toBe(3);
    expect(median([1, 2, 3, 4])).toBe(2.5);
    expect(isBusy([2, 3, 2, 90, 3, 2, 3, 2])).toBe(false);
    expect(isBusy([80, 79, 81, 3, 82])).toBe(true);
  });

  it('is busy only above the idle maximum', () => {
    expect(isBusy([20, 20, 20])).toBe(false);
    expect(isBusy([21, 21, 21])).toBe(true);
    expect(isBusy([4, 4, 4], 3)).toBe(true);
  });

  it('passes Chrome and Discord with their bursts and refuses a game', () => {
    expect(isBusy([2, 2, 13, 2, 8, 2, 2, 2])).toBe(false);
    expect(isBusy([62, 80, 71, 66, 75, 60, 78, 70])).toBe(true);
  });

  it('finds Wallpaper Engine among the running processes, whatever their case', () => {
    const output = [
      '"System Idle Process","0","Services","0","8 Ko"',
      '"chrome.exe","9120","Console","1","210 400 Ko"',
      '"wallpaper64.exe","5512","Console","1","98 112 Ko"',
      '"Wallpaper32.EXE","5513","Console","1","40 000 Ko"',
      '"wallpaper_engine.exe","5514","Console","1","1 000 Ko"',
      'INFO: not a process line',
      '',
    ].join('\r\n');
    const processes = parseTasklist(output);
    expect(processes).toContainEqual({ name: 'chrome', pid: 9120 });
    expect(processes).toHaveLength(5);
    expect(findBlockers(processes)).toHaveLength(2);
    expect(findBlockers(processes)).toEqual(expect.arrayContaining([
      { name: 'wallpaper64', pid: 5512 },
      { name: 'Wallpaper32', pid: 5513 },
    ]));
    expect(findBlockers(parseTasklist('"chrome.exe","9120","Console","1","210 400 Ko"'))).toEqual([]);
  });

  it('names the blocking program in the refusal', () => {
    const text = describeBlockers([{ name: 'wallpaper64', pid: 5512 }]);
    expect(text).toContain('Wallpaper Engine (wallpaper64, pid 5512)');
  });

  it('sums a process\'s 3D engines and lists the busiest first', () => {
    const output = [
      'pid_4120_luid_0x00000000_0x0000B1C2_phys_0_eng_0_engtype_3D\t40.2\tenshrouded',
      'pid_4120_luid_0x00000000_0x0000B1C2_phys_0_eng_1_engtype_3D\t27.1\tenshrouded',
      'pid_1180_luid_0x00000000_0x0000B1C2_phys_0_eng_0_engtype_3D\t3.4\tdwm',
      'pid_77_luid_0x00000000_0x0000B1C2_phys_0_eng_0_engtype_3D\t0.2\tidle-tool',
      'not a counter line',
      '',
    ].join('\r\n');
    expect(parseEngineUse(output)).toEqual([
      { name: 'enshrouded', percent: 67, pid: 4120 },
      { name: 'dwm', percent: 3, pid: 1180 },
    ]);
  });

  it('names the utilization and the processes when busy', () => {
    const text = describeBusy([80, 79, 81], [{ name: 'enshrouded', percent: 67, pid: 4120 }]);
    expect(text).toContain('80 %');
    expect(text).toContain('enshrouded (pid 4120): 67 %');
    expect(describeBusy([80], [])).not.toContain('3D engine');
  });
});
