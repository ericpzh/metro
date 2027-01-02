import test from 'node:test'
import assert from 'node:assert/strict'
import * as THREE from 'three'
import {
  isRoadAngled,
  roadContainsPoint,
  roadFrame,
  roadLayout,
  roadMoveClear,
  roadPoint,
  roadTrimBounds,
} from '../src/sim/roads.ts'
import { getRoadDocument, roadBetween, roadSegmentAt, roadSnap } from '../src/sim/roadDocument.ts'
import { getRoadNetwork, roadEdgePoint } from '../src/sim/roadNetwork.ts'
import { planRoadDetails } from '../src/sim/roadDetails.ts'
import { RoadTraffic } from '../src/sim/roadTraffic.ts'
import { equipmentReason, outdoorSurfaceHidden, outdoorSurfaceLift } from '../src/sim/placement.ts'
import { axisAddress, axisTile, orientedCell, orientedModuleAnchor } from '../src/sim/blockAxis.ts'
import { buildGraph, cellKey } from '../src/sim/station.ts'
import { emptyStation as emptyData } from '../src/data/reference-station.ts'
import { addRoadSegment, createModule, toState } from '../src/build/model.ts'
import { editOutdoorSurfaces } from '../src/build/model/OutdoorSurfaces.ts'
import { parse, serialize } from '../src/persistence/save.ts'
import { RoadTool } from '../src/app/tools/RoadTool.ts'
import { useStore } from '../src/app/store.ts'
import { RoadModel } from '../src/render/models/pieces/RoadModel.ts'
import { OutdoorSurfaceModel } from '../src/render/models/pieces/OutdoorSurfaceModel.ts'
import { orientedBounds, outlineYaw } from '../src/render/moduleOutline.ts'

const emptyStation = () => toState(emptyData())

function testMats() {
  const mat = (hex) => new THREE.MeshStandardMaterial({ color: hex })
  return {
    white: mat(0xffffff),
    steel: mat(0xb7bdc4),
    darkSteel: mat(0x3c434c),
    black: mat(0x1b1e24),
    streetLampPole: mat(0xe4e8ee),
    streetLampHousing: mat(0x282d35),
    lightDiffuser: mat(0xfff8e8),
    ledGreen: mat(0x30e080),
  }
}

function disposeModel(obj, owned, mats) {
  obj.traverse((o) => {
    if (o.isMesh && o.geometry && !o.userData.sharedGeometry) o.geometry.dispose()
  })
  for (const m of owned) m.dispose()
  for (const m of Object.values(mats)) m.dispose()
}

test('RoadTool honours buildAxis (25°) for hover, drag, direct node-to-node connect, and round-trips through save/load', () => {
  const state = emptyStation()
  const drag = { current: null }
  const hover = { current: null }
  let preview = null
  const scene = {
    pickModule: () => null,
    setGhost() {},
    setCursor() {},
    setModulePreview: (m) => { preview = m },
    setRoadNodePreview() {},
  }
  useStore.setState({
    station: state,
    past: [],
    future: [],
    tool: 'module',
    moduleType: 'road',
    moduleRot: 0,
    buildAxis: 25,
    roadDirection: 'two-way',
    roadWidth: 6,
    roadAutoFixtures: true,
    roadRoadside: 'none',
  })
  const tool = new RoadTool({
    scene: () => scene,
    pickModule: () => null,
    drag,
    hover,
    clearMeasure() {},
    showMeasure() {},
  })
  const evt = (x, y, button = 0) => ({
    clientX: x,
    clientY: y,
    button,
    buttons: button === 2 ? 2 : 1,
    shiftKey: false,
    preventDefault() {},
    hit: { cell: [Math.floor(x), Math.floor(y), 0], place: [Math.floor(x), Math.floor(y), 1], solid: true, point: [x, y, 1] },
  })

  // Hover preview is already oriented at 25° before dragging.
  tool.onMove(evt(0, 0))
  assert.ok(preview && preview.length === 1, 'hover produces a preview road')
  assert.equal(isRoadAngled(preview[0]), true, 'hover stub at buildAxis=25 is angled')

  // Drag 20 m along the 25° axis.
  const rad = (25 * Math.PI) / 180
  tool.onDown(evt(0, 0))
  tool.onMove(evt(20 * Math.cos(rad), 20 * Math.sin(rad)))
  tool.multiPlace.flushPreview()
  assert.ok(preview && preview.length === 1)
  const fPreview = roadFrame(preview[0])
  assert.equal(fPreview.aligned, false)
  assert.ok(Math.abs(((fPreview.angle * 180) / Math.PI) - 25) < 0.2, `preview angle ${((fPreview.angle * 180) / Math.PI).toFixed(2)}° ≈ 25°`)
  assert.equal(roadLayout(preview[0]).width, 6)
  assert.ok(Math.abs(roadLayout(preview[0]).length - 26) < 0.2, '20 m centreline + 6 m caps = 26 m length')

  tool.onUp(evt(20 * Math.cos(rad), 20 * Math.sin(rad)))
  const committed = useStore.getState().station.modules.find((m) => m.type === 'road')
  assert.ok(committed, '25° road committed')
  assert.equal(isRoadAngled(committed), true)

  // Save/load round-trip preserves exact angled geometry.
  const saved = serialize(useStore.getState().station)
  const parsed = parse(saved)
  assert.equal(parsed.ok, true)
  const loaded = parsed.state.modules.find((m) => m.id === committed.id)
  assert.deepEqual(loaded.cfg.from, committed.cfg.from)
  assert.deepEqual(loaded.cfg.to, committed.cfg.to)
  assert.equal(loaded.cfg.width, 6)

  // Build 3D model and verify oriented street lamps & finite vertices.
  const mats = testMats()
  const owned = []
  const model = new RoadModel({ data: { modules: [committed] }, mats, owned }).build(committed)
  const deck = model.children.find((c) => c.name === 'road-deck')
  assert.ok(deck && deck.geometry.attributes.position.count >= 4, 'angled road builds deck mesh')
  for (const v of deck.geometry.attributes.position.array) assert.ok(Number.isFinite(v))
  assert.ok(model.userData.roadStreetLamps.length >= 1, 'angled road auto-populates oriented street lamps')
  for (const lp of model.userData.roadStreetLamps) {
    assert.ok(!Number.isInteger(lp.rot), 'angled road street lamp carries continuous yaw')
  }
  disposeModel(model, owned, mats)
  useStore.setState({ buildAxis: 0 })
})

test('0° road connected to 25° road forms a watertight uncontrolled bend with continuous curved traffic and clipped inner curbs', () => {
  const rad = (25 * Math.PI) / 180
  const r0 = roadBetween([0, 0], [0, 24], 0, 12, 'two-way', false, 'road-1')
  const r25 = roadBetween(
    [0, 24],
    [24 * Math.sin(rad), 24 + 24 * Math.cos(rad)],
    0,
    12,
    'two-way',
    false,
    'road-2',
  )
  const modules = [r0, r25]
  const doc = getRoadDocument(modules)

  // Shared node connects both roads cleanly.
  const sharedNodes = [...doc.nodes.values()].filter((n) => n.segments.length === 2)
  assert.equal(sharedNodes.length, 1, '0° and 25° roads share one bend node')
  assert.ok(Math.hypot(sharedNodes[0].x - 0, sharedNodes[0].y - 24) < 1e-3)

  // Network builds an uncontrolled bend (no red lights) where ALL 4 lanes connect 1-to-1 around the bend.
  const net = getRoadNetwork(modules)
  assert.equal(net.junctions.length, 1, 'one bend junction at the angle transition')
  assert.equal(net.junctions[0].uncontrolled, true, '2-arm 25° bend is uncontrolled (no signals)')
  assert.equal(net.junctions[0].bend, true)
  const connectors = net.edges.filter((e) => e.junction === 0)
  assert.equal(connectors.length, 4, 'all 4 lanes (2 northbound + 2 southbound) connect across the 25° bend')
  for (const c of connectors) {
    assert.ok(c.control, 'bend connector uses a smooth quadratic Bézier curve')
    assert.ok(c.length > 0.5 && c.length < 15, `connector arc length ${c.length.toFixed(2)} m is well-formed`)
  }

  // Simulate traffic and verify vehicles flow smoothly from road-1 onto road-2 and back.
  const traffic = new RoadTraffic(net, 7)
  let crossedConnector = false
  for (let t = 0; t <= 40; t += 0.2) {
    traffic.advance(t)
    for (const car of traffic.cars) {
      const e = net.edges[car.edge]
      const [px, py] = roadEdgePoint(e, Math.max(0, Math.min(1, car.distance / e.length)))
      assert.ok(Number.isFinite(px) && Number.isFinite(py))
      if (e.junction === 0) crossedConnector = true
    }
  }
  assert.equal(crossedConnector, true, 'vehicles drive across the 0° ↔ 25° bend connector')

  // Details trim overhanging square caps at the bend node and emit one smooth outer circular-arc bend joint.
  const trim0 = roadTrimBounds(r0, modules)
  const trim25 = roadTrimBounds(r25, modules)
  assert.equal(trim0.trimTo, true, '0° road trims cap at connected angled node')
  assert.equal(trim25.trimFrom, true, '25° road trims cap at connected angled node')
  const plan0 = planRoadDetails(r0, modules, net)
  const plan25 = planRoadDetails(r25, modules, net)
  assert.equal(plan0.signals.length + plan25.signals.length, 0, 'uncontrolled bend spawns no traffic signals')
  assert.equal(plan0.bendJoints.length + plan25.bendJoints.length, 1, 'exact single bend joint fills the outside wedge')
  const bend = plan0.bendJoints[0] ?? plan25.bendJoints[0]
  assert.ok(Math.abs((Math.abs(bend.sweepAngle) * 180) / Math.PI - 25) < 0.5, 'bend joint sweeps exact 25° outer arc')
  assert.equal(bend.doubleYellow, true, '4-lane bend emits double-yellow corner arc')

  // Inner curb on road-1 (x ≈ +5.93) is clipped clear before the node (y = 24), never poking into road-2.
  const innerCurbs0 = plan0.curbs.filter((c) => c.across > 6)
  assert.ok(innerCurbs0.length > 0)
  const maxInnerAlong = Math.max(...innerCurbs0.map((c) => c.hi))
  assert.ok(maxInnerAlong < trim0.hi - 0.5, `inner curb trimmed back at miter (${maxInnerAlong.toFixed(2)} < ${trim0.hi.toFixed(2)})`)

  // Both 3D models build cleanly with curved outer bend meshes.
  const mats = testMats()
  const owned = []
  const m0 = new RoadModel({ data: { modules }, mats, owned }).build(r0)
  const m25 = new RoadModel({ data: { modules }, mats, owned }).build(r25)
  assert.ok(m0.children.some((c) => c.name === 'road-deck'))
  assert.ok(m25.children.some((c) => c.name === 'road-deck'))
  disposeModel(m0, owned, mats)
  disposeModel(m25, [], {})
})

test('Direct node-to-node snap connects a 0° road endpoint directly to a 25° road endpoint', () => {
  const rad = (25 * Math.PI) / 180
  const r0 = roadBetween([0, 0], [0, 15], 0, 6, 'two-way', false, 'road-1')
  const r25 = roadBetween([18, 12], [18 + 15 * Math.cos(rad), 12 + 15 * Math.sin(rad)], 0, 6, 'two-way', false, 'road-2')
  const base = toState({ ...emptyData(), modules: [r0, r25] })
  const drag = { current: null }
  const hover = { current: null }
  const scene = { pickModule: () => null, setGhost() {}, setCursor() {}, setModulePreview() {}, setRoadNodePreview() {} }
  useStore.setState({
    station: base, past: [], future: [],
    tool: 'module', moduleType: 'road', moduleRot: 0, buildAxis: 25,
    roadDirection: 'two-way', roadWidth: 6, roadAutoFixtures: true, roadRoadside: 'none',
  })
  const tool = new RoadTool({ scene: () => scene, pickModule: () => null, drag, hover, clearMeasure() {}, showMeasure() {} })
  const evt = (x, y) => ({
    clientX: x, clientY: y, button: 0, buttons: 1, shiftKey: false, preventDefault() {},
    hit: { cell: [Math.floor(x), Math.floor(y), 0], place: [Math.floor(x), Math.floor(y), 1], solid: true, point: [x, y, 1] },
  })
  // Click near (0, 15) node and release near (18, 12) node.
  tool.onDown(evt(0.2, 14.9))
  tool.onMove(evt(17.8, 12.1))
  tool.onUp(evt(17.8, 12.1))
  const roads = useStore.getState().station.modules.filter((m) => m.type === 'road')
  assert.equal(roads.length, 3, 'connecting bridge road added')
  const bridge = roads[2]
  assert.deepEqual(bridge.cfg.from, [0, 15])
  assert.deepEqual(bridge.cfg.to, [18, 12])
  const net = getRoadNetwork(roads)
  assert.equal(net.junctions.length, 2, 'both ends form smooth bend junctions connecting the whole chain')
  useStore.setState({ buildAxis: 0 })
})

test('25° × 115° and 0° × 25° oblique crossroads split cleanly, build 2-phase controlled signals, crosswalks, and turning traffic', () => {
  const rad = (25 * Math.PI) / 180
  const a = roadBetween([-25 * Math.cos(rad), -25 * Math.sin(rad)], [25 * Math.cos(rad), 25 * Math.sin(rad)], 0, 6, 'two-way', false, 'road-a')
  const b = roadBetween([25 * Math.sin(rad), -25 * Math.cos(rad)], [-25 * Math.sin(rad), 25 * Math.cos(rad)], 0, 6, 'two-way', false, 'road-b')
  const doc = getRoadDocument([a, b])
  assert.equal(doc.segments.length, 4, 'rotated 25° × 115° crossroads splits into 4 segments at (0, 0)')
  const centerNode = [...doc.nodes.values()].find((n) => Math.hypot(n.x, n.y) < 0.05)
  assert.ok(centerNode && centerNode.segments.length === 4, 'centre node owns all 4 arms')

  const net = getRoadNetwork([a, b])
  assert.equal(net.junctions.length, 1)
  const j = net.junctions[0]
  assert.equal(Boolean(j.uncontrolled), false, '4-way rotated crossroads is controlled')
  assert.ok(j.verticalGreen > 0 && j.horizontalGreen > 0, 'both signal phases are active')

  const planA = planRoadDetails(a, [a, b], net)
  const planB = planRoadDetails(b, [a, b], net)
  assert.equal(planA.crosswalks.length, 2, '2 crosswalks on arm A')
  assert.equal(planB.crosswalks.length, 2, '2 crosswalks on arm B')
  assert.equal(planA.signals.length, 2, '2 vehicle signals on arm A')
  assert.equal(planB.signals.length, 2, '2 vehicle signals on arm B')
  assert.ok(planA.arrows.length >= 2 && planB.arrows.length >= 2, 'directional arrows emitted on rotated approaches')

  // Verify 0° × 25° oblique crossing too.
  const ns = roadBetween([0, -25], [0, 25], 0, 6, 'two-way', false, 'road-ns')
  const oblique = roadBetween([-25 * Math.cos(rad), -25 * Math.sin(rad)], [25 * Math.cos(rad), 25 * Math.sin(rad)], 0, 6, 'two-way', false, 'road-ob')
  const obNet = getRoadNetwork([ns, oblique])
  assert.equal(obNet.junctions.length, 1)
  assert.equal(Boolean(obNet.junctions[0].uncontrolled), false)
  assert.ok(obNet.junctions[0].verticalGreen > 0 && obNet.junctions[0].horizontalGreen > 0)
  assert.ok(obNet.edges.some((e) => e.junction === 0 && e.control), 'oblique intersection builds curved turn connectors')
})

test('Angled roads use tight oriented collision, walk-graph exclusion, segment picking, and support rotated elevated slabs', () => {
  const rad = (25 * Math.PI) / 180
  const r = roadBetween([0, 0], [30 * Math.cos(rad), 30 * Math.sin(rad)], 0, 6, 'two-way', false, 'road-25')
  // Midpoint on road is blocked; corner of loose AABB far outside the road is NOT blocked!
  const [midX, midY] = roadPoint(r, 3, 18)
  assert.equal(roadContainsPoint([r], midX, midY, 0), true)
  const [outX, outY] = roadPoint(r, 9, 18) // 6 m outside right edge, still inside loose AABB
  assert.equal(roadContainsPoint([r], outX, outY, 0), false, 'point outside oriented road OBB is clear')
  assert.equal(roadMoveClear([r], outX, outY, outX + 1, outY, 0), true)
  assert.equal(roadMoveClear([r], midX - 5, midY + 5, midX + 5, midY - 5, 0), false, 'segment crossing angled road is blocked')

  // Walk graph keeps cells outside the tight OBB walkable.
  const g = buildGraph({ ...emptyData(), modules: [r] })
  assert.equal(g.nodeIndex.has(cellKey(Math.floor(midX), Math.floor(midY), 0)), false)
  assert.equal(g.nodeIndex.has(cellKey(Math.floor(outX), Math.floor(outY), 0)), true)

  // Picking & snapping work along the angled road.
  const doc = getRoadDocument([r])
  assert.equal(roadSegmentAt(doc, [midX, midY], 0)?.road.id, 'road-25')
  assert.equal(roadSegmentAt(doc, [outX, outY], 0), undefined)
  const snapped = roadSnap(doc, [midX + 1.5, midY - 1.5], 0)
  assert.equal(snapped.road?.id, 'road-25')

  // Elevated rotated 25° floor slab supports a 25° road cleanly.
  const slabCells = []
  for (let u = -4; u <= 22; u++) {
    for (let v = -5; v <= 5; v++) {
      const [wx, wy] = axisAddress(25, [u, v, 4])
      slabCells.push(orientedCell(wx, wy, 4, 25))
    }
  }
  const elevatedRoad = roadBetween([0, 0], [16 * Math.cos(rad), 16 * Math.sin(rad)], 4, 6, 'two-way', false, 'road-elev')
  assert.equal(equipmentReason(slabCells, [], elevatedRoad), '', '25° road is accepted on a 25° elevated slab')
  assert.equal(equipmentReason([], [], elevatedRoad), 'road-ground', '25° elevated road without slab is refused')
})

test('Outdoor surfaces and props work at 25° and across 0° ↔ 25° transitions without collision or missing lift', () => {
  const rad = (25 * Math.PI) / 180
  // 1. 0° sidewalk + 25° sidewalk coexist cleanly even at a shared integer cell, and 25° gets tiny Z tie-break.
  let state = emptyStation()
  const tile0 = [10, 10, 0]
  state = editOutdoorSurfaces(state, [tile0], 'sidewalk', 0, false, false, 0).state
  const tile25 = axisTile(25, 10.6, 10.6, 0)
  const res25 = editOutdoorSurfaces(state, [tile25], 'sidewalk', 0, false, false, 25)
  state = res25.state
  const sw0 = state.modules.find((m) => m.type === 'sidewalk' && !m.axis)
  const sw25 = state.modules.find((m) => m.type === 'sidewalk' && m.axis === 25)
  assert.ok(sw0 && sw25, '0° and 25° sidewalks coexist at an angled seam')

  const mats = testMats()
  const owned = []
  const mesh0 = new OutdoorSurfaceModel({ data: state, mats, owned }).build(sw0)
  const mesh25 = new OutdoorSurfaceModel({ data: state, mats, owned }).build(sw25)
  assert.ok(
    (sw25.cfg.patches?.length ?? 0) > 0 || mesh25.position.z > mesh0.position.z,
    '25° sidewalk either clips cleanly at the seam or carries anti-Z-fight tie-break above 0°',
  )
  disposeModel(mesh0, owned, mats)
  disposeModel(mesh25, [], {})

  // 2. Prop standing on a raised 25° sidewalk receives 0.10 m lift.
  const benchAnchor = orientedModuleAnchor(tile25[0], tile25[1], 25)
  const bench = { ...createModule('bench', benchAnchor.x, benchAnchor.y, 0, 'bench-1', 0), ...benchAnchor }
  assert.ok(Math.abs(outdoorSurfaceLift(state.modules, bench) - 0.1) < 1e-6, '25° bench on 25° sidewalk lifts by 0.10 m')

  // 3. 25° sidewalk is accepted and visible on a 25° elevated slab (z = 4).
  const elevSlab = []
  for (let u = -2; u <= 4; u++) {
    for (let v = -2; v <= 4; v++) {
      const [wx, wy] = axisAddress(25, [u, v, 4])
      elevSlab.push(orientedCell(wx, wy, 4, 25))
    }
  }
  const elevTile = axisTile(25, 1.5, 1.0, 4)
  const elevAnchor = orientedModuleAnchor(elevTile[0], elevTile[1], 25)
  const elevSw = { id: 'sw-elev', type: 'sidewalk', ...elevAnchor, z: 4, rot: 0, cfg: {} }
  assert.equal(equipmentReason(elevSlab, [], elevSw), '', '25° sidewalk accepted on 25° elevated slab')
  assert.equal(outdoorSurfaceHidden(elevSlab, [], elevSw), false, '25° sidewalk stays visible on 25° elevated slab')

  // 4. Sidewalk placed right next to a 25° road curb (inside loose AABB, outside tight OBB) is accepted!
  const road25 = roadBetween([0, 0], [20 * Math.cos(rad), 20 * Math.sin(rad)], 0, 6, 'two-way', false, 'road-beside')
  const [besideX, besideY] = roadPoint(road25, 7.2, 13)
  const besideTile = axisTile(25, besideX, besideY, 0)
  const besideAnchor = orientedModuleAnchor(besideTile[0], besideTile[1], 25)
  const besideSw = { id: 'sw-beside', type: 'sidewalk', ...besideAnchor, z: 0, rot: 0, cfg: {} }
  assert.equal(equipmentReason([], [road25], besideSw), '', '25° sidewalk beside 25° road curb is accepted')
})

test('3-way curved T-junction fills outer wedge, keeps stop lines behind crosswalks, and tightly bounds/trims selection & hover highlight', () => {
  // Exact 3-way T-junction geometry:
  // Arm 1 (bottom, 0°): (0, -24) -> (0, 0)
  // Arm 3 (left, 90°):  (-20, 0) -> (0, 0)
  // Arm 2 (top-right, tilted 25° CCW toward Arm 3): (0, 0) -> (-24 sin 25°, +24 cos 25°)
  const rad = (25 * Math.PI) / 180
  const arm1 = roadBetween([0, -24], [0, 0], 0, 6, 'two-way', false, 'road-1', false)
  const arm2 = roadBetween([0, 0], [-24 * Math.sin(rad), 24 * Math.cos(rad)], 0, 6, 'two-way', false, 'road-2', false)
  const arm3 = roadBetween([-20, 0], [0, 0], 0, 6, 'two-way', false, 'road-3', false)
  const modules = [arm1, arm2, arm3]
  const net = getRoadNetwork(modules)

  assert.equal(net.junctions.length, 1, '3-way curved T merges into one controlled junction')
  assert.equal(Boolean(net.junctions[0].uncontrolled), false)
  assert.ok(net.junctions[0].verticalGreen > 0 && net.junctions[0].horizontalGreen > 0, 'both signal phases active')

  const plan1 = planRoadDetails(arm1, modules, net)
  const plan2 = planRoadDetails(arm2, modules, net)
  const plan3 = planRoadDetails(arm3, modules, net)

  // 1. Reflex 205° outer sector between Arm 1 (bottom) and Arm 2 (top-right) emits EXACTLY ONE 25° fill wedge.
  const allBends = [...plan1.bendJoints, ...plan2.bendJoints, ...plan3.bendJoints]
  assert.equal(allBends.length, 1, '3-way curved T emits exact single outer corner fill wedge (no notch)')
  assert.ok(Math.abs((allBends[0].sweepAngle * 180) / Math.PI - 25) < 0.5, 'outer wedge sweeps exact 25°')
  assert.equal(allBends[0].doubleYellow, false, '3-way intersection wedge does not draw interior double-yellow')

  // 2. Every arm's stop line sits cleanly behind its crosswalk (never overlapping zebra stripes)
  //    and every arm's arrow uses its physical road axis (never rotated 90° by signal phase).
  for (const [arm, plan, label] of [
    [arm1, plan1, 'arm1'],
    [arm2, plan2, 'arm2'],
    [arm3, plan3, 'arm3'],
  ]) {
    assert.equal(plan.crosswalks.length, 1, `${label} has 1 crosswalk`)
    assert.equal(plan.stopLines.length, 1, `${label} has 1 stop line`)
    const cwLocal = plan.crosswalks[0].stripes[0].alongLocal
    const stopLocal = plan.stopLines[0].drawAlongLocal
    assert.ok(
      Math.abs(stopLocal - cwLocal) >= 1.5,
      `${label} stop line (${stopLocal.toFixed(2)}) clears crosswalk (${cwLocal.toFixed(2)}) by >= 1.5 m`,
    )
    const physAxis = roadLayout(arm).acrossX
    assert.ok(plan.arrows.length >= 1, `${label} has approach arrow`)
    for (const a of plan.arrows) {
      assert.equal(a.axis, physAxis, `${label} arrow uses physical axis (${physAxis}), not signal phase`)
    }
  }

  // 3. Oriented selection bounding box hugs arm2 at its native 25° heading (width ~ 6 m, NOT giant ~16 m AABB!).
  const mats = testMats()
  const owned = []
  const placed2 = new RoadModel({ data: { modules }, mats, owned }).build(arm2)
  placed2.userData.module = arm2
  placed2.userData.moduleType = 'road'
  const yaw = outlineYaw(placed2)
  assert.ok(Math.abs(yaw - roadFrame(arm2).angle) < 1e-4, 'outlineYaw returns angled road heading')
  const tightBox = orientedBounds(placed2, yaw)
  const tightSize = tightBox.getSize(new THREE.Vector3())
  // In arm2's native frame, along-X is length (24 m + 3 m outer cap = 27 m), across-Y is width (6 m).
  assert.ok(Math.abs(tightSize.x - 27) < 0.25, `tight oriented length ${tightSize.x.toFixed(2)} ≈ 27 m`)
  assert.ok(Math.abs(tightSize.y - 6) < 0.25, `tight oriented width ${tightSize.y.toFixed(2)} ≈ 6 m (not AABB)`)

  // 4. Hover/selection translucent highlight preview matches placed arm2's trimmed deck (no protruding cap!).
  const preview2 = new RoadModel({ data: { modules }, mats, owned, preview: true }).build(arm2)
  preview2.userData.module = arm2
  const previewBox = orientedBounds(preview2, yaw)
  const previewSize = previewBox.getSize(new THREE.Vector3())
  assert.ok(
    Math.abs(previewSize.x - tightSize.x) < 0.2 && Math.abs(previewSize.y - tightSize.y) < 0.2,
    `hover highlight (${previewSize.x.toFixed(2)}×${previewSize.y.toFixed(2)}) matches placed trimmed shape (${tightSize.x.toFixed(2)}×${tightSize.y.toFixed(2)})`,
  )

  disposeModel(placed2, owned, mats)
  disposeModel(preview2, [], {})
})

test('Higher-lane (12 m -> 24 m) angled bend near a T-junction stays separate, emits C1 outer flare + inner taper, and keeps lane markings intact', () => {
  // Reproduces Left Assembly:
  // Controlled T-junction at P1 = (0, 0) between vertical 12 m road and angled 12 m side street,
  // plus a 12 m -> 24 m (4-lane -> 8-lane) 40° bend just 16 m south at P2 = (0, -16).
  const radL = (25 * Math.PI) / 180
  const radW = (40 * Math.PI) / 180
  const vert = roadBetween([0, 24], [0, -16], 0, 12, 'two-way', false, 'road-vert')
  const side = roadBetween([-24 * Math.cos(radL), 24 * Math.sin(radL)], [0, 0], 0, 12, 'two-way', false, 'road-side')
  const wide = roadBetween([0, -16], [28 * Math.sin(radW), -16 - 28 * Math.cos(radW)], 0, 24, 'two-way', false, 'road-wide')
  const modules = [vert, side, wide]

  const net = getRoadNetwork(modules)
  // P1 is ONE compact controlled T-junction; P2 stays an independent uncontrolled 2-arm bend!
  const controlled = net.junctions.filter((j) => !j.uncontrolled)
  const bends = net.junctions.filter((j) => j.bend)
  assert.equal(controlled.length, 1, 'only P1 is a controlled T-junction')
  assert.equal(bends.length, 1, 'P2 stays an independent uncontrolled bend (not swallowed by P1)')
  assert.ok(controlled[0].y0 > -14, `controlled T-junction at P1 stays compact (y0=${controlled[0].y0.toFixed(2)} > -14)`)

  const planVert = planRoadDetails(vert, modules, net)
  const planWide = planRoadDetails(wide, modules, net)

  // Wide 24 m road has ZERO phantom crosswalks/signals at its dead end and keeps its 8-lane markings.
  assert.equal(planWide.crosswalks.length, 0, '24 m road after uncontrolled bend has no dead-end crosswalk')
  assert.equal(planWide.signals.length, 0, '24 m road after uncontrolled bend has no dead-end signals')
  assert.ok(planWide.yellowStrips.length >= 2, '24 m two-way road retains double-yellow centreline')
  assert.ok(planWide.whiteStrips.length >= 6, '24 m 8-lane road retains lane dashes and edge lines')

  // Outer reflex side emits 1 bend joint (with smooth C1 pulled-back flare), and inner side emits 1 taper joint (no raw cliff).
  const allBends = [...planVert.bendJoints, ...planWide.bendJoints]
  const allTapers = [...planVert.taperJoints, ...planWide.taperJoints]
  assert.equal(allBends.length, 1, 'single outer bend flare between 12 m and 24 m arms')
  assert.ok(allBends[0].outerPoints && allBends[0].outerPoints.length >= 10, 'unequal-width outer bend uses smooth C1 curve')
  assert.equal(allTapers.length, 1, 'single inner C1 taper eliminates the 24 m -> 12 m square cliff')
  assert.ok(allTapers[0].outerPoints.length >= 10 && allTapers[0].edgePoints.length === allTapers[0].outerPoints.length)

  // No street lamp on any arm stands inside another road's trimmed asphalt deck.
  for (const [road, plan] of [[vert, planVert], [wide, planWide]]) {
    for (const lp of plan.streetLamps) {
      for (const other of modules) {
        if (other.id === road.id) continue
        const of = roadFrame(other)
        const oTrim = roadTrimBounds(other, modules)
        const [u, v] = [
          (lp.x - of.originX) * of.acrossVecX + (lp.y - of.originY) * of.acrossVecY,
          (lp.x - of.originX) * of.alongX + (lp.y - of.originY) * of.alongY,
        ]
        assert.ok(
          !(u >= 0 && u <= of.width && v >= oTrim.lo && v <= oTrim.hi),
          `street lamp on ${road.id} stays clear of ${other.id} asphalt`,
        )
      }
    }
  }

  // 3D models build cleanly with finite vertices.
  const mats = testMats()
  const owned = []
  for (const m of modules) {
    const obj = new RoadModel({ data: { modules }, mats, owned }).build(m)
    const deck = obj.children.find((c) => c.name === 'road-deck')
    assert.ok(deck && deck.geometry.attributes.position.count >= 4)
    for (const v of deck.geometry.attributes.position.array) assert.ok(Number.isFinite(v))
    disposeModel(obj, [], {})
  }
  for (const m of owned) m.dispose()
  for (const m of Object.values(mats)) m.dispose()
})

test('Chained wide-to-narrow S-bend (18 m -> short 18 m -> 12 m) never synthesizes a phantom controlled junction or 30 m guide arcs', () => {
  // Reproduces Right Assembly:
  // 18 m vertical road -> short 18 m angled segment (14 m long) -> 12 m angled road.
  const a1 = (40 * Math.PI) / 180
  const a2 = (20 * Math.PI) / 180
  const p1 = [0, 0]
  const p2 = [14 * Math.sin(a1), -14 * Math.cos(a1)]
  const p3 = [p2[0] + 24 * Math.sin(a2), p2[1] - 24 * Math.cos(a2)]
  const rTop = roadBetween([0, 26], p1, 0, 18, 'two-way', false, 'road-top')
  const rMid = roadBetween(p1, p2, 0, 18, 'two-way', false, 'road-mid')
  const rBot = roadBetween(p2, p3, 0, 12, 'two-way', false, 'road-bot')
  const modules = [rTop, rMid, rBot]

  const net = getRoadNetwork(modules)
  const controlled = net.junctions.filter((j) => !j.uncontrolled)
  const bends = net.junctions.filter((j) => j.bend)
  assert.equal(controlled.length, 0, 'two chained bends create ZERO phantom controlled junctions')
  assert.equal(bends.length, 2, 'both bend nodes stay independent uncontrolled bends')

  const planTop = planRoadDetails(rTop, modules, net)
  const planMid = planRoadDetails(rMid, modules, net)
  const planBot = planRoadDetails(rBot, modules, net)
  assert.equal(planTop.crosswalks.length + planMid.crosswalks.length + planBot.crosswalks.length, 0, 'no phantom crosswalks')
  assert.equal(planTop.guideArcs.length + planMid.guideArcs.length + planBot.guideArcs.length, 0, 'no phantom 30 m guide arcs')
  assert.equal(planTop.signals.length + planMid.signals.length + planBot.signals.length, 0, 'no phantom signals')

  // P2 (18 m -> 12 m) emits an inner C1 taper eliminating the raw 90° cliff.
  const allTapers = [...planTop.taperJoints, ...planMid.taperJoints, ...planBot.taperJoints]
  assert.equal(allTapers.length, 1, '18 m -> 12 m bend emits inner C1 taper joint')

  // Also verify collinear 25° unequal-width transition (12 m -> 24 m) tapers smoothly on BOTH sides.
  const rad25 = (25 * Math.PI) / 180
  const c1 = roadBetween([0, 0], [20 * Math.cos(rad25), 20 * Math.sin(rad25)], 0, 12, 'two-way', false, 'col-12')
  const c2 = roadBetween(
    [20 * Math.cos(rad25), 20 * Math.sin(rad25)],
    [44 * Math.cos(rad25), 44 * Math.sin(rad25)],
    0,
    24,
    'two-way',
    false,
    'col-24',
  )
  const colNet = getRoadNetwork([c1, c2])
  const pC1 = planRoadDetails(c1, [c1, c2], colNet)
  const pC2 = planRoadDetails(c2, [c1, c2], colNet)
  assert.equal(pC1.taperJoints.length + pC2.taperJoints.length, 2, 'collinear 25° 12 m -> 24 m emits smooth S-curve tapers on both sides')
})

test('Staggered 5-way 24 m intersection clips curved bend curbs and straight curbs so zero curbs float inside asphalt', () => {
  // Reproduces the 5-way 24 m plaza where 3 upper arms meet at P_top = (0, 0) creating a
  // bottom reflex arc, while 2 lower arms (bottom-left and bottom-right) cross right across
  // that bottom sector from slightly offset nodes.
  const radL = (145 * Math.PI) / 180
  const radR = (35 * Math.PI) / 180
  const radBL = (-155 * Math.PI) / 180
  const radBR = (-40 * Math.PI) / 180
  const topMid = roadBetween([0, 0], [0, 36], 0, 24, 'two-way', false, 'road-top-mid')
  const topLeft = roadBetween([0, 0], [36 * Math.cos(radL), 36 * Math.sin(radL)], 0, 24, 'two-way', false, 'road-top-left')
  const topRight = roadBetween([0, 0], [36 * Math.cos(radR), 36 * Math.sin(radR)], 0, 24, 'two-way', false, 'road-top-right')
  const botLeft = roadBetween([4, -4], [4 + 36 * Math.cos(radBL), -4 + 36 * Math.sin(radBL)], 0, 24, 'two-way', false, 'road-bot-left')
  const botRight = roadBetween([-3, -5], [-3 + 36 * Math.cos(radBR), -5 + 36 * Math.sin(radBR)], 0, 24, 'two-way', false, 'road-bot-right')
  const modules = [topMid, topLeft, topRight, botLeft, botRight]
  const net = getRoadNetwork(modules)

  const plans = modules.map((m) => ({ road: m, plan: planRoadDetails(m, modules, net) }))
  const slabs = modules.map((m) => ({ road: m, frame: roadFrame(m), trim: roadTrimBounds(m, modules) }))

  // 1. Every surviving curved curb segment point must stay outside the strict interior of every road slab.
  let checkedCurbSegs = 0
  for (const { plan } of plans) {
    for (const bend of plan.bendJoints) {
      assert.ok(Array.isArray(bend.curbSegments), 'bend joint populates deck-clipped curbSegments')
      for (const seg of bend.curbSegments) {
        for (let i = 0; i + 1 < seg.outer.length; i++) {
          const mx = (seg.outer[i][0] + seg.outer[i + 1][0]) * 0.5
          const my = (seg.outer[i][1] + seg.outer[i + 1][1]) * 0.5
          checkedCurbSegs++
          for (const s of slabs) {
            const u = (mx - s.frame.originX) * s.frame.acrossVecX + (my - s.frame.originY) * s.frame.acrossVecY
            const v = (mx - s.frame.originX) * s.frame.alongX + (my - s.frame.originY) * s.frame.alongY
            const strictlyInside = u > 0.15 && u < s.frame.width - 0.15 && v > s.trim.lo + 0.15 && v < s.trim.hi - 0.15
            assert.equal(strictlyInside, false, `curved curb midpoint (${mx.toFixed(2)}, ${my.toFixed(2)}) must not float inside ${s.road.id}`)
          }
        }
      }
    }
  }
  // At least one bend joint was generated at P_top, and its covered interior wings were clipped away.
  const allBends = plans.flatMap((p) => p.plan.bendJoints)
  assert.ok(allBends.length >= 1, 'staggered 5-way intersection evaluates bend joints')
  const totalUnclippedPoints = allBends.reduce((acc, b) => acc + (b.outerPoints?.length ?? 12), 0)
  assert.ok(checkedCurbSegs < totalUnclippedPoints, 'covered interior curb portions were clipped away')

  // 2. Every straight curb midpoint on botLeft / botRight must stay clear of P_top's bend deck fan interior.
  for (const { road, plan } of plans) {
    if (road.id !== 'road-bot-left' && road.id !== 'road-bot-right') continue
    for (const c of plan.curbs) {
      const [mx, my] = roadPoint(road, c.across, (c.lo + c.hi) * 0.5)
      for (const b of allBends) {
        const dx = mx - b.cx, dy = my - b.cy
        const dist = Math.hypot(dx, dy)
        const ang = Math.atan2(dy, dx)
        let rel = ang - b.startAngle
        while (rel < 0) rel += Math.PI * 2
        while (rel >= Math.PI * 2) rel -= Math.PI * 2
        const deepInSector = rel > 0.05 && rel < b.sweepAngle - 0.05 && dist < Math.min(b.radiusA, b.radiusB) - 0.25
        assert.equal(deepInSector, false, `straight curb on ${road.id} at (${mx.toFixed(2)}, ${my.toFixed(2)}) must not poke inside curved wedge`)
      }
    }
  }

  // 3. Models build cleanly with finite vertices.
  const mats = testMats()
  const owned = []
  for (const m of modules) {
    const obj = new RoadModel({ data: { modules }, mats, owned }).build(m)
    assert.ok(obj.children.some((c) => c.name === 'road-deck'))
    disposeModel(obj, [], {})
  }
  for (const m of owned) m.dispose()
  for (const m of Object.values(mats)) m.dispose()
})
