import type { CrowdKind } from './kind';

import { GOLEM } from './golem';
import { SKELETON } from './skeleton';
import { SPIDER } from './spider';

/** The look and motion of each enemy kind, indexed as `ENEMY_KINDS` (the `Enemy` component's `kind`). */
export const CROWD_KINDS: readonly CrowdKind[] = [SKELETON, SPIDER, GOLEM];

/** The plan's numbers per kind (moving pieces and triangles), which the builders keep within 10% at full detail. */
export const PLANNED: readonly { pieces: number; triangles: number }[] = [
  { pieces: 12, triangles: 2400 },
  { pieces: 20, triangles: 2000 },
  { pieces: 11, triangles: 3200 },
];
