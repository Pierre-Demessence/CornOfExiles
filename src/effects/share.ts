import type { CameraView } from '@/world/camera-rig';

import { ScreenProjector } from '@/world/camera-rig';

// How much of the screen a spell field covers: its outline on the ground, projected, as a polygon. Pure, unit-tested,
// and allocation-free per measure (the view's matrix is built once per frame).

/** Points of a field's outline: the polygon whose area is the field's screen share. */
export const OUTLINE_POINTS = 64;
/** The fields lie this far above the ground, so they never fight it for depth. */
export const FIELD_LIFT_M = 0.02;

/** What one field covers on a screen of the view's viewport. */
export interface FieldCover {
  /** Whether every outline point lies on the screen. */
  onScreen: boolean;
  /** The outline's area over the screen's. */
  share: number;
}

const OUTLINE_COS = Float64Array.from({ length: OUTLINE_POINTS }, (_, i) => Math.cos((i / OUTLINE_POINTS) * Math.PI * 2));
const OUTLINE_SIN = Float64Array.from({ length: OUTLINE_POINTS }, (_, i) => Math.sin((i / OUTLINE_POINTS) * Math.PI * 2));

/**
 * Measures fields on one view: projects a disc's outline (`OUTLINE_POINTS` points) and gives its screen share and
 * whether it lies wholly on screen. The outline's points are kept for a caller that draws or tests them.
 */
export class FieldMeter {
  readonly xs = new Float64Array(OUTLINE_POINTS);
  readonly ys = new Float64Array(OUTLINE_POINTS);
  private readonly cover: FieldCover = { onScreen: false, share: 0 };
  private height = 1;
  private readonly projector = new ScreenProjector();
  private width = 1;

  /** Measures on `view` from now on (once per frame: the camera moves). */
  setView(view: CameraView): void {
    this.projector.set(view);
    this.width = view.lens.viewportW;
    this.height = view.lens.viewportH;
  }

  /**
   * The cover of a disc of `radius` metres centred at (`x`, `z`) on the ground. The meter reuses the object it
   * returns: read it before the next call.
   */
  measure(x: number, z: number, radius: number): FieldCover {
    const { cover, height, projector, width, xs, ys } = this;
    cover.onScreen = true;
    cover.share = 0;
    for (let i = 0; i < OUTLINE_POINTS; i++) {
      if (!projector.project(x + OUTLINE_COS[i]! * radius, FIELD_LIFT_M, z + OUTLINE_SIN[i]! * radius)) {
        cover.onScreen = false;
        return cover;
      }
      const px = projector.x;
      const py = projector.y;
      xs[i] = px;
      ys[i] = py;
      if (px < 0 || py < 0 || px > width || py > height)
        cover.onScreen = false;
    }
    cover.share = polygonArea(xs, ys) / (width * height);
    return cover;
  }
}

/** The area of a simple polygon (the shoelace formula), whichever way it winds. */
export function polygonArea(xs: ArrayLike<number>, ys: ArrayLike<number>): number {
  let twice = 0;
  for (let i = 0, j = xs.length - 1; i < xs.length; j = i++)
    twice += xs[j]! * ys[i]! - xs[i]! * ys[j]!;
  return Math.abs(twice) / 2;
}

/** The radius, in metres, that makes a disc centred at (`x`, `z`) cover `share` of the screen (bisection: the share grows with the radius). */
export function radiusForShare(view: CameraView, x: number, z: number, share: number): number {
  const meter = new FieldMeter();
  meter.setView(view);
  let lo = 0;
  let hi = 1;
  // A disc that reaches behind the camera measures 0, so the search stops growing at a size far past any screen.
  while (hi < 1000 && meter.measure(x, z, hi).share < share)
    hi *= 2;
  for (let step = 0; step < 50; step++) {
    const mid = (lo + hi) / 2;
    if (meter.measure(x, z, mid).share < share)
      lo = mid;
    else
      hi = mid;
  }
  return (lo + hi) / 2;
}
