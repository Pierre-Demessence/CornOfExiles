import type { EcsWorld } from '@pierre/ecs';

import { Position3DDef } from '@pierre/ecs/modules/transform-3d';

import type { CameraView, ScreenProjector } from '@/world/camera-rig';

import { columnStoreOf } from '@/world/columns';
import { EnemyDef, EnemyTag, PoseDef } from '@/world/components';
import { ENEMY_KINDS } from '@/world/kinds';

// What a run keeps in view (AC5): through the measured phase, every enemy's centre and every label stay in view, and
// each spell field lies wholly on screen covering 20% of it, give or take a point. A run that breaks one does not count.

/** Each field covers this share of the screen, give or take `FIELD_SHARE_TOLERANCE`. */
export const FIELD_SHARE_TARGET = 0.2;
export const FIELD_SHARE_TOLERANCE = 0.01;

/** How many of each cost the run has on: 0 turns that check off. */
export interface ViewCosts {
  enemies: number;
  fields: number;
  labels: number;
}

/** One measured frame: what was in view, and the fields' smallest and largest share and whether all lay on screen. */
export interface ViewFrame {
  enemiesInView: number;
  fieldShareMax: number;
  fieldShareMin: number;
  fieldsOnScreen: boolean;
  labelsInView: number;
  /** How many labels got a new position written this frame: the DOM cost of the labels. */
  labelsMoved: number;
}

/** The worst of each through the measured frames, and the run's counts and reasons from it. */
export class ViewWatch {
  fewestEnemies = Infinity;
  fewestLabels = Infinity;
  fewestLabelsMoved = Infinity;
  fieldsOffScreenFrames = 0;
  frames = 0;
  labelsMovedSum = 0;
  largestShare = 0;
  smallestShare = Infinity;
  private readonly costs: ViewCosts;

  constructor(costs: ViewCosts) {
    this.costs = costs;
  }

  record(frame: ViewFrame): void {
    this.frames++;
    this.fewestEnemies = Math.min(this.fewestEnemies, frame.enemiesInView);
    this.fewestLabels = Math.min(this.fewestLabels, frame.labelsInView);
    this.fewestLabelsMoved = Math.min(this.fewestLabelsMoved, frame.labelsMoved);
    this.labelsMovedSum += frame.labelsMoved;
    if (this.costs.fields > 0) {
      this.smallestShare = Math.min(this.smallestShare, frame.fieldShareMin);
      this.largestShare = Math.max(this.largestShare, frame.fieldShareMax);
      if (!frame.fieldsOnScreen)
        this.fieldsOffScreenFrames++;
    }
  }

  /** The counts a result logs, by name, for each cost turned on; none of the worst values before a frame is measured. */
  counts(): Record<string, number> {
    const { costs } = this;
    const counts: Record<string, number> = { enemies: costs.enemies, fields: costs.fields, labels: costs.labels };
    if (this.frames === 0)
      return counts;
    if (costs.enemies > 0)
      counts.enemiesInViewMin = this.fewestEnemies;
    if (costs.labels > 0) {
      counts.labelsInViewMin = this.fewestLabels;
      counts.labelsMovedMin = this.fewestLabelsMoved;
      counts.labelsMovedAvg = this.labelsMovedSum / this.frames;
    }
    if (costs.fields > 0) {
      counts.fieldShareMin = this.smallestShare;
      counts.fieldShareMax = this.largestShare;
      counts.fieldsOffScreenFrames = this.fieldsOffScreenFrames;
    }
    return counts;
  }

  /** Why the run does not count, for each cost turned on whose view condition broke in a measured frame. */
  reasons(): string[] {
    const { costs } = this;
    const reasons: string[] = [];
    if (this.frames === 0)
      return reasons;
    if (costs.enemies > 0 && this.fewestEnemies < costs.enemies)
      reasons.push(`Only ${this.fewestEnemies} of ${costs.enemies} enemy centres were in view in the worst frame; every one must stay in view.`);
    if (costs.labels > 0 && this.fewestLabels < costs.labels)
      reasons.push(`Only ${this.fewestLabels} of ${costs.labels} labels lay wholly on screen in the worst frame; every one must.`);
    if (costs.fields > 0) {
      const lo = FIELD_SHARE_TARGET - FIELD_SHARE_TOLERANCE;
      const hi = FIELD_SHARE_TARGET + FIELD_SHARE_TOLERANCE;
      if (this.smallestShare < lo || this.largestShare > hi)
        reasons.push(`The spell fields covered ${percent(this.smallestShare)} to ${percent(this.largestShare)} of the screen; each must cover ${percent(lo)} to ${percent(hi)}.`);
      if (this.fieldsOffScreenFrames > 0)
        reasons.push(`A spell field reached past the screen's edge in ${this.fieldsOffScreenFrames} frames; each must lie wholly on screen.`);
    }
    return reasons;
  }
}

function percent(share: number): string {
  return `${(share * 100).toFixed(1)}%`;
}

const HALF_HEIGHTS = ENEMY_KINDS.map(kind => kind.height / 2);

/**
 * How many enemy centres `view` shows on its screen (AC5): the point above the enemy's spot at half its height (its
 * kind's height times its scale). `projector` is the caller's, reused across frames.
 */
export function enemiesInView(world: EcsWorld, view: CameraView, projector: ScreenProjector): number {
  projector.set(view);
  const width = view.lens.viewportW;
  const height = view.lens.viewportH;
  const positions = columnStoreOf(world, Position3DDef);
  const px = positions.column('x');
  const pz = positions.column('z');
  const enemies = columnStoreOf(world, EnemyDef);
  const kinds = enemies.column('kind');
  const poses = columnStoreOf(world, PoseDef);
  const scales = poses.column('scale');
  let count = 0;
  for (const id of world.getTag(EnemyTag)) {
    const slot = positions.slotOf(id);
    const enemySlot = enemies.slotOf(id);
    const poseSlot = poses.slotOf(id);
    if (slot === undefined || enemySlot === undefined || poseSlot === undefined)
      continue;
    const centreY = HALF_HEIGHTS[kinds[enemySlot]!]! * scales[poseSlot]!;
    if (!projector.project(px[slot]!, centreY, pz[slot]!))
      continue;
    if (projector.x >= 0 && projector.x <= width && projector.y >= 0 && projector.y <= height)
      count++;
  }
  return count;
}
