import { planTriangleCorner, shapeOf, shapeRectangles, wallShapeBounds, type Cell, type CellShape } from './types.ts'

export interface BracketFace {
  x: number
  y: number
  turn: number
  lift: number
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

function fit(shape: CellShape, edge: Edge, x: number, y: number, snap = false) {
  const [a, b] = edge
  const len = Math.hypot(b[0] - a[0], b[1] - a[1])
  const tx = (b[0] - a[0]) / len, ty = (b[1] - a[1]) / len
  const normalX = ty, normalY = -tx
  const target = (x - a[0]) * tx + (y - a[1]) * ty
  const nearest = Math.max(0, Math.min(len, target))
  let lo = HALF_PLATE, hi = len - HALF_PLATE, lift = 0
  if (shape.kind === 'triangle' && shape.triangle !== 'plan') {
    const tall = (p: Point) => shape.side === 'n' ? p[1] : shape.side === 's' ? 1 - p[1] : shape.side === 'e' ? p[0] : 1 - p[0]
    const start = tall(a), end = tall(b)
    if (start === 0 && end === 0) return null
    if (start !== end) {
      // The plate needs its full width even at its highest corner on an upper wedge.
      if (shape.triangle === 'upper') lift = -0.12
      const depth = shape.triangle === 'upper' ? 1 - (CENTRE + lift + HALF_HEIGHT) : CENTRE - HALF_HEIGHT
      if (start > end) hi = Math.min(hi, depth - HALF_PLATE)
      else lo = Math.max(lo, len - depth + HALF_PLATE)
    }
  }
  // A new placement centres the plate in the supported span of the selected face.
  // Support checks also accept off-centre mounts stored by earlier builds.
  const at = snap ? (lo + hi) / 2 : Math.max(lo, Math.min(hi, target))
  const pose = { x: a[0] + tx * at, y: a[1] + ty * at, turn: Math.atan2(-normalX, normalY) / (Math.PI / 2), lift }
  return { pose, distance: Math.hypot(x - a[0] - tx * nearest, y - a[1] - ty * nearest), normalX, normalY }
}

export function snapBracketFace(cell: Cell, point: readonly [number, number, number], dx: number, dy: number): BracketFace | null {
  const shape = shapeOf(cell)
  if (!shape) return null
  if (!dx && !dy && (shape.kind !== 'triangle' || shape.triangle === 'plan' || point[2] <= cell.z + EPS || point[2] >= cell.z + 1 - EPS)) return null
  let best: ReturnType<typeof fit> = null
  let score = Infinity
  for (const edge of faces(shape)) {
    const candidate = fit(shape, edge, point[0] - cell.x, point[1] - cell.y, true)
    if (!candidate) continue
    const rank = candidate.distance - EPS * (candidate.normalX * dx + candidate.normalY * dy)
    if (rank < score) { best = candidate; score = rank }
  }
  return best?.pose ?? null
}

export function bracketFaceSupported(cell: Cell, pose: BracketFace): boolean {
  const shape = shapeOf(cell)
  return !!shape && faces(shape).some(edge => {
    const fitted = fit(shape, edge, pose.x, pose.y)?.pose
    return fitted !== undefined && Math.hypot(fitted.x - pose.x, fitted.y - pose.y) < EPS &&
      Math.abs(Math.sin((fitted.turn - pose.turn) * Math.PI / 4)) < EPS && fitted.lift === pose.lift
  })
}

export function bracketPlan(x: number, y: number, face: BracketFace, length: number): Point[] {
  const angle = face.turn * Math.PI / 2
  const tx = Math.cos(angle) * HALF_PLATE, ty = Math.sin(angle) * HALF_PLATE
  const nx = -Math.sin(angle) * length, ny = Math.cos(angle) * length
  const cx = x + face.x, cy = y + face.y
  return [[cx - tx, cy - ty], [cx + tx, cy + ty], [cx + tx + nx, cy + ty + ny], [cx - tx + nx, cy - ty + ny]]
}

export function bracketIntersectsCell(plan: Point[], z0: number, z1: number, cell: Cell): boolean {
  const low = Math.max(0, z0 - cell.z), high = Math.min(1, z1 - cell.z)
  if (high - low < EPS) return false
  const local = plan.map(([x, y]): Point => [x - cell.x, y - cell.y])
  return sections(shapeOf(cell), low, high).some(shape => ![...edges(local), ...edges(shape)].some(([a, b]) => {
    const project = ([x, y]: Point) => (b[1] - a[1]) * x - (b[0] - a[0]) * y
    const p = local.map(project), q = shape.map(project)
    return Math.max(...p) <= Math.min(...q) + EPS || Math.max(...q) <= Math.min(...p) + EPS
  }))
}
