// Preserve wheel pivots, material slot names, per-model paint, Guangzhou preview plates,
// and the pre-baked 12-city Chinese plate glyph atlas across the Unity StreetFleet import.
// Exports all 30 parked-<variant>.metrovehicle assets (merged static shells) plus all 26
// moving traffic vehicle.<variant>.metrovehicle assets (+ legacy moped/bicycle aliases)
// directly from the Blender-packed GLBs with real axle wheel pivots across High/Balanced/Low.
import { mkdirSync, writeFileSync, readFileSync, existsSync } from 'node:fs'
import { createRequire } from 'node:module'
import { gzipSync } from 'node:zlib'
import * as THREE from '../../game/node_modules/three/build/three.module.js'
import { GLTFLoader } from '../../game/node_modules/three/examples/jsm/loaders/GLTFLoader.js'
import { mergeGeometries } from '../../game/node_modules/three/examples/jsm/utils/BufferGeometryUtils.js'
import {
  PARKED_VEHICLES,
  MOVING_TRAFFIC_VARIANTS,
  paintForMaterial,
  vehicleBody,
  hasVehicleMesh,
} from '../../game/src/sim/parkedVehicles.ts'
import { roadVehicleParts } from '../../game/src/render/models/pieces/RoadVehicleModel.ts'
import { plateStyleForVariant, renderPlatePng } from '../blender-vehicles/plate-gen.mjs'

const { createCanvas } = createRequire(import.meta.url)('@napi-rs/canvas')

const PROVINCE_GLYPHS = '粤沪京川渝鄂苏津浙陕豫'
const ASCII_GLYPHS = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ'

/**
 * Bake crisp anti-aliased alpha masks for all 11 Chinese province characters + 0-9A-Z
 * into `Resources/StreetFleet/PlateGlyphAtlas.bytes` (gzipped PGL1 binary).
 * Mirrors `plate-gen.mjs` font family, weight, and horizontal condensation so Unity's
 * CPU runtime plate painter renders crisp GA 36-2018 plates across all 12 cities.
 */
function writePlateGlyphAtlas() {
  const outDir = 'unity/Assets/StationDesigner/Resources/StreetFleet'
  mkdirSync(outDir, { recursive: true })
  const entries = []

  const rasterize = (ch, width, height, fontSpec, scaleX, scaleY, yBias) => {
    const canvas = createCanvas(width, height)
    const ctx = canvas.getContext('2d')
    ctx.clearRect(0, 0, width, height)
    ctx.save()
    ctx.translate(width * 0.5, height * 0.5 + yBias)
    ctx.scale(scaleX, scaleY)
    ctx.fillStyle = '#ffffff'
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.font = fontSpec
    ctx.fillText(ch, 0, 0)
    ctx.restore()
    const rgba = ctx.getImageData(0, 0, width, height).data
    const alpha = Buffer.allocUnsafe(width * height)
    for (let i = 0; i < width * height; i++) alpha[i] = rgba[i * 4 + 3]
    entries.push({ codePoint: ch.charCodeAt(0), width, height, alpha })
  }

  for (const ch of PROVINCE_GLYPHS) {
    rasterize(ch, 88, 120, '900 99px "SimHei", "Noto Sans SC", "Microsoft YaHei", sans-serif', 0.68, 1.00, 0)
  }
  for (const ch of ASCII_GLYPHS) {
    rasterize(ch, 68, 124, '900 118px "Arial Narrow", "Bahnschrift", "Segoe UI", sans-serif', 0.74, 1.03, 0)
  }

  const chunks = [Buffer.from('PGL1', 'ascii')]
  const countBuf = Buffer.alloc(2)
  countBuf.writeUInt16LE(entries.length, 0)
  chunks.push(countBuf)
  for (const e of entries) {
    const hdr = Buffer.alloc(4)
    hdr.writeUInt16LE(e.codePoint, 0)
    hdr.writeUInt8(e.width, 2)
    hdr.writeUInt8(e.height, 3)
    chunks.push(hdr, e.alpha)
  }
  writeFileSync(outDir + '/PlateGlyphAtlas.bytes', gzipSync(Buffer.concat(chunks), { level: 9 }))
}

const platePngCache = new Map()
function platePngFor(variant) {
  if (platePngCache.has(variant)) return platePngCache.get(variant)
  const prebuilt = '.preview/vehicles/plate-' + variant + '.png'
  let png = null
  if (existsSync(prebuilt)) {
    png = readFileSync(prebuilt)
  } else {
    const style = plateStyleForVariant(variant)
    if (style) png = renderPlatePng(style).png
  }
  platePngCache.set(variant, png)
  return png
}

const glbLoader = new GLTFLoader()
const glbCache = new Map()

async function loadGlbParts(level, body) {
  const key = level + '/' + body
  if (glbCache.has(key)) return glbCache.get(key)
  const path = 'game/public/vehicles/' + key + '.glb'
  if (!existsSync(path)) return null
  const bytes = readFileSync(path)
  const gltf = await glbLoader.parseAsync(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength), '')
  const raw = []
  gltf.scene.traverse(mesh => {
    if (!(mesh instanceof THREE.Mesh)) return
    const material = mesh.material
    const axle = mesh.userData?.axle ?? null
    raw.push({ geometry: mesh.geometry, material, axle })
  })
  // Parked template merges same-material bins into single static shell meshes (axle = null).
  const byMat = new Map()
  for (const p of raw) {
    const name = p.material.name || ''
    if (!byMat.has(name)) byMat.set(name, [])
    byMat.get(name).push(p)
  }
  const merged = Array.from(byMat.values(), group => ({
    material: group[0].material,
    geometry: group.length === 1 ? group[0].geometry : mergeGeometries(group.map(p => p.geometry)),
    axle: null,
  }))
  const entry = { raw, merged }
  glbCache.set(key, entry)
  return entry
}

function buildPartsFromGlb(loaded, variant, rolling) {
  const src = rolling ? loaded.raw : loaded.merged
  return src.map(part => {
    const material = part.material.clone()
    const color = paintForMaterial(variant, material.name)
    if (color !== undefined) material.color.setHex(color)
    material.emissive.setHex(0)
    material.emissiveIntensity = 0
    const geometry = part.geometry.clone()
    if (rolling && part.axle) {
      geometry.translate(0, -part.axle.y, -part.axle.radius)
      geometry.userData.axle = part.axle
    } else {
      delete geometry.userData.axle
    }
    return { geometry, material }
  })
}

function writeMetroVehicle(filePath, parked, parts, body, variant) {
  // Format v3: per-part material slot name (`paint`, `pale`, `accent`, `contrast`, `plate`, `rider`, ...)
  // plus axle pivot (y, radius), PBR factors, indexed vertices/normals, and optional UV+PNG payload.
  const chunks = [Buffer.from([3, Number(parked), parts.length])]
  for (const { geometry: g, material: m } of parts) {
    const slotName = Buffer.from((m.name || '').slice(0, 255), 'ascii')
    chunks.push(Buffer.from([slotName.length]), slotName)
    const axle = g.userData.axle
    const { position, normal } = g.attributes
    const baseColor = m.name === 'plate' ? [1, 1, 1] : m.color.toArray()
    const emissive = m.emissive ? m.emissive.clone().multiplyScalar(m.emissiveIntensity ?? 0).toArray() : [0, 0, 0]
    const header = new Float32Array([
      axle?.y ?? 0,
      axle?.radius ?? 0,
      ...baseColor,
      m.metalness ?? 0,
      m.roughness ?? 0.5,
      ...emissive,
      position.count,
      g.index.count,
    ])
    for (const data of [header, position.array, normal.array, new Uint32Array(g.index.array)]) {
      chunks.push(Buffer.from(data.buffer, data.byteOffset, data.byteLength))
    }
    const image = m.name === 'rider'
      ? readFileSync('game/public/vehicles/' + body + '.png')
      : m.name === 'plate' ? platePngFor(variant) : null
    const size = Buffer.alloc(4)
    size.writeUInt32LE(image?.length ?? 0)
    chunks.push(size)
    if (image) {
      const uv = g.attributes.uv.array
      chunks.push(Buffer.from(uv.buffer, uv.byteOffset, uv.byteLength), image)
    }
  }
  writeFileSync(filePath, gzipSync(Buffer.concat(chunks), { level: 9 }))
}

writePlateGlyphAtlas()

// Legacy 6 traffic keys include `moped` (-> moped-rider) and `bicycle` (-> bicycle-rider)
// alongside all 26 MOVING_TRAFFIC_VARIANTS so existing tests & RuntimeCatalogue.asset stay green.
const MOVING_EXPORT_TARGETS = [
  ...MOVING_TRAFFIC_VARIANTS.map(v => ({ keyVariant: v, paintVariant: v, body: vehicleBody(v) })),
  { keyVariant: 'moped', paintVariant: 'moped-rider', body: 'moped-rider' },
  { keyVariant: 'bicycle', paintVariant: 'bicycle-rider', body: 'bicycle-rider' },
]

let totalWritten = 0
for (const tier of ['High', 'Balanced', 'Low']) {
  const level = tier.toLowerCase()
  const dir = 'unity/Assets/StationDesigner/Resources/StreetFleet/' + tier
  mkdirSync(dir, { recursive: true })

  // 1. All 30 parked-<variant>.metrovehicle assets (merged shells, 0 wheel pivots, 0 emission).
  for (const { variant } of PARKED_VEHICLES) {
    const body = vehicleBody(variant)
    let parts
    if (hasVehicleMesh(body, level)) {
      const loaded = await loadGlbParts(level, body)
      parts = buildPartsFromGlb(loaded, variant, false)
    } else {
      // Unoccupied moped/bicycle in Low tier retain compact procedural geometry.
      parts = roadVehicleParts(variant, level, 'parked')
    }
    writeMetroVehicle(dir + '/parked-' + variant + '.metrovehicle', true, parts, body, variant)
    totalWritten++
  }

  // 2. All 26 moving Blender variants + 2 legacy aliases (`vehicle.<variant>.metrovehicle`).
  for (const { keyVariant, paintVariant, body } of MOVING_EXPORT_TARGETS) {
    const loaded = await loadGlbParts(level, body)
    if (!loaded) throw new Error(`Missing moving Blender GLB for ${level}/${body} (${keyVariant})`)
    const parts = buildPartsFromGlb(loaded, paintVariant, true)
    writeMetroVehicle(dir + '/vehicle.' + keyVariant + '.metrovehicle', false, parts, body, paintVariant)
    totalWritten++
  }
}
console.log(`Exported ${totalWritten} StreetFleet .metrovehicle assets + PlateGlyphAtlas.bytes`)
