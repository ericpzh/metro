import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { Color, CubeTexture, Mesh, MeshBasicMaterial, OrthographicCamera, PerspectiveCamera, Raycaster, Scene, Texture, TextureLoader, Vector3, Vector4 } from 'three'
import { PanoramaGround } from '../src/render/scene/systems/PanoramaGround.ts'
import { CityBlocks } from '../src/render/scene/systems/CityBlocks.ts'
import { stationFrontage } from '../src/render/scene/systems/StationFrontage.ts'
import { SkyPanorama } from '../src/render/scene/systems/SkyPanorama.ts'
import { addStationLights } from '../src/render/scene/lightRig.ts'
import { outdoorDaylight, skyIntensity } from '../src/render/scene/systems/SkySystem.ts'
import { cloneState, toState } from '../src/build/model/State.ts'
import { parse, serialize } from '../src/persistence/save.ts'
import { normalizeSkyStyle, SKY_STYLES } from '../src/sim/skyStyles.ts'
import { cameraRig } from './support/camera-rig.mjs'

const HOUR = 3600

test('frontage uses surface limits and connects only unobstructed outer road ends', () => {
  const road = {type:'road',id:'r',x:-10,y:-3,z:0,rot:3,w:20,d:6,cfg:{direction:'two-way'}}
  const cells = [{x:120,y:0,z:-12,fill:'solid'},{x:14,y:7,z:0,fill:'void'}]
  const station = {cells,modules:[road]}
  const plan = stationFrontage(station)
  assert.equal(plan.bounds.x1,28)
  assert.deepEqual(plan.links.map(l => [l.vertical,l.high,l.lo,l.hi,l.length]),
    [[false,false,-3,3,14],[false,true,-3,3,19]])
  const dug = {cells:[...cells,{x:12,y:1,z:0,fill:'void'}],modules:[road]}
  assert.deepEqual(stationFrontage(dug).links,[plan.links[0]])
  const built = {cells,modules:[road,{type:'tree',id:'t',x:13,y:0,z:0,cfg:{}}]}
  assert.deepEqual(stationFrontage(built).links,[plan.links[0]])
  assert.equal(stationFrontage({cells,modules:[{...road,z:5}]}).links.length,0)
  const city = new CityBlocks(new Vector4(),new Color())
  const camera = new PerspectiveCamera()
  city.update('cbd',plan.bounds,camera,station)
  const apron = city.getObjectByName('Station frontage')
  assert.deepEqual(new Raycaster().intersectObject(apron),[])
  const count = apron.geometry.index.count
  city.update('cbd',plan.bounds,camera,station)
  assert.equal(city.getObjectByName('Station frontage'),apron)
  city.update('cbd',plan.bounds,camera,built)
  assert.notEqual(city.getObjectByName('Station frontage').geometry.index.count,count)
  city.update('cbd',plan.bounds,camera,station)
  assert.equal(city.getObjectByName('Station frontage').geometry.index.count,count)
  city.update('cbd',null,camera,station)
  assert.equal(city.visible,false)
  city.dispose()
})

test('Tanwei joins both ends of the main boulevard and the two clear perpendicular streets', () => {
  const station = JSON.parse(readFileSync(new URL('../src/data/tanwei-station.json',import.meta.url),'utf8'))
  const before = JSON.stringify(station)
  const {links} = stationFrontage(station)
  assert.deepEqual(links.map(l=>[l.vertical,l.high,l.lo,l.hi]),[
    [true,false,-26,-20],[true,false,32,38],[false,false,15,27],[false,true,15,27],
  ])
  assert.equal(JSON.stringify(station)===before,true)
})

test('urban scenery stays outside the station, reuses models and clears near-side sight lines', () => {
  const city = new CityBlocks(new Vector4(), new Color())
  const bounds = {x0:-90, x1:89, y0:-45, y1:44}
  const camera = new OrthographicCamera()
  camera.position.set(0,-120,10)
  camera.lookAt(0,0,2)
  city.update('cbd', bounds, camera)
  assert.deepEqual(city.children.slice(0,4).map(row => row.visible), [true,false,false,false])
  const row = city.children[0]
  const meshes = []
  city.traverse(obj => { if (obj.isMesh) meshes.push(obj) })
  assert.ok(city.children[4].children.every(side=>side.visible), 'near-side streets remain visible')
  assert.ok(new Set(meshes.map(mesh => mesh.geometry)).size < meshes.length)
  city.updateMatrixWorld()
  for (const mesh of meshes) {
    mesh.geometry.computeBoundingBox()
    const box = mesh.geometry.boundingBox
    const world = box.clone().applyMatrix4(mesh.matrixWorld)
    assert.ok(world.max.x <= bounds.x0 + 1e-5 || world.min.x >= bounds.x1 + 1 - 1e-5 ||
      world.max.y <= bounds.y0 + 1e-5 || world.min.y >= bounds.y1 + 1 - 1e-5)
    assert.ok(box.min.z >= 0)
    assert.equal(mesh.parent.position.z, 1)
    assert.deepEqual(new Raycaster().intersectObject(mesh), [])
  }
  assert.ok(meshes.some(mesh => mesh.position.y >= 400), 'distant blocks reach the haze')
  const near = meshes.find(mesh => mesh.position.y===0)
  assert.ok(meshes.find(mesh => mesh.position.y === 144).geometry.index.count < near.geometry.index.count / 5)
  assert.ok(near.geometry.attributes.paint.array.some((v,i) => i%4===3 && v===4), 'street trees')
  camera.lookAt(100,0,2)
  city.update('cbd', {...bounds}, camera)
  assert.equal(city.children[0], row)
  assert.ok(city.children[3].visible)
  camera.lookAt(0,-120,0)
  city.update('cbd', bounds, camera)
  assert.ok(city.children.every(side => side.visible), 'overhead views show a complete district')
  const maxHeight = () => {
    let height=0
    city.traverse(mesh=>{
      if (!mesh.isMesh) return
      mesh.geometry.computeBoundingBox()
      height=Math.max(height,mesh.geometry.boundingBox.max.z)
    })
    return height
  }
  assert.ok(maxHeight() > 60)
  city.update('apartments', bounds, camera)
  assert.ok(maxHeight() < 32)
  for (const style of ['trees','clouds']) {
    city.update(style, bounds, camera)
    assert.equal(city.visible, false)
  }
  city.update('cbd', null, camera)
  assert.equal(city.visible, false)
  city.dispose()
})

test('urban skies never load photos and forest detail wraps around the horizon', async t => {
  const requests = []
  t.mock.method(TextureLoader.prototype, 'load', (_url, loaded) => {
    requests.push(_url)
    const texture = new Texture({ width: 1, height: 1 })
    queueMicrotask(() => loaded(texture))
    return texture
  })
  const scene = new Scene()
  const panorama = new SkyPanorama(scene, () => {})
  const clouds = new CubeTexture()
  const mesh = scene.getObjectByName('Distant sky panorama')
  const uniforms = mesh.material.uniforms
  const camera = new PerspectiveCamera()
  const renderer = { capabilities: { maxTextureSize: 8192 } }
  for (const style of ['cbd','apartments','trees']) {
    panorama.show(style, new Vector4(), new Color(), clouds)
    await Promise.resolve()
    assert.ok(panorama.show(style, new Vector4(), new Color(), clouds))
    assert.equal(uniforms.clouds.value, clouds)

    for (const sign of [-1, 1]) {
      camera.lookAt(-1, sign * 0.001, 0)
      camera.updateMatrixWorld()
      mesh.onBeforeRender(renderer, scene, camera)
      await Promise.resolve()
      if (style !== 'trees') {
        assert.equal(uniforms.panorama.value, null)
        assert.deepEqual(requests, [])
        continue
      }
      assert.deepEqual(uniforms.detailIds.value.toArray(), sign < 0
        ? [7,0,1] : [6,7,0])
    }
  }
  panorama.show('cbd', new Vector4(), new Color(), clouds)
  assert.deepEqual(uniforms.detailIds.value.toArray(), [-1,-1,-1])
  assert.equal(uniforms.panorama.value, null)
  panorama.dispose()
  clouds.dispose()
  assert.equal(scene.children.length, 0)
})

test('shallow orthographic panoramas keep the near street in frame and restore editor clipping', () => {
  const { cam, ctx } = cameraRig()
  ctx.stationData = { skyStyle: 'cbd' }
  ctx.hideUI = true
  cam.camera.position.set(0, -120, 14)
  cam.camera.lookAt(0, 0, 2)
  cam.setOrtho(true)
  cam.ortho.updateMatrixWorld()
  const bottom = new Vector3(0, -1, -1).unproject(cam.ortho)
  assert.ok(bottom.z > 1, 'the lowest ray starts above the street')
  ctx.hideGround = true
  cam.syncOrtho()
  assert.equal(cam.ortho.near, 0.1)
  ctx.hideGround = false
  ctx.hideUI = false
  cam.syncOrtho()
  assert.equal(cam.ortho.near, 0.1)
})

test('panorama pavement meets the inclusive street edges and leaves the station open', () => {
  const ground = new PanoramaGround(new MeshBasicMaterial())
  const bounds = { x0: -12, x1: 19, y0: 3, y1: 14 }
  const camera = new PerspectiveCamera(45, 2, 0.5, 2000)
  ground.update(bounds, camera)
  assert.equal(ground.geometry.index.count, 24)
  const positions = ground.geometry.attributes.position
  const version = positions.version
  camera.position.set(10, 5, 40)
  ground.update(bounds, camera)
  assert.equal(positions.version, version, 'ordinary camera movement reuses the same buffers')

  // The presentation mesh opts out of picking. Probe its triangles directly.
  const ray = new Raycaster(new Vector3(0, 0, 10), new Vector3(0, 0, -1))
  const surface = (x, y) => {
    ray.ray.origin.set(x, y, 10)
    const hits = []
    Mesh.prototype.raycast.call(ground, ray, hits)
    return hits[0]?.point.z
  }
  for (const [x, y] of [[-12.01, 8], [20.01, 8], [2, 2.99], [2, 15.01], [500, -500]]) {
    assert.equal(surface(x, y), 1)
    assert.deepEqual(ray.intersectObject(ground), [])
  }
  assert.equal(surface(19.99, 14.99), undefined)
  assert.equal(surface(0, 8), undefined)
  const ortho = new OrthographicCamera(-5000, 5000, 2000, -2000)
  ortho.position.x = 12000
  ground.update({ ...bounds, x1: 30 }, ortho)
  assert.equal(surface(25, 8), undefined)
  assert.equal(surface(16999, 8), 1)
  ground.geometry.dispose()
  ground.material.dispose()
})

test('outdoor lights dim at dusk and can restore their daytime intensities', () => {
  const scene = new Scene()
  const setDaylight = addStationLights(scene)
  const noon = scene.children.map(light => light.intensity)
  setDaylight(outdoorDaylight(18 * HOUR))
  const dusk = scene.children.map(light => light.intensity)
  setDaylight(outdoorDaylight(0))
  scene.children.forEach((light, index) => {
    assert.ok(dusk[index] < noon[index] && dusk[index] > light.intensity)
    assert.ok(light.intensity < noon[index] / 10)
  })
  setDaylight(outdoorDaylight(12 * HOUR))
  assert.deepEqual(scene.children.map(light => light.intensity), noon)
})

test('sky style survives cloning and save/reopen, with clouds for legacy saves', () => {
  const legacy = toState({ name: 'Station', seed: 1, cells: [], modules: [], lines: [] })
  for (const skyStyle of SKY_STYLES) {
    const saved = serialize(cloneState({ ...legacy, skyStyle }))
    const opened = parse(saved)
    assert.ok(opened.ok)
    assert.equal(opened.state.skyStyle, skyStyle)
  }
  const opened = parse(serialize(legacy))
  assert.ok(opened.ok)
  assert.equal(normalizeSkyStyle(opened.state.skyStyle), 'clouds')
})

test('sky has bright days, dark nights and gradual dawn/dusk', () => {
  const noon = skyIntensity(12 * HOUR)
  const midnight = skyIntensity(0)
  assert.equal(noon, 1)
  assert.ok(midnight > 0 && midnight < noon / 20, 'cloud silhouettes remain faintly visible at night')
  assert.equal(skyIntensity(23 * HOUR), midnight)
  for (const hour of [5.25, 5.5, 6, 6.5, 6.75]) {
    assert.ok(skyIntensity((hour - .01) * HOUR) < skyIntensity(hour * HOUR), 'dawn brightens gradually')
    assert.ok(skyIntensity((hour + 12 - .01) * HOUR) > skyIntensity((hour + 12) * HOUR), 'dusk darkens gradually')
  }
})

test('sky follows SIM time across midnight, backwards seeks and multiple days', () => {
  for (const hour of [0, 5.5, 6, 12, 17.5, 18.5, 23.99]) {
    const expected = skyIntensity(hour * HOUR)
    for (const day of [-2, -1, 0, 1, 12]) {
      assert.ok(Math.abs(skyIntensity((day * 24 + hour) * HOUR) - expected) < 1e-10)
    }
  }
  const paused = skyIntensity(18 * HOUR)
  skyIntensity(12 * HOUR)
  assert.equal(skyIntensity(18 * HOUR), paused, 'seeking back restores the same sky')
  assert.equal(skyIntensity(24 * HOUR - 1), skyIntensity(24 * HOUR), 'no midnight flash')
})

test('SceneRenderer applies night daylight only in Hide UI mode and keeps editing bright as daytime', () => {
  const src = readFileSync(new URL('../src/render/scene/SceneRenderer.ts', import.meta.url), 'utf8')
  assert.match(src, /!this\.standalonePresentation\s*&&\s*this\.ctx\.hideUI\s*\?\s*this\.daylight\s*:\s*1/,
    'night lighting must only apply in Hide UI mode; normal editing mode stays at full daytime brightness')
})
