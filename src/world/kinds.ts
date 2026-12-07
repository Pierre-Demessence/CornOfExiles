/** The three enemy kinds. The index of a kind is what the `Enemy` component stores. */
export const KIND_SKELETON = 0;
export const KIND_SPIDER = 1;
export const KIND_GOLEM = 2;

export interface EnemyKind {
  name: string;
  /** Height of the figure at scale 1 standing at rest, in metres (the top of its built shapes): its centre is at half. */
  height: number;
  /** Metres from the target at which the enemy stops walking and stands (melee reach, beyond its own radius). */
  reach: number;
  /** Footprint radius at scale 1, in metres: what the push-apart keeps clear. */
  radius: number;
  /** Walking speed, in metres per second; all stay under the target's 4 m/s. */
  speed: number;
  /** Metres walked per gait cycle, so feet do not slide. */
  stride: number;
}

export const ENEMY_KINDS: readonly EnemyKind[] = [
  { name: 'Skeleton warrior', height: 1.95, radius: 0.4, reach: 0.9, speed: 3, stride: 1.4 },
  { name: 'Cave spider', height: 0.69, radius: 0.7, reach: 0.9, speed: 3.6, stride: 1 },
  { name: 'Stone golem', height: 2.6, radius: 0.9, reach: 0.9, speed: 2, stride: 1.8 },
];

/** Every enemy gets a seeded scale within this share of 1. */
export const SCALE_SPREAD = 0.08;

/** The enemy kind of the `index`-th enemy: kinds alternate, so any crowd count keeps the kinds even. */
export function kindOfIndex(index: number): number {
  return index % ENEMY_KINDS.length;
}
