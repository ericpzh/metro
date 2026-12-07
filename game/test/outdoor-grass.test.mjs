import assert from 'node:assert/strict'
import test from 'node:test'
import * as THREE from 'three'
import { outdoorSurfaceGeometry } from '../src/render/models/pieces/OutdoorSurfaceModel.ts'
import { outdoorGrassGeometry } from '../src/render/models/pieces/OutdoorGrassGeometry.ts'
import { SurfaceBatches } from '../src/render/surfaceBatches.ts'

test('web lawn batches draw close blades, pick the slab and drop blades at distance', () => {
  const root = new THREE.Group()
  const module = { id: 'lawn', type: 'lawn', x: 0, y: 0, z: 0, rot: 0, cfg: {} }
  root.userData = { module, surfaceTile: true, surfaceHidden: false }
  const batches = new SurfaceBatches()
  const material = new THREE.MeshStandardMaterial({ vertexColors: true })
  try {
    batches.sync([root], { cells: [], modules: [module] }, material, 64, 'grass',
      { activeZ: 0, straight: true, ghost: false, ghostMaterial: () => material })
    const [mesh] = batches.meshes()
    const slab = outdoorSurfaceGeometry('lawn')
    const blades = mesh.geometry
    assert.ok(blades.getIndex().count > slab.getIndex().count)
    assert.ok(blades.boundingBox.max.z > .15)
    const pick = new THREE.Raycaster(new THREE.Vector3(0, 0, 1), new THREE.Vector3(0, 0, -1))
    const [hit] = pick.intersectObject(mesh)
    assert.ok(Math.abs(hit.point.z - .1) < 1e-6)
    assert.equal(hit.instanceId, 0)
    assert.equal(mesh.geometry, blades)

    const camera = new THREE.PerspectiveCamera(45, 1, .1, 1000)
    camera.position.z = 80
    camera.updateMatrixWorld()
    batches.updateDetail(camera, 720)
    assert.equal(mesh.geometry.getIndex().count, slab.getIndex().count)
    camera.position.z = 8
    camera.updateMatrixWorld()
    batches.updateDetail(camera, 720)
    assert.equal(mesh.geometry, blades)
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
