import * as THREE from 'three'
import { tForLanguage } from '../../../sim/i18n.ts'
import { drawModelText } from '../../modelLabels.ts'
import { onDisposeModelMaterials, type ModelMaterials } from '../PieceBuilder.ts'

export interface AcUnitMaterials {
  panel2x1: THREE.MeshStandardMaterial
  panel1x1: THREE.MeshStandardMaterial
  coilFins: THREE.MeshStandardMaterial
  decal: THREE.MeshStandardMaterial
  galvanized: THREE.MeshStandardMaterial
  chrome: THREE.MeshStandardMaterial
  copper: THREE.MeshStandardMaterial
  brass: THREE.MeshStandardMaterial
  louverDark: THREE.MeshStandardMaterial
  louverLight: THREE.MeshStandardMaterial
  insulation: THREE.MeshStandardMaterial
  conduit: THREE.MeshStandardMaterial
  wireOrange: THREE.MeshStandardMaterial
  wireBlue: THREE.MeshStandardMaterial
  accentRed: THREE.MeshStandardMaterial
  accentBlue: THREE.MeshStandardMaterial
  fanBlade: THREE.MeshStandardMaterial
}

/** Sub-rectangle inside the 512×256 `ac-decal` atlas (normalised UV space). */
export interface AcDecalCell {
  readonly u0: number
  readonly v0: number
  readonly u1: number
  readonly v1: number
}

export const AC_DECAL_CELLS = {
  /** Top-left: industrial unit nameplate with blue header band & spec table. */
  nameplate: { u0: 0.01, v0: 0.52, u1: 0.56, v1: 0.98 } satisfies AcDecalCell,
  /** Top-right: dual yellow/black high-voltage & rotating-fan hazard strip. */
  hazard: { u0: 0.58, v0: 0.52, u1: 0.99, v1: 0.98 } satisfies AcDecalCell,
  /** Bottom-left: red high-pressure discharge gauge dial. */
  gaugeHigh: { u0: 0.02, v0: 0.04, u1: 0.24, v1: 0.48 } satisfies AcDecalCell,
  /** Bottom-mid-left: blue low-pressure suction gauge dial. */
  gaugeLow: { u0: 0.26, v0: 0.04, u1: 0.48, v1: 0.48 } satisfies AcDecalCell,
  /** Bottom-right: weatherproof disconnect isolator warning & rating plate. */
  isolator: { u0: 0.52, v0: 0.04, u1: 0.98, v1: 0.48 } satisfies AcDecalCell,
} as const

/**
 * Equirectangular Z-up rooftop sky, horizon and concrete-bounce reflection map.
 * Gives metallic steel plates, galvanized channels, copper pipes and brass valves
 * realistic reflections under the Three.js rig (which carries no scene envMap);
 * glTF export ignores envMap so Unity URP uses its own sky/environment reflections.
 */
function createRooftopReflection(): THREE.DataTexture {
  const width = 128
  const height = 64
  const pixels = new Uint8Array(width * height * 4)
  // Key sun lobe aligned with lightRig.ts key light (60, -80, 120).
  const sunLen = Math.hypot(60, -80, 120)
  const sx = 60 / sunLen
  const sy = -80 / sunLen
  const sz = 120 / sunLen
  // Soft fill sky lobe near (-70, 60, 40).
  const fillLen = Math.hypot(-70, 60, 40)
  const fx = -70 / fillLen
  const fy = 60 / fillLen
  const fz = 40 / fillLen

  for (let y = 0; y < height; y++) {
    const lat = Math.PI * ((y + 0.5) / height - 0.5)
    const sinLat = Math.sin(lat)
    const cosLat = Math.cos(lat)
    for (let x = 0; x < width; x++) {
      const lon = 2 * Math.PI * ((x + 0.5) / width - 0.5)
      // Three.js equirectUv maps world Z-up (+z) to longitude = +PI/2.
      const dx = Math.cos(lon) * cosLat
      const dy = sinLat
      const dz = Math.sin(lon) * cosLat

      let r: number
      let g: number
      let b: number
      if (dz >= 0) {
        const t = Math.pow(dz, 0.55)
        // Natural warm-daylight horizon blending into clean soft sky zenith.
        r = 224 * (1 - t) + 150 * t
        g = 226 * (1 - t) + 180 * t
        b = 228 * (1 - t) + 216 * t
        // Subtle cloud/architectural horizon sheen band for vertical panel reflections.
        const horizonBand = Math.exp(-((dz - 0.14) ** 2) / 0.012)
        const upperCloud = Math.exp(-((dz - 0.48) ** 2) / 0.032) * (0.55 + 0.45 * Math.cos(dx * 5 + dy * 3))
        r += 34 * horizonBand + 26 * upperCloud
        g += 35 * horizonBand + 27 * upperCloud
        b += 34 * horizonBand + 26 * upperCloud
      } else {
        // Cool concrete/rooftop deck bounce with soft horizon falloff.
        const t = Math.min(1, -dz * 1.8)
        r = 152 * (1 - t) + 56 * t
        g = 160 * (1 - t) + 62 * t
        b = 170 * (1 - t) + 72 * t
      }

      const sunDot = Math.max(0, dx * sx + dy * sy + dz * sz)
      const sunCore = Math.pow(sunDot, 22) * 125 + Math.pow(sunDot, 5) * 42
      const fillDot = Math.max(0, dx * fx + dy * fy + dz * fz)
      const fillGlow = Math.pow(fillDot, 6) * 28

      const idx = (y * width + x) * 4
      pixels[idx] = Math.min(255, Math.round(r + sunCore * 1.04 + fillGlow * 0.85))
      pixels[idx + 1] = Math.min(255, Math.round(g + sunCore * 0.99 + fillGlow * 0.94))
      pixels[idx + 2] = Math.min(255, Math.round(b + sunCore * 0.92 + fillGlow * 1.08))
      pixels[idx + 3] = 255
    }
  }
  const tex = new THREE.DataTexture(pixels, width, height)
  tex.mapping = THREE.EquirectangularReflectionMapping
  tex.colorSpace = THREE.SRGBColorSpace
  tex.magFilter = THREE.LinearFilter
  tex.minFilter = THREE.LinearFilter
  tex.needsUpdate = true
  return tex
}

/** Deterministic Park-Miller PRNG so procedural sheets hash identically on every build. */
function makeRng(seed0: number): () => number {
  let seed = seed0 >>> 0
  return () => {
    seed = (Math.imul(seed, 16807) % 2147483647) >>> 0
    return seed / 2147483647
  }
}

/**
 * Painted/satin welded galvanized sheet-metal plate texture at fixed physical
 * texel density (~365 px/m across 512×256 2×1 and 256×256 1×1 sheets) so piecing
 * modular cabinet plates together never stretches grain or bevels.
 */
function drawWeldedSteelPlate(g: CanvasRenderingContext2D, w: number, h: number, seed0: number): void {
  const rnd = makeRng(seed0)
  // Warm-neutral commercial HVAC baked-enamel welded steel plate base (matches reference photos).
  g.fillStyle = '#dcddd7'
  g.fillRect(0, 0, w, h)

  // Soft directional satin sheen roll-off across the formed sheet.
  const sheen = g.createLinearGradient(0, 0, w, h)
  sheen?.addColorStop(0, 'rgba(255,255,255,0.11)')
  sheen?.addColorStop(0.38, 'rgba(255,255,255,0.02)')
  sheen?.addColorStop(0.76, 'rgba(42,50,60,0.055)')
  sheen?.addColorStop(1, 'rgba(255,255,255,0.04)')
  if (sheen) {
    g.fillStyle = sheen
    g.fillRect(0, 0, w, h)
  }

  // Subtle horizontal cold-rolled sheet mill bands (density scaled strictly to height).
  for (let y = 0; y < h; y += 2) {
    const tone = (rnd() - 0.5) * 9
    if (Math.abs(tone) < 1.8) continue
    g.fillStyle = tone > 0
      ? `rgba(255,255,255,${(tone / 240).toFixed(3)})`
      : `rgba(38,46,56,${(-tone / 240).toFixed(3)})`
    g.fillRect(0, y, w, 2)
  }

  // Fine powder-coat / rolled steel micro-grain streaks at fixed physical pixel length.
  const streaks = Math.round((w * h) / 36)
  for (let i = 0; i < streaks; i++) {
    const y = Math.floor(rnd() * h)
    const len = 18 + rnd() * 76
    const x = rnd() * w - len * 0.25
    const bright = rnd() < 0.52
    const alpha = 0.025 + rnd() * 0.055
    g.fillStyle = bright ? `rgba(250,252,255,${alpha.toFixed(3)})` : `rgba(88,98,110,${alpha.toFixed(3)})`
    g.fillRect(x, y, len, 1)
  }

  // Subtle powder-coat orange-peel stipple so broad panels feel real up close.
  const specks = Math.round((w * h) / 70)
  for (let i = 0; i < specks; i++) {
    const x = Math.floor(rnd() * w)
    const y = Math.floor(rnd() * h)
    g.fillStyle = rnd() < 0.5 ? 'rgba(255,255,255,0.045)' : 'rgba(55,64,74,0.045)'
    g.fillRect(x, y, 2, 2)
  }

  // Folded / welded plate perimeter bevel shading + crisp rolled highlight lip.
  const edge = 9
  const drawEdge = (x0: number, y0: number, x1: number, y1: number, rx: number, ry: number, rw: number, rh: number, dark: number) => {
    const grad = g.createLinearGradient(x0, y0, x1, y1)
    grad?.addColorStop(0, `rgba(24,30,38,${dark.toFixed(3)})`)
    grad?.addColorStop(1, 'rgba(24,30,38,0)')
    if (grad) { g.fillStyle = grad; g.fillRect(rx, ry, rw, rh) }
  }
  drawEdge(0, 0, edge, 0, 0, 0, edge, h, 0.19)
  drawEdge(w, 0, w - edge, 0, w - edge, 0, edge, h, 0.21)
  drawEdge(0, 0, 0, edge, 0, 0, w, edge, 0.14)
  drawEdge(0, h, 0, h - edge, 0, h - edge, w, edge, 0.24)

  // Inner stamped lip highlight (top & left catch key light, like formed HVAC panels).
  g.fillStyle = 'rgba(255,255,255,0.22)'
  g.fillRect(4, 3, w - 8, 2)
  g.fillRect(3, 4, 2, h - 8)
  g.fillStyle = 'rgba(42,50,60,0.14)'
  g.fillRect(4, h - 5, w - 8, 2)
  g.fillRect(w - 5, 4, 2, h - 8)

  // Subtle corner flush rivets / spot-weld dimples inset from plate corners.
  const inset = 14
  const corners: Array<[number, number]> = [
    [inset, inset], [w - inset, inset], [inset, h - inset], [w - inset, h - inset],
  ]
  if (w > h) corners.push([w * 0.5, inset], [w * 0.5, h - inset])
  for (const [cx, cy] of corners) {
    g.fillStyle = 'rgba(34,40,48,0.34)'
    g.beginPath(); g.arc(cx + 1, cy + 1, 3.2, 0, Math.PI * 2); g.fill()
    g.fillStyle = 'rgba(232,238,244,0.75)'
    g.beginPath(); g.arc(cx, cy, 2.7, 0, Math.PI * 2); g.fill()
    g.fillStyle = 'rgba(62,72,82,0.45)'
    g.beginPath(); g.arc(cx, cy, 1.1, 0, Math.PI * 2); g.fill()
  }
}

/**
 * High-density hydrophilic aluminum condenser coil fin bank (512×512):
 * micro-corrugated horizontal cooling fins, dark inter-fin air slots, vertical
 * copper-tube circuit pass rhythms, and recessed bay ambient occlusion.
 */
function drawCondenserCoilFins(g: CanvasRenderingContext2D, w: number, h: number): void {
  const rnd = makeRng(91243)
  g.fillStyle = '#1b2128'
  g.fillRect(0, 0, w, h)

  // Vertical refrigerant circuit tube passes (subtle rhythmic ribs behind the fins).
  const cols = 16
  const colW = w / cols
  for (let c = 0; c < cols; c++) {
    const cx = c * colW
    const grad = g.createLinearGradient(cx, 0, cx + colW, 0)
    grad?.addColorStop(0, 'rgba(14,18,24,0.45)')
    grad?.addColorStop(0.28, 'rgba(84,104,124,0.22)')
    grad?.addColorStop(0.5, 'rgba(130,152,174,0.32)')
    grad?.addColorStop(0.72, 'rgba(72,90,108,0.18)')
    grad?.addColorStop(1, 'rgba(14,18,24,0.45)')
    if (grad) { g.fillStyle = grad; g.fillRect(cx, 0, colW, h) }
  }

  // Dense horizontal hydrophilic blue-silver aluminum micro-fins (every 4 px).
  for (let y = 0; y < h; y += 4) {
    const variation = (rnd() - 0.5) * 14
    const r = Math.round(76 + variation)
    const gr = Math.round(92 + variation)
    const b = Math.round(108 + variation)
    // Dark air gap between fins.
    g.fillStyle = '#12161c'
    g.fillRect(0, y, w, 2)
    // Bright metallic fin crest catching sky light.
    g.fillStyle = `rgb(${r},${gr},${b})`
    g.fillRect(0, y + 2, w, 1)
    // Lower shaded fin face.
    g.fillStyle = `rgb(${Math.round(r * 0.62)},${Math.round(gr * 0.64)},${Math.round(b * 0.68)})`
    g.fillRect(0, y + 3, w, 1)
  }

  // Subtle vertical coil support ribs & copper return-bend glimpses along left/right edges.
  for (const edgeX of [8, w - 16]) {
    for (let y = 18; y < h - 18; y += 32) {
      g.fillStyle = 'rgba(182,102,58,0.52)'
      g.fillRect(edgeX, y, 8, 16)
      g.fillStyle = 'rgba(225,148,96,0.45)'
      g.fillRect(edgeX + 2, y + 2, 3, 12)
    }
  }

  // Horizontal distributor baffle bands dividing the coil stack into 4 tiers.
  for (const frac of [0.25, 0.5, 0.75]) {
    const by = Math.round(h * frac)
    g.fillStyle = 'rgba(16,20,26,0.72)'
    g.fillRect(0, by - 4, w, 8)
    g.fillStyle = 'rgba(130,144,158,0.34)'
    g.fillRect(0, by - 1, w, 2)
  }

  // Deep perimeter recess ambient occlusion so coil sits physically inside the frame.
  const topAo = g.createLinearGradient(0, 0, 0, 44)
  topAo?.addColorStop(0, 'rgba(8,10,14,0.72)')
  topAo?.addColorStop(1, 'rgba(8,10,14,0)')
  if (topAo) { g.fillStyle = topAo; g.fillRect(0, 0, w, 44) }

  const botAo = g.createLinearGradient(0, h - 34, 0, h)
  botAo?.addColorStop(0, 'rgba(8,10,14,0)')
  botAo?.addColorStop(1, 'rgba(8,10,14,0.62)')
  if (botAo) { g.fillStyle = botAo; g.fillRect(0, h - 34, w, 34) }
}

/**
 * Opaque industrial HVAC decal atlas (512×256):
 *  - Top-left: unit nameplate (localized title via catalogue + crisp technical spec bars)
 *  - Top-right: dual yellow/black high-voltage & rotating-fan warning pictograms
 *  - Bottom-left: twin analog pressure gauge faces (red discharge & blue suction)
 *  - Bottom-right: disconnect isolator rating placard
 */
function drawAcDecalAtlas(g: CanvasRenderingContext2D, w: number, h: number): void {
  g.fillStyle = '#d7dde1'
  g.fillRect(0, 0, w, h)

  // 1) Top-left: brushed silver/blue industrial unit specification nameplate.
  // UV y=1 maps to canvas y=0, so v=[0.52..0.98] -> cy=[5..123].
  const npX = 5, npY = 5, npW = 282, npH = 118
  g.fillStyle = '#2c3540'
  g.fillRect(npX, npY, npW, npH)
  g.fillStyle = '#e7ecef'
  g.fillRect(npX + 3, npY + 3, npW - 6, npH - 6)
  // Blue industrial brand header band.
  g.fillStyle = '#18599b'
  g.fillRect(npX + 3, npY + 3, npW - 6, 36)
  g.fillStyle = '#eef4fa'
  g.font = 'bold 21px "Microsoft YaHei", "Noto Sans CJK SC", sans-serif'
  g.textAlign = 'left'
  g.textBaseline = 'middle'
  drawModelText(g, tForLanguage('zh-CN', 'air_conditioner'), npX + 14, npY + 22, 165)
  // Model badge chip on header right (numeric/symbol grid, no unlocalized copy).
  g.fillStyle = '#f2c324'
  g.fillRect(npX + npW - 82, npY + 11, 68, 20)
  g.fillStyle = '#1c242c'
  g.fillRect(npX + npW - 76, npY + 16, 18, 10)
  g.fillRect(npX + npW - 53, npY + 16, 33, 4)
  g.fillRect(npX + npW - 53, npY + 22, 24, 4)
  // Spec data table rows & technical diagram blocks.
  g.fillStyle = '#475361'
  for (let r = 0; r < 4; r++) {
    const ry = npY + 48 + r * 15
    g.fillRect(npX + 12, ry, 58, 6)
    g.fillStyle = '#73808e'
    g.fillRect(npX + 78, ry, 108 - (r % 2) * 24, 6)
    g.fillStyle = '#475361'
  }
  // Mini schematic barcode block on right of nameplate.
  for (let i = 0; i < 14; i++) {
    g.fillStyle = '#222830'
    g.fillRect(npX + 206 + i * 4.6, npY + 48, i % 3 === 0 ? 3 : 1.8, 52)
  }
  // 4 corner silver rivets.
  for (const [rx, ry] of [[npX + 8, npY + 8], [npX + npW - 8, npY + 8], [npX + 8, npY + npH - 8], [npX + npW - 8, npY + npH - 8]]) {
    g.fillStyle = '#9aa4ae'
    g.beginPath(); g.arc(rx, ry, 3, 0, Math.PI * 2); g.fill()
  }

  // 2) Top-right: dual yellow/black hazard decal (high voltage + rotating fan blades).
  const hzX = 297, hzY = 5, hzW = 210, hzH = 118
  g.fillStyle = '#1d2228'
  g.fillRect(hzX, hzY, hzW, hzH)
  g.fillStyle = '#f4c623'
  g.fillRect(hzX + 4, hzY + 4, hzW - 8, hzH - 8)
  // Top & bottom black industrial hazard stripe bands.
  g.fillStyle = '#1d2228'
  g.fillRect(hzX + 4, hzY + 4, hzW - 8, 12)
  g.fillRect(hzX + 4, hzY + hzH - 16, hzW - 8, 12)
  // Left warning triangle: lightning bolt (electrical hazard).
  const drawTri = (cx: number, cy: number, r: number) => {
    g.fillStyle = '#1d2228'
    g.beginPath()
    g.moveTo(cx, cy - r)
    g.lineTo(cx - r * 0.96, cy + r * 0.72)
    g.lineTo(cx + r * 0.96, cy + r * 0.72)
    g.closePath(); g.fill()
    g.fillStyle = '#f4c623'
    g.beginPath()
    g.moveTo(cx, cy - r * 0.74)
    g.lineTo(cx - r * 0.72, cy + r * 0.57)
    g.lineTo(cx + r * 0.72, cy + r * 0.57)
    g.closePath(); g.fill()
  }
  const t1x = hzX + 58, ty = hzY + 66
  drawTri(t1x, ty, 38)
  g.fillStyle = '#1d2228'
  g.beginPath()
  g.moveTo(t1x + 4, ty - 18)
  g.lineTo(t1x - 10, ty + 2)
  g.lineTo(t1x + 1, ty + 2)
  g.lineTo(t1x - 5, ty + 19)
  g.lineTo(t1x + 11, ty - 3)
  g.lineTo(t1x + 0, ty - 3)
  g.closePath(); g.fill()

  // Right warning triangle: rotating 3-blade fan icon.
  const t2x = hzX + 152
  drawTri(t2x, ty, 38)
  g.fillStyle = '#1d2228'
  g.beginPath(); g.arc(t2x, ty + 4, 4.5, 0, Math.PI * 2); g.fill()
  for (let b = 0; b < 3; b++) {
    const a = -Math.PI / 2 + b * (Math.PI * 2 / 3)
    g.save()
    g.translate(t2x, ty + 4)
    g.rotate(a)
    g.beginPath()
    g.ellipse(0, -10.5, 4.6, 8.2, 0.25, 0, Math.PI * 2)
    g.fill()
    g.restore()
  }

  // 3) Bottom-left: twin analog pressure gauge dials (high-pressure red & low-pressure blue).
  // v=[0.04..0.48] -> cy=[133..246].
  const drawGauge = (cx: number, cy: number, r: number, accent: string, needleAngle: number) => {
    g.fillStyle = '#252b32'
    g.beginPath(); g.arc(cx, cy, r, 0, Math.PI * 2); g.fill()
    g.fillStyle = '#f5f7f8'
    g.beginPath(); g.arc(cx, cy, r - 5, 0, Math.PI * 2); g.fill()
    // Coloured pressure arc band.
    g.strokeStyle = accent
    g.lineWidth = 7
    g.beginPath(); g.arc(cx, cy, r - 14, Math.PI * 0.78, Math.PI * 2.22); g.stroke()
    // Radial scale ticks.
    g.strokeStyle = '#222830'
    g.lineWidth = 2.2
    for (let i = 0; i <= 10; i++) {
      const a = Math.PI * 0.78 + (i / 10) * Math.PI * 1.44
      const r0 = i % 2 === 0 ? r - 23 : r - 18
      g.beginPath()
      g.moveTo(cx + Math.cos(a) * r0, cy + Math.sin(a) * r0)
      g.lineTo(cx + Math.cos(a) * (r - 9), cy + Math.sin(a) * (r - 9))
      g.stroke()
    }
    // Gauge needle & center brass pin.
    g.strokeStyle = '#1b1f24'
    g.lineWidth = 3.2
    g.beginPath()
    g.moveTo(cx - Math.cos(needleAngle) * 8, cy - Math.sin(needleAngle) * 8)
    g.lineTo(cx + Math.cos(needleAngle) * (r - 17), cy + Math.sin(needleAngle) * (r - 17))
    g.stroke()
    g.fillStyle = accent
    g.beginPath(); g.arc(cx, cy, 5.5, 0, Math.PI * 2); g.fill()
  }
  drawGauge(66, 190, 52, '#c9302a', -0.75)
  drawGauge(190, 190, 52, '#1d6ec2', -2.15)

  // 4) Bottom-right: electrical disconnect isolator warning placard.
  const isoX = 266, isoY = 133, isoW = 236, isoH = 112
  g.fillStyle = '#e8ecef'
  g.fillRect(isoX, isoY, isoW, isoH)
  g.strokeStyle = '#313a44'
  g.lineWidth = 4
  g.strokeRect(isoX + 2, isoY + 2, isoW - 4, isoH - 4)
  g.fillStyle = '#c8322b'
  g.fillRect(isoX + 10, isoY + 10, isoW - 20, 24)
  g.fillStyle = '#f2c324'
  g.fillRect(isoX + 14, isoY + 44, 72, 54)
  g.fillStyle = '#c8322b'
  g.beginPath(); g.arc(isoX + 50, isoY + 71, 18, 0, Math.PI * 2); g.fill()
  g.fillStyle = '#2b333d'
  for (let row = 0; row < 3; row++) {
    g.fillRect(isoX + 100, isoY + 48 + row * 17, 118 - row * 14, 8)
  }
}

function makeCanvasTexture(w: number, h: number, draw: (g: CanvasRenderingContext2D) => void): THREE.CanvasTexture | null {
  if (typeof document === 'undefined' || typeof document.createElement !== 'function') return null
  const c = document.createElement('canvas')
  c.width = w
  c.height = h
  const g = c.getContext('2d') as CanvasRenderingContext2D | null
  if (!g) return null
  draw(g)
  const tex = new THREE.CanvasTexture(c)
  tex.colorSpace = THREE.SRGBColorSpace
  tex.wrapS = THREE.ClampToEdgeWrapping
  tex.wrapT = THREE.ClampToEdgeWrapping
  tex.anisotropy = 8
  return tex
}

const cache = new WeakMap<ModelMaterials, AcUnitMaterials>()

/** Shared welded-steel, coil-fin, plumbing, wire and decal materials per `ModelMaterials` kit. */
export function acUnitMaterials(mats: ModelMaterials): AcUnitMaterials {
  const existing = cache.get(mats)
  if (existing) return existing

  const reflection = createRooftopReflection()
  const panel2x1Map = makeCanvasTexture(512, 256, g => drawWeldedSteelPlate(g, 512, 256, 44197))
  const panel1x1Map = makeCanvasTexture(256, 256, g => drawWeldedSteelPlate(g, 256, 256, 82913))
  const coilMap = makeCanvasTexture(512, 512, g => drawCondenserCoilFins(g, 512, 512))
  const decalMap = makeCanvasTexture(512, 256, g => drawAcDecalAtlas(g, 512, 256))

  const ownedTextures: THREE.Texture[] = [reflection]
  for (const map of [panel2x1Map, panel1x1Map, coilMap, decalMap]) if (map) ownedTextures.push(map)

  const kit: AcUnitMaterials = {
    panel2x1: new THREE.MeshStandardMaterial({
      name: 'ac-panel-2x1',
      color: panel2x1Map ? 0xffffff : 0xdcddd7,
      map: panel2x1Map,
      roughness: 0.36,
      metalness: 0.18,
      envMap: reflection,
      envMapIntensity: 0.85,
    }),
    panel1x1: new THREE.MeshStandardMaterial({
      name: 'ac-panel-1x1',
      color: panel1x1Map ? 0xffffff : 0xdcddd7,
      map: panel1x1Map,
      roughness: 0.36,
      metalness: 0.18,
      envMap: reflection,
      envMapIntensity: 0.85,
    }),
    coilFins: new THREE.MeshStandardMaterial({
      name: 'ac-coil-fins',
      color: coilMap ? 0xffffff : 0x384450,
      map: coilMap,
      roughness: 0.38,
      metalness: 0.42,
      envMap: reflection,
      envMapIntensity: 1.05,
    }),
    decal: new THREE.MeshStandardMaterial({
      name: 'ac-decal',
      color: decalMap ? 0xffffff : 0xe4e8ec,
      map: decalMap,
      roughness: 0.44,
      metalness: 0.04,
      envMap: reflection,
      envMapIntensity: 0.35,
    }),
    galvanized: new THREE.MeshStandardMaterial({
      name: 'ac-galvanized',
      color: 0xbac2ca,
      roughness: 0.32,
      metalness: 0.62,
      envMap: reflection,
      envMapIntensity: 1.45,
    }),
    chrome: new THREE.MeshStandardMaterial({
      name: 'ac-chrome',
      color: 0xd8e0e8,
      roughness: 0.22,
      metalness: 0.78,
      envMap: reflection,
      envMapIntensity: 1.65,
    }),
    copper: new THREE.MeshStandardMaterial({
      name: 'ac-copper',
      color: 0xcf7848,
      roughness: 0.24,
      metalness: 0.76,
      envMap: reflection,
      envMapIntensity: 1.5,
    }),
    brass: new THREE.MeshStandardMaterial({
      name: 'ac-brass',
      color: 0xcfa84c,
      roughness: 0.28,
      metalness: 0.72,
      envMap: reflection,
      envMapIntensity: 1.4,
    }),
    louverDark: new THREE.MeshStandardMaterial({
      name: 'ac-louver-dark',
      color: 0x3b434d,
      roughness: 0.38,
      metalness: 0.36,
      envMap: reflection,
      envMapIntensity: 1.0,
    }),
    louverLight: new THREE.MeshStandardMaterial({
      name: 'ac-louver-light',
      color: 0xd0d2cc,
      roughness: 0.36,
      metalness: 0.24,
      envMap: reflection,
      envMapIntensity: 0.9,
    }),
    insulation: new THREE.MeshStandardMaterial({
      name: 'ac-insulation',
      color: 0xeceae2,
      roughness: 0.64,
      metalness: 0.0,
    }),
    conduit: new THREE.MeshStandardMaterial({
      name: 'ac-conduit',
      color: 0x6c747d,
      roughness: 0.46,
      metalness: 0.16,
      envMap: reflection,
      envMapIntensity: 0.5,
    }),
    wireOrange: new THREE.MeshStandardMaterial({
      name: 'ac-wire-orange',
      color: 0xd96824,
      roughness: 0.40,
      metalness: 0.05,
    }),
    wireBlue: new THREE.MeshStandardMaterial({
      name: 'ac-wire-blue',
      color: 0x266eb5,
      roughness: 0.42,
      metalness: 0.05,
    }),
    accentRed: new THREE.MeshStandardMaterial({
      name: 'ac-accent-red',
      color: 0xc9302a,
      roughness: 0.34,
      metalness: 0.08,
      envMap: reflection,
      envMapIntensity: 0.45,
    }),
    accentBlue: new THREE.MeshStandardMaterial({
      name: 'ac-accent-blue',
      color: 0x1b62a8,
      roughness: 0.32,
      metalness: 0.14,
      envMap: reflection,
      envMapIntensity: 0.65,
    }),
    fanBlade: new THREE.MeshStandardMaterial({
      name: 'ac-fan-blade',
      color: 0x262c34,
      roughness: 0.34,
      metalness: 0.30,
      envMap: reflection,
      envMapIntensity: 1.15,
    }),
  }

  cache.set(mats, kit)
  onDisposeModelMaterials(mats, () => {
    cache.delete(mats)
    for (const mat of Object.values(kit)) mat.dispose()
    for (const tex of ownedTextures) tex.dispose()
  })
  return kit
}

/**
 * Unstretched physical-UV welded cladding plate BoxGeometry, translated to `(x, y, z)`.
 * Every face maps its horizontal span by `nomW` and its second span by `nomH`,
 * preventing any texture stretching across narrow trim strips, vertical posts, or broad decks.
 */
export function weldedPlateGeometry(
  x: number, y: number, z: number,
  sx: number, sy: number, sz: number,
  nomW: number, nomH: number, flipU = false,
): THREE.BufferGeometry {
  const geometry = new THREE.BoxGeometry(sx, sy, sz)
  const pos = geometry.getAttribute('position') as THREE.BufferAttribute
  const norm = geometry.getAttribute('normal') as THREE.BufferAttribute
  const uv = geometry.getAttribute('uv') as THREE.BufferAttribute
  const hx = sx * 0.5
  const hy = sy * 0.5
  const hz = sz * 0.5
  for (let i = 0; i < pos.count; i++) {
    const nx = Math.abs(norm.getX(i))
    const ny = Math.abs(norm.getY(i))
    const px = pos.getX(i)
    const py = pos.getY(i)
    const pz = pos.getZ(i)
    let u: number
    let v: number
    if (nx > 0.5) {
      u = (py + hy) / nomW
      v = (pz + hz) / nomH
    } else if (ny > 0.5) {
      u = (px + hx) / nomW
      v = (pz + hz) / nomH
    } else {
      u = (px + hx) / nomW
      v = (py + hy) / nomH
    }
    u = Math.min(1, Math.max(0, u))
    v = Math.min(1, Math.max(0, v))
    uv.setXY(i, flipU ? 1 - u : u, v)
  }
  uv.needsUpdate = true
  geometry.translate(x, y, z)
  return geometry
}

/** Single outward-facing quad (2 tris) for a welded plate in Low detail. */
export function outwardFaceGeometry(
  x: number, y: number, z: number,
  sx: number, sy: number, sz: number,
  axis: 'x' | 'y' | 'z', sign: -1 | 1,
  nomW: number, nomH: number, flipU = false,
): THREE.BufferGeometry {
  const hx = sx * 0.5
  const hy = sy * 0.5
  const hz = sz * 0.5
  let p0: [number, number, number]
  let p1: [number, number, number]
  let p2: [number, number, number]
  let p3: [number, number, number]
  let uMax: number
  let vMax: number
  let normal: [number, number, number]
  if (axis === 'y') {
    const py = y + sign * hy
    uMax = Math.min(1, sx / nomW)
    vMax = Math.min(1, sz / nomH)
    normal = [0, sign, 0]
    if (sign < 0) {
      p0 = [x - hx, py, z - hz]; p1 = [x + hx, py, z - hz]; p2 = [x + hx, py, z + hz]; p3 = [x - hx, py, z + hz]
    } else {
      p0 = [x + hx, py, z - hz]; p1 = [x - hx, py, z - hz]; p2 = [x - hx, py, z + hz]; p3 = [x + hx, py, z + hz]
    }
  } else if (axis === 'x') {
    const px = x + sign * hx
    uMax = Math.min(1, sy / nomW)
    vMax = Math.min(1, sz / nomH)
    normal = [sign, 0, 0]
    if (sign > 0) {
      p0 = [px, y - hy, z - hz]; p1 = [px, y + hy, z - hz]; p2 = [px, y + hy, z + hz]; p3 = [px, y - hy, z + hz]
    } else {
      p0 = [px, y + hy, z - hz]; p1 = [px, y - hy, z - hz]; p2 = [px, y - hy, z + hz]; p3 = [px, y + hy, z + hz]
    }
  } else {
    const pz = z + sign * hz
    uMax = Math.min(1, sx / nomW)
    vMax = Math.min(1, sy / nomH)
    normal = [0, 0, sign]
    if (sign > 0) {
      p0 = [x - hx, y - hy, pz]; p1 = [x + hx, y - hy, pz]; p2 = [x + hx, y + hy, pz]; p3 = [x - hx, y + hy, pz]
    } else {
      p0 = [x - hx, y + hy, pz]; p1 = [x + hx, y + hy, pz]; p2 = [x + hx, y - hy, pz]; p3 = [x - hx, y - hy, pz]
    }
  }
  const u0 = flipU ? 1 : 0
  const u1 = flipU ? 1 - uMax : uMax
  const positions = new Float32Array([
    ...p0, ...p1, ...p2, ...p3,
  ])
  const normals = new Float32Array([
    ...normal, ...normal, ...normal, ...normal,
  ])
  const uvs = new Float32Array([
    u0, 0, u1, 0, u1, vMax, u0, vMax,
  ])
  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3))
  geo.setAttribute('normal', new THREE.BufferAttribute(normals, 3))
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2))
  geo.setIndex([0, 1, 2, 0, 2, 3])
  return geo
}

/** Opaque UV-sliced decal quad facing `yaw` (`0 -> -y`, `PI -> +y`, `PI/2 -> +x`, `-PI/2 -> -x`). */
export function decalQuadGeometry(
  w: number, h: number, x: number, y: number, z: number, yaw: number, cell: AcDecalCell,
): THREE.BufferGeometry {
  const geo = new THREE.PlaneGeometry(w, h)
  const uv = geo.getAttribute('uv') as THREE.BufferAttribute
  for (let i = 0; i < uv.count; i++) {
    const u = uv.getX(i)
    const v = uv.getY(i)
    uv.setXY(i, cell.u0 + u * (cell.u1 - cell.u0), cell.v0 + v * (cell.v1 - cell.v0))
  }
  uv.needsUpdate = true
  geo.rotateX(Math.PI / 2)
  if (yaw) geo.rotateZ(yaw)
  geo.translate(x, y, z)
  return geo
}
