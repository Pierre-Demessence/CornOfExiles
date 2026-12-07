/** The target's speed along its path, in metres per second. */
export const TARGET_SPEED = 4;
/** Half the figure-eight's width and depth: it is about 8 m across and 4 m deep. */
export const PATH_HALF_X = 4;
export const PATH_HALF_Z = 2;

const SAMPLES = 1024;

/** Cumulative arc length at each sample of the loop's parameter, so the walk is at constant speed. */
const lengths = new Float64Array(SAMPLES + 1);
const xs = new Float64Array(SAMPLES + 1);
const zs = new Float64Array(SAMPLES + 1);

// A figure-eight (x = 4 sin t, z = 2 sin 2t) that crosses itself at the origin and leaves it heading +x +z.
for (let i = 0; i <= SAMPLES; i++) {
  const t = (i / SAMPLES) * Math.PI * 2;
  xs[i] = PATH_HALF_X * Math.sin(t);
  zs[i] = PATH_HALF_Z * Math.sin(2 * t);
  if (i > 0)
    lengths[i] = lengths[i - 1]! + Math.hypot(xs[i]! - xs[i - 1]!, zs[i]! - zs[i - 1]!);
}

/** The loop's length in metres. */
export const PATH_LENGTH = lengths[SAMPLES]!;

export interface PathSample {
  /** Unit direction of travel. */
  dirX: number;
  dirZ: number;
  x: number;
  z: number;
}

/** The point at `distance` metres along the closed path (any distance, it wraps) and the direction there. */
export function pathAt(distance: number, out: PathSample = { dirX: 0, dirZ: 0, x: 0, z: 0 }): PathSample {
  const d = ((distance % PATH_LENGTH) + PATH_LENGTH) % PATH_LENGTH;
  let lo = 0;
  let hi = SAMPLES;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (lengths[mid]! <= d)
      lo = mid;
    else
      hi = mid;
  }
  const span = lengths[hi]! - lengths[lo]!;
  const f = span > 0 ? (d - lengths[lo]!) / span : 0;
  const dx = xs[hi]! - xs[lo]!;
  const dz = zs[hi]! - zs[lo]!;
  const len = Math.hypot(dx, dz) || 1;
  out.x = xs[lo]! + dx * f;
  out.z = zs[lo]! + dz * f;
  out.dirX = dx / len;
  out.dirZ = dz / len;
  return out;
}
