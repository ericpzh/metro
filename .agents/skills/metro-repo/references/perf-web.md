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
  movement (`+1 m` Move drop), and pick latencies on Tianhe Park (`b9059770`,
  `high` / `native` FSR, `0×` & `1×`: `108/108` objects OK, `93` local / `15`
  fallback; click→render P50 **`99.6 / 101.6 ms`**, P90 **`447.8 / 460.6 ms`**,
  Max **`1,445.0 / 1,397.7 ms`**, Move pickup P50 **`81.5 / 82.5 ms`**, `+1 m` Move
  drop P50 **`98.3 / 102.5 ms`**, and Eyedropper/Select pick P50 **`36.1 / 37.7 ms`**;
  after adding `'glass'` to `EQUIPMENT_ONLY` and the `isZoneMetadataOnlyEdit` /
  packed-key `Zones.ts` fast path, real-click Tianhe `paused` latency dropped to
  `curtain-wall` **`139.7 ms`** (was `1,445.0 ms`; Move drop `919.6 → 121.8 ms`),
  `room:store/toilet/office` **`39.7 / 61.5 / 59.7 ms`** (was `517–556 ms`,
  `setStation 0.5–1.1 ms`), and `zone:unpaid/paid/none` **`55.6 / 55.7 / 31.5 ms`**
  (was `465–530 ms`, `setStation 0.6–0.8 ms`)), see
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
`1600×900`, DPR 1, 60 Hz display, 16× speed (`b9059770`; raw captures under
`.preview/perf/threejs-tianhe-refresh-latest/`). Post-staging steady state is
measured after deferred opening staging completes
(`at ≥ max(16 s, equipmentReadyAt + 0.5 s)` on Tianhe, `≥ 10 s` on Zoo/Tanwei;
`structureReadyMs` and `equipmentReadyMs` are reported separately).

- **Source-to-frame publication check (Tianhe 30 s at 16×, expected `480 ± 1` ticks):**
  Completed `456–471` worker ticks at the source with **`3–5` worker timer misses**
  across the 5 Tianhe 16× runs (`maxTickLag = 0`, median render lag `34.4–119.6 ms`;
  median delivery lag `26.2 ms` Regular Low, `48.8 ms` Regular Balanced,
  `3,049.9 ms` Regular High, `27.0–37.9 ms` Exploded). *Note: `tools/bench-sim-stalls.mjs`
  was fixed to call `setSpeed(speed)` immediately before `setPlaying(true)` because
  commit `0b8b38a9` reset `speed` to `1` during `loadSim`.*
- **Headless simulation (`npm run bench:sim`, Node `v24.15.0`, Tianhe Park, `146,940` cells / `77,418` modules / `160,506` walk nodes, with `8×8 m` spatial wall grid in `rampCollision.ts`):**
  `sim.coldWorld.ms` median **`2,894.58 ms`** (mean `2,833.28 ms`, down from `23,967.55 ms` before spatial indexing), `sim.opening.tick.ms`
  **`25.89 ms`** (`p95 30.90 ms`, max `72.80 ms`, peak `3,028` pax), `sim.settled.tick.ms` **`30.42 ms`**
  (`p95 35.42 ms`, max `100.07 ms`, peak `3,368` pax), `sim.morningPeak.tick.ms` **`31.32 ms`**
  (`p95 36.39 ms`, max `145.25 ms`, peak `4,075` pax), `sim.liveRebuild.ms`
  **`1,479.29 ms`** (down from `12,888.05 ms`; bit-for-bit identical crowd counts; raw report at `.preview/perf/sim-tianhe-park-after-grid.json`).
- **Tianhe 1× presentation check (30 s, Regular Low, `struct 22.8 s / equip 22.8 s`, steady `16.0–30 s`):**
  Steady **`30.2 FPS`** (`1% low 24.8 FPS`, steady `p50 33.9 ms` / `p95 36.6 ms` /
  `p99 39.3 ms` / worst `41.1 ms`; full-30 s `30.3 FPS`, `p50 33.3 ms`, `p95 38.1 ms`,
  `p99 42.3 ms`, worst `192.9 ms`),
  `30` completed worker ticks / `0` worker timer misses, `2,582` draws (`2.78 M` tris),
  **`3.98 GiB`** peak WS.

### Tianhe Park (`b9059770`, 30 s at 16×)

| Case | Full 30 s sub / rAF FPS (1% low) | Post-staging steady FPS / 1% low | Steady `p50 / p95 / p99 / worst` (ms) | Draws (Tris) | Struct / Equip ready (s) | Steady CDP JS / Peak JS / Peak WS / Peak Priv | Worker ticks / misses / lag (del/ren p50) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| **Regular Low** | **24.3** / **24.3** (11.16) | **24.1** / **16.6** | **41.3** / **46.8** / **51.0** / **66.2** | **2,469** (6.43M) | **22.1** / **22.1** | 489 MiB / **1.56** / **4.21** / **6.37** GiB | 456 / **5** (11 cMiss) / 26.2 / 41.0 ms |
| **Regular Balanced** | **28.3** / **28.3** (4.64) | **28.3** / **4.6** | **32.5** / **41.1** / **53.2** / **1,018.9** | **5,090** (8.37M) | **8.2** / **8.2** | 715 MiB / **3.41** / **6.43** / **8.79** GiB | 484 / **0** (6 cMiss) / 20.1 / 38.7 ms |
| **Regular High** | **9.0** / **10.2** (0.18) | **18.2** / **1.6** | **47.0** / **61.9** / **122.3** / **15,244.1** | **6,803** (18.63M) | **9.4** / **24.6** | 760 MiB / **3.96** / **7.93** / **11.06** GiB | 484 / **0** (35 cMiss) / 239.9 / 47.2 ms |
| **Exploded Low** | **22.1** / **22.1** (1.37) | **25.8** / **16.1** | **38.4** / **43.8** / **49.9** / **67.7** | **1,716** (7.49M) | **23.0** / **39.2** | 1,253 MiB / **3.66** / **6.66** / **9.26** GiB | 468 / **5** (26 cMiss) / 27.0 / 39.8 ms |
| **Exploded High** | **17.8** / **17.8** (0.64) | **24.6** / **10.8** | **39.4** / **65.6** / **73.3** / **132.7** | **1,134** (69.64M) | **34.3** / **—** | 1,325 MiB / **4.15** / **8.17** / **10.47** GiB | 462 / **5** (28 cMiss) / 37.9 / 34.4 ms |

*Note: Dual-tier human distance LOD (`game/src/render/humanLod.ts`, `0.036/0.044` screen-height hysteresis ≈ `47–57 m` at 45° FOV, far-bag culling, ghosted non-active storeys forced to `Low`, CCTV `auxCapture` isolation) cut Tianhe Regular High triangles from `69.60M → 18.63M` (`3.1 → 18.2 FPS` steady) and Balanced from `27.80M → 8.37M` (`11.8 → 28.3 FPS` steady) with `0` worker misses. Adding `'glass'` to `EQUIPMENT_ONLY` in `moduleDependencies.ts` also restored `curtain-wall` to the incremental module fast path while preserving sim glass-wall blocking.*

### Smaller-station matched guards (`b9059770`, 20 s at 16×, steady = `10–20 s`)

| Case | Full 20 s FPS | Steady FPS / 1% low | Steady `p50 / p95 / p99 / worst` (ms) | Draws (Tris) | Struct / Equip (s) | Steady CDP JS / Peak WS | Worker ticks / misses |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| **Zoo Regular Low** | **54.9** | **55.5** / **32.4** | 18.6 / 25.6 / **28.8** / **32.6** | **1,112** (1.32M) | 13.5 / 13.5 | 170 MiB / **2.81** GiB | 323 / **0** |
| **Zoo Exploded Low** | **51.0** | **59.9** / **36.8** | 16.7 / 24.2 / **26.2** / **30.9** | **528** (1.83M) | 9.3 / 12.9 | 310 MiB / **3.01** GiB | 323 / **0** |
| **Tanwei Regular Low** | **32.4** | **32.1** / **17.3** | 32.0 / 38.7 / **43.8** / **70.7** | **2,307** (3.36M) | 30.2 / 30.2 | 223 MiB / **3.43** GiB | 322 / **0** |
| **Tanwei Exploded Low** | **49.6** | **59.9** / **33.9** | 16.4 / 25.1 / **28.6** / **31.9** | **709** (2.40M) | 12.5 / 17.1 | 545 MiB / **3.26** GiB | 322 / **0** |
