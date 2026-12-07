import * as THREE from 'three'
import { canvasTexture, onDisposeModelMaterials, type ModelMaterials } from '../PieceBuilder.ts'

export const ROAD_ASPHALT_TILE_METRES = 6
export const ROAD_CONCRETE_TILE_METRES = 3
export const ROAD_CURB_TILE_METRES = 2
export const ROAD_PAINT_TILE_METRES = 4

function mulberry32(seedInit: number): () => number {
  let s = seedInit | 0
  return () => {
    s = (s + 0x6d2b79f5) | 0
    let t = Math.imul(s ^ (s >>> 15), 1 | s)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** Seamless AC-13 / SMA-13 Chinese urban asphalt texture (512×512, 6 m × 6 m). */
export function drawRoadAsphaltTexture(g: CanvasRenderingContext2D, size = 512): void {
  const rand = mulberry32(0x41535048)
  const img = typeof g.createImageData === 'function' ? g.createImageData(size, size) : null
  if (!img?.data) {
    g.fillStyle = '#3b4047'
    g.fillRect(0, 0, size, size)
    return
  }
  const data = img.data

  // Low-frequency periodic weathering grid (16×16) and mid-frequency grit (64×64).
  const grid = (cells: number): Float32Array =>
    Float32Array.from({ length: cells * cells }, () => rand() * 2 - 1)
  const sampleGrid = (vals: Float32Array, cells: number, x: number, y: number): number => {
    const sx = (x / size) * cells
    const sy = (y / size) * cells
    const ix = Math.floor(sx), iy = Math.floor(sy)
    const fx = sx - ix, fy = sy - iy
    const ux = fx * fx * (3 - 2 * fx)
    const uy = fy * fy * (3 - 2 * fy)
    const m = cells - 1
    const r0 = (iy & m) * cells, r1 = ((iy + 1) & m) * cells
    const c0 = ix & m, c1 = (ix + 1) & m
    const a = vals[r0 + c0]! + (vals[r0 + c1]! - vals[r0 + c0]!) * ux
    const b = vals[r1 + c0]! + (vals[r1 + c1]! - vals[r1 + c0]!) * ux
    return a + (b - a) * uy
  }

  const macro = grid(12)
  const medium = grid(48)
  const fine = grid(192)

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const m1 = sampleGrid(macro, 12, x, y)
      const m2 = sampleGrid(medium, 48, x, y)
      const m3 = sampleGrid(fine, 192, x, y)
      // Base charcoal asphalt ~#3c4047 (sRGB 60, 64, 71), matching scene exposure.
      const speck = (rand() - 0.5) * 14
      const tone = m1 * 7.5 + m2 * 6.0 + m3 * 8.5 + speck
      const quartz = rand() > 0.968 ? 14 + rand() * 18 : 0
      const pore = rand() < 0.045 ? -(10 + rand() * 12) : 0
      const r = Math.max(24, Math.min(130, 58 + tone + quartz + pore))
      const gr = Math.max(26, Math.min(134, 62 + tone + quartz * 0.96 + pore))
      const b = Math.max(28, Math.min(142, 68 + tone + quartz * 0.92 + pore))
      const idx = (y * size + x) * 4
      data[idx] = r
      data[idx + 1] = gr
      data[idx + 2] = b
      data[idx + 3] = 255
    }
  }
  g.putImageData(img, 0, 0)

  // Fine angular crushed basalt & limestone aggregate chips wrapped seamlessly.
  const offsets = [-size, 0, size]
  for (let i = 0; i < 4200; i++) {
    const cx = rand() * size
    const cy = rand() * size
    const w = 1.2 + rand() * 2.4
    const h = 1.0 + rand() * 2.0
    const v = rand() < 0.45 ? 36 + Math.floor(rand() * 18) : 72 + Math.floor(rand() * 34)
    g.fillStyle = `rgba(${v},${v + 2},${v + 5},0.34)`
    for (const dx of offsets) {
      const px = cx + dx
      if (px + w < 0 || px > size) continue
      for (const dy of offsets) {
        const py = cy + dy
        if (py + h < 0 || py > size) continue
        g.fillRect(px, py, w, h)
      }
    }
  }
}

/** Seamless weathered municipal concrete patch texture (256×256, 3 m × 3 m). */
export function drawRoadConcretePatchTexture(g: CanvasRenderingContext2D, size = 256): void {
  const rand = mulberry32(0x434f4e43)
  const img = typeof g.createImageData === 'function' ? g.createImageData(size, size) : null
  if (!img?.data) {
    g.fillStyle = '#8e9194'
    g.fillRect(0, 0, size, size)
    return
  }
  const data = img.data
  const macro = Float32Array.from({ length: 64 }, () => rand() * 2 - 1)
  const sampleMacro = (x: number, y: number): number => {
    const sx = (x / size) * 8, sy = (y / size) * 8
    const ix = Math.floor(sx), iy = Math.floor(sy)
    const fx = sx - ix, fy = sy - iy
    const ux = fx * fx * (3 - 2 * fx), uy = fy * fy * (3 - 2 * fy)
    const r0 = (iy & 7) * 8, r1 = ((iy + 1) & 7) * 8
    const c0 = ix & 7, c1 = (ix + 1) & 7
    const a = macro[r0 + c0]! + (macro[r0 + c1]! - macro[r0 + c0]!) * ux
    const b = macro[r1 + c0]! + (macro[r1 + c1]! - macro[r1 + c0]!) * ux
    return a + (b - a) * uy
  }
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const m = sampleMacro(x, y) * 11
      const broom = Math.sin((y / size) * Math.PI * 2 * 44) * 2.2
      const grit = (rand() - 0.5) * 13
      const pore = rand() < 0.025 ? -(14 + rand() * 14) : 0
      const base = 140 + m + broom + grit + pore
      const idx = (y * size + x) * 4
      data[idx] = Math.max(70, Math.min(200, base + 2))
      data[idx + 1] = Math.max(70, Math.min(200, base + 1))
      data[idx + 2] = Math.max(68, Math.min(198, base - 2))
      data[idx + 3] = 255
    }
  }
  g.putImageData(img, 0, 0)
}

/** Seamless municipal granite curbstone texture (256×128, 2 m repeat = two 1 m stone blocks). */
export function drawRoadGraniteCurbTexture(g: CanvasRenderingContext2D, w = 256, h = 128): void {
  const rand = mulberry32(0x43555242)
  const img = typeof g.createImageData === 'function' ? g.createImageData(w, h) : null
  if (!img?.data) {
    g.fillStyle = '#9ea3a8'
    g.fillRect(0, 0, w, h)
    return
  }
  const data = img.data
  for (let y = 0; y < h; y++) {
    // Subtle slight shade shift between block 0 and block 1 plus weathered bottom/gutter edge.
    const grime = Math.max(0, 1 - y / (h * 0.35)) * 14
    for (let x = 0; x < w; x++) {
      const blockTint = x < w / 2 ? 3 : -3
      const mineral = (rand() - 0.5) * 18
      const mica = rand() < 0.06 ? -24 : rand() > 0.94 ? 18 : 0
      const v = 160 + blockTint + mineral + mica - grime
      const idx = (y * w + x) * 4
      data[idx] = Math.max(65, Math.min(220, v))
      data[idx + 1] = Math.max(66, Math.min(220, v + 2))
      data[idx + 2] = Math.max(68, Math.min(222, v + 4))
      data[idx + 3] = 255
    }
  }
  g.putImageData(img, 0, 0)
  // Crisp mortar joints every 1.0 m (at x = 0 and x = w / 2).
  for (const jointX of [0, w / 2]) {
    g.fillStyle = 'rgba(52,56,62,0.78)'
    g.fillRect(jointX, 0, 3, h)
    g.fillStyle = 'rgba(218,222,226,0.45)'
    g.fillRect((jointX + 3) % w, 0, 2, h)
  }
}

/** Seamless micro-weathered thermoplastic road-paint grain (256×256, multiplied by paint tint). */
export function drawRoadPaintTexture(g: CanvasRenderingContext2D, size = 256): void {
  const rand = mulberry32(0x5041494e)
  const img = typeof g.createImageData === 'function' ? g.createImageData(size, size) : null
  if (!img?.data) {
    g.fillStyle = '#f4f6f3'
    g.fillRect(0, 0, size, size)
    return
  }
  const data = img.data
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      // Near-white neutral mask (234..255) with occasional dark asphalt aggregate pinholes.
      const pinhole = rand() < 0.022 ? -(48 + rand() * 44) : 0
      const scuff = (rand() - 0.5) * 12
      const v = Math.max(130, Math.min(255, 246 + scuff + pinhole))
      const idx = (y * size + x) * 4
      data[idx] = v
      data[idx + 1] = v
      data[idx + 2] = v
      data[idx + 3] = 255
    }
  }
  g.putImageData(img, 0, 0)
  // Subtle tire-scuff streaks across the paint.
  for (let i = 0; i < 24; i++) {
    const y = rand() * size
    const h = 3 + rand() * 9
    g.fillStyle = `rgba(60,64,70,${(0.04 + rand() * 0.06).toFixed(3)})`
    g.fillRect(0, y, size, h)
  }
}

/** Chinese GB/T 23858 circular ductile cast-iron municipal manhole cover (256×256). */
export function drawManholeCoverTexture(g: CanvasRenderingContext2D, size = 256): void {
  const rand = mulberry32(0x4d414e48)
  const cx = size / 2, cy = size / 2
  const outerR = size * 0.49
  const lidR = size * 0.435

  // Outer bearing frame background (dark cast iron).
  g.fillStyle = '#2a2e34'
  g.fillRect(0, 0, size, size)

  // Heavy cast-iron outer ring.
  g.beginPath()
  g.arc(cx, cy, outerR, 0, Math.PI * 2)
  g.fillStyle = '#333840'
  g.fill()
  g.lineWidth = 5
  g.strokeStyle = '#1e2227'
  g.stroke()

  // Recessed shadow groove between frame and lid.
  g.beginPath()
  g.arc(cx, cy, lidR + 4, 0, Math.PI * 2)
  g.fillStyle = '#1b1e23'
  g.fill()

  // Ductile cast-iron lid body (subtle weathered iron-grey with faint warm oxidation).
  g.beginPath()
  g.arc(cx, cy, lidR, 0, Math.PI * 2)
  g.fillStyle = '#474c53'
  g.fill()

  // Fine cast-iron surface speckle.
  for (let i = 0; i < 1600; i++) {
    const a = rand() * Math.PI * 2
    const r = Math.sqrt(rand()) * (lidR - 2)
    const shade = 52 + Math.floor(rand() * 44)
    const rust = rand() < 0.22 ? 9 : 0
    g.fillStyle = `rgba(${shade + rust},${shade + Math.floor(rust * 0.5)},${shade + 2},0.42)`
    g.fillRect(cx + Math.cos(a) * r, cy + Math.sin(a) * r, 2, 2)
  }

  // Concentric embossed iron rings.
  for (const [ratio, lw, col] of [
    [0.415, 3, '#2d3138'],
    [0.398, 2, '#5f656e'],
    [0.315, 3, '#2d3138'],
    [0.302, 1.5, '#5b616a'],
    [0.195, 3, '#2d3138'],
    [0.184, 1.5, '#5e646c'],
  ] as const) {
    g.beginPath()
    g.arc(cx, cy, size * ratio, 0, Math.PI * 2)
    g.lineWidth = lw
    g.strokeStyle = col
    g.stroke()
  }

  // Radial anti-slip tread lugs in the outer & middle annuli.
  for (let ring = 0; ring < 2; ring++) {
    const r0 = size * (ring === 0 ? 0.328 : 0.212)
    const r1 = size * (ring === 0 ? 0.388 : 0.285)
    const count = ring === 0 ? 28 : 18
    for (let i = 0; i < count; i++) {
      const a = (i / count) * Math.PI * 2
      g.strokeStyle = '#2c3037'
      g.lineWidth = 4.5
      g.beginPath()
      g.moveTo(cx + Math.cos(a) * r0, cy + Math.sin(a) * r0)
      g.lineTo(cx + Math.cos(a) * r1, cy + Math.sin(a) * r1)
      g.stroke()
      g.strokeStyle = '#60666f'
      g.lineWidth = 2
      g.beginPath()
      g.moveTo(cx + Math.cos(a + 0.015) * r0, cy + Math.sin(a + 0.015) * r0)
      g.lineTo(cx + Math.cos(a + 0.015) * r1, cy + Math.sin(a + 0.015) * r1)
      g.stroke()
    }
  }

  // Central hub cross-ribs (classic Chinese municipal utility emblem motif).
  g.strokeStyle = '#32373e'
  g.lineWidth = 4
  g.beginPath()
  g.moveTo(cx - size * 0.14, cy); g.lineTo(cx + size * 0.14, cy)
  g.moveTo(cx, cy - size * 0.14); g.lineTo(cx, cy + size * 0.14)
  g.stroke()
  g.beginPath()
  g.arc(cx, cy, size * 0.065, 0, Math.PI * 2)
  g.fillStyle = '#555b64'
  g.fill()
  g.lineWidth = 2.5
  g.strokeStyle = '#292d33'
  g.stroke()

  // Two opposing lifting keyholes near the lid rim.
  for (const s of [-1, 1]) {
    g.fillStyle = '#171a1f'
    g.fillRect(cx + s * (lidR - 14) - 5, cy - 11, 10, 22)
    g.strokeStyle = '#636972'
    g.lineWidth = 1.2
    g.strokeRect(cx + s * (lidR - 14) - 5, cy - 11, 10, 22)
  }
}

/** Rectangular Chinese municipal telecom/power twin-lid handhole cover (256×256). */
export function drawRectHandholeTexture(g: CanvasRenderingContext2D, size = 256): void {
  const rand = mulberry32(0x48414e44)
  g.fillStyle = '#2b2f35'
  g.fillRect(0, 0, size, size)

  // Outer frame highlight.
  g.strokeStyle = '#555b63'
  g.lineWidth = 4
  g.strokeRect(6, 6, size - 12, size - 12)

  // Twin recessed ductile-iron lid panels.
  const drawPanel = (y0: number, h: number) => {
    g.fillStyle = '#454a52'
    g.fillRect(14, y0, size - 28, h)
    g.strokeStyle = '#1c2026'
    g.lineWidth = 3
    g.strokeRect(14, y0, size - 28, h)
    // Anti-slip diamond waffle tread grid.
    g.strokeStyle = '#333840'
    g.lineWidth = 2
    for (let x = 26; x < size - 22; x += 16) {
      g.beginPath()
      g.moveTo(x, y0 + 6)
      g.lineTo(x, y0 + h - 6)
      g.stroke()
    }
    for (let y = y0 + 14; y < y0 + h - 8; y += 16) {
      g.beginPath()
      g.moveTo(20, y)
      g.lineTo(size - 20, y)
      g.stroke()
    }
    // Raised bevel dots at grid cells.
    g.fillStyle = '#5a6069'
    for (let x = 22; x < size - 24; x += 16) {
      for (let y = y0 + 10; y < y0 + h - 10; y += 16) {
        g.fillRect(x, y, 5, 5)
      }
    }
    // Centre lift key slot.
    g.fillStyle = '#181b20'
    g.fillRect(size / 2 - 14, y0 + h / 2 - 4, 28, 8)
  }

  drawPanel(14, size / 2 - 18)
  drawPanel(size / 2 + 4, size / 2 - 18)

  // Surface iron wear & rust dust.
  for (let i = 0; i < 900; i++) {
    const v = 50 + Math.floor(rand() * 42)
    const rust = rand() < 0.25 ? 8 : 0
    g.fillStyle = `rgba(${v + rust},${v + Math.floor(rust * 0.5)},${v},0.28)`
    g.fillRect(rand() * size, rand() * size, 2, 2)
  }
}

/** Roadside stormwater drain grate (雨水篦子, 128×256; slots perpendicular to traffic along V). */
export function drawDrainGrateTexture(g: CanvasRenderingContext2D, w = 128, h = 256): void {
  const rand = mulberry32(0x47524154)
  // Cast-iron frame body.
  g.fillStyle = '#383d44'
  g.fillRect(0, 0, w, h)
  // Fine metallic speckle.
  for (let i = 0; i < 600; i++) {
    const v = 42 + Math.floor(rand() * 38)
    g.fillStyle = `rgba(${v + 4},${v + 2},${v},0.35)`
    g.fillRect(rand() * w, rand() * h, 2, 2)
  }
  // Outer bevel rim.
  g.strokeStyle = '#1d2026'
  g.lineWidth = 4
  g.strokeRect(2, 2, w - 4, h - 4)
  g.strokeStyle = '#535962'
  g.lineWidth = 2
  g.strokeRect(7, 7, w - 14, h - 14)

  // Transverse anti-bicycle-trap drainage slots (perpendicular to travel axis V).
  const slots = 11
  const padY = 16
  const pitch = (h - padY * 2) / slots
  const slotH = pitch * 0.56
  for (let i = 0; i < slots; i++) {
    const y = padY + i * pitch + (pitch - slotH) / 2
    // Left & right halves separated by a central longitudinal stiffening rib.
    g.fillStyle = '#121519'
    g.fillRect(14, y, w / 2 - 20, slotH)
    g.fillRect(w / 2 + 6, y, w / 2 - 20, slotH)
    // Crisp top metallic lip highlight on each cast-iron bar.
    g.fillStyle = 'rgba(128,136,146,0.45)'
    g.fillRect(14, y - 2, w / 2 - 20, 2)
    g.fillRect(w / 2 + 6, y - 2, w / 2 - 20, 2)
  }
}

export interface RoadMaterialKit {
  asphalt: THREE.MeshStandardMaterial
  asphaltPatch: THREE.MeshStandardMaterial
  concretePatch: THREE.MeshStandardMaterial
  tarCrack: THREE.MeshStandardMaterial
  wheelWear: THREE.MeshStandardMaterial
  wheelWearCore: THREE.MeshStandardMaterial
  brakeWear: THREE.MeshStandardMaterial
  curbGranite: THREE.MeshStandardMaterial
  curbYellow: THREE.MeshStandardMaterial
  curbBlack: THREE.MeshStandardMaterial
  paintWhite: THREE.MeshStandardMaterial
  paintYellow: THREE.MeshStandardMaterial
  manholeRound: THREE.MeshStandardMaterial
  manholeRect: THREE.MeshStandardMaterial
  drainGrate: THREE.MeshStandardMaterial
  ironFrame: THREE.MeshStandardMaterial
  textures: THREE.Texture[]
}

const roadKitCache = new WeakMap<object, RoadMaterialKit>()

function makeTiledTexture(w: number, h: number, draw: (g: CanvasRenderingContext2D) => void): THREE.CanvasTexture {
  const tex = canvasTexture(w, h, draw)
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping
  return tex
}

function makeClampedTexture(w: number, h: number, draw: (g: CanvasRenderingContext2D) => void): THREE.CanvasTexture {
  const tex = canvasTexture(w, h, draw)
  tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping
  return tex
}

function createRoadMaterialKit(): RoadMaterialKit {
  const hasDom = typeof document !== 'undefined' && typeof document.createElement === 'function'
  const textures: THREE.Texture[] = []

  const asphaltMap = hasDom ? makeTiledTexture(512, 512, (g) => drawRoadAsphaltTexture(g, 512)) : undefined
  const concreteMap = hasDom ? makeTiledTexture(256, 256, (g) => drawRoadConcretePatchTexture(g, 256)) : undefined
  const curbMap = hasDom ? makeTiledTexture(256, 128, (g) => drawRoadGraniteCurbTexture(g, 256, 128)) : undefined
  const paintMap = hasDom ? makeTiledTexture(256, 256, (g) => drawRoadPaintTexture(g, 256)) : undefined
  const manholeMap = hasDom ? makeClampedTexture(256, 256, (g) => drawManholeCoverTexture(g, 256)) : undefined
  const handholeMap = hasDom ? makeClampedTexture(256, 256, (g) => drawRectHandholeTexture(g, 256)) : undefined
  const grateMap = hasDom ? makeClampedTexture(128, 256, (g) => drawDrainGrateTexture(g, 128, 256)) : undefined

  for (const t of [asphaltMap, concreteMap, curbMap, paintMap, manholeMap, handholeMap, grateMap]) {
    if (t) textures.push(t)
  }

  const std = (
    color: number,
    roughness: number,
    metalness: number,
    map?: THREE.Texture,
    overlayUnits = 0,
  ) => {
    const mat = new THREE.MeshStandardMaterial(
      map ? { color, map, roughness, metalness } : { color, roughness, metalness },
    )
    if (overlayUnits < 0) {
      // Progressive depth bias keeps coplanar road decals ordered in WebGL's 24-bit
      // forward-Z depth buffer at long camera distances without pulling far in front of 3D obstacles.
      mat.polygonOffset = true
      mat.polygonOffsetFactor = -1
      mat.polygonOffsetUnits = overlayUnits
    }
    return mat
  }

  const asphalt = std(asphaltMap ? 0xffffff : 0x3b3f45, 0.94, 0.0, asphaltMap)
  asphalt.name = 'roadAsphalt'

  const asphaltPatch = std(asphaltMap ? 0xadb2b9 : 0x2a2e34, 0.88, 0.0, asphaltMap, -7)
  asphaltPatch.name = 'roadAsphaltPatch'

  const concretePatch = std(concreteMap ? 0xffffff : 0x8e9194, 0.92, 0.0, concreteMap, -9)
  concretePatch.name = 'roadConcretePatch'

  // Satin dark poured bitumen crack-sealant (沥青灌缝) & patch border seams.
  const tarCrack = std(0x16191e, 0.62, 0.0, undefined, -11)
  tarCrack.name = 'roadTarCrack'

  // Opaque asphalt-textured wheel-track wear bands (two-step feathered darkening,
  // avoiding alpha-sorting conflicts with translucent ambient road vehicles).
  const wheelWear = std(asphaltMap ? 0xe3e6ea : 0x33373d, 0.87, 0.0, asphaltMap, -1)
  wheelWear.name = 'roadWheelWear'

  const wheelWearCore = std(asphaltMap ? 0xd1d5dc : 0x2c3036, 0.80, 0.0, asphaltMap, -3)
  wheelWearCore.name = 'roadWheelWearCore'

  // Darker braking & idling oil-drip wear right behind controlled stop lines.
  const brakeWear = std(asphaltMap ? 0xc2c7ce : 0x272a30, 0.74, 0.0, asphaltMap, -5)
  brakeWear.name = 'roadBrakeWear'

  const curbGranite = std(curbMap ? 0xffffff : 0x9ea3a8, 0.86, 0.0, curbMap)
  curbGranite.name = 'roadCurbGranite'

  const curbYellow = std(0xe6b429, 0.82, 0.0)
  curbYellow.name = 'roadCurbYellow'

  const curbBlack = std(0x262a30, 0.85, 0.0)
  curbBlack.name = 'roadCurbBlack'

  const paintWhite = std(0xeef1f4, 0.78, 0.0, paintMap, -15)
  paintWhite.name = 'roadPaintWhite'

  const paintYellow = std(0xf7c83c, 0.78, 0.0, paintMap, -15)
  paintYellow.name = 'roadPaintYellow'

  const manholeRound = std(manholeMap ? 0xffffff : 0x434850, 0.68, 0.18, manholeMap, -13)
  manholeRound.name = 'roadManholeRound'

  const manholeRect = std(handholeMap ? 0xffffff : 0x454a52, 0.70, 0.16, handholeMap, -13)
  manholeRect.name = 'roadManholeRect'

  const drainGrate = std(grateMap ? 0xffffff : 0x343940, 0.66, 0.22, grateMap, -13)
  drainGrate.name = 'roadDrainGrate'

  const ironFrame = std(0x2c3037, 0.62, 0.24)
  ironFrame.name = 'roadIronFrame'

  return {
    asphalt,
    asphaltPatch,
    concretePatch,
    tarCrack,
    wheelWear,
    wheelWearCore,
    brakeWear,
    curbGranite,
    curbYellow,
    curbBlack,
    paintWhite,
    paintYellow,
    manholeRound,
    manholeRect,
    drainGrate,
    ironFrame,
    textures,
  }
}

function disposeRoadMaterialKit(kit: RoadMaterialKit): void {
  const mats: THREE.Material[] = [
    kit.asphalt, kit.asphaltPatch, kit.concretePatch, kit.tarCrack,
    kit.wheelWear, kit.wheelWearCore, kit.brakeWear, kit.curbGranite, kit.curbYellow,
    kit.curbBlack, kit.paintWhite, kit.paintYellow, kit.manholeRound,
    kit.manholeRect, kit.drainGrate, kit.ironFrame,
  ]
  for (const m of mats) m.dispose()
  for (const t of kit.textures) t.dispose()
}

/**
 * Shared road material kit cached per `ModelMaterials` instance and disposed
 * cleanly with `disposeModelMaterials`. Falls back to a standalone uncached
 * kit in minimal headless unit-test contexts without `createModelMaterials`.
 */
export function getRoadMaterialKit(mats: Partial<ModelMaterials> | undefined, ownFallback?: (m: THREE.Material) => void): RoadMaterialKit {
  if (mats && 'steel' in mats && mats.steel) {
    let kit = roadKitCache.get(mats)
    if (!kit) {
      kit = createRoadMaterialKit()
      roadKitCache.set(mats, kit)
      onDisposeModelMaterials(mats as ModelMaterials, () => {
        roadKitCache.delete(mats)
        disposeRoadMaterialKit(kit!)
      })
    }
    return kit
  }
  const kit = createRoadMaterialKit()
  if (ownFallback) {
    for (const m of [
      kit.asphalt, kit.asphaltPatch, kit.concretePatch, kit.tarCrack,
      kit.wheelWear, kit.wheelWearCore, kit.brakeWear, kit.curbGranite, kit.curbYellow,
      kit.curbBlack, kit.paintWhite, kit.paintYellow, kit.manholeRound,
      kit.manholeRect, kit.drainGrate, kit.ironFrame,
    ]) ownFallback(m)
  }
  return kit
}
