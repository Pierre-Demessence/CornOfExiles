import { describe, expect, it } from 'vitest';

import { PATH_HALF_X, PATH_HALF_Z, PATH_LENGTH, pathAt, TARGET_SPEED } from './path';

describe('the target\'s figure-eight', () => {
  it('is closed: a full loop ends where it began', () => {
    const start = pathAt(0);
    const end = pathAt(PATH_LENGTH);
    expect(end.x).toBeCloseTo(start.x, 6);
    expect(end.z).toBeCloseTo(start.z, 6);
  });

  it('is about 8 m across and 4 m deep, and crosses itself at the origin', () => {
    let minX = Infinity;
    let maxX = -Infinity;
    let minZ = Infinity;
    let maxZ = -Infinity;
    for (let i = 0; i < 2000; i++) {
      const { x, z } = pathAt(PATH_LENGTH * i / 2000);
      minX = Math.min(minX, x);
      maxX = Math.max(maxX, x);
      minZ = Math.min(minZ, z);
      maxZ = Math.max(maxZ, z);
    }
    expect(maxX - minX).toBeCloseTo(PATH_HALF_X * 2, 1);
    expect(maxZ - minZ).toBeCloseTo(PATH_HALF_Z * 2, 1);
    expect(pathAt(0)).toMatchObject({ x: 0, z: 0 });
  });

  it('is walked at a constant speed: equal distances are equal steps', () => {
    const steps = 500;
    const stepM = PATH_LENGTH / steps;
    let previous = pathAt(0);
    for (let i = 1; i <= steps; i++) {
      const next = pathAt(i * stepM);
      const moved = Math.hypot(next.x - previous.x, next.z - previous.z);
      expect(moved).toBeGreaterThan(stepM * 0.9);
      expect(moved).toBeLessThanOrEqual(stepM * 1.0001);
      previous = { ...next };
    }
    expect(TARGET_SPEED).toBe(4);
  });

  it('gives a unit direction and wraps any distance', () => {
    const a = { ...pathAt(3.3) };
    expect(Math.hypot(a.dirX, a.dirZ)).toBeCloseTo(1, 9);
    expect(pathAt(3.3 + PATH_LENGTH * 3).x).toBeCloseTo(a.x, 6);
    expect(pathAt(3.3 - PATH_LENGTH).z).toBeCloseTo(a.z, 6);
  });
});
