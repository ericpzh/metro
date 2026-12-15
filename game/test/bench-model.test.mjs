import test from 'node:test'
import assert from 'node:assert/strict'
import * as THREE from 'three'
import { paletteIdForModule } from '../src/app/tools/PickTool.ts'
import { createModule } from '../src/build/model/Equipment.ts'
import { createCommonStainless } from '../src/render/commonMaterials.ts'
import { BenchModel } from '../src/render/models/pieces/BenchModel.ts'
import { createBenchFinishes } from '../src/render/models/pieces/BenchFinishes.ts'
import { withModelDetail } from '../src/render/models/tierGeometry.ts'
import { activityStopPlaces } from '../src/sim/activityStops.ts'
import { moduleFootprint } from '../src/sim/placement.ts'

const mats = {
  ...createBenchFinishes(),
  steel: createCommonStainless(),
  rubber: new THREE.MeshStandardMaterial(),
}
const builder = new BenchModel({ mats })

test('public benches have floor-level feet and independent High/Balanced/Low meshes within their reserved width', () => {
  const vertices = geo => geo.index?.count ?? geo.attributes.position.count
  const count = root => {
    let total = 0, bolts = 0
    root.traverse(child => {
      if (!child.isMesh) return
      assert.equal(child.userData.lowDetailGeometry, undefined, 'independent tiers never attach lowDetailGeometry')
      total += vertices(child.geometry)
      if (child.name === 'hex-bolt-head') bolts++
    })
    return { total, bolts }
  }
  for (const style of ['steel', 'wood', 'seat', 'perforated']) {
    for (const width of [1, 2]) {
      const mod = createModule(`bench-${style}-${width}`, 0, 0, 0, 'bench', 0)
      const highBench = withModelDetail('high', () => builder.build(mod))
      const balancedBench = withModelDetail('balanced', () => builder.build(mod))
      const lowBench = withModelDetail('low', () => builder.build(mod))
      for (const [tier, bench] of [['high', highBench], ['balanced', balancedBench], ['low', lowBench]]) {
        const bounds = new THREE.Box3().setFromObject(bench)
        if (tier !== 'low' || style === 'steel' || style === 'wood') {
          assert.ok(Math.abs(bounds.min.z - 1) < .001, `${style}-${width} (${tier}) meets the tile floor`)
        } else {
          assert.ok(bounds.min.z >= 1 - .001 && bounds.min.z <= 1.05, `${style}-${width} (${tier}) leg ends near floor`)
        }
        assert.ok(bounds.max.x - bounds.min.x < width, `${style}-${width} (${tier}) fits its run`)
      }
      const high = count(highBench), balanced = count(balancedBench), low = count(lowBench)
      assert.ok(high.bolts >= 4, `${style}-${width} has modeled fixings in High`)
      assert.equal(balanced.bolts, 0, `${style}-${width} omits hex bolt heads in Balanced`)
      assert.equal(low.bolts, 0, `${style}-${width} omits hex bolt heads in Low`)
      assert.ok(low.total > 0 && low.total <= balanced.total && balanced.total <= high.total, `${style}-${width} respects Low <= Balanced <= High`)
      assert.ok(low.total * 2 <= high.total, `${style}-${width} preserves its silhouette at less than half the High triangle count`)
    }
  }
})

test('perforated backs have through-holes while solid sheet between the holes remains pickable', () => {
  const bench = builder.build(createModule('bench-perforated-1', 0, 0, 0, 'bench', 0))
  const plate = new THREE.Mesh(bench.getObjectByName('punched-stainless-back-1').geometry, mats.steel)
  for (const side of [-1, 1]) {
    const ray = new THREE.Raycaster(new THREE.Vector3(-.01025, .1 * side, -.0205), new THREE.Vector3(0, -side, 0))
    assert.equal(ray.intersectObject(plate).length, 0, 'a ray passes through the punched opening from either face')
    ray.ray.origin.x += .041 / 2
    assert.ok(ray.intersectObject(plate).length, 'the web between adjacent holes remains solid')
  }
})

test('both linked bench styles fit three full-width seats into the two-cell run', () => {
  for (const rot of [0, 1, 2, 3]) {
    for (const style of ['seat', 'perforated']) {
      for (const width of [1, 2]) {
        const id = `bench-${style}-${width}`
        const bench = createModule(id, 10, 20, 0, 'seating', rot)
        const stops = activityStopPlaces(bench, [bench]), mesh = builder.build(bench)
        const pans = []
        mesh.traverse(part => { if (part.name === 'formed-seat-pan') pans.push(part) })
        assert.equal(paletteIdForModule(bench), id)
        assert.equal(moduleFootprint(bench).length, width)
        assert.equal(stops.length, width === 1 ? 1 : 3)
        assert.equal(pans.length, stops.length)
        for (const [i, stop] of stops.entries()) {
          const pan = pans[i]
          pan.geometry.computeBoundingBox()
          assert.ok(Math.abs(pan.geometry.boundingBox.getSize(new THREE.Vector3()).x - .56) < 1e-6)
          const seat = pan.getWorldPosition(new THREE.Vector3())
          const expected = mesh.localToWorld(new THREE.Vector3(width === 1 ? 0 : (i - 1) * .60, .13, 0))
          assert.ok(Math.abs(stop.x - expected.x) < 1e-6)
          assert.ok(Math.abs(stop.y - expected.y) < 1e-6)
          const run = new THREE.Vector3(1, 0, 0).applyAxisAngle(new THREE.Vector3(0, 0, 1), rot * Math.PI / 2)
          assert.ok(Math.abs(seat.sub(expected).dot(run)) < 1e-6)
        }
      }
    }
  }
})
