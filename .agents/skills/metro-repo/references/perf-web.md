# Web Three.js performance contracts

Active performance invariants for the Three.js / Web Worker game (`game/`).
See [performance.md](performance.md) for measurement rules and geometry
inventories, and [perf-benchmarks.md](perf-benchmarks.md) for commands.

## Interactive editing, picking & previews

- **Response budget**: Editor feedback targets strictly `< 100 ms` (`100 ms`
  misses). Track API-to-render, two-RAF, GPU completion, and worker installation
  separately. Run `npm run bench:editor-actions` (see
  [perf-benchmarks.md](perf-benchmarks.md)) for per-action captures under
  `.preview/perf/editor-actions/`. For real-click full-catalog placement,
  movement (`+1 m` Move drop), and pick latencies on Tianhe Park (`89f3c004`,
  `high` / `native` FSR, `0×` & `1×`: `108/108` objects OK, **PASS** across all
  SLAs; click→render P50 **`79.7 / 80.9 ms`**, P90 **`302.7 / 294.0 ms`**,
  Max **`596.0 / 484.0 ms`**, Move pickup P50 **`90.3 / 89.2 ms`**, `+1 m` Move
  drop P50 **`78.6 / 80.8 ms`**, and Eyedropper/Select pick P50 **`42.6 / 43.0 ms`**;
  slowest cases are `block/auto-walls` `596 / 484 ms`, `platform` `436 / 388 ms`,
  and `tunnel` `427 / 441 ms`), see
  [perf-tianhe-object-latency.md](perf-tianhe-object-latency.md).
- **Single scene pick**: Resolve at most one scene raycast per pointer event and
  share it across tools, surface aims, selection, and audio
  (`check-tool-picking.mjs`, `check-geometry-snapping.mjs`).
- **Preview isolation**: Reuse bounded preview materials and geometry. Schedule
  expensive drag previews on a 50 ms latest-target cadence (`MultiPlaceDrag` /
  `StablePreviewDelay`), and keep refused previews refused until footprint or
  inputs change.
- **Drag footprint cap**: Multi-cell drags cap at `MAX_DRAG_CELLS = 10,000`
  cells including walls (`game/src/sim/constants.ts`). Count and refuse
  oversized gestures whole before allocating footprints; commit accepted edits
  only and never scan all equipment per candidate tile.
- **Build-rail thumbnails**: Serve checked-in, lazy-loaded 132 px PNGs from
  `game/public/module-thumbnails/` (`npm --prefix game run render:menu-thumbnails`).
  Never render thumbnails with WebGL at startup.

## Document state, undo & derived indexes

- **Derived-index lifecycle** (`game/src/sim/documentCaches.ts`): Station-sized
  derived indexes (collision bodies, ceiling support, blocked levels, ground
  windows, fence joints, road networks, outdoor surfaces) live in `WeakMap`s
  keyed by immutable `cells` / `modules` arrays and register with
  `registerDocumentCache`.
- **Retire on history push**: `StationSlice` calls `forgetDocumentCaches` on
  commit, undo, redo, new station, load, and autosave restore so retained undo
  frames keep only immutable records (rebuilding indexes lazily if undone) while
  arrays shared with the live document stay cached. Any new station-sized
  `WeakMap` cache must register with `registerDocumentCache`.
- **Local structural & incremental placement work**: Authored-cell carve/thinning
  queries nearby runs in document order; stair models probe the shared cell index;
  rail validation, bridge pillars (`BridgePillars.ts`), and platform-edge
  derivation prepare only needed courses; `ground.ts`, `Floors.ts`, `Walls.ts`,
  `contactFinishes.ts`, and `stationEdit.ts` bound structural/ground/ceiling
  invalidation to touched cells instead of whole-station scans; suspended ceilings
  invalidate locally; large documents send compact worker splices applied to the
  newest snapshot while keeping the active sim graph coherent until install.
  Pinned by `game/test/tianhe-placement-latency.test.mjs`.

## Scene batching, retention & textures

- **Cross-module equipment batches** (`game/src/render/equipmentBatches.ts`,
  `materialCanonical.ts`): Static equipment batches into spatial tiles (`16 m`
  High, `64 m` Low, `256 m` dense Low when `modules >= DENSE_STATION_MODULES =
  20,000`) with value-canonicalized untextured static materials (resolving each
  bucket's material from its live surviving sources—single owner uses its own or
  live atlas material, multi-owner buckets use a batch-owned canonical material
  with synchronized clipping planes in `SectionSystem.applyClip`; sorted
  transparent buckets in `EquipmentBatches` may canonicalize normal-blended
  transparent materials because `sortedBatch`/`sortedEquipmentGeometry` sort per
  surface), bounded view caching (`EQUIPMENT_VIEW_CACHE_SIZE = 4`, capped to `1`
  resident view with immediate eviction disposal on dense `high` stations
  `>= DENSE_STATION_MODULES` while skipping redundant Q/E neighbour prewarm in
  `SceneRenderer.prepareBuildViews`), cached
  static-transparent draw sorting (`cacheBatchOrder`), and deterministic
  `lastSync` work counters pinned by `batching-lifecycle.test.mjs`. Unchanged
  buckets retain GPU allocations; shrinking below the merge threshold restores
  surviving sources to layer 0.
- **Panel atlas & budgeted live repaints** (`game/src/render/panelAtlas.ts`,
  `PlateSystem.ts`, `ModuleSystem.ts`, `PieceBuilder.ts`, `ClockModel.ts`):
  Releasing a deleted panel returns its rect to the page free list without
  invalidating surviving roots' UVs (only dormant storey views drop).
  `PlateSystem` caches TV coordinates and per-service status keys and drains
  coalesced dirty TVs at 1 panel/frame prioritizing visible modules via
  `ModuleSystem.moduleRootsById` O(1) live ancestor visibility checks (zero root
  array scans as station size grows). All ticking `CanvasTexture`s (TVs,
  `mats.clockDisplay`, and countdown clocks) MUST set `userData.livePanel = true`
  so `PanelAtlas` routes them onto `DataTexture` live pages (uploading only dirty
  sub-rects via `copyTextureToTexture` at ≤ 1 panel/frame) rather than
  re-uploading full 16 MB `2048×2048` static `CanvasTexture` pages every frame.
  Live atlas pages retain CPU backing for context restoration and request frames
  until pending uploads drain.
- **Outdoor paving instances** (`game/src/render/surfaceBatches.ts`): `lawn` and
  `sidewalk` tiles draw directly from the document via `StaticInstances` in
  `64 m` buckets (`SURFACE_BUCKET_SIZE = 64`) per finish and storey, resolving
  picks through `hit.instanceId` with no per-tile mesh or contact blob.
  `ModuleSystem` must not route paving through `EquipmentBatches`.
- **Placement & presentation retention**: `ChunkSystem`, `ModuleSystem`,
  `moduleDependencies.ts`, and `EquipmentBatches` diff incremental edits against
  spatial dependency indexes to rebuild only touched chunks, affected module
  roots, and dirty equipment buckets (leaving unaffected roots, animation
  registrations, batches, and Low geometry intact). City switches repaint cab
  decals in place, replace city-specific exit/pylon/map roots, cache map artwork
  by city, decode city posters lazily on demand (sharing pending requests), and
  retain train roots. Ordinary label edits repaint retained artwork; invisible
  settings do not dirty geometry or trigger a render.
- **Contact shadows**: Only floor-standing equipment on the active storey
  allocates contact blobs (`contactShadowVisible`); ceiling fixtures and fixed
  PSD infill/covers allocate none.

## Level slicing, LOD & opening deferral

- **Level slicing** (`game/src/render/levelSlicing.ts`, `detailPolicy.ts`):
  - `显示其他层` OFF draws only the active storey at any camera angle.
  - `显示其他层` ON hides every storey above an occupied **underground** active
    storey (`SliceOptions.hideAbove`: `ghost && built && activeZ < 0`, derived
    from chunk meshes excluding generated street passes). At grade (`activeZ >= 0`)
    and above — or on any empty storey — upper storeys (slabs, non-active chunk
    walls, equipment, roofs, and elevated consists) ghost transparently at 35%,
    where `隐藏天花板` lifts supported ceilings while preserving unsupported
    plates and roofs.
  - On dense stations (`DENSE_STATION_MODULES = 20,000`), non-active ghosting
    is bounded to immediate neighbouring storeys (`boundedLevelVisible`).
  - `隐藏界面` and `剖切` bypass slicing and draw all storeys with base materials.
- **Geometry detail** (`detailHeight` in `game/src/render/detailPolicy.ts`):
  Low quality renders authored Low geometry everywhere; High renders full detail
  on the active storey (and everywhere under `隐藏界面`) and steps non-active
  storeys down to Low. Trains share one prepared near/far swap per piece and
  keep moving door banks and sorted glass intact (`train-lod.test.mjs`). On
  dense Low stations with `KHR_parallel_shader_compile`, compile at most one
  newly visible train per frame using its actual draw meshes.
- **Deferred opening preparation** (`game/src/render/scene/SceneRenderer.ts`):
  `scheduleFleetPreparation` defers bounded train fleet preparation via
  `requestIdleCallback` (2 s timeout; `setTrains` builds on demand if needed),
  and `Viewport` chains Q/E neighbour prewarm after the first painted frame
  (`onNextFrame`). Account for post-first-frame work when measuring first pan,
  edit, or storey switch.
- **Render scaling** (`game/src/render/upscaling.ts`): Supports `native` (`1`),
  `ultra` (`1/1.3`), `quality` (`1/1.5`), `balanced` (`1/1.7`), and
  `performance` (`0.5`).

## Exploded view handoff

- **Single resident renderer**: Opening exploded view tears down the editor
  `SceneRenderer` so both full renderers do not remain resident simultaneously;
  closing rebuilds the editor renderer.
- **Structure-first streaming**: Presents the structural frame (`data-ready`)
  first, then streams equipment batches (`data-equipped`), skipping batches
  hidden by rigid trays, consolidating cross-stage **opaque** untextured
  materials, identical-content `InstancedMesh`es (`geometryKey`), and **opaque**
  `PanelAtlas` faces with `matrixAutoUpdate = false` (preserving independent
  draw boundaries for transparent untextured and textured surfaces so two-sided
  orbits maintain exact blend order), initializing deferred wall meshes from
  each floor's current `wallsVisible` setting before attachment, bounding
  temporary merge inputs at 131,072 vertices or 1,024 meshes, and flushing
  deferred buckets incrementally in `6 ms` slices (`flushPendingStep`).
- **Zero-rewrite drags**: Floor drags translate tray groups without extra picks,
  document commits, or vertex rewrites.

## Simulation: worker transport, collision/congestion & sparse routing

- **Worker transfers & on-demand density** (`game/src/sim/worker.ts`,
  `protocol.ts`, `SimSlice.ts`): Transfers message-owned `agents`, `trains`,
  `lifts`, `history`, `route`, and demanded `density` buffers zero-copy. Every
  `init` and topology rebuild publishes a fresh `ready` graph carrying monotonic
  `stationGen` and `graphRev` before its first density sample; the consumer
  clears stale overlays on station switch or graph replacement and consumes
  density only when both identifiers match (including on renderer recreation).
  Per-node LOS `density` is only allocated and transferred while `densityDemand`
  is active; enabling it while paused posts a density-only message (leaving
  poses, interpolation origin, metrics, history, and route preview intact), and
  during playback attaches density to the next scheduled `state` tick.
- **Stamped collision, density & congestion grids** (`game/src/sim/world/World.ts`):
  Uses per-tick stamped cell linked lists (preserving exact ascending agent
  traversal order), occupied-cell density evaluation, and precomputed CSR
  `cellNodes` touched-cell congestion pricing for bit-for-bit exact replay.
- **Presentation hot loops** (`CrowdSystem.ts`, `EscalatorModel.ts`,
  `LiftSystem.ts`, `ClockSystem.ts`): Spatial 2 m grids accelerate
  `detectGateCrossings`; crowd and escalator instance matrices write directly
  into `instanceMatrix.array`; hidden/standalone escalators and omitted Low
  sub-meshes skip matrix uploads while accumulating `phase` and resyncing newly
  drawable parts (including while paused on reveal or Low→High switches) before
  submission; settled lift poses skip writes; `ClockSystem` tracks per-rig
  applied `(seconds, calendar)` state so replaced placed or hover-preview clocks
  initialize on their first frame while unchanged rigs skip redundant writes.
- **Sparse hierarchical crowd routing** (`game/src/sim/sparseRouter.ts`,
  `sparseConstants.ts`): Uses `16 m` sectors (`SPARSE_SECTOR_SIZE = 16`),
  rolling 16-step local horizon (`SPARSE_WALK_HORIZON = 16`, refill at `4`),
  soft claims (`SPARSE_CLAIM_TTL_TICKS = 4`), and a `16 MiB` reverse-field LRU
  cap (`SPARSE_FIELD_CACHE_MAX_BYTES`).
- **Arrival-wave departure**: Shared field-free region-level `ReverseCoarseTree`
  searches per `(goalRegion, effNeeds)`, field-free region-level forward A* for
  `excludedServer >= 0` probes, fresh-snapshot arrival-wave sharing in
  `World.startLeg`, and mandatory tick budgets (`96,000` pops / `384,000` scans)
  keep post-alighting PSD departure immediate (Tianhe Park pins: Line 11 p90 ≤ 2
  / max ≤ 3 ticks, Line 13 p90 ≤ 2 / max ≤ 4 ticks, `fieldBuilds < 1,500`, zero
  fine-recovery fallbacks).
- **Road traffic scaling** (`game/src/sim/roadNetwork.ts`, `roadTraffic.ts`):
  Controlled junction green phases scale with approach lane count
  (`ROAD_SIGNAL_GREEN + (lanes - 2) * 4` s around the 2-lane baseline), and
  `trafficSchedule` meters entry spawn periods and initial spacing by downstream
  junction capacity and feeder count. Ambient traffic uses the road/signal
  registry, bounded instanced vehicle pools, and fixed simulation steps even
  while the street storey is hidden.

## Measured Tianhe Park playback (`bench-sim-stalls.mjs`, hardware ANGLE D3D11)

Captured serially with `tools/bench-sim-stalls.mjs` on
`NVIDIA GeForce RTX 4080 SUPER` / `Intel Core i7-14700KF`, `Chrome 159`,
`1600×900`, DPR 1, 60 Hz display, 16× speed (`89f3c004`; raw captures under
`.preview/perf/threejs-tianhe-refresh-latest/`). Post-staging steady state is
measured after deferred opening staging completes
(`at ≥ max(16 s, equipmentReadyAt + 0.5 s)` on Tianhe, `≥ 10 s` on Zoo/Tanwei;
`structureReadyMs` and `equipmentReadyMs` are reported separately).

- **Source-to-frame publication check (Tianhe 30 s at 16×, expected `480 ± 1` ticks):**
  Completed `483–484` worker ticks at the source with **`0` worker timer misses**
  across all 5 Tianhe 16× runs (`maxTickLag = 0`, median render lag `34.6–47.8 ms`;
  median delivery lag `10.9–16.8 ms` Exploded, `12.7 ms` Regular Low,
  `29.1 ms` Regular Balanced, `142.3 ms` Regular High while deferred staging drains).
- **Headless simulation (`npm run bench:sim`, Node 24, Tianhe Park `89f3c004`, `146,937` cells / `77,417` modules / `160,573` walk nodes):**
  `sim.coldWorld.ms` median **`6,383.4 ms`** (mean `6,180.1 ms`), `sim.opening.tick.ms`
  **`31.60 ms`** (`p95 38.47 ms`, max `72.11 ms`), `sim.settled.tick.ms` **`37.69 ms`**
  (`p95 44.16 ms`, max `80.92 ms`), `sim.morningPeak.tick.ms` **`39.47 ms`**
  (`p95 45.19 ms`, max `137.88 ms`, peak `4,046` pax), `sim.liveRebuild.ms`
  **`3,060.6 ms`** (raw report at `.preview/perf/sim-tianhe-park.json`).
- **Tianhe 1× presentation check (30 s, Regular Low, `struct 5.2 s / equip 12.3 s`, steady `16.0–30 s`):**
  Steady **`59.9 FPS`** (`1% low 52.9 FPS`, steady `p50 16.7 ms` / `p95 17.6 ms` /
  `p99 18.1 ms` / worst `21.1 ms`; full-30 s `44.4 FPS`, `p50 16.7 ms`, `p95 17.7 ms`,
  `p99 20.4 ms`, worst `7,093.8 ms` during initial deferred staging),
  `30` completed worker ticks / `0` worker timer misses, `2,203` draws (`1.66 M` tris),
  **`4.44 GiB`** peak WS.

### Tianhe Park (`89f3c004` + `tunnel-fixture` batching & non-blocking `prepareBuildViews`, 30 s at 16×)

| Case | Full 30 s sub / rAF FPS (1% low) | Post-staging steady FPS / 1% low | Steady `p50 / p95 / p99 / worst` (ms) | Draws (Tris) | Struct / Equip ready (s) | Steady CDP JS / Peak JS / Peak WS / Peak Priv | Worker ticks / misses / lag (del/ren p50) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| **Regular Low** | **42.6** / **43.8** (1.51) | **58.3** / **35.0** | **16.8** / **19.7** / **24.1** / **37.4** | **2,134** (2.47M) | **5.2** / **12.6** | 474 MiB / **2.16** / **4.87** / **7.01** GiB | 484 / **0** (9 cMiss) / 12.7 / 34.6 ms |
| **Regular Balanced** | **16.3** / **18.3** (0.41) | **27.5** / **22.6** | **36.0** / **39.4** / **41.6** / **48.7** | **5,602** (10.58M) | **5.6** / **16.9** | 684 MiB / **3.05** / **6.15** / **8.62** GiB | 484 / **0** (14 cMiss) / 29.1 / 37.0 ms |
| **Regular High** | **7.0** / **9.7** (0.15) | **17.8** / **2.0** | **48.9** / **54.8** / **93.6** / **1,274.4** | **7,627** (27.70M) | **5.8** / **23.9** | 783 MiB / **3.86** / **7.72** / **10.67** GiB | 484 / **0** (64 cMiss) / 142.3 / 47.8 ms |
| **Exploded Low** | **48.8** / **48.8** (3.32) | **57.0** / **29.2** | **16.8** / **24.2** / **29.9** / **48.9** | **1,727** (3.37M) | **21.7** / **28.7** | 1,756 MiB / **4.09** / **7.39** / **10.37** GiB | 483 / **0** (15 cMiss) / 10.9 / 36.2 ms |
| **Exploded High** | **36.5** / **36.5** (1.46) | **42.9** / **18.4** | **20.7** / **38.3** / **42.2** / **64.6** | **2,192** (33.58M) | **27.5** / **53.9** | 1,861 MiB / **5.15** / **9.89** / **13.91** GiB | 484 / **0** (23 cMiss) / 16.8 / 37.6 ms |

### Smaller-station matched guards (`89f3c004`, 20 s at 16×, steady = `10–20 s`)

| Case | Full 20 s FPS | Steady FPS / 1% low | Steady `p50 / p95 / p99 / worst` (ms) | Draws (Tris) | Struct / Equip (s) | Steady CDP JS / Peak WS | Worker ticks / misses |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| **Zoo Regular Low** | **59.9** | **59.9** / **43.5** | 16.7 / 18.6 / **20.7** / **30.3** | **1,103** (0.49M) | 12.7 / 12.7 | 168 MiB / **3.05** GiB | 323 / **0** |
| **Zoo Exploded Low** | **56.6** | **59.9** / **45.1** | 16.6 / 18.8 / **20.2** / **25.5** | **516** (0.67M) | 6.3 / 6.3 | 362 MiB / **3.67** GiB | 323 / **0** |
| **Tanwei Regular Low** | **59.5** | **59.1** / **30.5** | 16.6 / 20.1 / **27.5** / **46.0** | **2,025** (1.70M) | 23.2 / 23.2 | 265 MiB / **3.44** GiB | 323 / **0** |
| **Tanwei Exploded Low** | **52.9** | **60.0** / **47.9** | 16.7 / 18.3 / **19.7** / **21.6** | **688** (0.95M) | 9.3 / 11.6 | 641 MiB / **4.18** GiB | 323 / **0** |
