/** Independent random streams of one seed, so a switch (the crowd count, labels) never shifts another stream. */
export const STREAM_ENEMY_SPAWN = 1;
export const STREAM_ENEMY_ATTACK = 2;
export const STREAM_ENEMY_HIT = 3;
export const STREAM_ITEM_SPOT = 4;
export const STREAM_ITEM_NAME = 5;

/** Mixes a seed with a stream and up to two indices into a 32-bit seed for `makeSeededRng` (murmur3's finalizer, per part). */
export function mixSeed(seed: number, stream: number, a = 0, b = 0): number {
  let h = seed >>> 0;
  for (const part of [stream, a, b]) {
    h ^= Math.imul(part + 0x9E3779B9, 0x85EBCA6B);
    h = Math.imul(h ^ (h >>> 16), 0x85EBCA6B);
    h = Math.imul(h ^ (h >>> 13), 0xC2B2AE35);
    h ^= h >>> 16;
  }
  return h >>> 0;
}
