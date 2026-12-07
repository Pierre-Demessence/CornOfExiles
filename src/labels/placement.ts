// Where each item's label goes on screen: a stand-in placement until M2.3 chooses the real one from pictures. Pure,
// allocation-free per frame, and unit-tested (AC9): labels never overlap, and each is centred above or below its item.

/** Screen pixels between an item's point and the near edge of its label. */
export const LABEL_GAP_PX = 4;

/** Grid cells are this many pixels wide: about a short label, so a box touches few cells. */
const CELL_W = 256;
/** Rows and columns of cells beyond each screen edge before the grid clamps, for labels pushed past it. */
const BORDER_CELLS = 2;

/**
 * Places a fixed set of labels each frame. Labels are taken top to bottom by their item's screen point. Each starts in
 * the row just above its item and moves up row by row until it clears every label placed before it; where that
 * leaves the screen's top, it starts in the row just below its item and moves down until clear. Rows are one label
 * high and scroll with the ground (`place`'s `rowOffset`), so the gaps left between labels are whole rows, which is
 * what lets 500 labels fit a 4K screen. A grid of screen cells finds the labels near a box.
 */
export class LabelPlacer {
  /** Left and top of each label's box, in screen pixels, after `place`. */
  readonly left: Float32Array;
  readonly top: Float32Array;
  private readonly cells: number[][];
  private readonly columns: number;
  private readonly height: number;
  private readonly heights: Float32Array;
  /** Item indices, sorted by screen y; kept from frame to frame, when it is nearly sorted already. */
  private readonly order: Int32Array;
  /** The height of a row: the tallest label. */
  private readonly pitch: number;
  private readonly rows: number;
  private readonly width: number;
  private readonly widths: Float32Array;

  /** `widths` and `heights` are each label's box in whole screen pixels, set once; the screen is `width` x `height`. */
  constructor(widths: Float32Array, heights: Float32Array, width: number, height: number) {
    const count = widths.length;
    this.widths = widths;
    this.heights = heights;
    this.width = width;
    this.height = height;
    this.left = new Float32Array(count);
    this.top = new Float32Array(count);
    this.order = Int32Array.from({ length: count }, (_, i) => i);
    this.pitch = Math.max(1, ...heights);
    this.columns = Math.ceil(width / CELL_W) + BORDER_CELLS * 2;
    this.rows = Math.ceil(height / this.pitch) + BORDER_CELLS * 2;
    this.cells = Array.from({ length: this.columns * this.rows }, () => []);
  }

  /**
   * Places every label for items at screen points (`xs[i]`, `ys[i]`), on rows that start at `rowOffset` (any number;
   * only its remainder by the row height counts), and returns how many labels lie wholly on screen. A label never
   * overlaps another, whatever the points; one that cannot fit on screen is left off it. Boxes land on whole pixels,
   * so a label's centre is within half a pixel of its item's.
   */
  place(xs: Float32Array, ys: Float32Array, rowOffset = 0): number {
    const { cells, heights, left, order, pitch, top, widths } = this;
    for (const cell of cells)
      cell.length = 0;
    sortByY(order, ys);
    // Whole pixels throughout, so a label drawn at its place overlaps no other by a rounded pixel.
    const shift = Math.round(((rowOffset % pitch) + pitch) % pitch);
    let inView = 0;
    for (let k = 0; k < order.length; k++) {
      const i = order[k]!;
      const w = widths[i]!;
      const h = heights[i]!;
      const x0 = Math.round(xs[i]! - w / 2);
      const y = ys[i]!;
      left[i] = x0;
      let y0 = this.clearUp(x0, w, Math.floor((y - LABEL_GAP_PX - h - shift) / pitch) * pitch + shift, h);
      if (y0 < 0) {
        const below = this.clearDown(x0, w, Math.ceil((y + LABEL_GAP_PX - shift) / pitch) * pitch + shift, h);
        // Below only when that stays on screen: else the label stays off the top.
        if (below + h <= this.height)
          y0 = below;
      }
      top[i] = y0;
      this.insert(i, x0, y0, w, h);
      if (x0 >= 0 && y0 >= 0 && x0 + w <= this.width && y0 + h <= this.height)
        inView++;
    }
    return inView;
  }

  /** The top of a box of `w` x `h` at `x0`, starting at `y0`, moved up by whole rows until it clears every placed label. */
  private clearUp(x0: number, w: number, y0: number, h: number): number {
    let y = y0;
    for (let blocker = this.firstOverlap(x0, y, w, h); blocker >= 0; blocker = this.firstOverlap(x0, y, w, h))
      y -= Math.max(1, Math.ceil((y + h - this.top[blocker]!) / this.pitch)) * this.pitch;
    return y;
  }

  /** As `clearUp`, moving down. */
  private clearDown(x0: number, w: number, y0: number, h: number): number {
    let y = y0;
    for (let blocker = this.firstOverlap(x0, y, w, h); blocker >= 0; blocker = this.firstOverlap(x0, y, w, h))
      y += Math.max(1, Math.ceil((this.top[blocker]! + this.heights[blocker]! - y) / this.pitch)) * this.pitch;
    return y;
  }

  /** A placed label the box overlaps (touching edges do not count), or -1 when none does. */
  private firstOverlap(x0: number, y0: number, w: number, h: number): number {
    const { cells, heights, left, top, widths } = this;
    const c0 = this.column(x0);
    const c1 = this.column(x0 + w);
    const r0 = this.row(y0);
    const r1 = this.row(y0 + h);
    for (let r = r0; r <= r1; r++) {
      for (let c = c0; c <= c1; c++) {
        for (const j of cells[r * this.columns + c]!) {
          if (left[j]! < x0 + w && x0 < left[j]! + widths[j]! && top[j]! < y0 + h && y0 < top[j]! + heights[j]!)
            return j;
        }
      }
    }
    return -1;
  }

  // A box is filed in every cell it touches, edges included, so two overlapping boxes always share a cell.
  private insert(i: number, x0: number, y0: number, w: number, h: number): void {
    const c0 = this.column(x0);
    const c1 = this.column(x0 + w);
    const r0 = this.row(y0);
    const r1 = this.row(y0 + h);
    for (let r = r0; r <= r1; r++) {
      for (let c = c0; c <= c1; c++)
        this.cells[r * this.columns + c]!.push(i);
    }
  }

  private column(x: number): number {
    return clamp(Math.floor(x / CELL_W) + BORDER_CELLS, 0, this.columns - 1);
  }

  private row(y: number): number {
    return clamp(Math.floor(y / this.pitch) + BORDER_CELLS, 0, this.rows - 1);
  }
}

function clamp(value: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, value));
}

/** Insertion sort of `order` by `ys`: the camera moves little between frames, so last frame's order is nearly sorted. */
function sortByY(order: Int32Array, ys: Float32Array): void {
  for (let k = 1; k < order.length; k++) {
    const i = order[k]!;
    const y = ys[i]!;
    let j = k - 1;
    while (j >= 0 && ys[order[j]!]! > y) {
      order[j + 1] = order[j]!;
      j--;
    }
    order[j + 1] = i;
  }
}
