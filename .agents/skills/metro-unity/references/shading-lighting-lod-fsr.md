# Unity Shading, Lighting, Reflections, Glazing, LODs & FSR 1.0

## Finish shading, reflections & architectural glazing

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
  camera). Builds concave/double-axis-packed trays (`StationExplodedLayoutPlan` /
  `StationExplodedPlan.Compute`, testing `[preferred, alt, (1, 1), (-1, 1)]` —
  never anti-camera `(1, -1)` — over all retained cells, rotated `Plan`/`Patches`
  world-AABB tiles, and structural module/round-tunnel footprints via
  `StationTunnelRules.Footprint`, with `AxisStep`-aware `HasThreeShared4`/`HasThreeShared2`
  infill, `half-wall:cx`/`cy` `HasShape`, `OrientedModulePoint` ramp passenger support,
  and strict interior `z > minZ + 1 && z < maxZ + 1` `OrientedModulePoint` cut guides in
  `StationExplodedConnections`, pinned against `station-exploded-view-oracle.json` by
  `StationExplodedLayoutTests`, `StationExplodedConnectionTests`, and
  `StationCustomOrientationTests`), deferred props/connectors (`PropsBatchBudget = 96`/frame),
  dashed guides (`Metro/Station Exploded Guide`, `StationExplodedGuide.shader`), and live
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
