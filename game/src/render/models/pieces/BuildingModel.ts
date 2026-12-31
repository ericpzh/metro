import * as THREE from 'three'
import kit from '../../../../../unity/Assets/StationDesigner/Resources/SkyPanoramas/CityBlocks.json' with { type: 'json' }
import type { Module } from '../../../sim/types.ts'
import { isBuildingVariant } from '../../../sim/buildings.ts'
import { guangzhouBuilding } from './GuangzhouBuildings.ts'
import { currentModelDetail } from '../tierGeometry.ts'
import { PieceBuilder, onDisposeModelMaterials, type ModelMaterials } from '../PieceBuilder.ts'

/** CityBlocks.json building indices & bay offsets matching `floorDecorSpec`. */
const BUILDING_SPECS = {
  short: { blockIndex: 0, ox: 11.5, oy: 3.55, floors: 4, pitch: 3.05, glassHex: 0x556875 },
  tall: { blockIndex: 6, ox: 13.0, oy: 3.55, floors: 10, pitch: 3.65, glassHex: 0x4f6b7d },
} as const

/** Glazing RGB values emitted by `tools/city-blocks.mjs` for blocks 0 and 6. */
const GLASS_COLORS: ReadonlySet<number> = new Set([
  0x617381, 0x597789, 0x476373, 0x78909c, 0x394955, 0x849397, 0x98a3a5,
])

interface BuildingMaterialKit {
  shell: THREE.MeshStandardMaterial
  glass: THREE.MeshStandardMaterial
}

const buildingKitCache = new WeakMap<Partial<ModelMaterials>, BuildingMaterialKit>()

function createBuildingMaterialKit(): BuildingMaterialKit {
  const shell = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    vertexColors: true,
    roughness: 0.84,
    metalness: 0.04,
  })
  shell.name = 'buildingShell'

  const glass = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    vertexColors: true,
    roughness: 0.22,
    metalness: 0.18,
  })
  glass.name = 'buildingGlass'

  return { shell, glass }
}

function getBuildingMaterialKit(
  mats: Partial<ModelMaterials> | undefined,
  ownFallback: (m: THREE.Material) => void,
): BuildingMaterialKit {
  if (mats && 'steel' in mats && mats.steel) {
    let cached = buildingKitCache.get(mats)
    if (!cached) {
      cached = createBuildingMaterialKit()
      buildingKitCache.set(mats, cached)
      onDisposeModelMaterials(mats as ModelMaterials, () => {
        buildingKitCache.delete(mats)
        cached!.shell.dispose()
        cached!.glass.dispose()
      })
    }
    return cached
  }
  const standalone = createBuildingMaterialKit()
  ownFallback(standalone.shell)
  ownFallback(standalone.glass)
  return standalone
}

interface MeshBucket {
  pos: number[]
  norm: number[]
  uv: number[]
  col: number[]
  idx: number[]
}

function makeBucket(): MeshBucket {
  return { pos: [], norm: [], uv: [], col: [], idx: [] }
}

function toGeometry(b: MeshBucket): THREE.BufferGeometry | null {
  if (b.idx.length === 0) return null
  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.Float32BufferAttribute(b.pos, 3))
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(b.norm, 3))
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(b.uv, 2))
  geo.setAttribute('color', new THREE.Float32BufferAttribute(b.col, 3))
  geo.setIndex(b.idx)
  return geo
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)))
  return t * t * (3 - 2 * t)
}

/** Both the original CityBlocks and the Guangzhou models use two batched, vertex-coloured meshes. */
export class BuildingModel extends PieceBuilder {
  readonly kind = 'building'

  build(mod: Extract<Module, { type: 'building' }>): THREE.Group {
    const g = new THREE.Group()
    const variant = isBuildingVariant(mod.cfg.variant) ? mod.cfg.variant : 'short'
    const detail = currentModelDetail()
    const matKit = getBuildingMaterialKit(this.ctx.mats, (m) => this.ownedMaterial(m))

    const shellBucket = makeBucket()
    const glassBucket = makeBucket()
    const color = new THREE.Color()

    const pushQuad = (
      bucket: MeshBucket,
      x0: number, y0: number, z0: number,
      x1: number, y1: number, z1: number,
      x2: number, y2: number, z2: number,
      x3: number, y3: number, z3: number,
      uScale: number, vScale: number,
    ) => {
      const ux = x1 - x0, uy = y1 - y0, uz = z1 - z0
      const vx = x2 - x0, vy = y2 - y0, vz = z2 - z0
      let nx = uy * vz - uz * vy
      let ny = uz * vx - ux * vz
      let nz = ux * vy - uy * vx
      const len = Math.hypot(nx, ny, nz)
      if (len < 1e-8) return
      nx /= len; ny /= len; nz /= len

      const base = bucket.pos.length / 3
      const verts: ReadonlyArray<[number, number, number]> = [
        [x0, y0, z0], [x1, y1, z1], [x2, y2, z2], [x3, y3, z3],
      ]
      for (let k = 0; k < 4; k++) {
        const [px, py, pz] = verts[k]!
        bucket.pos.push(px, py, pz)
        bucket.norm.push(nx, ny, nz)
        const u = k === 1 || k === 2 ? uScale : 0
        const v = k === 2 || k === 3 ? vScale : 0
        bucket.uv.push(u, v)
        // Subtle base-to-upper vertical AO matching CityBlocks.shader.
        const ao = 0.78 + 0.22 * smoothstep(0, 12, pz)
        bucket.col.push(color.r * ao, color.g * ao, color.b * ao)
      }
      bucket.idx.push(base, base + 1, base + 2, base, base + 2, base + 3)
    }

    // Authored in metres from the lot corner. placeLocal already offsets to the first cell centre.
    const legacy = variant === 'short' || variant === 'tall'
    if (!legacy) {
      guangzhouBuilding(variant, detail, (rgb, glass, a, b, c, d) => {
        color.setHex(rgb)
        pushQuad(glass ? glassBucket : shellBucket,
          a[0] - .5, a[1] - .5, a[2], b[0] - .5, b[1] - .5, b[2],
          c[0] - .5, c[1] - .5, c[2], d[0] - .5, d[1] - .5, d[2], 1, 1)
      })
    }

    const spec = legacy ? BUILDING_SPECS[variant] : null
    const block = spec && kit.blocks[spec.blockIndex]
    const parts = block && (detail === 'low' ? block.low : detail === 'balanced' ? block.balanced : block.parts)
    for (let i = 0; spec && parts && i < parts.length; i += 8) {
      const x = parts[i]! / 100 + spec.ox
      const y = parts[i + 1]! / 100 + spec.oy
      const z = parts[i + 2]! / 100
      const w = parts[i + 3]! / 100
      const d = parts[i + 4]! / 100
      const h = parts[i + 5]! / 100
      const rgb = parts[i + 6]!
      const paint = parts[i + 7]!

      color.setHex(rgb)
      const isGlass = paint === 1 || paint === 2 || paint === 3 || GLASS_COLORS.has(rgb)
      const a = x - w / 2
      const b = x + w / 2
      const bucket = isGlass ? glassBucket : shellBucket

      if (h === 0) {
        pushQuad(bucket, a, y, z, b, y, z, b, y + d, z, a, y + d, z, Math.abs(w), Math.abs(d))
        continue
      }
      if (w !== 0) {
        pushQuad(bucket, a, y, z, b, y, z, b, y, z + h, a, y, z + h, Math.abs(w), Math.abs(h))
      }
      if (d !== 0) {
        const start = d < 0 ? y - d : y
        const end = d < 0 ? y : y + d
        pushQuad(bucket, b, start, z, b, end, z, b, end, z + h, b, start, z + h, Math.abs(d), Math.abs(h))
      }
      if (d === 0 || w === 0) continue
      pushQuad(bucket, b, y + d, z, a, y + d, z, a, y + d, z + h, b, y + d, z + h, Math.abs(w), Math.abs(h))
      pushQuad(bucket, a, y + d, z, a, y, z, a, y, z + h, a, y + d, z + h, Math.abs(d), Math.abs(h))
      pushQuad(bucket, a, y, z + h, b, y, z + h, b, y + d, z + h, a, y + d, z + h, Math.abs(w), Math.abs(d))
      pushQuad(bucket, a, y + d, z, b, y + d, z, b, y, z, a, y, z, Math.abs(w), Math.abs(d))

      // Balanced/Low shell boxes carry paint === 5 instead of per-window quads:
      // emit one lightweight glazed ribbon per floor on each face using `buildingGlass`
      // so all three tiers share the exact same two canonical materials.
      if (paint === 5 && w > 8 && d > 8) {
        color.setHex(spec.glassHex)
        const inset = 0.7
        const off = 0.04
        const bandH = spec.pitch * 0.56
        for (let f = 0; f < spec.floors; f++) {
          const z0 = 4.4 + f * spec.pitch + spec.pitch * 0.22
          const z1 = z0 + bandH
          pushQuad(glassBucket, a + inset, y - off, z0, b - inset, y - off, z0, b - inset, y - off, z1, a + inset, y - off, z1, Math.abs(w) - inset * 2, bandH)
          pushQuad(glassBucket, b - inset, y + d + off, z0, a + inset, y + d + off, z0, a + inset, y + d + off, z1, b - inset, y + d + off, z1, Math.abs(w) - inset * 2, bandH)
          pushQuad(glassBucket, b + off, y + inset, z0, b + off, y + d - inset, z0, b + off, y + d - inset, z1, b + off, y + inset, z1, Math.abs(d) - inset * 2, bandH)
          pushQuad(glassBucket, a - off, y + d - inset, z0, a - off, y + inset, z0, a - off, y + inset, z1, a - off, y + d - inset, z1, Math.abs(d) - inset * 2, bandH)
        }
      }
    }

    const shellGeo = toGeometry(shellBucket)
    if (shellGeo) {
      const m = new THREE.Mesh(shellGeo, matKit.shell)
      m.name = 'building-shell'
      g.add(m)
    }
    const glassGeo = toGeometry(glassBucket)
    if (glassGeo) {
      const m = new THREE.Mesh(glassGeo, matKit.glass)
      m.name = 'building-glass'
      g.add(m)
    }

    return this.placeLocal(g, mod)
  }
}
