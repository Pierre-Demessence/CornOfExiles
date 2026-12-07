import type { EntityId, SchedulableSystem } from '@pierre/ecs';

import { makeSeededRng } from '@pierre/ecs/modules/rng';

import type { TickContext } from './context';

import { columnStoreOf, slotIn } from './columns';
import { ClockDef, EnemyDef, EnemyTag, PoseDef } from './components';
import { mixSeed, STREAM_ENEMY_ATTACK, STREAM_ENEMY_HIT } from './seed';

/** An attack lasts this long, and the enemy stands still for it. */
export const ATTACK_S = 0.8;
/** A hit lasts this long; the enemy goes on walking. */
export const HIT_S = 0.4;
/** About how often an enemy attacks and takes a hit, in seconds. */
export const ATTACK_EVERY_S = 2.5;
export const HIT_EVERY_S = 3;
/** Each gap is the nominal one times a factor within this share of 1. */
const JITTER = 0.2;

/** When the enemy's first attack starts: somewhere in its first nominal gap. */
export function firstAttackAt(seed: number, index: number): number {
  return 0.1 + ATTACK_EVERY_S * makeSeededRng(mixSeed(seed, STREAM_ENEMY_ATTACK, index, 0))();
}

/** When the enemy's first hit starts: somewhere in its first nominal gap. */
export function firstHitAt(seed: number, index: number): number {
  return 0.1 + HIT_EVERY_S * makeSeededRng(mixSeed(seed, STREAM_ENEMY_HIT, index, 0))();
}

/** The gap after the `count`-th start of a script (1 for the first). */
export function gapAfter(seed: number, stream: number, index: number, count: number, every: number): number {
  return every * (1 - JITTER + 2 * JITTER * makeSeededRng(mixSeed(seed, stream, index, count))());
}

/**
 * Plays each enemy's attacks and hits at the times its seed fixed, whatever the frame times: a start is noticed on the
 * first frame at or after it, and the animation clock begins at the remainder.
 */
export function makeScriptSystem(clockId: EntityId): SchedulableSystem<TickContext> {
  return {
    name: 'enemy-script',
    runAfter: ['clock'],
    run(ctx) {
      const { world } = ctx;
      const dt = ctx.dtMs / 1000;
      const clock = world.getStore(ClockDef).get(clockId)!;
      const now = clock.seconds;
      const seed = clock.seed;
      const enemies = columnStoreOf(world, EnemyDef);
      const poses = columnStoreOf(world, PoseDef);
      const attackAt = enemies.column('attackAt');
      const attackCount = enemies.column('attackCount');
      const hitAt = enemies.column('hitAt');
      const hitCount = enemies.column('hitCount');
      const indexes = enemies.column('index');
      const attackTime = poses.column('attackTime');
      const hitTime = poses.column('hitTime');
      for (const id of world.getTag(EnemyTag)) {
        const e = slotIn(enemies, id);
        const p = slotIn(poses, id);
        const index = indexes[e]!;

        let attacking = attackTime[p]!;
        if (attacking >= 0) {
          attacking += dt;
          if (attacking >= ATTACK_S)
            attacking = -1;
        }
        if (attacking < 0 && now >= attackAt[e]!) {
          attacking = now - attackAt[e]!;
          const count = attackCount[e]! + 1;
          attackCount[e] = count;
          attackAt[e] = attackAt[e]! + gapAfter(seed, STREAM_ENEMY_ATTACK, index, count, ATTACK_EVERY_S);
        }
        attackTime[p] = attacking;

        let hit = hitTime[p]!;
        if (hit >= 0) {
          hit += dt;
          if (hit >= HIT_S)
            hit = -1;
        }
        if (hit < 0 && now >= hitAt[e]!) {
          hit = now - hitAt[e]!;
          const count = hitCount[e]! + 1;
          hitCount[e] = count;
          hitAt[e] = hitAt[e]! + gapAfter(seed, STREAM_ENEMY_HIT, index, count, HIT_EVERY_S);
        }
        hitTime[p] = hit;
      }
    },
  };
}
