import { orbitPose, worldToScreen } from '@pierre/ecs/modules/camera-3d';
import { describe, expect, it } from 'vitest';

import { CAMERA_DISTANCE_M, CAMERA_PITCH_DEG, groundAt, groundDepth, groundFootprint, halfWidthAt, restView, ScreenProjector } from './camera-rig';
import { PATH_HALF_X, PATH_HALF_Z } from './path';
import { areaHalfWidth, stableArea } from './spawn';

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

  it('gives the depth of a ground point as the engine projects it', () => {
    const view = restView(3840, 2160);
    for (const z of [-20, 0, 12])
      expect(groundDepth(z)).toBeCloseTo(worldToScreen({ x: 3, y: 0, z }, view.lens, view.pose)!.depth, 6);
  });

  it('places the ground point under a screen point where the projection puts it back', () => {
    const view = restView(3840, 2160);
    const ground = groundAt(view, 1000, 700);
    const back = worldToScreen({ x: ground.x, y: 0, z: ground.z }, view.lens, view.pose)!;
    expect(back.x).toBeCloseTo(1000, 6);
    expect(back.y).toBeCloseTo(700, 6);
  });
});

describe('screenProjector', () => {
  it('projects like the engine\'s worldToScreen, and refuses points behind the camera', () => {
    const rest = restView(3840, 2160);
    const view = { lens: rest.lens, pose: orbitPose({ x: 7, y: 0, z: -4 }, 0.3, -(CAMERA_PITCH_DEG * Math.PI) / 180, CAMERA_DISTANCE_M) };
    const projector = new ScreenProjector();
    projector.set(view);
    for (const p of [{ x: 7, y: 0, z: -4 }, { x: -12, y: 0.9, z: 9 }, { x: 30, y: 2.6, z: -25 }, { x: 0, y: 0.5, z: 15 }]) {
      const expected = worldToScreen(p, view.lens, view.pose)!;
      expect(projector.project(p.x, p.y, p.z)).toBe(true);
      expect(projector.x).toBeCloseTo(expected.x, 6);
      expect(projector.y).toBeCloseTo(expected.y, 6);
      expect(projector.depth).toBeCloseTo(expected.depth, 6);
    }
    const behind = { x: view.pose.position.x, y: view.pose.position.y + 10, z: view.pose.position.z + 40 };
    expect(worldToScreen(behind, view.lens, view.pose)).toBeNull();
    expect(projector.project(behind.x, behind.y, behind.z)).toBe(false);
  });
});

describe('stableArea', () => {
  it('keeps its corners on screen, clear of the sides by the side margin, wherever the target is on its path', () => {
    const width = 3840;
    const height = 2160;
    const side = 240 / 2160;
    const view = restView(width, height);
    const area = stableArea(width, height, 1, side);
    expect(area.half0).toBeGreaterThan(area.half1);
    for (const z of [area.z0, area.z1]) {
      const half = areaHalfWidth(area, z);
      for (const x of [-half, half]) {
        for (const targetX of [-PATH_HALF_X, PATH_HALF_X]) {
          for (const targetZ of [-PATH_HALF_Z, PATH_HALF_Z]) {
            const point = worldToScreen({ x: x - targetX, y: 0, z: z - targetZ }, view.lens, view.pose)!;
            expect(point.x).toBeGreaterThanOrEqual(side * height - 1e-6);
            expect(point.x).toBeLessThanOrEqual(width - side * height + 1e-6);
            expect(point.y).toBeGreaterThan(0);
            expect(point.y).toBeLessThan(height);
          }
        }
      }
    }
  });
});
