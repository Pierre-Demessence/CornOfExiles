import type { BufferGeometry } from 'three/webgpu';

import type { KindMotion, PackedMotion, PieceMotion } from './motion';

import { packMotion } from './motion';
import { BodyBuilder } from './shapes';

/** How a kind's pieces and triangles are cut down: a shape detail level (0 is full) and how many merge rungs apply. */
export interface Cut {
  detail: number;
  merges: number;
}

export const FULL: Cut = { detail: 0, merges: 0 };

/** The look and motion of one enemy kind, in the order of `ENEMY_KINDS`. */
export interface CrowdKind {
  name: string;
  /** Adds the kind's shapes, at detail level `detail` (0 is full, `detailLevels - 1` the coarsest). */
  detailLevels: number;
  build: (body: BodyBuilder, detail: number) => void;
  /** sRGB hex of what glows (eyes, cores). */
  glow: string;
  /**
   * The rungs that merge pieces, in ladder order: each lists `[piece, into]` pairs. A merged piece stops moving on
   * its own: its shapes follow `into`, and its children hang from `into`.
   */
  merges: readonly (readonly (readonly [string, string])[])[];
  metalness: number;
  motion: KindMotion;
  roughness: number;
  seed: number;
}

export interface BuiltKind {
  geometry: BufferGeometry;
  motion: PackedMotion;
  pieces: number;
  triangles: number;
}

/** The motion left after `merges` rungs: merged pieces leave the list, and their children hang from what they joined. */
export function cutMotion(kind: CrowdKind, merges: number): { motion: KindMotion; target: Map<string, string> } {
  // Each merged piece points at the piece it joined, which may itself merge later.
  const into = new Map<string, string>();
  for (const rung of kind.merges.slice(0, merges)) {
    for (const [piece, target] of rung)
      into.set(piece, target);
  }
  const resolve = (name: string): string => {
    let current = name;
    while (into.has(current))
      current = into.get(current)!;
    return current;
  };
  const pieces: PieceMotion[] = kind.motion.pieces
    .filter(piece => !into.has(piece.name))
    .map(piece => ({ ...piece, parent: piece.parent === null ? null : resolve(piece.parent) }));
  const target = new Map(kind.motion.pieces.map(piece => [piece.name, resolve(piece.name)]));
  return { motion: { ...kind.motion, pieces }, target };
}

/** Builds a kind's geometry and packed motion under `cut`. */
export function buildKind(kind: CrowdKind, cut: Cut): BuiltKind {
  if (cut.detail < 0 || cut.detail >= kind.detailLevels || cut.merges < 0 || cut.merges > kind.merges.length)
    throw new Error(`No cut ${JSON.stringify(cut)} for the ${kind.name}.`);
  const { motion, target } = cutMotion(kind, cut.merges);
  const kept = new Map(motion.pieces.map((piece, index) => [piece.name, { index, pivot: piece.pivot }]));
  // Shapes are built against the full piece list, then each lands on the piece it merged into.
  const body = new BodyBuilder(kind.motion.pieces, kind.seed);
  kind.build(body, cut.detail);
  const geometry = body.build();
  const piece = geometry.getAttribute('piece');
  for (let i = 0; i < piece.count; i++) {
    const name = kind.motion.pieces[piece.getX(i)]!.name;
    piece.setX(i, kept.get(target.get(name)!)!.index);
  }
  return { geometry, motion: packMotion(motion), pieces: motion.pieces.length, triangles: body.triangles };
}

/**
 * The cuts tried one after another when the crowd is too slow, from the first cut to the last (the coarsest detail
 * with every merge). `detail` first lowers shape detail, then merges pieces; `pieces` does the reverse.
 */
export function cutLadder(kind: CrowdKind, first: 'detail' | 'pieces'): Cut[] {
  const rungs: Cut[] = [];
  const lastDetail = kind.detailLevels - 1;
  const lastMerge = kind.merges.length;
  if (first === 'detail') {
    for (let detail = 1; detail <= lastDetail; detail++)
      rungs.push({ detail, merges: 0 });
    for (let merges = 1; merges <= lastMerge; merges++)
      rungs.push({ detail: lastDetail, merges });
  }
  else {
    for (let merges = 1; merges <= lastMerge; merges++)
      rungs.push({ detail: 0, merges });
    for (let detail = 1; detail <= lastDetail; detail++)
      rungs.push({ detail, merges: lastMerge });
  }
  return rungs;
}

/** The cut after `step` rungs of a kind's ladder: full at 0, and the ladder's last cut from its length on. */
export function cutAt(kind: CrowdKind, step: number, first: 'detail' | 'pieces'): Cut {
  if (step <= 0)
    return FULL;
  const rungs = cutLadder(kind, first);
  return rungs[Math.min(step, rungs.length) - 1]!;
}
