---
name: metro-game-sim
description: Pure simulation layer in game/src/sim/ — 5 m grid and inverted street plane, walking graph, sparse hierarchical crowd routing, rolling stock and train service, vertical circulation, fare gates, activities, demand/clock/metrics, road traffic, and the opt-in Rust/WASM A* routing prototype in game/wasm/. Use when editing game/src/sim/, game/wasm/, or sim-coupled rules in game/src/build/.
---

# Pure Simulation (`game/src/sim/`)

`game/src/sim/` is the deterministic, pure-TypeScript simulation engine for Station Designer.
Every module runs directly in Node (for unit/integration tests) and inside the browser Web
Worker (`sim/worker.ts`).

## Dependency Boundary and Coding Rules

`game/test/layering.test.mjs` enforces a strict one-way dependency boundary:

- **`sim/` imports nothing outside `sim/`** — zero external packages and zero imports from
  `build/`, `render/`, `persistence/`, `data/`, or `app/`.
- **Zero DOM or framework coupling** — never reference `document.`, `window.`,
  `requestAnimationFrame`, `three`, or `react`.
- **Single Worker boundary** — `sim/worker.ts` (with `sim/protocol.ts`) is the only file in
  `sim/` that calls `postMessage`.
- **Strict TypeScript** — keep `.ts` extensions on relative imports, use `import type`, and
  never use TypeScript `enum` (`erasableSyntaxOnly`; use `as const` objects such as
  `AgentState`).
- **Determinism** — `seed + tick => identical crowd`. Draw all journey randomness from the
  single `Rng` (`sim/rng.ts`, mulberry32) in fixed iteration order; never call `Math.random()`
  or `Date.now()` in sim logic. Identity-derived variation (gait, physique, activities, road
  traffic) uses deterministic hashes (`sim/walking.ts`, `sim/activities.ts`, `sim/roads.ts`)
  without touching `Rng`.
- **Time base** — `SIM_SECONDS_PER_TICK = 1.0`, `BASE_TICK_MS = 1000`. Fast-forward
  multiplies ticks per real second (`intervalMs = max(4, BASE_TICK_MS / speed)`), never the
  simulation step.
- **Tuning constants** — live in `sim/constants.ts` (or `sim/stock.ts`), except sparse-routing
  constants which live in `sim/sparseConstants.ts` so baked-passenger hashes over
  `sim/constants.ts` stay stable.

```powershell
cd game
npm run typecheck  # tsc --noEmit
npm test           # node --test "test/**/*.test.mjs"
```

## Grid, Storeys, Street Plane, Zones, and Finishes

- **Coordinates and packing** — `+z` is up, `n` is `+y`, `e` is `+x`, `top` is `+z`. Always
  pack integer cell coordinates with `packKey(x, y, z)` (`sim/types.ts`, number arithmetic
  over `±4096 m`), never bit shifts.
- **Custom floor elevations (`sim/floors.ts`) & 5 m default profile** — Default
  spacing is `STOREY_HEIGHT = 5` across 15 floors (`B8:-40 .. B1:-5, 1F:0 .. 7F:+30`,
  range `−40..+30 m`). Stations may store custom `floors: FloorDef[]` (`resolveFloors`
  falls back to a 5 m ladder shifted by legacy `levelBase` with `1F = levelBase`).
  Use `floorBand`, `floorHeightAt`, `floorTopAt`, `floorElevations`, `stepFloor`,
  `floorLabelAt`, `moveFloorWithPush` (1 m min squeeze, underground `<= -1` /
  above-ground `>= 0` partition), and `hasGroundFloor` / `groundDisplayBand` /
  `floorBandOrGround` (standalone `0 m` ground display rule when `1F != 0`, no
  standalone `G` level) instead of hardcoded 5 m arithmetic. Editable cells are
  1 m blocks; turning stairs store half-metre internal landing `z` coordinates that
  `buildGraph` synthesizes as virtual walk nodes. See
  [five-metre-profile.md](references/five-metre-profile.md).
- **Inverted street plane (`sim/ground.ts`)** — At `z = GROUND_Z` (`0`), absence means solid
  `zone: 'outside'` pavement; dug holes store `{ fill: 'void' }`, and module-derived holes
  (non-tunnel tracks at `0 m` and `1 m` via `trackCutsGround` — including `roadPlacementIndex` —
  ramp openings, and head-house pads) are omitted without writing document cells.
  - `withGround(cells, modules, GROUND_MARGIN = 16)` materializes the bounded window for
    `buildGraph` and meshing; point checks use O(1) `solidAt` / `virtualSolidAt` /
    `groundHoleAt`.
  - `painted-ground` records keep `zone: 'outside'` and do not expand the ground window.
- **Custom build orientation & multi-angle plans (`sim/blockAxis.ts`, `sim/buildDirections.ts`, `sim/blockPlans.ts`)** —
  Cells built at a custom `buildAxis` (`0°..89°`) pivot around the `(0, 0)` tile corner
  (`gridPoint(u, v)`), map into integer coordinates via reversible 3-shear addressing
  (`axisAddress`), and persist exact rotated world footprints on `Cell.plan` plus trimmed
  intersection fragments on `Cell.patches` (`joinBlockPlans`, bounding candidate scans via
  `solidCellsInBounds`). `stationPlanIndex` (`sim/blockPlans.ts`) maintains a 64-shard COW
  spatial index (`ShardedReadonlyMap`, `applyPlanIndexDelta` via `diffCellArrays`,
  refcounted `planChunks`, `hasPlansOnLevel`, `overlayPlanIndex` for ghost/ground overlays,
  `registerDocumentCache` cleanup), paired with numeric `packKey` chunk buckets in
  `solidCellIndex.ts` (`±2.5 m` query margin, COW bucket deltas for `<= 512`-cell edits) and
  cached incremental `Int32Array(90)` axis counts in `sim/buildDirections.ts` (bypassed for
  `< 256` arrays to tolerate in-place test `.push()`). `stationDirections` / `nextDirection`
  enumerate and cycle the native grid angles present in a station. Exact 2D polygon helpers
  (`subtractConvex` with optional overlap collection, `subtractPolygons`,
  `uncoveredEdgeIntervals` with configurable probe, `polygonsTouchEdge` with configurable
  tolerance, `pointInPolygon`, `circleIntersectsPolygon`) power watertight multi-angle joins,
  mitred auto-wall & manual-wall profiles, contact-finish cleanup, walking-graph
  connectivity, and Walk Mode physics. Modules store `cfg.axis` (`moduleYaw`,
  `moduleOrigin`, `orientedModuleAnchor`, `orientedCellCenter`, `orientedModuleCell`,
  `rotateAxisVector`, `orientedModulePoint`, `inverseOrientedModulePoint`), including oriented
  vertical equipment (`escalator`, `walkway`, `stair`, `lift`, `booth` across `lifts.ts`,
  `stairs.ts`, `booths.ts`, `openings.ts`, `station.ts`, `world/World.ts`, `walkMode.ts`, and
  `placement.ts` — following `buildAxis + 0/90/180/270°` on both fresh placement in
  `EquipmentTool.ts` and Move in `MoveController.ts` / `movedModule` except when snapped to
  an axis-0 exit bay, with oriented landing/belt floor checks via `stationPlanIndex` in
  `escalatorBasesSolid` and `moduleFloorOk`), cross-angle auto-connecting `tactile`
  (`sim/floorDecor.ts`), `fence` / `fence ↔ gate` / `noise-barrier` (`sim/fences.ts`), and
  floor-standing `glass` curtains (`sim/placement.ts`), and wall-mounted families resolving
  exact rotated wall planes on `plan` cells via `sim/bracketFaces.ts`. Oriented wall/block
  validation (`blockReason`, `cutCourseReason`, `BlockIndex.opening`, `rampOpeningAt`,
  `flatEnvelope`) accepts `axis`, evaluating ramp openings at `orientedCellCenter`, testing
  equipment blockers via SAT OBB (`orientedCellBox`), and emitting tight OBBs for angled
  `platform-edge` modules so oriented walls beside angled stairs/escalators/PSDs are never
  falsely blocked by 3-shear lattice sawtooth offsets. `clearTrackBedCells` (`build/model/State.ts`) and
  `commitTrackRaw` (`build/rail.ts`) test oriented cells by true world center
  (`orientedCellCenter` → `trackCellAt`) so angled tracks never dig adjacent oriented
  platform-edge blocks. `generatedGround` (`sim/ground.ts`) reuses a 1-slot `lastGeneratedTail`
  across non-grade edits, `cosmeticEdit.ts` (`modulesIdentical`) and `decorInert.ts` avoid
  full-document serialization, and `placement.ts` (`staffBodyCache`) + `stationStaff.ts` /
  `worker.ts` (`staffAffectedByEdit`) skip 70k outdoor surface tiles and unchanged staff
  rebuilds during rotated-station edits.
- **Block shapes and contact finishes (`sim/types.ts`, `sim/contactFinishes.ts`)** — Non-full
  blocks normalize to `CellShape`: `half` (`half-wall:<side>`), `corner` (`half-corner:<side>`),
  compound `cuts` (4-bit quarter mask `NW/NE/SE/SW`), or `triangle` (`tri-upper:<side>` /
  `tri-lower:<side>` / `tri-plan:<side>`). `clearContactFinishes` strips face finishes wholly
  covered by adjacent solid blocks (including rotated `plan` faces via `uncoveredEdgeIntervals`
  and `subtractPolygons`) while preserving partial contacts, inset/slope faces, and both sides
  of `suspended-ceiling` cells.
- **Ceilings and partially covered floor zoning (`sim/zones.ts`, `sim/openingCeilings.ts`,
  `build/model/Zones.ts`)** — A floor cell must be solid, walkable (`floorSpeed > 0`) or a
  column-foot `floor.track` bed, not tagged `suspended-ceiling` or `opening-ceiling`, and not
  a thin-wall/corner/cut cell itself.
  - A thin wall, corner, compound cut, or `lower` wedge above a real floor leaves that floor
    exposed and zoneable; a full block or `upper` wedge covers it.
  - `clearSupportedOpeningCeilings` strips `opening-ceiling` once solid support is restored
    underneath.
- **Fare zones (`sim/zones.ts`)** — `ZONES` are `none`, `outside`, `unpaid`, `paid`,
  `platform`, `restricted`. Unlabelled cells read `DEFAULT_ZONE = 'none'` (unpaid side);
  room-purpose paints (`store`, `toilet`, `office`) write `Cell.room` without altering fare
  crossings. `crossingDir` returns `1` (unpaid → paid), `-1` (paid → unpaid), or `0` (same
  side). `ZONE_LINES_BLOCK` defaults to `false` (pass `zoneBarriers: true` to `buildGraph` /
  `new World` to enforce strict gated crossings).
- **Finishes (`sim/finishes.ts`)** — Finish `family` governs behaviour (`floor` walkable,
  `track`/`floor.soil` `speed: 0` non-walkable); `DEFAULT_MATERIAL = 'floor.concrete'`,
  `RAMP_SOFFIT_FINISH = 'ceil.steel'`. Any material paints any exposed face
  (`finishPaletteGroups`).

## Core Simulation Contracts

### 1. Walking Graph and Sparse Hierarchical Routing
`buildGraph` (`sim/station.ts`) turns exposed walkable cells (including rotated `plan` cells
connected across same-angle and cross-angle seams via `polygonsTouchEdge` and resolved by
`walkNodeAtWorld` / `planNodeIndex`, using `overlayPlanIndex(stationPlanIndex(data.cells), ...)`,
dense per-`z` `Int32Array` node grids, flat typed-array edge buffers, per-`z` `exitWallsByZ` +
8 m `wallNearByZ` bitmaps, and a 4-neighbor same-axis interior `plan` fast path, plus virtual
head-house exit pads
and turning-stair landings, minus fences, booth/counter/shelf/cabinet/pillar/post/road/lift and
walkway-interior cells) into a CSR graph with diagonal open-floor walks, storey-scoped ramp and
exit barriers, and capacity servers. `routingMode` defaults to `'sparse'`
(`sim/sparse{Constants,Policy,Graph,Router}.ts`): 16×16-cell regions (sorted with reusable
typed-array insertion sort in `buildSparseTopology`), lazy exact `canReach`,
shared field-free `ReverseCoarseTree` reverse Dijkstra trees, LRU 16 MiB reverse distance
fields, rolling 16-step local walking (`SPARSE_REFILL_THRESHOLD = 7`) with standing occupancy, 2-step soft claims, and 3-pass
refill priority, plus `'legacy'` A* rollback and optional WASM search hooks. `World.stepWalk`
carries leftover tick time across consecutive plain floor waypoints while verifying straight-chord
clearance against ramps, glass walls, roads, and gate cabinets (and preserving screening-detector
checkpoint stops).
See [routing-and-crowd.md](references/routing-and-crowd.md).

### 2. Rolling Stock, Tracks, and Train Service
Five stock classes `STOCK_CLASSES = ['A','B','C','D','L']` (`sim/stock.ts`), 98% scale
(`trainScaleForStorey`), authoritative `doorCentres`/`passengerDoorCentres`/`doorRunOffsets`
(excluding Type D's two `0.8 m` cab-end crew doors from passenger service, PSDs, and Walk Mode
via `STOCK.D.passengerCabInset = 5.95` while keeping physical car door pitch unchanged), fixed-phase cabin
alighting/boarding choreography (`approach → berth → opening → dwell → closing → hold →
depart`), per-`(line, track)` dispatch (`sim/headway.ts`, `sim/trainSchedule.ts`), curved
angled turnouts & crossovers (`sim/railSwitch.ts`: `railPath`, `railPose`, `carPose`,
`crossoverBranches`), and 10-float
pose packing (`sim/trainFlags.ts`). See [rails-and-vertical.md](references/rails-and-vertical.md).

### 3. Vertical Circulation, Gates, Exits, and Placement
Shared `single`/`double`/`triple` ramp rise families (`sim/rampLengths.ts`: 2–6 / 7–11 /
12–16 m), straight/turning/forward stairs (`sim/stairs.ts`: every multi-run style puts
a landing at each storey middle and intermediate storey floor with ≤ `STAIR_MAX_RUN_STEPS`
(18) risers per run via `stairRunLevels` / `chainedFlights`, repeating 90° turns, alternating
180° switchback and side-step forward lanes to preserve the first storey's two-lane footprint,
and evaluating quarter-turn cells/shapes per flight pair via `stairQuarterTurnAt`), 30°
escalators (`sim/escalators.ts`; `buildGraph` stores `fromLift`/`toLift`/`inset` from
`exitLandingHeight`/`escalatorInclineRun`/`stairTreadTrim` on `ServerDef.ramp` plus
`StationGraph.exitDeckCells`, so `World.stepRide` follows the 4-point arc-length polyline
matching rendered treads/handrails across top and bottom halves before restoring
`rideEndNodeZ` on dismount, and `World.writeTransfer` applies `+EXIT_BASE_HEIGHT` on exit
head-house decks for pop-free transitions in parity with Unity `StationRidePath`/`DeckTop`),
flat step-free moving walkways (`sim/walkways.ts`),
multi-storey mixed-interval lifts (`sim/lifts.ts`; `World.queueFacingYaw` aims escalator/stair/walkway queues into the ramp throat and lift queues at their floor's `front`/`back` doorway from `+0.15 m` outward on the landing, while `World.stepLiftRide` emits `AgentRenderState.Walking` with `activity = 0` during boarding/alighting and faces all settled cabin riders out their exit door), gate policies, forecasts, and non-blocking
turnstile queueing/cabinet clearance (`sim/gates.ts`, `sim/gateTraffic.ts`, `sim/gateQueue.ts`:
spaced rank slots `> PERSONAL_SPACE` with organic stagger, tail-joining, solid cabinet collision
envelopes, lane-centreline `+0.15 m` passage steering, opposing exit-runway clearance, and
neighbouring-gate corridor exclusion for queue fan-out), head-house/doorway/virtual exits (`sim/exits.ts`), exact ramp underside
cuts (`sim/openings.ts`, `sim/rampSurface.ts` — with `orientRampBox` emitting rotated 2D
OBBs on `rampEnvelope`/`rampBodyBoxes`), single-verdict placement rules
(`sim/placement.ts` — including rotated `pillar` `orientedRectBox` OBBs, exact 2D SAT OBB
`ModuleBox.obb` collision in `boxesOverlap(..., epsilon)` and `placementColliders` /
`cellCollisionBox`, and `collisionBounds` preserving single-box OBBs while stripping `obb`
from multi-box unions so tightly adjacent rotated props/pillars/ramps never false-collide), angled
gates/queues/activities/staff/monitors (`gates.ts`, `gateQueue.ts`, `gateTraffic.ts`,
`activityStops.ts`, `stationStaff.ts`, `monitors.ts`), and pure first-person Walk Mode spatial physics (`sim/walkMode.ts`: `buildWalkWorld`, `validateWalkDrop`, `sampleWalkSurface`, `walkableDropHighlightCells` / `walkableDropHighlightRects` (full storey-band flat-ground detection via `floorBandOrGround` including raised slabs like `-20 m` inside `-21 m` `B4`, modules placed on `z = 0` virtual street ground, 2 m headroom + non-ground `isWallBlock` filtering, dense per-`z` `Uint8Array` headroom/ground-hole bitmaps, greedy per-plane rectangle merging, and per-band `WalkWorld` caching, benchmarked by `node tools/bench-walk-highlight.mjs --assert`; plus `isWalkDropCameraKey`), and `WalkSession` covering solid floors, rotated `plan` floors/walls via `planIndex` + circle-vs-polygon wall sliding + OBB obstacles, virtual street, exit head-house pads, wall/obstacle sliding collision with `WALK_MAX_STEP_UP` slab clearance, `isCellCarvedByRamp` shaft headroom exemption for uncarved slabs/infill, `0.55 m` comb-plate/landing bridging, `stairFlights`-based block stairs, rotation-accurate glass curtain obstacles (with per-cell doorway cutouts where co-located `door` modules sit), gaze-gated interactive doors (`findNearbyDoor`, `interactDoor`/`interact`, smooth `doorOverrides()` animation even while paused, passable at `open >= 0.45`), cliff-edge guard, straight/turning/block stairs, pause-aware escalators/walkways, and modal multi-floor elevators (omitting doorless `"none"` pass-through stops, camera ray-box gaze-gated `findNearbyLift`, `selecting` floor picker with `stepLiftSelection`/`confirmLiftSelection`/`cancelLiftSelection`, fixed cabin teleport on floor confirm, locked-position/free-look `closing`→`riding`→`open` arrival, and live `liftOverride()`), and live train-interior boarding/riding (`WalkTrain`, `createWalkTrain`, `sampleTrainAt`, `'train'` transport: open-doorway `>= 0.35` gap bridging from platform into cabin floor, side-wall/closed-door/cab-bulkhead/inter-car-gangway bounds, frame-locked carry on moving trains, and safe return to boarding platform when a departed train despawns; fed by `TrainSystem.liveWalkTrains()` / `SceneRenderer.getWalkTrains()` updated before `onWalkTick`), mirrored in Unity `StationWalkPhysics.cs` and pinned by `walk-mode.test.mjs` including real Zoo, Tanwei & Tianhe Park shipped-station sweeps). See [rails-and-vertical.md](references/rails-and-vertical.md).

### 4. Passenger Activities, Station Staff, Demand, Clock, and Metrics
- **Activity stream** — Six-float agent buffer (`[x, y, z, renderState, packedActivity, id]`)
  packs 4-bit kind, 8-bit heading, and 12-bit timeline (`sim/activities.ts`,
  `sim/activityStops.ts`).
- **Automatic station staff** — `sim/stationStaff.ts` derives deterministic staff posts and
  walk loops across all 7 roles (`security`, `ticketing`, `driver`, `store`, `office`,
  `mechanic`, `cleaner`) independently of passenger `Rng`, enforcing floor support and
  swept body clearance (`equipmentIntersectsStaff` in `sim/placement.ts`), desk rotation
  every `OFFICE_SHIFT_SECONDS` (`1800 s`), machine-tied mechanic patrols (`electrical-cabinet`
  and standard `ac-unit`, excluding compact `ac-unit` variants, never empty `restricted` zones, 3 m same-storey rail/tunnel/bridge exclusion,
  station-zone reachability via doors or direct passages, `MECHANIC_INSPECTION_SECONDS = 12 s`),
  cleaner bin loops, staggered patrols, and
  staff-only door crossings (`sim/staffDoorways.ts`, `graph.staffDoorLinks`). Cosmetic
  module edits refresh staff when `staffChangedOnCosmeticEdit` detects module changes.
- **Clock and demand** — `sim/demand.ts` uses separate `workday` and `offday` curves scaled by
  `PERIOD_FACTOR`, driven by `sim/clock.ts` (`periodOf` checks shut hours first; offdays never
  enter `peak`).
- **Metrics and stats** — Station-wide `crowdLos` divides standing in-station bodies (excluding
  `outside` and train riders) by `StationGraph.stationArea`; `sim/history.ts` samples once per
  sim minute (`SAMPLE_SECONDS = 60`), and `sim/globalStats.ts` builds idempotent deltas.

### 5. Street Road Network and Ambient Traffic
`sim/roadDocument.ts` models authored node/segment splits, `sim/roadLaneMovements.ts` defines
turn permissions, `sim/roadNetwork.ts` builds directed lane graphs and crossing/T connectors
with lane-scaled green timing plus Chinese GB 14886 / GA/T 508 `roadSignalDisplay` phase
countdowns and 1 Hz flashing green (`绿闪`: 3 s vehicle, 4 s pedestrian, no pedestrian amber;
`nearestRoadJunction` 24 m sync with `STANDALONE_SIGNAL_JUNCTION` 40 s fallback),
`sim/trafficLights.ts` defines the 6 Chinese signal variants (`pole` 0 m, `arm-3`/`6`/`9`/`12`
cantilevers, and `pedestrian` `人行横道灯`) and approach-width cantilever mapping,
`sim/roadDetails.ts` deterministically plans GB 5768.3 urban
traffic markings (double/single yellow centerlines, 2 m/4 m white dashes transitioning to solid
approach `导向车道线`, crosswalks, stop lines, repeat arrows, `◇` warning diamonds, wide-junction
`路口导向线` guide arcs `< 42 m`, stop-line vehicle cantilevers, paired crosswalk pedestrian signals,
full-box T-junction clipping, $C^1$ flared `bendJoints`, non-overlapping `taperJoints` for unequal-width
inner corners/collinear width steps, `lampBlockedByAsphalt` lamp filtering, Liang-Barsky clipped joint
`curbSegments`/`edgeSegments`, and `nearbyJointFans` straight-curb `jointDeckCuts`) plus CJJ 36 / GB/T 23858 municipal
street details (granite & yellow-black no-parking curbs, barrier-free crosswalk ramps,
wheel-track wear, braking pads, concrete/asphalt repair patches, tar cracks, round/rect
manholes, and gutter drain grates), and `sim/roadTraffic.ts` runs fixed-step (`0.1 s`) metered
vehicle simulation (`ROAD_TRAFFIC_CAPACITY = 320`) with exclusive junction reservations,
dedicated `bike-lane` edges (100% `TWO_WHEELER_WEIGHTS` across 2 parallel independent
sub-streams `subStream ∈ {0, 1}` at `±0.44 ± 0.05 m` — `>= 0.78 m` handlebar clearance inside
the `2 m` shoulder — enabling true 2-abreast riding, moped-passes-bicycle overtaking, and
2-wide red-light queuing at `68%` seed density, `6.3 m` per-stream seed pitch),
curb-lane two-wheeler share on roads without bike lanes (`10%` with roadside parking, `16%`
otherwise, offset `+0.72 m` to curb), lane-aware motor weights (`MOTOR_NARROW_WEIGHTS` for
`< 6 m`, `MOTOR_FAST_WEIGHTS` for innermost 3+ lane, `MOTOR_STANDARD_WEIGHTS` otherwise), and
pair-aware following gaps (`0.75 m` bike-bike, `1.40 m` mixed, `2.20 m` motor, `2.50 m` heavy).
`sim/parkedVehicles.ts` defines all 30 parked / 26 moving street-fleet variants, 12-city
GA 36-2018 license plate generation (`generateCityPlate` via deterministic FNV-1a + Mulberry32
`plateRng`), and 12-city transit bus liveries (`CITY_BUS_LIVERIES`); `sim/parkingLot.ts` and
`sim/roadDetails.ts` populate car stalls (`PARKING_CAR_POOL`, 20 entries) and tight `0.85 m`-pitch
bike stalls (`PARKING_BIKE_POOL`, 10 entries, `1.90 × 0.78 m` OBB) via `parkingHash`.
`sim/roadPlacement.ts`
(`roadSurfaceReason`) allows roads at any height (underground, grade, or elevated) wherever the
footprint has a complete solid floor (or unexcavated `z = 0` street) and 4 m clear headroom
(`dz = 1..4`, counting unexcavated `z = 0` virtual street as solid for `z = -4..-1`). Roads
exclude pedestrian graph nodes and sweep-block pedestrian moves (`roadMoveClear`) on their floor
only.

### 6. Worker Protocol, Edit Classification, and Cache Lifetime
- `sim/worker.ts` handles `init`, `build`, `build-edit` (bounded splices via
  `sim/stationEdit.ts`), `population` (`sim/populationEdit.ts`), `control`, `restart`, `seek`,
  `selectAgent`, `densityDemand`, and `enableWasm`.
- Message-owned typed arrays (`agents`, `trains`, `lifts`, `history`, `route`, and demanded
  `density`) transfer zero-copy; `state` frames also carry live `driverRuns`
  (`TrainDriverRun[]` in `sim/trainSchedule.ts`) and updated `staff` rosters when changed.
  `init` and topology rebuilds publish fresh `ready` graph
  coordinates carrying monotonic `stationGen` and `graphRev` before their first density sample;
  `densityDemand` returns a `density`-only message while paused and attaches density to the next
  scheduled `state` frame during playback. `state` messages carry worker-source
  `workerCompletedTicks`, `workerTimerMisses`, and `postedAt` diagnostics.
- `World` uses per-tick stamped cell linked lists and CSR `cellNodes` touched-cell congestion
  pricing for bit-for-bit exact replay.
- Cosmetic and sim-inert decor edits (`sim/cosmeticEdit.ts`, `sim/decorInert.ts`, including
  elevated `psd-end` covers with `cfg.variant === 'cover'` skipped from `fenceCells` in
  `sim/station.ts`) skip graph rebuilds; structural builds coalesce over `BUILD_COALESCE_MS`
  (`100 ms`). A `dirty` flag suppresses idle paused snapshots.
- Station-sized `WeakMap` caches (including `moduleByIdCache` in `sim/placement.ts` for O(1)
  `hasPsdEndCoverSupport` lookup) register with `sim/documentCaches.ts` so retired undo frames
  release derived indexes.

## References and Related Skills

- [references/sim-module-map.md](references/sim-module-map.md) — File-by-file ownership table
  for every file in `game/src/sim/`.
- [references/five-metre-profile.md](references/five-metre-profile.md) — 5 m storey profile,
  track/catenary/PSD vertical datums, ramp/lift intervals, and persistence contract.
- [references/routing-and-crowd.md](references/routing-and-crowd.md) — Walking graph, sparse
  hierarchical routing, local walker, gate forecasts, clearance, activities, demand, and roads.
- [references/rails-and-vertical.md](references/rails-and-vertical.md) — Rolling stock, tracks,
  train stop choreography, stairs/escalators/walkways/lifts, exits, gates, and placement rules.
- [references/wasm-experiment.md](references/wasm-experiment.md) — Opt-in Rust/WASM A* routing
  prototype (`game/wasm/`) and release-isolation checks.
- Sibling skills: [metro-game](../metro-game/SKILL.md) (game architecture, `build/`,
  `persistence/`, `app/`, city styles, audio), [metro-game-render](../metro-game-render/SKILL.md)
  (Three.js renderer), [metro-game-test](../metro-game-test/SKILL.md) (Node and headless browser
  suites), [metro-unity](../metro-unity/SKILL.md) (C# simulation parity), and
  [performance guide](../metro-repo/references/performance.md).
