import test from 'node:test'
import assert from 'node:assert/strict'
import * as THREE from 'three'
import { drawModelText } from '../src/render/modelLabels.ts'
import { buildModule } from '../src/render/models.ts'
import { createModule } from '../src/build/model.ts'
import { DEFAULT_MATERIAL, finishDef, finishMapOf } from '../src/sim/finishes.ts'
import { DEFAULT_ROOF_FINISH } from '../src/sim/structures.ts'
import { finishMaterialProperties, obsidianPixelAt } from '../src/render/materials.ts'
import { AGGREGATE_METRES, AGGREGATE_RESOLUTION, aggregateSampler } from '../src/render/aggregateFinish.ts'
import { ROOF_GRAIN_METRES, ROOF_GRAIN_RESOLUTION, roofGrainSampler } from '../src/render/roofFinish.ts'
import { CHUNK, buildSolidSet, meshChunk } from '../src/render/chunkMesher.ts'

test('model labels shrink only when their actual ink exceeds the allotted width', () => {
  const calls = []
  const g = {
    font: '30px sans-serif',
    save: () => calls.push('save'), restore: () => calls.push('restore'),
    measureText: () => ({ width: 120, actualBoundingBoxLeft: 5, actualBoundingBoxRight: 125 }),
    fillText: (...args) => calls.push(['ink', g.font, ...args]),
  }
  drawModelText(g, '站名', 10, 20, 60)
  assert.deepEqual(calls, ['save', ['ink', '13.846153846153847px sans-serif', '站名', 10, 20], 'restore'], '130 px of visible ink fits a 60 px plate')
  g.font = '30px sans-serif'; calls.length = 0; g.measureText = () => ({ width: 50 })
  drawModelText(g, '短', 0, 0, 60)
  assert.equal(calls[1][1], '30px sans-serif', 'short ink retains the authored type size')
})

test('pillars draw one continuous shaft, capped only at its ends', () => {
  const concrete = new THREE.MeshStandardMaterial({ name: 'concrete' })
  const mats = new Proxy({}, { get: (target, key) => target[key] ??= new THREE.MeshStandardMaterial({ name: String(key) }) })
  const parts = (size, height) => {
    const pillar = createModule(`pillar-${size}`, 0, 0, 0, `${size}-${height}`)
    pillar.cfg.height = height
    const group = buildModule(pillar, { mats, data: { name: 't', seed: 1, cells: [], modules: [pillar], lines: [] }, trackCells: new Set(), finish: id => {
      assert.equal(id, DEFAULT_MATERIAL, 'unpainted thick supports share the station default material')
      return concrete
    }, owned: [] })
    const shafts = [], collars = []
    group.traverse((part) => {
      if (!part.isMesh) return
      if (size === 'thick' && part.geometry.type !== 'CylinderGeometry') return
      ;(part.material === mats.steel ? collars : shafts).push(part)
    })
    return { shafts, collars }
  }
  // 长 5 m and 超长 6 m are one column each, never a short pillar stacked on
  // another; a stacked 10 m shaft reads the same way.
  for (const size of ['slim', 'thick']) {
    for (const height of [2, 5, 6, 10]) {
      const { shafts, collars } = parts(size, height)
      assert.equal(shafts.length, 1, `${size} ${height} m: one finished shaft`)
      assert.equal(collars.length, 2, `${size} ${height} m: collars cap the ends only`)
      assert.ok(Math.abs(collars[0].position.z - 0.05) < 1e-9)
      assert.ok(Math.abs(collars[1].position.z - (height - 0.05)) < 1e-9)
    }
  }
  const { shafts, collars } = parts('thick', 5)
  assert.equal(shafts[0].geometry.parameters.radialSegments, 48, 'the thick support is round rather than a square post')
  assert.ok(shafts[0].geometry.attributes.uv.array.some(v => v > 1), 'shaft UVs repeat in real metres around and up the column')
  assert.ok(shafts[0].geometry.parameters.radiusTop < collars[0].geometry.parameters.radiusTop, 'the finished shaft recesses behind each collar')
  concrete.dispose(); for (const m of Object.values(mats)) m.dispose()
})

test('material tuning keeps seams and periodic stone deterministic', () => {
  assert.equal(DEFAULT_ROOF_FINISH, DEFAULT_MATERIAL)
  const pixel = (x, y) => obsidianPixelAt(x, y).map(Math.round)
  assert.deepEqual(pixel(17, 31), pixel(17 + 256, 31), 'the x edge repeats exactly in the canvas pixels')
  assert.deepEqual(pixel(17, 31), pixel(17, 31 + 256), 'the y edge repeats exactly in the canvas pixels')
  const obsidian = finishMaterialProperties(finishDef('floor.obsidian'))
  const steel = finishMaterialProperties(finishDef('ceil.steel'))
  const hardwood = finishMaterialProperties(finishDef('floor.hardwood'))
  assert.deepEqual(obsidian, { roughness: 0.24, metalness: 0.02 })
  assert.deepEqual(steel, { roughness: 0.55, metalness: 0.4 })
  assert.deepEqual(hardwood, { roughness: 0.78, metalness: 0.02 })
  assert.deepEqual(finishMaterialProperties(finishDef('roof.aluzinc')), { roughness: 0.32, metalness: 0.24 })
  assert.deepEqual(finishMaterialProperties(finishDef('roof.tile')), { roughness: 0.78, metalness: 0.02 })
})

test('aluzinc and roof-tile grain samplers are deterministic, seamless, and detailed', () => {
  assert.equal(ROOF_GRAIN_RESOLUTION / ROOF_GRAIN_METRES, 512)
  for (const [look, id] of [['aluzinc', 'roof.aluzinc'], ['roof-tile', 'roof.tile']]) {
    const tint = finishDef(id).tint
    const sampler = roofGrainSampler(look, tint)
    const pixel = (x, y, sample = sampler) => {
      const rgba = new Uint8ClampedArray(4)
      sample(rgba, 0, x, y)
      return [...rgba]
    }
    assert.deepEqual(pixel(23.5, 41.5), pixel(23.5, 41.5, roofGrainSampler(look, tint)))
    assert.deepEqual(pixel(-0.5, 41.5), pixel(ROOF_GRAIN_RESOLUTION - 0.5, 41.5))
    assert.deepEqual(pixel(23.5, -0.5), pixel(23.5, ROOF_GRAIN_RESOLUTION - 0.5))
    assert.ok(new Set(Array.from({ length: 16 }, (_, i) => pixel(i + 0.5, 41.5)[0])).size > 2,
      `${look} has visible micro-grain variation`)
  }
})

test('concrete and granite resolve fine detail while retaining a seamless four-metre tile', () => {
  assert.equal(AGGREGATE_RESOLUTION / AGGREGATE_METRES, 512)
  for (const look of ['concrete', 'granite']) {
    const tint = finishDef(`floor.${look}`).tint
    const sampler = aggregateSampler(look, tint)
    const pixel = (x, y, sample = sampler) => {
      const rgba = new Uint8ClampedArray(4)
      sample(rgba, 0, x, y)
      return [...rgba]
    }
    assert.deepEqual(pixel(17.5, 31.5), pixel(17.5, 31.5, aggregateSampler(look, tint)))
    assert.deepEqual(pixel(-0.5, 31.5), pixel(AGGREGATE_RESOLUTION - 0.5, 31.5))
    assert.deepEqual(pixel(17.5, -0.5), pixel(17.5, AGGREGATE_RESOLUTION - 0.5))
    assert.ok(new Set(Array.from({ length: 12 }, (_, i) => pixel(i + 0.5, 31.5)[0])).size > 3,
      `${look} has visible variation across a 24 mm strip`)
  }
})

test('tinted aggregate retains document-space grain UVs on floors and walls across chunk boundaries', () => {
  const finish = 'floor.concrete#889099'
  const cells = [CHUNK - 1, CHUNK].map(x => ({
    x, y: 3, z: -2, fill: 'solid', finish: { top: finish, s: finish },
  }))
  for (const cx of [0, CHUNK]) {
    const part = meshChunk(buildSolidSet(cells), finishMapOf(cells), cx, 0, -3, 0).parts.find(p => p.finish === finish)
    assert.ok(part)
    for (let i = 0; i < part.uvs.length / 2; i++) {
      const [x, y, z] = part.positions.slice(i * 3, i * 3 + 3)
      assert.deepEqual([...part.uvs.slice(i * 2, i * 2 + 2)], [x - cx, part.normals[i * 3 + 2] ? y : z])
    }
  }
})
