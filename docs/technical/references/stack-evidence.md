# Stack evidence

Outside facts behind the stack decisions (D1) and the art decision (D2), gathered on 2026-12-07 from the sources named, from the files of the `@pierre/ecs` engine and the developer's other projects, and from the dev PC. D2 allows any code technique, and a crowd's cost depends on it. The sources below cover bodies bent by a skeleton (the skinned-crowd example and forum thread), one merged shape drawn in a single call with its parts told apart in the shader (the single-draw-call showcase), and animation baked into textures (Babylon's documentation). None compares them, and the showcase gives no hardware, version or animation method. That separate shapes moved by code cost less than a body bent by a skeleton is a judgment: only rigid parts were measured (D4), and a different type is measured when it is first tried. Three.js and WebGPU status change within months: refresh a section when a decision that uses it is revisited. Nothing here was measured on this project; its measurements are in [speed](../speed.md).

## Three.js

Read on the `dev` branch on 2026-12-07; each linked file also exists at tag r187.

- **Release pace.** r187 (0.187.0) is the latest, published 2026-10-30. The seven before it: r180 2025-09-03, r181 2025-10-31, r182 2025-12-10, r183 2026-02-18, r184 2026-04-16, r185 2026-06-25, r186 2026-09-08. That is about one release every two months. Source: npm registry (`npm view three time`).
- **Renderer.** `WebGPURenderer` uses WebGPU and falls back to a WebGL 2 backend when the browser has none; `forceWebGL: true` forces WebGL 2. TSL shaders compile to WGSL or GLSL. Source: [WebGPURenderer manual](https://github.com/mrdoob/three.js/blob/r187/manual/pages/webgpurenderer.html).
- **Skinned crowd example.** `webgpu_skinning_instancing_individual`: many instances of one skinned character, each with its own animation time, skinned on the GPU through compute and storage buffers. Each instance's skeleton is still updated on the CPU. Source: [example](https://github.com/mrdoob/three.js/blob/r187/examples/webgpu_skinning_instancing_individual.html).

## Crowds of animated characters

- **Skinned meshes, one mixer each.** [Three.js forum, Nov–Dec 2023](https://discourse.threejs.org/t/optimization-of-large-amounts-100-1000-of-skinned-meshes-cpu-bottlenecks/58196), Three.js r158. The author's models have 900 triangles and 25 bones; no shadows. Frames dropped below 60 fps above about 200 meshes. The cost was the CPU (mixer updates, world-matrix updates of meshes and bones, scene traversal), not drawing. Reported fixes: animating every 4th frame reached 500 meshes at 60 fps, and sharing skeletons reached 1000 at 60 fps "on a low-end old laptop", after which the limit moved to drawing and the GPU. Other posters report 144 fps and 5 to 10 fps at 2000 instanced skinned meshes; hardware is not stated.
- **One draw call for a crowd.** [Three.js forum showcase, 2026-02-19](https://discourse.threejs.org/t/one-draw-call-massive-crowd-performance-engineering-in-three-js/89928). All characters share one merged geometry in one `InstancedMesh`, with a per-vertex ID that lets the shader treat head, body and legs differently; level of detail runs in the shader; far characters update less often. The author reports "up to 100,000 people" at the 240 fps cap with under 2 ms of GPU time. Hardware and Three.js version are not stated, and the post does not say how the characters are animated.

## Other engines

- **Godot 4.7** ([Exporting for the Web](https://docs.godotengine.org/en/stable/tutorials/export/exporting_for_web.html)). C# projects cannot be exported to the web. The web target is WebGL 2 (Compatibility renderer), without Forward+ or Mobile, and Godot has no WebGPU support. Single-threaded export is the default since 4.3; the threaded one needs cross-origin isolation headers.
- **Unity 6.6** ([forum announcement](https://discussions.unity.com/t/webgpu-out-of-experimental-in-unity-6-6/1734694), [manual](https://docs.unity3d.com/6000.6/Documentation/Manual/WebGPU-enable.html)). WebGPU is out of experimental and opt-in, added to the Web graphics API list. Manuals up to 6000.5 label it experimental.
- **Bevy 0.20**, released 2026-10-08 ([release notes](https://bevy.org/news/bevy-0-20/)). Its notes still describe editor building blocks (the Feathers widgets) and "design plans for the Bevy scene editor"; the 0.19 notes (2026-06-19, [bevy.org](https://bevy.org/news/bevy-0-19/)) call the Bevy Editor upcoming.
- **Babylon.js** (`@babylonjs/core` 9.38.1 on npm) documents baked vertex-animation textures for instances ([docs](https://github.com/babylonjs/documentation/blob/master/content/features/featuresDeepDive/animation/baked_texture_animations.md)).

## WebGPU in browsers

WebGPU ships in Chrome, Edge, Safari 26 and Firefox (Windows since 141, Apple-silicon Macs since 145). Linux and Android coverage is partial. Sources: [GPUWeb implementation status](https://github.com/gpuweb/gpuweb/wiki/implementation-status) (last edited 2026-05-28), [web.dev](https://web.dev/blog/webgpu-supported-major-browsers).

## Other projects by the developer

Read in the folders beside this project.

- **ProcPlanet** (`three` ^0.186.1) and **ProcUniverse** (`three` ^0.184.0) render through `three/webgpu` with TSL shaders (`../ProcPlanet/src/render/globe.ts`, `../ProcUniverse/src/lab/planet-lab.ts`). ProcUniverse uses the engine's `Scene3DRenderer` on `three/webgpu` (`../ProcUniverse/src/render/three/body-passes.ts`). ProcPlanet's `docs/decisions.md` D3 records the choice; two of its four `*.browser.test.ts` files import `three/webgpu`.
- **Cool3DThing** (`three` ^0.187.0) uses `WebGLRenderer` because the libraries it uses (`postprocessing`, `n8ao`) target WebGL, loads Quaternius model kits, and does not use `@pierre/ecs` (its `docs/decisions.md`: D2, D4 and D1).
- All three install `@types/three` at the same minor version as `three` (their `package.json`).
- **CorniSand**'s bench refuses to run while something else loads the RTX 4080 or while Wallpaper Engine runs: a game or a live wallpaper once made its timings 3 to 8 times too high (its `AGENTS.md`). Its idle check is in `bench/bench.ts` (`requireIdle`), `bench/bench-log.ts` and `bench/gpu-engines.ps1`; it samples `nvidia-smi` and the process list, so it speaks for the RTX 4080 and not for the integrated chip. Its numbers are GPU timestamp queries, not frame deltas (`docs/powder-toy.md`).

## The `@pierre/ecs` engine

Read in `../Entity-Cornponent-System-Engine`, the engine folder beside this project.

- **Status.** Pre-release (`0.0.0`); the API is still shifting (`README.md`, "Status").
- **Storage.** Components whose fields are all numbers are stored as typed-array columns; the others are object-backed (`README.md`, "What's included", Component storage).
- **3D modules** in `src/modules/`: camera, collision, kinematics, motion and transform (the `*-3d` folders).
- **2D or grid-only modules:** steering (`Vec2`), pathfinding (A* over `{ x, y }` nodes) and particles (Canvas2D rectangles). Also present: behavior trees, spawner, cooldown, drag-and-drop, save and a worker pool.
- **Noise.** `noise` offers seeded value and Perlin noise in 1D, 2D and 3D, simplex noise in 2D and 3D, and fractal sums of them, as plain number functions; uniform randomness lives in `rng` (`src/modules/noise/README.md`).
- **`stats`** is a frame-time collector (`FrameStats`). Its 1% and 0.1% lows are the 99th and 99.9th percentile frame times as frame rates over a rolling window, 1 second and 120 samples by default; below 100 frames per second that makes the 1% low the single worst frame of the window. `windowMs` and `historySize` size the window (`src/modules/stats/frame-stats.ts`).
- **`render-scene3d`** keeps one scene object per selected entity in step with the world and takes a Three.js `Scene` directly. What each object looks like, the camera, the canvas and the GPU resources stay with the game (`src/modules/render-scene3d/README.md`).
- **No `three` dependency, no 3D renderer module.** Its `package.json` lists no `three`. Its backlog defers `render-webgl` and `render-webgpu` because its 3D example games (doom, portal, platformer-3d, starfighter, minecraft) render through Three.js's `WebGLRenderer` on `three` ^0.170.0 (`docs/backlog.md`; each example's `package.json` and `src/render.ts`).
- **No networking module.** Its backlog lists `modules/networking` as speculative (`docs/backlog.md`).

## The dev PC

NVIDIA GeForce RTX 4080 (discrete) and Intel UHD Graphics 770 (integrated); Intel Core i9-13900K (24 cores, 32 threads), read with Windows CIM queries. Both displays hang on the RTX 4080's outputs: the primary at 2560×1440 and 75 Hz, a second at 1920×1080 and 60 Hz; the integrated chip drives none. That comes from Windows' display list (`EnumDisplayDevices`, `EnumDisplaySettings`); the CIM query lists the integrated chip with the primary's mode at 74 Hz all the same. A browser can use either graphics chip, so a speed number is only comparable with the chip it ran on.

In Playwright 1.64.1's Chromium, run headless, WebGPU starts on the RTX 4080 by default and ignores `powerPreference`, as Chrome's [troubleshooting page](https://developer.chrome.com/docs/web-platform/webgpu/troubleshooting-tips) says it does on Windows. The launch switch `--use-adapter-luid=<high>,<low>` (the two halves of an adapter's id, in decimal) starts it on either chip, and `GPUDevice.adapterInfo` then reads `nvidia` / `lovelace` or `intel` / `gen-12lp`. Windows' `GPU Adapter Memory` counters list the ids, which change at each boot. A page's frame rate is capped by the refresh rate of the display it sits on, so a frame-rate check needs the display's sync off, or the graphics card's own timing read together with the processor's, since the card's alone leaves the processor out.
