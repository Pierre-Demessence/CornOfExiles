import type { AnimationFrameTickSourceOptions } from '@pierre/ecs/modules/tick';
import type { WebGPURenderer } from 'three/webgpu';

/**
 * The frame scheduler for the engine's `AnimationFrameTickSource`, running on Three.js's own animation loop.
 *
 * Only that loop advances Three.js's node frame (the sun's direction, per-frame node updates and the frame id GPU
 * timestamps are keyed by) and resets `renderer.info`. The engine's tick source stays the driver: each of its
 * requests is answered by the next frame of Three.js's loop, with the same animation-frame timestamp.
 */
export function threeFrameScheduler(renderer: WebGPURenderer): Required<AnimationFrameTickSourceOptions> {
  let pending: FrameRequestCallback | null = null;
  let running = false;
  return {
    cancelRaf: () => {
      pending = null;
      running = false;
      void renderer.setAnimationLoop(null);
    },
    raf: (callback) => {
      pending = callback;
      if (!running) {
        running = true;
        void renderer.setAnimationLoop((time?: number) => {
          // Three.js calls the loop once at once, with no timestamp, from inside setAnimationLoop: before the tick
          // source has stored its handle, so answering it would end the tick source's loop.
          if (time === undefined)
            return;
          const next = pending;
          pending = null;
          next?.(time);
        });
      }
      return 1;
    },
  };
}
