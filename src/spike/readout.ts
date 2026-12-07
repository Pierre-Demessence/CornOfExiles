import { drawStatsOverlay, FrameStats } from '@pierre/ecs/modules/stats';

import type { Chip, Way } from './result';

export interface Readout {
  dispose: () => void;
  /** Draws the frame's speed readout, the chip and the way over the scene. */
  draw: (deltaMs: number) => void;
}

const TARGET_MS = 1000 / 60;

/** The engine's stats overlay on a 2D canvas the size of the window, over the scene. */
export function createReadout(canvas: HTMLCanvasElement, chip: Chip, way: Way, backend: string): Readout {
  const stats = new FrameStats({ historySize: 240, windowMs: 2000 });
  const ctx = canvas.getContext('2d');
  const resize = (): void => {
    const ratio = window.devicePixelRatio || 1;
    canvas.width = Math.round(window.innerWidth * ratio);
    canvas.height = Math.round(window.innerHeight * ratio);
  };
  resize();
  window.addEventListener('resize', resize);
  // Counters hold numbers only, so the backend, chip and way are a line of their own in the corner.
  const label = `${backend} | ${chip.vendor} ${chip.architecture} | way ${way}`;
  return {
    dispose: () => window.removeEventListener('resize', resize),
    draw: (deltaMs) => {
      if (!ctx)
        return;
      stats.sample(deltaMs);
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      const ratio = canvas.width / window.innerWidth;
      ctx.scale(ratio, ratio);
      drawStatsOverlay(ctx, stats, { targetMs: TARGET_MS });
      ctx.font = '11px ui-monospace, monospace';
      ctx.fillStyle = 'rgba(8, 12, 24, 0.72)';
      ctx.fillRect(8, window.innerHeight - 26, ctx.measureText(label).width + 12, 18);
      ctx.fillStyle = '#7fffd4';
      ctx.fillText(label, 14, window.innerHeight - 13);
    },
  };
}
