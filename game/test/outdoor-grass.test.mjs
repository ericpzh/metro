import assert from 'node:assert/strict'
import test from 'node:test'
import * as THREE from 'three'
import { outdoorSurfaceCoarseGeometry, outdoorSurfaceGeometry } from '../src/render/models/pieces/OutdoorSurfaceModel.ts'
import { outdoorGrassGeometry } from '../src/render/models/pieces/OutdoorGrassGeometry.ts'
import { SurfaceBatches } from '../src/render/surfaceBatches.ts'

test('web lawn batches draw blades in High/Balanced, pick the slab, and use coarse slabs in Low without distance swapping', () => {
  const root = new THREE.Group()
  const module = { id: 'lawn', type: 'lawn', x: 0, y: 0, z: 0, rot: 0, cfg: {} }
  root.userData = { module, surfaceTile: true, surfaceHidden: false }
  const batches = new SurfaceBatches()
  const material = new THREE.MeshStandardMaterial({ vertexColors: true })
  const slice = { activeZ: 0, straight: true, ghost: false, ghostMaterial: () => material }
  const data = { cells: [], modules: [module] }
  try {
    const slab = outdoorSurfaceGeometry('lawn')
    const coarse = outdoorSurfaceCoarseGeometry('lawn')
    batches.sync([root], data, material, 64, 'grass', slice, 'high')
    const [highMesh] = batches.meshes()
    const highBlades = highMesh.geometry
    assert.ok(highBlades.getIndex().count > slab.getIndex().count)
    assert.ok(highBlades.boundingBox.max.z > .15)
    const pick = new THREE.Raycaster(new THREE.Vector3(0, 0, 1), new THREE.Vector3(0, 0, -1))
    const [hit] = pick.intersectObject(highMesh)
    assert.ok(Math.abs(hit.point.z - .1) < 1e-6)
    assert.equal(hit.instanceId, 0)
    assert.equal(highMesh.geometry, highBlades)

    const camera = new THREE.PerspectiveCamera(45, 1, .1, 1000)
    camera.position.z = 80
    camera.updateMatrixWorld()
    batches.updateDetail(camera)
    assert.equal(highMesh.geometry, highBlades, 'single-tier SurfaceBatches never swaps geometry at distance')

    batches.sync([root], data, material, 64, 'grass', slice, 'balanced')
    const [balancedMesh] = batches.meshes()
    assert.ok(balancedMesh.geometry.getIndex().count > slab.getIndex().count)
    assert.ok(balancedMesh.geometry.getIndex().count <= highBlades.getIndex().count)

    batches.sync([root], data, material, 64, 'grass', slice, 'low')
    const [lowMesh] = batches.meshes()
    assert.equal(lowMesh.geometry.getIndex().count, coarse.getIndex().count)
    assert.ok(lowMesh.geometry.getIndex().count < slab.getIndex().count)
  } finally {
    batches.dispose()
    material.dispose()
  }
})

test('web blades stay off stepping stones and inside paver pockets', () => {
  for (const variant of ['stepping-stone', 'grass-paver']) {
    const slab = outdoorSurfaceGeometry('lawn', variant).clone()
    const detailed = outdoorGrassGeometry(slab, variant)
    const position = detailed.getAttribute('position')
    assert.ok(position.count > slab.getAttribute('position').count)
    for (let i = slab.getAttribute('position').count; i < position.count; i++) {
      const x = position.getX(i), y = position.getY(i)
      if (variant === 'stepping-stone') {
        assert.ok(Math.abs(x + .20) >= .22 || Math.abs(y + .22) >= .16)
        assert.ok(Math.abs(x - .20) >= .22 || Math.abs(y - .22) >= .16)
      } else {
        assert.ok(Math.abs(x - Math.round(x * 3) / 3) < .121)
        assert.ok(Math.abs(y - Math.round(y * 3) / 3) < .121)
      }
    }
    slab.dispose()
    detailed.dispose()
  }
})

test('meadow and clover have uninterrupted turf and blossoms above the grass', () => {
  for (const variant of ['meadow', 'clover']) for (const flat of [false, true]) {
    const slab = outdoorSurfaceGeometry('lawn', variant, flat)
    slab.computeBoundingBox()
    const top = slab.boundingBox.max.z
    const positions = slab.getAttribute('position'), colors = slab.getAttribute('color')
    const topColors = new Set()
    for (let i = 0; i < positions.count; i++) {
      if (positions.getZ(i) === top) topColors.add([colors.getX(i), colors.getY(i), colors.getZ(i)].join(','))
    }
    assert.equal(topColors.size, 1, 'the turf top has a single color with no marker blocks')

    const detailed = outdoorGrassGeometry(slab, variant)
    const detailPosition = detailed.getAttribute('position'), detailColor = detailed.getAttribute('color')
    let petals = 0
    for (let i = positions.count; i < detailPosition.count; i++) {
      if (detailColor.getZ(i) < .3) continue
      assert.ok(detailPosition.getZ(i) > top + .06, 'light petal vertices sit above the turf')
      petals++
    }
    assert.ok(petals >= 45, 'each flower style has multiple raised blossoms')
  }
})
