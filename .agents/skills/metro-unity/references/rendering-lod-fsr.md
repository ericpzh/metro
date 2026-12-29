# Unity rendering, retained edits, visibility, Mesh LODs & FSR 1.0

Active C# rendering contracts in `Metro.View` and `Metro.App`. For measured
benchmarks and memory budgets, see
[perf-unity.md](../../metro-repo/references/perf-unity.md); for Mesh LOD baking
and per-model triangle counts, see
[metro-unity-assets](../../metro-unity-assets/SKILL.md) and
[unity-model-lod-inventory.md](../../metro-repo/references/unity-model-lod-inventory.md).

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
  `StationWalkGraphWorkspace.StageCellDelta`, `StationSparseTopology.TryUpdateIncremental`
  (jagged `int[][]` adjacency + `OldToNewNode` claim remapping), and
  `StationSimulationSession` `AppendOnlyModules`/`InPlaceUpdateOnly` fast paths
  repair simulation topology incrementally (0 fallbacks across all 99/99 Unity
  objects on Tianhe Park). `StationEditSession.ClearHistory()` unconditionally clears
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
- **Fence composition & integral escalator/walkway/stair receiver pillars
  (`StationOutdoorConnections`, `OutdoorModuleViews`, `VerticalModuleViews`):**
  Connected one-axis and two-axis fences (`glass`, `iron`, `gate`, `steel-blue`)
  compose directly from `FenceArms` without doubled end posts. Fare gates seal
  via `SealExtension` (`0.012 m` machine `-x`, `0.50 m` doorless `±y`), whereas
  escalators, walkways, and stairs (both promoted prefabs and procedural builds)
  emit an integral brushed-steel receiver pillar (`fence-pillar`, `1.015 m` or
  `2.015 m` for `steel-blue`) via `BuildBandFencePillars` / `BuildStairFencePillars`
  on each fenced lateral landing edge—including pit-walled stairs whose inclined
  flight handrail is suppressed—so fences stop strictly at `±0.50 m`
  (`PillarSides`) with glass and clamps bolted flush into the pillar and zero
  handrail clipping. `VerticalModuleRenderer.TryStageLocalDelta` (`FenceSearchEnvelope`)
  and `OutdoorModuleRenderer.MarkAdjacentFences` keep pillars and adjacent fences
  synchronized on live local edits (`StationFenceAndDragPlacementTests`).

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

### Station finish projection and relief

- `StationFinishLibrary.UsesContinuousUv` opts finishes with `metresPerTile > 1`
  into metre-space UVs. Concrete, granite, and obsidian floors use a 4 m repeat.
  `StationCellMesher.ProjectFinishUvs` projects by dominant normal using the
  original document positions before mesh upload. Keep full and retained builds
  on this shared path so the pattern lines up across cells and chunks and follows
  the tray in Exploded View. The other finishes use face-local UVs for their
  base texture.
- `StationFinish.shader` reads the optional linear surface map for tangent-space
  slopes and roughness. `StationFinishRelief.hlsl` uses a separate repeating
  relief profile in original mesh coordinates. `ceil.baffle` and `ceil.baffle-cross`
  give perpendicular rows of fins (`0.28 m` pitch, `0.28` slat ratio, `0.060 m` depth)
  with a dark recess and depth-based side cavity shading (`0.68` → `0.22`) so bars
  stay distinct at grazing angles. `ceil.metal` has shallow
  cassette seams, `wall.enamel` and its tints have panel gaps, and `floor.tile`
  has recessed grout. Keep profile selection in `StationFinishLibrary` and
  shared paint IDs in `game/src/sim/finishes.ts`. These effects shade the existing
  faces and preserve mesh, picking, and save behavior.
- For Tianhe Park finish comparisons, capture the same platform or concourse
  viewpoint to judge baffle direction, the dark ceiling recess, and continuity
  across the floor. A close, oblique view of a small painted area helps inspect
  wall and floor joints. `StationFinishLibraryTests`, `StationCellMeshTests`,
  and `StationGroundAndZoneParityTests` cover finish bindings, UVs, and paint
  behavior. When changing HLSL, verify the affected finishes in the Windows player
  and check the build log for shader errors even when packaging succeeds.

### Ceiling fixture reflections, underground light falloff & architectural glazing

- **Ceiling diffuser atlas, backlit signs & underground light field (`StationFixtureReflections`,
  `StationFixtureReflection.hlsl`, `StationSignFace.shader`):**
  `StationGameHost.LateUpdate` syncs the active storey's mounted `light`
  fixtures and illuminated `sign` boards (O(1) reference-keyed `parsedSigns`
  cache; up to 4 planes packed into a 2×2 mipmapped `R8` `_StationFixtureAtlas`,
  max 1024 px/tile, sorting ceiling `light` planes strictly ahead of hanging
  `sign` strip planes) and underground non-bridge `track` trench cells (packed
  into bilinear `RGBA32` `_StationFixtureLightField`, max 512 px; R = `7 m`
  fixture + oriented sign-segment ambient falloff with `8%` cross-screen spill,
  G = trench mask, B = tight local sign-lightbox glow weighted toward upper
  walls/columns/ceilings in `UndergroundFixtureLight`), hiding globals while
  loading, disabled, or in standalone Exploded View. In **Photo mode**
  (`HideUi`, `拍照模式` / `Photo mode`, hero 3D camera icon in `viewThumbnails.ts`
  `view-hide-ui`), `StationGameHost.LateUpdate` passes `allStoreys: true` to
  `StationFixtureReflections.Sync`, which bakes a station-wide, `ActiveLevel`-independent
  2×2 tiled mipmapped `RGBA32` `_StationAllFixtureAtlas` (up to `16` `(planeY, floorY)`
  groups via `_StationAllFixturePlanes[4]` / `_StationAllFixtureFloors[4]` /
  `_StationAllFixtureParams`, `ResolveFloorBelow` scanning down to the physical
  solid slab `z + 0.5 m` so multi-storey atriums reflect and illuminate
  continuously across floors while separate stacked rooms stop cleanly inside
  their separating slab; isolated during `StationCctvCapture`; verified by
  `StationSignViewTests.PhotoModeFixtureReflectionsSpanAllStoreysAndTwoStoreyAtriums`),
  evaluated by `TraceAllFixturePlanes` and `SampleAllStoreyIndoorLight` in
  `StationFixtureReflection.hlsl` (and `StationContactShadow.shader` so
  passenger and equipment contact shadows stay consistent across multi-storey
  atriums), while `StationBulbLights.Sync`, `StationSurfaceLights.Sync`, and
  `StationGlassReflections.Render` (`photoMode ? int.MinValue : ActiveLevel`)
  likewise drop their `ActiveLevel` filter in Photo mode so escalator comb
  lights, fare-gate LEDs, screens, and local reflection probes never shift with
  active floor while leaving normal editing mode untouched.
  For night lighting,
  `BuildIndoorNightField` also bakes a floor-agnostic, camera-independent 2×2
  tiled `RGBA32` `_StationIndoorNightField` (up to `16` physical ceiling-height
  planes via `_StationIndoorNightCeilings[4]` / `_StationIndoorNightFloors[4]`,
  `12 m` reach, `384 px` max tile edge, using `ResolveFloorBelow` so both
  high-mounted hangers and multi-storey atriums reach their physical floor, zero
  `ActiveLevel` dependency) evaluated by `IndoorFixtureNightLight` (uniform `0.50h` gain + position-independent `StationNightLightLimit` soft cap, zero indoor/outdoor detection) in
  `StationFinish.shader`, `StationStainless.hlsl`, `StationSectionLit.shader`,
  and `StationAnimePerson.shader` (opaque surfaces + lit decals, excluding
  Ghost/Clear clones; metallic painted finishes retain `lerp(1.0, 0.35, metallic)`
  diffuse bounce so dark steel remains legible). `StationCommonMaterials.ResolveNightLitMaterial`
  (wired into `ResolvePrefabPartMaterial`, `UpgradePrefabHierarchy`, and
  `PassengerCrowdView`, alongside `StationGameHost` preferring `Metro/Station Section Lit`
  for `assets.Shader`) routes opaque `Shader Graphs/glTF-pbrMetallicRoughness` and
  `Universal Render Pipeline/Lit` materials onto `Metro/Station Section Lit` (or
  `Metro/Station Finish` with `_VertexColorWeight = 1` for vertex-colored non-emissive
  meshes) without mutating source prefab assets so passengers, staff, CCTV, fire
  extinguishers, and all equipment match room/street night brightness 1:1.
  - `InFixtureBand` and `IsUndergroundFixturePoint` bias upper-storey
    (`_StationFixtureBand.y`) and grade (`0 m`) boundaries by `±2 cm` along
    vertical normals (`-0.02` on upward top faces `normalWS.y > 0.5`, `+0.02` on
    walls/ceiling undersides) so top concrete block faces sitting on `level + 5`
    never suffer barycentric ULP seams between indoor trench darkening and
    outdoor fill.
  - `StationSignRenderer` draws sign faces with `Resources/StationSignFace.shader`
    (`Metro/Station Sign Face`, avoiding stripped `URP/Lit` `_EMISSION` variants
    in player builds) and trilinear mipmapped `StationSignTextureCache.Decode`
    textures (`anisoLevel = 4`). `StationSignView.ApplyGlowProfile` sets
    `_SignGlow = (w, h, active, darkGround)` and `_SignGround` (resolved ground
    colour, lifting cut-out strokes and coloured line shields crisply with zero
    blurred halo/aurora around characters while keeping dark masks clean and
    light frosted panels sharp; placement `SetFaceTint` and Ghost/Clear
    `_Surface > 0.5` disable glow).
  - **Emissive equipment bulbs & pooled URP local point lights (`StationBulbMaterials`,
    `StationBulbLights`, `StationFinish.shader` `StationFinishPBR`):**
    `StationBulbMaterials` upgrades dead matte indicator bulbs (`<= 0.10 m`
    pilot LEDs on `ElectricalCabinet`, `XrayScanner`, `MetalDetector`, and active
    lenses on `RailSignal`/`TrafficLight`) to self-lit `Metro/Station Section Unlit`
    materials, analogue `Clock` dials to backlit `ClockDialFace` (`_ShowcaseLight`),
    powered retail shelves/coolers (`ShelfCooler*`, `ShelfIceCream`, `ShelfOvenCounter`,
    `ShelfOdenCounter`, `ShelfCafeBackbar*`, `ShelfBooks`, `ShelfBags`,
    `ShelfClothing*`, `ShelfFruitTiered`) to backlit cold/warm stock + LED strips
    + `VendingShowcaseGlass` (leaving unpowered shelves non-emissive), and `Bin` /
    `Extinguisher*` printed label decals to lit transparent `ResolveLitDecalMaterial`
    (`_ShowcaseLight = 0`, never self-emitting) during both `StationPrefabMeshTemplate.TryBuild` (GPU-instanced
    batches) and `StationModuleGroupRenderer.Place*` without mutating prefabs or
    affecting painted trim. `StationBulbLights` (driven by `StationFixtureReflections.Sync`
    / `Hide` / `Dispose`) collects active-storey bulb/signal/indicator emitters
    (`rail-signal` tracking live red/green aspects from `StationRailSignalArtwork`,
    `electrical-cabinet`, `xray-scanner`, `metal-detector`, `escalator`, `lift`,
    `gate`, `booth`, and round-tunnel / `wall-light` lamps) plus all grade (`z == 0`)
    and elevated (`z > 0`) outdoor street lamps and traffic lights — covering both
    manually placed `street-lamp`/`traffic-light` modules and road-generated
    curbside street lamps & intersection vehicle/pedestrian signals via
    `StationRoadRenderer.Current`/`ActiveView` (tracking live Red/Amber/Green and
    1 Hz flashing-green `SignalBinding` phases, gated by `HideGround`/`HideUi`/`HideAbove`
    so stations with `1F != 0` such as Tanwei and underground `HideUi` views
    illuminate the street). To eliminate camera-rotation popping and visual-distance
    cutoffs across large parks, `StationBulbLights` bakes a camera-independent 2D
    world-space irradiance map (`_StationOutdoorLightField`, up to `512 × 512`,
    soft-knee rolled off via `raw / (1 + 0.55 * raw)` up to `1.0` linear, `R` = grade
    lamps height-gated `2.2–5.4 m` so exit concrete roofs stay subdued and elevated
    viaduct decks never bleed, `G` = elevated road lamps, `0.16` vertical-wall
    grazing factor) evaluated by `StationOutdoorLightField.hlsl` in
    `StationFinish.shader`, `StationStainless.hlsl`, and `StationGrass.shader`.
    `StationRoadRenderer` resolves `StationFinishLibrary.FindShader()` (`Metro/Station
    Finish`) for all road decks/curbs/markings, and `StationSurfaceRenderer`
    (`InstancedMaterialFor`, `TactileMaterialFor`, combined surfaces) plus
    `StationCommonMaterials.UpgradePrefabHierarchy` route imported glTF
    `outdoorSurface` sidewalk/lawn paving and `tactile` tiles through
    `StationCommonMaterials.ResolveOutdoorSurfaceMaterial`. The real URP
    `Point`/`Spot` pool binds up to `128` Forward+ shadowless
    lights ranked strictly by smooth `distSq * priorityBias` (no frustum cliff),
    giving unbaked `WallLight` (`spot`/`wall`) fixtures top priority
    (`priorityBias: 0.04`, fading `100–180 m`) so they are never evicted by
    lower-floor ceiling clusters, using gentle nearby street-lamp spots (`intensity: 8`, `range: 14 m`, fading
    `36–64 m`) for 3D trees/props, gentle floor-agnostic 6 m grid-clustered ceiling
    `RoomLight` downward `162°` spots (`intensity: 1.6–2.5`, `priorityBias: 0.85`,
    fading `65–110 m`, complementing the camera-independent `_StationIndoorNightField`), indoor
    equipment bulbs fading `50–85 m`, and live-phase traffic lights (`intensity: 22 /
    6.5`, fading `100–160 m`).
    Road vehicles (`RoadVehicleViews`, cars/buses/mopeds, skipping bicycles) attach
    shared GPU-instanced `VehicleLampRig` additive headlight beams and crimson
    taillight flares (`Metro/Station Train Beam` / `Metro/Station Train Flare`)
    synced via `RoadVehicleViews.SyncNightFactor` from `StationRenderRig.SetOutdoorDaylight`.
    Forward-facing recessed fare-gate LED screens (`gate`, skipping
    doorless `fence` machines via `OpeningModuleViews.GateHasLane`) use tightly
    scoped outward-pointing `LightType.Spot` cones (`spotAngle: 64°`, `range: 0.65`,
    `intensity: 0.024`, green on entry-allowed faces / red on `dir == "out"`) so they
    never cast hotspots onto the brushed stainless cabinet face or flood the floor.
    `StationFinish.shader` separates punctual additional lights from
    directional/ambient light in `StationFinishPBR` (clamping `localSmoothness`
    to `<= 0.56` so close punctual lights never clip glossy `wall.enamel` into
    specular dots) so local bulb lights shine at full uncrushed strength in dark
    underground trenches while keeping global sun/ambient/fill darkening unchanged
    (`StationBulbLightsTests`).
  - **Screen-based & vending flat-plane rectangular surface lights (`StationSurfaceLights`,
    `StationSurfaceLight.hlsl`, `StationGlazing.ShowcasePane`, `_ShowcaseLight`):**
    All screen-based and backlit showcase equipment — `vending` (`vending`,
    `vending-wide`, `atm`), `tvm` (`standard` tilted console, `recharge` kiosk,
    `recharge-wall` outward `+Z`), `monitor` (`wall` 2.96 × 1.96 m `+Z` video
    wall, `ceiling` 0.80 × 0.54 m `-Z`), hanging PIDS `tv` (1.42 × 0.80 m `-Z`,
    solo and back-to-back paired), and double-sided `clock` (`digital` /
    `countdown` 0.91 × 0.36 m red LED faces, skipping analogue `clock`), and
    powered retail shelves (`cooler*`, `ice-cream`, `oven-counter`, `books`, `bags`,
    `clothing-*`, `fruit-tiered`, `cafe-backbar*`) — omits
    URP point lights in `StationBulbLights` and instead publishes up to `20`
    camera-nearest active-storey rectangular surface
    emitters (fading `55–95 m`) via `StationSurfaceLights` (synced by
    `StationFixtureReflections.Sync` / `Hide` / `Dispose` with `storeyHeight`
    and `StationCeilingMounts`, matching `ModulePlacement` outdoor lift and
    edge-decor curtain-wall clearance, and isolated via
    `_StationSurfaceLightCount = 0` in `StationCctvCapture`).
    `StationSurfaceLight.hlsl` (evaluated in both `StationFinish.shader` and
    `StationStainless.hlsl`, deriving orthonormal `lightUp = cross(lightRight,
    lightNormal)` so tilted screens such as TVM consoles project accurately
    without extra uniforms) casts bounded finite-area forward diffuse spill and
    peak-normalized Most-Representative-Point (MRP) clamped-rectangle specular
    reflections onto floors, enamel walls, and stainless steel without circular
    white/cyan point-light glare clipping. On `Vending` and `VendingWide`
    prefabs (both individual instances and `StationPrefabMeshTemplate`
    GPU-instanced batches), `StationBulbMaterials` upgrades `showcase-glass` to
    `StationGlazing.ShowcasePane` (registered in `StationGlassScene`),
    `stock-bay-back` to backlit `vending-showcase-backlight`, both `case-light*`
    LED strips to `vending-case-light`, and interior `shelfGoods_*` /
    `retailPrint` meshes to cached `Metro/Station Finish` materials with
    adaptive `_ShowcaseLight` fill + highlight shoulder (cleared on Ghost/Clear
    in `StationVisibilityPalette.ApplyTranslucentOverrides`). Verified by
    `StationBulbLightsTests` (`VendingVariantsUpgradeShowcaseWindowAndRegisterSurfaceLightsWithoutPointLights`,
    `GpuVendingShowcaseAndEnamelWallUseSoftSurfaceLights`,
    `AllScreenEquipmentUsesFlatPlaneSurfaceLightsWithoutPointLights`, and
    `GpuTvmAndScreenEquipmentUseFlatPlaneLightsWithoutEnamelWallHotspot`).
  - `StationFinishLibrary` binds `_FixtureReflection` `(strength, blur, mode, 0)`
    for polished floors (`floor.{concrete,granite,obsidian,tile}`, mode `1`
    upward faces), upright enamel (`wall.enamel` + tints, mode `2`), and
    brushed metals (`wall.{stainless,aluminum}`, `ceil.{steel,metal}`, mode `4`);
    `StationModuleGroups` builds procedural track beds/ballast/rails on
    `Metro/Station Finish` (`_VertexColorWeight = 0`) and tags `track rail` with
    mode `4` (`(.95, .24, 4, 0)`). Underground opaque surfaces inside the active
    band (and trench depth `1.02 m`) modulate diffuse light via
    `UndergroundFixtureLight`, and modes `> 1.5` clamp broad PBR fill smoothness
    (`0.25` underground / `0.72` above grade) so sharp highlights come from
    mounted fixtures. Verified by `StationSignViewTests` (including GPU
    `-Graphics` pixel checks `GpuBacklitSignGlowAndUndergroundCeilingLight` and
    `GpuZooConcreteTopFacesHaveNoBoundarySeams`).
- **Architectural glazing & brushed stainless (`StationGlazing`,
  `Resources/StationGlazing/{pane,brushed-steel}.png`):** Shared UV-space
  glazing (`StationGlazing.Pane` on `Metro/Station Finish`, neutral `ClearTint`
  or smoked `ScreenTint` at `ScreenOpacity = 0.64` for PSDs, `_FixtureReflection.z = 3`,
  `_GlassOptics = (F0, grazing, filmWeight, 1)`, single-sided `_Cull = 2` on
  generated thin boxes) and brushed steel (`StationGlazing.Steel`,
  `_FixtureReflection.z = 4`, preserving baked door `baseColorTexture` when
  wrapping prefabs) drive `StationMaterials.Glass`, curtain walls
  (`StationModuleGroups.BuildWallGlassCore`, which builds 0.14 m 3D structural
  steel beams with unstretched metric UVs and recessed welding gaps on spans
  `> 1.35 m`, anodized cover caps, EPDM gaskets, warm-edge spacers, and
  double-layer IGU panes using `StationGlazing.Curtain{PaneOuter,PaneInner,Steel,Cap,Gasket,Spacer}`),
  lift/escalator glass (`VerticalModuleViews.CreatePaletteMaterial`), full-height
  PSD jambs/posts/panes, and swing doors (`OpeningPalette.StyleOpeningPrefab`).
  `StationGlassReflections` excludes `glass-inner` panes from `SelectPlane` and
  uses `ProbeExtents.y = 10f` so multi-row stacked curtain walls share crisp
  unified planar reflections. `StationViewRig.RestoreEditorView()` keeps
  `AutoCeiling = false` (matching React defaults, re-synced by
  `UnityStartScreen.leaveStartScreen`) and `StationModuleLevels.Of` slices all
  `glass` modules by vertical envelope midpoint so stacked upper curtain rows
  stay visible and pickable on grade (`StationGlassPanelTests`).
- **Planar glass reflections (`StationGlassScene`, `StationGlassReflections`,
  `StationGlassReflection.hlsl`):** `StationWorldView.Add` registers glazing
  records (and `trains`) with `StationGlassScene`, converting transparent
  imported glass (`*glass`, `liftGlass*`, `gate-wing-glass*`; keeping
  `gate-wing-glass` tint, `baseColorTexture`, and double-sided `_Cull = 0`) to
  `StationGlazing.Pane` (or `StationGlazing.TrainPane` for `record.Role == "trains"`,
  which sets `_ShowcaseLight` to transmit warm interior cabin glow through train
  windows at dusk/night and subtly in dark tunnels) without mutating shared prefab assets. `StationGlassReflections`
  groups coplanar panes and picks one plane by projected coverage and distance.
  The station camera's `beginCameraRendering` callback draws the mirrored view
  from the current frame and crops it to the visible pane bounds. Target width
  scales from the camera viewport (60%, clamped to 384–1152 px) before cropping. Capture range is 48 m.
  `_StationGlassCapture` clips glazing in the mirrored view. A guard band around
  the previous reflected frustum keeps nearby offscreen passengers eligible for
  animation. Where texture copying is supported, the shader blends a soft local
  cubemap with fixture highlights outside the planar reflection. The six faces
  refresh after a document, storey, daylight (`_StationOutdoorNight`), or local-area
  change and publish together; `SwitchScene` and `ShouldInvalidateProbe` keep
  the existing same-level cubemap bound while `stagingProbe` rebakes (clearing
  `probeValid` only on level changes, large daylight jumps `> 0.25`, or scenes
  without glazing/mirrors) so stainless steel and glass never flash dark during
  component placement or pane shifts, and offline capture
  (`StationGameHost.PauseAutoTick`) bypasses the 0.3 s debounce to bake all six
  faces synchronously (`StationGlassPanelTests.GlassProbeStaysValidAcrossSameLevelSceneSwapAndEdits`).
  `StationSectionView` gates night lighting strictly
  to Hide UI mode (`hideUi ? StationSkySystem.OutdoorDaylight(simTime) : 1f`), so
  normal editing stays at full daytime brightness. `StationRenderRig.SetOutdoorDaylight` publishes
  `_StationOutdoorNight` (`1 - daylight`, defaulting to `0` = daylight) so
  `StationStainless.hlsl` dims its synthetic outdoor reflection dome and
  `StationGlassReflection.hlsl` dims outdoor glass film at night.
  `StationVisibilityPalette.ApplyTranslucentOverrides` clears `_GlassOptics` on
  ghost/clear clones. Manual `Camera.Render()` uses the live camera callback.
  Verified by `StationFinishLibraryTests`,
  `StationSignViewTests`, `TrainConsistViewTests`, `OpeningModuleViewTests`,
  `StationGlassPanelTests`, `StationRailGeometryTests`, and `StationRenderTests`.
- **Planar mirror reflections (`StationGlazing.Mirror`, `StationGlassScene.Mirrors`,
  `StationGlassReflections.SelectMirrorPlane` / `CaptureMirrorPlane` / `DrawMirror`,
  `StationGlassReflection.hlsl:CompositeStationMirror`):** Procedural wall-hanging
  restroom mirrors (`mirror`, `1×1..4×4`, built by
  `StationEquipmentModuleRenderer.BuildWallMirrorCore` / `TryBuildMirrorPreview`
  without prefabs) assign opaque single-sided `StationGlazing.Mirror`
  (`_GlassOptics = (0.91, 0.07, 0.10, 2)`, `RenderQueue.Geometry`, `_Cull = 2`)
  onto their front `+Z` `mirror-glass` quad. `StationGlassScene` tracks mirrors in
  a dedicated `Mirrors` set (separate from `Panes`) plus a second reflection
  frustum so `KeepsNearbyPassenger` poses actors facing mirrors too.
  `StationGlassReflections` runs a separate mirror planar pass ONLY when
  front-facing mirrors (`dot(transform.forward, eye - point) >= 0.04`) are in
  view (0 ms/frame otherwise), merging coplanar mirrors tightly (`dot > 0.998`,
  `|Δw| < 0.06 m`), allocating `78%` viewport width (`512–1280 px`), applying a tight `5 mm` oblique near-plane clip so
  vanity sinks and faucets directly in front never clip, setting
  `_StationGlassCapture = 2` (which clips only coplanar mirror fragments while
  keeping transparent glazing and non-coplanar mirrors visible via probe/studio
  fallback), and submitting off-main-camera GPU-instanced batches
  (`StationInstancedSurfaceDrawer.ActiveDrawers` /
  `EscalatorStepInstancedDrawer.ActiveDrawers` with
  `skipGlobalSubmittedThisFrame: true` via `LastGlobalSubmitFrame`) plus
  un-culling nearby `PassengerCrowdView.ActiveViews` / `StationStaffView.ActiveViews`
  so behind-camera urinals, cubicles, and passengers reflect live.
  `StationCctvCapture` saves/zeroes/restores `_StationMirrorPlaneActive`, and
  `StationVisibilityPalette.ApplyTranslucentOverrides` clears `_GlassOptics` on
  inactive-storey ghosts. Verified by `StationMirrorAndSinkTests` (including GPU
  pixel reflection readback).
- **Train cab volumetric beams, lamp glares & analytical tunnel illumination (`TrainLampRig`,
  `TrainBeamLights`, `StationTrainBeam.shader`, `StationTrainFlare.shader`,
  `StationTrainBeamLight.hlsl`):** Before `CompactConsistStaticBodies`,
  `TrainLampRig.Measure` discovers exact consist-local `headlight` and `taillight`
  mesh clusters across all five stock classes (`A/B/C/D/L`, separating upper brow
  markers at `y >= 2.55 m` from lower projectors including streamlined Type D
  tail chevrons). `TrainLampRig.Attach` mounts shared outward-wound single-pass
  additive volumetric cones (`Metro/Station Train Beam`, `Cull Back`, depth-texture-free
  view-angle-invariant Gaussian cross-section `exp(-k * (1 - crossNdv^2)) * rim^2`
  so beam edges vanish smoothly with zero silhouette outline or wall-clipping seam:
  nested core + outer white front cones and whisper-soft short crimson rear mist)
  and hemisphere-gated camera-facing optical lens flares (`Metro/Station Train Flare`,
  blazing front flares + subtle restrained rear flares, shared tunnel vs
  daylight-adaptive surface material sets), respecting cutaway `_SectionPlane`
  and suppressing under Ghost/Clear (`_Surface > 0.5`).
  `TrainBeamLights` + `TrainBeamLightDriver` publish up to 8 active `Base`-mode
  cab spotlights (`_StationTrainBeamPos/Dir/Color/Band`, strong white headlights
  + subtle `6.2 m` rear crimson glow, prioritizing front headlights by camera
  distance and hiding in Exploded View) into `StationTrainBeamLight.hlsl`,
  evaluated after `UndergroundFixtureLight` in `StationFinish.shader` so beams
  cut brightly through dark `0.16` underground tunnels (lighting concrete walls,
  sleepers, metallic running rails, and PSD glass glints without URP 4-light
  popping). `TrainLampRig.MeasureCabins` also measures each car's `cabin-light-strip`
  diffuser bars (`TrainCabinBox.Strip*`) and `TrainCabinLights.Sync` publishes
  `_StationTrainCabinStrip` alongside the cabin volume arrays so
  `StationTrainCabinLighting` (`StationTrainBeamLight.hlsl`, wired into
  `StationSectionLit.shader`, `StationStainless.hlsl`, and `StationFinish.shader`)
  evaluates dual outward-tilted linear ceiling light bars (brightest along the
  adjacent sloping upper cant-rail wall with smooth downward falloff), Karis
  closest-point-on-segment linear specular on handrails/poles/seats, and
  analytical under-seat overhang/cavity occlusion (`out half cabinAo`, strictly
  `1.0` outside the under-seat zone) alongside the existing outward window spill.
  Verified by `TrainConsistViewTests`
  (`AllFiveRollingStocksMeasureHeadAndTailLampClustersAndSyncBeamLights`,
  `TrainCabinLightsMeasuresCeilingLightStripsAndPublishesStripArray`,
  `GpuTrainHeadlightAndTaillightBeamsIlluminateDarkTunnel`).

## 4. Lighting rig, Hide UI skybox & standalone Exploded View

- **Light rig (`StationRenderRig`):** Ports `game/src/render/scene/lightRig.ts`
  with `/ π` URP Lambertian intensity compensation (`Daylight` `1.5/π`,
  `Station Fill` `0.45/π`, global `_StationAmbient`, `_StationHemiSky`,
  `_StationHemiGround`, `reflectionIntensity = 0`, no shadows, linear fog
  `120–320 m`, dark void `(18, 26, 34)` or `StudioVoidColor` `(244, 243, 237)`).
  Keep `Light.color` in sRGB (never `.linear`) and convert the linear trilight
  sums (`flat + sky`, equator, ground) with `.gamma` when assigning
  `RenderSettings.ambient*Color`, because Unity converts both properties from
  sRGB to linear internally under `ColorSpace.Linear`; double-linearizing turns
  `#fff3e0` sunlight orange-red and crushes cool sky SH ambient on
  `StationSectionLit` models (trains/GLBs) relative to `StationFinish` concrete
  (`StationRenderTests.SectionLitWhiteMatchesStationFinishWithoutReddishShift`).
- **Hide UI skybox, theme sync & horizon fog (`StationSkySystem`):**
  `view.set { key: "theme", value }` (`blueprint` | `site` | `studio`, accepted
  even before `rig.Configure`) updates `StationSkySystem.SetTheme` void colour
  and linear fog immediately while `hideUi` is off, and `StationViewRig.SyncSky(force: true)`
  restores the active theme baseline when Exploded View closes. When `hideUi` is
  enabled, switches the camera from `SolidColor` + void fog to a shared `512 × 512`
  `R8G8B8A8_SRGB` procedural cloud cubemap on `Metro/Station Sky`
  (`Resources/StationSky.shader`), scaled by `SkyIntensity(simTime)` across
  `05:00–07:00` dawn and `17:00–19:00` dusk (`[0.015, 1.0]`), with linear-space
  `HorizonFogColor` matching the `120–320 m` horizon fog and `reflectionIntensity = 0`.
  Disabling `hideUi` restores `SolidColor` and void fog cleanly.
- **Standalone Exploded View (`StationExplodedView`, `StationExplodedTrayBuilder`):**
  Mounts an isolated hierarchy and orthographic `ExplodedViewerCamera` on User
  Layer 8 (`ExplodedPresentation` in `TagManager.asset`, stripped from the editor
  camera). Builds concave-packed trays (`StationExplodedLayoutPlan`), deferred
  props/connectors (`PropsBatchBudget = 96`/frame), dashed guides
  (`Metro/Station Exploded Guide`, `StationExplodedGuide.shader`), and live
  tray-owned crowd/train/lift/escalator animation without mutating the document.
  Saves and restores the editor camera and `HideUi` skybox/fog baseline across
  open/close, closes cleanly on `Coordinator.BeforePreviousDispose`, pauses
  hidden editor sinks via `IStationActiveDuringExplodedView`, and clears native
  mesh buffers synchronously on close (`StationExplodedViewPlayTests`).

## 5. Independent 3-tier model detail & reload lifecycle

- **Independent tiers (`ModelDetailTier`, `StationGraphicsSettings`, `StationModelDetailConfiguration`):**
  Configured under **Project Settings → Station Designer → Graphics**
  (`StationGraphicsProjectSettings`), persisted in `PlayerPrefs`
  (`metro.graphics.model-detail`), and exposed via `graphics.get`/`graphics.set`:
  - `high`, `balanced`, and `low` each load their own independent prefabs from
    `Resources/ModelTiers/{High,Balanced,Low}/<PrefabName>.prefab` (referencing
    mesh-only libraries under `Generated/ModelTierMeshes/{Balanced,Low}/` and
    sharing canonical High URP materials/textures).
  - `RuntimeCatalogue` and `TrainCatalogue` serialize only `resourceName` (no
    serialized `GameObject prefab` references) and lazy-load only the active tier.
  - Procedural builders (`RailRunGeometry`, `StationLawnGrass`, `StationStructureModuleViews`,
    etc.) emit direct single-tier geometry for `ModelDetailTiers.Active`, while anime
    passengers and staff render from `Resources/AnimePeople/AnimePeopleCatalogue.asset`.
- **Strict single-tier residency & yielded unload → reload:**
  - Zero cross-storey LOD step-down and zero `forceMeshLod` overrides — previews,
    picking, non-active storeys, exploded trays, and followed passengers all use
    the active tier's single-LOD geometry directly.
  - Switching tiers via `graphics.set` enters `#game-loading`, tears down the active
    visual world (`StationLoadCoordinator.ReloadWorldForModelDetailYielded`), calls
    `ReleaseLoadedPrefabs()` +
    `StationLawnGrass.ClearCache()` + `Resources.UnloadUnusedAssets()`, rebuilds
    the visual world on the new tier preserving document/revision/simulation/camera/active-storey
    state, and acknowledges only after reload finishes (`StationModelLodTests`,
    `StationModelTierSwitchPlayTests`).

## 6. Runtime FSR 1.0 upscaling (`StationFsrUpscaler`) & anti-aliasing (`StationAntiAliasing`)

- **FSR 1.0 (`StationFsrUpscaler`):** Modes (`PlayerPrefs` key `metro.graphics.upscaling`, default `native`):
  `native` (`1.0`), `ultra` (`1/1.3`), `quality` (`1/1.5`), `balanced` (`1/1.7`),
  `performance` (`0.5`), exposed through `graphics.get`/`graphics.set`
  (`upscaling`, `renderScale`, `upscalingBackend: "urp-fsr1"` or `"off"`) to
  Settings and the in-app desktop benchmark (`StationFsrSettingsTests`). Sets URP
  `renderScale` and `upscalingFilter = 3` (`FSR`) directly on the pipeline asset.
- **Anti-aliasing (`StationAntiAliasing`):** Modes (`PlayerPrefs` key
  `metro.graphics.antialiasing`, default `msaa4`):
  `off`, `fxaa`, `smaa` (`SubpixelMorphologicalAntiAliasing` at `AntialiasingQuality.High`),
  `msaa2`, and `msaa4`, exposed through `graphics.get`/`graphics.set` (`antialiasing`,
  `msaaSamples`, rejecting invalid values with `invalid-antialiasing-mode`). Sets
  `UniversalRenderPipelineAsset.msaaSampleCount` (hardware-clamped via
  `SystemInfo.GetRenderTextureSupportedMSAASampleCount`), toggles
  `UniversalAdditionalCameraData.renderPostProcessing` only for `fxaa`/`smaa` on
  eligible `CameraType.Game` cameras (`Main Camera` via `StationRenderRig.Apply`,
  `ExplodedViewerCamera` via `StationExplodedView.EnsureViewerRig`, plus
  `AfterSceneLoad` / `SceneManager.sceneLoaded`), never alters offscreen CCTV or
  glass-reflection cameras, and is reset to `msaa4` during offline capture by
  `StationVideoCaptureHost.ForceCaptureRenderQuality` (`StationFsrSettingsTests`,
  `StationCameraVisibilityParityTests`).

## 7. Glass, GPU instancing & player shader-variant preservation

- **Generated glass (`StationGlass`) & Linear color space:** All procedurally
  generated transparent glass (`StationGlass.Create` / `MakeTransparent`, default
  sRGB tint `#a8d8e6`, `queue = 3000`, `_ZWrite = 0`, `_SrcBlend = SrcAlpha`,
  `_DstBlend = OneMinusSrcAlpha`, `_BlendModePreserveSpecular = 0`,
  `_SURFACE_TYPE_TRANSPARENT` enabled, `_ALPHAPREMULTIPLY_ON` disabled) clones
  `Resources/StationGlassRef.mat` (`URP/Lit`) when using `Universal Render Pipeline/Lit`.
  Pass authored **sRGB** `Color` directly to `SetColor("_BaseColor", ...)` —
  Unity converts `Color` properties sRGB → linear automatically in Linear color
  space (`m_ActiveColorSpace: 1`), so calling `.linear` first double-darkens
  pale sky-blue into deep teal. The same rule applies to procedural track
  (`StationModuleGroups.TrackMaterialColor` / `TrackBallastMaterial`, which now
  prefer `Metro/Station Finish` with `_VertexColorWeight = 0` and
  `_FixtureReflection.z = 4` on `track rail`) and road (`StationRoadView`)
  materials, which also convert Three.js roughness to `_Smoothness = 1 - roughness`
  and enable `_ENVIRONMENTREFLECTIONS_OFF`. Never mutate shared imported glTFast asset
  materials directly.
- **Lift procedural model, cladding & lighting parity (`VerticalModuleViews.Lift.cs`, `LiftArt.cs`, `StationBulbLights.cs`):**
  Both glazed and steel elevators are authored natively in Unity C# (not exported
  from Three.js). Glazed lifts use `PaletteLiftSteel` (`#b7bdc4`, `_Metallic = 0.18`,
  `_Smoothness = 0.68`, matching `LiftModel.ts` so stainless stays readable with
  `reflectionIntensity = 0`) for `shaft`, `portals`, `caps`, and `cabin-body`, and
  `PaletteLiftGlass` (near-neutral `StationGlazing.Pane` on `Metro/Station Finish`,
  opacity `0.20`, `_GlassOptics.w = 1`) for glazed shaft/portal/cabin panels and
  leaves, with an internal steel frame, point-fixed spiders, and glass stickers.
  Steel lifts stop dark corner posts and recessed dark backing beneath the `0.14 m`
  roof cap and piece out walls and the `1.98·k` roof cap (`1.74·k` inner bay inside
  four non-overlapping dark coping bars) using dedicated `512×256` (`1×2`) and
  `256×256` (`1×1`) hairline-brushed stainless textures (`LiftArt.SteelPanel2x1` /
  `SteelPanel1x1`, `_Metallic = 0.42`, `_Smoothness = 0.64`) mapped with unstretched
  physical UVs (`SteelPanelBox`, `~294 px/m`, `0.87 m` module unit, `14 mm` dark
  welding seams). Both styles share the baked `2048²` Chinese/English signage, LED,
  and round-button atlas (`Resources/LiftArt/lift-atlas.png`, exported from Web's
  `LiftDetail.ts` via `tools/unity-assets/export-lift-art.mjs` with dedicated
  `LiftArt.Button` cells at `y >= 768` separate from square `LiftArt.Plate` header
  plates; no overhead `无障碍电梯` sign), 24-segment circular push buttons (`PushButton`
  + `FDiscDecal`, including the yellow alarm bell with dark halo bezel) and 24-segment
  circular cabin `小心夹手` discs (no square grey background), 512² polished 4-tile granite car floor, `0.065 m` foot
  ring beneath the `0.07 m` doorway sill, `2.58 m` flush portal header, full car
  interior + car-top kit, and `LiftAnimRig` (counterweight, ropes, sheave, arrows,
  and floor displays posed from `ApplyLift`). `StationBulbLights` emits only the
  warm overhead cabin light inside the shaft (never a green point light in front
  of the doorway). Shared across main world, EditMode defaults, and exploded trays
  via `VerticalModuleViews.CreatePaletteMaterial`; verified by `LiftDetailTests`.
- **Shader variant preservation in player builds:** URP `Lit.shader` declares
  both `_SURFACE_TYPE_TRANSPARENT` and `_ALPHAPREMULTIPLY_ON` as
  `shader_feature_local_fragment`. `Resources/StationGlassRef.mat` MUST keep
  the exact straight-alpha keyword set (`_SURFACE_TYPE_TRANSPARENT` enabled,
  `_ALPHAPREMULTIPLY_ON` disabled, `_BlendModePreserveSpecular = 0`,
  `_SrcBlend = 5`) matching runtime `StationGlass` and `StationVisibilityPalette`
  translucent clones; serializing `_ALPHAPREMULTIPLY_ON` causes Windows `.exe`
  builds to strip the straight-alpha variant and fall back to opaque
  (`OutputAlpha` forces `alpha = 1`, pinned by `StationRenderTests`).
  `Resources/StationUnlitTransparentRef.mat` preserves transparent `URP/Unlit`,
  and `ProjectSettings/GraphicsSettings.asset` keeps `m_InstancingStripping: 2`
  (`Keep All`) so instanced drawers (`<= 1,023` instances/draw) render in built
  players.
- **GPU instancing, static batching & crowd culling invariants:**
  - **Escalator steps (`VerticalModuleViews`, `EscalatorStepInstancedDrawer`,
    `StationExplodedTrayBuilder`):** Zero per-step `MeshRenderer`s (`PlayMode`
    spawns anchor-only `tread-0`/`tread-last`; `EditMode` keeps anchor-only
    `tread-0..N`). Each band carries one zero-triangle proxy `MeshRenderer` so
    `StationVisibilityTarget` drives `Base`/`Ghost`/`Clear`/`Hidden`/section-clip
    (check `material.HasProperty("_SectionClip")` before reading stale
    `MaterialPropertyBlock` clip floats). `EscalatorStepInstancedDrawer` carries
    `[ExecuteAlways]` (skipping `LateUpdate` outside PlayMode), pauses during
    standalone Exploded View, frustum-culls band bounds, and pools step meshes;
    `StationExplodedTrayBuilder` reads `BandTreadMesh`/`BandRiserMesh` and
    `TryGetStepWorldPose` (`StationPerfEscalatorInstancingTests`).
  - **Multi-LOD prefab batching & openings (`StationPrefabBatch`,
    `StationModuleGroups`, `OpeningModuleViews`):** `StationPrefabMeshTemplate`
    combines readable same-material child meshes across Unity 6 multi-LOD tiers
    (`lodCount > 1`); `StationInstancedSurfaceDrawer` frustum-culls batches
    (`0.25 m` margin), caches `enableInstancing`/`lodCount`/`CachedInstanceSize`,
    applies a `0.1 m` camera LOD deadzone, and coalesces same-key visible chunk
    instances in `SubmitNow()` (cutting Tianhe instanced draw calls from ~1,504
    to ~425/frame while preserving per-chunk culling/LODs and `LastSubmittedBatches`);
    `StationEquipmentModuleRenderer` uses `EquipBatchThreshold = 3` (preserving
    2-bin `StationHighlightRetentionTests` individual views), `EquipChunkSize = 64`
    (preserving `StationPassengerAndBatchParityTests`), and compacts remaining
    singletons. Any off-loop manual `Camera.Render()` path (such as
    `StationVideoCaptureHost.cs` coroutines resuming before `LateUpdate()`) must
    explicitly invoke `StationInstancedSurfaceDrawer.SubmitNow()`,
    `EscalatorStepInstancedDrawer.SubmitNow()`,
    `PassengerCrowdView.DrawContactShadowsNow()` immediately before
    `Camera.Render()`. The reflection runs in the camera callback.
    `OpeningModuleViews` merges static opaque PSD boxes per
    `(run, colour)`, compacts `Gate`/`Door`/`Cubicle` static subtrees, and
    GPU-instances canonical `psd-end:cover` runs (`>= 128`/band, leaving Zoo's
    101/103 covers 1:1 for `OpeningModuleViewTests`) (`StationPerfStaticBatchingTests`).
  - **Crowd hot path (`PassengerCrowdView`):** Runs pure-managed 6-plane frustum
    culling before Transform/LOD/tone/clip work and suppresses offscreen meshes
    via `Skin.forceRenderingOff = true` — **never** `Skin.enabled = false`, which
    would trip `StationVisibilityTarget`'s permanent retirement check on floor
    switches — without setting `AnimationDirty` on frustum/storey cull. Bounds
    camera-swing spikes via per-frame steady animation (`MaxSteadyAnimationSamplesPerFrame = 96`,
    24 reserved for near/clip-change + round-robin), LOD swap (`MaxLodMeshSwapsPerFrame = 48`),
    cold prefab spawn (`MaxNewSpawnsPerFrame = 24`), and initial-sample
    (`MaxInitialSamplesPerFrame = 128`, keeping deferred unsampled actors hidden
    1 frame so no T-poses appear) budgets, disables desktop `skinnedMotionVectors`
    and `receiveShadows`, uses `SkinQuality.Bone2` on distant non-followed LOD1/2
    actors, and updates base materials via zero-alloc `StationVisibilityTarget.SetBaseMaterials`.
    `GetSharedTonedMaterials` must not re-apply Ghost/Clear opacity when
    `sourceMats` already came from `StationVisibilityTarget`'s `GhostOf`/`ClearOf`
    materials. Tick pose alignment rotates reusable lists with O(N) two-pointer
    merging (zero per-tick dictionary copies) (`StationPerfCrowdHotPathTests`).
  - **Desktop pipeline guardrails:** Keep `GraphicsJobMode.Native` **off** on
    Win64 D3D12 (causes >500 ms sync stalls with `RenderMeshInstanced`/`Texture2D.Apply`),
    keep `QualitySettings.maxQueuedFrames` at Unity's default (setting `1`
    serializes Main + Render + GPU and halves FPS), keep D3D12 over `-force-d3d11`
    (2.7× slower static submission), and note `glTF-pbrMetallicRoughness.shadergraph`
    ships with `m_DOTSInstancing: false` (so URP GPU Resident Drawer skips glTFast meshes).
