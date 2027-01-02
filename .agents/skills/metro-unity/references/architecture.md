# Unity C# architecture, coordinates, audio & parity oracles

Detailed reference for `unity/Assets/StationDesigner/` and `tools/unity-parity/`.
For WebView2 bridge and UI shell architecture, see
[metro-unity-ui](../../metro-unity-ui/references/bridge-v2.md).

## Assembly dependency graph

```text
Metro.Sim (noEngineReferences)
  ▲
  ├── Metro.Build (noEngineReferences)
  │     ▲
  │     ├── Metro.Persistence (noEngineReferences, Unity.Newtonsoft.Json)
  │     └── Metro.View (UnityEngine)
  │           ▲
  └───────────┴── Metro.App (+ Metro.Runtime, Unity.InputSystem, Unity.ugui)
                    ▲
                    ├── Assembly-CSharp-Editor (Editor-only + Unity.Pipeline + glTFast)
                    ├── Metro.EditModeTests (Editor + TestAssemblies + Newtonsoft.Json.dll)
                    └── Metro.PlayModeTests (TestAssemblies + Newtonsoft.Json.dll)
```

Boundary rules pinned by `unity/tests/runtime-layering.test.mjs` and the four
project layers in `tools/unity-parity/check-unity-compile.ps1`:

- `Metro.Sim`, `Metro.Build`, and `Metro.Persistence` set
  `"noEngineReferences": true` so pure simulation, document, and serialization
  code stays decoupled from `UnityEngine`.
- `Metro.Persistence` is the sole JSON boundary (`Unity.Newtonsoft.Json`); never
  reference `Newtonsoft.Json` from `Metro.Sim`, `Metro.Build`, or `Metro.View`.
- `Metro.EditModeTests` and `Metro.PlayModeTests` set
  `"overrideReferences": true` with `"precompiledReferences": ["Newtonsoft.Json.dll"]`
  to inspect persistence JSON contracts directly.

## Key C# file map (`unity/Assets/StationDesigner/`)

| Folder / Assembly | Key files |
| --- | --- |
| `Runtime/Sim/` (`Metro.Sim`) | `StationClock`, `SimulationScheduler`, `SimulationRng`, `StationBlockAxis`, `StationBlockPlans`, `StationRailSwitch`, `StationModuleAlign`, `StationWalkGraphBuilder`, `StationWalkGraphWorkspace`, `StationRoutePlanner`, `StationSparsePolicy`/`Topology`/`Router`, `StationSimulationSession`, `StationServiceRuntime`/`Doors`/`Frames`, `StationPassengerWalking`, `StationActivityStops`, `StationTrainPose`, `StationRoadTraffic`, `StationStatistics` |
| `Runtime/Build/` (`Metro.Build`) | `StationDocument`, `StationRecordPages` (256-record pages), `StationIndex` (`TryCreateIncremental`), `ModuleFacts`, `StationFootprints`, `StationBuildDirections`, `StationCellPlans`, `StationManualWall`, `StationWallProfiles`, `StationEraseSelection`, `StationQuickBuild`, `StationEditPlanning`, `StationCellEditPlanning`, `StationWallAim`, `StationCeilingAim`, `StationRampPlanning`/`Carve`, `StationStairSlides`, `StationLiftPlanning`, `StationFacilityPlanning`, `StationModuleRuns`, `StationLineDefaults`, `StationRoofPlanning`, `StationPillarPlanning`, `StationHangerPlanning`, `StationRailPlanning`, `StationTunnelShell`, `StationSurfacePlanning`, `StationZonePlanning`, `StationFinishEdits`, `StationSignEdits`/`Layouts`, `StationExitSnapping`, `StationPlatformDoorways`, `StationPsdEndRules`, `StationRoadDocument`/`Layout`/`Details`/`Edits` |
| `Runtime/Persistence/` (`Metro.Persistence`) | `StationSaveV1`, `StationSaveCandidate`, `StationDocumentReader`, `ModuleFactsReader`, `StationLocalEdit`, `StationHostEdits`, `StationCellEdits`, `StationModuleEdits`, `StationLiftEdits`, `StationRoadWrites`, `StationCellNormalization`, `StationDayRepair`, `StationGridRepair`, `StationLineRepair`, `StationSignRepair` |
| `Runtime/View/` (`Metro.View`) | `StationCoordinates`, `ModulePlacement`, `ModuleViews`, `StationModuleLevels`, `StationCeilingMounts`, `StationOutdoorSurfaceLift`, `StationOutdoorConnections`, `StationConnectionDependencies`, `StationPlatformInsets`, `StationRampOpenings`, `StationPlanFaces`, `StationCellMesher`, `StationCellMeshWorkspace`, `StationVisibility`, `StationViewCommands`, `StationCameraState`/`Controller`, `StationRailGeometry`/`Meshes`, `StationExplodedLayoutPlan`/`Connections`, `ModelDetailTier`, `ModelTierMeshLibrary`, `RuntimeCatalogue`, `TrainCatalogue`/`Consist`/`Formations`, `AnimePeopleCatalogue`/`Anchor`/`Generator`, `PassengerAppearance`, `StationStaffUniforms` |
| `Runtime/App/` (`Metro.App`) | `StationGameHost`, `StationLoadCoordinator`, `StationWorldView`, `StationCommandRouter`, `StationDesktopUiPresenter`, `StationDesktopCursors`, `StationBenchmarkRecorder`, `StationPlayerBenchmark`, `StationEditProfiling`, `StationBindingReport`, `StationTools`, `StationPointerRouter`, `StationScenePicker`, `StationEditSession`, `StationPlacementPreview`, `Station{Cell,Paint,Zone,Rail,Tunnel,Surface,Roof,Pillar,Lift,Road}Tool`, `StationRenderRig`, `StationSkySystem`, `StationSectionView`/`Drag`, `StationExplodedView`, `StationStatisticsFeature`, `StationGraphicsSettings`, `StationModelDetailConfiguration`, `StationFsrUpscaler`, `StationGlass`, `StationGlazing`, `StationFixtureReflections`, `StationBulbLights`, `StationGlassReflections`, `StationMaterials`, `GeometryKit`, `ModuleMotion`, `TrainDoorRig`, `StationFamilyRenderers` |
| `Runtime/App/Views/` (`Metro.App`) | `StationCellView`, `StationFinishLibrary`, `StationModuleGroups`, `StationPrefabBatch`, `StationStructureModuleViews`, `StationContactShadows`, `BoothModuleViews`, `OutdoorModuleViews`, `VerticalModuleViews`, `OpeningModuleViews`, `StationTvmStyle`, `StationGateStyle`, `PsdReturnTrim`, `TrainConsistViews`, `TrainLiveryBinder`, `TrainLampRig`, `PassengerCrowdView`, `SessionPassengerFeed`, `StationRoadView`, `RoadVehicleViews`, `StationExplodedTrayBuilder`, `StationGridRenderer`, `StationOverlayViews`, `StationZoneMap`, `StationSignView`/`TextureCache`, `StationExitArtwork`, `PsdHeaderArtwork`, `StationDisplayArtwork`, `StationDisplayTvArtwork`, `StationTvPlatePainter`/`Schedule`, `StationLineMapArtwork`, `StationClockArtwork`, `StationCalligraphyArtwork`/`FaceCache`, `StationRailSignalArtwork` |
| `Editor/` (`Assembly-CSharp-Editor`) | `StationGameScene`, `RuntimeCatalogue`, `TrainCatalogueBuilder`, `AnimePeopleLibraryBuilder`, `AnimePeopleWebExporter`, `ModelTierPrefabBuilder`, `StationGraphicsProjectSettings`, `BuildWindows`, `ImportAssets`, `ImportCityWayfinding`, `StationGameSmoke`, `StationStoreyVisibilityProbe`, `StationBindingReportCommand`, `StationEditorReactOverlay`, `StationDesignerIcon.png` |
| `Resources/` | `StationFinish`, `StationContactShadow`, `StationSignFace`, `StationTrainBeam`, `StationTrainFlare`, `StationSky`, `StationGrid`, `StationSection{Lit,Unlit}`, `StationHighlight`, `StationExplodedGuide` shaders; `StationSection{Clip,Depth}.hlsl`, `StationFinishRelief.hlsl`, `StationFixtureReflection.hlsl`, `StationGlassReflection.hlsl`, `StationTrainBeamLight.hlsl`; `StationGlassRef.mat`, `StationUnlitTransparentRef.mat`; `StationFinishes/`, `StationGlazing/`, `Posters/`, `LineMaps/`, `CityTrainMarks/`, `ModelTiers/{High,Balanced,Low}/` |
| `Tests/` | `Tests/EditMode/*Tests.cs` + `*-oracle.json` fixtures; `Tests/PlayMode/{BootstrapPlayTests,StationCctvMonitorPlayTests,StationExplodedViewPlayTests,StationModelTierSwitchPlayTests}.cs` |

## Coordinates, handedness & flat-box winding

- **Single conversion point (`StationCoordinates.cs`):** Saved documents,
  `Metro.Sim`, and `Metro.Build` stay in document axes `(x, y, z)` (`StoreyHeight = 5`,
  `LevelMinSteps = -8`, `LevelMaxSteps = 6`; integer `Facts.Z` indexes storeys
  while `Facts.ExactZ` keeps fractional wall-mounted/vertical heights preserved
  across `ModulePlacement.Position`, `OpeningModuleViews.Pivot`,
  `BoothModuleViews.Pivot`, `StationStructureModuleViews`, and
  `StationModuleGroups.BuildWallGlassGeometry` — where floor-standing curtain walls
  lifted by `StationOutdoorSurfaceLift` over raised `sidewalk`/`lawn` tiles shrink
  their height to `spec.H - lift` so every panel's top terminates on the exact integer
  metre `ExactZ + 1 + spec.H` and stacked upper rows stay at `0 m` lift).
  `StationCoordinates.Point(x, y, z)` maps `(x, y, z)` → Unity world `(x, z, y)`.
  Never add implicit `+0.5` or `+1` in raw `Point` conversions; use `CellCenter`
  and `FloorTop` explicitly.
- **Quarter-turns (`ModuleRotation`):** Saved counter-clockwise turns map to
  `-90° * rot` Unity yaw (`YawPerTurn = -90f`).
- **Local builder space & glTFast nuances:** Family builders receive a parent
  `Transform` already positioned in world space — never swap axes a second time.
  Opening GLBs wrap Z-up content in a `-90°` X node, so swing door hinges rotate
  about `OpeningAxis.Z` rather than local Y. Measure mirrored glTFast cabinets
  in holder space (`TryMeasureGateJambInHolder`), skip `ModulePlacement.RunCentre`
  on corner-pivoted `court-{pickleball,badminton,divider}` prefabs, and guard
  `MeshTopology.Lines` submeshes (`court-net-mesh`) before `GetTriangles(...)`.
- **Flat-shaded outward winding (`GeometryKit.BoxFaces`, `LocalMesh` & `StationRailMeshes`):** Procedural
  boxes and extruded profiles in `BoothModuleViews`, `VerticalModuleViews`,
  `PsdReturnTrim`, and previews must emit 24 per-face vertices via `BoxFaces.Append*`
  (or flat-shaded outward-wound custom meshes via `GeometryKit.LocalMesh` /
  `LocalBoxMesh`, such as `BoothModuleViews.BuildProfilePrism` and `ScreenCube()` with
  `1 - v` LCD UVs matching glTFast's flipped `ticket-booth.glb` `screen` texture), and
  procedural rail runs in `StationRailMeshes.RailMeshBin` (`Box` via 24-vertex
  `OrientedBox`, `Tube`, and capped `RibbedInsulator`) must keep positive outward
  signed volume with crisp per-face normals so triangles wind outward under backface
  culling without smoothed corner normals or culled exterior track-bed walls
  (`MeshWindingTests`, `StationRailGeometryTests`). Camera snapshots map Unity `right`/`up`/`-forward` back to
  document axes for React's `ViewCube`.

## Feature registration & per-world lifecycle

- Features self-register via `[RuntimeInitializeOnLoadMethod]` into
  `StationRenderers`, `StationCommandHandlers`, `StationFrameSinks`, and
  `host.RegisterStateContributor(...)`; `StationGameHost` holds no per-family
  branches.
- `StationLoadCoordinator` stages the candidate `StationWorldView` before
  disposing the outgoing world (`BeforePreviousDispose` fires right before old
  world teardown). Every `IStationViewRenderer` singleton must key state per
  `StationWorldView` and prune only `IsDisposed` worlds in `Release()`.
  For non-blocking desktop startup, `StationLoadCoordinator.OpenPreReadYielded`
  accepts a background-parsed `StationReadResult` and optional pre-built
  `StationSimulationSession` (`StationSimulationHost.StagePrebuiltSession`),
  drives `StationWorldView.BuildYielded` (yielding between renderers), and
  runs `IStationYieldedViewRenderer` implementations such as
  `StationCellRenderer.BuildYielded` (off-thread `StationCellMeshWorkspace.Create`
  + `10 ms` time-sliced `EnumerateChunkMeshesDirect`).
- Host-initiated browser artwork requests (signs, PSD headers & decals, street
  exits, calligraphy, train cab marks) must publish via
  `StationGameHost.PublishOutbound` so desktop/Editor WebView2 receives
  them (`StationSignTransportTests`). Sign and PSD artwork requests carry
  `document.City` (`cityStyle`) across all 12 cities, signs also round-trip per-face
  `frontBg`/`backBg` grounds (explicit `null` resets to the city default on
  `sign.commit`; `StationSignView.DefaultBgHexForCity` / `UsesDarkRods` mirror all
  12 defaults/rods), and `OpeningModuleViews.PsdBottomTrimSlot` mirrors city-specific
  PSD bottom trims (`Steel` for Chongqing/Shanghai/Chengdu, `Black` for Xi'an, line
  colour for the remaining 8). All 12 cities' TVMs and classic/modern turnstiles
  re-skin promoted `Tvm.prefab` / `Gate.prefab` / `GateNew.prefab` assets at runtime
  without GLB re-exports via `StationTvmStyle` (built through
  `StationEquipmentModuleRenderer.BuildTvm` with glTFast `baseColorFactor` tinting,
  baked flipped-V `Resources/TvmArt/{screen,marquee}-<city>-{zh,en}.png` bilingual
  LHS line-map / RHS fare-grid UI and marquees across all 12 cities including Guangzhou,
  and live `exit.locale` refresh via `StationEquipmentModuleRenderer.RefreshTvmLocale`)
  and `StationGateStyle` (applied before
  `CompactGateInstance` with `StyleTag(city, modern, lineHex)` cache isolation,
  `StationGlass.MakeTransparent` for translucent wings, and
  `OpeningBuilder.SharedUnitCube` cabinet-bounded accents; both renderers invalidate
  affected modules on `CityChanged` and primary line colour edits in
  `TryStageLocalDelta`).
  Billboards, TV departure boards, city line maps, reference-city train nose
  marks, digital/analogue clocks, and zone labels render natively in C# via
  `Resources/{Posters,LineMaps,CityTrainMarks}` and `NotoSansSC.ttf`.
  Live `rail-signal` aspects are driven by `StationRailSignalArtwork` (self-registered
  `IStationFrameSink` + per-world `WorldState.RailSignals` on
  `StationStreetModuleRenderer.Active`), querying `StationTvSchedule.TryNearestTrain`
  from each signal's cell centre `(x + 0.5, y + 0.5, z)` to mirror Web's
  `PlateSystem.updateRailSignals` (red on `None`/`Approach`, green on
  `Berth`–`Depart`, keeping `signal-lamp-2` unlit and preserving Ghost/Clear/cutaway
  overrides via `StationWorldView.RecaptureArtwork`; `StationRailSignalTests`).
- **Lock-free state publishing & TV repaint ownership (`StationLoadCoordinator`,
  `StationGameHost`, `SessionPassengerFeed`, `StationStatisticsFeature`,
  `StationDisplayTvArtwork`, `StationTvPlatePainter`):**
  `StationSimulationHost.PublishFrameLocked()` snapshots immutable crowd counters
  and reused `StationPublishedStatistics` into `StationPublishedSimFrame`, so
  10 Hz `PublishStateNow()` reads `PublishedFrame` lock-free without waiting on
  the background worker's `sessionLock`. In PlayMode,
  `StationDisplayTvArtwork.StateContributor.BuildPayload` defers TV painting to
  `Advance()` (`4/frame`, `skipHidden: true`), raw `"displays"` caching keys on
  `PublishVersion`, city changes repaint via `LastCity` across all 12 cities
  (shifting `face.Window` along both `FrameRight` and `FrameUp` via
  `StationTvPlatePainter.WindowShiftFor` for all 4 `0.75 × 0.82` aperture buckets
  without re-exporting promoted TV GLBs, and selecting one of 5 isolated pooled
  offscreen rigs on distinct `RigOrigin(slot)` world offsets with per-render canvas
  activation in `StationTvPlatePainter`), and evicted `RenderTexture`s recycle through
  `StationTvPlatePainter`'s bounded `(width, height)` pool (`MaxPooledPlateTextures = 16`)
  (`StationPerfLockFreeAndTvTests`, run with `-Graphics` because TV painting uses
  offscreen `RenderTexture`s).

## Simulation parity contracts

- **Sparse hierarchical routing (`StationSparsePolicy`, `StationSparseTopology`,
  `StationSparseRouter`):** Bit-for-bit mirror of `game/src/sim/sparse*.ts`
  (`SectorSize = 16`, `WalkHorizon = 16`, `RefillThreshold = 4`, `16 MiB`
  reverse-field LRU, finite `MandatoryPopBudget`/`LocalRefillBudget` limits,
  rollback switch `StationRoutingMode.Sparse | Legacy` defaulting to `Sparse`).
  Keep static region reachability (`StationSparseTopology.CanReach`), field-free
  coarse queries, and same-tick cold-field warmup in `StepSparseRouting` aligned
  with the browser (`StationSparseRoutingTests`, `crowd-routing-oracle.json`).
- **Fare gates, platform queues, errands & walking profiles:**
  - `StationWalkGraphBuilder`/`Workspace` enforce directional fare-line crossings
    (`CrossingDir`, `GateAllows`, `GateLaneAllows`, `GateApproach`), physical one-way
    turnstile direction (`AlongGateDirection` / `GatePhysicalDir` on cardinal edges
    and `StaffDoorLinks`, plus `directedNodes` condensation reachability in
    `PopulateGraphReachability` even when `!options.ZoneBarriers`), exit
    head-house enclosure wall planes, and activity-stop nodes (`StationActivityStops`:
    TVMs, vending, benches, shelves, cubicles, sinks, shops/retail/booths).
  - `StationServiceRuntime` models one-way (`DirectionAtGate` from `gate.Mode`) and
    committed two-way gate lanes (falling back to `GatePhysicalDir` on unzoned floor), platform
    flanking waiting nodes (`PlatformWaitingNodes`, `PsdQueueClearDepth`, full-stream advance
    and `NextWalkStepToward` obstacle detour when `door.Rate > 0`, live-rank slot refresh while
    closed, `StepDoor` flush in `CloseDoors`, and keeping unboarded overflow in `door.Queue`
    for the next train), door load commitments, cabin alighting/boarding (track-bound alighters
    spawn on `TrainPhase.Approach` and ride rigidly with the approaching consist via
    `StationTrainPose.CabinWorldPos(berth, phase, phaseSeconds, ...)` while standing idle;
    alighting and boarding wait until doors finish opening on `TrainPhase.Dwell` `t > 0`;
    boarders and any remaining cabin riders stay visible through `Closing`, `Hold`, and `Depart`
    with smooth same-train `PassengerCrowdView.Adjacent` interpolation and despawn in `EmptyTrain`
    when the consist exits), synchronized train stop choreography
    (`StationSimulationSession.cs` `15 / 5 / 3 / 19 / 3 / 6 / 15 = 66 s`, `StationServiceDoors.cs`
    `DoorTravelSeconds = 3`, `StationTrainPose.ApproachRemaining` constant-deceleration braking +
    constant-acceleration departure mirrored in `TrainConsistViews.cs` with `dirSign`-aware
    `ApproachRun`/`DepartRun` (`dirSign >= 0 ? back : forward` / `terminal ? approachRun : (dirSign >= 0 ? forward : back)`)
    in both `StationTrainPose.TryBerth` and `TrainConsistGeometry.TryBerth`, `TrainConsistFrameSink.Tick`
    matching `PassengerCrowdView`'s multi-tick `tickSpan` scaling `1 - (1 - clock.Fraction) / tickSpan`
    during fast-forward, `[MethodImpl(MethodImplOptions.NoInlining)]` scalar `TrainConsistView.ApplyPose`
    storing `PhaseAlpha` / `LivePhaseSeconds = PhaseSeconds + PhaseAlpha`
    used by `TrainConsistView.Apply`, `TrainConsistViews.Apply`, `StationAudioAcoustics.cs`, and `StationExplodedTrayBuilder.ApplyTrainFrames`
    to avoid an MSVC `14.51.36231` IL2CPP Win64 Release codegen bug that miscompiled by-value
    `StationTrainFrame.Phase` forwarding (`mov ecx, ebx` passing `&frame` instead of `[rbx+20h]` to
    `TrainConsistGeometry.OffsetMetres`, pinning standalone trains at `offset = 0` while Mono Editor passed),
    sequenced cab driver animation (`TrainConsistView.PoseDriver` + `StationStaffView`: `CrewSeatForward = 0.22f`
    backrest clearance, `0.00–0.16` rise, `0.14–0.40` walk to closed door, `0.38–0.70` `StaffTask.Door` manual
    unseat/swing, `0.70–0.92` walk out, and reverse across `CrewReturnShare = 0.75f` = `4.5 s` of the `6 s` hold
    leaving a `1.5 s` seated pre-departure pause), generic Freesound CC0 `swing-door-open`/`swing-door-close`
    audio for both cab crew doors and station `OpeningKind.SwingDoor` leaves plus `door-open-warning` (`0.90 s`
    pre-open + `3.00 s` open) via `StationAudioAcoustics.cs`, and flashing door warning
    lights via `DoorWarningLights` in `TrainLiveryBinder.cs`, `OpeningView.ApplyIndicatorFlash` in
    `OpeningModuleViews.cs`, `ModuleMotion.cs`, and `TrainConsistViews.cs` driving `psd-station-light`
    and `cabButtonAmber`/`cabEmergencyRed` via `MaterialPropertyBlock` at `2.5 Hz` across the `0.90 s` pre-open
    warning + `3.0 s` opening stroke and `3.33 Hz` across the `1.8 s` pre-close warning + `3.0 s` closing stroke), multi-leg errand queuing/dwell,
    and deterministic walking profiles (`StationPassengerWalking`, mirrored in
    `PassengerCrowdView`). Verified by `StationSimParityTests`,
    `StationErrandsAndWalkingTests`, `StationTrainAndRailParityTests`, `TrainConsistViewTests`, and
    PlayMode `TrainApproachPlayTests`.
- **Vertical circulation & lifts (`StationServiceRuntime`, `StationRoutePlanner`,
  `StationWalkGraphBuilder`, `StationWalkGraphWorkspace`):**
  - Arrivals and alighters share the `0%` step-free (`StepFreeChance = 0.0`) and
    `8%` luggage (`LuggageChance = 0.08`) mix; alighter needs sample deterministically
    by passenger ID.
  - Lift edges use `LiftCycleSeconds = 40`, `LiftBatch = 15` riders/cycle queue
    wait (capped at `600 s`), and mobility penalties (`0 s` step-free, `30 s`
    luggage, `300 s` standard). Lift riders step through `LiftPhase` `0` (walk in
    to `LiftCabinSlot`, doors held via `IsLiftExchanging`), `1` (ride), and `2`
    (walk out to landing).
  - Multi-flight stairs charge `StairAvoidSeconds * StairFlights` (`32 s`/flight),
    and both straight and multi-flight stair servers carry `RideColumns = 1/2/3`
    with paired opposite-direction `PairRide`/`LastRideTime` so one-way stair
    riders spread across the full clear tread width and bidirectional traffic
    keeps right. Walk-graph builders share `ExitDoorCell` (half-up rounding),
    `EscalatorCenterShift`, `EscalatorBlockedLowerCells`, and `LiftBlockedCells`;
    `StepRideQueue` spreads queues and enforces `RideApproachRadius = 0.95 m`
    (`StationServiceFrameTests`, `StationMovingVisibilityTests`).
- **Road traffic, Chinese signals & statistics:** `StationRoadTraffic` mirrors web
  lane-scaled green phases (`12 + (lanes - 2) * 4 s`), FNV-1a avalanche hashing, and
  GB 14886 / GA/T 508 `RoadTrafficSignals.Display` countdowns + 1 Hz `绿闪` flashing
  green (3 s vehicle, 4 s pedestrian, no pedestrian amber) plus `ApproachVariant`
  cantilever sizing (`StationRoadTests`, `StationTrafficLightTests`).
  `StationTrafficLightArtwork` paints 128×128 CPU LED countdown and standing/walking
  pedestrian textures and drives both `StationRoadView` intersection cantilevers +
  paired crosswalk pedestrian signals (keeping `SignalsBuilt` vehicle-only) and
  standalone `traffic-light` modules bound by `StationStreetModuleRenderer` (synced to
  `NearestControlledJunction` within 24 m or `StandaloneSignalJunction` 40 s fallback,
  sampling `clock.PresentationSeconds` while playing). `StationTrafficLightArtwork.Scope`
  lazily creates its `StationDisplayArtwork.Scope` via `StationDisplayArtwork.CreateScope(null)`
  (`HideFlags.HideAndDontSave`, released on `Dispose`)—never `new StationDisplayArtwork.Scope()`
  on a `MonoBehaviour`—so `BindUprightArtwork` canonicalizes glTFast V-inverted UVs on
  `traffic-countdown`, `traffic-ped-red`, and `traffic-ped-green` across all 6 variants
  (`StationTrafficLightTests` verifies canonical UVs and URP GPU pixel orientation).
  `StationStatistics` computes Fruin `A–F` LOS, all 18 metric fields, and 1-minute
  `StationStatisticsHistory` served via paginated `stats.history` (`StationStatisticsTests`).

## Unity audio architecture

- Audio recordings live in `game/public/audio/` (six edit cues, four ambience beds
  including `station/station-base-noise.mp3`, `train-speed-up.mp3`, `train-slow-down.mp3`,
  `traffic.mp3`, five spatial station-event stems, and eight music tracks) and play through
  the shared React shell via `game/src/unity-ui/unityAudio.ts` (`gameAudio` + `gameMusic` +
  `CuePlaybackVoice` speed-aware playback across `1×`/`4×`/`16×`/`64×`).
- In C#, `StationCommandRouter` (`StationEditAudioOutcome`) emits edit cues
  (`place`, `select`, `pick`, `delete`, `move`, `refused`) from command outcomes
  without another scene pick. `StationAudioAcoustics` (`Metro.App`) computes 3D 1 m voxel
  concrete occlusion (`>= 0.5 m` blocks sound), open `5 m` stair/escalator diffraction
  portals, Walk vs Editor distance profiles, RMS multi-emitter mixing across continuous
  bogie/underframe traction emitters, open train doors, platform PA speakers, and fare gates,
  and speed-safe `EventTracker` phase catch-up (`door-open`, `broadcast`, `door-warning`,
  `door-close`, `turnstile`) so fast-forward never skips cues. `StationGameHost.LateUpdate`
  streams `10 Hz` (`1×`) / `30 Hz` (`> 1×`) frames carrying `position`, `right`, resolved
  `crowd`/`train-brake`/`train`/`traffic` sources (`runId` + `elapsedS`), `events`,
  `passengers`, `sampleWeight`, `speed`, `playing`, and `city` on the session-scoped `audio`
  channel outside the snapshot reducer. Hover, cancels, no-ops, paused frames, and parked
  trains remain silent.

## TypeScript parity oracles (`tools/unity-parity/`)

Generators write deterministic JSON oracles into
`unity/Assets/StationDesigner/Tests/EditMode/` consumed by EditMode tests:

| Script | Output / purpose |
| --- | --- |
| `export-station-documents.mjs [--check]` | Exports gitignored `Demos/{zoo,tanwei,tianhe}.metro.json` + `provenance.json` |
| `record-crowd-routing.mjs` | `crowd-routing-oracle.json` (sparse + legacy routing parity) |
| `record-edge-placement.mjs [--check]` | `edge-placement-oracle.json` (edge-decor placement & curtain clearance) |
| `record-module-placement.mjs [--check] [--demos <out>]` | `module-placement-oracle.json` (1,022 exact transformed-vertex module bounds, `StationOutdoorSurfaceLift` 0.10 m paving lift, and optional full-demo audit across `zoo`/`tanwei`/`tianhe`) |
| `record-auto-wall-edits.mjs [--check]` | `auto-wall-edits-oracle.json` (floor/auto-wall edit ownership) |
| `record-station-coordinates.mjs` | `station-coordinates-oracle.json` |
| `record-station-clock.mjs` | `station-clock-oracle.json` + `station-route-oracle.json` |
| `record-station-service.mjs` | `station-service-oracle.json` (paired with `{zoo,tianhe}-gate-oracle.json`) |
| `record-station-cell-mesh.mjs` | `station-cell-mesh-oracle.json` |
| `record-station-connections.mjs` | `station-connections-oracle.json` |
| `record-station-exits.mjs` / `record-station-exit-faces.mjs [--check]` | `station-exits-oracle.json` + `station-exit-faces-oracle.json` |
| `record-station-exploded-view.mjs` | `station-exploded-view-oracle.json` |
| `record-station-edit-trace.mjs` | `station-edit-oracle.json` |
| `record-station-roads.mjs` | `road-oracle.json` |
| `record-cell-normalization.mjs` / `record-sign-normalization.mjs` / `record.mjs` | `cell-normalization-oracle.json`, `sign-normalization-{input,expected}.json`, `rng-oracle.json` |
| `capture-ts-view.mjs` + `compare-captures.mjs` | Matched TypeScript reference screenshots & RGB diff reports under `.preview/unity/` |
