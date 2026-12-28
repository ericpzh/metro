import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import * as THREE from 'three'
import { createCommonStainless, isCommonStainless } from '../src/render/commonMaterials.ts'
import { CITY_STYLE_IDS } from '../src/sim/cityStyles.ts'
import { STOCK_CLASSES } from '../src/sim/stock.ts'
import { trainCityLivery, bindTrainCityPaint } from '../src/render/trainCityLivery.ts'
import { batchTrainStatic } from '../src/render/trainBatches.ts'

test('train paint requires an exact city and stock exterior reference', () => {
  const expected = {
    guangzhou: 'ABDL', shenzhen: 'AB', shanghai: 'AC', beijing: 'ABDL', chengdu: 'AB',
    chongqing: 'B', wuhan: 'AB', nanjing: 'ABD', tianjin: 'B', hangzhou: 'AB', xian: 'B', zhengzhou: 'AB',
  }
  for (const city of CITY_STYLE_IDS) {
    for (const stock of STOCK_CLASSES) {
      const profile = trainCityLivery(city, stock)
      assert.equal(!!profile, expected[city].includes(stock), city + ' ' + stock)
      if (!profile) continue
      for (const colour of [profile.body, profile.door, profile.mask ?? profile.body]) assert.match(colour, /^#[0-9a-f]{6}$/)
      for (const key of ['lamp', 'frame', 'seat', 'expressSeat', 'floor', 'grip', 'strap']) {
        if (profile[key] || key === 'lamp' || key === 'frame') assert.match(profile[key], /^#[0-9a-f]{6}$/)
      }
      if (profile.divider) assert.equal(stock, 'B')
      for (const [lo, hi, paint] of profile.bands) {
        assert.ok(0 <= lo && lo < hi && hi <= 4)
        if (paint !== 'line') assert.match(paint, /^#[0-9a-f]{6}$/)
      }
    }
  }
})

test('exported Web cars preserve independently paintable fittings across detail levels', () => {
  for (const stock of STOCK_CLASSES) for (const tier of ['high', 'balanced', 'low']) {
    for (const part of ['cab-lead', 'cab-trail', 'mid']) {
      const path = `../public/trains/${tier}/train-${stock.toLowerCase()}-${part}.glb`
      const bytes = readFileSync(new URL(path, import.meta.url))
      const gltf = JSON.parse(bytes.subarray(20, 20 + bytes.readUInt32LE(12)))
      const names = new Set(gltf.nodes.map(n => n.name))
      for (const key of ['seat', 'floor', ...(part === 'mid' ? [] : ['lamp', 'frame']),
        ...(tier === 'high' ? ['grip', 'strap'] : [])]) {
        assert.ok(names.has('static_city_' + key), path + ' ' + key)
      }
      assert.ok(names.has('static_cabinBrushedMetal'), 'rails remain separate from seats')
    }
  }
})

test('photo-backed fittings reset independently of the cab and leave shared steel and safety trim intact', () => {
  const root = new THREE.Group()
  const steel = createCommonStainless('cabinDoubleSided')
  const trim = new THREE.MeshStandardMaterial({ color: 0xa9213c })
  const add = (name, material) => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(), material)
    mesh.name = name
    root.add(mesh)
    return mesh
  }
  const seat = add('cabin-bench001', steel), rail = add('seat-end-handrail', steel)
  const grip = add('seat-end-grip.002', trim), strap = add('static_city_strap', trim)
  const emergency = add('emergency-cover', trim)
  const floor = add('static_city_aisle', new THREE.MeshStandardMaterial({ map: new THREE.Texture() }))
  const map = floor.material.map
  for (const sign of [-1, 1]) add('static_city_frame', trim).position.x = sign * 11
  const repaint = bindTrainCityPaint(root, 'B', {})
  repaint('beijing', '#abcdef')
  batchTrainStatic(root)
  const posts = root.children.filter(c => c.userData.cityDivider)
  assert.deepEqual(posts.map(p => p.position.y), [-.24, .24])
  assert.equal(seat.material.color.getHexString(), '2561c7')
  assert.equal(strap.material.color.getHexString(), 'ffcd17')
  assert.equal(floor.material.map, null)
  assert.ok(!isCommonStainless(seat.material))
  assert.ok(isCommonStainless(rail.material))
  assert.equal(emergency.material, trim)
  repaint('wuhan', '#abcdef')
  assert.ok(posts.every(p => !p.visible))
  assert.ok(isCommonStainless(seat.material))
  assert.equal(grip.material.color.getHexString(), '82bf3e')
  repaint('xian', '#abcdef')
  assert.ok(posts.every(p => p.visible))
  assert.deepEqual(posts.map(p => p.position.y), [-.28, .28])
  assert.ok(grip.material.color.equals(trim.color))
  assert.equal(floor.material.map, map)
  repaint('shanghai', '#abcdef')
  assert.ok(posts.every(p => !p.visible))
  assert.ok(seat.material.color.equals(steel.color))
})

test('retained cars can switch in and out of a city livery after batching without tinting other trains', () => {
  const root = new THREE.Group()
  root.userData.ownedMats = []
  const trainBody = new THREE.MeshStandardMaterial({ color: 0xf7f9fc })
  const panel = () => new THREE.Mesh(new THREE.PlaneGeometry(2, 2).rotateX(Math.PI / 2), trainBody)
  const left = panel(), right = panel(), door = panel()
  left.position.set(0, 1.4, 1.8)
  right.position.set(0, -1.4, 1.8)
  root.add(left, right, door)
  root.userData.doors = [door]
  const repaint = bindTrainCityPaint(root, 'B', { trainBody })
  repaint('shanghai', '#008000')
  batchTrainStatic(root)
  const body = root.children.find(m => m !== door)
  assert.equal(root.children.length, 2)
  assert.ok(body.geometry.hasAttribute('uv'))
  assert.equal(body.material.map, null)
  const geometry = body.geometry
  repaint('chongqing', '#179fce')
  const map = body.material.map
  const pixel = (height, row) => {
    const i = (row * map.image.width + Math.floor(height * map.image.width / 4)) * 4
    return Array.from(map.image.data.slice(i, i + 3))
  }
  assert.deepEqual(pixel(2.72, 0), [23, 159, 206])
  assert.deepEqual(pixel(2.72, 15), [23, 159, 206])
  assert.deepEqual(pixel(2.72, 8), [183, 190, 197])
  assert.equal(door.material.color.getHexString(), '697680')
  const version = map.version
  repaint('chongqing', '#179fce')
  assert.equal(map.version, version)
  repaint('chongqing', '#c82c33')
  assert.equal(body.material.map, map)
  assert.deepEqual(pixel(2.72, 0), [200, 44, 51])
  assert.equal(trainBody.map, null)
  assert.equal(trainBody.color.getHexString(), 'f7f9fc')
  let disposed = false
  map.addEventListener('dispose', () => { disposed = true })
  repaint('shanghai', '#123456')
  assert.ok(disposed)
  assert.equal(body.material.map, null)
  assert.equal(body.geometry, geometry)
  assert.ok(door.material.color.equals(trainBody.color))
  assert.ok(body.material.color.equals(trainBody.color))
  for (const m of root.userData.ownedMats) m.dispose()
  for (const m of root.children) m.geometry.dispose()
  trainBody.dispose()
})
