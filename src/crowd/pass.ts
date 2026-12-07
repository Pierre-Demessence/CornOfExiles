import type { EcsWorld } from '@pierre/ecs';
import type { StorageBufferNode } from 'three/webgpu';

import { attribute, color, Fn, instancedArray, instanceIndex, normalGeometry, normalLocal, positionGeometry, uint, vec3, vec4 } from 'three/tsl';
import { Mesh, MeshStandardNodeMaterial } from 'three/webgpu';

import type { BuiltKind, CrowdKind, Cut } from './kind';

import { MATRIX_FLOATS } from './evaluate';
import { buildKind, FULL } from './kind';
import { CROWD_KINDS } from './kinds';
import { CrowdPacker } from './pack';

/** How bright what glows is, over its own colour: enough to read as lit from within at the camera's distance. */
const GLOW_STRENGTH = 2.2;

/** One kind's draw: its merged geometry, one matrix per piece per live enemy, and the mesh that draws them all. */
interface KindDraw {
  built: BuiltKind;
  capacity: number;
  /** Three rows of four floats per piece per enemy, packed densely by live enemy. */
  matrices: Float32Array;
  mesh: Mesh;
  /** The storage buffer the vertex stage reads the rows from. */
  upload: { addUpdateRange: (start: number, count: number) => void; dispose: () => void; needsUpdate: boolean };
}

/**
 * The material of one kind: its baked vertex colours, what glows in the kind's glow colour, and a vertex stage that
 * moves each vertex by its piece's matrix for the instance it draws (row by row from `matrices`). The shadow pass
 * reuses the same `positionNode`, so shadows follow the pose.
 */
function crowdMaterial(kind: CrowdKind, pieces: number, matrices: StorageBufferNode<'vec4'>): MeshStandardNodeMaterial {
  const material = new MeshStandardNodeMaterial({ metalness: kind.metalness, roughness: kind.roughness });
  material.vertexColors = true;
  const rows = matrices.toReadOnly();
  material.positionNode = Fn(() => {
    const first = instanceIndex.mul(uint(pieces * 3)).add(uint(attribute('piece', 'float')).mul(uint(3)));
    const r0 = rows.element(first);
    const r1 = rows.element(first.add(uint(1)));
    const r2 = rows.element(first.add(uint(2)));
    const p = vec4(positionGeometry, 1);
    // Rotation and uniform scale only, so the rotation rows turn the normal too.
    normalLocal.assign(vec3(r0.xyz.dot(normalGeometry), r1.xyz.dot(normalGeometry), r2.xyz.dot(normalGeometry)).normalize());
    return vec3(r0.dot(p), r1.dot(p), r2.dot(p));
  })();
  material.emissiveNode = color(kind.glow).mul(attribute('glow', 'float')).mul(GLOW_STRENGTH);
  return material;
}

/**
 * The crowd's draws: one mesh per kind, whatever the crowd's size, each drawing its kind's live enemies as instances
 * (`mesh.count`). Each frame `update` evaluates every enemy's pose in TypeScript (the `cpu` way) and uploads one 3 x 4
 * matrix per piece. Not the engine's `Scene3DRenderer`, which keeps one object per entity.
 */
export class CrowdPass {
  /** Add these to the scene; a kind with no enemies has none. */
  readonly meshes: Mesh[] = [];
  private readonly draws: (KindDraw | null)[];
  private readonly packer: CrowdPacker;

  /** `capacities` is the most enemies of each kind; `cuts` the cut of each kind, full by default. */
  constructor(capacities: readonly number[], cuts: readonly Cut[] = CROWD_KINDS.map(() => FULL)) {
    this.draws = CROWD_KINDS.map((kind, index) => {
      const capacity = capacities[index] ?? 0;
      if (capacity === 0)
        return null;
      const built = buildKind(kind, cuts[index] ?? FULL);
      const matrices = new Float32Array(capacity * built.pieces * MATRIX_FLOATS);
      const buffer = instancedArray(matrices, 'vec4');
      const mesh = new Mesh(built.geometry, crowdMaterial(kind, built.pieces, buffer));
      mesh.name = kind.name;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      // The instances are spread over the ground; the mesh's own bounds say nothing about where they are.
      mesh.frustumCulled = false;
      mesh.count = 0;
      this.meshes.push(mesh);
      return { built, capacity, matrices, mesh, upload: buffer.value };
    });
    this.packer = new CrowdPacker(this.draws.map(draw => draw && { capacity: draw.capacity, matrices: draw.matrices, motion: draw.built.motion }));
  }

  /** Packs every live enemy of each kind densely, evaluates its pose and uploads the matrices. */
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
        draw.upload.addUpdateRange(0, live * draw.built.pieces * MATRIX_FLOATS);
        draw.upload.needsUpdate = true;
      }
    }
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
