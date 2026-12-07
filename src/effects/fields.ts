import type { EcsWorld } from '@pierre/ecs';
import type { Position3D } from '@pierre/ecs/modules/transform-3d';

import { Scene3DRenderer } from '@pierre/ecs/modules/render-scene3d';
import { Position3DDef } from '@pierre/ecs/modules/transform-3d';
import { CircleGeometry, Mesh } from 'three/webgpu';

import type { CameraView } from '@/world/camera-rig';
import type { Field } from '@/world/components';

import { FieldDef } from '@/world/components';

import type { FieldMeter } from './share';

import { FIELD_LOOKS } from './looks';
import { createFieldMaterial } from './material';
import { FIELD_LIFT_M, OUTLINE_POINTS } from './share';

/** A field's disc has as many sides as its measured outline, so what is measured is what is drawn. */
export const FIELD_TRIANGLES = OUTLINE_POINTS;

function createField(field: Field): Mesh {
  const look = FIELD_LOOKS[field.kind];
  if (!look)
    throw new Error(`No look for spell field kind ${field.kind}.`);
  const mesh = new Mesh(new CircleGeometry(field.radius, OUTLINE_POINTS), createFieldMaterial(look));
  mesh.name = `${look.name} field`;
  mesh.rotation.x = -Math.PI / 2;
  // Drawn after the opaque ground and crowd, and in a fixed order among themselves, so overlaps add up the same each frame.
  mesh.renderOrder = 1 + field.kind;
  return mesh;
}

function disposeField(mesh: Mesh): void {
  mesh.geometry.dispose();
  (mesh.material as ReturnType<typeof createFieldMaterial>).dispose();
}

/** The spell fields, drawn by the engine's `Scene3DRenderer`: one disc per field entity, placed each frame. */
export function createFieldPass(): Scene3DRenderer<Mesh, [Position3D, Field]> {
  return new Scene3DRenderer<Mesh, [Position3D, Field]>({
    create: ([, , field]) => createField(field),
    remove: mesh => disposeField(mesh),
    select: world => world.query(Position3DDef, FieldDef),
    sync: (mesh, [, position]) => {
      mesh.position.set(position.x, FIELD_LIFT_M, position.z);
    },
  });
}

/** The fields' smallest and largest screen share in one frame, and whether every one lay wholly on screen. */
export interface FieldsCover {
  largest: number;
  onScreen: boolean;
  smallest: number;
}

/** Measures every field's screen share from its projected outline, as the camera sees it this frame. */
export function measureFields(world: EcsWorld, view: CameraView, meter: FieldMeter, out: FieldsCover): FieldsCover {
  out.largest = 0;
  out.smallest = Infinity;
  out.onScreen = true;
  meter.setView(view);
  const positions = world.getStore(Position3DDef);
  for (const [id, field] of world.query(FieldDef)) {
    const position = positions.get(id)!;
    const cover = meter.measure(position.x, position.z, field.radius);
    out.largest = Math.max(out.largest, cover.share);
    out.smallest = Math.min(out.smallest, cover.share);
    out.onScreen &&= cover.onScreen;
  }
  return out;
}
