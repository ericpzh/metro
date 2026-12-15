import test from 'node:test'
import assert from 'node:assert/strict'
import * as THREE from 'three'
import { createModule, toState } from '../src/build/model.ts'
import { emptyStation } from '../src/data/reference-station.ts'
import { canopyPostRows, canopyPostCells, canopyBodyBoxes } from '../src/sim/structures.ts'
import { equipmentReason, moduleEnvelope, placementBlocked, moduleBlockedCells, equipmentBlockingCell } from '../src/sim/placement.ts'
import { moduleLevels } from '../src/render/scene/systems/SceneSystem.ts'
import { buildGraph } from '../src/sim/station.ts'
import { RoofModel } from '../src/render/models/pieces/RoofModel.ts'
import { withModelDetail } from '../src/render/models/tierGeometry.ts'
import { serialize, parse } from '../src/persistence/save.ts'
import { hangerRoofZ } from '../src/sim/hangers.ts'

const floor = []
for (let x = -15; x <= 15; x++) for (let y = -15; y <= 15; y++) floor.push({ x, y, z: 0, fill: 'solid' })

for (const width of [4, 8, 12]) for (const rot of [0, 1, 2, 3]) test(`canopy ${width} m rotation ${rot}: two round column rows, grounded bounds, painted shell and all 3 LODs`, () => {
  const mod = createModule('roof-canopy', 0, 0, 0, 'canopy', rot, width)
  const steel = new THREE.MeshStandardMaterial(), finish = new THREE.MeshStandardMaterial()
  const build = detail => withModelDetail(detail, () => new RoofModel({ mats: { steel }, finish: () => finish }).build(mod))
  const root = build('high')
  const balanced = build('balanced')
  const low = build('low')
  const bounds = new THREE.Box3().setFromObject(root), envelope = moduleEnvelope(mod)
  const shellBounds = new THREE.Box3()
  for (const p of root.children.filter(c => c.material === finish)) shellBounds.expandByObject(p)
  assert.ok(Math.abs(bounds.min.z - 1) < 1e-6, 'columns stand on the floor top')
  assert.ok(Math.abs(shellBounds.max.z - 6) < 1e-6, 'pitched shell ridge is five metres above the floor')
  assert.ok(bounds.max.z >= 6 - 1e-6 && bounds.max.z <= 6.015, 'standing-seam hardware stays tight against the five-metre ridge')
  assert.equal(envelope.z0, 1); assert.equal(envelope.z1, 6)
  assert.deepEqual(moduleLevels(mod), [0, 5], 'columns and ridge remain visible on their intersected storeys')
  const posts = root.children.filter(p => p.name === 'canopy-post')
  assert.equal(posts.length, 8)
  assert.deepEqual([...new Set(posts.map(p => p.position.y))], [...canopyPostRows(width)])
  assert.equal(canopyPostRows(width)[0] + canopyPostRows(width)[1], width - 1, 'two rows are symmetric about the ridge')
  assert.equal(root.children.filter(p => p.material === finish).length, 2, 'only the two unchanged pitched sheets are painted')
  assert.ok(root.children.every(p => p.name !== 'roof-bottom-chord'), 'no ground rail')
  assert.ok(root.children.every(p => p.name === 'canopy-post' || p.name === 'roof-purlin' || p.name.startsWith('roof-canopy-hardware') || p.material === finish), 'no diagonal braces')
  const balancedPosts = balanced.children.filter(p => p.name === 'canopy-post')
  const lowPosts = low.children.filter(p => p.name === 'canopy-post')
  assert.equal(balancedPosts.length, 8)
  assert.equal(lowPosts.length, 8)
  posts.forEach(p => {
    assert.equal(p.geometry.parameters.radialSegments, 24)
    assert.equal(p.userData.lowDetailGeometry, undefined)
  })
  balancedPosts.forEach(p => assert.equal(p.geometry.parameters.radialSegments, 12))
  lowPosts.forEach(p => {
    assert.equal(p.geometry.parameters.radialSegments, 3)
    assert.equal(p.geometry.parameters.openEnded, true, 'Low posts use triangular tubes directly')
    assert.equal(p.userData.lowDetailGeometry, undefined)
  })
  const lowBounds = new THREE.Box3().setFromObject(low)
  assert.ok(Math.abs(lowBounds.min.z - 1) < 1e-6 && Math.abs(lowBounds.max.z - 6) < 1e-6)
  assert.ok(Math.abs(lowBounds.min.x - bounds.min.x) < 0.02 && Math.abs(lowBounds.max.x - bounds.max.x) < 0.02)
  assert.ok(Math.abs(lowBounds.min.y - bounds.min.y) < 0.02 && Math.abs(lowBounds.max.y - bounds.max.y) < 0.02)
  // A five-metre document stamps its grid onto every module on the way in, so the
  // reload is compared with the module as the load path holds it, not the literal.
  const data = { ...toState(emptyStation()), modules: [mod] }
  assert.deepEqual(parse(serialize(data)).state.modules, toState(data).modules)
})

test('canopy ground support, collisions and walking reserve columns while leaving the sheltered aisle open', () => {
  const mod = createModule('roof-canopy', 0, 0, 0, 'canopy', 0, 8)
  const [px, py] = canopyPostCells(mod)[0]
  assert.equal(equipmentReason(floor, [], mod, true), '')
  assert.equal(equipmentReason([], [], { ...mod, z: 4 }, true), 'floor')
  assert.equal(equipmentReason([], [], { ...mod, z: -4 }, true), 'exit-on-slab')
  const block = (x, y, z) => ({ x, y, z, fill: 'solid' })
  assert.equal(equipmentReason([...floor, block(1, 3, 1)], [], mod, true), '', 'ground under the canopy remains usable')
  assert.equal(equipmentReason([...floor, block(px, py, 1)], [], mod, true), 'occupied')
  assert.equal(equipmentReason([...floor, block(1, 3, 4)], [], mod, true), 'occupied')
  assert.equal(placementBlocked([mod], createModule('bin', 1, 3, 0, 'clear')), false)
  assert.equal(placementBlocked([mod], createModule('bin', px, py, 0, 'blocked')), true)
  assert.equal(moduleBlockedCells([mod], 1).has('1,3,1'), false)
  assert.equal(moduleBlockedCells([mod], 1).has(`${px},${py},1`), true)
  assert.deepEqual(equipmentBlockingCell([mod], 1, 3, 1), [])
  assert.equal(canopyBodyBoxes(mod).length, 9)
  const graph = buildGraph({ ...toState(emptyStation()), cells: floor, modules: [mod] })
  assert.equal(graph.nodeIndex.has('1,3,0'), true)
  assert.equal(graph.nodeIndex.has(`${px},${py},0`), false)
  const hanger = createModule('hanger-roof', 0, 3, 0, 'hanger')
  const height = hangerRoofZ(floor, [mod], hanger, 1, 3)
  assert.ok(height > 5 && height < 6, 'hangers read the lowered shell rather than the elevated roof')
})
