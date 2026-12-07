# Web Three.js performance contracts

Active performance invariants for the Three.js / Web Worker game (`game/`).
See [performance.md](performance.md) for measurement rules and geometry
inventories, and [perf-benchmarks.md](perf-benchmarks.md) for commands.

## Interactive editing, picking & previews

- **Response budget**: Editor feedback targets strictly `< 100 ms` (`100 ms`
  misses). Track API-to-render, two-RAF, GPU completion, and worker installation
  separately. Run `npm run bench:editor-actions` (see
  [perf-benchmarks.md](perf-benchmarks.md)) for per-action captures under
  `.preview/perf/editor-actions/`. For real-click full-catalog placement and
  pick latencies on Tianhe Park (`83ec9909`, `high` / `native` FSR, `0×` & `1×`:
  `102/102` objects OK, `97` local / `5` slow `> 250 ms` vertical/rail rebuilds,
  passing `P50 ≤ 100 ms` / `P90 ≤ 500 ms` / `Max ≤ 1,000 ms` SLA with
  click→render P50 **`62.4–69.1 ms`**, Mean **`126.8–132.5 ms`**, P90
  **`228.9–233.2 ms`**, P95 **`330.7–346.7 ms`**, and Max **`874.9 / 848.2 ms`**
  on `stair-left90` / `escalator`; pick P50 `32.2–36.5 ms` eyedropper/select,
  `68.4–71.9 ms` move), see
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
  surface), bounded view caching (`EQUIPMENT_VIEW_CACHE_SIZE`), cached
  static-transparent draw sorting (`cacheBatchOrder`), and deterministic
  `lastSync` work counters pinned by `batching-lifecycle.test.mjs`. Unchanged
  buckets retain GPU allocations; shrinking below the merge threshold restores
  surviving sources to layer 0.
- **Panel atlas & budgeted TV repaints** (`game/src/render/panelAtlas.ts`,
  `PlateSystem.ts`, `ModuleSystem.ts`): Releasing a deleted panel returns its
  rect to the page free list without invalidating surviving roots' UVs (only
  dormant storey views drop). `PlateSystem` caches TV coordinates and
  per-service status keys and drains coalesced dirty TVs at 1 panel/frame
  prioritizing visible modules via `ModuleSystem.moduleRootsById` O(1) live
  ancestor visibility checks (zero root array scans as station size grows). Live
  atlas panels compare dirty pixel bounds, upload at most one changed live panel
  per frame, retain CPU pages for context restoration, and request frames until
  pending uploads drain.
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
`1600×900`, DPR 1, 60 Hz display, 16× speed (`83ec9909` + surface finishes; raw
captures under `.preview/perf/threejs-tianhe-refresh/`). Tianhe rows report the
**3-run median**; post-staging steady state is measured after deferred opening
staging completes (`at ≥ max(16 s, equipmentReadyMs + 0.5 s)`, i.e. `20.3–30 s`
Regular Low, `22.8–30 s` Regular High, `23.0–30 s` Exploded Low, `24.7–30 s`
Exploded High; `structureReadyMs` and `equipmentReadyMs` are reported separately).

- **Fixed-tick visible workload (`tick = 460`, identical camera):**
  - Regular Low & High: `population = 2,218`, `trainArrivals = 12`,
    `agentCount = 2,222`, `trainGroups = 8`, camera `[185.47, -159.96, 75.47]` → `[85.5, -40.0, -9.5]`.
  - Exploded Low & High: `population = 2,218`, `trainArrivals = 12`,
    `agentCount = 2,024`, `trainGroups = 6`, camera `[447.68, -296.01, 244.30]` → `[148.5, 63.0, -10.0]`.
- **Source-to-frame publication check (Tianhe 30 s at 16×, expected `480 ± 1` ticks):**
  Completed `483–484` worker ticks at the source with **`0` worker timer misses**
  across all 12 Tianhe runs (`maxTickLag = 0`, median worker `tickMs` `21.2–22.0 ms`,
  median render lag `38.0–54.5 ms`; median delivery lag `9.4–11.3 ms` Exploded,
  `67.3 ms` Regular Low, `499 ms` Regular High while 22.3 s deferred staging drains).
- **Headless simulation (`npm run bench:sim`, Node 24, Tianhe Park):**
  `sim.coldWorld.ms` median `4,321.8 ms`, `sim.opening.tick.ms` `26.66 ms`
  (`p95 31.56 ms`), `sim.settled.tick.ms` `31.25 ms` (`p95 35.98 ms`),
  `sim.morningPeak.tick.ms` `32.44 ms` (`p95 36.11 ms`), `sim.liveRebuild.ms`
  `2,050.1 ms` (raw reports under `.preview/perf/sim-{zoo,tanwei,tianhe-park}.json`).
- **Tianhe 1× presentation check (30 s, Regular Low, `struct 4.8 s / equip 16.1 s`):**
  `p50 16.7 ms` (`rAF p50 16.7 ms`), `p95 19.3 ms` (`rAF p95 29.7 ms`), `p99 32.8 ms`,
  `30` completed worker ticks / `0` worker timer misses / `31` delivered snapshots,
  worker `9.3 ms/tick` median, `1,903` draws, `6.41 GiB` peak WS.

### Tianhe Park 3-run median (`83ec9909`, 30 s at 16×)

| Case | Full 30 s sub / rAF FPS (1% low) | Post-staging steady FPS / 1% low | Steady `p50 / p95 / p99 / worst` (ms) | Draws | Struct / Equip ready (s) | Steady CDP JS / Peak JS / Peak WS / Peak Priv | Worker ticks / misses / `tickMs` / lag (del/ren p50) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| **Regular Low** | **20.0** / **21.7** (0.4) | **48.2** / **19.8** | **17.7** / **34.5** / **44.5** / **53.0** | **1,825** | 4.7 / **19.8** | 821 MiB / 4.15 / **7.03** / **9.38** GiB | 484 / **0** (15 cMiss) / **21.4** ms / 67.3 / 40.6 ms |
| **Regular High** | **7.2** / **8.9** (0.2) | **21.6** / **14.1** | **40.3** / **65.5** / **70.4** / **71.0** | **5,568** | 4.7 / **22.3** | 813 MiB / 3.68 / **7.29** / **9.95** GiB | 483 / **0** (19 cMiss) / **21.2** ms / 499.0 / 54.3 ms |
| **Exploded Low** | **41.4** / **41.4** (1.8) | **56.0** / **26.7** | **16.0** / **32.3** / **36.2** / **38.5** | **1,761** | 6.8 / **22.5** | **416** MiB / 4.02 / **7.16** / **9.73** GiB | 484 / **0** (10 cMiss) / **21.9** ms / 9.5 / 39.6 ms |
| **Exploded High** | **36.7** / **36.7** (1.7) | **45.9** / **22.4** | **17.0** / **39.3** / **44.0** / **45.3** | **1,947** | 7.7 / **24.2** | **424** MiB / 3.80 / **7.56** / **10.73** GiB | 484 / **0** (10 cMiss) / **22.0** ms / 11.3 / 40.2 ms |

> [!NOTE]
> Compared to `b8e8773b`, post-staging steady-state throughput improved across
> Exploded Low (`53.5 → 56.0 FPS`), Exploded High (`41.8 → 45.9 FPS`, 1% low
> `20.4 → 22.4`), and Regular High tail (`12.1 → 14.1` 1% low, worst `101.3 → 71.0 ms`),
> and Peak Working Set dropped across all four modes (`7.03–7.56 GiB` vs
> `7.48–8.53 GiB`). However, deferred opening `equipmentReadyMs` lengthened by
> `+3.6–5.2 s` (`16.2 → 19.8 s` Regular Low, `17.1 → 22.3 s` Regular High,
> `21.0 → 22.5 s` Exploded Low, `22.6 → 24.2 s` Exploded High), which now overlaps
> the legacy fixed `16–30 s` window and lowers full-30 s averages accordingly.

### Smaller-station matched guards (`83ec9909`, 20 s at 16×, steady = `10–20 s`)

| Case | Full 20 s FPS | Steady FPS / 1% low | Steady `p50 / p95 / p99 / worst` (ms) | Draws | Struct / Equip (s) | Steady CDP JS / Peak WS | Worker ticks / misses / `tickMs` |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| **Zoo Regular Low** | **57.6** | **59.9** / **49.2** | 16.7 / 17.3 / **18.4** / **24.7** | **835** | 6.1 / 6.1 | 200 MiB / 3.82 GiB | 323 / **0** / **4.2** ms |
| **Zoo Exploded Low** | **53.9** | **59.9** / **52.3** | 16.7 / 17.1 / **18.4** / **21.1** | **503** | 3.3 / 5.5 | **155** MiB / **3.34** GiB | 323 / **0** / **4.4** ms |
| **Tanwei Regular Low** | **59.9** | **59.9** / **48.6** | 16.7 / 18.1 / **19.6** / **22.5** | **1,433** | 9.1 / 9.1 | 272 MiB / **4.36** GiB | 323 / **0** / **8.4** ms |
| **Tanwei Exploded Low** | **52.4** | **60.0** / **52.7** | 16.7 / 17.1 / **18.6** / **19.8** | **594** | 3.4 / 7.0 | **187** MiB / **3.72** GiB | 323 / **0** / **8.4** ms |
