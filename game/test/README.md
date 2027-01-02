# `game/test` — Node Test Suite

Fast, deterministic Node test suite importing `game/src/` TypeScript directly via Node's native TypeScript stripping (no build step, no bundler, no `dist/`).

`quick-build.test.mjs` covers platform sections, all whole-degree headings, saved block corners, mesh hit ownership, edge alignment, tangent turnouts, track-free decks, clearances, wall and roof coverage, screen-door returns and covers, stacked chambers, bridge piers, tunnel clearances, curved passages, mouse placement, tool-independent grid angles, finish cleanup, two-lane snapping, portal clearance, undo and station save round-trips.

`diagonal-joins.test.mjs` checks the union area in both build orders, saved corner fragments, station and manual drags, curved passage joins, paint and delete geometry, and turnout highlights.

`custom-orientation.test.mjs` verifies full 45°/custom-axis parity with 0° across chunk meshing (zero internal faces, oriented AO, all cut shapes), watertight multi-angle & vertical joins, auto-wall seam dissolution, paint/roof-paint/move/undo, all 16 wall-mounted prop/decor families, fences/tactiles/curtains/floor-marks/rotated contact shadows, walking graph & angled gates, Walk Mode traversal/wall-sliding, CCTV/audio/night lights, and save/load round-trips.

`build-directions.test.mjs` verifies corner-pivoted `(0, 0)` grids across all `0°..89°` angles, `G` manual wall mitres and flush through-wall joints, single-column extensions, grid-scoped erasure and equipment sweeps, connected-island partial deletion on split walls, legacy centre-pivot save preservation, and `stationDirections` cycling + save/autosave persistence without undo frames.

`road-orientation.test.mjs` verifies arbitrary-angle (`0°..89°` and node-to-node) roads, watertight `0° ↔ 25°` bends with curved outer arc fills/clipped inner curbs/continuous Bézier traffic, oblique `0° × 25°` and rotated `25° × 115°` controlled crossroads, oriented road OBB collision/walk-graph/elevated slab support, and cross-angle sidewalk/lawn seams and lift.

## Running Tests

From the repository root:

```powershell
npm run test:game          # Full suite (node --test --test-isolation=none "test/**/*.test.mjs")
npm run test:perf          # Performance & retention contract subset
```

From `game/`:

```powershell
npm test                   # Full suite
npm run typecheck          # tsc --noEmit
node --test --test-isolation=none test/openings.test.mjs   # Single file
node --test --test-isolation=none --experimental-test-coverage "test/**/*.test.mjs"
```

## Shared Test Support (`test/support/`)

| File | Purpose |
| --- | --- |
| `support/scenario-station.ts` | Controlled **Wusi Square** station fixture for sim suites (shipped demos live in `src/data/`). |
| `support/stub-canvas.mjs` | Recording 2D canvas context capturing fills, strokes, text, ink colours, and drawn images. |
| `support/pictograms.mjs` | Wayfinding pictogram loader for sign render tests. |
| `support/camera-rig.mjs` | Headless `CameraSystem` + `OrbitControls` rig for camera orbit/pan/FoV tests. |

For the complete file-by-file suite map and headless Chrome browser verification scripts (`tools/check-*.mjs`), see:
- [suite-map.md](../../.agents/skills/metro-game-test/references/suite-map.md)
- [browser-checks.md](../../.agents/skills/metro-game-test/references/browser-checks.md)

## Rules for Tests in This Suite

1. **Import source directly:** `import { buildGraph } from '../src/sim/station.ts'` — never import `dist/`.
2. **Pin meaningful numbers with clear failure messages:** Assert exact physical dimensions, counts, or invariants rather than loose `> 0` checks.
3. **Test silent visual/behavioral failures:** Catch occluded panes, missing ink, broken batch reuse, or non-boarding crowds via pure arithmetic helpers (`render/section.ts`, `render/levelSlicing.ts`, `render/stationDisplay.ts`, `render/signFace.ts`, `app/sweep.ts`).
4. **No sleeps, no network, no disk snapshots:** All tests are deterministic or seeded.
5. **Isolate state inside each test:** The suite runs in one process (`--test-isolation=none`), so store state and stubbed globals (`Worker`, `self`, `document`) are shared across files. Arrange and restore state inside the test (or only use `beforeEach` in files that own their stubs).

## What Is Deliberately Not Tested in Node

- **Real WebGL / GPU output:** Verified by headless Chrome scripts (`npm run check:render-batching`, `check:equipment-lod`, `check:geometry-detail`, `tools/check-road-vehicles.mjs`, `tools/check-exploded-view.mjs`).
- **Mounted React `.tsx` views:** Store slices, tool controllers, and pure text/layout contracts run in Node; full mounted UI flows run in Chrome (`npm run check:demos`, `check:tutorial`, `check:info-panel`, `tools/check-game-themes.mjs`).
- **Vite `import.meta.glob` asset loaders:** Stubbed in Node; verified in production bundle browser checks.
- **Browser entry points & FPS:** `/lab`, `boot.tsx`, `mobile.ts`, and hardware frame timings are measured via `npm run bench:browser` and recorded in [performance.md](../../.agents/skills/metro-repo/references/performance.md).
