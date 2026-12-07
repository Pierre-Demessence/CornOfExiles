import type { EcsWorld, EntityId } from '@pierre/ecs';

import { makeSeededRng } from '@pierre/ecs/modules/rng';
import { Position3DDef } from '@pierre/ecs/modules/transform-3d';
import { instanceColor } from 'three/tsl';
import { Color, InstancedMesh, MeshStandardNodeMaterial, Object3D, OctahedronGeometry } from 'three/webgpu';

// Each item on the ground is a small floating gem, all of them in one instanced mesh: a stand-in for item models until
// M2. Art made by code keeps its colours here.

/** The gems' colours by rarity, with how often each comes up: plain, magic, rare, unique. */
const RARITIES: readonly { color: string; weight: number }[] = [
  { color: '#d8d2c4', weight: 0.6 },
  { color: '#4f86ff', weight: 0.25 },
  { color: '#ffd23f', weight: 0.12 },
  { color: '#ef7a2c', weight: 0.03 },
];
const GEM_RADIUS_M = 0.2;
/** The gem's centre floats this high; its top is the point its label is placed against. */
const GEM_LIFT_M = 0.3;
/** How brightly a gem glows in its own colour, so it reads among the crowd at the camera's distance. */
const GEM_GLOW = 0.45;
/** A seed of its own: the gems' colours and turns change no stream of the world. */
const GEM_SEED = 0x6E3A;

/** The height of an item's label point above the ground: the gem's top. */
export const GEM_TOP_M = GEM_LIFT_M + GEM_RADIUS_M * 1.5;
/** A gem's triangles: an octahedron's eight. */
export const GEM_TRIANGLES = 8;

/** One instanced mesh of a gem per item, placed once at the items' spots (items do not move). */
export function createGems(world: EcsWorld, items: readonly EntityId[]): InstancedMesh {
  const material = new MeshStandardNodeMaterial({ metalness: 0.15, roughness: 0.2 });
  material.emissiveNode = instanceColor.mul(GEM_GLOW);
  const mesh = new InstancedMesh(new OctahedronGeometry(GEM_RADIUS_M), material, items.length);
  mesh.name = 'item gems';
  const rand = makeSeededRng(GEM_SEED);
  const positions = world.getStore(Position3DDef);
  const place = new Object3D();
  const tint = new Color();
  items.forEach((id, index) => {
    const { x, z } = positions.get(id)!;
    place.position.set(x, GEM_LIFT_M, z);
    place.rotation.set(0, rand() * Math.PI, 0);
    place.scale.set(1, 1.5, 1);
    place.updateMatrix();
    mesh.setMatrixAt(index, place.matrix);
    let pick = rand();
    const rarity = RARITIES.find((entry) => {
      pick -= entry.weight;
      return pick < 0;
    }) ?? RARITIES[0]!;
    mesh.setColorAt(index, tint.set(rarity.color));
  });
  // The gems lie all over the view; the mesh's own bounds say nothing about where they are.
  mesh.frustumCulled = false;
  return mesh;
}
