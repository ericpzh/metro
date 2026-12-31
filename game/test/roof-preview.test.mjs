import test from 'node:test'
import assert from 'node:assert/strict'
import * as THREE from 'three'
import { createModule } from '../src/build/model.ts'
import { checkModulePlacements } from '../src/build/validation.ts'
import { equipmentReason, flatRoofFloorZ, outdoorSurfaceLift } from '../src/sim/placement.ts'
import { placementSurface } from '../src/app/tools/placementSurface.ts'
import { RoofModel } from '../src/render/models/pieces/RoofModel.ts'
import { instanceRoofPreview } from '../src/render/roofPreview.ts'
import { disposeObject } from '../src/render/models.ts'
import { GhostSystem } from '../src/render/scene/systems/GhostSystem.ts'
import { SceneContextData } from '../src/render/scene/systems/SceneSystem.ts'
import { rampFillKeys } from '../src/sim/openings.ts'
import { packKey } from '../src/sim/types.ts'
import { meshChunk } from '../src/render/chunkMesher.ts'
import { emptyStation } from '../src/data/reference-station.ts'

test('the real ghost system batches compatible roofs, preserves mixed roofs, and disposes on cancellation', () => {
  const material = new THREE.MeshStandardMaterial()
  const ctx = new SceneContextData(new THREE.Scene(), { finish: () => material, owns: () => true }, { steel: material }, null)
  ctx.stationData = emptyStation()
  const ghost = new GhostSystem(ctx)
  ghost.clocks = { previewRigs: [] }
  ghost.plates = { ownsTexture: () => false }
  const first = createModule('roof', 0, 0, 0, 'first')
  const second = { ...first, x: 1, id: 'second' }
  ghost.setModulePreview(first)
  assert.equal(ghost.previewGroup.children[0].children[0].isInstancedMesh, true, 'hover prepares the same shader path as the drag')
  const hoverMaterial = ghost.previewGroup.children[0].children[0].material
  let materialReleased = 0
  hoverMaterial.addEventListener('dispose', () => materialReleased++)
  ghost.setModulePreview([first, second])
  assert.equal(ghost.previewGroup.children.length, 1)
  const mesh = ghost.previewGroup.children[0].children[0]
  assert.equal(mesh.isInstancedMesh, true)
  assert.equal(mesh.count, 2)
  assert.equal(mesh.material, hoverMaterial, 'movement keeps the shader owner from the hover')
  let released = 0
  mesh.addEventListener('dispose', () => released++)
  ghost.setModulePreview([first, second])
  assert.equal(released, 0, 'an unchanged preview retains its instance buffer')
  ghost.setModulePreview([first, { ...second, cfg: { ...second.cfg, plateSnap: 'lower' } }])
  assert.equal(released, 1)
  assert.equal(ghost.previewGroup.children.length, 2, 'different roof shapes keep their exact independent models')
  ghost.clearModulePreview()
  assert.equal(ghost.previewGroup.visible, false)
  assert.equal(ghost.previewGroup.children.length, 0)
  assert.equal(materialReleased, 0, 'cancellation retains the bounded material cache')
  ghost.dispose()
  assert.equal(materialReleased, 1, 'scene teardown releases the cached shader owner')
  material.dispose()
})

test('roof preview instances preserve every variant and rotation with one geometry per model part', () => {
  const material = new THREE.MeshStandardMaterial()
  const builder = new RoofModel({ mats: { steel: material }, finish: () => material })
  try {
    for (const type of ['roof', 'roof-shell', 'roof-truss', 'roof-tapered', 'roof-canopy', 'roof-vault', 'roof-wave', 'roof-solar']) {
      for (const rot of [0, 1, 2, 3]) {
        const first = createModule(type, -4, 3, 5, 'first', rot, 8)
        const second = { ...first, id: 'second', x: 12, y: -7, z: 10 }
        const source = builder.build(first)
        const expected = builder.build(second)
        source.updateMatrixWorld(true); expected.updateMatrixWorld(true)
        const meshes = [], expectedMeshes = []
        source.traverse(o => { if (o.isMesh) meshes.push(o) })
        expected.traverse(o => { if (o.isMesh) expectedMeshes.push(o) })
        const instances = instanceRoofPreview(source, [first, second])
        assert.equal(instances.children.length, meshes.length * 2, type)
        for (let i = 0; i < meshes.length; i++) {
          const mesh = instances.children[i * 2 + 1], matrix = new THREE.Matrix4()
          assert.equal(mesh.count, 1)
          assert.equal(mesh.geometry, meshes[i].geometry, 'geometry is transferred once, not cloned per tile')
          mesh.getMatrixAt(0, matrix)
          for (let j = 0; j < 16; j++) assert.ok(Math.abs(matrix.elements[j] - expectedMeshes[i].matrixWorld.elements[j]) < 1e-5, `${type}/${rot} matrix ${j}`)
        }
        let buffers = 0
        for (const mesh of instances.children) mesh.addEventListener('dispose', () => buffers++)
        disposeObject(instances)
        assert.equal(buffers, meshes.length * 2, 'instance buffers are disposed once')
        disposeObject(expected)
      }
    }
  } finally { material.dispose() }
})

test('10,000 thin roof tiles use bounded spatial draws with all tiles retained', () => {
  const material = new THREE.MeshStandardMaterial()
  const first = createModule('roof', 0, 0, 0, 'roof')
  const source = new RoofModel({ finish: () => material }).build(first)
  const modules = Array.from({ length: 10_000 }, (_, i) => ({ ...first, id: `roof-${i}`, x: i % 100, y: Math.floor(i / 100) }))
  const preview = instanceRoofPreview(source, modules)
  assert.ok(preview.children.length <= 64)
  assert.equal(preview.children.reduce((sum, mesh) => sum + mesh.count, 0), 10_000)
  assert.equal(new Set(preview.children.map(mesh => mesh.geometry)).size, 1)
  const matrix = new THREE.Matrix4()
  const last = preview.children.at(-1)
  last.getMatrixAt(last.count - 1, matrix)
  assert.ok(matrix.elements[12] > 98 && matrix.elements[13] > 98)
  let geometryDisposals = 0, buffers = 0
  preview.children[0].geometry.addEventListener('dispose', () => geometryDisposals++)
  for (const mesh of preview.children) mesh.addEventListener('dispose', () => buffers++)
  disposeObject(preview)
  assert.equal(geometryDisposals, 1, 'spatial buckets share a single geometry owner')
  assert.equal(buffers, preview.children.length, 'every spatial instance buffer is released')
  material.dispose()
})


test('sparse block ghosts visit candidates, preserve exact mesher output and restore station occupancy', () => {
  class CountedSet extends Set {
    reads = 0
    has(key) { this.reads++; return super.has(key) }
  }
  const cells = Array.from({ length: 32 }, (_, i) => [-257 + i * 16, -17, 1])
  const solid = new CountedSet([packKey(-258, -17, 1)])
  const initial = [...solid]
  const sys = new GhostSystem({ scene: new THREE.Scene(), solid, slopeCuts: new Map(), finishes: new Map() })
  sys.setGhost([...cells, cells[0]], 'add')
  assert.ok(solid.reads < 6000, '32 sparse candidates must not scan 8,192 chunk cells: ' + solid.reads)
  assert.deepEqual([...solid], initial, 'temporary occupancy is removed after meshing')
  const expectedSolid = new Set([...initial, ...cells.map(c => packKey(...c))])
  const emit = new Set(cells.map(c => packKey(...c)))
  const expected = cells.flatMap(([x,y,z]) => meshChunk(expectedSolid, new Map(), Math.floor(x/16)*16, Math.floor(y/16)*16, z, z, emit).parts)
  assert.equal(sys.ghostGroup.children.length, expected.length)
  for (let i = 0; i < expected.length; i++) {
    const geo = sys.ghostGroup.children[i].geometry
    assert.deepEqual(geo.getAttribute('position').array, expected[i].positions)
    assert.deepEqual(geo.getAttribute('normal').array, expected[i].normals)
    assert.deepEqual(geo.getIndex().array, expected[i].indices)
  }
  sys.clearShapeGhost()
})


test('candidate-only ghost meshing retains ramp filling above pending cells exactly once', () => {
  const solid = new Set(), finishes = new Map()
  const cuts = new Map([[packKey(-1, 0, 2), { axis: 'x', lo: .2, hi: .8 }]])
  const sys = new GhostSystem({ scene: new THREE.Scene(), solid, slopeCuts: cuts, finishes })
  sys.setGhost([[-1, 0, 1], [-1, 0, 1]], 'add')
  assert.equal(solid.size, 0)
  const pending = new Set([packKey(-1, 0, 1)]), fills = rampFillKeys(pending, cuts)
  const emit = new Set([...pending, ...fills])
  const expected = [1, 2].flatMap(z => meshChunk(pending, finishes, -16, 0, z, z, emit, undefined, undefined, undefined, cuts, fills).parts)
  assert.equal(sys.ghostGroup.children.length, expected.length)
  for (let i = 0; i < expected.length; i++) {
    const geo = sys.ghostGroup.children[i].geometry
    assert.deepEqual(geo.getAttribute('position').array, expected[i].positions)
    assert.deepEqual(geo.getIndex().array, expected[i].indices)
  }
  sys.clearShapeGhost()
})

test('thin roof batch validation matches per-tile equipmentReason and preview skips soffit hardware', () => {
  const station = emptyStation()
  station.cells = [{ x: 2, y: 2, z: 1, fill: 'solid' }]
  const bench = createModule('bench', 3, 2, 0, 'bench-1')
  station.modules = [bench]
  const candidates = []
  for (let x = 0; x < 6; x++) {
    for (let y = 0; y < 6; y++) {
      const m = { ...createModule('roof', x, y, 1, `r-${x}-${y}`), cfg: { plateSnap: 'lower' } }
      candidates.push({ id: m.id, module: m, layer: true })
    }
  }
  const batch = checkModulePlacements(station, candidates)
  for (const { id, module } of candidates) {
    const expected = equipmentReason(station.cells, station.modules, module, true)
    assert.equal(batch.refused.get(id) ?? '', expected, `tile ${id}`)
  }
  assert.equal(batch.refused.get('r-2-2'), 'occupied', 'solid block refuses thin roof')
  assert.equal(batch.refused.get('r-3-2'), 'occupied', 'overlapping module refuses thin roof')
  assert.ok(batch.colliderIds.includes('bench-1'), 'overlapping module is named as collider')

  const material = new THREE.MeshStandardMaterial()
  const preview = new RoofModel({ detail: 'high', preview: true, mats: { steel: material }, finish: () => material })
    .build({ ...createModule('roof', 0, 0, 0, 'r0'), cfg: { plateSnap: 'lower' } })
  let meshes = 0, tris = 0
  preview.traverse(o => {
    if (o.isMesh) {
      meshes++
      tris += (o.geometry.index ? o.geometry.index.count : o.geometry.attributes.position.count) / 3
    }
  })
  assert.equal(meshes, 1, 'thin roof preview emits only the flat slab mesh')
  assert.equal(tris, 12, 'thin roof preview emits 12 triangles per tile')
  disposeObject(preview)
  material.dispose()
})

test('equipment and outdoor surfaces can be placed on top of flat thin roofs like ground', () => {
  const station = emptyStation()
  station.cells = []
  const roofs = []
  // 4x4 grid of upper thin roofs at z = 5 (top at z = 6.0)
  for (let x = 0; x < 4; x++) {
    for (let y = 0; y < 4; y++) {
      roofs.push({ ...createModule('roof', x, y, 5, `ru-${x}-${y}`), cfg: { plateSnap: 'upper' } })
    }
  }
  // 4x4 grid of lower thin roofs at z = 6 (top at z = 6.25 -> floorZ = 5, lift = 0.25)
  for (let x = 10; x < 14; x++) {
    for (let y = 0; y < 4; y++) {
      roofs.push({ ...createModule('roof', x, y, 6, `rl-${x}-${y}`), cfg: { plateSnap: 'lower' } })
    }
  }
  // 4x4 grid of default high thin roofs at z = 0 (top at z = 6.25 -> floorZ = 5, lift = 0.25)
  for (let x = 20; x < 24; x++) {
    for (let y = 0; y < 4; y++) {
      roofs.push({ ...createModule('roof', x, y, 0, `rd-${x}-${y}`), cfg: {} })
    }
  }
  station.modules = roofs

  const acUpper = createModule('ac-unit', 1, 1, 5, 'ac-upper')
  assert.equal(equipmentReason(station.cells, station.modules, acUpper), '', 'chiller stands on upper thin roof')
  assert.equal(outdoorSurfaceLift(station.modules, acUpper), 0, 'upper thin roof needs zero lift')

  const sidewalkUpper = createModule('sidewalk', 0, 0, 5, 'sw-upper')
  assert.equal(equipmentReason(station.cells, station.modules, sidewalkUpper), '', 'sidewalk lays on upper thin roof')

  const acLower = createModule('ac-unit', 11, 1, 5, 'ac-lower')
  assert.equal(equipmentReason(station.cells, station.modules, acLower), '', 'chiller stands on lower thin roof')
  assert.equal(outdoorSurfaceLift(station.modules, acLower), 0.25, 'lower thin roof lifts equipment by 0.25 m')

  const acDefault = createModule('ac-unit', 21, 1, 5, 'ac-default')
  assert.equal(equipmentReason(station.cells, station.modules, acDefault), '', 'chiller stands on default thin roof')
  assert.equal(outdoorSurfaceLift(station.modules, acDefault), 0.25, 'default thin roof lifts equipment by 0.25 m')

  const hitTop = placementSurface(station, 'ac-unit', {
    cell: [1, 1, 6], place: [1, 1, 6], solid: true, normal: [0, 0, 1], point: [1.5, 1.5, 6.0], moduleId: 'ru-1-1',
  })
  assert.deepEqual(hitTop?.cell, [1, 1, 5])
  assert.deepEqual(hitTop?.place, [1, 1, 6])
  assert.equal(flatRoofFloorZ(roofs[0]), 5)

  // Underside hit stays untouched so ceiling-hung fixtures still hang underneath
  const underside = { cell: [1, 1, 5], place: [1, 1, 4], solid: true, normal: [0, 0, -1], point: [1.5, 1.5, 5.75], moduleId: 'ru-1-1' }
  assert.equal(placementSurface(station, 'light', underside), underside)
})
