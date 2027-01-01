import test from 'node:test'
import assert from 'node:assert/strict'
import * as THREE from 'three'
import { buildModule, createModelMaterials, disposeModelMaterials, disposeObject, rollEscalator, setDoors } from '../src/render/models.ts'
import { createModule } from '../src/build/model.ts'
import { withModelDetail } from '../src/render/models/tierGeometry.ts'
import { MODEL_DETAILS } from '../src/render/detailPolicy.ts'
import { planarArtworkDetail } from '../src/render/planarArtworkDetail.ts'
import { batchStaticModule, batchStaticParts } from '../src/render/batchStaticModule.ts'
import { EquipmentBatches } from '../src/render/equipmentBatches.ts'
import { reposeClockHands } from '../src/render/models/pieces/ClockModel.ts'
import { setGateWing } from '../src/render/models/pieces/GateModel.ts'
import { buildBridgeNoiseBarrier } from '../src/render/models/pieces/BridgeNoiseBarrier.ts'
import { buildBridgeRailing } from '../src/render/models/pieces/BridgeRailing.ts'
import { MODULE_OPTIONS } from '../src/app/store/catalog.ts'
import { equipmentLowBudget } from '../../tools/equipment-low-budgets.mjs'
import { tvPairSlot } from '../src/sim/tvs.ts'
import { exitBayCell, exitRunSnap } from '../src/sim/exits.ts'

const triangles = geometry => (geometry.index?.count ?? geometry.attributes.position.count) / 3
function totals(root) {
  let count = 0
  root.traverseVisible(mesh => {
    if (mesh.isMesh) count += triangles(mesh.geometry) * (mesh.isInstancedMesh ? mesh.count : 1)
  })
  return count
}
function assertNoLegacyLow(root, label) {
  root.traverse(mesh => {
    if (mesh.isMesh) assert.equal(mesh.userData.lowDetailGeometry, undefined, `${label}: independent tiers must not attach lowDetailGeometry`)
  })
}

function fixture(id, run, configure, preview = false, detail = 'high') {
  const previous = globalThis.document
  const canvas = () => ({ width: 0, height: 0, getContext: () => new Proxy({}, {
    get: (o, k) => {
      if (o[k] !== undefined) return o[k]
      if (k === 'measureText') return text => ({ width: String(text ?? '').length * 8 })
      if (k === 'createLinearGradient' || k === 'createRadialGradient') return () => ({ addColorStop() {} })
      return () => undefined
    },
    set: (o, k, v) => (o[k] = v, true),
  }) })
  globalThis.document = { createElement: canvas }
  const mats = createModelMaterials(), mod = createModule(id === 'tv-double' ? 'tv' : id, 4, 4, 0, id)
  const pair = id === 'tv-double' ? [mod, { ...mod, id: id + '-opposite', rot: 2 }] : [mod]
  const data = { name: 'Test', seed: 1, cells: [], modules: pair, lines: [] }
  configure?.(mod, data)
  const ads = { adFace: (slug, w, h) => ({ material: mats.white, geometry: new THREE.PlaneGeometry(w, h), slug }), adWindow: (w, h) => ({ material: mats.white, geometry: new THREE.PlaneGeometry(w, h) }) }
  const ctx = { mats, ads, data, trackCells: new Set(), finish: () => mats.steel, tvPlate: () => new THREE.CanvasTexture(canvas()), ownedMats: [], preview, detail, tvPairSlot: itemId => tvPairSlot(itemId, data.modules) }
  let root
  try {
    root = id === 'tv-double' ? new THREE.Group().add(...pair.map(m => buildModule(m, ctx))) : buildModule(mod, ctx)
    if (root) {
      root.userData.moduleType = mod.type
      root.userData.moduleId = mod.id
      root.userData.levelZs = [0]
    }
    return run(root, mod)
  } finally {
    if (root) disposeObject(root)
    for (const mat of ctx.ownedMats) mat.dispose()
    disposeModelMaterials(mats)
    globalThis.document = previous
  }
}

function fixtureTiers(id, run, configure, preview = false) {
  const previous = globalThis.document
  const canvas = () => ({ width: 0, height: 0, getContext: () => new Proxy({}, {
    get: (o, k) => {
      if (o[k] !== undefined) return o[k]
      if (k === 'measureText') return text => ({ width: String(text ?? '').length * 8 })
      if (k === 'createLinearGradient' || k === 'createRadialGradient') return () => ({ addColorStop() {} })
      return () => undefined
    },
    set: (o, k, v) => (o[k] = v, true),
  }) })
  globalThis.document = { createElement: canvas }
  const mats = createModelMaterials(), mod = createModule(id === 'tv-double' ? 'tv' : id, 4, 4, 0, id)
  const pair = id === 'tv-double' ? [mod, { ...mod, id: id + '-opposite', rot: 2 }] : [mod]
  const data = { name: 'Test', seed: 1, cells: [], modules: pair, lines: [] }
  configure?.(mod, data)
  const ads = { adFace: (slug, w, h) => ({ material: mats.white, geometry: new THREE.PlaneGeometry(w, h), slug }), adWindow: (w, h) => ({ material: mats.white, geometry: new THREE.PlaneGeometry(w, h) }) }
  const ownedMats = []
  const roots = {}
  try {
    for (const detail of MODEL_DETAILS) {
      const ctx = { mats, ads, data, trackCells: new Set(), finish: () => mats.steel, tvPlate: () => new THREE.CanvasTexture(canvas()), ownedMats, preview, detail, tvPairSlot: itemId => tvPairSlot(itemId, data.modules) }
      const root = id === 'tv-double' ? new THREE.Group().add(...pair.map(m => buildModule(m, ctx))) : buildModule(mod, ctx)
      if (root) {
        root.userData.moduleType = mod.type
        root.userData.moduleId = mod.id
        root.userData.levelZs = [0]
      }
      roots[detail] = root
    }
    return run(roots, mod)
  } finally {
    for (const root of Object.values(roots)) if (root) disposeObject(root)
    for (const mat of ownedMats) mat.dispose()
    disposeModelMaterials(mats)
    globalThis.document = previous
  }
}

test('local static batches merge identical single-tier geometry without creating legacy detail proxies', () => {
  const root = new THREE.Group(), material = new THREE.MeshBasicMaterial()
  for (let i = 0; i < 4; i++) {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(), material)
    mesh.position.x = i * 2
    root.add(mesh)
  }
  batchStaticParts(root)
  assert.equal(root.children.length, 1)
  assert.equal(triangles(root.children[0].geometry), 48)
  assertNoLegacyLow(root, 'batchStaticParts')
  disposeObject(root); material.dispose()
})

test('strict equipment budget retains explicit visible-shape floors, without rounding 10% upward', () => {
  assert.equal(equipmentLowBudget('tvm', 372).limit, 37)
  assert.equal(equipmentLowBudget('roof-truss', 260).limit, 25)
  assert.equal(equipmentLowBudget('roof', 12).limit, 12)
  assert.ok(equipmentLowBudget('roof', 12).reason)
  assert.equal(equipmentLowBudget('psd-end-cover', 12).limit, 4)
  assert.equal(equipmentLowBudget('sign-wall', 2).limit, 2)
})

test('planar monitor artwork stays vector in High/Balanced and prints one quad directly in Low', () => {
  const previous = globalThis.document, fills = [], paths = []
  const context = { beginPath: () => paths.push([]), moveTo: (x, y) => paths.at(-1).push([x, y]), lineTo: (x, y) => paths.at(-1).push([x, y]), closePath() {}, fill: () => fills.push(context.fillStyle) }
  globalThis.document = { createElement: () => ({ width: 0, height: 0, getContext: () => context }) }
  const sourceMaterial = new THREE.MeshBasicMaterial({ color: 0x336699 })
  const owned = []
  const makeSample = () => {
    const root = new THREE.Group(), artwork = new THREE.Group()
    const source = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), sourceMaterial)
    source.rotation.x = Math.PI / 2; source.position.z = 1; artwork.add(source); root.add(artwork)
    root.updateMatrixWorld(true)
    return { root, artwork, source }
  }
  try {
    // High & Balanced keep the original vector graph and paint nothing.
    for (const tier of ['high', 'balanced']) {
      const { root, artwork } = makeSample()
      withModelDetail(tier, () => planarArtworkDetail(root, [artwork], 1, 1, -.01, 1, false, mat => { owned.push(mat); return mat }))
      assert.equal(totals(root), 2)
      assert.equal(root.getObjectByName('low-planar-artwork'), undefined)
      disposeObject(root)
    }
    assert.equal(owned.length, 0)

    // Low disposes source vectors immediately and replaces them with one printed quad.
    const { root, artwork, source } = makeSample()
    let vectorDisposed = 0
    source.geometry.addEventListener('dispose', () => vectorDisposed++)
    withModelDetail('low', () => planarArtworkDetail(root, [artwork], 1, 1, -.01, 1, false, mat => { owned.push(mat); return mat }))
    assert.equal(vectorDisposed, 1, 'Low disposes temporary vector geometry immediately')
    assert.equal(totals(root), 2, 'Low uses a single printed quad')
    assert.ok(root.getObjectByName('low-planar-artwork'))
    assert.equal(owned.length, 1); assert.equal(fills.length, 2)
    assert.ok(fills.every(fill => fill === sourceMaterial.color.getStyle()))
    assert.ok(paths.flat().every(point => point.every(value => Number.isFinite(value) && value >= 0 && value <= 512)))
    let releases = 0; owned[0].map.addEventListener('dispose', () => releases++)
    owned[0].map.dispose(); assert.equal(releases, 1)
    disposeObject(root)

    // CPU-only bounds probes without `document` retain their original vector graph even in Low.
    delete globalThis.document
    const probe = new THREE.Group(); probe.add(new THREE.Mesh(new THREE.PlaneGeometry(), sourceMaterial))
    withModelDetail('low', () => planarArtworkDetail(probe, [], 1, 1, 0, 0, false, mat => mat))
    assert.equal(probe.children.length, 1, 'CPU-only bounds probes retain their original vector graph')
    disposeObject(probe)
  } finally {
    sourceMaterial.dispose(); for (const mat of owned) mat.dispose()
    globalThis.document = previous
  }
})

test('the metal detector has a clear passage between both uprights across High, Balanced, and Low', () => fixtureTiers('metal-detector', roots => {
  const ray = (x, z) => new THREE.Raycaster(new THREE.Vector3(x, 3, z), new THREE.Vector3(0, 1, 0))
  for (const tier of MODEL_DETAILS) {
    const root = roots[tier]
    root.updateMatrixWorld(true)
    assertNoLegacyLow(root, `metal-detector/${tier}`)
    assert.equal(ray(4.5, 2.8).intersectObject(root, true).length, 0)
    assert.ok(ray(4.075, 2.8).intersectObject(root, true).length)
    assert.ok(ray(4.925, 2.8).intersectObject(root, true).length)
    assert.ok(ray(4.5, 3.23).intersectObject(root, true).length)
    let arrowMeshes = 0
    root.traverse(o => { if (o.isMesh && o.name === 'preview-direction-arrow') arrowMeshes++ })
    assert.equal(arrowMeshes, 0, 'placed metal detector omits the preview direction arrow')
  }
}))

test('metal detector preview includes a direction arrow pointing along the walk-through direction for all rotations', () => {
  const expected = [[0, 1], [-1, 0], [0, -1], [1, 0]]
  for (let rot = 0; rot < 4; rot++) {
    const [fx, fy] = expected[rot]
    fixture('metal-detector', root => {
      root.updateMatrixWorld(true)
      const arrowMeshes = []
      root.traverse(o => { if (o.isMesh && o.name === 'preview-direction-arrow') arrowMeshes.push(o) })
      assert.equal(arrowMeshes.length, 2, `rot=${rot}: expected shaft + head meshes`)
      for (const mesh of arrowMeshes) {
        assert.equal(mesh.userData.previewOpacity, 0.90)
        assert.equal(mesh.userData.previewTint, 0x48e08a)
        assert.equal(mesh.userData.previewBlockedTint, 0xff4b42)
      }
      const verts = []
      const v = new THREE.Vector3()
      for (const mesh of arrowMeshes) {
        const pos = mesh.geometry.attributes.position
        for (let i = 0; i < pos.count; i++) {
          v.fromBufferAttribute(pos, i).applyMatrix4(mesh.matrixWorld)
          verts.push(v.clone())
        }
      }
      const centre = new THREE.Vector3(4.5, 4.5, 1.22)
      const dir = new THREE.Vector3(fx, fy, 0)
      const projs = verts.map(p => p.clone().sub(centre).dot(dir))
      const minProj = Math.min(...projs), maxProj = Math.max(...projs)
      assert.ok(Math.abs(minProj + 0.46) < 1e-4, `rot=${rot}: tail at -0.46 m`)
      assert.ok(Math.abs(maxProj - 0.46) < 1e-4, `rot=${rot}: tip at +0.46 m`)
      const tipVerts = verts.filter((_, i) => projs[i] >= maxProj - 0.01)
      const tipMean = tipVerts.reduce((acc, p) => acc.add(p), new THREE.Vector3()).divideScalar(tipVerts.length)
      assert.ok(tipVerts.every(p => p.distanceTo(tipMean) < 0.01), `rot=${rot}: forward extreme must be pointed apex`)
      const tailVerts = verts.filter((_, i) => projs[i] <= minProj + 0.01)
      const tailMean = tailVerts.reduce((acc, p) => acc.add(p), new THREE.Vector3()).divideScalar(tailVerts.length)
      assert.ok(Math.max(...tailVerts.map(p => p.distanceTo(tailMean))) > 0.08, `rot=${rot}: rear extreme must be wide shaft tail`)
    }, mod => { mod.rot = rot }, true)
  }
})

const budgets = [
  ...['dark-tall', 'white-tall', 'white-short', 'wire', 'cooler', 'cooler-dark'].map(v => [`shelf-${v}`, .1]),
  ['cubicle', .05], ['sink', .1], ['cctv', .1], ['cctv-post', .1], ['cctv-ptz', .1], ['cctv-dome', .1],
  ['roof-canopy', .5], ['clock', .12],
  ['extinguisher', .35], ['extinguisher-compact', .35], ['extinguisher-glass', .15],
  ['checkout', .15], ['vending', .3], ['desk', .35], ['gate', .25], ['gate-new', .2],
  ['fence', .2], ['fence-gate', .25], ['fence-iron', .35],
  ...['exit-covered-1', 'exit', 'exit-covered-3'].map(id => [id, .4]),
  ...['exit-uncovered-1', 'exit-uncovered-2', 'exit-uncovered-3'].map(id => [id, .3]),
  ...['exit-doorway-1', 'exit-doorway-2', 'exit-doorway-3', 'exit-doorway-4'].map(id => [id, .4]),
  ['exit-virtual', .8],
  ['rail-signal', .21], ['noise-barrier', .49], ['noise-barrier-half', .49], ['noise-barrier-railing', .67],
  ['electrical-cabinet', .05], ['ac-unit', .1], ['tactile-warning', .05], ['bridge', .15],
  ['escalator', .2], ['walkway', .2], ['lift', .4], ['stair-block', .75],
  ...['straight', 'leftForward', 'centerForward', 'rightForward', 'left90', 'right90', 'left180', 'right180'].map(v => [`stair-${v}`, .5]),
]

for (const option of MODULE_OPTIONS) test(`${option.id}: independent High/Balanced/Low tiers meet Low budget and never allocate legacy lowDetailGeometry`, () => fixtureTiers(option.id, (roots, mod) => {
  if (!roots.high) return
  for (const tier of MODEL_DETAILS) assertNoLegacyLow(roots[tier], `${option.id}/${tier}`)
  const full = totals(roots.high), balanced = totals(roots.balanced), low = totals(roots.low)
  const budget = equipmentLowBudget(option.id, full)
  assert.ok(low <= budget.limit, `${option.id}: Low ${low}/${full} exceeds budget ${budget.limit}; ${budget.reason ?? 'strict <10%'}`)
  assert.ok(low <= balanced && balanced <= full, `${option.id}: tier ordering violated (low=${low}, balanced=${balanced}, high=${full})`)
  if (full <= 10) return
  assert.ok(low > 0 && low < full, `${option.id}: ${low}/${full}`)
  for (const [tier, expected] of [['high', full], ['balanced', balanced], ['low', low]]) {
    batchStaticModule(roots[tier], mod.type)
    assert.equal(totals(roots[tier]), expected, `${option.id}/${tier}: local batching preserves exact triangle count`)
  }
}))

for (const [id, ratio] of budgets) test(`${id} meets its authored Low triangle budget before and after local batching`, () => fixtureTiers(id, (roots, mod) => {
  const full = totals(roots.high), low = totals(roots.low)
  assert.ok(full > 0 && low > 0)
  assert.ok(low <= full * ratio, `${id}: ${low}/${full} triangles`)
  batchStaticModule(roots.high, mod.type)
  batchStaticModule(roots.low, mod.type)
  assert.equal(totals(roots.high), full, 'full model is geometrically unchanged')
  assert.ok(totals(roots.low) <= full * ratio, 'local batching preserves the authored Low approximation')
}))

for (const id of ['stair-straight', 'stair-leftForward', 'stair-left90', 'stair-left180']) test(`${id}: Low retains every real tread, complete walking surface extent and both end heights`, () => fixtureTiers(id, roots => {
  const collect = root => {
    root.updateMatrixWorld(true)
    const points = [], treads = []
    root.traverse(mesh => {
      if (!mesh.isMesh || !['stair-tread', 'stair-riser'].includes(mesh.name)) return
      if (mesh.name === 'stair-tread') treads.push(mesh)
      const position = mesh.geometry.attributes.position
      for (let i = 0; i < position.count; i++) points.push(new THREE.Vector3().fromBufferAttribute(position, i).applyMatrix4(mesh.matrixWorld))
    })
    return { treads: treads.length, box: new THREE.Box3().setFromPoints(points) }
  }
  const high = collect(roots.high), low = collect(roots.low)
  assert.ok(high.treads > 0)
  assert.equal(low.treads, high.treads, 'keep every real step so walking feet cannot clip through enlarged coarse treads')
  assert.ok(high.box.min.distanceTo(low.box.min) < 1e-5)
  assert.ok(high.box.max.distanceTo(low.box.max) < 1e-5)
}))

for (const rot of [0, 1, 2, 3]) test(`Covered exit glazing seals to the roof and sill at High and Low tiers, rotation ${rot}`, () => fixtureTiers('exit', roots => {
  for (const tier of ['high', 'low']) {
    const root = roots[tier]
    root.updateMatrixWorld(true)
    const canopy = root.getObjectsByProperty('name', 'exit-canopy-segment')
    const sides = root.getObjectsByProperty('name', 'exit-side-glass')
    const rear = root.getObjectByName('exit-rear-glass')
    assert.equal(sides.length, 2, 'one continuous pane per side')
    assert.equal(root.getObjectByName('exit-rear-sill').position.y, rear.position.y)
    let height
    if (tier === 'low') {
      const knots = new Map()
      const lowRoof = canopy[0].geometry.attributes.position
      for (let i = 0; i < lowRoof.count; i++) {
        const point = new THREE.Vector3().fromBufferAttribute(lowRoof, i).applyMatrix4(canopy[0].matrix)
        knots.set(point.y.toFixed(5), [point.y, point.z])
      }
      const roof = [...knots.values()].sort((a, b) => a[0] - b[0])
      assert.equal(roof.length, 3, 'the Low canopy has two coherent folded spans')
      height = y => {
        const j = y <= roof[1][0] ? 0 : 1
        const [y0, z0] = roof[j], [y1, z1] = roof[j + 1]
        return z0 + (z1 - z0) * (y - y0) / (y1 - y0)
      }
    } else {
      height = y => {
        const closest = canopy.reduce((a, b) => Math.abs(a.position.y - y) < Math.abs(b.position.y - y) ? a : b)
        return closest.position.z + (y - closest.position.y) * Math.tan(closest.rotation.x)
      }
    }
    for (const mesh of [...sides, rear]) {
      const glazing = mesh.geometry
      const position = glazing.attributes.position
      const sill = mesh === rear
        ? root.getObjectByName('exit-rear-sill')
        : root.getObjectsByProperty('name', 'exit-side-sill').find(s => Math.abs(s.position.x - mesh.position.x) < .05)
      const sillTop = sill.position.z + sill.geometry.parameters.depth / 2
      for (let i = 0; i < position.count; i++) {
        const point = new THREE.Vector3().fromBufferAttribute(position, i).applyMatrix4(mesh.matrix)
        const expected = point.z < .76 ? sillTop : height(point.y)
        assert.ok(Math.abs(point.z - expected) < 1e-5, `${mesh.name}, tier=${tier}: ${point.z} vs ${expected}`)
      }
      if (mesh !== rear) {
        assert.equal(glazing.index.count, 3 * (position.count - 2), 'adjacent vertical spans share edges')
        assert.ok(Math.abs(mesh.position.y + position.getY(0) - rear.position.y) < 1e-5, 'side meets the rear wall')
        assert.ok(Math.abs(mesh.position.y + position.getY(0) - (sill.position.y - sill.geometry.parameters.height / 2)) < 1e-5)
        assert.ok(Math.abs(mesh.position.y + position.getY(position.count - 1) - (sill.position.y + sill.geometry.parameters.height / 2)) < 1e-5)
      }
    }
  }
}, mod => { mod.rot = rot }))

test('monitor wall keeps vector artwork in High and replaces it with one printed quad in Low', () => fixtureTiers('monitor-wall', roots => {
  assert.ok(totals(roots.high) > 150, 'High keeps all twelve vector feeds')
  assert.equal(roots.high.getObjectByName('low-planar-artwork'), undefined)
  const lowPrint = roots.low.getObjectByName('low-planar-artwork')
  assert.ok(lowPrint, 'Low replaces vector feeds with one printed quad')
  assert.equal(triangles(lowPrint.geometry), 2)
  assert.ok(totals(roots.low) < totals(roots.high) * .25)
}))

for (const rot of [0, 1, 2, 3]) test(`merged Low exit pads preserve every drawn floor/wellway sample at rotation ${rot}`, () => fixtureTiers('exit-uncovered-3', (roots, mod) => {
  const padsOf = root => {
    root.updateMatrixWorld(true)
    const pads = []
    root.traverse(mesh => { if (mesh.name === 'exit-concrete-base') pads.push(mesh) })
    return pads
  }
  const highPads = padsOf(roots.high), lowPads = padsOf(roots.low)
  const bounds = new THREE.Box3()
  for (const pad of highPads) {
    pad.geometry.computeBoundingBox()
    bounds.union(pad.geometry.boundingBox.clone().applyMatrix4(pad.matrixWorld))
  }
  const drawHit = (ray, pads) => pads.some(pad => ray.intersectObject(pad).length > 0)
  let floor = 0, holes = 0
  for (let x = bounds.min.x + .125; x < bounds.max.x; x += .25) for (let y = bounds.min.y + .125; y < bounds.max.y; y += .25) {
    const ray = new THREE.Raycaster(new THREE.Vector3(x, y, mod.z + 4), new THREE.Vector3(0, 0, -1))
    const high = drawHit(ray, highPads)
    if (high) floor++; else holes++
    assert.equal(drawHit(ray, lowPads), high, `drawn pad sample ${x},${y}`)
  }
  assert.ok(floor > 0 && holes > 0, 'fixture includes solid pad and two actual descending wellways')
}, (mod, data) => {
  mod.rot = rot
  for (const bay of [0, 2]) {
    const [x, y, z] = exitBayCell(mod, bay), snap = exitRunSnap([mod], x, y, z)
    data.modules.push(createModule('stair-straight', snap.base.x, snap.base.y, snap.base.z, `wellway-${bay}`, snap.rot))
  }
}))

test('Low rail signal retains three unobstructed aspects and their distinct materials directly', () => fixtureTiers('rail-signal', roots => {
  assert.ok(totals(roots.low) > 0 && totals(roots.low) <= 80 && totals(roots.low) < totals(roots.high) * .05,
    `rail-signal Low (${totals(roots.low)}) vs High (${totals(roots.high)})`)
  for (const tier of MODEL_DETAILS) {
    const root = roots[tier]
    root.updateMatrixWorld(true)
    const lamps = [0, 1, 2].map(i => root.getObjectByName(`signal-lamp-${i}`))
    assert.notEqual(lamps[0].material, lamps[1].material)
    for (const lamp of lamps) {
      const centre = lamp.getWorldPosition(new THREE.Vector3())
      const ray = new THREE.Raycaster(centre.clone().add(new THREE.Vector3(0, -1, 0)), new THREE.Vector3(0, 1, 0))
      assert.equal(ray.intersectObject(root, true)[0].object, lamp, `${tier} lamp ${lamp.name} is unobstructed`)
    }
    if (tier === 'low') for (const lamp of lamps) assert.equal(triangles(lamp.geometry), 6)
  }
}))

for (const id of ['noise-barrier', 'noise-barrier-half', 'noise-barrier-railing']) for (const rot of [0, 1, 2, 3]) test(`${id} Low preserves silhouette bounds and pickable panels at rotation ${rot}`, () => fixtureTiers(id, roots => {
  roots.high.updateMatrixWorld(true)
  roots.low.updateMatrixWorld(true)
  assert.ok(totals(roots.low) < totals(roots.high))
  const highBox = new THREE.Box3().setFromObject(roots.high)
  const lowBox = new THREE.Box3().setFromObject(roots.low)
  assert.ok(highBox.min.distanceTo(lowBox.min) < 0.05)
  assert.ok(highBox.max.distanceTo(lowBox.max) < 0.05)
}, mod => { mod.rot = rot }))

test('Low shared bridge barriers preserve post/gantry cutouts and frame clearances on long runs', () => {
  const mats = { white: new THREE.MeshStandardMaterial(), steel: new THREE.MeshStandardMaterial(), glass: new THREE.MeshStandardMaterial({ transparent: true, opacity: .26, side: THREE.DoubleSide }) }
  try {
    for (const width of [1, 9]) for (const catenary of [false, true]) for (const top of [2, 3.5]) {
      const highRoot = new THREE.Group(), lowRoot = new THREE.Group()
      try {
        withModelDetail('high', () => buildBridgeNoiseBarrier(highRoot, mats, width, 0, top, catenary, [{ x: -.5, y: 0 }, { x: 4, y: 0 }]))
        withModelDetail('low', () => buildBridgeNoiseBarrier(lowRoot, mats, width, 0, top, catenary, [{ x: -.5, y: 0 }, { x: 4, y: 0 }]))
        assert.ok(highRoot.children.length > 0 && lowRoot.children.length > 0)
        assert.ok(lowRoot.children.length <= highRoot.children.length)
        const highStructural = highRoot.children.filter((c) => !c.name.startsWith('bridge-barrier-hardware'))
        assert.equal(lowRoot.children.length, highStructural.length)
        for (let i = 0; i < highStructural.length; i++) {
          const hi = highStructural[i], lo = lowRoot.children[i]
          assertNoLegacyLow(lo, 'bridge-barrier')
          hi.geometry.computeBoundingBox(); lo.geometry.computeBoundingBox()
          assert.deepEqual(lo.geometry.boundingBox, hi.geometry.boundingBox)
          assert.ok(lo.geometry.attributes.position.array.every(Number.isFinite))
          if (lo.name !== 'bridge-barrier-post') {
            assert.ok(triangles(lo.geometry) <= (lo.name === 'bridge-barrier-top-rail' ? 8 : 4), `${lo.name} tris=${triangles(lo.geometry)}`)
          }
        }
        assert.ok(totals(lowRoot) < totals(highRoot) * .55)
      } finally { disposeObject(highRoot); disposeObject(lowRoot) }
    }
    for (const catenary of [false, true]) {
      const highRoot = new THREE.Group(), lowRoot = new THREE.Group()
      try {
        withModelDetail('high', () => buildBridgeRailing(highRoot, mats, 9, 0, catenary))
        withModelDetail('low', () => buildBridgeRailing(lowRoot, mats, 9, 0, catenary))
        assert.ok(totals(lowRoot) < totals(highRoot))
      } finally { disposeObject(highRoot); disposeObject(lowRoot) }
    }
  } finally { Object.values(mats).forEach(material => material.dispose()) }
})

test('Low clock keeps both readable animated faces and reduced geometry directly', () => fixtureTiers('clock', roots => {
  assert.ok(totals(roots.low) > 0 && totals(roots.low) < totals(roots.high) * .15,
    `clock Low (${totals(roots.low)}) vs High (${totals(roots.high)})`)
  const rig = roots.low.userData.clockRig
  const pivots = [...rig.hour, ...rig.minute], arms = pivots.map(p => p.children[0])
  assert.ok(arms.every(arm => triangles(arm.geometry) === 2))
  const pose = pivots.map(p => p.rotation.y)
  reposeClockHands(rig, 3 * 3600 + 30 * 60)
  assert.ok(pivots.every((p, i) => p.rotation.y !== pose[i]))
  assert.equal(rig.hour[0].rotation.y, rig.hour[1].rotation.y)
  assert.equal(rig.minute[0].rotation.y, rig.minute[1].rotation.y)
}))

for (const [id, name] of [['shelf-cooler', 'stock-bottles'], ['checkout', 'stock-bags']]) test(`${id} Low omits product instances while keeping fixture graphics`, () => fixtureTiers(id, roots => {
  assert.ok(roots.high.children.find(m => m.name === name), `${id} High includes ${name}`)
  assert.equal(roots.low.children.find(m => m.name === name), undefined, `${id} Low omits ${name} directly`)
  assert.equal(roots.low.getObjectByName('stock-printed-labels'), undefined, `${id} Low omits stock printed labels`)
  assert.ok(triangles(roots.low.getObjectByName('retail-printed-labels').geometry) > 0, 'fixture graphics remain visible')
}))

for (const id of ['gate', 'gate-new']) test(`${id} Low keeps live retracting leaves and direction artwork`, () => fixtureTiers(id, roots => {
  const root = roots.low
  const wing = root.userData.wing, leaves = wing.children.slice()
  const artwork = []
  root.traverse(mesh => { if (mesh.name === 'entry-arrow' || mesh.name === 'no-entry-cross') artwork.push(mesh) })
  assert.equal(artwork.length, 2)
  for (const mesh of artwork) assert.ok(triangles(mesh.geometry) > 0)
  const closed = leaves.map(m => m.position.x)
  for (const open of [.5, 1, 0]) {
    setGateWing(root, open)
    assert.equal(root.userData.wing, wing)
    for (let i = 0; i < leaves.length; i++) {
      assert.equal(wing.children[i], leaves[i])
      assert.ok(leaves[i].scale.x > 0)
      if (open) assert.notEqual(leaves[i].position.x, closed[i])
      else assert.equal(leaves[i].position.x, closed[i])
    }
  }
}))

for (const id of ['gate', 'gate-new']) for (const rot of [0, 1, 2, 3]) test(`${id} doorless Low keeps its carried fence at rotation ${rot}`, () => fixtureTiers(id, roots => {
  assert.equal(roots.high.userData.wing, undefined)
  assert.equal(roots.low.userData.wing, undefined)
  assert.ok(totals(roots.low) < totals(roots.high) * .4)
  roots.low.updateMatrixWorld(true)
  const centre = new THREE.Box3().setFromObject(roots.low).getCenter(new THREE.Vector3())
  const ray = new THREE.Raycaster(centre.clone().add(new THREE.Vector3(2, -3, .2)), new THREE.Vector3(-2, 3, -.2).normalize())
  assert.ok(ray.intersectObject(roots.low, true).length > 0)
}, mod => { mod.rot = rot; mod.cfg.door = 'fence' }))

for (const id of ['fence', 'fence-gate', 'fence-iron']) test(`${id} Low keeps joined panels on both axes`, () => fixtureTiers(id, (roots, mod) => {
  const full = totals(roots.high), low = totals(roots.low)
  assert.ok(low > 0 && low < full * .4)
  const glass = []
  roots.low.traverse(mesh => { if (mesh.isMesh && mesh.material.transparent) glass.push(mesh) })
  if (id !== 'fence-iron') {
    assert.equal(glass.length, 2)
    assert.ok(glass.every(mesh => triangles(mesh.geometry) === 2), 'DoubleSide glass keeps one surface visible from both approaches')
  }
  batchStaticModule(roots.high, mod.type)
  batchStaticModule(roots.low, mod.type)
  assert.equal(totals(roots.high), full)
  assert.equal(totals(roots.low), low)
}, (mod, data) => {
  data.modules.push(createModule(id, mod.x + 1, mod.y, mod.z, 'east'), createModule(id, mod.x, mod.y + 1, mod.z, 'north'))
}))

for (const id of ['escalator', 'walkway', 'lift']) test(`${id} Low preserves the actual moving rig`, () => fixtureTiers(id, roots => {
  const root = roots.low
  const roll = root.userData.escalator, cabin = root.userData.liftCabin
  if (roll) {
    const matrix = roll.parts[0].instanceMatrix.array.slice()
    rollEscalator(roll, 1)
    assert.notDeepEqual(roll.parts[0].instanceMatrix.array, matrix)
    assert.equal(root.userData.escalator, roll)
  } else {
    const door = root.userData.doors[0], before = door.position.clone()
    setDoors(root, 1)
    assert.notDeepEqual(door.position, before)
    assert.equal(root.userData.liftCabin, cabin)
  }
}))

for (const city of ['shenzhen', 'shanghai', 'beijing', 'chengdu', 'chongqing', 'wuhan', 'nanjing']) {
  for (const id of ['exit-covered-1', 'exit', 'exit-covered-3', 'exit-virtual', 'guidepost', 'linemap-wall', 'linemap-stand']) {
    test(`${city} ${id}: authored Low stays within the model budget`, () => fixtureTiers(id, (roots, mod) => {
      const full = totals(roots.high), low = totals(roots.low), budget = equipmentLowBudget(id, full)
      assert.ok(low <= budget.limit, `${city}/${id}: ${low}/${full} exceeds ${budget.limit}`)
      assertNoLegacyLow(roots.low, `${city}/${id}`)
      batchStaticModule(roots.low, mod.type)
      assert.equal(totals(roots.low), low)
    }, (mod, data) => { data.cityStyle = city }))
  }
}

for (const id of ['checkout', 'checkout-generic', 'checkout-cafe', 'checkout-cafe-pastry']) for (const length of [2, 3, 4]) {
  test(`${id}/${length}m retains its continuous cabinet across tiers and stays within budget`, () => fixtureTiers(id, (roots, mod) => {
    const full = totals(roots.high), low = totals(roots.low), budget = equipmentLowBudget(id, full)
    assert.ok(low > 0 && low <= budget.limit, `${id}/${length}: ${low}/${full}, limit ${budget.limit}`)
    batchStaticModule(roots.high, mod.type)
    batchStaticModule(roots.low, mod.type)
    assert.equal(totals(roots.high), full)
    assert.equal(totals(roots.low), low)
  }, mod => { mod.w = length }))
}
