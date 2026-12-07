import type { EcsWorld, EntityId } from '@pierre/ecs';

import './labels.css';

import { Position3DDef } from '@pierre/ecs/modules/transform-3d';

import type { CameraView } from '@/world/camera-rig';

import { BUFFER_HEIGHT, BUFFER_WIDTH } from '@/render/renderer';
import { ScreenProjector } from '@/world/camera-rig';
import { ItemDef } from '@/world/components';

import { GEM_TOP_M } from './gems';
import { LabelPlacer } from './placement';

/** The labels' overlay is laid out at the full drawing buffer's size, in CSS pixels, whatever the canvas, then scaled. */
export const OVERLAY_WIDTH = BUFFER_WIDTH;
export const OVERLAY_HEIGHT = BUFFER_HEIGHT;

/**
 * One `div` per item, in an overlay of 3840 x 2160 CSS pixels scaled with the canvas. Text and size are set once; each
 * frame the items are projected, placed by `LabelPlacer`, and each label moved by `transform: translate3d()`, so the
 * browser moves a layer instead of laying out or repainting. A stand-in look until M2.3 chooses the real one.
 */
export class LabelPass {
  readonly element: HTMLDivElement;
  /** How many labels the last `update` wrote a new position to. */
  moved = 0;
  private readonly items: readonly EntityId[];
  private readonly labels: HTMLDivElement[];
  private readonly placer: LabelPlacer;
  private readonly projector = new ScreenProjector();
  private readonly resize: ResizeObserver;
  /** Where each label was last written (the placer gives whole pixels), so a label that did not move is not written again. */
  private readonly writtenX: Int32Array;
  private readonly writtenY: Int32Array;
  private readonly xs: Float32Array;
  private readonly ys: Float32Array;

  /** Adds the overlay over `canvas` in `root`, with one label per item of `world`, named as the item. */
  constructor(root: HTMLElement, canvas: HTMLCanvasElement, world: EcsWorld, items: readonly EntityId[]) {
    this.items = items;
    this.element = document.createElement('div');
    this.element.className = 'spike-labels';
    const names = world.getStore(ItemDef);
    this.labels = items.map((id) => {
      const label = document.createElement('div');
      label.className = 'spike-label';
      label.textContent = names.get(id)?.name ?? '';
      this.element.append(label);
      return label;
    });
    root.append(this.element);
    // One layout, once, before the overlay is scaled: the boxes never change size after this. Rounded up to whole
    // pixels, so a label never reaches past the box the placer keeps clear for it.
    const widths = Float32Array.from(this.labels, label => Math.ceil(label.getBoundingClientRect().width));
    const heights = Float32Array.from(this.labels, label => Math.ceil(label.getBoundingClientRect().height));
    this.placer = new LabelPlacer(widths, heights, OVERLAY_WIDTH, OVERLAY_HEIGHT);
    this.xs = new Float32Array(items.length);
    this.ys = new Float32Array(items.length);
    this.writtenX = new Int32Array(items.length).fill(-1 << 30);
    this.writtenY = new Int32Array(items.length).fill(-1 << 30);
    this.resize = new ResizeObserver(() => this.fit(canvas));
    this.resize.observe(canvas);
    this.fit(canvas);
  }

  /** The item points the labels were last placed against, in overlay pixels. */
  get anchors(): { xs: Float32Array; ys: Float32Array } {
    return { xs: this.xs, ys: this.ys };
  }

  /**
   * Projects every item as `view` sees it, places the labels and moves them; returns how many lie wholly on screen.
   * `moved` then holds how many labels it wrote a new position to.
   */
  update(world: EcsWorld, view: CameraView): number {
    const { items, labels, projector, writtenX, writtenY, xs, ys } = this;
    const scale = OVERLAY_WIDTH / view.lens.viewportW;
    const positions = world.getStore(Position3DDef);
    projector.set(view);
    for (let i = 0; i < items.length; i++) {
      const position = positions.get(items[i]!)!;
      // An item behind the camera cannot be: the camera looks down on the ground. Park it far off screen if it is.
      if (projector.project(position.x, GEM_TOP_M, position.z)) {
        xs[i] = projector.x * scale;
        ys[i] = projector.y * scale;
      }
      else {
        xs[i] = -OVERLAY_WIDTH;
        ys[i] = -OVERLAY_HEIGHT;
      }
    }
    // The rows scroll with the ground near the target, so labels jump between rows rarely.
    const rowOffset = projector.project(0, GEM_TOP_M, 0) ? projector.y * scale : 0;
    const inView = this.placer.place(xs, ys, rowOffset);
    const { left, top } = this.placer;
    let moved = 0;
    for (let i = 0; i < labels.length; i++) {
      const x = left[i]!;
      const y = top[i]!;
      if (x === writtenX[i] && y === writtenY[i])
        continue;
      writtenX[i] = x;
      writtenY[i] = y;
      labels[i]!.style.transform = `translate3d(${x}px, ${y}px, 0)`;
      moved++;
    }
    this.moved = moved;
    return inView;
  }

  /** Scales the overlay onto the canvas's drawn area (the canvas keeps its aspect inside its box). */
  fit(canvas: HTMLCanvasElement): void {
    const boxW = canvas.clientWidth;
    const boxH = canvas.clientHeight;
    if (boxW === 0 || boxH === 0 || canvas.width === 0 || canvas.height === 0)
      return;
    const drawn = Math.min(boxW / canvas.width, boxH / canvas.height);
    const width = canvas.width * drawn;
    const height = canvas.height * drawn;
    const left = canvas.offsetLeft + (boxW - width) / 2;
    const top = canvas.offsetTop + (boxH - height) / 2;
    this.element.style.transform = `translate(${left}px, ${top}px) scale(${width / OVERLAY_WIDTH})`;
  }

  dispose(): void {
    this.resize.disconnect();
    this.element.remove();
  }
}
