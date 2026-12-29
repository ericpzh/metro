import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import * as THREE from 'three'
import { createCommonStainless, isCommonStainless } from '../src/render/commonMaterials.ts'
import { CITY_STYLE_IDS } from '../src/sim/cityStyles.ts'
import { STOCK_CLASSES } from '../src/sim/stock.ts'
import { trainCityLivery, bindTrainCityPaint } from '../src/render/trainCityLivery.ts'
import { cabFaces, makeCabFace } from '../src/render/models/pieces/CityCabFace.ts'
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
      if (part !== 'mid' && stock !== 'D') {
        assert.ok(names.has('static_front_trainBody'), path)
        assert.ok(names.has(part === 'cab-lead' ? 'static_front_headlight' : 'static_front_taillight'), path)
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
  const faces = [-1,1].map(sign => {
    const frame = add('static_front_trainBody', trim)
    frame.position.x = sign * 11
    return frame
  })
  const repaint = bindTrainCityPaint(root, 'B', {})
  repaint('beijing', '#abcdef')
  batchTrainStatic(root)
  const fronts = root.children.filter(c => c.name === 'city-cab')
  assert.equal(fronts.length, 2)
  assert.ok(faces.every(c => !c.visible))
  function splitAt(offset) {
    for (const front of fronts) {
      const pane = front.getObjectByName('city-cab-glass').geometry.attributes.position
      for (let i = 0; i < pane.count; i++) assert.ok(Math.abs(pane.getY(i)-offset) > .04)
    }
  }
  splitAt(.24)
  assert.equal(seat.material.color.getHexString(), '2561c7')
  assert.equal(strap.material.color.getHexString(), 'ffcd17')
  assert.equal(floor.material.map, null)
  assert.ok(!isCommonStainless(seat.material))
  assert.ok(isCommonStainless(rail.material))
  assert.equal(emergency.material, trim)
  repaint('wuhan', '#abcdef')
  assert.ok(fronts.every(f => f.getObjectByName('city-cab-marker')))
  assert.ok(fronts.every(f => f.getObjectByName('city-cab-accent').material.color.getHexString() === '38bafa'))
  repaint('wuhan', '#ff0000')
  assert.ok(fronts.every(f => f.getObjectByName('city-cab-accent').material.color.getHexString() === '38bafa'))
  assert.ok(isCommonStainless(seat.material))
  assert.equal(grip.material.color.getHexString(), '82bf3e')
  repaint('xian', '#abcdef')
  splitAt(.28)
  assert.ok(grip.material.color.equals(trim.color))
  assert.equal(floor.material.map, map)
  repaint('shanghai', '#abcdef')
  assert.ok(faces.every(p => p.visible))
  assert.ok(fronts.every(f => !f.children.length))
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

test('every referenced non-Guangzhou A/B/C/L cab has paired optics and cut glazing', () => {
  const layouts = new Set()
  for (const city of CITY_STYLE_IDS) for (const stock of STOCK_CLASSES) {
    const key = city + stock
    const expected = city !== 'guangzhou' && stock !== 'D' && !!trainCityLivery(city, stock)
    assert.equal(!!cabFaces[key], expected, key)
    if (!expected) continue
    const meshes = makeCabFace(key, stock)
    for (const role of ['mask', 'glass', 'housing', 'head', 'tail']) {
      const geo = meshes.get(role)
      geo.computeBoundingBox()
      assert.ok(geo.boundingBox.min.y < 0 && geo.boundingBox.max.y > 0, key + role)
    }
    const {min, max} = meshes.get('head').boundingBox
    const profile = trainCityLivery(city, stock)
    assert.equal(meshes.has('accent'), !!profile.frontAccent, key)
    assert.equal(meshes.has('insert'), !!profile.frontPanel, key)
    const door = meshes.get('seam')
    assert.equal(!!door, !!profile.divider || ['shenzhenA','shanghaiA','beijingA','wuhanA','nanjingA','shanghaiC'].includes(key), key)
    if (door) {
      door.computeBoundingBox()
      assert.ok(door.boundingBox.min.z < 1.18 && door.boundingBox.max.z > 2.85, key)
      if (profile.divider) assert.ok(Math.abs(door.boundingBox.min.y - profile.divider) < .001, key)
    }
    layouts.add([min.z,max.z,max.y].map(v=>v.toFixed(3)).join('/'))
    if (key === 'zhengzhouA') {
      assert.ok(max.y > 1.24 && max.z > 1.5)
      assert.ok(meshes.get('glass').boundingBox.max.y > 1.1)
    }
    for (const mesh of meshes.values()) mesh.dispose()
  }
  assert.equal(layouts.size,20)
})

test('paint follows the cab contours around the lenses, doors and badge', () => {
  const probes = {
    beijingA: [[.62,1.27,'accent'], [.62,1.50,'mask'], [1.23,.95,'accent']],
    beijingB: [[1.21,1.91,'accent'], [0,1.17,'body']],
    chongqingB: [[.68,1.3,'accent'], [.68,1.97,'glass']],
    wuhanB: [[1.11,1.72,'accent'], [0,1.25,'mask']],
    nanjingA: [[1.06,1.48,'insert'], [.63,1.48,'accent']],
    hangzhouA: [[0,1.1,'accent'], [0,1.4,'body'], [0,1.82,'insert']],
    hangzhouB: [[0,1.4,'insert'], [0,1.06,'accent']],
    xianB: [[0,1.36,'body'], [.68,1.35,'accent']],
    zhengzhouB: [[0,1.29,'accent'], [0,1.54,'mask']],
  }
  const material = new THREE.MeshBasicMaterial({side: THREE.DoubleSide})
  for (const [key, samples] of Object.entries(probes)) {
    const parts = makeCabFace(key,key.at(-1))
    const fields = [...parts].filter(([role]) => ['accent','body','insert','mask','glass'].includes(role))
      .map(([role,geometry]) => Object.assign(new THREE.Mesh(geometry,material),{name:role}))
    for (const [y,z,expected] of samples) {
      const ray = new THREE.Raycaster(new THREE.Vector3(2,y,z),new THREE.Vector3(-1,0,0))
      const hit = ray.intersectObjects(fields,false)[0]
      assert.equal(hit?.object.name,expected,key + ' at ' + [y,z])
    }
    for (const mesh of parts.values()) mesh.dispose()
  }
  material.dispose()
})

test('Type L always tapers, and only the four referenced Type A fleets change section',()=>{
  const root=new THREE.Group()
  const geom=new THREE.PlaneGeometry(1.4,2).rotateX(Math.PI/2)
  const panel=new THREE.Mesh(geom,new THREE.MeshStandardMaterial())
  panel.position.set(0,1.4,1.72)
  panel.userData.sharedGeometry=true
  root.add(panel)
  const paint=bindTrainCityPaint(root,'L',{})
  let first
  for(const city of CITY_STYLE_IDS){
    paint(city,'#cccccc')
    first??=panel.geometry
    assert.equal(panel.geometry,first)
    const p=panel.geometry.attributes.position
    const ys=Array.from({length:p.count},(_,i)=>p.getY(i))
    assert.ok(Math.abs(Math.max(...ys))<1e-6)
    assert.ok(ys[0]<-.02 && Math.min(...ys)<-.10)
    assert.ok(p.count>4,'add waist vertices even on an unsplit plane')
  }
  panel.geometry=geom
  const paintA=bindTrainCityPaint(root,'A',{})
  for(const city of CITY_STYLE_IDS){
    paintA(city,'#cccccc')
    assert.equal(panel.geometry!==geom,['guangzhou','shenzhen','chengdu','zhengzhou'].includes(city),city)
  }
  assert.equal(geom.attributes.position.count,4)
  geom.dispose()
  panel.material.dispose()
})
