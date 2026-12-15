import * as THREE from 'three'
import { getLanguage, t } from '../../../sim/i18n.ts'
import { createCommonStainless } from '../../commonMaterials.ts'
import { drawModelText } from '../../modelLabels.ts'
import { onDisposeModelMaterials, type ModelMaterials } from '../PieceBuilder.ts'

export interface FireAtlasCell {
  readonly u0: number
  readonly v0: number
  readonly u1: number
  readonly v1: number
}

/**
 * Normalised UV rectangles (OpenGL bottom-up V) inside the 512x512 opaque
 * `fire-gear-atlas` canvas used by all printed internal fire-station props.
 */
export const FIRE_ATLAS_CELLS = {
  /** Top-left: ABC dry-powder extinguisher cylinder label. */
  abcLabel: { u0: 0.015, v0: 0.515, u1: 0.485, v1: 0.985 } satisfies FireAtlasCell,
  /** Top-right: CO2 extinguisher cylinder label. */
  co2Label: { u0: 0.515, v0: 0.515, u1: 0.985, v1: 0.985 } satisfies FireAtlasCell,
  /** Bottom-left: smoke-escape respirator carton front graphic. */
  respiratorBox: { u0: 0.015, v0: 0.015, u1: 0.315, v1: 0.485 } satisfies FireAtlasCell,
  /** Bottom-center: red fire-blanket pouch front graphic. */
  fireBlanket: { u0: 0.335, v0: 0.015, u1: 0.635, v1: 0.485 } satisfies FireAtlasCell,
  /** Mid-right: white woven canvas fire hose outer band with red stencil. */
  hoseCanvas: { u0: 0.655, v0: 0.255, u1: 0.985, v1: 0.485 } satisfies FireAtlasCell,
  /** Bottom-right left: analog extinguisher pressure gauge dial. */
  pressureGauge: { u0: 0.655, v0: 0.02, u1: 0.815, v1: 0.23 } satisfies FireAtlasCell,
  /** Bottom-right right: multi-LED heavy-duty fire searchlight reflector lens. */
  flashlightLens: { u0: 0.83, v0: 0.02, u1: 0.985, v1: 0.23 } satisfies FireAtlasCell,
} as const

export interface FireCabinetMaterials {
  interiorRed: THREE.MeshStandardMaterial
  doorTrimRed: THREE.MeshStandardMaterial
  bottleRed: THREE.MeshStandardMaterial
  helmetRed: THREE.MeshStandardMaterial
  suitOrange: THREE.MeshStandardMaterial
  reflectiveYellow: THREE.MeshStandardMaterial
  chrome: THREE.MeshStandardMaterial
  brass: THREE.MeshStandardMaterial
  rubber: THREE.MeshStandardMaterial
  visorDark: THREE.MeshStandardMaterial
  hoseWhite: THREE.MeshStandardMaterial
  gearAtlas: THREE.MeshStandardMaterial
  compactLabels: THREE.MeshStandardMaterial
}

/**
 * Compact Z-up indoor/station reflection map for machined brass valves and keys
 * (Three.js renders with no scene envMap; glTF export ignores envMap so Unity URP
 * uses its own environment reflections).
 */
function createHardwareReflection(): THREE.DataTexture {
  const width = 64
  const height = 32
  const pixels = new Uint8Array(width * height * 4)
  const sx = 0.38, sy = -0.52, sz = 0.76
  for (let y = 0; y < height; y++) {
    const lat = Math.PI * ((y + 0.5) / height - 0.5)
    const sinLat = Math.sin(lat)
    const cosLat = Math.cos(lat)
    for (let x = 0; x < width; x++) {
      const lon = 2 * Math.PI * ((x + 0.5) / width - 0.5)
      const dx = Math.cos(lon) * cosLat
      const dy = sinLat
      const dz = Math.sin(lon) * cosLat
      const up = dz >= 0 ? Math.pow(dz, 0.55) : 0
      const base = dz >= 0 ? 186 + 52 * (1 - up) : 132 - 64 * Math.min(1, -dz * 1.6)
      const sun = Math.pow(Math.max(0, dx * sx + dy * sy + dz * sz), 16) * 120
      const v = Math.min(255, Math.round(base + sun))
      const i = (y * width + x) * 4
      pixels[i] = v
      pixels[i + 1] = Math.min(255, Math.round(v * 0.99))
      pixels[i + 2] = Math.min(255, Math.round(v * 0.96))
      pixels[i + 3] = 255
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

/**
 * Draw crisp white fire-cabinet lettering (灭火器箱 / FIRE EXTINGUISHER / 火119警)
 * onto an aspect-matched transparent canvas so neither medium nor small cabinets
 * stretch or squish their typography.
 */
export function drawFireBoxLabel(g: CanvasRenderingContext2D, w: number, h: number, compact: boolean): void {
  g.clearRect(0, 0, w, h)
  g.textAlign = 'center'
  g.textBaseline = 'middle'
  g.fillStyle = '#ffffff'

  const cx = w / 2
  const maxW = w * 0.86
  const titleSize = compact ? 80 : 92
  const glossSize = compact ? 29 : 33
  const upperY = compact ? h * 0.195 : h * 0.178
  const glossY = compact ? h * 0.365 : h * 0.336
  const lowerY = compact ? h * 0.768 : h * 0.738

  g.font = `bold ${titleSize}px "Microsoft YaHei", sans-serif`
  drawModelText(g, t('fire_extinguisher_box'), cx, upperY, maxW)
  g.font = `bold ${glossSize}px Arial, "Microsoft YaHei", sans-serif`
  drawModelText(g, t('printed_extinguisher'), cx, glossY, maxW * 0.92)

  if (getLanguage() === 'en') {
    g.font = `bold ${compact ? 38 : 44}px sans-serif`
    drawModelText(g, t('fire'), cx, lowerY - (compact ? 42 : 52), maxW)
    g.font = `bold ${compact ? 88 : 108}px sans-serif`
    drawModelText(g, '119', cx, lowerY + (compact ? 22 : 28), maxW)
    return
  }

  const flank = compact ? 54 : 62
  const num = compact ? 102 : 118
  const parts: Array<[string, number]> = [
    [t('fire'), flank],
    ['119', num],
    [t('alarm'), flank],
  ]
  const widths = parts.map(([text, size]) => {
    g.font = `bold ${size}px "Microsoft YaHei", sans-serif`
    return g.measureText(text).width
  })
  const total = widths.reduce((a, b) => a + b, 0)
  const scale = total > maxW ? maxW / total : 1
  g.save()
  g.translate(cx, lowerY)
  g.scale(scale, scale)
  let x = -total / 2
  for (let i = 0; i < parts.length; i++) {
    g.font = `bold ${parts[i]![1]}px "Microsoft YaHei", sans-serif`
    g.fillText(parts[i]![0], x + widths[i]! / 2, 0)
    x += widths[i]!
  }
  g.restore()
}

/**
 * Draw golden-yellow silk-screened lettering onto the double-glazed micro fire
 * station doors: vertical `微 型 消 防 站` down the left glass aperture and
 * vertical `火 警` over `119` on the upper-middle right glass aperture (leaving
 * the lower-right extinguisher bay unobstructed).
 */
export function drawFireStationGlassLabel(g: CanvasRenderingContext2D, w: number, h: number): void {
  g.clearRect(0, 0, w, h)
  g.textAlign = 'center'
  g.textBaseline = 'middle'
  g.lineJoin = 'round'

  const cxL = w * 0.24
  const cxR = w * 0.76
  const drawOutlined = (text: string, x: number, y: number, font: string, maxW: number) => {
    g.font = font
    g.strokeStyle = 'rgba(72, 16, 10, 0.58)'
    g.lineWidth = 4.2
    const measured = g.measureText(text).width
    const scale = measured > maxW && maxW > 0 ? maxW / measured : 1
    g.save()
    g.translate(x, y)
    if (scale < 1) g.scale(scale, scale)
    g.strokeText(text, 0, 0)
    g.fillStyle = '#ffdc3b'
    g.fillText(text, 0, 0)
    g.restore()
  }

  if (getLanguage() === 'en') {
    drawOutlined(t('fire_station'), cxL, h * 0.28, 'bold 50px "Microsoft YaHei", sans-serif', w * 0.38)
    drawOutlined(t('fire_alarm_119'), cxR, h * 0.44, 'bold 52px "Microsoft YaHei", sans-serif', w * 0.38)
    return
  }

  const chars = [...t('fire_station')]
  const step = h * 0.122
  const startY = h * 0.220
  for (let i = 0; i < chars.length; i++) {
    drawOutlined(chars[i]!, cxL, startY + i * step, 'bold 68px "Microsoft YaHei", sans-serif', w * 0.32)
  }

  drawOutlined(t('fire'), cxR, h * 0.255, 'bold 66px "Microsoft YaHei", sans-serif', w * 0.32)
  drawOutlined(t('alarm'), cxR, h * 0.375, 'bold 66px "Microsoft YaHei", sans-serif', w * 0.32)
  drawOutlined('119', cxR, h * 0.495, 'bold 74px "Arial Black", "Microsoft YaHei", sans-serif', w * 0.34)
}

function drawExtinguisherLabelTile(
  g: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  co2: boolean,
): void {
  const header = co2 ? '#1e426e' : '#c6241d'
  const accent = co2 ? '#2c5c94' : '#e03429'

  g.fillStyle = '#f5f6f3'
  g.fillRect(x, y, w, h)
  g.strokeStyle = '#252930'
  g.lineWidth = 3
  g.strokeRect(x + 2, y + 2, w - 4, h - 4)

  // Header band
  g.fillStyle = header
  g.fillRect(x + 5, y + 5, w - 10, 56)
  g.fillStyle = '#ffffff'
  g.textAlign = 'center'
  g.textBaseline = 'middle'
  g.font = 'bold 26px "Microsoft YaHei", sans-serif'
  drawModelText(g, t(co2 ? 'fire_co2_label' : 'fire_dry_powder'), x + w / 2, y + 24, w - 20)
  g.font = 'bold 16px Arial, sans-serif'
  drawModelText(g, t(co2 ? 'printed_fire_co2_code' : 'printed_fire_abc'), x + w / 2, y + 48, w - 24)

  // Yellow caution strip
  g.fillStyle = '#f4c828'
  g.fillRect(x + 5, y + 63, w - 10, 12)
  g.fillStyle = '#20242a'
  for (let sx = x + 12; sx < x + w - 16; sx += 26) {
    g.fillRect(sx, y + 66, 14, 6)
  }

  // Three visual operating-step pictogram cards (pull pin / aim / squeeze)
  const stepW = (w - 28) / 3
  const stepY = y + 84
  const stepH = 68
  for (let i = 0; i < 3; i++) {
    const bx = x + 8 + i * (stepW + 6)
    g.fillStyle = '#ffffff'
    g.fillRect(bx, stepY, stepW, stepH)
    g.strokeStyle = '#cfd4da'
    g.lineWidth = 2
    g.strokeRect(bx, stepY, stepW, stepH)
    // Step badge
    g.fillStyle = accent
    g.fillRect(bx + 3, stepY + 3, 16, 16)
    g.fillStyle = '#ffffff'
    g.font = 'bold 12px Arial, sans-serif'
    g.fillText(String(i + 1), bx + 11, stepY + 12)
    // Mini bottle + action pictogram
    const mx = bx + stepW / 2
    const my = stepY + 44
    g.fillStyle = '#c82820'
    g.fillRect(mx - 8, my - 10, 14, 24)
    g.fillStyle = '#252930'
    g.fillRect(mx - 5, my - 16, 8, 6)
    if (i === 0) {
      // Pull safety pin arrow
      g.strokeStyle = '#e5a812'
      g.lineWidth = 2.5
      g.beginPath()
      g.arc(mx + 12, my - 13, 4.5, 0, Math.PI * 2)
      g.stroke()
    } else if (i === 1) {
      // Aim hose toward flame
      g.strokeStyle = '#20242a'
      g.lineWidth = 3
      g.beginPath()
      g.moveTo(mx + 3, my - 14)
      g.quadraticCurveTo(mx + 14, my - 12, mx + 17, my + 2)
      g.stroke()
      g.fillStyle = '#f07818'
      g.beginPath()
      g.arc(mx + 22, my + 10, 5, 0, Math.PI * 2)
      g.fill()
    } else {
      // Spray cone
      g.fillStyle = '#79b8e6'
      g.beginPath()
      g.moveTo(mx + 6, my - 6)
      g.lineTo(mx + 25, my - 14)
      g.lineTo(mx + 25, my + 6)
      g.closePath()
      g.fill()
    }
  }

  // Specification lines & fire-class badges
  g.fillStyle = '#3c434c'
  for (let row = 0; row < 3; row++) {
    g.fillRect(x + 12, y + 162 + row * 12, w - 28 - (row === 2 ? 42 : 0), 5)
  }

  // Bottom fire-class tiles
  const classes = co2 ? ['B', 'C', 'E'] : ['A', 'B', 'C', 'E']
  const tileW = 28
  const startX = x + (w - classes.length * (tileW + 8) + 8) / 2
  const badgeY = y + h - 38
  for (let i = 0; i < classes.length; i++) {
    const tx = startX + i * (tileW + 8)
    g.fillStyle = header
    g.fillRect(tx, badgeY, tileW, 24)
    g.fillStyle = '#ffffff'
    g.fillRect(tx + 5, badgeY + 5, tileW - 10, 14)
    g.fillStyle = '#22262c'
    g.fillRect(tx + 8, badgeY + 8, tileW - 16, 8)
  }
}

function drawFireGearAtlas(g: CanvasRenderingContext2D, w: number, h: number): void {
  g.fillStyle = '#b4251e'
  g.fillRect(0, 0, w, h)

  // 1) Top-left & Top-right (v=[0.515..0.985] -> canvas y=[8..248])
  drawExtinguisherLabelTile(g, 8, 8, 240, 240, false)
  drawExtinguisherLabelTile(g, 264, 8, 240, 240, true)

  // 2) Bottom-left: Smoke Escape Respirator Box (u=[0.015..0.315], v=[0.015..0.485] -> x=[8..161], y=[264..504])
  {
    const x = 8, y = 264, bw = 154, bh = 240
    g.fillStyle = '#cf241c'
    g.fillRect(x, y, bw, bh)
    g.strokeStyle = '#f5ce38'
    g.lineWidth = 4
    g.strokeRect(x + 4, y + 4, bw - 8, bh - 8)
    // Gold top banner
    g.fillStyle = '#f5ce38'
    g.fillRect(x + 8, y + 10, bw - 16, 40)
    g.fillStyle = '#a81812'
    g.textAlign = 'center'
    g.textBaseline = 'middle'
    g.font = 'bold 20px "Microsoft YaHei", sans-serif'
    drawModelText(g, t('fire_respirator'), x + bw / 2, y + 30, bw - 24)
    // Dark illustration window with silver reflective fire-escape hood & filter canister
    g.fillStyle = '#202630'
    g.fillRect(x + 14, y + 60, bw - 28, 120)
    // Reflective hood dome
    g.fillStyle = '#cfd6de'
    g.beginPath()
    g.arc(x + bw / 2, y + 106, 34, Math.PI, 0)
    g.lineTo(x + bw / 2 + 34, y + 158)
    g.lineTo(x + bw / 2 - 34, y + 158)
    g.closePath()
    g.fill()
    // Transparent visor & orange collar
    g.fillStyle = '#2d455c'
    g.fillRect(x + bw / 2 - 22, y + 96, 44, 22)
    g.fillStyle = '#e5541a'
    g.fillRect(x + bw / 2 - 24, y + 152, 48, 14)
    // Breathing filter canister
    g.fillStyle = '#383f47'
    g.beginPath()
    g.arc(x + bw / 2, y + 136, 14, 0, Math.PI * 2)
    g.fill()
    g.fillStyle = '#d4a62a'
    g.beginPath()
    g.arc(x + bw / 2, y + 136, 6, 0, Math.PI * 2)
    g.fill()
    // Bottom spec bar
    g.fillStyle = '#f8f5ea'
    g.fillRect(x + 14, y + 190, bw - 28, 36)
    g.fillStyle = '#c4241c'
    g.font = 'bold 22px Arial, sans-serif'
    drawModelText(g, t('printed_fire_respirator_time'), x + bw / 2, y + 208, bw - 34)
  }

  // 3) Bottom-center: Red Fire Blanket Pouch (u=[0.335..0.635], v=[0.015..0.485] -> x=[172..325], y=[264..504])
  {
    const x = 172, y = 264, bw = 154, bh = 240
    g.fillStyle = '#c9231b'
    g.fillRect(x, y, bw, bh)
    g.strokeStyle = '#ffffff'
    g.lineWidth = 3
    g.strokeRect(x + 8, y + 8, bw - 16, bh - 16)
    g.fillStyle = '#ffffff'
    g.textAlign = 'center'
    g.textBaseline = 'middle'
    g.font = 'bold 28px "Microsoft YaHei", sans-serif'
    drawModelText(g, t('fire_blanket_label'), x + bw / 2, y + 34, bw - 26)
    g.font = 'bold 14px Arial, sans-serif'
    drawModelText(g, t('printed_fire_blanket'), x + bw / 2, y + 58, bw - 26)
    // Flame + blanket graphic panel
    g.fillStyle = '#a41b15'
    g.fillRect(x + 18, y + 74, bw - 36, 84)
    g.fillStyle = '#f5c828'
    g.beginPath()
    g.moveTo(x + bw / 2, y + 86)
    g.quadraticCurveTo(x + bw / 2 + 22, y + 114, x + bw / 2 + 12, y + 144)
    g.lineTo(x + bw / 2 - 12, y + 144)
    g.quadraticCurveTo(x + bw / 2 - 22, y + 114, x + bw / 2, y + 86)
    g.fill()
    // White folded blanket rectangle over flame
    g.fillStyle = '#eef1f4'
    g.fillRect(x + bw / 2 - 36, y + 118, 72, 26)
    g.strokeStyle = '#c9231b'
    g.lineWidth = 2
    g.strokeRect(x + bw / 2 - 36, y + 118, 72, 26)
    // Instruction text bars
    g.fillStyle = '#f3d4d0'
    for (let r = 0; r < 4; r++) {
      g.fillRect(x + 20, y + 172 + r * 14, bw - 40 - (r === 3 ? 28 : 0), 6)
    }
  }

  // 4) Mid-right: Coiled White Fire Hose Canvas Band (u=[0.655..0.985], v=[0.255..0.485] -> x=[335..504], y=[264..381])
  {
    const x = 335, y = 264, bw = 169, bh = 117
    g.fillStyle = '#ebeae2'
    g.fillRect(x, y, bw, bh)
    // Subtle woven canvas texture ribs
    g.fillStyle = '#dcdad0'
    for (let ry = y + 4; ry < y + bh; ry += 6) g.fillRect(x, ry, bw, 2)
    for (let rx = x + 3; rx < x + bw; rx += 8) g.fillRect(rx, y, 1, bh)
    // Twin crimson longitudinal safety stripes
    g.fillStyle = '#c8241d'
    g.fillRect(x, y + 18, bw, 7)
    g.fillRect(x, y + bh - 25, bw, 7)
    // Stencil lettering
    g.fillStyle = '#b81d18'
    g.textAlign = 'center'
    g.textBaseline = 'middle'
    g.font = 'bold 22px "Microsoft YaHei", sans-serif'
    drawModelText(g, t('fire_hose_stencil'), x + bw / 2, y + 48, bw - 16)
    g.font = 'bold 17px Arial, sans-serif'
    drawModelText(g, t('printed_fire_hose_spec'), x + bw / 2, y + 74, bw - 16)
  }

  // 5) Bottom-right left: Pressure Gauge Dial (u=[0.655..0.815], v=[0.02..0.23] -> x=[335..417], y=[394..502])
  {
    const cx = 376, cy = 448, r = 38
    g.fillStyle = '#22262c'
    g.beginPath(); g.arc(cx, cy, r, 0, Math.PI * 2); g.fill()
    g.fillStyle = '#f5f6f3'
    g.beginPath(); g.arc(cx, cy, r - 4, 0, Math.PI * 2); g.fill()
    // Red (low), Green (OK), Yellow (high) pressure arcs
    g.lineWidth = 9
    g.strokeStyle = '#d42c24'
    g.beginPath(); g.arc(cx, cy, r - 12, Math.PI * 0.85, Math.PI * 1.32); g.stroke()
    g.strokeStyle = '#22a854'
    g.beginPath(); g.arc(cx, cy, r - 12, Math.PI * 1.32, Math.PI * 1.72); g.stroke()
    g.strokeStyle = '#ebb61a'
    g.beginPath(); g.arc(cx, cy, r - 12, Math.PI * 1.72, Math.PI * 2.15); g.stroke()
    // Needle pointing straight up in the green zone
    g.strokeStyle = '#181c22'
    g.lineWidth = 3.5
    g.beginPath()
    g.moveTo(cx, cy + 5)
    g.lineTo(cx + 2, cy - r + 10)
    g.stroke()
    g.fillStyle = '#c89e3c'
    g.beginPath(); g.arc(cx, cy, 5, 0, Math.PI * 2); g.fill()
  }

  // 6) Bottom-right right: Heavy-Duty Searchlight Multi-LED Lens (u=[0.83..0.985], v=[0.02..0.23] -> x=[425..504], y=[394..502])
  {
    const cx = 465, cy = 448, r = 37
    g.fillStyle = '#1c2026'
    g.beginPath(); g.arc(cx, cy, r, 0, Math.PI * 2); g.fill()
    g.fillStyle = '#9ea8b2'
    g.beginPath(); g.arc(cx, cy, r - 4, 0, Math.PI * 2); g.fill()
    g.fillStyle = '#cdd6de'
    g.beginPath(); g.arc(cx, cy, r - 9, 0, Math.PI * 2); g.fill()
    // Center LED + 6 surrounding LEDs
    const drawLed = (lx: number, ly: number, lr: number) => {
      g.fillStyle = '#4f5a64'
      g.beginPath(); g.arc(lx, ly, lr + 2, 0, Math.PI * 2); g.fill()
      g.fillStyle = '#fff9df'
      g.beginPath(); g.arc(lx, ly, lr, 0, Math.PI * 2); g.fill()
    }
    drawLed(cx, cy, 6.5)
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2
      drawLed(cx + Math.cos(a) * 18, cy + Math.sin(a) * 18, 5.5)
    }
  }
}

function makeCanvasTexture(
  w: number,
  h: number,
  draw: (g: CanvasRenderingContext2D) => void,
  transparent = false,
): THREE.CanvasTexture | null {
  if (typeof document === 'undefined' || typeof document.createElement !== 'function') return null
  const c = document.createElement('canvas')
  c.width = w
  c.height = h
  const g = c.getContext('2d') as CanvasRenderingContext2D | null
  if (!g) return null
  if (!transparent) g.clearRect(0, 0, w, h)
  draw(g)
  const tex = new THREE.CanvasTexture(c)
  tex.colorSpace = THREE.SRGBColorSpace
  tex.wrapS = THREE.ClampToEdgeWrapping
  tex.wrapT = THREE.ClampToEdgeWrapping
  tex.anisotropy = 4
  return tex
}

/** Build a single outward-facing UV-mapped quad pointing along `-y` (cabinet front). */
export function fireAtlasQuad(
  cx: number,
  y: number,
  cz: number,
  width: number,
  height: number,
  cell: FireAtlasCell,
): THREE.BufferGeometry {
  const geo = new THREE.PlaneGeometry(width, height)
  // Default PlaneGeometry lies in XY facing +Z; rotate +PI/2 about X so it lies in XZ facing -Y.
  geo.rotateX(Math.PI / 2)
  const uv = geo.getAttribute('uv') as THREE.BufferAttribute
  for (let i = 0; i < uv.count; i++) {
    uv.setXY(
      i,
      cell.u0 + uv.getX(i) * (cell.u1 - cell.u0),
      cell.v0 + uv.getY(i) * (cell.v1 - cell.v0),
    )
  }
  geo.translate(cx, y, cz)
  return geo
}

/**
 * Curved wrap-around cylindrical label spanning `thetaLength` radians centered on
 * the front (`-y`) face of a vertical Z-axis cylinder at `(cx, cy, cz)`.
 */
export function fireAtlasCylinderWrap(
  cx: number,
  cy: number,
  cz: number,
  radius: number,
  height: number,
  thetaLength: number,
  cell: FireAtlasCell,
  radialSegs = 12,
): THREE.BufferGeometry {
  // CylinderGeometry axis is +Y; after rotateX(+PI/2), +Y becomes +Z and +Z becomes -Y.
  // theta = 0 is +Z (which becomes -Y front), so centering thetaStart = -thetaLength / 2 faces -Y.
  const geo = new THREE.CylinderGeometry(
    radius,
    radius,
    height,
    radialSegs,
    1,
    true,
    -thetaLength / 2,
    thetaLength,
  )
  geo.rotateX(Math.PI / 2)
  const uv = geo.getAttribute('uv') as THREE.BufferAttribute
  for (let i = 0; i < uv.count; i++) {
    uv.setXY(
      i,
      cell.u0 + uv.getX(i) * (cell.u1 - cell.u0),
      cell.v0 + uv.getY(i) * (cell.v1 - cell.v0),
    )
  }
  geo.translate(cx, cy, cz)
  return geo
}

/** Circular UV-mapped disk facing `-y` (for analog pressure gauges and flashlight lenses). */
export function fireAtlasDisk(
  cx: number,
  y: number,
  cz: number,
  radius: number,
  cell: FireAtlasCell,
  segs = 14,
): THREE.BufferGeometry {
  const geo = new THREE.CircleGeometry(radius, segs)
  geo.rotateX(Math.PI / 2)
  const uv = geo.getAttribute('uv') as THREE.BufferAttribute
  for (let i = 0; i < uv.count; i++) {
    uv.setXY(
      i,
      cell.u0 + uv.getX(i) * (cell.u1 - cell.u0),
      cell.v0 + uv.getY(i) * (cell.v1 - cell.v0),
    )
  }
  geo.translate(cx, y, cz)
  return geo
}

const cache = new WeakMap<ModelMaterials, FireCabinetMaterials>()

/** Shared materials and printed equipment atlas per `ModelMaterials` kit. */
export function fireCabinetMaterials(mats: ModelMaterials): FireCabinetMaterials {
  const existing = cache.get(mats)
  if (existing) return existing

  const reflection = createHardwareReflection()
  const atlasMap = makeCanvasTexture(512, 512, g => drawFireGearAtlas(g, 512, 512))
  const compactLabelMap = makeCanvasTexture(512, 434, g => drawFireBoxLabel(g, 512, 434, true), true)

  const ownedTextures: THREE.Texture[] = [reflection]
  if (atlasMap) ownedTextures.push(atlasMap)
  if (compactLabelMap) ownedTextures.push(compactLabelMap)

  const kit: FireCabinetMaterials = {
    interiorRed: new THREE.MeshStandardMaterial({
      name: 'fire-interior-red',
      color: 0x8f1d18,
      roughness: 0.52,
      metalness: 0.06,
    }),
    doorTrimRed: new THREE.MeshStandardMaterial({
      name: 'fire-door-trim-red',
      color: 0xb2251f,
      roughness: 0.4,
      metalness: 0.14,
    }),
    bottleRed: new THREE.MeshStandardMaterial({
      name: 'fire-bottle-red',
      color: 0xcf221a,
      roughness: 0.24,
      metalness: 0.12,
      envMap: reflection,
      envMapIntensity: 0.45,
    }),
    helmetRed: new THREE.MeshStandardMaterial({
      name: 'fire-helmet-red',
      color: 0xe33018,
      roughness: 0.22,
      metalness: 0.06,
      envMap: reflection,
      envMapIntensity: 0.5,
    }),
    suitOrange: new THREE.MeshStandardMaterial({
      name: 'fire-suit-orange',
      color: 0xe8521a,
      roughness: 0.86,
      metalness: 0.0,
    }),
    reflectiveYellow: new THREE.MeshStandardMaterial({
      name: 'fire-reflective-yellow',
      color: 0xdce624,
      roughness: 0.36,
      metalness: 0.05,
    }),
    chrome: createCommonStainless('chrome', {
      name: 'fire-chrome',
      color: 0xd1d8df,
    }),
    brass: new THREE.MeshStandardMaterial({
      name: 'fire-brass',
      color: 0xc9a043,
      roughness: 0.26,
      metalness: 0.42,
      envMap: reflection,
      envMapIntensity: 1.0,
    }),
    rubber: new THREE.MeshStandardMaterial({
      name: 'fire-rubber',
      color: 0x1a1e24,
      roughness: 0.78,
      metalness: 0.04,
    }),
    visorDark: new THREE.MeshStandardMaterial({
      name: 'fire-visor-dark',
      color: 0x283846,
      roughness: 0.14,
      metalness: 0.18,
      envMap: reflection,
      envMapIntensity: 0.85,
    }),
    hoseWhite: new THREE.MeshStandardMaterial({
      name: 'fire-hose-white',
      color: 0xe8e6dc,
      roughness: 0.82,
      metalness: 0.0,
    }),
    gearAtlas: new THREE.MeshStandardMaterial({
      name: 'fire-gear-atlas',
      color: atlasMap ? 0xffffff : 0xe8e8e2,
      map: atlasMap,
      roughness: 0.46,
      metalness: 0.04,
    }),
    compactLabels: new THREE.MeshStandardMaterial({
      name: 'fireCompactLabels',
      map: compactLabelMap,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      roughness: 0.55,
      metalness: 0.02,
    }),
  }

  cache.set(mats, kit)
  onDisposeModelMaterials(mats, () => {
    for (const mat of Object.values(kit)) mat.dispose()
    for (const tex of ownedTextures) tex.dispose()
    cache.delete(mats)
  })
  return kit
}
