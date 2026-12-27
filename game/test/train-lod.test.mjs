// Rolling stock detail (§9.3, GAME-SPEC §1.12–1.13). Each train consist builds
// ONLY the active tier directly (`high` | `balanced` | `low`), with zero legacy
// `lowDetailGeometry` attachments. Switching graphics quality unloads the old
// tier and rebuilds live consists cleanly at the new tier while preserving door
// rigs, driver staffing, livery recolouring, and shared cabin refit materials.
import test from 'node:test'
import assert from 'node:assert/strict'
import * as THREE from 'three'
import { buildTrain, createModelMaterials, deriveCabAccentColour, disposeModelMaterials, disposeObject, setDoorsSides } from '../src/render/models.ts'
import { MODEL_DETAILS } from '../src/render/detailPolicy.ts'
import { batchTrainDoors, batchTrainStatic, batchTrainTransparent } from '../src/render/trainBatches.ts'
import { BATCH_SOURCE_LAYER } from '../src/render/batchGeometry.ts'
import { trainCabinRefitFor } from '../src/render/models/pieces/TrainCabinRefit.ts'
import { gangwayGeometry } from '../src/render/models/pieces/TrainGangway.ts'
import { SceneContextData } from '../src/render/scene/systems/SceneSystem.ts'
import { TrainSystem } from '../src/render/scene/systems/TrainSystem.ts'
import { STOCK, STOCK_CLASSES, TRAIN_ORIGIN_Z } from '../src/sim/stock.ts'
import { stubCanvas } from './support/stub-canvas.mjs'

const triangles = (geometry) => (geometry.index?.count ?? geometry.getAttribute('position').count) / 3
const extent = (geometry) => {
  const position = geometry.getAttribute('position'), box = new THREE.Box3()
  for (let i = 0; i < position.count; i++) box.expandByPoint(new THREE.Vector3().fromBufferAttribute(position, i))
  return box
}

function drawnTriangles(root) {
  let total = 0
  root.traverseVisible(mesh => {
    if (!mesh.isMesh || !mesh.layers.isEnabled(0)) return
    if (mesh.isBatchedMesh) {
      for (let i = 0; i < mesh.instanceCount; i++) {
        if (!mesh.getVisibleAt(i)) continue
        const range = mesh.getGeometryRangeAt(mesh.getGeometryIdAt(i))
        total += (mesh.geometry.index ? range.indexCount : range.vertexCount) / 3
      }
    } else {
      total += triangles(mesh.geometry) * (mesh.isInstancedMesh ? mesh.count : 1)
    }
  })
  return total
}

function assertNoLegacyLow(root, label) {
  root.traverse(o => {
    if (o.isMesh) assert.equal(o.userData.lowDetailGeometry, undefined, `${label}: independent tier must not attach lowDetailGeometry`)
  })
}

function withDocument(run) {
  const previous = globalThis.document
  globalThis.document = { createElement: () => { const canvas = { width: 0, height: 0 }; const { g } = stubCanvas(); g.canvas = canvas; canvas.getContext = () => g; return canvas } }
  const mats = createModelMaterials()
  try { return run(mats) } finally { disposeModelMaterials(mats); globalThis.document = previous }
}

function consist(mats, stock, cars, detail = 'high', power = 'third-rail') {
  return buildTrain(mats, { x: 0, y: 0, z: 0, cars, stock, power, doorsOpen: false, colour: '#c8102e', dirSign: 1, yaw: 0, detail })
}

/** A TrainSystem holding one consist, with a storey-slicing stub. */
function trainSystem(mats, stock, cars, doorSides = 3, power = 'third-rail', quality = 'high') {
  const ctx = new SceneContextData(new THREE.Scene(), {}, mats, {})
  ctx.graphicsQuality = quality
  const trains = new TrainSystem(ctx)
  trains.level = { applyGroupLevel(group) { group.visible = true } }
  trains.setTrains(new Float32Array([0, 0, 0, cars, STOCK_CLASSES.indexOf(stock), 1, 0x336699, 1, 0, doorSides | (power === 'catenary' ? 4 : 0)]))
  const group = trains.trainGroup.children[0]
  group.updateMatrixWorld(true)
  ctx.activeZ = group.userData.levelZs[0]
  return { ctx, trains, group }
}

test('a live driver exposes the interpolated cab and the train’s rail route', () => withDocument(mats => {
  const { trains, group } = trainSystem(mats, 'B', 2)
  try {
    const poses = new Float32Array([0, 0, 0, 2, STOCK_CLASSES.indexOf('B'), 1, 0x336699, 1, 0, 3])
    trains.setTrains(poses, [{ id: 21, berth: [10, 0], end: [40, 0], z: .8 }])
    group.position.x = 3
    const picked = []
    trains.visitDrivers((person, x, y, z) => picked.push({ person, x, y, z }))
    assert.deepEqual(picked.map(({ person }) => person), [{ id: 'driver:21', role: 'driver', moving: true }])
    const route = new Float32Array(9)
    const inspected = trains.inspectDriver('driver:21', route)
    assert.equal(inspected.count, 9)
    assert.deepEqual(inspected.point.toArray(), [picked[0].x, picked[0].y, picked[0].z])
    assert.deepEqual([route[0], route[3], route[6]], [3, 10, 40])
    trains.setTrains(new Float32Array(), [])
    assert.equal(trains.inspectDriver('driver:21', route), undefined, 'a parked train has no selectable driver')
  } finally { trains.dispose() }
}))

test('a live line recolour retains consist geometry and door banks', () => withDocument(mats => {
  const { trains, group } = trainSystem(mats, 'B', 2)
  try {
    const geometry = []; group.traverse(m => { if (m.isMesh) geometry.push([m, m.geometry]) })
    const doors = group.userData.doors, banks = group.userData.trainDoorBatches
    const count = trains.trainGroup.children.length
    trains.setTrains(new Float32Array([0, 0, 0, 2, STOCK_CLASSES.indexOf('B'), 1, 0x995533, 1, 0, 3]))
    assert.equal(trains.trainGroup.children.length, count)
    const entry = [...trains.trainSlots.values()].find(e => e.active)
    assert.equal(entry.group, group)
    assert.equal(group.userData.liveryMaterial.color.getHex(), 0x995533)
    assert.ok(group.userData.cabAccentMaterial.color.equals(deriveCabAccentColour(0x995533)), 'live recolour harmonises Type B lower cab accent')
    assert.equal(group.userData.doors, doors); assert.equal(group.userData.trainDoorBatches, banks)
    for (const [mesh, buffer] of geometry) assert.equal(mesh.geometry, buffer)
    trains.setTrains(new Float32Array())
    trains.setTrains(new Float32Array())
    trains.setTrains(new Float32Array([50, 0, 0, 2, STOCK_CLASSES.indexOf('B'), 1, 0x775599, 1, 0, 3]))
    assert.equal(trains.trainGroup.children.length, count, 'a parked consist can be recoloured for the next service')
    assert.equal([...trains.trainSlots.values()].find(e => e.active).group, group)
    assert.ok(group.userData.cabAccentMaterial.color.equals(deriveCabAccentColour(0x775599)), 'reused parked Type B consist re-harmonises its cab accent')
    trains.setTrains(new Float32Array([50, 0, 0, 2, STOCK_CLASSES.indexOf('B'), 1, 0x775599, 1, 0, 3, 100, 0, 0, 2, STOCK_CLASSES.indexOf('B'), 1, 0x445566, 1, 0, 3]))
    assert.equal(trains.trainGroup.children.length, count + 1, 'a simultaneous second service keeps its own model and material')
    assert.equal(group.userData.liveryMaterial.color.getHex(), 0x775599)
    assert.ok(group.userData.cabAccentMaterial.color.equals(deriveCabAccentColour(0x775599)))
  } finally { trains.dispose() }
}))

test('identical consists on separate five-metre floors retain distinct cached poses', () => withDocument(mats => {
  const ctx = new SceneContextData(new THREE.Scene(), {}, mats, {})
  ctx.storeyHeight = 5
  const trains = new TrainSystem(ctx)
  trains.level = { applyGroupLevel(group) { group.visible = !group.userData.parked } }
  const poses = x => new Float32Array([
    x, 4.5, 3.3924, 1, 0, 0, 0x336699, 1, 0, 4,
    x, 4.5, 8.3924, 1, 0, 0, 0x336699, 1, 0, 4,
  ])
  try {
    trains.setTrains(poses(10))
    const initial = [...trains.trainSlots.values()]
    assert.equal(initial.length, 2, 'one visible model for each identical train')
    assert.ok(initial.every(entry => entry.active && entry.group.scale.z === .98))
    assert.deepEqual(initial.map(entry => entry.group.userData.levelZs), [[0], [5]])
    assert.ok(initial[1].to.z - initial[0].to.z > 4.99)
    trains.setTrains(poses(12))
    assert.deepEqual([...trains.trainSlots.values()].map(entry => entry.group), initial.map(entry => entry.group), 'repeated poses reuse both GPU models')
    assert.ok(initial.every(entry => entry.to.x === 12 && entry.active))
    trains.setTrains(poses(14).slice(0, 10))
    assert.equal(initial[0].group.userData.parked, false)
    assert.equal(initial[1].group.userData.parked, true, 'the absent train parks independently')
  } finally { trains.dispose() }
}))

test('every stock class and roof power steps down Low < Balanced < High with zero legacy lowDetailGeometry and intact door rigs', () => withDocument(mats => {
  for (const stock of STOCK_CLASSES) for (const cars of [1, 2, 6]) for (const power of ['third-rail', 'catenary']) {
    const counts = {}
    for (const tier of MODEL_DETAILS) {
      const { trains, group } = trainSystem(mats, stock, cars, 3, power, tier)
      try {
        assertNoLegacyLow(group, `${stock}-${cars}/${power}/${tier}`)
        const driver = group.getObjectByName('station-staff-driver')
        assert.equal(driver?.count, 1, `${stock}-${cars} (${tier}) staffs one driver`)
        const total = drawnTriangles(group)
        const driverTris = triangles(driver.geometry)
        counts[tier] = total - driverTris
        setDoorsSides(group, 0, 1)
        assert.equal(drawnTriangles(group), total, 'door motion cannot change the submitted triangle budget')
      } finally { trains.dispose() }
    }
    assert.ok(counts.low > 0 && counts.low < counts.balanced && counts.balanced < counts.high,
      `${stock}-${cars} ${power}: expected Low < Balanced < High, got low=${counts.low}, balanced=${counts.balanced}, high=${counts.high}`)
    assert.ok(counts.low <= Math.floor(counts.high * .15),
      `${stock}-${cars} ${power}: Low ${counts.low}/${counts.high} stays compact`)
  }
}))

test('Low keeps the doorway moving, the glass sortable, and clean unload/reload switching', () => withDocument((mats) => {
  const { ctx, trains, group } = trainSystem(mats, 'D', 6, 3, 'catenary', 'low')
  try {
    assertNoLegacyLow(group, 'D-6/low')
    const doors = group.userData.doors
    const glass = group.userData.trainGlassBatches.map(batch => batch.mesh)
    const doorBanks = group.userData.trainDoorBatches.map(batch => batch.mesh)
    assert.ok(glass.length > 0 && doorBanks.length > 0, 'Low consist batches door banks and transparent panes directly')
    const closed = doors.map(door => door.position.x)
    for (const open of [.4, 1, 0]) {
      setDoorsSides(group, open, 0)
      for (const [i, door] of doors.entries()) {
        if (door.userData.side === -1) continue
        if (open) assert.notEqual(door.position.x, closed[i])
        else assert.equal(door.position.x, closed[i])
      }
    }
    const lowTris = drawnTriangles(group)
    ctx.graphicsQuality = 'high'
    trains.unloadModels()
    assert.equal(trains.trainGroup.children.length, 0)
    trains.reloadModels()
    assert.equal(trains.trainGroup.children.length, 1)
    assert.ok(drawnTriangles(trains.trainGroup.children[0]) > lowTris * 5)
  } finally { trains.dispose() }
}))

test('Low keeps major interior structure (benches, gangways, handrails, poles) while omitting High-only straps and ring lights', () => withDocument((mats) => {
  const highGroup = consist(mats, 'B', 6, 'high')
  const lowGroup = consist(mats, 'B', 6, 'low')
  try {
    for (const name of ['cabin-bench', 'car-intercar-gangway', 'overhead-handrail', 'cabin-centre-pole']) {
      const hi = highGroup.getObjectByName(name)
      const lo = lowGroup.getObjectByName(name)
      assert.ok(hi && lo, `${name} exists in both High and Low`)
      assert.equal(hi.userData.lowDetailGeometry, undefined)
      assert.equal(lo.userData.lowDetailGeometry, undefined)
      assert.ok(triangles(lo.geometry) <= triangles(hi.geometry), `${name}: ${triangles(lo.geometry)}/${triangles(hi.geometry)} triangles`)
    }
    for (const name of ['hanging-strap', 'cabin-ring-light']) {
      assert.ok(highGroup.getObjectByName(name), `${name} exists in High`)
      assert.equal(lowGroup.getObjectByName(name), undefined, `${name} is omitted in Low`)
    }
    const bench = lowGroup.children.find(mesh => mesh.name === 'cabin-bench')
    const gangway = lowGroup.getObjectByName('car-intercar-gangway')
    const hiGangway = highGroup.getObjectByName('car-intercar-gangway')
    assert.equal(triangles(bench.geometry), 12)
    assert.ok(triangles(gangway.geometry) < triangles(hiGangway.geometry))
    const gangwaySize = extent(hiGangway.geometry).getSize(new THREE.Vector3()), gangwayLow = extent(gangway.geometry).getSize(new THREE.Vector3())
    assert.ok(Math.abs(gangwaySize.z - gangwayLow.z) < 1e-6, 'the bellows keeps the section it fills')
    const lowBellows = extent(gangwayGeometry([0, STOCK.B.length], STOCK.B.width, true))
    assert.ok(lowBellows.min.z > 0.3 && lowBellows.max.z > 3, 'a Low bellows still spans the gap between cars')
  } finally { disposeObject(highGroup); disposeObject(lowGroup) }
}))

test('Low door apertures keep visible surfaces on both sides', () => withDocument(mats => {
  const highGroup = consist(mats, 'B', 2, 'high')
  const lowGroup = consist(mats, 'B', 2, 'low')
  try {
    const door = lowGroup.children.find(m => m.name === 'passenger-curved-door')
    const seal = door.children.find(m => m.name === 'train-door-perimeter-seal')
    for (const source of [door, seal]) {
      const mesh = new THREE.Mesh(source.geometry, source.material)
      mesh.updateMatrixWorld(true); mesh.geometry.computeBoundingBox()
      const bounds = extent(mesh.geometry), x = bounds.max.x - .01
      for (const side of [-1, 1]) {
        const ray = new THREE.Raycaster(new THREE.Vector3(x, side * 4, .28), new THREE.Vector3(0, -side, 0))
        assert.ok(ray.intersectObject(mesh).length, `${source.name}: both broad faces remain visible`)
        ray.ray.origin.x = 0
        assert.equal(ray.intersectObject(mesh).length, 0, `${source.name}: the window/inner opening is unbacked`)
      }
    }
  } finally { disposeObject(highGroup); disposeObject(lowGroup) }
}))

test('the D plug door keeps its opening and its glass at Low', () => withDocument((mats) => {
  const highGroup = consist(mats, 'D', 2, 'high')
  const lowGroup = consist(mats, 'D', 2, 'low')
  try {
    const hiLeaf = highGroup.children.find(mesh => mesh.name === 'd-passenger-double-door')
    const loLeaf = lowGroup.children.find(mesh => mesh.name === 'd-passenger-double-door')
    const hiPane = hiLeaf.children.find(mesh => mesh.name === 'train-door-window')
    const loPane = loLeaf.children.find(mesh => mesh.name === 'train-door-window')
    const loSeal = loLeaf.children.find(mesh => mesh.name === 'd-passenger-door-seal')
    for (const mesh of [loLeaf, loSeal, loPane]) {
      assert.ok(mesh)
      assert.ok(triangles(mesh.geometry) <= 72, `${mesh.name}: ${triangles(mesh.geometry)} triangles`)
    }
    assert.ok(triangles(hiPane.geometry) > triangles(loPane.geometry), 'the pane is a surface at Low, not a solid')
  } finally { disposeObject(highGroup); disposeObject(lowGroup) }
}))

test('single-tier batching merges body, doors, and transparent panes cleanly across all three tiers', () => withDocument((mats) => {
  for (const detail of MODEL_DETAILS) {
    const group = consist(mats, 'L', 4, detail)
    try {
      const doors = new Set(group.userData.doors), leafGeometry = new Map()
      for (const leaf of group.userData.doors) leafGeometry.set(leaf, leaf.geometry)
      batchTrainStatic(group)
      batchTrainDoors(group)
      batchTrainTransparent(group)
      assertNoLegacyLow(group, `L-4/${detail}`)
      for (const [leaf, geometry] of leafGeometry) {
        assert.equal(leaf.geometry, geometry, 'an animated leaf keeps its exact source')
        assert.ok(leaf.layers.isEnabled(BATCH_SOURCE_LAYER))
      }
      assert.ok(group.userData.trainDoorBatches.length > 0)
      assert.ok(group.userData.trainGlassBatches.length > 0)
      assert.ok(doors.size > 0)
    } finally { disposeObject(group) }
  }
}))

test('platform-aligned train origins keep their track storey when other levels are hidden', () => withDocument(mats => {
  const ctx = new SceneContextData(new THREE.Scene(), {}, mats, {})
  const trains = new TrainSystem(ctx); trains.level = { applyGroupLevel() {} }
  try {
    for (const z of [-20, 0, 10]) {
      trains.setTrains(new Float32Array([0, 0, z + TRAIN_ORIGIN_Z, 1, 1, 1, 0x336699, 1, 0, 0]))
      const slot = [...trains.trainSlots.values()].find(e => e.active)
      assert.deepEqual(slot.group.userData.levelZs, [z], 'train belongs to the platform storey')
      trains.setTrains(new Float32Array())
    }
  } finally { trains.dispose() }
}))

test('shared cabin refit materials and textures reuse across consists and dispose with ModelMaterials', () => {
  const previous = globalThis.document
  globalThis.document = { createElement: () => { const canvas = { width: 0, height: 0 }; const { g } = stubCanvas(); g.canvas = canvas; canvas.getContext = () => g; return canvas } }
  const mats = createModelMaterials()
  const refit = trainCabinRefitFor(mats)
  let disposedMaterials = 0, disposedTextures = 0
  const matsList = Object.values(refit)
  const textures = matsList.map(m => m.map).filter(Boolean)
  for (const m of matsList) m.addEventListener('dispose', () => disposedMaterials++)
  for (const t of textures) t.addEventListener('dispose', () => disposedTextures++)
  const a = consist(mats, 'A', 2), b = consist(mats, 'B', 2)
  try {
    assert.equal(trainCabinRefitFor(mats), refit, 'consists share one refit material kit per ModelMaterials')
    for (const [train, count] of [[a, 3], [b, 4]]) {
      const {extPlus, extMinus} = train.userData.doorWarningRig
      assert.notEqual(extPlus, extMinus)
      for (const lamp of [extPlus, extMinus]) assert.ok(train.userData.ownedMats.includes(lamp))
      assert.equal(train.userData.ownedMats.length, count + 2, 'each consist also owns two independent door warning lamps')
    }
    disposeObject(a); disposeObject(b)
    assert.equal(disposedMaterials, 0, 'disposing individual consists keeps shared refit materials alive')
    assert.equal(disposedTextures, 0, 'disposing individual consists keeps shared refit textures alive')
  } finally {
    disposeModelMaterials(mats)
    globalThis.document = previous
  }
  assert.equal(disposedMaterials, matsList.length, 'disposeModelMaterials disposes all shared refit materials')
  assert.equal(disposedTextures, textures.length, 'disposeModelMaterials disposes all shared refit textures')
})
