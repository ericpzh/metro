import {
  absolutePolygon,
  contours,
  subtractPolygons,
  uncoveredEdgeIntervals,
  type PlanPolygon,
} from '../sim/blockPlans.ts'
import { mapPlanPoint, shapeFootprints, type Tile } from '../sim/blockAxis.ts'
import { shapeOf, type Cell, type CellShape, type Face, type TriangleKind, type TriSide } from '../sim/types.ts'

export type PlanCell = Pick<Cell, 'x' | 'y' | 'z' | 'plan' | 'patches' | 'planUv' | 'tags' | 'axis'> & {
  /** Street-ground filler sliver sharing a cell coordinate with an authored `plan` block. */
  defaultFinish?: boolean
}
type Vertex = [number, number, number]
type Emit = (face: Face, a: Vertex, b: Vertex, c: Vertex, normal: Vertex, step: Tile) => void

const FACE_STEP: Record<'e' | 'w' | 'n' | 's', Tile> = {
  e: [1, 0, 0],
  w: [-1, 0, 0],
  n: [0, 1, 0],
  s: [0, -1, 0],
}

export interface PlanFaceOptions {
  /** Explicit cut shape overriding cell tags (e.g. ramp-adjacent thin cells or ghosts). */
  shape?: CellShape | null
  /** Horizontal polygons occluding the top face (`'all'` skips emitting top completely). */
  clipTop?: readonly PlanPolygon[] | 'all'
  /** Horizontal polygons occluding the bottom face (`'all'` skips emitting bottom completely). */
  clipBottom?: readonly PlanPolygon[] | 'all'
  /** Same-z solid polygons occluding vertical side edges. */
  sideOccluders?: readonly PlanPolygon[]
  /** True when all vertical sides are proven occluded (skips side edge loops). */
  skipSides?: boolean
  /** Precomputed world polygons when the caller already built them. */
  worldPolys?: readonly PlanPolygon[]
  /** Override height range `[zLo, zHi]` relative to `cell.z` (defaults to `[0, 1]`). */
  zLo?: number
  zHi?: number
}

function localSideFace(nx: number, ny: number, ux: number, uy: number): 'e' | 'w' | 'n' | 's' {
  const lnx = nx * ux + ny * uy
  const lny = -nx * uy + ny * ux
  if (Math.abs(lnx) >= Math.abs(lny)) return lnx >= 0 ? 'e' : 'w'
  return lny >= 0 ? 'n' : 's'
}

function emitCapPolys(
  polys: readonly PlanPolygon[],
  z: number,
  face: 'top' | 'bottom',
  emit: Emit,
): void {
  const normal: Vertex = face === 'top' ? [0, 0, 1] : [0, 0, -1]
  const step: Tile = face === 'top' ? [0, 0, 1] : [0, 0, -1]
  for (const poly of polys) {
    if (poly.length < 3) continue
    const p0: Vertex = [poly[0][0], poly[0][1], z]
    for (let i = 1; i + 1 < poly.length; i++) {
      const p1: Vertex = [poly[i][0], poly[i][1], z]
      const p2: Vertex = [poly[i + 1][0], poly[i + 1][1], z]
      if (face === 'top') emit('top', p0, p1, p2, normal, step)
      else emit('bottom', p0, p2, p1, normal, step)
    }
  }
}

/** One topology for the saved solid, triangle ownership and every editor overlay. */
export function planFaces(
  cell: PlanCell,
  emit: Emit,
  only?: Face,
  boundary?: ReadonlySet<string>,
  options?: PlanFaceOptions,
) {
  const { z, plan } = cell
  if (!plan) return
  const rawUx = plan[2] - plan[0], rawUy = plan[3] - plan[1]
  const uLen = Math.hypot(rawUx, rawUy) || 1
  const ux = rawUx / uLen, uy = rawUy / uLen
  const zLo = z + (options?.zLo ?? 0)
  const zHi = z + (options?.zHi ?? 1)

  if (!only && options?.clipTop === 'all' && options?.clipBottom === 'all' && options?.skipSides) return
  let worldPolys: readonly PlanPolygon[]
  if (options?.worldPolys) {
    worldPolys = options.worldPolys
  } else {
    const shape = options?.shape !== undefined ? options.shape : (cell.tags?.length ? shapeOf(cell as Cell) : null)
    const paths = cell.patches
      ? cell.patches
      : (shape && !(shape.kind === 'triangle' && shape.triangle !== 'plan')
        ? shapeFootprints(plan, shape)
        : contours(cell))
    const built: PlanPolygon[] = []
    for (const path of paths) {
      if (path.length >= 6) built.push(absolutePolygon(cell, path))
    }
    worldPolys = built
  }
  if (worldPolys.length === 0) return

  if (!only || only === 'top') {
    if (options?.clipTop !== 'all') {
      const tops = options?.clipTop?.length ? subtractPolygons(worldPolys, options.clipTop) : worldPolys
      emitCapPolys(tops, zHi, 'top', emit)
    }
  }
  if (!only || only === 'bottom') {
    if (options?.clipBottom !== 'all') {
      const bottoms = options?.clipBottom?.length ? subtractPolygons(worldPolys, options.clipBottom) : worldPolys
      emitCapPolys(bottoms, zLo, 'bottom', emit)
    }
  }
  if (only === 'top' || only === 'bottom' || options?.skipSides) return

  const sideOccluders = options?.sideOccluders
  for (const poly of worldPolys) {
    for (let i = 0; i < poly.length; i++) {
      const pA = poly[i]
      const pB = poly[(i + 1) % poly.length]
      const a0: Vertex = [pA[0], pA[1], zLo]
      const b0: Vertex = [pB[0], pB[1], zLo]
      if (boundary && !boundary.has(edgeKey(a0, b0))) continue
      const dx = pB[0] - pA[0], dy = pB[1] - pA[1], len = Math.hypot(dx, dy)
      if (len < 1e-8) continue
      const nx = dy / len, ny = -dx / len
      const side = localSideFace(nx, ny, ux, uy)
      if (only && only !== side) continue
      const normal: Vertex = [nx, ny, 0]
      const step = FACE_STEP[side]
      const intervals = sideOccluders
        ? uncoveredEdgeIntervals(pA[0], pA[1], pB[0], pB[1], sideOccluders)
        : [[0, 1] as [number, number]]
      for (const [t0, t1] of intervals) {
        const ax = pA[0] + dx * t0, ay = pA[1] + dy * t0
        const bx = pA[0] + dx * t1, by = pA[1] + dy * t1
        const va0: Vertex = [ax, ay, zLo]
        const vb0: Vertex = [bx, by, zLo]
        const vb1: Vertex = [bx, by, zHi]
        const va1: Vertex = [ax, ay, zHi]
        emit(side, va0, vb0, vb1, normal, step)
        emit(side, va0, vb1, va1, normal, step)
      }
    }
  }
}

const TRI_FRAME: Record<TriSide, { ox: number; oy: number; ux: number; uy: number; vx: number; vy: number }> = {
  e: { ox: 1, oy: 0, ux: -1, uy: 0, vx: 0, vy: 1 },
  w: { ox: 0, oy: 0, ux: 1, uy: 0, vx: 0, vy: 1 },
  n: { ox: 0, oy: 1, ux: 0, uy: -1, vx: 1, vy: 0 },
  s: { ox: 0, oy: 0, ux: 0, uy: 1, vx: 1, vy: 0 },
}

function emitWoundFace(
  face: Face,
  pts: Vertex[],
  normal: Vertex,
  step: Tile,
  emit: Emit,
): void {
  let turn = 0
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i], q = pts[(i + 1) % pts.length]
    turn += (p[1] * q[2] - p[2] * q[1]) * normal[0]
      + (p[2] * q[0] - p[0] * q[2]) * normal[1]
      + (p[0] * q[1] - p[1] * q[0]) * normal[2]
  }
  const ring = turn >= 0 ? pts : [...pts].reverse()
  for (let i = 1; i + 1 < ring.length; i++) {
    emit(face, ring[0], ring[i], ring[i + 1], normal, step)
  }
}

/** Oriented 3D triangular wedge (`tri-upper` / `tri-lower`) mapped through `cell.plan`. */
export function planWedgeFaces(
  cell: PlanCell,
  kind: Exclude<TriangleKind, 'plan'>,
  side: TriSide,
  emit: Emit,
  only?: Face,
  options?: {
    clipBase?: readonly PlanPolygon[] | 'all'
    sideOccluders?: readonly PlanPolygon[]
    hideEnd0?: boolean
    hideEnd1?: boolean
  },
): void {
  const { x, y, z, plan } = cell
  if (!plan) return
  const F = TRI_FRAME[side]
  const upper = kind === 'upper'
  const rawUx = plan[2] - plan[0], rawUy = plan[3] - plan[1]
  const uLen = Math.hypot(rawUx, rawUy) || 1
  const cos = rawUx / uLen, sin = rawUy / uLen
  const rotVec = (lx: number, ly: number): [number, number] => [lx * cos - ly * sin, lx * sin + ly * cos]
  const at = (u: number, v: number, h: number): Vertex => {
    const [dx, dy] = mapPlanPoint(plan, F.ox + F.ux * u + F.vx * v, F.oy + F.uy * u + F.vy * v)
    return [x + dx, y + dy, z + h]
  }

  // 1. Full-height hugged side face.
  if (!only || only === side) {
    const [hnx, hny] = rotVec(-F.ux, -F.uy)
    const n: Vertex = [hnx, hny, 0]
    const p0 = at(0, 0, 0), p1 = at(0, 1, 0)
    const dx = p1[0] - p0[0], dy = p1[1] - p0[1]
    // Ensure edge direction produces outward normal (hnx, hny).
    const ccw = (dy * hnx - dx * hny) >= 0
    const a = ccw ? p0 : p1, b = ccw ? p1 : p0
    const intervals = options?.sideOccluders
      ? uncoveredEdgeIntervals(a[0], a[1], b[0], b[1], options.sideOccluders)
      : [[0, 1] as [number, number]]
    const ex = b[0] - a[0], ey = b[1] - a[1]
    for (const [t0, t1] of intervals) {
      const va0: Vertex = [a[0] + ex * t0, a[1] + ey * t0, z]
      const vb0: Vertex = [a[0] + ex * t1, a[1] + ey * t1, z]
      const vb1: Vertex = [a[0] + ex * t1, a[1] + ey * t1, z + 1]
      const va1: Vertex = [a[0] + ex * t0, a[1] + ey * t0, z + 1]
      emit(side, va0, vb0, vb1, n, FACE_STEP[side])
      emit(side, va0, vb1, va1, n, FACE_STEP[side])
    }
  }

  // 2. Flat base cap (`bottom` for upper, `top` for lower).
  const baseFace: 'top' | 'bottom' = upper ? 'bottom' : 'top'
  if ((!only || only === baseFace) && options?.clipBase !== 'all') {
    const poly = absolutePolygon(cell, plan)
    const caps = options?.clipBase?.length ? subtractPolygons([poly], options.clipBase) : [poly]
    emitCapPolys(caps, z + (upper ? 0 : 1), baseFace, emit)
  }

  // 3. Two triangular ridge ends.
  const endSpecs: Array<{ face: 'e' | 'w' | 'n' | 's'; lnx: number; lny: number; v: number; hide?: boolean }> =
    F.vx === 1
      ? [
          { face: 'w', lnx: -1, lny: 0, v: 0, hide: options?.hideEnd0 },
          { face: 'e', lnx: 1, lny: 0, v: 1, hide: options?.hideEnd1 },
        ]
      : [
          { face: 's', lnx: 0, lny: -1, v: 0, hide: options?.hideEnd0 },
          { face: 'n', lnx: 0, lny: 1, v: 1, hide: options?.hideEnd1 },
        ]
  for (const end of endSpecs) {
    if (end.hide || (only && only !== end.face)) continue
    const [enx, eny] = rotVec(end.lnx, end.lny)
    const a = at(0, end.v, 0), b = at(1, end.v, 0)
    // If the entire ridge-end baseline is covered by a full-height neighbor, skip the end.
    const edx = b[0] - a[0], edy = b[1] - a[1]
    const ccw = (edy * enx - edx * eny) >= 0
    const ea = ccw ? a : b, eb = ccw ? b : a
    if (options?.sideOccluders) {
      const open = uncoveredEdgeIntervals(ea[0], ea[1], eb[0], eb[1], options.sideOccluders)
      if (open.length === 0) continue
    }
    const pts = upper
      ? [at(0, end.v, 0), at(1, end.v, 0), at(0, end.v, 1)]
      : [at(0, end.v, 0), at(0, end.v, 1), at(1, end.v, 1)]
    emitWoundFace(end.face, pts, [enx, eny, 0], FACE_STEP[end.face], emit)
  }

  // 4. Diagonal 45° slope face (`top` for upper, `bottom` for lower).
  const slopeFace: 'top' | 'bottom' = upper ? 'top' : 'bottom'
  if (!only || only === slopeFace) {
    const s = Math.SQRT1_2
    const [snx, sny] = rotVec(F.ux * s, F.uy * s)
    const n: Vertex = [snx, sny, upper ? s : -s]
    const pts = upper
      ? [at(0, 0, 1), at(1, 0, 0), at(1, 1, 0), at(0, 1, 1)]
      : [at(0, 0, 0), at(1, 0, 1), at(1, 1, 1), at(0, 1, 0)]
    emitWoundFace(slopeFace, pts, n, [0, 0, upper ? 1 : -1], emit)
  }
}

function edgeKey([x, y, z]: Vertex, [u, v]: Vertex) {
  const a = Math.round(x * 1e6) + ',' + Math.round(y * 1e6)
  const b = Math.round(u * 1e6) + ',' + Math.round(v * 1e6)
  return z + ':' + (a < b ? a + ';' + b : b + ';' + a)
}

/** Translucent previews should only draw the exposed perimeter across chunk boundaries. */
export function planBoundary(cells: readonly PlanCell[], thin?: ReadonlyMap<number, CellShape>) {
  const edges = new Set<string>()
  for (const cell of cells) {
    if (!cell.plan) continue
    const shape = thin?.get((cell.x + 4096) * 8192 * 8192 + (cell.y + 4096) * 8192 + (cell.z + 4096))
      ?? (cell.tags?.length ? shapeOf(cell as Cell) : null)
    const paths = cell.patches
      ? cell.patches
      : (shape && !(shape.kind === 'triangle' && shape.triangle !== 'plan')
        ? shapeFootprints(cell.plan, shape)
        : contours(cell))
    for (const p of paths) for (let i = 0; i < p.length; i += 2) {
      const j = (i + 2) % p.length
      const key = edgeKey([cell.x + p[i], cell.y + p[i + 1], cell.z], [cell.x + p[j], cell.y + p[j + 1], cell.z])
      if (!edges.delete(key)) edges.add(key)
    }
  }
  return edges
}
