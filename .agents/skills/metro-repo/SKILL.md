---
name: metro-repo
description: Entry point and router for the Station Designer repo — top-level layout, root npm commands, bilingual i18n, shared branding, Cloudflare Workers deploys, performance workflow, and tools/ index. Use for repo-wide work or to route into the 17 domain skills covering game/, unity/, steam/, model/, blender/, web/, stats/, video/, and wasm/.
---

# Station Designer — Repo Entry Point

Station Designer is a 3D metro-station building sandbox (1 block = 1 m, 5 m
storey profile, procedural models, rolling stock, real passenger flow) with a
React 19 + Three.js + Web Worker web app (`game/`), a Unity 6 URP Windows
desktop port (`unity/`), a bilingual concept-art site (`web/`), an anime-people
web lab and sound studio (`model/`), an anonymous stats/feedback Worker
(`stats/`), and a demo-video pipeline (`video/`).

**Load the domain skill that owns the area you are changing.**

## Skill Routing

| Skill | Scope |
| --- | --- |
| [metro-game](../metro-game/SKILL.md) | `game/` architecture & dependency rule, `build/`, `persistence/` saves, shipped demos, `data/`, `assets/`, `app/` shell/tools/city styles/audio, `game/worker/` |
| [metro-game-sim](../metro-game-sim/SKILL.md) | Pure simulation (`game/src/sim/`): 5 m grid, walking graph, sparse hierarchical routing, trains/headway/rails, vertical circulation, gates/exits, demand, road traffic |
| [metro-game-render](../metro-game-render/SKILL.md) | Three.js renderer (`game/src/render/`): `SceneRenderer`, scene systems, procedural models, snapping/picking, LODs, batching, `PanelAtlas`, signage, materials, exploded view |
| [metro-game-test](../metro-game-test/SKILL.md) | `game/test/` Node test suite (`npm run test:game`, `test:perf`) and headless Chrome verification scripts (`tools/check-*.mjs`) |
| [metro-unity](../metro-unity/SKILL.md) | Unity 6 URP C# runtime (`unity/Assets/StationDesigner/`), assemblies, finish/fixture/glass reflections & glazing, live Editor (`metro-editor.ps1`), isolated batches (`metro-unity.ps1`), EditMode/PlayMode tests, `tools/unity-parity/` |
| [metro-unity-ui](../metro-unity-ui/SKILL.md) | Shared React/Unity desktop UI shell (`game/src/unity-ui/`), Bridge v2, WebView2 (`tools/unity-editor-ui/`), Windows IME, Windows `.exe`/MSIX packaging (`tools/unity-desktop/`, `tools/unity-windows-bundle/`), `unity/tests/` |
| [metro-unity-steam](../metro-unity-steam/SKILL.md) | Steam Windows x64 release (`steam/`, `tools/unity-desktop/{pack-windows-steam,deploy-steam}.mjs`), Steamworks SDK 1.65 flat C ABI (`StationSteamHost`), Steam Overlay input pause, Steam Auto-Cloud & SteamCMD uploads |
| [metro-unity-assets](../metro-unity-assets/SKILL.md) | Three.js/model → Unity URP asset pipeline (`tools/unity-assets/`, `unity/asset-recipes/`), finishes & glazing textures, glTFast proofs, independent 4-tier model prefab builds (`Resources/ModelTiers/{Ultra,High,Balanced,Low}/`, lossless `Ultra` never auto-selected), procedural anime people library (`Resources/AnimePeople/`) |
| [metro-studio](../metro-studio/SKILL.md) | `model/` standalone Studio web app (`trains.html` default — lighting/shadows/PSD/Station Run/4-LOD defaulting to `Ultra`, `anime-people.html`, `sounds.html`), shared bilingual i18n/audio chrome, `Space` pause/resume & `#controls-hint`, `build:studio` / `sync:studio:r2` / `deploy:studio` Worker + R2 |
| [metro-model](../metro-model/SKILL.md) | `model/` anime-people runtime library & baking pipelines: `npm run sync:anime-people` (Unity → `model/` + `game/public/anime-crowd/` via `tools/bake-anime-game-pack.mjs`), CLI 4K Unity URP capture, `prepare-game-audio.mjs`, `npm run art:models` |
| [metro-blender-human](../metro-blender-human/SKILL.md) | Blender 5.3 hybrid human model pipeline (`blender/anime-people/`, `tools/blender-anime/`): Phase 1 hairstyles (20) and [staged hair, clothing and hat clearance](../metro-blender-human/SKILL.md#reference-review-and-animated-hair-clearance), Phase 2 outfits (35), [garment seams, seated drape, stair clearance and bag poses](../metro-blender-human/SKILL.md#garment-detail-and-animated-hand-clearance) & 12-city × 7-role staff uniforms (168 variants), Phase 3 polish/upgrades, [studio animation and contact review](../metro-blender-human/SKILL.md#studio-animation-and-contact-review), [in-game contact checks](../metro-blender-human/SKILL.md#in-game-contact-checks), canonical 50-bone mannequin templates, headless `bpy` export/inspection, and live comparison in `:5175/anime-people.html` |
| [metro-blender-trains](../metro-blender-trains/SKILL.md) | Blender 5.3 rolling-stock train modeling pipeline (`blender/trains/`, `tools/blender-trains/`): all 36 train modules (Types A/B/C/D/L × 6 parts + `pantograph` + `collector-shoe` + 4 city marks), grooved passenger doors, recessed non-flat driver doors, [Chinese driver cabs and Type A equipment cabinet](../metro-blender-trains/SKILL.md#3-chinese-metro-driver-cabs), auto-generated `OpenPlus`/`OpenMinus` clips, 4-tier LOD export (`Ultra` lossless + `High`/`Balanced`/`Low`), [1% High car budget](../metro-blender-trains/SKILL.md#high-car-triangle-budget), [lossless triangle cleanup and GLB packing](../metro-blender-trains/SKILL.md#lossless-staged-glb-optimization), Eevee staging gallery (`.preview/blender-trains/index.html`), drop-in clearance checks (`node tools/blender-trains/check-walkthrough.mjs`), web Draco sync and driver seat anchors (`game/src/render/blenderTrains.ts`), and GUID-safe Unity promotion (`unity/asset-recipes/blender-trains-promoted.json`) |
| [metro-blender-exits](../metro-blender-exits/SKILL.md) | Blender 5.3 station exit canopy & head-house pipeline (`blender/exits/`, `tools/blender-exits/`): all 30 exit models across 12 cities (`standard/`, `cities/`, `reference/`), idempotent geometry upgrade (`upgrade_exits.py`: roof-to-eave fit, uncovered rear-railing signage without front frame, drain-grate/guardrail/seam optimization), 3-tier LOD export, GUID-safe Unity promotion (`unity/asset-recipes/blender-exits-promoted.json`), and Web Z-up Draco sync (`game/public/exits/`, `game/src/render/blenderExits.ts`) |
| [metro-web](../metro-web/SKILL.md) | `web/` art site, `worker/` + root `wrangler.jsonc`, bilingual Unity capture sheets (`art/*.svg` and `art/4k/`), original layouts and print exports |
| [metro-stats](../metro-stats/SKILL.md) | `stats/` Cloudflare Worker + D1 anonymous global telemetry & public bug/feature/save-share board, `stats/test/`, `tools/check-stats-reports.mjs` |
| [metro-video](../metro-video/SKILL.md) | `video/` deliverables, `tools/demo-video*` gameplay demo, `tools/studio-video/` 4K Train Studio showcase and `tools/xilang-video/` [Xilang 1× walkthrough](../../../video/xilang.md) (`npm run video:xilang`) |
| [metro-wasm-experiment](../metro-wasm-experiment/SKILL.md) | `game/wasm/` opt-in Rust/WASM A* routing prototype and release-isolation checks |

## What Lives Where

For **Walk Mode drop-in blue ground highlights & shortcut cancellation**, keep Web (`sim/walkMode.ts` `walkableDropHighlightCells` / `walkableDropHighlightRects` / `isWalkDropCameraKey`, `render/scene/systems/GhostSystem.ts` scaled `PlaneGeometry(1, 1)` instances, `app/windows/WalkModeOverlay.tsx`, `app/windows/AppShell.tsx`, `unity-ui/UnityWalkView.tsx` `walk.dropCancel` cleanup & canvas-only drop commit) and Unity (`StationWalkPhysics.cs` `WalkableHighlightCells` / `WalkableHighlightRects`, `StationWalkMode.cs` merged-rect `dropHighlightMesh`) in lockstep: scan flat walkable ground across the entire storey band (`floorBandOrGround` / `StationFloors.BandOrGround`, including raised slabs like `-20 m` inside `-21 m` `B4` and modules placed onto `z = 0` virtual ground), exclude non-ground wall blocks and `< 2 m` headroom, precompute `z = 0` ground holes + dense per-`z` `Uint8Array`/`byte[]` bitmaps, greedily merge contiguous cells per elevation plane into non-overlapping rects cached per band on `WalkWorld`, and cancel drop-in on re-clicking the Walk tile or pressing any non-camera shortcut key. Verify with `node --test game/test/walk-mode.test.mjs`, `node tools/bench-walk-highlight.mjs --assert`, and Unity `StationWalkModeTests`.

For **billboard ad posters** (`game/src/assets/posters/*.webp`, `74` total:
`33` landscape `512×288`, `37` portrait `288×512`, `4` square `384×384`, indexed
by `game/src/sim/posterCatalogue.ts`), keep commercial ads strictly on
**parody/fake brands** (e.g., `WcBurger`/`麦波堡`/`金圆门`, `CFC`/`肯快炸`,
`FizzPop`/`爽口气泡`, `StarCola`/`星际可乐`, `Frosty`/`霜柠`, `SunBurst`/`橘光`,
`moose coffee`/`鹿鸣咖啡`, `CHATEA`/`云岭茶坊`, `集市购`, `喵铺`, `快达`, `邻选`,
`饱了吗`, `快付通`, `必圆客`, `REDTOM`/`红果酱`, `米星`, `远航EV`, `蔚风`, `越途`,
`极驰`, `云雀`, `星图导航`, `雷霆互娱`, `清凉茶`, `金罐凉饮`, `活力宝`, `果醋一号`,
`老街沙士`, `南粤沙示`, `岭南冰糕`, `海岛牌`, `气泡林`, `脆片王`, `南超`) with
no real commercial logos, scannable QR codes, or third-party game/anime IP
characters (`67` commercial parody posters + `7` civic/public posters). Keep
existing poster slugs unchanged when replacing artwork so saved stations in
`game/src/data/*.json` and Unity `.meta` GUIDs stay valid; re-encode WebPs via
`tools/prep-posters.py` (quality `76`, method `6`), sync Unity PNGs +
`posters.json` via `node tools/unity-assets/export-posters.mjs`, and verify with
`node --test game/test/billboard.test.mjs` and
`node --test unity/tests/asset-meta.test.mjs`.

For **in-game anime passengers and staff**, use [Unity animation contacts](../metro-unity/SKILL.md#anime-animation-contacts)
for walking speed, hands, station fixtures, stairs, exploded-view tray offsets
(`PassengerPose.PresentationOffset{X,Y,Z}` + `AnimeContact.Resolve` keeping
escalator/stair riders anchored to their owning shifted tray and teleporting
cleanly across storeys in parity with Web `explodedPoses` / `ExplodedLayout` /
`CrowdSystem.teleportBetweenStoreys`), and the motion review reel.
For skeleton, garment or skinning changes, use the [runtime baker](../metro-unity-assets/SKILL.md#anime-people-runtime-library-metro-build_anime_people)
and run `npm run sync:anime-people` ([metro-model](../metro-model/SKILL.md), [PASSENGERS.md](../../../game/src/assets/PASSENGERS.md))
to export Unity `anime-passengers` into both `model/public/anime-people/` (`:5175/anime-people.html`)
and `game/public/anime-crowd/` (`:5174/`, 3 independent `High`/`Balanced`/`Low` LOD mesh packs `< 14 MiB` + `clips.bin` + 4×4 PNG sheets).
For **non-blocking turnstile queueing and passage clearance**, use `game/src/sim/gateQueue.ts` and `World.ts` ([metro-game-sim](../metro-game-sim/SKILL.md)): spaced slots (`0.88 m > PERSONAL_SPACE`) with organic stagger, solid cabinet envelopes, `+0.15 m` channel-centre passage steering, opposing exit-runway clearance on two-way gates, neighbouring-gate corridor exclusion for queue fan-out, axis-only walk edges on two-way gates (`sim/station.ts`, Unity `StationWalkGraphBuilder.AlongGateDirection`), and served-waiter mouth alignment in `World.stepWalk` so fanned-out waiters never wedge into adjacent gate cabinets.
For **wide escalator landings, sloped ramp balustrades, stair spreading/passing, floor-standing glass barriers, platform boarding flush, and 0% step-free spawns**, keep Web (`sim/escalators.ts` `escalatorWallWidth`, `sim/station.ts` per-floor `2.2 m` sloped `rampWalls` + `glassWalls` + paired stair `pair`/`lastRideTime`, `sim/decorInert.ts`, `sim/walkingSpace.ts` barrier-clear `platformWaitingNodes`, `sim/constants.ts` `STAIR_RATE_UP = 75/60` / `STAIR_RATE_DOWN = 90/60`, `sim/world/World.ts` one-way full-width / bidirectional keep-right stair lanes with deterministic per-rider jitter + `closeDoors` final-tick `stepDoorServer` flush + open-door full-queue advance & ramp/glass detour, `sim/agents.ts` `chance(0)` step-free) and Unity (`StationWalkGraphBuilder.cs`, `StationWalkGraphWorkspace.cs` `RideColumns` on both straight and multi-flight stairs, `StationSimulationSession.cs`, `StationLoadCoordinator.cs`, `StationServiceRuntime.cs` `StepDoor` flush & non-orphaning `CloseDoors` requeue + `StepDoorQueue` full-stream advance & detour + paired `StairRideColumn`) in lockstep; verify with `game/test/ramp-passengers.test.mjs`, `game/test/train-cabin.test.mjs`, `game/test/gates.test.mjs`, `game/test/wayfinding.test.mjs`, Unity `StationSimParityTests`, `crowd-routing-oracle.json`, and `station-clock-oracle.json`.
For **PSD-adjacent walking discouragement and axis-aligned sparse crowd spreading**, keep Web (`sim/station.ts` `PSD_EDGE_ALONG_COST = 2.0` / `PSD_EDGE_TOUCH_COST = 1.25`, `sim/sparseGraph.ts` edge-averaged `walkMsPerM`, `sim/sparseConstants.ts` `SPARSE_DENSITY_DIRECT_MS = 750` / `CAP = 3000` / `SPARSE_CLAIM_PENALTY_MS = 800` / `CAP = 1600`) and Unity (`StationWalkGraphBuilder.cs`, `StationWalkGraphWorkspace.cs`, `StationSparseTopology.cs`, `StationSparsePolicy.cs`) in lockstep so passengers step off the PSD row (including 1-tile sector-boundary slivers) and fan out across open platform lanes without banning narrow 1 m platforms; verify with `game/test/sparse-routing.test.mjs`, `crowd-routing-oracle.json`, and `station-clock-oracle.json`.
For **PSD and ground exit triangle reduction**, use the
[geometry counts and screenshot procedure](references/performance.md#psd-and-ground-exit-geometry).
Run `node tools/capture-psd-exits.mjs` from the root for the matched High-detail
before/after report in `.preview/perf/psd-exits/index.html`. Inspect both sides of
the PSD and check closed, half-open and open poses. Only cull against opaque
geometry that stays rigidly attached throughout travel. Keep moving releases
with their own backing and keep fixed pockets separate. Route exit exports to
[metro-blender-exits](../metro-blender-exits/SKILL.md). Apply
`tools/blender-exits/py/hidden_faces.py` per tier, keeping the independently
scaled threshold separate from the body. Exclude glass, signage and dynamic
concrete pads from coverage tests. Preserve Blender sources and Unity GUIDs.

For **Platform Screen Door (PSD) modeling, chamfered track-side hardware, half-height warning lights, and Train Studio PSD**, keep Web (`PsdModel.ts`, `PsdMechanics.ts`, `HalfPsdWarningLight.ts`, `batchStaticModule.ts`), Train Studio (`model/src/trains/psd.js`, `model/test/train-psd.test.mjs`), and Unity (`OpeningModuleViews.cs`, `PsdMechanics.cs`) in lockstep: omit permanently occluded internal transom/pocket drive machinery, maintain `2 mm` track-side running clearance (`leafClearance = 0.002`) with moving glazing (`psd-door-glass`) and decals inset strictly inside the leaf stiles and horizontal rails so sliding doors never Z-fight fixed jambs or frames, inset the transparent `psd-release-lid` (`mats.glass` / `OpeningColour.PsdGlass`) strictly inside `psd-release-rim`/`psd-release-end` clear of `psd-nose-trim` (within `<= 59 mm` for Type A plug clearance), apply physics-driven 2-step chamfered geometry (`buildChamferedBoxGeometry` / `OpeningBuilder.{ChamferedBox,ChamferedBottomBox,BeveledBox}`) on exposed track-side hardware (`psd-pocket-lid`, `psd-pocket-mask`, `psd-inspection-cover`, `psd-transom-door`, `psd-guide-shoe`, `psd-sill-guide`, `psd-nose-trim`, `psd-release-{lever,rim,end}`, `psd-panic-{bar,bracket}`, `psd-escape-hinge`) on High/Balanced tiers while keeping flush mounting faces and primary structural frames crisp, mount twin separate chamfered rectangular plastic warning light housings (`HalfPsdWarningLight.ts` / `OpeningModuleViews.cs`, `psd-station-light` + `psd-station-light-bezel`) flanking both sides of every half-height doorway flashing via the same `psdIndicatorMat` / `ApplyIndicatorFlash` cadence as full-height PSDs, and batch static `platform-edge` opaque parts in Web `batchStaticModule.ts` while preserving `userData.doors` and `userData.psdIndicator`. Verify with `game/test/door-warning-lights.test.mjs`, `game/test/covered-clearance.test.mjs`, `game/test/module-build.test.mjs`, `model/test/train-psd.test.mjs`, and Unity `OpeningModuleViewTests`.

For Hide UI skies, keep Web `SkyPanorama.ts`, `PanoramaGround.ts`,
`SkySystem.ts` and Unity `StationSkySystem.cs`, `StationSky.shader` aligned.
Use 440 m of camera-forward depth for the sky and the fog endpoint.
Keep the street top at 1 m and leave the padded station window open for excavations.
Web extends the concrete with eight triangles and Unity intersects the sky ray
with grade. Check shallow orthographic views as well as perspective.
CBD, apartments and forest all use 3D meshes with a shared procedural sky.
Retired photos live in `unity/archived-sky-panoramas/` outside Unity Resources.
Keep `ForestTile.ts` and `StationForest.cs` aligned on seeded tree positions,
world-space hills, canopy edges and the road around the station. Build only
the active High, Balanced or Low mesh tier, including the landscaped border.
Release old meshes on detail changes and rebuild forest tiles on bounds changes.
Check matching triangle counts with `game/test/sky.test.mjs` and graphics-enabled
Unity `HideUiPanorama` tests.

For urban scenery, regenerate `SkyPanoramas/CityBlocks.json` with
`node tools/city-blocks.mjs`. Keep Web `CityBlocks.ts` and Unity
`StationCityBlocks.cs` / `StationCityBlocks.shader` aligned. Each 72 m block
includes half the surrounding roads. Detail drops from modelled shopfronts
to shaded windows with fins, then simple distant buildings. Fit the central
columns to the surface bounds and add a corner per side per ring. Keep
the first row of roads and planting visible when hiding near-side towers.

Web `StationFrontage.ts` and Unity `StationFrontage.cs` derive a 14 m
landscaped border from authored surface footprints. Underground extents
still control the ground mesh, independently of the city. A street-level
road can extend only if every cell across its end is exposed. Rebuild on
document changes even when bounds stay fixed. The border and connections
are Hide UI scenery only, excluded from picking, traffic, building and saves.
Check Tanwei's four connections and a road blocked by an excavation.
Open ground and elevated bridge tracks (`z >= 0`, `!tunnel`, not capped by
`bridgeStopper` and clear across their vertical headroom band, allowing
`z = 0` painted ground past ground tracks and ground roads under elevated
bridges) extend seamlessly across the frontage and out to `440 m` into the
backdrop (`emitTrackExtensionParts`/`EmitTrackExtensionParts`, `'Backdrop tracks'`
on the always-visible street group, keyed into `CityBlocks.ts` `layout` and
`StationCityBlocks.cs` `tracksSignature`), merging nearby parallel ground
tracks (`<= 4 m` gap) with level crossings over cross-streets, omitting
overlapping city buildings, trees, lamps, planters, and `FrontageProps` verge
plants (`filterDistrictParts`/`FilterDistrictParts`), and flattening forest
hills/canopy + clearing trees (`6.5 m` margin) in `ForestTile.ts` /
`StationForest.cs`. Verify with `game/test/sky.test.mjs` and Unity
`StationRenderTests.HideUiPanoramaExtendsGroundAndBridgeTracksAndClearsCorridorBuildings`.
For the planted border, pair `FrontageProps.ts` with `StationFrontageProps.cs`.
Use active-tier station trees, bushes and wooden benches along the planted border.
Use station grass blades on High and Balanced and textured turf on Low.
Include the first tree row and undergrowth across the forest road, plus
street trees, grass strips and shop planters across the CBD and apartment roads.
Regenerate city plant placements with `node tools/city-blocks.mjs`. Give each
near street tile independent tree indices. Keep shop meshes shared because
planter shrubs add foliage without changing indices. Web restores the original
indices beyond the 5 m hysteresis band. Unity builds the full planted border
once per layout and tier without a distance cutoff.
Haze all background geometry and close-up backdrop props (frontage/verge/shop
trees, bushes, benches, and grass via cloned materials with `onBeforeCompile` in
Web `CityBlocks.ts`/`FrontageProps.ts` and `StationVisibilityPalette.Backdrop` +
`_BackdropHaze = 1` on `StationFinish.shader`/`StationGrass.shader` in Unity
`StationCityBlocks.cs`/`StationFrontageProps.cs`) using the same station-edge
world-distance ramp from `0%` at `_StationBackdropInner`/`innerBounds`
(`(1 - exp(-outDist * 0.0085)) * lerp(0.55, 1, smoothstep(0, 18, outDist))`
reaching `1` over `0.55..0.96` of the `440 m` depth limit) composed on top of
standard scene fog (`MixFog` in `StationCityBlocks.shader` with `_DepthLimit`
refreshed every `Update` and declared in `Properties`), and tag the frontage
apron slab (`paint = 10` in `StationFrontage.ts`/`StationFrontage.cs`) to feather
its inner `0..5.5 m` smoothly out of the station concrete tone so no seam line
appears at the station boundary.

Check camera height on every panorama update, including frames where time and
style stay fixed. Use Web camera Z against `STREET_TOP` and Unity camera Y
against the sky shader's grade plane (1 m). Below grade hide the generated
streets, frontage, buildings, vegetation and extended pavement together.
Keep the sky visible. Restore the scenery at grade. The selected editor floor
does not determine camera height. Test both perspective and orthographic
cameras above, below and back at grade for CBD, apartments and forest with
`node --test game/test/sky.test.mjs` and Unity's `HideUiPanorama` tests.

Keep shared tree meshes and materials alive when releasing the instances.

For outdoor dusk and night lighting, keep the daylight curve and light levels in sync
between Web (`SkySystem.ts`, `lightRig.ts`) and Unity (`StationSkySystem.cs`,
`StationRenderRig.cs`). Use the simulation clock so scrubbing works while paused.
Unity's `StationBulbLights.cs` uses the existing light pool for both placed and
road-generated street lamps. Aim the spotlights from the optical window toward
the road and respect ground visibility and section cuts. Keep the photo panorama
ground extension in `StationSky.shader` at the virtual street's top surface
(Unity Y = 1 for document grade 0 m). Apply it outside the padded ground window
so excavations remain open and fade it into the panorama haze. Verify with
`game/test/sky.test.mjs`, Unity `StationBulbLightsTests`, and the graphics-enabled
panorama cases in `StationRenderTests`.

For Structure and Rail palette previews and Wall tool shapes, use
[metro-game](../metro-game/SKILL.md), [metro-game-render](../metro-game-render/SKILL.md),
and [metro-unity](../metro-unity/SKILL.md). Bake the 3D tile PNGs with
`tools/render-menu-thumbnails.mjs` and use `MENU_BASE_IDS` to refresh only the
affected base assets. Keep cut-cell merging (`(mask & ~existingMask) !== 0` in
Web `sim/placement.ts` `cutCourseReason` + `build/model/Walls.ts` `addWalls` and
Unity `StationCellEditPlanning.cs` `CutCourseReason`) and partial-overlap ghost
narrowing (`walls.ts` `thinGhost` + `BlockTool.ts`/`WallTool.ts` and Unity
`StationPlacementPreview.PreviewCutShapeForCell`) in sync so perpendicular thin
walls merge into 3-quarter L-corners (and complete full blocks when the 4th
quarter is filled) while fully occupied cuts stay refused. Thin walls and thin
wall corners also expose an Edge/Center (`靠边`/`居中`, `halfWallAlign: 'edge' | 'center'`,
`WallAlignTile` in `AlignTile.tsx`/`ActionRow.tsx`, `Tab` for thin walls, `Shift+Tab`
for thin corners, bridged via `toolAdapter.ts` and `StationCellToolSettings`)
writing tags `half-wall:cx` (`[0, 1] × [0.25, 0.75]`), `half-wall:cy`
(`[0.25, 0.75] × [0, 1]`), and `half-corner:c` (`[0.25, 0.75]²`), with numeric
`shapeInnerFaceInset`/`InnerFaceInset` (`0` / `0.25` / `0.5`), side-aware T-junction
surface flood barriers (`cellFaceSplit`/`CellFaceSplit` + `buildPartitionMap`/`BuildPartitionMap`
for splitting cut shapes, floor-standing `curtain-wall` glass, `door`, and `thick` `pillar`),
and `wallFace` decor snapping across both Web (`types.ts`, `placement.ts`, `Paint.ts`,
`chunkMesher.ts`, `GhostSystem.ts`, `walkMode.ts`) and Unity (`StationFinishEdits.cs`,
`StationEditPlanning.cs`, `StationCellMesher.cs`, `StationPlacementPreview.cs`,
`StationCellTool.cs`, `StationCellNormalization.cs`, `StationZonePlanning.cs`,
`StationZoneMap.cs`, `StationStaffPlanner.cs`, `StationWalkPhysics.cs`); verify with
`wall-cuts.test.mjs`, `wall-face-mount.test.mjs`, and Unity `StationWallAimTests`. Keep `pillar`
material painting (`cfg.finish`, click paint,
right-click erase, `pick` defaulting to `floor.concrete` for thick / `ceil.steel` for
slim, and rendering on both thick and slim shafts with unpainted slim staying
`darkSteel`) in sync across Web (`PaintTool.ts`, `build/model/Paint.ts`,
`PillarModel.ts`) and Unity (`StationPaintTool.cs` `IsPillar`/`PillarId`,
`StationPlacementPreview.ShowFaces`, `StationStructureModuleViews.BuildPillarParts`).
Verify Wall placement, thin-wall merging, and pillar painting with
`wall-cuts.test.mjs`, `column-delete.test.mjs`,
`paint-mode.test.mjs`, and Unity `StationCellPlannerTests` /
`StationStructureBuilderTests` / `StationStructureGeometryTests`.

For **PSD cover panels (`psd-end-cover`, `屏蔽门盖板`, stored as `type: 'psd-end'` with `cfg.variant: 'cover'`)**, keep Web (`app/store/catalog.ts` `moduleLabel`, `sim/psdEnds.ts` `isPsdEndCover`/`isPsdEndCoverAt`/`psdEndCoverRect`, `sim/bracketFaces.ts` `coplanarIntervals`/`snapWallFaceOnRect`/`snapBracketFaceOnRect`/`bracketFaceSupportedOnRect`, `sim/placement.ts` `aimWallMountedFace`/`aimBracketSign`/`wallMountMissing`/`placementColliders` `1e-7` flush tolerance/`equipmentReason` solid-cell & unexcavated `GROUND_Z` collision check, `EquipmentTool.ts`, `MoveController.ts`) and Unity (`StationEditSession.cs` `SelectModule` emitting `"psd-end-cover"`, `unity-ui/main.tsx`, `StationBracketFaces.cs` `IsPsdEndCover`/`FindPsdEndCoverAt`/`PsdEndCoverRect`/`CoplanarIntervals`/`SnapWallFaceOnCover`/`SnapOnCover`/`SupportedOnCover`, `StationWallAim.cs`, `StationEditPlanning.cs` `Validate` solid-cell & `z = 0` street collision check + `CollectColliders` `1e-7` flush tolerance) in lockstep so selected covers display `屏蔽门盖板`, both faces/runs/stacked courses accept wall-mounted attachments and bracket signs via `wallFace`/`bracketFace`, and snapped covers refuse solid blocks, overlapping shaped walls, and unexcavated `z = 0` street; verify with `game/test/psd-end.test.mjs`, `game/test/wall-face-mount.test.mjs`, and Unity `StationWallAimTests`.

For **post hangers (`hanger-post`, 立柱挂架)**, keep Web (`sim/hangers.ts`
`HANGER_POST_LENGTHS = [3, 5, 7]` / `hangerPostLength` / `hangerPostLocalX` /
single-cell `hangerPostCells` / `hangerConflictBoxes`, `sim/placement.ts`
`baseCells`/`blockedLevelCells`/`blockBodiesAt`/`collisionBoxes`/`equipmentReason`,
`build/model/Equipment.ts`, `build/rail.ts`, `app/store/catalog.ts`, `app/tools/PickTool.ts`,
and `HangerModel.ts`) and Unity (`StationHangerPlanning.cs` `PostLength`/`PostLocalX`/
`PostCell`/`ConflictBoxes`, `StationFootprints.cs` `ModuleFloorOk`/`CollisionBoxes`,
`StationEditPlanning.cs`, `StationCellEditPlanning.cs` `EnsureEquipmentOwnersAt`, and
`StationStructureModuleViews.cs` `BuildHangerParts`/`AttachHangerPostShadowFoot`) in
lockstep: `hanger-post` uses odd `3 / 5 / 7 m` spans (mapping short/medium/long `4/6/8`
or `3/5/7`) so the column stands centered on a single block (`Math.floor((w - 1) / 2)`),
while roof hangers (`hanger-roof`) keep `4 / 6 / 8 m`; floor support, track checks,
walking-graph blocking, and solid-block/module/rail conflicts for `hanger-post` measure
only that single post block (post shaft + baseplate), never the overhanging crossbar.
Verify with `game/test/hanger.test.mjs` and Unity `StationHangerTests` /
`StationTrainAndPlatformVisualsTests.PillarAndEquipmentShadowsUseExactBuildTimeTopDownProjection`.

For roads across Web and Unity, use the simulation, renderer, and Unity skills together.
Keep `sim/roadPlacement.ts` (`roadSurfaceReason`) and `StationRoadLayout.SurfaceReason`
aligned so roads can be placed at any height (underground, grade `0 m`, or elevated)
wherever the footprint has a complete solid floor (or unexcavated `z = 0` street) and
4 m of clear headroom (`dz = 1..4`, counting unexcavated `z = 0` virtual street as solid
for `z = -4..-1`). Scope `hideGround`/`HideGround` to `z = 0` roads and their traffic
(`ModuleSystem.ts`, `LevelSystem.ts`, `RoadTrafficSystem.ts`; Unity `StationSectionView`
and `RoadVehicleViews`) so underground and elevated roads stay visible when hiding grade
ground. Keep Unity's road preview (`StationRoadView.ShowPreview`, `StationRoadTool.Hover`,
`StationRoadEdits` `SurfaceValid`, and `StationPointerRouter`) in parity with Web's
translucent blue/red tinted asphalt deck, curbs, lane dashes/arrows, and cyan/gold node
rings. Auto-generated roadside fixtures (street lamps `lamp:<sideIdx>:<bucket>`,
vehicle signals `sig:<axis>:<sign>:<cx100>:<cy100>`, and pedestrian signals
`ped:<axis>:<out>:<end>:<cx100>:<cy100>`) are individually hoverable, deletable,
and undoable across Delete/Road/Select tools, persisted in `road.cfg.removedFixtures`
(filtered after lamp signal-keepout checks and preserved across segment splits and
`StationLocalEdit.RoadRecordUnchanged` local deltas), and can be toggled off at
placement via the road tool's `roadAutoFixtures` (`路灯信号 开/关`, `RoadFixturesArt`)
action tile (default on/omitted; `road.cfg.autoFixtures: false` suppresses all
auto-generated signals and street lamps while keeping surface markings, synced via
`toolAdapter.ts` and Unity `StationRoadTool`/`StationRoadEdits`/`StationRoadDocument`/
`StationRoadDetails`/`StationRoadWrites`/`StationLocalEdit`). Road width ticks map
1 tick = 1 lane per direction (`roadWidthsFor`/`roadWidthTickIndex` in `sim/roads.ts`:
3/6/9/12 m for `one-way`, 6/12/18/24 m for `two-way`; toggling direction preserves the
tick index, and `roadBetween`/`StationRoadDocument.Between` preserve exact odd widths
3 m and 9 m on integer nodes). Verify with `game/test/roads.test.mjs`,
`game/test/builder-attributes.test.mjs`, `game/test/road-performance.test.mjs`,
`unity/tests/edit-notices.test.mjs`, and Unity `StationRoadTests` /
`StationRoadParityTests`.

For municipal street lamps (`street-lamp`, 市政单臂路灯, CJJ 45), keep Web
(`sim/streetLamps.ts`, `sim/roadDetails.ts`, `StreetLampModel.ts`, `RoadModel.ts`,
`street` palette folder, `game/public/module-thumbnails/street-lamp.png`) and Unity
(`StationRoadDetails.cs`, `StationRoadView.cs`, `StationFootprints.cs`, `ModuleViews.cs`,
`tools/unity-assets/export-streetlamp.mjs`, `ReviewStreetlamp.cs`, `StreetLamp.prefab`,
`Resources/ModelTiers/{High,Balanced,Low}/StreetLamp.prefab`) in sync: roads auto-populate curbside
lamps on an 18 m pitch (`0.45 m` setback; staggered on 1–2 lane streets, opposite pairs
on 3+ lane avenues, clear of intersections, crosswalks, and signals), while standalone
`street-lamp` modules share the same procedural/prefab model and Low-LOD rules. Verify
with `game/test/roads.test.mjs`, `game/test/menu-thumbnails.test.mjs`, and Unity
`StationRoadTests` / `RuntimeCatalogueAssetTests`.

For ambient road vehicle models, use the Unity assets and game renderer skills together.
Keep the six promoted GLBs reproducible from `RoadVehicleModel.ts` and the builders in
`game/src/render/models/pieces/vehicles/` through `tools/unity-assets/export-vehicle.mjs`.
Preserve prefab and importer GUIDs, keep the tyres on the road plane and the models within
their traffic footprints, and rebake the affected Unity rigid LODs after replacing GLBs.
Both renderers write vehicle depth ahead of translucent colour. Unity uses
`RoadVehicleViews` and `StationVehicleDepth.shader` so the depth draw follows the same
LOD and section plane as the colour draw. Verify with Unity `StationRoadTests`,
`game/test/road-vehicles.test.mjs`, and `node tools/check-road-vehicles.mjs` after the
web build to inspect both web detail tiers.

For clothing racks, folded stock, shoes and handbags, use the renderer and Unity
assets skills together. The Three.js game and the Unity retail exporter share
`ClothingFixtures.ts`, `ClothingStock.ts`, `RetailAccessories.ts` and
`DisplayShelves.ts` under `game/src/render/models/pieces/`. Preserve the cloth
albedo and normal maps through export and rebake the affected Unity rigid LODs.
For the Three.js game, refresh the affected 132 px palette PNGs and their byte
counts in `game/public/module-thumbnails/index.json`. Rebuild the web game and
check both the placed fixtures and the served thumbnails in a browser.

For station concrete formwork (清水混凝土), use `StationFinishRelief.hlsl` in Unity
and `game/src/render/concreteFormwork.ts` in the Three.js game. Keep the profiles
in sync. Walls use horizontal 2 × 1 m panels with two recessed form-tie holes
per panel. Upward floor faces use 2 × 2 m saw-cut joints without tie holes.
Keep relief in the shader and align it in original mesh metres so joints continue
across chunks and stay attached when floor trays move. Verify the rendered wall
and floor in Unity (`StationFinishLibraryTests`) and Web.

For track beds and bridge decks alongside station blocks, keep Web
(`TrackModel.ts`, `BridgeEdgeConcrete.ts`, `moduleDependencies.ts`) and Unity
(`StationRailMeshes.cs`, `StationModuleGroups.cs`) in lockstep: bind concrete
track beds (`track-bed`) and bridge decks (`bridge-deck`/`track-deck`) to
`floor.concrete` (honouring `cfg.bridgeFinish` and per-face `cfg.surfaceFinishes`)
with continuous document-metre UVs and `0.6` bottom-face AO matching normal
blocks, trim bridge-deck side overhangs (`shoulderDepth`) into contiguous runs
(and raise railing shoulder bottoms to `z = 0`) wherever adjacent solid cells at
`z - 1` (or unexcavated `z = 0` street) cover that edge so decks and blocks stay
at their saved coordinates without bottom or end Z-fighting, and invalidate
bridge tracks when adjacent `z - 1` cells change. Verify with
`game/test/overground.test.mjs`, `game/test/module-build.test.mjs`, and Unity
`StationRailGeometryTests`.

For two-way tracks extended from stub-end (`尽头`, `dir: 'terminal'`) platforms, keep Web
(`build/rail.ts` `makeTunnel`/`makeBridge` preserving `src.cfg.dir ?? 'up'`,
`sim/track.ts` `connectedTrackExtensionIds` / `terminalApproachSignForTrack`,
`build/rail.ts` `setPlatformDirection`, `TrackModel.ts` `buildTrackDirectionOverlay`, and
`ModuleSystem.ts` hover/selection overlays) and Unity (`StationRailPlanner.MakeTunnel`/
`ConnectedExtensionIds`/`TerminalApproachSignForTrack`, `StationHostEdits.PlanPlatformDirection`,
and `StationPlacementPreview.cs` `BuildTrackDirectionArrowMesh`/`ShowRail`/`ShowBridgePortalCut`/
`BuildDirectionArrowOverlay`) in lockstep so tunnels, open tracks, and chained extensions inherit
`'terminal'` along the platform's axis, sync when the platform direction changes (stopping before
any other platform track), run trains both ways into and back out of the platform, and render a
U-turn direction arrow (entry leg along `inboundSign`, 180° bend at the dead-end side, arrowhead
pointing outbound along `-inboundSign`) on both platforms and extended tracks in placement previews
and hover/selection overlays. Verify with
`game/test/rail.test.mjs`, `game/test/trains.test.mjs`, and Unity
`StationTrainAndRailParityTests.TerminalTrackExtensionsPreserveTwoWayDirectionAndSyncOnPlatformEdit`.

For per-platform boarding/alighting side selection (`alightSide` / `boardSide`, default `'both'`
omitted for backwards compatibility, exposed as one 5-option `两侧上下` / `左上右下` / `左下右上` /
`左下左上` / `右下右上` tile in `RailFolder.tsx` with `PlatformDoorFlowArt`, where `左`/`右` always
follow the train's own travel heading `dirSign`) and `0 m` virtual ground PSD derivation,
keep Web (`sim/types.ts` `PlatformDoorSide`, `sim/track.ts` `platformDoorSide`/`trainEdgeSide`/
`platformSideAllowed`/`platformDoorSideOpen`/`platformDoorFlowOf`/`platformDoorSidesForFlow`/
`nextPlatformDoorFlow`, `sim/world/World.ts` `doorAlightAllowed`/`doorBoardAllowed`/`boardDoorsByLine`
+ `buildLineAnchors` `doorSides` filtering, `TrainSystem.ts` side-checked `psdGroups`,
`build/model/State.ts` `STRING_CFG_KEYS`,
`build/rail.ts` `setPlatformDoorSides` + `derivePlatformEdges` treating unexcavated `GROUND_Z`
virtual street via `groundHoleReader` as walkable platform floor, `RailSlice.ts`, `PickSlice.ts`,
`PickTool.ts`, `PlatformTool.ts`, `Viewport.tsx`, `TrackModel.ts` `previewPlatformEdgeRuns` +
`buildPlatformPreview` lateral flow arrows + `buildTrackDirectionOverlay`, `ModuleSystem.ts`)
and Unity (`StationTrainPose.cs` `NormalizePlatformDoorSide`/`TrainEdgeSide`/`PlatformSideAllowed`/
`PlatformDoorSideOpen`/`FilterPlatformDoorSidesMask`/`PlatformDirSign`,
`StationSimulationSession.cs` `DoorFrames` side filtering, `StationLoadCoordinator.cs`,
`StationServiceDoors.cs` `CanAlight`/`CanBoard`, `StationServiceRuntime.cs`, `TrainConsistViews.cs`,
`StationModuleEdits.cs` `StringConfigKeys`,
`StationHostEdits.cs` `PlanPlatformDoorSides`, `StationPointerRouter.cs` `edit.rail.doorSides`,
`StationRailTool.cs`, `StationRailPlanning.cs` `Plan` + `DerivePlatformEdges` `CollectStaticGroundHoles`,
`StationPlacementPreview.cs` `BuildPlatformDoorFlowArrowMesh`/`ShowRail`/`BuildDirectionArrowOverlay`,
`stationHostBridge.ts`, `unity-ui/main.tsx`, `toolAdapter.ts`) in lockstep so dual-sided platforms
route boarders, seat/release alighters, and open train doors & PSDs strictly on their allowed
train-relative sides (simultaneously on Spanish-solution platforms, single-bank only on `左下左上` /
`右下右上`), single-sided platforms or deleted-PSD sides always fall back to serving their sole open
side, and intact `0 m` virtual ground derives PSDs on both sides. Verify with
`game/test/platform-door-sides.test.mjs`, `game/test/rail.test.mjs`, `game/test/trains.test.mjs`,
and Unity `StationTrainAndRailParityTests.PlatformDoorSidesControlAlightingAndBoardingWhenBothSidesOpen`.

**High train exports.** Run `npm run blender:trains:export -- --cars --tiers high` to
rebuild all 15 bodies with the [1% camera check](../metro-blender-trains/SKILL.md#high-car-triangle-budget).
Check `tiers.high.highPreset` in `.preview/blender-trains/manifest.json` for each body.
An absent preset means that the 1% reduction was not applied. Use `--lossless-high`
for strict source comparisons and rerun the default export afterward to restore the preset.

**Driver cab refresh.** Use the [train cab workflow](../metro-blender-trains/SKILL.md#3-chinese-metro-driver-cabs)
with `--cab-only --save` on both ends of an upgraded stock (or `--cab-rear-and-lining-only --save`
across all 15 cars for the rear bulkhead glazed circuit-breaker/gauge/panel-door cabinets
`metro-cab-rear-panels` / `metro-cab-rear-panel-details`, white Type D driver-side bulkhead wall,
and `trainBody` → `cabinLining` interior livery-bleed isolation; keep `cabPanelGlass` in
`cull_hidden_faces.py` / `optimize_train_meshes.py` `GLASS_MATS` and inset `'lining'` + `depth = 2.0 m`
in sync across `CityCabFace.ts`, `trainCityFront.ts`, `trainCityLivery.ts`, `TrainCityFront.cs`,
`TrainLiveryBinder.cs`, and `TrainCabFaces.bytes`). Preserve the seat anchor and
the UVs on `metro-cab-instruments`. Check Type A from the aisle for the left cabinet,
center escape ladder and right desk. After exporting all three tiers, run
`node tools/blender-trains/check-walkthrough.mjs`. Refresh the shape baseline after
accepting intentional geometry changes. Unity promotion and Web sync are separate steps.

For **Type D cab-end crew doors, wooden end cap, sidewall finishes & Blender train upgrades**, keep physical car door
pitch (`doorCentres` / `DoorCentres`) separate from passenger service doorways
(`passengerDoorCentres` in `game/src/sim/stock.ts`, `DoorCentres(..., passengerOnly: true)` in
Unity `TrainConsist.cs` and `StationServiceDoors.cs`) across Web (`build/rail.ts` `railSummary`,
`sim/station.ts`, `sim/track.ts` `psdEndTrim`, `sim/walkMode.ts` using `STOCK.D.passengerCabInset
= 5.95`, `render/doorWarningLights.ts` seating Type D exterior warning lamps flush on the curved
roof shoulder at `z = 2.71 m` with `28°` tilt, `render/trainAudioPoints.ts`, `render/blenderTrains.ts`
skipping `metro_crew_only` and binding `floor.hardwood`/`floor.softwood` directly to live
`MaterialSet.finish` via `TrainSystem.ts`, `TrainCabinRefit.ts`/`DriverCab.ts`, `DTrainShell.ts`
naming single leaves `d-crew-door`), Train Studio (`model/src/trains/viewer.js` `_attachExteriorDoorLamps`
skipping unpaired single crew doors and matching Type D's `z = 2.71 m` tilted shoulder mount, plus
`model/vite.config.js` watching `TrainCityLiveries.json`), Unity (`RuntimeAssemblies.cs`,
`StationWalkPhysics.cs` `cabEnd = 5.95`, `TrainDoorRig.cs` zeroing travel/plug on `0.83 m`
`d-door-motion` crew leaves, `TrainLiveryBinder.cs` binding `floor.hardwood`/`floor.softwood` to pooled
`StationCellRenderer.CurrentFinishes.For(...)` clones with `_VertexColorWeight = 0f`), and
Blender (`tools/blender-trains/py/upgrade_train_models.py` moving Type D `d-driver-cab-partition`
to `D_CAB_WALL = 4.10 m` with `floor.hardwood` box UVs, tagging single leaves `metro_crew_only = True`
and decoupling them from `OpenPlus`/`OpenMinus` in `export_part.py`, building flat vertical
`metro-d-sidewall-finishes` at `|Y| = 1.524 m` flush with `metro-door-portal` + rounded window
reveals/watertight black rubber gaskets + `cabinBrushedMetal` separation bar + `dLowerWallGrey`
dado + `metro-d-sidewall-vents` + plumb spandrel TVs, lowering the Type D nose face/windscreen/cab
platform via `drop_d_nose` (`metro_d_nose_drop_v2`) onto a slim hull-conforming `metro-d-undertray`
chin spoiler to `9.82 m`, rebuilding Type D headlight/taillight clusters & 4-sided trapezoid quarter
windows via `upgrade_d_headlights` (`--d-headlights-only`: shared continuous inner contour `INS_IN = 0.288`
with slim uniform blue gap along `d-cab-mask`, tapered gold brow `d-cab-accent-band`, swept-wedge
horizontal-brow `d-cab-lamp-housing`, continuous lower light inside a continuous chrome reflector with
no cross-strips, upper 2 nested inner-top L-chevrons + 1 solid filled inner block switching directionally
white `headlight` on lead / red `taillight` on trail, compact 4-sided trapezoid quarter window, and
re-lofted Euler-`-2` `d-cab-livery`), and sealing the quarter-window gasket
into `d-cab-livery`/`d-cab-shell` via dedicated molded rubber return skirts (`metro-d-quarter-seals`,
protected in `export_part.py` and kept separate from `metro-d-flank` so `fit_d_inserts` never moves it),
widening lower tumblehome via `widen_base`, authoring `metro-door-guides` [protected in `export_part.py`
alongside `metro-d-sidewall-finishes`], curved-back `metro-door-portal` lower column & dark toe plinth
flush into the doorway pocket jamb inside `plinth_cap`, `metro-operator-fascia`, full-aperture 28-station
`form_windscreens` glass tucked into the curved handrail with rail-hugging clamp collars, high-segment
`24–48` circular interior & underbody hardware including 48-segment domed `underframe-air-reservoir` +
contoured circular `underframe-tank-strap*`, `smooth_underframe_circles`, `high`-tier
`metro-underframe-piping`/`metro-coupler-details`/bogie caliper actuators, `<= 0.025 m`
`seat-end-handrail` lower bosses clearing `60 mm` `seat-end-panel`, smooth `form_d_seat` [with `0.50`
decimation floor in `export_part.py` and diagonal-cap guard in `check-walkthrough.mjs`], `form_d_armrest`
returning both ends into `d-seat-pair-base`, subdivided `d-seatback-grab-handle`, slotted top-hinge
crew-door carriage drive [`crewHinges.ts` / `driverMotion.ts` `crewHingeInset` / `TrainConsistViews.cs` /
`model/src/trains/driver.js`], and per-city train livery binding [`trainCityLivery.ts` /
`TrainCityLiveries.json` (empty `"bands": []` on Type D; continuous door-covering side strips across
all `A`/`B`/`C` trains — both city-profiled and unprofiled stock fallback — by hiding door-broken
physical side `lineLivery` meshes while keeping `front` cab nose livery and leaving dark window bands
body-only, plus projecting `end <= 1.60` / `"doors"` bands across doors; Type C cab corner bridge
[`tools/blender-trains/py/bridge_c_cab_livery.py` + `CCabFace.ts`] connecting `cab-face-paint` to
`c-cab-cheek-paint` and `cab-livery-paint` to `c-cab-cheek-livery` across the rounded A-pillar on both
ends; Guangzhou Type B waist strip
with `noseCurve` clipped above the underbelly + top cantrail strip; Guangzhou Type A narrower dual
parallel strips with C1 cab bend, `cabStyle: "gzA"` flush front-strip wrap across the crew door, dark
upper cab fill, and seam-split roof-crown arch wrap) / `TrainLiveryBinder.cs` (`EnsureDoorsProjected`
in `Capture` before `TrainSection.Capture`) / `TrainConsistViews.cs` (`noseX` + `isCabFront`) /
`TrainDetailSlots.json`]). Verify with `node tools/blender-trains/check-walkthrough.mjs` (`232` animated
passenger leaves across 15 car bodies), `game/test/stock.test.mjs`, `game/test/trains.test.mjs`,
`game/test/train-interior.test.mjs`, `game/test/train-city-livery.test.mjs`, `game/test/train-lod.test.mjs`,
`game/test/draw-batching.test.mjs`, `game/test/module-build.test.mjs`, `model/test/train-driver.test.mjs`,
`model/test/train-lighting.test.mjs`, and Unity `StationTrainAndRailParityTests` /
`TrainConsistViewTests` / `StationPassengerAndBatchParityTests`.

For track gravel (`floor.gravel`, `碎石` / `Gravel`) in the `stone` palette group, keep Web
(`sim/finishes.ts`, `render/materials.ts` `drawBallastTexture` shared with `PieceBuilder.ts`,
`roughness: 0.96`, `metalness: 0.02`, `1.35` repeats/m, and `finish-floor-gravel.png`) and Unity
(`StationLoadCoordinator.cs`, `export-station-finishes.mjs` + `ensure-meta.mjs` staging
`floor.gravel.png` and `finishes.json`) in sync. Verify with `game/test/surfaces.test.mjs`,
`game/test/menu-thumbnails.test.mjs`, and Unity `StationFinishLibraryTests` /
`StationGroundAndZoneParityTests`.

For road asphalt (`floor.asphalt`, `沥青` / `Asphalt`) in the `stone` palette group, keep Web
(`sim/finishes.ts`, `render/materials.ts` `drawRoadAsphaltTexture` + `ROAD_ASPHALT_TILE_METRES = 6`
shared with `RoadSurfaceTextures.ts`, `roughness: 0.94`, `metalness: 0.0`, and
`finish-floor-asphalt.png`) and Unity (`StationLoadCoordinator.cs`, `export-station-finishes.mjs` +
`ensure-meta.mjs` staging `floor.asphalt.png` and `finishes.json`) in sync. For placeable urban
backdrop buildings (`building-short` 矮楼 `24 × 18 × 20 m` & `building-tall` 高楼 `27 × 25 × 45 m`,
`building` family in `landscape` folder, `z >= 0` outdoor placement), keep Web (`sim/types.ts`,
`sim/floorDecor.ts`, `sim/placement.ts`, `sim/decorInert.ts`, `sim/moduleAlign.ts`,
`build/model/Equipment.ts`, `app/store/catalog.ts`, `app/sweep.ts`, `app/tools/PickTool.ts`,
`render/models/pieces/BuildingModel.ts` decoding `CityBlocks.json` `blocks[0]`/`blocks[6]` across
all 3 detail tiers using shared `buildingShell` + `buildingGlass` vertex-colored materials, and
`building-{short,tall}.png`) and Unity (`StationFootprints.cs`, `StationEditPlanning.cs`,
`StationCellEditPlanning.cs`, `StationLiftPlanning.cs`, `StationRailPlanning.cs`,
`StationLoadCoordinator.cs`, `StationPointerRouter.cs`, `StationContactShadows.cs`,
`StationModuleGroups.cs`, `ModulePlacement.cs`, `ModuleViews.cs`,
`StationConnectionDependencies.cs`, `StationOutdoorSurfaceLift.cs`,
`tools/unity-assets/export-buildings.mjs`, `ReviewBuildings.cs`, `Building{Short,Tall}.prefab`,
and `Resources/ModelTiers/{High,Balanced,Low}/Building{Short,Tall}.prefab`) in sync. Verify with
`game/test/building-and-asphalt.test.mjs`, `npm run test:unity`, and Unity
`StationFinishLibraryTests` / `StationGroundAndZoneParityTests`.

For ceiling finishes and shared finish relief (`ceil.baffle`/`ceil.baffle-cross`,
`ceil.metal-strips`/`ceil.metal-strips-cross`, `ceil.triangular-lattice`/`ceil.triangular-lattice-cross`,
`ceil.metal` with custom colour via `detail/ceil.metal.png`, `metalCeilingColour`,
pure-DOM `ColourTile` popovers, and powder-coated `metalness: 0.08` so ceiling
undersides preserve custom colours without environment reflections, plus `wall.enamel`
with dielectric `metalness: 0.06` / `roughness: 0.22` so custom enamel colours stay
faithful in 3D and baked `finish-wall-enamel.png` previews without environment
reflections, and `floor.tile`), keep the dedicated `ceiling` (`天花`) palette
sub-group in `game/src/sim/finishes.ts`, `StationLoadCoordinator.cs`, Web shaders
(`game/src/render/finishRelief.ts` `BaffleCeilingMaterial`/`PanelReliefMaterial`,
`ceilingStrips.ts` `MetalStripCeilingMaterial`, and `ceilingLattice.ts`), and
Unity `StationFinishRelief.hlsl` (profiles `1`–`5`, `9`–`12`, bound in
`StationFinishLibrary.cs`) in sync. All ceiling reliefs (`ceil.baffle*`,
`ceil.metal-strips*`, `ceil.triangular-lattice*`, `ceil.metal`) project onto
side walls (`abs(normal.z) < 0.5` in Web / `abs(normalOS.y) < 0.5` in Unity,
with horizontal `across` and vertical `up` so `ceil.baffle` renders vertical
louvers on walls and `ceil.baffle-cross` renders horizontal louvers) and top
faces as well as undersides; `addSuspendedCeiling` (`game/src/build/model/Ceilings.ts`)
and `PlanSuspendedCeiling` (`StationCellEditPlanning.cs`) paint only `bottom: 'ceil.baffle'`
so suspended-ceiling (`吊顶`) tops and sides remain regular concrete (`floor.concrete`).
Keep `ceil.baffle`/`ceil.baffle-cross`
at `0.28 m` pitch, `0.28` slat ratio, and `0.060 m` fin depth with depth-based
slot cavity shading (`0.68` → `0.22` along `slotDepth`) so dark gaps remain visible
to ~16.6° elevation and individual bars stay separated at grazing angles. Project
`ceil.metal-strips`/`ceil.metal-strips-cross` UVs in document metres across cell
boundaries over a `4 m` tile (`METAL_STRIP_TILE_METRES = 4`, `1024²` albedo,
powder-coated `#dce0e6`, `roughness: 0.38`, `metalness: 0.14`). Each `4.0 m × 2.0 m`
repeating sparse-and-dense module pairs a `2.0 m` dense cassette bay (6 recessed
`292 mm` wide micro-ribbed aluminum strip panels with `18 mm` folded seams framed
by proud `70 mm × 105 mm` carrier beams) and a continuous `182 mm` 3-vane linear
HVAC slot diffuser alongside a `1.70 m` sparse open-grid bay (3 widely spaced
`58 mm × 105 mm` longitudinal box bars at `423 mm` pitch + `1.0 m` cross-bars)
revealing a deep dark parallax MEP plenum (hanger channels, cable tray, conduit
pipes). Keep `ceilingStrips.ts`, `metalStripCanvas`, and Unity `ApplyMetalStripRelief`
(profiles `11`/`12`) aligned in both orientations and verify at a grazing angle
from below.
Material palette tiles in `PaintFolder.tsx` render flat, full-bleed 3D surface captures
(`FINISH_THUMBNAILS` in `moduleThumbnailAssets.ts`, `drawFlatFinish` in `moduleThumbnails.ts`,
and dynamic custom-tint recolouring in `liveFinishThumbnails.ts`) baked into
`game/public/module-thumbnails/finish-*.png` and packaged with the Unity UI.
For all colourable finishes (`wall.enamel`, `wall.ceramic`, `floor.tile`, `wall.plaster`,
`roof.aluzinc`, `ceil.metal`, `floor.marble`), `customPaintColoursInStation`
(`game/src/app/rail/paintColours.ts`) collects every station-used colour for that base
material as `finishTint(finish) ?? finishDef(base).tint` without excluding stock tints or
enamel blue (`#2f7ef2`), while `PaintFolder.tsx` filters out `currentColour` and syncs
eyedropped bare stock finishes back to `finishDef(base).tint` (shared with Unity via
`npm --prefix game run build:unity-ui`; guarded by `game/test/paint-mode.test.mjs`).
After changing strip relief or albedo, rebuild the game and run
`tools/render-menu-thumbnails.mjs` with `MENU_BASE_IDS` set to
`finish-ceil-metal-strips,finish-ceil-metal-strips-cross`. Check both PNGs and
their byte counts in the thumbnail index.
Export Unity albedos and strip surface maps with `export-station-finishes.mjs` and
`ensure-meta.mjs` using the
[finish bake workflow](../metro-unity-assets/SKILL.md#finishes-posters-city-line-maps--train-marks),
and verify with Web `surfaces`, `paint-mode`, `menu-thumbnails`, and Unity
`unity-preview-pipeline`, `asset-meta`, `StationFinishLibraryTests`, and
`StationGroundAndZoneParityTests`.

For tile finishes and the `tile` (`砖` / `Tiles`) material palette sub-group
(`wall.ceramic` 瓷砖, `floor.tile` 地砖, and `roof.tile` 瓦片, moved out of `other`
in `game/src/sim/finishes.ts`), keep Web (`CeramicTileMaterial` in
`game/src/render/finishRelief.ts`, deterministic 512² `ceramicCanvas` in
`game/src/render/materials.ts` with avalanche `tileHash`, `ceramicColour` and
`floorTileColour` in `PaintSlice.ts`/`PaintFolder.tsx`, and `finish-wall-ceramic.png`
framed at `half = 0.55` in `moduleThumbnails.ts`) and Unity (`CERAMIC_TILE_RELIEF = 14.0`
in `StationFinishRelief.hlsl`, `StationFinishLibrary.cs` `_FixtureReflection`
`(0.58, 0.76, 2, 0)`, skipped raw `_FinishSurface` slopes for `wall.ceramic` in
`StationFinish.shader`, `StationLoadCoordinator.cs`, and neutral `detail/wall.ceramic.png`
+ `detail/floor.tile.png` + `surface/wall.ceramic.png` exported via
`export-station-finishes.mjs` + `ensure-meta.mjs`) in sync. `wall.ceramic` tiles are
`16 × 4` per `1 × 1 m` (`0.0625 × 0.25 m`, 62.5 × 250 mm, `4 mm` V / `5 mm` H grout
recessed `5 mm`, roughness `0.18` glazed / `0.86` grout, `metalness: 0.06`, default tint
`#e7dfca`). Verify with Web `surfaces`, `paint-mode`, `menu-thumbnails`, `layering`,
`export-station-finishes.mjs --check`, `asset-meta`, and Unity
`StationFinishLibraryTests` / `StationGroundAndZoneParityTests`.

For polished marble floor stone (`floor.marble` 大理石), keep Web
([`marbleFinish.ts`](../../../game/src/render/marbleFinish.ts),
[`marbleRelief.ts`](../../../game/src/render/marbleRelief.ts) `MarbleTileMaterial`,
`materials.ts`, `chunkMesher.ts`, `marbleColour` in `PaintSlice.ts`/`PaintFolder.tsx`,
and `finish-floor-marble.png`) and Unity (`MARBLE_RELIEF = 13.0` in
`StationFinishRelief.hlsl`, `EvaluateMarbleEnvironmentReflection` in
`StationFinish.shader`, `_FixtureReflection` `(0.88, 0.22, 1, 0)` with `0.65` normal
tilt weight in `StationFixtureReflection.hlsl` and `StationFinishLibrary.cs`, plus
neutral `detail/floor.marble.png` and linear `surface/floor.marble.png` exported via
`export-station-finishes.mjs` + `ensure-meta.mjs`) in sync. `floor.marble` uses a
deterministic seamless `1024²` (`4 m` repeat) fine salt-and-pepper mineral speckle field
applied multiplicatively so any custom colour keeps the same pattern; `1.00 × 1.00 m`
tile seams align exactly to the block grid with anti-aliased `4 mm` recessed matte grout
(`2.6 mm` grazing parallax), `9 mm` chamfered micro-bevel edge normals, `18 mm` edge AO,
per-tile tone/roughness variation and subtle lippage normal tilt, `roughness: 0.18` /
`metalness: 0.04`, and grazing Fresnel architectural reflection (plus real placed ceiling
fixture reflection in Unity) masked to zero inside grout seams. Verify with Web
`surfaces`, `paint-mode`, `menu-thumbnails`, `chunk-depth-priority`,
`export-station-finishes.mjs --check`, `asset-meta`, and Unity
`StationFinishLibraryTests`.

For roof finishes (`roof.aluzinc` 铝锌屋顶 with custom colour and `roof.tile` 瓦片
in the `tile` group of `game/src/sim/finishes.ts`), keep the isotropic grain
(`game/src/render/roofFinish.ts`) and slope-aware 3D parallax/normal relief
(`game/src/render/roofRelief.ts` and Unity `StationFinishRelief.hlsl` profiles `7`
and `8`, bound in `StationFinishLibrary.cs` and registered in `StationLoadCoordinator.cs`)
in sync so ribs and barrel tiles run strictly downhill on pitched roof sheets and
45° wedges while aligning continuously on flat decks. Export albedo, neutral
`detail/roof.aluzinc.png`, and linear `surface/` maps via `export-station-finishes.mjs`
+ `ensure-meta.mjs`, omit pitched-roof steel standing-seam bars on `roof.tile` in
`RoofModel.ts` and `StationStructureModuleViews.cs`, and verify with Web `surfaces`,
`paint-mode`, `render-regressions` and Unity `StationFinishLibraryTests`,
`StationCellMeshTests`, and `StationGroundAndZoneParityTests`.

For brushed 304 stainless steel and Unity brushed metal finishes across Web and Unity,
route every stainless surface through the shared common-materials registries rather than
ad-hoc per-builder materials: Web `game/src/render/commonMaterials.ts` +
`stainlessSurface.ts` (`brushed304`, `satinSheet`, `architectural`, `chrome`,
`cabinDoubleSided`; metric & hybrid panel modes, verified by
`game/test/stainless-surface.test.mjs`) and Unity `StationCommonMaterials.cs`
+ `Resources/StationStainless.hlsl` + `tools/unity-assets/export-stainless-textures.mjs`
(also routing `wall.stainless` (`SatinSheet`), `wall.aluminum` (`BrushedAluminum`), and
double-sided `ceil.steel` (`DarkBrushedSteel`) through `StationFinishLibrary.cs`;
verified by `StationStainlessSteelTests` and `StationFinishLibraryTests`). Keep original
`material.name` and authored fallback hexes intact for GLTF/Unity export classification,
and leave non-stainless prefab metals (`darkSteel`, painted steel, copper, brass)
untouched.

For public seating, use the renderer and Unity assets skills together. The 2 m upholstered and
perforated benches place three individual seats on a two-cell footprint. Keep the seat pitch and
passenger stop poses aligned in `sim/benches.ts`, `BenchModel.ts`, and `StationActivityStops.cs`.
Use `game/test/bench-model.test.mjs` and Unity `RuntimeCatalogueAssetTests` for these changes.

For restroom cubicles and standalone toilets (`cubicle` / `cubicle-toilet`), keep the
human-scale close-coupled WC in `CubicleModel.ts` (`0.368 × 0.597 × 0.745 m` overall within
the 1 × 1 m footprint, single continuous pedestal-to-bowl shell, rear tank-support deck,
base flange with floor bolt caps, recessed side flanks with S-bend trapway relief, broad
contoured oval seat ring `toilet-seat` with `0.411 m` top / `-0.205 m` front rim, raised oval
seat cover clear of the cistern lid, and left-side chrome trip lever) in sync with passenger
stop/animation poses (`activityStops.ts` / `StationActivityStops.cs` `localY = -0.26`,
`AnimePeopleClipBaker.cs` `Toilet` seat `0.411 m` / `back = -0.335 * ratio` / `front = 0.050 * ratio`,
`seated-garment.js` / `bag-arm-pose.js` / `AnimeContactRig.cs` seat height `0.411` & rim front
`-0.055`, `interaction-equipment.js` `{preview: false}` at `[0, 0, -0.26]`, and
`AnimePeopleStudioCapture.cs` at `(0, 0, -0.26)` yaw `180°`). Export deterministic GLBs via
`tools/unity-assets/export-opening.mjs` + `export-model-tiers.mjs --only opening`, rebuild
Unity `Cubicle,CubicleToilet` tiers via `metro-unity.ps1 build-model-tiers`, refresh menu
thumbnails (`MENU_BASE_IDS=cubicle,cubicle-toilet`), and resync clips via
`npm run sync:anime-people -- --rebuild-unity` whenever `AnimePeopleClipBaker.cs` changes.

For restroom sinks (`sink`) and the `Wash` hand-washing animation, keep `SinkModel.ts`
(`sink-faucet-aerator` recessed `0.015 m` cylinder aligned along `faucetPath.getTangent(1)` flush
with the angled spout mouth, `sink-water` tucked cleanly inside the mouth at `spoutTip.z - 0.004`
down to `0.668 m`), `interaction-equipment.js` (reusing `sink.userData.activityWater` at
`[0, 0, 0.43]`), `AnimePeopleStudioCapture.cs` (`Sink` at `(0, 0, 0.43)` yaw `180°`), and the
48-frame `Wash` pose (`AnimePeopleClipBaker.cs` leaning forward with cupped rubbing palms in the
`z ≈ 0.515–0.56 m, y ≈ 0.82–0.86 m` water stream + `WashCup`/`washCup` fingers in
`AnimeContactRig.cs`, `contact-rig.js`, and `bake-anime-game-pack.mjs`) in lockstep across Web,
Studio, and Unity. During `Wash`, transport handheld bags (`handbag-*` / `purse-*`) upright onto
the flat `0.820 m` marble vanity wing beside the basin (`|x| = 0.385 m`, `y = 0.821 m`,
`z = 0.43 m`) in `AnimeContactRig.ApplyWashPose`, `BagArmContact.fitWash`, and Web
`CrowdSystem.ts` (releasing the handle grip and using two-handed `ActionMode = 0` in
`AnimePeopleGenerator.cs` and `passengerModel.ts`). Export `sink.glb` via `export-concourse.mjs` +
`export-model-tiers.mjs --only concourse`, rebuild `Sink` tiers via
`metro-unity.ps1 build-model-tiers -Only Sink`, resync clips via
`npm run sync:anime-people -- --rebuild-unity`, and verify with `game/test/restroom.test.mjs`,
`game/test/passenger-view.test.mjs`, `model/test/anime-people.test.mjs`, and Unity
`StationMirrorAndSinkTests` / `AnimeContactTests`.

For free-standing swing doors (`door`), keep the width (`窄`/`宽`, 1 m single leaf / 2 m double
leaf via `Tab`) and height (`短`/`长`, 2 m default / 3 m via `Shift+Tab`, `DOOR_HEIGHTS = [2, 3]`,
`cfg.height` omitted at 2 m, panel height `1.99 / 2.99 m`, vertical `DimensionArt` mark) in sync
across Web (`sim/doors.ts`, `DoorModel.ts`, `GlassModel.ts`, `sim/placement.ts`, `ToolSlice.ts`,
`PickTool.ts`, `sweep.ts`, `moduleGhostKey.ts`, `toolAdapter.ts`) and Unity (`StationFootprints.cs`,
`ModuleViews.cs`, `StationEditPlanning.cs`, `StationPointerRouter.cs`, `StationCellTool.cs`,
`StationModuleRuns.cs`, `StationCellEditPlanning.cs`, `StationModuleGroups.cs`). Keep
`DOOR_FRAME.meetGap = 0` so double-door leaves meet flush with no center slit, guard curtain-wall
cutouts when `doorHeight === curtainHeight` (and refuse taller doors in shorter curtains), allow
floor-standing `curtain-wall` panels to stack on top of standing `door` modules at
`z + doorHeight` (2 m or 3 m, including multi-door and mixed door/curtain spans, surface aim,
move snapping, 180° rotation preserving the host's physical tile line by mirroring `edge` ↔ `front`
and anchoring flipped multi-cell spans on the same cells, and stacked drag runs carrying `lineStackAlign` /
`template.ModuleAlign` via `isCurtainStackHost` / `curtainStackHostTopZ` / `curtainStackAlignForRot` /
`curtainStackLineMatches` in Web `sim/placement.ts`, `placementSurface.ts`, `EquipmentTool.ts`,
`ToolContext.ts`, `MoveController.ts` and `StationFootprints.IsCurtainStackHost` /
`CurtainStackHostTopZ` / `CurtainStackHostWidth` / `CurtainStackAlignForRot` /
`CurtainStackLineMatches`, `StationEditPlanning.cs`, `StationCellTool.cs`,
`StationPointerRouter.cs` in Unity), enforce floor-standing `glass` (`curtain-wall`)
solid-block collision in both Web (`FLOOR_EQUIPMENT_BLOCK_CHECK` in `sim/placement.ts`)
and Unity (`BlockChecked` with `1e-9` epsilon in `StationEditPlanning.cs` plus
exact-boundary `GlassEnvelope` via `WallPanelBox` in `StationFootprints.cs` so flush
openings never false-collide from floating-point underflow), and
export all 12 door GLBs (`door-{steel,wood,glass}-{1,2}` and `-h3`) plus prefabs and rigid LODs
via `tools/unity-assets/export-opening.mjs`, `ReviewOpening.cs`, `catalogue.json`, and
`build-runtime-views.mjs`. Verify with `game/test/door-panel.test.mjs`, `game/test/glass-panel.test.mjs`,
`builder-attributes.test.mjs`,
`unity/tests/runtime-views.test.mjs`, and Unity `ModuleViewResolverTests`, `StationEquipmentParityTests`,
`StationGlassPanelTests`, `OpeningModuleViewTests`, and `RuntimeCatalogueAssetTests`.

For per-model tile alignment (`靠后`/`居中`/`靠前`, Back/Center/Front — `edge`/`center`/`front`) and sign lateral span alignment (`格中`/`跨格`, Cell/Seam), keep Web (`sim/moduleAlign.ts`, `AlignTile.tsx` `AlignTile`/`SpanAlignTile`, `ActionRow.tsx`, `ToolSlice.ts`, `PickSlice.ts`, `PickTool.ts`, `Equipment.ts`, `EquipmentTool.ts`, `TactileTool.ts`, `sim/floorDecor.ts` `tactileArmBoxes`, `TactileModel.ts`, `sim/placement.ts`, `render/models.ts`, `moduleGhostKey.ts`, `toolAdapter.ts`) and Unity (`StationModuleAlign.cs`, `StationModuleEdits.cs` `"align"`/`"spanAlign"`, `StationSignRepair.cs`, `StationEditPlanning.cs`, `StationModuleRuns.cs`, `StationPointerRouter.cs`, `StationCellTool.cs`, `StationFootprints.cs`, `StationOutdoorConnections.cs` `StationTactileArms`, `ModulePlacement.cs`, `OpeningModuleViews.cs`, `StationModuleGroups.cs`, `StationStructureModuleViews.cs`, `StationPlacementPreview.cs`) in lockstep: every eligible floor-standing or ceiling-hung model preserves its current default alignment (`edge` for doors, curtain walls, noise barriers, TVMs, vending, bins, extinguishers, non-counter shelves, sinks, guideposts, virtual exits, street lamps, and traffic lights; `center` for fences, benches, gates, desks, scanners, checkouts, cubicles, cabinets, hangers, vents, clocks, TVs, ceiling signs/monitors, CCTVs, rail signals, floor conduits, tactile paving, and trees), omits `cfg.align` when matching default, leans against the opposite/front edge (`-edgeOffsetY` from tile center) when `align === 'front'`, applies curtain-edge clearance only in `'edge'` mode, snaps tactile paving strictly within center vs edge/front (edge/front tiles bridging flush whenever they share the same physical edge) while checking `fenceRotForLine(cells) === null` (plus `moduleRot` in the drag deferral key) in `TactileTool.ts` so all four rotations reflect in single-cell hover/placement previews and preserve edge-side rotation parity on drags, and excludes wall-mounted, 9-position, and full-tile/structural pieces. Wayfinding signs (`sign-ceiling` alongside `靠后`/`居中`/`靠前`, and `sign-wall` on walls; excluding `sign-bracket` and booth-bound signs) additionally expose `格中`/`跨格` (`cfg.spanAlign`: `'cell'` default omitted / `'seam'` `+0.5 m` local-X shift, preserved through `repairSigns`/`StationSignRepair` and preferring even-span `widthCells = 2` on shaped walls). Verify with `game/test/module-align.test.mjs`, `unity/tests/tool-adapter.test.mjs`, and Unity `StationModuleAlignTests` / `StationSignRepairTests`.

For 3D lawns, use the renderer, Unity, and Unity assets skills. The `lawn` family exposes
7 urban lawn variants (`lawn` plus `lawn-striped`, `lawn-clover`, `lawn-meadow`, `lawn-dry`,
`lawn-stepping-stone`, `lawn-grass-paver`) with rectangular drag placement at `间隔 = 0` (`极短`),
1D straight-line spaced drag placement when `lineSpacing > 0` (shared across `sidewalk` and `lawn`
in Web `catalog.ts` `supportsLinePlacement` + `TileEquipmentTool.ts` and Unity
`StationModuleRuns.SupportsLineSpacing` — keeping `SupportsDragPlacement = false` so
`StationSurfaceTool` remains owner — + `StationSurfaceTool.DragCells`, with right-drag erase
always remaining rectangular), block-parity drag size readout in metres across Web
(`TileEquipmentTool.ts` + `DeleteTool.ts` using `length_1_m_width_1_m` / `length_value_m_width_value_m`,
keeping `{N} m` for 1D spaced drags) and Unity (`StationSurfaceTool.cs` `StationSurfacePreview`
`measure: { length, width }` + `pointerMeasure.ts` `wantsSurfaceMeasure`/`surfaceMeasureText` +
`unity-ui/main.tsx`), eyedropper variant/thickness adoption, and the shared `Tab`-toggled raised (`0.10 m`) / flush
(`cfg.flat: true`, `0.004 m`, `0 m` lift) height control across Web (`sim/outdoorSurfaces.ts`,
`catalog.ts`, `PickTool.ts`, `OutdoorSurfaces.ts`) and Unity (`StationSurfaceRules`,
`StationSurfaceTool`, `StationPointerRouter`, `StationModuleRuns`, `ModuleViews`). Web
`SurfaceBatches` adds deterministic folded blades and raised meadow and clover blossoms
through `OutdoorGrassGeometry.ts` at close zoom, then switches to the slab and coarse tile.
Keep turf surfaces continuous in `OutdoorSurfaceModel.ts`, with intentional mower bands,
stepping stones, and paver ribs. Preserve slab picking and the slab-only GLB export
(`tools/unity-assets/export-lawns.mjs` + `ReviewLawns.cs` -> `Lawn{Striped,Clover,Meadow,Dry,SteppingStone,GrassPaver}` prefabs + rigid LODs + `lawn-*.png` menu thumbnails). Unity
`StationLawnGrass` and `StationGrass.shader` render instanced blades with close and
mid detail, cutaway support, and wind (keeping 1:1 blade height on both flush and raised
tiles, clear of stepping stones and paver ribs). Run `outdoor-surfaces`, `builder-attributes`,
`rail-families`, `menu-thumbnails`, and Unity `StationLawnGrassTests` / `StationSurfaceToolTests`
after changing the models.

For the rectangular forest brush (`tree-forest`, `树林`), keep Web (`sim/forestBrush.ts`,
`app/tools/ForestTool.ts`, `catalog.ts`, `ToolSlice.ts`, `builderAttributes.ts`,
`AttributeArt.tsx`, `ActionRow.tsx`, `unity-ui/toolAdapter.ts`, `unity-ui/editNotices.ts`)
and Unity (`StationForestBrush.cs`, `StationForestTool.cs`, `StationPointerRouter.cs`,
`StationTools.cs`, `StationModuleRuns.cs`, `StationEditSession.cs`) in lockstep: `tree-forest`
is a variant in the `tree` family (excluded from rotation and `lineSpacing`, exposing a
`Tab`-cycled density tile `疏`/`中`/`密` — `sparse`/`medium`/`dense` — forwarded via
`forestDensity`) that deterministically scatters all 9 `TREE_VARIANTS` with variable per-tree
spacing across a dragged rectangle and commits plain `tree` records (or removes existing `tree`
records in the rectangle on right-drag) in one undo frame. Its 132 px menu thumbnail
(`tree-forest.png`) renders a 7-tree mixed-species grove in `moduleThumbnails.ts`
(`MENU_BASE_IDS=tree-forest`). Verify with `game/test/forest-brush.test.mjs`,
`rail-families.test.mjs`, `builder-attributes.test.mjs`, `menu-thumbnails.test.mjs`, and
Unity `StationForestBrushTests`.

For ticket booths and information desks, keep Web and Unity placement capped at
6 m per side, including merges. Preserve legacy footprints and derive the editable
staff chairs from each workstation's monitor position and facing; keep counter
fittings (`BoothFittings.ts`, including the timetable tray/leaflet stack and
staff worktop keyboard at key top `0.7885 m`) in sync. Both `ticketBooth` (8 s)
and `helpDesk` (9 s) staff animations are seated keyboard-typing poses aligned
with the first front workstation (`desk.x`, `counterDepth + 0.43` facing the
counter, ignoring `auto` booth swivel chairs in staff clearance) across Web
(`sim/stationStaff.ts`, `model/src/animation/staff-work.js`, `contact-rig.js`,
`interaction-equipment.js`, `tools/bake-anime-game-pack.mjs`) and Unity
(`StationStaffPlanner.cs`, `StationStaffWorkPoser.cs`, `AnimeContactRig.cs`,
`AnimePeopleStudioCapture.cs`).
In Unity, use the shared reflective materials and keep glazing shoes and steel
panel backing recessed away from exposed panel faces.

The shared concourse rail uses baked 3D previews for both booth tiles.
`game/src/app/moduleThumbnails.ts` draws the actual booth and staff chairs.
Refresh `ticket.png`, `info.png`, and their entries in
`game/public/module-thumbnails/index.json` through the menu thumbnail pipeline
(verified by `game/test/menu-thumbnails.test.mjs`). Check both tile images and
their placement brushes in the rail, and verify the PNGs are staged with the
Unity UI when packaging a Windows preview.

For office desks (`desk`), screening desks (`desk-screening`), and office chairs
(`bench-office-1`), keep seated staff origins shifted forward to local `y = -0.10`
(matching the `Sit` clip's `-0.205 m` pelvis offset so seated staff clear the chair
backrest at `y = -0.45`) across Web (`sim/stationStaff.ts`) and Unity
(`StationStaffPlanner.cs`, `AnimePeopleStudioCapture.cs`), with keyboards/mice
shifted forward and monitors slightly back in `DeskModel.ts` alongside `OfficeChair.ts`
hardware details (bolts, routed cables, cable tray, power strip, grommets, VESA
mounts, pneumatic piston, lumbar support, hooded casters). Keep `desktopScreen`
(`game/src/render/models/desktopScreen.ts`, `PieceBuilder.ts`, `1536×640` 3×2 atlas
of six `512×320` tiles: SCADA, 4-channel CCTV, Dispatch timetable/terminal, Shutting
down ~10%, Powered-off dark standby ~14%, and Analytics) deterministically randomized
per desk/monitor across Web (`DeskModel.ts` `pickDeskScreenTile`/`applyDesktopScreenTile`)
and Unity (`StationModuleGroups.cs` `BuildDeskCore`/`ApplyDeskScreenVariants`,
excluding `"desk"` from static GPU instancing; `BoothFittings.ts`, `CheckoutModel.ts`,
`ShopCounter.ts`, and `BoothModuleViews.cs` `DesktopScreenCube` sample single active
tiles). Refresh `desk`/`desk-screening`/`bench-office-1` menu thumbnails, stage updated
`fixture` GLBs (preserving existing `.meta`/`.prefab` GUIDs), update `ReviewFixture.cs`
and `catalogue.json`, rebuild tiers (`export-model-tiers.mjs --only fixture` +
`metro-unity.ps1 build-model-tiers -Only BenchOffice1,Desk,DeskScreening`), and verify
with `game/test/checkout.test.mjs`, `game/test/desk.test.mjs`,
`game/test/station-staff.test.mjs`, and Unity `StationModelLodTests`.

For metro tunnels, keep the Web `sim/tunnel.ts` and Unity `StationTunnelRules`
in sync. Derive placement bounds, the casing mesh, and the bottom of the rail
bed from the same casing dimensions so a stacked track clears the lower bore
while retaining its rail elevation. Support per-face exterior materials
(`n`/`s`/`e`/`w`/`top`/`bottom` in `cfg.surfaceFinishes`, falling back to legacy
uniform `cfg.tunnelFinish` on round casings and migrating remaining faces on
single-face erase) across all tunnel types (`round` casing via multi-material
groups in `TunnelModel.ts` / `AddTrackConcretePart` in `StationModuleGroups.cs`,
`blocks` shell cells + `track-bed`, and `none` `track-bed`), let the material
brush target each face (and all six faces in `volume` mode, including from an
exposed round liner in cutaway) in `PaintTool.ts` and `StationPaintTool.cs`, and
highlight the aimed exterior face (or all six faces in `volume` mode) via
`GhostSystem.setBoxFaceGhost` in Web and `StationPlacementPreview.ShowFaces` /
`TryTrackPaintBounds` in Unity. Keep
fixtures as standalone `tunnel-fixture` records (and keep `'tunnel-fixture'` in
`STATIC_TYPES` in both `batchStaticModule.ts` and `equipmentBatches.ts` so
high-detail hardware batches across modules), mount round-bore cable racks
symmetrically at `-0.108` / `π + 0.108` rad (`local z = 1.50 m`, aligned with
the concrete block course centre), and keep High-detail hardware (bolts,
16–18-segment circular profiles, hinged hatch/locks/glands, clamps; gated via
`isHighDetail()` / `lastTier = 0`) in sync across `TunnelModel.ts`,
`StationTunnelMeshes.cs`, and the four `tunnel-*.png` menu thumbnails. Allow
90° perpendicular corner/crossing connections between same-variant
`tunnel-cable-rack` or `tunnel-floor-conduit` pairs
(`isPerpendicularTunnelWiringPair` / `IsPerpendicularTunnelWiringPair`), lock
wall-side hits to the aimed face (`EquipmentTool.ts`, `MoveController.ts`,
`StationWallAim.FaceRotation`), and pass placement/move picks through existing
same-kind wiring (`Viewport.tsx` / `StationPointerRouter.cs`) to the wall or
floor behind it. Check fixture commits and save/reload alongside snapping. Run
`game/test/tunnel-lining.test.mjs` and Unity `StationTunnelShellTests` for
tunnel changes.

For tunnel lighting, derive the baked liner glow from the actual lamp spacing,
mount angle, and last fixture in each run (`TunnelModel.ts` and
`StationTunnelMeshes.cs`). In Unity, use the section-aware unlit diffuser from
`StationBulbMaterials` and the active-storey `StationBulbLights` pool for both
built-in and standalone wall lamps. Share the mesh mount positions with the pool
so rotated and shared-wall tunnels place the spill inside the bore. Include
`StationBulbLightsTests` when changing tunnel lighting.

For Unity screen-based and backlit showcase lighting (`vending`/`vending-wide`/`atm`,
`tvm`/`recharge`/`recharge-wall`, `monitor` wall/ceiling, hanging PIDS `tv`, and
double-sided `clock` digital/countdown LED displays), route emitted light through
analytical flat-plane rectangular surface lights (`StationSurfaceLights.cs` +
`Resources/StationSurfaceLight.hlsl`, deriving `lightUp = cross(lightRight, lightNormal)`
for vertical and tilted screens) rather than omnidirectional URP point lights in
`StationBulbLights.cs` so screens never cast circular glare hotspots onto adjacent
enamel walls or bleed behind their backing plane. Verify with `StationBulbLightsTests`.

For double-sided imported glTF materials in Unity (including train interior `cabinLining`,
`cabinAisle`, `cabinRedTrim`, and `dSeatSatin`, where outward-wound `cabin-wall-lining`
panels rely on `doubleSided: true` across all five stock classes A/B/C/L/D), detect
double-sidedness via `_Cull < 0.5` first (falling back to `_CullMode < 0.5`, never
`doubleSidedGI`, which glTFast URP leaves enabled on single-sided materials) in
`StationCommonMaterials.IsDoubleSidedSource` (`ResolveNightLitMaterial`),
`StationBulbLights.ResolveShowcaseMaterial`, and `StationVisibility`, preserving
`_Cull = 0` (`CullMode.Off`) and `doubleSidedGI = true`, and flip backface normals via
`FRONT_FACE_TYPE` / `IS_FRONT_VFACE` in `StationSectionLit.shader`,
`StationSectionDepth.hlsl`, and `StationFinish.shader` so interior cabin walls render
solidly and light cleanly from inside the car. Verify with
`TrainConsistViewTests.TrainInteriorCabinLiningPreservesDoubleSidedCullingAcrossAllStocksAndRendersSolidly`.

For **city-adaptive and station-wired in-train cabin screens** across Train Studio, Web, and Unity,
keep the shared pure-Canvas painter split across `game/src/render/trainScreenArt.ts` (Guangzhou
painters, `drawTrainNetworkMap`, and typed 12-city `Record<CityStyle, ScreenPainter>` registries),
`game/src/render/trainScreenShared.ts` (shared presets, `#rrggbb` `mixHex`/contrast helpers,
dot-matrix/door-icon primitives, and `resolveTrainScreenRouteFromStation`), and
`game/src/render/trainScreenCities.ts` (bespoke reference-matched route LCD, sidewall PIS TV, and
gangway LED/LCD painters for all 11 other cities: Shenzhen, Shanghai, Beijing, Chengdu, Chongqing,
Wuhan, Nanjing, Tianjin, Hangzhou, Xi'an, and Zhengzhou, authored from
`.preview/wiki-train-ref/images/<city>/`) in sync with Blender's four interior screen material slots
(`cabinRouteArtwork`, `cabinTvArtwork`, `cabinGangwayArtwork`, `cabinNetworkMap` authored by
`tools/blender-trains/render-default-screens.mjs` + `upgrade_train_models.py` alongside enlarged
sidewall PIS TVs, overhead gangway displays, framed vertical city network maps, tempered glass
seat-end windscreens, and doorway pillar louvers/plinths/cant-rail reveals). On every city's
over-door route LCD, always lay out the 3-station strip left-to-right as
`[previous | current (highlighted) | next]` with passed-station styling on the left and active
travel direction continuing right; in-game (`game/src/render/blenderTrains.ts` + `TrainSystem.ts`
+ `SceneRenderer.ts` and Unity `TrainLiveryBinder.cs` `TrainScreenRouteInfo` +
`TrainConsistViews.cs` + `game/src/unity-ui/trainMarkProvider.ts`) resolve directional station name,
endpoints, and previous/next stations from the live station document (falling back cleanly to
city/line defaults when undefined), while `/studio` (`model/src/trains/viewer.js`) renders city/line
defaults. Pure screen-art updates only require rebuilding `game` (`build:unity-ui` + `build`) and
`model` (no Blender re-export, Unity prefab rebuild, or R2 re-upload). Preserve upright screen UVs
(`flipY = false` in Three.js, no `FlipVertical` in Unity) and bind textures to both albedo and
emissive slots. Verify with `node --test game/test/train-screen-art.test.mjs`,
`node tools/blender-trains/check-walkthrough.mjs`, and Unity `StationCityAndHostEditsTests`.

For station staffing across Web and Unity, use the simulation skill for work posts (with body-clearance
and floor-support checks via `equipmentIntersectsStaff` / `StationStaffPlanner.StaffBodySpatialIndex`,
reserving full envelopes for escalators/walkways and multi-box bodies for stairs/canopies/hangers),
office desk rotations (`OFFICE_SHIFT_SECONDS` / `OfficeShiftSeconds`), machine-tied mechanic patrols
(`electrical-cabinet` and `ac-unit`, never empty `restricted` zones, excluding a 3 m same-storey
buffer around all tracks/tunnels/bridges, and requiring accessibility via `StaffDoorLinks` or direct
passage to station zones; `MECHANIC_INSPECTION_SECONDS` / `MechanicInspectionSeconds`), cleaner bin loops, staggered patrols,
and door access (`StaffDoorLinks` in both `StationWalkGraphBuilder` and `StationWalkGraphWorkspace`).
Placed swing doors and office doors block public routes and passenger movement even during a staff
crossing, while patrolling staff swing standing doors open (`ModuleMotion`). Public restroom doors
and cubicles respond to walkers approaching the opening. For staff work clips (`StationStaffWorkPoser`
IK overlays on `Sit`/`Wait`/`Walk`/`Idle`), person picking (`pickPerson` / `StationPointerRouter`)
across passengers, station staff, and live train cab drivers (`driverRuns` / `TrainConsistView`),
and the shared work/rail route overlay (`InfoCard` + `CrowdSystem.renderStaffSelection` /
`StationStaffRenderer`), use the renderer and Unity skills (`StationStaffTests`) and the
[passenger bake guide](../../../game/src/assets/PASSENGERS.md).
For uniforms (`Metro/Station Staff Uniform` / `StationStaffUniforms`) and live city switching, use the
[city styles reference](../metro-game/references/city-styles.md).

For exit naming, `导向柱` exit ordering, and textbox focus across Web and Unity, keep all four exit types
(`有盖`, `无盖`, `地面` doorway, `虚拟`) and all city styles unified to the next available bare letter `A`–`Z`
starting from `A` (reusing freed gaps and parsing legacy suffixed `A口` / `E1口` or `Exit A` names via
Web `build/model/Equipment.ts` `nextExitName`/`nextExitLetter` + `EquipmentTool.ts` floor and `wallMountPlacement`,
and Unity `StationEditPlanning.cs` `StationModuleFamilies.NextExitName`/`NextExitLetter`), sort exits identically
in the RHS `出入口` panel and `导向柱` selector via shared `sim/exits.ts` `sortedExits` (`Inspector.tsx`,
`ActionRow.tsx`, `EquipmentTool.ts`), and deactivate any focused textbox on outside `pointerdown` (left/middle/right/touch)
via capture-phase `attachTextboxBlurOnOutsidePointerDown()` in `app/pointerDrag.ts` + `AppShell.tsx` (without
`preventDefault`, so clicking another textbox focuses it cleanly while `Enter`/`Escape` blur cleanly without
committing reverted `Escape` drafts in `ExitCard.tsx`). Verify with `game/test/placement.test.mjs`,
`game/test/city-style.test.mjs`, `unity/tests/ui-pointer-drag.test.mjs`, and Unity `StationEquipmentParityTests`,
`StationVerticalParityTests`, `StationExitSnappingTests`, and `StationWallAimTests`.

For 2 m and 3 m escalators (`width = 2 | 3`, excluding `walkway` moving walkways and leaving 1 m escalators untouched), keep Web (`sim/constants.ts`, `sim/escalators.ts` `isWideEscalatorShell`/`escalatorBodyWidth`/`escalatorBalustradeWidth`/`escalatorBandWidth`/`escalatorCorridorHalf`, `sim/openings.ts`, `sim/exits.ts`, `RampBandSurfaces.ts`, `EscalatorModel.ts`) and Unity (`StationOutdoorConnections.cs` `StationRunGeometry`, `StationRampOpenings.cs`, `StationRampPlanning.cs`, `StationWalkGraphBuilder.cs`, `StationWalkGraphWorkspace.cs`, `VerticalModuleViews.cs`) in lockstep: widen the stainless outer shell (`side-skirt` `0.41 m` on 2 m / `0.62 m` on 3 m, reaching `width - 0.02 m` inside the exact `2.00 m` / `3.00 m` landing deck, truss `width - 0.08 m`) while moving balustrades (`1.38 m` / `2.04 m`) and step bands (`1.16 m` / `1.74 m`, ~58.5% step-to-shell ratio) inward, merge a `0.076 m` balustrade clamping plinth (`0.14..len - 0.14`) and outer-deck panel seams into the skirt, clamp `escalatorCorridorHalf` to `width / 2 - 0.01` so carving never crosses cell boundaries, inset `side-skirt` X end caps by `ESCALATOR_SURFACE_CLEARANCE` (`5 mm`) inside `[0, len]` so they never Z-fight the `truss` end planes, and inset wide `newel-shoe` outer flanks `5 mm` inside the skirt outer face (`skirtW - 0.020`). For escalator handrail arm selection across Web (`sim/world/World.ts`, `render/passengerModel.ts` `passengerDisplayedActivity`, `CrowdSystem.ts`) and Unity (`StationServiceRuntime.cs`, `AnimePeopleGenerator.cs` `DisplayedActivity`, `AnimeContact.cs`), positive lateral lane offset `(dy/length, -dx/length)` is the passenger's right, so `column > 0` (accounting for `RideReverse` in Unity) selects right arm (`7` / `Escalator`), `column < 0` selects left arm (`14` / `EscalatorLeft`), the unreachable middle column (`column === 0`) of a 3 m Web run uses `0` (idle), and wide riders carrying a hand-held purse/handbag on the handrail side drop the reach (`0` / `Walk` idle, preserving forward yaw) instead of reaching across into the middle of the belt. Verify with `game/test/escalators.test.mjs`, `ramp-passengers.test.mjs`, `passenger-view.test.mjs`, `ramp-join.test.mjs`, `module-build.test.mjs`, and Unity `VerticalModuleViewTests`, `StationRampJoinTests`, `StationServiceFrameTests`, and `AnimeContactTests`.

For elevator (`lift`) signage, stickers, and round push buttons, keep Web (`game/src/render/models/pieces/LiftDetail.ts`, `LiftModel.ts`) and Unity (`unity/Assets/StationDesigner/Runtime/App/Views/LiftArt.cs`, `VerticalModuleViews.Lift.cs`) in lockstep around the single shared `2048²` (`LIFT_ATLAS_LOGICAL = 1024`, `LIFT_ATLAS_SIZE = 2048`) Chinese/English atlas drawn by `drawLiftAtlas` and baked to `unity/Assets/StationDesigner/Resources/LiftArt/lift-atlas.png` via `node tools/unity-assets/export-lift-art.mjs` + `node tools/unity-assets/ensure-meta.mjs` (uncompressed trilinear Clamp sRGB, never CPU pseudo-ideograph strokes or 5×7 pixel text). Keep square landing header plates (`plateCell` / `LiftArt.Plate` at `y = 128..256`) separate from round brushed push-button faces (`buttonCell` / `LiftArt.Button` at `y = 768..896`), emit 24-segment circular cylinders and circular face discs (`atlasDisc` / `FDiscDecal`) for every interior and exterior push button (including the yellow alarm bell with its dark halo ring), and render the cabin `小心夹手` warning sticker as a 24-segment circular disc with full yellow bleed (no square grey border). Verify with `node tools/unity-assets/export-lift-art.mjs --check`, `game/test/module-build.test.mjs`, `unity/tests/asset-meta.test.mjs`, and Unity `LiftDetailTests`. For elevator shaft collision (`liftEnvelope` in `game/src/sim/placement.ts`, `StationFootprints.TryClearance` in Unity), keep the vertical envelope flush with the physical shaft `[lo + 1, hi + 1]` (and resolve `z ∈ [lo, hi]` in `liftAt` / `StationLiftRules.LiftInColumn` for cap-hover extensions) so escalators and stairs clearing the lift roof cap are allowed; verify with `game/test/lift.test.mjs` and Unity `StationLiftToolTests`.

| Path | Role |
| --- | --- |
| `GAME-SPEC.md` | Behavioral design specification — source of truth for *what* the game does. |
| `AGENTS.md` | Top-level repository rules for routing, live Unity Editor checks, performance logging, and interaction invariants. |
| `README.md`, `package.json`, `wrangler.jsonc` | Root documentation, cross-app npm scripts, and site Worker (`metro`) config. |
| `game/` | Standalone React 19 + Three.js + Web Worker game (own `package.json`, Vite config + `scripts/dev-routes.ts` route allowlist, `test/`, `worker/`, `wrangler.jsonc`, and shared Unity desktop UI in `src/unity-ui/`). |
| `unity/` | Unity 6 URP Windows desktop port (`Assets/StationDesigner/`, `scripts/metro-{editor,unity}.ps1`, `asset-recipes/`, `tests/`). |
| `web/` | Bilingual React 19 + Vite showcase site deployed at `stationdesigner.com/` (Chinese `/`, English `/en/`). |
| `art/`, `png/` | Generated bilingual Unity sheets (11 × 2 locales) and matching 3840-pixel PNGs in `art/4k/` and `png/`. |
| `model/` | Standalone Vite studio (`127.0.0.1:5175`, `/` routes to `anime-people.html` **People**, plus **Trains** and **Sound studio**, started by `npm start` or `npm run dev:model`; also deployable to `stationdesigner.com/studio/` via `model/wrangler.jsonc` + `model/worker/index.js` + R2 `stationdesigner-studio-assets`); feeds offline bakes only (never imported by `game/` runtime). |
| `stats/` | Cloudflare Worker (`metro-stats`) + D1 schema/scripts/tests for `/stats/` totals and `/stats/report` feedback/save-share board. |
| `video/` | Shipped bilingual gameplay demo MP4s, thumbnails, and authored demo-station inputs. |
| `worker/` | Root site Worker entry (`worker/index.js`) handling `/en/` language-pin rewrites. |
| `tools/` | Root Node/Python/PowerShell/.NET scripts for dev orchestration, art/asset bakes, browser checks, benchmarks, demo video, and Unity pipelines. See [references/tools-index.md](references/tools-index.md). |
| `design/` | Design references (`crowd-routing-plan.md`) and approved brand icon source (`design/icon/station-designer-blue-bold.png`). |

## Repo-Wide Engineering Rules

### Web and Unity Parity (Mandatory)

- **Every game change must be implemented in both the Web (`game/`) and Unity
  (`unity/`) versions of the game** — including simulation rules, placement and
  snapping, tools and previews, UI/controls, rendering, models/assets, and
  save/load compatibility — unless the user explicitly scopes the task to a
  single runtime.
- Keep data schemas, behavior, visuals, and tests in sync across both runtimes,
  and verify both the Web (`npm run test:game` / relevant `game/test/` suites)
  and Unity (`metro-editor.ps1` / `unity/tests/` suites) sides before finishing.

### Side-Mounted Wayfinding Signs & Shaped-Wall Mounting

- Keep `sign-bracket` (`cfg.bracketFace`) and all other wall-mounted objects (`cfg.wallFace` + optional `cfg.pillarId` on thick pillars) in sync across Web (`bracketFaces.ts`, `placement.ts`, `PieceBuilder.ts` `applyWallFace`) and Unity (`StationBracketFaces`, `StationWallAim`, `StationFootprints`, `ModulePlacement`). One scene pick selects the block course and exposed face, or the picked thick pillar.
- Wall-mounted line drags (`EquipmentTool.lineWallAim`/`buildLineModules` with `lineWall.localPoint` in Web; `StationCellTool.BeginModuleRun` + `StationModuleRuns.CloneForCell` with `HasWallLocalPoint`/`WallLocal{X,Y,Z}` and `ModulePoint = null` when `TargetModuleId = ""` in Unity) must probe the pressed wall face, derive the backing normal from `cell - place`, and carry the pressed local face point along every slot so `aimWallMountedFace` / `StationWallAim.SnapFixture` snaps each dragged piece (including dual-surface wall mounts) onto centered thin walls (`half-wall:cx/cy`) and half-walls (`half-wall:n/s/e/w`). Guard with Web `decor-line.test.mjs` and Unity `StationWallAimTests.WallMountedDecorDragsCleanlyAlongCenteredThinWallsAndHalfWalls`.
- Each plate or fixture sits flush and centres in the span that fully supports it (merging continuous coplanar spans across adjacent shaped/full blocks for multi-cell mounts). Plan diagonals turn 45°; upper and lower wedge ends use the supported span near the thick corner. Narrow `0.5 m` faces (thin wall corners and side/end faces of thin walls) and thick pillars (`size: 'thick'`, `radius = pillarWidth / 2 - 0.012`) are gated by the compact allowlist (`allowsNarrowWallFace` / `AllowsNarrowWallFace`: `sign-bracket`, `light-wall`, `light-spot`, `tunnel-junction-box`, wall-mounted `exit-light`). Keep the same saved face pose in hover, move, lighting, and committed views, and validate support and shaped-block clearance against the actual solid geometry.
- For emergency exit direction lights (`exit-light`, `疏散指示灯`, `security`/`安全` folder), the palette exposes two mount variants (`exit-light-wall` `壁挂` at `0.36 × 0.16 × 0.024 m` protruding slightly from walls/thick pillars, and flush `exit-light-floor` `地埋` `0.18 m` diameter × `0.004 m` disc) plus a `Tab`-cycled arrow direction tile (`exitLightArrow`: `left` `向左` / `right` `向右` / `both` `双向`, forwarded via `toolAdapter.ts` and `StationToolSelection.Setting("exitLightArrow")`) that saves `cfg.variant` as `<mount>-<arrow>`. Keep Web (`sim/exitLights.ts`, `ExitLightModel.ts`, `RoomNightLights.ts` dim green `exitPool`, `builderAttributes.ts`, `ActionRow.tsx`, `PickTool.ts`, excluded from `isExitType` and `isCitySpecificThumbnailId`, with 2 baked 132 px thumbnails) and Unity (`StationDocumentReader.KnownModuleTypes`, `StationGridRepair.GridModule`, `StationFootprints.cs`, `StationEditPlanning.cs` including `BlockChecked`, `StationModuleRuns.cs`, `StationCellTool.cs`, `StationPointerRouter.cs`, `StationExitLightArtwork.cs` using `Metro/Station Sign Face`, `StationModuleGroups.BuildExitLight`, `StationBulbLights.cs` always-on dim green spotlights, `ModuleViewKind.Generated` in `ModuleViews.cs` and `build-runtime-views.mjs`) in sync. Verify with `game/test/exit-lights.test.mjs`, `builder-attributes.test.mjs`, `menu-thumbnails.test.mjs`, `unity/tests/runtime-views.test.mjs`, and Unity `StationExitLightTests` (including end-to-end `StationModuleEdits.Apply` + `StationDocumentReader.Read` commit coverage).
- Regenerate `sign-bracket.png` and its index entry with `MENU_BASE_IDS=sign-bracket` when the model or tile framing changes. Verify with Web `booth-sign.test.mjs`, `wall-face-mount.test.mjs`, and Unity EditMode filter `StationWallAimTests`.

### Platform Screen Doors

- City-specific glass vinyl is painted by `PsdDecals.ts` for both Web and the
  Unity artwork provider. Keep moving glass, frames, arrows, bands and warning
  stickers attached to their door leaves.
- Screen doors follow the berthed train through opening, closing, pause and city
  presentation changes. Unity exploded trays retain independently animated
  screen leaves and sample the same motion frame as the train.
- For stub-end (`尽头`, `dir: 'terminal'`) platforms at a line terminus, keep Web
  (`sim/track.ts` `railLineDirection`, `PsdHeader.ts` `psdHeaderInfo`,
  `World.ts` `trainServices`) and Unity (`StationTrainPose.DestinationDirection`,
  `OpeningModuleViews.RequestFor` / `PsdHeaderFor`, `StationTvSchedule.TrackDirection`
  with station-name anchor cache invalidation) in sync: when the line's default
  direction terminates at `stationName.trim()`, flip `'up'` ↔ `'down'` so PSD
  headers and nearby PIDS TVs display the opposite outbound direction instead of
  `终点站 / Terminal`. Verify with `game/test/psd-header.test.mjs` and Unity
  `StationTrainAndRailParityTests.PsdHeaderTerminalMatchingWhitespaceFallbackAndAllFourArrowDirections`.
- In Unity, `StationPsdEndRules` resolves screen endpoints and straight or 90°
  joins between fixed panels. `StationModuleRuns` passes the preceding accepted
  panel through the shared placement resolver so drag preview and commit carry
  the same glass plane, sticker-facing side, and line assignment. Persist the
  length trim on the corner, carry the across-panel offset through straight
  continuations, record `cfg.line` on the 90° corner panel from its parent
  `platform-edge`, and inherit `cfg.line` across every subsequent snapped
  continuation, dragged run, and chained 90° turn (clearing stale `cfg.line`
  when moved onto open floor). `OpeningModuleViews.RequestFor` and
  `OpeningModuleRenderer.TryStageDelta` resolve panel lines through
  `StationPsdEndRules.ResolveLineId` (checking direct `platform-edge` corner,
  remembered `cfg.line`, then connected same-storey `psd-end` chains via
  `corner` / `IsEndJoin`) so legacy saves and live line-colour edits stay in
  sync. Verify turn directions, continuations, and line inheritance after
  save/reload with `StationPsdEndSnapTests`.
- Keep `psd-end` panels (`PsdModel.ts` `fixedSpan && !housingOnly`, Unity
  `OpeningModuleViews.BuildEnd`, and the promoted `PsdEnd` prefab/rigid LOD)
  free of track-edge `psd-threshold`, `psd-concrete-foundation`, and
  `psd-warning-strip` boxes so they never Z-fight solid floor blocks (`z <= 1`).
  Half-height fixed panels (`psd-end` and `platform-edge`) keep a `0.08 × 0.06 m`
  black bottom rail (`psd-fixed-bottom-rail`, `z = 1.00..1.06`, spanned between
  the 16 cm pillars in `BuildEnd` and included in `PsdReturnTrim.ProfileFromRun`),
  half-height sliding leaves keep a `0.04 × 0.06 m` bottom rail
  (`half-door-bottom-rail`), and `platform-edge` emits `psd-warning-strip` only
  across clear train doorways (`doorW - 0.08`). Verify with `psd-end.test.mjs`,
  `module-build.test.mjs`, and Unity `OpeningModuleViewTests`.
- For ground markings (`floor-mark-boarding` and `floor-mark-waiting`) along
  PSD edges, keep Web (`sim/floorDecor.ts` `platformEdgeDoorways` +
  `snapBoardingMark` + `snapFloorMarkRun`, `render/floorMarkArt.ts`,
  `render/models/pieces/FloorMarkModel.ts`, `render/models/pieces/PsdModel.ts`,
  `EquipmentTool.ts` `floorMarkRunCandidates`, `MoveSlice.ts` `floorMarkAnchor`)
  and Unity (`StationFootprints.cs`, `StationPlatformDoorways.CollectDoorways` +
  `SnapFloorMark` + `BuildRunMarks`, `OpeningModuleViews.cs`,
  `StationModuleRuns.RunSlots`/`PlanRun`/`PlanSnappedFloorMarks`,
  `tools/unity-assets/{export-printed.mjs,ReviewPrinted.cs}`) in sync:
  `floor-mark-waiting` is `3 × 1.5 m` with `#ffc52e` (`roughness: 0.85`, Unity
  `OpeningColour.YellowLine` `_Smoothness = 0.15f`), no top bar, two `0.085 m`
  lane lines, one flush centre alighting block arrow, and twin nearly-parallel
  side boarding block arrows; `platform-yellow-line` sits `1 mm` lower
  (`0.005 m` vs `0.006 m` floor-mark height) to prevent z-fighting. Single-click
  and dragged `waiting` placements snap behind an existing `boarding` strip
  (`1.4 m` back, `2.5 cm` gap) so both co-exist, or directly onto bare PSD
  doorways (`1.09 m` back, tucking `1 cm` into `platform-yellow-line`), falling
  back to normal grid spacing when no parallel doorway lies within snap reach
  (`1.5 m` boarding, `2.5 m` waiting). In Unity
  `StationPlacementPreview.TryBuildPrefabGhost`, always apply `draft.OffsetX` /
  `draft.OffsetY` directly for `floor-mark` ghosts (since `SetFloorMarkSnap`
  writes the draft fields rather than `cfg["offset"]`). Verify with
  `game/test/floor-decor.test.mjs`, `game/test/move.test.mjs`, and Unity
  `StationEquipmentParityTests.QueueInkSnapsToPsdDoorwayAndCoexistsBehindBoardingStrip`
  / `StationFenceAndDragPlacementTests.FloorMarkDragSnapsPreviewAndCommitToPsdDoorways`.

### Chunk & Suspended-Ceiling Depth Priority

- Keep coplanar placed objects (including `psd-end` covers/`psd-cover-panel`,
  fittings, and signage) strictly ahead of chunk/structure blocks and suspended
  ceilings via positive depth bias on chunk materials while leaving base
  `finish()` / `For()` materials unbiased `(0, 0)` and preserving existing
  negative-offset decals (`road`, `floor-mark`, `glass`, grid, previews):
  - **Structure blocks** (`s`/`f`/`g` passes; `StationSurfaceRole` ≠ `Ceiling`):
    factor `1`, units `2`.
  - **Suspended ceilings** (`c` pass; `StationSurfaceRole.Ceiling`):
    factor `2`, units `4`.
- Keep Web (`MaterialSet.chunkFinish` in `game/src/render/materials.ts` used by
  `ChunkSystem.ts`, optional on the interface for minimal chunk test mocks) and
  Unity (`_OffsetFactor`/`_OffsetUnits` + `Offset[_OffsetFactor], [_OffsetUnits]`
  across `ForwardLit`/`DepthOnly`/`DepthNormals` in `StationFinish.shader`,
  `StationFinishLibrary.ForChunk` used by `StationCellView.cs` and
  `StationExplodedTrayBuilder.cs`) in sync. Verify with
  `game/test/chunk-depth-priority.test.mjs` and Unity
  `StationFinishLibraryTests.ChunkMaterialsPushBackBehindObjectsAndCeilingsStepFurther`.

### Whole-Face Paint Flood & Slope-Cut Exposure

- Keep vertical wall face exposure, whole-face (`surface`) flooding, and
  contact-finish preservation in sync across Web (`rampSurface.ts`
  `slopePatchesExposeFace`, `contactFinishes.ts` `slopeCutExposesBoundary` /
  `clearContactFinishes`, `Paint.ts` `facePresent` / `fillSurface`,
  `stationGeometry.ts` `slopes`, `PaintTool.ts`, `PickTool.ts`,
  `StationSlice.ts`, `State.ts`) and Unity (`StationFinishEdits.cs`
  `StationSlopePatch` / `SlopePatchesExposeFace` / `SlopeCutExposesBoundary` /
  `StationCellRules.SlopePatchesResolver` / `StationPaintSnapshot` /
  `FacePresentCore` / `FloodRegion`, `StationRampOpenings.cs`
  `SlopePatchesFromCuts` / `BuildSlopePatches` / `StairCutKeysFromCuts`,
  `StationCellView.cs`, `StationPaintTool.cs`, `StationCellNormalization.cs`,
  `StationLocalEdit.cs`, `StationDocumentStreamingReader.cs`,
  `StationSaveCandidate.cs`):
  - **Slope-exposed wall faces**: A solid neighbour cell shaved by a stair or
    escalator `SlopeCut` below `1 - 1e-8` along the shared vertical boundary
    edge leaves the adjacent wall face paintable, floodable, and preserved by
    commit/save normalization. Uncut or `base >= 1` full-height neighbours stay
    blocked.
  - **Floor-level clamping**: Vertical whole-face floods stay within the
    anchor's floor band (`floorBand` / `StationFloors.Band`) and stop at floor
    boundaries instead of climbing into adjacent storeys.
  - **Stair and module exclusion**: Horizontal `top` whole-face floods exclude
    stair-owned sloped ground cuts (`cut.noFill` / `cut.NoFill`), and Unity
    `StationPaintTool.TryResolveFace` rejects module hits (`HasModule &&
    ModuleWins`) rather than flooding the cell underneath a stair or placed
    object.
  - **45° `tri-plan` diagonal walls**: When flooding a `tri-plan:<side>` slope
    face (`triangleSlopeFace('plan', side)`), step diagonally along
    `(±1, ±1, 0)` for `n`/`s` or `(±1, ∓1, 0)` for `e`/`w` plus `(0, 0, ±1)`,
    and restrict the walk to cells with the same `tri-plan` side so flat walls
    and perpendicular slopes sharing `'e'`/`'w'` never merge.
  - **Async progressive hover previews & same-surface cache**: In both `surface`
    (`整面`) and `volume` (`整块`) modes, show only the single pointed cell/face
    immediately and dispatch a non-blocking background search that streams
    newly discovered targets in batches of `10, 50, 100, 200, 500, 1000, ...`
    (Unity: `StationFinishEdits.FloodRegionProgressive` /
    `VolumeFacesProgressive`, `Task.Run` + `ConcurrentQueue` in
    `StationPaintTool.cs`, per-frame `PumpProgressivePreview` from
    `StationGameHost.Update()`, and batched `StationPlacementPreview.AppendFaceBatch`
    / `AppendFaceTargetBatch`; Web: `Paint.ts` `surfaceRegionProgressive` /
    `volumeFacesProgressive`, `app/tools/paintPreviewWorker.ts`, `PaintTool.ts`
    rAF pump, and `GhostSystem.appendFaceGhost` / `appendMultiFaceGhost`).
    Maintain a cell-membership set for the active/cached surface or cuboid so
    moving the pointer onto another cell in the same surface/volume skips
    regeneration completely; cancel in-flight jobs on leave, retarget, or commit.
    Whole-face (`整面`) and paint gestures cap at `MAX_PAINT_CELLS = 30_000`
    (`MaxPaintCells`, covering the entire Tianhe Park `-5 m` floor), refuse whole
    on commit (`over-limit` / `drag_area_too_large`), and return/flush all explored
    cells (`limit + 1`) so hover and click previews color the entire explored
    surface red rather than a single cell.
  - **Drag-rectangle size numbers**: Keep material drag size badges in lockstep
    across Web (`app/tools/geometry/faces.ts` `planeDimensions` + `PaintTool.ts`
    `showMeasure` / `clearMeasure` on horizontal `top`/`bottom`, vertical `e`/`w`
    and `n`/`s`, and roof drags) and Unity (`StationPaintTool.cs`
    `StationPaintPreview.Length`/`Width` + `PlaneMeasure` + `measure: { length, width }`
    JSON + `game/src/unity-ui/pointerMeasure.ts` `wantsPaintMeasure`/`paintMeasureText`
    + `game/src/unity-ui/main.tsx`), keeping hover and non-rectangle `pick`/`surface`
    previews unmeasured.
- Verify with `game/test/surfaces.test.mjs`, `game/test/paint-mode.test.mjs`,
  `unity/tests/pointer-measure.test.mjs`, and Unity EditMode filters
  `WholeWallFlood`, `StationCellPlannerTests`, and `StationCellToolTests`.

### Bilingual URL-Pinned i18n

- Chinese is the default at `/`, `/game/`, and `/stats/`.
  English is pinned under `/en/`, `/game/en/`, and
  `/stats/en/` (benchmark route: `/game/benchmark[/en]`).
- Only two game builds exist: the Three.js web app (`game/`) and the Unity Windows
  `.exe` desktop player (`unity/`). `game/scripts/dev-routes.ts`,
  `game/worker/index.js`, and `tools/preview.mjs` enforce an explicit client route
  allowlist so retired `/unity` and `/game/unity` routes return `404`.
- Every built-in player-facing string (UI labels, tooltips, notices, decals,
  canvas text, art sheets) must live in its owning catalogue — never add inline
  language ternaries, local maps, or manual call-site replacements:
  - **Game**: `game/src/sim/i18n/messages.ts` via `game/src/sim/i18n.ts`
    (`t`, `msg`, `translate`, `tForLanguage`).
  - **Site**: `web/src/i18n.js` (chrome) and `web/src/artworks.js` (sheet copy).
  - **Concept art**: `tools/sheet-i18n.mjs` (reuses exact game catalogue labels;
    `sheetText` where width affects layout).
- Keep authored station names, sign text, and line termini untouched; fixed
  English glosses on bilingual physical signs belong in `printed_*` catalogue
  keys so UI language toggles preserve them.
- **Unity bridge selections**: C# `state.edit.selectionLabel` carries a raw
  record type for modules (`platform-edge`). Adopt it through `moduleLabel()` in
  `game/src/unity-ui/main.tsx` so the shared `InfoCard` renders the catalogue
  label and `translate()` follows the player's language (`站台门` /
  `Platform doors`). Keep staff roles (`msg("staff_role_<role>")`), passengers
  (`passenger_value`), and cell coordinates on their existing paths; never print
  a module type verbatim.
- After copy or text-rendering changes, run `npm run audit:i18n` from the repo
  root (AST-checks direct JSX, attribute, canvas `fillText`/`strokeText`, and
  `drawModelText` sinks; review indirect data paths by hand).

### UI Size Tiles

- Every player-facing builder size tile (`width`, `length`, `height`) with 2–7
  options uses the shared ladder in `game/src/sim/scaleLabels.ts`
  (`sizeScaleLabel`). Do not hand-write a one-off scale or append metres to an
  action tile — the dimension mark carries the exact size.
  - **Width** 窄/宽: 2 = 窄/宽 · 3 = 窄/中/宽 ·
    4 = 超窄/窄/宽/超宽 · 5 = 超窄/窄/中/宽/超宽 ·
    6 = 极窄/超窄/窄/宽/超宽/极宽 ·
    7 = 极窄/超窄/窄/中/宽/超宽/极宽
  - **Length** 短/长: 2 = 短/长 · 3 = 短/中/长 ·
    4 = 超短/短/长/超长 · 5 = 超短/短/中/长/超长 ·
    6 = 极短/超短/短/长/超长/极长 ·
    7 = 极短/超短/短/中/长/超长/极长
  - **Height** 矮/高: 2 = 矮/高 · 3 = 矮/中/高 ·
    4 = 超矮/矮/高/超高 · 5 = 超矮/矮/中/高/超高 ·
    6 = 极矮/超矮/矮/高/超高/极高 ·
    7 = 极矮/超矮/矮/中/高/超高/极高
- Route exit, road, curtain wall, mirror, escalator/walkway, bench/door,
  counter, pillar, lift interval, ramp, track run, roof, stair, and the 7-rung
  间隔 (line spacing) labels through `sizeScaleLabel`; keep semantic pairs
  (小/大, 半高/全高, 平铺/凸起) out of the scale. Keep `<SpacingTile />` as the
  **last** tile rendered in `ActionRow.tsx` (`ActionTiles`) for every piece
  where `supportsLinePlacement` is true. Verify with
  `game/test/builder-attributes.test.mjs` and `game/test/decor-line.test.mjs`.
- **Station-name calligraphy custom ink colour (`cfg.colour`)**: Keep optional
  custom ink colour (`normalizeCalligraphyColour` / `StationCalligraphy.NormalizeColour`,
  lowercase `#rrggbb`, omitted when unset/default) in sync across Web
  (`sim/calligraphy.ts`, `calligraphyFace.ts`, `CalligraphyModel.ts`,
  `PieceBuilder.ts`, `PlateSystem.ts`, `moduleGhostKey.ts`, `sweep.ts`,
  `ToolSlice.ts`, `PickSlice.ts`, `PickTool.ts`, `catalog.ts`, `Equipment.ts`,
  **both** `createModule` sites in `EquipmentTool.ts`, and the pure-DOM
  `ColourTile` popover in `ActionRow.tsx` placed before `<SpacingTile />`) and
  Unity (`toolAdapter.ts`, `calligraphyFaceProvider.ts`, `StationCalligraphy.cs`,
  `StationEditPlanning.cs`, `StationModuleRuns.cs`, `StationCellEditPlanning.cs`,
  `StationCellTool.cs`, `StationPointerRouter.cs`, `StationCalligraphyArtwork.cs`,
  `StationCalligraphyFaceCache.cs`; `"colour"` is already in `StringConfigKeys`).
  Append `|ink=<hex>` to plate/cache `ContentKey`s only when a custom colour is
  set so default keys stay unchanged. In `StationEditPlanning.cs`, pass
  `candidate.Set("colour", inkColour)` (string overload is `(key, value)`,
  unlike the `(bool value, string key)` overload used for `showEnglish`).
  Verify with `game/test/calligraphy.test.mjs`,
  `game/test/builder-attributes.test.mjs`, `unity/tests/tool-adapter.test.mjs`,
  `unity/tests/calligraphy-face.test.mjs`, and Unity EditMode
  `StationCalligraphyBridgeTests`.

### Shared Branding

- Approved single source: `design/icon/station-designer-blue-bold.png`.
- Run `node tools/prepare-brand-icon.mjs` from the repo root to regenerate all
  browser and stats icons in sync:
  - `web/src/assets/brand/station-designer-mark.png` (512 px transparent
    silhouette for CSS-tinted `BrandMark`)
  - `web/src/assets/brand/`, `game/src/assets/brand/`, & `model/src/assets/brand/`:
    `favicon.png` (64 px) and `apple-touch-icon.png` (180 px)
  - `stats/favicon.js` (64 px data URI) and `stats/brand-mark.js` (96 px
    transparent silhouette data URI)
- The standalone Windows launcher
  (`tools/unity-windows-bundle/StationDesignerLauncher.csproj`) embeds
  `tools/unity-windows-bundle/StationDesigner.ico`.

### Interaction, Verification & Unity Discipline

- **Platform placement** requires an existing line in both runtimes. Resolve
  the selected line or fall back to the first saved line. With no lines, show
  the localized Lines panel guidance and leave the document and undo history
  untouched. Keep preview and commit checks aligned in `PlatformTool` /
  `RailSlice` and Unity's `StationRailPlanner`, keep line selector tiles displaying
  actual line names (`lineTileLabel`), and keep surface platform rail previews
  aligned across Three.js (`GhostSystem` + `TrackModel` `aboveFloorOnly`) and
  Unity (`StationPlacementPreview.ShowSurfacePlatformRail` + `StationRailMeshes`
  `AboveFloorOnly`).
- **Custom floor elevations (`floors`) & standalone `0 m` ground rule**: Stations
  define up to 15 editable floor elevations (`floors: FloorDef[]`, default
  `B8:-40 .. B1:-5, 1F:0 .. 7F:+30` in `sim/floors.ts` / `StationFloors.cs`;
  legacy saves without `floors` derive the 5 m ladder from `levelBase` with
  `1F = levelBase`). `ViewCube.tsx` edits floors via a drag-only `-40..+30 m`
  vertical ruler (1 m minimum squeeze, underground `<= -1 m` / above-ground
  `>= 0 m` partition, one-time commit on Apply/close). On Unity hosts,
  `ViewSlice.setFloors` (and legacy `setLevelBase`) delegates through
  `stationHostCommit().commitFloors` → revisioned `edit.floors`
  (`StationHostEdits.TryPlanFloors`, never mutating local `station.floors` /
  `activeZ` ahead of host commit); Unity classifies floor edits as `Structural`,
  rebuilds storey bands, snaps `ActiveLevel` + editing grid height, and preserves
  `floors` through Bridge v2 deltas, undo/redo, and save/reopen. There is **no
  standalone `G` level**: all `z = 0` **cells** (default virtual ground,
  `painted-ground`, authored blocks, and walls alike) are assigned uniformly to
  `floorBand(0)` in the single ground pass (`g` / `StationSurfaceRole.Ground`)
  with no split-ground band override, no `userData.wall` flag on pass `g`, and
  `nonOccluding` exclusion for non-ground passes so `隐藏地面` hides every `z = 0`
  cell together without leaving adjacent `z = -1` / `z = 1` blocks hollow
  (`ChunkSystem.ts` / `chunkMesher.ts` / `StationCellMesher.cs` /
  `StationCellMeshWorkspace.cs`). Non-cell `0 m`-based external modules (`exit`,
  `stair`, `escalator`, `lift`, `walkway`, outdoor `pillar`, `road`, `sidewalk`,
  `lawn`, `tree`, `fence`, `busstop`, `guidepost`, `traffic-light`,
  `street-lamp`, `door`) and street crowd/staff/contact-shadows still use
  `groundDisplayBand` / `floorBandOrGround` when `1F != 0` (while `z < 0` pillars
  stay in `B1`); both `ceilingCells.ts` and `StationCellMesher.cs` /
  `StationCellMeshWorkspace.cs` exclude virtual/painted/untagged `z = 0` ground
  cells from suspended-ceiling inference. For `隐藏地面` (`hideGround` /
  `HideGround`), keep Web (`levelSlicing.ts` `isGradeModule`, `ModuleSystem.ts`,
  `LevelSystem.ts`) and Unity (`StationViewFeature.IsGradeModule`,
  `RoleOfModule`, `StationScenePicker.ModuleRoleForVisibility`,
  `StationInstancedPrefabChunk.Build`/`RegisterInto`, `StationFamilyRenderers`
  `OutdoorChunkKey`, and `StationModuleGroups` `EquipChunkKey`/`SurfaceGroup` +
  grass buckets) in sync: bind every non-structural module anchored at `z = 0`
  (`sidewalk`, `lawn`/grass, `tree`, `road`, `street-lamp`, `traffic-light`,
  `fence`, `bench`, `bin`, `busstop`, etc.) to `HideGround` (propagating
  `GradeOwned` on instanced prefab/surface/grass chunks), while keeping `z != 0`
  decor and `z = 0` entrance/exit or structural assemblies (`exit`, `guidepost`,
  `track`, `platform-edge`, `psd`, `psd-end`, `stair`, `escalator`, `lift`,
  `walkway`, `glass`, `door`, `roof`, `pillar`, `hanger`) visible. Verify with
  `game/test/ground-visibility.test.mjs` and Unity `StationVisibilityTests`.
- **Storey slicing (`显示其他层` / `hideAbove`)**: Keep Web (`levelSlicing.ts` /
  `LevelSystem.ts`) and Unity (`StationVisibility.cs`) aligned: `hideAbove`
  hides upper storeys only on **occupied underground** levels (`activeZ < 0` and
  built non-ground geometry) so street/plaza levels do not blanket underground
  rooms. At grade (`activeZ >= 0`) and above — or on any empty storey — upper
  storeys (slabs, non-active chunk walls, equipment, roofs, elevated trains, and
  Unity actors) draw as 35% transparent ghosts, with `隐藏天花板` (`autoCeiling`)
  lifting supported ceilings while keeping unsupported plates and roofs
  (`隐藏屋顶` owns roofs) and Unity's `ApplyLevelChange` tracking
  `lastAppliedHideAbove` across `0 m` transitions.

- **Camera WASD pan speed & max zoom**: Keep Web (`CameraSystem.ts` `cameraMoveSpeed`,
  `minDistance = 2`, `orthoZoom` min `0.03`) and Unity (`StationCameraState.cs`
  `StationCameraMath.MoveSpeedForSpan`, `MinDistance = 2f`, `OrthoZoomMin = 0.03f`)
  in sync: compute world pan speed from visible vertical span (`2 * distance * tan(fov/2)`
  in perspective, `2 * orthoSize` in ortho), scaling inversely with zoom below the 40 m
  framing reference span and linearly above it, capped at `30 m/s` normal (`MAX_BASE_PAN_SPEED` /
  `MaxBasePanSpeed`), `60 m/s` with Shift (`3×`, `MAX_SHIFT_PAN_SPEED` / `MaxShiftPanSpeed`),
  and `10 m/s` with Alt (`1/3×`, `MAX_SLOW_PAN_SPEED` / `MaxSlowPanSpeed`; Shift+Alt cancels
  to normal, `Ctrl+Alt`/AltGr ignored, tutorial step 1 documents both `Shift` and `Alt`).
  Verify with Web `camera-orbit`/`camera-vertical-pan`/`tutorial`, Unity Node
  `keyboard-navigation`, and Unity `StationCameraTests` / `StationCameraVisibilityParityTests`.
- **Custom time-of-day slider (`当前时刻` / `Time of day`)**: Keep custom
  time-of-day scrubbing strictly inside the floating `客流` (`TimePanel.tsx`)
  window via the shared `TimeOfDaySlider.tsx` (`<Slider>`, `00:00..23:59`,
  1-minute step) — leave the top-level inspector `ClockCard.tsx` as a read-only
  button card that opens `TimePanel`. Route scrubs through
  `simTimeAtTimeOfDay` (`sim/clock.ts`) and `seekToTimeOfDay` (`SimSlice.ts` →
  worker `{ type: 'seek', seconds }` in Web; `simulationAdapter.ts` →
  `sim.seek { simTimeSeconds }` gated by `available.seek` in Unity, with
  `stationBridge.ts` folding `payload.clock` / `payload.simulationCapabilities`
  directly on `ack` replies so the clock updates without waiting for the 10 Hz
  heartbeat) without pushing undo frames. Verify with `game/test/line-edit.test.mjs`,
  `unity/tests/simulation-playback.test.mjs`, and `unity/tests/ui-pointer-drag.test.mjs`.
- **Default 2027 calendar (`2027-01-01`, 29 holidays)**: Keep the default epoch
  `{ year: 2027, month: 1, day: 1 }` (Friday) and the 29 official 2027 放假 dates
  (`国办发明电〔2026〕10号`: 元旦 01-01…01-03, 春节 02-05…02-13, 清明节 04-03…04-05,
  劳动节 05-01…05-05, 端午节 06-09, 中秋节 09-15, 国庆节 10-01…10-07; no 调休 list)
  in lockstep across Web (`sim/clock.ts`, `build/model/State.ts`, `game/src/data/*.json`),
  Unity (`StationClock.cs`, `StationDayRepair.cs`, `StationDocumentReader.cs`,
  `StationDisplayTvArtwork.cs`, `StationModuleGroups.cs`, regenerated gitignored
  `unity/Assets/StationDesigner/Demos/*.metro.json`), and the clock oracle
  (`tools/unity-parity/record-station-clock.mjs` → `station-clock-oracle.json`).
  Verify with Web `clock`, `demand`, `line-edit`, `worker-preview`, `save`,
  `tools/unity-parity/export-station-documents.mjs --check`, and Unity
  `StationClockTests` / `StationSimParityTests` / `StationSimulationSessionTests` /
  `StationStatisticsTests`.
- **Stop simulation clock on save/demo/exploded loads**: Loading any save, demo
  save, new station, autosave, or exploded view must stop the simulation clock
  (`playing: false`) across both Web (`SimSlice.ts` `loadSim`/`initSim`,
  `ViewSlice.ts` `setExplodedView(true)`, `ViewFolder.tsx`) and Unity
  (`StationSessionProjection.Setup` `StartPlaying = false`,
  `StationSimulationHost.StagePrebuiltSession`, `StationGameHost.PauseSimulation`
  on yielded open and `!openInFlight` tick gating, and `StationExplodedView.Open`).
  Verify with `game/test/load-pause-clock.test.mjs`, `unity/tests/exploded-view.test.mjs`,
  and Unity `StationExplodedViewPlayTests.OpeningExplodedViewAndLoadingSavesStopTheSimulationClock`.
- **Single pick & preview isolation** (`AGENTS.md`): Resolve at most one scene
  pick per pointer event and keep interactive preview work separate from
  document commits, undo history, and worker rebuilds.
- **Build-outcome notices** (`state.edit.notice`): The C# router's published
  outcome is the only refusal the Unity player sees, so a **placement** must
  name the cell's own verdict (`equipment`, `opening`, `track`) or `occupied`
  (a block/street already there) — never the `nothing-to-do` code, which the
  shell renders as 此处没有可拆除的物品 and belongs to **erase** no-ops only.
  Keep `unity/Assets/StationDesigner/Runtime/App/StationCellTool.cs:Finish`
  and `game/src/unity-ui/editNotices.ts` aligned with the Web block table
  (`game/src/build/validation.ts:blockRefusalNotice`). Verify with
  `unity/tests/edit-notices.test.mjs` and `StationCellToolTests`.
- **Ceiling-hung object registration**: Resolve every non-hanger `isCeilingHung`
  family (`light`, `vent`, ceiling `sign`, `clock`, `tv`, non-post `cctv`,
  ceiling `monitor`) through one canonical ceiling-mount resolver in both
  runtimes — Web `resolveCeilingMount` / `hangCeilingLocal` in
  `game/src/sim/placement.ts` and Unity `StationCeilingAim.ResolveCeilingZ` +
  `StationCeilingMounts.Resolve` — with precedence `topBlockOver` /
  `directOverheadCeiling` (including all track/tunnel undersides at `track.z - 1`,
  round-tunnel shoulders, and flat thin roofs via `flatRoofUnderside` /
  `TryFlatRoofUnderside` across `plateSnap: 'lower'` at `roof.z`, `'upper'` at
  `roof.z + 0.75` with `Math.ceil(underside) - 1` anchoring / `-0.25` local,
  and default at `roof.z + 6`) → `hangerSupports` (supporting all 7 non-hanger
  ceiling-hung families including `light`, `vent`, and ceiling `monitor` with
  Web `models.ts` `raised(...)` roof-hanger lift) → explicit `ceilingAnchored`
  (keeping a prop at `m.z + 1` when a suspended ceiling or slab above it is
  deleted instead of pulling it upwards to a higher slab) → nearest real
  ceiling underside (unanchored only).
  Use the resolved ceiling for both rendering and collision (`flatEnvelope` /
  `blockEnvelope` and `StationFootprints.TryClearance(m, index)`), sizing
  non-light/non-vent ceiling-hung envelopes by each family's actual hanging drop
  (`ceilingHungDrop` / `StationFootprints.CeilingHungDrop`: `cctv` `0.5 m`,
  `sign` `0.9 m`, `clock` `1.1 m`, `tv`/`monitor` `1.3 m`, rather than a 3 m
  drop, so overhead props clear escalator/stair landings under full-storey
  ceilings while still colliding when hung too low into ramp headroom), never add
  raw `occupyingCells` at `m.z` for ceiling-hung modules in `moduleBlockedCells`
  or `StationCellEditPlanning.EnsureEquipmentOwnersAt` (preventing phantom
  floor-anchor refusals), and reconcile affected `(x, y)` columns on placement,
  move, and cell/track/hanger/thin-roof commits (`reconcileCeilingAfterEdit` in
  `StationSlice.ts` / `Cells.ts`; `StationCeilingAim.TryReconcile` in
  `StationEditPlanning.cs` / `StationLocalEdit.cs`, preserving props whose
  overhead ceiling was just removed in place with `ceilingAnchored: true`).
  Verify with Web `ceiling-fitting-clearance.test.mjs` and Unity
  `StationCeilingMountTests`.
- **Flat thin roof drag batching & rooftop floor placement**: Large-area
  1×1 thin roof (`type: 'roof'`, no variant) drags match `block` drag
  performance across both runtimes — Web validates homogeneous batches via
  `checkThinRoofBatch` (`sim/placement.ts` + `solidCellKeySet`, single
  `collisionCandidates` pass), skips sub-centimetre soffit hardware on
  `ctx.preview` (`RoofModel.ts`), avoids per-tile `Matrix4` clones and
  `JSON.stringify` keys (`roofPreview.ts`, `moduleGhostKey.ts`,
  `GhostSystem.ts`), and throttles drags `> 64` tiles to 50 ms
  (`TileEquipmentTool.ts`); Unity caches `RoofAt` per `StationIndex`, routes
  multi-tile thin-roof adds through `StationModulePlacement.PlanThinRoofBatch`
  (`StationEditPlanning.cs` / `StationRoofTool.cs`), and batches multi-tile
  thin-roof previews into retained dynamic `surfaceFillBatch` /
  `surfaceRefusedBatch` meshes (`StationPlacementPreview.cs`). Flat thin roofs
  also act as floor support for floor-standing equipment and (`plateSnap:
  'upper'` only) outdoor surfaces via `flatRoofFloorZ` / `flatRoofFloorLift` /
  `flatRoofFloorAt` (`sim/placement.ts`, `placementSurface.ts`) and Unity
  `StationFootprints.FlatRoofFloorZ` / `FlatRoofFloorLift` / `IsFlatRoofFloorAt`
  (`StationEditPlanning.cs`, `StationSurfacePlanning.cs`,
  `StationPointerRouter.cs`, `StationOutdoorSurfaceLift.cs`): `upper` sits
  flush at `roof.z` (`0 m` lift), while `lower` (`roof.z - 1`) and default
  (`roof.z + 5`) lift floor equipment by `+0.25 m` (`ROOF_THICKNESS`) in both
  collision envelopes and rendering while leaving underside ceiling hits
  untouched. Verify with Web `roof-preview.test.mjs` and Unity
  `StationRoofTests`.
- **Deterministic regressions & diff audit**: Pair every behavior change with
  deterministic regressions in its owning suite, run the full owning suite
  (plus targeted browser checks for UI/render changes), and review
  `git diff --check` before committing.
- **Unity workflows**: Use `unity/scripts/metro-editor.ps1` for live Editor C#,
  scene, and EditMode/PlayMode checks (see
  [12-live-editor-workflow.md](../../../unity/plan/12-live-editor-workflow.md));
  keep isolated batches and Windows builds in `unity/scripts/metro-unity.ps1`.
- **PowerShell 5.1**: `&&` is invalid on Windows PowerShell 5.1 — separate
  commands with `;` or run individually.

### Open Track in Three.js and Unity

- The 轨道 (Track) tool extends an existing run. Keep the `bridge` palette ID
  and `cfg.bridge` save flag for compatibility. `cfg.bridgeRailing: 'none'`
  represents 无 (None). Saves with no railing field default to `railing`.
  Platforms, open tracks, and tunnels also support ballasted (`有砟`,
  `cfg.trackBed: 'ballast'`) vs ballastless concrete (`无砟`, default omitted)
  track beds (`game/test/track-ballast.test.mjs`).
- Keep placement, preview, ground openings, and save repair in sync across
  both runtimes. Open runs at 0–2 m stay pier-free, and **every non-tunnel
  track** (both platform and open/bridge runs) at 0 m and 1 m cuts the `z = 0`
  street course via `trackCutsGround` / `StationFootprints.TrackCutsGround`
  (since `z = 1` tracks recess their bed into `z = 0`). At 3 m and above,
  derive supports per complete eight-metre bay where there is clearance under
  the deck.
- Every track (platform, tunnel, and bridge) excavates and reserves **both `z`
  and `z - 1`** (`trackBedCells` / `isTrackCell` in `game/src/sim/placement.ts`
  and `IsTrackCell` / `IsCourseAllowed` in `StationCellEditPlanning.cs`, while
  keeping auto-floor merge footprints on `z` only) so blocks, cuts, ceilings,
  and auto-walls from below cannot bury the recessed trench. Both load paths
  (`clearTrackBedCells` in `game/src/build/model/State.ts`;
  `StationCellNormalization.StripTrackBedCellsInPlace` and
  `StationDocumentStreamingReader` in Unity) strip legacy buried solid cells in
  `z`/`z - 1` before contact-finish clearing (guarded by `rail.test.mjs`,
  `demo.test.mjs`, and `StationRailToolTests`).
- **Scoped auto-wall delta reconciliation**: `addFloor`/`removeFloor`
  (`reconcileEditedAutoWalls` in `game/src/build/model/Floors.ts`) and Unity's
  `PlanAutoFloor`/`PlanRemoveCells` (`AppendAutoWallSync` in
  `StationCellEditPlanning.cs`) diff pre-edit vs post-edit outer-edge
  `auto-floor` columns (`after \ before` gained, `before \ after` lost unless
  still owned by an overlapping floor) instead of reconciling every `auto-wall`
  across the entire storey. Unrelated painted/kept auto-walls elsewhere on the
  storey are never silently deleted, and previously deleted auto-wall blocks are
  never resurrected (guarded by `walls.test.mjs` and
  `auto-wall-edits-oracle.json`).
- **Fence & sound-barrier snapping and end-cap beams**: Centre-line fences
  (`glass`, `gate`, `iron`, `steel-blue`, `road-hoop`, `street-picket`) and doorless gates never snap to
  edge-offset (`±0.34 m`) ground sound barriers or bridge railings
  (`sound-barrier`, `sound-barrier-half`, `bridge-railing`) in either Web
  (`sim/fences.ts`, `sim/placement.ts`, `GateModel.ts`, `GhostSystem.ts`) or
  Unity (`StationFenceConnections`, `OpeningModuleViews`,
  `StationConnectionDependencies`, `StationPlacementPreview`). Ground barrier
  runs (`noiseBarrierCaps` / `StationFenceConnections.NoiseBarrierCaps`) and
  bridge track barriers/railings (`bridgeBarrierCaps` /
  `StationModuleGroups.ResolveBridgeBarrierCaps`) cap every open end with a
  flush vertical beam (`BridgeNoiseBarrier`, `BridgeRailing`,
  `OutdoorModuleViews`, `StationRailMeshes`) unless continued on the exact same
  block edge / barrier line by an equally tall or taller barrier (or a
  neighbouring gantry upright); interior uncapped ground barriers retain static
  GPU instancing in Unity (`TryResolveStaticPose`). Verify with `fence.test.mjs`,
  `fence-preview.test.mjs`, `overground.test.mjs`, `OutdoorModuleViewTests`,
  and `StationRailGeometryTests`.
- White hoop (`fence-road-hoop`) and black picket (`fence-street-picket`)
  fences are 1 m centre-line variants. Keep geometry in `RoadsideFence.ts`
  and Unity's `OutdoorModuleViews.BuildRoadsideFence` aligned for isolated
  panels, runs, corners, placement previews, and clipped stair-landing ends.
  Export isolated Unity prefabs through `export-barrier.mjs` and
  `ReviewBarrier.cs`, register the recipe and runtime view, and bake rigid LODs
  for the affected prefabs. Refresh both shared palette thumbnails using
  `MENU_BASE_IDS=fence-road-hoop,fence-street-picket`. Verify variant
  round-tripping, eyedropper selection, and connected geometry with
  `fence.test.mjs`, `pick-tool.test.mjs`, and
  `StationFenceAndDragPlacementTests`.
- Check `game/test/overground.test.mjs` and Unity's `StationRailToolTests` and
  `StationRailGeometryTests` when changing these rules. Unity applies railing
  changes to selected tracks through the revisioned `edit.rail.railing` edit.

### Stair Finishes, Handrails, and Platform Lifts

- For concrete and granite grain, use the [shared finish bake workflow](../metro-unity-assets/SKILL.md#finishes-posters-city-line-maps--train-marks). Check a close stair and wall view plus a floor at a shallow viewing angle.
- Keep Three.js `StairModel` / `StairDetails` and Unity `VerticalModuleViews` aligned for tread and landing joints, anti-slip strips, riser markers, vertical stringer/soffit ends with 1 mm-inset top/bottom `stair-end-cap` bulkheads sealing the soffit-to-step cavities, and bracketed handrails where blocks replace balustrades.
- Keep stair glass handrails round stainless steel. Fences on outer landing cells stop at the balustrade face, including preview and retained rebuilds. A fence beside a landing shares its steel receiver with the stair rail.
- In Unity, use the shared `StationGlazing` surface for stair glass. Keep each flight side and landing edge in its own coplanar renderer so the reflection pass can resolve the pane's thin axis.
- Full stairs save the optional `cfg.stairLift` side relative to looking uphill from the lower landing. The folded model is decorative. The builder tile shows 升降椅（无）/（左）/（右） with two outlined bars and fills the selected side. Keep placement previews, eyedropper settings, and the Unity tool bridge in sync.
- `楼梯块` (`stair-block`) is a standalone top-level tile in `通道` (`access`, `RAIL_ORDER.access` beside `楼梯`, excluded from the `stair` variant family via `isStairFamilyType` while keeping `isStairType('stair-block') === true`) across the shared Web and Unity React build rail; rebuild `game/dist-unity-ui/` (`npm --prefix game run build:unity-ui`) when changing rail layout so Unity Editor and Desktop stay in sync.
- Verify with Web `bay`, `builder-attributes`, `rail-families`, and `module-build`, plus Unity `tool-adapter.test.mjs`, `VerticalModuleViewTests`, and `StationGlassPanelTests`.

### Escalators and Moving Walkways

Keep stair–escalator infill on the shared body span. Fit its plain steel pan to
the escalator skirt crown and stair stringer, below both handrails. Mixed pairs
can join at the same landing elevations with up to one cell of end offset.
Reserve the rounded handrail cap and domes for escalator pairs.

Use the [ramp model reference](../metro-game-render/references/models-and-snapping.md#equipment-structural--street-models)
for the shared Glass / Steel finish, fitted connectors, landing plates and kick
plates. Keep the upper-landing slab recess synchronized in Web and Unity.

### Station Security Screening

### Equipment Cabinets

- The 设备柜 family provides switchgear, regulated power, automation and power
  distribution variants. Legacy records without `cfg.variant` use switchgear.
  All variants reserve a 3 × 1 m footprint and use matte painted steel, printed
  door artwork, scaled controls and distinct handles.
- Keep Web's `electricalCabinets.ts`, `ElectricalCabinetModel.ts`, palette,
  picker, sweep and preview identity aligned with Unity's placement and view
  resolver. Export the fixture family with `tools/unity-assets/export-fixture.mjs`
  and update its prefabs, rigid LODs, recipes and menu thumbnails together.
- Verify `floor-decor`, `pick-tool`, `sweep`, `rail-families`,
  `menu-thumbnails`, Unity cabinet placement and view resolution.
- The `ac-unit` (空调风机) build-rail family (`sim/acUnits.ts`, `catalog.ts` `__ac-unit`)
  provides the large commercial chiller (`ac-unit`, `大型`, `AcUnitModel.ts` + `AcUnitArt.ts`,
  `3 × 2 × 2.7 m` with unstretched physical-UV welded steel plates, 10 mm dark seams, Z-up
  rooftop reflection map, multi-layer coil fins/louvers, twin Venturi axial fans,
  insulated/copper pipes, brass manifold gauges, and weatherproof disconnect box) and the
  dual-surface compact split-AC outdoor condenser (`ac-unit-compact`, `小型`,
  `AcUnitCompactModel.ts`, `1 × 1 m`, `0.66 m` ground on rubber sleeper feet or `0.06..0.94 m`
  wall-mounted on galvanized triangular L-brackets flush at `y = -0.500`, featuring a true
  40-segment circular extruded cutout, rolled Venturi bezel, 3 pitched blades, 9 concentric
  circular wire grille rings + 8 radial spokes, front-right louvers, left/rear coil fins,
  brass flare valves, insulated refrigerant & condensate pipes, and cables). `ac-unit-compact`
  is a dual-surface tile (`isDualSurfaceType`, hover surfaces `['ground', 'wall']`) that
  auto-switches between floor (`cfg: { variant: 'compact' }`, supporting `center`/`edge`/`front`
  tile alignment, blocking walkers, and serving as a mechanic target) and wall
  (`cfg: { variant: 'compact', mount: 'wall' }`, anchored to the aimed course, leaving the floor
  walkable, and skipped by mechanics) across placement, line drags, live move (`MoveSlice.ts` /
  `StationEditPlanning.cs`), and delete sweeps (`ac-unit`, `ac-unit-compact`,
  `ac-unit-compact:wall`). Export via `tools/unity-assets/export-fixture.mjs` (`--compact-ac`
  for compact ground/wall), import/promote `ac-unit*.glb`, `AcUnitCompact{,Wall}.prefab`, and
  independent `High`/`Balanced`/`Low` tier prefabs (`CompactAcImporter.cs` /
  `metro-unity.ps1 -Task import-compact-ac`, `catalogue.json`, `runtime-views.json`,
  `RuntimeCatalogue.asset`), refresh `ac-unit-compact.png` (`MENU_BASE_IDS=ac-unit-compact`),
  and verify with Web `floor-decor`, `rail-placement-hover`, `sweep`, `model-detail`,
  `audit-runtime-models.mjs`, `unity/tests/runtime-views.test.mjs`, and Unity
  `StationDecorTests` / `StationModelLodTests`.
- The fire cabinet family (`ExtinguisherModel.ts` + `ExtinguisherArt.ts`, footprints in
  `extinguishers.ts` and `StationFootprints.cs`) provides native steel `compact`
  (`0.50 × 0.35 × 0.50 m`) and `standard` (`0.60 × 0.38 × 0.80 m`) cabinets plus the
  double-glazed `glass` (`1.50 × 0.50 × 2.00 m`, 微型消防站) cabinet with frame
  fasteners/counterbores, miter seams, barrel hinges, louvers, `fire-chrome` hardware
  (`StationCommonMaterials.cs`), and sculpted interior firefighting gear (`512×512`
  gear atlas, opaque helmet visors); export via `tools/unity-assets/export-concourse.mjs`
  (`prove-model.ps1 -Family concourse`), promote `extinguisher*.glb` GUID-safely, rebake
  `Extinguisher*` rigid LODs + `RuntimeCatalogue.asset`, refresh Web menu thumbnails, and
  verify with `decor`, `model-detail`, `module-build`, and `npm run test:unity`.
- The trackside `rail-signal` (信号机, `RailSignalModel.ts`, `0.293 × 0.293 × 1.000 m` at
  `RAIL_SIGNAL_SCALE = 1 / 2.59`) builds `signal-concrete-base`/`signal-concrete-post`
  with `finishSlab` (carrying finish vertex colors) and material-merged static hardware
  buckets for stacked cast lamp modules with inter-module gasket gaps, hinged rear access
  hatches with twin stainless barrel hinges and quick-release clasps, rain-shedding side
  and rear louvers, bolted lens bezels with thick tapered 3D visors, an anchor-bolted base
  flange, blue enamel `S901` ID badge, trackside terminal and yellow-capped transponder
  boxes, and corrugated armored conduits/color-coded wires, while keeping `signal-lamp-0/1/2`
  unobstructed for live red/green aspect swapping (`setRailSignal` / `StationRailSignalArtwork`)
  and `64`-tri Web Low detail. Export via `tools/unity-assets/export-canopy.mjs`
  (`prove-model.ps1 -Family canopy`), promote `rail-signal.glb` GUID-safely, rebake
  `RailSignal` rigid LODs (`LOD0` 14,124 → `LOD2` 1,268 tris), refresh `rail-signal.png`
  menu thumbnail, and verify with `monitor-signal`, `model-detail`, and Unity
  `StationRailSignalTests` / `StationModelLodTests` / `StationBulbLightsTests`.

- Keep the Web and Unity placement footprints in sync for `xray-scanner`, `metal-detector`, and
  the existing `desk` type with `cfg.variant: 'screening'`. Use
  `tools/unity-assets/export-fixture.mjs` to promote the Three.js fixtures to Unity GLBs,
  prefabs, and rigid LODs. Keep the Unity asset recipes and Web menu thumbnails in sync.
- Route inbound passengers through one reachable detector before the fare gates when
  detectors are installed. Each detector is one-way along `rotateLocal(rot, 0, 1)`
  (`local −y → +y`), shown by a 3D `preview-direction-arrow` on placement/move previews
  and placed hover/selection overlays in both Web (`SecurityScreeningModel.ts`,
  `GhostSystem.ts`, `ModuleSystem.ts`) and Unity (`VerticalModuleViews.cs`,
  `StationPlacementPreview.cs`). Route inbound passengers to the entry side (`cell - forward`),
  balance lanes using approach + onward cost plus assigned load, queue behind the approach,
  and cross through the centre of the arch. Keep walk-graph one-way edges (`screeningDirections` /
  `ScreeningDirections`, including `StationWalkGraphWorkspace` condensation reachability even
  with `ZoneBarriers` off) and crowd-separation guards around screening entries/arches in sync
  across Web (`sim/station.ts`, `sim/world/World.ts`) and Unity (`StationWalkGraphBuilder.cs`,
  `StationWalkGraphWorkspace.cs`, `StationServiceRuntime.cs`). Use the Web `gates`, `validation`,
  and `model-detail` tests and Unity `StationRoutePlannerTests`,
  `StationPreviewShapeParityTests`, and `StationEquipmentParityTests` for regression checks.

### Per-City Ground Exits and Guideposts

- Use the [city styles reference](../metro-game/references/city-styles.md#ground-exit-and-guidepost-photo-references)
  for the selected canopy and guidepost for each of the 12 cities. Update the
  Three.js builders first, then refresh the affected palette thumbnails and
  promote the Unity GLBs and rigid LODs with the city wayfinding importer.
- For Guangzhou glazing, keep each side span continuous between the sill and
  the roof profile at both detail tiers. Keep the rear wall on its sill and
  split the glazing and sill around attached lift bays. Verify with
  `module-build`, `model-detail`, and `check:equipment-lod`.
- **Wider exits, continuous openings, and ramp-bank snapping**: `exit`,
  `exit-uncovered-2`, and `exit-doorway-1` share the 6-option width control
  (`EXIT_WIDTHS = 3–8 m`, `bays = 1–6`, `cfg.width`, `sizeScaleLabel`). Both
  renderers (`ExitModel.ts` `exitWellwaySpan` and Unity `StationExitOpenings` in
  `StationOutdoorConnections.cs`) open one continuous wellway across the run
  bank with no internal dividers between runs. The opening is exactly the run
  span (`exitWellwaySpan`; Unity `TryExitOpening` / `wellwayLo..Hi`) at every
  width, covered or not: never widen it to a fixed 6 m or to the house width,
  or narrow houses show dark pits beside the escalators. Everything else on the
  plan is concrete, and `exitOpeningCells` / `ExitOpeningCells` cut ground only
  under that span. Both renderers bridge staggered stair landings
  to `landingBack` without covering escalator decks, and allow street-door
  support over carved shafts (`moduleFloorOk` / `StationFootprints.ModuleFloorOk`).
  In Unity, `ModuleViews.Resolve` selects the widest available canopy
  (`exit-canopy-4` / `exit-covered-3` / `exit-uncovered-3`), `FitExitPrefab`
  scales the prefab to `cfg.width`, and `RetireExitPadRenderers` strips baked
  plinths in both placed views (`StationModuleGroups.cs`) and previews
  (`StationPlacementPreview.cs`). `snapExitToRamp` (`game/src/sim/exits.ts`) and
  `TrySnapExitToRamp` (`StationExitSnapping.cs`) group same-direction runs
  within `|row| <= 2` (covering both 1-cell 2–5 m and 2-cell 6 m `ultra-long`
  stair/escalator staggers) and anchor at `max(firstRow, lastRow - 1)` so
  hovering any run in a fitting bank lands the exit identically. Include the
  collinear multi-flight `centerForward` stair and read the lane centre of its
  top flight. Placement and move use the same Unity snap request. Regress with
  a scene ray through each run of the Xilang bank near (87, −3, 0) as well as
  resolver-only width cases. Score the
  physical span of each parallel run and leave 0.24 m for the house rim. When
  placing a run inside an exit, clamp its first lane using the full lane count.
  Reserve an 8 m head-house for the six-lane 2 m stair + two 2 m escalators bank.
  Stretch wider houses about the street doorway by 0.5 m per metre above 4 m.
  Export canonical Unity canopies at the original length, then fit the placed
  model and ghost once. Use the wellway cells for generated pavement holes in
  both full and incremental updates. Continue each landing to the street apron
  while leaving the escalator deck to the escalator. Snap rear lift shafts to
  the grid edge outside the stretched wall and span the gap with the shared
  casing. Re-export and rebake the Shenzhen canopy when its rear glazing changes.
  Verify with Web `exits`, `ground`, and `module-build` and Unity
  `StationExitSnappingTests`. Cover all fitting one-, two-, and three-piece
  banks at 1–3 lanes, all four turns, staggered rows, and both elevator sizes on
  the two sides and rear of covered and uncovered houses.
- Attached street elevators mount their street stone casing (`exit-elevator-bay`)
  under the owning `exit` view, while every pointer tool (Delete, right-click
  bulldoze, Select, Move, Picker `P`, and Lift extension) resolves hits on that
  casing back to the attached `lift` (`CameraSystem.pickModuleSurfaceHit` +
  `moduleTarget` in Web; `StationScenePicker` `IsInExitLiftShell` +
  `hit.EquipmentModule(index)` in `StationCellTool` / `StationPointerRouter` in
  Unity). Keep previews, surface highlights, and selection/delete bounds
  isolated so targeting the elevator wraps the lift shaft + `exit-elevator-bay`
  and targeting the exit wraps only the exit head-house (`ExitModel` skips
  `buildExitLiftBay` on `ctx.preview`, `ModuleSystem.moduleBox`, and Unity
  `StationPlacementPreview.BuildSurfaceOverlay` / `TryRenderedBounds`). Verify
  with Web `equipment-deletion` / `module-build` and Unity
  `StationEquipmentParityTests.ExitElevatorDeleteAndSelectTargetOnlyTheElevatorComponent`.
- Keep directional 3D preview and hover/selection arrows (`preview-direction-arrow`,
  unlit `#48e08a` green at `0.90` opacity when valid/hovered/selected, switching to
  `#ff4b42` red when blocked) consistent across Web (`LiftModel.ts`
  `buildLiftDoorDirectionArrows`, `EscalatorModel.ts` `buildRampBandDirectionArrow`,
  `SecurityScreeningModel.ts` `buildMetalDetectorDirectionArrow`, `GhostSystem.ts`,
  `ModuleSystem.createDirectionArrowOverlay`) and Unity (`VerticalModuleViews.cs`
  `BuildLiftDoorDirectionArrowMesh` / `BuildBandPreviewArrowMesh` /
  `BuildMetalDetectorDirectionArrowMesh` / `TryBuildDirectionArrow`,
  `StationPlacementPreview.cs` `BuildDirectionArrowOverlay` / `EscalatorArrowMaterial`):
  lifts place outward arrows outside each open door face (`k + 0.22 m` to `k + 1.16 m`,
  `0.32 m` above floor to clear thresholds/sidewalks, excluding shared walls on
  attached exit bays and omitting arrows on trim-remove highlights); escalators and
  walkways use compact gap-free `1.40 m` arrows (`0.86 m` shaft + `0.54 m` head)
  evenly spaced along `from → to` (`~7.5 m` target spacing via
  `rampBandDirectionArrowCount` / `BandDirectionArrowCount` — 1 centred on standard
  single-storey runs, multiple along multi-storey escalators and moving walkways)
  floating `0.5 m` above the handrails. Guard with Web `module-build` /
  `model-detail` and Unity `StationPreviewShapeParityTests`.
- **Drag axis alignment & live `R` rotation**: Non-wall-mounted objects with
  defined local `±y` viewing, flow, or door axes (`tv`, `tv-double`, `clock`,
  `clock-digital`, `clock-countdown`, `monitor`, `monitor-ceiling`, `sign`,
  `sign-ceiling`, `gate`, `gate-new`, `metal-detector`, `cubicle`,
  `cubicle-toilet`) auto-align that axis by default — **parallel** to the drag
  (`x` drag → odd `1`/`3`, `y` drag → even `0`/`2`) for screens, clocks, signs,
  and detectors, and **perpendicular** to the drag (`x` drag → even
  `0`/`2`, `y` drag → odd `1`/`3`) for turnstiles (`gate`, `gate-new`) and
  restroom stalls/toilets (`cubicle`, `cubicle-toilet`) so a dragged row stands
  side-by-side across the passage/door arrow — while wall-mounted
  variants stay on their wall face and non-directional footprint pieces
  (`bench-*`, `court-*`) keep aligning their long footprint axis. Pressing `R`
  mid-drag steps 90° from the currently displayed effective rotation, locks
  manual rotation for that drag (overriding auto-alignment and
  `lineRunRotation` / `LineRunRotation`), recomputes pitch (e.g. `tv`/`tv-double`
  edge-on = `1`, broadside = `2`), and commits the previewed orientation. Keep
  Web (`linePlacement.ts`, `ToolContext.ts`, `EquipmentTool.ts` including
  `tvBackToBack` sharing in `lineAccepted`) and Unity (`StationEditPlanning.cs`,
  `StationModuleRuns.cs`, `StationCellTool.cs`, `StationPointerRouter.cs`
  `SettingsGeneration` guard on cached `SingleClickPlan`) in sync. Verify with
  `game/test/decor-line.test.mjs` and Unity EditMode
  `StationFenceAndDragPlacementTests.DirectionalAxisObjectsAlignWithDragAndRespondToRRotation`.

### Per-City TVMs and Turnstiles

- All 12 city styles (`CITY_STYLE_IDS`) customize TVMs (`tvm`) and classic/modern turnstiles
  (`gate`, `gate-new`) from the pure Three-free registry `game/src/sim/concourseEquipmentStyles.ts`,
  keeping `guangzhou` unchanged so promoted Unity prefabs (`Tvm`, `Gate`, `GateNew`) re-skin
  at runtime via `StationTvmStyle.cs` and `StationGateStyle.cs` with zero GLB re-exports.
- Keep Web (`TvmModel.ts`, `GateModel.ts`, `presentationEdit.ts`, `ModuleSystem.ts`) and Unity
  (`StationModuleGroups.cs`, `OpeningModuleViews.cs` with `StationGateStyle.StyleTag` cache
  isolation) in sync for primary-line coupling (`chengdu`/`chongqing`/`wuhan` TVMs;
  `chengdu`/`chongqing`/`zhengzhou` gates), translucent wings, cabinet-bounded accents
  (`z ≤ 1.298 m`), and the 19 per-city build-rail thumbnails (`MENU_IDS` in
  `tools/render-menu-thumbnails.mjs`). See
  [city-styles.md](../metro-game/references/city-styles.md) and verify with Web
  `tvm-gate-city-styles`, `menu-thumbnails`, `tools/check-city-styles.mjs`, and Unity
  `OpeningModuleViewTests` / `StationEquipmentParityTests`.

### Per-City Street Bus Stops (`busstop-short`, `busstop-long`)

- All 12 city styles (`CITY_STYLE_IDS`, including `guangzhou`) render distinct photo-verified
  street bus shelters (`busstop-short` 4×2 m and `busstop-long` 8×2 m) from the pure Three-free
  registry `game/src/sim/busstopStyles.ts` (`busstopStyleFor` in `sim/cityStyles.ts`) through
  the unified builder `game/src/render/models/pieces/CityBusstopModel.ts` (dispatched by
  `StreetDecorModel.ts`) with exact-aspect text canvases (`cityHeaderCanvasSize` for rooftop
  headers, `306×768` for `0.76×1.91 m` route boards, uniform `fitFontPx` scaling), zero
  coplanar overlaps, and merged Low-detail-omitted steel fabrication hardware
  (`FabricationDetails`: bolted anchor baseplates + hex nuts, segmented bolted transom beams,
  cabinet clamps, cladding seams, and soffit LED strips).
- Promote Guangzhou's canonical `busstop-short.glb` / `busstop-long.glb` (`BusstopShort` /
  `BusstopLong` prefabs, preserving `.glb.meta` & `.prefab` GUIDs) via
  `node tools/unity-assets/export-canopy.mjs` + `metro bake_rigid_model_lod`, and the 22
  non-Guangzhou GLBs deterministically with `node tools/unity-assets/export-city-busstops.mjs`
  + `CityBusstopImporter.cs` (`metro import_city_busstops` + `metro generate_runtime_catalogue`).
  Keep `tools/unity-assets/build-runtime-views.mjs`, `ModuleViews.cs` (`city:<city>:busstop-*`),
  `StationModuleGroups.cs` (`TryStagePrefabGroupDeltaExcluding` passing `NextDocument?.City`,
  `StationStreetModuleRenderer.ExpandLocalDirtyIds` marking `"busstop"` dirty on `CityChanged`,
  and `StationExitArtwork.Bind`/`Unbind` + `NameChanged` rebinding), `StationExitArtwork.cs` /
  `game/src/unity-ui/exitFaceProvider.ts` (`busstopRouteBoard` on all 12 cities and
  `busstopHeaderSign` on Shenzhen/Beijing/Chongqing repainting live on load, rename, city switch,
  and locale change), and the `busstop-{short,long}.png` menu thumbnails in sync.
- Verify with Web `busstop-city-styles`, `street-decor`, `menu-thumbnails`,
  `tools/check-city-styles.mjs`, `unity/tests/runtime-views.test.mjs`,
  `unity/tests/exit-face.test.mjs`, and Unity EditMode `ModuleViewResolverTests` (`CityBusStops*`),
  `StationExitArtworkTests`, `RuntimeCatalogueAssetTests`, and `StationModelLodTests`. See
  [city-styles.md](../metro-game/references/city-styles.md).

### Giant Billboards (`billboard-giant`)

- All 12 wall-mounted advertising lightboxes (`BillboardModel.ts`, `export-advert.mjs`, `ReviewAdvert.cs`) use the slim `0.07 m` (`7 cm`) body profile (`0.06 m` rear dark-steel housing at `y = -0.47`, `0.02 m` front steel frame at `y = -0.44`, poster plane at `y = -0.426`, stepped bezel & fasteners reaching `y = -0.4201`, `~8.0 cm` total protrusion from the `y = -0.50` wall) while keeping the `pw + 0.12 × ph + 0.24` outer XY/Z border envelope intact.
- Keep the six multi-metre wall-mounted advertising lightboxes (`16x9-2m` `横版 16:9` `w: 4`, `4x3-2m` `横版 4:3` `w: 3`, `16x9-3m` `特大横版 16:9` `w: 6`, `4x3-3m` `特大横版 4:3` `w: 4`, `16x9-4m` `超大横版 16:9` `w: 7`, `4x3-4m` `超大横版 4:3` `w: 6`, with `totalHeight = 2/3/4 m`, `panelH = totalHeight - 0.24`, `panelZ = totalHeight / 2`, paired 2-column size rows `16:9` then `4:3` in `catalog.ts` `MODULE_OPTIONS` / `GIANT_BILLBOARD_IDS`) in sync across Web (`sim/billboards.ts`, `sim/types.ts`, `build/model/Equipment.ts`, `moduleThumbnails.ts`, `game/public/module-thumbnails/billboard-*.png`, `tools/equipment-low-budgets.mjs`) and Unity (`StationFootprints.BillboardSpec`, `StationEditPlanning.BillboardWidth`, `StationCellEditPlanning.BillboardVariants`, `tools/unity-assets/export-advert.mjs`, `ReviewAdvert.cs`, `catalogue.json`, `runtime-views.json`, `Resources/ModelTiers/{High,Balanced,Low}/Billboard*.prefab`, and `ModelTierPrefabBuilder` `--only` targeted tier rebuilds). Verify with Web `billboard`, `menu-thumbnails`, `rail-families`, `unity/tests/runtime-views.test.mjs`, and Unity EditMode `StationWallAimTests`, `StationModelLodTests`, and `StationPerfLockFreeAndTvTests`.

### Per-City Network Maps (`linemap`)

- Both `linemap-wall` and `linemap-stand` (`LineMapModel.ts` + `DisplayFrameHardware.ts`)
  use the same industrial backlit lightbox framing details as `BillboardModel.ts` (stepped
  stainless snap-door bezel strictly outside the `frameW × frameH` aperture, recessed dark
  EPDM gasket, corner miters & counterbored security screws, perimeter fasteners,
  door-to-chassis parting seams, barrel hinges & quarter-turn cam locks, top/bottom/side
  cooling louvers & weep holes, right-flank LED-driver access hatch + conduit gland +
  rating nameplate, rear wall-mount cleats on `wall`, and dual-sided steel bezel backing
  slabs `frameW + 0.10 × frameH + 0.10` + bolted plinth anchor plate/post collar +
  underside post receiver saddle on `stand`), all tagged `omitModelDetail` to preserve
  Web Low-LOD budgets (`4` wall / `16` stand).
- Non-square city network maps (`PlateFit.Contain`) adapt the full 3D `linemap` model
  geometry to the fitted print rectangle (`frameW × frameH` inside the `1.8 × 1.8 m`
  canonical panel) so wall frames and standing totems leave no top/bottom or left/right
  gaps: wall housing (`frameW + 0.08 × frameH + 0.10`), wall bezel
  (`frameW + 0.12 × frameH + 0.14`), standing chassis (`frameW + 0.06 × frameH + 0.06`),
  standing dual steel bezels (`frameW + 0.10 × frameH + 0.10`), standing post height
  rising cleanly to `base = zc - frameHeight / 2`, and four edge-anchored framing hardware
  groups (`linemap-edge-{top,bottom,left,right}`, leaving `linemap-plinth-hw` fixed) that
  slide and 1-axis-scale to hug the adapted aperture with zero gasket gap.
- Keep Web (`LineMapModel.ts`, `lineMapArt.ts`, Guangzhou `network-map.jpg` `2000×1998`,
  and all 12-city `linemap-{wall,stand}.png` menu thumbnails; refresh base map/TVM
  tiles with `MENU_BASE_IDS=linemap-wall,linemap-stand,tvm`), Unity assets
  (`tools/unity-assets/export-linemaps.mjs`, `export-tvm-art.mjs`,
  `tools/unity-assets/export-printed.mjs`, `ReviewPrinted.cs`, GUID-safe
  `linemap-{wall,stand}.glb` promotion, `catalogue.json`, and `LinemapWall` 3,250 → 878
  tris / `LinemapStand` 5,204 → 1,056 tris rigid LODs), and Unity runtime
  (`StationLineMapArtwork.cs` `FittedPanelSize` / `AdaptGeometry` / `FitPreview`,
  `StationPlacementPreview.cs` `TryBuildPrefabGhost`, and `StationModuleGroups.cs`
  `DisplayMetadataRefreshStage.Commit` adding refreshed records to `UpdatedRecords`
  for `StationScenePicker`) in sync. Recompute from immutable `mesh.bounds.size` and
  root axes so multi-city switches and placeholder fallbacks stay idempotent; verify
  with Web `line-map`, `menu-thumbnails`, `export-tvm-art.mjs --check`, and Unity
  `StationLineMapArtworkTests`.

### CCTV-Mapped Security Monitors (`monitor` ↔ `cctv`)

- Placed `monitor` cabinets (`monitor-wall` 3×4 control-room wall and `monitor-ceiling`
  1-pane platform driver monitor) map deterministically to real placed `cctv` fields of
  view via the shared pure rules in `game/src/sim/monitors.ts` and Unity's parity mirror
  `StationCctvCatalog.cs`: exact lens eye/forward poses across all 4 variants (`bullet`,
  `ptz`, `dome`, `post`) and 4 rotations (with IEEE-754 `-0` yaw normalization on `rot=3`),
  sightline clearance scoring (0–3 air cells), storey-interleaved spread ordering with
  adjacent `monitor-wall` panels offset by `wallIndex * 12` (so Zoo's 3 walls show 35
  distinct CCTVs + 1 standby tile), and nearest clear same-storey pairing for
  `monitor-ceiling`.
- Both Three.js (`CctvMonitorSystem.ts`) and Unity (`StationMonitorCctvArtwork.cs` +
  `StationCctvCapture.cs` + `Resources/StationMonitor{Screen,Copy}.shader`) hide baked
  `monitor-view-*` / `low-planar-artwork` meshes when ≥ 1 CCTV exists (eliminating
  coplanar Z-fighting while keeping the decorative screen when 0 CCTVs exist; in Web,
  `CctvMonitorSystem` tags `root.userData.cctvMode` and invalidates `EquipmentBatches`
  views on mode transitions so staged dense builds never draw stale batched
  `monitor-view-*` over CCTV quads, and `MonitorModel` defaults missing `mod.w` to
  `wall ? 3 : 1` so Unity-saved ceiling monitors without `w` never land at `NaN`), gate
  all capture strictly to monitors inside the main frustum and within 42 m (0 ms/frame
  when out of view), run bounded 12-tile/frame full-opaque bursts for initial/edit fills,
  and amortize steady-state refreshes to 1 tile every 14 frames on currently opaque
  storeys (0 visibility walks).
- CCTV feeds are fixed props tied automatically to placed `monitor` objects with no
  user-facing inspector rows, buttons, camera eye-view, paging, or manual refresh
  controls. Verify with Web `cctv-monitors.test.mjs`, Unity EditMode
  `StationCctvMonitorTests`, and Unity PlayMode `StationCctvMonitorPlayTests`.

### Modern Restroom Vanity (`sink`) & Wall-Hanging Mirror (`mirror`)

- `sink` (`SinkModel.ts` + `blackMarbleMaterial` in `RestroomFixtures.ts`) is a
  cantilevered `1.000 × 0.580 × 0.476 m` floating Nero Marquina black-marble vanity
  slab (seamless 512² procedural vein `CanvasTexture`, flush vertical side returns,
  extruded oval cutout, recessed 40-segment white porcelain drop-in basin, and
  curved `createCommonStainless('chrome')` sensor faucet) anchored via
  `placeLocalWithEdgeInset(..., -0.21, ...)` (`placementOffset [0.5, 0.29, 1]`) so
  adjacent sinks butt edge-to-edge into one continuous floating marble counter
  (2,928 tris High, 120 tris Low; promoted via `export-concourse.mjs` preserving
  `sink.glb.meta` / `Sink.prefab` GUIDs + `metro bake_rigid_model_lod --prefab Sink`).
- `mirror` (`sim/mirrors.ts`, `MirrorModel.ts`, generated in Unity via
  `StationEquipmentModuleRenderer.BuildWallMirrorCore` / `TryBuildMirrorPreview`
  with zero prefab bloat) hangs on walls from `1×1` up to `4×4 m` (`mirrorWidth`
  via `Tab`, `mirrorHeight` via `Shift+Tab`, `wallMountFollowsCourse = true`,
  `StationWallAim.FollowsCourse`) so it mounts directly on the wall course above
  sinks with zero clearance overlap.
- In Unity, mirrors use opaque `StationGlazing.Mirror` (`_GlassOptics.w = 2`) and a
  dedicated high-resolution real-time planar mirror pass in
  `StationGlassReflections` (`SelectMirrorPlane` / `CaptureMirrorPlane` /
  `DrawMirror`, `_StationMirrorReflection`, `_StationGlassCapture = 2`, 5 mm
  oblique clip offset, and off-main-camera instanced
  equipment + crowd/staff submission via `LastGlobalSubmitFrame` and
  `ActiveDrawers`/`ActiveViews`). Verify with Web `restroom.test.mjs`,
  `builder-attributes.test.mjs`, `unity/tests/runtime-views.test.mjs`,
  `unity/tests/renderer-audit.test.mjs`, and Unity EditMode
  `StationMirrorAndSinkTests` (including GPU pixel reflection readback).

### Ticket Vending Machine (`tvm`) Touchscreen UI & Marquee

- Standard `tvm` (售票机) touchscreens (`tvm-screen`) and top marquees (`tvmMarquee`)
  share `game/src/render/models/pieces/TvmScreenArt.ts` (`drawTvmScreen` at
  `896×812` and `drawTvmMarquee` at `512×128`) across Web and Unity: the LHS
  displays the active city's supplied metro line map (`game/src/assets/linemaps/*`)
  above a city-branded QR promo and e-CNY/Alipay/Weixin payment strip, while the
  RHS displays the city metro emblem, current station box, `¥2`–`¥20` beveled fare
  grid (city-authentic base fare floor), operation guide, and language switch
  buttons — switching cleanly between Chinese (`zh-CN`) and English (`en`) based
  on UI language settings.
- In Web, `PlateSystem` retains one shared `livePanel` `tvmScreen` texture and
  one shared `tvmMarquee` texture per active `(city, language)` (`TvmModel.ts`,
  `ModuleSystem.ts`, `SceneRenderer.ts`), repainting in place when the city's
  line map finishes decoding (`ensureCityMap`) or the station is renamed.
- In Unity, `tools/unity-assets/export-tvm-art.mjs` bakes all 12 cities × 2
  languages (`48` PNGs, vertically flipped for glTFast UVs, crisp uncompressed
  trilinear Clamp sRGB via `ensure-meta.mjs`) into
  `unity/Assets/StationDesigner/Resources/TvmArt/{screen,marquee}-<city>-{zh,en}.png`.
  `StationTvmStyle` binds `tvm-screen` and `tvmMarquee` for all 12 cities
  (preserving Guangzhou's baked cabinet/console materials) and immediately
  repaints placed TVMs via `StationEquipmentModuleRenderer.RefreshTvmLocale`
  whenever `exit.locale` toggles language. Verify with `export-tvm-art.mjs --check`,
  `game/test/city-style.test.mjs`, `unity/tests/asset-meta.test.mjs`, and Unity
  `OpeningModuleViewTests.AllTwelveCityTvmScreensLoadCityLineMapAndSwitchBetweenChineseAndEnglish`.

### Creating and checking lower LOD models

Start with the source that owns the geometry. Build Balanced and Low independently
from that source so errors do not accumulate. Keep a baseline for each tier and
compare the same model, pose, variant and camera before and after a change.
Use repo-root commands below. Stage outputs before promoting them.

1. **Measure and choose the work.** Count indexed triangles per instance. Record
   unique parts separately from repeated formations. For the library audit, select
   each High, Balanced or Low entry over 1,000 triangles. This cutoff selects
   review candidates only. First remove verified duplicates, degenerate faces
   and permanently hidden surfaces. Check moving parts in every exposed position.
   Packing buffers or compressing GLBs can save bytes without reducing faces.
2. **Try a reduction.** For the [library screen](references/performance.md#cross-platform-triangle-reduction-screen-377bc118a-preview-only),
   simplify each material primitive separately with meshoptimizer, locking borders
   and weighting normals. Try absolute errors of 5, 2, 0.5, 0.15 and 0.05 mm,
   accounting for instance scale. The 18% triangle target guides the search.
   Accept a smaller trial only if **every** sampled view changes by at most 1%
   of union foreground pixels. Compare coverage, submesh identity, depth and
   normals at 224² in ten views. Recheck rigid non-trains at 448² and repeat
   both resolutions after tightening. Keep the original if no trial passes.
   The preview scripts are local experiments. Reproduce the selected change in
   the owning builder and test its actual output. The 1% comparison is against
   the previous version of the same tier. It does not define Low relative to High.
3. **Build through the appropriate pipeline.**
   - **Procedural fixtures, vehicles, track, vegetation and platform screens.**
     Follow [metro-game-render](../metro-game-render/SKILL.md). For Three.js
     catalogue pieces, use `withModelDetail`, `tierSegments`, `tierValue` and
     geometry helpers in `game/src/render/models/tierGeometry.ts`. Reduce curve
     segments and bevels, then omit small fittings with `isHighDetail` or
     `atLeastBalanced`. Preserve dimensions, openings, picking and snap anchors.
     Check separate Unity runtime builders and Studio variants where applicable.
     Exercise variants such as counter widths and both PSD heights.
   - **A/B/C/D/L trains.** Follow [metro-blender-trains](../metro-blender-trains/SKILL.md).
     Edit the Blender source or exporter. Use `LOD_Balanced` / `LOD_Low` overrides
     or `metro_lod_min` for optional parts. `export_part.py` filters objects and
     selectively decimates eligible geometry. Stage with
     `npm run blender:trains:export -- --formations --tiers high,balanced,low`.
     Before applying the [High car pass](../metro-blender-trains/SKILL.md#high-car-triangle-budget)
     (`high.mjs`, protecting `cabEmergencyRed`, locking `metro-door-portal` below
     `z = 0.76 m`, `0.5 mm` bogie damper tolerance), the CLI saves the lossless
     car GLB to `.preview/blender-trains/ultra/` for Unity's `Ultra` tier and
     `/studio` Trains (which defaults to `Ultra`). Use `--lossless-high` for
     strict controls. Check glTF validation, dedicated close-up cameras and
     `node tools/blender-trains/check-walkthrough.mjs`. Inspect lead, middle and
     trail cars, cab instruments, livery seams, gangways and both door clips
     through their full travel. Verify hinges, blade clearance and tapered sides.
   - **Exits.** Follow [metro-blender-exits](../metro-blender-exits/SKILL.md).
     Set minimum detail on optional objects, then run
     `npm run blender:exits:export -- --all --tiers high,balanced,low`.
     Inspect per-tier hidden-face removal and decimation around glass, railings,
     roof edges and signage. For both Blender families, use the owning skill's
     GUID-preserving Unity promotion and separate Web Draco sync. Verify the
     decoded Web result independently of the staged Unity GLB.
   - **Passengers and staff.** Follow [metro-blender-human](../metro-blender-human/SKILL.md)
     and [metro-unity-assets](../metro-unity-assets/SKILL.md). Refresh the source
     library with `npm run sync:anime-people` when it changes. This includes the
     game bake by default. To repeat only the bake, run `npm run bake:passengers`.
     In `tools/bake-anime-game-pack.mjs`, `simplifyHighSafe` reduces eligible Web
     High outfit/staff geometry (`0.5 mm`, `LockBorder` without `Permissive`,
     locking face/head, 28-bone hands, soles, bone-transition/joint rings and
     `SeatedDrape` morph boundaries), and Balanced (`0.38`, hair `0.34`) and Low
     (`0.080`) are built independently from the lossless source. Check skin
     weights, limb separation, seated drape, walking and carried-item contact
     before `node tools/sync-anime-unity-lods.mjs` stages Unity packs.
4. **Rebuild and verify Unity prefab tiers.** Follow the
   [tier build and inventory](../metro-unity-assets/SKILL.md#independent-4-tier-model-prefab-build--inventory).
   Unity serves 4 independent tiers (`Ultra` lossless, `High`, `Balanced`, `Low`)
   with `Auto` strictly capped at `High` (`StationHardwareProfile`), while Web
   (`game/`) stays 3-tier (`High`/`Balanced`/`Low`). After updating canonical
   assets and promotion recipes, run
   `node tools/unity-assets/export-model-tiers.mjs unity/Build/model-tiers --tiers high,balanced,low`
   (keeping only strictly larger lossless overrides in `ultra/` and strictly
   reduced procedural overrides in `high/` so unchanged models share canonical
   prefabs with zero mesh-library duplication). In an isolated batch run
   `./unity/scripts/metro-unity.ps1 build-model-tiers -Manifest unity/Build/model-tiers`
   followed by `node tools/unity-assets/ensure-meta.mjs`. Check the generated
   inventory for missing models and High fallbacks. Apply the
   [Low budget and exceptions](../metro-unity-assets/references/conversion-rules.md#lod-triangle-budget-policy-and-retention-exceptions)
   (Low × 2 ≤ High). Run `StationModelLodTests` and
   `StationModelTierSwitchPlayTests`. Check Web detail switching and actual
   materials, UVs, transparency and motion in each affected viewer.
5. **Record the result.** Keep previews separate. Report measured before/after
   counts by tier, failed checks and retained exceptions in the performance
   reference. Measure runtime interactions separately for any frame-time claim.

### Performance Reference Workflow

The `references/performance.md` family is the **single measured-state record**
for performance work — do not create parallel performance docs (such as
`game/PERFORMANCE.md`). Update it only when a task addresses performance or
changes a budget or procedure; measure the reported interaction and keep raw
captures under `.preview/perf/` or `.preview/unity/`.

Benchmark hygiene (learned from the Zoo Exploded Low 10 FPS false alarm):

- **Rebuild before measuring**: `game/dist` goes stale against the working tree
  (`bench:sim-stalls` does not rebuild unless run through the npm script). Run
  `npm --prefix game run build` and record the commit plus dirty files before
  comparing tiers; a stale bundle once showed Low at ~10 FPS (p50 ~90 ms) that
  the current tree runs at ~47 FPS.
- **Suspect panel-atlas re-uploads first** when frame time is flat (~90 ms),
  resolution-independent, and the main thread is idle: a redrawn
  `PanelAtlas` source that lacks `userData.livePanel = true` lands on a static
  page and re-uploads the whole 2048² (16 MB) canvas every change. Live clock,
  countdown, and TV canvases must set `livePanel`. Verify by hiding groups
  during playback (not paused — paused renders hide the cost) and by wrapping
  `explodedLayout.atlas.update`.
- **Exploded view has its own atlas** (`explodedLayout.atlas`);
  `BENCH_ABLATE=atlas` covers it as well as `modules.batches.atlas`.
- **Interpreting GPU %**: a high `gpu` column with low CPU, few draws, and
  unchanged FPS at half canvas size is a stall (upload/sync), not fill rate.

- [references/performance.md](references/performance.md) — measurement rules & web per-model geometry inventories
- [references/perf-web.md](references/perf-web.md) — Three.js / Web Worker performance contracts
- [references/perf-unity.md](references/perf-unity.md) — Unity 6 URP performance contracts (Windows Desktop `.exe` & EditMode/PlayMode)
- [references/perf-benchmarks.md](references/perf-benchmarks.md) — verified web & Unity Desktop benchmark/profiling commands
- [references/perf-benchmark-matrix.md](references/perf-benchmark-matrix.md) — serial cross-engine benchmark matrix across Web (Three.js) and Unity Desktop `.exe`
- [references/perf-tianhe-object-latency.md](references/perf-tianhe-object-latency.md) — 108-object real-click placement, movement & pick latency matrix on Tianhe Park (`0×` Paused & `1×` Live) across Unity Desktop `.exe` and Web (Three.js)
- [references/unity-model-lod-inventory.md](references/unity-model-lod-inventory.md) — Unity independent 3-tier (`High`/`Balanced`/`Low`) triangle inventory
- [references/tools-index.md](references/tools-index.md) — categorized index of `tools/` directories and scripts

## Root Commands

Run from the repository root (`package.json`):

| Task | Command |
| --- | --- |
| Install deps (root / all sub-apps) | `npm install` · `npm run setup:all` (`setup`, `setup:game`, `setup:model`) |
| Dev stack (`web` :5173 + `game` :5174 + `model` :5175 + `stats` :5176) | `npm start` or `npm run dev:all` (reuses listening ports) |
| Individual dev servers | `npm run dev` (`:5173`) · `npm run dev:game` (`:5174`) · `npm run dev:model` (`:5175`) · `npm run dev:stats` (`:5176`) |
| Unity Windows `.exe`, MSIX & Steam | `npm run build:unity:windows` · `npm run build:unity:msix` · `npm run build:unity:steam` · `npm run deploy:unity:steam` |
| Production builds & local preview | `npm run build` (`web`) · `npm run build:game` · `npm run build:model` · `npm run build:studio` · `npm run build:stats` · `npm run preview:local` (`:4173`) |
| Tests & audits | `npm run test:game` · `npm run test:perf` · `npm run test:unity` · `npm run test:stats` · `npm run audit:i18n` |
| Browser checks (site, UI & stats) | `npm run check:demos` · `npm run check:tutorial` · `npm run check:start-settings` · `npm run check:roads` · `npm run check:info-panel` · `npm run check:stats:reports` |
| Browser checks (render, LOD & perf) | `npm run check:render-batching` · `npm run check:equipment-lod` · `npm run check:geometry-detail` · `npm run check:perf-tools` · `node tools/bench-passenger-lod.mjs` |
| Bakes, art & demo video | `npm run sync:anime-people` · `npm run capture:anime-showcase` · `npm run capture:anime-unity` · `npm run bake:anime-game` (`bake:passengers`) · `npm run art:models` · `npm run video:plan` · `npm run video:demo` |
| Blender 5.3 anime human pipeline | `npm run blender:status` · `npm run blender:init-templates` · `npm run blender:export-hair` · `npm run blender:export-outfit` · `npm run blender:export-staff` · `npm run blender:inspect` · `npm run blender:exec` |
| Blender 5.3 train pipeline | `npm run blender:trains:status` · `npm run blender:trains:inspect` · `npm run blender:trains:export` · `npm run blender:trains:render` · `npm run blender:trains:promote` · `npm run blender:trains:sync-web` · `npm run blender:trains:import` · `npm run blender:trains:exec` · `npm run blender:trains:cull-hidden` · `npm run blender:trains:optimize` · `npm run blender:trains:shape:baseline` · `npm run blender:trains:shape:check` · `python tools/blender-trains/py/test_train_indices.py` |
| Benchmarks & profiles | `npm run bench:sim` · `npm run profile:sim` · `npm run bench:browser` · `npm run profile:browser` · `npm run bench:sim-stalls` · `npm run bench:demo-load` (full list in [references/perf-benchmarks.md](references/perf-benchmarks.md)) |

## Cloudflare Workers Deploy Map

Four independent Workers share `stationdesigner.com` by route specificity:

| Worker | Config | Entry / Assets | Routes | Deploy Command |
| --- | --- | --- | --- | --- |
| `metro` | `wrangler.jsonc` | `worker/index.js` + `web/dist` | `stationdesigner.com/*` | `npm run deploy` |
| `metro-game` | `game/wrangler.jsonc` | `game/worker/index.js` + `game/dist` (`ASSET_PREFIX=/game`) | `stationdesigner.com/game`, `/game/*` | `npm run deploy:game` |
| `metro-studio` | `model/wrangler.jsonc` | `model/worker/index.js` + `model/dist-studio` (`ASSET_PREFIX=/studio`) + R2 `stationdesigner-studio-assets` (`anime-people/*`, `train-unity-models/*`) | `stationdesigner.com/studio`, `/studio/*` | `npm run sync:studio:r2` + `npm run deploy:studio` |
| `metro-stats` | `stats/wrangler.jsonc` | `stats/worker.js` + D1 `metro-stats` (no static assets; `env.dev` local-only) | `stationdesigner.com/stats`, `/stats/*` | `npm run deploy:stats` |

### Route & Asset-Limit Rules

- **Route pairs**: Every sub-path Worker requires both the bare route and `/*`
  (`/game` + `/game/*`, `/studio` + `/studio/*`, `/stats` + `/stats/*`).
  Never collapse a pair to `/game*`, `/studio*`, or `/stats*`, because `*`
  crosses `/` and steals sibling routes.
- **Routes, not Custom Domains**: Attach Workers via `routes` on the proxied
  zone so multiple Workers coexist on `stationdesigner.com`.
- **25 MiB per-asset limit & R2 split**: `metro-game` enforces `< 25 MiB` per
  emitted file via `game/scripts/passenger-assets.ts`
  (`game/test/passenger-assets.test.mjs`). `metro-studio` keeps Worker Static
  Assets lightweight (`model/dist-studio/`, ~19.5 MB, `"html_handling": "none"`)
  and serves the ~1.10 GB of shipped `anime-people/*`, `train-unity-models/*`,
  and `train-previews/*` assets from R2 (`stationdesigner-studio-assets`) behind
  Cloudflare Edge Cache (`caches.default`, shared across `/studio/` zh and
  `/studio/en/` en and keyed with `?v=<12-char-sha256>` from
  `model/worker/r2-versions.json`). Run `npm run sync:studio:r2` incrementally
  whenever People or Train models/previews are promoted — it updates
  `model/worker/r2-versions.json` for every uploaded object — then commit
  `model/worker/r2-versions.json` and `git push` so Cloudflare Workers Builds
  auto-publishes (`npm --prefix model ci && npm run build:studio` →
  `npx wrangler deploy -c model/wrangler.jsonc`), embedding versions into
  `dist-studio/r2-versions.json`, `dist-studio/train-catalog.json`, and the
  Worker bundle (bypassing stale edge/browser cache entries automatically).
