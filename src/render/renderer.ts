import { WebGPURenderer } from 'three/webgpu';

import type { Chip } from '@/spike/result';

import { SpikeFailure } from '@/spike/failure';

import { backendProblem } from './backend';

/** The drawing buffer, scaled by CSS to the window. */
export const BUFFER_WIDTH = 3840;
export const BUFFER_HEIGHT = 2160;

export interface RendererHandle {
  chip: Chip;
  renderer: WebGPURenderer;
  /** Whether the device offers `timestamp-query`: without it a frame has no GPU time. */
  timestampQuery: boolean;
}

// The WebGPU types are not installed; only what the page reads from the device is named.
interface AdapterInfoLike {
  architecture?: string;
  description?: string;
  device?: string;
  vendor?: string;
}

interface DeviceLike {
  adapterInfo?: AdapterInfoLike;
  features?: { has: (name: string) => boolean };
}

interface BackendLike {
  compatibilityMode?: boolean | null;
  device?: DeviceLike;
  isWebGPUBackend?: boolean;
}

/**
 * WebGPU only, MSAA 4x, a fixed drawing buffer at pixel ratio 1. Rejects with a `SpikeFailure` when
 * WebGPU is missing, falls back to WebGL 2 or runs in compatibility mode.
 */
export interface RendererOptions {
  height?: number;
  /** Records GPU time per pass. Off unless the run reads it: the queries cost a little. */
  trackTimestamp?: boolean;
  width?: number;
}

export async function createRenderer(canvas: HTMLCanvasElement, options: RendererOptions = {}): Promise<RendererHandle> {
  const { height = BUFFER_HEIGHT, trackTimestamp = false, width = BUFFER_WIDTH } = options;
  const renderer = new WebGPURenderer({ antialias: true, canvas, samples: 4, trackTimestamp });
  try {
    await renderer.init();
  }
  catch (error) {
    void renderer.dispose();
    throw new SpikeFailure('init-failed', `The renderer did not start: ${error instanceof Error ? error.message : String(error)}`);
  }
  const backend = renderer.backend as BackendLike;
  const problem = backendProblem({ compatibilityMode: backend.compatibilityMode === true, isWebGPU: backend.isWebGPUBackend === true });
  if (problem) {
    void renderer.dispose();
    throw new SpikeFailure(problem.code, problem.message);
  }
  // Only enemies cast shadows; the ground receives them.
  renderer.shadowMap.enabled = true;
  renderer.setPixelRatio(1);
  renderer.setSize(width, height, false);
  const device = backend.device;
  const info = device?.adapterInfo ?? {};
  return {
    chip: {
      architecture: info.architecture ?? '',
      description: info.description ?? '',
      device: info.device ?? '',
      vendor: info.vendor ?? '',
    },
    renderer,
    timestampQuery: device?.features?.has('timestamp-query') === true,
  };
}
