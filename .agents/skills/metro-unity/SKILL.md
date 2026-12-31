---
name: metro-unity
description: Work on the Station Designer Unity 6 URP C# runtime (unity/Assets/StationDesigner/), assemblies, live Editor workflows (metro-editor.ps1), isolated batch and Windows .exe builds (metro-unity.ps1), EditMode/PlayMode tests, and tools/unity-parity/ oracles. Route bridge/WebView2/Windows packaging to metro-unity-ui and asset/LOD baking to metro-unity-assets.
---

# Station Designer Unity 6 URP runtime (`metro-unity`)

`StationClockArtwork` drives both faces of the Train countdown using the digital clock prefab and the rail signal service selector. Match Web’s digits-only `MM:SS` display and departure-to-arrival transition.

First-Person Walk Mode & Google Maps Pegman drop-in mirror `game/src/sim/walkMode.ts` via pure C# `StationWalkPhysics.cs` (`Metro.Build`: `StationWalkWorld`, `StationWalkSession`, zero `UnityEngine`/JSON — including `MaxStepUp` slab clearance, `IsCellCarvedByRamp` headroom carving, `0.55 m` comb-plate bridging, `StationRampRules.FlightsOf` block stairs, rotation-accurate glass obstacles (with per-cell doorway cutouts for co-located `door` modules) and `RotateLocal` lift door directions, gaze-gated interactive doors (`TryFindNearbyDoor`/`InteractDoor`/`Interact`/`DoorOverrides`), doorless `"none"` stop filtering, single- vs all-floor `WalkableHighlightCells` / `WalkableHighlightRects` (full storey-band flat-ground detection via `StationFloors.BandOrGround`, `z = 0` ground-placed module footprints, 2 m headroom check, dense per-`z` `byte[]` headroom/ground-hole bitmaps, greedy per-plane rectangle merging, and per-band caching), and modal `StationWalkLiftPhase.Selecting` floor picker (gated on 3D camera ray-box gaze at the elevator door) → fixed cabin teleport + free-look ride, plus live train-interior boarding/riding via `StationWalkTrain` / `StationWalkTransportKind.Train` with open-doorway gap bridging, inter-car gangway traversal, moving-train carry, and despawn platform return) and runtime controller `StationWalkMode.cs` (`Metro.App`: 16-segment rotating dashed 3D drop ring + smooth glide + expanding ripple + cyan walkable highlight mesh up to 131k cells — single `activeLevel + 1` plane pick in level-sliced view vs all-floor highlight + 3D `PickRay` when `Visibility.State.HideUi` Camera Mode is active, 0.85 s 2-stage Google Maps parabolic dive with FOV bloom to 75° / `0.05 m` near-clip, 0.52 s reverse exit pull-out arc cancelled on camera input or station switch, live `TrainConsistRenderer.Current.Consists` feed in `TickWalkCamera`, instant HUD key publish on gaze/floor/phase change, `StationWalkStateContributor` publishing `state.walk`, `StationWalkCommandHandler` handling `walk.*` commands including `walk.liftStep`/`walk.liftHover`/`walk.liftConfirm`/`walk.liftCancel`, attached by `StationViewFeature` in `StationSectionView.cs`, and hooked into `ModuleMotion.DriveLift` via `StationWalkMode.TryGetLiftOverride` plus `ModuleMotion.SwingTarget` / `StationOpeningRenderers.Current.Views.Apply` via `StationWalkMode.TryGetDoorOverride`). Verified in live Editor EditMode by `StationWalkModeTests`.

Automatic station staff, live train cab drivers, and station passengers render exclusively from the modular `ORIGINAL_PROCEDURAL` anime people library (`AnimePeopleGenerator`, `AnimePeopleCatalogue` / `AnimeStaffCityPack` via `AnimePeopleCatalogueAnchor.Resolve()`, lazy binary `Balanced`/`Low` LOD packs via `AnimeLodPackLoader` under `Resources/AnimePeople/Lods/` staged by `tools/sync-anime-unity-lods.mjs`, distance/quality LOD + far-bag culling + `SkinQuality` scaling via `HumanLodPolicy` in `PassengerCrowdView` and `StationStaffView`, `"AnimePeople"` Texture Mipmap Limit Group `High 2048 / Balanced 1024 / Low 512` controlled by `StationGraphicsSettings`, `Resources/StationAnimePerson.shader` with per-instance `MaterialPropertyBlock` hair dyeing and bag tinting) baked under `Resources/AnimePeople/`. Windows Standalone builds use **IL2CPP** (`ProjectSettings.asset`, with `StationDesktopUiPresenter.WorkerProcessHandle` launching `MetroEditorWebView.exe` via Win32 `kernel32!CreateProcessW` under `UNITY_STANDALONE_WIN && ENABLE_IL2CPP`). Staff routing and posing run through `StationStaffDoorways` / `StationWalkGraph.StaffDoorLinks` (`Metro.Sim`), `StationStaffPlanner` (`Metro.Build`), `StationStaffUniforms` (`Metro.View`), and `StationStaffWorkPoser` + `StationStaffView` / `StationStaffRenderer` (`Metro.App`, with `TrainConsistView` cab seats, `ModuleMotion` door opening, `StationPointerRouter` / `StationEditSession` picking & route ribbon, and CCTV/video capture support). Verify with `AnimePeopleGeneratorTests` and `StationStaffTests`.

C# runtime, Editor automation, test suites, and TypeScript parity oracles for the
Station Designer Unity 6 URP port under `unity/` and `tools/unity-parity/`.
`GAME-SPEC.md` and `game/src/` remain the behavioral oracle.

## Anime animation contacts

Pass the passenger's `BagId` to `AnimeContactRig.Apply` in gameplay, studio
captures and comparison snapshots. Only a handbag or purse closes the carrying
hand. Keep the handle pivot and wrist swing independent. Check the fingers
around the handle in the side view of `woman-commuter-walk` at 0.28 s and
the seated purse in `girl-skirt-sit`. Verify the hand releases on a bag swap.

Trace interaction IDs, physical gate direction and destination floor from
`StationServiceRuntime` through `StationPassengerFrame` and `SessionPassengerFeed`.
Payment keeps the gate ID after admission clears the server. In
`Runtime/App/Views/PassengerCrowdView.cs`, resolve `AnimeContact` after interpolation
and apply `AnimeContactRig` after sampling the base clip. Keep these corrections
in presentation so they leave route timing and simulation positions intact.

- Walk phase follows cumulative `WalkDistance` and the scaled baked stride
  (reconciled 1:1 to actual net post-separation floor displacement by
  `StationServiceRuntime.SnapshotPreStepMotion`/`ReconcileFloorMotion`, with
  `StepWalk` skipping backward `AlignRouteStart` jogs, continuing `timeLeft`
  after warm sparse refills, and `StationSparsePolicy.RefillThreshold = 7`).
  Distance already includes fast-forward. Check skipped ticks and pause at
  1×, 4×, 16× and 64×. Keep walking through card and QR reaches. In PlayMode,
  `PassengerCrowdView` aims on-foot actors along actual rendered floor velocity,
  integrates `PlayWalkPhase` incrementally from rendered travel + `0.24 m/rad`
  turn pivot arcs (capturing `prevPos` before `sectionClip` syncs
  `RootTransform.position`/`LastPosition` so cutaway views never zero
  `frameDelta`/`posMoved`), uses `WalkSlow` during slow shuffling/turns, prioritizes
  walking samples (`MaxSteadyAnimationSamplesPerFrame = 320`, `40 m` priority,
  `0.016 s` `minDelta` within `35 m`), and layers `AnimeContactRig.ApplyTurn`
  (head/chest turn anticipation + curve banking) after `Apply`; `StationServiceRuntime.StepOut`
  sets `Activity = Walk` and `WalkWeight = 1` on `Phase.Stepping` so alighting
  passengers walk across the doorway threshold instead of sliding in `Wait`.
- Check the approach face on both gate variants, vending keypad offsets and
  `VerticalModuleViews.FloorButton` for both elevator panels. Recheck measured
  anchors when replacing a prefab. Office, screening desk, ticket booth (8 s),
  and help desk (9 s) seated typing use seat-relative key heights in
  `AnimeContactRig.Staff` (booth keyboard target `(0.04, 0.789, 0.245)` matching
  `BoothModuleViews` key tops at `0.7885 m`, seated at `(desk.X, depth + 0.43)`
  in `StationStaffPlanner.cs`).
- For stair toes, raised exits and rail clearance, compare the projected
  `StationRidePath.Flight`, rail width and deck height with the rendered geometry.
  Check both directions on adults and children. `AnimeContactRig.Stairs` swings
  each foot in one continuous diagonal arc directly from step `X - 1` to `X + 1`
  (clamped at flight ends) with upright tread-level pelvis, subtle walking bob,
  `0.988 × legLength` soft stance reach, and ball-of-foot push-off/touchdown pitch;
  `AnimeContactRig.StairWalkTime` (`uEff * 0.5` cycles, mirrored in `PassengerCrowdView`,
  `AnimePeopleStudioCapture`, and Web `contact-rig.js` `stairWalkTime`) locks the base
  `Walk` arm-swing cycle 1:1 contralaterally to the stair step cadence. `AnimeContact.Resolve` seats riders
  at `0.355 m` (adults) / `0.275 m` (children) from the rail with crown target
  `1.03 * Sqrt(1 + slope^2)`, and `AnimeContactRig` `Kind.Rail` reaches forward along
  `railDir` with a forearm-aligned palm atop the 102 mm rubber belt and cupped fingers
  (guarded by `AnimeContactTests` fingertip-on-belt and `< 55°` adult / `< 65°` child
  forearm-to-palm angle checks).
- In standalone exploded view (`StationExplodedTrayBuilder.ApplyPassengerFrames`),
  populate `PassengerPose.PresentationOffset{X,Y,Z}` with the owning tray's
  `packed + manual` shift and interpolate `RideProgress` + `RidePath.Sample`
  only while `prior.OwnerTrayIndex == ownerIdx` (teleporting cleanly across
  storeys, matching Web `explodedPoses` + `ExplodedLayout.offsetPoses` +
  `CrowdSystem.teleportBetweenStoreys`). `AnimeContact.Resolve` offsets the
  sampled escalator centreline by `(PresentationOffsetX, PresentationOffsetY)`
  and stair `StartY` by `PresentationOffsetZ` so riders and handrail/stair IK
  stay anchored to their shifted tray instead of pulling sideways into empty
  space. Verify with `AnimeContactTests.ExplodedPresentationOffsetKeepsEscalatorAndStairContactsOnShiftedTray`
  and PlayMode `StationExplodedViewPlayTests.ExplodedEscalatorRidersStayOnShiftedTrayAndTeleportAcrossStoreys`.

Run from the repo root with the live Editor open. The motion capture is
opt-in and otherwise skipped by the contact suite.

```powershell
./unity/scripts/metro-editor.ps1 test -Mode EditMode -TestFilter AnimeContactTests
./unity/scripts/metro-editor.ps1 test -Mode EditMode -TestFilter AnimePeopleGeneratorTests
./unity/scripts/metro-editor.ps1 smoke -Demo zoo -StopAfter
```

For the 18-second review, create an empty
`.preview/unity/anime-people-review/contacts/record.flag`, run the EditMode
filter `RecordContactMotion` alone, then remove the flag even if capture fails.
From that contacts directory, encode the 432 frames with
`ffmpeg -framerate 24 -i frames/%04d.png -frames:v 432 -c:v libx264 -pix_fmt yuv420p -movflags +faststart review.mp4`.
Inspect gate, vending, elevator, keyboard, stairs and escalator shots in order.
Manual Editor renders need fresh skin matrices each frame. Check that limbs
move independently of the root. Keep captures under `.preview/`.

## Routing and references

| Scope | Destination |
| --- | --- |
| Assemblies, C# file map, coordinates, sim parity, audio & `tools/unity-parity/` | [references/architecture.md](references/architecture.md) |
| Compile gate, `metro-editor.ps1`, `metro-unity.ps1`, Windows `.exe`, tests & `.gitignore` | [references/workflows.md](references/workflows.md) |
| Retained edits, picking, visibility, cutaway, station finish shading, fixture/glass reflections, glazing, skybox, exploded view, LODs & FSR 1.0 | [references/rendering-lod-fsr.md](references/rendering-lod-fsr.md) |
| Shared React UI (`game/src/unity-ui/`), Bridge v2, WebView2, Windows packaging & `unity/tests/` | [metro-unity-ui](../metro-unity-ui/SKILL.md) |
| Three.js/GLB conversion (`tools/unity-assets/`), finishes, passenger profiles & Mesh LOD baking | [metro-unity-assets](../metro-unity-assets/SKILL.md) |
| Unity performance invariants, Tianhe edit latency matrix & LOD inventory | [perf-unity.md](../metro-repo/references/perf-unity.md), [perf-tianhe-object-latency.md](../metro-repo/references/perf-tianhe-object-latency.md), [unity-model-lod-inventory.md](../metro-repo/references/unity-model-lod-inventory.md) |
| TypeScript behavioral reference (`game/src/` sim, build, render) | [metro-game](../metro-game/SKILL.md), [metro-game-sim](../metro-game-sim/SKILL.md), [metro-game-render](../metro-game-render/SKILL.md) |

## Pinned toolchain

Pinned in `unity/ProjectSettings/ProjectVersion.txt`, `unity/Packages/manifest.json`,
and `unity/scripts/node-version.txt`:

- **Unity Editor:** `6000.6.12f1 (ab2f669eaf9f)`
  (`METRO_UNITY_EDITOR` overrides the Unity Hub executable path).
- **Key Unity packages:** `com.unity.render-pipelines.universal@17.6.0`,
  `com.unity.inputsystem@1.20.1`, `com.unity.ugui@2.6.0`,
  `com.unity.cloud.gltfast@6.19.0`, `com.unity.nuget.newtonsoft-json@3.2.1`,
  `com.unity.pipeline@1.0.0`, `com.unity.test-framework@1.8.0`.
- **Host tools:** Node `24.15.0`, `.NET 10 SDK` (for `check-unity-compile.ps1` and
  `MetroEditorWebView.csproj`), Microsoft Edge WebView2 Runtime, and the `unity`
  CLI on `PATH`.

## Execution loops at a glance

Choose the lightest loop that proves the layer you changed (details in
[references/workflows.md](references/workflows.md)):

```powershell
# 1. Engine-free C# compile gate (~2-4 s; builds CheckCore, CheckUnity, CheckEditor, CheckTests)
powershell -NoProfile -ExecutionPolicy Bypass -File tools/unity-parity/check-unity-compile.ps1
powershell -NoProfile -ExecutionPolicy Bypass -File tools/unity-parity/check-unity-compile.ps1 -OutSuffix -tag

# 2. Live Unity Editor (requires unity/ open in Unity 6000.6.12f1 with Pipeline ready)
./unity/scripts/metro-editor.ps1 status
./unity/scripts/metro-editor.ps1 compile
./unity/scripts/metro-editor.ps1 test -Mode EditMode -TestFilter StationModelLodTests
./unity/scripts/metro-editor.ps1 test -Mode PlayMode -TestFilter StationExplodedViewPlayTests
./unity/scripts/metro-editor.ps1 smoke -Demo zoo -NoRepeat
./unity/scripts/metro-editor.ps1 verify -TestFilter StationScenePickerTests -Demo zoo

# 3. Isolated batch & portable Windows .exe (never target a locked live Editor copy)
./unity/scripts/metro-unity.ps1 test -Mode EditMode -ProjectPath .preview/unity/<copy> -OutputDirectory .preview/unity/<out>
npm run test:unity                # Node contract & packaging tests (unity/tests/*.test.mjs)
npm run build:unity:windows       # isolated Win64 build + portable .preview/unity/StationDesigner.exe
npm run build:unity:msix          # isolated public Win64 build + Store-ready .preview/unity/StationDesigner-<ver>-x64.msix
npm run build:unity:steam         # isolated public Win64 build + unpacked steam/depot/ (+ SteamPipe VDFs in steam/pipe/)
```

**Live Editor vs isolated batch rule:** Drive the open Editor on `unity/` only
through `unity/scripts/metro-editor.ps1` (and `unity ... command ... metro <cmd>`).
Keep `-batchmode` runs, Windows player builds, and unfiltered test sweeps
in `unity/scripts/metro-unity.ps1` against an isolated scratch copy under
`.preview/unity/`. Never delete `Library/PackageCache/com.unity.pipeline@*`.

## Assembly and dependency rules

Enforced by `.asmdef` files under `unity/Assets/StationDesigner/` and pinned by
`unity/tests/runtime-layering.test.mjs` and `check-unity-compile.ps1`:

| Assembly | Engine refs | Allowed references | Responsibility |
| --- | --- | --- | --- |
| `Metro.Sim` | Forbidden | None | Clock, RNG, walk graph & workspace, A* & sparse hierarchical routing, service/doors/trains/lifts, road traffic, statistics. |
| `Metro.Build` | Forbidden | `Metro.Sim` | Paged `StationDocument`, sharded `StationIndex`, module facts/footprints, cell/module/road/finish/sign/structure edit planners. |
| `Metro.Persistence` | Forbidden | `Metro.Sim`, `Metro.Build`, `Unity.Newtonsoft.Json` | Sole JSON boundary: `StationSaveV1`, `StationDocumentReader`, `StationLocalEdit`, surgical cell/module/road/lift edits, repairs. |
| `Metro.View` | Allowed | `Metro.Sim`, `Metro.Build` | `StationCoordinates`, `ModulePlacement`, `StationVisibility`, `StationCellMesher` & workspace, exploded layout, rail/ramp geometry, catalogues. |
| `Metro.App` | Allowed | `Metro.Sim`, `Metro.Build`, `Metro.Persistence`, `Metro.View`, `Metro.Runtime`, `Unity.InputSystem`, `Unity.ugui`, `Unity.RenderPipelines.Universal.Runtime` | `StationGameHost`, `StationLoadCoordinator`, `StationWorldView`, tools/picker/preview, sky/section/exploded/LOD/FSR, family views & displays. |
| `Metro.Runtime` | Allowed | `Unity.ugui` | Bootstrap & feasibility helpers (`Assets/StationDesigner/Scripts/`). |
| `Assembly-CSharp-Editor` | Editor-only | All runtime + `Unity.Pipeline` + `glTFast` | Scene/catalogue/LOD builders, `BuildWindows`, `ImportAssets`, live Editor `metro` CLI commands (`Assets/StationDesigner/Editor/`). |
| `Metro.EditModeTests` / `Metro.PlayModeTests` | Test-only | Runtime + `Unity.ugui` + `Newtonsoft.Json.dll` + NUnit | Deterministic EditMode oracle/parity suites and PlayMode viewer/lifecycle suites (`Assets/StationDesigner/Tests/`). |

Keep `UnityEngine` out of `Metro.Sim`, `Metro.Build`, and `Metro.Persistence`,
and keep `Newtonsoft.Json` out of `Metro.Sim`, `Metro.Build`, and `Metro.View`.

## Load-bearing runtime contracts

- **Coordinates, handedness & flat-box winding:** `Metro.Sim` and `Metro.Build`
  stay in document axes `(x, y, z)` (`StoreyHeight = 5` default; custom per-station `Floors: StationFloorDef[]` resolved via `StationFloors.cs` with legacy `levelBase` fallback, dynamic `Band` / `HeightAt` / `TopAt`, and `GroundDisplayBand` / `BandOrGround` standalone `0 m` ground rule when `1F != 0`). `StationCoordinates`
  is the sole conversion to Unity world `(x, z, y)` with `-90° * rot` yaw; raw
  `Point` adds no offsets (`CellCenter` / `FloorTop` are explicit). Procedural
  boxes must emit 24-vertex outward-wound quads via `GeometryKit.BoxFaces`
  (`MeshWindingTests`), `VerticalModuleViews.BuildStairBlock` emits a closed
  outer shell in Unity Y-up local axes via `BoxFaces.AppendFaceUv` (exposed
  `-x` risers, `+y` treads, `-y` bottom, both `±z` side cheeks, and final `+x`
  back wall with continuous metre UVs — never dropping `-z` as a floor face;
  `VerticalModuleViewTests.ABlockStairClosesBothSideCheeksAndOuterShell`), and
  rail geometry in `StationRailMeshes.RailMeshBin`
  (`Box` via 24-vertex `OrientedBox`, `Tube`, `RibbedInsulator`) must keep
  positive outward signed volume so track-bed walls never backface-cull or
  Z-fight lower storey caps (`StationRailGeometryTests`), with
  `RailMeshBin.ApplyConcreteFinishAttributes` projecting continuous
  document-metre UVs and `0.6f` bottom-face AO onto `floor.concrete` `track-bed`
  and `track-deck` parts (honouring `cfg.bridgeFinish` and per-face
  `cfg.surfaceFinishes` in `StationModuleGroups.StageTrackRunItem`) and
  `RailBridgeOptions` trimming deck side overhangs and raising railing shoulder
  bottoms against adjacent `z - 1` solid blocks (`RailBridgeOptionsFor` +
  `StageLocalDelta`). Keep procedural and
  exported ceiling-mounted fixtures inset by `StationCeilingMounts.CeilingMountClearance`
  (`3 mm`) below `mount.Underside` (`StationModuleGroups`, `StationSignView`,
  `BoothModuleViews`, `StationStructureModuleViews`), keep `StationStainless.hlsl`'s
  `1e-3` triplanar tie-breaker so 45° bevels never flicker, inset `StationRailMeshes`
  and `OutdoorModuleViews` railing end-cap posts by `4 mm` inside clamped collars, and keep `VerticalModuleViews.Lift`
  glazed door frames, centre astragal, and landing sills non-overlapping. See
  [references/architecture.md](references/architecture.md).
- **Retained incremental edits, single-pick routing & highlights:** Ordinary
  block/module edits, undo, and redo commit through `StationLocalEdit`,
  `StationWorldView.StageLocalWorld`, `StationCellMeshWorkspace` (`16 × 16`
  chunks), `StationWalkGraphWorkspace.StageCellDelta`, and Bridge v2 deltas.
  `StationPointerRouter` routes `StationSectionDrag` first and resolves at most
  one `StationScenePicker.PickRay` per pointer event (accelerated by a 2-level
  `RecordGroup` + `16 m × 16 m` XY spatial DDA grid and pre-warmed on non-batch
  station loads alongside `StationCellTool` and `StationEditHost`;
  `StationScenePicker` `RayTriangle`/`TestRecordGroup`/`WinsOver`/`PopulateSpatialGrid`
  and `StationCellView.RayTriangle` reject `NaN`/non-finite distances and group
  bounds so degenerate geometry cannot corrupt picking or win over finite hits). Within that
  pick, `ActiveWorkPlane` plus `CellNonActiveStorey`/`ModuleNonActiveStorey` let
  `StationCellTool` (`CellOf`/`PointOf`) anchor block/cut/wall adds onto the
  exact displayed grid level over visible off-level street ground and ghosted
  non-active storeys while still extending from active-storey geometry
  (`StationWorkPlanePlacementTests`); `StationCellTool.ResolveBlockDragTarget`
  (shared by `Aim`, `Finish`, and void-miss routing in `StationPointerRouter`)
  prioritizes the nearest visible target during `Block` drags—keeping same-elevation
  surfaces and nearer foreground walls while projecting onto the anchor's horizontal
  layer (or camera-facing front vertical plane when `|dir.y| < 0.08`) whenever a ray
  crosses an open archway onto distant background geometry at another elevation
  (`StationCellPlannerTests.BlockDragPrioritizesVisibleAnchorPlaneOverDistantFloorBehind`);
  `StationCellTool.WantsWorkPlane` stays restricted to structure cell tools (never `module`/`ModuleRun`), and `StationPointerRouter.BuildRequest` (`CanPlaceOnWorkPlane`) keeps ground-only non-structure elements off non-solid virtual-grid `WorkPlane` hits so they require real floor/ground, visible virtual street (`WorkPlane.Solid` at `z = 0`, or `GroundPlane` when `activeLevel > 0` and `!HideGround`, mirrored by Web `CameraSystem.ts` `groundPlane` + `placementSurface.ts`), or `IsExitFloorAt` while wall/ceiling pieces still resolve over air; keep `"building"` in `StationDocumentReader.KnownModuleTypes` and include rotated `building`/`court` footprints in `StationIndex` ground-window bounds (matching Web `sim/ground.ts:eatModuleBounds`, guarded by `StationWorkPlanePlacementTests.BuildingPlacesOnVirtualStreetOutsideMeshWindowFromAboveGroundLevelAndExpandsGroundWindow` and `game/test/building-and-asphalt.test.mjs`).
  `StationPlacementPreview` keeps hover, selection, ghosts, and the 1 m grid
  cursor ring (`cursorOwned` / `BuildCursorRing`) separate outside document
  commits, clones and lightly tints per-part prefab materials via `GhostMaterialFor` / `ApplyPreviewTint` (also wired through `OpeningModuleViews.TryBuildPreview`'s `tintMaterial` callback; `_ZWrite = 1` on opaque-source parts, backface culling kept, glass panes clearer at `Transparent + 1`, with matching single-sided `StationMaterials.CreateGhost` booth palettes and `Tinted` fallback; `StationPreviewShapeParityTests.PrefabPlacementPreviewPreservesPerPartMaterialsAndDetail`), uses `StationHighlight.shader` for retained erase batches,
  `ShowCellHover` (including compound cuts), and live station-name calligraphy
  previews (`TryBuildCalligraphyGhost` → `StationCalligraphyArtwork.BindPreview`
  with `_CALLIGRAPHY_TINT` transparent stroke tinting, sharing the world's
  `StationCalligraphyFaceCache` across hover moves and commits via
  `StationDisplayModuleRenderer.EnsureCalligraphyScope` and reference `Unbind`),
  attaches outward viewing-face direction arrows (`TryBuildDisplayDirectionArrowMesh`
  + `VerticalModuleViews.BuildDisplayFaceDirectionArrowMesh` with
  `EscalatorArrowMaterial(ok)`) to `clock`, `monitor`, `tv`, and bullet (`枪机`) `cctv` preview ghosts (`scale = 0.65f`, front `-z` only, omitted on `ptz`/`dome`/`post`)
  (`StationPreviewShapeParityTests.DisplayPreviewsShowViewingFaceDirectionArrows`,
  `BulletCameraPreviewShowsViewingDirectionArrowOnlyForBulletVariant`) and
  outward `local -y` door-direction arrows (`VerticalModuleViews.BuildCubicleDoorDirectionArrowMesh`
  / `TryBuildDirectionArrow`) to `cubicle` (stall and standalone toilet) preview, hover, and
  selection overlays (`StationPreviewShapeParityTests.CubiclePreviewHoverAndSelectionIncludeDoorDirectionArrowForAllRotations`),
  and suppresses only the 1 m grid
  cursor ring under `HideUi` (`隐藏界面`) so build previews, hover highlights, and
  `StationPointerRouter` hover/commit flows stay active like Web
  (`StationToolsAndPickingParityTests`); `ShowSurface` masks replaced outdoor surface tiles via batched `StationInstancedSurfaceBatch.HideSources` / `UnhideSources` (restored in `ClearCells()`) so 4 mm flat grass/paving previews cut into raised 10 cm sidewalks instead of hiding inside them, and batches all surface add/erase fills, wire outlines (`MeshTopology.Lines`), and refusals into retained dynamic `UInt32` meshes (`surfaceFillBatch`, `surfaceOutlineBatch`, `surfaceRefusedBatch`, tracking `SurfaceEraseModuleIds`/`SurfaceEraseBounds`, skipping unchanged `StationSurfacePreview` references) paired with O(1) per-`StationIndex` `StationSurfacePlanner` `ConditionalWeakTable` surface lookup, O(N) `ToPatch()`, `StationSurfaceTool` aim caching, `StationSessionDelta.RemovedModulesSimInert` cosmetic sim reuse, and `StationModuleGroups` `touchedSurfaceCells` bounding-box culling (`StationSurfaceToolTests`, `StationDeletePreviewParityTests`). In the `pick`
  (eyedropper) tool, `StationPointerRouter` resolves visible modules, dug track
  beds (`StationRailPlanner.RailAt`, gated by `StationFootprints.FacesCellTop`
  when `hit.HasCell`), standing/room fallbacks
  (`StationFootprints.ModuleTarget(..., hit.Cell.Normal.Z)` / `NeedsSurfaceHit`
  gated by `StationFootprints.FacesCellTop` and `StationScenePicker.IsModuleVisible`
  so underside/side block hits never resurrect occluded ground-floor grass, equipment,
  or tracks; mirrored by `StationRailTool`, `StationTunnelTool`, and `StationSurfaceTool`),
  suspended-ceiling (`吊顶`) blocks
  (`StationCellPlanner.SuspendedCeilingTag` → `kind: "ceiling"`, arming `block`
  in `suspendedCeiling` mode), and solid block/wall/cut/wedge/ground
  face finishes (`StationCellRenderer.TryGetSnapshot` +
  `StationFinishEdits.FacePresent`/`FinishOf`), stamps monotonic `seq` and
  `armable` (`StationModulePick.ArmsTool`) on `StationEditSession.Picked`,
  preserves pick-driven selection across the ensuing `pick → target` tool
  switch (`PreserveNextToolChangeSelection`), ignores right-click/right-tap,
  and highlights hovered walls/blocks directly (`ShowCellHover`) rather than a
  flat tile on the adjacent air cell. `StationPaintTool` also handles `roof`
  modules (click, `surface` flood, `pick` eyedropper, and left/right-drag
  rectangle paint/erase matching `z`, thin/variant family, and `plateSnap`),
  projecting drags onto `FlatRoofZ` / truss elevation even across void/sky
  misses in `StationPointerRouter`, highlighting `RoofIds` in
  `StationPlacementPreview.ShowFaces`, and committing in one `StationCellPatch`
  (`StationRoofTests`), plus `pillar` modules (click paint, right-click erase, `pick` eyedropper defaulting to `floor.concrete` for thick / `ceil.steel` for slim, intercepted ahead of `TryResolveFace` so hits never fall through to the floor underneath, previewed via `PillarId` with `StationStructureModuleRenderer.TryBuildPreview` in `ShowFaces`, and applied to both thick and slim pillar shafts in `StationStructureModuleRenderer.BuildPillarParts` while unpainted slim pillars stay `darkSteel`; `StationStructureBuilderTests`, `StationStructureGeometryTests`), while `ShowFaces` resolves each cell's effective meshed shape via `StationCellRenderer.TryGetCellShape` / `StationCellMeshWorkspace.TryGetCellShape` (falling back to `StationCellRules.ShapeOf`) so paint previews hug half-walls, half-corners, ramp-thinned walls, compound `Cuts` (outer + inner half-cell quads), and `Upper`/`Lower`/`Plan` wedge slopes (`StationPreviewShapeParityTests.FacePaintPreviewHugsHalfWallCornerCutAndWedgeSurfaces`). See
  [references/rendering-lod-fsr.md](references/rendering-lod-fsr.md).
- **Equipment placement parity:** `StationModulePlacement` handles authored
  traffic lights, street lamps (coexisting with `fence` and outdoor surfaces, with
  the pole shifted `-0.30 m` toward local `-Y` to clear centreline fences and
  `StationRoadDetails.StreetLampSetback = 0.75` keeping auto-populated curbside
  poles `0.45 m` outside the curb), virtual exits and all four wall-doorway widths. Wall hits use
  the clicked backing side and course. Preserve fractional authored wall heights
  through the ghost key, `ModuleFacts.ExactZ` and save edits. Escalator placement
  checks every lower landing tile, including side lanes. Ramp collisions
  (escalators, non-block stairs, walkways) use per-tile sloped body boxes
  (`StationRampRules.BodyBoxes` + `StationFootprints.CollisionBoxes` /
  `OverlapsModuleBody` with `1e-9` contact tolerance, matching Web's
  `rampBodyBoxes` / `collisionBoxes`) across `StationModulePlacement`,
  `StationLiftRules`, `StationRailPlanner`, and `StationRoadTool` rather than
  the full rectangular `TryEnvelope`, so escalators stack at the same `(x, y)`
  across floors and open space beneath the upper slope / above the lower run
  stays clear (`StationRampCorridorTests`). PSD cover placement
  resolves one preview and commit batch from the picked full-height support,
  skips covered tiles, and commits a whole screen run in one undo frame; `StationPsdEndRules.ResolveCoverPlacement` pre-indexes existing covers and prefilters once via `StationModulePlacement.CollectCandidateCollidersForBounds` / `ResolveWithPrefilteredColliders` (`O(M + W)`), `Support`/`CeilingSupport`/`NextExitName`/`TrySnap`/`TrySnapCover` use `ModulesOfType(...)`, `psd-end` covers (`variant == "cover"`) are sim-inert across `StationEditClassifier.IsSimInertDecorModule`, `StationWalkGraphBuilder`, and `StationWalkGraphWorkspace`, report `psd-end-cover` on selection (`StationEditSession.SelectionLabel`), check solid/half-wall collisions when snapping, and act as wall-face hosts for wall fixtures and bracket signs (`StationBracketFaces.SnapWallFaceOnCover`/`SnapBracketFaceOnCover`/`SupportedOnCover` using `ModulesOfType(...)`).
  `StationRoofTool` owns stair-block clicks and held drags. It converts the UI
  heading with `NormRot(1 - rotation)` and lays the drag across the treads.
  Verify with `StationDecorTests`, `StationWallAimTests`,
  `StationPsdEndSnapTests`, `StationRampCorridorTests` and `StationRoofTests`,
  then check the rebuilt portable player on the affected gestures.
- **Equipment variants and attachments:** A double-sided TV is two opposing
  records in one edit, including in a dragged run. Reuse the same pair verdict
  in preview and commit. `StationPlatformDoorways` snaps boarding ink using
  consist cadence (`CollectDoorways` / `SnapFloorMark` / `BuildRunMarks`) and places
  waiting ink behind existing boarding marks before falling back to a doorway —
  both for single clicks/moves and dragged runs (`StationModuleRuns.RunSlots` /
  `PlanRun`, converting `anchor.Z - 1` / `target.Z - 1` from air-above-floor
  `moduleZ + 1` to `moduleZ`). `StationPlacementPreview` applies
  `draft.OffsetX`/`draft.OffsetY` directly for `floor-mark` ghosts rather than
  reading `cfg["offset"]`. Preserve `edgeId` and world-space `cfg.offset`
  through move and save edits. `StationWallAim` carries vertical calligraphy
  mounts and booth-header sign attachments. `StationCeilingMounts` and `StationCeilingAim`
  resolve hanger-mounted fixtures strictly to the crossbar underside (`3.8 m` roof / `2.8 m`
  post, zero crossbar interpenetration); `StationSignView` (both promoted `SignCeiling.prefab`
  and procedural `BuildParts`, with 12-city rod styling, matte `#1b1e24` `BlackMaterial`, and
  `BuildWallBracket` passing Three.js Z-up coordinates into `SignFrameHardwareBuilder` so
  `sign-wall-bracket-*` hardware mounts on the wall bracket),
  `StationStructureModuleViews` (`StructureParts` helpers for hangers, pillars, and all 5 roof
  variants), `BoothModuleViews` (`AddCeilingMountHardware` at `lastTier: 0` for `info` booth
  canopies), and `StationRailMeshes` (`BuildBridgeNoiseBarrier` / `BuildBridgeRailing` with
  `lastTier` LOD stripping) mirror Web's `DisplayFrameHardware` industrial detailing. Roof bays
  use the hit cell on the
  active editing level, with the rotated bay centre floored like Web.
  `StationEquipmentParityTests`, `StationSignViewTests`, `StationCeilingMountTests`,
  `StationStructureGeometryTests`, `StationRailGeometryTests`, and `StationRoofTests` cover
  these paths.
- In **equipment placement and Move**, fence clearance uses the shifted
  tread band at each stair-flight landing, including outer lanes. Fresh
  head-houses use lettered names with 口, virtual exits use a
  bare letter, and Shanghai uses numbered 号口 for both. Wall doorways keep
  the shared unnamed-exit label. A guidepost prefers the selected exit and
  falls back to the first exit in document order.
  PSD end panels re-snap the corner, `cfg.line`, and offset on Move (inheriting
  line colour across connected continuations and chained 90° turns via
  `StationPsdEndRules.ResolveLineId`). Covers re-snap their
  support, side and trim. Persist the resolved geometry with the same
  verdict used for preview. Both canvas and bridge Move acquisition use
  the Web move allowlist and exclude bridge-owned piers. Verify with
  `StationEquipmentParityTests`, `StationPsdEndSnapTests`, and
  `StationPlan39ParityFixesTests`.
- **Model detail, storey camera invariance, non-active storey Mesh LODs & desktop batching:**
  Changing the active storey (`StationCameraController.SetActiveLevel`, `view.set { key: "level" }`,
  `Q`/`E`, level rail, or `floors` / `levelBase` shifts via `edit.floors` → `StationHostEdits.TryPlanFloors`) only updates what is displayed (visibility, grid height, overlays, hover re-aim; there is no standalone `G` level: `StationCellMesher` / `StationCellMeshWorkspace` assign all `z = 0` cells — virtual ground, `painted-ground`, authored blocks, and walls alike — uniformly to `StoreyBand(groundZ)` in `StationSurfaceRole.Ground` with no `IsSplitGroundCap` / `LevelBands` split and exclude `Ground`-pass keys from `IsBandSolid` and `StationSurfaceRole.Plate` occlusion so `HideGround` hides every `z = 0` cell together without leaving `z = -1` / `z = 1` blocks hollow, while `StationVisibility` / `StationModuleLevels` still map `0 m`-based external modules and `0 m` crowd/shadows to `GroundDisplayBand()` when `1F != 0`, and `IsCeiling` / `ComputeIsSuspended` exclude virtual/untagged `z = 0` ground; `StationCustomFloorsTests`)
  grid height, overlays, hover re-aim) and never moves or resets the camera (`Position`,
  `Target`, orientation, zoom, and FOV stay put); only explicit `Frame()` (`camera.frame`)
  recentres on `(Bounds.center.x, Bounds.center.y, ActiveLevel + 1)` (`StationCameraTests`).
  `StationCameraMath` mirrors Web's zoom limits (`MinDistance = 2f`, `OrthoZoomMin = 0.03f`)
  and visible-span `MoveSpeedForSpan` (inverse zoom-in scaling below the 40 m reference span,
  capped at `MaxBasePanSpeed = 30f` normal / `MaxShiftPanSpeed = 60f` Shift).
  `StationGraphicsSettings` + `StationHardwareProfile` + `ModelDetailTiers` own independent 3-tier models
  (`auto` / `high` / `balanced` / `low`, defaulting to `auto` when unset in `PlayerPrefs`, bridged via `graphics.get` / `graphics.set` with `resolvedProfile` and `resolvedAntialiasing`). `StationHardwareProfile` classifies capability-first (software/weak/low-RAM/low-VRAM → `Low`/`fxaa|off`; integrated GPUs evaluated by system RAM before VRAM so 128–1024 MB Windows BIOS carve-outs stay `Balanced`/`smaa` on `> 8 GB` laptops; discrete `> 4 GB` or unknown desktops default to `High`/`msaa4`, stepping to `msaa2` at 4K `<= 8 GB`). Only the
  active tier's prefabs (`Resources/ModelTiers/{High,Balanced,Low}/<PrefabName>.prefab`)
  and procedural geometry are resident at runtime (zero
  cross-storey LOD step-down, zero `forceMeshLod` overrides; previews and picking use the
  active tier directly). Switching tiers enters `#game-loading` and runs
  `StationLoadCoordinator.ReloadWorldForModelDetailYielded` (tearing down the visual world,
  releasing `RuntimeCatalogue`/`TrainCatalogue` prefabs +
  `Resources.UnloadUnusedAssets()`, and rebuilding on the new tier while preserving
  document/revision/simulation/camera/active-storey state; verified by `StationModelLodTests`
  and `StationModelTierSwitchPlayTests`).
  `VerticalModuleViews` GPU-instances escalator/walkway steps via
  `EscalatorStepInstancedDrawer`, `StationPrefabBatch` combines same-material
  single-tier child meshes,
  `StationInstancedSurfaceDrawer` frustum-culls and coalesces same-key visible
  chunks across draw calls (`EquipBatchThreshold = 3`),
  `OpeningModuleViews` merges static opaque PSD parts / compacts `Gate`/`Door`/`Cubicle`
  subtrees / instances repeated `psd-end:cover` runs, and `PassengerCrowdView`
  frustum-culls early via `Skin.forceRenderingOff` (never `Skin.enabled`, which
  would poison `StationVisibilityTarget` eligibility) with O(N) two-pointer tick
  alignment and per-frame animation/spawn budgets (`StationPerf*Tests`). Keep
  `GraphicsJobMode.Native` off and `QualitySettings.maxQueuedFrames` at default on Win64 D3D12.
- **Runtime FSR 1.0 upscaling & anti-aliasing:** `StationFsrUpscaler` supports `native`, `ultra`,
  `quality`, `balanced`, and `performance`. Uses URP native FSR (`urp-fsr1`). `StationAntiAliasing` (`PlayerPrefs` `metro.graphics.antialiasing`,
  exposed via `graphics.get`/`graphics.set` `antialiasing`/`resolvedAntialiasing`/`msaaSamples`) supports
  `auto`, `off`, `fxaa`, `smaa` (`AntialiasingQuality.High`), `msaa2`, and `msaa4`
  (defaulting to `auto`), clamping MSAA to GPU
  support, keeping `renderPostProcessing` off for `off`/`msaa*`, applying to main
  and exploded game cameras (`StationRenderRig`, `StationExplodedView`), and
  leaving offscreen CCTV/reflection cameras untouched (`StationFsrSettingsTests`,
  `StationCameraVisibilityParityTests`).
- **Lock-free state publish, TV repaint budget & Unity audio:**
  `StationSimulationHost` snapshots immutable crowd counters and
  `StationPublishedStatistics` into `StationPublishedSimFrame` so 10 Hz
  `PublishStateNow()` stays lock-free on the main thread, while
  `StationGameHost.TickFrameSinks()` (and `StationExplodedView.TickCurrentSimulation`)
  latches one coherent snapshot per rendered frame via
  `BeginPresentationFrame` / `EndPresentationFrame` (exposing `PresentationFrame`
  to `TrainConsistFrameSink`, `ModuleMotionFrameSink`, `SessionPassengerFeed`,
  and `StationExplodedView`, plus `LastPresentedFrame`, with sim-seconds
  `subTickProgress` seeded from `frame.PresentationFraction` and preserved across
  `sim.speed` changes) so mid-frame background worker ticks cannot cause torn
  `Tick`/`Fraction` reads or forward-then-back train teleports
  (`TrainConsistViewTests.PresentationFrameLatchPreventsMidFrameWorkerTickFromTeleportingApproachingTrain`,
  `TrainApproachPlayTests`); streaming crowd state
  (`StationCrowdStateContributor.BuildJson`) and camera poses
  (`FastCameraPosePublished`) without intermediate `JObject` trees and caching
  raw JSON for `crowd`, `statistics`, `displays`, `render`, `psd`, `exit`,
  `roads`, `overlays`, and `sign`; PlayMode `StationDisplayTvArtwork.StateContributor`
  defers painting to `Advance()` (`4/frame`, `skipHidden: true`, pooled
  `StationTvPlatePainter` RTs). `StationCommandRouter` (`StationEditAudioOutcome`)
  derives edit cues without extra scene picks, and `StationAudioAcoustics` +
  `StationGameHost.LateUpdate`/`PublishAudio` stream `10 Hz` (`1×`) / `30 Hz` (`> 1×`)
  3D concrete-occluded ambience (`crowd`, directional `train-brake`/`train` with
  `runId`/`elapsedS`, `traffic`) and speed-safe station events (`door-open`, `broadcast`,
  `door-warning`, `door-close`, `turnstile`) via `JsonTextWriter`
  (suppressing duplicate silent frames) on the session-scoped `audio` channel
  for `game/src/unity-ui/unityAudio.ts` using `game/public/audio/`. Hover,
  cancels, no-ops, paused frames, and parked trains stay silent.
- **Simulation & vertical circulation parity:** Sparse hierarchical routing
  (`StationSparsePolicy`/`Topology`/`Router`, default `StationRoutingMode.Sparse`)
  mirrors `game/src/sim/sparse*.ts` (`StationSparseRoutingTests`,
  `crowd-routing-oracle.json`). Arrivals and alighters use the 0% step-free /
  8% luggage mix (`StepFreeChance = 0.0`); train berths align doors with PSD openings, centre dual-platform
  (Spanish-solution) tracks at `track.d / 2`, spawn alighters inside the cabin to
  walk out through the train door and PSD (`StationServiceRuntime`,
  `PassengerCrowdView`, `StationTrainAndRailParityTests`), and `TrainDoorRig.Bind`
  un-plugs `closed.z` by `bank * plugTravel` on `authoredOpen` prefabs so Type A
  doors seat flush when closed and clear PSDs (`0.04 m` recessed leaf frames) when
  open. Platform PSDs use each line's colour band, amber oval doorway lights,
  half-height moving-leaf rails/caps, support platform PSD deletion
  (`cfg.psd = "none"` + `cfg.removedPsdSides`, preserving yellow safety lines and
  undo/redo; on PSD-equipped lines `line.psd != "none"`, `StationTrainPose.IsDeletedPsdEdge` excludes deleted-PSD edges from `TrackDoorSides`/`DoorBankMask`/`PlatformPoints`, `TrainConsistGeometry.TryBerth`, and `StationServiceDoors.ForService` so train doors stay shut and passengers do not board/alight on that side, while `line.psd == "none"` lines still open normally; `TrainConsistRenderer.TryStageLocalDelta` also rebuilds on line `Psd` changes; `StationTrainAndPlatformVisualsTests.DeletedPsdSideKeepsTrainDoorShutWhileNoPsdLineStillOpens`), and reset incrementally via `StationHostEdits.PlanRegenRail` →
  `StationEditSession.TryApplyCells` (`edit.rail.regen`, clearing `removedPsdSides`
  before `DerivePlatformEdges` and using `ReplaceModule` for existing edge IDs
  so commit and undo stay on the retained `LocalEdits` path;
  `StationCityAndHostEditsTests.RailRegenRestoresRemovedPsdSidesIncrementallyWithoutFullReload`). Trackside `rail-signal` (信号机) aspects are driven live by
  `StationRailSignalArtwork` (`StationTvSchedule.TryNearestTrain`, per-world
  `WorldState.RailSignals` on `StationStreetModuleRenderer.Active`, `IStationFrameSink`):
  red on `None`/`Approach`, green from `Berth` through `Depart`, keeping
  `signal-lamp-2` unlit and recapturing lens materials for Ghost/Clear/cutaway
  visibility (`StationRailSignalTests`). Lifts are authored natively in Unity C# (`VerticalModuleViews.Lift.cs`, `LiftArt.cs` —
  modular `1×2`/`1×1` brushed steel panels with `14 mm` welding seams, polished granite
  floor, baked `2048²` Chinese/English signage & round-button atlas `Resources/LiftArt/lift-atlas.png`
  exported from `LiftDetail.ts` via `tools/unity-assets/export-lift-art.mjs`, 24-segment
  circular push buttons and cabin `小心夹手` discs, `LiftAnimRig` secondary motion, warm-only
  cabin bulb in `StationBulbLights`, `LiftDetailTests`), model 40 s cycle, 15 riders/cycle queue wait, 0/30/300 s
  mobility penalties, and 3-phase walk-in/ride/walk-out (`LiftPhase` 0/1/2), and
  `edit.lift.doors` (`StationHostEdits.TryPlanLiftDoorSide`) accepts all four `LiftDoorSide`
  values (`front`, `back`, `both`, `none`) in parity with `VerticalModuleViews.ServesSide`,
  `StationExitSnapping.LiftDoorSideAllowed`, and `StationLoadCoordinator.LiftDoorMasks`
  (`StationCityAndHostEditsTests`), while `VerticalModuleViews.ApplyLift` gates `CabinFront`
  and `CabinBack` independently on whether the aligned `LiftLevelRig` serves `Front` / `Back`
  (matching Web `LiftSystem.ts` `setDoorsSides`) and `VerticalModuleRenderer` (`Populate` /
  `StageLocalDelta`) plus `StationExplodedTrayBuilder.BuildLiftSlice` resolve landing floor
  solidity via `StationFootprints.IsSolidAt` / virtual street at `z == 0` so grade-level outdoor
  lifts build and open their `0 m` landing and cabin doors
  (`VerticalModuleViewTests.LiftCabinOnlyOpensTheDoorSideServedByTheAlignedFloor`,
  `OutdoorLiftAtGradeBuildsAndOpensLandingAndCabinDoorsOnVirtualStreet`);
  stairs charge `32 s × StairFlights` (`StationServiceFrameTests`). Multi-run stairs
  (`flights.Count >= 2`, mirrored across `StationRampPlanning.StairRunLevels`/`StairFlightsFor`,
  `StationStairSlides.Slides`, `StationRunGeometry.StairFlightSlides`/`IsStairQuarterTurnAt`/`StairLandingShape`,
  and `VerticalModuleViews.StairFlightSlides`/`IsQuarterTurnAt`/`LandingShape`) place landings
  at each storey middle and intermediate storey floor with ≤ 18 risers per run, repeat 90° turns
  with per-pair quarter-turn corners, and alternate 180° switchback / side-step forward lanes to
  keep the first storey's two-lane footprint; they evaluate middle-landing joins independently per platform via
  `StationRunGeometry.StairLandingJoins` / `StairLandingExposedEdges` (exact height match within
  `1e-6`, opposite exposed edge overlap): `VerticalModuleViews` drops separating railings, bridges
  landing slabs flush to the grid seam (full & partial spans), extends perpendicular outer rails to
  the seam corner, and expands `VerticalSearchEnvelope` across all `StairFlights` endpoints, while
  `StationLoadCoordinator` projects `StairFlightFacts` / `StairLandingFacts` into
  `StationWalkGraphBuilder` and `StationWalkGraphWorkspace` (`Pack3Half`/`TryNodeHalf` half-metre
  virtual landings, per-flight bidirectional `WalkEdgeKind.Stair` servers, and
  `ComputeBlockedLandingSeams` with incremental `StageCellDelta` seam diffing) and
  `StationServiceRuntime` resolves half-metre landings via `FloorZ2Of` / `TryNodeAtFloor`
  (`StationRampJoinTests`, `StationMultiStoreyRampTests`). `VerticalModuleViews.StairWallSides`
  probes both the tread course and the `+0.835 m` upper wall-bracket course (without clamping to
  `high.z`) so pit walls stopping at an upper floor slab never emit floating wall-mounted handrails,
  and `FitStairFencePillars` / `BuildBandFencePillars` emit detailed fence-matching receiver posts
  via `AppendFenceReceiverPost` (matching `OutdoorModuleViews.AppendFencePost` / `AppendBlueSteelPost`,
  seating joining stair handrails into the cylindrical post center; verified by
  `StationFenceAndDragPlacementTests` and `VerticalModuleViewTests`). Local line
  edits (`edit.line.update`/`add`/`remove`, undo/redo) project changed `Lines`
  through `StationSessionProjection.Delta` → `StationSessionDelta.Lines` →
  `StationSessionDocument.ApplyDelta` (O(1) reference-equal skip otherwise);
  `StationSimulationSession.CommitDocumentEdit` syncs `dispatchTracks` on line
  ID add/remove (`RebuildLineTracks`) and passes `previousDocument` into
  `ApplyDayCore` so headway edits immediately shift pending `nextDispatch`
  entries by `newHeadway - oldHeadway` (`StationSimulationSessionTests`,
  `StationCityAndHostEditsTests`).
- **Save `cfg` JSON typing, saved depth level & load normalization:** `StationModuleEdits.ToSaveRecord` /
  `Scalar(key, text)` enforces v1 JSON scalar types using `StringConfigKeys` (so numeric
  line IDs like `"1"`, exit names, and module-reference IDs never serialize as JSON
  numbers and break strict `m.cfg.line === lineId` matching in Web), `BoolConfigKeys`
  (so `track` `bridge`/`tunnel` flags always serialize as JSON booleans; `StationRailPlanner`
  sets `draft.Set(true, "bridge")`), and `long.TryParse` before `double.TryParse` (so
  integer config values never emit `.0` floats). `StationDocumentReader.Str` formats
  integral `JTokenType.Float` tokens without trailing `.0` (`1.0` -> `"1"`), and both
  `StationSaveCandidate` and `StationDocumentStreamingReader` run
  `StationModuleEdits.NormalizeModuleConfigInPlace` (plus `StationLineRepair`) to coerce
  numeric and legacy stringified-float line IDs (`1.0` / `"1.0"` -> `"1"` via
  `NormalizeLegacyFloatId`) so `OpeningModuleViews.LineOf` never misses a line and
  shrinks PSD runs to 1 car; both readers also read optional
  root `activeLevel` (clamped `-100..100` m) into `StationDocument.SavedLevel` so
  `OpeningLevel` restores the depth level recorded at save and defaults to `0 m` when
  absent; `StationGameHost.SaveDocument()` stamps live `ActiveLevel` via
  `StationDocumentReader.Write(doc, savedAt, activeLevel)`. Every non-edit station load
  (`!info.IsEdit` in `StationViewFeature.OnCommitted`, regardless of whether two saves share
  the same `SourceId` such as `"file"` or `"new"`) closes any open `StationExplodedView`,
  resets `StationViewRig` eye-view/section-drag/overlays/pose-cache, calls
  `StationViewCommandApplier.SetStation` + `StationVisibilityState.ResetForStation` (resetting
  the camera view angle/zoom/FOV/projection to home, active height level to `OpeningLevel`,
  section plane, and all view/overlay/cutaway/follow toggles while preserving player `Theme`),
  and resets prebuilt session speed to `1×`
  (`StationLoadPipelineTests`, `StationCameraVisibilityParityTests`, `StationRailToolTests`,
  `StationStructureBuilderTests`).
- **Cutaway clipping, track/road materials & offline video capture:**
  `StationVisibilityPalette.SectionMaterial` converts imported
  `Shader Graphs/glTF-pbrMetallicRoughness` (opaque equipment/paving, transparent
  `floor-mark` ground-sign chunks/decals with `-1/-1` polygon offset, and
  alpha-tested foliage with `multi_compile_fragment _ _ALPHATEST_ON` across
  `StationFinish.shader` forward and depth passes) to `Metro/Station Finish` and
  `Shader Graphs/glTF-unlit` (wall `billboard` posters, TVs, line maps, PSD/exit
  headers, clocks) to `Metro/Station Section Unlit` during cutaway (matching Web
  per-pixel section clipping across every ground sign, wall ad, and display;
  `SyncDerived` maps glTF `baseColorTexture`/`baseColorFactor` updates onto cached
  section clones, and `StationVisibilityTarget.ApplyRendererMaterials` clears the
  section `MaterialPropertyBlock` on cutaway exit even when the restored base
  material has no `_SectionPlane`), while
  `StationInstancedSurfaceDrawer.SubmitNow` culls cut-away
  instances on non-section shaders (`StationSectionPlane` keeps
  `dot(n, p - point) <= 0`). For ghosted alpha-cutout foliage (`_ALPHATEST_ON`),
  `StationVisibilityPalette.ApplyTranslucentOverrides` scales `alphaCutoff`/`_Cutoff`
  by `resolvedAlpha` so all 9 tree variants (`ModuleViews`, `OutdoorModuleViews`,
  `StationFootprints.TreeHeight`, `StationTreeVariantTests`) stay visible when ghosted.
  Procedural track (`StationModuleGroups.TrackMaterialColor` /
  `TrackBallastMaterial`, preferring `Metro/Station Finish` with
  `_VertexColorWeight = 0` and `_FixtureReflection.z = 4` on `track rail`,
  including `cfg.trackBed = "ballast"` gravel prisms/sleepers)
  and road (`StationRoadView`, driven by `Metro.Build.StationRoadDetails` and
  procedural `StationRoadTextures` with upward `+Y` normals, metric UVs, and
  `_VertexColorWeight = 0` in parity with Web GB 5768.3 markings and CJJ 36 street details; `StationRoadLayout.SurfaceReason` allows roads at any height with a complete solid floor and 4 m clear headroom including unexcavated `z = 0` street, `StationRoadView.ShowPreview` renders Web-parity translucent blue/red tinted asphalt deck + curbs + lane dashes + per-lane straight flow arrows (`preview direction arrows` emitted directly via `StationRoadLayout.LaneSign` at `surface + 0.022f` matching Web `RoadModel.ts`, since `StationRoadDetails.Plan(..., preview: true)` leaves `plan.Arrows` empty; `StationRoadTests.RoadPreviewEmitsPerLaneDirectionArrowsMatchingTrafficFlow`) + cyan/gold node rings (including zero-length `Hover` and blocked drag previews via `RoadEditPreview.SurfaceValid`), and `StationSectionView` / `RoadVehicleViews` mark only `z == 0` roads/vehicles as `gradeOwned` so `HideGround` keeps underground and elevated roads visible)
  materials pass authored sRGB directly to `_BaseColor`
  (never `.linear`), map Three.js roughness to `_Smoothness = 1 - roughness`, and
  enable `_ENVIRONMENTREFLECTIONS_OFF`. Station finishes, architectural glazing
  (`StationGlazing` + `Resources/StationGlazing/`), and imported transparent glass
  (`StationGlassScene`) share `Metro/Station Finish` ceiling-fixture and backlit
  wayfinding-sign reflections (`StationFixtureReflections`, `±2 cm` vertical band
  bias in `StationFixtureReflection.hlsl` to prevent concrete top-face ULP seams),
  underground light falloff (with local sign-lightbox spill in `.b`), and planar
  glass reflections (`StationGlassReflections`; ghost/clear clones clear
  `_GlassOptics`). Illuminated wayfinding signs draw via
  `Resources/StationSignFace.shader` (`Metro/Station Sign Face`, trilinear
  mipmapped faces, crisp halo-free backlit luminance, cutaway and Ghost/Clear
  aware), bulb-bearing props (rail signals synced with live `StationRailSignalArtwork`
  red/green aspects, electrical cabinet pilot LEDs, traffic lights, scanners,
  escalators, lifts, gates, booths, and tunnel wall lights) upgrade small
  indicators to self-lit `StationBulbMaterials` and drive camera-prioritized
  URP point/spot lights via `StationBulbLights` (fare-gate recessed LED screens
  use subtle outward-directed `LightType.Spot` cones — skipping `fence` gates
  and matching green/red indicator polarity — so they never wash the stainless
  cabinet face or surrounding floor; evaluated uncrushed by
  `UndergroundFixtureLight` in `StationFinish.shader`, clamping punctual
  `localSmoothness <= 0.56` to prevent enamel glare hotspots), all screen-based
  and backlit showcase equipment — vending machines & ATMs (`vending`,
  `vending-wide`, `atm`, with full-window `_ShowcaseLight` interior
  backlighting + `StationGlazing.ShowcasePane` in `StationGlassScene`), ticket
  vending & recharge machines (`tvm`, `recharge`, `recharge-wall`), wall &
  ceiling monitors (`monitor`), hanging PIDS arrival TVs (`tv`, solo and
  paired back-to-back), and double-sided digital/countdown red LED clocks
  (`clock` non-analogue) — uses analytical flat-plane rectangular surface lights
  (`StationSurfaceLights`, `MaxLights = 20`,
  `Resources/StationSurfaceLight.hlsl` supporting both vertical and tilted
  screen planes via `cross(lightRight, lightNormal)` in `StationFinish.shader`
  + `StationStainless.hlsl`, isolated in `StationCctvCapture`), and active
  trains project single-pass Gaussian-feathered volumetric headlight/taillight
  beam cones (with restrained subtle rear taillights), hemisphere-gated lamp
  flares (`TrainLampRig`, `StationTrainBeam.shader`, `StationTrainFlare.shader`),
  and analytical tunnel/rail spotlight illumination (`TrainBeamLights`,
  `StationTrainBeamLight.hlsl` in `StationFinish.shader`) across all five stocks
  (`A/B/C/D/L`, `TrainConsistViewTests`, `StationBulbLightsTests`).
  Train cabins are lit analytically too: `TrainLampRig.Measure` records each car's `cabin-floor`/`cabin-ceiling` volume (`TrainCabinBox`, `TrainConsistView.CabinBoxes`), `TrainCabinLights.Sync` (from `TrainBeamLights.Sync`, 16 cabins max) publishes `_StationTrainCabin*` arrays, and `StationTrainCabinLighting` (`StationTrainBeamLight.hlsl`, used by `StationFinish`, `StationStainless`, `StationSectionLit`) lights interiors from a ceiling line light and spills it through the side window band onto platform/track/tunnel (full in tunnels, night-scaled above ground). Launching `MetroStation.exe` with opt-in
  `-metroVideoPort <port> -metroSimSync` activates `StationVideoCaptureHost.cs`
  (inert otherwise), forcing native `renderScale = 1.0`, `4× MSAA`, and `lodBias = 4`
  and explicitly submitting GPU-instanced drawers,
  `PassengerCrowdView.DrawContactShadowsNow()`, and
  `StationGameHost.Active?.PrepareGlassReflections(cam, true)` before manual
  `Camera.Render()`.
- **CCTV-mapped security monitors:** `StationCctvCatalog`
  (`Metro.View`, parity mirror of `game/src/sim/monitors.ts`) resolves lens poses,
  sightline clearance, and storey-interleaved wall/ceiling monitor assignments.
  `StationMonitorCctvArtwork` hides coplanar `monitor-view-*` / `low-planar-artwork`
  meshes when ≥ 1 CCTV exists (avoiding glTFast Z-fighting), mounts an upright
  outward-wound `MonitorCctvScreen` quad shaded by `Resources/StationMonitorScreen.shader`
  (`Metro/Station Monitor Screen`, cutaway/fog/Ghost-Clear aware, `_TileMask`, scanlines,
  5×7 bitmap HUD overlay at `2×` scale), and restores `binding.ScreenMaterial` onto
  `ScreenRenderer.sharedMaterial` before `world.RecaptureArtwork` (with
  `StationVisibilityTarget.Refresh()` preserving authored `baseMaterials` across
  Ghost/Clear/Section clones) so off-storey edits never poison the monitor screen's
  base material with a translucent Ghost clone. `StationCctvCapture` renders a hidden URP capture
  camera (no MSAA/HDR/shadows/post-processing, `near = 0.22`, `far = 45`, skybox for
  grade/elevated CCTVs, `_StationGlassPlaneActive = 0` / `_StationFixtureBand = 0` /
  `_StationSurfaceLightCount = 0`
  isolation) gated to visible monitors within 42 m, submitting instanced surfaces and
  escalators with `restrictToCamera: true` and temporarily un-culling frustum passengers
  via `PassengerCrowdView.PrepareForCaptureCamera` / `RestoreAfterCapture`, then blitting
  scratch RTs into persistent per-monitor atlas RTs via `Resources/StationMonitorCopy.shader`
  with `GL.GetGPUProjectionMatrix(Ortho(0, 1, 0, 1, -1, 1), renderIntoTexture: false)` so
  tiles stay vertically upright across D3D12/Vulkan/Metal and OpenGL
  (`StationCctvMonitorTests`, `StationCctvMonitorPlayTests`). CCTV feeds are fixed props
  tied to placed monitors with no user controls.
- **Async bridge artwork scopes & off-storey recapture:** `PsdHeaderArtwork`,
  `StationSignSignage`, and `StationExitArtwork` mint globally unique request IDs
  (`Interlocked.Increment`), route `Receive`/`Pump` across `liveScopes` so inactive
  background-preloaded worlds (`RunBackgroundWorldPreload`) never hijack the active world's
  `Scope`, and promote/retry pending panels on `StationWorldView.Activate()` (`ActivateWorld`).
  Every async artwork applier (`PsdHeaderSlotBinding.Apply`/`Clear`,
  `StationCalligraphyFaceCache.Apply`, `StationExitArtwork`, `StationMonitorCctvArtwork`)
  must restore its authored `Material` onto `Renderer.sharedMaterial` before calling
  `StationVisibilityTarget.Recapture` / `RecaptureArtwork` so replies arriving while a
  storey is in `Ghost`/`Clear` mode never poison `baseMaterials` with a translucent Ghost
  clone (`OpeningModuleViewTests.BackgroundPreloadedWorldDoesNotHijackActivePsdHeaderRepliesAndActivationPromotesScope`,
  `PsdHeaderReplyWhileGhostedDoesNotPoisonBaseMaterialOnLevelSwitch`). Similarly,
  `StationVisibilityRegistry.ClearRegisteredTargets()` and `StationVisibilityTarget.Configure()`
  call `StationVisibilityTarget.RestoreBaseMaterials()` before `visibility.ResetMaterials()`
  destroys `StationVisibilityPalette` Ghost/Clear/Section clones, so resident-swapped /
  parked start-screen worlds (`SwapToResident`) never re-enter with destroyed (`null`)
  materials (`StationStartScreenTests.ResidentSwapRestoresDerivedVisibilityMaterialsBeforePaletteReset`).
  All Unity builds (including Release) emit runtime `Player.log` diagnostics for station
  opens/swaps and `render-failed`/`simulation-failed` rejections (`StationLoadCoordinator`),
  `[StartScreen]` transitions and `AuditWorldMaterials` null/destroyed/error-shader checks
  (`StationSectionView`), and missing/unsupported `StationFinish`/`StationSky` shaders
  (`StationFinishLibrary`, `StationSkySystem`).
- **Brushed 304 stainless steel & common materials:** `StationCommonMaterials.cs`
  (with backwards-compatible facade `StationStainlessMaterials.cs`) centralizes 7
  calibrated `StationStainlessPreset` presets (`Brushed304`, `SatinSheet`,
  `Architectural`, `Chrome`, `CabinDoubleSided`, `BrushedAluminum` for `wall.aluminum`,
  and double-sided `DarkBrushedSteel` for `ceil.steel`, wired alongside `wall.stainless`
  in `StationFinishLibrary.cs`) over `Resources/StationStainless/`
  (`1024×1024` sRGB `brushed-albedo.png` + linear `brushed-surface.png`) and
  `Resources/StationStainless.hlsl` in `Metro/Station Finish` (object-space metric and
  hybrid UV-albedo panel modes, Burley/Heitz anisotropic GGX, Lagarde 3-tap outdoor/
  underground IBL + `_StationGlassProbe` blend, cutaway clipping, and Ghost/Clear bypass
  via `StationVisibility.ApplyTranslucentOverrides` zeroing `_StainlessParams`).
  Use `SharedStainless` / `ResolvePrefabPartMaterial` / `UpgradePrefabHierarchy` for
  long-lived GPU-instanced prefab slots and `CreateStainless` / `ApplyStainless` for
  caller-owned per-world palettes (`ClearStainless` clears stainless shading on painted
  clones; `TryClassifyImportedStainless` upgrades `gateSteel` to `Brushed304` and
  `gateChrome` to `Chrome`). Keep `_AdditionalLightsPosition[perObjectLightIndex].w`
  (never `.position.w`) in `StationStainless.hlsl`. Verify with `StationStainlessSteelTests`
  and `StationFinishLibraryTests`. `StationCommonMaterials` also owns
  the deterministic 256² satin-brushed dark architectural cladding texture and material
  (`RampCladdingTexture` / `CreateRampCladding` / `SharedRampCladding` / `PaletteRampCladding`)
  shared by procedural and canonical prefab stair soffits/stringers/landings and escalator
  trusses/undercrofts in `VerticalModuleViews` (`CloneMeshWithMetricPlanarUVs`,
  `AddStairFlightUndersideDetails`, `AddLandingUndersideDetails`, `truss-soffit-seams`,
  `undercroft-seams`).
- **Zone floor rules & ground-level overlay lifts:** `StationZoneLimits.IsCeilingPlate` /
  `IsOpeningCeilingPlate` (`Metro.Build/StationZonePlanning.cs`) mirrors Web's `build/model/Zones.ts`
  and `ceilingCells.ts` across `StationZoneWorld`, `StationZoneMap`, `StationCellNormalization`,
  `StationSaveCandidate`, `StationLocalEdit`, and `StationDocumentStreamingReader` (`suspended-ceiling`
  always non-floor; `opening-ceiling` only excludes overhead plates with `z - StationFloors.Band(z, floors) >= 3`;
  sloped `tri-upper` wedges excluded while exposed flat-top `tri-lower` wedges stay zoneable;
  `StationZoneWorld.OpenAbove` and `StationZoneMap` treat untouched virtual street at `GroundZ`
  as solid so buried `z = -1` wall tops stay excluded; and `StationZoneLimits.IsUndergroundArtifactAtGround`
  filters B1 `painted-ground` / `finish.bottom` / unshaped `wall`/`auto-wall` records at `z = 0`
  without an explicit non-street zone or room out of `StationZoneMap.Floors` / `FloorsAt`).
  `StationZoneSurfaceLiftIndex` (`+0.10 m` raised sidewalk/lawn, `+0.004 m` flat, `+0.04 m` road) lifts
  zone overlay quads (`StationOverlayViews`, which also invalidates cached zone bands on `sidewalk`/`lawn`/`road`
  deltas), labels (`StationZoneMap.Labels`), and `ZoneTool` top-face previews (`StationPlacementPreview.ShowZone`).
- **No silent fallbacks & public pack hygiene:** Report unresolved modules via
  `context.ReportUnresolved(...)` instead of substituting placeholder boxes.
  All characters ship from `Resources/AnimePeople/` (`ORIGINAL_PROCEDURAL`), verified
  by `unity/tests/passenger-profile.test.mjs` (see
  [metro-unity-assets](../metro-unity-assets/SKILL.md)).

## Verification checklist

1. Ensure every new tracked file under `unity/Assets/` has a paired `.meta` file
   (`node tools/unity-assets/ensure-meta.mjs` also enforces 2D `TextureImporter`
   blocks on images).
2. Run `tools/unity-parity/check-unity-compile.ps1` (use `-OutSuffix <tag>` for
   parallel runs) and `npm run test:unity`.
3. Run the owning EditMode/PlayMode tests (`-TestFilter <SingleFixtureOrMethod>`)
   and `smoke` via `metro-editor.ps1` (or `metro-unity.ps1` on a scratch copy;
   pass `-Graphics` for GPU/pixel tests like `StationHighlightRetentionTests`).
4. When touching shared bridge, React UI, or desktop overlay
   code, run the verification steps in
   [metro-unity-ui](../metro-unity-ui/SKILL.md#verification-checklist).
5. **Always rebuild the portable Windows `.exe`** (`npm run build:unity:windows` →
   `.preview/unity/StationDesigner.exe`) after Unity runtime, UI, or player fixes,
   and smoke-verify IL2CPP Release behaviour (e.g., via `-metroVideoPort`) when
   touching hot pose/frame paths — MSVC `14.51` IL2CPP Win64 Release can miscompile
   field forwarding out of large by-value structs (as seen in `TrainConsistView.Apply`,
   now isolated behind `[MethodImpl(MethodImplOptions.NoInlining)]` scalar `ApplyPose`)
   while Mono Editor tests pass.
6. Keep scratch projects, captures, and build outputs inside `.preview/unity/`.

## Hide-walls parity
Wall definition mirrors web `sim/wallDef.ts`: `StationWallRules` (Runtime/View) is the shared full-height-column rule used by `StationCellMesher`/`StationCellMeshWorkspace`, the exploded layout plan and tray builder; round tunnel casing/lining are split at `z = Centre` (`tunnel-casing`/`tunnel-casing-top`, `tunnel-concrete-lining`/`tunnel-concrete-lining-top`) under `StationWallPart.Attach` children (`tunnel-walls` `Wall=true`, `tunnel-top-walls` `Wall=true, TunnelTop=true`, and `tunnel-top-fixtures` `Wall=false, TunnelTop=true`), so `HideWalls` fades/hides both halves while `HideRoof` and `AutoCeiling` (`!HideUi`) hide the top half and upper-wall fixtures (`StationVisibility.Decide`, `StationScenePicker` casing picks both halves, `StationExplodedTrayBuilder` checks `wallPart.Wall`). Keep web and Unity changes in lockstep.

## Delete tool & right-click drag parity
`StationPointerRouter.BeginFamilyDelete` (Delete tool `B`) and `EquipmentTool` right-click/drag (`StationModuleRuns.SupportsRightDragDelete`, including `sign-bracket` and `psd-end-cover`) share `StationCellTool.BeginGenericLineRemove` / `StationModuleRuns.PlanGenericRemove` for every `IsLineDeletable` piece, matching Web's `DeleteTool` / `EquipmentTool.beginDeleteLine`. Variant-matched run erases (fences, noise barriers, tactile paving, court dividers) lock to the clicked piece's variant (`RunTemplateFor`), always step by `1` regardless of `lineSpacing`, and start dragging immediately on move (`> DragPixels`, skipping `LongPressMs`). `escalator`, `walkway`, and `lift` claim the secondary button (`StationToolSelection.PaletteOwnsSecondary`, `RightClaim = "erase"`) and route right-click/drag through `StationCellTool.Begin(..., "delete", 2, ...)` in `Down` and `RightTap` only — keep `StationPointerRouter.Aim` strictly non-committing so hovering or switching tools never triggers deletes (`StationDeleteSweepTests.EscalatorWalkwayAndLiftHoverNeverDeletesModules`). Keep `StationSweep.FamilyOf` in lockstep with Web's `sweep.ts` across all loose families (`urinal`, `mirror`, `tunnel-fixture`, `tree`, `hanger`, `pillar`, `court`, `electrical-cabinet` variants, `ac-unit` / `ac-unit-compact` / `ac-unit-compact:wall`, `psd-end-cover`) and verify with `StationDeleteSweepTests`.

## Hover placement & ground-hole scan invariants
Avoid full `index.Document.Modules` scans on pointer hover (Tianhe Park holds 77k+ modules, >90% `lawn`/`sidewalk`): `StationFootprints.IsGroundHole` gates street-level exit openings by `ExitFloorBounds` and `ModulesOfType("escalator" | "stair")`, `StationModulePlacement.CollectColliders` iterates `StationIndex.ModulesByTypeMap` (skipping `lawn`/`sidewalk` for non-outdoor/non-road candidates) with coarse XY/Z bounds culling before `TryClearance`, and `VerticalModuleViews.TryBuildPreview` queries `ModulesOfType` (omitting `neighbours` for `lift`). Guard with `StationLiftToolTests.MeasureLiftHoverOnTianheNearE1Exit`.


## Wall lights under 灯具

`StationFootprints.IsWallLight` identifies saved light variants `wall` (壁灯)
and `spot` (射灯). `StationWallAim.AlignDecor` centres each on the clicked
course. `StationEquipmentModuleRenderer.BuildWallLight` supplies generated
geometry for previews, full loads and local changes. Ceiling fixtures retain
their catalogue prefabs.
For 壁灯, use a 320 × 205 mm backplate and 320 × 140 × 260 mm clearance
(width, depth, height). Keep the local head centre at Z = −0.4325 m and
place the emitter 52.5 mm forward along the tilted lens normal.
`StationBulbLights` uses individual room spot emitters
(114° and 42° full angles) with the existing night gate. Exclude these from
ceiling clusters, ceiling reflections and the indoor ceiling field.
Run `StationBulbLightsTests.WallLightAimsFromItsOwnCourse` in EditMode.

## Direction ground arrows (`floor-mark` `direction`)

`StationFloorMarkArtwork` (`Metro.App.Views`, paired with `game/src/unity-ui/floorMarkProvider.ts`
wired in `main.tsx`) binds `floor-mark` (`variant: "direction"`) arrows to their selected line's
colour and name (`ResolveLine` mirrors Web's `floorMarkLine`), synthesizing an immediate C# arrow
texture on frame 0 and upgrading the cached `Texture2D` in-place via `floorMarkRequest` →
`floorMark.chunk` / `floorMark.ready` (vertically flipped for glTFast UVs) across
`StationSurfaceModuleRenderer` (initial build, incremental delta, fallback, and
`TryExtractTileParts`), `StationPlacementPreview`, `StationExplodedTrayBuilder`, and
`StationVideoCaptureHost`. Verify with `StationFloorMarkArtworkTests` and
`unity/tests/unity-providers-and-verbs.test.mjs`.
