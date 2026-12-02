// Offline bake for the 8 additional urban tree variants from @dgreenheck/ez-tree (MIT).
// Leaves the original street-ash bake (`tools/bake-street-tree.mjs`) untouched.
//
//   node tools/bake-tree-variants.mjs
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { createRequire } from 'node:module'
import * as THREE from '../game/node_modules/three/build/three.module.js'

const assetToolsRequire = createRequire(new URL('./unity-assets/package.json', import.meta.url))
const { createCanvas, loadImage } = assetToolsRequire('@napi-rs/canvas')

// Only geometry is baked. Texture loading is deliberately inert in this Node build tool.
globalThis.document = {
  createElementNS: () => ({ addEventListener() {}, removeEventListener() {}, set src(_value) {} }),
}
const { Tree } = await import('../game/node_modules/@dgreenheck/ez-tree/build/ez-tree.es.js')
const source = resolve('game/node_modules/@dgreenheck/ez-tree')
const presetsDir = resolve(source, 'src/lib/presets')
const leavesDir = resolve(source, 'src/lib/assets/leaves')
const output = resolve('game/src/assets/trees')
mkdirSync(output, { recursive: true })

const SPECS = [
  {
    id: 'ash-tall',
    preset: 'ash_large.json',
    height: 6.0,
    tweak(o) {
      o.branch.start[1] = 0.58
      o.branch.sections = { 0: 8, 1: 6, 2: 4, 3: 3 }
      o.branch.segments = { 0: 7, 1: 5, 2: 3, 3: 2 }
      o.leaves.count = 9
      o.leaves.size = 10.5
      o.leaves.sizeVariance = 0.35
    },
  },
  {
    id: 'oak',
    preset: 'oak_medium.json',
    height: 5.2,
    tweak(o) {
      o.branch.start[1] = 0.55
      o.branch.segments = { 0: 7, 1: 5, 2: 3, 3: 2 }
      o.leaves.count = 8
      o.leaves.size = 5.4
      o.leaves.sizeVariance = 0.35
    },
  },
  {
    id: 'camphor',
    preset: 'oak_small.json',
    height: 4.2,
    tweak(o) {
      o.branch.start[1] = 0.52
      o.branch.segments = { 0: 7, 1: 5, 2: 3, 3: 2 }
      o.leaves.count = 14
      o.leaves.size = 4.5
      o.leaves.sizeVariance = 0.35
    },
  },
  {
    id: 'aspen',
    preset: 'aspen_medium.json',
    height: 5.4,
    tweak(o) {
      o.branch.start[1] = 0.42
      o.branch.segments = { 0: 7, 1: 5, 2: 3, 3: 2 }
      o.leaves.count = 16
      o.leaves.size = 7.5
      o.leaves.sizeVariance = 0.35
    },
  },
  {
    id: 'pine',
    preset: 'pine_medium.json',
    height: 5.5,
    tweak(o) {
      o.branch.sections = { 0: 10, 1: 5, 2: 3, 3: 2 }
      o.branch.segments = { 0: 7, 1: 4, 2: 3, 3: 2 }
      o.leaves.count = 20
      o.leaves.size = 4.2
      o.leaves.sizeVariance = 0.35
    },
  },
  {
    id: 'blossom',
    preset: 'oak_small.json',
    height: 4.3,
    tweak(o) {
      o.seed = 48211
      o.branch.start[1] = 0.52
      o.branch.segments = { 0: 7, 1: 5, 2: 3, 3: 2 }
      o.leaves.count = 14
      o.leaves.size = 4.8
      o.leaves.sizeVariance = 0.35
    },
  },
  {
    id: 'maple',
    preset: 'oak_medium.json',
    height: 4.8,
    tweak(o) {
      o.seed = 41207
      o.branch.start[1] = 0.52
      o.branch.segments = { 0: 7, 1: 5, 2: 3, 3: 2 }
      o.leaves.count = 8
      o.leaves.size = 5.2
      o.leaves.sizeVariance = 0.35
    },
  },
  {
    id: 'bush',
    preset: 'bush_1.json',
    height: 1.8,
    tweak(o) {
      o.branch.start[1] = 0.32
      o.branch.sections = { 0: 6, 1: 4, 2: 3, 3: 2 }
      o.branch.segments = { 0: 6, 1: 4, 2: 3, 3: 2 }
      o.leaves.count = 6
      o.leaves.size = 4.0
      o.leaves.sizeVariance = 0.35
    },
  },
]

const pack = (geometry) => ({
  position: Array.from(geometry.getAttribute('position').array, (v) => +v.toFixed(4)),
  normal: Array.from(geometry.getAttribute('normal').array, (v) => +v.toFixed(3)),
  uv: Array.from(geometry.getAttribute('uv').array, (v) => +v.toFixed(4)),
  index: Array.from(geometry.index.array),
})

function decimateBranches(mesh, step = 0.08) {
  const buckets = new Map(), remap = [], vertices = []
  for (let i = 0; i < mesh.position.length / 3; i++) {
    const p = mesh.position.slice(i * 3, i * 3 + 3)
    const key = p.map((v) => Math.round(v / step)).join(',')
    let index = buckets.get(key)
    if (index === undefined) {
      index = vertices.length
      buckets.set(key, index)
      vertices.push({ p: [0, 0, 0], n: [0, 0, 0], uv: [0, 0], count: 0 })
    }
    const vertex = vertices[index]
    vertex.count++
    p.forEach((value, j) => {
      vertex.p[j] += value
      vertex.n[j] += mesh.normal[i * 3 + j]
    })
    vertex.uv[0] += mesh.uv[i * 2]
    vertex.uv[1] += mesh.uv[i * 2 + 1]
    remap.push(index)
  }
  const out = { position: [], normal: [], uv: [], index: [] }
  for (const vertex of vertices) {
    out.position.push(...vertex.p.map((v) => +(v / vertex.count).toFixed(4)))
    const length = Math.hypot(...vertex.n) || 1
    out.normal.push(...vertex.n.map((v) => +(v / length).toFixed(3)))
    out.uv.push(...vertex.uv.map((v) => +(v / vertex.count).toFixed(4)))
  }
  for (let i = 0; i < mesh.index.length; i += 3) {
    const face = mesh.index.slice(i, i + 3).map((v) => remap[v])
    if (new Set(face).size === 3) out.index.push(...face)
  }
  return out
}

function decimateTrunk(mesh, options) {
  const sections = options.branch.sections[0]
  const segments = options.branch.segments[0]
  const sides = 6
  const rings = []
  for (let i = 0; i < sections; i += 2) rings.push(i)
  if (rings[rings.length - 1] !== sections) rings.push(sections)
  const out = { position: [], normal: [], uv: [], index: [] }
  for (const ring of rings) {
    for (let j = 0; j <= sides; j++) {
      const vertex = ring * (segments + 1) + Math.floor((j * segments) / sides)
      out.position.push(...mesh.position.slice(vertex * 3, vertex * 3 + 3))
      out.normal.push(...mesh.normal.slice(vertex * 3, vertex * 3 + 3))
      out.uv.push(...mesh.uv.slice(vertex * 2, vertex * 2 + 2))
    }
  }
  for (let i = 0; i < rings.length - 1; i++) {
    for (let j = 0; j < sides; j++) {
      const a = i * (sides + 1) + j
      const b = a + sides + 1
      out.index.push(a, b, a + 1, a + 1, b, b + 1)
    }
  }
  return out
}

function decimateLeaves(mesh, stride = 2, expansion = 1) {
  const keep = new Set()
  const out = { position: [], normal: [], uv: [], index: [] }
  const min = [Infinity, Infinity, Infinity]
  const max = [-Infinity, -Infinity, -Infinity]
  for (let i = 0; i < mesh.position.length; i++) {
    min[i % 3] = Math.min(min[i % 3], mesh.position[i])
    max[i % 3] = Math.max(max[i % 3], mesh.position[i])
  }
  for (let axis = 0; axis < 3; axis++) {
    for (const sign of [-1, 1]) {
      let best = 0
      for (let i = 1; i < mesh.position.length / 3; i++) {
        if (mesh.position[i * 3 + axis] * sign > mesh.position[best * 3 + axis] * sign) best = i
      }
      keep.add(Math.floor(best / 8))
    }
  }
  for (let card = 0; card < mesh.position.length / 24; card++) {
    if (card % stride && !keep.has(card)) continue
    const base = out.position.length / 3
    const points = mesh.position.slice(card * 24, card * 24 + 24)
    const centre = [0, 0, 0]
    points.forEach((p, i) => {
      centre[i % 3] += p / 8
    })
    let scale = expansion
    points.forEach((p, i) => {
      const axis = i % 3
      const delta = p - centre[axis]
      if (delta) scale = Math.min(scale, ((delta > 0 ? max[axis] : min[axis]) - centre[axis]) / delta)
    })
    out.position.push(
      ...points.map((p, i) => +(expansion === 1 ? p : centre[i % 3] + (p - centre[i % 3]) * scale).toFixed(4)),
    )
    out.normal.push(...mesh.normal.slice(card * 24, card * 24 + 24))
    out.uv.push(...mesh.uv.slice(card * 16, card * 16 + 16))
    out.index.push(...mesh.index.slice(card * 12, card * 12 + 12).map((i) => base + i - card * 8))
  }
  return out
}

/** Lift any leaf card whose lowest vertex dips below z = 0.04 m so crowns stay above paving. */
function liftLowLeafCards(leaves) {
  const pos = leaves.getAttribute('position')
  const count = pos.count
  for (let card = 0; card + 8 <= count; card += 8) {
    let minZ = Infinity
    for (let v = 0; v < 8; v++) minZ = Math.min(minZ, pos.getZ(card + v))
    if (minZ < 0.04) {
      const lift = 0.04 - minZ
      for (let v = 0; v < 8; v++) pos.setZ(card + v, pos.getZ(card + v) + lift)
    }
  }
  pos.needsUpdate = true
}

/** Resize an EZ-Tree leaf texture to 512x512, optionally remapping green foliage hues. */
async function writeLeafTexture(srcName, dstName, remap) {
  const image = await loadImage(resolve(leavesDir, srcName))
  const size = 512
  const canvas = createCanvas(size, size)
  const ctx = canvas.getContext('2d')
  ctx.drawImage(image, 0, 0, size, size)
  if (remap) {
    const imgData = ctx.getImageData(0, 0, size, size)
    const d = imgData.data
    for (let i = 0; i < d.length; i += 4) {
      const a = d[i + 3]
      if (a === 0) continue
      const r = d[i], g = d[i + 1], b = d[i + 2]
      const [nr, ng, nb] = remap(r, g, b)
      d[i] = Math.max(0, Math.min(255, Math.round(nr)))
      d[i + 1] = Math.max(0, Math.min(255, Math.round(ng)))
      d[i + 2] = Math.max(0, Math.min(255, Math.round(nb)))
    }
    ctx.putImageData(imgData, 0, 0)
  }
  const png = await canvas.encode('png')
  writeFileSync(resolve(output, dstName), png)
  console.log(`leaf texture ${dstName}: ${(png.length / 1024).toFixed(1)} KB`)
}

// 1. Write shared leaf textures (512x512 RGBA PNGs).
await writeLeafTexture('aspen_color.png', 'aspen-leaves.png')
await writeLeafTexture('oak_color.png', 'oak-leaves.png')
await writeLeafTexture('pine_color.png', 'pine-leaves.png')

// Cherry blossom: remap dense oak foliage clusters to soft sakura pink while keeping twigs brown.
await writeLeafTexture('oak_color.png', 'blossom-leaves.png', (r, g, b) => {
  const greenness = Math.max(0, Math.min(1, (g - Math.max(r, b) * 0.85) / 50))
  if (greenness < 0.08) return [r * 0.92, g * 0.82, b * 0.82]
  const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255
  const bright = Math.pow(Math.min(1, lum * 1.45 + 0.22), 0.7)
  const pr = 244 * bright + 18
  const pg = 172 * bright + 18
  const pb = 198 * bright + 22
  return [
    r + (pr - r) * greenness,
    g + (pg - g) * greenness,
    b + (pb - b) * greenness,
  ]
})

// Red maple: remap green foliage pixels to rich autumn crimson / warm scarlet.
await writeLeafTexture('oak_color.png', 'maple-leaves.png', (r, g, b) => {
  const greenness = Math.max(0, Math.min(1, (g - Math.max(r, b) * 0.88) / 50))
  if (greenness < 0.08) return [r * 0.95, g * 0.78, b * 0.72]
  const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255
  const warm = Math.min(1, lum * 1.35 + 0.08)
  const mr = 215 * warm + 18
  const mg = 72 * warm * warm + 16
  const mb = 44 * warm + 10
  return [
    r + (mr - r) * greenness,
    g + (mg - g) * greenness,
    b + (mb - b) * greenness,
  ]
})

// 2. Bake each variant's full, distant LOD, and far LOD meshes.
for (const spec of SPECS) {
  const options = JSON.parse(readFileSync(resolve(presetsDir, spec.preset), 'utf8'))
  spec.tweak(options)
  const tree = new Tree()
  tree.loadFromJson(options)
  const branches = tree.branchesMesh.geometry
  const leaves = tree.leavesMesh.geometry
  branches.rotateX(Math.PI / 2)
  leaves.rotateX(Math.PI / 2)

  // Scale to target height before clamping low leaf cards so trunk remains rooted at z = 0.
  const bounds = new THREE.Box3().setFromBufferAttribute(branches.getAttribute('position'))
  bounds.union(new THREE.Box3().setFromBufferAttribute(leaves.getAttribute('position')))
  const scale = spec.height / bounds.max.z
  branches.scale(scale, scale, scale)
  leaves.scale(scale, scale, scale)
  liftLowLeafCards(leaves)

  // Re-normalize max z cleanly to exact spec.height after any low-card lift.
  const postBounds = new THREE.Box3().setFromBufferAttribute(branches.getAttribute('position'))
  postBounds.union(new THREE.Box3().setFromBufferAttribute(leaves.getAttribute('position')))
  const adjust = spec.height / postBounds.max.z
  if (Math.abs(adjust - 1) > 1e-6) {
    branches.scale(adjust, adjust, adjust)
    leaves.scale(adjust, adjust, adjust)
  }

  const full = {
    source: `@dgreenheck/ez-tree 1.1.0, ${spec.preset}, seed ${options.seed}`,
    options,
    branches: pack(branches),
    leaves: pack(leaves),
  }
  const lod = {
    source: full.source,
    derivation: '8 cm branch clustering; alternate intact crossed leaf cards, retaining canopy extrema',
    branches: decimateBranches(full.branches, 0.08),
    leaves: decimateLeaves(full.leaves, 2, 1),
  }
  const leafCards = full.leaves.position.length / 24
  const farStride = Math.max(4, Math.ceil(leafCards / 48))
  const far = {
    source: full.source,
    derivation: `Continuous six-sided main trunk; every ${farStride}th intact crossed leaf card plus canopy extrema, expanded up to 2.5x`,
    branches: decimateTrunk(full.branches, options),
    leaves: decimateLeaves(full.leaves, farStride, 2.5),
  }

  const fullPath = resolve(output, `street-${spec.id}.json`)
  const lodPath = resolve(output, `street-${spec.id}-lod.json`)
  const farPath = resolve(output, `street-${spec.id}-far.json`)
  writeFileSync(fullPath, JSON.stringify(full))
  writeFileSync(lodPath, JSON.stringify(lod))
  writeFileSync(farPath, JSON.stringify(far))
  console.log(
    `${spec.id}: full=${(full.branches.index.length + full.leaves.index.length) / 3}t ` +
      `lod=${(lod.branches.index.length + lod.leaves.index.length) / 3}t ` +
      `far=${(far.branches.index.length + far.leaves.index.length) / 3}t ` +
      `h=${spec.height}m`,
  )
}
copyFileSync(resolve(source, 'LICENSE'), resolve(output, 'EZ-TREE-LICENSE.txt'))
