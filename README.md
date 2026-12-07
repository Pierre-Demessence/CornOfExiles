# Corn of Exiles

A 3D action RPG in the browser, in the style of Diablo, Titan Quest and Path of Exile: steer one hero through crowds of enemies, loot what they drop and wear it to get stronger.

Pre-release: the game is not playable yet. The current work checks that one page can draw a crowd, a floor of loot labels and big spell effects at 4K, using WebGPU.

## Run it

You need Node 24 and a browser with WebGPU (a current Chrome or Edge).

```sh
npm install
npm run dev
```

The dev server runs on <http://localhost:5182>. The browser tests also need `npx playwright install chromium` once.

## Scripts

| Script | Description |
| --- | --- |
| `npm run dev` | Start the dev server. |
| `npm run build` | Type-check, then build for production. |
| `npm run preview` | Serve the production build on port 5183. |
| `npm run lint` | Lint with ESLint. |
| `npm test` | Run the unit and browser tests once. |

## Learn more

- [Game design](docs/design/overview.md): the loop and the density and speed targets.
- [Roadmap](docs/roadmap.md): the milestones in order.
- [Decisions](docs/decisions.md): why the stack and the art are what they are.
- [AGENTS.md](AGENTS.md): notes for coding agents.
