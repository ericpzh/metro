# Batching, LODs, Level Slicing & GPU Lifecycle

Engineering contracts for geometry detail, batching, instancing, `PanelAtlas`, storey
slicing, exploded view, and GPU resource retention/disposal in `game/src/render/`. See
[SKILL.md](../SKILL.md) for architecture overview and
[the shared performance reference](../../metro-repo/references/performance.md) for
measured baselines and triangle budgets.

## Independent 3-Tier Model Detail Policy

`detailPolicy.ts` and `models/tierGeometry.ts` define the single independent-tier contract
shared by chunks, equipment, trains, crowds, trees, road vehicles, and previews:

| Setting | Active & Non-Active Geometry | Dense Station (`≥ 20,000` modules) |
| --- | --- | --- |
| `graphicsQuality: 'high'` | High tier everywhere (active crisp, non-active ghosted in edit, all opaque in `hideUI`) | Ghosts only adjacent storeys (`storeyNear`) |
| `graphicsQuality: 'balanced'` | Balanced tier everywhere (zero High geometry resident) | Ghosts only adjacent storeys (`storeyNear`) |
| `graphicsQuality: 'low'` | Low tier everywhere (zero High/Balanced geometry resident) | Ghosts only adjacent storeys in edit; 256 m equipment tiles |

* **Strict single-tier residency & loading-screen reload**: Zero runtime simplification
  from High, zero `lowDetailGeometry` proxies, zero `MeshoptSimplifier` runtime passes, and
  zero cross-storey LOD step-down. Switching Model Detail invokes
  `switchModelDetailWithLoading` (`#game-loading`) and
  `SceneRenderer.switchGraphicsQuality` → `reloadModelsForQuality`, disposing all previous
  tier GPU geometries/batches/caches (`ModuleSystem`, `TrainSystem`, `CrowdSystem`,
  `RoadTrafficSystem`, `GhostSystem`, `unloadTreeGeometries`, `disposeRoadVehicleGeometries`,
  `PassengerModel`) and rebuilding only the new tier while preserving station state, undo
  history, simulation, camera pose, and active floor.

## Equipment, Train, Crowd & Vehicle Tiers

* **Direct 3-tier equipment (`tierGeometry.ts`, `PieceBuilder.ts`, `planarArtworkDetail.ts`)**:
  * Every builder under `models/pieces/` constructs only the active tier (`withModelDetail`
    / `currentModelDetail()`, with `METRO_MODEL_DETAIL` env fallback for headless Unity
    exporters) using `tierPanelGeometry`, `tierBeamGeometry`, `tierRodGeometry`,
    `tierCylinderGeometry`, and `tierSegments`. `High` geometry stays 100% untouched.
  * `planarArtworkDetail` keeps vector artwork in `High`/`Balanced` and paints a single
    128 px/m canvas quad directly in `Low`.
  * `EquipmentPreview` builds hover, carried, fence, and instanced roof
    (`instanceRoofPreview`) previews directly at the active tier.
  * Equipment Low triangle budgets live in `tools/equipment-low-budgets.mjs` (strict
    `< 10%` of High unless an explicit minimum-shape exception applies; **223 / 223** pass
    in `game/test/model-detail.test.mjs`).
* **Train tiers & batching (`batchStaticModule.ts`, `trainBatches.ts`, `trainPreparation.ts`)**:
  * `buildTrain` constructs only the requested `pose.detail` (`high` | `balanced` | `low`).
  * `batchTrainStatic(group)` merges opaque siblings inside each moving door leaf before
    instancing and collapses opaque static meshes across nested refit sub-groups
    (`cabin-route-display`, `cabin-tv`, `cabin-gangway-interior`, `driver-cab-interior`,
    `a/b-cab-bumper`, `streamlined-cab`, `train-pantograph`) into consist-root batches
    (stripping unused `uv` on untextured materials, preserving empty named group anchors,
    and baking reflected winding via `bakedGeometry`). This bounds full refit consists to
    ~44–76 draws (down from 300–900 unbatched).
  * `batchTrainDoors` instances identical opaque door parts into `InstancedMesh`;
    `batchTrainTransparent` and `batchPlatformDoors` pack transparent panes/straps/PSD
    leaves into depth-sorted `BatchedMesh`. `syncTrainDoorBatches` updates only when door
    poses change.
  * All 50 selectable formations (`A`–`L` × 2/3/4/6/8 cars × third-rail/catenary) stay
    within `≤ 10%` Low triangles (`game/test/train-lod.test.mjs`).
  * `trainPreparationFleet` prebuilds up to `TRAIN_PARKED_LIMIT = 8` dormant consists at
    the active tier (disposed and rebuilt on tier switch).
* **Passenger tiers (`animeCrowdAssets.ts`, `animeCrowdMaterial.ts`, `passengerActivities.ts`, `CrowdSystem.ts`)**:
  * 3-draw O(1) modular `InstancedMesh` crowd (`outfits`, `hairs`, `bags`) backed by
    independent 3-tier LOD packs under `game/public/anime-crowd/` (`High`, `Balanced`
    ~42% tris, `Low` ≤ 10% tris) over shared 50-bone GPU `clips.bin` skinning textures,
    reloaded on tier switch with ref-counted texture/buffer lifecycle.
  * Draws opaque (`opacity: 1`, `transparent: false`, `depthWrite: true`) at
    `trainScaleForStorey()` (`0.98`) visual scale; `CrowdSystem` packs only visible
    storey/frustum instances, uploads active prefixes, and skips outfit/colour uploads
    when slot identities are unchanged.
* **Road vehicle tiers (`RoadTrafficSystem.ts`, `RoadVehicleModel.ts`,
  `VehicleKit.ts`):
  * Prebuilds `high` (70% opacity) and `low` (45% opacity, ≤ 25% of High triangles)
    `InstancedMesh` bins per variant, each preceded by a merged depth-only prepass
    (`colorWrite: false`, `depthWrite: true`, `renderOrder: -1`).

## Cross-Module Batching & Instancing

* **Per-module batching** (`batchStaticModule.ts`): Collapses same-material opaque
  static siblings inside `STATIC_TYPES` while preserving module roots, nested groups,
  transparent meshes, tagged/shared/mutable meshes, and animated rigs.
* **Cross-module `EquipmentBatches`** (`equipmentBatches.ts`, `materialCanonical.ts`):
  * Spatial bucket size: `16 m` (High), `64 m` (Low), `256 m` (dense Low).
  * Excludes moving/mutable subtrees: `signalAspect`, `doors`, `clockRig` pivots,
    `wing`, `liftCabin`, `activityWater`, cycling `adScreen` windows, and `explodedRamp`
    roots.
  * Value-canonicalizes equivalent untextured static materials (`canonicalUntexturedMaterialKey`,
    resolving each rebuilt bucket's material from its live surviving sources—single owner
    uses its own or live atlas material, multi-owner buckets use a batch-owned canonical
    material with synchronized clipping planes in `SectionSystem.applyClip` and disposal on
    `clear()`; normal-blended non-wireframe transparent buckets opt in because they route
    through per-surface depth-sorted draws).
  * Chooses the cheapest draw per bucket: `StaticInstances` (trees), `InstancedMesh`
    (identical positive-determinant geometries without atlas regions, matching High and
    Low), `sortedEquipmentGeometry` (single indexed depth-sorted draw for dense Low
    transparent buckets), `BatchedMesh` with cached camera-order sorting
    (`cacheBatchOrder`) for other transparent buckets, or merged `Mesh` for opaque
    buckets.
  * Moves batched source meshes to `BATCH_SOURCE_LAYER` (layer 31) and sets
    `matrixAutoUpdate = false`; `withHiddenSources` temporarily hides fully batched
    roots during normal camera draws while preserving layer-31 raycasting.
  * **4-view cache & incremental edits**: Retains up to `EQUIPMENT_VIEW_CACHE_SIZE = 4`
    storey views under the same generation key (invalidated by root/transform/toggle/
    clip changes). Incremental edits remove only changed roots' bucket contributions; a
    bucket shrinking to 1 non-coarse source hands its survivor back to layer 0.
    `translateRoots` shifts exclusively owned flat-walkway buckets without re-baking
    buffers.
  * **Preview masking**: `setHiddenModules` masks only local buckets containing a
    carried/adjacent-fence root (restoring their siblings to layer 0) without rebuilding
    GPU allocations. Retired entries drop lazily via `requestIdleCallback`.
* **Outdoor paving (`SurfaceBatches`)**: Draws visible `sidewalk`/`lawn` tiles directly
  in 64 m per-finish (`type` / `variant` / `flat`) per-storey `StaticInstances` buckets
  (unchanged buckets reuse GPU buffers). Tile roots carry no mesh, equipment source, or
  contact blob; ghosted storeys use `ghostMaterial`, and picking maps `hit.instanceId`
  via `userData.surfaceModuleIds`.

## `PanelAtlas` & Live Canvas Panels

* **Page layout** (`panelAtlas.ts`): Packs eligible `MeshBasicMaterial` +
  `CanvasTexture` panels at full pixel resolution into `2048×2048` pages with extruded
  2 px gutters, linear filtering, and no mipmaps. Panels with repeating/offset UVs,
  custom shaders, or size `> 2044 px` keep standalone maps.
* **Material keying**: Includes every render state plus clipping-plane object identity
  (`planeIds` `WeakMap`), because distinct `THREE.Plane` instances can move
  independently.
* **Live TV pages**: Sources tagged `userData.livePanel = true` allocate separate
  CPU-backed `DataTexture` pages. On `atlas.update(renderer)`, `copyLivePixels` computes
  the changed bounding rectangle and uploads at most **one** panel per frame via
  `renderer.copyTextureToTexture` (retaining complete CPU pixels for context restore and
  invalidating `RenderDemand` until `pendingUpdates` drains).
* **Slot recycling**: `retain(liveTextures)` returns freed rects to the page free list
  and increments `mappingVersion`. Because freed rects never relocate live slots and
  reused rects carry new map/material UUIDs, `EquipmentBatches` clears dormant storey
  views on `mappingVersion` change without re-baking unaffected live buckets.

## Level Slicing, Cutaway & Exploded View

* **Storey slicing** (`levelSlicing.ts`, `LevelSystem.ts`): `sliceOptions` maps `hideUI`
  or `cutaway` to straight opaque rendering (`{ ghost: true, autoCeiling: false,
  hideAbove: false }`), restoring base materials (`baseOf`) rather than toggling
  visibility alone. Normal editing ghosts lower storeys at 35% (`dimOf`,
  `depthWrite: false`), ghosts upper storeys (slabs, walls, props, roofs, and trains)
  at 35% at grade (`activeZ >= 0`) and above or on empty storeys, hides upper storeys
  only above occupied underground storeys (`activeZ < 0` and built non-ground chunks,
  `hideAbove`), fades walls/PSDs to 16% (`clearOf`) or hides them completely
  during cutaway, and hides street ground (`hideGround`), roofs (`hideRoof`), or pass
  `c` ceilings (`autoCeiling`) via visibility flags.
* **Q/E view prewarm**: `SceneRenderer.prepareBuildViews` calls
  `LevelSystem.prepareAdjacentViews` using `levelSteps(levelBase)` (active ± 5 m) and
  renders into a disposable 1×1 `WebGLRenderTarget` to warm GPU buffers/programs, plus
  compiles the selection box shader onscreen. `GridSystem.buildGrid` translates the
  retained grid group vertically without reallocating vertices.
* **Section clipping** (`section.ts`, `SectionSystem.ts`): One scene-lifetime
  `THREE.Plane` written in place (sliding updates only `normal` and `constant`).
  `applyClip` traverses chunks, outlines, crowd, surfaces, modules (all
  `SurfaceObject`s including `LineSegments`), and `LevelSystem.setClip`, skipping
  retained roots when plane and `levelKey` agree.
* **Exploded presentation** (`explodedView.ts`, `explodedLayout.ts`,
  `explodedRamps.ts`, `explodedConnections.ts`, `explodedPassengers.ts`):
  `setStandalonePresentation` disables `EquipmentBatches` and enables tray-keyed
  `teleportBetweenStoreys`. `ExplodedLayout` physically clips triangles once at 5 m
  planes (`clipFloorGeometry`), splits near-side walls by voxel ownership
  (`splitFrontWalls`), consolidates cross-stage **opaque** untextured materials,
  opaque `PanelAtlas` faces, and identical-content opaque `InstancedMesh`es (preserving
  independent draw boundaries for transparent surfaces), initializes deferred wall meshes
  from `wallsVisible[owner]`, flushes deferred equipment in 6 ms steps
  (`flushPendingStep`), and translates tray `Group`s only. `ExplodedRamps` clones
  multi-storey ramps across trays while sharing animated instance buffers/LODs and
  restoring `userData.base` on disposal. `ExplodedConnections` reuses dynamic buffers
  for dashed guides (excluded from picking).

## Retention & GPU Disposal Rules

* **Incremental edit fast paths** (`SceneRenderer.setStation` / `updatePopulationData`):
  1. `updatePopulationData` (line names/colours/termini, headways, exits, city style):
     repaints retained PSD/exit/guidepost/train/plate textures in place (`artwork.ts`,
     `PlateSystem`, `TrainSystem.repaintPresentation`), rebuilding only roots whose
     shell/resolution changed (e.g. city exit canopies/guideposts).
  2. `signBoardsOnlyChanged`: skips chunk remeshing and rebuilds/repaints only the
     edited sign.
  3. `equipmentOnlyChanged` / `isBridgeModelEdit`: skips chunk meshing;
     `retainedModuleIds` (`moduleDependencies.ts`), `movedGuidepostIds`, and
     `translatedWalkwayIds` keep unchanged roots and rigs.
  4. `canRetainPaintedModules`: top-face floor paints (excluding stair starts) remesh
     affected chunks while retaining all module groups and batches.
  5. Both sign-only and equipment-only fast paths clear `ctx.levelKey` so the trailing
     `applyLevel` / `syncBatches` updates batches and visibility.
* **Disposal checklist**:
  * `MaterialSet.retain(finishesInUse(data))` frees unused custom paint canvases;
    `dispose()` frees all cached finish materials/textures and outline/blob/tactile
    materials.
  * `PlateSystem` protects its retained canvases with `ownsTexture`; `ModuleSystem` and
    `GhostSystem` never dispose textures owned by `PlateSystem`, `AdArt`, or
    `LineMapArt`.
  * `BatchedMesh.dispose()` owns its internal geometry and matrix/indirection
    textures—call `dispose()` once, never separately dispose its `geometry`.
  * `InstancedMesh` requires both `mesh.geometry.dispose()` (if not shared) and
    `mesh.dispose()` to release `instanceMatrix` / `instanceColor`.
  * `StaticInstances.dispose()` disposes its cloned `detailed`, `coarse`, and `minimal`
    geometries plus `super.dispose()`.
  * `SceneRenderer.dispose()` sets `ctx.disposed = true`, cancels `raf`, removes
    `webglcontextrestored`, tears down exploded views before source modules, and
    disposes every system, material kit, artwork cache, upscaler, and renderer.
