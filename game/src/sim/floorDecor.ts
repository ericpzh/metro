import { msg } from './i18n.ts'
import { BUILDINGS } from './buildings.ts'
import type { Module, LineDef, TactileColour } from './types.ts'
import { angledCells, normRot, railLocal, railPoint, rotateLocal } from './track.ts'
import { axisAddress, axisDegrees, moduleAxisDegrees, moduleRot } from './blockAxis.ts'
import { effectiveModuleAlign } from './moduleAlign.ts'
import { doorRunOffsets, doorWidthAt, trainScaleForStorey } from './stock.ts'
import { DESK_HEIGHT, PSD_FULL_DOOR_WIDTH_SCALE } from './constants.ts'
import { COMPACT_AC_GROUND, isCompactAcUnit } from './acUnits.ts'
import { registerDocumentCache } from './documentCaches.ts'

export type TactileVariant = 'guide' | 'warning' | 'warning-strip'
export type { TactileColour }
export const TACTILE_COLOURS: readonly TactileColour[] = ['default', 'yellow', 'grey']
export const DEFAULT_TACTILE_COLOUR: TactileColour = 'default'
export const TACTILE_COLOUR_HEX: Record<TactileColour, number> = {
  default: 0x505b4b,
  yellow: 0xe5b822,
  grey: 0xb6babd,
}

export function tactileColourOf(colour?: string): TactileColour {
  return colour === 'yellow' || colour === 'grey' ? colour : DEFAULT_TACTILE_COLOUR
}

export function nextTactileColour(colour: TactileColour): TactileColour {
  const index = TACTILE_COLOURS.indexOf(tactileColourOf(colour))
  return TACTILE_COLOURS[(index + 1) % TACTILE_COLOURS.length]
}

export function tactileColourLabel(colour: TactileColour): string {
  const c = tactileColourOf(colour)
  return c === 'yellow' ? msg('tactile_colour_yellow') : c === 'grey' ? msg('tactile_colour_grey') : msg('tactile_colour_default')
}

export function tactileColourCss(colour: TactileColour): string {
  return `#${TACTILE_COLOUR_HEX[tactileColourOf(colour)].toString(16).padStart(6, '0')}`
}
export type FloorMarkVariant = 'boarding' | 'waiting' | 'direction'
export type FloorDecorModule = Extract<Module, { type: 'court' | 'building' | 'ac-unit' | 'electrical-cabinet' | 'desk' | 'xray-scanner' | 'metal-detector' | 'tactile' | 'floor-mark' }>

/** Metre dimensions shared by the floor models and placement verdict (§9.5). */
export function floorDecorSpec(m: FloorDecorModule): { w: number; d: number; h: number } {
  switch (m.type) {
    case 'court': return m.cfg.variant === 'divider' ? { w: 2, d: 1, h: 1 } : { w: 14, d: 7, h: m.cfg.variant === 'badminton' ? 1.6 : 0.97 }
    case 'building': return BUILDINGS[m.cfg.variant] ?? BUILDINGS.short
    case 'ac-unit': return isCompactAcUnit(m.cfg) ? { w: 1, d: 1, h: COMPACT_AC_GROUND.height } : { w: 3, d: 2, h: 2.7 }
    case 'electrical-cabinet': return { w: 3, d: 1, h: 2.2 }
    case 'desk': return m.cfg.variant === 'screening' ? { w: 3, d: 1, h: 1.2 } : { w: 1, d: 1, h: DESK_HEIGHT }
    case 'xray-scanner': return { w: 3, d: 1, h: 1.62 }
    case 'metal-detector': return { w: 1, d: 1, h: 2.32 }
    case 'tactile': return { w: 1, d: 1, h: 0.012 }
    case 'floor-mark': return m.cfg.variant === 'direction'
      ? { w: 1, d: 2, h: 0.006 }
      : { w: 3, d: m.cfg.variant === 'waiting' ? 1.5 : 0.25, h: 0.006 }
  }
}

export function isFloorSticker(m: Module): m is Extract<Module, { type: 'tactile' | 'floor-mark' }> {
  return m.type === 'tactile' || m.type === 'floor-mark'
}

/** The pointer anchors the first cell; each following cell rotates with the model. */
export function floorDecorCells(m: FloorDecorModule): Array<[number, number]> {
  if (m.type === 'floor-mark') {
    const b = floorDecorBounds(m)
    const out: Array<[number, number]> = []
    for (let x = Math.floor(b.x0 + 1e-6); x < Math.ceil(b.x1 - 1e-6); x++) for (let y = Math.floor(b.y0 + 1e-6); y < Math.ceil(b.y1 - 1e-6); y++) out.push([x, y])
    return out
  }
  const { w, d } = floorDecorSpec(m)
  const axis = moduleAxisDegrees(m)
  if (axis) {
    if (w === 1 && d === 1) return [[m.x, m.y]]
    const out: Array<[number, number]> = []
    angledCells({ x: m.x, y: m.y, rot: moduleRot(m), railOffset: m.railOffset }, w, d, (x, y) => out.push([x, y]))
    return out.length > 0 ? out : [[m.x, m.y]]
  }
  const out: Array<[number, number]> = []
  for (let x = 0; x < w; x++) for (let y = 0; y < d; y++) {
    const [dx, dy] = rotateLocal(m.rot ?? 0, x, y)
    out.push([m.x + dx, m.y + dy])
  }
  return out
}

/** Exact vinyl bounds, including its sub-cell screen-door alignment. */
export function floorDecorBounds(m: FloorDecorModule): { x0: number; y0: number; z0: number; x1: number; y1: number; z1: number } {
  const { w, d, h } = floorDecorSpec(m)
  const cy = (Math.ceil(d) - 1) / 2
  const offset = m.type === 'floor-mark' ? m.cfg.offset : undefined
  const rx = m.railOffset?.[0] ?? 0, ry = m.railOffset?.[1] ?? 0
  const rot = moduleRot(m)
  const corners = [-w / 2, w / 2].flatMap((x) => [-d / 2, d / 2].map((y) => rotateLocal(rot, x + (w - 1) / 2, y + cy)))
  return { x0: m.x + 0.5 + rx + (offset?.x ?? 0) + Math.min(...corners.map(([x]) => x)),
    x1: m.x + 0.5 + rx + (offset?.x ?? 0) + Math.max(...corners.map(([x]) => x)),
    y0: m.y + 0.5 + ry + (offset?.y ?? 0) + Math.min(...corners.map(([, y]) => y)),
    y1: m.y + 0.5 + ry + (offset?.y ?? 0) + Math.max(...corners.map(([, y]) => y)), z0: m.z + 1, z1: m.z + 1 + h }
}

/**
 * The warning square extends to every connected neighbor: L, T and cross need no
 * separate tiles. A warning strip already reaches both ends of its own run, so it
 * only grows a crosswise arm — and only toward a neighbor whose band really crosses
 * that shared edge. A junction square beside a strip stays unjoined for the same
 * reason it stays unjoined beside a guide: the square's arm would meet no band.
 */
export interface TactileArmBox {
  dx: number
  dy: number
  cx: number
  cy: number
  sx: number
  sy: number
}

/** An angled tactile bridge arm connecting across a construction-axis transition, in the tile's local frame. */
export interface TactileAngledArm {
  /** Local CCW angle in radians from the tile's local `+x` axis. */
  angle: number
  /** Slab length in metres from `(0, 0)` along `angle`. */
  reach: number
  /** Maximum radial distance for warning blister dots along `angle` (`0` for guide strips). */
  dotLimit: number
  /** True for warning/warning-strip blister arms; false for guide-to-guide ribbed transitions. */
  blister: boolean
}

const TACTILE_EDGE_OFFSET = 0.275
const TACTILE_CROSS_MIN_DIST = 0.25
const TACTILE_CROSS_MAX_DIST = 1.35
const TACTILE_JUNCTION_MAX_DIST = 1.75

export function tactileWorldCentre(m: Extract<Module, { type: 'tactile' }>): [number, number] {
  const cx = m.x + 0.5 + (m.railOffset?.[0] ?? 0)
  const cy = m.y + 0.5 + (m.railOffset?.[1] ?? 0)
  const align = effectiveModuleAlign(m)
  if (align === 'center') return [cx, cy]
  const off = (align === 'front' ? -1 : 1) * TACTILE_EDGE_OFFSET
  const headingRad = (normRot(Math.floor(m.rot ?? 0)) * 90 + moduleAxisDegrees(m)) * Math.PI / 180
  return [cx - Math.sin(headingRad) * off, cy + Math.cos(headingRad) * off]
}

function tactileListAt(modules: readonly Module[], x: number, y: number, z: number): readonly Extract<Module, { type: 'tactile' }>[] {
  let index = tactileIndexes.get(modules)
  if (!index) {
    index = new Map()
    for (const module of modules) {
      if (module.type !== 'tactile') continue
      const key = `${module.x},${module.y},${module.z}`
      const entries = index.get(key) ?? []
      entries.push(module); index.set(key, entries)
    }
    tactileIndexes.set(modules, index)
  }
  return index.get(`${x},${y},${z}`) ?? []
}

function sameAxisTactileNeighbours(
  modules: readonly Module[],
  m: Extract<Module, { type: 'tactile' }>,
): Extract<Module, { type: 'tactile' }>[] {
  const axis = moduleAxisDegrees(m)
  const mIsCenter = effectiveModuleAlign(m) === 'center'
  const [mu, mv] = axis ? axisAddress(axis, [m.x, m.y, m.z], true) : [m.x, m.y]
  const out: Extract<Module, { type: 'tactile' }>[] = []
  for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
    const [nx, ny] = axis ? axisAddress(axis, [mu + dx, mv + dy, m.z]) : [m.x + dx, m.y + dy]
    for (const nb of tactileListAt(modules, nx, ny, m.z)) {
      if (nb.id !== m.id && moduleAxisDegrees(nb) === axis && (effectiveModuleAlign(nb) === 'center') === mIsCenter) {
        out.push(nb)
      }
    }
  }
  return out
}

function tactilePairId(m: Extract<Module, { type: 'tactile' }>): string {
  return m.id || `${moduleAxisDegrees(m)}:${m.x},${m.y}`
}

function crossAngleTactileNeighbours(
  m: Extract<Module, { type: 'tactile' }>,
  modules: readonly Module[],
): Array<{ nb: Extract<Module, { type: 'tactile' }>; wx: number; wy: number; d: number; dotB: number }> {
  const axisA = moduleAxisDegrees(m)
  const mIsCenter = effectiveModuleAlign(m) === 'center'
  const mIsWarning = m.cfg.variant === 'warning'
  const mIsStrip = m.cfg.variant === 'warning-strip'
  const mIsGuide = !mIsWarning && !mIsStrip
  const headingA = (normRot(Math.floor(m.rot ?? 0)) * 90 + axisA) * Math.PI / 180
  const cosA = Math.cos(headingA), sinA = Math.sin(headingA)
  const [ax, ay] = tactileWorldCentre(m)

  const nearByAxis = new Map<number, Extract<Module, { type: 'tactile' }>[]>()
  for (let dx = -2; dx <= 2; dx++) {
    for (let dy = -2; dy <= 2; dy++) {
      for (const nb of tactileListAt(modules, m.x + dx, m.y + dy, m.z)) {
        if (nb.id === m.id) continue
        const axisB = moduleAxisDegrees(nb)
        if (axisB === axisA) continue
        if ((effectiveModuleAlign(nb) === 'center') !== mIsCenter) continue
        const list = nearByAxis.get(axisB)
        if (list) list.push(nb)
        else nearByAxis.set(axisB, [nb])
      }
    }
  }
  if (nearByAxis.size === 0) return []

  const maxDist = mIsGuide ? TACTILE_CROSS_MAX_DIST : TACTILE_JUNCTION_MAX_DIST
  const aGroup = [m, ...sameAxisTactileNeighbours(modules, m)]
  const out: Array<{ nb: Extract<Module, { type: 'tactile' }>; wx: number; wy: number; d: number; dotB: number }> = []
  for (const [, candidates] of nearByAxis) {
    for (const b of candidates) {
      const [bx, by] = tactileWorldCentre(b)
      const wx = bx - ax, wy = by - ay
      const d = Math.hypot(wx, wy)
      if (d < TACTILE_CROSS_MIN_DIST || d > maxDist) continue
      const bIsWarning = b.cfg.variant === 'warning'
      const bIsStrip = b.cfg.variant === 'warning-strip'
      const bIsGuide = !bIsWarning && !bIsStrip

      // Direction checks: a guide strip only connects along its spine (never sideways);
      // a warning junction connects from any angle; a warning-strip connects to guides pointing into it.
      const ux = wx / d, uy = wy / d
      if (mIsGuide) {
        // Guide only emits a bridge when meeting another guide across an angle;
        // when meeting a warning/warning-strip, the warning tile emits the blister junction.
        if (!bIsGuide) continue
        if (Math.abs(ux * cosA + uy * sinA) < 0.65) continue
      }
      let dotB = 1
      if (bIsGuide || bIsStrip) {
        const headingB = (normRot(Math.floor(b.rot ?? 0)) * 90 + moduleAxisDegrees(b)) * Math.PI / 180
        dotB = Math.abs(ux * Math.cos(headingB) + uy * Math.sin(headingB))
        if (bIsGuide && dotB < 0.65) continue
        if (mIsStrip && bIsStrip && dotB < 0.65 && Math.abs(ux * cosA + uy * sinA) < 0.65) continue
      }

      // Symmetric local-minimum pair check over compatible same-axis neighbours so only the true
      // transition pair connects (no triangles or ladder rungs on acute bends), without letting
      // an incompatible guide neighbour steal a connection from a warning junction tile.
      const bGroup = [b, ...sameAxisTactileNeighbours(modules, b)]
      let isLocalMin = true
      const idAB = `${tactilePairId(m)}|${tactilePairId(b)}`
      const idBA = `${tactilePairId(b)}|${tactilePairId(m)}`
      const pairKey = idAB < idBA ? idAB : idBA
      for (const a2 of aGroup) {
        const a2IsWarning = a2.cfg.variant === 'warning' || a2.cfg.variant === 'warning-strip'
        if (!mIsGuide && !a2IsWarning) continue
        const [a2x, a2y] = tactileWorldCentre(a2)
        for (const b2 of bGroup) {
          if (a2 === m && b2 === b) continue
          const b2IsWarning = b2.cfg.variant === 'warning' || b2.cfg.variant === 'warning-strip'
          if (bIsWarning && !b2IsWarning) continue
          const [b2x, b2y] = tactileWorldCentre(b2)
          const d2 = Math.hypot(b2x - a2x, b2y - a2y)
          if (d2 < d - 1e-4) { isLocalMin = false; break }
          if (Math.abs(d2 - d) <= 1e-4) {
            const k1 = `${tactilePairId(a2)}|${tactilePairId(b2)}`
            const k2 = `${tactilePairId(b2)}|${tactilePairId(a2)}`
            if ((k1 < k2 ? k1 : k2) < pairKey) { isLocalMin = false; break }
          }
        }
        if (!isLocalMin) break
      }
      if (!isLocalMin) continue
      out.push({ nb: b, wx, wy, d, dotB })
    }
  }
  return out
}

/**
 * Resolve angled bridge arms connecting `m` to cross-axis tactile tiles (e.g. a 0° tactile
 * run meeting a 29° warning square or guide strip across an angle transition).
 */
export function tactileAngledArms(
  m: Extract<Module, { type: 'tactile' }>,
  modules: readonly Module[],
): TactileAngledArm[] {
  const axisA = moduleAxisDegrees(m)
  const mIsWarning = m.cfg.variant === 'warning'
  const mIsStrip = m.cfg.variant === 'warning-strip'
  const mIsGuide = !mIsWarning && !mIsStrip
  const headingA = (normRot(Math.floor(m.rot ?? 0)) * 90 + axisA) * Math.PI / 180
  const cosA = Math.cos(headingA), sinA = Math.sin(headingA)
  const out: TactileAngledArm[] = []
  for (const { nb: b, wx, wy, d, dotB } of crossAngleTactileNeighbours(m, modules)) {
    const lx = wx * cosA + wy * sinA
    const ly = -wx * sinA + wy * cosA
    const angle = Math.atan2(ly, lx)
    if (mIsGuide) {
      out.push({ angle, reach: d * 0.5 + 0.08, dotLimit: 0, blister: false })
    } else if (b.cfg.variant === 'warning') {
      out.push({ angle, reach: d * 0.5 + 0.04, dotLimit: d * 0.5, blister: true })
    } else {
      const reach = Math.min(d - 0.46, d - 0.465 / Math.max(0.65, dotB))
      if (reach <= 0.12) continue
      out.push({
        angle,
        reach,
        dotLimit: Math.max(0, reach - 0.045),
        blister: true,
      })
    }
  }
  return out
}

/**
 * Build a unified custom-shaped CCW polygon (in `m`'s local 2D frame) for a dotted
 * tactile tile (`warning` / `warning-strip`) that connects to 2, 3, 4+ segments across
 * a construction-axis transition. Each incoming segment gets a flush 0.45 m port edge
 * and adjacent ports are joined by clean mitered corners (beveled on sharp acute bends).
 * Returns `null` when `m` has no cross-angle neighbours so single-axis tiles keep their
 * standard square/strip geometry.
 */
export function tactileAngledJunctionPolygon(
  m: Extract<Module, { type: 'tactile' }>,
  modules: readonly Module[],
): Array<[number, number]> | null {
  if (m.cfg.variant !== 'warning' && m.cfg.variant !== 'warning-strip') return null
  const cross = crossAngleTactileNeighbours(m, modules)
  if (cross.length === 0) return null

  const axisA = moduleAxisDegrees(m)
  const mIsCenter = effectiveModuleAlign(m) === 'center'
  const mRot = normRot(Math.floor(m.rot ?? 0))
  const headingA = (mRot * 90 + axisA) * Math.PI / 180
  const cosA = Math.cos(headingA), sinA = Math.sin(headingA)
  const [ax, ay] = tactileWorldCentre(m)

  interface Port { cx: number; cy: number; ox: number; oy: number }
  const ports: Port[] = []
  const addPort = (nb: Extract<Module, { type: 'tactile' }>): void => {
    const [bx, by] = tactileWorldCentre(nb)
    const wx = bx - ax, wy = by - ay
    const px = wx * cosA + wy * sinA
    const py = -wx * sinA + wy * cosA
    const dist = Math.hypot(px, py)
    if (dist < 1e-4) return
    if (nb.cfg.variant === 'warning') {
      ports.push({ cx: px * 0.5, cy: py * 0.5, ox: px / dist, oy: py / dist })
      return
    }
    const headingB = (normRot(Math.floor(nb.rot ?? 0)) * 90 + moduleAxisDegrees(nb)) * Math.PI / 180
    const rel = headingB - headingA
    let ox = Math.cos(rel), oy = Math.sin(rel)
    if (ox * px + oy * py < 0) { ox = -ox; oy = -oy }
    const along = px * ox + py * oy
    const shift = Math.min(0.5, Math.max(0, along - 0.225))
    ports.push({ cx: px - shift * ox, cy: py - shift * oy, ox, oy })
  }

  // Same-axis connected neighbours.
  const [mu, mv] = axisA ? axisAddress(axisA, [m.x, m.y, m.z], true) : [m.x, m.y]
  for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
    const [nxCell, nyCell] = axisA ? axisAddress(axisA, [mu + dx, mv + dy, m.z]) : [m.x + dx, m.y + dy]
    const nb = tactileListAt(modules, nxCell, nyCell, m.z).find((t) => t.id !== m.id && moduleAxisDegrees(t) === axisA)
    if (!nb) continue
    if ((effectiveModuleAlign(nb) === 'center') !== mIsCenter) continue
    const junction = nb.cfg.variant === 'warning'
    const nRot = normRot(Math.floor(nb.rot ?? 0))
    const continues = nRot % 2 === 0 ? dy === 0 : dx === 0
    if (!junction && !continues) continue
    addPort(nb)
  }

  // Cross-angle connected neighbours.
  for (const { nb } of cross) addPort(nb)
  if (ports.length === 0) return null

  // Single incoming segment: add a clean flat cap 0.225 m past centre.
  if (ports.length === 1) {
    const p = ports[0]
    ports.push({ cx: -0.225 * p.ox, cy: -0.225 * p.oy, ox: -p.ox, oy: -p.oy })
  }

  ports.sort((a, b) => Math.atan2(a.oy, a.ox) - Math.atan2(b.oy, b.ox))

  const hw = 0.225
  const raw: Array<[number, number]> = []
  const n = ports.length
  for (let i = 0; i < n; i++) {
    const p = ports[i]
    const q = ports[(i + 1) % n]
    const rx = p.cx + hw * p.oy, ry = p.cy - hw * p.ox
    const lx = p.cx - hw * p.oy, ly = p.cy + hw * p.ox
    const qrx = q.cx + hw * q.oy, qry = q.cy - hw * q.ox
    raw.push([rx, ry], [lx, ly])
    const dix = -p.ox, diy = -p.oy
    const djx = -q.ox, djy = -q.oy
    const det = dix * djy - diy * djx
    if (Math.abs(det) > 0.08) {
      const dx = qrx - lx, dy = qry - ly
      const t1 = (dx * djy - dy * djx) / det
      const t2 = (dx * diy - dy * dix) / det
      if (t1 > 0.005 && t2 > 0.005) {
        if (t1 <= 1.65 && t2 <= 1.65) {
          raw.push([lx + t1 * dix, ly + t1 * diy])
        } else {
          const b1 = Math.min(t1, 1.15), b2 = Math.min(t2, 1.15)
          raw.push([lx + b1 * dix, ly + b1 * diy], [qrx + b2 * djx, qry + b2 * djy])
        }
      }
    }
  }

  const poly: Array<[number, number]> = []
  for (const pt of raw) {
    const prev = poly[poly.length - 1]
    if (!prev || Math.hypot(pt[0] - prev[0], pt[1] - prev[1]) > 1e-4) poly.push(pt)
  }
  while (poly.length > 1 && Math.hypot(poly[0][0] - poly[poly.length - 1][0], poly[0][1] - poly[poly.length - 1][1]) <= 1e-4) {
    poly.pop()
  }
  return poly.length >= 3 ? poly : null
}

/** Ear-clipping triangulation for a simple CCW 2D polygon; returns flat vertex index triples. */
export function triangulateSimplePolygon(poly: readonly [number, number][]): number[] {
  const n = poly.length
  if (n < 3) return []
  const idx = Array.from({ length: n }, (_, i) => i)
  const cross = (a: [number, number], b: [number, number], c: [number, number]): number =>
    (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])
  const inTri = (p: [number, number], a: [number, number], b: [number, number], c: [number, number]): boolean =>
    cross(a, b, p) >= -1e-7 && cross(b, c, p) >= -1e-7 && cross(c, a, p) >= -1e-7
  const tris: number[] = []
  let guard = n * n + 8
  while (idx.length > 3 && guard-- > 0) {
    let clipped = false
    for (let i = 0; i < idx.length; i++) {
      const ia = idx[(i + idx.length - 1) % idx.length]
      const ib = idx[i]
      const ic = idx[(i + 1) % idx.length]
      const a = poly[ia], b = poly[ib], c = poly[ic]
      if (cross(a, b, c) <= 1e-7) continue
      let blocked = false
      for (let j = 0; j < idx.length; j++) {
        const k = idx[j]
        if (k === ia || k === ib || k === ic) continue
        if (inTri(poly[k], a, b, c)) { blocked = true; break }
      }
      if (blocked) continue
      tris.push(ia, ib, ic)
      idx.splice(i, 1)
      clipped = true
      break
    }
    if (!clipped) break
  }
  if (idx.length === 3) tris.push(idx[0], idx[1], idx[2])
  return tris
}

/** Uniform 0.08 m blister dot grid strictly inside a custom tactile junction polygon. */
export function tactileJunctionDots(poly: readonly [number, number][], edgeMargin = 0.042): Array<[number, number]> {
  if (poly.length < 3) return []
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity
  for (const [x, y] of poly) {
    if (x < minX) minX = x; if (x > maxX) maxX = x
    if (y < minY) minY = y; if (y > maxY) maxY = y
  }
  const marginSq = edgeMargin * edgeMargin
  const inside = (px: number, py: number): boolean => {
    let hit = false
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const [xi, yi] = poly[i], [xj, yj] = poly[j]
      if ((yi > py) !== (yj > py) && px < ((xj - xi) * (py - yi)) / (yj - yi) + xi) hit = !hit
      // Distance squared to segment [i, j].
      const dx = xj - xi, dy = yj - yi
      const lenSq = dx * dx + dy * dy
      const t = lenSq > 1e-12 ? Math.max(0, Math.min(1, ((px - xi) * dx + (py - yi) * dy) / lenSq)) : 0
      const sx = xi + t * dx - px, sy = yi + t * dy - py
      if (sx * sx + sy * sy < marginSq) return false
    }
    return hit
  }
  const out: Array<[number, number]> = []
  const ix0 = Math.floor((minX - 0.04) / 0.08)
  const ix1 = Math.ceil((maxX - 0.04) / 0.08)
  const iy0 = Math.floor((minY - 0.04) / 0.08)
  const iy1 = Math.ceil((maxY - 0.04) / 0.08)
  for (let ix = ix0; ix <= ix1; ix++) {
    const x = 0.04 + ix * 0.08
    for (let iy = iy0; iy <= iy1; iy++) {
      const y = 0.04 + iy * 0.08
      if (inside(x, y)) out.push([x, y])
    }
  }
  return out
}

/**
 * When a `guide` tile is placed closely beside a cross-angle `warning` / `warning-strip`
 * junction (`d < 0.725 m`), trim its near end flush against the junction's `0.225 m` boundary
 * so its ribs never pierce the dotted junction. Returns `null` when no trimming is needed.
 */
export function tactileGuideTrim(
  m: Extract<Module, { type: 'tactile' }>,
  modules: readonly Module[],
): { x0: number; x1: number } | null {
  if (m.cfg.variant === 'warning' || m.cfg.variant === 'warning-strip') return null
  const axisA = moduleAxisDegrees(m)
  const mIsCenter = effectiveModuleAlign(m) === 'center'
  const headingA = (normRot(Math.floor(m.rot ?? 0)) * 90 + axisA) * Math.PI / 180
  const cosA = Math.cos(headingA), sinA = Math.sin(headingA)
  const [ax, ay] = tactileWorldCentre(m)
  let x0 = -0.5, x1 = 0.5
  for (let dx = -2; dx <= 2; dx++) {
    for (let dy = -2; dy <= 2; dy++) {
      for (const nb of tactileListAt(modules, m.x + dx, m.y + dy, m.z)) {
        if (nb.id === m.id) continue
        if (nb.cfg.variant !== 'warning' && nb.cfg.variant !== 'warning-strip') continue
        if (moduleAxisDegrees(nb) === axisA) continue
        if ((effectiveModuleAlign(nb) === 'center') !== mIsCenter) continue
        const [bx, by] = tactileWorldCentre(nb)
        const wx = bx - ax, wy = by - ay
        if (Math.hypot(wx, wy) >= 0.725) continue
        const lx = wx * cosA + wy * sinA
        const ly = -wx * sinA + wy * cosA
        if (Math.abs(ly) > 0.42) continue
        if (lx > 0) x1 = Math.min(x1, Math.max(-0.2, lx - 0.225))
        else if (lx < 0) x0 = Math.max(x0, Math.min(0.2, lx + 0.225))
      }
    }
  }
  if (x0 <= -0.5 + 1e-4 && x1 >= 0.5 - 1e-4) return null
  if (x1 - x0 < 0.08) return null
  return { x0, x1 }
}

/**
 * Distance along an angled tactile arm (rotated by `angle` from local `+x`) at lateral
 * offset `y` where the arm exits the tile's base rectangle `[-hx, +hx] × [-hy, +hy]`.
 */
export function tactileAngledArmExitX(angle: number, y: number, hx: number, hy: number): number {
  const c = Math.cos(angle), s = Math.sin(angle)
  const tx = Math.abs(c) > 1e-6 ? ((c > 0 ? hx : -hx) + y * s) / c : Infinity
  const ty = Math.abs(s) > 1e-6 ? ((s > 0 ? hy : -hy) - y * c) / s : Infinity
  return Math.max(0, Math.min(tx, ty))
}

/**
 * Resolve exact local arm rectangles for a tactile `warning` or `warning-strip` tile.
 * Center-aligned tiles snap only to center-aligned neighbours, and edge-aligned tiles
 * snap only to edge-aligned neighbours.
 */
export function tactileArmBoxes(m: Extract<Module, { type: 'tactile' }>, modules: readonly Module[]): TactileArmBox[] {
  const out: TactileArmBox[] = []
  const strip = m.cfg.variant === 'warning-strip'
  const align = effectiveModuleAlign(m)
  const mIsCenter = align === 'center'
  const mSign = align === 'front' ? -1 : 1
  const mOff = mSign * TACTILE_EDGE_OFFSET
  const mRot = normRot(Math.floor(m.rot ?? 0))
  const mAxis = moduleAxisDegrees(m)
  const [mu, mv] = mAxis ? axisAddress(mAxis, [m.x, m.y, m.z], true) : [m.x, m.y]
  for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
    const [nxCell, nyCell] = mAxis ? axisAddress(mAxis, [mu + dx, mv + dy, m.z]) : [m.x + dx, m.y + dy]
    const neighbor = tactileListAt(modules, nxCell, nyCell, m.z).find((t) => t.id !== m.id && moduleAxisDegrees(t) === mAxis)
    if (neighbor?.type !== 'tactile') continue
    const nAlign = effectiveModuleAlign(neighbor)
    if ((nAlign === 'center') !== mIsCenter) continue
    const junction = neighbor.cfg.variant === 'warning'
    // A band crosses the shared edge only along its own spine; a junction square
    // reaches every edge with its own arm.
    const nRot = normRot(Math.floor(neighbor.rot ?? 0))
    const continues = nRot % 2 === 0 ? dy === 0 : dx === 0
    if (strip ? junction || !continues : !junction && !continues) continue
    const [lx, ly] = rotateLocal(-mRot, dx, dy)
    // The strip's own one-metre top already covers the run's shared edges.
    if (strip && ly === 0) continue
    if (mIsCenter) {
      out.push({ dx: lx, dy: ly, cx: lx * 0.3625, cy: ly * 0.3625, sx: lx ? 0.275 : 0.45, sy: ly ? 0.275 : 0.45 })
      continue
    }
    const nOff = (nAlign === 'front' ? -1 : 1) * TACTILE_EDGE_OFFSET
    const relRot = normRot(nRot - mRot)
    const [nx, ny] = rotateLocal(relRot, 0, nOff)
    if (ly === 0) {
      // Along the run: only connect when the neighbour sits on the same edge.
      if (Math.abs(ny - mOff) > 1e-4) continue
      out.push({ dx: lx, dy: 0, cx: lx * 0.3625, cy: 0, sx: 0.275, sy: 0.45 })
    } else if (ly === mSign) {
      // Tile's flush face is already on that cell edge; only a warning square
      // meeting an X-offset neighbour needs a horizontal bridge along that edge.
      if (strip || Math.abs(nx) < 1e-4) continue
      const sxSign = nx > 0 ? 1 : -1
      out.push({ dx: sxSign, dy: 0, cx: sxSign * 0.3625, cy: 0, sx: 0.275, sy: 0.45 })
    } else {
      // Across toward the far edge: bridge from y = -mSign * 0.225 to the cell's -mSign*Y edge.
      if (strip || Math.abs(nx) < 1e-4) {
        out.push({ dx: 0, dy: -mSign, cx: nx, cy: -mSign * 0.5, sx: 0.45, sy: 0.55 })
      } else {
        // 90° L-corner on a warning square: span full [−0.775, +0.225] (or mirrored) at nx = ±0.275.
        out.push({ dx: 0, dy: -mSign, cx: nx, cy: -mSign * 0.275, sx: 0.45, sy: 1 })
      }
    }
  }
  return out
}

export function tactileArms(m: Extract<Module, { type: 'tactile' }>, modules: readonly Module[]): Array<[number, number]> {
  return tactileArmBoxes(m, modules).map((a) => [a.dx, a.dy])
}

export function floorMarkLine(m: Extract<Module, { type: 'floor-mark' }>, lines: readonly LineDef[]): { name: string; colour: string; id: string } {
  const fallback = { id: '5', name: msg('line_5'), colour: '#c8102e' }
  // Unbound thumbnails and older saves open on Line 5; placed pieces carry an explicit binding.
  if (!m.cfg.line) return lines.find((l) => l.id === '5') ?? fallback
  return lines.find((l) => l.id === m.cfg.line) ?? lines.find((l) => l.id === '5') ?? lines[0] ?? fallback
}

interface PlatformDoorTarget {
  x: number
  y: number
  rot: number
  edgeId: string
}

/** Same opening cadence and clipping as PsdModel for every screen edge on storey `z`. */
function platformEdgeDoorways(modules: readonly Module[], lines: readonly LineDef[], z: number): PlatformDoorTarget[] {
  const out: PlatformDoorTarget[] = []
  for (const edge of modules) {
    if (edge.type !== 'platform-edge' || edge.z !== z) continue
    const line = lines.find((l) => l.id === edge.cfg.line) ?? lines[0]
    const stock = line?.stock ?? 'B'
    const cars = line?.cars ?? 6
    // The screen is cut open at the consist's *drawn* door centres, so the vinyl
    // has to repeat that same five-metre-profile scale. Without it every opening
    // drift grows with its distance from the consist centre (~1.7 m at either end
    // of a 173 m, eight-car platform) while the doors themselves stay put.
    const modelScale = line?.modelScale ?? trainScaleForStorey()
    const rail = modules.find((r) => r.id === edge.cfg.from)
    const bed = rail?.type === 'track' ? rail : undefined
    const width = bed?.w ?? edge.w
    const i0 = bed ? railLocal(bed, ...railPoint(edge))[0] : (width - edge.w) / 2
    const toward = edge.cfg.side === 'right' ? 1 : -1
    const rot = (((edge.rot ?? 0) + (toward < 0 ? 2 : 0)) % 4 + 4) % 4
    for (const at of doorRunOffsets({ stock, cars, modelScale }, width)) {
      const doorWidth = doorWidthAt({ stock, cars, modelScale }, at - width / 2) * ((edge.cfg.psd ?? line?.psd) === 'half' ? 1 : PSD_FULL_DOOR_WIDTH_SCALE)
      const dx = at - i0 - 0.5
      if (dx - doorWidth / 2 <= -0.4 || dx + doorWidth / 2 >= edge.w - 0.6) continue
      const [px, py] = railPoint(edge, dx, toward * -0.02)
      out.push({ x: px + 0.5, y: py + 0.5, rot, edgeId: edge.id })
    }
  }
  return out
}

/**
 * Local Y distance from a snapped `waiting` mark's origin cell centre to its
 * target anchor:
 * - `WAITING_PSD_SNAP_BACK` (1.09 m): directly on a PSD doorway, tucking the
 *   front edge 1 cm into `platform-yellow-line` (`door + 0.15..0.25 m`) so the
 *   lane lines and centre arrow butt seamlessly into the safety line.
 * - `WAITING_BOARDING_SNAP_BACK` (1.4 m): behind an existing 0.25 m `boarding`
 *   strip with a 2.5 cm gap (`front = strip - 0.15 m`) so both markings co-exist.
 */
const WAITING_PSD_SNAP_BACK = 1.09
const WAITING_BOARDING_SNAP_BACK = 1.4

function splitMarkRot(rot: number): { rot: number; axis?: number } {
  const norm = ((rot % 4) + 4) % 4
  const deg = Math.round(norm * 90)
  const q = Math.floor(deg / 90) % 4
  const a = axisDegrees(deg)
  return a ? { rot: q, axis: a } : { rot: q }
}

function anchoredFloorMark(
  id: string,
  variant: 'boarding' | 'waiting',
  z: number,
  target: { x: number; y: number; rot: number; edgeId?: string; back?: number },
): Extract<Module, { type: 'floor-mark' }> {
  const back = target.back ?? (variant === 'waiting' ? WAITING_PSD_SNAP_BACK : 0)
  const [dx, dy] = rotateLocal(target.rot, 1, back)
  const x = Math.floor(target.x - dx)
  const y = Math.floor(target.y - dy)
  const heading = splitMarkRot(target.rot)
  return {
    id,
    type: 'floor-mark',
    x,
    y,
    z,
    ...heading,
    cfg: {
      variant,
      ...(target.edgeId ? { edgeId: target.edgeId } : {}),
      offset: { x: target.x - (x + 0.5 + dx), y: target.y - (y + 0.5 + dy) },
    },
  }
}

export function snapFloorMarkRun(
  variant: FloorMarkVariant,
  anchor: readonly [number, number, number],
  target: readonly [number, number, number],
  modules: readonly Module[],
  lines: readonly LineDef[],
): Array<Extract<Module, { type: 'floor-mark' }>> | null {
  if (variant !== 'boarding' && variant !== 'waiting') return null
  if (anchor[0] === target[0] && anchor[1] === target[1]) return null
  const z = anchor[2]
  const dragDx = target[0] - anchor[0], dragDy = target[1] - anchor[1]
  const dragLen = Math.hypot(dragDx, dragDy)
  const ax = anchor[0] + 0.5, ay = anchor[1] + 0.5
  const ux = dragDx / dragLen, uy = dragDy / dragLen
  const maxPerp = variant === 'waiting' ? 2.5 : 1.5
  const targets: Array<{ x: number; y: number; rot: number; edgeId?: string; back: number; along: number }> = []
  const nearExisting = (x: number, y: number, radius: number): boolean =>
    targets.some((t) => Math.hypot(t.x - x, t.y - y) < radius)
  const matchesDrag = (px: number, py: number, rot: number): { ok: boolean; along: number } => {
    const [tx, ty] = rotateLocal(rot, 1, 0)
    if (Math.abs(tx * ux + ty * uy) < 0.7) return { ok: false, along: 0 }
    const rx = px - ax, ry = py - ay
    const along = rx * ux + ry * uy
    const perp = Math.abs(rx * -uy + ry * ux)
    return { ok: along >= -0.5 && along <= dragLen + 0.5 && perp <= maxPerp, along }
  }
  if (variant === 'waiting') {
    for (const mark of modules) {
      if (mark.type !== 'floor-mark' || mark.cfg.variant !== 'boarding' || mark.z !== z) continue
      const rot = ((moduleRot(mark) % 4) + 4) % 4
      const b = floorDecorBounds(mark)
      const cx = (b.x0 + b.x1) / 2
      const cy = (b.y0 + b.y1) / 2
      const m = matchesDrag(cx, cy, rot)
      if (!m.ok) continue
      if (nearExisting(cx, cy, 0.1)) continue
      targets.push({ x: cx, y: cy, rot, edgeId: mark.cfg.edgeId, back: WAITING_BOARDING_SNAP_BACK, along: m.along })
    }
  }
  const doorFallbackRadius = variant === 'waiting' ? 1.5 : 0.1
  for (const door of platformEdgeDoorways(modules, lines, z)) {
    const m = matchesDrag(door.x, door.y, door.rot)
    if (!m.ok) continue
    if (nearExisting(door.x, door.y, doorFallbackRadius)) continue
    targets.push({ ...door, back: variant === 'waiting' ? WAITING_PSD_SNAP_BACK : 0, along: m.along })
  }
  if (targets.length === 0) return null
  targets.sort((a, b) => a.along - b.along)
  return targets.map((t, i) => anchoredFloorMark(`floor-mark-run-${i}`, variant, z, t))
}

/** Same opening cadence and clipping as PsdModel; snap within 1.5 m (2.5 m for waiting) on the same floor. */
export function snapBoardingMark(m: Extract<Module, { type: 'floor-mark' }>, modules: readonly Module[], lines: readonly LineDef[]): Extract<Module, { type: 'floor-mark' }> {
  const originX = m.x + 0.5 + (m.railOffset?.[0] ?? 0)
  const originY = m.y + 0.5 + (m.railOffset?.[1] ?? 0)
  if (m.cfg.variant === 'waiting') {
    // Existing boarding ink takes priority so the waiting line sits cleanly behind it
    // without overlapping; without a boarding strip, snap directly to the PSD yellow line.
    let target: Extract<Module, { type: 'floor-mark' }> | undefined
    let distance = 2.5
    for (const mark of modules) {
      if (mark.type !== 'floor-mark' || mark.cfg.variant !== 'boarding' || mark.z !== m.z) continue
      const b = floorDecorBounds(mark)
      const d = Math.hypot((b.x0 + b.x1) / 2 - originX, (b.y0 + b.y1) / 2 - originY)
      if (d < distance) { distance = d; target = mark }
    }
    if (target) {
      const b = floorDecorBounds(target)
      const tRot = moduleRot(target)
      const [dx, dy] = rotateLocal(tRot, 1, WAITING_BOARDING_SNAP_BACK)
      const heading = splitMarkRot(tRot)
      const { railOffset: _drop, axis: _oldAxis, ...rest } = m
      return {
        ...rest,
        ...heading,
        cfg: {
          ...m.cfg,
          ...(target.cfg.edgeId ? { edgeId: target.cfg.edgeId } : {}),
          offset: { x: (b.x0 + b.x1) / 2 - m.x - 0.5 - dx, y: (b.y0 + b.y1) / 2 - m.y - 0.5 - dy },
        },
      }
    }
  }
  if (m.cfg.variant !== 'boarding' && m.cfg.variant !== 'waiting') return m
  let best: PlatformDoorTarget | undefined
  let distance = m.cfg.variant === 'waiting' ? 2.5 : 1.5
  for (const door of platformEdgeDoorways(modules, lines, m.z)) {
    const d = Math.hypot(door.x - originX, door.y - originY)
    if (d < distance) { distance = d; best = door }
  }
  if (!best) return m
  const [dx, dy] = rotateLocal(best.rot, 1, m.cfg.variant === 'waiting' ? WAITING_PSD_SNAP_BACK : 0)
  const heading = splitMarkRot(best.rot)
  const { railOffset: _drop, axis: _oldAxis, ...rest } = m
  return { ...rest, ...heading, cfg: { ...m.cfg, edgeId: best.edgeId, offset: { x: best.x - (m.x + 0.5) - dx, y: best.y - (m.y + 0.5) - dy } } }
}

/** `realignSavedFloorMarks` tolerances, in metres. */
const DOOR_ALIGNED = 0.02
const LEGACY_CADENCE = 0.3

/**
 * Re-align a saved station's floor vinyl onto the screen's current doorways.
 *
 * The authors' demo saves were written by builds that cut their screen openings
 * without the line's `modelScale`, so their boarding strips still sit on the old
 * cadence: about a metre off mid-platform and past the 1.5 m snap radius at the
 * ends. `tools/bake-demo-station.mjs` runs this over the baked document, so a
 * re-load cannot undo the on-screen fix. Only ink that provably still sits on
 * the legacy cadence moves (within {@link LEGACY_CADENCE} of a legacy doorway);
 * ink already on a current doorway, or deliberately placed away from every
 * doorway, is left exactly where the save put it. Waiting lines are then
 * re-snapped behind their boarding strip, since a queue follows the ink.
 *
 * This is a data-curation step for the shipped examples, not a load-time repair:
 * the game still opens a save with the offsets it stored.
 */
export function realignSavedFloorMarks(
  modules: readonly Module[],
  lines: readonly LineDef[],
): { modules: readonly Module[]; boarding: number; waiting: number } {
  type DoorRun = { current: Array<[number, number]>; legacy: Array<[number, number]> }
  const runs = new Map<string, DoorRun>()
  for (const edge of modules) {
    if (edge.type !== 'platform-edge') continue
    const line = lines.find((l) => l.id === edge.cfg.line) ?? lines[0]
    if (!line) continue
    const rail = modules.find((r) => r.id === edge.cfg.from)
    const bed = rail?.type === 'track' ? rail : undefined
    const width = bed?.w ?? edge.w
    const i0 = bed ? rotateLocal(-(bed.rot ?? 0), edge.x - bed.x, edge.y - bed.y)[0] : (width - edge.w) / 2
    const toward = edge.cfg.side === 'right' ? 1 : -1
    const world = (offsets: number[]): Array<[number, number]> => offsets.map((at) => {
      const [ox, oy] = rotateLocal(edge.rot, at - i0 - 0.5, toward * -0.02)
      return [edge.x + 0.5 + ox, edge.y + 0.5 + oy]
    })
    runs.set(edge.id, {
      current: world(doorRunOffsets(line, width)),
      legacy: world(doorRunOffsets({ stock: line.stock, cars: line.cars }, width)),
    })
  }
  const nearest = (doors: ReadonlyArray<[number, number]>, centre: [number, number]): { index: number; distance: number } => {
    let index = -1, distance = Infinity
    doors.forEach((p, i) => {
      const d = Math.hypot(p[0] - centre[0], p[1] - centre[1])
      if (d < distance) { distance = d; index = i }
    })
    return { index, distance }
  }
  const centreOf = (m: Extract<Module, { type: 'floor-mark' }>): [number, number] => {
    const b = floorDecorBounds(m)
    return [(b.x0 + b.x1) / 2, (b.y0 + b.y1) / 2]
  }
  const next = modules.slice()
  let boarding = 0
  modules.forEach((mod, i) => {
    if (mod.type !== 'floor-mark' || mod.cfg.variant !== 'boarding') return
    const edge = mod.cfg.edgeId ? modules.find((m) => m.id === mod.cfg.edgeId) : undefined
    if (!edge || edge.type !== 'platform-edge' || edge.z !== mod.z) return
    const run = runs.get(edge.id)
    if (!run) return
    const centre = centreOf(mod)
    if (nearest(run.current, centre).distance <= DOOR_ALIGNED) return
    const legacy = nearest(run.legacy, centre)
    const target = run.current[legacy.index]
    if (!target || legacy.distance > LEGACY_CADENCE) return
    const toward = edge.cfg.side === 'right' ? 1 : -1
    const rot = ((edge.rot ?? 0) + (toward < 0 ? 2 : 0)) % 4
    const [dx, dy] = rotateLocal(rot, 1, 0)
    next[i] = {
      ...mod,
      rot,
      cfg: { ...mod.cfg, edgeId: edge.id, offset: { x: target[0] - (mod.x + 0.5) - dx, y: target[1] - (mod.y + 0.5) - dy } },
    }
    boarding++
  })
  let waiting = 0
  modules.forEach((mod, i) => {
    if (mod.type !== 'floor-mark' || mod.cfg.variant !== 'waiting') return
    const snapped = snapBoardingMark(mod, next, lines)
    if (snapped === mod) return
    if ((snapped.rot ?? 0) === (mod.rot ?? 0) && JSON.stringify(snapped.cfg) === JSON.stringify(mod.cfg)) return
    next[i] = snapped
    waiting++
  })
  return { modules: boarding + waiting > 0 ? next : modules, boarding, waiting }
}

const tactileIndexes = new WeakMap<readonly Module[], Map<string, Extract<Module, { type: 'tactile' }>[]>>()

export function tactileAt(modules: readonly Module[], x: number, y: number, z: number, variant?: TactileVariant, axis?: number): Module | undefined {
  let index = tactileIndexes.get(modules)
  if (!index) {
    index = new Map()
    for (const module of modules) {
      if (module.type !== 'tactile') continue
      const key = `${module.x},${module.y},${module.z}`
      const entries = index.get(key) ?? []
      entries.push(module); index.set(key, entries)
    }
    tactileIndexes.set(modules, index)
  }
  return index.get(`${x},${y},${z}`)?.find(module =>
    (!variant || module.cfg.variant === variant)
    && (axis === undefined || moduleAxisDegrees(module) === axis))
}

registerDocumentCache((_cells, modules, _liveCells, liveModules) => {
  if (modules !== liveModules) tactileIndexes.delete(modules)
})
