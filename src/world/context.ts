import type { EcsWorld } from '@pierre/ecs';

/** What every system of the spike world reads: the step in milliseconds (already capped by the page) and the world. */
export interface TickContext {
  dtMs: number;
  world: EcsWorld;
}
