// Evaluate extract.py first. Export material-merged Z-up geometry to both games,
// embedding randomly generated Chinese (GA 36-2018 粤A) license plates per powertrain rule.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { createRequire } from 'node:module'
import * as T from '../../game/node_modules/three/build/three.module.js'
import { GLTFExporter } from '../../game/node_modules/three/examples/jsm/exporters/GLTFExporter.js'
import { mergeGeometries } from '../../game/node_modules/three/examples/jsm/utils/BufferGeometryUtils.js'
import { PARKED_VEHICLES, VEHICLE_PAINTS, paintForMaterial, hasVehicleMesh } from '../../game/src/sim/parkedVehicles.ts'
import { MeshoptSimplifier as simplify } from '../unity-assets/node_modules/meshoptimizer/index.js'
import { plateStyleForVariant, renderPlatePng } from './plate-gen.mjs'

const validator = createRequire(new URL('../unity-assets/package.json', import.meta.url))('gltf-validator')
globalThis.FileReader = class {
  async readAsArrayBuffer(blob) { this.result = await blob.arrayBuffer(); this.onloadend() }
}
const { createCanvas, loadImage, Image } = createRequire(new URL('../unity-assets/package.json', import.meta.url))('@napi-rs/canvas')
globalThis.HTMLImageElement = Image
globalThis.document = { createElement() {
  const canvas = createCanvas(1, 1)
  canvas.toBlob = callback => callback(new Blob([canvas.toBuffer('image/png')], { type: 'image/png' }))
  return canvas
} }
await simplify.ready

function geometryFor(bin, tier, budgetScale = 1) {
  const g = new T.BufferGeometry()
  const position = new Float32Array(bin.position), normal = new Float32Array(bin.normal)
  let indices = new Uint32Array(bin.index)
  if (tier && indices.length > 270) {
    const high = tier === 'high'
    const wheelTyre = bin.radius > 0 && bin.name === 'rubber'
    const baseRatio = (high ? .40 : tier === 'low' ? .035 : .145) * budgetScale
    const ratio = (tier === 'low' && wheelTyre) ? Math.max(baseRatio, .045) : baseRatio
    // Preserve the contact patch and painted creases even in the reduced tier.
    const lock = Uint8Array.from({ length: position.length / 3 }, (_, i) => position[i * 3 + 2] < .002 ? 1 : 0)
    const weight = high ? .018 : tier === 'low' ? (wheelTyre ? .008 : .002) : .006
    const maxErr = high ? .004 : tier === 'low' ? (wheelTyre ? .016 : .032) : .012
    const opts = (bin.uv.length || (tier === 'low' && wheelTyre)) ? [] : ['Permissive']
    ;[indices] = simplify.simplifyWithAttributes(indices, position, 3, normal, 3, [weight, weight, weight],
      lock, Math.floor(indices.length / 3 * ratio) * 3, maxErr, opts)
  }
  const [remap, count] = simplify.compactMesh(indices)
  for (const [name, array] of [['position', position], ['normal', normal]]) {
    const packed = new Float32Array(count * 3)
    for (let i = 0; i < remap.length; i++) {
      if (remap[i] < count) packed.set(array.subarray(i * 3, i * 3 + 3), remap[i] * 3)
    }
    g.setAttribute(name, new T.BufferAttribute(packed, 3))
  }
  if (bin.uv.length) {
    const uv = new Float32Array(count * 2)
    remap.forEach((j, i) => {
      if (j < count) {
        uv[j * 2] = bin.uv[i * 2]
        uv[j * 2 + 1] = 1 - bin.uv[i * 2 + 1]
      }
    })
    g.setAttribute('uv', new T.BufferAttribute(uv, 2))
  }
  g.setIndex(new T.BufferAttribute(count < 65536 ? new Uint16Array(indices) : indices, 1))
  g.normalizeNormals()
  return g
}

function material(bin, physical = false, plateTexture = null) {
  const isPlate = bin.name === 'plate'
  const color = isPlate ? new T.Color(1, 1, 1) : new T.Color(...bin.color)
  if (physical && bin.coat > 0) {
    const m = new T.MeshPhysicalMaterial({
      name: bin.name,
      color,
      roughness: bin.roughness,
      metalness: bin.metalness,
      clearcoat: bin.coat,
      clearcoatRoughness: bin.coatRoughness ?? 0.06,
    })
    if (isPlate && plateTexture) m.map = plateTexture
    return m
  }
  const m = new T.MeshStandardMaterial({
    name: bin.name,
    color,
    roughness: bin.roughness,
    metalness: bin.metalness,
  })
  if (isPlate && plateTexture) m.map = plateTexture
  return m
}

async function textureFromPng(png) {
  const texture = new T.Texture(await loadImage(png))
  texture.colorSpace = T.SRGBColorSpace
  texture.flipY = false
  return texture
}

async function save(root, path, animations = []) {
  const bytes = new Uint8Array(await new GLTFExporter().parseAsync(root, { binary: true, animations }))
  const report = await validator.validateBytes(bytes)
  if (report.issues.numErrors || report.issues.numWarnings) throw new Error(path + ' ' + JSON.stringify(report.issues.messages.slice(0, 3)))
  writeFileSync(path, bytes)
  console.log(path, report.info.totalTriangleCount, report.info.drawCallCount)
}

async function parked(variant, bins, tier, plateTexture) {
  const root = new T.Group()
  // Detailed bodywork and closed tyre beads are retained in review files.
  // Budget the game meshes by their evaluated size, including subdivision.
  const triangles = bins.reduce((sum, b) => sum + b.index.length / 3, 0)
  const budgetScale = Math.min(1, 123000 / triangles)
  const groups = new Map()
  const movingBase = variant !== 'moped' && variant !== 'bicycle'
  for (const bin of bins) {
    // Parked glazing is opaque. Drop the seats, combine small bus hardware.
    if (bin.name === 'leather') continue
    const name = (variant.startsWith('bus') || variant === 'mixer') && bin.name === 'rotor' ? 'metal' : bin.name
    const key = movingBase && bin.radius ? name + '@' + bin.axle : name
    if (!groups.has(key)) groups.set(key, [])
    groups.get(key).push(geometryFor(bin, tier, budgetScale))
  }
  for (const [key, geos] of groups) {
    const [name, axle] = key.split('@')
    const mesh = new T.Mesh(mergeGeometries(geos), material(bins.find(b => b.name === name), false, null))
    if (axle) mesh.userData.axle = { y: Number(axle), radius: bins.find(b => b.axle === Number(axle)).radius }
    mesh.name = key
    root.add(mesh)
  }
  const dir = 'game/public/vehicles/' + tier
  mkdirSync(dir, { recursive: true })
  await save(root, dir + '/' + variant + '.glb')
}

// Standard Y-up standalone review asset, with an independent rolling rig.
async function animated(variant, bins, riderTexture, plateTexture) {
  const basis = new T.Group(), body = new T.Group()
  basis.rotation.x = -Math.PI / 2
  body.name = 'Vehicle'
  basis.add(body)
  const wheels = new Map()
  for (const bin of bins) {
    const mesh = new T.Mesh(geometryFor(bin), material(bin, true, bin.name === 'plate' ? plateTexture : null))
    if (bin.name === 'rider') mesh.material.map = riderTexture
    if (!bin.radius) body.add(mesh)
    else {
      if (!wheels.has(bin.axle)) {
        const pivot = new T.Group()
        pivot.name = 'Axle' + wheels.size
        pivot.position.set(0, bin.axle, bin.radius)
        body.add(pivot)
        wheels.set(bin.axle, pivot)
      }
      mesh.geometry.translate(0, -bin.axle, -bin.radius)
      wheels.get(bin.axle).add(mesh)
    }
  }
  const times = Array.from({ length: 121 }, (_, i) => i / 30)
  const travel = times.map(t => 10 * (t / 4 - Math.sin(t * Math.PI / 2) / (2 * Math.PI)))
  const tracks = [new T.VectorKeyframeTrack('Vehicle.position', times, travel.flatMap(y => [0, y, 0]))]
  for (const w of wheels.values()) {
    tracks.push(new T.QuaternionKeyframeTrack(w.name + '.quaternion', times, travel.flatMap(d =>
      new T.Quaternion().setFromAxisAngle(new T.Vector3(1, 0, 0), -d / w.position.z).toArray())))
  }
  const orbit = new T.QuaternionKeyframeTrack('Vehicle.quaternion', times, times.flatMap(t =>
    new T.Quaternion().setFromAxisAngle(new T.Vector3(0, 0, 1), t * Math.PI / 2).toArray()))
  const clips = [new T.AnimationClip('Turntable', 4, [orbit])]
  if (!['moped', 'bicycle'].includes(VEHICLE_PAINTS[variant]?.body ?? variant)) clips.push(new T.AnimationClip('Drive', 4, tracks))
  await save(basis, '.preview/vehicles/' + variant + '.glb', clips)
}

const riderTextures = new Map()
for (const { variant } of PARKED_VEHICLES) {
  const paint = VEHICLE_PAINTS[variant]
  const bins = JSON.parse(readFileSync('.preview/vehicles/' + (paint?.body ?? variant) + '.json', 'utf8'))
  if (paint) {
    for (const b of bins) {
      const color = paintForMaterial(variant, b.name)
      if (color !== undefined) b.color = new T.Color(color).toArray()
    }
  }

  // Generate a fresh random valid 粤A license plate obeying this variant's EV/PHEV/Gas rule.
  const plateStyle = plateStyleForVariant(variant)
  let plateTexture = null
  if (plateStyle) {
    const { png, code } = renderPlatePng(plateStyle)
    writeFileSync('.preview/vehicles/plate-' + variant + '.png', png)
    plateTexture = await textureFromPng(png)
    console.log('plate', variant.padEnd(18), plateStyle.padEnd(11), '粤A·' + code)
  }

  if (!paint) {
    for (const tier of ['high', 'balanced', 'low']) {
      if (hasVehicleMesh(variant, tier)) await parked(variant, bins, tier, plateTexture)
    }
  }
  const body = paint?.body ?? variant
  if (body.endsWith('-rider') && !riderTextures.has(body)) {
    const canvas = createCanvas(1024, 1024)
    const ctx = canvas.getContext('2d')
    ctx.drawImage(await loadImage(readFileSync('.preview/vehicles/' + body + '.png.atlas')), 0, 0, 1024, 1024)
    const pixels = canvas.toBuffer('image/png')
    writeFileSync('game/public/vehicles/' + body + '.png', pixels)
    const texture = await textureFromPng(pixels)
    riderTextures.set(body, texture)
  }
  await animated(variant, bins, riderTextures.get(body), plateTexture)
}
