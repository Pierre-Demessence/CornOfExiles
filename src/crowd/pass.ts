import type { EcsWorld } from '@pierre/ecs';
import type { Node, StorageBufferNode } from 'three/webgpu';

import { attribute, color, Fn, instancedArray, instanceIndex, normalGeometry, normalLocal, positionGeometry, uint, vec3, vec4 } from 'three/tsl';
import { Mesh, MeshStandardNodeMaterial } from 'three/webgpu';

import type { Way } from '@/spike/result';

import type { BuiltKind, CrowdKind, Cut } from './kind';
import type { PackTarget } from './pack';

import { MATRIX_FLOATS } from './evaluate';
import { gpuPosePosition } from './evaluate-gpu';
import { buildKind, FULL } from './kind';
import { CROWD_KINDS } from './kinds';
import { CrowdPacker, POSE_FLOATS } from './pack';

/** How bright what glows is, over its own colour: enough to read as lit from within at the camera's distance. */
const GLOW_STRENGTH = 2.2;

/** The crowd is drawn twice: in the view and in the sun's shadow pass. */
export const CROWD_PASSES = 2;

/** What the crowd draws in one frame: its live enemies' moving pieces and triangles, over both passes. */
export interface CrowdNumbers {
  pieces: number;
  triangles: number;
}

/** One kind's draw: its merged geometry, what the way uploads per live enemy, and the mesh that draws them all. */
interface KindDraw {
  built: BuiltKind;
  /** Floats uploaded per live enemy. */
  floatsPerEnemy: number;
  mesh: Mesh;
  /** Where the packer writes, densely by live enemy: the `cpu` way's matrices or the `gpu` way's eight values. */
  target: PackTarget;
  /** The storage buffer the vertex stage reads it from. */
  upload: { addUpdateRange: (start: number, count: number) => void; dispose: () => void; needsUpdate: boolean };
}

/**
 * The `cpu` way's vertex position: moves each vertex by its piece's matrix for the instance it draws (row by row from
 * `matrices`), and turns the normal (`normalLocal`).
 */
function matrixPosition(pieces: number, matrices: StorageBufferNode<'vec4'>): Node<'vec3'> {
  const rows = matrices.toReadOnly();
  return Fn(() => {
    const first = instanceIndex.mul(uint(pieces * 3)).add(uint(attribute('piece', 'float')).mul(uint(3)));
    const r0 = rows.element(first);
    const r1 = rows.element(first.add(uint(1)));
    const r2 = rows.element(first.add(uint(2)));
    const p = vec4(positionGeometry, 1);
    // Rotation and uniform scale only, so the rotation rows turn the normal too.
    normalLocal.assign(vec3(r0.xyz.dot(normalGeometry), r1.xyz.dot(normalGeometry), r2.xyz.dot(normalGeometry)).normalize());
    return vec3(r0.dot(p), r1.dot(p), r2.dot(p));
  })();
}

/**
 * The material of one kind: its baked vertex colours, what glows in the kind's glow colour, and the way's vertex
 * stage (`positionNode`). The shadow pass reuses the same `positionNode`, so shadows follow the pose.
 */
function crowdMaterial(kind: CrowdKind, positionNode: Node<'vec3'>): MeshStandardNodeMaterial {
  const material = new MeshStandardNodeMaterial({ metalness: kind.metalness, roughness: kind.roughness });
  material.vertexColors = true;
  material.positionNode = positionNode;
  material.emissiveNode = color(kind.glow).mul(attribute('glow', 'float')).mul(GLOW_STRENGTH);
  return material;
}

/**
 * The crowd's draws: one mesh per kind, whatever the crowd's size, each drawing its kind's live enemies as instances
 * (`mesh.count`). Each frame `update` either evaluates every enemy's pose in TypeScript and uploads one 3 x 4 matrix per
 * piece (the `cpu` way), or uploads each enemy's eight values for the vertex stage to evaluate (the `gpu` way). Not the
 * engine's `Scene3DRenderer`, which keeps one object per entity.
 */
export class CrowdPass {
  /** Add these to the scene; a kind with no enemies has none. */
  readonly meshes: Mesh[] = [];
  private readonly draws: (KindDraw | null)[];
  private readonly packer: CrowdPacker;

  /** `capacities` is the most enemies of each kind; `way` how poses are evaluated; `cuts` the cut of each kind, full by default. */
  constructor(capacities: readonly number[], way: Way = 'cpu', cuts: readonly Cut[] = CROWD_KINDS.map(() => FULL)) {
    this.draws = CROWD_KINDS.map((kind, index) => {
      const capacity = capacities[index] ?? 0;
      if (capacity === 0)
        return null;
      const built = buildKind(kind, cuts[index] ?? FULL);
      const floatsPerEnemy = way === 'cpu' ? built.pieces * MATRIX_FLOATS : POSE_FLOATS;
      const data = new Float32Array(capacity * floatsPerEnemy);
      const buffer = instancedArray(data, 'vec4');
      const target: PackTarget = way === 'cpu' ? { capacity, matrices: data, motion: built.motion } : { capacity, motion: built.motion, poses: data };
      const positionNode = way === 'cpu' ? matrixPosition(built.pieces, buffer) : gpuPosePosition(built.motion, buffer);
      const mesh = new Mesh(built.geometry, crowdMaterial(kind, positionNode));
      mesh.name = kind.name;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      // The instances are spread over the ground; the mesh's own bounds say nothing about where they are.
      mesh.frustumCulled = false;
      mesh.count = 0;
      this.meshes.push(mesh);
      return { built, floatsPerEnemy, mesh, target, upload: buffer.value };
    });
    this.packer = new CrowdPacker(this.draws.map(draw => draw && draw.target));
  }

  /** Packs every live enemy of each kind densely and uploads what the way needs: its matrices or its eight values. */
  update(world: EcsWorld): void {
    this.packer.pack(world);
    const { counts } = this.packer;
    for (let kind = 0; kind < this.draws.length; kind++) {
      const draw = this.draws[kind];
      if (!draw)
        continue;
      const live = counts[kind]!;
      draw.mesh.count = live;
      if (live > 0) {
        draw.upload.addUpdateRange(0, live * draw.floatsPerEnemy);
        draw.upload.needsUpdate = true;
      }
    }
  }

  /** The last `update`'s live enemies times their kind's pieces and triangles, times the passes that draw them. */
  liveNumbers(out: CrowdNumbers = { pieces: 0, triangles: 0 }): CrowdNumbers {
    out.pieces = 0;
    out.triangles = 0;
    const { counts } = this.packer;
    for (let kind = 0; kind < this.draws.length; kind++) {
      const draw = this.draws[kind];
      if (!draw)
        continue;
      out.pieces += counts[kind]! * draw.built.pieces * CROWD_PASSES;
      out.triangles += counts[kind]! * draw.built.triangles * CROWD_PASSES;
    }
    return out;
  }

  dispose(): void {
    for (const draw of this.draws) {
      if (!draw)
        continue;
      draw.mesh.geometry.dispose();
      (draw.mesh.material as MeshStandardNodeMaterial).dispose();
      draw.upload.dispose();
    }
  }
}
