# M1 Stack check

Goal: before any gameplay, show that one browser page on our stack keeps 300 animated enemies, 500 floor labels and five big see-through spell effects on a 4K canvas at 60 fps on the RTX 4080, and at 30 fps with the processor slowed 4×. Then pick how enemies are animated, and how detailed they can be, for M2.

## Acceptance criteria

- **AC1** After M1.1, `npm run lint`, `npm test` and `npm run build` pass; `AGENTS.md` and `docs/decisions.md` keep their committed text, and `AGENTS.md` gains the template's commands, layout and conventions; `three` and `@types/three` share a minor version. Check: the commands and `git diff`.
- **AC2** When the page gets no WebGPU device with core features (the WebGL 2 fallback, or a compatibility-mode device, where Three.js turns MSAA off), it shows an error and publishes it instead of a result, and the bench writes no line for that run. Check: a browser test that hides `navigator.gpu`; a unit test on the bench's handling of an error.
- **AC3** Each run logs the chip the page got (`GPUDevice.adapterInfo` vendor and architecture). The bench refuses a run when that chip is not the run's, when the RTX 4080's median load passes 20% before or after it, or while Wallpaper Engine runs. Check: unit tests (CorniSand's, copied, and the chip match); M1.2's narrowed runs.
- **AC4** Each run logs its timing method and its 1% low over 30 s after a 5-s warm-up: frame deltas when the sync check finds the display's sync off on that chip, else per frame the larger of GPU time and main-thread time. The slowed run logs its measured slow-down and counts only at 3× or more. Check: unit tests on the sync verdict and the slow-down; a browser test with short phases; M1.2's narrowed runs.
- **AC5** A run counts only when, through the measured 30 s and for each cost turned on, every enemy's centre and all 500 labels stay in view and each spell field lies wholly on screen covering 20% ±1 point of it. The run logs the fewest enemies and labels in view, the smallest field share, the crowd's moving pieces and triangles (live enemies × their kind's numbers × passes) and the frame's triangles (`renderer.info`). Check: a browser test with short phases; the bench's lines.
- **AC6** Enemies are world entities of three kinds whose builders yield the table's pieces and triangles within 10% (as first built; AC13 may cut them). Turning the crowd off drops the frame's draws by six (three kinds, in the view and the shadow pass), at 300 enemies and at 30. Check: a unit test on the builders; a browser test on `renderer.info`.
- **AC7** From a seed, every enemy walks, attacks and plays a hit within 15 s; from 10 s on, no two enemies overlap by more than 10% of the smaller radius; the same seed and frame times give the same world. Check: unit tests.
- **AC8** Both ways draw the same frame of the same world: at most 0.5% of pixels differ by more than 8/255. Check: a browser test with ProcPlanet's `readFrame`, copied to `src/test/read-back.ts`.
- **AC9** Labels never overlap, and each stays centred above or below its item's point on screen as the camera moves. Check: unit tests on the placement; a browser test on the labels' boxes.
- **AC10** Each switch removes only its cost: `crowd=0` leaves no enemy and no crowd draw, `labels=0` no item and no label, `effects=0` no field. When a gated run fails, the bench repeats it once per cost with that cost off and prints which removal passes. Check: a browser test; a unit test on the repeat.
- **AC11** The bench prints, per run and way, the 1% low, pass or fail and the margin (1000 ÷ target fps − 1000 ÷ 1% low); per way, its tighter gated margin; and it names the winner, the way with the largest tighter margin among those passing both gated runs. Each run appends a line to `bench/results.jsonl`. Check: unit tests on the table and the winner; M1.7's runs.
- **AC12** M1 is done when at least one way passes both gated runs; D4, `docs/technical/speed.md` and `AGENTS.md` then record the body type, the way, the budget and the bench. Check: M1.7's lines in `bench/results.jsonl`.
- **AC13** When a gated run fails with the crowd as its cost, the crowd is cut kind by kind along a ladder that ends at six pieces and 1,000 triangles: shape detail first when the full-speed run fails, pieces first when only the slowed run does. Each cut is re-run and logged in `bench/results.jsonl`, and the first set that passes is the budget. At the ladder's end, or when labels or effects are the cost, the item stops as Blocked with the D2, D3 or D1 question. Check: a unit test on the ladder; the logged lines.

## Design

### Enemies

Body type: rigid parts. An enemy is a set of separate shapes made by code (lathe profiles, capsules, extrusions, noise-displaced spheres), each turned whole about its joint; no surface bends. D2 judges this the cheaper body type, and the three kinds are built of hard jointed parts (bone, chitin, stone), so it also looks right. Colors are baked per vertex (noise, darker joints) under one `MeshStandardNodeMaterial` per kind; each enemy gets a seeded scale within ±8%. The radius is what the push-apart keeps clear.

| Kind | Size | Radius | Moving pieces | Pieces | Triangles |
| --- | --- | --- | --- | --- | --- |
| Skeleton warrior | 1.8 m tall | 0.4 m | pelvis, ribcage with spine, skull, jaw, 2 upper arms, 2 forearms (the right holds a sword), 2 thighs, 2 shins | 12 | 2,400 |
| Cave spider | 1.4 m across | 0.7 m | body, abdomen, 2 fangs, 8 legs of 2 segments | 20 | 2,000 |
| Stone golem | 2.6 m tall | 0.9 m | hips, torso, head, 2 upper arms, 2 forearms with fists, 2 thighs, 2 shins | 11 | 3,200 |

100 of each make 4,300 pieces and 760,000 triangles per pass, and the crowd is drawn twice (the view and the sun's shadow). The counts the passing runs log are M2's enemy budget.

Motion is data. Each piece has a parent, a pivot and three rotation channels; a channel's angle is a walk (two harmonics of the gait phase, times the gait weight) plus an attack (four keys over 0.8 s, eased) plus a hit (three keys over 0.4 s). The gait phase advances with the distance walked, so feet do not slide, and the gait weight follows speed, so the walk fades when an enemy stops to attack. Skeleton: arm swing and jaw chatter, an overhead chop, the head snapped back. Spider: an alternating four-leg gait, a rearing fang strike, legs splayed. Golem: a heavy stomp with a torso sway, a two-fist slam, a torso twist. An enemy's whole pose follows from eight values: x, z, facing, scale, gait phase, gait weight, attack time, hit time.

### Two ways to animate

- `cpu`: each frame TypeScript evaluates every piece's channels over preallocated typed arrays, composes each chain from its root and writes one 3×4 matrix per piece (4,300 × 48 bytes). The vertex stage applies the matrix to position and normal.
- `gpu`: each frame the CPU writes the eight values per enemy (300 × 32 bytes). The vertex stage evaluates its piece and that piece's ancestors (at most four levels) from per-kind tables in TSL uniform arrays.

They differ in method only: same tables, same look (AC8). The `way` switch picks one; both stay on the spike page after M1 to measure later enemies, and the game uses the winner.

### Drawing the crowd in batches

Not `Scene3DRenderer`, which keeps one object per entity. A game-side crowd pass owns one `Mesh` per kind: the kind's pieces merged into one geometry with a per-vertex piece index, and a `MeshStandardNodeMaterial` whose `positionNode` (as ProcPlanet's `displacedPosition` in `src/render/globe.ts`) reads the instance's data from an `instancedArray` storage buffer by `instanceIndex`. Each frame the pass packs a kind's live enemies densely and sets `mesh.count`; frustum culling is off. That is one draw per kind per pass whatever the crowd size, and the shadow pass reuses `positionNode`. `Scene3DRenderer` draws the few single objects (the five spell fields, the target marker), as ProcUniverse's `src/render/three/body-passes.ts` does.

### Scene

- Renderer: ProcPlanet's `createRenderer` (`src/render/renderer.ts`), WebGPU only, MSAA 4×, a 3840×2160 drawing buffer at pixel ratio 1 scaled by CSS to the window, no post-processing.
- Ground: a large plane shaded with TSL MaterialX noise (packed dirt and flagstones). Light: a sun whose 2048² shadow map follows the target, plus a hemisphere fill; only enemies cast shadows.
- Camera: the engine's `makeCamera3D` with an orbit rig that follows the target without smoothing (`makeCameraRigSystem`), so the fields' screen shares stay constant: pitch 55°, vertical field of view 40°, and a distance (about 35 m) tuned until the crowd, the items and the fields stay in view all along the path. It is copied into a `PerspectiveCamera` each frame as ProcPlanet's `syncThreeCamera` does (`src/app/app.ts`).
- Loop: the engine's `AnimationFrameTickSource`. Each frame resets `renderer.info` before rendering, since only Three.js's own animation loop resets it. Shaders compile (`compileAsync`) before the warm-up.

### World and script

Enemies, items, fields and the target are entities; the engine's `Position3D` and `Velocity3D` plus numeric game components hold their state. `?seed=` (default 1) fixes spawns (scattered within 12 m of the path's centre), scales, item spots and names, and each enemy's attack (about every 2.5 s) and hit (about every 3 s) times; the switches do not change them. The target walks a closed figure-eight about 8 m across at 4 m/s. Enemies `seek` it and keep apart with `separation` (neighbours from a `ContinuousHashGrid2D`) and up to four push-apart passes per frame; `makeVelocityIntegration3DSystem` moves them, and an attacking enemy stops. The world steps by the measured frame time, capped at 50 ms: runs at different speeds simulate slightly different crowds, which is accepted, since the work per frame is the same. No input, no game rules.

### Labels and spell fields

- Labels: one `div` per item in an overlay of 3840×2160 CSS pixels, scaled with the canvas. Items lie on a jittered grid over the area that stays in view along the whole path. Text (seeded names of one to four words, 24 px, padded 6 px by 12 px) and size are set once. Each frame the page projects the items (`worldToScreen`), places the labels with a pure function (top to bottom; each just above its item, pushed up until clear, or down where it would leave the screen; a grid finds neighbours) and moves each by `transform: translate3d()`, so the browser moves a layer instead of repainting. Not the engine's `DomRenderer`, which places 2D positions through `left` and `top`. Plain boxes in the template's color tokens; this placement and look are stand-ins, and M2.3 chooses the real ones from pictures. Each item is a small gem, all in one `InstancedMesh`.
- Spell fields: five ground discs following the target at overlapping offsets. One TSL material (MaterialX noise, polar swirl, soft rim; additive, depth-tested, no depth write) with five parameter sets: fire, frost, arcane, poison, storm. Each radius is set at load for 20% of the canvas; each frame the page measures the share from the projected outline (64 points).

### Spike page

`spike.html`, a second page in the Vite build (`index.html` stays the template's page until M2.1 makes it the game), desktop only. URL switches: `way=cpu|gpu`, `crowd=<count>` (300; 0 turns it off), `labels=0|1`, `effects=0|1`, `seed`, `stats=0|1` (the engine's `drawStatsOverlay` on a 2D canvas over the scene, plus chip and way; off in runs), `timing=deltas|split`, `run=1` (warm-up then measure, lengths overridable), `clear=1` (a cleared canvas only, for the sync check). It logs the chip, the backend and the counts, and publishes a run's result, or its error, as JSON on `window`.

### Bench

`npm run bench` runs `bench/bench.ts` with Node's type stripping, as CorniSand does. It builds, serves `vite preview` on port 5183, and for each run and way:

1. Checks that the PC is idle with CorniSand's GPU check, copied with its tests (the "GPU check" block of `tests/bench-log.test.ts`): from `bench/bench-log.ts`, `IDLE_MAX`, `BLOCKING_PROCESSES`, `parseGpuSample`, `median`, `isBusy`, `parseEngineUse`, `describeBusy`, `parseTasklist`, `findBlockers` and `describeBlockers`; from `bench/bench.ts`, `sampleGpu`, `engineUse`, `runningBlockers`, `busyReason`, `requireIdle`, `Refusal` and `sleep`; and `bench/gpu-engines.ps1`. Its run-line, fingerprint, compare and table code stays behind.
2. Finds the chip: reads the adapter ids from Windows' `GPU Adapter Memory` counters, matches each to its chip with a short headless launch reading `adapterInfo`, then launches with `--use-adapter-luid`.
3. Opens Playwright's Chromium in a visible window maximized on the primary display, with `--disable-gpu-vsync --disable-frame-rate-limit --enable-unsafe-webgpu`. For the slowed run it first loads the page with the throttle off to time a fixed JS loop, then sets CDP `Emulation.setCPUThrottlingRate` to 4 and reloads.
4. Waits for the result or the error, closes the browser, checks idle again and, after a result, appends a line to `bench/results.jsonl` (`merge=union`): date, commit and dirty flag, browser version, chip and driver, run, way, switches, timing method, 1% low, average, margin and counts.

Options narrow the runs, ways, switches and phase lengths. The runs: the RTX 4080 at full speed and slowed 4× (gated), and the integrated chip at full speed (recorded; its frames cross to the RTX 4080, which drives both displays), each with both ways.

### Reading frame times

Before a chip's runs, the bench runs the clear-only page 3 s with the sync flags and 3 s without; sync counts as off when the first's median frame rate passes 1.5× the second's. Sync off: a frame's time is the delta between animation frames. Sync on: it is the larger of the frame's GPU time (timestamp queries through `trackTimestamp`, resolved every frame so the query pool never fills) and its main-thread time (from the animation-frame callback's start to a `MessageChannel` message posted at its end, which runs after the browser's style, layout and paint); this misses the browser's compositing, and the run says so. A chip without the `timestamp-query` feature has no GPU time, so its sync-on runs do not count. Times are wall-clock. A fresh `FrameStats` sized for every frame of the 30 s starts when the 5-s warm-up ends, and its `low1Fps` is the 1% low.

With the CPU slowed the method is the same, and the throttle is on before the run's page loads, so the warm-up runs slowed too. Chrome slows only the page's main thread, pausing it in short slices; the GPU process and the compositor run at full speed. All game work runs on that thread: the world, the `cpu` way's matrices, label placement and Three.js's command recording. The run counts only when the fixed JS loop takes at least 3× as long as in the throttle-off load just before it.

### When a run fails

The bench repeats a failing gated run once per cost with that cost off and prints which removal passes. A failing crowd follows AC13, as this plan approves: each kind's ladder is written with its builders, coarser shapes for fewer triangles and merged neighbours for fewer pieces.

Out of scope: input, game rules, a hero model, item models beyond the gem, sound, post-processing (measured when the look first adds it), the WebGL 2 fallback, phones, the look of labels and of the readout.

## Checklist

Status: M1.1 to M1.6 done; next is M1.7.

Launch condition: no game and no Wallpaper Engine running, and nobody using the PC while the bench opens visible browser windows (a few minutes in M1.2, about ten in M1.7). Each item updates `AGENTS.md`'s commands and layout for what it adds.

### M1.1 Scaffold

- [x] In the project folder, run `npx S:/Dev/Web/Packages/create-corniflex . --overwrite --browser-tests --pm npm --skip-install`, then `git checkout -- AGENTS.md docs/decisions.md` to restore ours (the plan's commit holds them); keep the template's `docs/backlog.md`. Merge the template's commands, layout, conventions and brand invariant into `AGENTS.md`, and drop the Stack line saying the folder holds only docs. Name "Corn of Exiles" in `brand.json` and in the README (with the `user-docs` skill).
- [x] `npm install` and `npx playwright install chromium`, then add `three` and `@pierre/ecs` (`file:../Entity-Cornponent-System-Engine`), and `@types/three` as a dev dependency; `three` and `@types/three` at `^0.187.0`, the newest past the 7-day age gate. These are approved with this plan. Run `npm audit --audit-level=moderate`.
- [x] `vite.config.ts`: dev port 5182 and preview port 5183, both strict; `optimizeDeps` for `three/tsl` and `three/webgpu`; a `browser-webgpu` project as ProcPlanet's (`--enable-unsafe-webgpu`, `screenshotDirectory: 'test-failures'`); the unit project also runs `bench/**/*.test.ts`. `.gitignore` adds `test-failures` and `.vitest`; `tsconfig.node.json` includes `bench/`. CI as ProcPlanet's: the engine checked out beside the game at its current commit, the unit project only.
- [x] Check AC1.
- Visible after: nothing: the template's sample page.
- Needs you: nothing.

### M1.2 Page shell and bench

- [x] `spike.html`, added to the build's inputs (Vite's multi-page setup), and `src/spike/` (switches, run mode, timing, result, readout), `src/render/` (renderer, ground, sun), `src/world/` (world, camera rig); the template's example files go.
- [x] `bench/` as designed, its pure parts unit-tested (sync verdict, chip match, slow-down, error handling, margin, table, winner); `npm run bench`; `.gitattributes` gets `bench/results.jsonl merge=union`.
- [x] Check AC2–AC4 with unit tests and browser tests with short phases, and that `npm run build` emits `dist/spike.html`; run a narrowed bench on the bare ground, full speed and slowed, on each chip, which also proves the chip switch and the sync flags in a visible window; look at a headless screenshot of the page.
- Visible after: <http://localhost:5182/spike.html> shows the ground and a speed readout; `npm run bench` opens browser windows and prints a table.
- Needs you: nothing. If the integrated chip cannot be chosen in a visible window, its run is logged as not run with the reason, and the final report says so.
- Decided during the run: the page's frame loop runs on Three.js's own animation loop, handed to the engine's `AnimationFrameTickSource` as its `raf` (`src/render/frame-loop.ts`), instead of the tick source's own `requestAnimationFrame`. Why: only Three.js's loop advances its node frame, which the sun's per-frame light update and the GPU timestamps' frame ids depend on, and it resets `renderer.info` (the Scene note's reset is then automatic). The alternative, calling the renderer's private `_nodes.nodeFrame.update()` each frame, reaches into internals. To change it, replace `threeFrameScheduler` in `src/spike/app.ts` and call that update before each render.
- Decided during the run: GPU timestamps (`trackTimestamp`) are on only for `timing=split` runs, so a `deltas` run pays for no queries. To change it, pass `trackTimestamp: true` in `createRenderer`'s call in `src/spike/app.ts`.
- Decided during the run: the bench stops (a refusal, no line) when the page reports an error, or when the RTX 4080 cannot be chosen (no adapter starts WebGPU, or a window lands on another chip), but logs the integrated chip's runs as not run in those two cases and goes on (`chipProblemAction` in `bench/measure.ts`). `npm run bench` builds with Vite's API (`build()`, no `tsc -b`, which `npm run build` already runs) and serves with `preview()`. To change either, edit `main()` in `bench/bench.ts`.
- Decided during the run: `build.chunkSizeWarningLimit` is 1200 in `vite.config.ts`. Why: `three` is one chunk of about 880 kB in the spike page, and Vite's 500 kB warning would repeat at every bench build and `npm run build`. To change it, delete the `build` block.
- Decided during the run: the copied idle code lives in `bench/gpu-check.ts` (the pure functions and constants, with `gpu-check.test.ts`) and `bench/idle.ts` (`sampleGpu`, `busyReason`, `requireIdle`, `Refusal`, `sleep`), not in `bench/bench-log.ts` and `bench/bench.ts` as the Design text says, which names CorniSand's files. `bench/measure.ts` holds the new pure code and `bench/bench.ts` the CLI. To change it, move the exports and fix the imports.

### M1.3 World and script

- [x] `src/world/`: components, seeded spawning, the target's path, attack and hit times, steering, push-apart, stepping.
- [x] Check AC7 with unit tests.
- Visible after: nothing: no enemy is drawn yet.
- Needs you: nothing.
- Decided during the run: an enemy's radius is its kind's radius times its seeded scale, and the target is a point that enemies do not push away (no hero disc). Why: the plan fixes the kinds' radii but also the ±8% scale, and nothing in M1 needs a hero body. To change it, edit `spawnEnemies` in `src/world/spawn.ts` (radius) or add the target as a fixed disc in `src/world/push-apart.ts`.
- Decided during the run: 300 enemies of these radii cover 458 m² of footprint, more than the 452 m² of the 12 m spawn disc, so the spawn overlaps and the crowd settles into a blob of about 14 m radius. To keep four push-apart passes enough (AC7: no overlap above 10% of the smaller radius from 10 s on), an enemy slows to 25% of its speed when a neighbour is in its way and within 0.25 m (or two steps, if more) of touching (`FREE_FLOOR`, `MARGIN_M`, `IN_THE_WAY` in `src/world/steering.ts`), and the push moves each pair 1.4 times the overlap (`RELAX` in `src/world/push-apart.ts`). The overlap check passes for seeds 1 and 5 at 60 fps, constant 4, 33 and 50 ms frames and an uneven 6 to 50 ms pattern. The price: the pressed crowd mostly stands. Measured from 10 to 15 s at 60 fps, only about 2% of the enemies ever reach a gait weight of 0.5 (a stride; seeds 1 to 3), and 46% to 57% sit at 0.15 or more at any moment (seeds 1 to 4) (a creep, the floor's 0.25 of full speed); the rest stand in the pile. So a majority does not walk at full stride, and M1.7's look check will show a pile around the target with a few enemies striding at its edge. `world.test.ts` asserts every enemy reaches 0.15 within 15 s, a creeping share above 30% and at least 3 striders. The alternative, a higher floor, lets more enemies walk but fails the overlap check (measured: a floor of 35% overlaps by up to 16%, of 60% by up to 38%). To change it, raise `FREE_FLOOR` and `PUSH_PASSES` together and rerun `src/world/world.test.ts`.
- Decided during the run: the camera's distance is 48 m, up from 35 m (`CAMERA_DISTANCE_M` in `src/world/camera-rig.ts`; pitch 55° and field of view 40° stay). Measured over 30 s runs of the 300 enemies, the crowd's centres, relative to the target, reach about 15.7 m toward the viewer and 16 m away from it, and the view needs 44.3 m at 60 fps and 46.7 m at the page's 50 ms cap; at 35 m the ground in view reaches only 12.4 m below the target and 20.9 m above it, and the crowd was out of view in most frames. 48 m leaves about 3% over the 50 ms case. `world.test.ts` checks every enemy centre against `groundFootprint` in every frame of each run. The items lie in the part of the view that holds along the whole path (`stableArea` in `src/world/spawn.ts`, reshaped in M1.6) and the fields are sized at load, so both follow the distance.

### M1.4 Enemy kinds and the cpu way

- [x] `src/crowd/`: the three kinds' piece builders, motion tables and cut ladders, the TypeScript evaluator, the crowd pass and its material, the target marker; shadows on.
- [x] Check AC6 with a unit and a browser test; look at headless screenshots of a walk, an attack and a hit.
- Visible after: the spike page shows 300 enemies chasing a marker, with shadows.
- Needs you: nothing.
- Decided during the run: the motion curves, which M1.5's TSL evaluator must copy. A piece turns by `Rx · Ry · Rz` (Three.js's Euler order `XYZ`) about its pivot, with axes and pivots of the rest pose in model space, after its parent. An attack's curve runs from rest at 0 s through its four keys (at the kind's four key times, `attackTimes`) back to rest at 0.8 s, and a hit's from rest through its three keys back to rest at 0.4 s, with smoothstep easing on each segment; a walk channel is packed as the coefficients of sin θ, cos θ, sin 2θ and cos 2θ (θ = 2π × gait phase). The reference M1.5 copies is `poseMatrices` and `locate` in `src/crowd/evaluate.ts`: a time falls in the first segment whose end it is below (`t < end`), five segments for the attack and four for the hit, eased by smoothstep of the share u through the segment; the placement scales, then turns by the facing about +Y, taking (0, 0, 1) to (sin f, 0, cos f), then moves to (x, 0, z); the walk terms are multiplied by the gait weight; and the gait phase, a sum that grows without end, is wrapped to its fraction before the 2π, in the `cpu` way too, so the GPU must wrap it the same way (`fract`) to stay accurate in 32-bit floats. Why: the plan's "four keys over 0.8 s, eased" then starts and ends every move at rest, so a move never jumps. The alternative, four free keys spanning the whole move, lets a move start away from rest. To change it, edit `channelAngles` and `poseMatrices` in `src/crowd/evaluate.ts` and `packMotion` in `src/crowd/motion.ts` (and M1.5's TSL copy).
- Decided during the run: each kind has three shape detail levels and its merge rungs in `src/crowd/{skeleton,spider,golem}.ts` (`DETAIL`, `merges`); `cutLadder` in `src/crowd/kind.ts` lowers detail then merges (or the reverse), and both orders end at six pieces and 920, 986 and 960 triangles (skeleton, spider, golem). Full detail: 2,348, 1,906 and 3,380 triangles, within 6% of the table. A merged piece's shapes follow the piece it joins (spider: leg tips into legs, fangs into the body, neighbouring legs into pairs). The alternative, a ladder of finer steps, costs more bench runs in M1.7. To change it, edit those arrays.
- Decided during the run: a dev-only page, `crowd-gallery.html` with `src/crowd/gallery.ts`, shows each kind posed (`?show=walk|attack|hit`) or looping (`?mode=loop`) close up; it is not a build input, so the bench never loads it. Enemies also receive shadows (`receiveShadow`), and the renderer's shadow map is on in `createRenderer`. The target marker is a gold ring and a floating crystal, unlit (`src/crowd/marker.ts`). To change them, edit those files.

### M1.5 The gpu way

- [x] `src/crowd/`: the TSL evaluator from the same tables, behind `way=gpu`; ProcPlanet's `readFrame` copied to `src/test/read-back.ts`.
- [x] Check AC8 with a browser test; look at a headless screenshot with `way=gpu`.
- Visible after: `?way=gpu` shows the same crowd.
- Needs you: nothing.
- Decided during the run: the `gpu` way uploads the gait phase as its fraction, taken in 64 bits on the CPU (`packPose` in `src/crowd/pack.ts`), and the vertex stage wraps it again with `fract` before the 2π. Why: the phase is a sum that grows without end, and a 32-bit float holding the raw sum loses its fraction over a long run; the `cpu` way also wraps in 64 bits. The alternative, uploading the raw sum and wrapping only on the GPU, drifts from the `cpu` way as a run goes on. To change it, write `pose.gaitPhase` unwrapped in `packPose`.

### M1.6 Labels and spell fields

- [x] `src/labels/` (placement, overlay, gems) and `src/effects/` (fields and their material).
- [x] Check AC5, AC9 and AC10 with unit and browser tests; tune `CAMERA_DISTANCE_M` until the crowd, the items and the fields stay in view (AC5); look at a headless screenshot at full density.
- Visible after: the spike page shows 500 labels and five spell fields over the crowd.
- Needs you: nothing.
- Decided during the run: a label box is 36 px tall (24 px text on a 24 px line, padded 6 px by 12 px), labels touch with no space between them (a 1 px inset outline in `--color-muted` separates them), and they sit on rows one label high that scroll with the ground (`LabelPlacer` in `src/labels/placement.ts`, `src/labels/labels.css`); top to bottom, each goes just above its item and is pushed up row by row, or below where above leaves the screen. Why: 500 boxes of the measured text (11.7 to 11.9 px per character on average) cover 45% to 55% of the 4K screen, and free placement leaves gaps no label fits in: over a 30 s path, with 44 px boxes (the browser's normal line height) and the M1.3 spawn, only 410 of 500 labels stayed on screen in the worst frame, and 36 px boxes placed freely still lost up to 4. With rows, all 500 stay on screen through 30 s of the path for seeds 1 to 7, both in `placement.test.ts` (a model of 12 px per character plus 24 px, whose widths add up to 2 to 3% more than the real ones; 13 px loses up to 2) and in `placement.browser.test.ts` with the widths headless Chromium lays out. The headroom, measured there: labels 6% wider than the real ones still all fit on every seed; 10% wider loses up to 2 (seeds 3 and 6). Taking the nearer of above and below, or going bottom to top, fitted fewer. The alternative, the plan's free placement, fails AC5. To change it, edit `place` and `labels.css`; the placement and look are stand-ins until M2.3.
- Decided during the run: the items lie in a trapezoid that stays in view along the whole path, kept 240 px of a 2160-px screen clear of its sides so a centred label fits, and spread evenly on screen rather than on the ground: rows of equal screen height, about square cells across (`stableArea` and `spawnItems` in `src/world/spawn.ts`). Why: the M1.3 rectangle even on the ground packed the far third of the screen about three times as densely, where the labels ran out of room. The alternative, the M1.3 spawn, fails AC5 with any label placement measured. To change it, edit those two functions and their tests in `world.test.ts` and `camera-rig.test.ts`.
- Decided during the run: `CAMERA_DISTANCE_M` stays 48 m. The items and the fields are laid out for the view at load, so they stay in view at any distance, and a larger one barely helps the labels (measured with the M1.3 spawn and free placement of 44 px boxes: 410 of 500 at 48 m, 422 at 56 m, 432 at 72 m). To change it, edit `src/world/camera-rig.ts` and rerun `world.test.ts`, `placement.test.ts` and `share.test.ts`.
- Decided during the run: the five fields are world entities placed at fixed screen spots around the target (`FIELD_SPOTS` in `src/world/fields.ts`: the centre, then 29% and 71% across at 42% down, 36% and 64% across at 60% down), each with its own radius found at load for 20% of the screen; each draws with its own instance of the one field material (`createFieldMaterial` in `src/effects/material.ts`) whose look comes in as uniforms (`src/effects/looks.ts`), so all five share one shader. A disc has 64 sides, the outline the page measures. Why: spots on screen keep every field wholly on it at any screen shape (`share.test.ts`: 16:9 at three sizes). The alternative, offsets in metres, would need retuning with the camera. To change it, edit `FIELD_SPOTS`.
- Decided during the run: a run's view checks (AC5) live in `src/spike/view-watch.ts`: an enemy is in view when its centre, the point half its height (its kind's `height` times its scale, in `src/world/kinds.ts`) above its spot, projects onto the screen, as `world.test.ts` checks it too (at 48 m the worst frame keeps it 29 px of 1080 inside the edge, at 50 ms frames); a label when its box lies wholly on screen. The result's `counts` adds `enemies`, `labels`, `fields`, the worst frame's `enemiesInViewMin`, `labelsInViewMin`, `fieldShareMin`, `fieldShareMax`, `fieldsOffScreenFrames`, the labels' DOM cost (`labelsMovedMin` and `labelsMovedAvg`, the fewest and the average labels given a new position per measured frame), and `crowdPieces` and `crowdTriangles` (live enemies times their kind's numbers times two passes); a broken condition adds a reason and the run does not count. The bench's repeats of a failing gated run log `costOff` on their line and never count toward the winner (`repeatsFor`, `removalLines` in `bench/measure.ts`). To change it, edit those files and their tests.

### M1.7 Runs and result

- [ ] Run `npm run bench` with every run and way; if a run fails, follow "When a run fails".
- [ ] Record the result: the lines in `bench/results.jsonl`; `docs/technical/speed.md` (how speed is measured, the results, the enemy budget); D4 in `docs/decisions.md` (the body type, the way and why); in `AGENTS.md` the docs map and an invariant that an enemy stays within the budget or is measured first; the spike page's default `way` is the winner.
- [ ] Check AC11, AC12 and, after a cut, AC13.
- Visible after: the bench's table names the winning way and its margins, and `docs/technical/speed.md` holds the enemy budget.
- Needs you: look at the spike page and judge the enemies' look and motion (at the end).

Finishing, after the user's review: delete M1 from `docs/roadmap.md` with the lines that gate on it there and in `AGENTS.md`, point M2.2's budget at `docs/technical/speed.md`, and delete this plan in that commit.
