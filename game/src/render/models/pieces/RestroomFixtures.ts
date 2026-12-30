// Curved ceramic and polished stone surfaces shared by restroom fixtures (Z is up).
import * as THREE from 'three'
import { onDisposeModelMaterials, ownedMaterial } from '../PieceBuilder.ts'
import type { ModelMaterials, ModuleContext } from '../PieceBuilder.ts'
import { tierRoundedBoxGeometry, tierSegments } from '../tierGeometry.ts'

const blackMarbleCache = new WeakMap<ModelMaterials, THREE.MeshStandardMaterial>()

function mulberry32(seed: number): () => number {
  let s = seed >>> 0
  return () => {
    s = (s + 0x6d2b79f5) >>> 0
    let t = Math.imul(s ^ (s >>> 15), 1 | s)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

function periodicNoise2D(periodX: number, periodY: number, seed: number): (u: number, v: number) => number {
  const rng = mulberry32(seed)
  const grid = new Float32Array(periodX * periodY)
  for (let i = 0; i < grid.length; i++) grid[i] = rng()
  return (u: number, v: number) => {
    const fx = (((u % 1) + 1) % 1) * periodX
    const fy = (((v % 1) + 1) % 1) * periodY
    const x0 = Math.floor(fx) % periodX
    const y0 = Math.floor(fy) % periodY
    const x1 = (x0 + 1) % periodX
    const y1 = (y0 + 1) % periodY
    const tx = fx - Math.floor(fx)
    const ty = fy - Math.floor(fy)
    const sx = tx * tx * (3 - 2 * tx)
    const sy = ty * ty * (3 - 2 * ty)
    const a = grid[y0 * periodX + x0]!
    const b = grid[y0 * periodX + x1]!
    const c = grid[y1 * periodX + x0]!
    const d = grid[y1 * periodX + x1]!
    return (a + (b - a) * sx) + ((c + (d - c) * sx) - (a + (b - a) * sx)) * sy
  }
}

/** Deterministic horizontally and vertically seamless 512² Nero Marquina black marble map. */
function drawBlackMarbleTexture(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null
  const size = 512
  const canvas = document.createElement('canvas')
  canvas.width = size
  canvas.height = size
  const ctx2d = canvas.getContext('2d')
  if (!ctx2d || typeof ctx2d.createImageData !== 'function') return null
  const img = ctx2d.createImageData(size, size)
  if (!img?.data) return null
  const data = img.data

  const n1 = periodicNoise2D(4, 4, 0x51a0c31d)
  const n2 = periodicNoise2D(8, 8, 0x9b47e12a)
  const n3 = periodicNoise2D(16, 16, 0x2f81d405)
  const n4 = periodicNoise2D(32, 32, 0x7c13a86b)
  const warpX = periodicNoise2D(6, 6, 0x3a910f4c)
  const warpY = periodicNoise2D(6, 6, 0x8422b7d3)

  for (let py = 0; py < size; py++) {
    const v = py / size
    for (let px = 0; px < size; px++) {
      const u = px / size
      // Base charcoal-obsidian clouding so the stone has depth without going flat black.
      const fbm = n1(u, v) * 0.52 + n2(u, v) * 0.28 + n3(u, v) * 0.14 + n4(u, v) * 0.06
      const wx = (warpX(u, v) - 0.5) * 0.28 + (n3(u, v) - 0.5) * 0.08
      const wy = (warpY(u, v) - 0.5) * 0.28 + (n4(u, v) - 0.5) * 0.06

      // Periodic diagonal primary calcite veins (exact integer periods -> seamless across 1 m joins).
      const phase1 = (u * 2 + v * 1 + wx * 1.45 + wy * 0.75) * Math.PI * 2
      const ridge1 = 1 - Math.abs(Math.sin(phase1))
      const primaryVein = Math.pow(Math.max(0, ridge1), 24)
      const primaryHalo = Math.pow(Math.max(0, ridge1), 5) * 0.16

      // Finer secondary counter-veins.
      const phase2 = (u * 3 - v * 2 + wx * 1.9 - wy * 1.2 + 0.35) * Math.PI * 2
      const ridge2 = 1 - Math.abs(Math.sin(phase2))
      const secondaryVein = Math.pow(Math.max(0, ridge2), 34) * 0.62

      // Modulate vein continuity naturally so veins taper and break rather than forming stripes.
      const continuity = Math.min(1, Math.max(0, (n2(u + 0.17, v + 0.43) - 0.24) * 1.65))
      const vein = (primaryVein * 0.78 + secondaryVein * 0.55) * continuity + primaryHalo * continuity

      const baseR = 23 + fbm * 17
      const baseG = 25 + fbm * 18
      const baseB = 29 + fbm * 20
      const r = Math.min(242, Math.round(baseR + vein * 188))
      const g = Math.min(244, Math.round(baseG + vein * 192))
      const b = Math.min(248, Math.round(baseB + vein * 198))

      const idx = (py * size + px) * 4
      data[idx] = r
      data[idx + 1] = g
      data[idx + 2] = b
      data[idx + 3] = 255
    }
  }
  ctx2d.putImageData(img, 0, 0)
  const tex = new THREE.CanvasTexture(canvas)
  tex.colorSpace = THREE.SRGBColorSpace
  tex.wrapS = THREE.RepeatWrapping
  tex.wrapT = THREE.RepeatWrapping
  tex.anisotropy = 4
  tex.needsUpdate = true
  return tex
}

/** Shared polished black marble material for modern restroom vanities. */
export function blackMarbleMaterial(ctx: ModuleContext): THREE.MeshStandardMaterial {
  const cached = blackMarbleCache.get(ctx.mats)
  if (cached) return cached
  const map = drawBlackMarbleTexture()
  const mat = new THREE.MeshStandardMaterial({
    name: 'blackMarble',
    color: map ? 0xffffff : 0x202328,
    ...(map ? { map } : {}),
    roughness: 0.16,
    metalness: 0.04,
  })
  blackMarbleCache.set(ctx.mats, mat)
  onDisposeModelMaterials(ctx.mats, () => {
    map?.dispose()
    mat.dispose()
  })
  return mat
}

export function ceramicMaterial(ctx: ModuleContext): THREE.MeshStandardMaterial {
  return ownedMaterial(ctx, new THREE.MeshStandardMaterial({ color: 0xf3f3ed, roughness: 0.18, metalness: 0 }))
}

export function roundedFixture(g: THREE.Group, mat: THREE.Material, x: number, y: number, z: number, w: number, d: number, h: number, radius: number): THREE.Mesh {
  const mesh = new THREE.Mesh(tierRoundedBoxGeometry(w, d, h, 2, radius), mat)
  mesh.position.set(x, y, z)
  g.add(mesh)
  return mesh
}

/** A profile folding inward makes a real hollow rather than a dark cap. */
export function turnedFixture(g: THREE.Group, mat: THREE.Material, profile: number[][], x: number, y: number, sx = 1, sy = 1): THREE.Mesh {
  const mesh = new THREE.Mesh(new THREE.LatheGeometry(profile.map(([r, z]) => new THREE.Vector2(r, z)), tierSegments(22, 12, 8)), mat)
  mesh.geometry.rotateX(Math.PI / 2)
  mesh.scale.set(sx, sy, 1)
  mesh.position.set(x, y, 0)
  g.add(mesh)
  return mesh
}

export function fixtureRing(g: THREE.Group, mat: THREE.Material, x: number, y: number, z: number, radius: number, tube: number, sx = 1, sy = 1): THREE.Mesh {
  const mesh = new THREE.Mesh(new THREE.TorusGeometry(radius, tube, tierSegments(6, 5, 4), tierSegments(24, 12, 8)), mat)
  mesh.scale.set(sx, sy, 0.65)
  mesh.position.set(x, y, z)
  g.add(mesh)
  return mesh
}
