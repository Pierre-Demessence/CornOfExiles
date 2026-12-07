let sink = 0;

const REPETITIONS = 5;
const ITERATIONS = 10_000_000;

/**
 * Times a fixed loop of integer work, in milliseconds. The bench times it with the CPU throttle off and again with it
 * on: the ratio is the throttle's measured slow-down, since Chrome slows only the page's main thread.
 */
export function timeLoop(now: () => number = () => performance.now()): number {
  const start = now();
  let x = 0;
  for (let r = 0; r < REPETITIONS; r++) {
    for (let i = 0; i < ITERATIONS; i++)
      x = (x + Math.imul(i, 2654435761)) | 0;
  }
  // Kept so the loop is not removed as dead code.
  sink = x;
  return now() - start;
}

export function loopSink(): number {
  return sink;
}
