# Performance reference

Active performance contracts, measurement rules, and per-model geometry inventories for Station Designer.

## Engineering & measurement rules

- **Current state only**: Replace superseded values in place; keep raw captures, source/build hashes, and hardware metadata under `.preview/perf/` or `.preview/unity/` instead of run diaries.
- **Reproduce the reported interaction**: Measure from the first real input through visible feedback (including cold work); separate preview work from document commits and preserve accepted/refused outcomes.
- **Comparable workloads**: Match fixture, build hash, hardware/GPU backend, quality/LOD profile, upscaling mode, camera, canvas size, DPR, speed, and timing boundary; keep clean runs, CPU profiles, and traces separate.
- **Explicit boundaries**: Keep API-to-render, two-RAF, submitted-frame, GPU-completion, and display timings distinct. Targets: strictly `< 100 ms` editor feedback; `≥ 15 FPS` 1% low over 30 s at Low / normal view / 16×.
- **No fabricated numbers**: Preserve failures, refusals, and unsupported cases separately; update this reference only when a task addresses performance or changes a budget or benchmark procedure.
- **Active benchmark targets**: Performance analysis and regression matrices track **Web (Three.js)** and **Unity Desktop (`.exe`)** (plus headless Node / Unity EditMode suites). **Unity WebGL is deprecated from performance analysis** — do not build, run, or report Unity WebGL in perf sweeps.

## Sub-references

- [perf-web.md](perf-web.md) — Three.js interactive budgets, picking, batching, derived-index release, paving, level slicing, sparse routing, traffic scaling, and exploded-view handoff.
- [perf-unity.md](perf-unity.md) — Unity 6 URP 3-tier LODs, non-active storey step-down, FSR 1.0 upscaling, retained edits, Windows `.exe` startup/benchmark, and sparse routing parity (Unity WebGL deprecated from perf analysis).
- [perf-benchmarks.md](perf-benchmarks.md) — verified `npm` scripts, browser/route benchmarks, Unity EditMode/PlayMode perf suites, and standalone player benchmarks.
- [perf-benchmark-matrix.md](perf-benchmark-matrix.md) — serial cross-engine benchmark matrix (`regular`, `explode`, and LOD0 close-up `tour`) across Web (Three.js localhost) and Unity Desktop (`.exe`).
- [perf-tianhe-object-latency.md](perf-tianhe-object-latency.md) — full 108-object real-click placement, movement & pick latency matrix on Tianhe Park (Paused `0×` and Live `1×` peak rush) across Unity Desktop (`.exe`) and Web (Three.js).
- [unity-model-lod-inventory.md](unity-model-lod-inventory.md) — Unity `LOD0`/`LOD1`/`LOD2` triangle inventory across rigid prefabs, procedural probes, compacted trains, and passengers.

## Long tunnel erase interaction

Web, Windows i7-14700KF, headless Chromium with SwiftShader, 1400 × 900 browser window, default graphics settings, paused simulation. The fixture is one isolated 128 m × 3 m circular tunnel on level −10 m, viewed from above with ground hidden. Send real pointer move, press, and release events to the roof at world `(72, 1.5, −5)`, then undo and repeat five times. The CPU column times the first nonempty `setModulePreview` call each cycle. The input columns time input dispatch on the canvas through the second animation-frame callback and include the cold trial. They do not measure display or GPU completion.

| Metric | Median | Cold trial |
|---|---:|---:|
| Removal-highlight CPU | 0.1 ms | 0.9 ms |
| Hover to second animation frame | 58.6 ms | 244.6 ms |
| Delete release to second animation frame | 113.4 ms | 113.4 ms |

The erase preview draws the placed casing bounds with a single box. It neither builds the interior and track mesh nor edits the document. The prior preview path rebuilt and batched the full tunnel model on hover and took 96.2 ms median inside `setModulePreview` (122.6 ms to the second animation frame). Release still performs a structural rail edit. Keep the Web timing separate from Unity, which also uses a bounds highlight for round tunnels. Raw trials and the CDP harness are under `.preview/perf/tunnel-delete/` (`before.json`, `after.json`, `measure.mjs`).

## Unity elevator hover on Tianhe Park (E1 exit)

Unity 6000.6.8f1 EditMode (`-nographics`, `StationLiftToolTests.MeasureLiftHoverOnTianheNearE1Exit`), Windows i7-14700KF. Fixture: `tianhe.metro.json` (146,647 cells, 77,158 modules including 55,946 `lawn` and 14,185 `sidewalk`), stepping a `2×2` glass lift (`liftInterval = 5`) across 20 adjacent street-level cells (`x = -56..-37, y = 52, z = 0`) near E1 exit after a 1-step warmup.

| Stage | Before (avg / max) | After (avg / max) |
|---|---:|---:|
| `StationLiftRules.LiftInColumnForExtension` | 0.02 ms / 0.35 ms | 0.02 ms / 0.34 ms |
| `StationModulePlacement.Resolve` | 295.76 ms / 335.81 ms | 5.63 ms / 13.73 ms |
| `StationPlacementPreview.Show` | 15.81 ms / 26.35 ms | 5.52 ms / 17.69 ms |
| **Total per hover cell move** | **311.60 ms** | **11.17 ms** |

Root causes fixed: (1) `StationFootprints.IsGroundHole` scanned all 77,158 modules per street-level exit for every footprint cell at `z = 0` — now gated by `ExitFloorBounds` and `ModulesOfType("escalator" | "stair")`; (2) `VerticalModuleViews.TryBuildPreview` scanned all 77,158 modules for `neighbours` — now uses `ModulesOfType` and skips `neighbours` for `lift`; (3) `StationModulePlacement.CollectColliders` scanned all 77,158 modules on every hover — now iterates `StationIndex.ModulesByTypeMap` (skipping all 70,131 `lawn`/`sidewalk` modules immediately for non-outdoor/non-road candidates) and coarse-culls distant bounded modules before calling `TryClearance`. Raw logs live in `.preview/unity/lift-hover-perf*/`.

## Unity tree placement on Tianhe Park

Unity 6000.6.8f1 EditMode (`-Graphics`, `StationTreeVariantTests.MeasureTreePlaceOnTianhePark` & `MeasureRapid20TreePlacementsOnTianhePark`), Windows i7-14700KF. Fixture: user Tianhe Park save (`天河公园.metro.json`, 146,937 cells, 78,569 modules including 55,985 `lawn`, 14,146 `sidewalk`, 1,611 `fence`, and 625 `tree`), placing 20 `tree-ash-tall` trees rapidly at `z = 0` over clover lawn near `(41..79, 2, 0)`.

| Metric (20 rapid trees) | Pass 1 (after staff skip + tile cache) | Pass 2 (after full lift cache + CoW anchor overlay + sim cosmetic skip) |
|---|---:|---:|
| **20-tree total (hover + preview + begin + finish + bind + payload + staff)** | **1,140.0 ms** (p50 38.2 ms, p90 141.0 ms, max 244.0 ms) | **597.0 ms** (p50 **21.2 ms**, p90 **38.5 ms**, max 172.6 ms) |
| `StationEdit.CellFinish` (avg / 20-tree sum) | 30.07 ms / 601.5 ms (GC spikes to 40–93.6 ms) | **11.49 ms** / 229.9 ms (warm flat 7.8–8.7 ms) |
| `StationCellTool.BeginModuleRun` (warm) | 2.7–24.8 ms (GC spikes every 4 trees) | **0.3 ms** (zero GC spikes) |
| `StationEdit.StageLocal.modules` (`OutdoorModuleRenderer`) | 9.46 ms / 189.1 ms (before pass 1: 41.37 cold / 16.8 warm) | **0.64 ms** / 12.7 ms |
| `Sim.StageLocalInstall` + `Sim.CommitInstall` | 5.09 + 2.68 ms = 7.77 ms | **0.18 ms** + < 0.15 ms |
| Post-commit `StationStaffRenderer.Tick` (47 staff rebuild) | 1.4 ms (before pass 1: 131.6–164.5 ms + `SetRoster` respawn) | **1.4 ms** (skipped via `StagedStaffSkip`) |

Root causes fixed: (1) `StationStaffRenderer.TryStageLocalDelta` previously left `CachedDocument` stale on every edit, forcing `StationStaffRenderer.Tick` to run `StationStaffPlanner.Build` (131–165 ms) and `StationStaffView.SetRoster` (destroying and re-instantiating all 47 staff rigs) on the frame after placing a tree — now stages `StagedStaffSkip` when `!context.CellsChanged` and no touched module is staff-relevant or within 2 m of any existing staff post/patrol, and `StationStaffPlanner.Build` now iterates `StationIndex.ModulesByTypeMap` / `ModulesOfType` instead of scanning all 78,569 modules four times; (2) `StationOutdoorSurfaceLift.ForIndex` previously rebuilt its 70,131-entry surface-tile `HashSet` and `StationRampOpenings.Prepare` on every edit — now reuses the entire `StationOutdoorSurfaceLift` instance (including `openingsReady`, `headHouses`, and `preparedRamps`) in O(1) whenever the `sidewalk`, `lawn`, `exit`, `stair`, `escalator`, and `walkway` arrays share references; (3) `OutdoorModuleRenderer.TryStageLocalDelta` unconditionally built `StationFenceConnections` and scanned all 1,611 fences even when only a `tree` chunk was dirty — now skips fence connectivity and filters by dirty spatial `(Band, ChunkX, ChunkY)` before `ModuleViews.Resolve`; (4) `StationCellEditWorld` delta constructor cloned the full 78,569-entry `modulesByAnchor` dictionary (~4 MB/click, triggering Mono GC every 4 trees) — now uses a copy-on-write `modulesByAnchorOverlay` (flattening only above 128 keys); (5) `StationSimulationSession.StageCellDelta` cloned all 78,569 `StationModuleFact` structs (~10 MB/click) on sim-inert cosmetic edits and `StationServiceRuntime.SyncExitFacts` scanned all 78,569 modules — now reuses `Modules` on sim-inert cosmetic edits and indexes `"exit"` via `ModulesOfType("exit")`. Raw logs live in `.preview/unity/tree-place-perf*/` and `.preview/unity/tree-rapid20-after*/`.

## Unity batch delete grass on Tianhe Park

Unity 6000.6.8f1 EditMode (`-nographics`, `StationSurfaceToolTests.MeasureBatchDeleteGrassOnTianhePark`), Windows i7-14700KF. Fixture: user Tianhe Park save (`天河公园.metro.json`, 146,937 cells, 78,514 modules including 50,656 `lawn`), right-click dragging across a dense `20 × 20` (`400`-tile) lawn patch at `(3..-129, z = 0)` in 10 growing drag steps (`2×2` to `20×20`), then releasing to commit.

| Metric | Before | After |
|---|---:|---:|
| `StationSurfaceTool.Begin` (cold right-click press) | 150.75 ms | **99.01 ms** |
| Drag `Aim` sum (10 steps) / max (400 tiles) | 136.9 ms / 43.9 ms | **1.1 ms** / **0.27 ms** |
| Drag `ShowSurface` sum (10 steps) / max (400 tiles) | 13,007.8 ms / 3,539.95 ms | **4.8 ms** / **1.26 ms** |
| **Total 10-step drag (`Aim` + `ShowSurface`)** | **13,144.7 ms** | **5.9 ms** (**2,228× faster**) |
| `StationPlacementPreview.ClearCells` | 5.1 ms | **0.0 ms** |
| `StationSurfaceTool.Finish` (commit 400 lawn deletes) | 172.6 ms | **131.8 ms** |
| `Sim.StageLocalInstall` (commit) | 12.50 ms | **< 1.2 ms** (reused via `RemovedModulesSimInert`) |

Root causes fixed: (1) `StationPlacementPreview.ShowSurface` previously called `BuildModuleRemoveHighlight` → `BuildSurfaceOverlay` per erased surface tile, scanning all `world.Records` × `Array.IndexOf(record.SourceIds, id)` (50k+ comparisons per tile) and allocating per-tile `Mesh` + `GameObject` + `BuildLineBox` + O(N²) `RefreshSurfaceLinks`/`ClearLayer` — now batches all surface fill, outline (`MeshTopology.Lines`), and refusal boxes into retained dynamic `UInt32` meshes (`surfaceFillBatch`, `surfaceOutlineBatch`, `surfaceRefusedBatch`) with O(1) `index.GetModule(id)` lookup and skips redraw when the `StationSurfacePreview` reference is unchanged; (2) `StationSurfacePlanner.Plan`, `ModuleAt`, and `SurfaceAt` previously scanned all 78,514 modules on every pointer move (plus built a 78k `ids` `HashSet` even on erase and deduplicated `ToPatch().RemoveModuleIds` in O(N²)) — now caches a per-`StationIndex` `ConditionalWeakTable` surface map built from `ModulesOfType("sidewalk" | "lawn")`, checks ID collisions via O(1) `index.TryGetModule`, deduplicates `ToPatch` in O(N), and caches unchanged `Aim` coordinates in `StationSurfaceTool`; (3) `StationSessionDelta.RemovedModulesSimInert` lets `StationSimulationSession.StageCellDelta` skip cloning all 78,514 `StationModuleFact` structs on sim-inert cosmetic removals, and `StationModuleGroups` coarse-culls distant modules by `touchedSurfaceCells` bounds before `StationOutdoorSurfaceLift.OverlapsAnyCell`. Raw logs live in `.preview/unity/grass-del-before/` and `.preview/unity/grass-del-after*/`.

## Per-model geometry detail inventory (Web Three.js)

Per-model generated triangle counts (not station totals, draw calls, or FPS). Equipment Low budgets live in `tools/equipment-low-budgets.mjs` (`< 10%` of High unless an explicit minimum-shape exception applies; never raise a limit to hide a regression). Verify WebGL rendering with `npm run check:equipment-lod`.

### Equipment and decor

Default Guangzhou catalogue (**218** measured entries across `MODULE_OPTIONS` + 2/3/4 m counter widths; city-specific exit/guidepost/map variants satisfy the same budgets; open ballfield nets add 129 pickleball / 127 badminton line segments; flush `flat: true` sidewalks share the same triangle counts as raised sidewalks at 4 mm height). _Audit status (`b8f775b1` + local lawn variants): **212 / 218** pass `tools/equipment-low-budgets.mjs`; the **6** `lawn*` slabs (`lawn`, `lawn-clover`, `lawn-dry`, `lawn-meadow` `12/24`, `lawn-striped` `12/36`, `lawn-stepping-stone` `12/48`) currently miss the `< 10%` check because `equipment-low-budgets.mjs` has no minimum-shape 12-tri box floor exception for `lawn*` (unlike `sidewalk-*`). `game/test/model-detail.test.mjs` also currently fails 14 additional assertions (`12` `noise-barrier*` rotation pick + `1` `BridgeNoiseBarrier` + `1` stale `clock` High pin `2608 !== 1940`)._

| Equipment / decor model name | Low triangles | High triangles |
|---|---:|---:|
| walkway | 412 | 41794 |
| vending-wide | 710 | 30998 |
| shelf-clothing-wall | 46 | 25110 |
| escalator | 326 | 21146 |
| shelf-bags | 118 | 20620 |
| ac-unit | 240 | 20018 |
| bridge | 720 | 20016 |
| shelf-cooler | 642 | 19410 |
| shelf-cooler-dark | 642 | 19410 |
| checkout-cafe-pastry/4m | 118 | 18956 |
| tree | 396 | 18432 |
| shelf-clothing-shoes | 42 | 15496 |
| tree-ash-tall | 264 | 15140 |
| shelf-clothing-table | 50 | 14840 |
| shelf-clothing-rail | 50 | 14450 |
| checkout-cafe-pastry/3m | 110 | 13684 |
| shelf-cafe-backbar-4 | 142 | 12648 |
| shelf-fruit-island | 464 | 12612 |
| shelf-cooler-open | 402 | 12318 |
| shelf-white-tall | 198 | 12010 |
| shelf-fruit-tiered | 386 | 11774 |
| shelf-dark-tall | 198 | 11698 |
| vending | 774 | 11116 |
| extinguisher-glass | 32 | 10472 |
| lift | 226 | 10452 |
| shelf-wire | 404 | 10380 |
| tree-pine | 272 | 9980 |
| roof-truss | 26 | 9848 |
| roof-canopy | 56 | 9728 |
| rail-signal | 64 | 9544 |
| checkout-cafe-pastry/2m | 102 | 8424 |
| tree-maple | 256 | 7996 |
| tree-oak | 252 | 7996 |
| shelf-oven-counter | 354 | 7930 |
| shelf-books | 66 | 7242 |
| tree-aspen | 280 | 7080 |
| shelf-white-short | 148 | 7056 |
| bench-perforated-1 | 28 | 6928 |
| urinal | 648 | 6880 |
| tree-blossom | 312 | 6716 |
| tree-camphor | 308 | 6716 |
| cctv-post | 352 | 6304 |
| tv-double | 28 | 6076 |
| roof-tapered | 38 | 6016 |
| tv | 22 | 6006 |
| billboard-16x9-4m | 4 | 5938 |
| cctv-ptz | 308 | 5808 |
| gate | 44 | 5758 |
| shelf-cafe-backbar-2 | 104 | 5738 |
| cubicle | 72 | 5688 |
| billboard-4x3-4m | 4 | 5482 |
| billboard-16x9-3m | 4 | 5322 |
| gate-new | 60 | 5314 |
| cctv-dome | 336 | 5208 |
| shelf-cafe-backbar | 118 | 5050 |
| tree-bush | 248 | 5024 |
| monitor-wall | 8 | 5017 |
| shelf-ice-cream | 74 | 4902 |
| shelf-food-bakery | 98 | 4898 |
| busstop-long | 60 | 4800 |
| shelf-food-snacks | 98 | 4658 |
| billboard-4x3-3m | 4 | 4558 |
| clock-countdown | 28 | 4216 |
| clock-digital | 28 | 4216 |
| electrical-cabinet-distribution | 28 | 4216 |
| monitor-ceiling | 20 | 4152 |
| bench-seat-1 | 28 | 4144 |
| noise-barrier | 46 | 3996 |
| checkout-cafe/4m | 102 | 3818 |
| noise-barrier-half | 46 | 3804 |
| sign-ceiling | 18 | 3754 |
| hanger-post | 14 | 3632 |
| checkout-cafe-pastry | 94 | 3536 |
| checkout-cafe/3m | 94 | 3500 |
| hanger-roof | 6 | 3368 |
| billboard-panorama | 4 | 3298 |
| stair-leftForward | 224 | 3294 |
| stair-rightForward | 224 | 3294 |
| stair-left180 | 216 | 3194 |
| stair-right180 | 216 | 3194 |
| checkout-cafe/2m | 86 | 3182 |
| pillar-thick | 48 | 3116 |
| busstop-short | 40 | 3100 |
| stair-centerForward | 208 | 3092 |
| stair-left90 | 208 | 3092 |
| stair-right90 | 208 | 3092 |
| billboard-large | 4 | 3082 |
| cubicle-toilet | 256 | 3052 |
| bench-wood-1 | 228 | 3012 |
| billboard-portrait | 4 | 2742 |
| cctv | 124 | 2724 |
| billboard-standard | 4 | 2718 |
| clock | 188 | 2608 |
| stair-straight | 150 | 2580 |
| pillar-slim | 16 | 2540 |
| billboard-square | 4 | 2466 |
| billboard-wide | 4 | 2442 |
| checkout/2m | 70 | 2414 |
| checkout/3m | 70 | 2414 |
| checkout/4m | 70 | 2414 |
| checkout | 66 | 2402 |
| electrical-cabinet-automation | 32 | 2348 |
| shelf-oden-counter | 210 | 2284 |
| extinguisher | 12 | 2234 |
| extinguisher-compact | 12 | 2210 |
| sink | 120 | 2128 |
| electrical-cabinet | 30 | 2126 |
| checkout-cafe | 62 | 2066 |
| tactile-warning-strip | 4 | 1932 |
| bench-steel-1 | 12 | 1848 |
| electrical-cabinet-regulated | 28 | 1808 |
| atm | 112 | 1804 |
| fence-steel-blue | 94 | 1668 |
| traffic-light-arm-12 | 114 | 1624 |
| tvm | 124 | 1570 |
| traffic-light-arm-9 | 100 | 1502 |
| tvm-recharge | 52 | 1374 |
| tvm-recharge-wall | 44 | 1150 |
| checkout-generic/4m | 28 | 1114 |
| traffic-light-arm-6 | 76 | 1046 |
| checkout-generic/3m | 28 | 922 |
| roof-shell | 8 | 912 |
| noise-barrier-railing | 16 | 868 |
| xray-scanner | 52 | 840 |
| tactile-warning | 4 | 812 |
| fence-iron | 72 | 768 |
| door-wood-1 | 20 | 732 |
| checkout-generic/2m | 28 | 730 |
| door-steel-1 | 20 | 720 |
| door-glass-1 | 18 | 720 |
| traffic-light-arm-3 | 52 | 686 |
| desk | 60 | 652 |
| glass-3x2 | 18 | 648 |
| desk-screening | 54 | 626 |
| exit | 80 | 592 |
| exit-covered-1 | 80 | 592 |
| exit-covered-3 | 80 | 592 |
| exit-uncovered-2 | 52 | 554 |
| exit-uncovered-3 | 52 | 554 |
| curtain-wall | 18 | 552 |
| glass-2x2 | 18 | 552 |
| glass-3x1 | 18 | 552 |
| metal-detector | 48 | 540 |
| traffic-light | 34 | 538 |
| exit-uncovered-1 | 52 | 530 |
| roof | 4 | 476 |
| glass-1x2 | 18 | 456 |
| glass-2x1 | 18 | 456 |
| fence-gate | 38 | 432 |
| traffic-light-pedestrian | 26 | 378 |
| checkout-generic | 28 | 368 |
| fence | 26 | 360 |
| glass-1x1 | 18 | 360 |
| bench-office-1 | 16 | 360 |
| lawn-grass-paver | 12 | 312 |
| light-circular | 18 | 256 |
| court-badminton | 100 | 228 |
| sidewalk-cobble | 12 | 228 |
| bin | 26 | 204 |
| court-pickleball | 88 | 192 |
| tunnel-cable-rack | 4 | 176 |
| vent | 32 | 168 |
| court-divider | 52 | 132 |
| sidewalk | 12 | 132 |
| sidewalk-red-brick | 12 | 132 |
| sidewalk-stripe | 12 | 132 |
| sidewalk-slate | 12 | 120 |
| road | 8 | 118 |
| sidewalk-basketweave | 12 | 108 |
| sidewalk-rose-granite | 12 | 96 |
| sidewalk-warm-stone | 12 | 96 |
| mirror | 4 | 96 |
| tunnel-floor-conduit | 4 | 88 |
| psd-end | 22 | 78 |
| guidepost | 57 | 60 |
| exit-virtual | 46 | 60 |
| sidewalk-checker | 12 | 60 |
| sidewalk-granite | 12 | 60 |
| tactile-guide | 10 | 60 |
| tunnel-wall-light | 2 | 60 |
| stair-block | 34 | 48 |
| lawn-stepping-stone | 12 | 48 |
| tunnel-junction-box | 4 | 48 |
| linemap-stand | 16 | 40 |
| lawn-striped | 12 | 36 |
| exit-doorway-1 | 10 | 26 |
| exit-doorway-2 | 10 | 26 |
| exit-doorway-3 | 10 | 26 |
| exit-doorway-4 | 10 | 26 |
| linemap-wall | 4 | 26 |
| lawn | 12 | 24 |
| lawn-clover | 12 | 24 |
| lawn-dry | 12 | 24 |
| lawn-meadow | 12 | 24 |
| light-rectangular | 6 | 24 |
| psd-end-cover | 4 | 12 |
| calligraphy-chenfeng | 2 | 2 |
| calligraphy-foshu | 2 | 2 |
| calligraphy-hei | 2 | 2 |
| calligraphy-huangyou | 2 | 2 |
| calligraphy-kai | 2 | 2 |
| calligraphy-li | 2 | 2 |
| calligraphy-liujianmaocao | 2 | 2 |
| calligraphy-longcang | 2 | 2 |
| calligraphy-mashanzheng | 2 | 2 |
| calligraphy-qiuhong | 2 | 2 |
| calligraphy-song | 2 | 2 |
| calligraphy-wei | 2 | 2 |
| calligraphy-wenkai | 2 | 2 |
| calligraphy-xiaowei | 2 | 2 |
| calligraphy-xiaxing | 2 | 2 |
| calligraphy-xing | 2 | 2 |
| calligraphy-yuanmo | 2 | 2 |
| calligraphy-zhimangxing | 2 | 2 |
| floor-mark-boarding | 2 | 2 |
| floor-mark-direction | 2 | 2 |
| floor-mark-waiting | 2 | 2 |
| sign-wall | 2 | 2 |

### Train models (车辆)

All selectable formations (`A`/`B`/`C`/`D`/`L` × 2/3/4/6/8 cars × third-rail /
catenary) with production static, door, and transparent batching (`≤ 10%` Low
budget, pinned by `game/test/train-lod.test.mjs`).

| Train model | Third-rail Low | Third-rail High | Catenary Low | Catenary High |
|---|---:|---:|---:|---:|
| A-2 | 24464 | 264278 | 26048 | 277638 |
| A-3 | 34334 | 366112 | 35918 | 379472 |
| A-4 | 44204 | 467946 | 45788 | 481306 |
| A-6 | 63944 | 671614 | 65528 | 684974 |
| A-8 | 83684 | 875282 | 86060 | 895322 |
| B-2 | 21616 | 229616 | 23200 | 242976 |
| B-3 | 30174 | 317306 | 31758 | 330666 |
| B-4 | 38732 | 404996 | 40316 | 418356 |
| B-6 | 55848 | 580376 | 57432 | 593736 |
| B-8 | 72964 | 755756 | 75340 | 775796 |
| C-2 | 21868 | 225488 | 23452 | 238848 |
| C-3 | 30626 | 314694 | 32210 | 328054 |
| C-4 | 39384 | 403900 | 40968 | 417260 |
| C-6 | 56900 | 582312 | 58484 | 595672 |
| C-8 | 74416 | 760724 | 76000 | 774084 |
| D-2 | 30736 | 336836 | 32248 | 349868 |
| D-3 | 40346 | 432018 | 41858 | 445050 |
| D-4 | 49956 | 527200 | 51468 | 540232 |
| D-6 | 69176 | 717564 | 70688 | 730596 |
| D-8 | 88396 | 907928 | 89908 | 920960 |
| L-2 | 17866 | 196956 | 19450 | 210316 |
| L-3 | 25384 | 272474 | 26968 | 285834 |
| L-4 | 32902 | 347992 | 34486 | 361352 |
| L-6 | 47938 | 499028 | 50314 | 519068 |
| L-8 | 62974 | 650064 | 65350 | 670104 |

### Passenger models (乘客)

All 440 baked soft-human variants (`game/src/assets/passenger-approved.json`) share 218,396 animated vertices and pack High/Low index tables over the same pose atlas: High spans 4,179–8,101 triangles (padded to 8,101) and Low spans 412–794 triangles (padded to 794, `< 10%` per variant; pinned by `game/test/passenger-lod.test.mjs`, see `game/src/assets/PASSENGERS.md`). Ambient road vehicles use authored Low car, bus, bicycle, and scooter meshes in bounded instance pools.

### Unity native Mesh LOD generation

Unity uses native 3-tier Mesh LODs (`LOD0` High, `LOD1` Balanced, `LOD2` Low) targeting `LOD2 × 2 ≤ LOD0` (≥ 50% reduction; zero-triangle geometry, 2-triangle quads, and explicitly retained procedural paths are exceptions).

- **Rigid prefabs**: `StationRigidModelLods` sidecars under `unity/Assets/StationDesigner/Resources/ModelLods/Rigid/`, baked via `Metro / Station Game / Bake All Rigid Model LODs` or `metro bake_rigid_model_lod --prefab <PrefabName>` (**321** rigid prefabs, **169** with `LOD2 < LOD0`, **908 / 10,238** distinct meshes carrying 3 baked tiers; Low target: **143 Pass / 162 Miss / 16 Exception / 0 Unmeasured**; `0` missing sidecar bindings, though `audit-model-lod-coverage.mjs --strict` currently reports `70` unresolved due to `65` stale `PrefabDependencyHash` entries in CSV audit and `5` newly added procedural keys `mirror`, `tunnel-cable-rack`, `tunnel-floor-conduit`, `tunnel-junction-box`, `tunnel-wall-light`).
- **Train formations**: All 50 compacted formations (`A`–`L` × 2/3/4/6/8 × third-rail/catenary) use baked Low meshes in `Resources/ModelLods/TrainMeshes.asset` (`node tools/unity-assets/export-formations.mjs <dir> --lod-meshes` + `metro bake_train_lods --export-path <dir>`), saving **52.0%–75.3%** triangles at `LOD2` (50/50 Pass).
- **Procedural & passengers**: Procedural builders (rails, ticket/info booths) pack 3-tier ranges with `StationMeshLodIndices`; stand-in and local soft-human passenger catalogues carry per-tier meshes.
- **Inventory refresh**: Run `metro model_lod_inventory` in the live Editor then `node tools/unity-assets/write-model-lod-inventory.mjs --strict` to refresh [unity-model-lod-inventory.md](unity-model-lod-inventory.md).
