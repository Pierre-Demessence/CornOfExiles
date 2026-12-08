# Speed

How the game's speed is measured, what the stack check measured, and how much an enemy may cost. Read it before changing how enemies, labels or spell effects are drawn or moved, and before adding one that costs more than the budget below.

## The target

The game keeps 60 frames per second on the dev PC's RTX 4080, and 30 on a PC with a processor four times slower. The number that counts is the 1% low: the frame rate of the slowest 1% of frames over 30 s, not the average. One long frame is what the player sees as a stutter.

The margin says how many milliseconds a frame has left: `1000 ÷ target fps − 1000 ÷ 1% low`. A margin of 10 ms at 60 fps means the slow frames take about 6.5 ms where 16.7 ms are allowed. The game's logic and the look share that margin.

## How it is measured

`npm run bench` builds the spike page, serves it and runs it in a visible Chromium window on a chosen graphics chip (`bench/bench.ts` lists the options). A headless window runs its own frame clock, so its numbers do not count. Each run waits 5 s, then measures 30 s, on a 3840 × 2160 canvas with 300 enemies, 500 labels and five spell effects, all in view.

- **Idle check.** The run is refused when Wallpaper Engine runs or the RTX 4080's load passes 20% before or after it. A run on the wrong chip is refused too: the log names the chip the page got.
- **Frame time.** The displays cap what a page reads (60 and 75 Hz), so the bench turns the display's sync off and reads the delta between animation frames. Where the browser keeps sync on, a frame's time is the larger of its GPU time and its main-thread time (this misses the browser's compositing).
- **Slowed run.** Chrome slows the page's main thread 4× (CDP `Emulation.setCPUThrottlingRate`). The GPU and the compositor run at full speed. The run counts only when a fixed loop of JavaScript measured at least 3× slower.
- **A failing run** is repeated once per cost with that cost off (`crowd=0`, `labels=0`, `effects=0`), which names the cost.
- **Log.** Each run appends a line to `bench/results.jsonl`: date, commit, chip, way, switches, 1% low, margin and counts (enemies, labels, pieces and triangles per frame).

Speed numbers are only comparable on the same chip, in a visible window, with nothing else loading the card. The PC has a discrete chip (RTX 4080) and an integrated one (Intel UHD 770); a browser can pick the weaker one, and the bench forces the choice.

## What the stack check measured

Lines of 2026-12-08 in `bench/results.jsonl`, 300 enemies, 500 labels, five effects, seed 1:

| Run | Way | 1% low | Margin |
| --- | --- | --- | --- |
| RTX 4080, full speed (target 60 fps) | `cpu` | 151.5 fps | 10.07 ms |
| RTX 4080, full speed (target 60 fps) | `gpu` | 161.3 fps | 10.47 ms |
| RTX 4080, processor slowed 4× (target 30 fps) | `cpu` | 27.2 fps | −3.37 ms |
| RTX 4080, processor slowed 4× (target 30 fps) | `gpu` | 27.2 fps | −3.37 ms |
| Intel UHD 770, full speed (recorded, no target) | `cpu` | 7.0 fps | |
| Intel UHD 770, full speed (recorded, no target) | `gpu` | 6.4 fps | |

**Full speed passes with about 10 ms to spare. The slowed run misses by about 3 fps (a known miss).** Slowed runs with one cost off:

| Cost off | `cpu` | `gpu` |
| --- | --- | --- |
| Crowd | 69.0 fps | 69.4 fps |
| Labels | 64.5 fps | 78.7 fps |
| Effects | 27.0 fps | 27.5 fps |

So the miss needs the crowd and the labels together: either alone passes by far, and removing the spell effects changes nothing. Cutting every enemy to the end of its ladder (6 pieces, 920 to 986 triangles: 3,600 pieces and 573,200 triangles per frame instead of 8,600 and 1,526,800) changed nothing (27.4 and 27.8 fps), so how the enemies are drawn or animated is not what the slowed run pays for. It pays for the main thread: the enemies' movement (steering and pushing 300 enemies apart) and the label overlay (about 480 of the 500 labels get a new position every frame, and the browser's style, layer and commit work follows).

Those runs used the first movement code. The code that replaced it costs 0.82 ms per frame at 300 enemies in Node, against 3.17 ms, with every enemy's position and pose bit for bit the same. Scratch runs with it, slowed, were not logged: the average frame fell from about 20 ms to 14 to 17 ms and the 1% low stayed near 28 fps, because about 1.4% of frames take 30 to 38 ms with script, style and layer work all twice as slow at once. Another process loaded the PC during part of them, so those numbers are rough.

## The enemy budget

Enemies stay within this, or are measured again first:

| Kind | Moving pieces | Triangles | Radius |
| --- | --- | --- | --- |
| Skeleton warrior | 12 | 2,348 | 0.4 m |
| Cave spider | 20 | 1,906 | 0.7 m |
| Stone golem | 11 | 3,380 | 0.9 m |

300 enemies (100 of each), drawn twice per frame (the view and the sun's shadow), make 8,600 pieces and 1,526,800 triangles per frame. An enemy is a set of rigid shapes, each turned about its joint, drawn in one batch per kind (D4). The cost that matters to the game's logic is the main thread: steering and pushing 300 enemies apart takes 0.82 ms per frame in Node, and the world step runs on the same thread as the labels.

M2.3 replaces the stand-in labels. Measure again with the real ones: in the stack check they are what the slowed run pays for next to the crowd.
