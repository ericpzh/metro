// Export the 22 non-Guangzhou city bus stop shelters (11 cities × short/long)
// from the game's real Three.js `buildModule` pipeline for Unity 6 URP.
//
// Guangzhou stays on the canonical `busstop-short.glb` / `busstop-long.glb`
// assets exported by `export-canopy.mjs`.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdir, writeFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { Canvas, ImageData, createCanvas, loadImage } from '@napi-rs/canvas'
import validator from 'gltf-validator'

const DETAIL = process.env.METRO_MODEL_DETAIL || 'high'
const IS_HIGH = DETAIL === 'high'

let seed = 0x9e3779b9
Math.random = () => {
  seed = (seed + 0x6d2b79f5) >>> 0
  let t = seed
  t = Math.imul(t ^ (t >>> 15), t | 1)
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296
}

globalThis.HTMLCanvasElement = Canvas
globalThis.ImageData = ImageData
let encodeQueue = Promise.resolve()
let readQueue = Promise.resolve()
globalThis.document = {
  createElement(name) {
    assert.equal(name, 'canvas')
    const canvas = createCanvas(1, 1)
    Object.defineProperty(canvas, 'data', { value: undefined })
    canvas.toBlob = (callback, mime) => {
      const task = encodeQueue.then(() => canvas.encode(mime === 'image/jpeg' ? 'jpeg' : 'png'))
      encodeQueue = task.catch(() => {})
      task.then(bytes => callback(new Blob([bytes], { type: mime })))
    }
    return canvas
  },
}
globalThis.FileReader = class {
  readAsArrayBuffer(blob) {
    const task = readQueue.then(() => blob.arrayBuffer())
    readQueue = task.catch(() => {})
    task.then(result => {
      this.result = result
      this.onloadend?.()
    })
  }
}

const gameRequire = createRequire(new URL('../../game/package.json', import.meta.url))
const THREE = await import(new URL('../../game/node_modules/three/build/three.module.js', import.meta.url).href)
const { GLTFExporter } = await import(pathToFileURL(gameRequire.resolve('three/addons/exporters/GLTFExporter.js')).href)
const { createModelMaterials, C } = await import('../../game/src/render/models/PieceBuilder.ts')
const { createModule } = await import('../../game/src/build/model/Equipment.ts')
const { buildModule } = await import('../../game/src/render/models.ts')
const { croppedPlane, panelUvWindow } = await import('../../game/src/render/panelUv.ts')
const { AD_POSTERS } = await import('../../game/src/sim/billboards.ts')
const { CITY_STYLE_IDS } = await import('../../game/src/sim/cityStyles.ts')

const SAMPLE_STATIONS = {
  shenzhen: { name: '福田', nameEn: 'Futian' },
  shanghai: { name: '人民广场', nameEn: "People's Square" },
  beijing: { name: '西直门', nameEn: 'Xizhimen' },
  chengdu: { name: '天府广场', nameEn: 'Tianfu Square' },
  chongqing: { name: '较场口', nameEn: 'Jiaochangkou' },
  wuhan: { name: '洪山广场', nameEn: 'Hongshan Square' },
  nanjing: { name: '新街口', nameEn: 'Xinjiekou' },
  tianjin: { name: '天津站', nameEn: 'Tianjin Station' },
  hangzhou: { name: '武林广场', nameEn: 'Wulin Square' },
  xian: { name: '钟楼', nameEn: 'Bell Tower' },
  zhengzhou: { name: '二七广场', nameEn: 'Erqi Square' },
}

const NON_GUANGZHOU = CITY_STYLE_IDS.filter(city => city !== 'guangzhou')
for (const city of NON_GUANGZHOU) assert.ok(SAMPLE_STATIONS[city], `missing sample station for ${city}`)

const mats = createModelMaterials()
mats.steel.map?.dispose()
mats.steel.map = null
mats.steel.color.setHex(C.steel)
mats.steel.needsUpdate = true
const concrete = new THREE.MeshStandardMaterial({ color: 0x8d9299, roughness: 0.9, metalness: 0.05, name: 'concrete' })

const POSTER_SLUG = AD_POSTERS.find(p => p.shapes.includes('landscape'))?.slug
assert.ok(POSTER_SLUG, 'no landscape ad poster')

async function decodePoster(slug, maxEdge = 512) {
  const image = await loadImage(new URL(`../../game/src/assets/posters/${slug}.webp`, import.meta.url))
  const scale = Math.min(1, maxEdge / Math.max(image.width, image.height))
  const w = Math.max(1, Math.round(image.width * scale))
  const h = Math.max(1, Math.round(image.height * scale))
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  const g = canvas.getContext('2d')
  g.drawImage(image, 0, 0, w, h)
  const texture = new THREE.CanvasTexture(canvas)
  texture.colorSpace = THREE.SRGBColorSpace
  texture.anisotropy = 1
  return { slug, texture, imageAspect: image.width / image.height }
}

const poster = await decodePoster(POSTER_SLUG, 512)
function createAdArt(campaign) {
  let material
  const geometries = new Map()
  return {
    async load() {},
    adFace(_slug, w, h) {
      if (!material) {
        material = new THREE.MeshBasicMaterial({ map: campaign.texture, side: THREE.FrontSide, name: 'busstopPoster' })
      }
      const key = `${w.toFixed(3)}x${h.toFixed(3)}`
      let geometry = geometries.get(key)
      if (!geometry) {
        geometry = croppedPlane(w, h, panelUvWindow(campaign.imageAspect, w / h))
        geometries.set(key, geometry)
      }
      return { geometry, material }
    },
    adWindow(w, h) { return { ...this.adFace(campaign.slug, w, h), slug: campaign.slug } },
    dispose() {},
  }
}

const ads = createAdArt(poster)
const out = resolve(process.argv[2] ?? '.preview/unity/city-busstops')
await mkdir(out, { recursive: true })

const exporter = new GLTFExporter()
const assets = []

for (const city of NON_GUANGZHOU) {
  const title = city[0].toUpperCase() + city.slice(1)
  const sample = SAMPLE_STATIONS[city]
  const data = { cityStyle: city, name: sample.name, nameEn: sample.nameEn, cells: [], modules: [], lines: [] }

  for (const variant of ['short', 'long']) {
    const suffix = variant === 'long' ? 'Long' : 'Short'
    const cells = variant === 'long' ? 8 : 4
    const paletteId = `busstop-${variant}`
    const file = `city-busstop-${city}-${variant}.glb`
    const prefab = `CityBusstop${title}${suffix}`
    const owned = []
    const ctx = {
      mats,
      data,
      ads,
      trackCells: new Set(),
      finish: (id) => (id === 'floor.concrete' ? concrete : mats.darkSteel),
      owned,
    }
    const mod = createModule(paletteId, 0, 0, 0, `export-${city}-${variant}`, 0, cells)
    const root = buildModule(mod, ctx)
    assert.ok(root, `${file}: buildModule returned null`)

    // Strip runtime-only userData before glTF export so GLB extras stay clean.
    root.userData = {}
    root.traverse(obj => {
      if (obj.userData) {
        delete obj.userData.adPoster
      }
    })

    const placementOffset = root.position.toArray()
    placementOffset[0] -= mod.x
    placementOffset[1] -= mod.y
    root.position.set(0, 0, 0)
    root.rotation.set(0, 0, 0)
    root.updateMatrixWorld(true)

    const bounds = new THREE.Box3().setFromObject(root)
    assert.equal(bounds.isEmpty(), false, `${file}: empty bounds`)
    const size = bounds.getSize(new THREE.Vector3())
    if (IS_HIGH) {
      assert.ok(Math.abs(bounds.min.z) < 0.002, `${file}: min.z=${bounds.min.z}`)
      assert.ok(bounds.max.z <= 3.002, `${file}: max.z=${bounds.max.z}`)
      assert.ok(Math.abs(size.x - (cells - 0.12)) < 0.12, `${file}: size.x=${size.x}`)
      assert.ok(size.y <= 2.002, `${file}: size.y=${size.y}`)
    } else {
      assert.ok(size.x > 0 && size.y > 0 && size.z > 0, `${file}: degenerate bounds ${size.toArray()}`)
      assert.ok(bounds.min.z >= -0.05 && bounds.min.z <= 0.1, `${file}: min.z=${bounds.min.z}`)
      assert.ok(bounds.max.z <= 3.05, `${file}: max.z=${bounds.max.z}`)
    }

    // Standard basis wrapper: source Z-up rotated -90 deg about X to glTF Y-up.
    const anchorRoot = new THREE.Group()
    anchorRoot.name = prefab
    anchorRoot.add(root)
    for (const [name, pos] of Object.entries({ AxisX: [1, 0, 0], Front: [0, 1, 0], Up: [0, 0, 1], Approach: [0, -1, 0] })) {
      const a = new THREE.Object3D()
      a.name = name
      a.position.fromArray(pos)
      anchorRoot.add(a)
    }
    const exportScene = new THREE.Group()
    exportScene.rotation.x = -Math.PI / 2
    exportScene.add(anchorRoot)
    exportScene.updateMatrixWorld(true)

    let triangles = 0
    let meshes = 0
    const matNames = new Set()
    root.traverse(obj => {
      if (!(obj instanceof THREE.Mesh)) return
      meshes++
      const g = obj.geometry
      triangles += g.index ? g.index.count / 3 : g.getAttribute('position').count / 3
      for (const m of Array.isArray(obj.material) ? obj.material : [obj.material]) {
        if (m?.name) matNames.add(m.name)
      }
    })
    assert.ok(triangles > 0 && meshes > 0, `${file}: exported no geometry`)

    const ab = await new Promise((resolveExport, rejectExport) => {
      exporter.parse(exportScene, resolveExport, rejectExport, { binary: true, onlyVisible: true })
    })
    const bytes = Buffer.from(ab)
    const report = await validator.validateBytes(new Uint8Array(bytes))
    assert.equal(report.issues.numErrors, 0, `${file}: glTF errors: ${JSON.stringify(report.issues.messages)}`)
    assert.equal(report.issues.numWarnings, 0, `${file}: glTF warnings: ${JSON.stringify(report.issues.messages)}`)

    await writeFile(join(out, file), bytes)
    const sha256 = createHash('sha256').update(bytes).digest('hex')
    assets.push({
      kind: 'busstop',
      cityStyle: city,
      variant,
      cells,
      file,
      prefab,
      key: `city:${city}:busstop-${variant}`,
      min: bounds.min.toArray(),
      max: bounds.max.toArray(),
      size: size.toArray(),
      placementOffset,
      triangles,
      meshes,
      materials: [...matNames].sort(),
      bytes: bytes.length,
      sha256,
    })
    console.log(`${prefab}: ${triangles} tris, ${meshes} meshes, ${size.x.toFixed(2)}x${size.y.toFixed(2)}x${size.z.toFixed(2)} m, ${(bytes.length / 1024).toFixed(1)} KiB`)

    for (const mat of owned) {
      mat.map?.dispose()
      mat.dispose()
    }
  }
}

const manifest = { schemaVersion: 1, family: 'city-busstops', count: assets.length, assets }
await writeFile(join(out, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n')
console.log(`CITY_BUSSTOPS_EXPORT_OK ${assets.length} models -> ${out}`)
