import type { ComponentDef, TagDef } from '@pierre/ecs';

import { simpleComponent } from '@pierre/ecs';

// Component and tag names share the save namespace, so each carries the spike's prefix where a bare name could clash.

export const EnemyTag: TagDef = { name: 'spikeEnemy' };
export const TargetTag: TagDef = { name: 'spikeTarget' };
export const CameraTag: TagDef = { name: 'spikeCamera' };

/** The script and the push-apart radius of one enemy; its pose is in `Pose`. */
export interface Enemy {
  /** Attacks played so far; with the seed, it fixes when the next one starts. */
  attackCount: number;
  /** World time, in seconds, at which the next attack starts. */
  attackAt: number;
  /** Where the enemy stood when the frame began, to measure the distance it walked. */
  fromX: number;
  fromZ: number;
  hitCount: number;
  /** World time, in seconds, at which the next hit starts. */
  hitAt: number;
  /** The enemy's place in the crowd; with the seed, it fixes the enemy's spawn and script. */
  index: number;
  /** Index into `ENEMY_KINDS`. */
  kind: number;
  /** Footprint radius in metres: the kind's radius times the enemy's scale. */
  radius: number;
}

export const EnemyDef: ComponentDef<Enemy> = simpleComponent<Enemy>('spikeEnemy', {
  attackAt: 'number',
  attackCount: 'number',
  fromX: 'number',
  fromZ: 'number',
  hitAt: 'number',
  hitCount: 'number',
  index: 'number',
  kind: 'number',
  radius: 'number',
});

/**
 * What an enemy's pose follows from, with its `Position3D` (x and z): eight values in all. `attackTime` and `hitTime`
 * are seconds since the attack or the hit began, and -1 when none plays.
 */
export interface Pose {
  /** Seconds into the playing attack (0.8 s long), or -1. */
  attackTime: number;
  /** Heading about +Y in radians; the model's front is +Z, so it faces (sin f, cos f) in (x, z). */
  facing: number;
  /** How much of the walk shows, 0 (standing) to 1 (full speed). */
  gaitWeight: number;
  /** Gait cycles walked so far; advances with the distance walked. */
  gaitPhase: number;
  /** Seconds into the playing hit (0.4 s long), or -1. */
  hitTime: number;
  /** The enemy's seeded scale, within 8% of 1. */
  scale: number;
}

export const PoseDef: ComponentDef<Pose> = simpleComponent<Pose>('spikePose', {
  attackTime: 'number',
  facing: 'number',
  gaitPhase: 'number',
  gaitWeight: 'number',
  hitTime: 'number',
  scale: 'number',
});

/** An item on the ground: its spot is the entity's `Position3D`, its text what the label shows. */
export interface Item {
  name: string;
}

export const ItemDef: ComponentDef<Item> = simpleComponent<Item>('spikeItem', { name: 'string' });

/**
 * A spell field: a disc on the ground that keeps its offset from the target. Its spot is the entity's `Position3D`;
 * its look follows from `kind`.
 */
export interface Field {
  /** Index into the fields' looks: fire, frost, arcane, poison, storm. */
  kind: number;
  /** Metres from the target, set once. */
  offsetX: number;
  offsetZ: number;
  /** Metres, set once so the field covers its share of the screen. */
  radius: number;
}

export const FieldDef: ComponentDef<Field> = simpleComponent<Field>('spikeField', {
  kind: 'number',
  offsetX: 'number',
  offsetZ: 'number',
  radius: 'number',
});

/** How far the target has walked along its figure-eight, in metres. */
export interface PathWalker {
  distance: number;
}

export const PathWalkerDef: ComponentDef<PathWalker> = simpleComponent<PathWalker>('spikePathWalker', { distance: 'number' });

/** The world's clock, in seconds of stepped time: what the attack and hit times are measured against. */
export interface Clock {
  seconds: number;
  /** The page's `?seed=`, kept here so a system can draw from an enemy's own stream. */
  seed: number;
}

export const ClockDef: ComponentDef<Clock> = simpleComponent<Clock>('spikeClock', { seconds: 'number', seed: 'number' });
