// Sidewalks family export: the nine additional urban sidewalk paving variants
// from `OutdoorSurfaceModel.ts`, built by `createModule` + `buildModule` with
// vertex-coloured procedural paver geometry matching Web.
//
//   node tools/unity-assets/export-sidewalks.mjs <out-dir>
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdir, writeFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { Canvas, ImageData, createCanvas } from '@napi-rs/canvas'
import validator from 'gltf-validator'

globalThis.HTMLCanvasElement = Canvas
globalThis.ImageData = ImageData
globalThis.document = {
  createElement(name) {
    assert.equal(name, 'canvas')
    return createCanvas(1, 1)
  },
}
globalThis.FileReader ??= class {
  readAsArrayBuffer(blob) {
    blob.arrayBuffer().then((result) => {
      this.result = result
      this.onloadend?.()
    })
  }
}

const gameRequire = createRequire(new URL('../../game/package.json', import.meta.url))
const THREE = await import(new URL('../../game/node_modules/three/build/three.module.js', import.meta.url).href)
const { GLTFExporter } = await import(pathToFileURL(gameRequire.resolve('three/addons/exporters/GLTFExporter.js')).href)
const { createModelMaterials } = await import('../../game/src/render/models/PieceBuilder.ts')
const { createModule } = await import('../../game/src/build/model/Equipment.ts')
const { buildModule } = await import('../../game/src/render/models.ts')
const { OUTDOOR_SURFACE_HEIGHT } = await import('../../game/src/sim/constants.ts')

function seededRandom(seed) {
  let state = seed | 0
  return () => {
    state = (state + 0x6d2b79f5) | 0
    let t = state
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}
const random = Math.random
let mats
try {
  Math.random = seededRandom(0x57414c4b) // 'WALK'
  mats = createModelMaterials()
} finally {
  Math.random = random
}
mats.outdoorSurface.name = 'outdoorSurface'

const MODELS = [
  { variant: 'granite', paletteId: 'sidewalk-granite', prefab: 'SidewalkGranite', file: 'sidewalk-granite.glb', id: 'station.sidewalk.granite' },
  { variant: 'slate', paletteId: 'sidewalk-slate', prefab: 'SidewalkSlate', file: 'sidewalk-slate.glb', id: 'station.sidewalk.slate' },
  { variant: 'warm-stone', paletteId: 'sidewalk-warm-stone', prefab: 'SidewalkWarmStone', file: 'sidewalk-warm-stone.glb', id: 'station.sidewalk.warm-stone' },
  { variant: 'red-brick', paletteId: 'sidewalk-red-brick', prefab: 'SidewalkRedBrick', file: 'sidewalk-red-brick.glb', id: 'station.sidewalk.red-brick' },
  { variant: 'rose-granite', paletteId: 'sidewalk-rose-granite', prefab: 'SidewalkRoseGranite', file: 'sidewalk-rose-granite.glb', id: 'station.sidewalk.rose-granite' },
  { variant: 'basketweave', paletteId: 'sidewalk-basketweave', prefab: 'SidewalkBasketweave', file: 'sidewalk-basketweave.glb', id: 'station.sidewalk.basketweave' },
  { variant: 'cobble', paletteId: 'sidewalk-cobble', prefab: 'SidewalkCobble', file: 'sidewalk-cobble.glb', id: 'station.sidewalk.cobble' },
  { variant: 'checker', paletteId: 'sidewalk-checker', prefab: 'SidewalkChecker', file: 'sidewalk-checker.glb', id: 'station.sidewalk.checker' },
  { variant: 'stripe', paletteId: 'sidewalk-stripe', prefab: 'SidewalkStripe', file: 'sidewalk-stripe.glb', id: 'station.sidewalk.stripe' },
]

const data = { cells: [], modules: [], lines: [], name: 'Station', nameEn: 'Station' }
const ctx = {
  mats,
  data,
  ads: {},
  trackCells: new Set(),
  finish: () => mats.white,
  owned: [],
}

const anchors = {
  AxisX: [1, 0, 0],
  Front: [0, 1, 0],
  Up: [0, 0, 1],
  Approach: [0, -1, 0],
}
const round = (v) => Number(v.toFixed(6))
const out = resolve(process.argv[2] ?? '.preview/unity/sidewalks-proof/export')
await mkdir(out, { recursive: true })

const assets = []
for (const entry of MODELS) {
  const mod = createModule(entry.paletteId, 0, 0, 0, `proof-${entry.paletteId}`, 0)
  assert.ok(mod, `${entry.paletteId}: createModule returned null`)
  const root = buildModule(mod, ctx)
  assert.ok(root, `${entry.paletteId}: buildModule returned null`)
  root.updateMatrixWorld(true)
  const placementOffset = root.position.toArray()
  root.position.set(0, 0, 0)
  root.updateMatrixWorld(true)

  const holder = new THREE.Group()
  holder.name = 'canonical'
  holder.add(root)
  holder.updateMatrixWorld(true)

  let triangles = 0
  let meshes = 0
  const materials = new Set()
  root.traverse((obj) => {
    obj.userData = {}
    if (!obj.isMesh) return
    meshes++
    const count = obj.geometry.index?.count ?? obj.geometry.getAttribute('position').count
    assert.equal(count % 3, 0)
    triangles += count / 3
    for (const mat of Array.isArray(obj.material) ? obj.material : [obj.material]) {
      assert.ok(mat.name, `${entry.paletteId}: unnamed material`)
      materials.add(mat.name)
    }
  })

  const bounds = new THREE.Box3().setFromObject(holder)

  const gltfRoot = new THREE.Group()
  gltfRoot.name = entry.prefab
  gltfRoot.rotation.x = -Math.PI / 2
  gltfRoot.add(holder)
  for (const [name, position] of Object.entries(anchors)) {
    const anchor = new THREE.Object3D()
    anchor.name = name
    anchor.position.fromArray(position)
    gltfRoot.add(anchor)
  }

  const bytes = new Uint8Array(await new GLTFExporter().parseAsync(gltfRoot, { binary: true }))
  const base = entry.file.replace(/\.glb$/, '')
  const report = await validator.validateBytes(bytes, { uri: entry.file })
  await writeFile(join(out, `${base}.validation.json`), JSON.stringify(report, null, 2) + '\n')
  assert.equal(report.issues.numErrors + report.issues.numWarnings, 0, `See ${base}.validation.json`)

  const manifest = {
    schemaVersion: 1,
    id: entry.id,
    paletteId: entry.paletteId,
    family: 'sidewalks',
    kind: entry.variant,
    file: entry.file,
    prefab: `${entry.prefab}.prefab`,
    sha256: createHash('sha256').update(bytes).digest('hex'),
    source: 'game/src/render/models/pieces/OutdoorSurfaceModel.ts',
    provenance: 'Repository procedural station geometry and palette',
    units: 'metres',
    rotation: 0,
    modelYawDegrees: 0,
    canonicalOrientation: 'builder frame, placement translation removed',
    placementOffset: placementOffset.map(round),
    min: bounds.min.toArray().map(round),
    max: bounds.max.toArray().map(round),
    anchors,
    triangles,
    meshes,
    materials: [...materials].sort(),
    alphaMaterials: [],
    glassMaterials: [],
    textures: 0,
    tileMetres: 1,
    heightMetres: OUTDOOR_SURFACE_HEIGHT,
    cfg: mod.cfg,
    validation: { errors: report.issues.numErrors, warnings: report.issues.numWarnings },
  }
  await writeFile(join(out, entry.file), bytes)
  await writeFile(join(out, `${base}.manifest.json`), JSON.stringify(manifest, null, 2) + '\n')
  assets.push(manifest)
  console.log(`${entry.id}: ${triangles}t/${meshes}m ${manifest.materials.length}mat ${bytes.length}b ${manifest.sha256.slice(0, 12)}`)
}

const summary = {
  schemaVersion: 1,
  family: 'sidewalks',
  sourcePaths: [
    'game/src/render/models/pieces/OutdoorSurfaceModel.ts',
    'game/src/sim/outdoorSurfaces.ts',
    'game/src/build/model/Equipment.ts',
    'game/src/sim/constants.ts',
  ],
  parameters: {
    variants: MODELS.map((m) => m.variant).join(', '),
    tileMetres: 1,
    heightMetres: OUTDOOR_SURFACE_HEIGHT,
    basis: 'source Z-up tile wrapped in a group rotated -90 degrees about X (glTF Y-up); Unity wrapper applies the 180-degree Y correction',
  },
  assets,
  validation: {
    errors: assets.reduce((sum, a) => sum + a.validation.errors, 0),
    warnings: assets.reduce((sum, a) => sum + a.validation.warnings, 0),
  },
}
await writeFile(join(out, 'manifest.json'), JSON.stringify(summary, null, 2) + '\n')
console.log(`sidewalks: ${assets.length} models, ${summary.validation.errors} errors, ${summary.validation.warnings} warnings`)
