import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { resolve, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import * as THREE from 'three'
import {
  PARKING_ARRANGEMENTS,
  PARKING_BIKE_POOL,
  PARKING_CAR_POOL,
  PARKING_GATE_WIDTHS,
  PARKING_LOT_HEIGHT,
  PARKING_VEHICLE_DENSITIES,
  createCentredParkedVehicle,
  isParkingLotType,
  parkingArrangementSpec,
  parkingLotAisleExits,
  parkingLotFromDrag,
  parkingLotPaletteId,
  parkingLotRoadNodes,
  parkingNodeRoadEndpoint,
  parkingRoadEdgeIntervals,
  parkingRoadMouthIntervals,
  parkedVehiclesOnParkingLots,
  planParkingDriveways,
  planParkingLot,
  planParkingLotVehicles,
  roadConnectsToParkingLot,
  snapParkingLotNode,
  snapRoadHoverToParkingLots,
  snapRoadSegmentToParkingLots,
} from '../src/sim/parkingLot.ts'
import { roadFrame, roadLayout, roadTotalWidth, ROADSIDE_KINDS } from '../src/sim/roads.ts'
import { roadBetween } from '../src/sim/roadDocument.ts'
import { getRoadNetwork } from '../src/sim/roadNetwork.ts'
import { planRoadDetails, planRoadsideParkedVehicles } from '../src/sim/roadDetails.ts'
import { equipmentReason, outdoorSurfaceLift } from '../src/sim/placement.ts'
import { buildModule, createModelMaterials, disposeModelMaterials, disposeObject } from '../src/render/models.ts'
import { stubCanvas } from './support/stub-canvas.mjs'
import { retainedModuleIds } from '../src/render/moduleDependencies.ts'
import { emptyStation } from '../src/data/reference-station.ts'
import { removeModule, toState } from '../src/build/model.ts'
import { parse, serialize } from '../src/persistence/save.ts'
import {
  familyFor,
  moduleBuilderAttributes,
  placementPreviewKey,
  useStore,
} from '../src/app/store.ts'
import { ParkingLotTool } from '../src/app/tools/ParkingLotTool.ts'
import { DeleteTool } from '../src/app/tools/DeleteTool.ts'
import { EquipmentTool } from '../src/app/tools/EquipmentTool.ts'
import { PickTool } from '../src/app/tools/PickTool.ts'
import { RoadTool } from '../src/app/tools/RoadTool.ts'
import { isLineDeletable } from '../src/sim/lineDeletion.ts'
import { sameSweepFamily, sweepFamily } from '../src/app/sweep.ts'
import { settingsFor } from '../src/unity-ui/toolAdapter.ts'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')

function makeStubScene() {
  const calls = { previews: [], cursor: null }
  const scene = {
    setGhost: () => {},
    setCursor: (c) => { calls.cursor = c },
    setModulePreview: (mods, bad) => { calls.previews.push({ mods, bad }) },
    setFencePreview: () => {},
    setCollisionHighlight: () => {},
    setRoadNodePreview: () => {},
    isModuleVisible: () => true,
    requestRender: () => {},
  }
  return { scene, calls }
}

function makeCtx(scene) {
  return {
    scene: () => scene,
    pick: () => null,
    pickModule: () => null,
    facing: () => [0, 1],
    solids: () => new Set(),
    floors: () => new Set(),
    thins: () => new Map(),
    hover: { current: null },
    drag: { current: null },
    paint: { current: null },
    zoneDrag: { current: null },
    showMeasure: () => {},
    clearMeasure: () => {},
  }
}

test('parking lot arrangements plan realistic bays, aisles, lines, and deterministic vehicles', () => {
  for (const arr of PARKING_ARRANGEMENTS) {
    assert.equal(isParkingLotType(parkingLotPaletteId(arr)), true)
    assert.equal(familyFor(parkingLotPaletteId(arr))?.key, 'parking-lot')
    const spec = parkingArrangementSpec(arr)
    const withLines = planParkingLot(26, 24, arr, true)
    const noLines = planParkingLot(26, 24, arr, false)
    assert.equal(noLines.whiteLines.length, 0, `${arr}: lines=false emits no white lines`)
    assert.equal(noLines.yellowLines.length, 0, `${arr}: lines=false emits no yellow lines`)
    assert.equal(noLines.wheelStops.length, 0, `${arr}: lines=false emits no wheel stops`)
    if (spec.supportsLines) {
      assert.ok(withLines.whiteLines.length > 0, `${arr}: lines=true emits white lines`)
      assert.ok(withLines.stalls.length > 0, `${arr}: emits stalls`)
    }
    if (arr === 'perpendicular') {
      assert.ok(withLines.aisles.length >= 1)
      assert.equal(withLines.aisles[0].v1 - withLines.aisles[0].v0, 6, '2-way 6 m aisle matches 2-lane road')
      assert.ok(withLines.wheelStops.length > 0)
    }
    if (arr === 'parallel') {
      assert.ok(withLines.aisles.length >= 1)
      assert.equal(withLines.aisles[0].v1 - withLines.aisles[0].v0, 3, '1-way 3 m aisle matches 1-lane road')
    }
    if (arr === 'angled') {
      assert.ok(withLines.aisles.length >= 1)
      assert.equal(withLines.aisles[0].v1 - withLines.aisles[0].v0, 4, '1-way 4 m angled aisle')
      assert.ok(withLines.stalls.every((s) => s.angleDeg === 45 || s.angleDeg === 135))
    }
    if (arr === 'bike') {
      assert.ok(withLines.stalls.every((s) => s.kind === 'bike'))
    }
  }

  const lot = parkingLotFromDrag([0, 0, 0], [25, 23, 0], 0, 'perpendicular', true, 'parking-lot-1', 0)
  assert.equal(lot.w, 26)
  assert.equal(lot.d, 24)
  const counts = PARKING_VEHICLE_DENSITIES.map((d) => planParkingLotVehicles(lot, d, 777, (i) => `pv-${i}`).length)
  assert.equal(counts[0], 0, 'none spawns 0 vehicles')
  assert.ok(counts[1] > 0 && counts[1] < counts[2] && counts[2] < counts[3], `strict density ordering: ${counts.join(' < ')}`)

  const repeat = planParkingLotVehicles(lot, 'medium', 777, (i) => `pv-${i}`)
  assert.deepEqual(repeat, planParkingLotVehicles(lot, 'medium', 777, (i) => `pv-${i}`), 'deterministic per seed')

  const bikeLot = parkingLotFromDrag([0, 0, 0], [9, 5, 0], 0, 'bike', true, 'parking-lot-bike', 0)
  const bikePlan = planParkingLot(bikeLot.w, bikeLot.d, 'bike', true)
  assert.equal(bikePlan.stalls[0].width, 0.85, 'bike stalls use tight 0.85 m pitch')
  assert.equal(planParkingLot(3, 2, 'bike', true).stalls.length, 3, '3x2 bike bay fits 3 tightly parked two-wheelers')
  assert.equal(planParkingLot(10, 2, 'bike', true).stalls.length, 11, '10x2 bike bay fits 11 tightly parked two-wheelers at 0.85 m pitch')
  const bikes = planParkingLotVehicles(bikeLot, 'dense', 99, (i) => `bk-${i}`)
  assert.ok(bikes.length > 0)
  assert.ok(bikes.every((b) => b.cfg.variant === 'moped' || b.cfg.variant === 'moped-yellow' || b.cfg.variant === 'bicycle' || b.cfg.variant === 'bicycle-red'))
  assert.equal(PARKING_CAR_POOL.length, 20, 'weighted passenger car parking pool has 20 entries')
  assert.equal(PARKING_BIKE_POOL.length, 10, 'weighted unoccupied bike/moped parking pool has 10 entries')
  // Adjacent bikes/mopeds at 0.85 m pitch clear placement collision cleanly thanks to tight 1.90 × 0.78 m OBB.
  for (let i = 0; i < bikes.length; i++) {
    const others = bikes.filter((_, j) => j !== i)
    assert.equal(equipmentReason([], [bikeLot, ...others], bikes[i]), '', `bike ${i} at 0.85 m pitch clears neighbouring two-wheelers`)
  }
  const b1 = createCentredParkedVehicle('b1', 'moped', 2, 1, 0, 10, 10, 90)
  const bClose = createCentredParkedVehicle('b2', 'bicycle', 2, 1, 0, 10.85, 10, 90)
  const bOverlap = createCentredParkedVehicle('b3', 'bicycle', 2, 1, 0, 10.4, 10, 90)
  assert.equal(equipmentReason([], [b1], bClose), '', 'individual moped and bicycle clear at 0.85 m side-by-side pitch')
  assert.equal(equipmentReason([], [b1], bOverlap), 'occupied', 'truly overlapping two-wheelers at 0.40 m still collide')
})

test('ParkingLotTool commits dragged lot + parked vehicles in one undo frame and Viewport routes release', () => {
  const viewportSource = readFileSync(resolve(root, 'src/app/Viewport.tsx'), 'utf8')
  assert.match(viewportSource, /d\.parkingLot === true/, 'Viewport.ownerForRelease routes parkingLot drag release to EquipmentTool')
  assert.match(viewportSource, /d\.forest === true/, 'Viewport.ownerForRelease routes forest drag release to EquipmentTool')

  const prev = useStore.getState()
  try {
    useStore.setState({
      station: toState(emptyStation()),
      tool: 'module',
      moduleType: 'parking-lot-perpendicular',
      moduleRot: 0,
      buildAxis: 0,
      parkingLines: true,
      parkingVehicleDensity: 'medium',
      past: [],
      future: [],
      notice: null,
    })
    const { scene } = makeStubScene()
    const ctx = makeCtx(scene)
    const tool = new EquipmentTool(ctx)

    tool.onDown({
      clientX: 100, clientY: 100, button: 0, buttons: 1, shiftKey: false,
      hit: { cell: [0, 0, 0], place: [0, 0, 1], solid: true, point: [0.5, 0.5, 0] },
      preventDefault: () => {},
    })
    assert.equal(ctx.drag.current?.parkingLot, true)
    tool.onMove({
      clientX: 340, clientY: 280, button: -1, buttons: 1, shiftKey: false,
      hit: { cell: [25, 23, 0], place: [25, 23, 1], solid: true, point: [25.5, 23.5, 0] },
      preventDefault: () => {},
    })
    tool.onUp({
      clientX: 340, clientY: 280, button: 0, buttons: 0, shiftKey: false,
      hit: { cell: [25, 23, 0], place: [25, 23, 1], solid: true, point: [25.5, 23.5, 0] },
      preventDefault: () => {},
    })

    const committed = useStore.getState().station.modules
    const lots = committed.filter((m) => m.type === 'parking-lot')
    const vehicles = committed.filter((m) => m.type === 'parked-vehicle')
    assert.equal(lots.length, 1, 'commits the dragged parking lot')
    assert.equal(lots[0].w, 26)
    assert.equal(lots[0].d, 24)
    assert.ok(vehicles.length > 0, 'commits auto-generated parked vehicles')
    assert.equal(useStore.getState().past.length, 1, 'lot and vehicles commit in a single undo frame')
    assert.equal(outdoorSurfaceLift(committed, vehicles[0]), PARKING_LOT_HEIGHT, 'parked vehicles lift cleanly onto the asphalt deck')

    // Right-drag removes the parking lot cleanly.
    const pt = new ParkingLotTool(ctx)
    pt.onDown({
      clientX: 120, clientY: 120, button: 2, buttons: 2, shiftKey: false,
      hit: { cell: [2, 2, 0], place: [2, 2, 1], solid: true, point: [2.5, 2.5, 0] },
      preventDefault: () => {},
    })
    pt.onUp({
      clientX: 120, clientY: 120, button: 2, buttons: 0, shiftKey: false,
      hit: { cell: [2, 2, 0], place: [2, 2, 1], solid: true, point: [2.5, 2.5, 0] },
      preventDefault: () => {},
    })
    assert.equal(useStore.getState().station.modules.filter((m) => m.type === 'parking-lot').length, 0)
    assert.equal(useStore.getState().station.modules.filter((m) => m.type === 'parked-vehicle').length, 0,
      'right-click deleting a parking lot also removes all auto-generated vehicles standing on top')
  } finally {
    useStore.setState(prev)
  }
})

test('roads connect flush to parking lot aisles end-on and cut curbs/lamps side-on', () => {
  const lot = parkingLotFromDrag([0, 0, 0], [17, 15, 0], 0, 'perpendicular', true, 'lot-1', 0)
  const exits = parkingLotAisleExits(lot)
  assert.ok(exits.length >= 2, 'perpendicular 18x16 lot exposes left and right driving-aisle exits')
  const rightExit = exits.find((e) => e.normal[0] > 0.5)
  assert.ok(rightExit)
  assert.equal(rightExit.point[0], 18)

  // Hover near right aisle exit snaps flush outside edge.
  const hover = snapRoadHoverToParkingLots([lot], 0, [17.8, rightExit.point[1] + 0.4], 6, 0)
  assert.ok(hover)
  assert.equal(hover.point[0], 21, '6 m road hover snaps from=18+3=21 so deck starts flush at x=18')
  assert.equal(hover.point[1], Math.round(rightExit.point[1]))

  // Drag starting right on the parking lot edge (x=18) snaps flush to x=21 so road spans x=18..39 with zero collision!
  const snappedExit = snapRoadSegmentToParkingLots([lot], 0, [18, rightExit.point[1] + 0.5], [36, rightExit.point[1] + 0.5], 6, false)
  const roadOut = roadBetween(snappedExit.start, snappedExit.end, 0, 6, 'two-way', false, 'road-out')
  assert.equal(roadOut.x, 18, 'connected road deck begins 0.00 m flush against lot right edge x=18')
  assert.equal(equipmentReason([], [lot], roadOut), '', 'connected road passes placement validation cleanly')

  // Dragging from an existing road INTO the parking lot pulls end flush to lot right edge x=18.
  const snappedIn = snapRoadSegmentToParkingLots([lot], 0, [36, rightExit.point[1]], [18, rightExit.point[1]], 6, true)
  const roadIn = roadBetween(snappedIn.start, snappedIn.end, 0, 6, 'two-way', false, 'road-in')
  assert.equal(roadIn.x, 18, 'incoming road deck terminates 0.00 m flush at lot right edge x=18')
  assert.equal(equipmentReason([], [lot], roadIn), '')

  // Side-on abutting road cuts curbs, turns edge line dashed, suppresses lamps, and marks road dirty in moduleDependencies.
  const sideRoad = roadBetween([21, 0], [21, 20], 0, 6, 'two-way', false, 'road-side')
  assert.equal(sideRoad.x, 18)
  const mouthsLow = parkingRoadMouthIntervals(sideRoad, [lot], 0)
  assert.equal(mouthsLow.length, 1)
  assert.deepEqual(mouthsLow[0], [3, 19])

  const netBefore = getRoadNetwork([sideRoad])
  const netAfter = getRoadNetwork([sideRoad, lot])
  const planBefore = planRoadDetails(sideRoad, [sideRoad], netBefore)
  const planAfter = planRoadDetails(sideRoad, [sideRoad, lot], netAfter)
  const curbLen = (p) => p.curbs.reduce((sum, c) => sum + (c.hi - c.lo), 0)
  // 6 m driving aisle + 2 × 0.45 m bell-mouth flare = 6.9 m curb drop (preserving raised curb behind stalls).
  assert.ok(curbLen(planAfter) < curbLen(planBefore) - 6.0, 'curbs drop along the flared aisle driveway mouth')
  assert.ok(curbLen(planAfter) > curbLen(planBefore) - 10.0, 'curbs stay raised behind parked stalls outside the aisle mouth')
  assert.ok(planAfter.streetLamps.length <= planBefore.streetLamps.length, 'street lamps clear parking lot mouth')

  const stBefore = { ...emptyStation(), modules: [sideRoad] }
  const stAfter = { ...emptyStation(), modules: [sideRoad, lot] }
  const retained = retainedModuleIds(stBefore, stAfter)
  assert.ok(!retained.has(sideRoad.id), 'adding parking lot invalidates abutting road model')
})

test('parking lot exposes visible road node dots and supports cross-orientation road snapping', () => {
  const lot = parkingLotFromDrag([0, 0, 0], [11, 8, 0], 0, 'parallel', true, 'lot-par', 0)
  const nodes = parkingLotRoadNodes([lot], 0)
  assert.equal(nodes.length, 2, 'parallel lot exposes left and right driving-aisle node dots')
  const rightNode = nodes.find((n) => n.normal[0] > 0.5)
  assert.ok(rightNode)
  assert.equal(rightNode.x, 12)

  // Plain unmarked lot also exposes 4 boundary node dots.
  const plain = parkingLotFromDrag([30, 0, 0], [37, 7, 0], 0, 'plain', false, 'lot-plain', 0)
  assert.equal(parkingLotRoadNodes([plain], 0).length, 4)

  // RoadTool publishes parking-lot node dots to setRoadNodePreview and snaps a 20° road onto them.
  const prev = useStore.getState()
  try {
    const parkedCars = planParkingLotVehicles(lot, 'dense', 42, (i) => `car-${i}`)
    useStore.setState({
      station: toState({ ...emptyStation(), modules: [lot, ...parkedCars] }),
      tool: 'module',
      moduleType: 'road',
      roadWidth: 6,
      roadDirection: 'one-way',
      roadAutoFixtures: true,
      roadRoadside: 'none',
      moduleRot: 0,
      buildAxis: 20,
      past: [],
      future: [],
    })
    let lastNodeHandles = []
    const { scene } = makeStubScene()
    scene.setRoadNodePreview = (handles) => { lastNodeHandles = handles }
    const ctx = makeCtx(scene)
    const rt = new RoadTool(ctx)

    // Hover near the right parking-lot node dot -> visible node dots include both lot exits.
    rt.onMove({
      clientX: 100, clientY: 100, button: -1, buttons: 0, shiftKey: false,
      hit: { cell: [12, Math.floor(rightNode.y), 0], place: [12, Math.floor(rightNode.y), 1], solid: true, point: [12.1, rightNode.y, 0] },
      preventDefault: () => {},
    })
    assert.ok(lastNodeHandles.some((h) => Math.abs(h.x - rightNode.x) < 0.01 && Math.abs(h.y - rightNode.y) < 0.01),
      'RoadTool renders parking-lot node dots in setRoadNodePreview')

    // Drag a 20° angled road from the right parking-lot node dot outward -> commits cleanly!
    rt.onDown({
      clientX: 100, clientY: 100, button: 0, buttons: 1, shiftKey: false,
      hit: { cell: [12, Math.floor(rightNode.y), 0], place: [12, Math.floor(rightNode.y), 1], solid: true, point: [12.0, rightNode.y, 0] },
      preventDefault: () => {},
    })
    const rad = (20 * Math.PI) / 180
    const endX = rightNode.x + Math.cos(rad) * 14
    const endY = rightNode.y + Math.sin(rad) * 14
    rt.onUp({
      clientX: 300, clientY: 180, button: 0, buttons: 0, shiftKey: false,
      hit: { cell: [Math.floor(endX), Math.floor(endY), 0], place: [Math.floor(endX), Math.floor(endY), 1], solid: true, point: [endX, endY, 0] },
      preventDefault: () => {},
    })
    const placedRoads = useStore.getState().station.modules.filter((m) => m.type === 'road')
    assert.equal(placedRoads.length, 1, '20° angled road snapped to 0° parking-lot node commits cleanly')
    assert.equal(roadConnectsToParkingLot(placedRoads[0], lot), true)

    // Reverse direction: drag a matching-width 3 m road at 20° INTO the 3 m parallel aisle -> tucks cleanly & clips side curb!
    const snappedEnd3 = parkingNodeRoadEndpoint(rightNode, Math.cos(rad), Math.sin(rad), 3)
    const incoming3 = roadBetween([endX, endY], snappedEnd3, 0, 3, 'one-way', false, 'road-in-20-3m', true, 'none', 20)
    assert.equal(equipmentReason([], [lot, ...parkedCars], incoming3), '', 'incoming 3 m 20° road snapped to lot node clears parked cars')

    // Oriented side-curb clipping detects the parking lot along the angled road's entering edge.
    const f = roadFrame(incoming3)
    const lowMouth = parkingRoadEdgeIntervals(f, 0, 0, f.length, [lot], 0)
    const highMouth = parkingRoadEdgeIntervals(f, 0, 0, f.length, [lot], 1)
    assert.ok(lowMouth.length > 0 || highMouth.length > 0, 'angled road entering lot clips its side curb at the lot boundary')

    // A road cutting straight through the middle of the parking lot is still refused.
    const throughRoad = roadBetween([-5, rightNode.y], [20, rightNode.y], 0, 6, 'two-way', false, 'road-through')
    assert.equal(roadConnectsToParkingLot(throughRoad, lot), false)
    assert.notEqual(equipmentReason([], [lot], throughRoad), '', 'road cutting through lot interior is refused')

    // Cross-angle snap works in reverse too: angled parking lot exposes rotated node dots.
    const angledLot = parkingLotFromDrag([50, 0, 0], [68, 24, 0], 0, 'perpendicular', true, 'lot-rot-25', 25)
    const rotNodes = parkingLotRoadNodes([angledLot], 0)
    assert.ok(rotNodes.length >= 2)
    assert.ok(snapParkingLotNode([angledLot], [rotNodes[0].x + 0.5, rotNodes[0].y - 0.5], 0, 3.0) !== null)

    // Driveway aprons: angled 20° 6 m road connecting to 3 m parallel aisle generates a seamless flared end apron + curbs.
    const endAprons = planParkingDriveways(lot, [lot, placedRoads[0]])
    assert.equal(endAprons.length, 1, 'angled road end generates a seamless asphalt flare apron')
    assert.equal(endAprons[0].kind, 'end')
    assert.ok(endAprons[0].curbs.length >= 1, 'angled flare emits granite side curb(s)')

    // Adding a road invalidates the nearby parking lot in moduleDependencies so aprons rebuild immediately.
    const lotRetained = retainedModuleIds(
      { ...emptyStation(), modules: [lot] },
      { ...emptyStation(), modules: [lot, placedRoads[0]] },
    )
    assert.ok(!lotRetained.has(lot.id), 'adding a connecting road rebuilds the parking lot driveway apron')

    // 90° T-junction road offset 2.5 m from the aisle exit generates a bridged driveway throat + drops the road curb.
    const perpOffsetRoad = roadBetween([17.5, -5], [17.5, 16], 0, 6, 'two-way', false, 'road-90-offset')
    const sideAprons = planParkingDriveways(lot, [lot, perpOffsetRoad])
    assert.equal(sideAprons.length, 1, 'offset 90° road generates a bridged T-junction driveway apron')
    assert.equal(sideAprons[0].kind, 'side')
    assert.equal(sideAprons[0].curbs.length, 2, 'bridged T-junction driveway has granite curbs on both throat edges')
    const perpFrame = roadFrame(perpOffsetRoad)
    const perpMouths = parkingRoadEdgeIntervals(perpFrame, 0, 0, perpFrame.length, [lot], 0)
    assert.equal(perpMouths.length, 1, 'offset 90° road automatically cuts its curb where the driveway throat meets it')
  } finally {
    useStore.setState(prev)
  }
})

test('road roadside toggle adds bike-lane and roadside parking shoulders with parked-vehicle coexistence', () => {
  assert.deepEqual(ROADSIDE_KINDS, ['none', 'bike-lane', 'parking'])
  assert.equal(roadTotalWidth(6, 'none'), 6)
  assert.equal(roadTotalWidth(6, 'bike-lane'), 10)
  assert.equal(roadTotalWidth(6, 'parking'), 10)

  const bikeRoad = roadBetween([0, 0], [0, 30], 0, 6, 'two-way', false, 'r-bike', true, 'bike-lane')
  const bikeLayout = roadLayout(bikeRoad)
  assert.equal(bikeLayout.width, 10)
  assert.equal(bikeLayout.shoulder, 2)
  assert.equal(bikeLayout.carriageStart, 2)
  assert.equal(bikeLayout.carriageWidth, 6)
  const bikePlan = planRoadDetails(bikeRoad, [bikeRoad], getRoadNetwork([bikeRoad]))
  assert.ok(bikePlan.bikeLanes.length >= 2, 'renders both non-motorized green side lanes')

  const parkRoad = roadBetween([0, 0], [0, 30], 0, 6, 'two-way', false, 'r-park', true, 'parking')
  const parkNet = getRoadNetwork([parkRoad])
  const parkPlan = planRoadDetails(parkRoad, [parkRoad], parkNet)
  assert.ok(parkPlan.roadsideParkingBays.length >= 4, 'generates curbside parallel parking bays')
  const spawned = planRoadsideParkedVehicles(parkRoad, [parkRoad], parkNet, 42, (i) => `rpv-${i}`)
  assert.ok(spawned.length > 0, 'spawns realistic roadside parked vehicles')
  for (const veh of spawned) {
    assert.equal(equipmentReason([], [parkRoad], veh), '', `roadside parked vehicle ${veh.id} coexists with parking road shoulder`)
    assert.equal(outdoorSurfaceLift([parkRoad], veh), 0.025, 'roadside parked vehicle lifts cleanly onto road deck')
  }

  // RoadTool commits roadside parked vehicles automatically when roadside === 'parking'.
  const prev = useStore.getState()
  try {
    useStore.setState({
      station: toState(emptyStation()),
      tool: 'module',
      moduleType: 'road',
      roadWidth: 6,
      roadDirection: 'two-way',
      roadAutoFixtures: true,
      roadRoadside: 'parking',
      moduleRot: 0,
      buildAxis: 0,
      undo: [],
      redo: [],
    })
    const { scene } = makeStubScene()
    const ctx = makeCtx(scene)
    const rt = new RoadTool(ctx)
    rt.onDown({
      clientX: 100, clientY: 100, button: 0, buttons: 1, shiftKey: false,
      hit: { cell: [0, 0, 0], place: [0, 0, 1], solid: true, point: [0, 0, 0] },
      preventDefault: () => {},
    })
    rt.onUp({
      clientX: 100, clientY: 400, button: 0, buttons: 0, shiftKey: false,
      hit: { cell: [0, 30, 0], place: [0, 30, 1], solid: true, point: [0, 30, 0] },
      preventDefault: () => {},
    })
    const mods = useStore.getState().station.modules
    assert.equal(mods.filter((m) => m.type === 'road' && m.cfg.roadside === 'parking').length, 1)
    assert.ok(mods.filter((m) => m.type === 'parked-vehicle').length > 0, 'RoadTool auto-spawns curbside parked cars')
  } finally {
    useStore.setState(prev)
  }
})

test('parking lot, parking gate, and roadside models build cleanly across LODs with descriptive UI attributes and thumbnails', () => {
  const countTriangles = (obj) => {
    let tris = 0
    obj.traverse((child) => {
      if (child.isMesh && child.geometry) {
        const idx = child.geometry.index
        const pos = child.geometry.attributes.position
        assert.ok(pos && pos.count > 0)
        for (let i = 0; i < pos.array.length; i++) assert.ok(Number.isFinite(pos.array[i]), 'no NaN vertex')
        tris += idx ? idx.count / 3 : pos.count / 3
      }
    })
    return tris
  }

  const previousDoc = globalThis.document
  globalThis.document = { createElement() { const c = { width: 0, height: 0 }; const { g } = stubCanvas(); g.canvas = c; c.getContext = () => g; return c } }
  const station = emptyStation()
  const materials = createModelMaterials()
  try {
    for (const arr of PARKING_ARRANGEMENTS) {
      const lot = parkingLotFromDrag([0, 0, 0], [15, 15, 0], 0, arr, true, `m-${arr}`, 0)
      for (const lod of ['high', 'balanced', 'low']) {
        const mesh = buildModule(lot, { mats: materials, data: station, detail: lod })
        assert.ok(mesh instanceof THREE.Object3D)
        assert.ok(countTriangles(mesh) > 0, `${arr} ${lod} builds non-empty geometry`)
        disposeObject(mesh)
      }
      const thumbPath = resolve(root, 'public/module-thumbnails', `${parkingLotPaletteId(arr)}.png`)
      assert.ok(existsSync(thumbPath), `menu thumbnail exists for ${parkingLotPaletteId(arr)}`)
    }

    for (const width of PARKING_GATE_WIDTHS) {
      for (const open of [false, true]) {
        const gate = { id: `pg-${width}-${open}`, type: 'parking-gate', x: 0, y: 0, z: 0, w: width, d: 1, rot: 0, cfg: open ? { open: true } : {} }
        const high = buildModule(gate, { mats: materials, data: station, detail: 'high' })
        const low = buildModule(gate, { mats: materials, data: station, detail: 'low' })
        assert.ok(countTriangles(high) > 0)
        assert.ok(countTriangles(low) > 0 && countTriangles(low) <= countTriangles(high))
        disposeObject(high)
        disposeObject(low)
      }
    }
  } finally {
    disposeModelMaterials(materials)
    globalThis.document = previousDoc
  }
  assert.ok(existsSync(resolve(root, 'public/module-thumbnails/parking-gate.png')), 'menu thumbnail exists for parking-gate')

  // Every new builder attribute has a descriptive custom visual (never falling back to generic cube icon) and forwards to Unity UI.
  const st = useStore.getState()
  const roadAttrs = moduleBuilderAttributes('road', st)
  assert.equal(roadAttrs.find((a) => a.visual === 'road-roadside')?.visual, 'road-roadside')
  const lotAttrs = moduleBuilderAttributes('parking-lot-perpendicular', st)
  assert.equal(lotAttrs.some((a) => a.visual === 'parking-lines'), true)
  assert.equal(lotAttrs.some((a) => a.visual === 'parking-density'), true)
  const gateAttrs = moduleBuilderAttributes('parking-gate', st)
  assert.equal(gateAttrs.some((a) => a.kind === 'width'), true)
  assert.equal(gateAttrs.some((a) => a.visual === 'parking-gate-open'), true)

  const unitySettings = settingsFor(st)
  assert.equal(unitySettings.roadRoadside, st.roadRoadside)
  assert.equal(unitySettings.parkingLines, st.parkingLines)
  assert.equal(unitySettings.parkingVehicleDensity, st.parkingVehicleDensity)
  assert.equal(unitySettings.parkingGateWidth, st.parkingGateWidth)
  assert.equal(unitySettings.parkingGateOpen, st.parkingGateOpen)

  // placementPreviewKey responds to every new setting.
  const k0 = placementPreviewKey(st)
  assert.notEqual(placementPreviewKey({ ...st, roadRoadside: 'bike-lane' }), k0)
  assert.notEqual(placementPreviewKey({ ...st, parkingLines: !st.parkingLines }), k0)
  assert.notEqual(placementPreviewKey({ ...st, parkingGateOpen: !st.parkingGateOpen }), k0)

  // PickTool adopts parking-lot, parking-gate, and road.cfg.roadside; save/load round-trips cleanly.
  const lotMod = parkingLotFromDrag([0, 0, 0], [5, 4, 0], 1, 'angled', false, 'lot-pick', 0)
  const gateMod = { id: 'gate-pick', type: 'parking-gate', x: 8, y: 0, z: 0, w: 6, d: 1, rot: 2, cfg: { open: true } }
  const roadMod = roadBetween([20, 0], [20, 20], 0, 6, 'two-way', false, 'road-pick', true, 'bike-lane')
  const doc = { ...emptyStation(), modules: [lotMod, gateMod, roadMod] }
  const parsed = parse(serialize(toState(doc)))
  assert.equal(parsed.ok, true)
  if (parsed.ok) {
    assert.equal(parsed.droppedModules, 0)
    assert.equal(parsed.state.modules.find((m) => m.id === 'lot-pick')?.cfg.lines, false)
    assert.equal(parsed.state.modules.find((m) => m.id === 'gate-pick')?.w, 6)
    assert.equal(parsed.state.modules.find((m) => m.id === 'gate-pick')?.cfg.open, true)
    assert.equal(parsed.state.modules.find((m) => m.id === 'road-pick')?.cfg.roadside, 'bike-lane')
  }

  const beforePick = useStore.getState()
  try {
    useStore.setState({ station: toState(doc), tool: 'pick', pickDraft: null })
    const { scene } = makeStubScene()
    const ctx = { ...makeCtx(scene), pickModule: () => 'gate-pick' }
    new PickTool(ctx).onDown({
      clientX: 10, clientY: 10, button: 0, buttons: 1, shiftKey: false,
      hit: { cell: [8, 0, 0], place: [8, 0, 1], solid: true, point: [8.5, 0.5, 0], moduleId: 'gate-pick' },
      preventDefault: () => {},
    })
    assert.equal(useStore.getState().moduleType, 'parking-gate')
    assert.equal(useStore.getState().parkingGateWidth, 6)
    assert.equal(useStore.getState().parkingGateOpen, true)
  } finally {
    useStore.setState(beforePick)
  }
})

test('cardinal parking-lot road nodes sit on exact integer tile coordinates across all depths and rotations', () => {
  // Exact user scenario: 18 × 12 perpendicular lot (odd excess depth = 12 - 11 = 1) must NOT create a 7 m
  // stretched aisle or half-tile `.5` node dot; its 6 m aisle must land on whole tiles [6..12] with node y = 9.
  for (const arr of PARKING_ARRANGEMENTS) {
    for (let d = 5; d <= 20; d++) {
      for (const rot of [0, 1, 2, 3]) {
        const lot = parkingLotFromDrag([0, 0, 0], [17, d - 1, 0], rot, arr, true, `lot-${arr}-${d}-${rot}`, 0)
        const nodes = parkingLotRoadNodes([lot], 0)
        for (const n of nodes) {
          assert.equal(n.x, Math.round(n.x), `${arr} d=${d} rot=${rot}: node.x=${n.x} must sit on an integer tile line`)
          assert.equal(n.y, Math.round(n.y), `${arr} d=${d} rot=${rot}: node.y=${n.y} must sit on an integer tile line`)
        }
      }
    }
  }

  // Verify 18 × 12 perpendicular lot connects 0.00 m flush & dead-center with a 6 m two-way road (zero step!).
  const lot12 = parkingLotFromDrag([0, 0, 0], [17, 11, 0], 0, 'perpendicular', true, 'lot-18x12', 0)
  const plan12 = planParkingLot(lot12.w, lot12.d, 'perpendicular', true)
  assert.equal(plan12.aisles.length, 1)
  assert.equal(plan12.aisles[0].v0, 6)
  assert.equal(plan12.aisles[0].v1, 12, '6 m aisle sits flush on [6..12], never stretched to 7 m')
  const rightNode12 = parkingLotRoadNodes([lot12], 0).find((n) => n.normal[0] > 0.5)
  assert.ok(rightNode12)
  assert.equal(rightNode12.x, 18)
  assert.equal(rightNode12.y, 9, 'node dot sits exactly on grid line y=9')
  const ep6 = parkingNodeRoadEndpoint(rightNode12, 1, 0, 6)
  const road6 = roadBetween(ep6, [ep6[0] + 12, ep6[1]], 0, 6, 'two-way', false, 'road-6m')
  assert.equal(road6.x, 18, 'road starts flush at x=18')
  assert.equal(road6.y, 6, 'road bottom edge matches aisle v0=6 with 0.00 m offset')
  assert.equal(road6.d, 6, 'road width stays exact 6 m (never 7 m)')

  // Verify 12 × 9 parallel lot (3 m aisle [3..6]) puts node on exact integer y=4 and connects 3 m road [3..6] with 0.00 m offset.
  const lotPar = parkingLotFromDrag([0, 0, 0], [11, 8, 0], 0, 'parallel', true, 'lot-12x9-par', 0)
  const rightPar = parkingLotRoadNodes([lotPar], 0).find((n) => n.normal[0] > 0.5)
  assert.ok(rightPar)
  assert.equal(rightPar.x, 12)
  assert.equal(rightPar.y, 4, '3 m parallel aisle [3..6] places road node on exact integer tile y=4')
  const ep3 = parkingNodeRoadEndpoint(rightPar, 1, 0, 3)
  const road3 = roadBetween(ep3, [ep3[0] + 10, ep3[1]], 0, 3, 'one-way', false, 'road-3m')
  assert.equal(road3.x, 12, '3 m road starts flush at x=12')
  assert.equal(road3.y, 3, '3 m road covers [3..6] matching the parallel aisle exactly')
  assert.equal(road3.d, 3)
})

test('deleting a parking lot removes cars on top while preserving neighbours; cars support drag-delete in (B) and right-click', () => {
  const lotA = parkingLotFromDrag([0, 0, 0], [17, 11, 0], 0, 'perpendicular', true, 'lot-a', 0)
  const lotB = parkingLotFromDrag([30, 0, 0], [54, 13, 0], 0, 'angled', true, 'lot-b', 0)
  const carsA = planParkingLotVehicles(lotA, 'dense', 101, (i) => `car-a-${i}`)
  const carsB = planParkingLotVehicles(lotB, 'dense', 202, (i) => `car-b-${i}`)
  assert.ok(carsA.length >= 3 && carsB.length >= 3)

  // parkedVehiclesOnParkingLots picks only cars standing on lotA, leaving lotB's 45° angled cars untouched.
  const foundA = parkedVehiclesOnParkingLots([lotA, lotB, ...carsA, ...carsB], [lotA])
  assert.deepEqual(foundA.map((m) => m.id).sort(), carsA.map((m) => m.id).sort())

  // removeModule(station, 'lot-a') deletes lot-a AND all auto-generated cars on top of it.
  const state = toState({ ...emptyStation(), modules: [lotA, lotB, ...carsA, ...carsB] })
  const afterRemove = removeModule(state, 'lot-a')
  assert.equal(afterRemove.modules.some((m) => m.id === 'lot-a'), false)
  assert.equal(afterRemove.modules.some((m) => m.id.startsWith('car-a-')), false, 'removeModule strips cars on the deleted lot')
  assert.equal(afterRemove.modules.filter((m) => m.id.startsWith('car-b-')).length, carsB.length, 'cars on other lot stay intact')

  // All parked-vehicle variants & angles share one unified sweep family and bypass lineDeletion for freeform drag-sweep.
  assert.equal(isLineDeletable(carsA[0]), false, 'parked-vehicle routes to freeform sweep rather than 1D cardinal line delete')
  assert.equal(sweepFamily(carsA[0]), 'parked-vehicle')
  assert.equal(sameSweepFamily(carsA[0], carsB[0]), true, 'mixed variants and 45° angled cars sweep together')

  // Verify drag-delete across mixed cars works in BOTH DeleteTool (B) AND right-click drag in EquipmentTool.
  const prev = useStore.getState()
  try {
    const pickOrder = [carsA[0].id, carsA[1].id, carsA[2].id, carsB[0].id]
    const makeSweepScene = () => {
      const { scene, calls } = makeStubScene()
      scene.pickModule = (clientX) => {
        const idx = Math.max(0, Math.min(pickOrder.length - 1, Math.floor((clientX - 100) / 40)))
        return pickOrder[idx]
      }
      scene.pickModuleHit = (clientX, clientY) => {
        const id = scene.pickModule(clientX, clientY)
        return id ? { moduleId: id, point: [0, 0, 0] } : null
      }
      return { scene, calls }
    }

    // 1. DeleteTool (B) drag across 4 mixed cars (including a 45° angled car) deletes all 4 in one undo commit.
    useStore.setState({ station: state, tool: 'delete', past: [], future: [], notice: null })
    const { scene: delScene } = makeSweepScene()
    const delCtx = makeCtx(delScene)
    delCtx.pickModule = (x, y) => delScene.pickModule(x, y)
    const dt = new DeleteTool(delCtx)
    dt.onDown({
      clientX: 105, clientY: 100, button: 0, buttons: 1, shiftKey: false,
      hit: { cell: [carsA[0].x, carsA[0].y, 0], place: [carsA[0].x, carsA[0].y, 1], solid: true, point: [carsA[0].x, carsA[0].y, 0] },
      preventDefault: () => {},
    })
    dt.onMove({
      clientX: 235, clientY: 100, button: -1, buttons: 1, shiftKey: false,
      hit: { cell: [carsB[0].x, carsB[0].y, 0], place: [carsB[0].x, carsB[0].y, 1], solid: true, point: [carsB[0].x, carsB[0].y, 0] },
      preventDefault: () => {},
    })
    dt.onUp({
      clientX: 235, clientY: 100, button: 0, buttons: 0, shiftKey: false,
      hit: { cell: [carsB[0].x, carsB[0].y, 0], place: [carsB[0].x, carsB[0].y, 1], solid: true, point: [carsB[0].x, carsB[0].y, 0] },
      preventDefault: () => {},
    })
    const remainingAfterB = new Set(useStore.getState().station.modules.map((m) => m.id))
    for (const id of pickOrder) assert.equal(remainingAfterB.has(id), false, `(B) drag-delete removed ${id}`)
    assert.equal(useStore.getState().past.length, 1, '(B) drag-delete commits in one undo frame')

    // 2. Right-click drag while holding a car decor tool (or any equipment tool) sweeps all 4 cars in one undo commit.
    useStore.setState({ station: state, tool: 'module', moduleType: 'parked-sedan', past: [], future: [], notice: null })
    const { scene: eqScene } = makeSweepScene()
    const eqCtx = makeCtx(eqScene)
    eqCtx.pickModule = (x, y) => eqScene.pickModule(x, y)
    const et = new EquipmentTool(eqCtx)
    et.onDown({
      clientX: 105, clientY: 100, button: 2, buttons: 2, shiftKey: false,
      hit: { cell: [carsA[0].x, carsA[0].y, 0], place: [carsA[0].x, carsA[0].y, 1], solid: true, point: [carsA[0].x, carsA[0].y, 0] },
      preventDefault: () => {},
    })
    assert.ok(Array.isArray(eqCtx.drag.current?.modules), 'right-click on parked car arms module sweep')
    et.onMove({
      clientX: 235, clientY: 100, button: -1, buttons: 2, shiftKey: false,
      hit: { cell: [carsB[0].x, carsB[0].y, 0], place: [carsB[0].x, carsB[0].y, 1], solid: true, point: [carsB[0].x, carsB[0].y, 0] },
      preventDefault: () => {},
    })
    et.onUp({
      clientX: 235, clientY: 100, button: 2, buttons: 0, shiftKey: false,
      hit: { cell: [carsB[0].x, carsB[0].y, 0], place: [carsB[0].x, carsB[0].y, 1], solid: true, point: [carsB[0].x, carsB[0].y, 0] },
      preventDefault: () => {},
    })
    const remainingAfterRight = new Set(useStore.getState().station.modules.map((m) => m.id))
    for (const id of pickOrder) assert.equal(remainingAfterRight.has(id), false, `right-click drag-delete removed ${id}`)
    assert.equal(useStore.getState().past.length, 1, 'right-click drag-delete commits in one undo frame')
  } finally {
    useStore.setState(prev)
  }
})
