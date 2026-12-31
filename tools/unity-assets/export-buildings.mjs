// Placeable CityBlocks and Guangzhou landscape buildings.
//
//   node tools/unity-assets/export-buildings.mjs <out-dir>
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdir, writeFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { Canvas, ImageData, createCanvas } from '@napi-rs/canvas'
import validator from 'gltf-validator'
import { BUILDINGS, BUILDING_VARIANTS } from '../../game/src/sim/buildings.ts'

globalThis.HTMLCanvasElement = Canvas
globalThis.ImageData = ImageData
globalThis.document = {
  createElement(name) {
    assert.equal(name, 'canvas')
    const canvas = createCanvas(1, 1)
    Object.defineProperty(canvas, 'data', { value: undefined })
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
const { createModelMaterials } = await import('../../game/src/render/models/PieceBuilder.ts')
const { createModule } = await import('../../game/src/build/model/Equipment.ts')
const { buildModule } = await import('../../game/src/render/models.ts')

const mats = createModelMaterials()
const data = { cells: [], modules: [], lines: [], name: 'Station', nameEn: 'Station' }

const descriptions = {
  short: '4-storey shopfront apartment building',
  tall: '10-storey CBD tower',
  village: 'Urban village house',
  apartments: 'Walk-up apartment block',
  residence: 'Residential tower',
  qilou: 'Xiguan arcade shops',
  store: 'One-storey convenience store',
  shopfront: 'Two-storey shops',
  mall: 'Terraced shopping mall',
  office: 'Chamfered office tower',
}
const MODELS = BUILDING_VARIANTS.map(variant => {
  const { w, d } = BUILDINGS[variant]
  const cityBlock = variant === 'short' || variant === 'tall'
  return {
    variant, cityBlock,
    paletteId: `building-${variant}`,
    prefab: `Building${variant[0].toUpperCase()}${variant.slice(1)}.prefab`,
    id: `station.building.${variant}`,
    file: `building-${variant}.glb`,
    facade: `${descriptions[variant]} (${w} x ${d} m bay); ${cityBlock ? 'shopfronts face' : 'entrance faces'} local -y`,
  }
})

const out = resolve(process.argv[2] ?? '.preview/unity/buildings-proof/export')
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
        name = material.name
        assert.ok(name, `${spec.paletteId}: unnamed material ${material.type}`)
        used.set(material, name)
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
    family: 'buildings',
    variant: spec.variant,
    type: 'building',
    prefab: spec.prefab,
    file: spec.file,
    sha256: createHash('sha256').update(bytes).digest('hex'),
    source: 'game/src/render/models/pieces/BuildingModel.ts, ' + (spec.cityBlock ? 'tools/city-blocks.mjs' : 'game/src/render/models/pieces/GuangzhouBuildings.ts'),
    provenance: spec.cityBlock ? 'Repository procedural urban backdrop buildings from CityBlocks.json' : 'Original procedural Guangzhou landscape architecture',
    licenseRecord: 'Repository-authored procedural geometry; no third-party assets',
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

await writeFile(join(out, 'manifest.json'), JSON.stringify({ schemaVersion: 1, family: 'buildings', assets }, null, 2) + '\n')
console.log(`BUILDINGS_EXPORT_OK ${assets.length} models, 0 errors, 0 warnings -> ${out}`)
