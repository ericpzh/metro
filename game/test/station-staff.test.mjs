import assert from 'node:assert/strict'
import test from 'node:test'
import { Scene } from 'three'
import { ghostMaterial } from '../src/render/materials.ts'
import { StationStaffView } from '../src/render/stationStaffView.ts'
import { staffUniformFor } from '../src/render/staffUniformCatalogue.ts'
import { setStaffUniformCity } from '../src/render/staffUniforms.ts'
import { CITY_STYLE_IDS } from '../src/sim/cityStyles.ts'
import { buildGraph, cellKey, EDGE_KIND } from '../src/sim/station.ts'
import { stationStaff } from '../src/sim/stationStaff.ts'

const tile = (x, y, metadata = {}) => ({ x, y, z: -5, fill: 'solid', ...metadata })
const equipment = (id, type, x, y, cfg = {}, more = {}) => ({ id, type, x, y, z: -5, cfg, ...more })
const rectangle = (x0, x1, y0, y1, metadata = {}) => {
  const tiles = []
  for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) tiles.push(tile(x, y, metadata))
  return tiles
}
const station = (cells, modules) => ({ name: 'Staff test', seed: 1, cells, modules, lines: [] })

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
  const ctx = {
    scene: new Scene(), stationData: { cityStyle: 'guangzhou' }, activeZ: -5, levelBase: 0,
    storeyHeight: 5, ghost: false, hideUI: false, cutaway: false, detailEnabled: true, graphicsQuality: 'high',
  }
  const staff = new StationStaffView(ctx)
  const readUniforms = material => {
    const shader = { uniforms: {}, vertexShader: '', fragmentShader: '' }
    material.onBeforeCompile(shader)
    return shader.uniforms
  }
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
    ...rectangle(0, 3, 8, 10, { zone: 'restricted' }),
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
  assert.deepEqual(role('store').map(({ x, y, yaw }) => [x, y, yaw]), [[5.8, 3, 0]])
  assert.deepEqual(role('office').map(post => post.id), ['west-1', 'west-5', 'east-0'])
  assert.ok(role('office').every(post => post.seated), 'office employees occupy chairs')
  assert.equal(role('mechanic').length, 2, 'each equipment area has one mechanic')
  assert.ok(role('mechanic').find(post => post.id === 'cabinet'), 'a cabinet gives the mechanic a specific post')
  assert.equal(role('cleaner').length, 0)
  const withoutCheckout = station(cells, modules.filter(m => m.type !== 'checkout'))
  assert.equal(stationStaff(withoutCheckout, buildGraph(withoutCheckout)).filter(post => post.role === 'store').length, 0)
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
