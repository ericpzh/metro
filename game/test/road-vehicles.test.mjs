import { readFileSync } from 'node:fs'
import { registerParkedModel, parkedModelReady } from '../src/render/blenderVehicles.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import * as THREE from 'three'
import { ROAD_VEHICLE_VARIANTS, roadVehicleParts, roadVehicleVariant } from '../src/render/models/pieces/RoadVehicleModel.ts'
import { INK } from '../src/render/models/pieces/vehicles/VehicleKit.ts'
import { PARKED_VEHICLES, MOVING_TRAFFIC_VARIANTS, VEHICLE_PAINTS, CITY_PLATE_RULES, CITY_BUS_LIVERIES, generateCityPlate, paintForMaterial, vehicleBody, hasVehicleMesh } from '../src/sim/parkedVehicles.ts'
import { CITY_STYLE_IDS } from '../src/sim/cityStyles.ts'
import { plateStyleForVariant, randomPlateCode } from '../src/render/licensePlate.ts'
import { familyFor, familyOptions, folderForModule } from '../src/app/store/catalog.ts'
import { paletteIdForModule } from '../src/app/tools/PickTool.ts'
import { createModule } from '../src/build/model/Equipment.ts'
import { moduleFootprint } from '../src/sim/placement.ts'
import { RoadTrafficSystem } from '../src/render/scene/systems/RoadTrafficSystem.ts'

function model(variant, detail = 'high') {
  const group = new THREE.Group(), parts = roadVehicleParts(variant, detail)
  for (const part of parts) group.add(new THREE.Mesh(part.geometry, part.material))
  group.updateMatrixWorld(true)
  return { group, parts, bounds: new THREE.Box3().setFromObject(group), dispose() { for (const p of parts) { p.geometry.dispose(); p.material.dispose() } } }
}
const ray = (group, origin, direction) => new THREE.Raycaster(new THREE.Vector3(...origin), new THREE.Vector3(...direction)).intersectObject(group, true)

test('six vehicle variants have finite outward geometry, grounded tires and bounded instanced material bins across High, Balanced, and Low', () => {
  for (const variant of ROAD_VEHICLE_VARIANTS) {
    const high = model(variant, 'high'), balanced = model(variant, 'balanced'), low = model(variant, 'low')
    try {
      for(const [detail,m] of [['high',high],['balanced',balanced],['low',low]]) {
        assert.ok(m.parts.length <= 10)
        assert.ok(Math.abs(m.bounds.min.z) < .001, `${variant} ${detail}: tires contact the road`)
        assert.ok(m.bounds.max.x - m.bounds.min.x < (variant.startsWith('bus') ? 3 : variant === 'suv' || variant === 'sedan' ? 2.3 : 1))
        const maxLength = variant.startsWith('bus') ? 10.2 : variant === 'sedan' ? 5.01 : variant === 'suv' ? 4.3 : 1.95
        assert.ok(m.bounds.max.y - m.bounds.min.y < maxLength, `${variant} ${detail}: queue footprint`)
        let triangles = 0
        for (const {geometry, material} of m.parts) {
          triangles += geometry.index.count / 3
          assert.ok([...geometry.attributes.position.array, ...geometry.attributes.normal.array].every(Number.isFinite))
          assert.equal(material.opacity, 1); assert.equal(material.depthWrite, true)
          assert.equal(material.side, THREE.FrontSide)
        }
        assert.ok(m.parts.some(p => p.material.color.getHSL({}).s > .5))
        assert.ok(triangles < (variant === 'sedan' ? 29000 : 16000), `${variant} ${detail}: bounded repeated road geometry (${triangles})`)
        assert.ok(ray(m.group, [0, 8, variant.startsWith('bus') ? 2 : 1.1], [0,-1,0]).length, `${variant} ${detail}: front faces are outward`)
      }
      const count = m => m.parts.reduce((n,{geometry})=>n+geometry.index.count/3,0)
      assert.ok(count(low) <= count(balanced) && count(balanced) <= count(high), `${variant}: tier order ${count(low)} <= ${count(balanced)} <= ${count(high)}`)
      assert.ok(count(low) <= Math.floor(count(high) * .1), `${variant}: Low stays within 10% of High (${count(low)}/${count(high)})`)
      assert.equal(count(high), { suv:6524, sedan:26728, 'bus-orange':13256, 'bus-mosaic':13439, moped:13772, bicycle:10700 }[variant], 'High procedural mesh count')
      for (const axis of ['x','y','z']) {
        assert.ok(Math.abs(high.bounds.min[axis]-low.bounds.min[axis]) < .08, `${variant}: Low retains minimum ${axis}`)
        assert.ok(Math.abs(high.bounds.max[axis]-low.bounds.max[axis]) < .08, `${variant}: Low retains maximum ${axis}`)
      }
    } finally { high.dispose(); balanced.dispose(); low.dispose() }
  }
})

test('car variants retain exposed wheels, sloping front glazing and distinct SUV/fastback rooflines', () => {
  for (const detail of ['high','balanced','low']) {
  const suv = model('suv', detail), sedan = model('sedan', detail)
  try {
    assert.ok(suv.bounds.max.z - sedan.bounds.max.z > .2)
    for (const [m,r] of [[suv,.35],[sedan,.358]]) {
      for (const s of [-1,1]) {
        const hit = ray(m.group, [s * 2,m === sedan ? 1.47 : 1.3,r + (m === sedan ? .035 : 0)], [-s,0,0])[0]
        assert.equal(hit.object.material.color.getHex(), INK.metal, 'wheel hubs remain visible through the arch')
      }
      assert.equal(ray(m.group, [0,3,1.25], [0,-1,0])[0].object.material.color.getHex(), INK.glass)
      if (m === sedan) {
        assert.ok(Math.abs(m.bounds.max.y - m.bounds.min.y - 4.997) < .015)
        assert.ok(Math.abs(m.bounds.max.z - 1.44) < .01)
        assert.ok(m.parts.some(p => p.material.name === 'lamp' && p.material.emissiveIntensity > 1))
        assert.equal(ray(m.group, [0,-3,.88], [0,1,0])[0].object.material.color.getHex(), INK.tail)
        continue
      }
      assert.equal(ray(m.group, [.4,3,.52], [0,-1,0])[0].object.material.color.getHex(), INK.glass,'lower grille stands in front of the nose shell')
      assert.equal(ray(m.group, [.5,3,.76], [0,-1,0])[0].object.material.color.getHex(), INK.lamp,'headlight strip clears the tapered nose')
      assert.equal(ray(m.group, [.5,-3,.81], [0,1,0])[0].object.material.color.getHex(), INK.tail,'rear lamps are outside the tail shell')
    }
  } finally { suv.dispose(); sedan.dispose() }
  }
})

test('buses keep front LED/lamps exposed and doors only on the curb side', () => {
  for (const detail of ['high','balanced','low']) for (const variant of ['bus-orange','bus-mosaic']) {
    const m=model(variant, detail)
    try {
      assert.equal(ray(m.group, [.18,6,2.54], [0,-1,0])[0].object.material.color.getHex(), INK.amber)
      assert.equal(ray(m.group, [.7,6,.88], [0,-1,0])[0].object.material.color.getHex(), INK.lamp)
      for(const y of [.1,3.79]) {
        assert.equal(ray(m.group, [2,y+.27,1.1], [-1,0,0])[0].object.material.color.getHex(), INK.glass)
        assert.notEqual(ray(m.group, [-2,y+.27,1.1], [1,0,0])[0].object.material.color.getHex(), INK.glass)
      }
      for(const s of [-1,1]) assert.equal(ray(m.group, [s*2,3.04,.82], [-s,0,0])[0].object.material.color.getHex(),INK.rubber,'upper tire is exposed inside the wheel arch')
      for(const s of [-1,1]) assert.equal(ray(m.group, [s*2,-2.74,.82], [-s,0,0])[0].object.material.color.getHex(),variant === 'bus-mosaic' ? INK.accent : INK.pale,'arch trim faces outward on both sides')
    } finally {m.dispose()}
  }
})

test('bicycle has open spoke wheels and a basket; moped has a leg shield and rear top box', () => {
  for (const detail of ['high','balanced','low']) {
  const bike=model('bicycle', detail), moped=model('moped', detail)
  try {
    assert.equal(ray(bike.group, [1,.78,.4], [-1,0,0]).length,0,'space between bicycle spokes stays open')
    for(const side of [-1,1])assert.equal(ray(bike.group,[side,.62+.31,.33],[-side,0,0])[0]?.object.material.color.getHex(),INK.rubber,'both tire sidewalls face outward')
    assert.ok(ray(moped.group, [1,.76,.24], [-1,0,0]).length,'moped retains a solid tire')
    assert.ok(ray(bike.group, [1,.92,1.13], [-1,0,0]).length,'basket front upper wire')
    assert.ok(ray(moped.group, [1,-.77,1.04], [-1,0,0]).length,'rear top box')
    assert.equal(ray(bike.group, [1,-.77,1.04], [-1,0,0]).length,0,'bicycle has no luggage box')
  } finally { bike.dispose(); moped.dispose() }
  }
})

test('seeded appearance includes diverse moving variants, and actual instance packing renders lazy pools with rolling axles', () => {
  for (const kind of ['car','bus','scooter']) {
    const selected = Array.from({length:100},(_,id)=>roadVehicleVariant(kind,id,42))
    assert.equal(new Set(selected).size,2)
    assert.deepEqual(selected,Array.from({length:100},(_,id)=>roadVehicleVariant(kind,id,42)))
  }
  assert.equal(roadVehicleVariant('bike',1,42),'bicycle')
  const road={id:'street',type:'road',x:0,y:0,z:0,rot:0,w:24,d:1000,cfg:{direction:'two-way',roadside:'bike-lane'}}
  const ctx={scene:new THREE.Scene(),stationData:{modules:[road],seed:42},lastStateTime:0,stateIntervalMs:1000,activeZ:0,ghost:false,hideGround:false,cutaway:false}
  const root=new THREE.Group();root.userData.moduleId=road.id
  const roots=new Set([root])
  const system=new RoadTrafficSystem(ctx)
  try {
    system.setSimTime(100);system.update(1000,roots)
    const verifyTier = (detail) => {
      const meshes = ctx.scene.children[0].children
      assert.ok(meshes.length > 0 && meshes.every(m => m.userData.vehicleDetail === detail), `only ${detail} vehicle tier is resident`)
      const activeVariants = new Set(meshes.filter(m => m.count > 0).map(m => m.userData.vehicleVariant))
      assert.ok(activeVariants.size >= 15, `broad moving fleet renders (${activeVariants.size}/${MOVING_TRAFFIC_VARIANTS.length})`)
      for (const variant of activeVariants) {
        assert.ok(MOVING_TRAFFIC_VARIANTS.includes(variant), `variant ${variant} is in MOVING_TRAFFIC_VARIANTS`)
        const bins = meshes.filter(m => m.userData.vehicleVariant === variant)
        assert.ok(bins.every(m => m.material.depthWrite && !m.material.transparent))
        const expectedAxles = variant === 'mixer' && parkedModelReady('mixer', detail) ? 3 : 2
        assert.equal(new Set(bins.flatMap(m => m.geometry.userData.axle ? [m.geometry.userData.axle.y] : [])).size, expectedAxles, `${variant} ${detail} axles`)
      }
      const counts = new Map()
      for (const mesh of meshes) {
        const v = `${mesh.userData.vehicleVariant}:${mesh.userData.vehicleDetail}`
        if (counts.has(v)) assert.equal(mesh.count, counts.get(v), 'all material bins pack the same variant/detail instances')
        counts.set(v, mesh.count)
      }
      return meshes.slice()
    }
    const highMeshes = verifyTier('high')
    const allocations = highMeshes.map(m => m.instanceMatrix), versions = allocations.map(a => a.version)
    system.update(2000, roots)
    assert.deepEqual(ctx.scene.children[0].children.map(m => m.instanceMatrix), allocations)
    assert.deepEqual(allocations.map(a => a.version), versions, 'paused variants do not upload buffers')

    const wheel = highMeshes.find(m => m.userData.vehicleVariant === 'sedan' && m.geometry.userData.axle)
    const before = new THREE.Matrix4(), after = new THREE.Matrix4()
    wheel.getMatrixAt(0, before)
    system.setSimTime(100.5)
    system.update(3000, roots)
    wheel.getMatrixAt(0, after)
    const delta = before.invert().multiply(after)
    const travel = Math.hypot(delta.elements[13], delta.elements[14])
    assert.ok(travel > 0)
    assert.ok(Math.abs(delta.elements[5] - Math.cos(travel / wheel.geometry.userData.axle.radius)) < .001)

    // Switching tiers unloads previous geometry/materials cleanly and loads only the newly selected tier.
    const highReleases = []
    for (const mesh of highMeshes) for (const resource of [mesh, mesh.geometry, mesh.material]) { const record = { count: 0 }; highReleases.push(record); resource.addEventListener('dispose', () => record.count++) }
    ctx.graphicsQuality = 'balanced'; system.update(2000, roots)
    assert.ok(highReleases.every(r => r.count === 1), 'switching away from High releases every High vehicle resource once')
    const balancedMeshes = verifyTier('balanced')

    ctx.graphicsQuality = 'low'; system.update(2000, roots)
    const lowMeshes = verifyTier('low')
    assert.notEqual(lowMeshes[0], balancedMeshes[0])

    const releases = []
    for (const mesh of lowMeshes) for (const resource of [mesh, mesh.geometry, mesh.material]) { const record = { count: 0 }; releases.push(record); resource.addEventListener('dispose', () => record.count++) }
    system.dispose(); assert.ok(releases.every(r => r.count === 1), 'each variant instance/geometry/material is released once')
  } finally { if(ctx.scene.children.length)system.dispose() }
})

test('parked variants cover their rotated beds and use unlit, stationary fallbacks', () => {
  const family = familyFor('parked-sedan')
  assert.equal(family.key, 'parked-vehicle')
  assert.equal(familyOptions(family).length, PARKED_VEHICLES.length)
  for (const { variant, w, d, height } of PARKED_VEHICLES) {
    for (const rot of [0, 1, 2, 3]) {
      const mod = createModule('parked-' + variant, 9, 11, 0, 'park', rot)
      assert.equal(folderForModule('parked-' + variant), 'street')
      assert.equal(paletteIdForModule(mod), 'parked-' + variant)
      assert.equal(mod.cfg.variant, variant)
      const cells = moduleFootprint(mod)
      assert.equal(cells.length, w*d)
      assert.equal(new Set(cells.map(c => c[0])).size, rot % 2 ? d : w)
    }
    for (const tier of ['low', 'balanced', 'high']) {
      const parts = roadVehicleParts(variant, tier, 'parked')
      for (const { geometry, material } of parts) {
        geometry.computeBoundingBox()
        assert.ok(geometry.boundingBox.max.z <= height + .01, variant)
        assert.equal(geometry.userData.axle, undefined)
        assert.equal(material.emissiveIntensity, 0)
        assert.notEqual(material.name, 'skin')
        assert.notEqual(material.name, 'plate')
        geometry.dispose()
        material.dispose()
      }
    }
  }
})

test('Blender parked fleet loads all detail tiers and preserves grounded geometry and independent materials', async () => {
  for (const { variant, w, d, height } of PARKED_VEHICLES) {
    let previous = 0, lowCount = 0
    for (const tier of ['low','balanced','high']) {
      if (!hasVehicleMesh(variant, tier)) continue
      const key = tier + '/' + vehicleBody(variant)
      if (!parkedModelReady(variant, tier)) {
        const b = readFileSync(new URL('../public/vehicles/' + key + '.glb', import.meta.url))
        await registerParkedModel(key, b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength))
      }
      const parts = roadVehicleParts(variant, tier, 'parked')
      const bounds = new THREE.Box3()
      let count = 0
      assert.ok(parts.length <= 12, key + ' parts ' + parts.length)
      const plateStyle = plateStyleForVariant(variant)
      if (plateStyle) {
        const plate = parts.find(p => p.material.name === 'plate')
        assert.ok(plate && plate.geometry.attributes.uv?.count > 0, key + ' UV-mapped license plate')
      } else {
        assert.ok(!parts.some(p => p.material.name === 'plate'), key)
      }
      if (variant === 'taxi' || variant === 'taxi-yellow') {
        const base = parts.find(p => p.material.name === 'paint').material.color
        const lower = parts.find(p => p.material.name === 'contrast').material.color
        assert.equal(base.equals(lower), variant === 'taxi-yellow', variant)
      }
      if (VEHICLE_PAINTS[variant]) {
        assert.equal(parts.find(p => p.material.name === 'paint').material.color.getHex(), VEHICLE_PAINTS[variant].color, variant)
      }
      if (variant.endsWith('-rider')) {
        const rider = parts.find(p => p.material.name === 'rider')
        assert.ok(rider.geometry.attributes.uv.count > 0, key)
        const moving = roadVehicleParts(variant.split('-')[0], tier, 'traffic')
        assert.equal(new Set(moving.filter(p => p.geometry.userData.axle).map(p => p.geometry.userData.axle.y)).size, 2)
        assert.ok(moving.some(p => p.material.name === 'rider'))
        for (const {geometry,material} of moving) { geometry.dispose(); material.dispose() }
      }
      for (const {geometry,material} of parts) {
        geometry.computeBoundingBox()
        bounds.union(geometry.boundingBox)
        count += geometry.index.count / 3
        assert.equal(material.emissiveIntensity, 0)
        assert.equal(geometry.userData.axle, undefined)
        assert.ok(geometry.attributes.normal.array.every(Number.isFinite))
      }
      assert.ok(count > previous && count < 55000, key)
      if (tier === 'low') lowCount = count
      if (tier === 'high' && ROAD_VEHICLE_VARIANTS.includes(variant)) {
        assert.ok(lowCount <= count * .1, key + ' Low triangle budget')
      }
      previous = count
      assert.ok(Math.abs(bounds.min.z) < .001 && bounds.max.z < height, key)
      assert.ok(bounds.max.y - bounds.min.y <= w && bounds.max.x - bounds.min.x <= d+.25, key)
      if (variant === 'suv' || variant === 'sedan') {
        const paint = parts.find(p => p.material.name === 'paint').material
        assert.ok(bounds.max.y - bounds.min.y > 4.98)
        assert.ok(variant === 'suv' ? paint.color.g > paint.color.b : paint.color.g < paint.color.b)
      }
      // Raycast from both kerbs with normal front-face culling. An inverted
      // tyre will only hit its far side or the recessed wheelhouse backing.
      if (variant.startsWith('bus-') || variant === 'mpv') {
        const bus = variant.startsWith('bus-')
        const [radius, width] = bus ? [.46, 1.054] : [.351, .805]
        const rubber = parts.find(p => p.material.name === 'rubber')
        const tyre = new THREE.Mesh(rubber.geometry, rubber.material)
        assert.equal(tyre.material.side, THREE.FrontSide)
        for (const side of [-1, 1]) for (const y of bus ? [-2.74, 2.68] : [-1.51, 1.47]) {
          const hit = ray(tyre, [side * 2, y, radius * 1.84], [-side, 0, 0])[0]
          assert.ok(hit && side * hit.point.x > width, key + ' near tyre sidewall')
        }
      }
      const copy = roadVehicleParts(variant, tier, 'parked')
      assert.notEqual(parts[0].material, copy[0].material)
      assert.notEqual(parts[0].geometry, copy[0].geometry)
      for (const {geometry,material} of [...parts,...copy]) { geometry.dispose(); material.dispose() }
    }
  }
})

test('Chinese GA 36-2018 random license plate generator obeys EV, PHEV, and gas rules', () => {
  for (const style of ['ev-small', 'phev-small', 'gas-small', 'ev-large', 'gas-large']) {
    const seen = new Set()
    for (let i = 0; i < 40; i++) {
      const code = randomPlateCode(style, `seed-${style}-${i}`)
      assert.ok(!/[IO]/.test(code), `${style} omits I/O: ${code}`)
      if (style === 'ev-small') assert.match(code, /^D[A-HJ-NP-Z0-9]\d{4}$/, code)
      else if (style === 'phev-small') assert.match(code, /^F[A-HJ-NP-Z0-9]\d{4}$/, code)
      else if (style === 'ev-large') assert.match(code, /^\d{5}D$/, code)
      else assert.match(code, /^[A-HJ-NP-Z0-9]{5}$/, code)
      seen.add(code)
    }
    assert.ok(seen.size > 30, `${style} generates varied random plates`)
  }
  assert.equal(plateStyleForVariant('sedan'), 'ev-small')
  assert.equal(plateStyleForVariant('sedan-red'), 'gas-small')
  assert.equal(plateStyleForVariant('suv'), 'phev-small')
  assert.equal(plateStyleForVariant('suv-blue'), 'gas-small')
  assert.equal(plateStyleForVariant('bus-red'), 'ev-large')
  assert.equal(plateStyleForVariant('flatbed'), 'gas-large')
  assert.equal(plateStyleForVariant('box-truck'), 'ev-small')
  assert.equal(plateStyleForVariant('box-truck-orange'), 'gas-large')
  assert.equal(plateStyleForVariant('moped'), null)
  assert.equal(plateStyleForVariant('bicycle-rider'), null)
})

test('all 12 CityStyles enforce researched license plate prefixes and distinct city bus liveries', () => {
  assert.equal(CITY_STYLE_IDS.length, 12)
  const expectedProvince = {
    guangzhou: '粤', shenzhen: '粤', shanghai: '沪', beijing: '京',
    chengdu: '川', chongqing: '渝', wuhan: '鄂', nanjing: '苏',
    tianjin: '津', hangzhou: '浙', xian: '陕', zhengzhou: '豫',
  }
  for (const city of CITY_STYLE_IDS) {
    const rule = CITY_PLATE_RULES[city]
    assert.equal(rule.province, expectedProvince[city], city)
    for (let i = 0; i < 20; i++) {
      const sedanP = generateCityPlate('sedan', city, `s-${i}`)
      const redP = generateCityPlate('sedan-red', city, `r-${i}`)
      const taxiP = generateCityPlate('taxi-yellow', city, `t-${i}`)
      const busP = generateCityPlate('bus-orange', city, `b-${i}`)
      assert.equal(sedanP.province, expectedProvince[city])
      assert.equal(sedanP.style, 'ev-small')
      assert.equal(redP.style, 'gas-small')
      assert.equal(taxiP.style, 'ev-small')
      assert.equal(busP.style, 'ev-large')
      assert.ok(rule.regular.includes(sedanP.cityLetter), `${city} regular ${sedanP.full}`)
      assert.ok(rule.taxi.includes(taxiP.cityLetter), `${city} taxi ${taxiP.full}`)
      assert.ok(rule.bus.includes(busP.cityLetter), `${city} bus ${busP.full}`)
      assert.ok(!/[IO]/.test(sedanP.code) && !/[IO]/.test(redP.code))
    }
    // Special real-world prefix invariants from #58:
    if (city === 'beijing') {
      assert.equal(generateCityPlate('taxi', 'beijing', 'k1').cityLetter, 'B')
      assert.equal(generateCityPlate('bus-red', 'beijing', 'k1').cityLetter, 'A')
    }
    if (city === 'tianjin') {
      assert.equal(generateCityPlate('taxi-yellow', 'tianjin', 'k1').cityLetter, 'E')
    }
    if (city === 'shanghai') {
      for (let i = 0; i < 60; i++) {
        assert.notEqual(generateCityPlate('sedan', 'shanghai', `sh-${i}`).cityLetter, 'C')
      }
    }
    // Bus livery table exists for all 3 bus variants in every city:
    for (const bv of ['bus-orange', 'bus-red', 'bus-mosaic']) {
      const liv = CITY_BUS_LIVERIES[city][bv]
      assert.ok(typeof liv.paint === 'number' && typeof liv.pale === 'number', `${city} ${bv}`)
    }
  }

  // Guangzhou keeps default baked bus colors (undefined override), while other cities override cleanly.
  assert.equal(paintForMaterial('bus-orange', 'paint', 'guangzhou'), undefined)
  assert.equal(paintForMaterial('bus-orange', 'paint', 'shenzhen'), 0x0077d4)
  assert.equal(paintForMaterial('bus-orange', 'paint', 'shanghai'), 0x189e68)
  assert.equal(paintForMaterial('bus-red', 'paint', 'beijing'), 0xb82028)
  assert.equal(paintForMaterial('bus-orange', 'paint', 'tianjin'), 0x8f2438)

  // Moving Blender buses AND parked buses respond to cityStyle overrides (Guangzhou keeps baked orange).
  const bjMoving = roadVehicleParts('bus-orange', 'high', 'traffic', undefined, 'beijing')
  const gzMoving = roadVehicleParts('bus-orange', 'high', 'traffic', undefined, 'guangzhou')
  try {
    assert.equal(bjMoving.find(p => p.material.name === 'paint').material.color.getHex(), 0x1d7ed4)
    const gzPaint = gzMoving.find(p => p.material.name === 'paint').material.color
    assert.ok(gzPaint.r > 0.85 && gzPaint.g > 0.1 && gzPaint.b < 0.15, `Guangzhou bus remains vibrant orange (#${gzPaint.getHexString()})`)
  } finally {
    for (const { geometry, material } of [...bjMoving, ...gzMoving]) { geometry.dispose(); material.dispose() }
  }

  // RoadTrafficSystem rebuilds moving bus liveries dynamically when stationData.cityStyle switches.
  const road = { id: 'street', type: 'road', x: 0, y: 0, z: 0, rot: 0, w: 24, d: 400, cfg: { direction: 'two-way' } }
  const ctx = {
    scene: new THREE.Scene(),
    stationData: { modules: [road], seed: 42, cityStyle: 'guangzhou' },
    lastStateTime: 0, stateIntervalMs: 1000, activeZ: 0, ghost: false, hideGround: false, cutaway: false,
  }
  const root = new THREE.Group(); root.userData.moduleId = road.id
  const roots = new Set([root])
  const sys = new RoadTrafficSystem(ctx)
  try {
    sys.setSimTime(100); sys.update(1000, roots)
    const gzBusPaint = ctx.scene.children[0].children.find(m => m.userData.vehicleVariant === 'bus-orange' && m.material.name === 'paint')
    assert.ok(gzBusPaint, 'bus-orange active on 400 m arterial')
    assert.ok(gzBusPaint.material.color.r > 0.85 && gzBusPaint.material.color.b < 0.15)
    ctx.stationData = { modules: [road], seed: 42, cityStyle: 'shanghai' }
    sys.update(2000, roots)
    const shBusPaint = ctx.scene.children[0].children.find(m => m.userData.vehicleVariant === 'bus-orange' && m.material.name === 'paint')
    assert.equal(shBusPaint.material.color.getHex(), 0x189e68)
    assert.equal(shBusPaint.userData.vehicleCity, 'shanghai')
  } finally { sys.dispose() }
})
