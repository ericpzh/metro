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
        assert.ok(names.has('static_front_cabinLining'), path)
        assert.ok(names.has(part === 'cab-lead' ? 'static_front_headlight' : 'static_front_taillight'), path)
      }
      if (part !== 'mid') {
        assert.ok(names.has('static_cabPanelGlass'), path)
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
  assert.ok(body.material.map, 'unprofiled B stock paints continuous 0.88..1.22 strip on body')
  assert.ok(door.material.map, 'unprofiled B stock paints continuous 0.88..1.22 strip on doors')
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
  assert.ok(door.material.map, 'chongqing B door carries continuous line strip')
  const doorPixel = (height, row) => {
    const dm = door.material.map
    const i = (row * dm.image.width + Math.floor(height * dm.image.width / 4)) * 4
    return Array.from(dm.image.data.slice(i, i + 3))
  }
  assert.deepEqual(doorPixel(1.05, 0), [23, 159, 206], 'stock line strip covers doors on other cities')
  assert.deepEqual(doorPixel(2.10, 0), [105, 118, 128], 'door keeps base colour #697680 outside waist strip')
  const version = map.version
  repaint('chongqing', '#179fce')
  assert.equal(map.version, version)
  repaint('chongqing', '#c82c33')
  assert.equal(body.material.map, map)
  assert.deepEqual(pixel(2.72, 0), [200, 44, 51])
  assert.equal(trainBody.map, null)
  assert.equal(trainBody.color.getHexString(), 'f7f9fc')
  repaint('shanghai', '#123456')
  assert.equal(body.geometry, geometry)
  assert.deepEqual(pixel(1.05, 0), [18, 52, 86], 'unprofiled city retains continuous stock line strip on body')
  assert.deepEqual(pixel(2.72, 0), [247, 249, 252], 'unprofiled city restores stock white body outside waist strip')
  assert.deepEqual(doorPixel(1.05, 0), [18, 52, 86], 'unprofiled city retains continuous stock line strip on doors')
  assert.deepEqual(doorPixel(2.10, 0), [247, 249, 252], 'unprofiled city restores stock white door outside waist strip')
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
    for (const role of ['mask', 'lining', 'glass', 'housing', 'head', 'tail']) {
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
  const gangwayGeom=new THREE.PlaneGeometry(.4,2.2).rotateX(Math.PI/2)
  const gangway=new THREE.Mesh(gangwayGeom,panel.material)
  gangway.position.set(0,.792,1.68)
  gangway.userData.sharedGeometry=true
  root.add(panel,gangway)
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
    assert.equal(gangway.geometry,gangwayGeom,'gangway jamb stays straight on tapered Type L')
  }
  panel.geometry=geom
  const paintA=bindTrainCityPaint(root,'A',{})
  for(const city of CITY_STYLE_IDS){
    paintA(city,'#cccccc')
    assert.equal(panel.geometry!==geom,['guangzhou','shenzhen','chengdu','zhengzhou'].includes(city),city)
    assert.equal(gangway.geometry,gangwayGeom,'gangway jamb stays straight on tapered Type A ('+city+')')
  }
  assert.equal(geom.attributes.position.count,4)
  geom.dispose()
  gangwayGeom.dispose()
  panel.material.dispose()
})

test('Guangzhou B hides side lineLivery, adds top stripe, and curves waist stripe through doors without underbelly bleed', () => {
  const root = new THREE.Group()
  root.userData.ownedMats = []
  const trainBody = new THREE.MeshStandardMaterial({ color: 0xf7f9fc })
  const livery = new THREE.MeshStandardMaterial({ color: 0x00629b })
  root.userData.liveryMaterial = livery

  const body = new THREE.Mesh(new THREE.BoxGeometry(2, 0.02, 2.5), trainBody)
  body.position.set(0, 1.4, 1.75)
  const cab = new THREE.Mesh(new THREE.BoxGeometry(2, 2.8, 2.66), trainBody)
  cab.name = 'cab-shell'
  cab.position.set(10.55, 0, 1.82)
  const door = new THREE.Mesh(new THREE.BoxGeometry(0.65, 0.02, 2.0), trainBody)
  door.name = 'TrainBCabLeadDoor00'
  door.position.set(2, 1.39, 1.62)
  const crew = new THREE.Mesh(new THREE.BoxGeometry(0.48, 0.02, 1.72), trainBody)
  crew.name = 'metro-crew-door-plus'
  crew.position.set(10.43, 1.36, 1.66)
  const sideBand = new THREE.Mesh(new THREE.BoxGeometry(3, 0.02, 0.34), livery)
  sideBand.name = 'static_lineLivery'
  sideBand.position.set(0, 1.405, 1.05)
  const frontBand = new THREE.Mesh(new THREE.BoxGeometry(0.6, 2.8, 1.7), livery)
  frontBand.name = 'static_front_lineLivery'
  frontBand.position.set(11.1, 0, 2.1)
  root.add(body, cab, door, crew, sideBand, frontBand)
  root.userData.doors = [door]

  const repaint = bindTrainCityPaint(root, 'B', { trainBody })
  repaint('guangzhou', '#00629b')

  assert.equal(sideBand.visible, false, 'larger bottom side lineLivery band is hidden on Guangzhou B')
  assert.equal(frontBand.visible, true, 'front cab livery remains visible on Guangzhou B')
  assert.ok(body.material.map, 'body receives curved multi-band texture')
  assert.ok(door.material.map, 'doors receive waist-band texture')
  assert.equal(door.material, crew.material, 'passenger and crew doors share door livery material')

  const sample = (map, height, distFromNose) => {
    const t = THREE.MathUtils.clamp(1 - distFromNose / 2.0, 0, 1)
    const v = 0.5 + (0.125 + 0.355 * (1 - t))
    const x = Math.min(map.image.width - 1, Math.floor(height * map.image.width / 4))
    const y = Math.min(map.image.height - 1, Math.floor(v * map.image.height))
    const i = (y * map.image.width + x) * 4
    return Array.from(map.image.data.slice(i, i + 3))
  }

  // Straight cabin section (distFromNose >= 2 m): waist stripe, dark window band, top stripe
  assert.deepEqual(sample(body.material.map, 1.20, 4.0), [0, 98, 155], 'body waist stripe moved up')
  assert.deepEqual(sample(body.material.map, 0.80, 4.0), [238, 238, 240], 'old lower band area is clean body colour')
  assert.deepEqual(sample(body.material.map, 2.10, 4.0), [57, 57, 67], 'body dark window band preserved')
  assert.deepEqual(sample(body.material.map, 2.85, 4.0), [0, 98, 155], 'top stripe added along upper shoulder')

  // Doors: waist stripe goes through, dark window band does not
  assert.deepEqual(sample(door.material.map, 1.20, 4.0), [0, 98, 155], 'waist stripe crosses passenger door')
  assert.deepEqual(sample(door.material.map, 2.10, 4.0), [224, 226, 229], 'door window zone stays light door colour')

  // Cab curve: drops downward across crew door (dist = 1.0 m) while flat underbelly (Z = 0.49) stays unpainted
  assert.deepEqual(sample(body.material.map, 1.02, 1.0), [0, 98, 155], 'waist stripe curves down near cab door')
  assert.deepEqual(sample(door.material.map, 1.02, 1.0), [0, 98, 155], 'crew door follows matching cab curve')
  assert.deepEqual(sample(body.material.map, 0.49, 0.35), [238, 238, 240], 'underbelly Z=0.49 stays free of stripe bleed')
  assert.deepEqual(sample(body.material.map, 2.85, 1.0), [0, 98, 155], 'top stripe stays level toward cab front')

  // Switching to another city or unprofiled city keeps side lineLivery hidden (replaced by
  // continuous door-covering 0.88..1.22 band) and switches cleanly to a 16-row texture.
  let hiResDisposed = false
  door.material.map.addEventListener('dispose', () => { hiResDisposed = true })
  repaint('shenzhen', '#00629b')
  assert.equal(sideBand.visible, false)
  assert.ok(door.material.map)
  assert.equal(door.material.map.image.height, 16)
  assert.ok(hiResDisposed)
  repaint('shanghai', '#00629b')
  assert.equal(sideBand.visible, false)
  assert.ok(door.material.map)
  assert.equal(door.material.map.image.height, 16)

  for (const m of root.userData.ownedMats) m.dispose()
  for (const c of [body, cab, door, crew, sideBand, frontBand]) c.geometry.dispose()
  trainBody.dispose()
  livery.dispose()
})

test('Guangzhou A narrows lower strip, bends double strips down, connects front wrap and wraps cab head over roof', () => {
  const root = new THREE.Group()
  root.userData.ownedMats = []
  const trainBody = new THREE.MeshStandardMaterial({ color: 0xf7f9fc })
  const livery = new THREE.MeshStandardMaterial({ color: 0xedcf3b })
  root.userData.liveryMaterial = livery

  const body = new THREE.Mesh(new THREE.BoxGeometry(4, 0.02, 2.5), trainBody)
  body.position.set(0, 1.5, 1.75)
  const roof = new THREE.Mesh(new THREE.PlaneGeometry(6, 2.2), trainBody)
  roof.position.set(0, 0, 3.15)
  const cab = new THREE.Mesh(new THREE.BoxGeometry(2, 3.0, 2.66), trainBody)
  cab.name = 'cab-shell'
  cab.position.set(11.80, 0, 1.82)
  const door = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.02, 2.0), trainBody)
  door.name = 'TrainACabLeadDoor00'
  door.position.set(2, 1.49, 1.62)
  const crew = new THREE.Mesh(new THREE.BoxGeometry(0.48, 0.02, 1.72), trainBody)
  crew.name = 'metro-crew-door-plus'
  crew.position.set(11.73, 1.47, 1.66)
  const sideBand = new THREE.Mesh(new THREE.BoxGeometry(3, 0.02, 0.34), livery)
  sideBand.name = 'static_lineLivery'
  sideBand.position.set(0, 1.505, 1.05)
  root.add(body, roof, cab, door, crew, sideBand)
  root.userData.doors = [door]

  const repaint = bindTrainCityPaint(root, 'A', { trainBody })
  repaint('guangzhou', '#edcf3b')

  assert.equal(sideBand.visible, false)
  assert.ok(body.material.map)
  assert.ok(door.material.map)

  const sampleSide = (map, height, distFromNose) => {
    const t = THREE.MathUtils.clamp(1 - distFromNose / 2.0, 0, 1)
    const v = 0.5 + (0.125 + 0.355 * (1 - t))
    const x = Math.min(map.image.width - 1, Math.floor(height * map.image.width / 4))
    const y = Math.min(map.image.height - 1, Math.floor(v * map.image.height))
    const i = (y * map.image.width + x) * 4
    return Array.from(map.image.data.slice(i, i + 3))
  }
  const sampleRoof = (map, distFromNose, ny = 0) => {
    const t = THREE.MathUtils.clamp(1 - distFromNose / 2.0, 0, 1)
    const u = 0.986 - 0.18 * t
    const v = 0.5 + ny * 0.43
    const x = Math.min(map.image.width - 1, Math.floor(u * map.image.width))
    const y = Math.min(map.image.height - 1, Math.floor(v * map.image.height))
    const i = (y * map.image.width + x) * 4
    return Array.from(map.image.data.slice(i, i + 3))
  }

  // Cabin & doors: both parallel narrowed strips cover doors, old 0.88..1.05 lower area is clean
  assert.deepEqual(sampleSide(body.material.map, 1.16, 4.0), [237, 207, 59], 'narrowed lower strip on body')
  assert.deepEqual(sampleSide(body.material.map, 1.33, 4.0), [237, 207, 59], 'upper thin strip on body')
  assert.deepEqual(sampleSide(body.material.map, 0.95, 4.0), [247, 246, 239], 'old oversized lower strip removed')
  assert.deepEqual(sampleSide(door.material.map, 1.16, 4.0), [237, 207, 59], 'lower strip covers passenger doors')
  assert.deepEqual(sampleSide(door.material.map, 1.33, 4.0), [237, 207, 59], 'upper strip covers passenger doors')
  assert.deepEqual(sampleSide(door.material.map, 2.10, 4.0), [228, 231, 230], 'door window zone stays light')

  // Front strip connects flush at cab-livery-paint aft edge (dist=0.5585..0.5826, Z=1.6697..1.8035),
  // does not overshoot above Z=1.8035 at the seam, and never bleeds onto the white nose below cab-livery-paint.
  assert.deepEqual(sampleSide(body.material.map, 1.74, 0.58), [237, 207, 59], 'front strip connects flush with cab-livery-paint')
  assert.deepEqual(sampleSide(body.material.map, 1.815, 0.5826), [58, 66, 73], 'front strip top edge aligns flush at Z=1.8035 without stepping into dark mask')
  assert.deepEqual(sampleSide(body.material.map, 1.65, 0.50), [247, 246, 239], 'white cab nose below cab-livery-paint stays free of yellow wrap bleed')
  assert.deepEqual(sampleSide(body.material.map, 2.85, 1.00), [48, 53, 62], 'dark cab head fills upper side gap')
  assert.deepEqual(sampleRoof(body.material.map, 1.10, 0), [48, 53, 62], 'dark cab head wraps over cab roof centre')
  assert.deepEqual(sampleRoof(body.material.map, 1.90, 0), [237, 207, 59], 'yellow arch wraps over cab roof centre')
  // Main car roof UVs map to unpainted corner (0.995, 0.5)
  const roofUv = roof.geometry.getAttribute('uv')
  assert.ok(roofUv.getX(0) > 0.99 && Math.abs(roofUv.getY(0) - 0.5) < 1e-4, 'main car roof stays unpainted')

  for (const m of root.userData.ownedMats) m.dispose()
  for (const c of [body, roof, cab, door, crew, sideBand]) c.geometry.dispose()
  trainBody.dispose()
  livery.dispose()
})

test('standalone Type A roof modules (no cab noses) keep flat roof crown unpainted without shoulder bleed', () => {
  const root = new THREE.Group()
  root.userData.ownedMats = []
  const trainBody = new THREE.MeshStandardMaterial({ color: 0xf7f9fc })

  // Indexed mesh sharing seam vertices between flat roof crown (Z=3.15) and curved shoulder (Z<3.149),
  // matching train-a-roof-plain / train-a-roof-well / train-a-mid with zero cab noses in the scene.
  const geo = new THREE.BufferGeometry()
  const verts = new Float32Array([
    // Flat crown corners at Z=3.15, Y=±1.08
    -1.12, -1.08, 3.15,  // 0
     1.12, -1.08, 3.15,  // 1
     1.12,  1.08, 3.15,  // 2
    -1.12,  1.08, 3.15,  // 3
    // Adjacent shoulder edges at Z=3.14, Y=±1.16
    -1.12, -1.16, 3.14,  // 4
     1.12, -1.16, 3.14,  // 5
     1.12,  1.16, 3.14,  // 6
    -1.12,  1.16, 3.14,  // 7
  ])
  geo.setAttribute('position', new THREE.BufferAttribute(verts, 3))
  geo.setIndex([
    0, 1, 2, 0, 2, 3, // flat roof crown
    4, 5, 1, 4, 1, 0, // -Y shoulder sharing 0,1
    3, 2, 6, 3, 6, 7, // +Y shoulder sharing 2,3
  ])
  const roof = new THREE.Mesh(geo, trainBody)
  roof.name = 'car-roof'
  root.add(roof)

  const repaint = bindTrainCityPaint(root, 'A', { trainBody })
  repaint('guangzhou', '#edcf3b')

  const idx = roof.geometry.getIndex()
  const uv = roof.geometry.getAttribute('uv')
  const pos = roof.geometry.getAttribute('position')
  assert.ok(pos.count > 8, 'shared crown/shoulder seam vertices are split even when no cab nose is present')
  let crownTris = 0, shoulderTris = 0
  for (let t = 0; t < idx.count; t += 3) {
    const a = idx.getX(t), b = idx.getX(t + 1), c = idx.getX(t + 2)
    const isCrown = pos.getZ(a) >= 3.149 && pos.getZ(b) >= 3.149 && pos.getZ(c) >= 3.149
    if (isCrown) {
      crownTris++
      for (const vi of [a, b, c]) {
        assert.ok(uv.getX(vi) > 0.99 && Math.abs(uv.getY(vi) - 0.5) < 1e-4, 'flat roof crown stays mapped to unpainted body colour')
      }
    } else {
      shoulderTris++
      for (const vi of [a, b, c]) {
        assert.ok(uv.getX(vi) < 0.80, 'shoulder vertices stay in side-height U range')
        assert.ok(Math.abs(Math.abs(uv.getY(vi) - 0.5) - 0.48) < 1e-3, 'shoulder vertices map to outer edge (dist=2m, unpainted)')
      }
    }
  }
  assert.ok(crownTris > 0 && shoulderTris > 0, 'both crown and shoulder triangles checked')

  for (const m of root.userData.ownedMats) m.dispose()
  roof.geometry.dispose()
  trainBody.dispose()
})

test('Type A roof AC housing shells (skirt buried below Z=3.149) stay unpainted without gzA cab roof-wrap bleed', () => {
  const root = new THREE.Group()
  root.userData.ownedMats = []
  const trainBody = new THREE.MeshStandardMaterial({ color: 0xf7f9fc })

  // Mimic train-roof-ac-housing end cowl + side wall: bottom skirt buried at Z=3.13 (< 3.149),
  // rising to Z=3.19/3.23/3.29/3.41 (where height/4 = 0.80..0.85 would otherwise hit gzA's dark roof wrap).
  const geo = new THREE.BufferGeometry()
  const verts = new Float32Array([
    // End cowl hexagon at x=7.05: z_base=3.13, z_bevel_k0=3.19, z_bevel_t0=3.23
    7.05, -0.88, 3.13, // 0
    7.05, -0.88, 3.19, // 1
    7.05, -0.68, 3.23, // 2
    7.05,  0.68, 3.23, // 3
    7.05,  0.88, 3.19, // 4
    7.05,  0.88, 3.13, // 5
    // Side wall quad at x=6.83..3.17, y=+0.98, z=3.13..3.29
    6.83,  0.98, 3.13, // 6
    3.17,  0.98, 3.13, // 7
    3.17,  0.98, 3.29, // 8
    6.83,  0.98, 3.29, // 9
  ])
  geo.setAttribute('position', new THREE.BufferAttribute(verts, 3))
  geo.setIndex([
    0, 1, 2, 0, 2, 3, 0, 3, 4, 0, 4, 5, // end cowl cap (touches z=3.13 and z=3.23)
    6, 7, 8, 6, 8, 9,                   // vertical side wall (touches z=3.13 and z=3.29)
  ])
  const ac = new THREE.Mesh(geo, trainBody)
  ac.name = 'train-roof-ac-housing'
  const cab = new THREE.Mesh(new THREE.BoxGeometry(2, 3.0, 2.66), trainBody)
  cab.name = 'cab-shell'
  cab.position.set(11.80, 0, 1.82)
  root.add(ac, cab)

  const repaint = bindTrainCityPaint(root, 'A', { trainBody })
  repaint('guangzhou', '#edcf3b')

  const uv = ac.geometry.getAttribute('uv')
  const map = ac.material.map
  for (let i = 0; i < uv.count; i++) {
    const u = uv.getX(i), v = uv.getY(i)
    assert.ok(u > 0.99 && Math.abs(v - 0.5) < 1e-4, `AC vertex ${i} maps to unpainted body (${u.toFixed(4)}, ${v.toFixed(4)})`)
    const px = Math.min(map.image.width - 1, Math.floor(u * map.image.width))
    const py = Math.min(map.image.height - 1, Math.floor(v * map.image.height))
    const off = (py * map.image.width + px) * 4
    assert.deepEqual(Array.from(map.image.data.slice(off, off + 3)), [247, 246, 239], `AC vertex ${i} samples clean Guangzhou A body white`)
  }

  for (const m of root.userData.ownedMats) m.dispose()
  ac.geometry.dispose()
  cab.geometry.dispose()
  trainBody.dispose()
})
