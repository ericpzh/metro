---
name: metro-game-render
description: Three.js rendering layer in game/src/render/ — SceneRenderer, scene systems, procedural models, chunk meshing, snapping/picking, LODs, batching, PanelAtlas, signage, materials, and exploded view. Activate when editing 3D scene code, models, lighting, camera/cutaway, batching, LOD, or visual overlays.
---

# Game Renderer (`game/src/render/`)

The countdown clock uses the rail signal service selector at its own storey floor. Both faces show only minutes and seconds (`04:31`) and go blank without service. The readout switches from departure to next arrival when the train starts moving out.

The Three.js rendering layer visualizes the immutable station document (`StationData`)
and dynamic simulation buffers (`Float32Array` agent, train, and lift poses plus
`TrainService` forecasts).

## Architecture & Dependency Boundary

* **Layering** (enforced by `game/test/layering.test.mjs`): `render/` never imports
  `app/` and never mutates the station document or simulation state. Cross-layer imports
  target `sim/` (plus two facility-wall helpers `facilityWallCells` /
  `SHOP_WALL_H` imported from `build/model.ts` in `ChunkSystem.ts` and `RoomModel.ts`).
* **Coordinate system**: `+z` is up, `n = +y`, `e = +x`. Cells occupy
  `[x, x+1] × [y, y+1] × [z, z+1]` on a 1 m grid grouped into custom floor bands
  (`sim/floors.ts` `floorBand` / `floorHeightAt`, defaulting to 15 5 m `STOREY_HEIGHT`
  floors shifted by legacy `levelBase`).
* **Shared light rig** (`scene/lightRig.ts`): `applyStationRenderer` sets sRGB output,
  `NoToneMapping`, and `STATION_CLEAR = 0x0b0f16` (no shadow maps,
  `localClippingEnabled = true`). `addStationLights` installs one hemisphere light, two
  directional lights (key + fill), and an ambient light. Editor views, menu thumbnails,
  and capture passes share this rig.
* **No environment map & brushed stainless steel**: ambient light feeds diffuse only, so
  plain high-`metalness` `MeshStandardMaterial`s render dark. Painted surfaces (train
  bodies, painted door leaves) use `metalness: 0`; dark structural steel (`darkSteel`) and
  painted trim stay plain standard materials. All stainless steel surfaces route through
  the unified common-materials registry (`commonMaterials.ts` + `stainlessSurface.ts` — 5
  calibrated presets `brushed304`, `satinSheet`, `architectural`, `chrome`,
  `cabinDoubleSided`; deterministic DOM-free 512² sRGB albedo + linear micro-surface
  `DataTexture`s bound via a single stateless `onBeforeCompile` /
  `customProgramCacheKey` `'station-stainless-304-v1'`, Z-up anisotropic GGX + dual
  outdoor/underground IBL with a `1e-3` triplanar tie-breaker so 45° bevels never flicker,
  hybrid UV-albedo panel mode for `LiftDetail` /
  `BoothCounterPanels`, Ghost/Clear translucency bypass, preserved original `material.name`
  and `material.color` hex for GLTF export, direct 3-tier construction via `tierGeometry.ts`,
  untextured batch canonicalization in `materialCanonical.ts` (copying
  `onBeforeCompile` and `customProgramCacheKey` when `equipmentBatches.ts` or
  `explodedRamps.ts` clones canonicalized stainless materials), and
  capped preview `metalness` in `PreviewMaterialCache`, and `uStainlessDaylight` (`setStainlessOutdoorDaylight`, synced from `addStationLights`) scaling outdoor IBL/sun bloom at night; verified by
  `game/test/stainless-surface.test.mjs`).
* **Demand rendering & FSR 1.0**: `RenderDemand` (`renderDemand.ts`) retains the
  framebuffer while paused and idle until an edit, camera move, live atlas update, or
  animation invalidates it. `FsrUpscaler` (`scene/FsrUpscaler.ts`, `upscaling.ts`) runs
  spatial EASU + RCAS over a 4× MSAA render target for `ultra` (`1/1.3`), `quality`
  (`1/1.5`), `balanced` (`1/1.7`), and `performance` (`0.5`), bypassing targets in
  `native`.

## Scene Orchestrator & Systems

`render/scene.ts` is a compatibility barrel over `render/scene/SceneRenderer.ts`, which
owns the WebGLRenderer, shared `SceneContextData` (`scene/systems/SceneSystem.ts`),
frame loop, and 15 domain systems under `render/scene/systems/`:

| System | Responsibility |
| --- | --- |
| `ChunkSystem` | 16³ voxel meshing, four passes (`s` storey, `f` floating plates, `g` street ground, `c` ceilings), content-hashed mesh reuse, incremental local dirty-chunk edits (reusing incremental `stationPlanIndex` + `overlayPlanIndex` for clipped ground, restricting grade `gBand` dirtying to `z ∈ [-1, 2]`, widening local halo to `±3` near plan cells, and using a 4-neighbor same-axis interior occlusion fast path with world-corner adjacency verification in `chunkMesher.ts`), platform PSD insets, oriented `plan`/`patches` meshing with watertight `z = 0` virtual street polygon clipping around rotated holes; assigns every `z = 0` cell (`GROUND_Z`: default virtual ground, `painted-ground`, authored blocks, and walls alike) uniformly to `floorBand(0)` in pass `g` (`userData.ground = true`, `userData.wall = false`), treats `z = 0` as `nonOccluding` for non-ground passes (`s`/`f`/`c`) so `隐藏地面` never leaves adjacent `z = -1` / `z = 1` blocks hollow, and excludes `groundKeys` / `painted-ground` / untagged `GROUND_Z` from `ceilingCells.ts` suspended-ceiling inference. |
| `ModuleSystem` | Incrementally diffs/retains placed module roots via `moduleDependencies.ts` spatial index (`axisStep`-aware and cross-angle neighbor lookup for rotated cells, fences, tactiles, and glass curtains, `retainedModuleIds`, `canRetainPaintedModules`, `floorsOnlyKeepIds` retaining unaffected modules on `floors`-only edits, `isZoneMetadataOnlyEdit` zero-remesh/zero-rebuild path with `ChunkSystem.adoptZoneMetadataEdit` & `ModuleSystem.adoptStationData`), owns incremental `EquipmentBatches`, `SurfaceBatches` (supporting rotated `cfg.axis` tiles), rotated 6-element contact blobs, and tight native-orientation OBB selection/hover/removal/collider boxes (`moduleOutline.ts` & `CameraSystem.ts`, including rotated courts, escalators, `wallFace`/`bracketFace` signs, world-baked meshes, and curved turnouts) (single active tier per build; disposes and rebuilds on tier switches). |
| `GhostSystem` | Add/remove block ghosts (auto-growing box pool, detached `shape: { tiles, hidden }` mitred wall/floor previews via `overlayPlanIndex` + `manualWallPreview` with `maskPortals`/`restorePortals` index masking, and partial split-wall remove ghosts), face paint quads, translucent equipment/fence/tactile previews (`EquipmentPreview`, `PreviewMaterialCache`, live cross-angle drag connections across angle seams), depth-tested surface platform rail cut/guide/above-floor-catenary previews (`TrackModel` `aboveFloorOnly`), real 3D stencil+depth-reset portal trench previews with lit inner concrete walls and realistic materials for ground/floor-cutting open tracks (`TrackModel` `addBridgePortalCut`, `FsrUpscaler` `stencilBuffer: true`), road node handles, and Walk Mode Pegman drop visuals (`setWalkDropRing` / `tickWalkDropRing` 16-segment rotating dashed halo + smooth glide + expanding ripple + `setWalkDropHighlight` instanced cyan walkable floor highlight). |
| `LevelSystem` | Storey slicing (`levelSlicing.ts`): active crisp, lower storeys 35% ghost, upper storeys 35% ghost at grade (`activeZ >= 0`) or empty storeys and hidden only above occupied underground storeys (`activeZ < 0` + `built`, `hideAbove`), dense 20k-module neighbour bound, `hideWalls` (wall = `sim/wallDef.ts`: tagged wall/`tunnel-shell:` cells or any full-height `floorHeightAt - 1` vertical slice above the slab, flagged by `ChunkSystem` -> `meshChunk(wallCells)` `ChunkPart.wall`; round tunnel casing/lining split at `z = TUNNEL_CENTRE` into `tunnel-casing`/`tunnel-casing-top` and `tunnel-concrete-lining`/`tunnel-concrete-lining-top` all tagged `userData.wall`, with upper casing/lining and upper-wall `wall-light`/`junction-box` fixtures additionally tagged `userData.tunnelTop` so `autoCeiling || hideRoof` hides the top half while keeping the lower cradle; exploded front walls use the same wall rule; Unity mirrors it in `StationWallRules`/`StationWallPart`)/`hideGround`/`hideRoof`/`autoCeiling`, `hideUI`/`cutaway` straight opaque restore, `moduleLevels` using `floorBandOrGround` for `0 m`-based external objects when `1F != 0`, `floors`/`levelBase`/`storeyHeight`-keyed view caches (`LevelSystem` + `ModuleSystem`), Q/E view prewarm; async module rebuilds (`artworkReady`, `ensureCityMap`, `subscribeBlenderExits`) must clear `ctx.levelKey` and run `LevelSystem.applyLevel()` + `SectionSystem.applyClip()` (preserving unchanged modules via `keepIds` when upgrading a subset) instead of calling `ModuleSystem.syncBatches()` directly on freshly built unsliced roots. |
| `SectionSystem` | Cutaway (`section.ts`): one scene-lifetime `THREE.Plane` shared by reference across materials, interactive highlight sheet/hatch/arrow, and `SurfaceObject` traversal (meshes, `LineSegments`, points); dynamic material swaps (`PlateSystem.updateAdScreens`, `CctvMonitorSystem` screen attachment) preserve active clipping planes in parity with Unity's `StationVisibilityPalette.SectionMaterial`. |
| `TrainSystem` | Interpolated consist poses (10-float stride; consecutive snapshots `entry.missed === 1` copy `entry.from.copy(entry.to)` matching `CrowdSystem`'s `prev = cur` so approaching/departing trains stay locked 1:1 with cabin riders without compounding render-frame lag, while duplicate `resumeSnapshotPending` copies preserve the frozen span; `SceneRenderer.setPlaying` passes a shared `now` to `CrowdSystem` and `TrainSystem` so pausing snaps active consists to `alpha(now)`, `updateTrains` interpolates hidden off-storey active consists and runs before `CctvMonitorSystem.update`, and `CrowdSystem.renderAgents` clamps `alpha` to `[0, 1]`), per-bank door easing, platform-aligned PSD opening, flashing train doorway warning beacons (`doorWarningLights.ts`: `evaluateDoorWarningLights`, interior `cabButtonAmber`/`cabEmergencyRed` + per-bank exterior doorway lamps on `blenderTrains.ts` and `TrainModel.ts`) and per-platform independent flashing PSD warning lamps on both full-height (overhead oval) and half-height (twin jamb-mounted chamfered rectangular plastic housings via `HalfPsdWarningLight.ts`) screens (`PsdModel.ts` `2 mm` running clearance + inset moving glass + `PsdMechanics.ts` chamfered track-side hardware + `batchStaticModule.ts` `'platform-edge'` static batching preserving `userData.doors` and `userData.psdIndicator`, skipping cross-platform `canonicalUntexturedMaterialKey` in `equipmentBatches.ts`, `2.5 Hz` amber opening / `3.33 Hz` urgent `1.8 s` pre-close + `3.0 s` closing flash, pausing when simulation pauses), parked fleet cache (≤ 8 consists, idle-prepared via `trainPreparation.ts` awaiting async `preloadBlenderTrainsForStocks` before assembling parked consists so throwaway procedural builds are avoided), lazy active-tier Blender 5.3 Draco GLB assembly (`blenderTrains.ts` loading Z-up material-merged packs from `game/public/trains/{high,balanced,low}/` + `game/public/draco/`, plus `blenderExits.ts` loading all 30 Z-up Draco exit canopies from `game/public/exits/` with default `CanvasTexture` `flipY = true` on live header/Nanjing portal signs, sharing cached template `BufferGeometry` via `sharedGeometry = true`, skipping CPU `batchTrainStatic`/`batchTrainTransparent` merges, hot-swapping at most 1 consist/frame, tier unload on `switchGraphicsQuality`, and synchronous procedural `TrainModel` fallback in headless Node tests / 1-car consists), cross-group static batching (`batchTrainStatic` for procedural consists), live livery + Type B accent recolouring (`deriveCabAccentColour`), and live cab driver inspection (`visitDrivers`/`inspectDriver` over `TrainDriverRun`). |
| `LiftSystem` | Interpolated elevator cabins (7-float stride), aligned landing/cabin door easing, `animateLift` secondary hoistway/display rig (`LiftDetail.ts`), `liftPickMeshes`, `setWalkLiftOverride` (live player-operated cabin/door sync in Walk Mode even when paused), and sim-clock escalator step-band rolling (`rollEscalator`). |
| `CrowdSystem` | Dual-tier distance-LOD GPU-skinned modular Unity anime passengers (`humanLod.ts`: `0.036/0.044` screen-height hysteresis ≈ `47–57 m` at 45° FOV, ghosted non-active storeys forced to `Low`, far-bag culling, CCTV `auxCapture` isolation; active tier `outfits`/`hairs`/`bags` + `Low` `farAgents`/`farAgentHairs` on `High`/`Balanced` over `game/public/anime-crowd/` packs + `clips.bin`, single-pool on `Low`; reloaded/disposed on tier switch; smooth walking yaw damping via `yawInit` + `exp(-dt * 11)` and `0.22 m/rad` pivot-step gait advance on in-place turns; escalator rides encode `left`/`down`/`wide` flags + smooth grip weight in `passengerActivity.w` `32..39.99` so `animeCrowdMaterial.ts` `alignRail()` compensates each passenger's `(sx, sy, sz)` instance scale from shoulder to hand without triggering payment wrist props), `StationStaffView` (modular anime `body + hair` staff with matching `near`/`far` distance LOD + 12 city uniform sheets + `uStaffWorkTime`), anime train drivers, screen-space `pickPerson` (passengers, staff, and live train drivers with cutaway clipping and camera-space depth occlusion), eye-view tracking, turnstile wings, swing doors, sink water, LOS/zone overlays (heat map filtered by `densityLevelVisible` and synced from `LevelSystem.applyLevel` via `applyDensityLevel` so hidden floors, `显示其他层` off, `隐藏地面`, and cutaway clipping stay exact), and shared floor route ribbon (`routeLine.ts` + `renderStaffSelection`). |
| `RoadTrafficSystem` | Bounded instanced ambient road vehicles across 6 variants (High/Low + depth prepass) and live Chinese vehicle/pedestrian traffic-light lenses, 1 Hz `绿闪` blinks, and colour-matched 2-digit LED countdowns across intersection cantilevers, paired crosswalk poles, and standalone placed `traffic-light` modules driven by simulation time; follows per-road root visibility (`hideGround` hides only `z = 0` roads and traffic, keeping underground and elevated roads visible). |
| `PlateSystem` | Retains and repaints canvas textures for TV station boards (`tvPlates`), wayfinding signs (`signPlates`), calligraphy/line-map faces (`decorPlates`), cycling TV ad windows, and live rail signals. |
| `ClockSystem` | Sweeps analogue `ClockRig` hands and digital clock displays from interpolated simulation time (both placed clocks and active hover ghosts); snaps on seek jumps > 60 s. |
| `GridSystem` | Single-quad analytically anti-aliased procedural editing grid (`createGridMaterial`, 1 m minor / 5 m major box-filtered `dFdx`/`dFdy` + Nyquist and grazing-angle fade, rotated around the `(0, 0)` tile corner by `uAxis`) translated vertically on Q/E (rebuilt only on horizontal bound changes) and cell cursor ring (accepting optional `selected` partial-patch cells for split-wall highlighting); hidden with `hideUI`. |
| `CameraSystem` | Perspective (`DEFAULT_FOV = 45°`, 30°–120°, `minDistance = 2`, `maxDistance = 400`) and orthographic (`orthoZoom` `0.03`–`16`) cameras, OrbitControls (middle orbit, wheel/pinch zoom, visible-span WASD + edge pan with inverse zoom-in scaling capped at `30 m/s` normal / `60 m/s` Shift / `10 m/s` Alt, `PAN_UP`/`PAN_DOWN` vertical pan), eye view, Walk Mode first-person camera (`beginWalkView` 0.85 s 2-stage Google Maps parabolic Bezier dive with look-down→horizon roll-up and FOV bloom to 75°, `near = 0.05`, `setWalkPose`, `endWalkView` / `tickWalkExitSwoop` 0.52 s reverse pull-out arc, `pickWalkPoint`), and shared per-event raycasting. |
| `SkySystem` | Procedural 512² Z-up cloud `CubeTexture` active during `hideUI`, with a 05:00–07:00 dawn / 17:00–19:00 dusk intensity curve and matching horizon fog; `CityBlocks` hashes `stationFrontage` via `frontageSignature` to skip exterior apron/prop teardown on interior/underground edits, and `FrontageProps` steps exterior backdrop props down one geometry tier (`High → Balanced`, `Balanced → Low`) without altering in-station models; `SceneRenderer` gates night lighting strictly to `hideUI` (`!standalonePresentation && ctx.hideUI ? daylight : 1`), keeping normal editing at full daytime brightness. |
| `RoomNightLights` | Floor-agnostic night lighting: ceiling `light` fixtures (including rotated `cfg.axis` fixtures via `moduleOrigin`) are rasterized into a shared 2×2 tiled RGBA `DataTexture` light field (`roomNightField.ts`, up to 16 physical ceiling planes, `ROOM_NIGHT_FIELD_GAIN = 0.78`, soft-capped with zero indoor/outdoor detection, injected via `THREE.Material.prototype.onBeforeCompile` + relief/stainless hooks for both opaque and transparent `MeshStandardMaterial`s including glass balustrades/fences), paired with bounded wall-spotlight (`wallPool`) and street-lamp (`streetPool`) pools; active only in `hideUI` night mode and detached in daytime/editing. |
| `CctvMonitorSystem` | Maps placed `monitor-wall` (3×4) and `monitor-ceiling` (1×1) screens to real station `cctv` viewpoints via `sim/monitors.ts` (`monitor-cctv-screen` quad excluded from `EquipmentBatches` via `userData.monitorScreen`), hiding `monitor-view-*` / `low-planar-artwork` when ≥ 1 CCTV exists (setting `root.userData.cctvMode` and syncing only changed monitor roots via `ModuleSystem.syncChangedEquipmentRoots` local delta rather than `batches.invalidateViews()`; `MonitorModel` also falls back to `wall ? 3 : 1` when `mod.w` is omitted); runs fully asynchronously via a debounced background Web Worker (`cctvWorker.ts` for off-thread `assignMonitorCctvsFromInputs`, linear→sRGB LUT pixel grading, scanlines/vignette, and `OffscreenCanvas` HUD compositing into `ImageBitmap`), WebGL2 async PBO readbacks (`PIXEL_PACK_BUFFER` + 0-timeout `fenceSync`), edit-cooldown gating (`220 ms`), and 1-tile/frame frustum/42 m gated captures using a lightweight local storey/radius override (never calling `LevelSystem.applyLevel()` or mutating `ctx.hideUI`). |

## Picking, Snapping & Preview Isolation

* **One pick per pointer event**: `CameraSystem.withPointerPick` caches a single
  raycast per event across tool queries, traversing independent visible roots once with
  `BATCH_SOURCE_LAYER` (layer 31) temporarily enabled, rejecting hits with any
  invisible ancestor (`visibleThroughParents`), and filtering out non-finite
  `hit.distance` intersections (re-sorting if any are dropped) so a malformed transform
  cannot poison Three.js's hit sort order (`CalligraphyModel` also defaults omitted/non-positive
  `mod.w` to `1` cell). Instanced paving resolves `hit.instanceId` through
  `userData.surfaceModuleIds`.
* **Surface & grid snapping**: `pickCells` (`pickCell.ts`) samples the hit block 0.02 m
  inside the surface and snaps only the outward placement step via
  `faceAxis`/`faceStep`. `pickPlacement` prioritizes the nearest visible object surface
  over terrain behind it. On grade (`z = 0`) with `hideGround` off, `CameraSystem.pick`'s
  work-plane fallback treats untouched virtual street (`virtualSolidAt`) outside the
  materialized `GROUND_MARGIN` slab as `solid: true` with `place: [x, y, 1]` so block/wall
  adds build anywhere on the grid and grow the street slab while dug holes refill at
  `z = 0`. `facingFrom` (`pickFacing.ts`) negates
  `Camera.getWorldDirection` to return the piece-to-eye vector;
  `SceneRenderer.onCameraAim` re-aims wall ghosts when orbiting without pointer motion.
* **Preview isolation**: Hover, drag, fence, roof, and move previews run solely in
  `GhostSystem` using `ModulePreviewDocument` and `modelNeighbours` overlays. Previews
  never mutate `StationData`, history, worker graphs, or live equipment batches (moving
  and adjacent fence roots mask only affected buckets via
  `EquipmentBatches.setHiddenModules`, and outdoor surface replacement previews cut out
  replaced tiles via `SurfaceBatches.setHiddenIds` / `StaticInstances.setHiddenIndices`
  while keeping `StaticInstances.raycast` against committed transforms so flat grass/paving
  previews are never occluded by raised sidewalks).

## Procedural Models, Meshing & Signage

- `BenchModel.ts` builds the four public seating styles from formed panels, rounded slats,
  and separate fasteners and joints. Perforated backs have through-holes. Use the common
  stainless preset and the shared wood and vinyl maps from `BenchFinishes.ts`. Keep narrow
  and wide linked seats the same width, with seat centres from `sim/benches.ts`. Low detail
  keeps the seat, back, and supports. Refresh the affected palette thumbnails and re-export the
  Unity prefabs through the [Unity assets skill](../metro-unity-assets/SKILL.md#reference-fixture-walkthroughs-prove-benchps1).
- Keep vending cabinet access seams as openings in continuous side sheets with recessed
  inserts. Verify the skin, insert, and backing at distinct depths on both sides.
  In `VendingArtwork.ts`, share millimetre dimensions between each printed face and
  its canvas, and use uniform drawing scale so lettering and icons retain their shape.
  Use the shared shelf stock builder for products. After machine changes, regenerate
  menu thumbnails, re-export the display GLBs, and rebake their Unity rigid LODs.
- Night-lit equipment materials (`PieceBuilder.ts`, `ClockModel.ts`, `ShelfModel.ts`, `ConvenienceStock.ts`, `IceCreamFreezer.ts`, `HotFoodCounter.ts`, `DisplayShelves.ts`, `ExtinguisherArt.ts`): analogue clock dials use backlit `mats.clockDial`, powered retail coolers/counters/displays use `retailCold*`/`retailWarm*` backlit stock/strip materials (unpowered shelves stay non-emissive), and printed labels on bins and fire extinguishers (`binLabels`, `fireLabels`, `fireStationLabels`, `compactLabels`) use lit `MeshStandardMaterial` so they never self-emit in the dark.
  The Web model tests and `ReviewDisplay` verify physical face and texture aspect ratios.

- `aggregateFinish.ts` generates seamless concrete and granite at 512 texels per metre over a four-metre repeat. `chunkMesher.ts` projects metre UVs by dominant normal and subtracts whole texture periods so cached pavement can move across chunks without shifting the grain. Stair treads, risers, and landings use their geometry dimensions in metres.
* **Models** (`render/models.ts` → `models/PieceBuilder.ts` + `models/pieces/*`): Every
  piece builder is a self-contained file producing procedural geometry (9 tree & shrub
  variants load offline EZ-Tree JSONs and 6 alpha-cutout leaf PNGs from `assets/trees/`
  via `sim/trees.ts`, storing shared materials on `ModelMaterials.treeVariantBark` /
  `treeVariantLeaves` so `GhostSystem.sceneOwns` never disposes them on preview clear,
  preloading leaf textures via `preloadTreeLeafTextures` in `SceneRenderer.artworkReady`
  and `moduleThumbnails.ts`, and scaling `alphaTest` by `opacity` in `ghostMaterial`;
  sidewalks support 10 paving variants via `sim/outdoorSurfaces.ts` plus a `Tab`-toggled
  raised (`凸起`, 0.10 m) vs flush/material-like (`平铺`, 4 mm, `cfg.flat: true`,
  0 m `outdoorSurfaceLift`, `SlabThicknessArt` icon) option;
  tactile paving supports 3 colours — default grey-green `#505b4b`, yellow `#e5b822`,
  and matte concrete grey `#b6babd` — via `cfg.colour` and a `Tab`-cycled swatch tile;
  tracks support ballasted `有砟` vs concrete `无砟` beds via `BallastTrackModel.ts`,
  while `TrackModel.ts` (`applyTrackConcreteSurface`, `bridgeSideCoverage`),
  `BridgeEdgeConcrete.ts`, and `moduleDependencies.ts` (`dependsOnCells`) project
  document-metre UVs and `0.6` bottom-face AO matching `chunkMesher.ts` onto
  track concrete (`track-bed`, `bridge-deck`, `bridge-edge-concrete`,
  `track-trench-wall`, centre slab), trim bridge-deck side overhangs against
  adjacent solid `z - 1` blocks (raising railing shoulder bottoms to `z = 0`),
  and rebuild affected bridge tracks on adjacent `z - 1` cell edits;
  `RoadModel.ts` + `RoadSurfaceTextures.ts` + `RoadArrowMarking.ts` render `sim/roadDetails.ts`
  plans (including $C^1$ smoothstep/Bézier `bendJoints`, unequal-width `taperJoints`, and
  slab-clipped `curbSegments`/`edgeSegments`) with 7 shared procedural textures (`RoadMaterialKit`, WeakMap-cached per
  `ModelMaterials` so per-road disposal never frees shared maps), opaque wheel-track wear,
  CJJ 36 concrete/asphalt patches, hollow `worldTopFrame`/`ring` tar seam cutouts,
  monotonic `polygonOffset` (`factor: -1`, stepped `units` `-1`..`-15`) across coplanar
  decal layers (preventing distant WebGL 24-bit forward-Z fighting), manholes/handholes,
  storm grates, granite/yellow-black curbs, GB 5768.3 curved arrows, `◇` diamonds,
  auto-populated curbside `StreetLampModel.ts` lamps (`omitModelDetail`, pole & base shifted `-0.30 m` toward local `-Y` to clear centreline roadside fences on shared tiles, paired with `ROAD_STREET_LAMP_SETBACK = 0.75` and `outdoorSurfaceLift`), and
  distant Low LOD omission keeping `road` within its 10-triangle budget;
  multi-run `StairModel` landings query `stairLandingJoins` per platform independently to drop
  separating railings across exact-height aligned spans, bridge the `STAIR_RAIL_PROUD` slab gap
  flush to the grid seam (full and partial overlaps), and extend perpendicular outer rails to the
  seam corner; stair soffits/stringers/landing frames and escalator trusses/undercrofts use the
  deterministic seamless 256² satin-brushed dark architectural steel finish (`RampCladding.ts`
  `mats.rampCladding` + `applyMetricCladdingUVs`) paired with subtle recessed panel seams
  (`stairFlightUndersideDetails` / `stairLandingUndersideDetails` in `StairDetails.ts`,
  `trussUndersideSeamsGeometry` / `undercroftSeamsGeometry` in `RampBandSurfaces.ts`, all
  `omitModelDetail` to preserve Low-LOD budgets), and stair flights terminate stringers and
  soffits vertically at both `inner` and `inner + stairRun` with 1 mm-inset `stair-end-cap`
  bulkheads sealing the top and bottom soffit-to-step cavities across all detail tiers;
  `SinkModel.ts` builds a cantilevered `1.000 × 0.580 × 0.476 m` floating Nero Marquina black-marble
  vanity slab (`blackMarbleMaterial` in `RestroomFixtures.ts`, WeakMap-cached seamless 512² vein
  `CanvasTexture`) with flush side returns, recessed oval white porcelain basin, and
  `createCommonStainless('chrome')` sensor faucet (`placeLocalWithEdgeInset(..., -0.21, ...)`) so
  adjacent sinks butt seamlessly into one unbroken counter; `CubicleModel.ts` attaches an outward
  `local -y` door-direction `preview-direction-arrow` (`buildCubicleDoorDirectionArrow`, reused by
  `ModuleSystem.createDirectionArrowOverlay` for hover/selection) to both stall and standalone
  toilet previews; `CctvModel.ts` attaches a `scale = 0.65` outward `local -y`
  `preview-direction-arrow` (`buildCctvDirectionArrow`, preview-only, green/red tint) to bullet
  (`枪机`) camera previews while omitting it on `ptz`, `dome`, `post`, and placed cameras; `GateModel.ts` attaches a bright green (`#48e08a`, `#ff4b42` when blocked)
  passage-lane `preview-direction-arrow` (`buildGateDirectionArrow`, centered at local `x = 0.15,
  z = 0.92`, pointing `+y` for `dir: 'in'` and `-y` for `dir: 'out'`, reused by
  `ModuleSystem.createDirectionArrowOverlay` for hover/selection) on one-way lane turnstiles only
  (omitted for `both` and `fence`); `MirrorModel.ts` builds `1×1..4×4 m`
  wall-hanging mirrors (`sim/mirrors.ts`, flush `-y` wall mount, slim 12 mm brushed-metal bezel,
  WeakMap-cached silvered sheen map, `surfaceModelDetail` Low);
  `DisplayFrameHardware.ts` provides shared material-bucketed industrial frame, pole-mount,
  and structural detailing (`screw`, `seam`, `louverBank`, `accessHatch`, `camLock`,
  `cableGland`, `nameplate`, `frameBezelWithMiters`, `ceilingMountHardware`) tagged with
  `omitModelDetail` (preserving Low-LOD budgets) across TVs, billboards, line maps
  (wall & stand via four edge-anchored hardware groups plus stand plinth hardware),
  monitors, digital/analogue clocks, hanging signs (with 12-city rod styling), info booth canopies (`BoothModel.ts`), pole-mounted CCTVs, hangers,
  pillars, roofs, and bridge/standalone noise barriers and railings (end-cap posts inset
  `4 mm` from `minX`/`maxX` so clamped collars wrap proudly without coplanar overlap),
  while `resolveCeilingMount` bolts hanger-mounted fixtures to the crossbar underside
  (`barTop - HANGER_BAR_DEPTH` = `3.8 / 2.8 m`, backed by `±0.536 m` bolted end-caps whose
  side flange rails stop at `barLeft`/`barRight`) and ceiling-mounted plates/housings/rods
  inset their top face by `CEILING_MOUNT_CLEARANCE` (`3 mm`) below `z = ceiling` so
  `DoubleSide` suspended ceilings never z-fight from above;
  passengers use baked pose/activity atlases from `assets/`). `buildModule` runs
  `preparePrimitiveModelDetail`, `compactEquipmentSheets`, `outdoorSurfaceLift`,
  `hangerLiftFor`, and custom-orientation transforms (`moduleOrigin` / `moduleYaw`,
  skipping extra `axis` rotation when a wall-mounted fixture already received its
  rotated plane via `cfg.wallFace` or `cfg.bracketFace`; `PieceBuilder.ts` un-rotates
  `edgeDecorCurtainOffset` from world delta into local space; curved angled turnouts
  route through `TurnoutModel.ts` and `trainArticulation.ts`).
* **Chunk meshing**: `chunkMesher.ts` + `planFaces.ts` mesh sharp 1 m cubes, rotated
  `plan`/`patches` cells (with exact `uncoveredEdgeIntervals` horizontal side culling,
  `subtractPolygons` vertical cap clipping, zero internal seam faces across same-angle
  and multi-angle joins, oriented AO, and `finishFrame.ts` surface UV alignment),
  half-walls, corners, compound cuts, 45° wedges, platform PSD insets
  (`platformBlockInsets.ts`), and exact partitioned ramp undersides
  (`rampSurfaceMesh.ts`). `ceilingCells.ts` classifies explicit/inferred overhead slabs
  into chunk pass `c` without modifying document cells (blocks < 3 m above storey base
  stay floor geometry).
* **Contact shadows**: Centralized in `ContactShadowManager` (`contactShadowManager.ts`,
  `blobRadius` re-exported from `SceneSystem.ts`, delegated from `ModuleSystem.ts`).
  Floor-standing equipment only (excluding ceiling-hung, wall-mounted, flush decals,
  doorway exits, paving, roads, and `psd-end`), shown on the active storey only unless
  `hideUI` or `cutaway` is on. `captureModelFootprint` captures each model's exact
  build-time local-space top-down XY projection (`contactShadowLocalBounds` /
  `contactShadowFromFoot`) before static compaction/batching merges child meshes across
  all variants, sizes, and rotations (including slim/thick pillars, thin-fixture feet,
  all 12 city guidepost/virtual-exit pylons, and `exit-elevator-bay` exclusion on
  covered head-houses), storing 6-element `[cx, cy, z, hx, hy, yaw]` entries so rotated
  equipment casts accurately aligned contact shadows with tight `0.12 m` padding to
  compact/pillar/furniture footprints and `0.35 m` standard padding to larger/base-only
  projections over the boosted `equipmentBlob` texture in `materials.ts`
  (`contact-shadow-manager.test.mjs`, `equipment-retention.test.mjs`,
  `custom-orientation.test.mjs`).
* **Signage, displays & artwork**:
  * `adArt.ts` decodes `assets/posters/*.webp` before material creation and crops via
    `panelUv.ts`.
  * `pictograms.ts` decodes inline PNGs into `signFace.ts` (5 marks are vector-drawn);
    `calligraphyFace.ts` paints transparent station-name ink while
    `calligraphyFontLoader.ts` lazily fetches bundled SIL OFL `.ttf` faces on demand
    and repaints placed and preview plates via `PlateSystem.repaintCalligraphyStyle` /
    `onCalligraphyFontLoaded`; `lineMapArt.ts` /
    `cityLineMapCache.ts` lazily decode city posters with `lineMapFace.ts` placeholder
    fallback.
  * `stationDisplay.ts` draws the 960×540 TV plate from `tvLineStatus` /
    `nearestTrainService`; `PsdHeader.ts` draws bilingual directional/terminal PSD
    plates; `modelLabels.ts` (`drawModelText`) fits all canvas ink without hardcoded
    English.
  * `artwork.ts` (`bindArtworkTexture`/`repaintArtwork`) updates PSD, exit, floor-mark,
    and guidepost textures in place during presentation-only edits
    (`updatePopulationData`).

## LOD Policy, Batching & Resource Retention

* **Independent 3-tier model policy, `auto` hardware default & loading-screen reload** (`detailPolicy.ts`, `app/graphicsQuality.ts`, `app/hardwareProfile.ts`,
  `tierGeometry.ts`, `gameLoading.ts`): Every model builder (`PieceBuilder` subclasses,
  trains, trees, road vehicles, grass, and baked 3-tier modular anime passengers/staff) constructs
  only the selected tier (`high` | `balanced` | `low`) directly — zero runtime
  simplification from High, zero `lowDetailGeometry` proxies, and zero cross-storey LOD
  step-down. Switching Model Detail invokes `switchModelDetailWithLoading` (`#game-loading`),
  calls `SceneRenderer.switchGraphicsQuality` → `reloadModelsForQuality` to dispose all
  previous tier geometries/batches/caches (including `unloadTreeGeometries`,
  `disposeRoadVehicleGeometries`, `PassengerModel`, `TrainSystem`, `ModuleSystem`, and
  `GhostSystem`), and rebuilds only the new tier while preserving station state, undo
  history, simulation, camera pose, and active floor.
* **Direct tier primitives (`tierGeometry.ts`)**: `withModelDetail(detail, fn)` scopes
  `currentModelDetail()` (with `METRO_MODEL_DETAIL` env fallback for headless Unity
  exporters); helpers `tierPanelGeometry`, `tierBeamGeometry`, `tierRodGeometry`,
  `tierCylinderGeometry`, `tierSegments`, and `planarArtworkDetail.ts` keep High geometry
  unchanged while emitting compact Balanced and Low geometry directly (previews and picking
  use the active tier directly).
* **Batching & `PanelAtlas`**: `batchStaticModule`/`batchStaticParts` merge opaque
  siblings per module (including `tunnel-fixture`); `EquipmentBatches` batches across
  modules (including `tunnel-fixture`) in 16 / 32 / 64 / 256 m spatial buckets with a
  4-view cache (`EQUIPMENT_VIEW_CACHE_SIZE = 4`, capped to `1` resident view with
  immediate eviction disposal on dense `high` stations `>= 20,000` modules;
  `SceneRenderer.prepareBuildViews` prewarms Q/E neighbours non-blockingly one storey
  per frame via `stepBuildViewsPrewarm()` and skips prewarm across all tiers on dense
  stations `>= 20,000` modules)
  while keeping original picking meshes on layer 31; `SurfaceBatches` instances paving in
  64 m buckets; `PanelAtlas` packs full-resolution canvas panels onto 2048² pages with
  2 px gutters, using CPU-backed `DataTexture` live pages (`userData.livePanel = true` on
  TVs, shared digital `clockDisplay`, and countdown clocks; ≤ 1 changed live panel
  uploaded per frame via `copyTextureToTexture`).
* **Resource ownership**: `MaterialSet.retain(finishesInUse(data))` drops unused custom
  finish canvases; `ownedMats` / `previewOwnedMats` free builder-minted materials while
  `PlateSystem.ownsTexture` protects retained plates; `BatchedMesh.dispose()` owns its
  internal buffers, whereas `InstancedMesh` requires both `geometry.dispose()` and
  `mesh.dispose()`.

## Exploded Presentation & Spatial Audio

* **Standalone exploded view** (`explodedView.ts`, `explodedLayout.ts`,
  `explodedRamps.ts`, `explodedConnections.ts`, `explodedPassengers.ts`): Read-only
  disposable presentation (`setStandalonePresentation`). Packs trays along cardinal or
  upward/sideways diagonals (`[preferred, alt, [1, 1], [-1, 1]]` — never anti-camera
  `[1, -1]`) over full retained cell + rotated `plan`/`patches` AABB + structural module
  (including tracks and round tunnels) footprints, with `axisStep`-aware infill/cap-room/front-wall
  classification, `buildPlanIndex`-backed `splitFrontWalls` for rotated walls, `orientedModulePoint`
  dashed vertical cut guides (strict interior `z > minZ + 1 && z < maxZ + 1` crossing so 1 m
  boundary steps emit no phantom guides), and `orientedModulePoint` ramp passenger support;
  bakes floor trays once with physical triangle clipping at storey planes, translates tray
  `Group`s only, teleports cross-floor passengers by tray identity, and never edits station
  state or worker data.
* **Spatial audio frames** (`audioScene.ts`, `trainAudioPoints.ts`): Pure Z-up
  architectural acoustics emitted from `SceneRenderer` at ≤ 10 Hz (1×) or ~30 Hz
  (accelerated), silencing immediately on sim pause (`playing: false`). Models 1 m
  voxel DDA concrete occlusion (`>= 0.5 m` blocks sound, including concrete track beds
  and underground tunnel shells), `5 m` stair/escalator diffraction portals, tight
  Walk Mode vs Editor distance profiles, exact physical train emitters (pantograph/motor
  cars, every open door leaf, distributed PA speakers), and RMS multi-emitter mixing
  using ≤ 256 passenger samples, ≤ 64 rendered vehicles, and active live trains.

## Verification Commands

```powershell
npm --prefix game run typecheck
npm --prefix game run build
npm run test:perf
npm run check:render-batching
npm run check:equipment-lod
npm run check:geometry-detail
node tools/bench-passenger-lod.mjs
node tools/check-panel-atlas.mjs
node tools/check-exploded-view.mjs
node tools/check-road-vehicles.mjs
node tools/check-geometry-snapping.mjs
```

## References & Sibling Skills

* [Render module map](references/render-module-map.md) — complete file-by-file ownership
  of `game/src/render/`.
* [Models, snapping & ramp surfaces](references/models-and-snapping.md) — procedural
  model contracts, geometry snapping anchors, exact ramp undersides, and signage/wall
  decor rules.
* [Batching, LODs & lifecycle](references/batching-and-lod.md) — detail policy,
  equipment/train/crowd/vehicle LODs, `EquipmentBatches`, `SurfaceBatches`,
  `PanelAtlas`, level slicing, exploded view, and GPU teardown.
* Sibling skills: [metro-game](../metro-game/SKILL.md) (app/build/saves/city styles),
  [metro-game-sim](../metro-game-sim/SKILL.md) (`sim/` data & rules),
  [metro-game-test](../metro-game-test/SKILL.md) (Node & browser tests),
  [metro-unity-assets](../metro-unity-assets/SKILL.md) (Unity GLB/finish asset parity),
  [metro-model](../metro-model/SKILL.md) (passenger bake pipeline), and
  [shared performance reference](../metro-repo/references/performance.md).
