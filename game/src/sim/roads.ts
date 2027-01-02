import { ROAD_LANE_WIDTH } from './constants.ts'
import { msg } from './i18n.ts'
// Road surfaces and ambient traffic extend the street plane (§4.1, §9.5).
import type { Module, StationData } from './types.ts'
export type Road = Extract<Module, { type: 'road' }>
export const ROADSIDE_KINDS = ['none', 'bike-lane', 'parking'] as const
export type RoadsideKind = typeof ROADSIDE_KINDS[number]
/** Width in metres of each curbside non-motorized lane or parallel roadside parking strip. */
export const ROADSIDE_SHOULDER_WIDTH = 2
export function roadsideOf(value?: string): RoadsideKind {
  return value === 'bike-lane' || value === 'parking' ? value : 'none'
}
export function nextRoadside(current?: string): RoadsideKind {
  const idx = ROADSIDE_KINDS.indexOf(roadsideOf(current))
  return ROADSIDE_KINDS[(idx + 1) % ROADSIDE_KINDS.length]!
}
export function roadsideLabel(kind?: string): string {
  const k = roadsideOf(kind)
  return k === 'bike-lane' ? msg('road_roadside_bike_lane') : k === 'parking' ? msg('road_roadside_parking') : msg('road_roadside_none')
}
export function roadTotalWidth(carriageWidth: number, roadside?: RoadsideKind): number {
  return carriageWidth + (roadsideOf(roadside) === 'none' ? 0 : ROADSIDE_SHOULDER_WIDTH * 2)
}
export const ROAD_WIDTH_TICKS = [1, 2, 3, 4] as const
export type RoadWidthTick = (typeof ROAD_WIDTH_TICKS)[number]
/** Allowed metre widths across the 4 width ticks: 1 tick = 1 lane per direction. */
export function roadWidthsFor(direction: Road['cfg']['direction']): readonly [number, number, number, number] {
  return direction === 'two-way' ? [6, 12, 18, 24] : [3, 6, 9, 12]
}
/** Map a physical road width in metres + direction to its 0..3 width-tile tick index. */
export function roadWidthTickIndex(widthMeters: number, direction: Road['cfg']['direction']): number {
  if (!Number.isFinite(widthMeters)) return 0
  const perTick = ROAD_LANE_WIDTH * (direction === 'two-way' ? 2 : 1)
  return Math.max(0, Math.min(3, Math.round(widthMeters / perTick) - 1))
}
export function roadRoundCoord(value: number): number {
  const r = Math.round(value * 1000) / 1000
  return r === 0 ? 0 : r
}

export interface RoadFrame {
  /** True iff this road is a legacy axis-aligned 0°/90° rectangle. */
  aligned: boolean
  /** Legacy acrossX (for aligned roads: true = N-S along +Y, false = E-W along +X). */
  acrossX: boolean
  /** Unit vector along road length (+along). */
  alongX: number
  alongY: number
  /** Unit vector across road width (+across, from 0 to width). */
  acrossVecX: number
  acrossVecY: number
  /** World XY origin at local (across = 0, along = 0). */
  originX: number
  originY: number
  /** Total road width (across) and full length (along, including end caps) in metres. */
  width: number
  length: number
  /** Heading angle of +along in radians (CCW from +X). */
  angle: number
  /** +1 if +across is driver's right when travelling +along, -1 if +across is driver's left. */
  rightSign: 1 | -1
  /** Authored centerline endpoints in world XY. */
  from: [number, number]
  to: [number, number]
  /** Local `along` coordinates of `from` and `to`. */
  fromAlong: number
  toAlong: number
}

function validRoadPos(p: unknown): p is [number, number] {
  return Array.isArray(p) && p.length === 2 && Number.isFinite(p[0]) && Number.isFinite(p[1])
}

/** True when a road is oriented at a non-cardinal angle (neither strictly 0° nor 90°). */
export function isRoadAngled(road: Road): boolean {
  const from = road.cfg?.from
  const to = road.cfg?.to
  if (validRoadPos(from) && validRoadPos(to)) {
    const dx = Math.abs(to[0] - from[0])
    const dy = Math.abs(to[1] - from[1])
    if (dx > 1e-6 && dy > 1e-6) return true
    if (dx <= 1e-6 && dy <= 1e-6) {
      if (typeof road.cfg?.angle === 'number' && Number.isFinite(road.cfg.angle)) {
        const mod90 = ((road.cfg.angle % 90) + 90) % 90
        if (mod90 > 1e-4 && mod90 < 90 - 1e-4) return true
      }
      if (road.axis && ((road.axis % 90) + 90) % 90 !== 0) return true
    }
    return false
  }
  if (typeof road.cfg?.angle === 'number' && Number.isFinite(road.cfg.angle)) {
    const mod90 = ((road.cfg.angle % 90) + 90) % 90
    if (mod90 > 1e-4 && mod90 < 90 - 1e-4) return true
  }
  return Boolean(road.axis && ((road.axis % 90) + 90) % 90 !== 0)
}

/** Full 2D oriented frame of a road record; exact fast-path for legacy 0°/90° roads. */
export function roadFrame(road: Road): RoadFrame {
  if (!isRoadAngled(road)) {
    const acrossX = (road.rot ?? 0) % 2 === 0
    const width = acrossX ? road.w : road.d
    const length = acrossX ? road.d : road.w
    const inset = Math.min(width / 2, length / 2)
    const hasEnds = validRoadPos(road.cfg?.from) && validRoadPos(road.cfg?.to) &&
      (Math.abs(road.cfg.from[0] - road.cfg.to[0]) <= 1e-6 || Math.abs(road.cfg.from[1] - road.cfg.to[1]) <= 1e-6)
    const from: [number, number] = hasEnds
      ? [road.cfg.from![0], road.cfg.from![1]]
      : (acrossX ? [road.x + width / 2, road.y + inset] : [road.x + inset, road.y + width / 2])
    const to: [number, number] = hasEnds
      ? [road.cfg.to![0], road.cfg.to![1]]
      : (acrossX ? [road.x + width / 2, road.y + length - inset] : [road.x + length - inset, road.y + width / 2])
    const fromAlong = acrossX ? from[1] - road.y : from[0] - road.x
    const toAlong = acrossX ? to[1] - road.y : to[0] - road.x
    return {
      aligned: true,
      acrossX,
      alongX: acrossX ? 0 : 1,
      alongY: acrossX ? 1 : 0,
      acrossVecX: acrossX ? 1 : 0,
      acrossVecY: acrossX ? 0 : 1,
      originX: road.x,
      originY: road.y,
      width,
      length,
      angle: acrossX ? Math.PI / 2 : 0,
      rightSign: acrossX ? 1 : -1,
      from,
      to,
      fromAlong,
      toAlong,
    }
  }
  const hasEnds = validRoadPos(road.cfg?.from) && validRoadPos(road.cfg?.to)
  const from: [number, number] = hasEnds
    ? [road.cfg.from![0], road.cfg.from![1]]
    : [road.x + road.w / 2, road.y + road.d / 2]
  const to: [number, number] = hasEnds
    ? [road.cfg.to![0], road.cfg.to![1]]
    : [from[0], from[1]]
  const dx = to[0] - from[0]
  const dy = to[1] - from[1]
  const centerLen = Math.hypot(dx, dy)
  const width = typeof road.cfg?.width === 'number' && Number.isFinite(road.cfg.width) && road.cfg.width > 0
    ? road.cfg.width
    : Math.max(1, Math.min(road.w, road.d))
  let alongX: number
  let alongY: number
  let angle: number
  if (centerLen > 1e-6) {
    alongX = dx / centerLen
    alongY = dy / centerLen
    angle = Math.atan2(alongY, alongX)
  } else {
    const deg = typeof road.cfg?.angle === 'number' && Number.isFinite(road.cfg.angle)
      ? road.cfg.angle
      : (road.axis ?? 0) + ((road.rot ?? 0) % 2 === 0 ? 90 : 0)
    angle = (deg * Math.PI) / 180
    alongX = Math.cos(angle)
    alongY = Math.sin(angle)
  }
  // Right-hand across vector: 90° clockwise from +along (driver's right when moving +along).
  const acrossVecX = alongY
  const acrossVecY = -alongX
  const half = width / 2
  const length = centerLen + width
  const originX = from[0] - alongX * half - acrossVecX * half
  const originY = from[1] - alongY * half - acrossVecY * half
  return {
    aligned: false,
    acrossX: Math.abs(alongY) >= Math.abs(alongX),
    alongX,
    alongY,
    acrossVecX,
    acrossVecY,
    originX,
    originY,
    width,
    length,
    angle,
    rightSign: 1,
    from,
    to,
    fromAlong: half,
    toAlong: half + centerLen,
  }
}

export function roadLocalCoords(frame: RoadFrame, wx: number, wy: number): [number, number] {
  if (frame.aligned) {
    return frame.acrossX ? [wx - frame.originX, wy - frame.originY] : [wy - frame.originY, wx - frame.originX]
  }
  const rx = wx - frame.originX
  const ry = wy - frame.originY
  return [rx * frame.acrossVecX + ry * frame.acrossVecY, rx * frame.alongX + ry * frame.alongY]
}

/** Counter-clockwise 4 world corners of a road's oriented rectangle, optionally trimmed/padded. */
export function roadCorners(
  road: Road,
  loAlong?: number,
  hiAlong?: number,
  padAcross = 0,
): Array<[number, number]> {
  const f = roadFrame(road)
  const a0 = -padAcross
  const a1 = f.width + padAcross
  const l0 = loAlong ?? 0
  const l1 = hiAlong ?? f.length
  const pt = (ac: number, al: number): [number, number] => [
    f.originX + f.acrossVecX * ac + f.alongX * al,
    f.originY + f.acrossVecY * ac + f.alongY * al,
  ]
  const p0 = pt(a0, l0)
  const p1 = pt(a1, l0)
  const p2 = pt(a1, l1)
  const p3 = pt(a0, l1)
  // Ensure CCW winding in world XY (+Z up): cross(p1 - p0, p2 - p0) > 0.
  const cross = (p1[0] - p0[0]) * (p2[1] - p0[1]) - (p1[1] - p0[1]) * (p2[0] - p0[0])
  return cross >= 0 ? [p0, p1, p2, p3] : [p0, p3, p2, p1]
}

/** Sutherland-Hodgman 2D intersection of two CCW convex polygons. */
export function roadClipConvexPolygon(
  subject: readonly (readonly [number, number])[],
  clip: readonly (readonly [number, number])[],
): Array<[number, number]> {
  let output: Array<[number, number]> = subject.map(p => [p[0], p[1]])
  if (output.length < 3 || clip.length < 3) return []
  for (let i = 0; i < clip.length; i++) {
    const a = clip[i]!
    const b = clip[(i + 1) % clip.length]!
    const ex = b[0] - a[0], ey = b[1] - a[1]
    const input = output
    output = []
    if (!input.length) break
    let s = input[input.length - 1]!
    const inside = (p: readonly [number, number]) => ex * (p[1] - a[1]) - ey * (p[0] - a[0]) >= -1e-7
    let sIn = inside(s)
    for (const e of input) {
      const eIn = inside(e)
      const intersect = (): [number, number] => {
        const dx = e[0] - s[0], dy = e[1] - s[1]
        const denom = ex * dy - ey * dx
        if (Math.abs(denom) < 1e-12) return [e[0], e[1]]
        const t = (ex * (a[1] - s[1]) - ey * (a[0] - s[0])) / denom
        return [s[0] + t * dx, s[1] + t * dy]
      }
      if (eIn) {
        if (!sIn) output.push(intersect())
        output.push([e[0], e[1]])
      } else if (sIn) {
        output.push(intersect())
      }
      s = e
      sIn = eIn
    }
  }
  return output
}

/** Clip directed segment (x0,y0)->(x1,y1) against a CCW convex polygon; returns [tEnter, tExit] in [0,1] or null. */
export function roadClipSegmentToPolygon(
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  poly: readonly (readonly [number, number])[],
): [number, number] | null {
  if (poly.length < 3) return null
  const dx = x1 - x0, dy = y1 - y0
  let tEnter = 0, tExit = 1
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i]!
    const b = poly[(i + 1) % poly.length]!
    // Outward normal of CCW edge a -> b is (ey, -ex).
    const nx = b[1] - a[1], ny = -(b[0] - a[0])
    const num = nx * (a[0] - x0) + ny * (a[1] - y0)
    const den = nx * dx + ny * dy
    if (Math.abs(den) < 1e-12) {
      if (num < -1e-7) return null
    } else {
      const t = num / den
      if (den > 0) {
        tExit = Math.min(tExit, t)
      } else {
        tEnter = Math.max(tEnter, t)
      }
      if (tEnter > tExit + 1e-9) return null
    }
  }
  return tExit > tEnter + 1e-7 ? [tEnter, tExit] : null
}

/** True when two road OBBs intersect with positive area (or touch within `eps`). */
export function roadPolygonsOverlap(a: Road, b: Road, padA = 0, padB = 0): boolean {
  const polyA = roadCorners(a, -padA, roadFrame(a).length + padA, padA)
  const polyB = roadCorners(b, -padB, roadFrame(b).length + padB, padB)
  const inter = roadClipConvexPolygon(polyA, polyB)
  if (inter.length < 3) return false
  let area = 0
  for (let i = 0; i < inter.length; i++) {
    const p = inter[i]!, q = inter[(i + 1) % inter.length]!
    area += p[0] * q[1] - q[0] * p[1]
  }
  return Math.abs(area) * 0.5 > 1e-4
}

export function roadLayout(road: Road) {
  const frame = roadFrame(road)
  const { aligned, acrossX, width, length } = frame
  const roadside = roadsideOf(road.cfg.roadside)
  const shoulder = roadside !== 'none' && width >= (road.cfg.direction === 'two-way' ? ROAD_LANE_WIDTH * 2 : ROAD_LANE_WIDTH) + ROADSIDE_SHOULDER_WIDTH * 2
    ? ROADSIDE_SHOULDER_WIDTH
    : 0
  const carriageWidth = width - shoulder * 2
  const lanes = road.cfg.direction === 'two-way' ? Math.floor(carriageWidth / (ROAD_LANE_WIDTH * 2)) * 2 : Math.floor(carriageWidth / ROAD_LANE_WIDTH)
  return {
    aligned,
    acrossX,
    width,
    length,
    lanes,
    laneWidth: carriageWidth / Math.max(1, lanes),
    roadside,
    shoulder,
    carriageWidth,
    carriageStart: shoulder,
    carriageEnd: width - shoulder,
  }
}

export function roadPoint(r: Road, across: number, along: number): [number, number] {
  const f = roadFrame(r)
  if (f.aligned) return f.acrossX ? [r.x + across, r.y + along] : [r.x + along, r.y + across]
  return [
    f.originX + f.acrossVecX * across + f.alongX * along,
    f.originY + f.acrossVecY * across + f.alongY * along,
  ]
}

/** Clip a local-along line segment of road `r` against an oriented slab of `other`. */
function clipLineToRoadSlab(
  rFrame: RoadFrame,
  across: number,
  otherFrame: RoadFrame,
  otherLo: number,
  otherHi: number,
  marginAcross: number,
  marginAlong: number,
): [number, number] | null {
  const p0x = rFrame.originX + rFrame.acrossVecX * across
  const p0y = rFrame.originY + rFrame.acrossVecY * across
  const p1x = p0x + rFrame.alongX * rFrame.length
  const p1y = p0y + rFrame.alongY * rFrame.length
  const [u0, v0] = roadLocalCoords(otherFrame, p0x, p0y)
  const [u1, v1] = roadLocalCoords(otherFrame, p1x, p1y)
  let tEnter = 0, tExit = 1
  const slabs: ReadonlyArray<[number, number, number, number]> = [
    [u0, u1, -marginAcross, otherFrame.width + marginAcross],
    [v0, v1, otherLo - marginAlong, otherHi + marginAlong],
  ]
  for (const [s, e, lo, hi] of slabs) {
    const d = e - s
    if (Math.abs(d) < 1e-12) {
      if (s < lo || s > hi) return null
    } else {
      const a = (lo - s) / d, b = (hi - s) / d
      tEnter = Math.max(tEnter, Math.min(a, b))
      tExit = Math.min(tExit, Math.max(a, b))
    }
  }
  if (tExit <= tEnter + 1e-7) return null
  return [tEnter * rFrame.length, tExit * rFrame.length]
}

/**
 * Determine whether an endpoint (`from` or `to`) of road `r` connects at a non-collinear
 * angle to another road in `modules` (at least one angled road involved). Used to trim
 * overhanging square caps at angled bends and multi-angle junctions.
 */
export function roadTrimBounds(
  r: Road,
  modules: readonly Module[],
): { lo: number; hi: number; trimFrom: boolean; trimTo: boolean } {
  const f = roadFrame(r)
  let trimFrom = false
  let trimTo = false
  const fMin = Math.min(f.fromAlong, f.toAlong)
  const fMax = Math.max(f.fromAlong, f.toAlong)
  const fromIsMin = f.fromAlong <= f.toAlong
  const nearPt = (a: readonly [number, number], b: readonly [number, number]) =>
    Math.hypot(a[0] - b[0], a[1] - b[1]) < 0.05
  for (const other of modules) {
    if (other.type !== 'road' || other.id === r.id || other.z !== r.z) continue
    const of = roadFrame(other)
    if (f.aligned && of.aligned) continue
    const cross = Math.abs(f.alongX * of.alongY - f.alongY * of.alongX)
    if (cross <= 0.03) {
      // Collinear unequal-width connection involving an angled road trims at the shared node
      // so smooth width-taper joints can connect the narrower and wider curbs cleanly.
      if (Math.abs(f.width - of.width) <= 0.05) continue
      if (nearPt(f.from, of.from) || nearPt(f.from, of.to)) trimFrom = true
      if (nearPt(f.to, of.from) || nearPt(f.to, of.to)) trimTo = true
      continue
    }
    const touchesPoint = (pt: readonly [number, number]): boolean => {
      if (nearPt(pt, of.from) || nearPt(pt, of.to)) return true
      // Also true when `pt` lands on the interior of `other`'s centerline (T-junction).
      const [u, v] = roadLocalCoords(of, pt[0], pt[1])
      const oMin = Math.min(of.fromAlong, of.toAlong)
      const oMax = Math.max(of.fromAlong, of.toAlong)
      return Math.abs(u - of.width * 0.5) < 0.15 && v >= oMin - 0.05 && v <= oMax + 0.05
    }
    if (touchesPoint(f.from)) trimFrom = true
    if (touchesPoint(f.to)) trimTo = true
  }
  const lo = (fromIsMin ? trimFrom : trimTo) ? fMin : 0
  const hi = (fromIsMin ? trimTo : trimFrom) ? fMax : f.length
  return { lo, hi, trimFrom, trimTo }
}

/** Clip ink against every overlapping road at the same elevation, including angled bends & T junctions. */
export function roadInkIntervals(
  r: Road,
  modules: readonly Module[],
  across: number,
  junctionMargin = 0,
  trimLo?: number,
  trimHi?: number,
): Array<[number, number]> {
  const f = roadFrame(r)
  const startLo = trimLo ?? 0
  const endHi = trimHi ?? f.length
  let spans: Array<[number, number]> = endHi > startLo + 1e-6 ? [[startLo, endHi]] : []
  if (!spans.length) return spans
  for (const other of modules) {
    if (other.type !== 'road' || other.id === r.id || other.z !== r.z) continue
    const of = roadFrame(other)
    if (f.aligned && of.aligned && trimLo === undefined && trimHi === undefined) {
      // Exact legacy fast path for pure 0°/90° road pairs.
      if (of.acrossX === f.acrossX && (f.acrossX ? other.x === r.x && other.w === r.w : other.y === r.y && other.d === r.d) && other.id > r.id) continue
      const cross = (f.acrossX ? r.x : r.y) + across
      const cross0 = f.acrossX ? other.x : other.y
      const cross1 = cross0 + (f.acrossX ? other.w : other.d)
      if (cross < cross0 || cross > cross1) continue
      const margin = of.acrossX !== f.acrossX ? junctionMargin : 0
      const lo = (f.acrossX ? other.y - r.y : other.x - r.x) - margin
      const hi = lo + (f.acrossX ? other.d : other.w) + margin * 2
      spans = spans.flatMap(([a, b]) => hi <= a || lo >= b ? [[a, b] as [number, number]] : [
        ...(a < lo ? [[a, lo] as [number, number]] : []),
        ...(hi < b ? [[hi, b] as [number, number]] : []),
      ])
      continue
    }
    const crossSin = Math.abs(f.alongX * of.alongY - f.alongY * of.alongX)
    const collinear = crossSin <= 0.03
    if (collinear) {
      // Shared collinear cap: keep continuous ink owned by the earlier road ID.
      const [uMid] = roadLocalCoords(of, f.from[0], f.from[1])
      if (Math.abs(uMid - of.width * 0.5) < 0.05 && Math.abs(f.width - of.width) < 0.05 && other.id > r.id) continue
    }
    const otherTrim = roadTrimBounds(other, modules)
    const margin = !collinear ? junctionMargin : 0
    // Pad along r's direction by translating junctionMargin into the clipping test.
    const cut = clipLineToRoadSlab(f, across, of, otherTrim.lo, otherTrim.hi, 0, 0)
    if (!cut) continue
    const lo = cut[0] - margin
    const hi = cut[1] + margin
    spans = spans.flatMap(([a, b]) => hi <= a || lo >= b ? [[a, b] as [number, number]] : [
      ...(a < lo ? [[a, lo] as [number, number]] : []),
      ...(hi < b ? [[hi, b] as [number, number]] : []),
    ])
  }
  return spans
}

/** Integer grid cells overlapped by a road's oriented footprint (tight for angled roads). */
export function roadFootprintCells(r: Road): Array<[number, number]> {
  const f = roadFrame(r)
  if (f.aligned) {
    return Array.from({ length: r.w * r.d }, (_, i) => [r.x + (i % r.w), r.y + Math.floor(i / r.w)] as [number, number])
  }
  const poly = roadCorners(r)
  const out: Array<[number, number]> = []
  for (let x = r.x; x < r.x + r.w; x++) {
    for (let y = r.y; y < r.y + r.d; y++) {
      const cellPoly: Array<[number, number]> = [[x, y], [x + 1, y], [x + 1, y + 1], [x, y + 1]]
      const inter = roadClipConvexPolygon(cellPoly, poly)
      if (inter.length >= 3) {
        let area = 0
        for (let i = 0; i < inter.length; i++) {
          const p = inter[i]!, q = inter[(i + 1) % inter.length]!
          area += p[0] * q[1] - q[0] * p[1]
        }
        if (Math.abs(area) * 0.5 > 1e-3) out.push([x, y])
      }
    }
  }
  return out.length ? out : [[r.x, r.y]]
}

export function roadFromDrag(a: readonly number[], b: readonly number[], rot: number, direction: Road['cfg']['direction'], id: string): Road {
  const w = Math.abs(a[0] - b[0]) + 1, d = Math.abs(a[1] - b[1]) + 1
  return { id, type: 'road', x: Math.min(a[0], b[0]), y: Math.min(a[1], b[1]), z: a[2],
    w: rot % 2 ? d : w, d: rot % 2 ? w : d,
    rot: ((w > d ? 1 : 0) + rot) % 4, cfg: { direction } }
}
/** Stable per-road selection; ambient traffic never consumes the passenger RNG. */
export function roadHash(text: string): number {
  let h = 2166136261
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619)
  // Avalanche before modulo selection: FNV's low bit correlates spawn/type rolls.
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b)
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35)
  return (h ^ (h >>> 16)) >>> 0
}
/** Roads cut pedestrian paths on their own floor only; elevated decks remain independent. */
export function roadContainsPoint(roads: readonly Road[], x: number, y: number, floorZ: number): boolean {
  for (const r of roads) {
    if (r.z !== floorZ) continue
    if (x < r.x || x >= r.x + r.w || y < r.y || y >= r.y + r.d) continue
    const f = roadFrame(r)
    if (f.aligned) return true
    const [across, along] = roadLocalCoords(f, x, y)
    if (across >= 0 && across < f.width && along >= 0 && along < f.length) return true
  }
  return false
}
/** Clip the entire movement segment against each road, so corners and shoves cannot cross it. */
export function roadMoveClear(roads: readonly Road[], x: number, y: number, nx: number, ny: number, floorZ: number): boolean {
  for (const r of roads) {
    if (r.z !== floorZ) continue
    const f = roadFrame(r)
    let enter = 0, exit = 1
    let slabs: ReadonlyArray<[number, number, number, number]>
    if (f.aligned) {
      slabs = [[x, nx, r.x, r.x + r.w], [y, ny, r.y, r.y + r.d]]
    } else {
      const [u0, v0] = roadLocalCoords(f, x, y)
      const [u1, v1] = roadLocalCoords(f, nx, ny)
      slabs = [[u0, u1, 0, f.width], [v0, v1, 0, f.length]]
    }
    for (const [start, end, lo, hi] of slabs) {
      const delta = end - start
      if (Math.abs(delta) < 1e-12) {
        if (start <= lo || start >= hi) { enter = 1; exit = 0; break }
      } else {
        const a = (lo - start) / delta, b = (hi - start) / delta
        enter = Math.max(enter, Math.min(a, b)); exit = Math.min(exit, Math.max(a, b))
      }
    }
    if (enter < exit && exit > 0 && enter < 1) return false
  }
  return true
}

/** Rendering dependencies only: roads still invalidate pedestrian routing. */
export function roadsOnlyChange(before: StationData, after: StationData): boolean {
  if (before.cells.length !== after.cells.length || before.cells.some((c, i) => c !== after.cells[i] && JSON.stringify(c) !== JSON.stringify(after.cells[i]))) return false
  const { cells: _bc, modules: _bm, ...bm } = before, { cells: _ac, modules: _am, ...am } = after
  if (JSON.stringify(bm) !== JSON.stringify(am)) return false
  const next = new Map(after.modules.map(m => [m.id, m]))
  let changed = false
  for (const m of before.modules) {
    const n = next.get(m.id); next.delete(m.id)
    if (m === n || (n && JSON.stringify(m) === JSON.stringify(n))) continue
    if (m.type !== 'road' || (n && n.type !== 'road')) return false
    changed = true
  }
  for (const m of next.values()) { if (m.type !== 'road') return false; changed = true }
  return changed
}
