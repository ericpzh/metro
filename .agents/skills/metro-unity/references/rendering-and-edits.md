# Unity Rendering, Retained Edits, Picking & Visibility

Active C# rendering contracts in `Metro.View` and `Metro.App`. For measured
benchmarks and memory budgets, see
[perf-unity.md](../../metro-repo/references/perf-unity.md); for Mesh LOD baking
and per-model triangle counts, see
[metro-unity-assets](../../metro-unity-assets/SKILL.md) and
[unity-model-lod-inventory.md](../../metro-unity-assets/references/unity-model-lod-inventory.md).

## 1. Retained incremental edits & cell meshing

- **Local edit pipeline (`StationLocalEdit`, `StationLoadCoordinator`,
  `StationWorldView`):** Ordinary cell/module edits, `edit.undo`, and `edit.redo`
  patch the 1-ring neighborhood onto immutable `StationRecordPages<T>` (`256`
  records/page) and sharded `StationIndex.TryCreateIncremental` (`StationIndexDelta`),
  deferring full `NormalizedJson`/`EnsureContentHash`. `StationEditClassifier.ClassifyLocal`
  classifies edits as `DayOnly`, `Cosmetic`, or `Structural` (including `Seed`,
  `LevelBase`, and `StoreyHeight` changes) before staging. Height-basis edits
  (`edit.levelBase` via `StationHostEdits.TryPlanLevelBase` →
  `StationLocalEdit.TryApplyMetadata(..., nextLevelBase)` and `TryRestore(...,
  allowLevelAndStorey: true)`) rebuild storey bands cleanly via full
  `StationWorldView.Build`, shift `ActiveLevel` in both `StationGameHost` and
  `StationViewRig`, clear cached edit worlds, sync `StationGridRenderer.SetLevel`
  immediately in `StationViewFeature.RegisterWorld`/`ApplyLocalWorld`, and
  persist `levelBase` on save/reopen and undo/redo (`StationCityAndHostEditsTests`).
  `StationWorldView.StageLocalWorld` / `CommitLocalWorld` updates only dirty
  geometry, affected module families (16 m chunk-indexed surface modules,
  `StationEquipmentModuleRenderer`, `OutdoorModuleRenderer`,
  `OpeningModuleRenderer` for `gate`/`door`/`cubicle`/`psd-end`/`psd-end-cover`,
  `StationStructureModuleViews` for `pillar`/`roof`/`hanger` + column-probed
  `StationBridgePillars`, `StationSignView` inline normalize, displays/artwork
  `tv`/`calligraphy`/`linemap`/`clock`/`glass`/`booth`/`guidepost`, `VerticalModuleViews`
  exits + bounded `StationRampCarve` `onlyExtraRuns: true` & single-pass
  `RampSlopeCutsCore`, `track`/`platform-edge` + incremental `TrainConsistRenderer.StagedTrainDelta`,
  `StationRoadRenderer` via `TryApplyRoadSet` + `TryStageLocalDelta`,
  `StationContactShadowRenderer` 64 m chunk deltas, and cached zone overlay bands),
  and `StationScenePicker.ApplyLocalCommit`, while
  `SimPlanIndex.ApplyDelta` (64-shard COW), `StationWalkGraphWorkspace.StageCellDelta`
  (incremental plan-delta + dense per-`z` grids), `StationSparseTopology.TryUpdateIncremental`
  (jagged `int[][]` adjacency + `OldToNewNode` claim remapping), and
  `StationSimulationSession` `AppendOnlyModules`/`InPlaceUpdateOnly` fast paths
  repair simulation topology incrementally (0 fallbacks across all 99/99 Unity
  objects on Tianhe Park, cutting rotated-station edits from ~1.5 s to ~45 ms;
  see [performance.md](../../metro-repo/references/performance.md)).
  `StationManualWall` bounds existing-wall probes to `±10` XY and `StationCellMesher`
  uses a 4-neighbor same-axis interior occlusion fast path for rotated `plan` cells.
  `StationEditSession.ClearHistory()` unconditionally clears
  undo/redo on every non-edit station load (`stationEpoch` bumps monotonically).
  Any stage failure rolls back document, view, and simulation together
  (`StationPlan32EquivalenceAndRollbackTests`, `StationShellAndRoadDeltaTests`).
- **Retained cell chunks (`StationCellMesher`, `StationCellMeshWorkspace`):**
  Chunks mesh by `16 × 16 × storey × role × finish` across six
  `StationSurfaceRole` passes (`Cell`, `Ceiling`, `Plate`, `Ground`, `Wall`,
  `Roof`), keying faces with lossless 128-bit `FaceRecordKey` and distinguishing
  `MainWorld` vs `ExplodedTray` via `StationCellViewerPolicy`.
  `StationCellSurfacePolicy` classifies full and retained builds from the same
  physical courses across hidden storey boundaries: suspended/opening ceilings
  never occlude adjacent faces; independently hideable masonry roofs apply only
  to the exposed cap of a backed deck at or above grade with a full `2 × 2`
  footprint; retained remeshing keeps a `±2` XY and adjacent-storey halo so
  upper-course edits refresh lower classifications and AO (`StationCellMeshTests`).
- **Automatic walls, `(G)` wall tool & edge placement parity:** Automatic walls belong to
  elevations strictly above a tracked floor through one storey height; preview
  and release reuse the same patch for matching revision/gesture inputs (pinned
  against web by `node tools/unity-parity/record-auto-wall-edits.mjs --check`,
  `StationLocalEditTests`, `StationCellPlannerTests`). `StationCellTool` always
  previews and commits the `(G)` `wall` tool at full thickness
  (`Shape = StationCellShape.Full`, `StationCellPlanner.PlanWalls(..., null, 0)`)
  even when `halfWall` remains set in tool state from an earlier `block` cut mode
  (matching `WallTool.ts:onUp`, `StationCellPlannerTests.AWallRunBuildsFullThicknessEvenWhenHalfWallSettingRemainsActive`).
  `ModulePlacement.Resolve`
  rotates catalogue insets around cell centre, applies `EdgeDecorGlassShare`
  `0.15 m` curtain clearance once, and matches `edge-placement-oracle.json`
  (`node tools/unity-parity/record-edge-placement.mjs --check`).
- **Booth parity & outdoor paving lift (`BoothModuleViews`, `StationOutdoorSurfaceLift`):**
  - `BoothModuleViews` matches web `BoothModel.ts` / `sim/booths.ts`: `BoothPalette.FromCatalogue`
    extracts asset-owned materials from `TicketBooth` (`binSteel`/`steel`/`darkSteel`/`glass`/`black`/`screen`),
    `BenchSeat1` (`white`), and `ElectricalCabinet` (`gateRed`), minting only unlit
    `booth-headlight` (`#fff6e2`); `info` counters extrude a merged single-shell
    accessible sloped dip (`BuildProfilePrism`, preserving `LOD2 * 2 <= LOD0` with or
    without a canopy); `ComputeScreenLayout` seats `ScreenCube()` monitors flush on
    solid counter spans; and `TryResolveInfoHeaderHang` hangs the `info` overhead
    canopy via 4 corner rods/plates only when all 4 corners find a ceiling within
    `3 m` (omitting it otherwise). `StationWorldView.AddCeilingSupportColumns` tracks
    `roof` columns, `StationEquipmentModuleRenderer.TryStageLocalDelta` refreshes
    affected `info` booths on `CeilingSupportChanged`, and `StationPlacementPreview`
    passes the live `StationIndex` so hover/room ghosts match placed booths
    (`BoothModuleViewsTests`, `MeshWindingTests`).
  - **Outdoor paving lift & full-catalogue placement parity (`StationOutdoorSurfaceLift`,
    `StationModulePlacementParityTests`):**
    - `StationOutdoorSurfaceLift` (`Height = 0.10 m`, `ConditionalWeakTable`-cached
      per `StationIndex` / module list, ignoring exit head-house & ramp openings,
      skipping flush `cfg.flat: true` sidewalks and lawns via `StationSurfaceRules.IsFlat`,
      inheriting raised surface lift up stacked floor-standing `glass` curtain
      chains, and reading `hangerBoxes` for `hanger-post`) lifts eligible floor-standing
      equipment, booths, fences, doors, gates, pillars, post hangers, virtual
      exits, trees, and floor marks resting on intact raised `sidewalk`/`lawn` tiles
      across `ModulePlacement`, `OpeningModuleViews`, `BoothModuleViews`,
      `OutdoorModuleViews`, `StationFamilyRenderers`, `StationStructureModuleViews`,
      `StationModuleGroups`, and `StationPlacementPreview`; `SurfaceModuleGroup`
      scales flush sidewalk/lawn prefabs vertically by `0.04` (`0.004 m` / `0.10 m`) in
      place without extra prefabs (keeping 3D grass blades at 1:1 scale on top of the
      flush pad), and local-delta edits that add, remove, or alter
      `sidewalk`/`lawn` tiles (or lower floor-standing `glass` curtains) invalidate
      affected renderers.
    - **Doors & PSD returns (`OpeningModuleViews`, `PsdReturnTrim`, `PsdHeaderArtwork`, `StationPointerRouter`):**
      2-cell standing doors (`door-{steel,wood,glass}-2`, implicit width resolved
      via `StationModuleFamilies.DoorWidth`) apply `(run - 1) * 0.5 m` local X
      offset alongside `edgeIn` in both committed views and previews. For
      `psd-end`:
      - **Snapping & previews:** `StationPointerRouter.BuildRequest` keeps non-cover
        `psd-end` aims hitting a `platform-edge`/`psd-end` mesh on `host.Z` (preferring
        a same-storey solid `hit.Cell` behind glass, else `(floor(ModulePoint.X), floor(ModulePoint.Y), host.Z)`);
        `StationCellTool.BeginModuleRun` aligns `pressHit` with `CellOf`, and
        `StationModuleRuns.PlanRun` only sets `SkipPsdCornerSnap` on multi-cell drags
        (`dragging && cells.Count > 1`). `OpeningModuleViews.RequestFor` (and
        `TryBuildBatchedCoverItem`) falls back to `module.OffsetX`/`OffsetY` when
        `cfg.offset` is absent on unsaved snapped drafts.
      - **Geometry & back-face separation:** `BuildRun` (`SubtractFrameIntervals` /
        `IsPostCoveredByPillar`) omits redundant 8 cm `psd-fixed-post` boxes buried inside
        the 16 cm end `psd-section-pillar`s and emits `psd-fixed-glass`, full-height
        `psd-fixed-rail`, and half-height `psd-fixed-bottom-rail` strictly between vertical
        pillar and doorway-jamb post intervals so end snapping faces never Z-fight.
        `BuildEnd` applies `toward` to `sillY`, reads corner `platform-edge`'s own
        `side`/`psd` (or a perpendicular parent `psd-end`'s `PsdReturnTrim.ProfileFromEnd`)
        in `ParentHousing`, omits redundant 8 cm `psd-fixed-post` boxes inside the 16 cm
        `psd-section-pillar`s, spans `psd-fixed-rail` strictly between the pillars, stops
        `psd-fixed-glass` at the inner face of non-parent-meeting pillars (keeping
        parent-centreline reach on snapped corner sides), and emits `psd-line-colour-band` +
        a tile/housing-trimmed `PsdHeaderKind.FixedBand` waist sticker on full-height ends.
        `PsdReturnTrim.Apply` always applies depth-ordered `Inset(size.z)` along Z at `±0.5`
        tile boundaries for corners, continuations, and fixed glazing (keeping X untrimmed on
        continuations/glass) so glass stays recessed behind the pillars and rails at the back
        (`OpeningModuleViewTests.SnappedPsdEndKeepsGlassRecessedBehindFrameAtBackFace`,
        `PlatformEdgeAndPsdEndKeepRailsPostsAndGlassClearOfEndSnappingPillars`).
      - **Decal binding & level visibility on delta rebuilds:** `OpeningModuleRenderer.BuildHeaders`
        binds views with `Headers.Count > 0 || Decals.Count > 0`; `TryStageLocalDelta`
        sets `rebuildHeaders` for non-cover `psd-end` edits and city/line changes;
        `StagedOpeningDelta.Commit` detaches/destroys the old `PsdHeaderArtworkScope`
        (immediately deactivating/unparenting dying quads in `PsdHeaderArtwork.ReleaseScope`)
        and reports all unchanged opening views carrying headers/decals in
        `commit.UpdatedRecords` so `StationViewFeature.ApplyLocalWorld` refreshes their
        `StationVisibilityTarget` across hidden/ghosted/cut levels, while
        `PsdHeaderSlotBinding.Apply` calls `StationVisibilityTarget.Recapture` on async
        artwork arrival (`PsdHeadersAndStickersRespectLevelVisibilityAfterLocalDeltaRebuild`).
    - **Calligraphy, signs, claims, catenary & roads:** `StationCalligraphyArtwork`
      uses `StationCalligraphy.VPanelW` (`0.98 m`), bottom-anchors planar ink to
      `VBottom`/`HBottom` without mutating `sharedMesh`, wraps `pillarId` vertical
      inscriptions onto a 32-segment `r = 0.493 m` cylindrical arc (tracked in
      `OwnedMeshes`), and `StationEditPlanning` strips `-h`/`-v` when writing
      `cfg.style`; `StationSignViews.Placement` applies `BoothOffset` only when
      `mount == "wall" && !string.IsNullOrEmpty(boothId)`; `StationModuleClaims`
      claims `"urinal"` (`equipment`) and `"traffic-light"` (`street`); planar
      `floor-mark` pads degenerate Z bounds by `±0.1 mm` and previews add
      `FloorMarkOffset`; `StationRailGeometry.PowerOf` accepts `"catenary"` and
      `"overhead"`, `StationRailMeshes.BuildCatenary` evaluates
      `TrainContactWireZ` at `DefaultScale = 0.98`, and `RailMeshBin.Box`
      (24-vertex `OrientedBox`), `Tube`, and capped `RibbedInsulator` emit
      outward-wound closed solids (`signedVol > 0`) so exposed track-bed walls
      stay opaque and never Z-fight coplanar lower-storey concrete caps
      (`StationRailGeometryTests`); `StationRoadView.Slab` handles
      `!acrossX` transposition once without double-swapping E–W crosswalks/stop lines.
    - Verified against `module-placement-oracle.json`
      (`node tools/unity-parity/record-module-placement.mjs --check`, `1,022` exact
      transformed-vertex cases plus `--demos` over `90,395` shipped demo modules)
      by `StationModulePlacementParityTests` (committed geometry, preview ghosts,
      GPU-instanced batches, and live local-delta sidewalk add/erase).
- **Fence, tactile & curtain-wall composition (`StationOutdoorConnections`, `OutdoorModuleViews`, `VerticalModuleViews`, `StationConnectionDependencies`):**
  Connected one-axis, two-axis, and cross-angle fences (all 6 ordinary variants, `fence ↔ gate`,
  `noise-barrier` corners), cross-angle `tactile` (`guide`, `warning`, `warning-strip`), and
  floor-standing `glass` curtains bridge smoothly across multi-angle transitions (in both
  committed builds and live drag previews via `StationPlacementPreview`), composing
  directly from `FenceArms` without doubled end posts. Fare gates seal
  via `SealExtension` (`0.012 m` machine `-x`, `0.50 m` doorless `±y`), whereas
  escalators, walkways, and stairs (both promoted prefabs and procedural builds)
  emit an integral brushed-steel receiver pillar (`fence-pillar`, `1.015 m` or
  `2.015 m` for `steel-blue`) via `BuildBandFencePillars` / `BuildStairFencePillars`
  on each fenced lateral landing edge—including pit-walled stairs whose inclined
  flight handrail is suppressed—so fences stop strictly at `±0.50 m`
  (`PillarSides`) with glass and clamps bolted flush into the pillar and zero
  handrail clipping. `VerticalModuleRenderer.TryStageLocalDelta` (`FenceSearchEnvelope`)
  and `OutdoorModuleRenderer.MarkAdjacentFences` keep pillars and adjacent fences
  synchronized on live local edits (`StationFenceAndDragPlacementTests`,
  `StationCustomOrientationTests`). Selection, hover, removal, batching, and contact-shadow
  bounding boxes (`StationPlacementPreview`, `StationCellTool`, `StationPrefabBatch`,
  `StationContactShadows`) and placement collision boxes (`StationRampRules.OrientRampBox`
  for `BodyBoxes`/`TryEnvelope`/`TryFlightUnion` in `StationRampPlanning.cs`, rotated
  `pillar` `OrientedBox` + single-box `CollisionBounds` in `StationFootprints.cs`) stay
  tightly confined to native-orientation OBB geometry across rotated courts, escalators,
  thick pillars, `wallFace`/`bracketFace` signs, and world-baked meshes. Horizontal
  `整面` floods (`StationFinishEdits.FloodRegion`/`FloodRegionProgressive`, wired with
  `StationPaintTool.ResolveHitXY`) track clipped exposed polygon fragments whenever
  rotated `plan` cells exist on `cz` or the occluding course `cz + stepZ` so `0 m`
  street ceilings stay bounded inside 1 m-thick angled underground walls and straddling-wall
  clicks seed only the pointed fragment (`StationCustomOrientationTests`).

## 2. Pointer picking, previews & highlights

- **Single-pick pointer router (`StationPointerRouter`, `StationScenePicker`):**
  Builds one camera `Ray` per pointer event, checks `StationSectionDrag` first
  (`0` picks when consumed or on `pointer.up`), and resolves at most one
  `StationScenePicker.PickRay` against camera-visible triangles (enforcing active
  `GameObject`, `Renderer.enabled`, camera mask, `ClipInterval`, submesh cull
  mode, negative-scale winding flip, per-triangle `IsPointKept`, and per-tile
  `StationBatchSpan`s on combined batches). `StationScenePicker` indexes records
  with a 2-level `RecordGroup` + `16 m × 16 m` XY spatial grid (Amanatides–Woo
  2D DDA traversal), precomputed visibility/role/AABB float slabs, and cached
  `SnapRamps`; non-batch PlayMode station loads pre-warm `StationScenePicker.WarmUp`,
  `StationCellTool.WarmUp`, and `StationEditHost.EnsureBound` so the first hover
  stays spike-free. `NeedsWorkPlane` permits active-storey
  plane evaluation on adds and primary `zone`/facility room gestures (never secondary
  erase or delete); `StationScenePicker.PickRay` records `ActiveWorkPlane` alongside
  `CellNonActiveStorey`/`ModuleNonActiveStorey` so `StationCellTool` (`CellOf`/`PointOf`)
  follows the displayed active editing grid level over visible off-level street ground and
  ghosted non-active storeys while still extending from active-storey geometry
  (`StationWorkPlanePlacementTests`); on grade (`z = 0`) with `HideGround` off, untouched virtual street
  cells outside the materialized `GROUND_MARGIN` slab report `Solid = true` and
  `PlaceZ = 1` (`StationScenePicker.IsVisibleVirtualGround`, matching web
  `CameraSystem.pick`) so block/cut/wall adds place anywhere on the grid and grow the
  street slab underneath while dug holes refill at `z = 0`; `StationZoneTool` also resolves winning booth hits onto their
  footprint, reads `facilityRot` live during held drags, cancels on `zoneBrush`
  switches, and refuses track beds (`StationFacilityPlanner.Plan`, `reason = "track"`).
  `OwnsPress` and `CancelActiveGesture` handle chord/mask-loss/Escape cancellation with zero
  picks or revisions; `ProbeBudgetFor` bounds `edit.probe` candidate walks by
  cell count (`48` at `20k+`, `96` at `8k+`, `192` otherwise); post-commit hover
  re-aim defers to coalesced `StationGameHost.RequestHoverRefresh`; parked carried
  moves record `StationEditSession.ParkedMoveAim` (`StationPlacementAimInput`) and
  revalidate with zero scene picks via `RevalidateParkedMove` (guarded by
  `CommittingMove`) on document commits, hover refreshes, and `ConfirmMove`.
- **Elevator stacking, block displacement, local commits & underside targeting
  (`StationLiftTool`, `StationLiftRules`, `StationLiftEdits`, `StationRampCarve`,
  `StationRampOpenings`, `StationScenePicker.PickLiftShaftInBounds`):**
  `StationPointerRouter.Aim` and `Down` route the armed `lift` tool through
  ray-aware `StationLiftTool.Aim`/`Begin` so hover preview and click commit
  share one `StationLiftRules.PlanExtension` verdict (refusing only conflicting
  modules while skipping `sidewalk`/`lawn`). Fresh lift placement
  (`StationPointerRouter.Place`) and shaft extensions (`StationLiftTool.Begin`,
  excluding `draft.Id` so a downward extension does not protect its old base slab)
  run `StationRampCarve.Carve(..., onlyExtraRuns: true)` to automatically displace
  solid blocks and walls strictly inside the shaft's `size × size × (lo, hi)`
  interior while keeping the base floor at `lo` and upper cap slab at `hi`
  (matching escalators and stairs, and mirrored in web `openings.ts` / `Lifts.ts`).
  `StationRampOpenings` (`RampSegment.LiftSize`), `StationFootprints.IsGroundHole`,
  `StationZonePlanning`, `StationRailPlanning`, and `StationModuleGroups.IsRampType`
  open virtual street ground (`z = 0`) and block-refill reservations whenever a
  shaft spans `lo < 0 && hi > 0` (healing on trim/delete). Extensions + carved
  cells and Delete-tool outer-extension trims commit atomically via
  `StationLiftEdits.TryApplyLocal` (`StationLocalEdit.TryApplyModuleInPlace` with
  optional `StationCellPatch` and `removeDoorLevel` door-override cleanup +
  `StationEditSession.TryApplyLocalRead`), preserving `doors`/`style`/`size` on
  remaining levels and keeping extend/trim/undo/redo on the retained local path
  with zero full-station JSON rebuilds. Under Delete (`B`) and right-click delete,
  `StationLiftRules.ExtensionAtPoint` and `ExtensionPreviewDraft` mirror
  `DeleteTool.ts:liftExtensionAtPoint`/`liftExtensionPreview`: hovering an outer
  top or bottom extension highlights only that single interval
  (`BuildLiftTrimRemoveHighlight`) and clicking trims only that interval via
  `StationLiftTool.TryCommitTrim`, whereas pointing at the base storey, an
  interior interval, or a single-interval shaft highlights and deletes the whole
  shaft (`StationPointerRouter.RefineDeleteLiftHit` snaps lift delete hits onto
  the exterior prism so doorway/hollow-bottom rays target the pointed interval).
  `StationScenePicker.PickLiftShaftInBounds` intersects the event ray against
  each visible shaft's closed exterior prism `[x, x+size] × [y, y+size] × [lo+0.95, hi+1]`
  so underside rays aimed at the hollow bottom ring always resolve the exterior
  bottom face downward instead of passing through to background cells or
  inverting on upper interior triangles; it enforces visibility, section clipping,
  and nearer-geometry occlusion while allowing upward rays through a translucent
  ghosted base floor slab (`CellFace == Bottom && CellKey.Z == lo`) to hit the
  shaft directly on top of it. `StationLiftRules.LiftInColumnForExtension` plus
  an unoccluded active lower work-plane check (`z ∈ [lo - interval, lo)`) pick up
  downward extensions directly below a shaft even when storey slicing hides the
  upper shaft or a distant upper slab sits behind the empty lower grid
  (`StationLiftToolTests`, `editNotices.ts` `lift-footprint`).
  For a covered or uncovered exit, `StationScenePicker` (`IsInExitLiftShell`)
  tags hits on any descendant of `exit-elevator-bay` with `ExitLiftShell`, and
  `hit.EquipmentModule(index)` resolves the attached elevator across Delete
  (`StationCellTool`), right-click delete, Select, Move, Picker (P), and
  `StationLiftTool` (`StationPointerRouter`). `StationPlacementPreview`
  (`BuildSurfaceOverlay` and `TryRenderedBounds` / `TrySelectionBounds`) excludes
  `exit-elevator-bay` meshes from `exit` highlights and bounds while including
  them on the attached `lift` (`StationEquipmentParityTests.ExitElevatorDeleteAndSelectTargetOnlyTheElevatorComponent`).
  `StationLiftRules.PointsUp` uses the fixed street casing midpoint so a low street
  hit can extend the shaft repeatedly. The street casing is assembled at runtime
  and the street landing doors use steel. Underground shaft sections and landings
  use the chosen glass or steel material. The baked prefab LOD table measures the
  individual assets.
- **Separated preview layers & retained highlights (`StationPlacementPreview`):**
  Hover, persistent selection, carried-piece hiding (`HideCarried` /
  `RestorableInstanced`), cell/module ghosts, and the 1 m grid cursor ring
  (`cursorOwned` / `BuildCursorRing`) have separate ownership outside
  document commits and the pick registry.
  - **Hide UI (`隐藏界面`) building parity:** Matching Web's
    `GridSystem.setHideUI`, `HideUi` suppresses only the grid lattice and the
    1 m grid cell cursor ring (`ShowCursor` and embedded cursor rings in
    `cursorOwned`, cleared alone by `SyncVisibility()`). All build previews and
    ghosts (`Show`, `ShowCells`, `ShowModuleRun`, `ShowModuleRemove`,
    `ShowBoxRemove`, `ShowModules`, `ShowCellHover`, `ShowFaces`, `ShowZone`,
    `ShowRail`, `ShowSurface`), `Hover`, `Select`, and `StationPointerRouter`
    `DrawCells`/`DrawRoofPreview`/`DrawRoadDeletePreview`/`RefreshHover` remain
    active so stations remain fully editable while `HideUi` is on
    (`StationToolsAndPickingParityTests.HideUiSuppressesOnlyGridCursorRingWhileKeepingBuildPreviewsAndHoverActive`,
    `CanPreviewBuildHoverAndRefreshInHideUiMode`).
  - Selection draws the module's rendered bounds expanded by `SelectionPad = 0.06 m`
    as a `#55b6ff` `MeshTopology.Lines` box.
  - Catalogue prefab previews and prefab-backed openings (`OpeningModuleViews.TryBuildPreview`
    `tintMaterial` callback) clone and lightly tint each source material via
    `StationPlacementPreview.GhostMaterialFor` / `ApplyPreviewTint` (cached per
    valid/blocked state, pruned/destroyed in `OnDestroy`) so textures, per-part
    colour contrast, emissive screens, and alpha-cutout foliage (`_ALPHATEST_ON`
    with scaled cutoff) remain visible instead of flattening to one blue material:
    valid clones lerp `28%` toward `(0.16, 0.62, 1)` (`58%` toward `(1, 0.22, 0.18)`
    when blocked), clear `_GlassOptics`/`_StainlessParams`/`_ShowcaseLight`, clamp
    metallic to `0.55`, keep original backface culling, and write depth (`_ZWrite = 1`)
    on opaque-source parts at `Transparent` (`0.78` valid / `0.72` blocked alpha)
    while keeping already-transparent glass panes clearer (`_ZWrite = 0`,
    `Transparent + 1`, `0.6x` tint strength). Fallback `Tinted` uses
    `StationGlass.Create` straight-alpha single-sided URP Lit materials with
    `_ZWrite = 1` so player builds preserve transparency
    (`StationPreviewShapeParityTests.PrefabPlacementPreviewPreservesPerPartMaterialsAndDetail`).
  - Sign previews (`TryBuildSignGhost`) build through `StationSignView.Build`
    with `StationCeilingMounts.ForIndex` (`hangCeilingLocal`) and
    `StationSignViews.Placement` so ceiling, hanger, wall, and booth ghosts
    match final snapped heights and board widths; face slots render via a
    single-sided unlit `Metro/Station Highlight` template (`renderQueue = Transparent + 5`)
    with `StationSignView.SetFaceTint` (`#289eff` 30% valid / `#ff3030` 55% refused,
    `0.80` alpha), bind to `StationSignSignage.Cache`
    (preserving subscriptions across hover moves via `DetachSignBindings` /
    `ReleaseSignBindings`), and read composed/picked `signBoards` forwarded by
    `toolAdapter.ts` (`StationSelectionPreviewTests`).
  - Room tool previews (`ShowZone` after `editHost.EnsureBound(host)`) render
    translucent 3D booths via `BoothModuleViews.TryBuild` +
    `StationMaterials.CreateGhost` (`#289eff` valid at `0.76`/`0.28` alpha &
    `0.30` tint strength / `#ff3030` refused at `0.68`/`0.34` alpha & `0.58`
    tint strength, `doubleSided: false`, `_ZWrite = 1` on solid parts, glass at
    `Transparent + 1`) plus
    auto-stocked staff benches (`StationFacilityPlanner.BoothBenchSpots`), clash
    outlines, and the flat corner cursor ring; zone hover/paint uses a dedicated
    per-colour `zoneMaterial` and clears on refused/stale releases (`StationZoneBrushTests`).
  - Cell erase previews merge into one dynamic retained mesh (`BuildEraseBatch`),
    cancelling shared quarter-patch faces and rendering with the section-aware
    depth-biased `Metro/Station Highlight` (`Resources/StationHighlight.shader`,
    `Offset -1, -1`). Verified with `metro-unity.ps1 test -Graphics -TestFilter StationHighlightRetentionTests`.
  - Drag placement (`StationModuleRuns.SupportsDragPlacement`), real-shape
    ghosts, and unified deletion highlights: line-capable equipment, decor,
    wall/ceiling, pillar, and fence palettes support press-and-drag placement
    with `lineSpacing` and right-drag line removal, clearing selection on
    placement/right-click so newly placed modules never keep a blue highlight.
    `StationPlacementPreview` builds real 3D model/procedural shapes for
    structures, vertical runs, openings, tunnels/bridges, calligraphy, booths,
    signs, and live-composed fences (`TryBuildFencePreview` + adjacent live
    recomposition) instead of `1×1×1` blue cell cubes; surface platform rail
    previews (`ShowSurfacePlatformRail` + `StationRailMeshes` `AboveFloorOnly`)
    draw a depth-tested `[z, z + 1]` cut-footprint volume (tinting failing cells
    darker red), crisp `z + 1.02` perimeter/rail/sleeper/direction-arrow/derived-PSD
    guides + anchor cursor ring, and depth-tested above-floor catenary hardware only
    to eliminate X-ray parallax misalignment and valid-vs-blocked jumps; open-track
    (`bridge`) previews render realistic lit 3D track/stopper materials
    (`StationStreetModuleRenderer.TrackPreviewPalette`, `renderQueue = Transparent + 15`)
    and, whenever footprint cells cut uncut ground/floor, punch a real 3D portal trench
    (`ShowBridgePortalCut` + `Resources/StationTrackCutPortal.shader`: stencil mask at
    `Transparent + 10` above the `1.002` grid, stencil-gated far-depth reset at
    `Transparent + 12` supporting both `UNITY_REVERSED_Z` and standard Z, inward-facing
    lit concrete trench walls at `Transparent + 15`, and hairline rim + rail arrow at
    `Transparent + 18`) while keeping foreground wall occlusion exact; `Show`/`ShowModules`
    cache the full structural plan key (`BuildShowKey`/`BuildModulesKey`,
    revision, and bound `StationIndex`) alongside `StationPointerRouter.AimMove`
    using `EnsureBound` so sub-cell mouse moves reuse the existing ghost without
    rebuild churn, and `VerticalModuleViews.TryBuildPreview`
    (`TryFlattenPreviewMesh`, `PreviewPartOrder`) flattens multi-part vertical
    ghosts (especially lifts) into one combined `UInt32` mesh in deterministic
    interior-to-exterior order to eliminate URP equal-bounds transparent sort
    ties; `escalator`, `walkway`, `lift`, `metal-detector`, and one-way lane `gate`
    placement previews (`BuildBandPreviewArrow`, `BuildLiftDoorDirectionArrowMesh`
    gated on `arrowMaterial != null` so trim-remove highlights stay arrow-free,
    `BuildMetalDetectorDirectionArrowMesh`, and `BuildGateDirectionArrowMesh`
    attached in the `OpeningModuleViews.TryBuildPreview` branch of
    `StationPlacementPreview` only when `GateHasLane` and `dir` is `"in"`/`"out"`),
    placed hover overlays (`Hover`), and
    selection overlays (`Select` via `VerticalModuleViews.TryBuildDirectionArrow`
    and `StationPlacementPreview.BuildDirectionArrowOverlay`) attach a bright unlit
    single-sided 3D direction arrow (`preview-direction-arrow`,
    `EscalatorArrowMaterial`: `#48e08a` green when valid, `#ff4b42` bright red when
    blocked, `renderQueue = Transparent + 2`, synced with storey visibility in
    `RefreshSurfaceLinks` and clipped by the active section plane) — compact
    gap-free `1.40 m` arrows (`0.86 m` shaft + `0.54 m` head) evenly spaced along
    escalator/walkway `from → to` (`~7.5 m` target spacing via
    `BandDirectionArrowCount`, `0.5 m` above handrails — 1 centred on standard
    single-storey runs, multiple along multi-storey escalators and moving
    walkways), outward landing arrows (`k + 0.22 m`
    to `k + 1.16 m`, `0.32 m` above floor, excluding attached exit shared walls) on
    each open `lift` door face, a `local −y → +y` arrow through `metal-detector`
    arches, and a centered passage-lane arrow (`x = 0.15, z = 0.92`, `+y` for `in`
    / `-y` for `out`) over one-way `gate` turnstiles; every delete path shares one
    translucent red surface overlay (`edit remove fill`)
    + padded red wireframe (`edit cell blocker`) with no stray floor cursor
    square (`StationFenceAndDragPlacementTests`,
    `StationPreviewShapeParityTests`, `StationDeletePreviewParityTests`).
  - **Unified Delete tool (`B`) & right-click drag deletion:** `StationPointerRouter.BeginFamilyDelete`
    routes Delete (`B`) presses into the same owners as each tool's right-click/drag:
    `sidewalk`/`lawn` → `StationSurfaceTool.Begin(..., 2, module.Type)` rectangle erase
    (`StationToolSelection.PaletteOwnsSecondary()` also claims `"erase"` for
    `StationSurfaceRules.IsSurfacePalette` and `stair-block`), `roof*`/`stair-block` →
    `StationRoofTool.Begin(..., 2)` (anchoring directly on `(picked.X, picked.Y, picked.Z)`,
    projecting remove drags onto the roof plane, and stepping truss bay removal by 1 cell
    along the crest axis), `fence`/`tactile`/`court-divider` → `StationCellTool.BeginRunErase`
    (with empty `fence` `cfg.variant` normalized to `"glass"` in `StationModuleRuns.RemoveRun`),
    `road` → `StationRoadTool.Begin(..., 2)` (also used on `RightTap` when `RoadArmed`), and
    every `StationModuleRuns.IsLineDeletable` loose equipment/decor piece → shared
    `StationCellTool.BeginGenericLineRemove` (`PlanGenericRemove`: single click removes only the
    picked module; deliberate straight-line drag removes all loose pieces along the line,
    including batched modules, spaced rows, multi-cell pieces anchored at the clicked footprint
    cell via `CoversCell`, and ceiling pieces with elevation-plane parallax projection). Active
    erase/delete drags survive `hit == null` void gaps via anchor-plane ray projection without
    calling `ForgetPress()`, `StationCellTool.RayReachesModule` resolves batched
    `SourceIds`/`StationInstancedSurfaceBatch` records for escalator/walkway/lift sweeps, and
    `StationCellTool.AppendModuleRemoval` + `StationModuleTeardown.Expand` apply full
    `track`/`booth`/`shop`/`retail`/non-block `stair` teardowns (`StationDeleteSweepTests`,
    `StationDeletePreviewParityTests`, `StationSurfaceToolTests`, `StationRoofTests`).

## 3. Unified visibility, cutaway shaders & section dragging

- **Unified visibility (`StationVisibilityRegistry`, `StationVisibilityTarget`):**
  `Decide` applies one storey/grade/cutaway decision (`Hidden`, `Base`, `Ghost`,
  `Clear`) across stationary geometry, anime `Actor` targets
  (`PassengerSupportResolver`), whole `Train` consists, and pooled `Vehicle`
  targets (`StationVisibilityTests`, `StationMovingVisibilityTests`).
  `StationVisibilityRules.SliceOptions` enables `HideAbove` only on occupied
  underground storeys (`showLevels && built && activeLevel < 0`), so grade
  (`0 m`) and elevated storeys ghost upper levels transparently at 35% (with
  `AutoCeiling` lifting ceilings while keeping `Roof` independent for `隐藏屋顶`),
  and `ApplyLevelChange` tracks `lastAppliedHideAbove` so crossing `0 m` updates
  upper levels accurately on both dense and non-dense stations.
  `ComputeActiveBuilt` inspects non-grade station geometry only; `GradeOwned`
  separates `0 m` street furniture/surfaces/traffic for `隐藏地面` while
  preserving `0 m` head-house exit pads. `StationOverlayRenderer` density heat
  maps filter per-cell occupancy through `StationVisibilityRules.DensityLevelVisible`
  (mirroring Web `densityLevelVisible`), keying cells by `(x, y, floorZ)`,
  clipping against the active section plane, and refreshing immediately on
  floor/slice/ground/cutaway toggle changes (`StationVisibilityTests.DensityHeatMapFollowsVisibleFloorSettings`).
- **Artwork recapture & platform/train visuals:** Whenever a view binds or swaps
  runtime textures or materials after registration (signs, PSD headers & vinyl
  decals, exits, calligraphy, train livery/cab marks via `TrainLiveryBinder`,
  billboards, TVs, line maps, clocks, security monitors, road signals), it must
  first assign the authored opaque base material onto `renderer.sharedMaterial`
  (never recapturing a currently-applied `Ghost`/`Clear`/section clone, which
  otherwise compounds opacity decay on off-storey edits) and then call
  `world.RecaptureArtwork(renderer)` (`StationVisibilityTarget.Recapture` →
  `SyncDerived` updates `Ghost`, `Clear`, and section-shader clones in place;
  `StationVisibilityTarget.Refresh()` also preserves existing authored
  `baseMaterials` for renderers wearing derived clones) and
  set glTFast ShaderGraph `baseColorTexture` / `baseColorFactor` alongside URP
  `_BaseMap` / `_BaseColor`. `TrainLiveryBinder` clones imported `lineLivery`,
  Type B `bCabAccent` (`DeriveCabAccent`), and `trainMark` / `chongqingTrainMark`
  / `nanjingTrainMark` materials without mutating GLB templates; because Three.js
  `GLTFExporter` pre-flips embedded `CanvasTexture` PNGs while glTFast imports
  mark mesh UVs as `v_unity = 1 - v_gltf` with identity `baseColorTexture_ST`,
  `TrainMarkTextureCache.HandleCommand` runs `FlipVertical` once after
  `ImageConversion.LoadImage` and keeps identity `*_ST` on cloned mark materials
  (`StationCityAndHostEditsTests`). For reference-wayfinding cities
  (`StationCityStyles.HasReferenceWayfinding`: `tianjin`, `hangzhou`, `xian`,
  `zhengzhou`), `TrainLiveryBinder` loads pre-flipped `384 × 150` textures
  directly from `Resources/CityTrainMarks/<city>` (baked by
  `tools/unity-assets/export-city-train-marks.mjs`) before falling back to
  WebView `TrainMarkTextureCache` so both cab ends show their emblems even
  without WebView (`PackagedCityMarksRenderOnBothUnityCabEndsWithoutWebView`).
  `StationRailMeshes` builds full 5 m rigid/gantry catenary;
  `TrainConsistViews` (both full `BuildConsist` and local-delta staging
  `TryStageSingleConsist` / `TryMatchExistingConsists` / `TryStageLocalDelta`,
  using `ResolveModelScale` + `ApplyConsistScale` and guarding `ApplyUnbatchedLods`
  on `isReadable`), `StationRailGeometry`, and `StationTrainPose` align consist
  berths to platform PSD doorways (`PlatformDoorCentreOffsets`) and centre
  dual-platform (Spanish-solution) tracks at `track.d / 2` (`1.50 m`);
  `TrainDoorRig` supports both-bank platform doors and pulls `closed.z` back by
  `bank * plugTravel` on `authoredOpen` prefabs so closed doors seat flush against
  the car skin and open plug doors swing out once. `OpeningModuleViews` emits the
  yellow safety line across all PSD modes (including `psd = "none"`), four printed
  vinyl decals, the owning line's colour on `psd-line-colour-band`, and oval amber
  station indicator lights (`psd-station-light-bezel` + `psd-station-light`) above
  each full-height doorway; half-height PSDs keep `psd-fixed-cap` on fixed panels
  and `half-door-rail` (`0.05 m`) + `half-door-cap` (`0.06 m`) on moving leaves,
  with `0.04 m` moving-leaf frame depth (`-0.05 m` from track boundary) so Type A
  open plug doors clear every PSD frame on single and dual platforms
  (`TianheTypeAOpenPlugDoorsClearEveryPsdFrameOnSingleAndDualPlatforms`).
  Deleting a platform PSD (`StationCellTool`, `StationRailPlanning`,
  `StationLocalEdit`, `StationModuleEdits`, `StationHostEdits`,
  `StationPointerRouter`) writes `cfg.psd = "none"` and parent track
  `cfg.removedPsdSides`, preserving the boarding edge and yellow safety line,
  restoring platform floor insets, and supporting undo/redo
  (`StationCellToolTests`, `OpeningModuleViewTests`).
  `StationContactShadowManager` (`StationContactShadows.cs`, with
  `StationContactShadowRules` as delegating facade), `StationContactShadowRenderer`,
  `PassengerCrowdView`, and `StationStaffView` draw unpickable GPU-instanced
  light-source-aware shadows via `Resources/StationContactShadow.shader`
  (`Metro/Station Contact Shadow`, cutaway-aware via `ClipStationSection`,
  fog-attenuated, and real-time light-responsive to `_StationFixtureLightField`
  underground and `_MainLightColor` outdoors, with boosted Linear-calibrated
  alpha peaks):
  - **Build-time exact top-down projection:** Captures exact local-space XY
    footprints before static compaction or GPU-instanced batching merges child
    meshes across `StationPrefabMeshTemplate` (`FootLocalBounds` +
    `TryInstantiateCompacted` + `StationInstancedPrefabChunk` foot overrides),
    `OpeningModuleViews.BuildGate` (`CaptureAndAttachPrefabFoot` for
    `gate-plinth`), and `StationStructureModuleViews` (`AttachHangerPostShadowFoot`
    for `0.36 × 0.36 m` hanger post bases), routes virtual exits (`IsVirtualExit`)
    to the `guidepost` radius (`0.5f`), excludes `exit-elevator-bay` on covered
    exits, and applies tight `0.12 m` vs standard `0.35 m` padding with zero
    arbitrary size cutoffs (exact `0.42 m` slim pillars across all 9 spots and
    all heights, `1.12 m` thick pillars, compact furniture).
  - **Light-source-aware directional cast pass:** `StationContactShadowLightField`
    indexes directional sunlight (`RenderSettings.sun` / `StationRenderRig.KeyDirection`),
    spatial-hashed 16 m buckets of ceiling `light` diffusers and illuminated `sign`
    lightboxes, and `roof`/solid-ceiling overhead coverage; `ComputeShadow` emits
    both the exact top-down Contact AO quad and an oriented penumbra Cast quad
    (on a child `"cast"` `StationInstancedSurfaceBatch`, keeping 1
    `StationViewRecord` per `(Band, GradeOwned, ChunkX, ChunkY)` bucket while
    `StationPlacementPreview.HideCarried` hides all child batches via
    `GetComponentsInChildren<StationInstancedSurfaceBatch>`). `StagedShadowDelta`
    resolves updated matrices after module views commit and reacts locally to
    `light`, `sign`, and `roof` edits, `context.CeilingSupportChanged`, and
    `context.CityChanged` (`StationTrainAndPlatformVisualsTests`).
- **Unified ground plane & editing grid window (`StationIndex.GetPaddedGroundWindow`, `StationCellView`, `StationCellMeshWorkspace`, `StationPaintSnapshot`, `StationWalkGraphBuilder`, `StationGridRenderer`):**
  Matches web `sim/ground.ts` (`groundWindow(..., GROUND_MARGIN = 16)`) across every
  consumer: `StationIndex` maintains O(1) incremental `SortedAxisCounter`s (with
  `StationIndex.ComputePaddedGroundWindow` as the document-scan fallback and
  `DefaultGroundMargin = 16`) for content ground bounds (non-`painted-ground` cells
  plus module anchors, `road`, rotated `track`, `From`, `To`, defaulting to origin when
  empty) and unpadded `painted-ground` cells. `StationCellRenderer.BuildInputCore`
  populates `HasGroundWindow` / `GroundX0..GroundY1` and initializes
  `StationPaintSnapshot.FromIndex` from that window; `StationCellMeshWorkspace.StageDocumentDelta`
  refreshes `explicitGroundWindow` from `nextIndex.GetPaddedGroundWindow(groundMargin)`
  (with rollback restoration) so adding or removing extended tracks, roads, or outer
  modules incrementally meshes/retires border ground chunks via `DirtyGroundStrip`;
  `StationCellMesher` / `StationCellMeshWorkspace` / `StationPaintSnapshot` standalone
  fallbacks also keep `PaintedGround` unpadded; `StationWalkGraphBuilder` and
  `StationWalkGraphWorkspace` (via `StationCellFact.PaintedGround` and rotated `track`
  opposite corners) and `StationEditClassifier` share the same padded window;
  `StationSectionView.ReferenceGroundBounds` and `StationGridRenderer.DocumentBounds`
  reuse it (`[gx0, gx1 + 1] × [gy0, gy1 + 1]`, quantized outward to 5 m ± 5 m,
  `[-25, 25]²` on a blank station, rendered as a single 4-vertex quad via
  `Resources/StationGrid.shader` (`Metro/Station Grid`) with analytic box-filtered
  1 m minor / 5 m major lines and per-axis Nyquist + grazing-angle fade to avoid
  far-distance moiré, translated via `SetLevel` at `level + 1.002 m`, swapped
  incrementally on quantized bound changes, hidden only under `HideUi`)
  (`StationGroundAndZoneParityTests.GroundPlaneExtensionMatchesWebAcrossModulesTracksPaintedGroundAndLocalDeltas`,
  `StationCameraVisibilityParityTests`).
- **Section-plane shaders & handle drag (`StationSectionView`, `StationSectionDrag`):**
  Per-pixel cutaway clips fragments via `_SectionPlane` / `_SectionClip` in
  `StationSectionClip.hlsl` and `StationSectionDepth.hlsl` across
  `Metro/Station Finish` (`StationFinish.shader`), `Metro/Station Section Lit`
  (`StationSectionLit.shader`), `Metro/Station Section Unlit`
  (`StationSectionUnlit.shader`), and `Metro/Station Highlight`.
  `StationSectionView` draws the 2 m hatch sheet, grab sphere, and overlay
  `#2fd06a` direction arrow (`ArrowColour`, `ControlToleranceMetres = 0.22 m`).
  `StationSectionDrag` projects the cut normal once on press (`TryAxis`), slides
  strictly along that frozen screen axis with `0.5 m` snap (`0.05 m` with Shift,
  half-up `TsRound`), and updates `StationViewRig.SetSectionOffset` without
  creating revisions or undo entries (`StationSectionDragTests`).
  `StationSectionPlane` keeps `dot(n, p - point) <= 0` (opposite Web's `>= 0`).
  During cutaway, `StationVisibilityPalette.SectionMaterial` converts opaque
  `Shader Graphs/glTF-pbrMetallicRoughness` materials (`renderQueue < 2450`, non-alpha-test,
  non-transparent) to `Metro/Station Finish` (copying `baseColorFactor`,
  `baseColorTexture`, `metallicFactor`, `1 - roughnessFactor`, `_VertexColorWeight`,
  and `_ENVIRONMENTREFLECTIONS_OFF`) so straddling glTF/instanced props (`psd-end`
  covers, lights, CCTV, equipment) clip per-pixel, and
  `StationInstancedSurfaceDrawer.SubmitNow` culls cut-away instances on any
  remaining non-section shaders. When cutaway is off (`!SectionClipping`),
  `StationVisibilityTarget.ApplyMaterial` must not stamp a `_SectionClip = 0`
  `MaterialPropertyBlock` (and clears it via `renderer.SetPropertyBlock(null)`
  when cutaway turns off) so `StationInstancedSurfaceDrawer` cross-chunk
  coalescing and URP's SRP Batcher stay active across static chunks, models, and
  skinned passengers (`StationVisibilityTests.SectionPropertyBlockIsOmittedWhenCutawayOffAndClearedWhenCutawayEnds`);
  `StationFinish.shader` and `StationGrass.shader` declare `_SectionPlane` /
  `_SectionClip` inside `CBUFFER_START(UnityPerMaterial)` (via
  `STATION_SECTION_CLIP_IN_CBUFFER` in `StationSectionClip.hlsl`),
  `StationInstancedSurfaceDrawer.SubmitNow` skips opaque-only 3D grass blades
  (`batch.SkipOnLowDetail`) on ghosted/clear non-active storeys
  (`renderQueue >= 3000`), and `StationCctvCapture` caps cross-storey
  `fullOpaqueDirty` bursts to `MaxFullOpaqueBurstTilesPerFrame = 2`.

