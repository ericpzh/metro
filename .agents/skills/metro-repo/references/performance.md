# Performance reference

Active performance contracts, measurement rules, and per-model geometry inventories for Station Designer.

## Engineering & measurement rules

- **Current state only**: Replace superseded values in place; keep raw captures, source/build hashes, and hardware metadata under `.preview/perf/` or `.preview/unity/` instead of run diaries.
- **Reproduce the reported interaction**: Measure from the first real input through visible feedback (including cold work); separate preview work from document commits and preserve accepted/refused outcomes.
- **Comparable workloads**: Match fixture, build hash, hardware/GPU backend, quality/LOD profile, upscaling mode, camera, canvas size, DPR, speed, and timing boundary; keep clean runs, CPU profiles, and traces separate.
- **Explicit boundaries**: Keep API-to-render, two-RAF, submitted-frame, GPU-completion, and display timings distinct. Targets: strictly `< 100 ms` editor feedback; `≥ 15 FPS` 1% low over 30 s at Low / normal view / 16×.
- **No fabricated numbers**: Preserve failures, refusals, and unsupported cases separately; update this reference only when a task addresses performance or changes a budget or benchmark procedure.

## Sub-references

- [perf-web.md](perf-web.md) — Three.js interactive budgets, picking, batching, derived-index release, paving, level slicing, sparse routing, traffic scaling, and exploded-view handoff.
- [perf-unity.md](perf-unity.md) — Unity 6 URP 3-tier LODs, non-active storey step-down, FSR 1.0 upscaling, retained edits, WebGL memory/Brotli packaging, Windows `.exe` startup/benchmark, and sparse routing parity.
- [perf-benchmarks.md](perf-benchmarks.md) — verified `npm` scripts, browser/route benchmarks, Unity EditMode/PlayMode perf suites, and standalone player benchmarks.
- [perf-benchmark-matrix.md](perf-benchmark-matrix.md) — full 264-combination serial benchmark matrix (240 `regular`/`explode` + 24 LOD0 close-up `tour`) across Web (Three.js localhost), Unity WebGL (localhost), and Unity Desktop (`.exe`).
- [perf-tianhe-object-latency.md](perf-tianhe-object-latency.md) — full 102-object real-click placement & pick latency matrix on Tianhe Park (Paused `0×` and Live `1×` peak rush) across Unity Desktop (`.exe`), Unity WebGL, and Web (Three.js).
- [unity-model-lod-inventory.md](unity-model-lod-inventory.md) — Unity `LOD0`/`LOD1`/`LOD2` triangle inventory across rigid prefabs, procedural probes, compacted trains, and passengers.

## Long tunnel erase interaction

Web, Windows i7-14700KF, headless Chromium with SwiftShader, 1400 × 900 browser window, default graphics settings, paused simulation. The fixture is one isolated 128 m × 3 m circular tunnel on level −10 m, viewed from above with ground hidden. Send real pointer move, press, and release events to the roof at world `(72, 1.5, −5)`, then undo and repeat five times. The CPU column times the first nonempty `setModulePreview` call each cycle. The input columns time input dispatch on the canvas through the second animation-frame callback and include the cold trial. They do not measure display or GPU completion.

| Metric | Median | Cold trial |
|---|---:|---:|
| Removal-highlight CPU | 0.1 ms | 0.9 ms |
| Hover to second animation frame | 58.6 ms | 244.6 ms |
| Delete release to second animation frame | 113.4 ms | 113.4 ms |

The erase preview draws the placed casing bounds with a single box. It neither builds the interior and track mesh nor edits the document. The prior preview path rebuilt and batched the full tunnel model on hover and took 96.2 ms median inside `setModulePreview` (122.6 ms to the second animation frame). Release still performs a structural rail edit. Keep the Web timing separate from Unity, which also uses a bounds highlight for round tunnels. Raw trials and the CDP harness are under `.preview/perf/tunnel-delete/` (`before.json`, `after.json`, `measure.mjs`).

## Per-model geometry detail inventory (Web Three.js)

Per-model generated triangle counts (not station totals, draw calls, or FPS). Equipment Low budgets live in `tools/equipment-low-budgets.mjs` (`< 10%` of High unless an explicit minimum-shape exception applies; never raise a limit to hide a regression). Verify WebGL rendering with `npm run check:equipment-lod`.

### Equipment and decor

Default Guangzhou catalogue (city-specific exit/guidepost/map variants satisfy the same budgets; open ballfield nets add 129 pickleball / 127 badminton line segments; flush `flat: true` sidewalks share the same triangle counts as raised sidewalks at 4 mm height):

| Equipment / decor model name | Low triangles | High triangles |
|---|---:|---:|
| walkway | 412 | 41794 |
| escalator | 326 | 21146 |
| tree | 396 | 18432 |
| tree-ash-tall | 264 | 15140 |
| tree-pine | 272 | 9980 |
| shelf-cooler | 420 | 9852 |
| shelf-cooler-dark | 420 | 9852 |
| bridge | 720 | 9576 |
| checkout-cafe-pastry/4m | 116 | 8620 |
| shelf-cafe-backbar-4 | 136 | 8488 |
| tree-maple | 256 | 7996 |
| tree-oak | 252 | 7996 |
| shelf-white-tall | 240 | 7556 |
| shelf-dark-tall | 240 | 7244 |
| shelf-fruit-island | 364 | 7100 |
| tree-aspen | 280 | 7080 |
| urinal | 648 | 6880 |
| tree-blossom | 312 | 6716 |
| tree-camphor | 308 | 6716 |
| shelf-wire | 412 | 6524 |
| checkout-cafe-pastry/3m | 108 | 6332 |
| shelf-food-bakery | 80 | 5884 |
| shelf-books | 64 | 5808 |
| cubicle | 72 | 5688 |
| shelf-fruit-tiered | 384 | 5672 |
| cctv-dome | 336 | 5208 |
| cctv-post | 352 | 5096 |
| shelf-bags | 116 | 5048 |
| tree-bush | 248 | 5024 |
| sink | 224 | 4972 |
| cctv-ptz | 308 | 4924 |
| shelf-white-short | 192 | 4420 |
| checkout-cafe-pastry/2m | 100 | 4044 |
| shelf-cafe-backbar-2 | 100 | 3712 |
| cubicle-toilet | 256 | 3052 |
| shelf-cafe-backbar | 116 | 2944 |
| ac-unit | 140 | 2924 |
| shelf-clothing-shoes | 40 | 2724 |
| stair-leftForward | 232 | 2670 |
| stair-rightForward | 232 | 2670 |
| stair-left180 | 222 | 2622 |
| stair-right180 | 222 | 2622 |
| stair-centerForward | 212 | 2572 |
| stair-left90 | 212 | 2572 |
| stair-right90 | 212 | 2572 |
| stair-straight | 150 | 2268 |
| checkout-cafe/4m | 100 | 1972 |
| clock | 188 | 1940 |
| tactile-warning-strip | 4 | 1932 |
| cctv | 124 | 1888 |
| shelf-food-snacks | 80 | 1884 |
| lift | 144 | 1776 |
| checkout-cafe-pastry | 92 | 1756 |
| checkout-cafe/3m | 92 | 1684 |
| fence-steel-blue | 94 | 1668 |
| checkout-cafe/2m | 84 | 1396 |
| shelf-clothing-wall | 44 | 1372 |
| electrical-cabinet | 36 | 1224 |
| checkout-cafe | 60 | 928 |
| extinguisher-glass | 86 | 918 |
| shelf-ice-cream | 68 | 900 |
| roof-canopy | 56 | 840 |
| xray-scanner | 52 | 840 |
| tactile-warning | 4 | 812 |
| fence-iron | 72 | 768 |
| checkout/2m | 68 | 762 |
| checkout/3m | 68 | 762 |
| checkout/4m | 68 | 762 |
| checkout | 64 | 750 |
| shelf-clothing-table | 48 | 732 |
| gate-new | 68 | 720 |
| rail-signal | 64 | 708 |
| shelf-clothing-rail | 48 | 680 |
| vending | 40 | 676 |
| gate | 64 | 668 |
| desk | 60 | 652 |
| desk-screening | 54 | 626 |
| exit | 80 | 592 |
| exit-covered-1 | 80 | 592 |
| exit-covered-3 | 80 | 592 |
| pillar-thick | 48 | 576 |
| exit-uncovered-2 | 52 | 554 |
| exit-uncovered-3 | 52 | 554 |
| metal-detector | 48 | 540 |
| exit-uncovered-1 | 52 | 530 |
| fence-gate | 38 | 432 |
| roof-tapered | 38 | 396 |
| busstop-long | 30 | 372 |
| tvm | 30 | 372 |
| fence | 26 | 360 |
| bench-office-1 | 16 | 360 |
| checkout-generic/4m | 28 | 352 |
| clock-digital | 28 | 352 |
| door-steel-1 | 20 | 324 |
| door-glass-1 | 18 | 324 |
| checkout-generic/3m | 28 | 304 |
| roof-truss | 26 | 264 |
| busstop-short | 24 | 260 |
| checkout-generic/2m | 28 | 256 |
| light-circular | 18 | 256 |
| court-badminton | 100 | 228 |
| sidewalk-cobble | 12 | 228 |
| monitor-wall | 8 | 213 |
| checkout-generic | 28 | 208 |
| lawn | 12 | 204 |
| bin | 26 | 196 |
| court-pickleball | 88 | 192 |
| bench-wood-1 | 14 | 180 |
| tunnel-cable-rack | 4 | 176 |
| vent | 32 | 168 |
| bench-seat-1 | 20 | 156 |
| extinguisher | 12 | 146 |
| extinguisher-compact | 12 | 146 |
| door-wood-1 | 20 | 144 |
| court-divider | 52 | 132 |
| tv-double | 28 | 132 |
| sidewalk | 12 | 132 |
| sidewalk-red-brick | 12 | 132 |
| sidewalk-stripe | 12 | 132 |
| sidewalk-slate | 12 | 120 |
| psd-end | 30 | 114 |
| tv | 22 | 114 |
| noise-barrier | 46 | 108 |
| noise-barrier-half | 46 | 108 |
| traffic-light | 28 | 108 |
| sidewalk-basketweave | 12 | 108 |
| sidewalk-rose-granite | 12 | 96 |
| sidewalk-warm-stone | 12 | 96 |
| tunnel-floor-conduit | 4 | 88 |
| bench-steel-1 | 16 | 84 |
| sign-ceiling | 18 | 74 |
| monitor-ceiling | 20 | 72 |
| guidepost | 57 | 60 |
| exit-virtual | 46 | 60 |
| curtain-wall | 18 | 60 |
| glass-1x1 | 18 | 60 |
| glass-1x2 | 18 | 60 |
| glass-2x1 | 18 | 60 |
| glass-2x2 | 18 | 60 |
| glass-3x1 | 18 | 60 |
| glass-3x2 | 18 | 60 |
| sidewalk-checker | 12 | 60 |
| sidewalk-granite | 12 | 60 |
| tactile-guide | 10 | 60 |
| tunnel-wall-light | 2 | 60 |
| road | 10 | 50 |
| stair-block | 34 | 48 |
| tunnel-junction-box | 4 | 48 |
| linemap-stand | 16 | 40 |
| pillar-slim | 16 | 36 |
| hanger-post | 14 | 36 |
| hanger-roof | 6 | 36 |
| exit-doorway-1 | 10 | 26 |
| exit-doorway-2 | 10 | 26 |
| exit-doorway-3 | 10 | 26 |
| exit-doorway-4 | 10 | 26 |
| billboard-16x9-3m | 4 | 26 |
| billboard-16x9-4m | 4 | 26 |
| billboard-4x3-3m | 4 | 26 |
| billboard-4x3-4m | 4 | 26 |
| billboard-large | 4 | 26 |
| billboard-panorama | 4 | 26 |
| billboard-portrait | 4 | 26 |
| billboard-square | 4 | 26 |
| billboard-standard | 4 | 26 |
| billboard-wide | 4 | 26 |
| linemap-wall | 4 | 26 |
| noise-barrier-railing | 16 | 24 |
| roof-shell | 8 | 24 |
| light-rectangular | 6 | 24 |
| psd-end-cover | 4 | 12 |
| roof | 4 | 12 |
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

- **Rigid prefabs**: `StationRigidModelLods` sidecars under `unity/Assets/StationDesigner/Resources/ModelLods/Rigid/`, baked via `Metro / Station Game / Bake All Rigid Model LODs` or `metro bake_rigid_model_lod --prefab <PrefabName>`.
- **Train formations**: All 50 compacted formations (`A`–`L` × 2/3/4/6/8 × third-rail/catenary) use baked Low meshes in `Resources/ModelLods/TrainMeshes.asset` (`node tools/unity-assets/export-formations.mjs <dir> --lod-meshes` + `metro bake_train_lods --export-path <dir>`), saving 50.7%–67.0% triangles at `LOD2`.
- **Procedural & passengers**: Procedural builders (rails, ticket/info booths) pack 3-tier ranges with `StationMeshLodIndices`; stand-in and local soft-human passenger catalogues carry per-tier meshes.
- **Inventory refresh**: Run `metro model_lod_inventory` in the live Editor then `node tools/unity-assets/write-model-lod-inventory.mjs --strict` to refresh [unity-model-lod-inventory.md](unity-model-lod-inventory.md).
