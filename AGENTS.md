# AGENTS.md

Agent operating notes for **Corn of Exiles**: a 3D action RPG in the style of Diablo, Titan Quest and Path of Exile, played in the browser. Prototype first: the loop (move, fight a crowd, loot, equip) before balance or content.

## Stack

- TypeScript (strict). Three.js (`three/webgpu`, WebGPU first) draws. Screens are HTML and CSS over the canvas. Why: `docs/decisions.md`.
- Game rules run on `@pierre/ecs`: `file:../Entity-Cornponent-System-Engine`. Search its catalog, `../Entity-Cornponent-System-Engine/docs/agent/engine-api.md`, before writing a helper. The engine is pre-release and its API shifts. Engine gaps are reported to the user, never patched from here: never edit the engine repository.
- Three.js changes fast and its WebGPU and shader parts still move: keep `three` and `@types/three` on the same minor version, and read the current docs before using an API.

## Commands

- Dev server: `npm run dev` (port 5182, strict); the spike page is `/spike.html`. Preview of the build: `npm run preview` (port 5183, strict).
- Bench: `npm run bench` opens visible browser windows and logs to `bench/results.jsonl`; close Wallpaper Engine first and leave the PC alone. Its options are in the header of `bench/bench.ts`.
- Build: `npm run build` (runs `tsc -b`, then `vite build`)
- Lint: `npm run lint` / `npm run lint:fix`
- Test: `npm test` / `npm run test:watch` / `npm run test:coverage`. The `unit` project runs `src/**/*.test.ts` and `bench/**/*.test.ts` in jsdom; the `browser-webgpu` project runs `src/**/*.browser.test.ts` in headless Chromium with WebGPU, and needs a real GPU, so CI runs only `npm test -- --project unit`.

Run lint, test and build before considering work done. On Windows, run Vitest from a path with an uppercase drive letter (`S:\…`).

## Layout

- `src/main.ts`: entry point of `index.html`, the template's page until M2.1 makes it the game.
- `spike.html` and `src/spike/`: the spike page of M1: URL switches (`switches.ts`), the run and its phases (`app.ts`, `timing.ts`), what a run must keep in view and the counts it logs (`view-watch.ts`), the result the bench reads (`result.ts`, `publish.ts`) and the speed readout. `src/render/`: the renderer (WebGPU only, MSAA 4x, 3840 x 2160 buffer), ground, sun, camera copy and frame loop. `src/world/`: the ECS world (`world.ts` builds it and orders the systems): components (`components.ts`), enemy kinds, seeded spawning of enemies and items in the area that stays in view (`spawn.ts`), the spell fields and their follow system (`fields.ts`), the target's figure-eight (`path.ts`, `target.ts`), the enemy systems (`script.ts` attack and hit times, `steering.ts`, `push-apart.ts`, `pose.ts`) and what they share for speed (`enemy-grid.ts` the neighbour grid by row, `enemy-rows.ts` each enemy's column slots), and the camera rig and the view at rest (`camera-rig.ts`).
- `src/labels/`: the items' labels and gems: the pure placement (`placement.ts`), the overlay of one `div` per item that projects, places and moves them (`overlay.ts`, `labels.css`), and the gems, one instanced mesh (`gems.ts`). `src/effects/`: the spell fields: their screen share from the projected outline (`share.ts`), the one TSL material (`material.ts`) and its five looks (`looks.ts`), and the pass that draws them (`fields.ts`).
- `src/crowd/`: how enemies look and move. The three kinds (`skeleton.ts`, `spider.ts`, `golem.ts`, listed in `kinds.ts` in the order of `ENEMY_KINDS`), each with its piece builder, its motion table (plain data, packed by `motion.ts` for both ways) and its cut ladder (`kind.ts`); the shapes they are built from (`shapes.ts`); the `cpu` way's evaluator (`evaluate.ts`, the reference) and the `gpu` way's TSL copy of it (`evaluate-gpu.ts`); the dense packing of the enemies per kind, as matrices or as eight values each (`pack.ts`); the crowd pass and its material, one instanced mesh per kind, for either way (`pass.ts`); the target marker (`marker.ts`); `ways.browser.test.ts` checks that both ways draw the same frame. `crowd-gallery.html` and `gallery.ts`: a dev-only page (served by `npm run dev`, not built) that shows each kind posed or moving close up.
- `bench/`: the bench CLI (`bench.ts`), the idle check copied from CorniSand (`gpu-check.ts`, `idle.ts`, `gpu-engines.ps1`), the pure measuring code (`measure.ts`), `gpu-adapters.ps1`, and the log `results.jsonl` (`merge=union` in `.gitattributes`).
- `src/test/read-back.ts`: renders a scene off screen and reads its pixels back (`readFrame`, copied from ProcPlanet), for browser tests.
- `src/style.css`: global styles and color tokens (`--color-bg`, `--color-text`, `--color-muted`, `--color-accent`), light and dark.
- `index.html`: Vite HTML entry; `%APP_NAME%` is replaced from `brand.json` at build time.
- `.github/workflows/ci.yml`: lint, unit tests and build, with the engine checked out beside the game at a pinned commit (`ref:`); bump it when the game moves to a newer engine commit.

## Conventions

- Colors come from the tokens in `src/style.css`, which follow the OS dark mode; never hard-code a color. Art made by code (the ground, the enemies) keeps its colours in its own module.
- Import from `@/…` instead of long relative paths.
- Co-locate tests with source as `<name>.test.ts`. Tests that need real layout or WebGPU go in `<name>.browser.test.ts` and run in headless Chromium (install it once with `npx playwright install chromium`); jsdom computes no layout. Failed browser tests leave screenshots in `test-failures/` (ignored by git).
- 2-space indent, single quotes, semicolons (enforced by ESLint).
- ESLint (`@antfu/eslint-config`) sorts interface members with `id` and `name` first, and imports as one flat list; a comment line starts a new sorting partition.

## Docs

- `docs/design/overview.md`: what the game is, the prototype loop, the density and speed targets, open design questions.
- `docs/decisions.md`: why the stack, the art and the screens are what they are.
- `docs/backlog.md`: everything not done, with `B<n>` IDs.
- `docs/roadmap.md`: milestones in order, each with its done-when.
- `docs/technical/speed.md`: how speed is measured, M1's results, and the enemy budget.
- `docs/technical/references/stack-evidence.md`: outside facts behind the decisions, with sources, dates and the dev PC's hardware.
- `docs/plans/`: the plan in progress, deleted when finished.

## Invariants

- The app name comes from `brand.json`; never hard-code it in `index.html`.
- All art is generated by code (`docs/decisions.md` D2), with any technique that works in code. Never use art downloaded from the internet or produced by an AI art generator (of 3D models, textures, images, fonts, sounds or animations); the code the agent writes is not one. Make it look as good as you can within the speed target.
- Game state lives in the ECS world. Three.js objects and DOM elements only show it and never own it.
- WebGPU is the target. Never build a feature only to serve the WebGL 2 fallback.
- Never build gameplay (M2) before the stack check (M1) has passed.
- Screen layouts (HUD, inventory, equipment, floor labels) are undecided: the user chooses from pictures before one is built.
- An enemy stays within the budget in `docs/technical/speed.md` (pieces, triangles, the `gpu` way of `docs/decisions.md` D4), or is measured with the bench first.
- A speed number counts only with the graphics chip it ran on, in a visible browser window (a headless one runs its own frame clock), and only when nothing else loads the card. The dev PC has a discrete and an integrated chip, and a browser can pick the weaker one.
