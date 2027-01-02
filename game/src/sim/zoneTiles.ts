// Oriented zone tiles: pure geometry & lookup helpers for painting zones in the
// player's current build orientation (`buildAxis`) independently of the underlying
// floor blocks' orientation (`cell.axis`).
//
// When a fence or wall is placed in one orientation (e.g. 0°) over a floor built
// in another orientation (e.g. 30°), storing oriented `ZoneTile` overlays lets the
// player paint crisp zones aligned to the fence without modifying floor geometry.
// Pure data — no DOM, no Three.js.

import { axisDegrees, orientedCell } from './blockAxis.ts'
import {
  absolutePolygon,
  cellWorldPolygons,
  pointInPolygon,
  polygonArea,
  polygonBounds,
  subtractPolygons,
  type PlanPolygon,
} from './blockPlans.ts'
import { DEFAULT_ZONE, ZONES, type Cell, type Module, type RoomKind, type Zone, type ZoneTile } from './types.ts'
import { zoneDisplayIndexOf, zoneOf, zoneSurfaceLift } from './zones.ts'

const EPS = 1e-8
const VALID_ZONES = new Set<string>(ZONES)
const VALID_ROOMS = new Set<string>(['store', 'toilet', 'office'])

export function zoneTileKey(axis: number, x: number, y: number, z: number): string {
  return `${axisDegrees(axis)}:${x},${y},${z}`
}

/** Validate and deduplicate a raw `zoneTiles` array on load, preserving paint order (last wins). */
export function normalizeZoneTiles(raw: unknown): ZoneTile[] | undefined {
  if (!Array.isArray(raw) || raw.length === 0) return undefined
  const out: ZoneTile[] = []
  const indexByKey = new Map<string, number>()
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue
    const rec = item as Partial<ZoneTile>
    if (typeof rec.axis !== 'number' || !Number.isFinite(rec.axis)) continue
    if (typeof rec.x !== 'number' || !Number.isInteger(rec.x) || !Number.isFinite(rec.x)) continue
    if (typeof rec.y !== 'number' || !Number.isInteger(rec.y) || !Number.isFinite(rec.y)) continue
    if (typeof rec.z !== 'number' || !Number.isInteger(rec.z) || !Number.isFinite(rec.z)) continue
    const axis = axisDegrees(rec.axis)
    const zone = typeof rec.zone === 'string' && VALID_ZONES.has(rec.zone) ? (rec.zone as Zone) : undefined
    const room = typeof rec.room === 'string' && VALID_ROOMS.has(rec.room) ? (rec.room as RoomKind) : undefined
    if (zone === undefined && room === undefined) continue
    const tile: ZoneTile = {
      axis,
      x: rec.x,
      y: rec.y,
      z: rec.z,
      ...(zone !== undefined ? { zone } : {}),
      ...(room !== undefined ? { room } : {}),
    }
    const key = zoneTileKey(axis, rec.x, rec.y, rec.z)
    const prev = indexByKey.get(key)
    if (prev !== undefined) {
      out[prev] = tile
    } else {
      indexByKey.set(key, out.length)
      out.push(tile)
    }
  }
  return out.length > 0 ? out : undefined
}

/** World-space CCW 4-corner polygon of a 1 m × 1 m tile at `(x, y, z)` in `axis` orientation. */
export function zoneTilePolygon(axis: number, x: number, y: number, z: number): PlanPolygon {
  const norm = axisDegrees(axis)
  if (!norm) {
    return [
      [x, y],
      [x + 1, y],
      [x + 1, y + 1],
      [x, y + 1],
    ]
  }
  const cell = orientedCell(x, y, z, norm)
  return absolutePolygon(cell, cell.plan!)
}

/** Sutherland-Hodgman intersection of two CCW convex polygons. Returns `null` when area <= EPS. */
export function intersectConvex(subject: PlanPolygon, clipper: PlanPolygon): PlanPolygon | null {
  if (subject.length < 3 || clipper.length < 3) return null
  const [sx0, sy0, sx1, sy1] = polygonBounds(subject)
  const [cx0, cy0, cx1, cy1] = polygonBounds(clipper)
  if (sx1 <= cx0 + EPS || cx1 <= sx0 + EPS || sy1 <= cy0 + EPS || cy1 <= sy0 + EPS) return null
  let output: PlanPolygon = subject
  for (let i = 0; i < clipper.length; i++) {
    const [ax, ay] = clipper[i]
    const [bx, by] = clipper[(i + 1) % clipper.length]
    const ex = bx - ax
    const ey = by - ay
    if (Math.abs(ex) + Math.abs(ey) < EPS) continue
    const input = output
    output = []
    if (input.length === 0) return null
    let s = input[input.length - 1]
    let ds = ex * (s[1] - ay) - ey * (s[0] - ax)
    for (let j = 0; j < input.length; j++) {
      const e = input[j]
      const de = ex * (e[1] - ay) - ey * (e[0] - ax)
      if (de >= -EPS) {
        if (ds < -EPS) {
          const t = ds / (ds - de)
          output.push([s[0] + t * (e[0] - s[0]), s[1] + t * (e[1] - s[1])])
        }
        output.push(e)
      } else if (ds >= -EPS) {
        const t = ds / (ds - de)
        output.push([s[0] + t * (e[0] - s[0]), s[1] + t * (e[1] - s[1])])
      }
      s = e
      ds = de
    }
    if (output.length < 3) return null
  }
  return polygonArea(output) > EPS * 0.5 ? output : null
}

/** True when two convex polygon sets overlap with positive area. */
export function polygonsOverlap(a: readonly PlanPolygon[], b: readonly PlanPolygon[]): boolean {
  for (let i = 0; i < a.length; i++) {
    for (let j = 0; j < b.length; j++) {
      if (intersectConvex(a[i], b[j]) !== null) return true
    }
  }
  return false
}

export interface ZoneTileEntry {
  readonly tile: ZoneTile
  readonly index: number
  readonly poly: PlanPolygon
  readonly x0: number
  readonly y0: number
  readonly x1: number
  readonly y1: number
}

/** Spatial bucket index over `zoneTiles` (grouped by integer `z` and floor-XY bucket). */
export interface ZoneTileIndex {
  readonly entries: readonly ZoneTileEntry[]
  readonly byZ: ReadonlyMap<number, readonly ZoneTileEntry[]>
  entriesInBox(x0: number, y0: number, x1: number, y1: number, z: number): ZoneTileEntry[]
  topAt(wx: number, wy: number, z: number): ZoneTile | undefined
}

function bucketKey(bx: number, by: number, z: number): string {
  return `${bx},${by},${z}`
}

const zoneTileIndexCache = new WeakMap<readonly ZoneTile[], ZoneTileIndex>()

export function buildZoneTileIndex(zoneTiles?: readonly ZoneTile[]): ZoneTileIndex | undefined {
  if (!zoneTiles || zoneTiles.length === 0) return undefined
  const cached = zoneTileIndexCache.get(zoneTiles)
  if (cached) return cached
  const entries: ZoneTileEntry[] = []
  const byZ = new Map<number, ZoneTileEntry[]>()
  const buckets = new Map<string, ZoneTileEntry[]>()
  for (let i = 0; i < zoneTiles.length; i++) {
    const tile = zoneTiles[i]!
    const poly = zoneTilePolygon(tile.axis, tile.x, tile.y, tile.z)
    const [x0, y0, x1, y1] = polygonBounds(poly)
    const entry: ZoneTileEntry = { tile, index: i, poly, x0, y0, x1, y1 }
    entries.push(entry)
    let zList = byZ.get(tile.z)
    if (!zList) { zList = []; byZ.set(tile.z, zList) }
    zList.push(entry)
    const bx0 = Math.floor(x0 - 0.05), bx1 = Math.floor(x1 + 0.05)
    const by0 = Math.floor(y0 - 0.05), by1 = Math.floor(y1 + 0.05)
    for (let bx = bx0; bx <= bx1; bx++) {
      for (let by = by0; by <= by1; by++) {
        const bk = bucketKey(bx, by, tile.z)
        let bList = buckets.get(bk)
        if (!bList) { bList = []; buckets.set(bk, bList) }
        bList.push(entry)
      }
    }
  }
  const index: ZoneTileIndex = {
    entries,
    byZ,
    entriesInBox(x0: number, y0: number, x1: number, y1: number, z: number): ZoneTileEntry[] {
      if (!byZ.has(z)) return []
      const bx0 = Math.floor(x0 - 0.05), bx1 = Math.floor(x1 + 0.05)
      const by0 = Math.floor(y0 - 0.05), by1 = Math.floor(y1 + 0.05)
      const out: ZoneTileEntry[] = []
      let seen: Set<number> | null = null
      for (let bx = bx0; bx <= bx1; bx++) {
        for (let by = by0; by <= by1; by++) {
          const bList = buckets.get(bucketKey(bx, by, z))
          if (!bList) continue
          for (let i = 0; i < bList.length; i++) {
            const e = bList[i]!
            if (e.x1 <= x0 + EPS || x1 <= e.x0 + EPS || e.y1 <= y0 + EPS || y1 <= e.y0 + EPS) continue
            if (!seen) {
              if (out.length === 0) { out.push(e); continue }
              if (out.length === 1 && out[0].index === e.index) continue
              seen = new Set(out.map((item) => item.index))
            }
            if (seen.has(e.index)) continue
            seen.add(e.index)
            out.push(e)
          }
        }
      }
      if (out.length > 1) out.sort((a, b) => a.index - b.index)
      return out
    },
    topAt(wx: number, wy: number, z: number): ZoneTile | undefined {
      if (!byZ.has(z)) return undefined
      const bList = buckets.get(bucketKey(Math.floor(wx), Math.floor(wy), z))
      if (!bList) return undefined
      for (let i = bList.length - 1; i >= 0; i--) {
        const e = bList[i]!
        if (wx < e.x0 - 1e-6 || wx > e.x1 + 1e-6 || wy < e.y0 - 1e-6 || wy > e.y1 + 1e-6) continue
        if (pointInPolygon(wx, wy, e.poly, 1e-6)) return e.tile
      }
      return undefined
    },
  }
  zoneTileIndexCache.set(zoneTiles, index)
  return index
}

/**
 * Resolve the effective fare zone at world point `(wx, wy, z)` given an optional
 * `ZoneTileIndex` and the underlying floor cell's own zone.
 */
export function effectiveZoneAtPoint(
  index: ZoneTileIndex | undefined,
  wx: number,
  wy: number,
  z: number,
  fallbackZone: Zone | undefined,
): Zone {
  if (index) {
    const tile = index.topAt(wx, wy, z)
    if (tile && tile.zone !== undefined) return tile.zone
  }
  return fallbackZone ?? DEFAULT_ZONE
}

/**
 * Resolve the effective display-palette index at world point `(wx, wy, z)` for
 * region labels and inspector readouts.
 */
export function effectiveDisplayIndexAtPoint(
  index: ZoneTileIndex | undefined,
  wx: number,
  wy: number,
  z: number,
  fallbackCell: Pick<Cell, 'zone' | 'room'>,
): number {
  if (index) {
    const tile = index.topAt(wx, wy, z)
    if (tile) {
      return zoneDisplayIndexOf({
        zone: tile.zone ?? zoneOf(fallbackCell),
        room: tile.room,
      })
    }
  }
  return zoneDisplayIndexOf(fallbackCell)
}

export interface ResolvedZonePoly {
  readonly poly: PlanPolygon
  readonly z: number
  readonly display: number
}

/**
 * Partition walkable `floors` with `zoneTiles` into a watertight, non-overlapping
 * set of convex polygons for the zone overlay. Returns `null` when no `zoneTiles`
 * touch any `z` level present in `floors`, so callers can stay on the fast path.
 */
export function resolveZoneOverlayPolygons(
  floors: readonly Cell[],
  zoneTiles: readonly ZoneTile[] | undefined,
  modules: readonly Module[] = [],
): ResolvedZonePoly[] | null {
  const tileIdx = buildZoneTileIndex(zoneTiles)
  if (!tileIdx) return null
  let anyLevel = false
  for (let i = 0; i < floors.length; i++) {
    if (tileIdx.byZ.has(floors[i]!.z)) { anyLevel = true; break }
  }
  if (!anyLevel) return null

  // Index floor cells by z and XY buckets so each ZoneTile only intersects nearby floors.
  interface FloorEntry {
    readonly cell: Cell
    readonly polys: PlanPolygon[]
    readonly x0: number
    readonly y0: number
    readonly x1: number
    readonly y1: number
    readonly lift: number
    readonly display: number
  }
  const floorBuckets = new Map<string, FloorEntry[]>()
  const activeZs = new Set<number>()
  const out: ResolvedZonePoly[] = []

  for (let i = 0; i < floors.length; i++) {
    const c = floors[i]!
    const polys = cellWorldPolygons(c)
    if (polys.length === 0) continue
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity
    for (const poly of polys) {
      const [px0, py0, px1, py1] = polygonBounds(poly)
      if (px0 < x0) x0 = px0
      if (py0 < y0) y0 = py0
      if (px1 > x1) x1 = px1
      if (py1 > y1) y1 = py1
    }
    const lift = zoneSurfaceLift(modules, c.x, c.y, c.z)
    const display = zoneDisplayIndexOf(c)
    const overlayZ = c.z + 1.02 + lift

    const overlappingTiles = tileIdx.entriesInBox(x0, y0, x1, y1, c.z)
    if (overlappingTiles.length === 0) {
      for (const poly of polys) out.push({ poly, z: overlayZ, display })
      continue
    }

    // Store floor cell for ZoneTile intersection pass.
    activeZs.add(c.z)
    const fe: FloorEntry = { cell: c, polys, x0, y0, x1, y1, lift, display }
    const bx0 = Math.floor(x0 - 0.05), bx1 = Math.floor(x1 + 0.05)
    const by0 = Math.floor(y0 - 0.05), by1 = Math.floor(y1 + 0.05)
    for (let bx = bx0; bx <= bx1; bx++) {
      for (let by = by0; by <= by1; by++) {
        const bk = bucketKey(bx, by, c.z)
        let list = floorBuckets.get(bk)
        if (!list) { list = []; floorBuckets.set(bk, list) }
        list.push(fe)
      }
    }

    // Emit the uncovered remainder of this floor cell.
    const cutters = overlappingTiles.map((t) => t.poly)
    const remainder = subtractPolygons(polys, cutters)
    for (const poly of remainder) out.push({ poly, z: overlayZ, display })
  }

  // Emit each ZoneTile clipped by later ZoneTiles and intersected with walkable floors.
  for (const z of activeZs) {
    const zTiles = tileIdx.byZ.get(z)
    if (!zTiles) continue
    for (let i = 0; i < zTiles.length; i++) {
      const entry = zTiles[i]!
      const laterCutters: PlanPolygon[] = []
      const near = tileIdx.entriesInBox(entry.x0, entry.y0, entry.x1, entry.y1, z)
      for (let j = 0; j < near.length; j++) {
        const other = near[j]!
        if (other.index > entry.index) laterCutters.push(other.poly)
      }
      const visiblePieces = laterCutters.length > 0
        ? subtractPolygons([entry.poly], laterCutters)
        : [entry.poly]
      if (visiblePieces.length === 0) continue

      // Collect nearby floor entries overlapping this tile.
      const bx0 = Math.floor(entry.x0 - 0.05), bx1 = Math.floor(entry.x1 + 0.05)
      const by0 = Math.floor(entry.y0 - 0.05), by1 = Math.floor(entry.y1 + 0.05)
      const seenFloors = new Set<FloorEntry>()
      for (let bx = bx0; bx <= bx1; bx++) {
        for (let by = by0; by <= by1; by++) {
          const list = floorBuckets.get(bucketKey(bx, by, z))
          if (!list) continue
          for (let f = 0; f < list.length; f++) {
            const fe = list[f]!
            if (seenFloors.has(fe)) continue
            if (fe.x1 <= entry.x0 + EPS || entry.x1 <= fe.x0 + EPS || fe.y1 <= entry.y0 + EPS || entry.y1 <= fe.y0 + EPS) continue
            seenFloors.add(fe)
            const display = zoneDisplayIndexOf({
              zone: entry.tile.zone ?? zoneOf(fe.cell),
              room: entry.tile.room,
            })
            const overlayZ = z + 1.02 + fe.lift
            for (let vp = 0; vp < visiblePieces.length; vp++) {
              const piece = visiblePieces[vp]!
              for (let fp = 0; fp < fe.polys.length; fp++) {
                const inter = intersectConvex(piece, fe.polys[fp]!)
                if (inter) out.push({ poly: inter, z: overlayZ, display })
              }
            }
          }
        }
      }
    }
  }

  return out
}

/**
 * Remove earlier `ZoneTile`s that are completely occluded by later `ZoneTile`s at
 * the same `z`, keeping the sparse overlay array compact.
 */
export function pruneCoveredZoneTiles(tiles: readonly ZoneTile[]): ZoneTile[] {
  if (tiles.length <= 1) return tiles.slice()
  const idx = buildZoneTileIndex(tiles)
  if (!idx) return []
  const kept: ZoneTile[] = []
  for (let i = 0; i < idx.entries.length; i++) {
    const entry = idx.entries[i]!
    const laterCutters: PlanPolygon[] = []
    const near = idx.entriesInBox(entry.x0, entry.y0, entry.x1, entry.y1, entry.tile.z)
    for (let j = 0; j < near.length; j++) {
      if (near[j]!.index > entry.index) laterCutters.push(near[j]!.poly)
    }
    if (laterCutters.length === 0) {
      kept.push(entry.tile)
      continue
    }
    const rem = subtractPolygons([entry.poly], laterCutters)
    if (rem.length > 0) kept.push(entry.tile)
  }
  return kept
}

/**
 * Clip candidate brush tiles `(x, y, z)` in orientation `axis` against the walkable
 * floor cells at `z` (and virgin street at `groundZ` when provided), returning
 * exact world polygons + lifts for the hover/drag preview ghost.
 */
export function clipBrushTilesToFloors(
  floorCells: readonly Cell[],
  axis: number,
  tiles: ReadonlyArray<[number, number, number]>,
  modules: readonly Module[] = [],
  virginGround?: (x: number, y: number) => boolean,
  groundZ = 0,
): Array<{ poly: PlanPolygon; z: number }> {
  if (tiles.length === 0) return []
  const targetZ = tiles[0]![2]
  interface FloorEntry {
    readonly cell: Cell
    readonly polys: PlanPolygon[]
    readonly x0: number
    readonly y0: number
    readonly x1: number
    readonly y1: number
    readonly lift: number
  }
  const buckets = new Map<string, FloorEntry[]>()
  const explicitAtGround = targetZ === groundZ && virginGround ? new Set<string>() : null
  for (let i = 0; i < floorCells.length; i++) {
    const c = floorCells[i]!
    if (c.z !== targetZ) continue
    if (explicitAtGround && !c.plan) explicitAtGround.add(`${c.x},${c.y}`)
    const polys = cellWorldPolygons(c)
    if (polys.length === 0) continue
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity
    for (const p of polys) {
      const [px0, py0, px1, py1] = polygonBounds(p)
      if (px0 < x0) x0 = px0
      if (py0 < y0) y0 = py0
      if (px1 > x1) x1 = px1
      if (py1 > y1) y1 = py1
    }
    const fe: FloorEntry = { cell: c, polys, x0, y0, x1, y1, lift: zoneSurfaceLift(modules, c.x, c.y, c.z) }
    const bx0 = Math.floor(x0 - 0.05), bx1 = Math.floor(x1 + 0.05)
    const by0 = Math.floor(y0 - 0.05), by1 = Math.floor(y1 + 0.05)
    for (let bx = bx0; bx <= bx1; bx++) {
      for (let by = by0; by <= by1; by++) {
        const bk = `${bx},${by}`
        let list = buckets.get(bk)
        if (!list) { list = []; buckets.set(bk, list) }
        list.push(fe)
      }
    }
  }

  const out: Array<{ poly: PlanPolygon; z: number }> = []
  for (let t = 0; t < tiles.length; t++) {
    const [tx, ty, tz] = tiles[t]!
    if (tz !== targetZ) continue
    const poly = zoneTilePolygon(axis, tx, ty, tz)
    const [x0, y0, x1, y1] = polygonBounds(poly)
    const bx0 = Math.floor(x0 - 0.05), bx1 = Math.floor(x1 + 0.05)
    const by0 = Math.floor(y0 - 0.05), by1 = Math.floor(y1 + 0.05)
    const seen = new Set<FloorEntry>()
    const explicitPolys: PlanPolygon[] = []
    for (let bx = bx0; bx <= bx1; bx++) {
      for (let by = by0; by <= by1; by++) {
        const list = buckets.get(`${bx},${by}`)
        if (!list) continue
        for (let f = 0; f < list.length; f++) {
          const fe = list[f]!
          if (seen.has(fe)) continue
          if (fe.x1 <= x0 + EPS || x1 <= fe.x0 + EPS || fe.y1 <= y0 + EPS || y1 <= fe.y0 + EPS) continue
          seen.add(fe)
          for (let fp = 0; fp < fe.polys.length; fp++) {
            const inter = intersectConvex(poly, fe.polys[fp]!)
            if (inter) {
              out.push({ poly: inter, z: tz + 1 + fe.lift })
              if (explicitAtGround) explicitPolys.push(fe.polys[fp]!)
            }
          }
        }
      }
    }
    if (targetZ === groundZ && virginGround) {
      const gx0 = Math.floor(x0), gx1 = Math.floor(x1 - EPS)
      const gy0 = Math.floor(y0), gy1 = Math.floor(y1 - EPS)
      for (let gx = gx0; gx <= gx1; gx++) {
        for (let gy = gy0; gy <= gy1; gy++) {
          if (explicitAtGround?.has(`${gx},${gy}`)) continue
          if (!virginGround(gx, gy)) continue
          const gPoly: PlanPolygon = [[gx, gy], [gx + 1, gy], [gx + 1, gy + 1], [gx, gy + 1]]
          const clippedGround = explicitPolys.length > 0 ? subtractPolygons([gPoly], explicitPolys) : [gPoly]
          const lift = zoneSurfaceLift(modules, gx, gy, groundZ)
          for (let gp = 0; gp < clippedGround.length; gp++) {
            const inter = intersectConvex(poly, clippedGround[gp]!)
            if (inter) out.push({ poly: inter, z: groundZ + 1 + lift })
          }
        }
      }
    }
  }
  return out
}
