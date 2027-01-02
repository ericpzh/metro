# Performance reference

Active performance contracts, measurement rules, and per-model geometry inventories for Station Designer.

## Engineering & measurement rules

- **Current state only**: Replace superseded values in place; keep raw captures, source/build hashes, and hardware metadata under `.preview/perf/` or `.preview/unity/` instead of run diaries.
- **Reproduce the reported interaction**: Measure from the first real input through visible feedback (including cold work); separate preview work from document commits and preserve accepted/refused outcomes.
- **Comparable workloads**: Match fixture, build hash, hardware/GPU backend, quality/LOD profile, upscaling mode, camera, canvas size, DPR, speed, and timing boundary; keep clean runs, CPU profiles, and traces separate.
- **Explicit boundaries**: Keep API-to-render, two-RAF, submitted-frame, GPU-completion, and display timings distinct. Targets: strictly `< 100 ms` editor feedback; `≥ 15 FPS` 1% low over 30 s at Low / normal view / 16×.
- **No fabricated numbers**: Preserve failures, refusals, and unsupported cases separately; update this reference only when a task addresses performance or changes a budget or benchmark procedure.
- **Active benchmark targets**: Performance analysis and regression matrices track **Web (Three.js)** and **Unity Desktop (`.exe`)** (plus headless Node / Unity EditMode suites). **Unity WebGL is deprecated from performance analysis** — do not build, run, or report Unity WebGL in perf sweeps.

## PSD and ground exit geometry

Generate the labeled before/after screenshots (`full.png`, `half.png`, `exits.png`) into `.preview/perf/psd-exits/` with `node tools/capture-psd-exits.mjs`.

For Train Studio, build an unbatched Guangzhou Type A three-car consist with
`buildStudioPsd` at High and sum `(geometry.index ?? geometry.attributes.position).count / 3`
over the PSD meshes. Full height uses 57,118 triangles and half height uses
58,594, down from 62,156 and 60,934 at `6da7f133`. Check both directions with
`node --test game/test/door-warning-lights.test.mjs model/test/train-psd.test.mjs`.

Summing `parts[*].tiers[tier].triangles` in `game/public/exits/manifest.json`
over the 30 Blender exits gives 105,175 High, 61,696 Balanced and 27,185 Low
(previously 106,936 / 62,651 / 27,531). Unity High GLBs include concrete pads
and total 106,615 triangles, down from 108,376. Web bounds are unchanged.
Test the export pass with Blender 5.3 using
`-b --factory-startup --python-exit-code 1 -P tools/blender-exits/py/test_hidden_faces.py`.

Run `node tools/capture-psd-exits.mjs` with local Chrome and the Git history for
`6da7f133`. It loads that revision's four PSD geometry modules and three High
Draco shells for the baseline, keeping the current Train Studio fixture, materials,
lighting, camera and viewport identical in each pair. No checkout is needed.
Open `.preview/perf/psd-exits/index.html` and select a pair for the comparison
slider. The same folder contains `full.png`, `half.png`, `exits.png`, the 18
raw frames and `counts.json`. These are Web/Studio captures. PSD counts include
the complete run even when only one opening is framed.

At 1440 × 900 with software WebGL, the covered Guangzhou (3,484 → 3,436) and
Shenzhen (4,488 → 4,414) pairs were pixel-identical. The uncovered Guangzhou
three-bay exit (2,882 → 2,680) differed at five pixels. Across six PSD pairs
(0%, 50%, 100% travel for each height), up to 2,199 pixels differed and at
most 28 pixels per frame changed by more than 10 levels in any 8-bit RGB channel.
These comparisons sample specific views. Check travel continuously through
the geometry constraints and rerun the animation and exit tests after edits.

## Sub-references

- [perf-web.md](perf-web.md) — Three.js interactive budgets, picking, batching, derived-index release, paving, level slicing, sparse routing, traffic scaling, and exploded-view handoff.
- [perf-unity.md](perf-unity.md) — Unity 6 URP independent 3-tier models (`High`/`Balanced`/`Low`) with unload/reload switching, FSR 1.0 upscaling, retained edits, Windows `.exe` startup/benchmark, and sparse routing parity (Unity WebGL deprecated from perf analysis).
- [perf-benchmarks.md](perf-benchmarks.md) — verified `npm` scripts, browser/route benchmarks, Unity EditMode/PlayMode perf suites, and standalone player benchmarks.
- [perf-benchmark-matrix.md](perf-benchmark-matrix.md) — serial cross-engine benchmark matrix (`regular`, `explode`, LOD0 close-up `tour`, and `21:30` 3D backdrop `night`) across Web (Three.js localhost) and Unity Desktop (`.exe`).
- [perf-tianhe-object-latency.md](perf-tianhe-object-latency.md) — full 108-object real-click placement, movement & pick latency matrix on Tianhe Park (Paused `0×` and Live `1×` peak rush) across Unity Desktop (`.exe`) and Web (Three.js).
- [unity-model-lod-inventory.md](../../metro-unity-assets/references/unity-model-lod-inventory.md) — Unity independent tier (`Low`/`Balanced`/`High`) triangle inventory across rigid prefabs, procedural probes, train formations, and passengers.

## Long tunnel erase interaction

Web, Windows i7-14700KF, headless Chromium with SwiftShader, 1400 × 900 browser window, default graphics settings, paused simulation. The fixture is one isolated 128 m × 3 m circular tunnel on level −10 m, viewed from above with ground hidden. Send real pointer move, press, and release events to the roof at world `(72, 1.5, −5)`, then undo and repeat five times. The CPU column times the first nonempty `setModulePreview` call each cycle. The input columns time input dispatch on the canvas through the second animation-frame callback and include the cold trial. They do not measure display or GPU completion.

| Metric | Median | Cold trial |
|---|---:|---:|
| Removal-highlight CPU | 0.4 ms | 1.0 ms |
| Hover to second animation frame | 195.2 ms | 643.4 ms |
| Delete release to second animation frame | 488.1 ms | 238.6 ms |

The erase preview draws the placed casing bounds with a single box. It neither builds the interior and track mesh nor edits the document. The prior preview path rebuilt and batched the full tunnel model on hover and took 96.2 ms median inside `setModulePreview` (122.6 ms to the second animation frame). Release still performs a structural rail edit. Keep the Web timing separate from Unity, which also uses a bounds highlight for round tunnels. Raw trials and the CDP harness are under `.preview/perf/tunnel-delete/` (`before.json`, `after.json`, `measure.mjs`).

## Train Studio real-time shadows toggle

Web Train Studio (`http://127.0.0.1:5175/trains.html`, default Type A 3-car consist, High detail, `1,032,730` tris, `3,690` meshes), Windows i7-14700KF, RTX 4080 SUPER, Chrome ANGLE/D3D11, `1440 × 900`. Timing boundary: `#chk-shadows` click through first `requestAnimationFrame` callback.

| Metric | Before | After |
|---|---:|---:|
| First toggle OFF (`#chk-shadows`) | **8,757.6 ms** (`30` shaders, `15` links, `8,710.1 ms` `getProgramInfoLog`) | **20.9 ms** (`0` shaders, `0` links, `0.0 ms` `getProgramInfoLog`) |
| Subsequent toggle ON / OFF | 9.6–32.4 ms (`4` shaders / `2` links on first ON) | **20.1–20.4 ms** (`0` shaders, `0` links) |
| Idle draw calls (`drawElements` / frame, shadows ON) | 11,582 (`4` shadow passes/frame) | **3,823** (`0` redundant shadow passes) |

Root causes fixed in `model/src/trains/viewer.js` and `model/src/trains/main.js`: (1) `setShadowsEnabled` previously flipped `renderer.shadowMap.enabled` and `light.castShadow` (changing Three.js shader cache keys and synchronously compiling 15 uncached PBR + `RectAreaLight` programs on D3D11 FXC) and set `material.needsUpdate = true` across all 3,690 meshes — now keeps `shadowMap.enabled`/`castShadow` on and toggles `light.shadow.intensity` (`1.0`/`0.0`) with zero shader recompiles (and primes uninitialized depth maps once on cold `?shadows=0` loads); (2) `renderer.shadowMap.autoUpdate` is now `false`, re-rendering shadow maps only when `markShadowsDirty()` fires (frustum/sun/preset/cutaway/guide/offset changes, PSD changes, door pose changes, and active Station Run driver motion). Verified `0` changed pixels between `ON1` and `ON2` and clean shadow removal (`39,851 / 57,600` pixels changed in `interior`, `6,739 / 57,600` at `cab-nose`).

## Large-area thin roof drag (Web & Unity)

Web (Node 24.15.0 headless benchmark on `tianhe-station.json`, 146,940 cells, 77,418 modules, dense region centred at `(69, -51, z = 0)`, High detail, warm caches). Comparing `checkBlockCells` vs `checkModulePlacements` and `instanceRoofPreview` for `30×30`, `60×60`, and `100×100` (`plateSnap: 'lower'`) thin roof drags:

| Drag area | `block` check | `roof` check before → after | `instanceRoofPreview` before → after | Preview tris (10k, High) |
|---|---:|---:|---:|---:|
| 30×30 (900) | 0.4 ms | 19.9 ms → **0.6 ms** (**33×**) | 5.6 ms → **1.1 ms** | — |
| 60×60 (3,600) | 1.6 ms | 48.6 ms → **2.2 ms** (**22×**) | 2.1 ms → **1.7 ms** | — |
| 100×100 (10,000) | 4.0 ms | 81.6 ms → **2.7 ms** (**30×**) | 8.8 ms → **1.2 ms** (**7.3×**) | 4,760,000 → **120,000** (**40×**) |

Root causes fixed on Web: (1) `RoofModel.ts` skipped sub-centimetre `DisplayFrameHardware` screws/grooves when `ctx.preview && !mod.cfg.variant` (476 → 12 tris/tile, 4 → 1 mesh per spatial bucket), and `roofPreview.ts` replaced per-tile `Matrix4.clone()` with flat coordinate offsets; (2) `TileEquipmentTool.ts` throttles large roof drags (`count > 64`) via `deferPreview` (50 ms cadence matching `BlockTool`) and builds thin-roof preview candidates directly without per-tile `createModule`; (3) `sim/placement.ts` `checkThinRoofBatch` (used by `build/validation.ts` `checkModulePlacements`) queries `collisionCandidates` once for the drag's bounding box and checks solid cells via `solidCellKeySet` (`O(1)` integer `packKey` lookup) with `placementColliders` fallback only on overlapping cells (`0` mismatches on 900 dense Tianhe tiles); (4) `moduleGhostKey.ts` and `GhostSystem.ts` replaced per-tile `JSON.stringify` with direct field comparisons and an FNV-1a batch key + deduplicated `levelZs`.

Root causes fixed on Unity (`StationRoofTool.cs`, `StationEditPlanning.cs`, `StationPlacementPreview.cs`): (1) `StationPlacementPreview.ShowModules` now batches multi-tile thin-roof previews into the retained dynamic `surfaceFillBatch`/`surfaceRefusedBatch` meshes (1 draw call each, zero per-tile prefab `GameObject` instantiation/destruction) with an FNV-1a batch key; (2) `StationRoofTool` caches `RoofAt` per `StationIndex` via `ConditionalWeakTable` (replacing the `O(N × M)` full-module scan), caches unchanged drag aims, caps `Cells` at `MaxDragCells + 1`, and routes multi-tile thin-roof adds through `StationModulePlacement.PlanThinRoofBatch` (single `CollectCandidateCollidersForBounds` pass + `O(1)` solid/track checks + running `nextSuffix`).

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

## Unity PSD cover placement on Tianhe Park and Zoo

Unity 6000.6.8f1 EditMode (`-nographics`, `StationPsdEndSnapTests.ResolveCoverPlacementMatchesPerTileResolveOnTianheAndZoo`), Windows i7-14700KF. Fixtures: `zoo.metro.json` (`edge-track-1-left-1`, `w = 99`, unbatched covers) and `tianhe.metro.json` (`edge-track-53-left`, `w = 173`, batched `1,291` remaining covers and unbatched `0` remaining covers), resolving the full row via `StationPsdEndRules.ResolveCoverPlacement`, rendering the hover ghost via `StationPlacementPreview.ShowModules`, and committing all covers in one `StationEditSession.TryApplyCells` patch.

| Metric | Before | After |
|---|---:|---:|
| `tianhe` (`w = 173`, batched) `ResolveCoverPlacement` | 1,276.30 ms | **14.47 ms** (**88× faster**) |
| `tianhe` (`w = 173`, unbatched) `ResolveCoverPlacement` (cold / warm) | 957.76 ms | **8.39 ms / 8.62 ms** (**114× faster**) |
| `zoo` (`w = 99`, unbatched) `ResolveCoverPlacement` (cold / warm) | 119.86 ms | **46.72 ms / 16.61 ms** (**7.2× faster** warm) |
| `tianhe` `ShowModules` (173 ghosts) / `TryApplyCells` commit | — / 37.21 ms | **16.50–25.19 ms** / **45.35–60.54 ms** (0 fallbacks) |
| `zoo` `ShowModules` (99 ghosts) / `TryApplyCells` commit (first test, cold JIT) | — / 127.38 ms | **13.52 ms** / **131.52 ms** (0 fallbacks) |

Root causes fixed: (1) `StationModulePlacement.Support`, `CeilingSupport`, and `NextExitName` (`StationEditPlanning.cs`) plus `StationPsdEndRules.TrySnap` and `TrySnapCover` (`StationPsdEndRules.cs`) scanned all `index.Document.Modules` (77,417 modules on `tianhe`, ~13.4M iterations per 173-tile hover/click) — now iterate `index.ModulesOfType(...)`; (2) `StationPsdEndRules.ResolveCoverPlacement` called `StationModulePlacement.Resolve` (full `CollectColliders` scan) and `AlreadyCovered` (full `psd-end` scan) per tile (`O(W × M)`) — now pre-indexes existing covers for the support in a `HashSet<(int X, int Y, int Z)>`, runs `StationModulePlacement.CollectCandidateCollidersForBounds` once for the run's bounding box (filtering outdoor surfaces, other `psd-end` covers, distant coarse-bounded modules, and `TryClearance` boxes outside `runBounds`), and validates each tile with `ResolveWithPrefilteredColliders` (`O(M + W)`). Note: `StationPointerRouter.Place` calls `ResolveCoverPlacement` again on click, so cutting it from 1,276 ms to 8–14 ms eliminates both hover and commit lag. Marking `psd-end` covers (`variant == "cover"`) sim-inert in `StationEditClassifier.IsSimInertDecorModule`, `StationWalkGraphBuilder`, and `StationWalkGraphWorkspace` (matching Web) further cut `tianhe` commit time from `41.4–44.3 ms` to **`18.7–30.4 ms`** (`resolve` `6.89 ms` + `commit` `18.73 ms` on `tianhe-unbatched`, 0 fallbacks). Raw logs live in `.preview/unity/psd-cover-perf-before/`, `.preview/unity/psd-cover-perf-after3/`, and `.preview/unity/psd-cover-sim-inert/`.

Web (Node 24.15.0 headless sim benchmark on the same `tianhe` `w = 173` and `zoo` `w = 99` fixtures): `buildPsdEndCoverModules` dropped from `189.6 ms` to **`6.8 ms`** on `tianhe` (`10.1 ms` → **`2.5 ms`** on `zoo`), `placeModule` array append dropped from `50.1 ms` to **`0.3 ms`** on `tianhe` (`0.8 ms` → **`0.0 ms`** on `zoo`), `equipmentReason` on click stayed **`3.2 ms`** (`tianhe`) / **`1.9 ms`** (`zoo`), and treating `psd-end` covers (`cfg.variant === 'cover'`) as sim-inert (`decorInert.ts` + `station.ts`) replaced the **`2,223.7 ms`** `buildGraph` rebuild on `tianhe` with a **`45.3 ms`** `isCosmeticStationEdit` check (`inert: true`, `cosmetic: true`).

## Unity rotated Tianhe Park editing (`29°` Ln13 / `81,044` plan cells)

.NET 10 Release CPU harness linking Unity `CheckCore` + `CheckUnity` assemblies on Windows i7-14700KF. Fixture: rotated Tianhe Park save (`天河公园.metro.json`, `143,326` cells including **`81,044` with `plan` geometry** at `axis = 29°` and `327` with `patches`, `78,210` modules, active level `-5 m`, build axis `29°`), probing hover planning and structural commits (`bench @ 29°`, `block @ 29°`, `delete floor @ 29°`) at interior cell `(35, -106, -5)`.

| Operation | Before | After |
|---|---:|---:|
| Hover: Wall tool (`StationManualWall.Plan` 1 col, warm) | 50.8 ms | **0.4 ms** (**127×**) |
| Hover: Block tool (`PlanAddCells` 1 cell @ 29°, warm) | 7.0 ms | **0.1 ms** (**70×**) |
| Hover: Delete tool (`PlanRemoveCells` 1 floor, warm) | 1.0 ms | **0.0 ms** |
| Hover: Equipment resolve (`bench @ 29°`, warm) | 20.1 ms | **2.5 ms** (**8×**) |
| Commit: Place 1 bench @ 29° (total CPU: `TryApplyModule` + `PlanIndex` + `Directions` + `CellMeshWorkspace` + `SimSession`) | **1,514 ms** (`reason=oriented-plan`) | **44.1 ms** (`reason=incremental`, **34×**) |
| ├─ `nextIndex.PlanIndex` / `nextIndex.Directions` | 122.5 ms / 9.3 ms | **0.0 ms** / **0.0 ms** |
| ├─ `CellMeshWorkspace.StageDocumentDelta` (`0` chunks) | 506.6 ms | **6.1 ms** |
| └─ `SimSession.StageCellDelta` | 867.7 ms | **28.8 ms** |
| Commit: Place 1 block @ 29° (total CPU, warm mesh) | **1,600 ms** (`reason=oriented-plan`) | **50.7 ms** (`reason=incremental`, **32×**) |
| ├─ `nextIndex.PlanIndex` / `nextIndex.Directions` | 106.6 ms / 9.1 ms | **0.0 ms** / **0.0 ms** |
| ├─ `CellMeshWorkspace.StageDocumentDelta` (`3` chunks, warm) | 428.5 ms | **31.0 ms** |
| └─ `SimSession.StageCellDelta` | 1,049.7 ms | **12.9 ms** |
| Commit: Delete 1 floor cell @ 29° (total CPU) | **1,308 ms** (`reason=oriented-plan`) | **41.4 ms** (`reason=incremental`, **32×**) |
| ├─ `nextIndex.PlanIndex` | 93.4 ms | **0.0 ms** |
| ├─ `CellMeshWorkspace.StageDocumentDelta` (`3` chunks) | 355.1 ms | **30.6 ms** |
| └─ `SimSession.StageCellDelta` | 858.8 ms | **9.2 ms** |

Root causes fixed: (1) `StationSimulationSession.StageCellDelta` previously aborted incremental walk-graph staging whenever `walkWorkspace.HasPlanCells` or any delta cell/module was oriented (`reason=oriented-plan`, forcing a full 148k-node walk-graph + sparse-topology rebuild on every click) — now `SimPlanIndex` (`StationBlockPlans.cs`) uses 64-shard copy-on-write `ApplyDelta` (zero-alloc reuse when no plan cells change), `StationWalkGraphWorkspace.StageCellDelta` preserves `Axis`/`Plan`/`Patches` in `StoredCell`, evaluates centroids + plan-above occlusion in `EvaluateWalkableHalf`, expands planar dirty/split/touched neighborhoods for plan cells and old neighbors, updates rotated glass ramp walls incrementally, and uses `NodeShards` directly instead of a flat `planNodeByKey` copy (verified 100% node/edge/area parity across all 3 edits on `天河公园.metro.json` and in `StationCustomOrientationTests.IncrementalEditsOnRotatedStationMatchFreshWalkGraphPlanIndexAndCellMesh`); (2) `StationCellMeshWorkspace.StageDocumentDelta` unconditionally called `RebuildPlanIndices()` (`MeshPlanIndex.Build` over all 143k cells) on every edit even when 0 cells changed — now `MeshPlanIndex` (`StationCellMesher.cs`) supports O(1) `Upsert`/`Remove` with refcounted `planChunkCounts` and lightweight `WithOverlay` for clipped ground fillers, `StationCellMeshWorkspace` updates `stationPlanIndex` + `groundPlanKeys` incrementally inside `SetAuthoredCellInternal`/`RemoveAuthoredCellInternal`, skips `BuildClippedGround` unless grade cells/tracks/ground window changed, tightens `xyRadius` to `3` only near plan cells, adds a 4-neighbor interior occlusion fast path in `EmitPlanCell` (`PlanFaceOptions.SkipSides`), caches `isSolidFn` + scratch lists, and checks `IsPassSolid` before `IsSuspended` in `ChunkBuilder.IsSolid` (stopping empty-air `PlanTopAo` probes from polluting `suspendedCache`); (3) `StationPlanIndex` (`StationCellPlans.cs`) is now 64-shard copy-on-write with refcounted `levelPlanCounts`, updated incrementally on `StationIndex.TryCreateIncremental` (reused by reference on module-only edits), and `StationIndex.Directions` is maintained incrementally via `int[90] axisCounts`; (4) `StationManualWall.Plan` probes walls in a tight `±10` XY box around the stroke instead of cloning all ~50k wall cells across 143k cells, `StationCellPlans.JoinBlockPlans` probes `index.GetCell` inside `zBounds`, `LevelHasPlanCells` reads O(1) `PlanCountOnLevel`, `EvaluatePolygonOuterEdges` early-returns when no `auto-floor` exists on the level, and `StationCellTool` queries `worldRef.TryGetAutoFloorsAt`.

Web (Node 24.15.0 headless Three.js + sim harness on the same rotated `天河公园.metro.json` fixture, `145,764` cells including `81,044` `plan` cells and `327` `patches`, `78,126` modules, Windows i7-14700KF, probing `(35, -106, -5)` at `29°`):

| Operation | Before | After |
|---|---:|---:|
| Hover: Wall tool (`manualWallPreview` + `setGhost`, 1 col @ 29°, warm) | 49.6 ms | **0.6 ms** (`0.25` + `0.37 ms`, **80×**) |
| Hover: Block tool (`checkBlockCells` + `setGhost`, 1 cell @ 29°, warm) | 49.3 ms | **0.2 ms** (`0.01` + `0.17 ms`, **274×**) |
| Hover: Delete tool (`eraseSelection` + `setGhost`, 1 floor @ 29°, warm) | 0.3 ms | **0.3 ms** |
| Hover: Equipment resolve (`bench @ 29°`, warm) | 0.1 ms | **0.05 ms** |
| Main-thread commit: Place 1 `bench @ 29°` | 5.1 ms (`dirs`) | **1.8 ms** |
| Main-thread commit: Place 1 `block @ 29°` (`contact` + `dirs` + `planIdx` + `chunkPrep` + `chunkMesh`) | 293.9 ms | **62.1 ms** (`planIdx` `76.9 → 2.6 ms`, `chunkPrep` `36.2 → 8.8 ms`, `chunkMesh` `148.9 → 44.0 ms`, **4.7×**) |
| Main-thread commit: Delete 1 floor cell @ `29°` (`removeFloor` / commit) | 28.2 ms / 298.7 ms | **19.1 ms** / **86.8 ms** (`planIdx` `76.3 → 3.1 ms`, `chunkMesh` `162.2 → 43.0 ms`, **3.4×**) |
| Worker: `isCosmeticStationEdit` (`bench @ 29°`) | 58.4 ms | **0.8 ms** (**73×**) |
| Worker: `stationStaff` (unrelated edit skip / full rebuild) | 655.5 ms | **0.9–1.6 ms** (skip) / **~215 ms** (full) |
| Worker: `World.rebuild()` + `staff` (3 edits) / Cold `World` init | 2,739–2,916 ms / 3,970 ms | **993–1,075 ms** / **2,147 ms** (**2.7–2.9×**) |

Root causes fixed on Web: (1) `sim/blockPlans.ts` upgraded `PlanIndex` to a 64-shard copy-on-write spatial index (`applyPlanIndexDelta` via `diffCellArrays`, bit-mixed `planShardOf`, refcounted `planChunks`, `hasPlansOnLevel(z)`, `overlayPlanIndex`, and `registerDocumentCache` cleanup), backed `plannedCells` directly on `stationPlanIndex().planByKey`, and routed `joinBlockPlans` through `solidCellsInBounds` (`sim/solidCellIndex.ts`, itself incrementally updated via COW chunk buckets); (2) `sim/buildDirections.ts` caches incremental `Int32Array(90)` axis counts for cells and modules; (3) `build/model/ManualWall.ts` probes existing walls inside a `±10` XY box around the stroke via `solidCellsInBounds` and exports `manualWallPreview` so `WallTool.ts` avoids cloning all 145k cells into a `Set` per hover, while `GhostSystem.ts` uses `overlayPlanIndex` instead of rebuilding `buildPlanIndex` over the entire station on hover, and `build/model/{Cells,Floors}.ts` eliminate 145k/78k string-key scans in `addCells`, `removeCells`, `removeFloor`, and `outerAutoFloorEdges`; (4) `render/scene/systems/ChunkSystem.ts` reuses incremental `stationPlanIndex` + `overlayPlanIndex` for clipped ground, limits grade `gBand` dirtying to `z ∈ [-1, 2]` (widening local halo to `±3` near plan cells), and `render/chunkMesher.ts` + `planFaces.ts` add the 4-neighbor same-axis interior occlusion fast path (`skipSides`), early-skip empty `gatherPolysInBox` probes, and check `isSolid` before `planByKey` in `solidAtWorld`; (5) `sim/ground.ts` reuses `lastGeneratedTail` across non-grade edits and `sim/contactFinishes.ts` uses `solidCellsInBounds` on incremental edits; (6) `sim/cosmeticEdit.ts` + `decorInert.ts` replace full-array `JSON.stringify` with reference/prefix-suffix checks, `sim/placement.ts` adds a dedicated `staffBodyCache` skipping 70k `lawn`/`sidewalk` tiles, `sim/stationStaff.ts` + `sim/worker.ts` add `staffAffectedByEdit` skip gating, `sim/station.ts` `buildGraph` uses `overlayPlanIndex`, numeric `packHalfKey`, dense per-`z` `Int32Array` node grids, flat typed-array edge buffers, per-`z` wall-proximity bitmaps, and a 4-neighbor same-axis interior `plan` fast path (verified 0 edge diffs across all `161,257` shipped Tianhe and `147,964` rotated Tianhe nodes), and `sim/sparseGraph.ts` replaces per-node `outEdges` object arrays with reusable typed-array insertion sort. Parity pinned in `game/test/custom-orientation.test.mjs`.

## Unity Tianhe Park player-session benchmark (Desktop `.exe`)

Unity 6000.6.12f1 Windows Standalone (`StationDesigner.exe`, IL2CPP, Direct3D12, NVIDIA GeForce RTX 4080 SUPER, Intel Core i7-14700KF, `1600×900`, Quality `PC`, `-metroSessionDemo tianhe -metroSessionWaves 4`). Fixture: shipped `tianhe` (146,940 cells, 77,418 modules). Timing boundaries: **Host Present** = native C# `StationGameHost.BrowserCommand` entry → `WaitForEndOfFrame` after URP render; **E2E Present** = WebView2 pointer release → first presented Unity frame. Raw captures live in `.preview/perf/tianhe-session/` (`baseline.json`, `phase4b.json`, `refresh-b08858a8.json`, `default-latest.json`, `extended-latest.json`).

| Metric | Baseline (before Plan 43) | Plan 43 Phase 4b | **Current (`43f817fd5`, IL2CPP, `Unity 6000.6.12f1`, 6 scen., 20-click, 200 m line)** |
|---|---:|---:|---:|
| Overall commits (misses / fallbacks) | 40 (45 / 0) | 135 (7 / 0) | **117 (7 / 0)** |
| **E2E WebView2 Present P50 / P95** | 982.8 / 2,587.9 ms | 31.0 / 117.0 ms | **29.6 / 88.8 ms** (**≤ 500 ms target met**) |
| **Host Present P50 / P95** | — | 19.9 / 98.5 ms | **22.2 / 75.8 ms** (**≤ 200 ms target met**) |
| **10 Hz rapid bursts committed / intended** | 17 / 130 | 271 / 320 | **255 / 300** (`tv` **15.0 ms**, `bench` **20.2 ms**, `rush-bench` **24.1 ms**, `ctrl-z` **13.7 ms** P50) |
| `live-rush-build` Host / E2E Present P50 / Max | — | 15.3 / 51.9 ms · 21.1 / 55.8 ms | **23.6 / 53.0 ms** · **29.9 / 57.7 ms** |
| `zone-map` Host Present P50 / Max · Hover P50 / Max | — | 50.7 / 52.8 ms · 1.0 / 2.1 ms | **52.9 / 55.2 ms** · **0.7 / 4.8 ms** (Avg **91.1 FPS**) |
| `preview-pan-drag` WASD preview/drag 1% Low FPS (17–200 m travel) | — | 33.3–160.0 FPS on 8/10 sessions | **30.6–259.0 FPS** on 10/10 sessions (`block-delete` **259.0 FPS**, `block-build` **246.3 FPS**, `zone-paint` **213.7 FPS**, `block` **97.8 FPS**, `street-lamp` **87.0 FPS**, `roof-truss` **81.4 FPS**, `bench` **79.8 FPS**; `continuous-200m-line-7m-bench` **544.2 FPS avg / 1.6 ms P50 / 2.4 ms P95 / 63.2 FPS 1% low**) |
| Scenario 1% Low FPS | 5.6–9.0 FPS | 0.7–13.4 FPS | **2.0–25.5 FPS** (Windows Standalone **IL2CPP** + incremental GC; raw report `.preview/perf/tianhe-session/default-latest.json`) |
| Soak `Materials` / Total Mem delta (4 waves + cleanup) | +42 (5,480 → 5,522) | +48 (6,384 → 6,432) | **+2**, Total Mem **−449.1 MB** (drift `0.91×`, slope `+0.34 ms/wave`, no leak/slowdown) |

## Night, 3D backdrop, time-scrub, brushes & LOD-switch benchmark (Tianhe Park — Web & Unity Desktop)

Hardware GPU (`RTX 4080 SUPER` / `i7-14700KF`, `Unity 6000.6.12f1` IL2CPP built `2026-12-29 22:02` at `43f817fd5`) comparing the 7 extended parity scenarios across **Web (Three.js)** (`node tools/bench-night-backdrop.mjs`, Tianhe `high`; note: `43f817fd5` full-run timed out on `CDP Runtime.evaluate`, so Web column retains the `1cbf6c0c` split captures under `.preview/perf/night-backdrop/tianhe-high-{test-st,part2,lod}.json`) and **Unity Desktop (`.exe`)** (`43f817fd5`, `StationDesigner.exe -metroSessionDemo tianhe -metroSessionScenarios extended`, `.preview/perf/tianhe-session/extended-latest.json`).

| Scenario / Metric | Web (Three.js, `high`, `1cbf6c0c`) | Unity Desktop (`.exe`, `PC`, `43f817fd5`) |
| --- | ---: | ---: |
| **Cold boot / Initial Tianhe open** (`start-flythrough`) | `1,884.8 ms` / `15,820.4 ms` | `2,267.2 ms` / `10,245.2 ms` |
| `start-flythrough` shots `0 m` / `-5 m` / `-10 m` Avg FPS (cut ms) | `6.56 (16,542.6 ms; max 1,816.5 ms)` / `21.22 (532.1 ms)` / `16.34 (643.0 ms)` | `40.7 (38.9 ms)` / `93.1 (29.3 ms)` / `150.9 (24.9 ms)` |
| `backdrop-orbit` (`21:30` Hide UI) `cbd` / `apartments` / `trees` Avg (1% Low) FPS | `2.06 (0.07; p50 87.7 / max 13,961 ms cold)` / `11.81 (10.28)` / `12.00 (10.76)` (`75.8M` tris) | `70.9 (34.5)` / `90.0 (54.6)` / `102.2 (60.1)` |
| `hideUi-on-cbd` cold / `apartments` / `trees` / post-edit `frontage` rebuild | `4,241.5` / `230.4` / `282.8` / `3,135.3 ms` (`frontageSignature` cache) | `209.0` / `19.0` / `15.2` / `62.4 ms` |
| `frontage-pre-hideui` / `frontage-live-hideui` bench commit | `374.3 ms` / `318.4 ms` | `56.9 ms` Host P50 (`59.7 ms` E2E; max `63.7 ms`) |
| `time-scrub` (`16:30→20:30` paused / `24h` paused / `16:30→20:30` `1×`) Avg (1% Low) FPS | `4.30 (0.31)` / `20.31 (5.12)` / `8.64 (5.00)` | `39.0 (14.5)` / `50.6 (28.3)` / `55.2 (41.9)` |
| `night-rush-edit` (`21:30` `1×`) street-lamp commit / undo P50 | `310.3 ms` / `229.6 ms` | `64.8 ms` Host Present (`24/24` 10 Hz bursts, `0` dropped; `night-10hz-street-lamp` `66.0 ms`, `concourse-bench` `75.6 ms` P50) / `75.9 ms` E2E P50 |
| `outdoor-brushes` `tree-forest` / `lawn-meadow` / `sidewalk` drag commit | `278.6` / `306.2` / `294.1 ms` (undo `195.8–366.3 ms`) | `55.5 ms` Host P50 / `62.4 ms` E2E P50 (max `85.4 ms`, `6/6` 0 FB) |
| `floors-commit` (`edit.floors` shifting `2F` `z=5→6`, changing `1F` height `5→6 m`) | `3,115.3 ms` (undo `2,888.7 ms`; after `floorsOnlyKeepIds` retention) | `5,169.0 ms` Host / `5,256.5 ms` Host undo (`5,708.0 ms` E2E) |
| `lod-switch` (`high → balanced → low → high`) switch latency / leak delta | `4.0–18.0 s` (cold-isolated run) / `+399.9 MB` heap | `305.6–396.3 ms` (cold `high` `125.2 ms`) / `−236.7 MB` (`37,721` meshes steady, no leak) |

P0 freeze root causes fixed: (1) **Web `ModuleSystem.ts`** replaced O(N²) `moduleMeshes.remove(child)` loops (`~28.7 s` on Tianhe) with O(N) bulk clear / single-pass compaction, guarded `mod.cfg?.variant` in `surfaceBatches.ts`, and cached `solid`/`voidGround` cell sets independently of module edits in `sim/blockIndex.ts` (`lawn` `45.6 s → 223.9 ms`, `sidewalk` `28.7 s + crash → 231.9 ms`); (2) **Web `RoomNightLights.ts` + `SceneRenderer.ts` + `CityBlocks.ts` + `CctvMonitorSystem.ts`** halved dynamic night light pools (`12→6` street `PointLight`, `8→4` wall `SpotLight`), gated light re-clustering on lighting-module signature, enabled `KHR_parallel_shader_compile` (`compileAsync`) for trains across all stations and quality tiers, added non-blocking `KHR_parallel_shader_compile` offscreen-RT pre-compilation (`precompileCaptureView()` / `pollPendingPrograms()` / `invalidateCompiledPrograms()`) in `CctvMonitorSystem` to eliminate synchronous `gl.getProgramInfoLog()` stalls when CCTV monitors enter the 42 m frustum (`zoo / night / low` `46.52 → 59.49 FPS`, 1% low `1.98 → 25.35 FPS` **12.8×**, worst `5,033 → 103.4 ms` **48.7×**; `zoo / explode / low` 1% low `10.50 → 36.95 FPS`, worst `1,012 → 90.9 ms`), and preserved shared architectural geometries + skipped metadata-only frontage rebuilds; (3) **Unity `StationWorldView.cs` + `StationLoadCoordinator.cs` + `StationCellView.cs`** classified `Floors` edits as `Cosmetic` for simulation (`simFb: ""`) and retained the world locally whenever `Floors` changes do not alter occupied `Band(z)` / `BandHeight(z)`; (4) **Unity `StationSkySystem.cs` + `StationCityBlocks.cs` + `StationSessionBenchmark.cs`** parallelized `CreateSkyCubemap()` at `256 px` across 6 threads (`hideUi-on-cbd` `413.5 → 219.7 ms`), skipped metadata-only frontage rebuilds and retained shared meshes across style switches (`hideUi-on-apartments/trees` `14.8/14.0 ms`), and dispatched mutating `edit.*` benchmark commands via `host.BrowserCommand` so WebView2 revisions stay in sync (`frontage-pre-hideui-bench` E2E `1,357.5 → 68.6 ms`, `night-10hz-street-lamp` `1/12 → 12/12` committed, `0` dropped).

Root causes fixed in Plan 43 Phases 1–4b:
- **Phase 1**: (1) `StationPointerRouter` tracks `activePressRevision` so `stale-revision` only cancels mid-gesture `pointer.up` mutations instead of dropping fresh `pointer.down`/`pointer.move` events; (2) `game/src/unity-ui/main.tsx` omits strict `expectedRevision` on `edit.undo`/`edit.redo`, stops triggering `stationBridge.resync()` on transient `pointer.*` `stale-revision` rejects, and parses incoming Unity → WebView2 JSON **once** instead of 6×; (3) `game/src/unity-ui/stationBridge.ts` coalesces concurrent `resync()` calls, settles `activeQueuedLoad` on no-op `station.resync` commits (`next === before`), and cancels superseded queued `station.resync` entries on `stationEpoch` changes; (4) `StationDesktopUiPresenter` + `tools/unity-editor-ui/Program.cs` frame single-line bridge replies with raw `B<json>`, prioritize `mouse`/`key` input ahead of bridge replies, and stop calling `notifyDirty()` on non-DOM messages.
- **Phase 2**: (1) `StationMonitorCctvArtwork.Reconcile` gated on `cctv`/`monitor`/`LevelBase`/`StoreyHeight`/`Floors` deltas with static `Color32[]` HUD scratch buffers and static glyph tables; (2) `StationSessionDocument.Modules` replaced by 256-entry paged copy-on-write `StationModuleFactList` + O(1) indexed `metal-detector` check; (3) `StationRoutePlanner` 7 search buffers made lazy and reused across incremental edits (`AdoptScratchBuffers`), and `walkScratchPool` preallocated on load on desktop (`!UNITY_WEBGL`); (4) `StationStaffPlanner` switched `document.Cells` loops to `foreach` and replaced `StationCellEditWorld.Build(index)` with a lazy `track`/`lift` ground-hole check, while `StationStaffRenderer` preserves `StagedStaffSkip` across graph swaps and diffs/reuses unchanged `StaffActor` rigs in `SetRoster`; (5) `StationBulbLights`, `StationSurfaceLights`, and `StationFixtureReflections` gated on relevant `ModulesOfType` + `Document.Cells` references with persistent `Texture2D` + scratch buffer reuse; (6) `StationVisibilityPalette.PruneDeadSources()` evicts destroyed source material clones on `Apply()`, and `StationOverlayViews` reuses fixed zone-tint materials on `OverlayState.SharedZoneMaterials`.
- **Phase 3**: (1) Passed `world?.Index` through `StationRailSignalArtwork.Apply` → `StationTvSchedule.TryNearestTrain` → `StationTvSchedule.Anchors` to eliminate unindexed 77k-module scans during `CommitLocalWorld`; (2) Backed `StationZoneWorld.Build(StationIndex)` directly by `StationIndex` with lazy module ground holes, cached `StationZoneSurfaceLiftIndex.Build(index)` by `(sidewalk, lawn, road)` references + `Z` bucketing, and chunked `CachedZoneBand` (32×32 indexed quads) with incremental `PendingZoneUpdates` for zone-only edits; (3) Bounded `exitChanged` thinning in `StationCellMeshWorkspace` to exit AABB and skipped `exit-virtual`/`doorway`; (4) Replaced `AutoWallSync.FloodBox` `HashSet` with `[ThreadStatic]` pooled flat `FloodMask` bitmap + stack, and made `StationScenePicker.ApplyLocalCommit` incremental (`TryApplyIncrementalSpatialDelta`); (5) Cached `ModuleFacts[]` by `Document.ModulePages` in `StationPlacementPreview` and `OpeningModuleViews`, replaced 6× `FindAnyObjectByType<StationGameHost>()` with `ResolveActive()`, and expanded `IsCoarseBoundedType` in `CollectColliders`.
- **Phase 4 / 4b**: (1) Routed `StationWorldView.TryGetModuleRecord` through O(1) `index.TryGetModule` instead of rebuilding a 77k-entry `modulesById` dictionary after `CommitLocalWorld`; (2) Passed `StationIndex` into `StationTvSchedule.Select` and `StationClockArtwork.CountdownSecondsAt`, and deferred uncached PlayMode TV plate paints from `StationDisplayTvArtwork.Bind` to budgeted `Advance()` frames (`burst-10hz-tv` 52.6 → **8.6 ms P50**); (3) Skipped `StationCellMeshWorkspace.NoteDirtyCoord` on zone/room-only cell edits and pooled chunk band scratch lists (`zone-map` Max 125.5 → **52.8 ms**, `click-drag-wasd-pan-zone-paint` 66.7 → **136.2 FPS 1% low**); (4) Raised desktop `StationWalkGraphScratchPool` headroom to `+4096` nodes and switched `EnsurePassagesWritable`/`EnsureFixturesWritable` to copy-on-write per-coord list cloning; (5) Gated `PassengerSupportResolver.WithDocument` on `ReferenceEquals` across the 9 support module types (`track`, `exit`, `stair`, `escalator`, `walkway`, `lift`, `sidewalk`, `lawn`, `road`) and iterated indexed buckets instead of all 77k `document.Modules`, cutting `CommitLocalWorld` allocations by **−93.3%** (165.0 → **11.1 MB**) and total commit allocations by **−55.4%** (733.8 → **327.5 MB**). Remaining full-scenario 1% low ceiling is Mono Boehm Gen2 GC pauses (~473–608 ms on 1.1 GB heap; future lever: IL2CPP build A/B).

## Hide UI backgrounds on Tanwei

Run `node --test --test-name-pattern="Tanwei backdrop detail" game/test/sky.test.mjs`.
The test switches High → Balanced → Low → High on the same document. It counts indexed
triangles across all district instances and the station frontage before camera culling.
These base totals include repeated placements of shared meshes and exclude station
models and camera-dependent close replacements. The apron keeps its index count
when the renderer collapses hidden proxy triangles.
With Hide UI on Web Tanwei, place the perspective camera at `(-48,-15,16)`
aimed at `(-62,-44,2)` in a 1400 × 820 browser window. Switch the model
detail from High to Balanced to Low. Sum each background InstancedMesh's
triangle count times its active instance count after the close-range and
view checks. Before the Guangzhou lot mix, the extra vegetation and benches contributed 638,175 / 206,645 /
19,960 triangles for forest and 667,621 / 239,320 / 14,584 for each of CBD
and apartments with the opposite street trees, lawns and storefront planting.

| Style | High | Balanced | Low |
| --- | ---: | ---: | ---: |
| CBD | 515,478 | 250,922 | 48,116 |
| Apartments | 472,468 | 242,914 | 46,352 |
| Forest | 461,432 | 319,920 | 129,786 |

Both renderers use `tools/city-blocks.mjs` to define the urban tiers in
`SkyPanoramas/CityBlocks.json`. Keep the seeded lots and road joins stable.
Forest tiers vary crown geometry and the distant canopy grid while keeping trunks
fixed. Only the active tier builds meshes. Unity checks tier changes and frontage replacement
in `HideUiPanoramaSwitchesDetailWithoutMovingTheCity`.

## Per-model geometry detail inventory (Web Three.js)

### Cross-platform triangle reduction screen (377bc118a, preview only)

Of 3,087 model-tier entries, 1,853 exceeded 1,000 triangles (820 High, 692 Balanced, 341 Low). Compare each with its own tier. Of these, 1,722 had a candidate within the sampled 1% limit, 82 had no qualifying trial and 49 yielded no smaller mesh. Counts below include unchanged entries. Tiers, shared modules, formations and implementations overlap. Do not sum these as a scene budget or infer frame times.

| Library | Eligible | Candidates | Original triangles | Trial triangles | Reduction |
| --- | ---: | ---: | ---: | ---: | ---: |
| Unity rigid prefabs and procedural probes | 378 | 354 | 1,986,987 | 1,572,611 | 20.85% |
| Web catalogue including counter widths | 242 | 195 | 1,509,050 | 1,235,226 | 18.15% |
| Web road vehicles, grass, rail, platform and Studio PSD probes | 41 | 34 | 673,667 | 536,105 | 20.42% |
| Web exit GLBs | 66 | 65 | 176,496 | 162,412 | 7.98% |
| Passenger and staff pack parts in bind pose | 910 | 858 | 6,290,159 | 5,558,946 | 11.62% |
| Web train GLBs | 66 | 66 | 9,930,521 | 8,404,694 | 15.37% |
| Unity train formations (repeated cars) | 150 | 150 | 110,913,238 | 91,857,234 | 17.18% |

All 386 × 3 Unity prefab counts matched the independent tier inventory. The other Unity probes cover two track beds and meadow grass. Web probes include 6 vehicle variants, 7 grass variants at High and Balanced, 4 rail runs, 2 platform screens, and High three-car Studio screens for all 5 stocks at both heights. The scope excludes arbitrary runtime compositions, animation frames, city permutations of procedural builders and authoring-only sources.

Test each submesh independently with meshoptimizer 1.1.1, locked borders, permissive simplification, normal weights 0.002 and an 18% target floor. Try 5, 2, 0.5, 0.15 and 0.05 mm in descending order, stopping at the first pass. Compare two-sided geometry in six axial and four diagonal orthographic views at 224². Count changed foreground coverage or submesh, depth differences above 5 mm and normal changes above 15° against union coverage. Recheck non-train rigid candidates at 448² and retest adjusted tolerances at 224² (36 adjustments). All 648 such candidates passed both sizes. Static results omit texture, transparency, deformation, motion, interior close-ups, collision and picking checks. Use the dedicated train camera checks and passenger motion tests before production decisions. No asset changes or runtime measurements.

Local evidence and scripts are under `.preview/perf/library/`. For a fresh capture temporarily copy `LibraryGeometryAudit.cs` into the EditMode tests, run `unity/scripts/metro-unity.ps1 test -TestFilter LibraryGeometryAudit`, then remove the temporary test and its generated meta. From repo root run Node on that preview directory's `web.mjs`, `more.mjs` and `extra.mjs` (once each for `assets` and `people`). The local Draco decoder is the Three.js JS decoder copied as `draco.cjs`. Run `audit.mjs LIB START STEP` for each partition (zero-based START below STEP, STEP 5 for unity, 3 for assets and people, 1 for web and more). Run `check.mjs` on unity (2 partitions), web, assets and more (1 each), then `repeat.mjs` for those four with 1 partition. Run `python .preview/perf/library/report.py` for `index.html` and `audit.csv`.

### Shipped 4-tier model reduction (`Ultra` lossless + `High` / `Balanced` / `Low`)

Unity adds a lossless **`Ultra`** (`ModelDetailTier.Ultra = 3`, `"Ultra"` / `"超高"`) tier selected by `Auto` on high-end discrete desktop systems (`≥ 12 GB` VRAM, `≥ 24 GB` RAM, `≥ 8` CPU cores in `StationHardwareProfile`), backed by independent prefabs under `Resources/ModelTiers/{Ultra,High,Balanced,Low}/` (`15` lossless Blender train car libraries in `Generated/ModelTierMeshes/Ultra/`, `119` reduced procedural rigid libraries in `Generated/ModelTierMeshes/High/`, plus full `Balanced`/`Low` libraries). `/studio` (`model/trains.html`) defaults to `Ultra` (`超高`). Web (`game/`) stays 3-tier (`High` / `Balanced` / `Low`). Counts below are per-model geometry totals, not scene budgets or frame-rate estimates.

| Asset family | Scope | Ultra (lossless) | High (before → after) | Balanced (before → after) | Low (before → after) |
| --- | --- | ---: | ---: | ---: | ---: |
| Blender train parts | 32 parts (`A/B/C/D/L`) | 6,783,387 | 6,783,387 → **4,169,809** (−38.5%) | — → **1,781,295** (26.3% of Ultra) | — → **1,282,763** (18.9% of Ultra) |
| Unity train formations | 50 consists (2–8 cars, 3rd/cat) | 85,017,136 | 85,017,136 → **62,168,370** (−26.9%) | 51,051,358 → **26,012,798** (−49.0%) | 24,263,572 → **18,712,774** (−22.9%) |
| Unity non-exit rigid prefabs | 299 prefabs (`119` reduced at High) | 1,444,776 | 1,444,776 → **1,083,134** (−25.0%) | 407,461 → **389,119** (−4.5%) | 40,851 → **39,969** (−2.2%) |
| Blender station exits | 30 canopies & uncovered | 106,615 | **106,615** (unchanged) | **54,040** (50.7% of High) | **26,267** (24.6% of High) |
| Anime people packs (`crowd`+`hairs`+`staff`) | 400 meshes (Web & Unity `Lods/`) | canonical Unity | 51.12 → **49.09 MiB** (Web `simplifyHighSafe`) | 23.47 → **21.02 MiB** (−10.4%) | 5.47 → **4.79 MiB** (−12.4%) |

Verification: all 15 train cars passed `high_check.py` at `scale=1` (`0.50%–0.97%` worst view, bogie damper `cabEmergencyRed` protected and `0.5 mm` tolerance); `32/32` train GLBs and `30/30` exit GLBs validated with `0` errors/`0` warnings; `simplifyHighSafe` locked face/head, 28-bone hands, soles, bone-transition/joint rings, and `SeatedDrape` morph boundaries (`<0.17%` diff across all 4 poses); Unity EditMode `StationModelLodTests|StationFsrSettingsTests`, `27/27` Node Unity contract tests, `54/54` targeted game/model tests, `game` typecheck + Vite build, and `npm run build:studio` passed.

Per-model generated triangle counts (not station totals, draw calls, or FPS). Equipment Low budgets live in `tools/equipment-low-budgets.mjs` (`< 10%` of High unless an explicit minimum-shape exception applies; never raise a limit to hide a regression). Verify WebGL rendering with `npm run check:equipment-lod`.

### Equipment and decor

Default Guangzhou catalogue (**225** measured entries across `MODULE_OPTIONS` + 2/3/4 m counter widths; city-specific exit/guidepost/map variants satisfy the same budgets; open ballfield nets add 129 pickleball / 127 badminton line segments; flush `flat: true` sidewalks share the same triangle counts as raised sidewalks at 4 mm height). **223 / 225** pass `tools/equipment-low-budgets.mjs` (`light-wall` `60/264` and `light-spot` `240/816` exceed strict `< 10%`; `game/test/model-detail.test.mjs` **379 / 381** pass, `2` fail).

| Equipment / decor model name | Low triangles | Balanced triangles | High triangles |
|---|---:|---:|---:|
| walkway | 448 | 8026 | 42022 |
| vending-wide | 86 | 7262 | 30998 |
| shelf-clothing-wall | 54 | 13766 | 25110 |
| bridge | 560 | 2888 | 22176 |
| escalator | 362 | 5986 | 21362 |
| shelf-bags | 118 | 10516 | 20620 |
| ac-unit | 240 | 5936 | 20018 |
| shelf-cooler | 642 | 10218 | 19410 |
| shelf-cooler-dark | 642 | 10218 | 19410 |
| checkout-cafe-pastry/4m | 218 | 6188 | 18956 |
| tree | 396 | 5847 | 18432 |
| tree-forest | 396 | 5847 | 18432 |
| shelf-clothing-shoes | 50 | 9040 | 15496 |
| tree-ash-tall | 264 | 6394 | 15140 |
| shelf-clothing-table | 62 | 9560 | 14840 |
| shelf-clothing-rail | 58 | 7870 | 14450 |
| checkout-cafe-pastry/3m | 210 | 4468 | 13684 |
| shelf-cafe-backbar-4 | 142 | 5522 | 12648 |
| shelf-fruit-island | 464 | 5806 | 12612 |
| shelf-cooler-open | 402 | 6282 | 12318 |
| shelf-white-tall | 198 | 4066 | 12010 |
| shelf-fruit-tiered | 386 | 5128 | 11774 |
| shelf-dark-tall | 198 | 4066 | 11698 |
| vending | 82 | 2774 | 11116 |
| extinguisher-glass | 32 | 4504 | 10472 |
| lift | 240 | 1932 | 10380 |
| shelf-wire | 308 | 3164 | 10380 |
| tree-pine | 272 | 4011 | 9980 |
| roof-truss | 32 | 600 | 9848 |
| roof-canopy | 56 | 888 | 9728 |
| rail-signal | 66 | 1256 | 9544 |
| checkout-cafe-pastry/2m | 202 | 2880 | 8424 |
| tree-maple | 256 | 3271 | 7996 |
| tree-oak | 252 | 3437 | 7996 |
| shelf-oven-counter | 362 | 2986 | 7930 |
| noise-barrier | 58 | 588 | 7476 |
| noise-barrier-half | 58 | 588 | 7284 |
| shelf-books | 66 | 3138 | 7242 |
| tree-aspen | 280 | 2254 | 7080 |
| shelf-white-short | 148 | 2304 | 7056 |
| bench-perforated-1 | 28 | 1396 | 6928 |
| urinal | 468 | 2808 | 6880 |
| tree-blossom | 312 | 2444 | 6716 |
| tree-camphor | 308 | 2519 | 6716 |
| cctv-post | 376 | 1888 | 6304 |
| tv-double | 28 | 2400 | 6076 |
| roof-tapered | 48 | 684 | 6016 |
| tv | 22 | 2066 | 6006 |
| billboard-16x9-4m | 4 | 2334 | 5938 |
| cctv-ptz | 332 | 1616 | 5808 |
| gate | 44 | 1356 | 5758 |
| shelf-cafe-backbar-2 | 104 | 2566 | 5738 |
| cubicle | 32 | 780 | 5688 |
| billboard-4x3-4m | 4 | 2278 | 5482 |
| billboard-16x9-3m | 4 | 2278 | 5322 |
| gate-new | 60 | 1496 | 5314 |
| cctv-dome | 296 | 1468 | 5208 |
| linemap-stand | 16 | 1916 | 5204 |
| shelf-cafe-backbar | 118 | 2278 | 5050 |
| tree-bush | 248 | 1582 | 5024 |
| monitor-wall | 16 | 2045 | 5017 |
| shelf-ice-cream | 86 | 1506 | 4902 |
| shelf-food-bakery | 106 | 1858 | 4898 |
| busstop-long | 60 | 1440 | 4800 |
| shelf-food-snacks | 106 | 1058 | 4658 |
| billboard-4x3-3m | 4 | 1958 | 4558 |
| clock-countdown | 32 | 1084 | 4216 |
| clock-digital | 32 | 1084 | 4216 |
| electrical-cabinet-distribution | 16 | 1072 | 4216 |
| monitor-ceiling | 20 | 1212 | 4152 |
| bench-seat-1 | 28 | 540 | 4144 |
| checkout-cafe/4m | 162 | 1748 | 3818 |
| sign-ceiling | 18 | 1310 | 3754 |
| sign-bracket | 42 | 1290 | 3654 |
| hanger-post | 14 | 228 | 3632 |
| checkout-cafe-pastry | 194 | 1288 | 3536 |
| checkout-cafe/3m | 154 | 1590 | 3500 |
| stair-leftForward | 234 | 2016 | 3426 |
| stair-rightForward | 234 | 2016 | 3426 |
| hanger-roof | 6 | 156 | 3368 |
| stair-left180 | 224 | 1948 | 3326 |
| stair-right180 | 224 | 1948 | 3326 |
| billboard-panorama | 4 | 1494 | 3298 |
| linemap-wall | 4 | 1410 | 3250 |
| stair-centerForward | 214 | 1880 | 3224 |
| stair-left90 | 214 | 1880 | 3224 |
| stair-right90 | 214 | 1880 | 3224 |
| checkout-cafe/2m | 146 | 1432 | 3182 |
| pillar-thick | 48 | 576 | 3116 |
| busstop-short | 40 | 908 | 3100 |
| billboard-large | 4 | 1302 | 3082 |
| cubicle-toilet | 220 | 672 | 3052 |
| bench-wood-1 | 136 | 228 | 3012 |
| fence-road-hoop | 220 | 996 | 3012 |
| billboard-portrait | 4 | 1114 | 2742 |
| cctv | 124 | 356 | 2724 |
| billboard-standard | 4 | 1174 | 2718 |
| stair-straight | 150 | 1496 | 2652 |
| clock | 184 | 824 | 2608 |
| pillar-slim | 16 | 240 | 2540 |
| billboard-square | 4 | 1006 | 2466 |
| billboard-wide | 4 | 994 | 2442 |
| checkout/2m | 90 | 430 | 2414 |
| checkout/3m | 90 | 430 | 2414 |
| checkout/4m | 90 | 430 | 2414 |
| checkout | 86 | 418 | 2402 |
| electrical-cabinet-automation | 20 | 860 | 2348 |
| shelf-oden-counter | 212 | 1000 | 2284 |
| extinguisher | 12 | 358 | 2234 |
| extinguisher-compact | 12 | 334 | 2210 |
| sink | 112 | 800 | 2128 |
| electrical-cabinet | 18 | 534 | 2126 |
| checkout-cafe | 114 | 936 | 2066 |
| noise-barrier-railing | 32 | 192 | 1948 |
| tactile-warning-strip | 2 | 972 | 1932 |
| bench-steel-1 | 12 | 256 | 1848 |
| electrical-cabinet-regulated | 16 | 472 | 1808 |
| atm | 112 | 220 | 1804 |
| fence-steel-blue | 70 | 732 | 1668 |
| traffic-light-arm-12 | 114 | 670 | 1624 |
| tvm | 124 | 292 | 1570 |
| traffic-light-arm-9 | 100 | 620 | 1502 |
| road | 8 | 632 | 1446 |
| tvm-recharge | 52 | 138 | 1374 |
| street-lamp | 34 | 584 | 1328 |
| tunnel-floor-conduit | 4 | 152 | 1272 |
| tunnel-cable-rack | 4 | 232 | 1216 |
| tvm-recharge-wall | 44 | 114 | 1150 |
| tunnel-junction-box | 4 | 108 | 1116 |
| checkout-generic/4m | 28 | 654 | 1114 |
| traffic-light-arm-6 | 76 | 418 | 1046 |
| checkout-generic/3m | 28 | 562 | 922 |
| roof-shell | 8 | 264 | 912 |
| xray-scanner | 52 | 384 | 840 |
| light-spot | 240 | 432 | 816 |
| tactile-warning | 2 | 412 | 812 |
| fence-iron | 72 | 384 | 768 |
| tunnel-wall-light | 2 | 136 | 768 |
| door-wood-1 | 20 | 344 | 732 |
| checkout-generic/2m | 28 | 470 | 730 |
| door-glass-1 | 20 | 332 | 720 |
| door-steel-1 | 20 | 332 | 720 |
| traffic-light-arm-3 | 52 | 268 | 686 |
| desk | 60 | 316 | 652 |
| glass-3x2 | 18 | 156 | 648 |
| desk-screening | 54 | 314 | 626 |
| exit | 80 | 320 | 592 |
| exit-covered-1 | 80 | 320 | 592 |
| exit-covered-3 | 80 | 320 | 592 |
| fence-street-picket | 54 | 372 | 564 |
| exit-uncovered-2 | 52 | 362 | 554 |
| exit-uncovered-3 | 52 | 362 | 554 |
| curtain-wall | 18 | 156 | 552 |
| glass-2x2 | 18 | 156 | 552 |
| glass-3x1 | 18 | 156 | 552 |
| metal-detector | 48 | 228 | 540 |
| traffic-light | 34 | 236 | 538 |
| exit-uncovered-1 | 52 | 350 | 530 |
| roof | 4 | 60 | 476 |
| glass-1x2 | 18 | 156 | 456 |
| glass-2x1 | 18 | 156 | 456 |
| fence-gate | 38 | 192 | 432 |
| traffic-light-pedestrian | 26 | 174 | 378 |
| checkout-generic | 28 | 284 | 368 |
| bench-office-1 | 16 | 168 | 360 |
| fence | 26 | 144 | 360 |
| glass-1x1 | 18 | 156 | 360 |
| lawn-grass-paver | 2 | 312 | 312 |
| light-wall | 60 | 264 | 264 |
| light-circular | 18 | 128 | 256 |
| court-badminton | 100 | 228 | 228 |
| sidewalk-cobble | 12 | 228 | 228 |
| bin | 26 | 136 | 204 |
| court-pickleball | 88 | 192 | 192 |
| vent | 32 | 120 | 168 |
| court-divider | 52 | 84 | 132 |
| sidewalk | 12 | 132 | 132 |
| sidewalk-red-brick | 12 | 132 | 132 |
| sidewalk-stripe | 12 | 132 | 132 |
| sidewalk-slate | 12 | 120 | 120 |
| sidewalk-basketweave | 12 | 108 | 108 |
| mirror | 4 | 60 | 96 |
| sidewalk-rose-granite | 12 | 96 | 96 |
| sidewalk-warm-stone | 12 | 96 | 96 |
| psd-end | 22 | 78 | 78 |
| exit-virtual | 46 | 60 | 60 |
| guidepost | 57 | 60 | 60 |
| sidewalk-checker | 12 | 60 | 60 |
| sidewalk-granite | 12 | 60 | 60 |
| tactile-guide | 10 | 20 | 60 |
| lawn-stepping-stone | 2 | 48 | 48 |
| stair-block | 34 | 48 | 48 |
| lawn-striped | 2 | 36 | 36 |
| exit-doorway-1 | 10 | 26 | 26 |
| exit-doorway-2 | 10 | 26 | 26 |
| exit-doorway-3 | 10 | 26 | 26 |
| exit-doorway-4 | 10 | 26 | 26 |
| lawn | 2 | 24 | 24 |
| lawn-clover | 2 | 24 | 24 |
| lawn-dry | 2 | 24 | 24 |
| lawn-meadow | 2 | 24 | 24 |
| light-rectangular | 6 | 24 | 24 |
| psd-end-cover | 4 | 12 | 12 |
| calligraphy-chenfeng | 2 | 2 | 2 |
| calligraphy-foshu | 2 | 2 | 2 |
| calligraphy-hei | 2 | 2 | 2 |
| calligraphy-huangyou | 2 | 2 | 2 |
| calligraphy-kai | 2 | 2 | 2 |
| calligraphy-li | 2 | 2 | 2 |
| calligraphy-liujianmaocao | 2 | 2 | 2 |
| calligraphy-longcang | 2 | 2 | 2 |
| calligraphy-mashanzheng | 2 | 2 | 2 |
| calligraphy-qiuhong | 2 | 2 | 2 |
| calligraphy-song | 2 | 2 | 2 |
| calligraphy-wei | 2 | 2 | 2 |
| calligraphy-wenkai | 2 | 2 | 2 |
| calligraphy-xiaowei | 2 | 2 | 2 |
| calligraphy-xiaxing | 2 | 2 | 2 |
| calligraphy-xing | 2 | 2 | 2 |
| calligraphy-yuanmo | 2 | 2 | 2 |
| calligraphy-zhimangxing | 2 | 2 | 2 |
| floor-mark-boarding | 2 | 2 | 2 |
| floor-mark-direction | 2 | 2 | 2 |
| floor-mark-waiting | 2 | 2 | 2 |
| sign-wall | 2 | 2 | 2 |

### Train models (车辆)

**Local Blender staging, source-side lossless High + exterior-preserving Balanced/Low (2026-12-28).**
Across the 31 formation parts, animation-safe hidden-face culling (`cull_hidden_faces.py`, `−673,019` tris) plus strictly coplanar `0.1°` flat dissolve (`optimize_train_meshes.py --lossless-only`, `−292,573` tris) reduced `High` from `7,805,093` to `6,839,501` triangles (`−12.37%`), passing `blender:trains:shape:check --formations --profile strict` `31/31` (`IoU = 1.0000`, `mat = 100.0%`, `3Dmax <= 0.215 mm`). Exterior-preserving LOD export in `export_part.py` brought staged `Balanced` to `1,652,035` (`−78.83%` vs original High; 6-car Type A `705,007`) and `Low` to `1,163,110` (`−85.10%`; 6-car Type A `474,177`) with `check-walkthrough.mjs` passing all 3 tiers (`232` animated leaves/tier).

**Chinese cab refresh (staging, 2026-12-28).** After the cab-only Blender refresh and three-tier export, High A lead changed from 550,525 to 545,571 triangles and D lead from 423,706 to 418,904. Count indexed triangles by summing primitive index accessor counts divided by three in each staged High lead GLB. The earlier sweep below used the previous desks. Rebaseline the driver views and protect the UV faces on `metro-cab-instruments` before retuning.

**High car export preset (2026-12-28, staged).** Run `npm ci --prefix tools/unity-assets` and `npm run blender:trains:export -- --cars --tiers high --jobs 5`, then `node tools/blender-trains/check-walkthrough.mjs`. Compare `tiers.high.highPreset.originalTriangles` and `originalBytes` against `tiers.high.triangles` and `bytes` in the staging manifest. Each stock below includes one lead, one middle and one trail. Totals exclude separate roof, gangway and accessory modules.

| Stock | Lossless triangles | High triangles | Reduction | Worst changed pixels |
| --- | ---: | ---: | ---: | ---: |
| A | 1,572,949 | 1,018,465 | 35.25% | 0.96567% |
| B | 1,373,371 | 878,799 | 36.01% | 0.89083% |
| C | 1,333,145 | 849,895 | 36.25% | 0.85575% |
| D | 1,276,104 | 736,750 | 42.27% | 0.98534% |
| L | 1,143,488 | 727,042 | 36.42% | 0.72430% |
| Total | 6,699,057 | 4,210,951 | 37.14% | 0.98534% |

All 15 qualified at scale 1 with meshoptimizer 1.1.1, base tolerances 1.92 mm for A/B/C/L and 3.45 mm for D. The [camera check](../../metro-blender-trains/references/contracts-and-lod.md#high-car-triangle-budget) covered 255 views. D middle bogie was worst. All ten desk close-ups recorded zero threshold crossings. Staged High GLBs fell from 194,448,640 to 142,665,176 bytes (26.63%). All validated with zero errors and warnings. The walkthrough checked 232 animated leaves per tier. No runtime FPS measurement or promotion was performed.

**Promoted formations, parallel-arm wipers & doorway-header cleanup (2026-12-29).** After baking parallel-arm wipers (`bake-wipers.mjs` + `py/wipers.py`) across all 10 cabs and applying `--door-header-only` across all 15 cars (sealing the `2.598 → 2.6115 m` jamb top, splitting `metro-pillar-fittings` cant-rail strips inboard to window bays only, and separating coplanar `metro-door-guides` faces by `0.5–1.5 mm`), all 15 cars still qualified at `High scale = 1` (`4,215,061` tris vs `6,703,681` lossless, `−37.12%`; `142,883,432` vs `194,697,968` bytes, `−26.61%`, worst `0.9853%` on D mid). All 31 formation GLBs were promoted to Unity (`4,271,637` High / `1,695,947` Balanced / `1,216,489` Low tris; all 50 `Formation*` 3-tier prefabs rebuilt), synced to Web Draco under `game/public/trains/` (`25.91 / 17.74 / 15.11 MiB`, max `2.14 MB`/file), and verified with `check-walkthrough.mjs` (`232` leaves/tier), `check-crew-doors.mjs` (`1060` poses, min clearance `9.00 mm`), and `high.test.mjs`.

**Driver cab rear bulkhead breaker/panel cabinets, interior livery-bleed isolation & lossless culling pass (2026-12-29, staged & promoted).** Added `metro-cab-rear-panels` (High/Balanced/Low) + `metro-cab-rear-panel-details` (High/Balanced, reusing driver-console dial gauges, scaled rotary/pushbutton switches, sculpted DIN-rail MCBs, `cabPrint` labels, and `cabPanelGlass`) across all 10 cabs, whitened Type D's driver-facing bulkhead wall (`cabinLining`, keeping passenger side `floor.hardwood`), isolated all interior cab/saloon linings from `trainBody` (plus inset `'lining'` on the 20 custom city fronts in `CityCabFace.ts` / `TrainCabFaces.bytes`), and ran `cull-hidden` (`−134,157` hidden triangles across 15 cars, with `cabPanelGlass` in `GLASS_MATS` and focused rear-bulkhead ray sweeps) + `optimize --lossless-only` (`−4,552` coplanar triangles) + `train_indices.py` packing (`test_train_indices.py` 4/4 PASS, `--lossless-high` and default 1% High `scale = 1` both 15/15 `0e/0w`). Staged car totals (lead + trail + mid): **Type A** `1,557,636` lossless → **`1,018,034` High** (`−34.64%`) / `392,683` Balanced / `262,301` Low; **Type B** `1,360,844` lossless → **`881,166` High** (`−35.25%`) / `333,140` Balanced / `216,648` Low; **Type C** `1,335,662` lossless → **`867,000` High** (`−35.09%`) / `342,145` Balanced / `227,302` Low; **Type D** `1,291,654` lossless → **`770,204` High** (`−40.37%`) / `439,242` Balanced / `339,865` Low; **Type L** `1,109,876` lossless → **`725,688` High** (`−34.62%`) / `284,846` Balanced / `188,686` Low; **15-car total** `6,655,672` lossless → **`4,262,092` High** (`−35.96%`) / `1,792,056` Balanced / `1,234,802` Low. Promoted to Unity (`Formation*` 3-tier prefabs rebuilt) and synced to Web Draco under `game/public/trains/`.

**Type L cab/HVAC remodel, Type A/B/C/D twin HVAC upgrade & lossless buried-face pass (2026-12-29, staged & promoted).** After remodeling Type L end/middle cars (`remodel_l_cab.py`), extending the larger streamlined twin roof HVAC pods to Types A, B, C, and D (`remodel_ab_hvac.py`), omitting permanently buried inward/underside faces (`_box(..., skip=...)` with explicit outward winding), and running `cull-hidden` + `optimize --lossless-only` + `train_indices.py` packing (6/6 strict `shape_check.py --profile strict` PASS on A/B/L, `IoU = 1.0`, `mat ≥ 99.98%`, `test_train_indices.py` 4/4 PASS, all 15 cars qualifying at High `scale = 1` with `0e/0w`), staged car totals (lead + trail + mid) reached: **Type A** `1,534,138` lossless → **`993,088` High** (`−35.27%`) / `367,379` Balanced / `257,066` Low; **Type B** `1,337,278` lossless → **`856,234` High** (`−35.97%`) / `307,830` Balanced / `211,408` Low; **Type C** `1,297,383` lossless → **`828,645` High** (`−36.13%`) / `306,490` Balanced / `210,146` Low; **Type D** `1,241,640` lossless → **`716,058` High** (`−42.33%`) / `379,144` Balanced / `297,113` Low; **Type L** `1,082,590` lossless → **`693,836` High** (`−35.91%`) / `251,379` Balanced / `175,062` Low. All five stocks were promoted to Unity (`Formation{A,B,C,D,L}*` 3-tier prefabs rebuilt, EditMode `StationModelLodTests|TrainFormationTests|TrainConsistTests` PASS) and synced to Web Draco under `game/public/trains/`.

**Five-stock High audit (d1fc98e36, preview only).** Fresh Blender 5.3.1 exports include the rear electrical cabinets from cb4ef0b29. Count one lead, middle and trail body per stock, excluding separate roof modules, gangways and runtime city geometry. Compare each trial directly with packed lossless using the 1% camera check.

| Stock | Lossless | Current High | Trial High | Portal and indicator tolerance | Worst changed pixels |
| --- | ---: | ---: | ---: | ---: | ---: |
| A | 1,557,636 | 1,018,034 | 968,682 | 0.75 mm | 0.92844% |
| B | 1,360,844 | 881,166 | 831,010 | 0.95 mm | 0.85090% |
| C | 1,335,662 | 867,000 | 824,640 | 0.75 mm | 0.83593% |
| D | 1,291,654 | 770,204 | 746,364 | 0.75 mm | 0.98146% |
| L | 1,109,876 | 725,688 | 706,784 | 0.55 mm | 0.67572% |
| Total | 6,655,672 | 4,262,092 | 4,077,480 | | 0.98146% |

Use the locked portal method below with the tabulated tolerances. D has no separate indicator group. The 255 views passed, with the D middle bogie closest to the limit. Global tolerance increases of 25% and 50% failed 13 and 15 bodies respectively. The selected trial saves 145,740 portal and 38,872 indicator triangles. GLBs shrink from 146,918,472 to 142,946,016 bytes with zero validator errors or warnings. Expanded corner attributes outside those groups and on protected lower triangles matched current High. Lossless dry runs found zero coplanar savings and 3,968 unverified hidden-face candidates excluded from totals.

The body walkthrough encountered pre-existing D issues. Each D body has eight unused wall vertices with vertical normals. Checking referenced vertices exposed a second failure on nose paint (Euler characteristic 0 lead and 2 trail, expected −2 even on lossless). A diagnostic run logging that mismatch checked 232 animated leaves. Resolve the topology discrepancy before promotion.

Local reproduction from repo root uses Python scripts under `.preview/perf/abcdl/` in order — `fresh.py`, `dry.py`, `run.py 1 1.25 1.5`, `locked.py final`, then `d.py` and `l.py` each with `0.55 0.75 0.35`, then `select_trials.py`. Use `lining.py`, `nose.py` and Node `diagnostic.mjs selected` for the separate D checks. No asset promotion or runtime measurement.

**A/B/C/L High face audit (6b340ddb8, preview only).** Includes the working-tree `prepare_driver_doors` change splitting both head and tail panels. Each row covers lead, middle and trail body GLBs. Separate roof modules, gangways and runtime city geometry are excluded.

| Stock | Packed lossless | Current High | Trial High | Worst changed foreground |
| --- | ---: | ---: | ---: | ---: |
| A | 1,532,392 | 992,488 | 943,136 | 0.91968% |
| B | 1,335,532 | 855,630 | 805,474 | 0.85090% |
| C | 1,313,056 | 844,318 | 801,716 | 0.83593% |
| L | 1,080,844 | 693,218 | 653,768 | 0.72011% |
| Total | 5,261,824 | 3,385,654 | 3,204,094 | 0.91968% |

Reproduce with Blender 5.3.1 `export_part.py --tiers high` per body. Run `high.mjs` at scale 1 from each fresh export. For the trial add only `metro-door-portal` and `metro-door-indicators` to eligible static fittings at absolute tolerances 0.75 mm (A/C) or 0.95 mm (B/L). Before simplification, lock all three vertices of every original portal triangle with any local Z below 0.76 m. Retain the other preset flags and weights. Compare each result to lossless with `high_check.py` using all changed node names. Local scripts in `.preview/perf/abcl/` run from the repo root in order with Python (`fresh.py`, `run.py 1 1.25 1.5`, `locked.py final`, `verify.py`, `stats.py`).

All 204 final views qualified, worst on A middle three-quarter. Raising global tolerance by 25% or 50% failed all 12 bodies. The targeted trial removed 138,168 portal and 43,392 indicator triangles and reduced 113,684,536 bytes to 109,829,756. Zero glTF errors or warnings. Expanded corner attributes matched current High outside those two groups and on all protected portal triangles. The local High walkthrough checked 192 animated leaves using split crew-door assertions on both ends. The stock check still expected unsplit trail panels at audit time. Separate per-body `optimize --lossless-only --dry-run` found zero savings and `cull-hidden --dry-run` flagged 1,327 potential triangles without strict verification. No source geometry, preset, or promoted asset changes from this audit. No runtime timings measured.

**Revised cab geometry study (04756c4a, preview only).** The 1% preset on staged High produced the following results. The limit applies to the worst sampled camera using the pixel tests below. Cab cars have 18 views including a desk close-up. The middle car has 15. Instruments and micro-controls are excluded from simplification.

| Body | High | Trial | Worst changed pixels | Camera |
| --- | ---: | ---: | ---: | --- |
| D lead | 418,904 | 262,076 | 0.84825% | underside |
| D middle | 421,635 | 209,347 | 0.98534% | bogie |
| D trail | 435,565 | 265,327 | 0.81887% | underside |
| A lead | 545,571 | 359,747 | 0.55792% | open sidewall |

For Type D, meshoptimizer 1.1.1 uses a 3.45 mm base tolerance with the component weights in the local study. Both driver and desk views measured zero threshold crossings on both ends. Bidirectional sampled P99 was 4.0 mm across each D module, with a peak of 8.91 mm on middle-car bogie hardware. Packed D GLBs total 25,564,868 bytes versus 36,267,108. No runtime timings were measured.

For local reproduction use the gitignored directory `.preview/perf/train-cab-sweep/`. Run its `final.mjs` with Node, then `distance.py` with Python and the earlier libigl environment. From repo root run Blender 5.3 headless with `-P .preview/perf/train-cab-sweep/final.py -- d` and repeat for `m`, `t`, `a`. From the study directory run `python pack.py`, `node walk.mjs` and `python report.py`. All 20 packed variants passed glTF validation, walkthrough checks and indexed corner byte comparisons against their unpacked trials.

**Experimental High lead cars, separate from staging.** The local
`.preview/perf/train-sweep/index.html` compares five settings per stock.
Run `node .preview/perf/train-sweep/final.mjs` on the packed High exports,
then `distance.py` (NumPy and libigl 2.6.3), Blender 5.3 in background with
`--python .preview/perf/train-sweep/final.py -- a` and again with `d`, then
`node .preview/perf/train-sweep/walk.mjs`. Meshoptimizer 1.1.1 simplifies
selected fittings per material with locked borders and normal weights.
All ten GLBs passed validation and High walkthrough checks.

| Target | A triangles (High 550,525) | A worst view | D triangles (High 423,706) | D worst view |
|---|---:|---:|---:|---:|
| 0.5% | 388,129 | 0.398% | 290,240 | 0.429% |
| 1% | 350,557 | 0.721% | 254,058 | 0.848% |
| 2% | 318,493 | 1.276% | 243,662 | 1.121% |
| 3% | 304,207 | 1.622% | 238,296 | 1.311% |
| 5% | 290,587 | 3.175% | 234,052 | 2.931% |

Worst view is the maximum changed fraction of union foreground pixels over
17 canonical raycasts at twice each camera dimension. Count silhouette or
material changes, depth differences over 5 mm or normal differences over 15°
once per pixel. Exclude material ties within 0.2 mm between unchanged objects.
Bidirectional seed-1337 sampling within modified primitives at the 1% setting
gave maximum directional P99 distances of 2.53 mm (A) and 4.00 mm (D), with
sampled peaks of 8.02 and 8.08 mm. This measures geometry only. The files
retain unused vertices and give no runtime or whole-fleet estimate.

**Local Blender staging, 35 parts per tier including four marks (2026-12-28).**
On the optimized car set, removing only triangles with coincident float32
positions reduced High from 6,839,557 to 6,824,035 triangles, Balanced from
1,650,394 to 1,650,016 and Low from 1,163,026 to 1,162,648. Sum each indexed
primitive's accessor count divided by three across each tier in
`.preview/blender-trains/`, counting shared index streams per primitive.
All 105 GLBs passed glTF validation with zero errors or warnings. Comparing
against the pre-pass exports showed identical non-index streams and preserved
order for all surviving triangles. These are staging counts only. Recheck
shared-index handling with `python tools/blender-trains/py/test_train_indices.py`.

Exact vertex and buffer deduplication on the same 105 staged GLBs reduced
392,975,376 bytes to 335,258,624 bytes (14.69%). Sum the GLB lengths under
`.preview/blender-trains/{high,balanced,low}/` for each tier. High went from
227,852,848 to 197,295,424 bytes, Balanced from 95,699,500 to 80,914,444 and
Low from 69,423,028 to 57,048,756. All indexed corner attributes matched
byte for byte after expanding indices, and all files passed glTF validation.

All 50 selectable formations (`A`/`B`/`C`/`D`/`L` × 2/3/4/6/8 cars × third-rail / catenary) ship from the promoted Blender 5.3 rolling-stock pipeline (`blender/trains/`, 31 modular formation parts, `3365afb3`) across both **Unity** (`Resources/ModelTiers/{High,Balanced,Low}/Formation*.prefab`) and **Web** (`game/public/trains/{high,balanced,low}/`, Z-up material-merged Draco GLBs totaling `23.97 MiB` High / `19.71 MiB` Balanced / `14.60 MiB` Low across all 31 parts, max `2.25 MiB`/file, with local Draco decoder in `game/public/draco/` and synchronous procedural fallback in headless Node tests pinned by `game/test/train-lod.test.mjs`). Every formation satisfies Unity's `2 × Low ≤ High` budget (`50 / 50 Pass`, saving **61.4%–73.0%** in Low). Values below are Web `manifest.json` formation totals (Unity `lod-inventory` matches High exactly and Low within `+36–108` tris; full Unity table in [unity-model-lod-inventory.md](../../metro-unity-assets/references/unity-model-lod-inventory.md)):

| Train model | Third-rail Low | Third-rail Balanced | Third-rail High | Catenary Low | Catenary Balanced | Catenary High |
|---|---:|---:|---:|---:|---:|---:|
| A-2 | 270281 | 532960 | 887430 | 276739 | 548760 | 912062 |
| A-3 | 366788 | 756910 | 1264334 | 373246 | 772710 | 1288966 |
| A-4 | 463295 | 980860 | 1641238 | 469753 | 996660 | 1665870 |
| A-6 | 656309 | 1428760 | 2395046 | 662767 | 1444560 | 2419678 |
| A-8 | 849323 | 1876660 | 3148854 | 859010 | 1900360 | 3185802 |
| B-2 | 240247 | 470414 | 783948 | 246705 | 486214 | 808580 |
| B-3 | 323717 | 664092 | 1109344 | 330175 | 679892 | 1133976 |
| B-4 | 407187 | 857770 | 1434740 | 413645 | 873570 | 1459372 |
| B-6 | 574127 | 1245126 | 2085532 | 580585 | 1260926 | 2110164 |
| B-8 | 741067 | 1632482 | 2736324 | 750754 | 1656182 | 2773272 |
| C-2 | 228266 | 461292 | 775306 | 234724 | 477092 | 799938 |
| C-3 | 313367 | 656710 | 1102658 | 319825 | 672510 | 1127290 |
| C-4 | 398468 | 852128 | 1430010 | 404926 | 867928 | 1454642 |
| C-6 | 568670 | 1242964 | 2084714 | 575128 | 1258764 | 2109346 |
| C-8 | 738872 | 1633800 | 2739418 | 745330 | 1649600 | 2764050 |
| D-2 | 334407 | 557042 | 865368 | 340873 | 572850 | 890008 |
| D-3 | 432370 | 795488 | 1277156 | 438836 | 811296 | 1301796 |
| D-4 | 530333 | 1033934 | 1688944 | 536799 | 1049742 | 1713584 |
| D-6 | 726259 | 1510826 | 2512520 | 732725 | 1526634 | 2537160 |
| D-8 | 922185 | 1987718 | 3336096 | 928651 | 2003526 | 3360736 |
| L-2 | 208659 | 402666 | 667864 | 215117 | 418466 | 692496 |
| L-3 | 278979 | 565827 | 939996 | 285437 | 581627 | 964628 |
| L-4 | 349299 | 728988 | 1212128 | 355757 | 744788 | 1236760 |
| L-6 | 489939 | 1055310 | 1756392 | 499626 | 1079010 | 1793340 |
| L-8 | 630579 | 1381632 | 2300656 | 640266 | 1405332 | 2337604 |

### Passenger models (乘客)

Web passengers and staff use the baked Unity `anime-passengers` packs (`game/public/anime-crowd/` + `game/src/assets/anime-crowd-meta.ts`) with 3 independent LOD mesh tiers (`High`, `Balanced` ~42% tris, `Low` ≤ 10% tris; pinned by `game/test/passenger-lod.test.mjs`, see `game/src/assets/PASSENGERS.md`). Only the active tier's GPU buffers are resident at runtime; switching Model Detail enters `#game-loading`, disposes the previous tier's geometries, and loads the new tier. Ambient road vehicles use direct 3-tier meshes in bounded instance pools.

Run `node tools/audit-anime-triangles.mjs` for the static geometry audit. Across 330 ANPM parts (4,189,925 triangles), no triangle has coincident corners and no same-winding duplicate matches all attributes and drape frames. Two staff faces overlap other faces in bind space. Keep both.

In the Web High forward pass, 5,513 of 4,195,301 packed triangles have a pair of corners with identical quantized position, drape, joints, weights and taper/prop mode. Another 19 have coincident positions but fail this check. This test excludes normal-driven outline extrusion and cannot authorize Unity or source deletion.

Web GPU upload drops collapsed faces and keeps the original texture row stride. Each draw stops at its largest active part. Pools with at least 16 instances use up to four groups by part size. Unity's LOD loader reads individual counts and the shared files are unchanged.

| Single pass, original full rows vs active draw ranges | Before | After | Reduction |
| --- | ---: | ---: | ---: |
| One instance per catalogue part, High | 5,101,320 | 4,372,893 | 14.3% |
| Balanced | 2,145,372 | 1,837,705 | 14.3% |
| Low | 465,378 | 393,355 | 15.5% |
| Ramp, 16 riders and 8 bags, High | 550,496 | 439,246 | 20.2% |
| Ramp, 16 riders and 8 bags, Low | 50,536 | 39,711 | 21.4% |

Reproduce with `node --test game/test/passenger-draws.test.mjs` and, after building the game, `node tools/check-game-ramp-animation.mjs`. Before counts use the same instances at full pool index length. The ramp passes use 9 draws instead of 3. Counts measure submitted triangles only. Frame time and CPU copying costs remain unmeasured.

### Independent 3-tier model architecture (Web & Unity)

Both Web (`game/`) and Unity (`unity/`) serve **3 independent model tiers** (`High`, `Balanced`, `Low`) directly from model builders/prefabs with **strict single-tier residency** (zero runtime simplification from High, zero `lowDetailGeometry` proxies, zero `forceMeshLod = 0` overrides). Switching Model Detail enters the loading screen (`#game-loading`), unloads the previous tier's assets (`dispose` on Web; `ReleaseLoadedPrefabs()` + `Resources.UnloadUnusedAssets()` on Unity), and loads only the selected tier while preserving committed document/revision, undo history, simulation, camera pose, and active floor.

- **Web live switch (`zoo` demo, 4,759 modules / 14,499 cells, headless Chrome WebGL2)**:
  - **High**: `1,562,134` triangles · `2,341` draw calls · `3,184` GPU geometries · `1,536` textures.
  - **Balanced**: `532,478` triangles (`-65.9%`) · `1,861` draw calls (`-20.5%`) · `1,959` GPU geometries (`-38.5%`) · `490` textures.
  - **Low**: `162,846` triangles (`-89.6%`) · `1,086` draw calls (`-53.6%`) · `1,290` GPU geometries (`-59.5%`) · `360` textures.
  - **Round-trip High**: `1,562,134` triangles (exact) · `2,341` draw calls · `2,551` GPU geometries (zero geometry leak across 3 switches, zero WebGL/console errors).
- **Web memory footprint (`tianhe` demo, 77,417 modules / 146,937 cells, fresh clean Chrome profile per tier, post-GC)**:
  - **High**: `4,225.9 MB` JS heap (`724.1 MB` V8 managed heap) · `1,685.4 MB` scene geometry TypedArray buffers (`79,170` meshes / `15,561` GPU geoms / `6,530` textures) · `12,012 MB` Chrome total private RAM (`11,944 MB` working set) · `12,834,750` tris / `9,365` calls.
  - **Balanced**: `2,247.7 MB` JS heap (`-46.8%`, `620.3 MB` V8 managed) · `667.6 MB` scene geometry buffers (`-60.4%`, `59,344` meshes / `10,703` GPU geoms / `4,034` textures) · `8,506 MB` Chrome total private RAM (`-29.2%`, `8,508 MB` WS) · `4,436,174` tris (`-65.4%`) / `6,887` calls.
  - **Low**: `1,516.3 MB` JS heap (`-64.1%`, `510.2 MB` V8 managed) · `308.4 MB` scene geometry buffers (`-81.7%`, `43,144` meshes / `3,762` GPU geoms / `257` textures) · `6,702 MB` Chrome total private RAM (`-44.2%`, `6,733 MB` WS) · `1,028,164` tris (`-92.0%`) / `2,466` calls.
- **Unity rigid & train tier prefabs**: Replaced the legacy `125.3 MB` `Resources/ModelLods/` native Mesh LOD sidecars with independent nested tier prefabs under `unity/Assets/StationDesigner/Resources/ModelTiers/{High,Balanced,Low}/` (`5.67 MB` High + `5.01 MB` Balanced + `5.01 MB` Low = `15.69 MB` total across 380 prefabs × 3 tiers) referencing mesh-only libraries in `Generated/ModelTierMeshes/{Balanced,Low}/` and sharing canonical High URP materials/textures (zero texture duplication). `RuntimeCatalogue` and `TrainCatalogue` store only `resourceName` (zero serialized `GameObject` prefab references) and unload on tier switch.
  - **Rigid prefabs (`330`)**: `296` with `Low < High` (up from `169 / 321`), summed triangles **`1,120,596` (High) → `415,501` (Balanced, `-62.9%`) → `45,425` (Low, `-95.9%`)**; Low target **`283 Pass / 31 Miss / 16 Exception / 0 Unmeasured`** (up from `143 Pass / 162 Miss`), with `0` non-monotonic prefabs (`Balanced ≤ High`, `Low ≤ High`). All 9 tree species step down independently (e.g. `Tree`: `18,432 → 5,847 → 396`).
  - **Train formations (`50`)**: All 50 selectable formations (`A`–`L` × 2/3/4/6/8 × third-rail/catenary) ship from the promoted Blender 5.3 pipeline as independent High/Balanced/Low prefabs saving **`~29%–38%` in Balanced** and **`50.8%–71.4%` in Low** (`50 / 50 Pass`, e.g. `FormationA2Overhead`: `476,714 → 306,700 → 161,203`), preserving door, gangway, pantograph, and signage hierarchies.
  - **Procedural & passengers**: Procedural C# builders (`RailRunGeometry`, `StationLawnGrass`, `StationStructureModuleViews`, etc.) emit direct single-tier geometry for `ModelDetailTiers.Active` (`3 / 3 Pass`: slab track `2,592 → 1,844 → 768`, ballast track `3,206 → 2,138 → 1,062`, meadow grass `2,250 → 132 → 0`). Passengers and staff render from the `ORIGINAL_PROCEDURAL` `AnimePeopleCatalogue` (`Resources/AnimePeople/AnimePeopleCatalogue.asset`).
- **Tier rebuild & inventory refresh**: Run `npm run blender:trains:promote` (for Blender train updates) / `node tools/unity-assets/export-model-tiers.mjs`, then `./unity/scripts/metro-unity.ps1 build-model-tiers -Manifest unity/Build/model-tiers`, then `node tools/unity-assets/write-model-lod-inventory.mjs` to refresh [unity-model-lod-inventory.md](../../metro-unity-assets/references/unity-model-lod-inventory.md); run `npm run blender:trains:sync-web` to refresh Web's Draco train packs under `game/public/trains/`.

## Walk Mode drop-in ground highlight (Web & Unity)

Reproduce with the fixed benchmark `node tools/bench-walk-highlight.mjs --assert` (median of 5 uncached fresh-`WalkWorld` runs and 20 cached floor-switch lookups across `demo-station.json` `15,926`/`5,281`, `tanwei-station.json` `20,368`/`16,383`, and `tianhe-station.json` `147,682`/`78,679`; mirrored by Unity `StationWalkPhysics.WalkableHighlightRects` + `StationWalkMode.RefreshDropHighlight`):

| Station & View | Raw Cells → Merged Rects | Tris Before → After | Reduction | Uncached CPU (Original → After) | Cached Q/E |
|---|---:|---:|---:|---:|---:|
| Zoo `1F` (`z = 0`) | 4,720 → **16** | 9,440 → **32** | **295×** | 415.0 ms → **1.9 ms** | **0.000 ms** |
| Zoo All Floors | 7,829 → **112** | 15,658 → **224** | **70×** | 351.6 ms → **2.4 ms** | **0.000 ms** |
| Tanwei All Floors | 23,045 → **294** | 46,090 → **588** | **78×** | 1,873.4 ms → **3.8 ms** | **0.000 ms** |
| Tianhe `1F` (`z = 0`) | 76,682 → **373** | 153,364 → **746** | **206×** | 47,954.8 ms → **20.2 ms** | **0.000 ms** |
| Tianhe `B1` (`z = -5`) | 25,015 → **148** | 50,030 → **296** | **169×** | 1,190.2 ms → **14.4 ms** | **0.000 ms** |
| Tianhe All Floors | 113,633 → **851** | 227,266 → **1,702** | **134×** | 51,188.6 ms → **28.4 ms** | **0.000 ms** |

Root causes fixed in `game/src/sim/walkMode.ts`, `GhostSystem.ts`, `StationWalkPhysics.cs`, and `StationWalkMode.cs`: (1) `buildWalkWorld` precomputes all `z = 0` ground holes (`void` cells, ground-cutting tracks, exit openings, and `rampOpeningsInWindow`) once into `world.groundHoles` + `groundHoleXY` and tracks `liftZs` for O(1) checks; (2) `walkableDropHighlightRects` / `WalkableHighlightRects` builds dense per-`z` `Uint8Array` / `byte[]` headroom & ground-hole bitmaps (avoiding hundreds of thousands of `Map.get(packKey)` hash lookups and per-tag string scans), collects points into typed arrays per elevation plane, and greedily merges contiguous 1×1 m tiles into maximal non-overlapping rectangles (`PlaneGeometry(1, 1)` scaled instances in Web; 4 verts / 6 tris per rect in Unity) cached per storey band on `WalkWorld`. Budget gates in `tools/bench-walk-highlight.mjs --assert`: exact 100% area parity, Tianhe `1F` `<= 25 ms`, Tianhe `All` `<= 30 ms` & `<= 2,500` tris, cached `<= 0.5 ms`. Verify with `node --test game/test/walk-mode.test.mjs`, `node tools/bench-walk-highlight.mjs --assert`, and Unity `StationWalkModeTests`.
