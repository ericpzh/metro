import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { Color, CubeTexture, Mesh, MeshBasicMaterial, OrthographicCamera, PerspectiveCamera, Raycaster, Scene, Texture, TextureLoader, Vector3, Vector4 } from 'three'
import { PanoramaGround } from '../src/render/scene/systems/PanoramaGround.ts'
import { SkyPanorama } from '../src/render/scene/systems/SkyPanorama.ts'
import { addStationLights } from '../src/render/scene/lightRig.ts'
import { outdoorDaylight, skyIntensity } from '../src/render/scene/systems/SkySystem.ts'
import { cloneState, toState } from '../src/build/model/State.ts'
import { parse, serialize } from '../src/persistence/save.ts'
import { normalizeSkyStyle, SKY_STYLES } from '../src/sim/skyStyles.ts'
import { cameraRig } from './support/camera-rig.mjs'

const HOUR = 3600

test('photo detail wraps within the selected repeats and the same cloud sky survives style changes', async t => {
  t.mock.method(TextureLoader.prototype, 'load', (_url, loaded) => {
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
  for (const [style, left, right] of [['cbd', 2, 5], ['apartments', 1, 6], ['trees', 0, 7]]) {
    panorama.show(style, new Vector4(), new Color(), clouds)
    await Promise.resolve()
    assert.ok(panorama.show(style, new Vector4(), new Color(), clouds))
    assert.equal(uniforms.clouds.value, clouds)
    assert.equal(uniforms.strip.value.x, left / 8)
    assert.equal(uniforms.strip.value.y, (right - left + 1) / 8)
    for (const sign of [-1, 1]) {
      camera.lookAt(-1, sign * 0.001, 0)
      camera.updateMatrixWorld()
      mesh.onBeforeRender(renderer, scene, camera)
      await Promise.resolve()
      assert.deepEqual(uniforms.detailIds.value.toArray(), sign < 0
        ? [right, left, left + 1] : [right - 1, right, left])
    }
  }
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
