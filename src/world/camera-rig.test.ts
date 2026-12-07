import { describe, expect, it } from 'vitest';

import { groundFootprint, halfWidthAt } from './camera-rig';
import { stableArea } from './spawn';

describe('groundFootprint', () => {
  it('is a trapezoid around the target: wider at the screen\'s top, which is further away', () => {
    const footprint = groundFootprint(16 / 9);
    expect(footprint.farZ).toBeLessThan(0);
    expect(footprint.nearZ).toBeGreaterThan(0);
    expect(footprint.farHalfWidth).toBeGreaterThan(footprint.nearHalfWidth);
    expect(halfWidthAt(footprint, footprint.farZ)).toBeCloseTo(footprint.farHalfWidth, 9);
    expect(halfWidthAt(footprint, footprint.nearZ)).toBeCloseTo(footprint.nearHalfWidth, 9);
    expect(halfWidthAt(footprint, footprint.nearZ + 1)).toBe(0);
  });

  it('holds the path and a margin all round in the stable area, so items never leave the screen', () => {
    const footprint = groundFootprint(16 / 9);
    const area = stableArea(16 / 9, 1);
    for (const z of [area.z0, area.z1]) {
      for (const shift of [-2, 2]) {
        for (const x of [area.x0, area.x1]) {
          for (const shiftX of [-4, 4])
            expect(Math.abs(x - shiftX)).toBeLessThan(halfWidthAt(footprint, z - shift));
        }
      }
    }
  });
});
