# Unity 6 URP performance contracts

Active performance invariants for the Unity 6 URP runtime (`unity/`) and shared
React/Unity bridge (`game/src/unity-web/`). See [performance.md](performance.md)
for measurement rules and [perf-benchmarks.md](perf-benchmarks.md) for commands.

## Model detail profiles & non-active storey LODs

- **3-tier model detail** (`StationGraphicsSettings.cs`,
  `StationModelDetailConfiguration.cs`): `high` (bias `1.0`, min LOD `0`,
  other-level floor `1`), `balanced` (bias `0.7`, min LOD `0`, other-level floor
  `2`), and `low` (bias `0.4`, min LOD `1`, other-level floor `2`). Persisted in
  `PlayerPrefs` (`metro.graphics.model-detail`) and bridged via
  `graphics.get` / `graphics.set`.
- **LOD curves & hysteresis**: `FullThreshold = 0.12`, `ReducedThreshold = 0.05`,
  `Hysteresis = 0.10`, and `NativeThreshold = 1.0` drive
  `QualitySettings.meshLodThreshold`, `StationMeshLodIndices.Configure`, and
  `PassengerCrowdView` actor tier selection.
- **Non-active storey LOD step-down** (`StationVisibility.cs`,
  `StationModuleGroups.cs`, `PassengerCrowdView.cs`): Targets on non-active or
  ghosted storeys step down to `OtherLevelMeshLod` (`LOD1` in `high`, `LOD2` in
  `balanced`/`low`). `HideUi`, `Cutaway`, and `Grid`/`Cursor`/`Overlay` roles
  retain normal tier selection.
- **Mesh LOD budget**: Native 3-tier Mesh LODs target `LOD2 × 2 ≤ LOD0` (≥ 50%
  triangle reduction; exceptions for zero-triangle meshes, 2-triangle quads, and
  explicitly retained procedural paths). Compacted trains and rails pack
  shared-prefix or low-override index ranges (`StationMeshLodIndices.cs`,
  `TrainMeshLods.cs`). Full inventory:
  [unity-model-lod-inventory.md](unity-model-lod-inventory.md).

## Runtime FSR 1.0 upscaling

- **Modes & persistence** (`StationFsrUpscaler.cs`, `StationGraphicsSettings.cs`):
  `native` (`1.0`), `ultra` (`1/1.3`), `quality` (`1/1.5`), `balanced` (`1/1.7`),
  and `performance` (`0.5`), stored in `PlayerPrefs` (`metro.graphics.upscaling`)
  and exposed in Settings and `/game/unity/benchmark`.
- **Desktop / Shader Model ≥ 4.5 (`urp-fsr1`)**: When
  `SystemInfo.graphicsShaderLevel >= 45` (Windows D3D11/D3D12/Vulkan), sets URP
  `renderScale` and `upscalingFilter = FSR` directly on the active pipeline asset.
- **WebGL 2 / ES 3.0 (`webgl-fsr1`)**: Keeps URP `renderScale = 1.0` to avoid
  double scaling, renders the active game camera to a scaled `RenderTexture`,
  and executes the two-pass EASU + RCAS shader (`Resources/StationFsr1.shader`,
  `DefaultSharpness = 0.2`) directly to the backbuffer. Restores
  `camera.targetTexture = null` in `endCameraRendering` so picking and layout
  always observe full screen dimensions.

## Glass reflection camera sweep

- The active station camera renders one visible plane in the same frame. The
  mirrored view is cropped to projected pane bounds. Before cropping, its
  target width is 60% of the camera viewport on desktop (384–1152 px) or
  42% on WebGL (224–640 px). Capture range is 48 m on desktop and 32 m on WebGL.
- Windows Release (Unity 6000.6.8f1, D3D12, RTX 4080 SUPER, i7-14700KF,
  1280 × 720, High detail, native render scale). Open Tianhe Park, fast-forward
  until the Line 11 platform has an open train and walking passengers, then
  keep that simulation snapshot while moving the camera along the PSDs at
  −10 m from document y = −54 to −13. The 3.3 s sweep logged 1,895 Unity
  frame intervals with a 1.52 ms median and 2.98 ms p95. These are player-loop
  intervals. PresentMon capture was denied by the Windows ETW session permissions.
  The separate 150-frame animation take advanced 47 simulation seconds and
  observed up to 93 walking passengers at a sample point and a 202 m train
  travel span. See `.preview/unity/tianhe-same-frame/tour/` for the raw trace
  and `.preview/unity/tianhe-same-frame/reflect-check.mjs` for the capture setup.
- Tanwei PSD sweep at −10 m, Windows D3D12, RTX 4080 SUPER / i7-14700KF,
  1792 × 960, High detail, native scale. Each build ran two 100-step pans
  from document y = 27 to 37 and back with simulation paused. The previous
  384 px build recorded 1.83–1.86 ms median and 3.62–3.93 ms p95 player-loop
  intervals. The viewport-scaled build recorded 1.84–1.85 ms median and
  3.38–3.85 ms p95. Raw traces, camera script and matched crops are in
  `.preview/unity/tanwei-sharp-glass/`.

## Retained edits, batching & visibility

- **Incremental edit path**: Ordinary single-block edits, undo, and redo commit
  through paged `StationRecordPages`, sharded `StationIndex.TryCreateIncremental`
  deltas, typed local classification (`ClassifyLocal`, comparing retained
  unknown-root trees without reparsing JSON), retained
  `16 × 16 × storey × role × finish` `StationCellMeshWorkspace` chunks
  (`StageLocalWorld`), incremental `StationWalkGraphWorkspace.StageCellDelta`
  with ping-pong scratch buffers, selective `StationServiceRuntime`
  reconciliation, and versioned `delta` (`schemaVersion: 1`) bridge commits
  adopted incrementally by `game/src/unity-web/stationDelta.ts`.
- **Retained view families & incremental topology**: Local delta staging covers
  cells (with single-pass `RampSlopeCutsCore` / `PreparedRampOpenings.SlopeCuts`,
  bounded AABB + `onlyExtraRuns: true` in `StationRampCarve`, bounded thin-side
  lookup, and moved-edge `GroundWindow` diffing), signs (`StationSignView` inline
  `StationSignRepair.NormalizeJson` without full-doc fallback), structural
  modules (`pillar`, `roof`, `hanger` + indexed `StationBridgePillars` column
  Z-probe invalidation), rails and trains (`track`, `platform-edge`,
  `StationRailPlanner` `ModulesOfType("track")` + `CollectModulesOnDigCells` /
  `CollectStaticGroundHoles`, `StationTunnelShell` O(1) cell lookup,
  `ModuleConfig.Bool` `"1"`/`"0"` bridge parsing, `TrainBerthRefreshStage`
  fast-path consist matching, and incremental `TrainConsistRenderer.StagedTrainDelta`
  reusing cached livery/body geometry for added consists), openings (`gate`, `door`,
  `cubicle`, `psd-end`, `psd-end-cover`),
  exits (`VerticalModuleViews` landing-height invalidation + exit-filtered ramp
  re-projection), displays/glass/booths/guideposts (`tv`, `calligraphy`,
  `linemap`, `glass`, `booth`, `guidepost` with idempotent artwork `Bind`/`Unbind`
  and shared `TouchedCeilingColumns`), 16 m chunk-indexed surface modules
  (`StationSurfaceModuleRenderer`), 64 × 64 m chunked static equipment
  (`StationEquipmentModuleRenderer` delta patching), 64 × 64 m spatial-chunked
  equipment contact shadows (`StationContactShadowRenderer` delta matrix
  updates), straight fences/trees (`OutdoorModuleRenderer`), authored road
  networks + ambient road traffic (`StationLocalEdit.TryApplyRoadSet` with
  semantic `RoadRecordUnchanged` diffing, `StationRoadComponents.Partition`
  connected-component partitioning, and component-scoped
  `StationRoadRenderer.TryStageLocalDelta` / `RoadVehicleViews.BuildMultiComponent`),
  and zone overlay bands (`StationZoneMap.FloorsAt` + `CachedZoneBand` in
  `StationOverlayRenderer`). On the simulation side, `StationSparseTopology`
  uses jagged `int[][]` adjacency with O(|dirtySectors|) `TryUpdateIncremental`
  and `OldToNewNode` claim remapping, `StationSimulationSession` uses
  `AppendOnlyModules`/`InPlaceUpdateOnly` fast paths avoiding 76k-module scans,
  and `game/src/unity-web/stationBridge.ts` `reduce()` folds `payload.edit`
  immediately on `kind === "ack"`.
  On shipped `zoo.metro.json` (4,299 modules, 2 disconnected road networks, Unity
  6000.6.8f1 `-Graphics` EditMode
  `StationRoadDeltaPerfTests.MeasureRoadPreviewCommitEraseAndUndoOnZoo`,
  1 warmup + 3 trials, `83ec9909`), component-bounded incremental local delta
  keeps `local_edits/full_edits = 12/0` while rebuilding only `1/2` road
  components (`rebuilt_roads=1, retained_roads=1`), with medians `preview=3.14 ms`,
  `add=85.67 ms`, `erase=56.92 ms`, `undo_erase=103.88 ms`, and `undo_add=56.91 ms`
  (`-nographics`: `preview=3.25 ms`, `add=100.44 ms`, `erase=60.45 ms`,
  `undo_erase=85.73 ms`, `undo_add=60.04 ms`). On the 4-network disconnected road
  fixture (8 roads across 4 crossed networks,
  `MeasureBoundedComponentRoadPerfOnDisconnectedNetworks`, 1 warmup + 5 trials),
  single-network edits stay bounded to `1/4` components (`rebuilt_roads=2,
  retained_roads=6`) with `preview=0.13 ms`, `add=49.07 ms`, `erase=42.14 ms`,
  `undo_erase=48.88 ms`, and `undo_add=41.70 ms`.
- **GPU instancing & train compaction**: Grade `lawn`/`sidewalk` tiles, static
  equipment (`64 × 64 m` spatial chunks, `BatchThreshold = 6`), and straight
  fences/trees batch via `StationInstancedSurfaceBatch`
  (`Graphics.DrawMeshInstanced` in ≤ 1,023 slices) with instanced triangle
  picking and `HideSource`/`UnhideSource` carry hiding.
  `TrainConsistViews.CompactConsistInstance` compacts static car and gangway
  bodies per `(formationKey, part)` while preserving all `TrainDoorRig` leaves,
  material slots, glass, and signage.
- **Incremental visibility (`StationVisibility.cs`)**: `ApplyLevelChange` uses
  occupied-level counters, palette-generation-cached `Material[]` arrays,
  unchanged `renderer.enabled`/`collider.enabled`/`sharedMaterials` write
  suppression, and single-level target indexing to visit only affected storey
  bands on Q/E switches. Unchanged accepted `view.set level` commands no-op
  without running `Visibility.Apply` or `RefreshHover`.
- **Measured Tianhe Park 102-object placement & pick latency (`83ec9909` + surface finishes, `high` / `native` FSR, `0×` & `1×`)**:
  Full matrix in [perf-tianhe-object-latency.md](perf-tianhe-object-latency.md).
  `exit-virtual` and `traffic-light` now succeed on Unity's local path (`0`
  `no-candidate` unsupported cases), while local-path placement P50 and pick
  latency dropped roughly in half versus `e527757c`. However, `bridge` regressed
  to a `local-bridge-pillars + full-stage-install` fallback (`10,806.5 / 10,905.2 ms`
  on `.exe` and deterministic WASM OOM on Unity WebGL), failing the overall Max
  SLA until `bridge` returns to the local path:
  - **Unity Desktop `.exe` (Mono, D3D12)**: `100/102` OK (**99** local / **1**
    fallback on `bridge`); Paused `0×` P50 **`27.9 ms`** (local-only **`27.9 ms`**),
    Mean **`172.4 ms`**, P90 **`163.1 ms`**, P95 **`205.9 ms`**, Max
    **`10,806.5 ms`** (`bridge`; slowest local cases `road` `268 ms`, `tunnel`
    `256 ms`); Live `1×` P50 **`33.6 ms`**, Mean **`175.0 ms`**, P90
    **`153.3 ms`**, P95 **`201.9 ms`**, Max **`10,905.2 ms`**. Real-click pick
    host `ack` dropped to **`9.0 ms`** (0×) / **`10.2 ms`** (1×) median for
    Eyedropper/Select and **`19.6 ms`** / **`21.6 ms`** for Move pickup, with
    React UI adoption at **`46.2–46.5 ms`** median.
  - **Unity WebGL (IL2CPP WASM, ANGLE D3D11, `pack-20261203105124044`)**: `99/102`
    OK (**99** local / **0** fallback, **1** WASM OOM on `bridge`); Paused `0×`
    P50 **`57.3 ms`**, Mean **`76.8 ms`**, P90 **`130.3 ms`**, P95 **`168.3 ms`**,
    Max **`250.6 ms`**; Live `1×` P50 **`67.5 ms`**, Mean **`87.8 ms`**, P90
    **`150.4 ms`**, P95 **`189.7 ms`**, Max **`271.0 ms`**. Real-click pick host
    `ack` dropped to **`4.2–4.5 ms`** (Eyedropper/Select) / **`11.8–12.4 ms`**
    (Move).
  - Two harness cases return placement refusals in Unity: `exit-doorway-1`
    (`refused: exit-below-ground` on concourse `z = -5`) and `psd-end-cover`
    (`refused: floor` at `[-5, -10, -10]` on `edge-track-11-left`).

## Crowds, displays & exploded view memory

- **Desktop standalone simulation worker & hot loops (`StationLoadCoordinator.cs`, `StationServiceRuntime.cs`, `SessionPassengerFeed.cs`, `StationStatisticsFeature.cs`, `StationGameHost.cs`)**:
  On Windows standalone (`#if !UNITY_WEBGL`, opt-out via `-metroSimSync`), `StationSimulationHost`
  runs `StationSimulationSession.Advance` on a dedicated background worker thread and publishes
  lock-free immutable `StationPublishedSimFrame` snapshots (including crowd counters and reused
  immutable `StationPublishedStatistics` snapshots) with a synchronous edit/command barrier.
  10 Hz `PublishStateNow()` reads `PublishedFrame` lock-free across `StationCrowdStateContributor`,
  `StationStatisticsStateContributor`, and raw contributor caches (never blocking on `sessionLock`),
  and ambient audio streams directly via `JsonTextWriter` while suppressing duplicate silent frames.
  `StationServiceRuntime` uses flat stamped 3D cell grids (with lossless dictionary overflow fallback)
  for `PriceCrowd` and `SeparateWalkers`.
- **Crowd animation & SRP batching (`PassengerCrowdView.cs`)**: Sets fixed `localBounds` with
  `updateWhenOffscreen = false` and `shadowCastingMode = Off` (covered by instanced contact shadows),
  caches `PassengerAppearance.Look`, resolved `(clipName, AnimationClip, length)`, and static
  `PassengerSupportResolver` cell queries (zero-alloc `SupportCellKey`), hoists camera LOD
  parameters, runs pure-managed 6-plane frustum culling **before** Transform writes / LOD / tone /
  clip work (suppressing offscreen draws via `Skin.forceRenderingOff` so `StationVisibilityTarget`
  eligibility is never poisoned), aligns adjacent tick poses via O(N) two-pointer merge with
  reusable list rotation (zero per-tick dictionary copies and zero per-frame dictionary lookups),
  replaces per-actor `MaterialPropertyBlock`s with bounded 20-step shared toned materials
  (preserving exact `0.35`/`0.25` Ghost/Clear alpha on SRP Batcher), and applies a globally shared
  96-sample/frame steady `SampleAnimation` budget.
- **Live clocks, TVs & signs**: `StationClockArtwork` paints 7-segment LED digits on the CPU into
  one reused `Texture2D` per scope with a cached per-day calendar strip and lightweight
  `ClockSnapshot()`; `StationDisplayTvArtwork` / `StationTvPlatePainter` pools an isolated offscreen
  camera/canvas plus a bounded `(width, height)` `RenderTexture` pool (`MaxPooledPlateTextures = 16`)
  and GPU-copies depth-capable `RenderTexture`s (zero `ReadPixels()` in PlayMode), skips hidden
  faces, budgets PlayMode paints round-robin (`4/frame`) exclusively inside `Advance()` (PlayMode
  `StateContributor.BuildPayload` defers repaints instead of triggering unbounded synchronous
  full-station repaints on 10 Hz publishes, and raw `"displays"` caching keys on `PublishVersion`),
  and returns evicted plate textures above `16`/`64` to the RT pool; `ModuleMotionDispatch` makes
  displacement probing opt-in (`MeasureDisplacement = false` on runtime sinks), caches per-tick
  frame indices and swing-door targets, and dirty-skips unchanged or hidden bindings (same for
  `VerticalModuleRenderer.ApplyAll`).
- **Desktop URP, escalator instancing & static batching (`StationGameHost.cs`, `VerticalModuleViews.cs`, `OpeningModuleViews.cs`, `StationPrefabBatch.cs`, `StationModuleGroups.cs`)**:
  Standalone desktop runtime disables `supportsCameraDepthTexture`, `supportsCameraOpaqueTexture`,
  and `ScreenSpaceAmbientOcclusion` (skipping the DepthNormals prepass without shader recompilation),
  sets `shadowDistance = 0` / `shadowCascadeCount = 1` (`StationRenderRig` uses `LightShadows.None`),
  disables shadow casting on interior static roles (`openings`, `equipment`, `displays`, `signs`,
  `vertical`) and instanced surface/equipment batches, coarsens surface chunks to `64 × 64`, and
  caps ambient audio publishing to `10 Hz`. `VerticalModuleViews` renders all escalator/walkway
  treads and risers via `EscalatorStepInstancedDrawer` (`Graphics.DrawMeshInstanced`, zero per-step
  `MeshRenderer`s, PlayMode anchor-only `tread-0`/`tread-last`, single zero-triangle proxy renderer
  per band for `StationVisibilityTarget` Base/Ghost/Clear/Hidden/Section parity, pooled meshes, and
  frustum culling). `StationPrefabMeshTemplate` merges same-material child meshes across all Unity 6
  multi-LOD tiers (`lodCount > 1`), `StationInstancedSurfaceDrawer` frustum-culls batches with a
  `0.25 m` margin and caches `enableInstancing`/`lodCount`, `StationEquipmentModuleRenderer` lowers
  `EquipBatchThreshold` to `3` and compacts remaining singletons, and `OpeningModuleViews` merges
  static opaque PSD parts per `(run, material)`, compacts `Gate`/`Door`/`Cubicle` static subtrees,
  and GPU-instances repeated `psd-end:cover` runs (`≥ 128` per band).
  *(Measured negative experiments to keep off: Win64 D3D12 `GraphicsJobMode.Native` caused severe
  sync stalls — 2.91 FPS / 559.6 ms worst on Tianhe Regular Low in `.preview/perf/perf60-pass2-gfxjobs/`;
  `glTF-pbrMetallicRoughness.shadergraph` ships with `m_DOTSInstancing: false`, so URP GPU Resident
  Drawer would skip glTFast renderers; `QualitySettings.maxQueuedFrames = 1` on Win64 D3D12
  eliminated the 2-frame render-queue sawtooth (`jit99` `8.4 → 2.7 ms`) but serialized Main + Render
  + GPU and halved FPS (`paused` `175 → 90 FPS`, `live1x` `95.8 → 57.5 FPS`, `live16x` `58.1 → 34.8 FPS`);
  `-force-d3d11` was 2.7× slower on Tianhe static draw submission (`7.85 → 21.52 ms` avg).)*
- **Tianhe Park large-camera-swing frame pacing (`1%` / `0.1%` lows, `.preview/perf/tianhe-camera-swing/run-swing-bench.mjs`)**:
  Interactive large camera swings (wide 360° orbit, fast whip orbit, wide pan sweep, zoom in/out,
  mixed orbit+zoom) on Tianhe Park previously suffered severe 80–237 ms spikes due to:
  1. **Hover picking during camera drags & O(N) picking** (`game/src/unity-web/pointerInput.ts`,
     `StationScenePicker.cs`, `StationCellView.cs`): middle-drag orbit and unclaimed right-drag pan
     still emitted `pointer.move` hover picks (~60 Hz) that linearly scanned every module/cell; fixed
     by suppressing `pointer.move` during camera drags, cancelling queued hover rAF on middle-down,
     indexing scene picks with a 2-level `RecordGroup` + `16 m × 16 m` XY spatial DDA grid + precomputed
     AABB/visibility/role slabs, and pre-warming `StationScenePicker`, `StationCellTool`, and
     `StationEditHost` after station load.
  2. **Bridge / React / WebView2 churn during continuous drags** (`game/src/unity-web/stationBridge.ts`,
     `StationSectionView.cs`, `StationGameHost.cs`, `StationDesktopUiPresenter.cs`, `SessionPassengerFeed.cs`,
     `StationRoadView.cs`): returning `current` unchanged in `reduce()` for empty revision-unchanged acks;
     zero-reparse fast path for `camera.orbit`/`pan`/`zoom` with minimal `{ revision }` acks; zero-`JObject`
     camera pose, crowd state (`StationCrowdStateContributor.BuildJson`), and desktop UI reply streaming;
     raw-JSON contributor caches for `render`, `psd`, `exit`, `roads`, `overlays`, and `sign`; and capping
     `StationDesktopUiPresenter.UploadLatestSharedFrame()` to once per `Time.frameCount`.
  3. **Crowd frustum re-entry / LOD / spawn bursts & draw-call fan-out** (`PassengerCrowdView.cs`,
     `StationModuleGroups.cs`, `StationVisibility.cs`, `StationWorldView.cs`, `StationSimulationSession.cs`):
     stopped marking culled actors `AnimationDirty`; budgeted frustum re-entry & clip-change animation
     samples (`MaxSteadyAnimationSamplesPerFrame = 96`, 24 reserved for near/clip-change + round-robin),
     LOD mesh swaps (`MaxLodMeshSwapsPerFrame = 48`), cold prefab spawns (`MaxNewSpawnsPerFrame = 24`),
     and initial sample bursts (`MaxInitialSamplesPerFrame = 128`, keeping deferred unsampled actors
     hidden for 1 frame); disabled desktop `skinnedMotionVectors`/`receiveShadows` and used `SkinQuality.Bone2`
     on distant LOD1/2 actors; coalesced `StationInstancedSurfaceDrawer.SubmitNow()` across same-key
     visible chunks (**1,504 → ~425** instanced draw calls/frame, 3.5× reduction); cached `StationFrameSinks`
     snapshots and `StationSimulationSession.DoorFrames()` `DoorEdgeMeta[]`.
  - **Measured Unity Desktop standalone camera-swing results** (`83ec9909` + surface
    finishes, `.preview/perf/tianhe-camera-swing/unity-exe-refresh-83ec9909.json`;
    RTX 4080 SUPER, i7-14700KF, Win64 Mono D3D12, `1600×900`, `native` FSR, 12 s
    continuous large-camera-swing choreography per case):
    - `paused-high-showLevels-mouse`: **168.5 FPS** (`1%` **17.5 ms** / 57.2 fps, `0.1%` **25.4 ms** / 39.4 fps, max **41.6 ms**, `jit99` **11.9 ms**, `>33/50 ms` **1/0**)
    - `paused-high-showLevels-bridge`: **159.9 FPS** (`1%` **16.0 ms** / 62.5 fps, `0.1%` **17.2 ms** / 58.2 fps, max **17.4 ms**, `jit99` **11.7 ms**, `>33/50 ms` **0/0**)
    - `live1x-high-showLevels-mouse` (`2,345 pax`): **80.8 FPS** (`1%` **34.5 ms** / 29.0 fps, `0.1%` **35.9 ms** / 27.9 fps, max **35.9 ms**, `jit99` **23.3 ms**, `>33/50 ms` **14/0**)
    - `live1x-high-showLevels-bridge` (`2,602 pax`): **73.9 FPS** (`1%` **34.3 ms** / 29.2 fps, `0.1%` **35.3 ms** / 28.4 fps, max **35.3 ms**, `jit99` **22.1 ms**, `>33/50 ms` **7/0**)
    - `live1x-high-selectPan-mouse` (`2,782 pax`): **59.3 FPS** (`1%` **32.0 ms** / 31.3 fps, `0.1%` **33.5 ms** / 29.9 fps, max **33.5 ms**, `jit99` **20.0 ms**, `>33/50 ms` **1/0**)
    - `live1x-high-hideUi-mouse` (`2,962 pax`): **80.9 FPS** (`1%` **24.1 ms** / 41.4 fps, `0.1%` **26.0 ms** / 38.4 fps, max **26.0 ms**, `jit99` **9.2 ms**, `>33/50 ms` **0/0**)
    - `live1x-high-hideUi-bridge` (`2,933 pax`): **76.0 FPS** (`1%` **24.4 ms** / 40.9 fps, `0.1%` **27.3 ms** / 36.6 fps, max **27.3 ms**, `jit99` **9.3 ms**, `>33/50 ms` **0/0**)
    - `live1x-low-showLevels-mouse` (`2,907 pax`): **87.6 FPS** (`1%` **27.2 ms** / 36.8 fps, `0.1%` **28.3 ms** / 35.4 fps, max **28.9 ms**, `jit99` **15.5 ms**, `>33/50 ms` **0/0**)
    - `live16x-high-showLevels-mouse` (`2,869 pax`): **65.2 FPS** (`1%` **40.0 ms** / 25.0 fps, `0.1%` **44.9 ms** / 22.3 fps, max **44.9 ms**, `jit99` **22.3 ms**, `>33/50 ms` **40/0**)
    - `live16x-high-showLevels-bridge` (`3,915 pax`): **52.8 FPS** (`1%` **44.3 ms** / 22.6 fps, `0.1%` **53.1 ms** / 18.8 fps, max **53.1 ms**, `jit99` **22.1 ms**, `>33/50 ms` **38/1**)
- **Measured Unity Desktop standalone playback results** (`83ec9909` + surface finishes,
  `build-20261203082808240`, [perf-benchmark-matrix.md](perf-benchmark-matrix.md);
  RTX 4080 SUPER, i7-14700KF, Win64 Mono D3D12, `1600×900`, 16×, `native` FSR,
  `477–480` ticks per 30 s):
  - `zoo` Low Regular: **277.9 FPS** (1% low **139.9**, worst **17.7 ms**, Unity RAM **2.60 GB**, OS WS **3.61 GB**)
  - `tanwei` Low Regular: **202.7 FPS** (1% low **109.4**, worst **23.3 ms**, Unity RAM **2.33 GB**, OS WS **3.46 GB**)
  - `tianhe` Low Regular: **68.1 FPS** (`68.0–68.8` across all 15 detail/FSR modes; 1% low **30.2**, `29.9–31.0`; worst **37.7 ms**, `35.0–44.1`; peak Unity RAM **7.24 GB**, OS WS **5.29 GB** — **≥ 60 FPS / ≥ 30 1% low / < 60 ms target met**)
  - `tianhe` High Regular: **68.3 FPS** (1% low **30.0**; worst **38.4 ms**; peak Unity RAM **7.29 GB**, OS WS **5.23 GB**)
  - `tianhe` Low Exploded: **93.6 FPS** (`92.4–94.1` across all 15 detail/FSR modes; 1% low **47.9**, `47.1–53.5`; worst **27.3 ms**, `23.2–29.9`; peak Unity RAM **3.56 GB**, OS WS **4.53 GB** — **≥ 75 FPS / ≥ 35 1% low target met**)
  - `tianhe` High Exploded: **93.2 FPS** (1% low **53.5**; worst **23.2 ms**; peak Unity RAM **3.55 GB**, OS WS **4.46 GB**)
- **Measured Unity WebGL playback results** (`83ec9909` + surface finishes,
  `pack-20261203105124044`, [perf-benchmark-matrix.md](perf-benchmark-matrix.md);
  Chrome 158 hardware GPU RTX 4080 SUPER, `1600×900`, 16×, `native` FSR,
  `474–480` ticks/30 s; excludes `#if !UNITY_WEBGL` background sim worker, desktop
  URP tuning, and interior shadow-caster toggles):
  - `zoo` Low Regular: **51.65 FPS** (1% low **9.52**, worst **205.7 ms**, Chrome OS WS **3,307 MB**); Exploded: **59.66 FPS** (1% low **27.33**, worst **176.1 ms**)
  - `tanwei` Low Regular: **39.49 FPS** (1% low **4.54**, worst **324.5 ms**, Chrome OS WS **3,927 MB**); Exploded: **58.22 FPS** (1% low **20.62**, worst **164.8 ms**)
  - `tianhe` Low Regular: **10.92 FPS** (1% low **2.57**, worst **489.4 ms**, Chrome OS WS **5,790 MB**)
  - `tianhe` High Regular: **10.83 FPS** (1% low **2.59**, worst **490.7 ms**, Chrome OS WS **5,836 MB**)
  - `tianhe` Low Exploded: **16.28 FPS** (1% low **3.82**, worst **305.4 ms**, Chrome OS WS **6,544 MB**)
  - `tianhe` High Exploded: **16.25 FPS** (1% low **3.80**, worst **302.0 ms**, Chrome OS WS **6,559 MB**)
  *(Note: `zoo` and `tanwei` WebGL `regular` runs still show periodic `200–350 ms` frame spikes lowering 1% low despite the strong average FPS gains.)*
- **Exploded view (`StationExplodedTrayBuilder.cs`, `StationExplodedView.cs`)**:
  Borrows the active `StationFinishLibrary`, builds only service-track consists
  using `CompactConsistInstance`, keeps `StationInstancedSurfaceBatch` props
  GPU-instanced with zero-allocation tray-drag offset tracking, lazily clones
  selection-tint materials on demand, pauses hidden editor frame sinks
  (`IStationActiveDuringExplodedView`) and instanced drawers while open,
  releases temporary build tables on completion, and clears native mesh buffers
  synchronously on close (plus `GC.Collect()` on WebGL close).

## WebGL memory & Cloudflare packaging

- **Wasm32 4 GiB ceiling**: `webGLMaximumMemorySize` stays pinned at `4096`
  (`unity/ProjectSettings/ProjectSettings.asset`, effective ceiling ~4,080 MiB).
  Never raise above `4096` (triggers Emscripten memory64/`BigInt` startup
  failure).
- **Low-memory WebGL open/save**: Single-pass streaming `JsonTextReader` load
  (`StationDocumentStreamingReader.cs`) with interned cell strings/tags/`CompactStringMap`
  finishes and canonical on-demand `RawJson` synthesis (zero full-save `JObject` DOM),
  deferred `TrainCatalogue` staging (`BuildWeb.cs` → `Resources/MetroWebTrains`),
  lazy cell picking (`StationCellViewRequest.LazyPickGeometry` with 32-chunk LRU cache
  and reusable upload buffers), deferred `StationWalkGraphScratchPool` allocation for
  stations ≥ 16,384 walk nodes, frame-yielded `OpenYielded` pre-read visual release
  whenever `IsLargeStation(document) || json.Length >= 4_000_000`, skipped throwaway
  `station.resync` on WebGL `/game/unity/benchmark`, streamed 16 KiB SHA-256
  (`HashEnvelope`), and 32 KiB batched WebGL commit/save envelopes (`StationGame.jslib`).
  On Tianhe Park WebGL (`?metroLoadProbe=1`), this cuts native reserved at load start from
  `1,553 → 680 MiB`, live managed heap after parse+index from `702 → 278 MiB`, after
  world build from `946 → 341 MiB`, and after simulation stage from `1,141 → 504 MiB`,
  passing all 30/30 Tianhe WebGL benchmark combinations (`regular` + `explode`, all
  3 detail tiers × 5 FSR modes) on attempt 1.
- **Lossless raw-JSON coalesced WebGL autosave (`game/src/unity-web/webglAutosave.ts`, `StationGameHost.cs`)**:
  Splits the complete host `documentText` directly into raw JSON root values
  and ordered raw JSON slices for `cells`, `modules`, and `lines` (never passing
  untouched metadata or records through JS `JSON.parse`/`Number`), and applies
  raw sequential host commit deltas (`changedCellsJson`, `changedCellIndices`,
  `changedModulesJson`, `changedModuleIndices`, `linesJson`, plus editable
  header fields, omitting duplicate parsed record bodies on the wire) while
  gating `CanBuildDeltaCommitPayload()` on
  `StationLocalEdit.CanRepresentHeaderInDelta` and
  `!HasReorderedRecords`. Preserves own root `__proto__` properties, >53-bit
  integer tokens, host-preserved extra fields, and exact host array order across
  additions, in-place edits, deletions, undo, and redo (`ReorderedCells`
  handles grade-hole remove+append in O(|delta|)). Enforces
  `(sessionId, stationEpoch, baseRevision)` sequence coherence and final-sequence
  target-index validation after removals and insertions for both existing and
  inserted raw cell/module records (rejecting impossible, wrong in-range,
  conflicting, or missing indices, discarding failed reconstructions before
  writing, and recovering via `station.resync`).
  Local delta commits never scan or encode synchronously inside `adopt()` /
  `noteCommit()`: full host envelopes are reused directly, delta encoding
  coalesces outside input handling via `requestIdleCallback`/`setTimeout`, and
  `pagehide`, `visibilitychange(hidden)`, `beforeunload`, and interval timers
  retain a synchronous unload-safe fallback without a bridge round trip.
  Replacement commands (`station.openDemo`, `station.open`, `station.new`)
  register intent via `stationBridge.send(..., { beforeSend })` and invalidate
  `AUTOSAVE_KEY` before writing so quota failures never resurrect a stale
  station on reload. On packaged Tianhe Park WebGL (`151,852` cells,
  `16,805,093 B` envelope, headless Chrome SwiftShader, idle machine, 1 warmup
  + 6 local delta `face.paint`/undo/redo edits, 5 cold + 5 prepared `pagehide`
  trials per pack, `writesDuringBurst = 0` across all runs):
  - Plan 39 (`pack-20261123184339044`, UI-projected lossy `serialize(station)`):
    `editToAdopt` median `137.55 ms` (`115.2–212.2`), JS `adopt` median
    `0.80 ms` (max `1.4`), cold `pagehide` median `53.30 ms` (`51.1–89.1`),
    prepared `pagehide` median `12.40 ms` (`8.8–15.2`).
  - Plan 40 (`pack-20261123190031490`, `JSON.parse`/`stringify` envelope):
    `editToAdopt` median `128.35 ms` (`112.5–167.0`), JS `adopt` median
    `0.70 ms` (max `6.9`), cold `pagehide` median `104.70 ms` (`101.8–119.9`),
    prepared `pagehide` median `11.80 ms` (`9.7–14.7`).
  - Plan 41 (`pack-20261123211811350`, raw-JSON lossless + exact host order):
    `editToAdopt` median `115.65 ms` (`110.1–139.7`, vs `362.45 ms` synchronous
    pre-Plan-39 baseline), JS `adopt` median `0.70 ms` (max `5.6`, vs `73.20 ms`
    synchronous baseline), cold `pagehide` median `116.80 ms` (`114.9–118.6`),
    prepared `pagehide` median `10.70 ms` (`10.5–11.1`).
  - Plan 42 (`pack-20261123220057312`, raw-JSON lossless + final-position
    validation + FIFO adoption-gated queue): `editToAdopt` median `116.65 ms`
    (`110.2–160.4`), JS `adopt` median `0.70 ms` (max `1.3`), cold `pagehide`
    median `110.00 ms` (`108.6–115.4`), prepared `pagehide` median `9.70 ms`
    (`9.3–10.5`).
  - Quota outcome (separate from successful persistence): all `10/10` Tianhe
    flushes per pack generated valid `16.8 MB` envelopes (`16,805,127 B` on
    Plan 41 & Plan 42) and hit Chrome's 5 MB `localStorage` `QuotaExceededError`
    cleanly (`0/10` persisted, no uncaught error); successful persistence, quota
    retry, invalid-position rejection + resync recovery, and byte-identical
    reload were verified separately on the smaller `Plan42Fixture` station.
- **Brotli deploy bundles** (`tools/unity-web/stage-deploy.mjs`,
  `local-worker.mjs`, `unity/wrangler.jsonc`): Stages only public
  `StationGameLocal.unity` packs (rejecting local-only `StationGameLocalWeb*`
  passenger scenes), Brotli-compresses split `.wasm`/`.data` files into
  `≤ 20 MiB` `.brpartN` chunks (within Cloudflare's 25 MiB per-asset and 100 MB
  response limits), and pipes them zero-copy via `FixedLengthStream` under
  `/game/unity/*` (including `/game/unity/benchmark` and
  `/game/unity/benchmark/en`).

## Windows standalone `.exe` & in-app benchmark

- **Deferred train loading (`BuildWindows.cs`, `BuildWeb.cs`)**: Both Windows
  (`Resources/MetroWindowsTrains`) and WebGL (`Resources/MetroWebTrains`) builds
  stage a `TrainCatalogue` backed by `Resources` paths so the 50 formations load
  on demand (and release via `TrainCatalogue.ReleaseDeferredPrefabs()` between
  large stations) instead of stalling initial scene preload; the authoring scene
  and catalogue retain direct references.
- **Single-file portable build**: `npm run build:unity:windows` builds an
  isolated Win64 `Release` player + `MetroEditorWebView.exe` +
  `game/dist-unity-ui` and packs `.preview/unity/StationDesigner.exe`
  (`-benchmark` launches directly to `/game/benchmark`).
- **Native frame recorder (`StationBenchmarkRecorder.cs`)**: Handles
  `benchmark.mode`, `benchmark.start`, `benchmark.stop`, and `benchmark.info`,
  recording Unity `Time.unscaledDeltaTime`, simulation ticks, `Total Used Memory`
  (`ProfilerRecorder`), and `SystemInfo` hardware facts so desktop standalone
  and Editor runs measure native D3D11/D3D12/Vulkan pacing instead of WebView2's
  offscreen `requestAnimationFrame` cadence.

## Simulation parity

- **Sparse hierarchical routing** (`StationSparseRouter.cs`,
  `StationServiceRuntime.cs`): Shares the web `ReverseCoarseTree` region
  search, field-free `excludedServer >= 0` region A*, `16 MiB` reverse-field
  LRU, and same-tick cold-field warmup in `StepSparseRouting`. Legacy fallback
  paths retain stale heap pop skipping, flat congestion caching, and
  lift-inclusive Union-Find reachability (`StationRoutePlanner.cs`).
- **Road traffic scaling** (`StationRoadLayout.cs`, `StationRoadTraffic.cs`):
  Matches web lane-scaled signal greens and capacity-metered arrival scheduling
  (pinned by `StationRoadTests`).
