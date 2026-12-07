import type { SpikeError } from '@/spike/result';

export interface BackendFacts {
  compatibilityMode: boolean;
  isWebGPU: boolean;
}

/** The error for a backend that is not a WebGPU device with core features, or `undefined` when it is one. */
export function backendProblem(facts: BackendFacts): SpikeError | undefined {
  if (!facts.isWebGPU)
    return { code: 'webgl-fallback', message: 'No WebGPU device: Three.js fell back to WebGL 2. This page needs WebGPU.' };
  if (facts.compatibilityMode)
    return { code: 'compat-mode', message: 'The WebGPU device is in compatibility mode (no core features), where Three.js turns MSAA off. This page needs a device with core features.' };
  return undefined;
}
