import type { Outcome } from './result';

declare global {
  interface Window {
    /** What the bench reads: set once, when the run's result or error is known. */
    __spike?: { outcome?: Outcome };
  }
}

/** Publishes the outcome as plain JSON on `window.__spike`. */
export function publish(win: Window, outcome: Outcome): void {
  win.__spike = { outcome: JSON.parse(JSON.stringify(outcome)) as Outcome };
}

/** Clears what an earlier mount published. */
export function clearPublished(win: Window): void {
  win.__spike = {};
}
