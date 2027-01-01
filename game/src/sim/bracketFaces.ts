import { planTriangleCorner, shapeOf, shapeRectangles, wallShapeBounds, type Cell, type CellShape, type Module } from './types.ts'
import { isPsdEndCover, psdEndCoverRect } from './psdEnds.ts'
import { mapPlanPoint } from './blockAxis.ts'
import { contours } from './blockPlans.ts'

export interface BracketFace {
  x: number
  y: number
  turn: number
  lift: number
}

export interface WallFaceSpec {
  halfW: number
  depth: number
  z0: number
  z1: number
  widthCells?: number
  narrowAllowed?: boolean
}

type Point = [number, number]
type Edge = [Point, Point]
const HALF_PLATE = 0.08
const HALF_HEIGHT = 0.20
const CENTRE = 0.75
const EPS = 1e-7

function rect(x0: number, y0: number, x1: number, y1: number): Point[] {
  return [[x0, y0], [x1, y0], [x1, y1], [x0, y1]]
}

function edges(poly: Point[]): Edge[] {
  return poly.map((p, i) => [p, poly[(i + 1) % poly.length]!])
}

function wedgeRect(side: string, depth: number): Point[] {
  switch (side) {
    case 'n': return rect(0, 1 - depth, 1, 1)
    case 's': return rect(0, 0, 1, depth)
    case 'e': return rect(1 - depth, 0, 1, 1)
    default: return rect(0, 0, depth, 1)
  }
}

function sections(shape: CellShape | null, low: number, high: number): Point[][] {
  if (shape?.kind !== 'triangle') return shapeRectangles(shape).map(r => rect(r.x0, r.y0, r.x1, r.y1))
  if (shape.triangle !== 'plan') {
    const depth = shape.triangle === 'upper' ? 1 - low : high
    return [wedgeRect(shape.side, depth)]
  }
  const [x, y] = planTriangleCorner(shape.side)
  const a: Point = [x, y], b: Point = [1 - x, y], c: Point = [x, 1 - y]
  return [x === y ? [a, b, c] : [a, c, b]]
}

function faces(shape: CellShape): Edge[] {
  if (shape.kind === 'triangle') return edges(sections(shape, 0, 1)[0]!)
  if (shape.kind !== 'cuts') {
    const r = wallShapeBounds(shape)!
    return edges(rect(r.x0, r.y0, r.x1, r.y1))
  }
  const parts = shapeRectangles(shape)
  return parts.flatMap(r => edges(rect(r.x0, r.y0, r.x1, r.y1)).flatMap(([a, b]) => {
    const dx = b[0] - a[0], dy = b[1] - a[1]
    const count = Math.round(2 * Math.hypot(dx, dy))
    return Array.from({ length: count }, (_, i) => {
      const step = (t: number): Point => [a[0] + dx * t / count, a[1] + dy * t / count]
      return [step(i), step(i + 1)] as Edge
    }).filter(([p, q]) => {
      const x = (p[0] + q[0]) / 2 + dy * EPS, y = (p[1] + q[1]) / 2 - dx * EPS
      return !parts.some(r => x > r.x0 && x < r.x1 && y > r.y0 && y < r.y1)
    })
  }))
}

function flatToPoints(path: readonly number[]): Point[] {
  const out: Point[] = []
  for (let i = 0; i < path.length; i += 2) out.push([path[i]!, path[i + 1]!])
  return out
}

function pointInConvex(px: number, py: number, poly: Point[]): boolean {
  for (let i = 0; i < poly.length; i++) {
    const [ax, ay] = poly[i]!, [bx, by] = poly[(i + 1) % poly.length]!
    if ((bx - ax) * (py - ay) - (by - ay) * (px - ax) < -EPS) return false
  }
  return true
}

function cellSections(cell: Cell, low: number, high: number): Point[][] {
  const shape = shapeOf(cell)
  if (!cell.plan) return sections(shape, low, high)
  if (!cell.patches && shape?.kind === 'triangle' && shape.triangle !== 'plan') {
    const depth = shape.triangle === 'upper' ? 1 - low : high
    return [wedgeRect(shape.side, depth).map(([u, v]) => mapPlanPoint(cell.plan!, u, v))]
  }
  return contours(cell).filter(p => p.length >= 6).map(flatToPoints)
}

function cellSupportSections(cell: Cell, low: number, high: number): Point[][] {
  const shape = shapeOf(cell)
  if (!cell.plan) return solidSupportSections(shape, low, high)
  if (!cell.patches && shape?.kind === 'triangle' && shape.triangle !== 'plan') {
    const depth = shape.triangle === 'upper' ? 1 - high : low
    return depth > EPS ? [wedgeRect(shape.side, depth).map(([u, v]) => mapPlanPoint(cell.plan!, u, v))] : []
  }
  return contours(cell).filter(p => p.length >= 6).map(flatToPoints)
}

function cellFaces(cell: Cell): Edge[] {
  const shape = shapeOf(cell)
  if (!cell.plan) return shape ? faces(shape) : []
  const polys = cellSections(cell, 0, 1)
  if (polys.length === 1) return edges(polys[0]!)
  const out: Edge[] = []
  for (let pi = 0; pi < polys.length; pi++) {
    for (const [a, b] of edges(polys[pi]!)) {
      const dx = b[0] - a[0], dy = b[1] - a[1], len = Math.hypot(dx, dy)
      if (len < EPS) continue
      const mx = (a[0] + b[0]) / 2 + (dy / len) * 1e-4
      const my = (a[1] + b[1]) / 2 - (dx / len) * 1e-4
      if (!polys.some((other, oi) => oi !== pi && pointInConvex(mx, my, other))) out.push([a, b])
    }
  }
  return out
}

function fitEdge(shape: CellShape | null, edge: Edge, x: number, y: number, snap = false, plan?: readonly number[]) {
  const [a, b] = edge
  const len = Math.hypot(b[0] - a[0], b[1] - a[1])
  if (len < EPS) return null
  const tx = (b[0] - a[0]) / len, ty = (b[1] - a[1]) / len
  const normalX = ty, normalY = -tx
  const target = (x - a[0]) * tx + (y - a[1]) * ty
  const nearest = Math.max(0, Math.min(len, target))
  let lo = HALF_PLATE, hi = len - HALF_PLATE, lift = 0
  if (shape && shape.kind === 'triangle' && shape.triangle !== 'plan') {
    const tall = (p: Point) => {
      if (!plan) return shape.side === 'n' ? p[1] : shape.side === 's' ? 1 - p[1] : shape.side === 'e' ? p[0] : 1 - p[0]
      const ux = plan[2] - plan[0], uy = plan[3] - plan[1], uLen = Math.hypot(ux, uy) || 1
      const c = ux / uLen, s = uy / uLen
      const rx = p[0] - plan[0], ry = p[1] - plan[1]
      const u = rx * c + ry * s, v = -rx * s + ry * c
      return shape.side === 'n' ? v : shape.side === 's' ? 1 - v : shape.side === 'e' ? u : 1 - u
    }
    const start = tall(a), end = tall(b)
    if (start <= EPS && end <= EPS) return null
    if (Math.abs(start - end) > EPS) {
      if (shape.triangle === 'upper') lift = -0.12
      const depth = shape.triangle === 'upper' ? 1 - (CENTRE + lift + HALF_HEIGHT) : CENTRE - HALF_HEIGHT
      if (start > end) hi = Math.min(hi, depth - HALF_PLATE)
      else lo = Math.max(lo, len - depth + HALF_PLATE)
    }
  }
  if (lo > hi + EPS) return null
  const at = snap ? (lo + hi) / 2 : Math.max(lo, Math.min(hi, target))
  const pose = { x: a[0] + tx * at, y: a[1] + ty * at, turn: Math.atan2(-normalX, normalY) / (Math.PI / 2), lift }
  return { pose, distance: Math.hypot(x - a[0] - tx * nearest, y - a[1] - ty * nearest), normalX, normalY }
}

export function snapBracketFace(cell: Cell, point: readonly [number, number, number], dx: number, dy: number): BracketFace | null {
  const shape = shapeOf(cell)
  if (!shape && !cell.plan) return null
  if (!dx && !dy && (!shape || shape.kind !== 'triangle' || shape.triangle === 'plan' || point[2] <= cell.z + EPS || point[2] >= cell.z + 1 - EPS)) return null
  let best: ReturnType<typeof fitEdge> = null
  let score = Infinity
  for (const edge of cellFaces(cell)) {
    const candidate = fitEdge(shape, edge, point[0] - cell.x, point[1] - cell.y, true, cell.plan)
    if (!candidate) continue
    const rank = candidate.distance - EPS * (candidate.normalX * dx + candidate.normalY * dy)
    if (rank < score) { best = candidate; score = rank }
  }
  return best?.pose ?? null
}

function fitRectEdge(edge: Edge, x: number, y: number, snap = false) {
  const [a, b] = edge
  const len = Math.hypot(b[0] - a[0], b[1] - a[1])
  if (len < EPS) return null
  const tx = (b[0] - a[0]) / len, ty = (b[1] - a[1]) / len
  const normalX = ty, normalY = -tx
  const target = (x - a[0]) * tx + (y - a[1]) * ty
  const nearest = Math.max(0, Math.min(len, target))
  const lo = HALF_PLATE, hi = len - HALF_PLATE
  if (lo > hi + EPS) return null
  const at = snap ? (lo + hi) / 2 : Math.max(lo, Math.min(hi, target))
  const pose = { x: a[0] + tx * at, y: a[1] + ty * at, turn: Math.atan2(-normalX, normalY) / (Math.PI / 2), lift: 0 }
  return { pose, distance: Math.hypot(x - a[0] - tx * nearest, y - a[1] - ty * nearest), normalX, normalY }
}

export function snapBracketFaceOnRect(
  bx: number, by: number, r: { x0: number; y0: number; x1: number; y1: number },
  point: readonly [number, number, number], dx: number, dy: number,
): BracketFace | null {
  if (!dx && !dy) return null
  let best: ReturnType<typeof fitRectEdge> = null
  let score = Infinity
  for (const edge of edges(rect(r.x0, r.y0, r.x1, r.y1))) {
    const candidate = fitRectEdge(edge, point[0] - bx, point[1] - by, true)
    if (!candidate) continue
    const rank = candidate.distance - EPS * (candidate.normalX * dx + candidate.normalY * dy)
    if (rank < score) { best = candidate; score = rank }
  }
  return best?.pose ?? null
}

export function bracketFaceSupportedOnRect(
  r: { x0: number; y0: number; x1: number; y1: number }, pose: BracketFace,
): boolean {
  return edges(rect(r.x0, r.y0, r.x1, r.y1)).some(edge => {
    const fitted = fitRectEdge(edge, pose.x, pose.y)?.pose
    return fitted !== undefined && Math.hypot(fitted.x - pose.x, fitted.y - pose.y) < EPS &&
      Math.abs(Math.sin((fitted.turn - pose.turn) * Math.PI / 4)) < EPS && fitted.lift === pose.lift
  })
}

export function bracketFaceSupported(cell: Cell, pose: BracketFace): boolean {
  const shape = shapeOf(cell)
  if (!shape && !cell.plan) return false
  return cellFaces(cell).some(edge => {
    const fitted = fitEdge(shape, edge, pose.x, pose.y, false, cell.plan)?.pose
    return fitted !== undefined && Math.hypot(fitted.x - pose.x, fitted.y - pose.y) < 1e-4 &&
      Math.abs(Math.sin((fitted.turn - pose.turn) * Math.PI / 4)) < 1e-4 && Math.abs(fitted.lift - pose.lift) < 1e-4
  })
}

export function wallFacePlan(x: number, y: number, face: BracketFace, halfW: number, depth: number): Point[] {
  const angle = face.turn * Math.PI / 2
  const tx = Math.cos(angle) * halfW, ty = Math.sin(angle) * halfW
  const nx = -Math.sin(angle) * depth, ny = Math.cos(angle) * depth
  const cx = x + face.x, cy = y + face.y
  return [[cx - tx, cy - ty], [cx + tx, cy + ty], [cx + tx + nx, cy + ty + ny], [cx - tx + nx, cy - ty + ny]]
}

export function wallFaceEnvelope(
  x: number, y: number, face: BracketFace, halfW: number, depth: number, z0: number, z1: number,
): { x0: number; y0: number; z0: number; x1: number; y1: number; z1: number } {
  const plan = wallFacePlan(x, y, face, halfW, depth)
  return {
    x0: Math.min(...plan.map(p => p[0])),
    x1: Math.max(...plan.map(p => p[0])),
    y0: Math.min(...plan.map(p => p[1])),
    y1: Math.max(...plan.map(p => p[1])),
    z0: z0 + face.lift,
    z1: z1 + face.lift,
  }
}

export function bracketPlan(x: number, y: number, face: BracketFace, length: number): Point[] {
  return wallFacePlan(x, y, face, HALF_PLATE, length)
}

function solidSupportSections(shape: CellShape | null, low: number, high: number): Point[][] {
  if (shape?.kind !== 'triangle') return shapeRectangles(shape).map(r => rect(r.x0, r.y0, r.x1, r.y1))
  if (shape.triangle !== 'plan') {
    const depth = shape.triangle === 'upper' ? 1 - high : low
    return depth > EPS ? [wedgeRect(shape.side, depth)] : []
  }
  const [x, y] = planTriangleCorner(shape.side)
  const a: Point = [x, y], b: Point = [1 - x, y], c: Point = [x, 1 - y]
  return [x === y ? [a, b, c] : [a, c, b]]
}

function coplanarIntervals(
  cells: readonly Cell[], cx: number, cy: number,
  tx: number, ty: number, nx: number, ny: number,
  cz: number, low: number, high: number, reach: number,
  modules: readonly Module[] = [],
): Array<[number, number]> {
  const pad = reach + 3.05
  const minX = Math.floor(cx - pad), maxX = Math.floor(cx + pad)
  const minY = Math.floor(cy - pad), maxY = Math.floor(cy + pad)
  const raw: Array<[number, number]> = []
  const collectPoly = (ox: number, oy: number, poly: Point[]) => {
    for (const [a, b] of edges(poly)) {
      const edx = b[0] - a[0], edy = b[1] - a[1]
      const elen = Math.hypot(edx, edy)
      if (elen < EPS) continue
      const enx = edy / elen, eny = -edx / elen
      if (enx * nx + eny * ny < 1 - 1e-4) continue
      const ax = ox + a[0], ay = oy + a[1]
      if (Math.abs((ax - cx) * nx + (ay - cy) * ny) > 1e-3) continue
      const s0 = (ax - cx) * tx + (ay - cy) * ty
      const s1 = (ox + b[0] - cx) * tx + (oy + b[1] - cy) * ty
      raw.push([Math.min(s0, s1), Math.max(s0, s1)])
    }
  }
  for (const c of cells) {
    if (c.fill !== 'solid' || c.z !== cz || c.x < minX || c.x > maxX || c.y < minY || c.y > maxY) continue
    for (const poly of cellSupportSections(c, low, high)) {
      collectPoly(c.x, c.y, poly)
    }
  }
  for (const m of modules) {
    if (!isPsdEndCover(m) || m.z !== cz || m.x < minX || m.x > maxX || m.y < minY || m.y > maxY) continue
    const r = psdEndCoverRect(m)
    collectPoly(m.x, m.y, rect(r.x0, r.y0, r.x1, r.y1))
  }
  if (!raw.length) return []
  raw.sort((u, v) => u[0] - v[0])
  const merged: Array<[number, number]> = [raw[0]!]
  for (let i = 1; i < raw.length; i++) {
    const cur = raw[i]!
    const prev = merged[merged.length - 1]!
    if (cur[0] <= prev[1] + 1e-4) prev[1] = Math.max(prev[1], cur[1])
    else merged.push([cur[0], cur[1]])
  }
  return merged
}

export function snapWallFaceOnRect(
  cells: readonly Cell[], modules: readonly Module[],
  bx: number, by: number, bz: number,
  r: { x0: number; y0: number; x1: number; y1: number },
  point: readonly [number, number, number], dx: number, dy: number,
  spec: WallFaceSpec,
): BracketFace | null {
  if (!dx && !dy) return null
  const lx = point[0] - bx, ly = point[1] - by
  let bestEdge: Edge | null = null
  let bestScore = Infinity
  for (const edge of edges(rect(r.x0, r.y0, r.x1, r.y1))) {
    const [a, b] = edge
    const len = Math.hypot(b[0] - a[0], b[1] - a[1])
    if (len < EPS) continue
    const tx = (b[0] - a[0]) / len, ty = (b[1] - a[1]) / len
    const nx = ty, ny = -tx
    const nearest = Math.max(0, Math.min(len, (lx - a[0]) * tx + (ly - a[1]) * ty))
    const dist = Math.hypot(lx - a[0] - tx * nearest, ly - a[1] - ty * nearest)
    const rank = dist - EPS * (nx * dx + ny * dy)
    if (rank < bestScore) { bestEdge = edge; bestScore = rank }
  }
  if (!bestEdge) return null
  const [a, b] = bestEdge
  const len = Math.hypot(b[0] - a[0], b[1] - a[1])
  const tx = (b[0] - a[0]) / len, ty = (b[1] - a[1]) / len
  const nx = ty, ny = -tx
  const turn = Math.atan2(-nx, ny) / (Math.PI / 2)
  const lo = spec.halfW, hi = len - spec.halfW
  let at: number
  if (lo <= hi + EPS) {
    at = (lo + hi) / 2
  } else {
    const mid = len / 2
    const midX = bx + a[0] + tx * mid, midY = by + a[1] + ty * mid
    const low = Math.max(0, spec.z0 - bz), high = Math.min(1, spec.z1 - bz)
    const span = high - low > EPS
      ? coplanarIntervals(cells, midX, midY, tx, ty, nx, ny, bz, low, high, spec.halfW + 1, modules)
          .find(([s0, s1]) => s0 <= 1e-4 && s1 >= -1e-4)
      : undefined
    if (span && span[1] - span[0] >= 2 * spec.halfW - 1e-4) {
      const axisAligned = Math.abs(tx) < EPS || Math.abs(ty) < EPS
      const pref = axisAligned && spec.widthCells && spec.widthCells % 2 === 0 ? 0.5 : 0
      const clamped = Math.max(span[0] + spec.halfW, Math.min(span[1] - spec.halfW, pref))
      at = mid + clamped
    } else {
      at = mid
    }
  }
  return { x: a[0] + tx * at, y: a[1] + ty * at, turn, lift: 0 }
}

export function snapWallFace(
  cells: readonly Cell[], cell: Cell,
  point: readonly [number, number, number], dx: number, dy: number,
  spec: WallFaceSpec,
  modules: readonly Module[] = [],
): BracketFace | null {
  const shape = shapeOf(cell)
  if (!shape && !cell.plan) return null
  if (!dx && !dy && (!shape || shape.kind !== 'triangle' || shape.triangle === 'plan' || point[2] <= cell.z + EPS || point[2] >= cell.z + 1 - EPS)) return null
  const lx = point[0] - cell.x, ly = point[1] - cell.y
  let bestEdge: Edge | null = null
  let bestScore = Infinity
  const tallOf = (p: Point): number => {
    if (!shape || shape.kind !== 'triangle' || shape.triangle === 'plan') return 1
    if (!cell.plan) return shape.side === 'n' ? p[1] : shape.side === 's' ? 1 - p[1] : shape.side === 'e' ? p[0] : 1 - p[0]
    const ux = cell.plan[2] - cell.plan[0], uy = cell.plan[3] - cell.plan[1], uLen = Math.hypot(ux, uy) || 1
    const c = ux / uLen, s = uy / uLen
    const rx = p[0] - cell.plan[0], ry = p[1] - cell.plan[1]
    const u = rx * c + ry * s, v = -rx * s + ry * c
    return shape.side === 'n' ? v : shape.side === 's' ? 1 - v : shape.side === 'e' ? u : 1 - u
  }
  for (const edge of cellFaces(cell)) {
    const [a, b] = edge
    const len = Math.hypot(b[0] - a[0], b[1] - a[1])
    if (len < EPS) continue
    if (shape && shape.kind === 'triangle' && shape.triangle !== 'plan') {
      if (tallOf(a) <= EPS && tallOf(b) <= EPS) continue
    }
    const tx = (b[0] - a[0]) / len, ty = (b[1] - a[1]) / len
    const nx = ty, ny = -tx
    const nearest = Math.max(0, Math.min(len, (lx - a[0]) * tx + (ly - a[1]) * ty))
    const dist = Math.hypot(lx - a[0] - tx * nearest, ly - a[1] - ty * nearest)
    const rank = dist - EPS * (nx * dx + ny * dy)
    if (rank < bestScore) { bestEdge = edge; bestScore = rank }
  }
  if (!bestEdge) return null
  const [a, b] = bestEdge
  const len = Math.hypot(b[0] - a[0], b[1] - a[1])
  const tx = (b[0] - a[0]) / len, ty = (b[1] - a[1]) / len
  const nx = ty, ny = -tx
  const turn = Math.atan2(-nx, ny) / (Math.PI / 2)
  let lo = spec.halfW, hi = len - spec.halfW, lift = 0
  if (shape && shape.kind === 'triangle' && shape.triangle !== 'plan') {
    const start = tallOf(a), end = tallOf(b)
    if (Math.abs(start - end) > EPS) {
      const bandLo = Math.max(0, spec.z0 - cell.z)
      const bandHi = Math.min(1, spec.z1 - cell.z)
      if (shape.triangle === 'upper' && bandLo >= 0.12 && 1 - bandHi < 2 * spec.halfW) lift = -0.12
      const depth = shape.triangle === 'upper' ? 1 - (bandHi + lift) : bandLo
      if (start > end) hi = Math.min(hi, depth - spec.halfW)
      else lo = Math.max(lo, len - depth + spec.halfW)
    }
  }
  let at: number
  if (lo <= hi + EPS) {
    at = (lo + hi) / 2
  } else {
    const mid = len / 2
    const midX = cell.x + a[0] + tx * mid, midY = cell.y + a[1] + ty * mid
    const low = Math.max(0, spec.z0 + lift - cell.z), high = Math.min(1, spec.z1 + lift - cell.z)
    const span = high - low > EPS
      ? coplanarIntervals(cells, midX, midY, tx, ty, nx, ny, cell.z, low, high, spec.halfW + 1, modules)
          .find(([s0, s1]) => s0 <= 1e-4 && s1 >= -1e-4)
      : undefined
    if (span && span[1] - span[0] >= 2 * spec.halfW - 1e-4) {
      const axisAligned = Math.abs(tx) < EPS || Math.abs(ty) < EPS || !!cell.plan
      const pref = axisAligned && spec.widthCells && spec.widthCells % 2 === 0 ? 0.5 : 0
      const clamped = Math.max(span[0] + spec.halfW, Math.min(span[1] - spec.halfW, pref))
      at = mid + clamped
    } else {
      at = mid
    }
  }
  return { x: a[0] + tx * at, y: a[1] + ty * at, turn, lift }
}

export function wallFaceSupported(
  cells: readonly Cell[], x: number, y: number, face: BracketFace, spec: WallFaceSpec,
  modules: readonly Module[] = [],
): boolean {
  const angle = face.turn * Math.PI / 2
  const tx = Math.cos(angle), ty = Math.sin(angle)
  const nx = -Math.sin(angle), ny = Math.cos(angle)
  const cx = x + face.x, cy = y + face.y
  const z0 = spec.z0 + face.lift, z1 = spec.z1 + face.lift
  if (z1 - z0 < EPS) return false
  const firstCourse = Math.floor(z0 + EPS)
  const lastCourse = Math.ceil(z1 - EPS) - 1
  for (let cz = firstCourse; cz <= lastCourse; cz++) {
    const low = Math.max(0, z0 - cz), high = Math.min(1, z1 - cz)
    if (high - low < EPS) continue
    const intervals = coplanarIntervals(cells, cx, cy, tx, ty, nx, ny, cz, low, high, spec.halfW, modules)
    const covering = intervals.find(([s0, s1]) => s0 <= -spec.halfW + 1e-4 && s1 >= spec.halfW - 1e-4)
    if (!covering) return false
    if (covering[1] - covering[0] < 1 - 1e-4 && !spec.narrowAllowed) return false
  }
  return true
}

export function bracketIntersectsCell(plan: Point[], z0: number, z1: number, cell: Cell): boolean {
  const low = Math.max(0, z0 - cell.z), high = Math.min(1, z1 - cell.z)
  if (high - low < EPS) return false
  const local = plan.map(([x, y]): Point => [x - cell.x, y - cell.y])
  return cellSections(cell, low, high).some(shape => ![...edges(local), ...edges(shape)].some(([a, b]) => {
    const project = ([x, y]: Point) => (b[1] - a[1]) * x - (b[0] - a[0]) * y
    const p = local.map(project), q = shape.map(project)
    return Math.max(...p) <= Math.min(...q) + EPS || Math.max(...q) <= Math.min(...p) + EPS
  }))
}
