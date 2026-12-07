import type { WebGPURenderer } from 'three/webgpu';

import { Position3DDef } from '@pierre/ecs/modules/transform-3d';
import { Color, PerspectiveCamera, Scene } from 'three/webgpu';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import type { Frame } from '@/test/read-back';
import type { SpikeWorld } from '@/world/world';

import { syncThreeCamera } from '@/render/camera';
import { createGround } from '@/render/ground';
import { createRenderer } from '@/render/renderer';
import { createSun } from '@/render/sun';
import { readFrame } from '@/test/read-back';
import { readCamera } from '@/world/camera-rig';
import { PoseDef } from '@/world/components';
import { createSpikeWorld } from '@/world/world';

import { kindCounts } from './pack';
import { CrowdPass } from './pass';

// AC8: the `cpu` and the `gpu` way draw the same frame of the same world. Both crowds are in one scene, fed from the
// same world each frame, and shown one at a time. The world steps by fixed frame times, so it is the same on every run.

const SIZE = 512;
const FRAME_MS = 1000 / 60;
/** A pixel differs when one of its channels differs by more than this, out of 255. */
const PIXEL_TOLERANCE = 8;
/** At most this share of the pixels may differ. */
const MAX_DIFFERING = 0.005;
/** Seconds into the run at which the frames are compared: the crowd closing in, then pressed around the target. */
const CHECKS_S = [1, 3, 6, 10];
/** An enemy counts as walking from this gait weight on (the crowd's creep, as `world.test.ts` counts it). */
const WALKING = 0.15;

let canvas: HTMLCanvasElement;
let renderer: WebGPURenderer;

beforeAll(async () => {
  canvas = document.createElement('canvas');
  document.body.append(canvas);
  renderer = (await createRenderer(canvas, { height: SIZE, width: SIZE })).renderer;
});

afterAll(() => {
  void renderer.dispose();
  canvas.remove();
});

/** The share of pixels where a channel differs by more than `PIXEL_TOLERANCE`. */
function differingShare(a: Frame, b: Frame): number {
  let differing = 0;
  for (let pixel = 0; pixel < a.width * a.height; pixel++) {
    const at = pixel * 4;
    for (let channel = 0; channel < 3; channel++) {
      if (Math.abs(a.pixels[at + channel]! - b.pixels[at + channel]!) > PIXEL_TOLERANCE) {
        differing++;
        break;
      }
    }
  }
  return differing / (a.width * a.height);
}

/** How many enemies walk, attack and take a hit right now. */
function motionCounts(spike: SpikeWorld): { attacking: number; hit: number; walking: number } {
  const poses = spike.world.getStore(PoseDef);
  const counts = { attacking: 0, hit: 0, walking: 0 };
  for (const id of spike.enemies) {
    const pose = poses.get(id)!;
    counts.walking += pose.gaitWeight >= WALKING ? 1 : 0;
    counts.attacking += pose.attackTime >= 0 ? 1 : 0;
    counts.hit += pose.hitTime >= 0 ? 1 : 0;
  }
  return counts;
}

describe('the two ways to animate (AC8)', () => {
  it('draw the same frame of the same world while enemies walk, attack and take hits', async () => {
    const spike = createSpikeWorld(1920, 1080, { crowd: 300, effects: false, items: false, seed: 1 });
    const scene = new Scene();
    scene.background = new Color('#101216');
    const sun = createSun();
    const cpu = new CrowdPass(kindCounts(300), 'cpu');
    const gpu = new CrowdPass(kindCounts(300), 'gpu');
    scene.add(createGround(), sun.light, sun.light.target, sun.fill, ...cpu.meshes, ...gpu.meshes);
    const camera = new PerspectiveCamera();
    const show = (shown: CrowdPass | null): void => {
      for (const pass of [cpu, gpu]) {
        for (const mesh of pass.meshes)
          mesh.visible = pass === shown;
      }
    };

    try {
      let elapsedMs = 0;
      for (const checkS of CHECKS_S) {
        while (elapsedMs < checkS * 1000 - 1e-6) {
          spike.scheduler.run({ dtMs: FRAME_MS, world: spike.world });
          elapsedMs += FRAME_MS;
        }
        const counts = motionCounts(spike);
        expect(counts.walking, `walking at ${checkS} s`).toBeGreaterThan(0);
        expect(counts.attacking, `attacking at ${checkS} s`).toBeGreaterThan(0);
        expect(counts.hit, `hit at ${checkS} s`).toBeGreaterThan(0);

        const target = spike.world.getStore(Position3DDef).get(spike.target)!;
        sun.follow(target.x, target.y, target.z);
        syncThreeCamera(readCamera(spike.world, spike.camera), camera);
        cpu.update(spike.world);
        gpu.update(spike.world);

        show(null);
        const bare = await readFrame(renderer, scene, camera, SIZE);
        show(cpu);
        const cpuFrame = await readFrame(renderer, scene, camera, SIZE);
        show(gpu);
        const gpuFrame = await readFrame(renderer, scene, camera, SIZE);

        // The crowd is drawn: a good share of the frame is enemies and their shadows.
        expect(differingShare(bare, cpuFrame), `crowd's share at ${checkS} s`).toBeGreaterThan(0.02);
        expect(differingShare(cpuFrame, gpuFrame), `ways differing at ${checkS} s`).toBeLessThanOrEqual(MAX_DIFFERING);
      }
    }
    finally {
      cpu.dispose();
      gpu.dispose();
    }
  });
});
