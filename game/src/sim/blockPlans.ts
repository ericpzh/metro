import { packKey, shapeOf, type Cell } from './types.ts'
import { cellShapeContours, orientedCell, type Tile } from './blockAxis.ts'
import { registerDocumentCache } from './documentCaches.ts'
import { diffCellArrays, solidCellsInBounds } from './solidCellIndex.ts'

export type PlanPoint = [number, number]
export type PlanPolygon = PlanPoint[]
const square = [0, 0, 1, 0, 1, 1, 0, 1] as const
const eps = 1e-8

export function contours(cell: Pick<Cell, 'plan' | 'patches' | 'tags'>): readonly (readonly number[])[] {
  return cellShapeContours(cell)
}

/** Keep UI lookup independent of which grid is currently active. */
export function plannedCells(cells?: readonly Cell[]): ReadonlyMap<number, Cell> | undefined {
  if (!cells) return undefined
  return stationPlanIndex(cells)?.planByKey ?? EMPTY_PLAN_MAP
}

const EMPTY_PLAN_MAP: ReadonlyMap<number, Cell> = new Map()

export function absolutePolygon(c: Pick<Cell, 'x' | 'y'>, path: readonly number[]): PlanPolygon {
  const result: PlanPolygon = []
  for (let i = 0; i < path.length; i += 2) result.push([c.x + path[i], c.y + path[i + 1]])
  return result
}

export function cellWorldPolygons(c: Pick<Cell, 'x' | 'y' | 'plan' | 'patches' | 'tags'>): PlanPolygon[] {
  return contours(c).map((path) => absolutePolygon(c, path))
}

export function polygonArea(p: PlanPolygon): number {
  if (p.length < 3) return 0
  let area = 0
  const [x, y] = p[0]
  for (let i = 2; i < p.length; i++) {
    area += (p[i - 1][0] - x) * (p[i][1] - y) - (p[i - 1][1] - y) * (p[i][0] - x)
  }
  return area * 0.5
}

function hasArea(p: PlanPolygon): boolean {
  return polygonArea(p) > eps * 0.5
}

export function pointInPolygon(x: number, y: number, poly: PlanPolygon, tol = 1e-7): boolean {
  if (poly.length < 3) return false
  for (let i = 0; i < poly.length; i++) {
    const [ax, ay] = poly[i]
    const [bx, by] = poly[(i + 1) % poly.length]
    if ((bx - ax) * (y - ay) - (by - ay) * (x - ax) < -tol) return false
  }
  return true
}

export function polygonBounds(poly: PlanPolygon): [number, number, number, number] {
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity
  for (const [x, y] of poly) {
    if (x < x0) x0 = x
    if (x > x1) x1 = x
    if (y < y0) y0 = y
    if (y > y1) y1 = y
  }
  return [x0, y0, x1, y1]
}

/** Area-weighted world XY centroid of a cell's footprint polygons. */
export function cellWorldCentroid(c: Pick<Cell, 'x' | 'y' | 'plan' | 'patches' | 'tags'>): PlanPoint {
  if (!c.plan && !c.patches) return [c.x + 0.5, c.y + 0.5]
  const polys = cellWorldPolygons(c)
  let totalArea = 0, sumX = 0, sumY = 0
  for (const p of polys) {
    if (p.length < 3) continue
    const [ox, oy] = p[0]
    for (let i = 2; i < p.length; i++) {
      const ax = p[i - 1][0] - ox, ay = p[i - 1][1] - oy
      const bx = p[i][0] - ox, by = p[i][1] - oy
      const a = (ax * by - ay * bx) * 0.5
      if (a <= 0) continue
      totalArea += a
      sumX += a * (ox + (ax + bx) / 3)
      sumY += a * (oy + (ay + by) / 3)
    }
  }
  if (totalArea > eps) return [sumX / totalArea, sumY / totalArea]
  if (c.plan) return [c.x + (c.plan[0] + c.plan[4]) * 0.5, c.y + (c.plan[1] + c.plan[5]) * 0.5]
  return [c.x + 0.5, c.y + 0.5]
}

/** True when a circle `(cx, cy, radius)` intersects a convex CCW polygon `poly`. */
export function circleIntersectsPolygon(cx: number, cy: number, radius: number, poly: PlanPolygon): boolean {
  if (poly.length < 3) return false
  if (pointInPolygon(cx, cy, poly, 1e-6)) return true
  const rSq = radius * radius
  for (let i = 0; i < poly.length; i++) {
    const [ax, ay] = poly[i]
    const [bx, by] = poly[(i + 1) % poly.length]
    const ex = bx - ax, ey = by - ay
    const lenSq = ex * ex + ey * ey
    const t = lenSq > 1e-12 ? Math.max(0, Math.min(1, ((cx - ax) * ex + (cy - ay) * ey) / lenSq)) : 0
    const dx = cx - (ax + ex * t)
    const dy = cy - (ay + ey * t)
    if (dx * dx + dy * dy < rSq) return true
  }
  return false
}

/** True when two convex polygon sets share a collinear boundary edge of length >= `minOverlap`. */
export function polygonsTouchEdge(
  polysA: readonly PlanPolygon[],
  polysB: readonly PlanPolygon[],
  minOverlap = 0.08,
  tolerance = 0.02,
): boolean {
  for (const pa of polysA) {
    if (pa.length < 3) continue
    const [ax0, ay0, ax1, ay1] = polygonBounds(pa)
    for (const pb of polysB) {
      if (pb.length < 3) continue
      const [bx0, by0, bx1, by1] = polygonBounds(pb)
      if (ax1 < bx0 - 0.02 || bx1 < ax0 - 0.02 || ay1 < by0 - 0.02 || by1 < ay0 - 0.02) continue
      for (let i = 0; i < pa.length; i++) {
        const a0 = pa[i], a1 = pa[(i + 1) % pa.length]
        const adx = a1[0] - a0[0], ady = a1[1] - a0[1]
        const la = Math.hypot(adx, ady)
        if (la < Math.max(1e-9, minOverlap - 1e-4)) continue
        const ux = adx / la, uy = ady / la
        const nx = uy, ny = -ux
        for (let j = 0; j < pb.length; j++) {
          const b0 = pb[j], b1 = pb[(j + 1) % pb.length]
          const bdx = b1[0] - b0[0], bdy = b1[1] - b0[1]
          const lb = Math.hypot(bdx, bdy)
          if (lb < Math.max(1e-9, minOverlap - 1e-4)) continue
          if ((ux * bdx + uy * bdy) / lb > -0.999) continue
          if (Math.abs((b0[0] - a0[0]) * nx + (b0[1] - a0[1]) * ny) > tolerance) continue
          const t0 = (b1[0] - a0[0]) * ux + (b1[1] - a0[1]) * uy
          const t1 = (b0[0] - a0[0]) * ux + (b0[1] - a0[1]) * uy
          const lo = Math.max(0, Math.min(t0, t1))
          const hi = Math.min(la, Math.max(t0, t1))
          if (hi - lo >= minOverlap) return true
        }
      }
    }
  }
  return false
}

/** Find the solid `plan` entry at layer `z` whose footprint contains `(x, y)`. */
export function planEntryAt(
  index: PlanIndex | undefined,
  x: number,
  y: number,
  z: number,
  tol = 1e-4,
): PlanEntry | undefined {
  if (!index) return undefined
  const entries = index.entriesInBox(x - tol, y - tol, x + tol, y + tol, z)
  for (const entry of entries) {
    for (const poly of entry.polys) {
      if (pointInPolygon(x, y, poly, tol)) return entry
    }
  }
  return undefined
}

/** Subtract one convex footprint. Split only where the cutter actually overlaps,
 * keeping all output convex so the renderer can triangulate without a tolerance seam. */
export function subtractConvex(subject: PlanPolygon, cutter: PlanPolygon, overlap?: PlanPolygon[]): PlanPolygon[] {
  let inside = subject
  const pieces: PlanPolygon[] = []
  for (let i = 0; i < cutter.length; i++) {
    const [x, y] = cutter[i], [u, v] = cutter[(i + 1) % cutter.length]
    if (Math.abs(u - x) + Math.abs(v - y) < eps) continue
    const distance = ([a, b]: PlanPoint) => (u - x) * (b - y) - (v - y) * (a - x)
    const keep: PlanPolygon = [], outside: PlanPolygon = []
    let a = inside[inside.length - 1], da = distance(a)
    for (const b of inside) {
      const db = distance(b)
      if ((da > eps && db < -eps) || (db > eps && da < -eps)) {
        const t = da / (da - db)
        const point: PlanPoint = [a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])]
        keep.push(point)
        outside.push(point)
      }
      if (db >= -eps) keep.push(b)
      if (db <= eps) outside.push(b)
      a = b
      da = db
    }
    if (!hasArea(keep)) return [subject]
    if (hasArea(outside)) pieces.push(outside)
    inside = keep
  }
  overlap?.push(inside)
  return pieces
}

/** Subtract a list of convex occluder polygons from convex subject polygons. */
export function subtractPolygons(subjects: readonly PlanPolygon[], cutters: readonly PlanPolygon[]): PlanPolygon[] {
  if (cutters.length === 0) return subjects.slice()
  let parts: PlanPolygon[] = subjects.slice()
  for (const cutter of cutters) {
    if (parts.length === 0) break
    const [cx0, cy0, cx1, cy1] = polygonBounds(cutter)
    const next: PlanPolygon[] = []
    for (const poly of parts) {
      const [px0, py0, px1, py1] = polygonBounds(poly)
      if (px1 <= cx0 + eps || cx1 <= px0 + eps || py1 <= cy0 + eps || cy1 <= py0 + eps) {
        next.push(poly)
      } else {
        for (const piece of subtractConvex(poly, cutter)) next.push(piece)
      }
    }
    parts = next
  }
  return parts
}

/**
 * Uncovered `[t0, t1]` parameter intervals along directed CCW boundary edge `A → B`
 * (outward normal `(dy/len, -dx/len)`), after subtracting any adjacent convex solid
 * polygon lying immediately on the outward side of the edge.
 */
export function uncoveredEdgeIntervals(
  ax: number,
  ay: number,
  bx: number,
  by: number,
  occluders: readonly PlanPolygon[],
  probe = 1e-4,
): Array<[number, number]> {
  const dx = bx - ax, dy = by - ay
  const len = Math.hypot(dx, dy)
  if (len < eps) return []
  if (occluders.length === 0) return [[0, 1]]
  const tolerance = probe * 0.01
  const nx = dy / len, ny = -dx / len
  const sx = ax + nx * probe, sy = ay + ny * probe
  const ex = bx + nx * probe, ey = by + ny * probe
  const minX = Math.min(sx, ex) - 1e-4, maxX = Math.max(sx, ex) + 1e-4
  const minY = Math.min(sy, ey) - 1e-4, maxY = Math.max(sy, ey) + 1e-4

  const covered: Array<[number, number]> = []
  for (const poly of occluders) {
    if (poly.length < 3) continue
    const [px0, py0, px1, py1] = polygonBounds(poly)
    if (px1 < minX || px0 > maxX || py1 < minY || py0 > maxY) continue
    let t0 = 0, t1 = 1
    let inside = true
    for (let i = 0; i < poly.length; i++) {
      const [qx, qy] = poly[i]
      const [rx, ry] = poly[(i + 1) % poly.length]
      const exq = rx - qx, eyq = ry - qy
      // Signed distance to CCW half-plane (>= 0 is inside).
      const d0 = exq * (sy - qy) - eyq * (sx - qx)
      const dd = exq * dy - eyq * dx
      if (Math.abs(dd) < 1e-12) {
        if (d0 < -tolerance * Math.min(1, Math.hypot(exq,eyq))) { inside = false; break }
      } else {
        const t = -d0 / dd
        if (dd > 0) {
          if (t > t0) t0 = t
        } else {
          if (t < t1) t1 = t
        }
        if (t0 >= t1 - 1e-6) { inside = false; break }
      }
    }
    if (inside && (t1 - t0) * len > 5 * probe) {
      covered.push([Math.max(0, t0), Math.min(1, t1)])
    }
  }
  if (covered.length === 0) return [[0, 1]]
  covered.sort((a, b) => a[0] - b[0])
  const out: Array<[number, number]> = []
  let cur = 0
  for (const [lo, hi] of covered) {
    if (lo > cur + 5 * probe / len) out.push([cur, lo])
    if (hi > cur) cur = hi
  }
  if (1 > cur + 5 * probe / len) out.push([cur, 1])
  return out
}

/** True when two flat cell-relative contour arrays represent the exact same polygon set. */
export function sameCellFootprint(
  a: Pick<Cell, 'x' | 'y' | 'plan' | 'patches' | 'tags'>,
  b: Pick<Cell, 'x' | 'y' | 'plan' | 'patches' | 'tags'>,
): boolean {
  if (a.x !== b.x || a.y !== b.y) return false
  const ca = contours(a), cb = contours(b)
  if (ca.length !== cb.length) return false
  for (let i = 0; i < ca.length; i++) {
    const pa = ca[i], pb = cb[i]
    if (pa.length !== pb.length) return false
    for (let j = 0; j < pa.length; j++) {
      if (Math.abs(pa[j] - pb[j]) > 1e-6) return false
    }
  }
  return true
}

function buckets(poly: PlanPolygon, z: number, visit: (key: number) => void) {
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity
  for (const [x, y] of poly) {
    x0 = Math.min(x, x0); x1 = Math.max(x, x1)
    y0 = Math.min(y, y0); y1 = Math.max(y, y1)
  }
  for (let x = Math.floor(x0 + eps); x < x1 - eps; x++) for (let y = Math.floor(y0 + eps); y < y1 - eps; y++) visit(packKey(x, y, z))
}

/** Combine the full drag with earlier floors in plan space. An occupied *address*
 * can leave part of a new tile uncovered. Those fragments belong to the closest
 * new tile, so the earlier block, its finish and its saved heading remain intact.
 * Only fresh cell records are written to, both for the preview and for release. */
export function joinBlockPlans(previous: readonly Cell[], added: Cell[], stroke: readonly Tile[], axis: number,
  templates?: ReadonlyMap<number, Cell>) {
  if (!added.length || !previous.length || (!axis && !templates && !plannedCells(previous)?.size)) return
  const fresh = new Map(added.map(c => [packKey(c.x, c.y, c.z), c]))
  const wanted = new Set(stroke.map(c => packKey(...c)))
  const occupied = new Set<number>()
  const cuts = new Map<number, PlanPolygon[]>()
  // Oriented cell vertices can reach >2.2 m from (x, y), and attached patches
  // from earlier joins can reach further. Index per-z bounds expanded by ±5.
  const zBounds = new Map<number, [number, number, number, number]>()
  for (const [x, y, z] of stroke) {
    const b = zBounds.get(z)
    if (!b) zBounds.set(z, [x - 5, x + 5, y - 5, y + 5])
    else {
      if (x - 5 < b[0]) b[0] = x - 5
      if (x + 5 > b[1]) b[1] = x + 5
      if (y - 5 < b[2]) b[2] = y - 5
      if (y + 5 > b[3]) b[3] = y + 5
    }
  }
  for (const [z, b] of zBounds) {
    for (const c of solidCellsInBounds(previous, { x0: b[0], x1: b[1], y0: b[2], y1: b[3], z0: z, z1: z + 1 })) {
      if (c.z !== z || c.x < b[0] || c.x > b[1] || c.y < b[2] || c.y > b[3]) continue
      const key = packKey(c.x, c.y, c.z)
      if (wanted.has(key)) occupied.add(key)
      // Sloped elevation wedges (`tri-upper`, `tri-lower`) do not occupy full
      // height across their plan square, so keep adjacent full blocks intact.
      const shape = c.tags?.length ? shapeOf(c) : null
      if (shape?.kind === 'triangle' && shape.triangle !== 'plan') continue
      for (const path of contours(c)) {
        const poly = absolutePolygon(c, path)
        buckets(poly, c.z, k => {
          const list = cuts.get(k)
          if (list) list.push(poly)
          else cuts.set(k, [poly])
        })
      }
    }
  }
  if (!cuts.size) return
  const extras: { poly: PlanPolygon; z: number }[] = []
  for (const [x, y, z] of stroke) {
    const key = packKey(x, y, z)
    const cell = fresh.get(key)
    if (!cell && !occupied.delete(key)) continue // refused, implicit ground or duplicate
    const tile = cell ?? templates?.get(key) ?? orientedCell(x, y, z, axis)
    const sources = contours(tile).map(p => absolutePolygon(tile, p))
    const near = new Set<PlanPolygon>()
    for (const source of sources) buckets(source, z, k => cuts.get(k)?.forEach(p => near.add(p)))
    let parts = sources
    for (const cutter of near) {
      parts = parts.flatMap(p => subtractConvex(p, cutter))
      if (!parts.length) break
    }
    if (!cell) {
      for (const poly of parts) extras.push({ poly, z })
    } else if (parts.length !== sources.length || parts.some((p, i) => p !== sources[i])) {
      cell.plan ??= [...square]
      cell.patches = parts.map(p => p.flatMap(([u, v]) => [u - x, v - y]))
    }
  }
  for (const { poly, z } of extras) {
    const x = poly.reduce((sum, p) => sum + p[0], 0) / poly.length
    const y = poly.reduce((sum, p) => sum + p[1], 0) / poly.length
    let owner: Cell | undefined, best = Infinity
    for (let i = Math.floor(x) - 5; i <= Math.floor(x) + 5; i++) for (let j = Math.floor(y) - 5; j <= Math.floor(y) + 5; j++) {
      const c = fresh.get(packKey(i, j, z))
      if (!c) continue
      const p = c.plan ?? square
      const distance = (i + (p[0] + p[4]) / 2 - x) ** 2 + (j + (p[1] + p[5]) / 2 - y) ** 2
      if (distance < best) { best = distance; owner = c }
    }
    if (!owner) {
      // Fallback: attach to the nearest fresh cell at the same z so no seam fragment is dropped.
      for (const c of added) {
        if (c.z !== z) continue
        const p = c.plan ?? square
        const distance = (c.x + (p[0] + p[4]) / 2 - x) ** 2 + (c.y + (p[1] + p[5]) / 2 - y) ** 2
        if (distance < best) { best = distance; owner = c }
      }
    }
    if (!owner) continue
    owner.plan ??= [...square]
    const { x: u, y: v } = owner
    owner.patches = [...(owner.patches ?? contours(owner).map(p => [...p])), poly.flatMap(([a, b]) => [a - u, b - v])]
  }
}

export interface PlanEntry {
  cell: Cell
  key: number
  polys: PlanPolygon[]
  x0: number
  y0: number
  x1: number
  y1: number
}

export interface PlanIndex {
  readonly hasPlans: boolean
  readonly planByKey: ReadonlyMap<number, Cell>
  readonly buckets: ReadonlyMap<number, readonly PlanEntry[]>
  readonly planChunks: ReadonlySet<number>
  hasPlansOnLevel(z: number): boolean
  hasPlanNear(x: number, y: number, z: number): boolean
  hasPlanNearChunk(cx: number, cy: number, z: number, chunkSize?: number): boolean
  entriesInBox(x0: number, y0: number, x1: number, y1: number, z: number): PlanEntry[]
}

const PLAN_SHARDS = 64

function planShardOf(k: number): number {
  const xy = (k * 0.0001220703125) | 0
  return (xy ^ (xy >> 13) ^ (k | 0)) & (PLAN_SHARDS - 1)
}

class ShardedReadonlyMap<V> implements ReadonlyMap<number, V> {
  readonly shards: Array<Map<number, V>>
  private _size: number
  constructor(shards: Array<Map<number, V>>, size: number) {
    this.shards = shards
    this._size = size
  }
  get size(): number { return this._size }
  has(k: number): boolean { return this.shards[planShardOf(k)].has(k) }
  get(k: number): V | undefined { return this.shards[planShardOf(k)].get(k) }
  forEach(cb: (value: V, key: number, map: ReadonlyMap<number, V>) => void, thisArg?: unknown): void {
    for (let i = 0; i < PLAN_SHARDS; i++) {
      for (const [k, v] of this.shards[i]) cb.call(thisArg, v, k, this)
    }
  }
  *entries(): MapIterator<[number, V]> {
    for (let i = 0; i < PLAN_SHARDS; i++) yield* this.shards[i].entries()
  }
  *keys(): MapIterator<number> {
    for (let i = 0; i < PLAN_SHARDS; i++) yield* this.shards[i].keys()
  }
  *values(): MapIterator<V> {
    for (let i = 0; i < PLAN_SHARDS; i++) yield* this.shards[i].values()
  }
  [Symbol.iterator](): MapIterator<[number, V]> { return this.entries() }
}

class PlanCellViewMap implements ReadonlyMap<number, Cell> {
  private readonly entriesMap: ShardedReadonlyMap<PlanEntry>
  constructor(entriesMap: ShardedReadonlyMap<PlanEntry>) {
    this.entriesMap = entriesMap
  }
  get size(): number { return this.entriesMap.size }
  has(k: number): boolean { return this.entriesMap.has(k) }
  get(k: number): Cell | undefined { return this.entriesMap.get(k)?.cell }
  forEach(cb: (value: Cell, key: number, map: ReadonlyMap<number, Cell>) => void, thisArg?: unknown): void {
    for (const [k, e] of this.entriesMap) cb.call(thisArg, e.cell, k, this)
  }
  *entries(): MapIterator<[number, Cell]> {
    for (const [k, e] of this.entriesMap) yield [k, e.cell]
  }
  *keys(): MapIterator<number> { yield* this.entriesMap.keys() }
  *values(): MapIterator<Cell> {
    for (const e of this.entriesMap.values()) yield e.cell
  }
  [Symbol.iterator](): MapIterator<[number, Cell]> { return this.entries() }
}

class MapKeySetView implements ReadonlySet<number> {
  private readonly counts: ReadonlyMap<number, number>
  constructor(counts: ReadonlyMap<number, number>) {
    this.counts = counts
  }
  get size(): number { return this.counts.size }
  has(k: number): boolean { return this.counts.has(k) }
  forEach(cb: (value: number, value2: number, set: ReadonlySet<number>) => void, thisArg?: unknown): void {
    for (const k of this.counts.keys()) cb.call(thisArg, k, k, this)
  }
  *entries(): SetIterator<[number, number]> {
    for (const k of this.counts.keys()) yield [k, k]
  }
  keys(): SetIterator<number> { return this.counts.keys() }
  values(): SetIterator<number> { return this.counts.keys() }
  [Symbol.iterator](): SetIterator<number> { return this.counts.keys() }
}

interface ShardedPlanIndexInternal extends PlanIndex {
  readonly _chunkSize: number
  readonly _entries: ShardedReadonlyMap<PlanEntry>
  readonly _buckets: ShardedReadonlyMap<PlanEntry[]>
  readonly _chunkCounts: Map<number, number>
  readonly _levelCounts: Map<number, number>
}

function makePlanEntry(c: Cell, k: number): PlanEntry {
  const polys = cellWorldPolygons(c)
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity
  for (const poly of polys) {
    const [px0, py0, px1, py1] = polygonBounds(poly)
    if (px0 < x0) x0 = px0
    if (py0 < y0) y0 = py0
    if (px1 > x1) x1 = px1
    if (py1 > y1) y1 = py1
  }
  return { cell: c, key: k, polys, x0, y0, x1, y1 }
}

function wrapShardedPlanIndex(
  chunkSize: number,
  entries: ShardedReadonlyMap<PlanEntry>,
  buckets: ShardedReadonlyMap<PlanEntry[]>,
  chunkCounts: Map<number, number>,
  levelCounts: Map<number, number>,
): ShardedPlanIndexInternal {
  const planByKey = new PlanCellViewMap(entries)
  const planChunks = new MapKeySetView(chunkCounts)
  return {
    hasPlans: true,
    planByKey,
    buckets,
    planChunks,
    _chunkSize: chunkSize,
    _entries: entries,
    _buckets: buckets,
    _chunkCounts: chunkCounts,
    _levelCounts: levelCounts,
    hasPlansOnLevel(z: number): boolean {
      return (levelCounts.get(z) ?? 0) > 0
    },
    hasPlanNear(x: number, y: number, z: number): boolean {
      return buckets.has(packKey(x, y, z))
    },
    hasPlanNearChunk(cx: number, cy: number, z: number): boolean {
      return chunkCounts.has(packKey(cx, cy, z))
    },
    entriesInBox(x0: number, y0: number, x1: number, y1: number, z: number): PlanEntry[] {
      const bx0 = Math.floor(x0 - 0.05), bx1 = Math.floor(x1 + 0.05)
      const by0 = Math.floor(y0 - 0.05), by1 = Math.floor(y1 + 0.05)
      let seen: Set<number> | null = null
      const out: PlanEntry[] = []
      for (let bx = bx0; bx <= bx1; bx++) {
        for (let by = by0; by <= by1; by++) {
          const list = buckets.get(packKey(bx, by, z))
          if (!list) continue
          for (const e of list) {
            if (e.x1 < x0 - 0.05 || e.x0 > x1 + 0.05 || e.y1 < y0 - 0.05 || e.y0 > y1 + 0.05) continue
            if (!seen) {
              if (out.length === 0) { out.push(e); continue }
              if (out.length === 1 && out[0].key === e.key) continue
              seen = new Set(out.map(item => item.key))
            }
            if (seen.has(e.key)) continue
            seen.add(e.key)
            out.push(e)
          }
        }
      }
      return out
    },
  }
}

/** Spatial index over all solid cells with custom `plan` geometry, shared by meshing, paint, and walking. */
export function buildPlanIndex(cells: readonly Cell[], chunkSize = 16): PlanIndex | undefined {
  let entryShards: Array<Map<number, PlanEntry>> | null = null
  let bucketShards: Array<Map<number, PlanEntry[]>> | null = null
  let chunkCounts: Map<number, number> | null = null
  let levelCounts: Map<number, number> | null = null
  let entryCount = 0
  let bucketCount = 0
  for (const c of cells) {
    if (c.fill !== 'solid' || !c.plan) continue
    if (!entryShards) {
      entryShards = Array.from({ length: PLAN_SHARDS }, () => new Map<number, PlanEntry>())
      bucketShards = Array.from({ length: PLAN_SHARDS }, () => new Map<number, PlanEntry[]>())
      chunkCounts = new Map()
      levelCounts = new Map()
    }
    const k = packKey(c.x, c.y, c.z)
    const es = entryShards[planShardOf(k)]
    const prev = es.get(k)
    if (prev) {
      // Duplicate key: overwrite in place by removing old bucket entries first.
      if (prev.polys.length > 0) {
        const bx0 = Math.floor(prev.x0 - 0.05), bx1 = Math.floor(prev.x1 + 0.05)
        const by0 = Math.floor(prev.y0 - 0.05), by1 = Math.floor(prev.y1 + 0.05)
        for (let bx = bx0; bx <= bx1; bx++) for (let by = by0; by <= by1; by++) {
          const bk = packKey(bx, by, prev.cell.z)
          const bs = bucketShards![planShardOf(bk)]
          const list = bs.get(bk)
          if (list) {
            const idx = list.indexOf(prev)
            if (idx >= 0) {
              list.splice(idx, 1)
              if (list.length === 0) { bs.delete(bk); bucketCount-- }
            }
          }
          const ck = packKey(Math.floor(bx / chunkSize) * chunkSize, Math.floor(by / chunkSize) * chunkSize, prev.cell.z)
          const cc = (chunkCounts!.get(ck) ?? 0) - 1
          if (cc <= 0) chunkCounts!.delete(ck)
          else chunkCounts!.set(ck, cc)
        }
      }
      entryCount--
      const lc = (levelCounts!.get(prev.cell.z) ?? 0) - 1
      if (lc <= 0) levelCounts!.delete(prev.cell.z)
      else levelCounts!.set(prev.cell.z, lc)
    }
    const entry = makePlanEntry(c, k)
    es.set(k, entry)
    entryCount++
    levelCounts!.set(c.z, (levelCounts!.get(c.z) ?? 0) + 1)
    if (entry.polys.length === 0) continue
    const bx0 = Math.floor(entry.x0 - 0.05), bx1 = Math.floor(entry.x1 + 0.05)
    const by0 = Math.floor(entry.y0 - 0.05), by1 = Math.floor(entry.y1 + 0.05)
    for (let bx = bx0; bx <= bx1; bx++) {
      for (let by = by0; by <= by1; by++) {
        const bk = packKey(bx, by, c.z)
        const bs = bucketShards![planShardOf(bk)]
        const list = bs.get(bk)
        if (list) list.push(entry)
        else { bs.set(bk, [entry]); bucketCount++ }
        const ck = packKey(Math.floor(bx / chunkSize) * chunkSize, Math.floor(by / chunkSize) * chunkSize, c.z)
        chunkCounts!.set(ck, (chunkCounts!.get(ck) ?? 0) + 1)
      }
    }
  }
  if (!entryShards || !bucketShards || !chunkCounts || !levelCounts || entryCount === 0) return undefined
  return wrapShardedPlanIndex(
    chunkSize,
    new ShardedReadonlyMap(entryShards, entryCount),
    new ShardedReadonlyMap(bucketShards, bucketCount),
    chunkCounts,
    levelCounts,
  )
}

/** 64-shard copy-on-write delta update for an existing `PlanIndex`. */
function applyPlanIndexDelta(
  base: ShardedPlanIndexInternal,
  removed: readonly Cell[],
  added: readonly Cell[],
): ShardedPlanIndexInternal | undefined {
  let hasPlanDelta = false
  for (const c of removed) if (c.fill === 'solid' && c.plan) { hasPlanDelta = true; break }
  if (!hasPlanDelta) for (const c of added) if (c.fill === 'solid' && c.plan) { hasPlanDelta = true; break }
  if (!hasPlanDelta) return base

  const chunkSize = base._chunkSize
  const entryShards = base._entries.shards.slice()
  const bucketShards = base._buckets.shards.slice()
  const ownedEntryShards = new Uint8Array(PLAN_SHARDS)
  const ownedBucketShards = new Uint8Array(PLAN_SHARDS)
  const ownedBuckets = new Set<number>()
  const chunkCounts = new Map(base._chunkCounts)
  const levelCounts = new Map(base._levelCounts)
  let entryCount = base._entries.size
  let bucketCount = base._buckets.size

  const writableEntryShard = (s: number): Map<number, PlanEntry> => {
    if (!ownedEntryShards[s]) {
      entryShards[s] = new Map(entryShards[s])
      ownedEntryShards[s] = 1
    }
    return entryShards[s]
  }
  const writableBucketShard = (s: number): Map<number, PlanEntry[]> => {
    if (!ownedBucketShards[s]) {
      bucketShards[s] = new Map(bucketShards[s])
      ownedBucketShards[s] = 1
    }
    return bucketShards[s]
  }

  const removeEntry = (k: number): void => {
    const s = planShardOf(k)
    const prev = entryShards[s].get(k)
    if (!prev) return
    writableEntryShard(s).delete(k)
    entryCount--
    const lc = (levelCounts.get(prev.cell.z) ?? 0) - 1
    if (lc <= 0) levelCounts.delete(prev.cell.z)
    else levelCounts.set(prev.cell.z, lc)
    if (prev.polys.length === 0) return
    const bx0 = Math.floor(prev.x0 - 0.05), bx1 = Math.floor(prev.x1 + 0.05)
    const by0 = Math.floor(prev.y0 - 0.05), by1 = Math.floor(prev.y1 + 0.05)
    for (let bx = bx0; bx <= bx1; bx++) for (let by = by0; by <= by1; by++) {
      const bk = packKey(bx, by, prev.cell.z)
      const bs = writableBucketShard(planShardOf(bk))
      let list = bs.get(bk)
      if (list) {
        if (!ownedBuckets.has(bk)) {
          list = list.slice()
          bs.set(bk, list)
          ownedBuckets.add(bk)
        }
        const idx = list.indexOf(prev)
        if (idx >= 0) {
          list.splice(idx, 1)
          if (list.length === 0) { bs.delete(bk); bucketCount-- }
        }
      }
      const ck = packKey(Math.floor(bx / chunkSize) * chunkSize, Math.floor(by / chunkSize) * chunkSize, prev.cell.z)
      const cc = (chunkCounts.get(ck) ?? 0) - 1
      if (cc <= 0) chunkCounts.delete(ck)
      else chunkCounts.set(ck, cc)
    }
  }

  const insertCell = (c: Cell): void => {
    const k = packKey(c.x, c.y, c.z)
    if (entryShards[planShardOf(k)].has(k)) removeEntry(k)
    const entry = makePlanEntry(c, k)
    writableEntryShard(planShardOf(k)).set(k, entry)
    entryCount++
    levelCounts.set(c.z, (levelCounts.get(c.z) ?? 0) + 1)
    if (entry.polys.length === 0) return
    const bx0 = Math.floor(entry.x0 - 0.05), bx1 = Math.floor(entry.x1 + 0.05)
    const by0 = Math.floor(entry.y0 - 0.05), by1 = Math.floor(entry.y1 + 0.05)
    for (let bx = bx0; bx <= bx1; bx++) for (let by = by0; by <= by1; by++) {
      const bk = packKey(bx, by, c.z)
      const bs = writableBucketShard(planShardOf(bk))
      let list = bs.get(bk)
      if (!list) {
        bs.set(bk, [entry])
        ownedBuckets.add(bk)
        bucketCount++
      } else {
        if (!ownedBuckets.has(bk)) {
          list = list.slice()
          bs.set(bk, list)
          ownedBuckets.add(bk)
        }
        list.push(entry)
      }
      const ck = packKey(Math.floor(bx / chunkSize) * chunkSize, Math.floor(by / chunkSize) * chunkSize, c.z)
      chunkCounts.set(ck, (chunkCounts.get(ck) ?? 0) + 1)
    }
  }

  for (const c of removed) {
    if (c.fill === 'solid' && c.plan) removeEntry(packKey(c.x, c.y, c.z))
  }
  for (const c of added) {
    if (c.fill === 'solid' && c.plan) insertCell(c)
  }
  if (entryCount === 0) return undefined
  return wrapShardedPlanIndex(
    chunkSize,
    new ShardedReadonlyMap(entryShards, entryCount),
    new ShardedReadonlyMap(bucketShards, bucketCount),
    chunkCounts,
    levelCounts,
  )
}

/** Lightweight overlay combining an existing `PlanIndex` with a small set of extra/replacement plan cells
 * (e.g., hover ghosts or clipped ground slivers) in O(overlayCells) without copying the full station index. */
export function overlayPlanIndex(
  base: PlanIndex | undefined | null,
  overlayCells: readonly Cell[],
  chunkSize = 16,
): PlanIndex | undefined {
  const overlay = buildPlanIndex(overlayCells, chunkSize)
  if (!overlay) return base ?? undefined
  if (!base) return overlay
  const planByKey: ReadonlyMap<number, Cell> = {
    get size(): number {
      let n = base.planByKey.size
      for (const k of overlay.planByKey.keys()) if (!base.planByKey.has(k)) n++
      return n
    },
    has(k: number): boolean { return overlay.planByKey.has(k) || base.planByKey.has(k) },
    get(k: number): Cell | undefined { return overlay.planByKey.get(k) ?? base.planByKey.get(k) },
    forEach(cb, thisArg) {
      for (const [k, v] of this.entries()) cb.call(thisArg, v, k, this)
    },
    *entries(): MapIterator<[number, Cell]> {
      for (const [k, v] of base.planByKey) if (!overlay.planByKey.has(k)) yield [k, v]
      yield* overlay.planByKey.entries()
    },
    *keys(): MapIterator<number> {
      for (const k of base.planByKey.keys()) if (!overlay.planByKey.has(k)) yield k
      yield* overlay.planByKey.keys()
    },
    *values(): MapIterator<Cell> {
      for (const [k, v] of base.planByKey) if (!overlay.planByKey.has(k)) yield v
      yield* overlay.planByKey.values()
    },
    [Symbol.iterator](): MapIterator<[number, Cell]> { return this.entries() },
  }
  const buckets: ReadonlyMap<number, readonly PlanEntry[]> = {
    get size(): number {
      let n = base.buckets.size
      for (const k of overlay.buckets.keys()) if (!base.buckets.has(k)) n++
      return n
    },
    has(k: number): boolean { return overlay.buckets.has(k) || base.buckets.has(k) },
    get(k: number): readonly PlanEntry[] | undefined {
      const ov = overlay.buckets.get(k)
      const bv = base.buckets.get(k)
      if (!ov) return bv
      if (!bv) return ov
      const merged: PlanEntry[] = []
      for (const e of bv) if (!overlay.planByKey.has(e.key)) merged.push(e)
      for (const e of ov) merged.push(e)
      return merged
    },
    forEach(cb, thisArg) {
      for (const [k, v] of this.entries()) cb.call(thisArg, v, k, this)
    },
    *entries(): MapIterator<[number, readonly PlanEntry[]]> {
      for (const k of base.buckets.keys()) yield [k, this.get(k)!]
      for (const [k, v] of overlay.buckets) if (!base.buckets.has(k)) yield [k, v]
    },
    *keys(): MapIterator<number> {
      yield* base.buckets.keys()
      for (const k of overlay.buckets.keys()) if (!base.buckets.has(k)) yield k
    },
    *values(): MapIterator<readonly PlanEntry[]> {
      for (const [, v] of this.entries()) yield v
    },
    [Symbol.iterator](): MapIterator<[number, readonly PlanEntry[]]> { return this.entries() },
  }
  const planChunks: ReadonlySet<number> = {
    get size(): number {
      let n = base.planChunks.size
      for (const k of overlay.planChunks) if (!base.planChunks.has(k)) n++
      return n
    },
    has(k: number): boolean { return overlay.planChunks.has(k) || base.planChunks.has(k) },
    forEach(cb, thisArg) {
      for (const k of this.values()) cb.call(thisArg, k, k, this)
    },
    *entries(): SetIterator<[number, number]> {
      for (const k of this.values()) yield [k, k]
    },
    keys(): SetIterator<number> { return this.values() },
    *values(): SetIterator<number> {
      yield* base.planChunks.values()
      for (const k of overlay.planChunks) if (!base.planChunks.has(k)) yield k
    },
    [Symbol.iterator](): SetIterator<number> { return this.values() },
  }
  return {
    hasPlans: true,
    planByKey,
    buckets,
    planChunks,
    hasPlansOnLevel(z: number): boolean {
      return overlay.hasPlansOnLevel(z) || base.hasPlansOnLevel(z)
    },
    hasPlanNear(x: number, y: number, z: number): boolean {
      return overlay.hasPlanNear(x, y, z) || base.hasPlanNear(x, y, z)
    },
    hasPlanNearChunk(cx: number, cy: number, z: number): boolean {
      return overlay.hasPlanNearChunk(cx, cy, z) || base.hasPlanNearChunk(cx, cy, z)
    },
    entriesInBox(x0: number, y0: number, x1: number, y1: number, z: number): PlanEntry[] {
      const ov = overlay.entriesInBox(x0, y0, x1, y1, z)
      const bv = base.entriesInBox(x0, y0, x1, y1, z)
      if (ov.length === 0) return bv
      if (bv.length === 0) return ov
      const out: PlanEntry[] = []
      for (const e of bv) if (!overlay.planByKey.has(e.key)) out.push(e)
      for (const e of ov) out.push(e)
      return out
    },
  }
}

const planIndexCache = new WeakMap<readonly Cell[], ShardedPlanIndexInternal | null>()
let lastPlanSnapshot: { cells: readonly Cell[]; index: ShardedPlanIndexInternal | null } | null = null

/** Cached full-station spatial index over oriented `plan` cells (undefined when none exist). */
export function stationPlanIndex(cells?: readonly Cell[]): PlanIndex | undefined {
  if (!cells || cells.length === 0) return undefined
  let cached = planIndexCache.get(cells)
  if (cached !== undefined) return cached ?? undefined
  if (lastPlanSnapshot && lastPlanSnapshot.cells.length > 0) {
    const diff = diffCellArrays(lastPlanSnapshot.cells, cells)
    if (diff) {
      if (lastPlanSnapshot.index) {
        cached = applyPlanIndexDelta(lastPlanSnapshot.index, diff.removed, diff.added) ?? null
      } else {
        let addedPlan = false
        for (const c of diff.added) if (c.fill === 'solid' && c.plan) { addedPlan = true; break }
        cached = addedPlan ? (buildPlanIndex(cells) as ShardedPlanIndexInternal | undefined) ?? null : null
      }
      planIndexCache.set(cells, cached)
      lastPlanSnapshot = { cells, index: cached }
      return cached ?? undefined
    }
  }
  cached = (buildPlanIndex(cells) as ShardedPlanIndexInternal | undefined) ?? null
  planIndexCache.set(cells, cached)
  lastPlanSnapshot = { cells, index: cached }
  return cached ?? undefined
}

registerDocumentCache((cells, _modules, liveCells) => {
  if (cells !== liveCells) planIndexCache.delete(cells)
})

/** Apply the frame only to the new records of a compound floor or wall edit. */
export function orientAdded<T extends { cells: Cell[] }>(previous: T, next: T, axis: number, stroke: Tile[]): T {
  if (previous === next || (!axis && !plannedCells(previous.cells)?.size)) return next
  const diff = diffCellArrays(previous.cells, next.cells)
  if (diff) {
    const removedSolid = new Set<number>()
    for (const c of diff.removed) if (c.fill === 'solid') removedSolid.add(packKey(c.x, c.y, c.z))
    const addedSet = new Set<Cell>(diff.added)
    const fresh: Cell[] = []
    const cells = next.cells.map(c => {
      if (!addedSet.has(c) || c.fill !== 'solid' || removedSolid.has(packKey(c.x, c.y, c.z))) return c
      const tile = { ...c, ...orientedCell(c.x, c.y, c.z, axis) }
      fresh.push(tile)
      return tile
    })
    joinBlockPlans(previous.cells, fresh, stroke, axis)
    const pruned = fresh.some(c => c.patches && c.patches.length === 0)
    return { ...next, cells: pruned ? cells.filter(c => !(c.patches && c.patches.length === 0)) : cells }
  }
  const before = new Set(previous.cells.filter(c => c.fill === 'solid').map(c => packKey(c.x, c.y, c.z)))
  const fresh: Cell[] = []
  const cells = next.cells.map(c => {
    if (c.fill !== 'solid' || before.has(packKey(c.x, c.y, c.z))) return c
    const tile = { ...c, ...orientedCell(c.x, c.y, c.z, axis) }
    fresh.push(tile)
    return tile
  })
  joinBlockPlans(previous.cells, fresh, stroke, axis)
  const pruned = fresh.some(c => c.patches && c.patches.length === 0)
  return { ...next, cells: pruned ? cells.filter(c => !(c.patches && c.patches.length === 0)) : cells }
}
