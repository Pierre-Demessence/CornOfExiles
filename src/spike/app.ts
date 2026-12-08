import type { TickInfo } from '@pierre/ecs';

import { TickRunner } from '@pierre/ecs';
import { AnimationFrameTickSource } from '@pierre/ecs/modules/tick';
import { Position3DDef } from '@pierre/ecs/modules/transform-3d';
import { Color, PerspectiveCamera, Scene } from 'three/webgpu';

import type { CrowdNumbers } from '@/crowd/pass';
import type { FieldsCover } from '@/effects/fields';
import type { CameraView } from '@/world/camera-rig';
import type { TickContext } from '@/world/context';

import { cutAt } from '@/crowd/kind';
import { CROWD_KINDS } from '@/crowd/kinds';
import { createMarkerPass } from '@/crowd/marker';
import { kindCounts } from '@/crowd/pack';
import { CrowdPass } from '@/crowd/pass';
import { createFieldPass, measureFields } from '@/effects/fields';
import { FieldMeter } from '@/effects/share';
import { createGems } from '@/labels/gems';
import { LabelPass } from '@/labels/overlay';
import { syncThreeCamera } from '@/render/camera';
import { threeFrameScheduler } from '@/render/frame-loop';
import { createGround } from '@/render/ground';
import { createRenderer } from '@/render/renderer';
import { createSun } from '@/render/sun';
import { readCamera, ScreenProjector } from '@/world/camera-rig';
import { createSpikeWorld } from '@/world/world';

import type { Outcome, RunResult, SpikeError } from './result';
import type { ViewFrame } from './view-watch';

import { SpikeFailure } from './failure';
import { timeLoop } from './loop-timer';
import { clearPublished, publish } from './publish';
import { createReadout } from './readout';
import { parseSwitches } from './switches';
import { FrameLog, harvestGpuTimes, logCapacity, PhaseTracker, SPLIT_NOTE } from './timing';
import { enemiesInView, ViewWatch } from './view-watch';

export interface SpikeOptions {
  /** The drawing buffer, 3840 x 2160 unless a test asks for less. */
  height?: number;
  width?: number;
}

export interface SpikeHandle {
  dispose: () => void;
  /** The labels' pass once the page has made it, for tests that read the labels' boxes. */
  labels: () => LabelPass | undefined;
  /** Settles with the run's result, the loop time of a calibrating load, or an error. A free-running page settles only on an error. */
  outcome: Promise<Outcome>;
}

/** The step of the world is capped, so a long frame does not make the crowd jump (see the plan's World and script). */
const MAX_STEP_MS = 50;
/** Frames whose GPU time is missing beyond this share make a split run void. */
const MAX_INCOMPLETE_SHARE = 0.01;
const SETTLE_ROUNDS = 5;

function showError(root: HTMLElement, error: SpikeError): void {
  const message = document.createElement('p');
  message.className = 'spike-error';
  message.setAttribute('role', 'alert');
  message.textContent = error.message;
  root.append(message);
}

type TimestampPool = { timestamps?: Map<string, number> } | undefined;

/** The renderer's pool of resolved pass times (Three.js keeps it on the backend), when it has one. */
function renderPool(renderer: unknown): TimestampPool {
  return (renderer as { backend?: { timestampQueryPool?: { render?: TimestampPool } } }).backend?.timestampQueryPool?.render;
}

/**
 * Mounts the spike page into `root`: the scene canvas, the readout, and what the URL switches ask for (a run, the
 * clear-only canvas, the loop calibration). Failures show on the page and are published instead of a result.
 */
export function mountSpike(root: HTMLElement, search: string, options: SpikeOptions = {}): SpikeHandle {
  clearPublished(window);
  let settle: (outcome: Outcome) => void = () => {};
  const outcome = new Promise<Outcome>((resolve) => {
    settle = resolve;
  });
  let disposed = false;
  let finished = false;
  let labelPass: LabelPass | undefined;
  const cleanups: (() => void)[] = [];
  // Last in, first out: what was made after the renderer (the crowd, the marker, the loop) goes before it.
  const runCleanups = (): void => {
    for (const cleanup of cleanups.splice(0).reverse())
      cleanup();
  };

  const finish = (value: Outcome): void => {
    if (finished)
      return;
    finished = true;
    publish(window, value);
    settle(value);
  };
  const fail = (error: SpikeError): void => {
    console.error(`spike: ${error.code}: ${error.message}`);
    showError(root, error);
    finish({ error, kind: 'error' });
  };

  const start = async (): Promise<void> => {
    const switches = parseSwitches(search);
    const loopMs = timeLoop();
    if (switches.calibrate) {
      finish({ kind: 'loop', loopMs });
      return;
    }

    const canvas = document.createElement('canvas');
    canvas.className = 'spike-scene';
    root.append(canvas);
    const overlay = document.createElement('canvas');
    overlay.className = 'spike-readout';
    if (switches.stats)
      root.append(overlay);

    const split = switches.timing === 'split';
    const handle = await createRenderer(canvas, { height: options.height, trackTimestamp: split, width: options.width });
    const { chip, renderer, timestampQuery } = handle;
    cleanups.push(() => {
      void renderer.setAnimationLoop(null);
      void renderer.dispose();
    });
    if (disposed) {
      runCleanups();
      return;
    }
    renderer.onDeviceLost = info => fail({ code: 'device-lost', message: `The GPU device was lost: ${info.message}` });

    const width = options.width ?? canvas.width;
    const height = options.height ?? canvas.height;
    // The cleared canvas of the sync check has nothing in its world but the target and the camera.
    const spike = createSpikeWorld(width, height, {
      crowd: switches.clear ? 0 : switches.values.crowd,
      effects: !switches.clear && switches.values.effects,
      items: !switches.clear && switches.values.labels,
      seed: switches.values.seed,
    });
    const scene = new Scene();
    scene.background = new Color('#101216');
    const sun = createSun();
    // The cleared canvas of the sync check draws nothing: no ground, no crowd, no marker.
    const crowd = switches.clear ? undefined : new CrowdPass(kindCounts(switches.values.crowd), switches.way, CROWD_KINDS.map(kind => cutAt(kind, switches.values.cut, 'pieces')));
    const marker = switches.clear ? undefined : createMarkerPass();
    const fieldPass = spike.fields.length > 0 ? createFieldPass() : undefined;
    const gems = spike.items.length > 0 ? createGems(spike.world, spike.items) : undefined;
    if (!switches.clear) {
      scene.add(createGround(), sun.light, sun.light.target, sun.fill, ...crowd!.meshes);
      if (gems)
        scene.add(gems);
    }
    labelPass = spike.items.length > 0 ? new LabelPass(root, canvas, spike.world, spike.items) : undefined;
    cleanups.push(() => {
      labelPass?.dispose();
      labelPass = undefined;
      fieldPass?.dispose(scene);
      if (gems) {
        gems.geometry.dispose();
        (gems.material as { dispose: () => void }).dispose();
        gems.dispose();
      }
      marker?.dispose(scene);
      crowd?.dispose();
    });
    const threeCamera = new PerspectiveCamera();
    const readout = switches.stats ? createReadout(overlay, chip, switches.way, 'webgpu') : undefined;
    cleanups.push(() => readout?.dispose());

    // eslint-disable-next-line no-console -- the plan has the page log the chip, the backend and the counts.
    console.info(`spike: backend webgpu, chip ${chip.vendor} ${chip.architecture} (${chip.description || chip.device}), timestamp-query ${timestampQuery}, way ${switches.way}, crowd ${switches.values.crowd}, cut ${switches.values.cut}`);

    // A sync-on run needs GPU time; a chip without it cannot give a counted run.
    const noGpuTime = split && !timestampQuery;
    const reasons: string[] = noGpuTime ? ['The device has no timestamp-query feature, so a sync-on run has no GPU time and does not count.'] : [];

    const log = new FrameLog(logCapacity(switches.measureS), switches.timing);
    const phases = new PhaseTracker(switches.warmupS * 1000, switches.measureS * 1000);
    const watch = new ViewWatch({ enemies: spike.enemies.length, fields: spike.fields.length, labels: spike.items.length });
    const enemyProjector = new ScreenProjector();
    const fieldMeter = new FieldMeter();
    const cover: FieldsCover = { largest: 0, onScreen: true, smallest: 0 };
    const crowdNumbers: CrowdNumbers = { pieces: 0, triangles: 0 };
    // One frame's view checks, rewritten each measured frame rather than made anew.
    const viewFrame: ViewFrame = { enemiesInView: 0, fieldShareMax: 0, fieldShareMin: 0, fieldsOnScreen: true, labelsInView: 0, labelsMoved: 0 };
    let frameView: CameraView | undefined;
    let labelsInView = 0;
    const seenPasses = new Set<string>();
    const mainChannel = new MessageChannel();
    mainChannel.port1.onmessage = (event: MessageEvent<number>) => log.endMain(event.data, performance.now());
    cleanups.push(() => mainChannel.port1.close());
    let elapsedMs = 0;
    let frameStartMs = 0;
    let lastTriangles = 0;
    let lastDraws = 0;
    let logFull = false;

    const renderFrame = (): void => {
      const position = spike.world.getStore(Position3DDef).get(spike.target);
      if (position)
        sun.follow(position.x, position.y, position.z);
      const view = readCamera(spike.world, spike.camera);
      frameView = view;
      syncThreeCamera(view, threeCamera);
      crowd?.update(spike.world);
      marker?.render({ graph: scene, world: spike.world });
      fieldPass?.render({ graph: scene, world: spike.world });
      renderer.render(scene, threeCamera);
      // After the frame is sent to the GPU: the labels move while it draws, and the fields are measured as drawn.
      labelsInView = labelPass ? labelPass.update(spike.world, view) : 0;
      if (fieldPass)
        measureFields(spike.world, view, fieldMeter, cover);
    };

    // The crowd's counts, the marker and the fields are in place before the shaders compile, so all of them compile.
    crowd?.update(spike.world);
    marker?.render({ graph: scene, world: spike.world });
    fieldPass?.render({ graph: scene, world: spike.world });
    await renderer.compileAsync(scene, threeCamera);
    if (disposed) {
      runCleanups();
      return;
    }

    const source = new AnimationFrameTickSource(threeFrameScheduler(renderer));

    const finalize = async (): Promise<void> => {
      source.stop();
      // Frames still in flight: their GPU times resolve a frame or two late, their main-thread messages in order.
      for (let round = 0; round < SETTLE_ROUNDS; round++) {
        if (!split || log.pending === 0)
          break;
        await renderer.resolveTimestampsAsync('render');
        harvestGpuTimes(renderPool(renderer)?.timestamps, log, seenPasses);
        await new Promise<void>(resolve => setTimeout(resolve, 20));
      }
      const summary = log.summarize();
      const incompleteShare = summary.incomplete / Math.max(1, log.frames);
      if (logFull)
        reasons.push(`The run needed more than the ${log.capacity} frames its log holds.`);
      if (incompleteShare > MAX_INCOMPLETE_SHARE)
        reasons.push(`${summary.incomplete} of ${log.frames} frames never got both of their times.`);
      if (summary.frames === 0 && !noGpuTime)
        reasons.push('No frame was measured.');
      reasons.push(...watch.reasons());
      const result: RunResult = {
        avgFps: summary.avgFps,
        chip,
        counted: reasons.length === 0,
        counts: {
          ...watch.counts(),
          crowdPieces: crowdNumbers.pieces,
          crowdTriangles: crowdNumbers.triangles,
          frameDraws: lastDraws,
          frameTriangles: lastTriangles,
        },
        frames: summary.frames,
        incompleteFrames: summary.incomplete,
        loopMs,
        low1Fps: summary.low1Fps,
        measureMs: switches.measureS * 1000,
        medianFps: summary.medianFps,
        reasons,
        switches: switches.values,
        timestampQuery,
        timing: switches.timing,
        timingNote: split ? SPLIT_NOTE : null,
        warmupMs: switches.warmupS * 1000,
        way: switches.way,
      };
      finish({ kind: 'result', result });
    };

    const runner = new TickRunner<TickContext>({
      contextFactory: info => ({ dtMs: Math.min(info.deltaMs ?? 0, MAX_STEP_MS), world: spike.world }),
      getWorld: () => spike.world,
      onTickComplete: (_ctx, info: TickInfo) => {
        if (finished)
          return;
        try {
          const deltaMs = info.deltaMs ?? 0;
          elapsedMs += deltaMs;
          const phase = switches.run ? phases.at(elapsedMs) : 'warmup';
          if (phase === 'done') {
            void finalize().catch(error => fail({ code: 'run-failed', message: String(error) }));
            return;
          }
          const frameId = renderer.info.frame;
          renderFrame();
          readout?.draw(deltaMs);
          if (phase === 'measure' && noGpuTime) {
            void finalize().catch(error => fail({ code: 'run-failed', message: String(error) }));
            return;
          }
          // Every frame, the warm-up's too, so the pool of timestamp queries never fills.
          if (split && !noGpuTime)
            void renderer.resolveTimestampsAsync('render').then(() => harvestGpuTimes(renderPool(renderer)?.timestamps, log, seenPasses));
          if (phase === 'measure') {
            const index = log.begin(frameId, deltaMs, frameStartMs);
            if (index < 0) {
              logFull = true;
              void finalize().catch(error => fail({ code: 'run-failed', message: String(error) }));
              return;
            }
            lastTriangles = renderer.info.render.triangles;
            lastDraws = renderer.info.render.drawCalls;
            crowd?.liveNumbers(crowdNumbers);
            viewFrame.enemiesInView = spike.enemies.length > 0 && frameView ? enemiesInView(spike.world, frameView, enemyProjector) : 0;
            viewFrame.fieldShareMax = cover.largest;
            viewFrame.fieldShareMin = cover.smallest;
            viewFrame.fieldsOnScreen = cover.onScreen;
            viewFrame.labelsInView = labelsInView;
            viewFrame.labelsMoved = labelPass ? labelPass.moved : 0;
            watch.record(viewFrame);
            if (split)
              mainChannel.port2.postMessage(index);
          }
        }
        catch (error) {
          fail({ code: 'run-failed', message: error instanceof Error ? error.message : String(error) });
        }
      },
      scheduler: spike.scheduler,
      source,
    });
    // Subscribed before the runner's own handler, so it runs first and stamps the start of the frame's callback.
    const unsubscribeStart = source.subscribe(() => {
      frameStartMs = performance.now();
    });
    cleanups.push(unsubscribeStart, () => runner.stop());
    runner.start();
  };

  void start().catch((error: unknown) => {
    if (error instanceof SpikeFailure)
      fail(error.toError());
    else
      fail({ code: 'run-failed', message: error instanceof Error ? error.message : String(error) });
  });

  return {
    labels: () => labelPass,
    dispose: () => {
      disposed = true;
      runCleanups();
      root.replaceChildren();
    },
    outcome,
  };
}
