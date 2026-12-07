import type { Position3D } from '@pierre/ecs/modules/transform-3d';
import type { BufferGeometry, Object3D } from 'three/webgpu';

import { Scene3DRenderer } from '@pierre/ecs/modules/render-scene3d';
import { Position3DDef } from '@pierre/ecs/modules/transform-3d';
import { color } from 'three/tsl';
import { Group, Mesh, MeshBasicNodeMaterial, OctahedronGeometry, RingGeometry } from 'three/webgpu';

import { TargetTag } from '@/world/components';

// What the crowd chases: a stand-in for the hero until M2. A gold ring on the ground and a pale crystal floating
// above it, unlit so they read at any light; they cast no shadow (only enemies do).

const RING_COLOR = '#ffcf5a';
const CRYSTAL_COLOR = '#f4f1ff';
const RING_INNER_M = 0.75;
const RING_OUTER_M = 0.92;
/** Just above the ground, so the ring never fights it for depth. */
const RING_LIFT_M = 0.03;
const CRYSTAL_HEIGHT_M = 1.5;
const RING_SEGMENTS = 40;

/** The marker's triangles: the ring's two per segment and the crystal's eight. */
export const MARKER_TRIANGLES = RING_SEGMENTS * 2 + 8;

function createMarker(): Group {
  const marker = new Group();
  marker.name = 'target marker';
  const ringMaterial = new MeshBasicNodeMaterial();
  ringMaterial.colorNode = color(RING_COLOR);
  const ring = new Mesh(new RingGeometry(RING_INNER_M, RING_OUTER_M, RING_SEGMENTS), ringMaterial);
  ring.rotation.x = -Math.PI / 2;
  ring.position.y = RING_LIFT_M;
  const crystalMaterial = new MeshBasicNodeMaterial();
  crystalMaterial.colorNode = color(CRYSTAL_COLOR);
  const crystal = new Mesh(new OctahedronGeometry(0.22), crystalMaterial);
  crystal.scale.y = 1.8;
  crystal.position.y = CRYSTAL_HEIGHT_M;
  marker.add(ring, crystal);
  return marker;
}

function disposeMarker(marker: Object3D): void {
  marker.traverse((object) => {
    if (object instanceof Mesh) {
      const mesh = object as Mesh<BufferGeometry, MeshBasicNodeMaterial>;
      mesh.geometry.dispose();
      mesh.material.dispose();
    }
  });
}

/** The target marker, drawn by the engine's `Scene3DRenderer`: one object for the target entity, placed each frame. */
export function createMarkerPass(): Scene3DRenderer<Group, [Position3D]> {
  return new Scene3DRenderer<Group, [Position3D]>({
    create: () => createMarker(),
    remove: marker => disposeMarker(marker),
    select: world => world.query(Position3DDef).withTag(world.getTag(TargetTag)),
    sync: (marker, [, position]) => {
      marker.position.set(position.x, position.y, position.z);
    },
  });
}
