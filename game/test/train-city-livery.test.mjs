import test from 'node:test'
import assert from 'node:assert/strict'
import * as THREE from 'three'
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
      for (const [lo, hi, paint] of profile.bands) {
        assert.ok(0 <= lo && lo < hi && hi <= 4)
        if (paint !== 'line') assert.match(paint, /^#[0-9a-f]{6}$/)
      }
    }
  }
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
