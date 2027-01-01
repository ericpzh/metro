# Procedural Models, Snapping & Ramp Surfaces

Engineering contracts for `game/src/render/models/`, `game/src/render/chunkMesher.ts`,
`game/src/render/rampSurfaceMesh.ts`, and
`game/src/render/scene/systems/CameraSystem.ts`. See [SKILL.md](../SKILL.md) for system
orchestration and [batching-and-lod.md](batching-and-lod.md) for LOD/batching rules.

## PieceBuilder Kit & Ownership

* `models.ts` dispatches `buildModule(mod, ctx)` to `models/pieces/*Model.ts`, then runs:
  1. `preparePrimitiveModelDetail(model)` on eligible primitive box families (drops
     narrow edges on thin sheets, end caps on rods).
  2. `compactEquipmentSheets(model)` collapsing double-sided thin equipment sheets to
     one broad surface.
  3. `outdoorSurfaceLift(ctx.data.modules, mod)` (0.1 m lift over `sidewalk`/`lawn`) and
     `hangerLiftFor` (for `clock`, `cctv`, `tv`, `sign`).
* **Material & disposal rules**: Shared materials live in `ModelMaterials`
  (`models/PieceBuilder.ts`). Any piece-minted material registers via
  `ownedMaterial(ctx, mat)` (or `userData.ownedMats` on trains) so
  `ModuleSystem`/`GhostSystem`/`TrainSystem` disposes it with its group. `disposeObject`
  skips materials (`ModelMaterials` is shared) and shared geometries
  (`userData.sharedGeometry === true`), and calls `InstancedMesh.dispose()` in addition
  to geometry disposal.
* **No environment map**: Keep painted dielectric finishes at `metalness: 0`; reserve
  `steel`, `darkSteel`, and `trainBlue` for dark fittings and glazing.

## Rolling Stock (`TrainModel` & Helpers)

* **Five stock classes (unified Unity model)**: All five stocks (`A`, `B`, `C`, `D`, `L`)
  unconditionally build the Unity refit cab, driver cab, doorway, and passenger-cabin
  geometry (legacy non-refit branches removed). `A`, `B`, `C`, `L` use `CarShellProfile` +
  `CabModel` (`ACabFace`, `BCabFace`, `CCabFace`, `LCabFace`, `CabApertures`, `CabBumper`,
  `CabRake`, `CabSkin`, `CabFrontSurface`, `DriverCab`, `TrainShell`, `TrainWiper`) and
  class window bays (`BTrainWindows`, `CTrainWindows`, `LTrainWindows`); `D` uses
  `StreamlinedCab` (`DTrainCabFace`, `DriverCab`) + `DTrainShell` + `DTrainInterior`.
* **Shared refit kit & Type B accent**: Constant refit materials and artwork canvases
  (route display, bay TV, driver console, door warnings) live in `trainCabinRefitFor(mats)`
  (`TrainCabinRefit.ts`, `WeakMap<ModelMaterials, TrainCabinRefit>`) and dispose via
  `onDisposeModelMaterials(mats, ...)` so `Object.entries(mats)` stays clean for Unity GLB
  exporters and consists never duplicate canvas textures. Type B mints a per-consist
  `userData.cabAccentMaterial` (`bCabAccent`) harmonised from line colour via
  `deriveCabAccentColour` (exact sRGB `0.514` white-mix matching Unity
  `TrainLiveryBinder.DeriveCabAccent`, e.g. `#00629b` → `#83b3ce`), updated in place by
  `TrainSystem` on live recolouring and parked-consist reuse.
* **Five-metre profile scale**: Consists scale uniformly by `trainScaleForStorey()`
  (`0.98`); door cadence comes from `doorCentres` / `doorRunOffsets` (`sim/stock.ts`),
  matching PSD openings and platform floor vinyls.
* **Bogies, exact 1,435 mm gauge & inward underframe** (`TrainBogie`, `TrainSuspension`, `TrainUnderframe`):
  Running rails sit at exact **1,435.0 mm** standard gauge (`RAIL_CENTRE_OFFSET = 0.7535 m`
  for 72 mm UIC60/CHN60 rail heads: `1.435 / 2 + 0.072 / 2`, matching Unity
  `StationRailGeometry.RailCentreOffset = .7535f` and Train Studio `track.js`). All stocks
  use realistic CRRC metro bogies: 840 mm wheels (`BOGIE_WHEEL_RADIUS = 0.42`,
  `BOGIE_FLANGE_RADIUS = 0.448`, `BOGIE_AXLE_Z = -0.250`, crown flush on `Z = -0.670` rail
  head), 1,353 mm wheel back-to-back (`BOGIE_WHEEL_BACK_Y = 0.6765`, 9.0 mm flangeway),
  2,200 mm wheelbase (`BOGIE_AXLE_HALF_SPAN = 1.10`), 156 mm forged axles, single swan-neck
  H-frame (`BOGIE_FRAME_Y = 0.98`, outer face `1.03 m` matching `collector-shoe.blend`),
  twin primary coil springs, AC traction motors/gearboxes, 570 mm brake discs, and single
  ribbed secondary air springs at `|Y| = 0.80 m` (load pad `<= 0.945 m`, inside Type C's
  `0.9605 m` flat underfloor). Underframe electric equipment cabinets sit `240 mm` further
  inboard (`UNDERFRAME_BOX_SETBACK = 0.66 m` from body outer edge; conduits at `±0.20 m`)
  for clean flat-underfloor seating and larger platform clearance. All wheel/suspension
  hardware stays below door sills so the cabin floor stays flat with no raised housings.
* **Cabs & interiors** (`CabModel`, `DriverCab`, `TrainInterior`, `TrainCabinRefit`,
  `TrainDoorInterior`, `DTrainInterior`, `TrainRoofAc`, `TrainPantograph`, `TrainGangway`):
  * Both ends share one cab geometry (white headlights leading, red tail lamps
    trailing) with glazed windscreen apertures cut through the shell and full `DriverCab`
    interiors behind them. `A/B/L` carry a 10° front rake (`0.18`) and `C` carries a 16°
    rake (`cabRakeForStock('C') = 0.29`), fading to zero at the rear body seam; `A/B` add
    recessed coupler/grille bumpers (`CabBumper`).
  * `A/B/L` carry upright crew doors moved forward to clear opening passenger leaves by
    > 10 cm; `A/B/L` share the small centred emblem with `C` (whose front evacuation door
    seam clears it). Chengdu and Chongqing bumper logos sit at `z = 1.106` on `A/B` (white
    bumper band) and `z = 0.99` on `C/L`. All classes carry surface-fitted wipers below
    the glass.
  * `CABIN_CEILING_Z` is 2.99 m with lining 5 cm below it (`buildTrainCeiling`),
    stopping at the cab seam, with overhead `cabin-route-display` headers, inter-door
    `cabin-tv` monitors, brushed stainless benches (`refit.brushed`) with red grips
    (`refit.accent`), open gangway sleeves, and `D` 2+2 satin transverse seating bays.
    `openRoofUnderside` removes downward closure faces without changing exterior crown or
    collector wells.
* **Doors & city marks**: `trainDoorMotion` (`TRAIN_DOOR_PLUG_PHASE = 0.18`) drives
  reversible plug-out then slide travel, with independent left/right door banks
  (`setDoorsSides`). Shared nose marks live on a 3-slot UV atlas (`trainMarkAtlasUV`);
  Nanjing uses a separate side texture (`NanjingTrainMark`, `refreshNanjingTrainMark`);
  Chongqing uses per-consist line-numbered badges (`chongqingTrainMark.ts`) keyed from
  pose flags.

## Equipment, Structural & Street Models

* **Escalators, walkways & stairs** (`EscalatorModel`, `EscalatorIndicatorModel`,
  `WalkwayModel`, `StairModel`, `StairBlockModel`, `RampJoinModel`):
  * `WalkwayModel` reuses `EscalatorModel`'s `buildRampBand` at zero rise (no carve, no
    ramp-join infill). Escalator steps level via `escalatorStepHeight` with collapsing
    risers on flat ends (`rollEscalator`) and newel entry/stop lights
    (`EscalatorIndicatorModel`). On `ctx.preview`, `buildRampBandDirectionArrow`
    attaches compact gap-free `1.40 m` `preview-direction-arrow` arrow(s) evenly
    spaced along `from → to` (`~7.5 m` target spacing via
    `rampBandDirectionArrowCount`) floating `0.5 m` above the handrails
    (`previewOpacity = 0.90`, `#48e08a` valid / `#ff4b42` blocked);
    `ModuleSystem.createDirectionArrowOverlay` renders the same arrows on placed
    hover/selection.
  * `RampJoinModel` builds stainless infill caps owned by one escalator for flush
    adjacent escalators/stairs and for parallel escalators separated by one empty block
    (unless another run or obstacle crosses the sloped gap).
  * Keep the paired escalator cap on the actual inclined handrail profile. Its
    smooth-shaded returns seat at landing height and end beneath the facing
    rubber shoulders. A mixed stair and escalator use a separate low steel
    pan fitted to the escalator skirt crown and stair stringer. Its ends stop
    within the shared body span, and both handrails clear the pan. Mixed pans
    have a plain surface and support matching rises with end offsets up to one cell.
  * The fixed landing grip plate has transverse grooves. Only the short comb
    uses the belt's longitudinal pattern. Keep the comb and warning strip above
    the animated nosing. Recess the upper slab beneath the flat belt through
    `rampSlopeCuts` / `StationRampOpenings.RampSlopeCuts`, preserving the saved
    floor cell and its walking node. Check both travel orders and the outer lanes.
  * Escalators and walkways share the Glass / Steel build option (saved
    `cfg.style`), formed kick plates, and segmented balustrades. Unity uses the
    station stainless finish for the metal cladding and connector. Web uses the
    ramp material kit. Verify with `ramp-join`, `ramp-surface`, and `module-build`
    plus Unity's `StationRampJoinTests` and `StationRampSlopeAndBlockTests`.
  * Straight and turning stairs share `stairTreadWidth` (0.79 / 1.79 / 2.79 m for
    1 / 2 / 3 blocks) and `stairFlightSlides` with carving and routing; walls running a
    flight's full length drop its handrail/posts (`stairWallSides`, `stairLandingWalls`)
    while keeping stringers. Treads/risers/landings use `stair.cfg.finish` or the
    starting floor finish. Runs landing inside a covered exit lift by `EXIT_BASE_HEIGHT`
    (`0.25 m`, `ExitLanding.ts`).
  * `StairBlockModel` builds 4 treads (or 2 for 0.5 m half-rise) in the block's floor
    finish, omitting internal faces in Low.
* **Lifts** (`LiftModel`, `LiftDetail`): Glass (default) or steel full-height shaft
  matching stacked `cfg.rises`, closed by caps only at total shaft ends (`0.14 m`
  roof cap staying inside `1.98·k`, `0.065 m` low foot ring tucked beneath the
  `0.07 m` doorway sill), with independent moving `userData.liftCabin`, served-floor
  `userData.liftLandings` (no doors at floorless stops), and `userData.liftAnim`
  secondary rig (`animateLift` driven by `LiftSystem`: counterweight 1:1 opposite
  car, dynamically scaled hoist ropes, rotating sheave, travel direction arrows,
  and nearest-floor LED displays; moving parts excluded from `EquipmentBatches`
  via `liftMovingParts`). Both finishes share the `2048²` Chinese/English sticker,
  LED, and round-button atlas (`drawLiftAtlas`, `LIFT_ATLAS_LOGICAL = 1024`,
  `LIFT_ATLAS_SIZE = 2048`, dedicated `buttonCell` row at `y >= 768` separate from
  square `plateCell` header plates, also baked to Unity `Resources/LiftArt/lift-atlas.png`
  via `tools/unity-assets/export-lift-art.mjs`; no overhead `无障碍电梯` sign),
  smooth 24-segment circular push buttons (`pushButton` + `atlasDisc`) and circular
  cabin `小心夹手` door stickers, 1024² polished 4-tile granite car floor, full cabin
  interior (ceiling diffuser/downlights/CCTV dome, handrails, main COP + tilted
  accessible panel), car-top kit, and `2.58 m` flush landing portals. Glass shafts
  draw an internal steel frame with point-fixed spiders and manifestation/caution
  bands; steel shafts stop corner posts and recessed dark backing beneath the roof
  cap and piece out walls and the roof cap using dedicated `1×2` (`512×256`) and
  `1×1` (`256×256`) hairline-brushed stainless panels (`steelPanelBox`, unstretched
  physical UVs at `~294 px/m`, `14 mm` dark welding seams, `0.87 m` module unit).
  The builder `玻璃`/`不锈钢` toggle tile uses custom `LiftStyleArt` (`visual:
  'lift-style'` in `AttributeArt.tsx` / `builderAttributes.ts`). Shaft meshes
  register in `liftPickMeshes`.
  Covered and uncovered head-houses accept one lift along either side or at the
  rear. `ExitModel` trims its barrier and owns the committed street stone casing
  and canopy (`exit-elevator-bay`, omitted when `ctx.preview` is true so exit
  hover/delete/move previews never cover the elevator). The casing tags
  `userData.exitLiftId` so `CameraSystem.pick` and `pickModuleSurfaceHit`
  (`pickModule`, `pickModuleHit`, `pickModuleSurface`) resolve hits on the casing
  to the attached `lift` across Delete, right-click bulldoze, Select, Move,
  Picker (P), and Lift extension (`moduleTarget` keeps ray-picked `lift`/`exit`
  surfaces ahead of cells behind them). `ModuleSystem.moduleBox` excludes
  `exitLiftId` subtrees from `exit` bounds and includes matching `exit-elevator-bay`
  subtrees on the attached `lift`. `LiftModel` keeps the configured shaft and
  cabin material, with steel doors at the street bay and `buildExitLiftBay` on
  `ctx.preview`. On `ctx.preview` (after the `omitModelDetail` pass) and on placed
  hover/selection (`ModuleSystem.createDirectionArrowOverlay`),
  `buildLiftDoorDirectionArrows` mounts `preview-direction-arrow` (`0.90` opacity,
  `#48e08a` valid / `#ff4b42` blocked) outside each active door face (`k + 0.22 m`
  to `k + 1.16 m`, `0.32 m` above landing floor, excluding shared walls on attached
  exit bays and returning `null` when all stops are `none`).
* **PSDs & bridges** (`PsdModel`, `PsdHeader`, `PsdHousing`, `PsdDecals`, `PsdEndModel`,
  `TrackModel`, `BallastTrackModel`, `TrackGantry`, `Bridge*`, `NoiseBarrierModel`):
  * Full-height PSDs stand `PSD_FULL_HEIGHT = 3 m`: 2.35 m glazing, 0.6 m top
    information plate, 0.05 m cap (no top padding); half-height PSDs stand
    `PSD_HALF_HEIGHT = 1.45 m` with route/station glass stickers. Both share
    `PSD_WALL_OFFSET = 0.34 m`, `PSD_BASE_DEPTH = 0.18 m`, `platformBlockInsets`,
    and recessed `0.04 m` moving-leaf frame depth (`0.05 m` / `0.06 m` half-height
    leaf rail/cap, keeping track-side frames at `-0.05 m` from the track boundary
    so Type A open plug doors clear single and dual platforms).
  * `PsdHeader.ts` prints bilingual platform-facing (`FrontSide`) route/station panels
    (`1024×256`) styled across all 12 cities via `psdStyleFor(cityStyle)` (including
    aspect-compensated circular badges, city-specific route strips, and dark backlit
    navy fascia for Xi'an; `PsdModel.ts` tags `userData.psdCityStyle` so
    `ModuleSystem.repaintPresentation` rebuilds 3D city fittings such as metallic/gunmetal
    bottom trim and city-specific `psd-door-number` badges on city switch): terminal
    status matches station name against the platform's own direction (`upTerminus` for
    `up`, `downTerminus` for `down`), hiding the next-destination arrow at terminals
    and drawing schematic stops with no invented names or codes (`stationCode` only
    appears when the station is in `line.stations`).
  * `finishPsdHousing` strips buried coplanar faces on intersecting opaque PSD boxes.
  * `BallastTrackModel.ts` builds ballasted (`有砟`, `cfg.trackBed === 'ballast'`)
    track beds using the shared deterministic 256×256 procedural crushed-gravel
    `ballast` material (`PieceBuilder.ts`): a 1:1 world-UV trapezoidal gravel prism,
    8-station chamfered concrete sleepers (`ballast-sleepers`, 12-tri Low box),
    deterministic LOD0 octahedron gravel stones (`ballast-stones`, omitted in Low via
    `omitModelDetail`), heavier tie plates/clips, standard rails at exact `RAIL_HEAD_Z`,
    and surface platform shoulder guides (`platform-ballast-guide`).
  * Bridge noise barriers/railings (`BridgeNoiseBarrier`, `BridgeRailing`,
    `BridgeEdgeConcrete`), ground `NoiseBarrierModel`, and `TrackGantry` share
    `PSD_WALL_OFFSET` / `trackSideFixtureOffset` alignment and clear neighbouring gantry
    posts across seams.
* **Courts, fences & barriers** (`CourtModel`, `FenceModel`, `BlueSteelFence`):
  * `CourtModel` renders 14 × 7 m pickleball/badminton courts with an open
    `THREE.LineSegments` net (`SurfaceObject` so slicing and section clipping include
    it) plus 2 m portable dividers (`variant: 'divider'`).
  * `FenceModel` builds continuous L/T/+ joints from `fenceArms` (`sim/fences.ts`),
    connecting to gate machine sides and stair/escalator landings (never `stair-block`).
    `BlueSteelFence` draws the 2 m construction variant (solid kick panel + diagonal
    wire mesh omitted in Low).
* **Restrooms, retail, booths & fixtures**:
  * `UrinalModel`: wall-hung ceramic shell (local `+y` faces room) with recessed bowl
    (`SHELL_RINGS`, 64×3 subdivisions High → 12 segments Low), standalone and
    cell-independent. `CubicleModel` and `SinkModel` share `RestroomFixtures`
    ceramic/turned helpers; swing doors and sink water streams remain independent rigs
    outside equipment batching.
  * `ShelfModel` / `DisplayShelves` / `ShopShelves` / `ShopStock` / `ConvenienceStock` /
    `HotFoodCounter` / `IceCreamFreezer` / `ProduceDisplay` / `CafeBackbarStock` /
    `ClothingFixtures` / `RetailArt`: 23 shelf variants (including `cooler-open`,
    `oden-counter`, `oven-counter`) with sculpted `InstancedMesh` merchandise
    (`stockBatch`, omitted in Low), integrated LED strips (`retailColdLight` /
    `retailWarmLight`), and a shared `8×8` (`1024×1024`) bilingual print atlas
    (`RetailDecals`: fixture signage kept in Low; price and package labels omitted in
    Low). Gondola backs/headers/decks, freezer rims (opaque `exitRed`), fruit
    crates/brackets, and front uprights butt cleanly with zero overlapping volumes or
    protruding posts, and `flaredCupGeometry` recesses coffee crema below the rim.
    `WideBackbar` builds continuous 2 m / 4 m café prep cabinets rather than tiled 1 m
    units. `CheckoutModel` / `ShopCounter` (`ConvenienceWorktop`) build flush
    metre-wide 1–4 m counters. Translucent hover/selection previews apply
    `polygonOffset: true` (`factor: -2, units: -2`) in `PreviewMaterialCache` and
    `GhostSystem` so overlays never z-fight coincident placed models. `OfficeChair.ts`
    is shared by `DeskModel` and `BenchModel` (`office-1`).
  * `BoothModel` builds a closed box inward from outer edges with corner mullions
    (`ticket`) or a single-shell white counter with a sloped accessible front dip
    (`info`). Monitors use `sim/booths.ts` (`boothScreenPositions`) to seat flush on
    solid flat counter spans without overhanging edges, glazing, or `info` dip
    shoulders; `info` overhead canopies hang via 4 corner steel suspension rods and
    ceiling plates only when all 4 corners find a ceiling within `3 m` above the
    header (`boothHeaderHang`), and are omitted otherwise (`boothModelInputs` in
    `structuralModelInputs.ts` + `moduleDependencies.ts` invalidate affected `info`
    booths on cell/roof/opening edits). `GlassModel` builds 3D structural box-section
    steel mullions/transoms (`GLASS_FRAME.depth = 0.14 m`, metric unstretched UVs via
    `uvScale = 0.5`, recessed dark welding/expansion gaps on spans `> 1.35 m`),
    double-layer IGU glass (`glassSheet = 0.008 m`, `glassGap = 0.018 m` air cavity,
    warm-edge spacer, EPDM glazing gaskets), and proud anodized exterior cover caps,
    with an explicit 18-tri Low LOD. `DoorModel` builds 1.99 m single/double
    steel/wood/glass doorways reused by `RoomModel` and snapped into floor-standing
    `GlassModel` curtain walls (leaving the lower doorway section unglazed).
    Floor-standing `玻璃幕墙` panels also stack vertically onto coplanar lower curtains
    into full multi-row grids (`snapCurtainToStack`, `curtainStackSupportedCell`),
    shrink their drawn height and envelope bottom by `outdoorSurfaceLift` when standing
    directly on raised `sidewalk`/`lawn` tiles (`h = spec.h - lift`) so their top always
    ends on the exact integer metre `z + 1 + spec.h` and stacked upper rows remain at
    `0 m` lift with zero offset drift,
    and slice by vertical envelope midpoint in `SceneSystem.moduleLevels`.
    Hardware is real-scale: a single leaf carries a 125 mm lever set (54 mm rose, 1.0 m high)
    plus a 28 mm lock cylinder, a pair carries slim 280 mm pulls, and every leaf has three butt
    hinges (36 x 100 mm plates round a 22 mm `door-hinge-knuckle`). Posts and head carry a
    rebate stop strip; the frame, not the hardware, sets the 0.32 m outer face.
  * `ClockModel` builds double-sided geometry dials (no numerals; back dial rotated π
    around world Z) with `ClockRig` pivots; `RailSignalModel` stands 1 m tall on a
    `floor.concrete` plinth/post with mutable Y/G/R aspects (top-to-bottom `+z` to `-z`,
    red/green driven by nearest service in `PlateSystem`); `MonitorModel` builds 1 m
    ceiling-hung and 3 m 12-screen wall cabinets.
  * **HVAC outdoor unit (`AcUnitModel`, `AcUnitArt`):** `3 × 2 × 2.7 m` floor-standing
    chiller clad in unstretched physical-UV welded steel plates (`ac-panel-2x1` 512×256
    and `ac-panel-1x1` 256×256 via `weldedPlateGeometry`) separated by 10 mm recessed
    dark seams over a `darkSteel` core, paired with a WeakMap-cached Z-up rooftop sky
    reflection `envMap` (`acUnitMaterials`, disposed via `onDisposeModelMaterials`).
    Combines a galvanized I-beam skid base with rubber isolator pads, multi-layer
    condenser coil bays (`ac-coil-fins` + 3D angled dark/light louvers + protective wire
    mesh + corner wraparound vents), twin Venturi axial fans (swept blades, inward dark
    plenum barrels, chrome rims, domed wire guards, roof lifting lugs), insulated &
    copper refrigerant pipes with brass valves/pressure gauges, a front-right
    weatherproof disconnect box with grey/orange/blue conduits & wires, and an opaque
    512×256 decal atlas (`ac-decal`). Retains outward welded-plate quads, coil faces,
    skid rails, and 8-sided fan shells in Low (`240` tris, `1.2%` of High).
  * **TVMs & Turnstiles (`TvmModel`, `GateModel`):** Driven across all 12 cities by
    `sim/concourseEquipmentStyles.ts` while keeping `guangzhou` byte-identical.
    `TvmModel` tints cabinets/plinths/consoles/instructions/hoppers via `ownedMaterial`,
    paints localized `256 × 64` marquees (with `drawMetroMark` emblems on Shanghai,
    Hangzhou, Xi'an, and Zhengzhou), and tags `userData.tvmCityStyle` + `tvmLineHex`.
    `GateModel` + `GateArt` build `1.50 m × 1.00 m` classic (`old`, `1.02 m` tall) and
    modern (`new`, `1.22 m` tall) fare gates (`1.46 m` brushed SUS304 stainless chassis
    with 7 mm recessed maintenance-hatch pockets, 4 mm vertical nose weld seams, cooling
    louvers, cam locks, hinges, countersunk screws, 12 IR eyes, EPDM wing-slot gaskets,
    512² decal atlas `gateDecal`, 256² backlit LCD/QR atlas `gateScreen`, `gateSteel` /
    `gateChrome` common stainless slots, and 38 mm beveled filleted matte PU rubber wings
    with 128² grain `gateWing` via `createFilletedWingGeometry`, or translucent smoked/clear
    acrylic wings for `chengdu` `new`, `nanjing` `old`/`new`, `zhengzhou` `new`), attach
    cabinet-bounded accents at `faceY = 0.730` (`x ∈ [-0.50, -0.20]`, `z ≤ 1.298`, omitted
    in Low via `omitModelDetail`), and tag `userData.gateCityStyle` + `gateLineHex` for
    presentation invalidation on city switches and primary line colour edits.
* **Exits & city variants** (`ExitModel`, `DoorwayExitModel`, `StreetDecorModel`, city
  canopies/headers/guideposts): Covered/uncovered 1–3 bay head-houses on 0.25 m plinths,
  wall-mounted 1–4 bay doorways (fixed font size with bay-width spacing), and 1×1 × 4 m
  virtual exits sharing `GuidepostModel`. `exitHeaderResolution` applies 4× logical
  print scale for Chengdu, Chongqing, Wuhan, Nanjing, and `REFERENCE_CITY_STYLES`
  (`tianjin`, `hangzhou`, `xian`, `zhengzhou` via `ReferenceCityWayfinding.ts`).
* **Outdoor surfaces, trees & street roads**:
  * `OutdoorSurfaceModel`: vertex-coloured `sidewalk`/`lawn` geometries (10 sidewalk
    variants and 7 lawn variants; 0.10 m raised default or 4 mm flush `cfg.flat: true`
    with 0 m `outdoorSurfaceLift` for both sidewalks and lawns) shared across
    `SurfaceBatches` and previews, masked over openings via `outdoorSurfaceHidden`.
  * `TreeModel`: offline-baked EZ-Tree ash (`assets/trees/street-ash{,-lod,-far}.json`),
    two shared meshes (`tree-trunk`, `tree-crown`) marked `staticInstances` with 3
    screen-pixel LOD tiers.
  * `RoadModel`: asphalt plane, overlap-clipped white/yellow ink (`roadInkIntervals`),
    directional lane arrows (`RoadArrowMarking`), and junction zebra crossings/signals.
    `RoadVehicleModel` + `vehicles/{VehicleKit,RoadCar,RoadBus,RoadCycle}` generate 6
    grayscale variants (`suv`, `sedan`, `bus-orange`, `bus-mosaic`, `moped`, `bicycle`)
    at 70% High / 45% Low opacity with a merged depth-only prepass (`colorWrite: false`,
    `depthWrite: true`, `renderOrder: -1`).

## Geometry Snapping Anchors & Picking

Placement and moving follow actual visible geometry, never a nominal storey band or
`levelBase`. Changing `levelBase` without changing geometry leaves snap results
identical.

| Target Category | Anchor / Support Source |
| --- | --- |
| Floor equipment, tiles, walls, rails, roads | Picked surface cell/deck, exact surface height, or empty-space work plane (`pickPlacement` prioritizes nearest visible object over terrain behind it). |
| Wall posters, signs, monitors, maps, lettering | Pointed wall course via `wallDecorAnchorZ` (short signs < 1 m vertically centred in course; other panels bottom-aligned; `calligraphy` uses integer anchors + authored ink inset; vertical `calligraphy` wraps thick round pillars via `calligraphyOnPillar`). |
| Wall glass | Pointed wall course (`wallMountFollowsCourse`); lone slab edges keep slab height. |
| Ceiling props | Nearest exposed slab or rail-deck underside above the aimed column (including unexcavated street); `ceilingAnchored` is inferred solely from actual support above. |
| Hanger-mounted props & hanger suspension | Hit hanger beam translates to its attachment anchor; hanger endpoints seek nearest real block/roof backing overhead. |
| Pillar / lift extension targeting | Actual shaft overlap with pointed air cell; `CameraSystem` enables layer 31 so upper batched shafts remain pickable. |
| Doors, booth signs, exits, ramp bays, PSD ends/covers, floor marks | Host curtain, booth header, backing block, landing, screen door, or rail geometry in its own rotation/dimensions (`pickModuleInBounds` / `pickRoofModuleNear` provide gap-forgiving fallbacks occluded by nearer blocks). |

* **Grid-safe picking**: `pickCells(point, normal)` reads the hit cell 0.02 m inside the
  surface and snaps only the outward placement normal via `faceAxis`/`faceStep` so
  wedges and sloped ramp cuts never emit fractional coordinates.
* **Camera-driven facing**: `facingFrom(camera)` negates `Camera.getWorldDirection`
  (piece → eye). `SceneRenderer.onCameraAim` emits when horizontal aim shifts by
  `> 1e-3` so wall-mounted hover/move ghosts re-aim on orbit.

## Exact Ramp Undersides, Chunk Meshing & Ceilings

* **Sharp blockwork** (`chunkMesher.ts`): 1 m cube profiles with zero bevel/rounding;
  exposed sides cull only against covering neighbours (`coversSide`), including inside
  the slope-partitioning path (`neighbours` and `otherHeight` check
  `coversSide(..., ignoreSlope = true)` so non-covering half-walls, corners, compound
  cuts, wedges, and insets never cull adjacent faces; mirrored in Unity's
  `StationCellMesher.cs` `CoversSide`). Supports half-walls, quarter-cell corners,
  compound cut masks (`cuts`), 45° upper/lower wedges (`wedgeSlope`), and PSD
  track-side `platformBlockInsets`.
* **Exact ramp underside surfaces** (`rampSurfaceMesh.ts`): `rampSurfaceRegions` splits
  every slope-cut cell at all `SlopeCut.patches` footprint bounds, `[0, 1]` clamps,
  `SlopeCut.base` clamps (outer lower landing only — interior stair landings never
  flatten ground beside them), and plane-to-plane intersections before triangulation so
  no triangle chords across bends or gaps. Unoccupied cells under a truss standing on
  solid ground (`slopeFills` / `rampFillKeys`) mesh seamlessly up to the soffit.
* **Render-only ceiling classification** (`ceilingCells.ts`): Routes explicit
  `suspended-ceiling` / `opening-ceiling` plates and inferred single-course overhead
  slabs (over a solid floor with clear air between and an orthogonal neighbour) into
  `ChunkSystem` pass `c`, toggled by `autoCeiling` (`隐藏天花板`). Blocks < 3 m above
  their storey floor base remain floor geometry (protecting raised platforms), and
  untagged linings directly beneath an upper plain floor course stay in their own storey
  slice.

## Wall Decor, Signage & Artwork Pipelines

* **Text fitting**: Every canvas decal uses `drawModelText` (`modelLabels.ts`) with
  localized `t('printed_*')` keys—never hardcoded English or stretched fonts.
* **Posters & line maps**: `adArt.ts` eagerly globs `assets/posters/*.webp` (never
  `assets/ads/`, which ad-blockers reject), decodes all images before building
  materials, and applies aspect-preserving centred crops via `panelUv.ts`.
  `lineMapArt.ts` + `cityLineMapCache.ts` lazily decode `assets/linemaps/*.{jpg,png}`
  per requested city while drawing `lineMapFace.ts` placeholders until ready.
* **Signs, calligraphy & TVs**: `pictograms.ts` decodes inline PNGs into `signFace.ts`
  (5 marks are vector-drawn; `signFace.ts` follows `sim/signStyles.ts` per-city
  wayfinding rules across all 12 cities plus optional per-face `bg` grounds with
  luminance-aware contrast plaques and tinted icons, while `SignModel` switches
  `steel` vs `darkSteel` rods per city); `calligraphyFace.ts` uses deterministic
  FNV-1a glyph offsets over a transparent background; `stationDisplay.ts` renders
  city-styled 960×540 TV plates across all 12 cities (`tvStyleFor`, `tvPosterRectFor`
  sharing an exact `0.75 × 0.82` aperture across 4 `(x, y)` buckets, `tvLineStatus`,
  `nearestTrainService`) while `TvModel` supports single-sided and 180° back-to-back
  pairs (`TV_HALF_DEPTH`, `FrontSide` poster materials, city-aware rod material).


## Wall Fixture Geometry and Night Lighting

`LightModel` and `RoomNightLights` share `WALL_LIGHT_HEAD` in `sim/lights.ts`. The wall light has a `320 × 205 mm` backplate flush at local `Y = -0.5 m`, head centre at `Y = -0.4325 m`, and emitter offset `52.5 mm` along the lens normal (check wall contact and width at all 4 rotations). Use the head pivot and downward pitch for lens and beam; wall fixtures stay out of ceiling clusters. Night lighting uses up to 8 separate spotlights (`114°` full cones for `壁灯`, `42°` for `射灯`), keeping the diffuser emissive with existing daylight and Hide UI gates. Regenerate base menu PNGs with `MENU_BASE_IDS=light-wall,light-spot` and `tools/render-menu-thumbnails.mjs` after building the game.
