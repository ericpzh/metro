# `game/src/render/` Module Map

Complete file-by-file ownership map of the Three.js rendering layer under `game/src/render/`. See [SKILL.md](../SKILL.md) for architecture rules and cross-layer contracts.

## Scene Orchestration, Lighting, Upscaling & Audio

| File | Owns |
| --- | --- |
| `scene.ts` | Compatibility barrel re-exporting `SceneRenderer`, `PickResult`, `SceneStats`, `PAN_UP`, `PAN_DOWN`, `DEFAULT_FOV`, `FOV_MIN_DEG`, `FOV_MAX_DEG`. |
| `scene/SceneRenderer.ts` | Thin scene orchestrator: `WebGLRenderer`, `SceneContextData`, system wiring, incremental `setStation` / `updatePopulationData` paths, standalone exploded-view orchestration, async artwork/fleet preparation, all-tier `KHR_parallel_shader_compile` (`compileAsync`) for newly visible trains, demand-driven RAF loop, audio frame emission, and teardown. |
| `roomNightField.ts` | Floor-agnostic 2×2 tiled RGBA indoor ceiling-light `DataTexture` (`buildRoomNightField`, `injectRoomNightField`, `THREE.Material.prototype.onBeforeCompile` hook) mirroring Unity's `_StationIndoorNightField` across standard, physical, and stainless PBR materials. |
| `scene/lightRig.ts` | Canonical renderer and lighting settings (`STATION_CLEAR`, `applyStationRenderer`, `addStationLights`) shared by the live scene, menu thumbnails, and capture tools. |
| `scene/FsrUpscaler.ts` | FSR 1.0 spatial EASU + RCAS post-processing over a 4× MSAA render target (`native` bypasses targets). |
| `upscaling.ts` | `UpscalingMode` union (`native` / `ultra` / `quality` / `balanced` / `performance`) and `UPSCALING_SCALE` ratios. |
| `shaders/fsr-easu.glsl`, `fsr-rcas.glsl`, `LICENSE-web-fsr.txt` | GLSL3 fragment shaders and license for FSR 1.0 EASU/RCAS passes. |
| `renderDemand.ts` | `RenderDemand` dirty/camera-matrix check retaining the last framebuffer while paused and idle. |
| `audioScene.ts` | Pure Z-up spatial audio projection (`sourceMix`, `crowdSound`, bounded 256-sample crowd clustering, integer-safe `Math.round` DDA keys for angled tunnels/tracks). |

## Scene Systems (`scene/systems/`)

| File | Owns |
| --- | --- |
| `SceneSystem.ts` | `SceneSystem` base class, `SceneContext` / `SceneContextData`, `PickResult`, `SceneStats`, `GateWing`, `moduleLevels`, `blobRadius`, `PAN_UP`, `PAN_DOWN`. |
| `renderable.ts` | `SurfaceObject` (`Mesh \| Line \| Points`) and `isSurfaceObject` guard so slicing and clipping cover lines/points (e.g. court nets). |
| `ChunkSystem.ts` | 16³ chunk meshing across four passes (`s` storey, `f` float, `g` street ground, `c` ceilings), content-hash mesh caching, incremental column remeshing, wall-pick proxies, and coarse chunk detail swaps. |
| `ModuleSystem.ts` | Builds and retains placed module roots (`ModuleRenderGroup`), detaches removed roots in O(N) (`removeModuleChildren`), maintains O(1) `moduleRootsById` for live ancestor visibility checks (`isModuleVisible`), wires animated rigs to sibling systems, manages contact blobs, `EquipmentBatches`, `SurfaceBatches`, `SourceGeometryDetail`, moving-module masking, and selection/hover/collider boxes. |
| `GhostSystem.ts` | Drag add/remove ghosts (auto-growing box pool, detached `shape: { tiles, hidden }` wall/floor previews with `maskPortals`/`restorePortals` chunk-triangle masking, partial split-wall remove ghosts), cut-aware paint face quads, translucent module and live fence-drag previews (`EquipmentPreview`, `PreviewMaterialCache`), and road node handle pool. |
| `LevelSystem.ts` | Applies `levelSlicing.ts` rules across chunks, modules, and trains; manages 35% ghost (`dimOf`) and 16% wall (`clearOf`) material caches, `hideWalls`/`hideGround`/`hideRoof`/`autoCeiling`/`hideUI`/`cutaway`, and Q/E `prepareAdjacentViews`. |
| `SectionSystem.ts` | Cutaway GPU state: single shared `THREE.Plane`, translucent cut sheet/2 m hatch/handle/direction arrow, plane raypicking, and `applyClip` across chunks, modules, surfaces, `EquipmentBatches` canonical/atlas materials, crowd, and `LevelSystem`. |
| `TrainSystem.ts` | Live consist pose interpolation (10-float stride), per-bank door easing, platform-aligned PSD opening, parked fleet cache (`TRAIN_PARKED_LIMIT = 8`), idle `prepareForStation`, live livery + Type B `cabAccentMaterial` recolouring, city badge repaints, `batchTrainStatic` wiring, `trainDetails` LOD updates, and live cab driver targets/routes (`visitDrivers`, `inspectDriver`). |
| `LiftSystem.ts` | Elevator cabin interpolation (7-float stride), aligned landing/cabin door easing, `liftPickMeshes`, and sim-clock escalator rolling (`rollEscalator`) with drawable-part phase resync. |
| `CrowdSystem.ts` | Dual-topology instanced passengers (`agents`, `agentsLow`), `StationStaffView`, ground blobs, screen-space `pickPerson`/`pickAgent` (passengers, station staff, and live drivers with cutaway clipping), eye-view callback, spatial-grid turnstile wings, swing doors, sink streams, LOS/zone overlays (`clearDensity`), and shared passenger/staff route ribbon (`renderStaffSelection`). |
| `RoadTrafficSystem.ts` | Instanced ambient vehicles across 6 variants (High/Low + depth prepass), live Chinese vehicle/pedestrian traffic-signal lenses, 1 Hz `绿闪` blinking, colour-matched 2-digit LED countdowns (intersection cantilevers, paired crosswalk poles, and standalone placed `traffic-light` modules), and 64-vehicle audio position capture. |
| `PlateSystem.ts` | Caches, retains, and repaints canvas textures for TV boards (cached TV coords/status keys with 1-panel/frame budgeted visible-first flushing), sign faces, calligraphy, line maps, cycling TV ad windows, and live rail-signal aspects (`ownsTexture` protects retained maps). |
| `ClockSystem.ts` | Drives analogue `ClockRig` hands and digital clock displays for placed clocks and hover previews from interpolated sim time with per-rig applied-state skipping. |
| `GridSystem.ts` | Single-quad analytically anti-aliased procedural editing grid (`createGridMaterial`, 1 m minor / 5 m major box-filtered `dFdx`/`dFdy` with Nyquist & grazing-angle fade, corner-pivoted at `(0, 0)` via `uAxis`) translated on Q/E (quad geometry rebuilt only on horizontal bound changes) and cell cursor ring (`setCursor(..., selected)` supporting partial-patch cursors). |
| `CameraSystem.ts` | Perspective and orthographic cameras, OrbitControls, wheel/pinch zoom, WASD + edge scrolling, camera-relative `panByScreenFraction` (matching Unity `camera.pan`), vertical pan, eye view, and shared per-event `withPointerPick` raycasting. |
| `SkySystem.ts` | Procedural 512² Z-up cloud cubemap shown during `hideUI`, driven by `skyIntensity(simTime)` dawn/dusk curve, matching horizon fog, and `CityBlocks` 3D backdrop delegation. |
| `CityBlocks.ts`, `StationFrontage.ts`, `FrontageProps.ts`, `ForestTile.ts` | Hide UI 3D urban/forest backdrops (`cbd`, `apartments`, `trees`) sharing `CityBlocks.json` 3-tier geometry across style switches, street-connected station apron (`StationFrontage`), near-camera station-prop verges (`FrontageProps`), and seeded world-space 3D forest tiles (`ForestTile`). |
| `RoomNightLights.ts` | Bounded dynamic night light pools (`STREET_NIGHT_LIGHT_POOL_SIZE = 6`, `WALL_NIGHT_LIGHT_POOL_SIZE = 4`) plus lighting-signature-gated indoor ceiling-light field (`roomNightField.ts`) that detach completely in daylight/editing mode. |
| `CctvMonitorSystem.ts` | Lazy frustum/42 m gated offscreen CCTV-to-monitor snapshot system (`sim/monitors.ts`), replacing decorative `monitor-view-*` / `low-planar-artwork` with crisp per-monitor `CanvasTexture` quads (`userData.monitorScreen`), non-blocking `KHR_parallel_shader_compile` offscreen-RT pre-compilation (`precompileCaptureView`/`pollPendingPrograms`/`invalidateCompiledPrograms` synced to `RoomNightLights.shaderLightKey`), bounded 12-tile full-opaque bursts + 14-frame opaque strobe, linear→sRGB LUT conversion, and HUD badges/clock as fixed monitor props. |

## Meshing, Slicing, Picking & Incremental Edit Retention

| File | Owns |
| --- | --- |
| `chunkMesher.ts` | Pure voxel chunk mesher (`CHUNK = 16`, `meshChunk`, `buildSolidSet`, `wedgeSlope`): sharp cubes, oriented `plan`/`patches` cells (exact `uncoveredEdgeIntervals` side culling, `subtractPolygons` vertical clipping, oriented AO), half-walls, corners, compound cut masks, 45° wedges, ramp slope cuts/fills, and per-finish parts. |
| `planFaces.ts` | Oriented `PlanCell` polygon/patch/wedge face triangulation (`planFaces`, `planWedgeFaces`, `planBoundary`) with watertight vertical clipping and horizontal edge-interval culling. |
| `finishFrame.ts` | Oriented finish UV and tangent-frame alignment for angled surfaces and relief shaders. |
| `moduleOutline.ts` | Oriented selection, hover, and collider wireframe outlines (`outlineYaw`, `orientedBounds`, `fitOutline`), including curved turnout sweeps and depth-ignoring overlay rendering for track outlines. |
| `trainArticulation.ts` | Articulated multi-car train poses along curved turnout paths (`sim/railSwitch.ts` `railPath`/`carPose`) anchored to an explicit world berth vector (`articulate(..., anchor)`). |
| `rampSurfaceMesh.ts` | Exact ramp underside partitioning (`rampSurfaceRegions`, `rampSurfaceHeight`) splitting polygons at footprint edges, clamps, and plane intersections before triangulation. |
| `ceilingCells.ts` | Render-only classification of explicit and inferred overhead slabs into chunk pass `c` (protects blocks < 3 m above storey base). |
| `platformBlockInsets.ts` | Computes track-side floor-block insets reserved for PSD concrete foundations (`PSD_WALL_OFFSET`, `PSD_BASE_DEPTH`). |
| `levelSlicing.ts` | Pure storey-slicing predicates (`levelSide`, `sliceOptions`, `levelVisible`, `boundedLevelVisible`, `storeyNear`, `unsupportedAbove`, `trainVisible`, `crowdVisible`, `contactShadowVisible`). |
| `section.ts` | Pure three-free cutaway math (`Section`, `QUARTER_TURNS`, `SECTION_SNAP`, `sectionNormal`/`Right`/`Up`, `planeConstant`, drag projection). |
| `pickCell.ts` | Pure hit-to-grid cell resolution (`pickCells`, `faceAxis`, `faceStep`) snapping outward placement steps to cardinal axes. |
| `pickFacing.ts` | `facingFrom(camera)` returning horizontal piece-to-eye vector by negating `Camera.getWorldDirection`. |
| `localCellEdit.ts` | Classifies bounded cell-only edits (≤ 256 changed cells, `z ≠ 0`, unchanged street window) for incremental chunk/cache updates. |
| `cellChanges.ts` | Order-preserving immutable cell-record diff (`changedCellRecords`), retaining duplicate authored records. |
| `retainPaintedModules.ts` | `canRetainPaintedModules` fast path keeping module groups and rigs on unrelated top-face floor paints (excluding stair starts). |
| `moduleDependencies.ts` | Declared model-input retention (`retainedModuleIds` with `axisStep`-aware oriented neighbor cells, `isEquipmentContentEdit`, `isEquipmentModelEdit`, `isBridgeModelEdit`, `signBoardsOnlyChange`, `movedGuidepostIds`, `translatedWalkwayIds`, `sameModuleMetadata`). |
| `structuralModelInputs.ts` | Derived input snapshots for cell/neighbour-sensitive builders (ramps, tracks/gantries, bridge piers, hangers, ceiling heights, booths, outdoor surfaces, roads). |
| `presentationEdit.ts` | `presentationKeepIds` and `signLineInk` separating station/line/city artwork repaints from structural rebuilds. |

## Batching, Instancing, LOD & Previews

| File | Owns |
| --- | --- |
| `batchGeometry.ts` | Winding-correct `bakedGeometry`, content-based `geometryKey` / `equalGeometry`, `attributeKey`, and `BATCH_SOURCE_LAYER = 31`. |
| `batchStaticModule.ts` | Per-module opaque sibling merging (`batchStaticModule`, `batchStaticParts`) preserving Low variants, protected rigs, and reflected winding. |
| `contactShadowManager.ts` | Centralized build-time contact-shadow manager (`ContactShadowManager`, `blobRadius`, `isContactShadowEligible`, `contactShadowPadding`, `footSubmeshNamesFor`): captures exact top-down XY footprints before compaction/batching across all variants, sizes, rotations, and city styles, and resolves rotated 6-element `[cx, cy, z, hx, hy, yaw]` world-space contact shadow matrices. |
| `equipmentBatches.ts` | Cross-module `EquipmentBatches` (16/64/256 m spatial buckets, value-canonicalized untextured materials resolved from live surviving sources, instancing vs merging vs sorted transparent batches, 4-view LRU cache, `translateRoots`, `setHiddenModules`, idle retirement). |
| `materialCanonical.ts` | `isOpaqueCanonicalSurface` and `canonicalUntexturedMaterialKey` for value-based untextured material consolidation (opaque-only by default for unsorted callers like `ExplodedLayout`; sorted transparent opt-in for `EquipmentBatches`). |
| `sortedEquipmentGeometry.ts` | Single-draw indexed per-surface depth sorting for dense Low transparent equipment buckets. |
| `surfaceBatches.ts` | `SurfaceBatches` instanced outdoor paving layer (`sidewalk`/`lawn`, 64 m per-finish per-storey buckets, `ghostMaterial` slicing, `surfaceModuleIds` picking). |
| `staticInstances.ts` | `StaticInstances` subclass of `InstancedMesh` for single-tier instanced outdoor assets with whole-instance transparency sorting. |
| `trainBatches.ts` | `batchTrainStatic` (cross-group static opaque merging across nested refit sub-groups + per-leaf opaque batching), `sortedBatch`, `batchTrainDoors` (`InstancedMesh`), `batchTrainTransparent` and `batchPlatformDoors` (`BatchedMesh`), and `syncTrainDoorBatches`. |
| `trainDoorMotion.ts` | `TRAIN_DOOR_PLUG_PHASE = 0.18` and `trainDoorMotion` reversible plug-out then slide curve. |
| `trainPreparation.ts` | `trainPreparationPoses` and `trainPreparationFleet` generating bounded dormant consist plans at the active tier (with a 2nd spare per appearance). |
| `detailPolicy.ts` | `ModelDetail` / `GraphicsQuality` (`'high' | 'balanced' | 'low'`), `MODEL_DETAILS`, `nextGraphicsQuality`, `DENSE_STATION_MODULES = 20_000`, `isDenseStation`. |
| `models/tierGeometry.ts` | Scoped active tier (`withModelDetail`, `currentModelDetail`, `isHighDetail`, `isBalancedDetail`, `isLowDetail`, `METRO_MODEL_DETAIL` env fallback) and direct 3-tier geometry primitives (`tierPanelGeometry`, `tierBeamGeometry`, `tierRodGeometry`, `tierCylinderGeometry`, `tierSegments`). |
| `planarArtworkDetail.ts` | Keeps vector artwork in High/Balanced and bakes coplanar vector artwork onto a 128 px/m canvas quad directly in Low. |
| `equipmentPreview.ts` | `EquipmentPreview` giving carried/fence previews the same `EquipmentBatches` and active tier as placed equipment. |
| `modulePreviewDocument.ts` | Reuses the prepared immutable station document for hover previews and caches one source-module removal during moves. |
| `modelNeighbours.ts` | Immutable per-array typed module index (`modelNeighbours`) and cell lookup (`modelCellAt`) with lightweight preview candidate overlays. |
| `moduleGhostKey.ts` | Pure prototype fingerprint (`moduleGhostKey`) avoiding redundant hover ghost rebuilds. |
| `previewMaterialCache.ts` | Bounded LRU `PreviewMaterialCache` keeping tinted preview shader variants alive across targets (with `polygonOffset` `-2, -2` on `!depthWrite` overlays to prevent hover z-fighting). |
| `roofPreview.ts` | `instanceRoofPreview` instancing repeated roof tiles in 16 m storey buckets during drag previews. |

## Signage, Artwork, Branding & Materials

| File | Owns |
| --- | --- |
| `materials.ts` | `createMaterials` (`MaterialSet`: procedural finish canvases, `owns`, `retain`, `dispose`, `finishesInUse`), `ghostMaterial` (35% ghost), `contactShadowTexture`, `seamlessTextureOffsets`, `obsidianPixelAt`. |
| `panelAtlas.ts` | `PanelAtlas` (2048² pages, 2 px gutters, material/clip-plane keying, CPU-backed live `DataTexture` pixel-diffed sub-uploads at ≤ 1 panel/frame, `retain` slot recycling) and `atlasUV`. |
| `panelUv.ts` | Pure aspect-preserving UV crop arithmetic (`panelUvWindow`, `croppedPlane`). |
| `artwork.ts` | In-place canvas repaint registry (`bindArtwork`, `bindArtworkTexture`, `prepareArtwork`, `repaintArtwork`). |
| `modelLabels.ts` | Shared `drawModelText` shrink-to-fit canvas text helper. |
| `adArt.ts` | Decodes `assets/posters/*.webp` up front into shared lit `AdFace` materials and aspect-cropped quads. |
| `pictograms.ts` | Decodes inline PNG sign pictograms from `assets/pictograms/*.png` into `signFace.ts`'s registry. |
| `signFace.ts` | Pure canvas renderer (`drawSignPanel`, `drawArrow`, `drawLineBadge`, `drawText`, `drawIcon`, pictogram registry) for hanging and wall wayfinding signs, driven by `sim/signStyles.ts` per-city layouts and per-face `bg` colour overrides. |
| `stationDisplay.ts` | Pure city-styled TV board layout (`STATION_PLATE = 960×540`, `tvPosterRectFor`, `drawStationDisplay`) and 3D service selector (`nearestTrainService`, `tvLineStatus`). |
| `calligraphyFace.ts` | Pure transparent station-name inscription renderer (`drawCalligraphyPanel`, `calligraphyLayout`, `calligraphyPlate`). |
| `floorMarkArt.ts` | Pure canvas vinyl renderer (`drawFloorMark`) for `boarding`, `waiting`, and `direction` floor marks. |
| `lineMapArt.ts`, `lineMapCity.ts`, `cityLineMapCache.ts` | Lazy per-city poster loader (`assets/linemaps/*.{jpg,png}`), city slug/cache-key helpers, and shared request deduplication. |
| `lineMapFace.ts` | Pure procedural network-map placeholder board (`lineMapPlaceholderLayout`, `drawLineMapPlaceholder`, `lineMapPlaceholderPlate`). |
| `exitHeaderResolution.ts` | Per-city logical-to-pixel resolution multiplier (`4×` for Chengdu, Chongqing, Wuhan, Nanjing, and `REFERENCE_CITY_STYLES`; capped at 4096 px) and aspect-preserving `exitPlateLayout`. |
| `trainMarkAtlas.ts` | `trainMarkAtlasUV` selecting 3-slot UV regions on the shared nose-mark texture so city switches retain train geometry. |
| `cityBranding.ts`, `beijingTrainMark.ts`, `chengduBranding.ts`, `chongqingBranding.ts`, `chongqingTrainMark.ts`, `nanjingBranding.ts`, `wuhanBranding.ts` | Shared city emblem drawing (`drawMetroMark` including `reference-city-contours.json`), 3-slot cab atlas (`drawCityTrainAtlas`), in-place cab/side texture refresh (`refreshCityTrainMark`, `refreshNanjingTrainMark`, `refreshChongqingTrainMark`), and city-specific vector logos/wordmarks. |

## Passengers & Exploded Presentation

| File | Owns |
| --- | --- |
| `animePeopleGenerator.ts` | Exact TS port of `AnimePeopleGenerator.cs`: passenger body/hair/outfit/bag/dye selection (40% Man / 40% Woman / 10% Boy / 10% Girl) and staff selection (60% Man / 40% Woman, 12 cities × 7 roles). |
| `animeCrowdAssets.ts` | Binary parsers, GPU `DataTexture` pools (`HalfFloatType` clips, `RGBA16I` vertex / `RGBA16UI` index / `RGBA32I` part tables), ref-counted texture/buffer lifecycle, lazy browser preloading, and single-active-tier disposal on Model Detail switches. |
| `animeCrowdMaterial.ts` | WebGL2 `MeshBasicMaterial` + `onBeforeCompile` port of `StationAnimePerson.shader` (50-bone GPU skinning, Y-up → Z-up transform, cel shading, hairline-safe hair dyeing, seated skirt drape, `uStaffWorkTime`, and section cutaway clipping). |
| `passengerModel.ts` | Anime-crowd metadata facade (`PASSENGER_LIBRARY`, `passengerAppearance`, handedness/action channel packing `passengerDisplayedActivity`, `passengerActionMode`, `passengerActionChannel`). |
| `passengerActivities.ts` | Anime-crowd activity seated-pelvis offsets (`passengerActivityOffset`), skirt drape flags (`PASSENGER_ACTIVITY_GARMENTS`), and tier release/disposal wrappers. |
| `passengerEligibility.ts` | Age-pool eligibility predicate (`passengerEligible`) with explicit-false precedence. |
| `driverMotion.ts` | Sequenced cab driver choreography (`CREW_SEAT_FORWARD = 0.22` backrest clearance, `0.00–0.16` rise, `0.14–0.40` walk to closed door, `0.38–0.70` manual door reach/unseat/90° swing, `0.70–0.92` step out, reverse with 180° inside-cab turn across `CREW_RETURN_SHARE = 0.75` leaving `1.5 s` seated pre-departure pause) and crew-door/pre-open alarm progress thresholds (`CREW_DOOR_PULL_START`, `CREW_OPEN_WARN_PROGRESS`, `CREW_DOOR_CLOSE_CUE_PROGRESS`). |
| `stationStaffView.ts` | Instanced `StationStaffView` & `trainDriver` rendering per role (`full`/`low` detail), staggered office/mechanic/cleaner patrol playback, staff-door `openDoors` requests, screen-space `visitTargets`, and `inspect` work-route extraction. |
| `staffWork.ts` | Anime-crowd staff occupation clip lookup (`staffWorkAction`/`staffWorkDuration`/`staffWorkPhase`) over `anime-crowd-meta.ts` and shared shader clock binding (`setStaffWorkTime`). |
| `staffUniforms.ts`, `staffUniformCatalogue.ts` | Twelve-city staff uniform colour/material catalogue per role (`setStaffUniformCity`) for live city-switch uniform repaints without geometry rebuilds. |
| `swingDoorMotion.ts` | `approachesPublicDoor` directional approach check driving public restroom and cubicle swing doors. |
| `routeLine.ts` | Allocation-free 3D floor-ribbon geometry writer (`writeRouteRibbon`, `routeIndices`, `ROUTE_MAX_POINTS = 1024`). |
| `explodedView.ts` | Disposable presentation generator (`explodedView`, `isExplodedStructure`): underground infill core retention, room-plan extraction, concave/cardinal tray packing, and near-side front-wall classification. |
| `explodedLayout.ts` | `ExplodedLayout`, `clipFloorGeometry` (triangle-exact plane slicing), `splitFrontWalls` (voxel-owned front-wall bucket), opaque-only canonicalization/atlas/instanced merging with incremental deferred flushing and live `wallsVisible` initialization, tray selection/dragging, and pose offsetting. |
| `explodedRamps.ts` | `ExplodedRamps` cloning multi-storey stairs/escalators across trays with shared animated instance buffers and 5 m clip planes. |
| `explodedConnections.ts` | `ExplodedConnections` dynamic dashed light-blue guide segments joining matching vertical cut points across trays. |
| `explodedPassengers.ts` | `explodedPassengerSupport` and `filterExplodedPassengers` compacting presentation buffers without editing simulation agents. |

## Procedural Models (`models/`)

| File / Group | Owns |
| --- | --- |
| `models.ts` | `buildModule` dispatcher (with `preparePrimitiveModelDetail`, `compactEquipmentSheets`, `outdoorSurfaceLift`, `hangerLiftFor`) and compatibility barrel. |
| `models/PieceBuilder.ts` | `PieceBuilder` base, colour palette `C`, `ModelMaterials` kit (`createModelMaterials`, `disposeModelMaterials`, `onDisposeModelMaterials`), geometry/canvas helpers (`slab`, `finishSlab`, `plate`, `fenceTube`, `canvasTexture`, `litPanelMaterial`, `ownedMaterial`, `placeLocal`, `disposeObject`, `isSharedGeometry`). |
| `models/desktopScreen.ts` | Procedural desktop wallpaper/taskbar canvas for desk/counter monitors. |
| **Trains — shells & cabs**: `TrainModel.ts`, `CabModel.ts`, `StreamlinedCab.ts`, `ACabFace.ts`, `BCabFace.ts`, `CCabFace.ts`, `LCabFace.ts`, `DTrainCabFace.ts`, `CabApertures.ts`, `CabBumper.ts`, `CabFrontSurface.ts`, `CabRake.ts`, `CabSkin.ts`, `DriverCab.ts`, `CarShellProfile.ts`, `TrainShell.ts`, `DTrainShell.ts`, `BTrainWindows.ts`, `CTrainWindows.ts`, `LTrainWindows.ts`, `NanjingTrainMark.ts` | Five unified Unity-spec rolling-stock classes (`A/B/C/D/L`) with custom cab faces, glazed apertures, recessed A/B bumpers, full driver cabs, profiled shells, window bays, harmonised Type B cab accent (`deriveCabAccentColour`), and Nanjing side emblems. |
| **Trains — interiors, hardware & Low**: `TrainInterior.ts`, `TrainCabinRefit.ts`, `TrainDoorInterior.ts`, `DTrainInterior.ts`, `TrainBogie.ts`, `TrainSuspension.ts`, `TrainUnderframe.ts`, `TrainGangway.ts`, `TrainRoofAc.ts`, `TrainPantograph.ts`, `TrainWiper.ts`, `TrainDoorLow.ts`, `TrainStrapLow.ts`, `TrainWindowLow.ts` | Shared refit cabin materials (`trainCabinRefitFor`), route/TV/driver displays, gangway sleeves, curved door interiors, D transverse seating, bogies/suspension/underframe, roof AC, pantographs, wipers, and Low proxies. |
| **Tracks, PSDs & bridges**: `TrackModel.ts`, `TurnoutModel.ts`, `TrackDetails.ts`, `TrackGantry.ts`, `TrackStopper.ts`, `CatenaryModel.ts`, `BridgeEdgeConcrete.ts`, `BridgeNoiseBarrier.ts`, `BridgeRailing.ts`, `NoiseBarrierModel.ts`, `PsdModel.ts`, `PsdEndModel.ts`, `PsdHeader.ts`, `PsdHousing.ts`, `PsdDecals.ts`, `RailSignalModel.ts` | Rail beds/tunnels/bridges (with 3D portal trench previews), curved angled turnouts (`TurnoutModel.ts`), third-rail/catenary/gantry hardware (`gantry`/`canopy`/`none`), red steel spring rail buffer stops, bridge barriers/railings, ground noise barriers, full/half PSDs and ends, and animated 3-aspect rail signals. |
| **Vertical & horizontal transport**: `EscalatorModel.ts`, `EscalatorIndicatorModel.ts`, `WalkwayModel.ts`, `StairModel.ts`, `StairBlockModel.ts`, `RampJoinModel.ts`, `LiftModel.ts`, `LiftDetail.ts` | Rolling escalator/walkway bands (`buildRampBand`), newel indicators, 8 fixed stair shapes + stair blocks, stainless infill caps, and glass/steel lift shafts + interior/portal details. |
| **Exits & city architecture**: `ExitModel.ts`, `ExitLanding.ts`, `DoorwayExitModel.ts`, `StreetDecorModel.ts`, `GuidepostGeometry.ts`, `ReferenceCityWayfinding.ts`, `{Beijing,Chengdu,Chongqing,Nanjing,Shanghai,Shenzhen,Wuhan}ExitCanopy.ts`, `{Beijing,Chengdu,Chongqing,Nanjing,Shanghai,Wuhan}ExitHeader.ts`, `{Beijing,Chengdu,Chongqing,Nanjing,Shanghai,Shenzhen,Wuhan}Guidepost.ts`, `NanjingRoofSign.ts` | Covered/uncovered head-houses on 0.25 m plinths, doorway exits, virtual exits/guideposts, bus stops, and city-specific canopies, headers, roof signs, and guideposts across all 12 cities. |
| **Structure, enclosures & barriers**: `PillarModel.ts`, `RoofModel.ts`, `HangerModel.ts`, `FenceModel.ts`, `BlueSteelFence.ts`, `GlassModel.ts`, `DoorModel.ts`, `RoomModel.ts`, `BoothModel.ts`, `BoothFittings.ts`, `GateModel.ts` | Slim/thick pillars, flat/truss/shell/tapered/canopy roofs, hangers, connected glass/iron/blue-steel fences, wall glass & curtain walls, 1.99 m doors, walled facility rooms, closed-box booths + interior fittings, and turnstiles. |
| **Concourse, retail & restroom**: `TvmModel.ts`, `VendingModel.ts`, `BenchModel.ts`, `OfficeChair.ts`, `DeskModel.ts`, `ShelfModel.ts`, `DisplayShelves.ts`, `ShopShelves.ts`, `ShopStock.ts`, `RetailArt.ts`, `ConvenienceStock.ts`, `ConvenienceWorktop.ts`, `HotFoodCounter.ts`, `IceCreamFreezer.ts`, `ProduceDisplay.ts`, `CafeBackbarStock.ts`, `ClothingFixtures.ts`, `WideBackbar.ts`, `CheckoutModel.ts`, `ShopCounter.ts`, `CubicleModel.ts`, `SinkModel.ts`, `UrinalModel.ts`, `RestroomFixtures.ts`, `BinModel.ts`, `ExtinguisherModel.ts`, `ExtinguisherArt.ts`, `AcUnitModel.ts`, `AcUnitArt.ts`, `ElectricalCabinetModel.ts`, `CabinetFace.ts`, `CourtModel.ts` | Ticketing/vending machines, seating, desks/chairs, 23-variant retail shelves + sculpted instanced stock + shared `8×8` retail print atlas + wide backbars, flush 1–4 m counters, ceramic restroom fixtures, bins, detailed fire cabinets + sculpted gear (`ExtinguisherModel`/`ExtinguisherArt`), welded-plate HVAC chillers (`AcUnitModel`/`AcUnitArt`) and 4-variant electrical cabinets + printed control faces, and pickleball/badminton courts + dividers. |
| **Signage, ceiling & floor**: `SignModel.ts`, `TvModel.ts`, `BillboardModel.ts`, `CalligraphyModel.ts`, `LineMapModel.ts`, `MonitorModel.ts`, `ClockModel.ts`, `CctvModel.ts`, `LightModel.ts`, `VentModel.ts`, `TactileModel.ts`, `FloorMarkModel.ts` | Hanging/wall signs, single/back-to-back TVs, ad lightboxes, flat/pillar calligraphy, wall/totem line maps, CCTV monitors, analogue/digital clocks, cameras, lights, vents, tactile tiles, and floor vinyls. |
| **Street & road vehicles**: `OutdoorSurfaceModel.ts`, `TreeModel.ts`, `RoadModel.ts`, `RoadArrowMarking.ts`, `RoadSurfaceTextures.ts`, `TrafficLightModel.ts`, `TrafficLightFace.ts`, `RoadVehicleModel.ts`, `vehicles/{VehicleKit,RoadCar,RoadBus,RoadCycle}.ts` | Raised paving tiles, 3-LOD ash trees, GB 5768.3/CJJ 36 roads/markings/textures, 6 Chinese GB 14886/14887 traffic-light variants (`0 m` pole, `3/6/9/12 m` cantilevers, `人行横道灯` pedestrian signal) + 128×128 7-segment LED countdown & pedestrian icon canvases, and 6 grayscale road vehicle variants. |
