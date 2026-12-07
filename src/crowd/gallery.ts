import '@/style.css';
import '@/spike/spike.css';

import type { EntityId } from '@pierre/ecs';

import { EcsWorld } from '@pierre/ecs';
import { Position3DDef, Velocity3DDef } from '@pierre/ecs/modules/transform-3d';
import { Color, PerspectiveCamera, Scene } from 'three/webgpu';

import { createGround } from '@/render/ground';
import { createRenderer } from '@/render/renderer';
import { createSun } from '@/render/sun';
import { EnemyDef, EnemyTag, PoseDef } from '@/world/components';
import { ENEMY_KINDS } from '@/world/kinds';
import { ATTACK_S, HIT_S } from '@/world/script';

import { CROWD_KINDS } from './kinds';
import { CrowdPass } from './pass';

// A dev-only page (`/crowd-gallery.html`, served by `npm run dev`, not built): each kind in a row, posed or moving in
// columns, close up, to look at the enemies' shapes and motion. Not part of the spike page or the bench's runs.
//   ?mode=poses (default): rest, two walk phases, the attack's wind-up and strike, the hit's peak, frozen.
//   ?mode=loop: walking, attacking and taking hits, looped.
//   ?show=walk|attack|hit: in poses mode, only the columns of that motion (with rest beside the hit).
//   ?distance=<metres>: the camera's distance (12); 48 is the spike page's.

const COLUMN_M = 3;
const ROW_M = 3.6;
const PITCH = (55 * Math.PI) / 180;
/** The enemies turn a little from the camera, so their side shows. */
const FACING = 0.45;

interface Column {
  label: string;
  /** The pose at `t` seconds of the loop, for every kind. */
  at: (t: number, kind: number) => { attackTime: number; gaitPhase: number; gaitWeight: number; hitTime: number };
}

const rest = { attackTime: -1, gaitPhase: 0, gaitWeight: 0, hitTime: -1 };

function poseColumns(): Column[] {
  const key = (kind: number, index: number): number => CROWD_KINDS[kind]!.motion.attackTimes[index]!;
  return [
    { label: 'rest', at: () => rest },
    { label: 'walk 1/4', at: () => ({ ...rest, gaitPhase: 0.25, gaitWeight: 1 }) },
    { label: 'walk 3/4', at: () => ({ ...rest, gaitPhase: 0.75, gaitWeight: 1 }) },
    { label: 'attack wind-up', at: (_t, kind) => ({ ...rest, attackTime: key(kind, 1) }) },
    { label: 'attack strike', at: (_t, kind) => ({ ...rest, attackTime: key(kind, 2) }) },
    { label: 'hit', at: (_t, kind) => ({ ...rest, hitTime: CROWD_KINDS[kind]!.motion.hitTimes[1] }) },
  ];
}

function loopColumns(): Column[] {
  return [
    { label: 'walk', at: (t, kind) => ({ ...rest, gaitPhase: (t * ENEMY_KINDS[kind]!.speed) / ENEMY_KINDS[kind]!.stride, gaitWeight: 1 }) },
    { label: 'attack', at: t => ({ ...rest, attackTime: t % (ATTACK_S + 0.6) < ATTACK_S ? t % (ATTACK_S + 0.6) : -1 }) },
    { label: 'hit while walking', at: (t, kind) => ({ ...rest, gaitPhase: (t * ENEMY_KINDS[kind]!.speed) / ENEMY_KINDS[kind]!.stride, gaitWeight: 1, hitTime: t % (HIT_S + 0.8) < HIT_S ? t % (HIT_S + 0.8) : -1 }) },
  ];
}

async function mountGallery(root: HTMLElement, search: string): Promise<void> {
  const params = new URLSearchParams(search);
  const loop = params.get('mode') === 'loop';
  const distance = Number(params.get('distance') ?? 12);
  const show = params.get('show');
  const shown: Record<string, string[]> = { attack: ['attack wind-up', 'attack strike'], hit: ['rest', 'hit'], walk: ['walk 1/4', 'walk 3/4'] };
  const columns = loop ? loopColumns() : poseColumns().filter(column => show === null || shown[show]?.includes(column.label) === true);

  const canvas = document.createElement('canvas');
  canvas.className = 'spike-scene';
  root.append(canvas);
  const caption = document.createElement('p');
  caption.style.cssText = 'position: absolute; inset: 0.5rem auto auto 0.5rem; margin: 0; padding: 0.25rem 0.5rem; background: var(--color-bg); color: var(--color-text); font: 13px ui-monospace, monospace;';
  caption.textContent = `Rows, front to back: ${CROWD_KINDS.map(kind => kind.name).join(', ')}. Columns: ${columns.map(column => column.label).join(', ')}.`;
  root.append(caption);

  const ratio = Math.min(2, window.devicePixelRatio || 1) * 2;
  const { renderer } = await createRenderer(canvas, { height: Math.round(window.innerHeight * ratio), width: Math.round(window.innerWidth * ratio) });

  const world = new EcsWorld();
  world.registerComponent(Position3DDef);
  world.registerComponent(Velocity3DDef);
  world.registerComponent(EnemyDef);
  world.registerComponent(PoseDef);
  world.registerTag(EnemyTag);
  const placed: { column: number; id: EntityId; kind: number }[] = [];
  CROWD_KINDS.forEach((_, kind) => {
    columns.forEach((_column, column) => {
      const id = world.createEntity();
      const x = (column - (columns.length - 1) / 2) * COLUMN_M;
      // The tallest kind stands at the back, so no row hides another.
      const z = (1 - kind) * ROW_M;
      world.getStore(Position3DDef).set(id, { x, y: 0, z });
      world.getStore(EnemyDef).set(id, { attackAt: 0, attackCount: 0, fromX: x, fromZ: z, hitAt: 0, hitCount: 0, index: placed.length, kind, radius: ENEMY_KINDS[kind]!.radius });
      world.getStore(PoseDef).set(id, { ...rest, facing: FACING, scale: 1 });
      world.getTag(EnemyTag).add(id);
      placed.push({ column, id, kind });
    });
  });

  const scene = new Scene();
  scene.background = new Color('#101216');
  const sun = createSun();
  sun.follow(0, 0, 0);
  const crowd = new CrowdPass(CROWD_KINDS.map(() => columns.length));
  scene.add(createGround(), sun.light, sun.light.target, sun.fill, ...crowd.meshes);
  const camera = new PerspectiveCamera(40, window.innerWidth / window.innerHeight, 0.5, 400);
  camera.position.set(0, Math.sin(PITCH) * distance + 0.8, Math.cos(PITCH) * distance);
  camera.lookAt(0, 0.8, 0);

  const poses = world.getStore(PoseDef);
  const start = performance.now();
  const frame = (): void => {
    const t = (performance.now() - start) / 1000;
    for (const { column, id, kind } of placed)
      Object.assign(poses.get(id)!, columns[column]!.at(t, kind));
    crowd.update(world);
    renderer.render(scene, camera);
  };
  frame();
  await renderer.compileAsync(scene, camera);
  void renderer.setAnimationLoop(frame);
}

const root = document.querySelector<HTMLDivElement>('#app');
if (root)
  void mountGallery(root, window.location.search);
