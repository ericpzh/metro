// Trees family export: the eight additional urban tree & shrub variants from
// `@dgreenheck/ez-tree` (MIT), built by `createModule` + `buildModule` with
// embedded alpha-cutout leaf textures matching Web.
//
//   node tools/unity-assets/export-trees.mjs <out-dir>
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdir, writeFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { Canvas, ImageData, createCanvas, loadImage } from '@napi-rs/canvas'
import validator from 'gltf-validator'

globalThis.HTMLCanvasElement = Canvas
globalThis.ImageData = ImageData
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
      return encodeQueue
    }
    return canvas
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
let encodeQueue = Promise.resolve()

const gameRequire = createRequire(new URL('../../game/package.json', import.meta.url))
const THREE = await import(new URL('../../game/node_modules/three/build/three.module.js', import.meta.url).href)
const { GLTFExporter } = await import(pathToFileURL(gameRequire.resolve('three/addons/exporters/GLTFExporter.js')).href)
const { createModelMaterials } = await import('../../game/src/render/models/PieceBuilder.ts')
const { createModule } = await import('../../game/src/build/model/Equipment.ts')
const { buildModule } = await import('../../game/src/render/models.ts')
const { setTreeLeafTextures } = await import('../../game/src/render/models/pieces/TreeModel.ts')
const { treeSpec } = await import('../../game/src/sim/trees.ts')

const LEAF_FILES = {
  ash: 'ash-leaves.png',
  oak: 'oak-leaves.png',
  aspen: 'aspen-leaves.png',
  pine: 'pine-leaves.png',
  blossom: 'blossom-leaves.png',
  maple: 'maple-leaves.png',
}

async function loadLeafCanvasTexture(file) {
  const img = await loadImage(resolve('game/src/assets/trees', file))
  const canvas = globalThis.document.createElement('canvas')
  canvas.width = 512
  canvas.height = 512
  canvas.getContext('2d').drawImage(img, 0, 0, 512, 512)
  const tex = new THREE.CanvasTexture(canvas)
  tex.colorSpace = THREE.SRGBColorSpace
  tex.needsUpdate = true
  return tex
}

const leafTextures = {}
for (const [kind, file] of Object.entries(LEAF_FILES)) {
  leafTextures[kind] = await loadLeafCanvasTexture(file)
}
setTreeLeafTextures(leafTextures)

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
  Math.random = seededRandom(0x54524545) // 'TREE'
  mats = createModelMaterials()
} finally {
  Math.random = random
}
mats.treeLeaves.map = leafTextures.ash
mats.treeLeaves.needsUpdate = true

const MODELS = [
  { variant: 'ash-tall', paletteId: 'tree-ash-tall', prefab: 'TreeAshTall', file: 'tree-ash-tall.glb', id: 'station.tree.ash-tall' },
  { variant: 'oak', paletteId: 'tree-oak', prefab: 'TreeOak', file: 'tree-oak.glb', id: 'station.tree.oak' },
  { variant: 'camphor', paletteId: 'tree-camphor', prefab: 'TreeCamphor', file: 'tree-camphor.glb', id: 'station.tree.camphor' },
  { variant: 'aspen', paletteId: 'tree-aspen', prefab: 'TreeAspen', file: 'tree-aspen.glb', id: 'station.tree.aspen' },
  { variant: 'pine', paletteId: 'tree-pine', prefab: 'TreePine', file: 'tree-pine.glb', id: 'station.tree.pine' },
  { variant: 'blossom', paletteId: 'tree-blossom', prefab: 'TreeBlossom', file: 'tree-blossom.glb', id: 'station.tree.blossom' },
  { variant: 'maple', paletteId: 'tree-maple', prefab: 'TreeMaple', file: 'tree-maple.glb', id: 'station.tree.maple' },
  { variant: 'bush', paletteId: 'tree-bush', prefab: 'TreeBush', file: 'tree-bush.glb', id: 'station.tree.bush' },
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
const out = resolve(process.argv[2] ?? '.preview/unity/trees-proof/export')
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
  const textures = new Set()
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
      if (mat.map) textures.add(mat.map)
    }
  })
  assert.equal(textures.size, 1, `${entry.paletteId}: expected 1 leaf texture, got ${textures.size}`)

  const bounds = new THREE.Box3().setFromObject(holder)
  const spec = treeSpec(entry.variant)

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
    family: 'trees',
    kind: entry.variant,
    file: entry.file,
    prefab: `${entry.prefab}.prefab`,
    sha256: createHash('sha256').update(bytes).digest('hex'),
    source: 'game/src/render/models/pieces/TreeModel.ts',
    provenance: 'Offline @dgreenheck/ez-tree 1.1.0 (MIT) geometry and alpha-cutout leaf texture',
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
    textures: textures.size,
    heightMetres: spec.height,
    leafTexture: LEAF_FILES[spec.leaf],
    cfg: mod.cfg,
    validation: { errors: report.issues.numErrors, warnings: report.issues.numWarnings },
  }
  await writeFile(join(out, entry.file), bytes)
  await writeFile(join(out, `${base}.manifest.json`), JSON.stringify(manifest, null, 2) + '\n')
  assets.push(manifest)
  console.log(`${entry.id}: ${triangles}t/${meshes}m ${manifest.materials.length}mat ${textures.size}tex ${bytes.length}b ${manifest.sha256.slice(0, 12)}`)
}

const summary = {
  schemaVersion: 1,
  family: 'trees',
  sourcePaths: [
    'game/src/render/models/pieces/TreeModel.ts',
    'game/src/sim/trees.ts',
    'game/src/build/model/Equipment.ts',
    'tools/bake-tree-variants.mjs',
  ],
  parameters: {
    variants: MODELS.map((m) => m.variant).join(', '),
    textures: '512x512 alpha-cutout RGBA PNG embedded per tree GLB (ash/oak/aspen/pine/blossom/maple)',
    basis: 'source Z-up tree wrapped in a group rotated -90 degrees about X (glTF Y-up); Unity wrapper applies the 180-degree Y correction',
  },
  assets,
  validation: {
    errors: assets.reduce((sum, a) => sum + a.validation.errors, 0),
    warnings: assets.reduce((sum, a) => sum + a.validation.warnings, 0),
  },
}
await writeFile(join(out, 'manifest.json'), JSON.stringify(summary, null, 2) + '\n')
console.log(`trees: ${assets.length} models, ${summary.validation.errors} errors, ${summary.validation.warnings} warnings`)
