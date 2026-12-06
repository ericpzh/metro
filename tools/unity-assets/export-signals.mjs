// Signals family export: all six Chinese GB 14886 / GB 14887 traffic light variants
// (0 m single pole, 3/6/9/12 m cantilever L-poles, and pedestrian crossing signal)
// with embedded LED countdown and pedestrian icon canvases.
//
//   node tools/unity-assets/export-signals.mjs <out-dir>
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdir, writeFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { Canvas, ImageData, createCanvas } from '@napi-rs/canvas'
import validator from 'gltf-validator'

let seed = 0x5349474e // 'SIGN'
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
globalThis.document = {
  createElement(name) {
    assert.equal(name, 'canvas')
    const canvas = createCanvas(1, 1)
    Object.defineProperty(canvas, 'data', { value: undefined })
    canvas.toBlob = (callback, mime) => {
      encodeQueue = encodeQueue.then(async () => {
        const bytes = await canvas.encode(mime === 'image/jpeg' ? 'jpeg' : 'png')
        callback(new Blob([bytes], { type: mime }))
      })
    }
    return canvas
  },
}
let readQueue = Promise.resolve()
globalThis.FileReader ??= class {
  readAsArrayBuffer(blob) {
    readQueue = readQueue.then(async () => {
      const result = await blob.arrayBuffer()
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

const mats = createModelMaterials()
mats.steel.map?.dispose()
mats.steel.map = null
mats.steel.color.setHex(C.steel)
mats.steel.needsUpdate = true
const paletteNames = new Map(Object.entries(mats).map(([name, material]) => [material, name]))
const data = { cells: [], modules: [], lines: [], name: 'Station', nameEn: 'Station' }

const MODELS = [
  {
    paletteId: 'traffic-light',
    prefab: 'TrafficLight.prefab',
    id: 'station.traffic-light.standard',
    variant: 'pole',
    file: 'traffic-light.glb',
    facade: 'the three vertical lenses and top LED countdown face local -y',
  },
  {
    paletteId: 'traffic-light-arm-3',
    prefab: 'TrafficLightArm3.prefab',
    id: 'station.traffic-light.arm-3',
    variant: 'arm-3',
    file: 'traffic-light-arm-3.glb',
    facade: 'the 3 m cantilever horizontal signal head and LED countdown face local -y',
  },
  {
    paletteId: 'traffic-light-arm-6',
    prefab: 'TrafficLightArm6.prefab',
    id: 'station.traffic-light.arm-6',
    variant: 'arm-6',
    file: 'traffic-light-arm-6.glb',
    facade: 'the 6 m cantilever dual horizontal signal heads and central LED countdown face local -y',
  },
  {
    paletteId: 'traffic-light-arm-9',
    prefab: 'TrafficLightArm9.prefab',
    id: 'station.traffic-light.arm-9',
    variant: 'arm-9',
    file: 'traffic-light-arm-9.glb',
    facade: 'the 9 m braced cantilever triple horizontal signal heads and LED countdown face local -y',
  },
  {
    paletteId: 'traffic-light-arm-12',
    prefab: 'TrafficLightArm12.prefab',
    id: 'station.traffic-light.arm-12',
    variant: 'arm-12',
    file: 'traffic-light-arm-12.glb',
    facade: 'the 12 m boulevard cantilever triple horizontal signal heads and dual LED countdowns face local -y',
  },
  {
    paletteId: 'traffic-light-pedestrian',
    prefab: 'TrafficLightPedestrian.prefab',
    id: 'station.traffic-light.pedestrian',
    variant: 'pedestrian',
    file: 'traffic-light-pedestrian.glb',
    facade: 'the pedestrian LED countdown, red standing man and green walking man face local -y',
  },
]

const out = resolve(process.argv[2] ?? '.preview/unity/signals-proof/export')
await mkdir(out, { recursive: true })

const assets = []
for (const spec of MODELS) {
  const owned = []
  const ctx = {
    mats,
    data,
    trackCells: new Set(),
    finish: () => mats.darkSteel,
    owned,
  }
  const mod = createModule(spec.paletteId, 0, 0, 0, `proof-${spec.paletteId}`, 0, 1)
  assert.ok(mod, `${spec.paletteId}: createModule returned null`)
  const root = buildModule(mod, ctx)
  assert.ok(root, `${spec.paletteId}: buildModule returned null`)

  const placementOffset = root.position.toArray()
  root.position.set(0, 0, 0)
  root.rotation.set(0, 0, 0)
  root.updateMatrixWorld(true)

  const bounds = new THREE.Box3().setFromObject(root)
  const size = bounds.getSize(new THREE.Vector3())

  const anchorRoot = new THREE.Group()
  anchorRoot.add(root)
  const anchors = {
    AxisX: [1, 0, 0],
    Front: [0, 1, 0],
    Up: [0, 0, 1],
    Approach: [0, -1, 0],
  }
  for (const [name, position] of Object.entries(anchors)) {
    const anchor = new THREE.Object3D()
    anchor.name = name
    anchor.position.fromArray(position)
    anchorRoot.add(anchor)
  }

  const used = new Map()
  const textures = new Set()
  let triangles = 0
  let meshes = 0
  root.traverse((object) => {
    object.userData = {}
    if (!object.isMesh) return
    meshes++
    triangles += (object.geometry.index?.count ?? object.geometry.getAttribute('position').count) / 3
    for (const material of Array.isArray(object.material) ? object.material : [object.material]) {
      let name = used.get(material)
      if (!name) {
        name = paletteNames.get(material) ?? material.name
        assert.ok(name, `${spec.paletteId}: unnamed material ${material.type}`)
        used.set(material, name)
        material.name = name
      }
      if (material.map) textures.add(material.map)
    }
  })

  const gltfRoot = new THREE.Group()
  gltfRoot.name = spec.prefab.replace(/\.prefab$/, '')
  gltfRoot.rotation.x = -Math.PI / 2
  gltfRoot.add(anchorRoot)

  const bytes = new Uint8Array(await new GLTFExporter().parseAsync(gltfRoot, { binary: true }))
  const report = await validator.validateBytes(bytes, { uri: spec.file })
  await writeFile(join(out, spec.file.replace(/\.glb$/, '.validation.json')), JSON.stringify(report, null, 2) + '\n')
  assert.equal(
    report.issues.numErrors + report.issues.numWarnings,
    0,
    `${spec.file}: ${report.issues.numErrors} errors, ${report.issues.numWarnings} warnings`,
  )

  const materials = [...used.values()].sort()
  const manifest = {
    schemaVersion: 1,
    id: spec.id,
    catalogueId: spec.paletteId,
    paletteId: spec.paletteId,
    family: 'signals',
    variant: spec.variant,
    type: 'traffic-light',
    prefab: spec.prefab,
    file: spec.file,
    sha256: createHash('sha256').update(bytes).digest('hex'),
    source: 'game/src/render/models/pieces/TrafficLightModel.ts, TrafficLightFace.ts, sim/trafficLights.ts',
    provenance: 'Repository procedural Chinese GB 14886 / GB 14887 traffic signal geometry and LED canvas textures',
    licenseRecord: 'Repository-authored procedural geometry and canvas textures; no third-party assets',
    units: 'metres',
    placementOffset,
    min: bounds.min.toArray(),
    max: bounds.max.toArray(),
    size: size.toArray(),
    anchors,
    facade: spec.facade,
    widthMetres: Number(size.x.toFixed(4)),
    depthMetres: Number(size.y.toFixed(4)),
    heightMetres: Number(size.z.toFixed(4)),
    triangles,
    meshes,
    materials,
    alphaMaterials: [],
    glassMaterials: [],
    textures: textures.size,
    validation: { errors: report.issues.numErrors, warnings: report.issues.numWarnings },
  }
  await writeFile(join(out, spec.file), bytes)
  await writeFile(join(out, spec.file.replace(/\.glb$/, '.manifest.json')), JSON.stringify(manifest, null, 2) + '\n')
  assets.push(manifest)
  console.log(
    `${spec.id}: ${triangles} triangles, ${meshes} meshes, ${materials.length} materials (${textures.size} textures), ` +
      `${size.x.toFixed(3)} x ${size.y.toFixed(3)} x ${size.z.toFixed(3)} m, ${bytes.length} bytes, ${manifest.sha256.slice(0, 12)}`,
  )
}

await writeFile(join(out, 'manifest.json'), JSON.stringify({ schemaVersion: 1, family: 'signals', assets }, null, 2) + '\n')
console.log(`SIGNALS_EXPORT_OK ${assets.length} models, 0 errors, 0 warnings -> ${out}`)
