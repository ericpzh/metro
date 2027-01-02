// Derived oriented face tiling for the z = 0 ground plane.
//
// At z = GROUND_Z (0), the ground slab itself stays native 0° (for object
// placement, digging voids, side faces, walking, and zones), while:
//   * its `bottom` face (0 m ceiling) follows the rotated grid directly below it
//     (z in [belowBandZ, -1]);
//   * its `top` face (0 m floor/surface) follows the rotated grid directly above it
//     (z in [1, aboveBandZ], plus rotated roof modules and enclosed 1F rooms), if any.
//
// Together with the clipped remaining 0° ground cells, each face forms an exact,
// watertight, non-overlapping partition of the plain 0° ground slab G_0, allowing
// up to three independent orientation behaviors on the same 0 m block (top face,
// bottom face, and the native 0° block itself). Pure data — no DOM, no Three.js.

import {
  axisAddress,
  axisDegrees,
  axisStep,
  moduleAxisDegrees,
  orientedCell,
  orientedModuleCell,
} from './blockAxis.ts'
import {
  absolutePolygon,
  cellWorldPolygons,
  pointInPolygon,
  polygonBounds,
  stationPlanIndex,
  subtractPolygons,
  type PlanPolygon,
} from './blockPlans.ts'
import { registerDocumentCache } from './documentCaches.ts'
import { diffCellArrays } from './solidCellIndex.ts'
import { exitOpeningCells, isExitHeadHouse } from './exits.ts'
import { DEFAULT_FINISH } from './finishes.ts'
import { floorBand, floorHeightAt, type FloorDef } from './floors.ts'
import { glassModuleSpec, glassStandsOnFloor } from './glassPanels.ts'
import { GROUND_Z, groundWindow, trackCutsGround, type GroundBounds } from './ground.ts'
import { liftFootprintCells, liftLevels } from './lifts.ts'
import { rampOpeningsInWindow, stationRampSlopeCuts } from './openings.ts'
import { stairTurnCells } from './stairs.ts'
import { railPoint, rotateLocal, trackDepth, turnoutAt, type TrackModule } from './track.ts'
import { tunnelCells } from './tunnel.ts'
import {
  packKey,
  shapeOf,
  type Cell,
  type FinishId,
  type GroundFaceFinish,
  type GroundFaceTarget,
  type Module,
} from './types.ts'

export const GROUND_FACE_CHUNK = 16
const MAX_ENCLOSURE_GRID = 1_000_000

export interface GroundFaceTile {
  readonly face: 'top' | 'bottom'
  readonly axis: number
  readonly x: number
  readonly y: number
  readonly plan: [number, number, number, number, number, number, number, number]
  readonly planUv?: [number, number]
  readonly polys: readonly PlanPolygon[]
  readonly patches?: readonly (readonly number[])[]
  readonly x0: number
  readonly y0: number
  readonly x1: number
  readonly y1: number
  readonly cx: number
  readonly cy: number
}

export interface GroundFaceLayer {
  readonly face: 'top' | 'bottom'
  readonly tiles: readonly GroundFaceTile[]
  readonly byKey: ReadonlyMap<string, GroundFaceTile>
  readonly buckets: ReadonlyMap<number, readonly GroundFaceTile[]>
  readonly chunks: ReadonlySet<number>
  readonly tilesByChunk: ReadonlyMap<number, readonly GroundFaceTile[]>
  tilesInBox(x0: number, y0: number, x1: number, y1: number): GroundFaceTile[]
  hasTileNear(bx: number, by: number): boolean
}

export interface GroundFaceField {
  readonly top: GroundFaceLayer | null
  readonly bottom: GroundFaceLayer | null
  readonly hasAny: boolean
  readonly belowMinZ: number
  readonly aboveMaxZ: number
}

export function groundFaceKey(face: 'top' | 'bottom', axis: number, x: number, y: number): string {
  return `${face === 'top' ? 't' : 'b'}:${axis}:${x},${y}`
}

export function groundFaceTargetKey(target: GroundFaceTarget): string {
  return groundFaceKey(target.face, target.axis, target.x, target.y)
}

export function normalizeGroundFaces(raw: unknown): GroundFaceFinish[] | undefined {
  if (!Array.isArray(raw) || raw.length === 0) return undefined
  const byKey = new Map<string, GroundFaceFinish>()
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue
    const rec = item as Partial<GroundFaceFinish>
    if (rec.face !== 'top' && rec.face !== 'bottom') continue
    if (typeof rec.axis !== 'number' || !Number.isInteger(rec.axis)) continue
    const axis = axisDegrees(rec.axis)
    if (axis <= 0) continue
    if (typeof rec.x !== 'number' || !Number.isInteger(rec.x) || !Number.isFinite(rec.x)) continue
    if (typeof rec.y !== 'number' || !Number.isInteger(rec.y) || !Number.isFinite(rec.y)) continue
    if (typeof rec.finish !== 'string' || rec.finish.length === 0) continue
    byKey.set(groundFaceKey(rec.face, axis, rec.x, rec.y), {
      face: rec.face,
      axis,
      x: rec.x,
      y: rec.y,
      finish: rec.finish,
    })
  }
  if (byKey.size === 0) return undefined
  return [...byKey.values()]
}

const finishMapCache = new WeakMap<readonly GroundFaceFinish[], ReadonlyMap<string, FinishId>>()
const EMPTY_FINISH_MAP: ReadonlyMap<string, FinishId> = new Map()

export function groundFaceFinishMap(groundFaces?: readonly GroundFaceFinish[]): ReadonlyMap<string, FinishId> {
  if (!groundFaces || groundFaces.length === 0) return EMPTY_FINISH_MAP
  let map = finishMapCache.get(groundFaces)
  if (!map) {
    const built = new Map<string, FinishId>()
    for (let i = 0; i < groundFaces.length; i++) {
      const gf = groundFaces[i]!
      built.set(groundFaceKey(gf.face, gf.axis, gf.x, gf.y), gf.finish)
    }
    finishMapCache.set(groundFaces, built)
    map = built
  }
  return map
}

export function resolveGroundFaceFinish(
  groundFacesMap: ReadonlyMap<string, FinishId>,
  legacyCellFinish: (x: number, y: number, face: 'top' | 'bottom') => FinishId | undefined,
  tile: Pick<GroundFaceTile, 'face' | 'axis' | 'x' | 'y' | 'cx' | 'cy'>,
): FinishId {
  const explicit = groundFacesMap.get(groundFaceKey(tile.face, tile.axis, tile.x, tile.y))
  if (explicit !== undefined) return explicit
  const legacy = legacyCellFinish(Math.floor(tile.cx), Math.floor(tile.cy), tile.face)
  return legacy ?? DEFAULT_FINISH[tile.face]
}

export function groundFaceTileAtWorld(
  layer: GroundFaceLayer | null | undefined,
  wx: number,
  wy: number,
  tol = 1e-4,
): GroundFaceTile | undefined {
  if (!layer) return undefined
  const bx = Math.floor(wx), by = Math.floor(wy)
  const list = layer.buckets.get(packKey(bx, by, GROUND_Z))
  if (!list) return undefined
  for (let i = 0; i < list.length; i++) {
    const tile = list[i]!
    if (wx < tile.x0 - tol || wx > tile.x1 + tol || wy < tile.y0 - tol || wy > tile.y1 + tol) continue
    for (let p = 0; p < tile.polys.length; p++) {
      if (pointInPolygon(wx, wy, tile.polys[p]!, tol)) return tile
    }
  }
  return undefined
}

function tilePolysBoundsCentroid(polys: readonly PlanPolygon[]): {
  x0: number; y0: number; x1: number; y1: number; cx: number; cy: number
} {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity
  let totalArea = 0, sumX = 0, sumY = 0
  for (let p = 0; p < polys.length; p++) {
    const poly = polys[p]!
    const [px0, py0, px1, py1] = polygonBounds(poly)
    if (px0 < x0) x0 = px0
    if (py0 < y0) y0 = py0
    if (px1 > x1) x1 = px1
    if (py1 > y1) y1 = py1
    if (poly.length >= 3) {
      const [ox, oy] = poly[0]!
      for (let i = 2; i < poly.length; i++) {
        const ax = poly[i - 1]![0] - ox, ay = poly[i - 1]![1] - oy
        const bx = poly[i]![0] - ox, by = poly[i]![1] - oy
        const a = (ax * by - ay * bx) * 0.5
        if (a <= 0) continue
        totalArea += a
        sumX += a * (ox + (ax + bx) / 3)
        sumY += a * (oy + (ay + by) / 3)
      }
    }
  }
  if (totalArea > 1e-8) return { x0, y0, x1, y1, cx: sumX / totalArea, cy: sumY / totalArea }
  return { x0, y0, x1, y1, cx: (x0 + x1) * 0.5, cy: (y0 + y1) * 0.5 }
}

function isSameQuadAsPlan(
  x: number,
  y: number,
  plan: readonly number[],
  polys: readonly PlanPolygon[],
): boolean {
  if (polys.length !== 1) return false
  const poly = polys[0]!
  if (poly.length !== 4) return false
  for (let i = 0; i < 4; i++) {
    if (Math.abs((poly[i]![0] - x) - plan[i * 2]!) > 1e-5 ||
        Math.abs((poly[i]![1] - y) - plan[i * 2 + 1]!) > 1e-5) {
      return false
    }
  }
  return true
}

function buildLayerIndex(face: 'top' | 'bottom', tiles: GroundFaceTile[]): GroundFaceLayer | null {
  if (tiles.length === 0) return null
  const byKey = new Map<string, GroundFaceTile>()
  const buckets = new Map<number, GroundFaceTile[]>()
  const chunks = new Set<number>()
  const tilesByChunk = new Map<number, GroundFaceTile[]>()
  for (let i = 0; i < tiles.length; i++) {
    const t = tiles[i]!
    byKey.set(groundFaceKey(face, t.axis, t.x, t.y), t)
    const bx0 = Math.floor(t.x0 - 0.05), bx1 = Math.floor(t.x1 + 0.05)
    const by0 = Math.floor(t.y0 - 0.05), by1 = Math.floor(t.y1 + 0.05)
    for (let bx = bx0; bx <= bx1; bx++) {
      for (let by = by0; by <= by1; by++) {
        const bk = packKey(bx, by, GROUND_Z)
        let list = buckets.get(bk)
        if (!list) buckets.set(bk, list = [])
        list.push(t)
      }
    }
    const cx0 = Math.floor(t.x0 / GROUND_FACE_CHUNK) * GROUND_FACE_CHUNK
    const cx1 = Math.floor(t.x1 / GROUND_FACE_CHUNK) * GROUND_FACE_CHUNK
    const cy0 = Math.floor(t.y0 / GROUND_FACE_CHUNK) * GROUND_FACE_CHUNK
    const cy1 = Math.floor(t.y1 / GROUND_FACE_CHUNK) * GROUND_FACE_CHUNK
    for (let cx = cx0; cx <= cx1; cx += GROUND_FACE_CHUNK) {
      for (let cy = cy0; cy <= cy1; cy += GROUND_FACE_CHUNK) {
        chunks.add(packKey(cx, cy, 0))
      }
    }
    const ownChunk = packKey(
      Math.floor(t.cx / GROUND_FACE_CHUNK) * GROUND_FACE_CHUNK,
      Math.floor(t.cy / GROUND_FACE_CHUNK) * GROUND_FACE_CHUNK,
      0,
    )
    chunks.add(ownChunk)
    let cList = tilesByChunk.get(ownChunk)
    if (!cList) tilesByChunk.set(ownChunk, cList = [])
    cList.push(t)
  }
  return {
    face,
    tiles,
    byKey,
    buckets,
    chunks,
    tilesByChunk,
    hasTileNear(bx: number, by: number): boolean {
      return buckets.has(packKey(bx, by, GROUND_Z))
    },
    tilesInBox(x0: number, y0: number, x1: number, y1: number): GroundFaceTile[] {
      const bx0 = Math.floor(x0 - 0.05), bx1 = Math.floor(x1 + 0.05)
      const by0 = Math.floor(y0 - 0.05), by1 = Math.floor(y1 + 0.05)
      const out: GroundFaceTile[] = []
      let seen: Set<GroundFaceTile> | undefined
      for (let bx = bx0; bx <= bx1; bx++) {
        for (let by = by0; by <= by1; by++) {
          const list = buckets.get(packKey(bx, by, GROUND_Z))
          if (!list) continue
          for (let i = 0; i < list.length; i++) {
            const t = list[i]!
            if (t.x1 < x0 - 0.05 || t.x0 > x1 + 0.05 || t.y1 < y0 - 0.05 || t.y0 > y1 + 0.05) continue
            if (!seen) {
              if (out.length === 0) { out.push(t); continue }
              if (out.length === 1 && out[0] === t) continue
              seen = new Set(out)
            }
            if (seen.has(t)) continue
            seen.add(t)
            out.push(t)
          }
        }
      }
      return out
    },
  }
}

function collectAngledGradeTrackCuts(modules: readonly Module[]): PlanPolygon[] {
  const cuts: PlanPolygon[] = []
  for (let i = 0; i < modules.length; i++) {
    const m = modules[i]!
    if (m.type !== 'track' || m.z !== GROUND_Z) continue
    if (Number.isInteger(m.rot ?? 0) && !m.diversion) continue
    const d = trackDepth(m), cy = (d - 1) / 2
    if (!m.diversion) {
      const corner = (u: number, v: number): [number, number] => {
        const [px, py] = railPoint(m, u, v)
        return [px + 0.5, py + 0.5]
      }
      cuts.push([corner(-0.5, -0.5), corner(m.w - 0.5, -0.5), corner(m.w - 0.5, d - 0.5), corner(-0.5, d - 0.5)])
    } else {
      const steps = Math.max(2, Math.ceil(m.w * 2))
      const pt = (step: number, side: number): [number, number] => {
        const lx = (m.w * step) / steps - 0.5
        const { shift, slope } = turnoutAt(m, lx)
        const off = (side * d) / 2 / Math.hypot(1, slope)
        const [px, py] = railPoint(m, lx - off * slope, cy + shift + off)
        return [px + 0.5, py + 0.5]
      }
      for (let s = 0; s < steps; s++) {
        cuts.push([pt(s, -1), pt(s + 1, -1), pt(s + 1, 1), pt(s, 1)])
      }
    }
  }
  return cuts
}

/** Collect oriented `(x, y)` tile addresses covered by a rotated module in `[zMin, zMax]`. */
function collectRotatedModuleFootprints(
  modules: readonly Module[],
  face: 'top' | 'bottom',
  zMin: number,
  zMax: number,
): {
  directByAxis: Map<number, Array<[number, number]>>
  barrierByAxis: Map<number, Array<[number, number]>>
} {
  const directByAxis = new Map<number, Array<[number, number]>>()
  const barrierByAxis = new Map<number, Array<[number, number]>>()
  const push = (map: Map<number, Array<[number, number]>>, axis: number, x: number, y: number): void => {
    let list = map.get(axis)
    if (!list) map.set(axis, list = [])
    list.push([x, y])
  }

  for (let i = 0; i < modules.length; i++) {
    const m = modules[i]!
    const axis = moduleAxisDegrees(m)
    if (axis <= 0) continue

    if (face === 'top') {
      if (m.type === 'roof' && m.z >= GROUND_Z && m.z <= zMax) {
        const w = Math.max(1, Math.round(m.w || 1))
        const d = Math.max(1, Math.round(m.d || 1))
        const rot = ((Math.round(m.rot ?? 0) % 4) + 4) % 4
        for (let lx = 0; lx < w; lx++) {
          for (let ly = 0; ly < d; ly++) {
            const [rx, ry] = rotateLocal(rot, lx, ly)
            const [ox, oy] = orientedModuleCell(m, m.x + rx, m.y + ry, GROUND_Z)
            push(directByAxis, axis, ox, oy)
          }
        }
        continue
      }
      const isDoor = m.type === 'door' && m.z === GROUND_Z
      const isCurtain = m.type === 'glass' && m.z === GROUND_Z &&
        glassStandsOnFloor(glassModuleSpec(m.cfg?.variant, m.cfg?.curtainHeight))
      if (isDoor || isCurtain) {
        const w = Math.max(1, Math.round(m.w || 1))
        const rot = ((Math.round(m.rot ?? 0) % 4) + 4) % 4
        for (let lx = 0; lx < w; lx++) {
          const [rx, ry] = rotateLocal(rot, lx, 0)
          const [ox, oy] = orientedModuleCell(m, m.x + rx, m.y + ry, GROUND_Z)
          push(barrierByAxis, axis, ox, oy)
        }
      }
      continue
    }

    // face === 'bottom': vertical circulation / openings in the storey below z = 0
    if (m.type === 'escalator' || m.type === 'walkway' || m.type === 'stair') {
      const fromZ = Math.min(m.from.z, m.to.z)
      const toZ = Math.max(m.from.z, m.to.z)
      if (toZ < zMin || fromZ > zMax) continue
      const lx0 = Math.floor(Math.min(m.from.x, m.to.x))
      const lx1 = Math.ceil(Math.max(m.from.x, m.to.x))
      const ly0 = Math.floor(Math.min(m.from.y, m.to.y))
      const ly1 = Math.ceil(Math.max(m.from.y, m.to.y))
      const width = Math.max(1, Math.round(m.cfg.width || 1))
      const pad = Math.max(1, Math.ceil(width * 0.5))
      if ((lx1 - lx0 + 2 * pad + 1) * (ly1 - ly0 + 2 * pad + 1) <= 512) {
        for (let lx = lx0 - pad; lx <= lx1 + pad; lx++) {
          for (let ly = ly0 - pad; ly <= ly1 + pad; ly++) {
            const [ox, oy] = orientedModuleCell(m, lx, ly, GROUND_Z)
            push(directByAxis, axis, ox, oy)
          }
        }
      }
      continue
    }
    if (m.type === 'lift') {
      const fromZ = Math.min(m.from.z, m.to.z)
      const toZ = Math.max(m.from.z, m.to.z)
      if (toZ < zMin || fromZ > zMax) continue
      for (const [fx, fy] of liftFootprintCells(m)) {
        const [ox, oy] = orientedModuleCell(m, fx, fy, GROUND_Z)
        push(directByAxis, axis, ox, oy)
      }
    }
  }
  return { directByAxis, barrierByAxis }
}

/** 2D enclosed interior fill in an axis's own `(u, v)` integer grid. */
function findEnclosedLocalTiles(occupiedUV: ReadonlySet<number>, u0: number, u1: number, v0: number, v1: number): Array<[number, number]> {
  const spanU = u1 - u0 + 1
  const spanV = v1 - v0 + 1
  if (spanU < 3 || spanV < 3) return []
  const W = spanU + 2
  const H = spanV + 2
  if (W * H > MAX_ENCLOSURE_GRID) return []
  const grid = new Uint8Array(W * H)
  const offU = u0 - 1
  const offV = v0 - 1
  for (const key of occupiedUV) {
    const u = Math.floor(key / 8192) - 4096
    const v = (key % 8192) - 4096
    const gu = u - offU
    const gv = v - offV
    if (gu >= 0 && gu < W && gv >= 0 && gv < H) grid[gv * W + gu] = 1
  }
  // BFS from exterior border (0, 0).
  const queue = new Int32Array(W * H)
  let head = 0, tail = 0
  grid[0] = 2
  queue[tail++] = 0
  while (head < tail) {
    const idx = queue[head++]!
    const gu = idx % W
    const gv = (idx - gu) / W
    if (gu + 1 < W && grid[idx + 1] === 0) { grid[idx + 1] = 2; queue[tail++] = idx + 1 }
    if (gu > 0 && grid[idx - 1] === 0) { grid[idx - 1] = 2; queue[tail++] = idx - 1 }
    if (gv + 1 < H && grid[idx + W] === 0) { grid[idx + W] = 2; queue[tail++] = idx + W }
    if (gv > 0 && grid[idx - W] === 0) { grid[idx - W] = 2; queue[tail++] = idx - W }
  }
  const enclosed: Array<[number, number]> = []
  for (let gv = 1; gv < H - 1; gv++) {
    const row = gv * W
    for (let gu = 1; gu < W - 1; gu++) {
      if (grid[row + gu] === 0) enclosed.push([gu + offU, gv + offV])
    }
  }
  return enclosed
}

const packUV = (u: number, v: number): number => (u + 4096) * 8192 + (v + 4096)

const fieldCache = new WeakMap<
  readonly Cell[],
  WeakMap<readonly Module[], Map<string, GroundFaceField | null>>
>()

interface LastGroundFaceField {
  cells: readonly Cell[]
  modules: readonly Module[]
  fKey: string
  belowMinZ: number
  aboveMaxZ: number
  win: GroundBounds | null
  field: GroundFaceField | null
}
let lastGroundFaceField: LastGroundFaceField | null = null

function sameBounds(a: GroundBounds | null, b: GroundBounds | null): boolean {
  if (a === b) return true
  if (!a || !b) return false
  return a.x0 === b.x0 && a.x1 === b.x1 && a.y0 === b.y0 && a.y1 === b.y1
}

function samePlanArray(a?: readonly number[], b?: readonly number[]): boolean {
  if (a === b) return true
  if (!a || !b || a.length !== b.length) return false
  for (let i = 0; i < a.length; i++) if (Math.abs(a[i]! - b[i]!) > 1e-6) return false
  return true
}

function samePatches(a?: readonly (readonly number[])[], b?: readonly (readonly number[])[]): boolean {
  if (a === b) return true
  if (!a || !b || a.length !== b.length) return false
  for (let i = 0; i < a.length; i++) if (!samePlanArray(a[i], b[i])) return false
  return true
}

function canReuseLastField(
  last: LastGroundFaceField,
  cells: readonly Cell[],
  modules: readonly Module[],
  explicitWindow?: GroundBounds,
): boolean {
  const diff = diffCellArrays(last.cells, cells)
  if (!diff) return false
  if (diff.removed.length === 0 && diff.added.length === 0) return true
  if (diff.removed.length + diff.added.length > 128) return false

  const removedByKey = new Map<number, Cell>()
  for (const c of diff.removed) removedByKey.set(packKey(c.x, c.y, c.z), c)
  const addedByKey = new Map<number, Cell>()
  for (const c of diff.added) addedByKey.set(packKey(c.x, c.y, c.z), c)

  const changedFootprint: Cell[] = []
  const checkCell = (c: Cell, otherMap: Map<number, Cell>): boolean => {
    const k = packKey(c.x, c.y, c.z)
    const twin = otherMap.get(k)
    if (c.z === GROUND_Z) {
      // Plain 0° z = 0 cell whose solidness, plan-ness, and shape did not change (e.g. paint/zone edit).
      if (
        twin &&
        c.fill === 'solid' && twin.fill === 'solid' &&
        !c.plan && !twin.plan &&
        shapeOf(c) === null && shapeOf(twin) === null
      ) return true
      return false
    }
    if (c.z < last.belowMinZ || c.z > last.aboveMaxZ) return true
    if (
      twin &&
      c.fill === twin.fill &&
      (c.axis ?? 0) === (twin.axis ?? 0) &&
      samePlanArray(c.plan, twin.plan) &&
      samePatches(c.patches, twin.patches) &&
      (c.tags?.length ? shapeOf(c) : null) === (twin.tags?.length ? shapeOf(twin) : null)
    ) return true
    if (c.fill !== 'solid') return true
    changedFootprint.push(c)
    return true
  }

  for (const c of diff.removed) if (!checkCell(c, addedByKey)) return false
  for (const c of diff.added) if (!checkCell(c, removedByKey)) return false

  if (last.field) {
    const curWin = explicitWindow ?? groundWindow(cells, modules)
    if (!sameBounds(last.win, curWin)) return false
  }
  if (changedFootprint.length === 0) return true
  if (!last.field) {
    // If previously null, reuse only if no added cell introduces a rotated plan in [belowMinZ, aboveMaxZ].
    for (const c of changedFootprint) if (c.plan) return false
    return true
  }

  // Only allow skipping recompute when every footprint-changing cell in [belowMinZ, aboveMaxZ]
  // is an unpatched rotated cell that already has another solid cell at the exact same
  // (x, y, axis, plan) in the same half-space (above/below z=0) in `cells` AND no other-axis
  // cell overlaps its bounding box in that half-space.
  const planIdx = stationPlanIndex(cells)
  for (const c of changedFootprint) {
    if (!c.axis || !c.plan || c.patches) return false
    const isBelow = c.z < GROUND_Z
    const zLo = isBelow ? last.belowMinZ : GROUND_Z + 1
    const zHi = isBelow ? GROUND_Z - 1 : last.aboveMaxZ
    const axis = axisDegrees(c.axis)
    let hasShadowTwin = false
    for (let z = zLo; z <= zHi; z++) {
      if (z === c.z) continue
      const existing = planIdx?.planByKey.get(packKey(c.x, c.y, z))
      if (existing && existing.fill === 'solid' && !existing.patches &&
          existing.axis && axisDegrees(existing.axis) === axis && samePlanArray(existing.plan, c.plan)) {
        hasShadowTwin = true
        break
      }
    }
    if (!hasShadowTwin) return false
    // Ensure no other-axis (including 0°) cell overlaps c's 2D footprint in [zLo, zHi].
    const poly = absolutePolygon(c, c.plan)
    const [x0, y0, x1, y1] = polygonBounds(poly)
    const bx0 = Math.floor(x0 - 0.1), bx1 = Math.floor(x1 + 0.1)
    const by0 = Math.floor(y0 - 0.1), by1 = Math.floor(y1 + 0.1)
    for (let i = 0; i < cells.length; i++) {
      const o = cells[i]!
      if (o.fill !== 'solid' || o.z < zLo || o.z > zHi) continue
      const oAxis = o.axis ? axisDegrees(o.axis) : 0
      if (oAxis === axis) continue
      if (o.x >= bx0 - 2 && o.x <= bx1 + 2 && o.y >= by0 - 2 && o.y <= by1 + 2) return false
    }
  }
  return true
}

function floorsKey(floors?: readonly FloorDef[], levelBase = 0, storeyHeight = 5, win?: GroundBounds): string {
  const fPart = floors ? floors.map((f) => f.z).join(',') : `b${levelBase}h${storeyHeight}`
  const wPart = win ? `|${win.x0},${win.x1},${win.y0},${win.y1}` : ''
  return fPart + wPart
}

/**
 * Derive the oriented `bottom` (0 m ceiling) and `top` (0 m floor/surface) face
 * tilings for the plain 0° `z = 0` ground plane from the rotated grids directly
 * below (`z in [belowBandZ, -1]`) and above (`z in [1, aboveBandZ]`).
 *
 * Returns `null` immediately on pure-0° stations (zero overhead).
 */
export function buildGroundFaceField(
  cells: readonly Cell[],
  modules: readonly Module[],
  floors?: readonly FloorDef[],
  levelBase = 0,
  storeyHeight = 5,
  explicitWindow?: GroundBounds,
): GroundFaceField | null {
  const fKey = floorsKey(floors, levelBase, storeyHeight, explicitWindow)
  let byMod = fieldCache.get(cells)
  if (!byMod) fieldCache.set(cells, byMod = new WeakMap())
  let byFloor = byMod.get(modules)
  if (!byFloor) byMod.set(modules, byFloor = new Map())
  if (byFloor.has(fKey)) return byFloor.get(fKey)!

  if (
    lastGroundFaceField &&
    lastGroundFaceField.modules === modules &&
    lastGroundFaceField.fKey === fKey &&
    canReuseLastField(lastGroundFaceField, cells, modules, explicitWindow)
  ) {
    byFloor.set(fKey, lastGroundFaceField.field)
    lastGroundFaceField = { ...lastGroundFaceField, cells }
    return lastGroundFaceField.field
  }

  const belowMinZ = floorBand(GROUND_Z - 1, floors, levelBase, storeyHeight)
  const aboveMaxZ = Math.max(
    GROUND_Z + 1,
    floorBand(GROUND_Z, floors, levelBase, storeyHeight) + floorHeightAt(GROUND_Z, floors, levelBase, storeyHeight),
  )

  const planIdx = stationPlanIndex(cells)
  let hasRotatedBelow = false
  let hasRotatedAbove = false
  if (planIdx) {
    for (let z = belowMinZ; z <= GROUND_Z - 1; z++) {
      if (planIdx.hasPlansOnLevel(z)) { hasRotatedBelow = true; break }
    }
    for (let z = GROUND_Z + 1; z <= aboveMaxZ; z++) {
      if (planIdx.hasPlansOnLevel(z)) { hasRotatedAbove = true; break }
    }
  }
  let hasRotatedRoof = false
  if (!hasRotatedAbove) {
    for (let i = 0; i < modules.length; i++) {
      const m = modules[i]!
      if (m.type === 'roof' && m.z >= GROUND_Z && m.z <= aboveMaxZ && moduleAxisDegrees(m) > 0) {
        hasRotatedRoof = true
        break
      }
    }
  }

  if (!hasRotatedBelow && !hasRotatedAbove && !hasRotatedRoof) {
    byFloor.set(fKey, null)
    lastGroundFaceField = { cells, modules, fKey, belowMinZ, aboveMaxZ, win: null, field: null }
    return null
  }

  const gw = explicitWindow ?? groundWindow(cells, modules)

  // Build plain 0° ground plane coverage G_0 at z = GROUND_Z.
  const nonPlainZero = new Set<number>()
  const gradeCutterPolys: PlanPolygon[] = collectAngledGradeTrackCuts(modules)
  const slopeCuts = stationRampSlopeCuts(modules)
  for (const [sk] of slopeCuts) {
    // Only care about z = GROUND_Z slope cuts.
    if ((sk % 8192) - 4096 === GROUND_Z) nonPlainZero.add(sk)
  }
  for (const opening of rampOpeningsInWindow(modules, GROUND_Z, gw)) {
    const comma = opening.indexOf(',')
    const ox = Number(opening.slice(0, comma))
    const oy = Number(opening.slice(comma + 1))
    nonPlainZero.add(packKey(ox, oy, GROUND_Z))
  }
  for (let i = 0; i < modules.length; i++) {
    const m = modules[i]!
    if (m.type === 'track' && trackCutsGround(m)) {
      for (const [tx, ty] of tunnelCells(m as TrackModule)) nonPlainZero.add(packKey(tx, ty, GROUND_Z))
      continue
    }
    if (m.type === 'exit' && isExitHeadHouse(m) && m.z === GROUND_Z) {
      for (const [ex, ey] of exitOpeningCells(m, modules)) nonPlainZero.add(packKey(ex, ey, GROUND_Z))
      continue
    }
    if (m.type === 'lift') {
      const lo = Math.min(m.from.z, m.to.z)
      if (GROUND_Z > lo && liftLevels(m).includes(GROUND_Z)) {
        for (const [lx, ly] of liftFootprintCells(m)) nonPlainZero.add(packKey(lx, ly, GROUND_Z))
      }
      continue
    }
    if (m.type === 'stair') {
      for (const pt of stairTurnCells(m)) {
        if (pt.z === GROUND_Z) nonPlainZero.add(packKey(pt.x, pt.y, GROUND_Z))
      }
    }
  }
  for (let i = 0; i < cells.length; i++) {
    const c = cells[i]!
    if (c.z !== GROUND_Z) continue
    const ck = packKey(c.x, c.y, GROUND_Z)
    if (c.fill !== 'solid') {
      nonPlainZero.add(ck)
      continue
    }
    if (c.plan) {
      nonPlainZero.add(ck)
      for (const poly of cellWorldPolygons(c)) gradeCutterPolys.push(poly)
      continue
    }
    if (c.tags?.length && shapeOf(c) !== null) {
      nonPlainZero.add(ck)
    }
  }

  const gradeCutterBuckets = new Map<number, PlanPolygon[]>()
  for (let i = 0; i < gradeCutterPolys.length; i++) {
    const poly = gradeCutterPolys[i]!
    const [px0, py0, px1, py1] = polygonBounds(poly)
    const bx0 = Math.floor(px0 - 0.05), bx1 = Math.floor(px1 + 0.05)
    const by0 = Math.floor(py0 - 0.05), by1 = Math.floor(py1 + 0.05)
    for (let bx = bx0; bx <= bx1; bx++) {
      for (let by = by0; by <= by1; by++) {
        const bk = packKey(bx, by, GROUND_Z)
        let list = gradeCutterBuckets.get(bk)
        if (!list) gradeCutterBuckets.set(bk, list = [])
        list.push(poly)
      }
    }
  }

  const clipToPlainGround = (
    polys: PlanPolygon[],
    x0: number,
    y0: number,
    x1: number,
    y1: number,
  ): PlanPolygon[] => {
    if (x1 <= gw.x0 + 1e-6 || x0 >= gw.x1 + 1 - 1e-6 || y1 <= gw.y0 + 1e-6 || y0 >= gw.y1 + 1 - 1e-6) {
      return []
    }
    let cutters: PlanPolygon[] | undefined
    let seenCutters: Set<PlanPolygon> | undefined
    const bx0 = Math.floor(x0 - 0.05), bx1 = Math.floor(x1 + 0.05)
    const by0 = Math.floor(y0 - 0.05), by1 = Math.floor(y1 + 0.05)
    for (let bx = bx0; bx <= bx1; bx++) {
      for (let by = by0; by <= by1; by++) {
        const bk = packKey(bx, by, GROUND_Z)
        if (bx < gw.x0 || bx > gw.x1 || by < gw.y0 || by > gw.y1 || nonPlainZero.has(bk)) {
          cutters ??= []
          cutters.push([[bx, by], [bx + 1, by], [bx + 1, by + 1], [bx, by + 1]])
        }
        const gList = gradeCutterBuckets.get(bk)
        if (gList) {
          cutters ??= []
          for (let i = 0; i < gList.length; i++) {
            const p = gList[i]!
            if (!seenCutters) {
              if (cutters.includes(p)) continue
              if (cutters.length > 4) seenCutters = new Set(cutters)
            } else if (seenCutters.has(p)) {
              continue
            }
            cutters.push(p)
            seenCutters?.add(p)
          }
        }
      }
    }
    if (!cutters || cutters.length === 0) return polys
    return subtractPolygons(polys, cutters)
  }

  // Partition solid cells in [belowMinZ, aboveMaxZ] by z once.
  const cellsByZ = new Map<number, Cell[]>()
  for (let i = 0; i < cells.length; i++) {
    const c = cells[i]!
    if (c.fill !== 'solid' || c.z === GROUND_Z) continue
    if (c.z < belowMinZ || c.z > aboveMaxZ) continue
    if (c.z < GROUND_Z && !hasRotatedBelow) continue
    if (c.z > GROUND_Z && !hasRotatedAbove && !hasRotatedRoof) continue
    let list = cellsByZ.get(c.z)
    if (!list) cellsByZ.set(c.z, list = [])
    list.push(c)
  }

  const buildLayer = (face: 'top' | 'bottom'): GroundFaceLayer | null => {
    const zMin = face === 'bottom' ? belowMinZ : GROUND_Z + 1
    const zMax = face === 'bottom' ? GROUND_Z - 1 : aboveMaxZ
    const { directByAxis: modDirect, barrierByAxis: modBarrier } = collectRotatedModuleFootprints(
      modules, face, zMin, zMax,
    )

    // Claims indexed by world integer tile (bx, by) for cross-axis disjointness.
    // axis === 0 marks 0° claims; axis > 0 marks rotated tile claims.
    const claimedBuckets = new Map<number, Array<{ axis: number; poly: PlanPolygon }>>()
    const recordClaim = (axis: number, polys: readonly PlanPolygon[]): void => {
      for (let i = 0; i < polys.length; i++) {
        const poly = polys[i]!
        const [px0, py0, px1, py1] = polygonBounds(poly)
        const bx0 = Math.floor(px0 - 0.05), bx1 = Math.floor(px1 + 0.05)
        const by0 = Math.floor(py0 - 0.05), by1 = Math.floor(py1 + 0.05)
        for (let bx = bx0; bx <= bx1; bx++) {
          for (let by = by0; by <= by1; by++) {
            const bk = packKey(bx, by, GROUND_Z)
            let list = claimedBuckets.get(bk)
            if (!list) claimedBuckets.set(bk, list = [])
            list.push({ axis, poly })
          }
        }
      }
    }
    const subtractOtherAxes = (axis: number, polys: PlanPolygon[], x0: number, y0: number, x1: number, y1: number): PlanPolygon[] => {
      let cutters: PlanPolygon[] | undefined
      let seen: Set<PlanPolygon> | undefined
      const bx0 = Math.floor(x0 - 0.05), bx1 = Math.floor(x1 + 0.05)
      const by0 = Math.floor(y0 - 0.05), by1 = Math.floor(y1 + 0.05)
      for (let bx = bx0; bx <= bx1; bx++) {
        for (let by = by0; by <= by1; by++) {
          const list = claimedBuckets.get(packKey(bx, by, GROUND_Z))
          if (!list) continue
          for (let i = 0; i < list.length; i++) {
            const item = list[i]!
            if (item.axis === axis) continue
            if (!seen) {
              if (cutters && cutters.includes(item.poly)) continue
              if (cutters && cutters.length > 4) seen = new Set(cutters)
            } else if (seen.has(item.poly)) {
              continue
            }
            cutters ??= []
            cutters.push(item.poly)
            seen?.add(item.poly)
          }
        }
      }
      if (!cutters || cutters.length === 0) return polys
      return subtractPolygons(polys, cutters)
    }

    const acceptedKeys = new Set<string>()
    const acceptedTiles: GroundFaceTile[] = []
    // Per rotated axis: occupied local (u, v) tiles for interior enclosure fill.
    const axisOccupiedUV = new Map<number, { set: Set<number>; u0: number; u1: number; v0: number; v1: number }>()
    const markUV = (axis: number, x: number, y: number): void => {
      const [u, v] = axisAddress(axis, [x, y, 0], true)
      let rec = axisOccupiedUV.get(axis)
      if (!rec) axisOccupiedUV.set(axis, rec = { set: new Set(), u0: u, u1: u, v0: v, v1: v })
      rec.set.add(packUV(u, v))
      if (u < rec.u0) rec.u0 = u
      if (u > rec.u1) rec.u1 = u
      if (v < rec.v0) rec.v0 = v
      if (v > rec.v1) rec.v1 = v
    }

    const tryAcceptTile = (
      axis: number,
      x: number,
      y: number,
      plan: [number, number, number, number, number, number, number, number],
      rawPolys: PlanPolygon[],
      planUv?: [number, number],
    ): void => {
      const tk = groundFaceKey(face, axis, x, y)
      if (acceptedKeys.has(tk)) return
      if (rawPolys.length === 0) return
      const b0 = tilePolysBoundsCentroid(rawPolys)
      let polys = subtractOtherAxes(axis, rawPolys, b0.x0, b0.y0, b0.x1, b0.y1)
      if (polys.length === 0) return
      const b1 = polys === rawPolys ? b0 : tilePolysBoundsCentroid(polys)
      polys = clipToPlainGround(polys, b1.x0, b1.y0, b1.x1, b1.y1)
      if (polys.length === 0) return
      const b2 = polys === rawPolys ? b0 : tilePolysBoundsCentroid(polys)
      const unchanged = isSameQuadAsPlan(x, y, plan, polys)
      const patches = unchanged
        ? undefined
        : polys.map((poly) => poly.flatMap(([px, py]) => [px - x, py - y]))
      acceptedKeys.add(tk)
      recordClaim(axis, polys)
      acceptedTiles.push({
        face,
        axis,
        x,
        y,
        plan,
        ...(planUv ? { planUv } : {}),
        polys,
        ...(patches ? { patches } : {}),
        x0: b2.x0,
        y0: b2.y0,
        x1: b2.x1,
        y1: b2.y1,
        cx: b2.cx,
        cy: b2.cy,
      })
    }

    // Walk z levels closest to z = 0 first:
    // bottom: -1, -2, ..., belowMinZ; top: +1, +2, ..., aboveMaxZ.
    const zOrder: number[] = []
    if (face === 'bottom') {
      for (let z = GROUND_Z - 1; z >= belowMinZ; z--) zOrder.push(z)
    } else {
      for (let z = GROUND_Z + 1; z <= aboveMaxZ; z++) zOrder.push(z)
    }

    for (let zi = 0; zi < zOrder.length; zi++) {
      const z = zOrder[zi]!
      const list = cellsByZ.get(z)
      if (!list || list.length === 0) continue

      // First register 0° solid claims on this level so rotated cells at a multi-angle
      // seam stay cleanly disjoint from the 0° half of the same floor.
      const rotatedByAxis = new Map<number, Cell[]>()
      for (let i = 0; i < list.length; i++) {
        const c = list[i]!
        const axis = c.axis ? axisDegrees(c.axis) : 0
        if (axis === 0) {
          recordClaim(0, cellWorldPolygons(c))
        } else if (c.plan) {
          markUV(axis, c.x, c.y)
          let rList = rotatedByAxis.get(axis)
          if (!rList) rotatedByAxis.set(axis, rList = [])
          rList.push(c)
        }
      }

      if (rotatedByAxis.size === 0) continue
      const axes = [...rotatedByAxis.keys()].sort((a, b) => a - b)
      for (let ai = 0; ai < axes.length; ai++) {
        const axis = axes[ai]!
        const rList = rotatedByAxis.get(axis)!
        for (let i = 0; i < rList.length; i++) {
          const c = rList[i]!
          if (!c.plan) continue
          const rawPolys: PlanPolygon[] = c.patches
            ? c.patches.filter((p) => p.length >= 6).map((p) => absolutePolygon(c, p))
            : [absolutePolygon(c, c.plan)]
          tryAcceptTile(axis, c.x, c.y, c.plan, rawPolys, c.planUv)
        }
      }
    }

    // Add direct rotated module footprints (roofs above z = 0; escalators/stairs/walkways/lifts below z = 0)
    // and enclosure barriers (doors / floor-standing glass curtains on z = 0).
    for (const [axis, coords] of modDirect) {
      for (let i = 0; i < coords.length; i++) {
        const [x, y] = coords[i]!
        markUV(axis, x, y)
        const oc = orientedCell(x, y, GROUND_Z, axis)
        if (oc.plan) tryAcceptTile(axis, x, y, oc.plan, [absolutePolygon(oc, oc.plan)])
      }
    }
    for (const [axis, coords] of modBarrier) {
      for (let i = 0; i < coords.length; i++) {
        const [x, y] = coords[i]!
        markUV(axis, x, y)
      }
    }

    // Fill enclosed interiors per rotated axis (escalator/stair/lift wells in B1 floor,
    // unfloored rooms bounded by rotated walls at z = -1 or z = 1..4).
    const encAxes = [...axisOccupiedUV.keys()].sort((a, b) => a - b)
    for (let ai = 0; ai < encAxes.length; ai++) {
      const axis = encAxes[ai]!
      const rec = axisOccupiedUV.get(axis)!
      const enclosed = findEnclosedLocalTiles(rec.set, rec.u0, rec.u1, rec.v0, rec.v1)
      for (let i = 0; i < enclosed.length; i++) {
        const [u, v] = enclosed[i]!
        const [x, y] = axisAddress(axis, [u, v, GROUND_Z])
        const oc = orientedCell(x, y, GROUND_Z, axis)
        if (oc.plan) tryAcceptTile(axis, x, y, oc.plan, [absolutePolygon(oc, oc.plan)])
      }
    }

    return buildLayerIndex(face, acceptedTiles)
  }

  const bottom = hasRotatedBelow ? buildLayer('bottom') : null
  const top = (hasRotatedAbove || hasRotatedRoof) ? buildLayer('top') : null
  const result: GroundFaceField | null = (bottom || top)
    ? { top, bottom, hasAny: true, belowMinZ, aboveMaxZ }
    : null
  byFloor.set(fKey, result)
  lastGroundFaceField = { cells, modules, fKey, belowMinZ, aboveMaxZ, win: gw, field: result }
  return result
}

/** Step from a derived ground-face tile to its same-axis cardinal neighbor `(du, dv)`. */
export function groundFaceNeighborCoord(axis: number, x: number, y: number, du: number, dv: number): [number, number] {
  return axisStep(x, y, GROUND_Z, axis, du, dv)
}

registerDocumentCache((cells, modules, liveCells, liveModules) => {
  if (cells !== liveCells) fieldCache.delete(cells)
  if (modules !== liveModules) fieldCache.get(cells)?.delete(modules)
  if (lastGroundFaceField && (lastGroundFaceField.cells !== liveCells || lastGroundFaceField.modules !== liveModules)) {
    lastGroundFaceField = null
  }
})
