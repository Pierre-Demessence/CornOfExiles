import { worldToScreen } from '@pierre/ecs/modules/camera-3d';
import { describe, expect, it } from 'vitest';

import { readCamera, restView } from '@/world/camera-rig';
import { FieldDef } from '@/world/components';
import { FIELD_SHARE } from '@/world/fields';
import { createSpikeWorld } from '@/world/world';

import { measureFields } from './fields';
import { FIELD_LIFT_M, FieldMeter, OUTLINE_POINTS, polygonArea, radiusForShare } from './share';

describe('the screen share of a field', () => {
  it('measures a polygon\'s area whichever way it winds', () => {
    expect(polygonArea([0, 4, 4, 0], [0, 0, 3, 3])).toBe(12);
    expect(polygonArea([0, 0, 4, 4], [0, 3, 3, 0])).toBe(12);
  });

  it('grows with the radius, and the radius found for a share gives that share', () => {
    const view = restView(3840, 2160);
    const meter = new FieldMeter();
    meter.setView(view);
    const small = meter.measure(0, 0, 2).share;
    const big = meter.measure(0, 0, 4).share;
    expect(big).toBeGreaterThan(small * 3);
    const radius = radiusForShare(view, 0, 0, 0.2);
    const cover = meter.measure(0, 0, radius);
    expect(cover.share).toBeCloseTo(0.2, 6);
    expect(cover.onScreen).toBe(true);
    // A disc far too big for the screen reaches past its edges.
    expect(meter.measure(0, 0, radius * 3).onScreen).toBe(false);
  });

  it('projects the outline where the engine\'s worldToScreen puts it', () => {
    const view = restView(3840, 2160);
    const meter = new FieldMeter();
    meter.setView(view);
    meter.measure(3, -2, 5);
    for (let i = 0; i < OUTLINE_POINTS; i++) {
      const angle = (i / OUTLINE_POINTS) * Math.PI * 2;
      const point = worldToScreen({ x: 3 + Math.cos(angle) * 5, y: FIELD_LIFT_M, z: -2 + Math.sin(angle) * 5 }, view.lens, view.pose)!;
      expect(meter.xs[i]).toBeCloseTo(point.x, 6);
      expect(meter.ys[i]).toBeCloseTo(point.y, 6);
    }
  });
});

describe('the five spell fields (AC5)', () => {
  it.each([[3840, 2160], [480, 270], [1920, 1080]])('each covers 20% of a %i x %i screen, wholly on it, and overlaps another', (width, height) => {
    const spike = createSpikeWorld(width, height, { crowd: 0, effects: true, items: false, seed: 1 });
    expect(spike.fields).toHaveLength(5);
    const meter = new FieldMeter();
    meter.setView(restView(width, height));
    const discs = spike.fields.map((id) => {
      const field = spike.world.getStore(FieldDef).get(id)!;
      return { radius: field.radius, x: field.offsetX, z: field.offsetZ };
    });
    for (const disc of discs) {
      const cover = meter.measure(disc.x, disc.z, disc.radius);
      expect(cover.share).toBeCloseTo(FIELD_SHARE, 5);
      expect(cover.onScreen).toBe(true);
      const others = discs.filter(other => other !== disc && Math.hypot(other.x - disc.x, other.z - disc.z) < other.radius + disc.radius);
      expect(others.length).toBeGreaterThan(0);
    }
  });

  it('keeps every field\'s share and its place on screen as the camera follows the target, whatever the frame time', () => {
    const spike = createSpikeWorld(3840, 2160, { crowd: 0, effects: true, items: false, seed: 1 });
    const meter = new FieldMeter();
    const cover = { largest: 0, onScreen: true, smallest: 0 };
    let smallest = Infinity;
    let largest = 0;
    for (let frame = 0; frame < 600; frame++) {
      spike.scheduler.run({ dtMs: 6 + ((frame * 37) % 45), world: spike.world });
      measureFields(spike.world, readCamera(spike.world, spike.camera), meter, cover);
      expect(cover.onScreen).toBe(true);
      smallest = Math.min(smallest, cover.smallest);
      largest = Math.max(largest, cover.largest);
    }
    expect(smallest).toBeGreaterThan(0.199);
    expect(largest).toBeLessThan(0.201);
  });
});
