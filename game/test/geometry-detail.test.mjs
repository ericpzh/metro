import test from 'node:test'
import assert from 'node:assert/strict'
import * as THREE from 'three'
import {
  atLeastBalanced,
  currentModelDetail,
  isBalancedDetail,
  isHighDetail,
  isLowDetail,
  tierBeamGeometry,
  tierBoxGeometry,
  tierCylinderGeometry,
  tierPanelGeometry,
  tierPanelStripGeometry,
  tierRoundedBoxGeometry,
  tierSegments,
  tierTubeGeometry,
  tierValue,
  withModelDetail,
} from '../src/render/models/tierGeometry.ts'
import { EquipmentBatches, equipmentBatchTileSize } from '../src/render/equipmentBatches.ts'
import { BATCH_SOURCE_LAYER } from '../src/render/batchGeometry.ts'

const triangles = geo => (geo.index?.count ?? geo.getAttribute('position').count) / 3

test('withModelDetail scopes the active tier synchronously and restores prior state even on throw', () => {
  assert.equal(currentModelDetail(), 'high')
  assert.equal(isHighDetail(), true)
  assert.equal(isBalancedDetail(), false)
  assert.equal(isLowDetail(), false)
  assert.equal(atLeastBalanced(), true)

  withModelDetail('balanced', () => {
    assert.equal(currentModelDetail(), 'balanced')
    assert.equal(isHighDetail(), false)
    assert.equal(isBalancedDetail(), true)
    assert.equal(isLowDetail(), false)
    assert.equal(atLeastBalanced(), true)
    assert.equal(tierSegments(24, 12, 3), 12)
    assert.equal(tierValue('H', 'B', 'L'), 'B')

    withModelDetail('low', () => {
      assert.equal(currentModelDetail(), 'low')
      assert.equal(isLowDetail(), true)
      assert.equal(atLeastBalanced(), false)
      assert.equal(tierSegments(24, 12, 3), 3)
      assert.equal(tierValue('H', 'B', 'L'), 'L')
    })

    assert.equal(currentModelDetail(), 'balanced')
  })

  assert.throws(() => withModelDetail('low', () => { throw new Error('boom') }), /boom/)
  assert.equal(currentModelDetail(), 'high', 'prior detail tier restores on exception')
})

test('tier geometry primitives allocate only the active tier and step down triangles High >= Balanced > Low', () => {
  // Rounded box: bevelled in High, 12-tri BoxGeometry in Balanced, slimmed sheet/rod box in Low.
  const rHigh = tierRoundedBoxGeometry(2, 1, 0.04, 2, 0.01, 'high')
  const rBal = tierRoundedBoxGeometry(2, 1, 0.04, 2, 0.01, 'balanced')
  const rLow = tierRoundedBoxGeometry(2, 1, 0.04, 2, 0.01, 'low')
  assert.ok(triangles(rHigh) > triangles(rBal), 'High rounded box has bevelled faces')
  assert.equal(triangles(rBal), 12, 'Balanced rounded box is a crisp 12-tri box')
  assert.equal(triangles(rLow), 4, 'Low thin sheet drops narrow edges to 4 tris')

  // Rod-shaped tierBoxGeometry drops hidden end caps in Low (8 tris).
  const rodHigh = tierBoxGeometry(0.1, 0.1, 3, 'high')
  const rodLow = tierBoxGeometry(0.1, 0.1, 3, 'low')
  assert.equal(triangles(rodHigh), 12)
  assert.equal(triangles(rodLow), 8, 'Low slender rod omits its two end caps')

  // Panel geometry: 12 tris in High/Balanced, 4 double-sided or 2 single-sided in Low.
  assert.equal(triangles(tierPanelGeometry(2, 0.05, 1, 'y', 'high')), 12)
  assert.equal(triangles(tierPanelGeometry(2, 0.05, 1, 'y', 'balanced')), 12)
  assert.equal(triangles(tierPanelGeometry(2, 0.05, 1, 'y', 'low')), 4)
  assert.equal(triangles(tierPanelGeometry(2, 0.05, 1, 'y', 'low', 1)), 2)
  assert.equal(triangles(tierPanelGeometry(2, 0.05, 1, 'y', 'low', -1)), 2)

  // Structural beam geometry: 12 tris in High/Balanced, 8 tris in Low.
  for (const axis of ['x', 'y', 'z']) {
    assert.equal(triangles(tierBeamGeometry(1, 2, 3, axis, 'high')), 12)
    assert.equal(triangles(tierBeamGeometry(1, 2, 3, axis, 'balanced')), 12)
    assert.equal(triangles(tierBeamGeometry(1, 2, 3, axis, 'low')), 8)
  }

  // Cylinder geometry: tier-appropriate radial segments and optional openEnded in Low.
  const cHigh = tierCylinderGeometry(0.2, 0.2, 4, 24, 12, 3, true, 'high')
  const cBal = tierCylinderGeometry(0.2, 0.2, 4, 24, 12, 3, true, 'balanced')
  const cLow = tierCylinderGeometry(0.2, 0.2, 4, 24, 12, 3, true, 'low')
  assert.equal(cHigh.parameters.radialSegments, 24)
  assert.equal(cBal.parameters.radialSegments, 12)
  assert.equal(cLow.parameters.radialSegments, 3)
  assert.equal(cLow.parameters.openEnded, true)
  assert.ok(triangles(cLow) < triangles(cBal) && triangles(cBal) < triangles(cHigh))

  // Tube geometry: steps down tubular and radial segments across all three tiers.
  const curve = new THREE.LineCurve3(new THREE.Vector3(0, 0, 0), new THREE.Vector3(2, 0, 0))
  const tHigh = tierTubeGeometry(curve, 16, 0.05, 8, false, 'high')
  const tBal = tierTubeGeometry(curve, 16, 0.05, 8, false, 'balanced')
  const tLow = tierTubeGeometry(curve, 16, 0.05, 8, false, 'low')
  assert.ok(triangles(tLow) < triangles(tBal) && triangles(tBal) < triangles(tHigh))

  // Panel strip geometry: two-sided 4 tris per quad with finite UVs and normals.
  const strip = tierPanelStripGeometry([
    [new THREE.Vector3(0, 0, 0), new THREE.Vector3(1, 0, 0), new THREE.Vector3(1, 1, 0), new THREE.Vector3(0, 1, 0)],
  ])
  assert.equal(triangles(strip), 4)
  assert.ok([...strip.getAttribute('normal').array].every(Number.isFinite))
  assert.ok([...strip.getAttribute('uv').array].every(Number.isFinite))

  for (const g of [rHigh, rBal, rLow, rodHigh, rodLow, cHigh, cBal, cLow, tHigh, tBal, tLow, strip]) g.dispose()
})

test('single-tier equipment batching sizes buckets per quality, skips solitary fixtures and moving rigs, and never swaps LOD geometry', () => {
  assert.equal(equipmentBatchTileSize('high', 0), 16)
  assert.equal(equipmentBatchTileSize('balanced', 0), 32)
  assert.equal(equipmentBatchTileSize('low', 0), 64)
  assert.equal(equipmentBatchTileSize('low', 25_000), 256)

  const roots = new THREE.Group()
  const mat = new THREE.MeshStandardMaterial()
  const geo = tierCylinderGeometry(0.4, 0.4, 1, 24, 12, 3, true, 'high')
  const solo = new THREE.Group()
  solo.userData = { moduleId: 'single', moduleType: 'pillar', levelZs: [0] }
  solo.add(new THREE.Mesh(geo, mat))
  roots.add(solo)

  const batches = new EquipmentBatches()
  batches.sync(roots, 'solo', 'gen')
  assert.equal(batches.root.children.length, 0, 'solitary fixture draws directly without creating a batch')
  assert.equal(solo.children[0].layers.mask, 1)

  const second = new THREE.Group()
  second.userData = { moduleId: 'second', moduleType: 'pillar', levelZs: [0] }
  second.position.x = 2
  second.add(new THREE.Mesh(geo, mat))
  roots.add(second)
  batches.sync(roots, 'pair', 'gen')
  assert.equal(batches.root.children.length, 1)
  const batchMesh = batches.root.children[0]
  const originalGeo = batchMesh.geometry
  const camera = new THREE.PerspectiveCamera(60, 1, 0.1, 1000)
  camera.position.set(0, 0, 1000); camera.updateMatrixWorld()
  batches.updateDetail(camera, 800)
  assert.equal(batchMesh.geometry, originalGeo, 'single-tier batch never performs distance-based geometry swaps')
  for (const root of roots.children) assert.equal(root.children[0].layers.mask, 2 ** BATCH_SOURCE_LAYER)

  for (const root of roots.children) root.userData.wing = root.children[0]
  batches.invalidateViews()
  batches.sync(roots, 'rigs', 'rigs')
  assert.equal(batches.root.children.length, 0, 'moving wing meshes never enter static batches')
  batches.clear()
  geo.dispose()
  mat.dispose()
})
