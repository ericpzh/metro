import test from 'node:test'
import assert from 'node:assert/strict'
import * as THREE from 'three'
import { readFileSync } from 'node:fs'
import { RenderDemand } from '../src/render/renderDemand.ts'
import { EquipmentBatches } from '../src/render/equipmentBatches.ts'
import { StaticInstances } from '../src/render/staticInstances.ts'
import { BATCH_SOURCE_LAYER } from '../src/render/batchGeometry.ts'
import { OutdoorSurfaceModel, outdoorSurfaceGeometry, outdoorSurfaceCoarseGeometry } from '../src/render/models/pieces/OutdoorSurfaceModel.ts'
import { TreeModel, unloadTreeGeometries } from '../src/render/models/pieces/TreeModel.ts'
import { withModelDetail } from '../src/render/models/tierGeometry.ts'
import { createModule } from '../src/build/model.ts'

function tiles(count, transparent = false) {
  const material = new THREE.MeshStandardMaterial({ vertexColors: true, transparent, opacity: transparent ? .35 : 1, depthWrite: !transparent })
  const modules = Array.from({ length: count }, (_, i) => createModule('sidewalk', i % 32, Math.floor(i / 32), 0, `tile-${i}`))
  const context = { data: { cells: [], modules }, mats: { outdoorSurface: material }, owned: [] }
  const roots = new THREE.Group()
  const add = module => {
    const root = new OutdoorSurfaceModel(context).build(module)
    Object.assign(root.userData, { moduleType: module.type, moduleId: module.id, levelZs: [0] })
    roots.add(root); return root
  }
  modules.forEach(add)
  return { roots, add, material }
}

for (const transparent of [false, true]) test(`static tiles retain chunk allocations and source picking (${transparent ? 'ghost' : 'opaque'})`, () => {
  const { roots, add } = tiles(1024, transparent)
  const batches = new EquipmentBatches()
  batches.sync(roots, 'first')
  assert.equal(batches.root.children.length, 4, '1024 tiles occupy four 16 m draw chunks')
  const originals = roots.children.map(root => root.children[0])
  for (const mesh of originals) assert.equal(mesh.layers.mask, 2 ** BATCH_SOURCE_LAYER)
  for (const mesh of batches.root.children) { assert.ok(mesh instanceof StaticInstances); assert.equal(mesh.count, 256) }
  const retained = batches.root.children.slice()
  batches.sync(roots, 'first')
  assert.deepEqual(batches.root.children, retained)
  const added = add(createModule('sidewalk', -1, 0, 0, 'new-chunk'))
  batches.sync(roots, 'append')
  assert.equal(batches.root.children.length, 5)
  assert.ok(retained.every(mesh => batches.root.children.includes(mesh)), 'an unrelated chunk creates no replacement buffers')
  roots.remove(added)
  batches.sync(roots, 'delete')
  assert.deepEqual(batches.root.children, retained)
  batches.setHiddenModule(roots.children[0])
  assert.equal(batches.root.children.filter(mesh => !mesh.visible).length, 1, 'pickup masks its chunk only')
  assert.equal(originals[0].layers.mask, 1, 'original picking/drawing geometry remains available during pickup')
  batches.setHiddenModule(null)
  const ray = new THREE.Raycaster(new THREE.Vector3(.5, .5, 10), new THREE.Vector3(0, 0, -1))
  ray.layers.set(BATCH_SOURCE_LAYER)
  assert.ok(ray.intersectObject(roots.children[0], true).length, 'original tile geometry remains ray-pickable')
  roots.remove(roots.children[0])
  batches.sync(roots, 'local-delete')
  assert.equal(retained.filter(mesh => batches.root.children.includes(mesh)).length, 3, 'deleting a tile replaces its chunk and retains the other three')
  assert.ok(batches.root.children.some(mesh => mesh.count === 255), 'the remaining tiles still draw in the edited chunk')
  batches.clear()
  originals.forEach(mesh => assert.equal(mesh.layers.mask, 1))
})

test('single-tier static batches keep active-tier geometry, preserve bounds, and dispose once without touching shared sources', () => {
  const { roots } = tiles(2)
  const batches = new EquipmentBatches()
  batches.sync(roots, 'first')
  const instance = batches.root.children[0], geometry = instance.geometry
  let sourceDisposal = 0
  roots.children[0].children[0].geometry.addEventListener('dispose', () => sourceDisposal++)
  const bounds = instance.boundingSphere.clone()
  const camera = new THREE.PerspectiveCamera(60, 1, .1, 5000)
  camera.position.set(0, 0, 1000); camera.updateMatrixWorld()
  assert.equal(batches.updateDetail(camera, 800), false)
  assert.equal(instance.geometry, geometry, 'single-tier static instances never swap geometry at distance')
  assert.deepEqual(instance.boundingSphere, bounds)
  const ortho = new THREE.OrthographicCamera(-100, 100, 100, -100, .1, 5000)
  ortho.position.z = 100; ortho.updateMatrixWorld()
  assert.equal(batches.updateDetail(ortho, 800), false)
  assert.equal(instance.geometry, geometry)
  let geoDisposal = 0, instanceDisposal = 0
  geometry.addEventListener('dispose', () => geoDisposal++)
  instance.addEventListener('dispose', () => instanceDisposal++)
  batches.clear(); batches.clear()
  assert.deepEqual([geoDisposal, instanceDisposal], [1, 1])
  assert.equal(sourceDisposal, 0, 'batch teardown never disposes shared source geometry')
  assert.equal(outdoorSurfaceGeometry('sidewalk').index.count, 396, 'shared source was not altered')
})

test('ghost instances sort back to front and keep settled matrix buffers untouched', () => {
  const geometry = new THREE.BoxGeometry(), material = new THREE.MeshBasicMaterial({ transparent: true })
  const matrices = [new THREE.Matrix4().makeTranslation(0, 0, -2), new THREE.Matrix4().makeTranslation(0, 0, -8)]
  const mesh = new StaticInstances(geometry, material, matrices)
  const camera = new THREE.PerspectiveCamera(); camera.updateMatrixWorld()
  mesh.updateDetail(camera, 800)
  const matrix = new THREE.Matrix4(); mesh.getMatrixAt(0, matrix)
  assert.equal(matrix.elements[14], -8)
  const version = mesh.instanceMatrix.version
  mesh.updateDetail(camera, 800)
  assert.equal(mesh.instanceMatrix.version, version)
  camera.rotation.y = Math.PI; camera.updateMatrixWorld()
  mesh.updateDetail(camera, 800)
  mesh.getMatrixAt(0, matrix); assert.equal(matrix.elements[14], -2)
  mesh.dispose(); geometry.dispose(); material.dispose()
})

test('coarse tile envelopes and independent 3-tier trees preserve authored geometry bounds', () => {
  for (const type of ['sidewalk', 'lawn']) {
    const detailed = outdoorSurfaceGeometry(type), coarse = outdoorSurfaceCoarseGeometry(type)
    detailed.computeBoundingBox(); coarse.computeBoundingBox()
    assert.ok(detailed.boundingBox.min.distanceTo(coarse.boundingBox.min) < 1e-6)
    assert.ok(detailed.boundingBox.max.distanceTo(coarse.boundingBox.max) < 1e-6)
  }
  const mod = createModule('tree', 0, 0, 0, 'tree')
  const buildTree = detail => withModelDetail(detail, () => new TreeModel({ mats: {}, owned: [], data: { modules: [], cells: [] }, detail }).build(mod))
  const high = buildTree('high')
  const balanced = buildTree('balanced')
  const low = buildTree('low')
  for (const root of [high, balanced, low]) {
    for (const mesh of root.children) {
      assert.equal(mesh.userData.staticDetailGeometry, undefined)
      assert.equal(mesh.userData.staticFarGeometry, undefined)
      assert.equal(mesh.userData.lowDetailGeometry, undefined)
      assert.equal(mesh.geometry.getAttribute('uv').count, mesh.geometry.getAttribute('position').count)
      assert.ok([...mesh.geometry.getAttribute('uv').array].every(v => Number.isFinite(v) && v >= 0 && v <= 1))
      for (const index of mesh.geometry.index.array) assert.ok(index < mesh.geometry.getAttribute('position').count)
    }
  }
  for (let i = 0; i < high.children.length; i++) {
    assert.ok(balanced.children[i].geometry.index.count < high.children[i].geometry.index.count * .6)
    assert.ok(low.children[i].geometry.index.count < balanced.children[i].geometry.index.count / 3)
  }
  const highCrown = high.children[1].geometry, balancedCrown = balanced.children[1].geometry, lowCrown = low.children[1].geometry
  highCrown.computeBoundingBox(); balancedCrown.computeBoundingBox(); lowCrown.computeBoundingBox()
  assert.deepEqual(balancedCrown.boundingBox, highCrown.boundingBox, 'keep the canopy extrema in every direction')
  assert.ok(lowCrown.boundingBox.min.distanceTo(highCrown.boundingBox.min) < 1e-6)
  assert.ok(lowCrown.boundingBox.max.distanceTo(highCrown.boundingBox.max) < 1e-6)
  const lowTriangles = low.children.reduce((sum, mesh) => sum + mesh.geometry.index.count / 3, 0)
  assert.ok(lowTriangles <= 400, `low tree triangle budget: ${lowTriangles}`)
  const trunk = low.children[0].geometry
  trunk.computeBoundingBox()
  assert.ok(Math.abs(trunk.boundingBox.min.z) < 1e-5, 'Low trunk reaches the ground')
  assert.ok(trunk.boundingBox.max.z > highCrown.boundingBox.min.z, 'Low trunk reaches the canopy')
  // All trunk rings must form a continuous surface, including below the canopy.
  const edges = new Map()
  for (let i = 0; i < trunk.index.count; i += 3) {
    const face = Array.from(trunk.index.array.slice(i, i + 3))
    for (const a of face) {
      if (!edges.has(a)) edges.set(a, new Set())
      for (const b of face) edges.get(a).add(b)
    }
  }
  const reached = new Set([0]), queue = [0]
  for (let i = 0; i < queue.length; i++) for (const next of edges.get(queue[i])) {
    if (!reached.has(next)) { reached.add(next); queue.push(next) }
  }
  assert.equal(reached.size, trunk.attributes.position.count, 'no disconnected trunk fragments')
  unloadTreeGeometries()
})

test('StaticInstances owns and disposes its single-tier geometry clone once and tree cache unloads per tier', () => {
  const source = new THREE.BoxGeometry(), mat = new THREE.MeshBasicMaterial()
  const mesh = new StaticInstances(source, mat, [new THREE.Matrix4()])
  let cloneDisposed = 0, sourceDisposed = 0
  mesh.geometry.addEventListener('dispose', () => cloneDisposed++)
  source.addEventListener('dispose', () => sourceDisposed++)
  mesh.dispose()
  assert.equal(cloneDisposed, 1)
  assert.equal(sourceDisposed, 0)
  source.dispose(); mat.dispose()

  const mod = createModule('tree', 0, 0, 0, 'tree')
  const high = withModelDetail('high', () => new TreeModel({ mats: {}, owned: [], data: { modules: [], cells: [] }, detail: 'high' }).build(mod))
  const low = withModelDetail('low', () => new TreeModel({ mats: {}, owned: [], data: { modules: [], cells: [] }, detail: 'low' }).build(mod))
  let highDisposed = 0, lowDisposed = 0
  high.children.forEach(m => m.geometry.addEventListener('dispose', () => highDisposed++))
  low.children.forEach(m => m.geometry.addEventListener('dispose', () => lowDisposed++))
  unloadTreeGeometries('high')
  assert.equal(highDisposed, 2)
  assert.equal(lowDisposed, 0)
  unloadTreeGeometries()
  assert.equal(lowDisposed, 2)
})

test('transparent sorting uses the transformed surface centre, including rotated off-centre foliage', () => {
  const geometry = new THREE.BoxGeometry(); geometry.translate(10, 0, 0)
  const material = new THREE.MeshBasicMaterial({ transparent: true })
  const mesh = new StaticInstances(geometry, material, [new THREE.Matrix4(), new THREE.Matrix4().makeRotationZ(Math.PI)])
  const camera = new THREE.PerspectiveCamera(); camera.position.set(30, 0, 0); camera.lookAt(0, 0, 0); camera.updateMatrixWorld()
  mesh.updateDetail(camera, 800)
  const matrix = new THREE.Matrix4(); mesh.getMatrixAt(0, matrix)
  assert.equal(matrix.elements[0], -1, 'the rotated leaf centre is further away even though both tree origins coincide')
  mesh.dispose(); geometry.dispose(); material.dispose()
})

test('paused frame cache wakes for camera, projections, edits and animations', () => {
  const demand = new RenderDemand(), matrix = new THREE.Matrix4().elements, projection = matrix.slice()
  assert.equal(demand.needsFrame(matrix, projection, false), true)
  assert.equal(demand.needsFrame(matrix, projection, false), false)
  demand.invalidate(); assert.equal(demand.needsFrame(matrix, projection, false), true)
  matrix[12] = 1; assert.equal(demand.needsFrame(matrix, projection, false), true)
  projection[0] = 2; assert.equal(demand.needsFrame(matrix, projection, false), true)
  assert.equal(demand.needsFrame(matrix, projection, true), true)
  assert.equal(demand.needsFrame(matrix, projection, false), false)
  demand.continuous = true
  assert.equal(demand.needsFrame(matrix, projection, false), true)
  demand.continuous = false
  assert.equal(demand.needsFrame(matrix, projection, false), false)
})

test('scene mutation entry points invalidate the retained framebuffer', () => {
  const source = readFileSync(new URL('../src/render/scene/SceneRenderer.ts', import.meta.url), 'utf8').replaceAll('\r', '')
  const mutations = [...source.matchAll(/^  ((?:set\w+|resize|followPassenger|clearFaceGhost))\([\s\S]*?\)\s*:\s*void \{\n([\s\S]*?)^\s\s\}/gm)]
  assert.ok(mutations.length > 35)
  for (const [, name, body] of mutations) {
    assert.match(body, /this\.requestRender\(\)/, name)
  }
  assert.match(source, /if \(this.plates.updateAdScreens\(now\)\) this.requestRender\(\)/)
  assert.match(source, /addEventListener\('webglcontextrestored', this.restoreFrame\)/)
  assert.match(source, /removeEventListener\('webglcontextrestored', this.restoreFrame\)/)
})
