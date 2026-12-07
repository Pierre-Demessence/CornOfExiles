import { describe, expect, it } from 'vitest';

import { backendProblem } from './backend';

describe('backendProblem', () => {
  it('accepts a WebGPU device with core features', () => {
    expect(backendProblem({ compatibilityMode: false, isWebGPU: true })).toBeUndefined();
  });

  it('rejects the WebGL 2 fallback', () => {
    expect(backendProblem({ compatibilityMode: false, isWebGPU: false })?.code).toBe('webgl-fallback');
  });

  it('rejects a compatibility-mode device, where Three.js turns MSAA off', () => {
    const problem = backendProblem({ compatibilityMode: true, isWebGPU: true });
    expect(problem?.code).toBe('compat-mode');
    expect(problem?.message).toContain('MSAA');
  });

  it('names the fallback first when both apply', () => {
    expect(backendProblem({ compatibilityMode: true, isWebGPU: false })?.code).toBe('webgl-fallback');
  });
});
