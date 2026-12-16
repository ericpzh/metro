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
  movement (`+1 m` Move drop), and pick latencies on Tianhe Park (`018daec0`,
  `high` / `native` FSR, `0×` & `1×`: `108/108` objects OK; the previous `~16 s`
  `CctvMonitorSystem` `hideUI` double-rebuild regression is resolved — overall
  click→render P50 dropped **49× / 47×** from `15,478.7 / 15,077.8 ms` to
  **`317.5 / 321.5 ms`**, P90 **`875.9 / 890.6 ms`**, Max **`1,455.2 / 1,488.0 ms`**,
  Move pickup P50 **`266.1 / 227.6 ms`**, `+1 m` Move drop P50 dropped **72× / 52×**
  to **`220.5 / 298.1 ms`**, and Eyedropper/Select pick P50 **`50.8 / 54.4 ms`**;
  slowest cases are `road` `1,455 / 1,275 ms`, `room:*` / `zone:*` `1,177–1,488 ms`,
  and `bridge` `1,221 / 1,315 ms`), see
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
`NVIDIA GeForce RTX 4080 SUPER` / `Intel Core i7-14700KF`, `HeadlessChrome/158.0.0.0`,
`1600×900`, DPR 1, 60 Hz display, 16× speed (`018daec0`; raw captures under
`.preview/perf/threejs-tianhe-refresh-018daec0/`). Post-staging steady state is
measured after deferred opening staging completes
(`at ≥ max(16 s, equipmentReadyAt + 0.5 s)` on Tianhe, `10–20 s` on Zoo/Tanwei;
`structureReadyMs` and `equipmentReadyMs` are reported separately).

- **Source-to-frame publication check (Tianhe 30 s at 16×, expected `480 ± 1` ticks):**
  Completed `482–485` worker ticks at the source with **`0` worker timer misses**
  across all 5 Tianhe 16× runs (`maxTickLag = 0`, median render lag `39.0–107.6 ms`;
  median delivery lag `1.7–10.5 ms` Exploded, `10.6 ms` Regular Low,
  `1,489.3 ms` Regular Balanced, `2,594.5 ms` Regular High while deferred staging drains).
- **Headless simulation (`npm run bench:sim`, Node 24, Tianhe Park `018daec0`, `146,937` cells / `77,417` modules / `160,573` walk nodes):**
  `sim.coldWorld.ms` median **`5,400.6 ms`** (mean `5,599.2 ms`), `sim.opening.tick.ms`
  **`29.24 ms`** (`p95 35.05 ms`, max `81.30 ms`), `sim.settled.tick.ms` **`34.59 ms`**
  (`p95 39.24 ms`, max `81.13 ms`), `sim.morningPeak.tick.ms` **`36.43 ms`**
  (`p95 41.71 ms`, max `138.37 ms`, peak `4,046` pax), `sim.liveRebuild.ms`
  **`2,797.4 ms`** (raw report at `.preview/perf/sim-tianhe-park.json`).
- **Tianhe 1× presentation check (30 s, Regular Low, `struct 4.4 s / equip 16.9 s`, steady `17.4–30 s`):**
  Steady **`57.7 FPS`** (`1% low 19.1 FPS`, steady `p50 16.7 ms` / `p95 17.8 ms` /
  `p99 41.5 ms` / worst `81.8 ms`; full-30 s `p50 16.7 ms`, `p95 19.1 ms`,
  `p99 46.3 ms`, worst `12,420.7 ms` during initial deferred staging), `30` completed
  worker ticks / `0` worker timer misses, `2,351` draws (`1.66 M` tris), **`4.92 GiB`**
  peak WS (down from `7.19 GiB` in `b8f775b1`).

### Tianhe Park (`018daec0`, 30 s at 16×)

| Case | Full 30 s sub / rAF FPS (1% low) | Post-staging steady FPS / 1% low | Steady `p50 / p95 / p99 / worst` (ms) | Draws (Tris) | Struct / Equip ready (s) | Steady CDP JS / Peak JS / Peak WS / Peak Priv | Worker ticks / misses / lag (del/ren p50) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| **Regular Low** | **5.7** / **7.0** (0.15) | **10.0** / **7.8** | **97.7** / **117.9** / **127.1** / **128.6** | **2,282** (2.47M) | **4.4** / **17.1** | 762 MiB / **2.36** / **5.50** / **7.73** GiB | 484 / **0** (8 cMiss) / 10.6 / 50.3 ms |
| **Regular Balanced** | **3.4** / **5.3** (0.10) | **9.0** / **2.6** | **111.1** / **131.9** / **388.5** / **388.5** | **6,256** (10.57M) | **4.8** / **23.5** | 841 MiB / **2.96** / **6.94** / **9.77** GiB | 482 / **0** (84 cMiss) / 1,489.3 / 107.6 ms |
| **Regular High** | **1.1** / **3.8** (0.04) | **4.9** / **0.6** | **104.8** / **1,417.8** / **1,637.5** / **1,637.5** | **8,526** (27.32M) | **5.0** / **28.4** | 917 MiB / **4.44** / **10.01** / **14.09** GiB | 482 / **0** (49 cMiss) / 2,594.5 / 100.3 ms |
| **Exploded Low** | **13.2** / **13.2** (1.39) | **10.0** / **7.5** | **98.7** / **117.2** / **131.3** / **134.0** | **1,727** (3.37M) | **21.1** / **26.9** | 1,719 MiB / **3.65** / **7.06** / **10.12** GiB | 485 / **0** (7 cMiss) / 1.7 / 43.3 ms |
| **Exploded High** | **31.4** / **31.4** (1.45) | **11.8** / **9.4** | **96.7** / **100.3** / **106.3** / **106.3** | **2,170** (32.64M) | **26.0** / **49.3** | 1,892 MiB / **5.08** / **9.89** / **13.79** GiB | 484 / **0** (17 cMiss) / 10.5 / 39.0 ms |

> [!NOTE]
> **Post-`018daec0` Web perf fixes verified (live clock atlas + dense-High single-view residency + O(1) floor LUT):**
> The `018daec0` 16× WebGL FPS collapse (`~7–11 FPS`, `gpu=88–98%`) was caused by
> digital/countdown clock `CanvasTexture`s missing `userData.livePanel = true`
> (`PieceBuilder.ts`, `ClockModel.ts`), which packed ticking clocks onto static
> `2048×2048` `CanvasTexture` atlas pages and re-uploaded 16 MB pages every frame.
> Marking them `livePanel = true` plus capping dense `high` `EquipmentBatches` to
> `1` resident view (`equipmentBatches.ts`, `SceneRenderer.ts`) and adding an O(1)
> `floors.ts` / `StationFloors.cs` LUT recovered:
> - `zoo / explode / low` (`bench-sim-stalls`): `10.0 → 46.8 FPS` (`p50 91.3 → 18.0 ms`, `92 → 3` frames >100 ms); matrix `10.33 → 45.24 FPS` (`gpu 94.7% → 36.9%`).
> - `tianhe / regular / low` (matrix): `7.23 → 15.78 FPS` (`1% low 3.35 → 7.96`, worst `535 → 177 ms`, `gpu 97.5% → 44.7%`).
> - `tianhe / regular / high` (matrix): `5.80 → 12.78 FPS`, JS Heap `6,305 → 4,541 MB` (−1.76 GB), OS WS `8,961 → 6,227 MB` (−2.73 GB).
> - `tianhe / tour / high` (matrix, 7 storey switches): `5.03 → 37.37 FPS` (`1% low 0.12 → 1.24`, `p99 4,163 → 88.6 ms`, worst `12,597 → 2,649 ms`, JS Heap `7,786 → 4,890 MB`, OS WS `10,949 → 7,855 MB`).
> - **Dense-High single-view A/B (with live clock fix active in both):** without single-view residency (`views = 4`), `tianhe / tour / high` collapsed to `1.41 FPS` (worst `23.7 s`, `7,832 MB` JS Heap), `tianhe / regular / high` was `6.61 FPS` (`6,249 MB` JS / `8,989 MB` WS), and a 10× Q/E + `hideUI` switch probe timed out (`>120 s`); with `views = 1`, the probe completed in `55 s` (`≤ 4,885 MB` JS Heap).

### Smaller-station matched guards (`018daec0`, 20 s at 16×, steady = `10–20 s`)

| Case | Full 20 s FPS | Steady FPS / 1% low | Steady `p50 / p95 / p99 / worst` (ms) | Draws (Tris) | Struct / Equip (s) | Steady CDP JS / Peak WS | Worker ticks / misses |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| **Zoo Regular Low** | **10.5** | **10.4** / **8.7** | 91.5 / 112.6 / **113.7** / **115.2** | **1,103** (0.49M) | 9.0 / 9.0 | 169 MiB / **3.26** GiB | 324 / **0** |
| **Zoo Exploded Low** | **10.0** | **10.2** / **8.8** | 91.3 / 112.3 / **113.4** / **113.9** | **516** (0.67M) | 5.8 / 5.8 | 347 MiB / **3.46** GiB | 323 / **0** |
| **Tanwei Regular Low** | **11.2** | **10.6** / **7.9** | 92.4 / 115.3 / **120.4** / **131.4** | **1,921** (1.68M) | 13.6 / 13.6 | 321 MiB / **4.17** GiB | 323 / **0** |
| **Tanwei Exploded Low** | **49.5** | **56.1** / **23.2** | 16.5 / 34.6 / **38.0** / **52.7** | **688** (0.95M) | 8.7 / 10.7 | 593 MiB / **3.77** GiB | 323 / **0** |
