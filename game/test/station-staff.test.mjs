import assert from 'node:assert/strict'
import test from 'node:test'
import { inflateSync } from 'node:zlib'
import { Matrix4, Scene, Vector3 } from 'three'
import passengerActivities from '../src/assets/passenger-activities.json' with { type: 'json' }
import staffWork from '../src/assets/staff-work.json' with { type: 'json' }
import { ghostMaterial } from '../src/render/materials.ts'
import { StationStaffView, trainDriver } from '../src/render/stationStaffView.ts'
import { staffUniformFor } from '../src/render/staffUniformCatalogue.ts'
import { setStaffUniformCity } from '../src/render/staffUniforms.ts'
import { setStaffWorkTime, staffWorkAction } from '../src/render/staffWork.ts'
import { approachesPublicDoor } from '../src/render/swingDoorMotion.ts'
import { CITY_STYLE_IDS } from '../src/sim/cityStyles.ts'
import { buildGraph, cellKey, EDGE_KIND, PathFinder } from '../src/sim/station.ts'
import { SparseTopology } from '../src/sim/sparseGraph.ts'
import { OFFICE_SHIFT_SECONDS, staffChangedOnCosmeticEdit, stationStaff } from '../src/sim/stationStaff.ts'
import { rotateLocal } from '../src/sim/track.ts'
import { clearWalkSegment } from '../src/sim/walkingSpace.ts'
import { World } from '../src/sim/world.ts'

const tile = (x, y, metadata = {}) => ({ x, y, z: -5, fill: 'solid', ...metadata })
const equipment = (id, type, x, y, cfg = {}, more = {}) => ({ id, type, x, y, z: -5, cfg, ...more })
const rectangle = (x0, x1, y0, y1, metadata = {}) => {
  const tiles = []
  for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) tiles.push(tile(x, y, metadata))
  return tiles
}
const station = (cells, modules) => ({ name: 'Staff test', seed: 1, cells, modules, lines: [] })
const staffContext = () => ({
  scene: new Scene(), stationData: { cityStyle: 'guangzhou' }, activeZ: -5, levelBase: 0,
  storeyHeight: 5, ghost: false, hideUI: false, cutaway: false, detailEnabled: true, graphicsQuality: 'high',
})
const readUniforms = material => {
  const shader = { uniforms: {}, vertexShader: '', fragmentShader: '' }
  material.onBeforeCompile(shader)
  return shader.uniforms
}

test('each of the seven roles has twelve distinct reference outfits with a legacy fallback', () => {
  for (const role of ['security', 'ticketing', 'driver', 'store', 'office', 'mechanic', 'cleaner']) {
    const uniforms = CITY_STYLE_IDS.map(city => staffUniformFor(city, role))
    assert.equal(new Set(uniforms.map(outfit => JSON.stringify(outfit))).size, 12, role)
    assert.equal(staffUniformFor('legacy', role), staffUniformFor('guangzhou', role))
  }
  assert.equal(staffUniformFor('beijing', 'driver').cut, 'doubleBreasted')
  assert.equal(staffUniformFor('hangzhou', 'mechanic').shirt, 0xd63f2d)
  assert.equal(staffUniformFor('zhengzhou', 'cleaner').mark, 'gloves')
})

test('a paused city switch repaints retained staff and their shared material uniforms', () => {
  const ctx = staffContext()
  const staff = new StationStaffView(ctx)
  staff.setRoster([{ id: 'staff', role: 'ticketing', x: 1, y: 2, z: -4, yaw: 0 }])
  staff.render(0, false, null)
  const draw = ctx.scene.getObjectByName('station-staff-ticketing')
  const material = draw.material, geometry = draw.geometry, version = draw.instanceMatrix.version
  const uniforms = readUniforms(material)
  const dim = ghostMaterial(material, new Map())
  try {
    assert.equal(uniforms.staffShirt.value.getHex(), 0xe6c78d)
    assert.equal(readUniforms(dim).staffShirt, uniforms.staffShirt, 'the ghost still reads the original color uniform')
    ctx.stationData = { cityStyle: 'wuhan' }
    staff.render(0, false, null)
    assert.equal(uniforms.staffShirt.value.getHex(), 0x176db8)
    assert.equal(uniforms.staffAccent.value.getHex(), 0xe7c459)
    assert.equal(draw.material, material)
    assert.equal(draw.geometry, geometry)
    assert.equal(draw.instanceMatrix.version, version, 'repainting is independent of staff movement')
    assert.equal(setStaffUniformCity(material, 'wuhan'), false)
    ctx.stationData = {}
    staff.render(0, false, null)
    assert.equal(uniforms.staffShirt.value.getHex(), 0xe6c78d)
  } finally {
    dim.dispose()
    staff.dispose()
  }
})

test('equipment assigns fixed posts and each office gets about one employee per four desks', () => {
  const cells = [
    ...rectangle(0, 15, 0, 4),
    ...rectangle(0, 8, 5, 6, { room: 'office' }),
    ...rectangle(10, 13, 5, 6, { room: 'office' }),
    ...rectangle(0, 3, 7, 10, { zone: 'restricted' }),
    ...rectangle(8, 10, 8, 10, { zone: 'restricted' }),
  ]
  const modules = [
    equipment('screening', 'desk', 1, 1, { variant: 'screening' }),
    equipment('near-detector', 'metal-detector', 3, 2),
    equipment('remote-detector', 'metal-detector', 7, 1),
    equipment('info', 'booth', 11, 1, { kind: 'info', front: 1 }, { w: 3, h: 3 }),
    equipment('ticket', 'booth', 10, 0, { kind: 'ticket' }, { w: 1, h: 1 }),
    equipment('store', 'checkout', 6, 2, {}, { w: 2, rot: 1 }),
    equipment('cabinet', 'electrical-cabinet', 0, 9),
    ...Array.from({ length: 8 }, (_, i) => equipment('west-' + i, 'desk', i, 5)),
    ...Array.from({ length: 2 }, (_, i) => equipment('east-' + i, 'desk', 10 + 2 * i, 5)),
  ]
  const data = station(cells, modules)
  const roster = stationStaff(data, buildGraph(data))
  const role = name => roster.filter(post => post.role === name)
  assert.deepEqual(role('security').map(post => post.id), ['screening', 'remote-detector'])
  assert.deepEqual(role('ticketing').map(post => post.id), ['ticket', 'info'])
  assert.equal(role('ticketing').find(post => post.id === 'info').yaw, 0, 'operator faces the east-facing counter')
  assert.deepEqual(role('store').map(({ x, y, yaw }) => [x, y, yaw]), [[5.8, 2.5, 0]], 'the register remains in the first bay')
  assert.deepEqual(role('security').map(post => post.task), ['screeningDesk', 'detector'])
  assert.deepEqual(role('ticketing').map(post => post.task), ['ticketBooth', 'helpDesk'])
  assert.deepEqual(role('office').map(post => post.id), ['west-1', 'west-5', 'east-0'])
  assert.ok(role('office').every(post => post.seated), 'office employees occupy chairs')
  assert.equal(role('mechanic').length, 1, 'only the area with a machine gets a mechanic; empty equipment zones do not')
  assert.ok(role('mechanic').find(post => post.id === 'cabinet'), 'a cabinet gives the mechanic a specific post')
  assert.deepEqual(role('mechanic').map(post => post.task), ['cabinet'])
  assert.equal(role('cleaner').length, 0)
  const withoutCheckout = station(cells, modules.filter(m => m.type !== 'checkout'))
  assert.equal(stationStaff(withoutCheckout, buildGraph(withoutCheckout)).filter(post => post.role === 'store').length, 0)
})

test('each occupation clip uses the shipped skin, moves the upper body, and loops with planted feet', () => {
  assert.equal(staffWork.sourceSha256, passengerActivities.sourceSha256)
  assert.deepEqual(staffWork.boneNames, passengerActivities.boneNames)
  const bytes = inflateSync(Buffer.from(staffWork.matrices, 'base64'))
  const values = new Float32Array(bytes.buffer, bytes.byteOffset, bytes.byteLength / 4)
  const stride = staffWork.boneNames.length * 16
  assert.ok(values.every(Number.isFinite))
  assert.equal(values.length, staffWork.clips.length * staffWork.samples * stride)
  const signatures = new Set()
  for (const [clip, name] of staffWork.clips.entries()) {
    assert.equal(staffWorkAction(name), -clip - 1)
    const start = clip * staffWork.samples * stride
    const first = values.subarray(start, start + stride)
    const end = start + (staffWork.samples - 1) * stride
    assert.deepEqual(first, values.subarray(end, end + stride), `${name} joins without a jump`)
    const lowerBody = staffWork.boneNames.flatMap((bone, i) => /Hip|Thigh|Leg/.test(bone) ? [16 * i] : [])
    let moving = 0
    for (let frame = start + stride; frame < end; frame += stride) {
      const pose = values.subarray(frame, frame + stride)
      for (const i of lowerBody) assert.deepEqual(pose.subarray(i, i + 16), first.subarray(i, i + 16), name)
      if (pose.some((value, axis) => Math.abs(value - first[axis]) > .03)) moving++
    }
    assert.ok(moving > 30, `${name} has sustained motion`)
    signatures.add(bytes.subarray(start * 4, (end + stride) * 4).toString('base64'))
  }
  assert.equal(signatures.size, staffWork.clips.length)
})

test('a standalone scanner places its guard at an exposed conveyor end when possible', () => {
  const module = equipment('scanner', 'xray-scanner', 0, 0)
  for (const [walkableRow, x, task] of [
    [rectangle(-1, 3, 1, 1), 2.5, 'scanner'],
    [[tile(0, 1)], .5, 'scanner'],
    [[tile(1, 1)], 1.5, 'detector'],
  ]) {
    const data = station([...rectangle(0, 2, 0, 0), ...walkableRow], [module])
    const [guard] = stationStaff(data, buildGraph(data))
    assert.equal(guard.x, x)
    assert.equal(guard.task, task)
  }
})

test('workers need clear body space and support at the exact work position', () => {
  const cells = rectangle(-2, 8, -2, 4)
  const checkout = equipment('checkout', 'checkout', 0, 0, {}, { w: 1 })
  const booth = equipment('ticket', 'booth', 4, 0, { kind: 'ticket' }, { w: 1, h: 1 })
  const base = station(cells, [checkout, booth])
  const roster = data => stationStaff(data, buildGraph(data)).filter(post => post.role !== 'cleaner').map(post => post.id)
  assert.deepEqual(roster(base), ['checkout', 'ticket'])
  const wall = { ...tile(0, 1), z: -4 }
  assert.deepEqual(roster(station([...cells, wall], base.modules)), ['ticket'], 'a wall behind the register blocks its worker')
  const furniture = station(cells, [...base.modules, equipment('overlap', 'bin', 0, 1), equipment('bench', 'bench', 4, 0)])
  assert.deepEqual(roster(furniture), [], 'a bin blocks a register and an imported bench blocks the booth interior')
  assert.ok(staffChangedOnCosmeticEdit(base, station(cells, [...base.modules, equipment('overlap', 'bin', 0, 1)])))
  assert.deepEqual(roster(station(cells.filter(cell => cell.x !== 0 || cell.y !== 1), base.modules)), ['ticket'], 'a worker cannot float over a missing tile')
  const otherFloor = { ...wall, z: -9 }
  assert.deepEqual(roster(station([...cells, otherFloor], base.modules)), ['checkout', 'ticket'])
})

test('office rotations use reachable unblocked desks and leave the first desk after about 30 minutes', () => {
  const desks = [equipment('desk-a', 'desk', 1, 2), equipment('desk-b', 'desk', 4, 2), equipment('desk-c', 'desk', 6, 2)]
  const cells = rectangle(0, 6, 0, 3, { room: 'office' })
  const data = station([...cells, { ...tile(2, 1), z: -4 }], desks)
  const graph = buildGraph(data)
  const [employee] = stationStaff(data, graph)
  assert.equal(employee.id, 'desk-b')
  const deskStops = employee.patrol.filter(point => point.task === 'office')
  assert.deepEqual(deskStops.map(point => point.x), [4.5, 6.5, 1.5])
  assert.ok(employee.patrol.filter(point => !Number.isFinite(point.yaw)).every(point => graph.nodeIndex.has(cellKey(point.x - .5, point.y - .5, point.z - 1))))
  const view = new StationStaffView(staffContext()), route = new Float32Array(60)
  try {
    view.setRoster([employee])
    view.render(OFFICE_SHIFT_SECONDS - 61, true, null)
    const first = view.inspect(employee.id, route)
    assert.equal(first.point.x, 4.5)
    assert.equal(route[first.count - 3], 6.5, 'the preview ends at the next desk while the clerk works')
    view.render(OFFICE_SHIFT_SECONDS + 10, true, null)
    assert.equal(view.inspect(employee.id, route).point.x, 6.5)
    assert.equal(view.inspect(employee.id, route).point.x, route[0], 'the preview starts at the current employee')
  } finally { view.dispose() }
  const blocked = station([...data.cells, { ...tile(4, 2), z: -4 }], desks)
  const replacement = stationStaff(blocked, buildGraph(blocked)).find(post => post.role === 'office')
  assert.notEqual(replacement.id, 'desk-b')
  assert.ok(!replacement.patrol?.some(point => point.task === 'office' && point.x === 4.5))
})

test('a mechanic patrols the equipment zone, works at cabinets and follows the staff door crossing', () => {
  const data = station([
    ...rectangle(0, 1, -3, 2, { zone: 'restricted' }),
    ...rectangle(0, 1, -5, -4, { zone: 'unpaid' }),
  ], [
    equipment('cabinet', 'electrical-cabinet', 0, 2),
    equipment('door', 'door', 0, 0, { variant: 'steel-2' }, { w: 2 }),
  ])
  const graph = buildGraph(data)
  const [mechanic, ...others] = stationStaff(data, graph)
  assert.equal(others.length, 0, 'the door connects the two halves for mechanics')
  assert.equal(mechanic.role, 'mechanic')
  assert.deepEqual(mechanic.patrol.flatMap(p => p.task ? [p.task] : []), ['cabinet', 'inspection'])
  assert.equal(mechanic.patrol.filter(point => point.doorKey === 'door').length, 2)
  const view = new StationStaffView(staffContext()), route = new Float32Array(60)
  try {
    view.setRoster([mechanic])
    const visited = new Set(), crossings = []
    for (let second = 0; second < 55; second += .25) {
      view.render(second, true, null)
      const { point } = view.inspect(mechanic.id, route)
      visited.add(Math.floor(point.y))
      if (view.openDoors.has('door')) crossings.push(second)
    }
    assert.ok(visited.has(-3) && visited.has(1), 'both ends of the zone are visited')
    assert.ok(crossings.length > 0 && crossings.length < 50, 'doors open only during an occasional crossing')
  } finally { view.dispose() }
})

test('mechanics tie to accessible machines, skip empty equipment zones, and stay clear of tracks, tunnels, and bridges', () => {
  // 1. Empty restricted zone spawns no mechanic even when connected to the station.
  const emptyZone = station([
    ...rectangle(0, 4, 0, 2, { zone: 'unpaid' }),
    ...rectangle(0, 4, 3, 6, { zone: 'restricted' }),
  ], [])
  assert.equal(stationStaff(emptyZone, buildGraph(emptyZone)).filter(p => p.role === 'mechanic').length, 0)

  // 2. A machine in a sealed room (walled off from station zones) spawns no mechanic,
  //    while adding a staff door or opening a direct passage enables it (even without a restricted zone).
  const roomFloor = [
    ...rectangle(0, 5, 0, 2, { zone: 'unpaid' }),
    ...rectangle(0, 5, 3, 7),
  ]
  const fullWall = Array.from({ length: 6 }, (_, x) => ({ ...tile(x, 3), z: -4 }))
  const sealed = station([...roomFloor, ...fullWall], [equipment('cab-1', 'electrical-cabinet', 1, 6)])
  assert.equal(stationStaff(sealed, buildGraph(sealed)).filter(p => p.role === 'mechanic').length, 0, 'sealed room has no mechanic')

  const wallWithDoorGap = fullWall.filter(c => c.x !== 2)
  const viaDoor = station([...roomFloor, ...wallWithDoorGap], [
    equipment('cab-1', 'electrical-cabinet', 1, 6),
    equipment('entry-door', 'door', 2, 3, { variant: 'steel-1' }, { w: 1 }),
  ])
  const doorMechs = stationStaff(viaDoor, buildGraph(viaDoor)).filter(p => p.role === 'mechanic')
  assert.equal(doorMechs.length, 1, 'door access to station zone enables the mechanic')
  assert.equal(doorMechs[0].id, 'cab-1')

  const directPassage = station([...roomFloor, ...wallWithDoorGap], [
    equipment('ac-1', 'ac-unit', 1, 6),
  ])
  const passageMechs = stationStaff(directPassage, buildGraph(directPassage)).filter(p => p.role === 'mechanic')
  assert.equal(passageMechs.length, 1, 'direct passage without a door also enables the mechanic for ac-unit')
  assert.equal(passageMechs[0].id, 'ac-1')

  // 3. Machines near platform tracks, tunnels, or bridges never spawn mechanics.
  for (const [label, cfg] of [
    ['platform track', { line: 'L1', dir: 1 }],
    ['tunnel', { line: 'L1', dir: 1, tunnel: true }],
    ['bridge', { line: 'L1', dir: 1, bridge: true }],
  ]) {
    const nearRail = station([
      ...rectangle(0, 10, 0, 8, { zone: 'unpaid' }),
      ...rectangle(0, 10, 9, 12, { zone: 'restricted' }),
    ], [
      { id: 'trk', type: 'track', x: 0, y: 12, z: -5, w: 10, d: 3, rot: 0, cfg },
      equipment('cab-near', 'electrical-cabinet', 2, 10),
    ])
    const mechs = stationStaff(nearRail, buildGraph(nearRail)).filter(p => p.role === 'mechanic')
    assert.equal(mechs.length, 0, `no mechanic near ${label}`)
  }
})

test('work follows the simulation clock, freezes on pause and keeps the phase across detail changes', () => {
  const ctx = staffContext()
  const point = { x: 1.5, y: 2.5, z: -4, yaw: 0 }
  const staff = new StationStaffView(ctx)
  staff.setRoster([
    { ...point, id: 'west-desk', role: 'office', task: 'office', seated: true },
    { ...point, x: 2.5, id: 'east-desk', role: 'office', task: 'office', seated: true },
    { ...point, id: 'cleaner', role: 'cleaner', patrol: [{ ...point, serviceWalk: .57 }, { ...point, x: 3.5 }] },
  ])
  const driver = trainDriver(new Vector3(4, 3, -4), true, 'express')
  const position = (mesh, slot = 0) => {
    const matrix = new Matrix4()
    mesh.getMatrixAt(slot, matrix)
    return new Vector3().setFromMatrixPosition(matrix).toArray().map(value => Math.round(value * 100) / 100)
  }
  try {
    staff.render(.4, true, null)
    const office = ctx.scene.getObjectByName('station-staff-office')
    const cleaner = ctx.scene.getObjectByName('station-staff-cleaner')
    const phases = office.geometry.getAttribute('passengerActivity')
    assert.equal(phases.getX(0), staffWorkAction('office'))
    assert.notEqual(phases.getY(0), phases.getY(1), 'two clerks start at different points in the cycle')
    const matrixVersion = office.instanceMatrix.version
    assert.equal(cleaner.geometry.getAttribute('passengerActivity').getX(0), 0, 'cleaner walks up to the bin')
    staff.render(2, true, null)
    assert.equal(cleaner.geometry.getAttribute('passengerActivity').getX(0), staffWorkAction('bin'))
    assert.equal(cleaner.geometry.getAttribute('passengerActivity').getY(0), 2)
    assert.deepEqual(position(cleaner), [2.07, 2.5, -4], 'feet stay at the working position while wiping')
    assert.equal(readUniforms(office.material).staffWorkTime.value, 2)
    assert.equal(office.instanceMatrix.version, matrixVersion, 'stationary posts keep their instance buffer')
    staff.render(4, false, null)
    assert.equal(readUniforms(office.material).staffWorkTime.value, 2)
    assert.deepEqual(position(cleaner), [2.07, 2.5, -4])
    ctx.graphicsQuality = 'low'
    staff.render(4, false, null)
    const reduced = ctx.scene.children.find(mesh => mesh.name === office.name && mesh.count === 2)
    assert.equal(readUniforms(reduced.material).staffWorkTime.value, 2)
    assert.deepEqual(reduced.geometry.getAttribute('passengerActivity').array, phases.array)
    staff.setVisible(false)
    staff.render(4, true, null)
    staff.setVisible(true)
    staff.render(4, false, null)
    assert.equal(readUniforms(reduced.material).staffWorkTime.value, 4, 'a hidden shift catches up when shown again')
    assert.equal(driver.geometry.getAttribute('passengerActivity').getX(0), staffWorkAction('expressDriver'))
    setStaffWorkTime(driver.material, 2)
    assert.equal(readUniforms(driver.material).staffWorkTime.value, 2)
    assert.deepEqual(position(driver), [4, 3, -4], 'the driver stays on the leading cab seat anchor')
  } finally {
    staff.dispose()
    driver.material.dispose()
    driver.geometry.dispose()
    driver.dispose()
  }
})

test('cleaners take walkable loops around walls with a maximum of twenty bins apiece', () => {
  const cells = rectangle(0, 46, 0, 4)
  // One wall separates the two rows except for a passage at x = 0.
  for (let x = 1; x < 47; x++) cells.push({ ...tile(x, 2), z: -4 })
  const modules = Array.from({ length: 21 }, (_, i) =>
    equipment('bin-' + i, 'bin', 2 + 2 * i, i % 2 ? 0 : 4, {}, { rot: i % 2 ? 2 : 0 }))
  const data = station(cells, modules)
  const graph = buildGraph(data)
  const cleaners = stationStaff(data, graph).filter(post => post.role === 'cleaner')
  assert.equal(cleaners.length, 2, 'the twenty-first bin adds a second shift')
  const stopCounts = cleaners.map(post => post.patrol.filter(point => Number.isFinite(point.yaw)).length)
  assert.deepEqual(stopCounts, [20, 1])
  assert.ok(cleaners.flatMap(post => post.patrol).filter(point => Number.isFinite(point.yaw))
    .every(point => point.serviceWalk > 0 && point.serviceWalk < .7), 'service steps stop short of the actual inset rim')
  for (const { patrol } of cleaners) {
    const nodes = patrol.map(p => graph.nodeIndex.get(cellKey(p.x - .5, p.y - .5, p.z - 1)))
    assert.ok(nodes.every(n => n !== undefined), 'every waypoint stands on the walk graph')
    if (nodes.length === 1) continue
    for (let i = 0; i < nodes.length; i++) {
      const node = nodes[i], next = nodes[(i + 1) % nodes.length]
      assert.ok(graph.adjTo.subarray(graph.adjStart[node], graph.adjStart[node + 1])
        .some((to, edge) => to === next && graph.adjKind[graph.adjStart[node] + edge] === EDGE_KIND.walk),
      'consecutive waypoints must share a real walk edge, including the way back to the first bin')
    }
  }
})

test('all standing door rotations and leaf counts block passenger routes and shoves on their own floor', () => {
  const needs = { stepFree: false, luggage: false }
  for (const rot of [0, 1, 2, 3]) for (const w of [1, 2]) {
    const cells = rectangle(0, w - 1, -2, 1).map(({ x, y }) => tile(...rotateLocal(rot, x, y)))
    const floorBelow = cells.map(cell => ({ ...cell, z: -10 }))
    const module = equipment('staff-door', 'door', 0, 0, { variant: `glass-${w}` }, { w, rot })
    const data = station([...cells, ...floorBelow], [module])
    const world = new World(data), graph = world.graph
    const [x, y] = rotateLocal(rot, 0, -1)
    const from = graph.nodeIndex.get(cellKey(x, y, -5)), to = graph.nodeIndex.get(cellKey(0, 0, -5))
    assert.equal(new PathFinder(graph).search(from, to, needs), null)
    assert.equal(new SparseTopology(graph, 1).canReach(from, to, false), false)
    assert.deepEqual(graph.staffDoorLinks.get(from), [{ to, key: 'staff-door' }])
    assert.deepEqual(graph.staffDoorLinks.get(to), [{ to: from, key: 'staff-door' }])
    const agent = { x: x + .5, y: y + .5, z: -4, server: -1 }
    world.tryMove(agent, .5, .5, true)
    assert.deepEqual([agent.x, agent.y], [x + .5, y + .5], 'crowd pressure cannot push through')
    assert.equal(clearWalkSegment(graph, x + .5, y + .5, .5, .5, -9), true)
    const removed = buildGraph(station(cells, []))
    assert.equal(clearWalkSegment(removed, x + .5, y + .5, .5, .5, -4), true)
  }
})

test('public wayfinding takes the open aisle and can still enter a restroom', () => {
  const needs = { stepFree: false, luggage: false }
  const data = station(rectangle(0, 3, 0, 4), [equipment('door', 'door', 1, 2, { variant: 'steel-2' }, { w: 2 })])
  const graph = buildGraph(data)
  const from = graph.nodeIndex.get(cellKey(1, 1, -5)), to = graph.nodeIndex.get(cellKey(1, 2, -5))
  const route = new PathFinder(graph).search(from, to, needs)
  assert.ok(route.some(node => graph.nodeX[node] === .5), 'the route detours through the open bay')
  assert.equal(clearWalkSegment(graph, .5, 1.5, 1.5, 2.5, -4), false, 'no diagonal shortcut across the threshold')
  for (const kind of ['office', 'toilet', 'store']) {
    const room = equipment('room', 'shop', 0, 2, { kind, door: [[1, 2]] }, { w: 3, h: 3 })
    const built = buildGraph(station(rectangle(1, 1, 0, 4), [room]))
    const entry = built.nodeIndex.get(cellKey(1, 1, -5))
    assert.equal(clearWalkSegment(built, 1.5, 1.5, 1.5, 2.5, -4), kind !== 'office')
    assert.equal(built.staffDoorLinks.get(entry)?.[0]?.key, kind === 'office' ? 'room:s:1' : undefined)
  }
  const restroomDoor = { x: 1.5, y: 2, nx: 0, ny: 1, width: 1 }
  assert.equal(approachesPublicDoor(restroomDoor, .5, 1.5, 1.5, 1.5), false, 'passers-by do not open it')
  assert.equal(approachesPublicDoor(restroomDoor, 1.5, 1.5, 1.5, 1.9), true, 'an incoming visitor starts the swing')
  assert.equal(approachesPublicDoor(restroomDoor, 1.5, 2.3, 1.5, 1.9), true, 'an exiting visitor opens it too')
  assert.equal(approachesPublicDoor(restroomDoor, 2.5, 1.5, 2.5, 1.9), false, 'walking at the adjacent wall does not open it')
})

test('only the cleaner scheduled to cross requests its staff door, including while hidden', () => {
  const data = station(rectangle(0, 0, -3, 3), [
    equipment('door', 'door', 0, 0, { variant: 'steel-1' }, { w: 1 }),
    equipment('south-bin', 'bin', 0, -3), equipment('north-bin', 'bin', 0, 3),
  ])
  const posts = stationStaff(data, buildGraph(data))
  const [cleaner] = posts
  assert.equal(cleaner.patrol.filter(point => point.doorKey === 'door').length, 2, 'the patrol crosses in both directions')
  const ctx = staffContext(), staff = new StationStaffView(ctx)
  try {
    staff.setRoster(posts)
    staff.render(.5, true, null)
    assert.equal(staff.openDoors.size, 0, 'the cleaner is still at the bin')
    const mesh = ctx.scene.getObjectByName('station-staff-cleaner')
    staff.render(6.2, true, null)
    assert.deepEqual([...staff.openDoors], ['door'])
    assert.equal(mesh.geometry.getAttribute('passengerActivity').getX(0), staffWorkAction('door'))
    staff.setVisible(false)
    staff.render(7.1, true, null)
    assert.deepEqual([...staff.openDoors], ['door'], 'the leaf stays open for the crossing')
    staff.render(8, false, null)
    assert.deepEqual([...staff.openDoors], ['door'], 'pause freezes the crossing')
    staff.render(8, true, null)
    assert.equal(staff.openDoors.size, 0, 'the door closes once the cleaner has passed')
  } finally { staff.dispose() }
})
