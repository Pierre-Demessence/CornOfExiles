import { describe, expect, it } from 'vitest';

import { mixSeed } from './seed';

describe('mixSeed', () => {
  it('is the same for the same parts and differs for a different seed, stream or index', () => {
    const base = mixSeed(1, 2, 3, 4);
    expect(mixSeed(1, 2, 3, 4)).toBe(base);
    expect(mixSeed(2, 2, 3, 4)).not.toBe(base);
    expect(mixSeed(1, 3, 3, 4)).not.toBe(base);
    expect(mixSeed(1, 2, 4, 4)).not.toBe(base);
    expect(mixSeed(1, 2, 3, 5)).not.toBe(base);
  });
});
