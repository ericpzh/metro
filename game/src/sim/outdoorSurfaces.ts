import { packKey, type Module } from './types.ts'
import { axisDegrees, moduleAxisDegrees, moduleYaw, orientedCellCenter, type Tile } from './blockAxis.ts'
import { subtractConvex, type PlanPolygon } from './blockPlans.ts'
import { OUTDOOR_SURFACE_FLAT_HEIGHT, OUTDOOR_SURFACE_HEIGHT } from './constants.ts'
import { registerDocumentCache } from './documentCaches.ts'
import { msg } from './i18n.ts'

/**
 * Urban sidewalk paving variants (`type: 'sidewalk'`). `'standard'` is the original
 * 4-row cool-grey running bond (palette id `'sidewalk'`, omitted in `cfg`) so every
 * existing save and demo resolves identically without migration.
 */
export const SIDEWALK_SPECS = {
  standard: { label: msg('sidewalk_standard'), previewColour: 0x9fb0c0 },
  granite: { label: msg('sidewalk_granite'), previewColour: 0xc8d0d6 },
  slate: { label: msg('sidewalk_slate'), previewColour: 0x6c7580 },
  'warm-stone': { label: msg('sidewalk_warm_stone'), previewColour: 0xd4c29c },
  'red-brick': { label: msg('sidewalk_red_brick'), previewColour: 0xc4725a },
  'rose-granite': { label: msg('sidewalk_rose_granite'), previewColour: 0xcfa8a2 },
  basketweave: { label: msg('sidewalk_basketweave'), previewColour: 0xc0b8a8 },
  cobble: { label: msg('sidewalk_cobble'), previewColour: 0xa09990 },
  checker: { label: msg('sidewalk_checker'), previewColour: 0xa8b0b8 },
  stripe: { label: msg('sidewalk_stripe'), previewColour: 0x9ea7b0 },
} as const

export type SidewalkVariant = keyof typeof SIDEWALK_SPECS

export const SIDEWALK_VARIANTS = Object.keys(SIDEWALK_SPECS) as SidewalkVariant[]

/** Unspecified or unknown variants resolve to the original cool-grey running bond. */
export function sidewalkVariant(value?: string): SidewalkVariant {
  return value && Object.hasOwn(SIDEWALK_SPECS, value) ? (value as SidewalkVariant) : 'standard'
}

export function sidewalkSpec(value?: string) {
  return SIDEWALK_SPECS[sidewalkVariant(value)]
}

/** Palette id for one sidewalk variant: `'standard'` retains the legacy `'sidewalk'` id. */
export function sidewalkPaletteId(variant?: string): string {
  const v = sidewalkVariant(variant)
  return v === 'standard' ? 'sidewalk' : `sidewalk-${v}`
}

/** Resolve a palette id (`'sidewalk'` or `'sidewalk-*'`) to its canonical variant. */
export function sidewalkVariantFromPaletteId(id: string): SidewalkVariant {
  return id.startsWith('sidewalk-') ? sidewalkVariant(id.slice('sidewalk-'.length)) : 'standard'
}

/** True for the sidewalk family's bare type or any of its palette ids. */
export function isSidewalkType(id: string): boolean {
  return id === 'sidewalk' || (id.startsWith('sidewalk-') && Object.hasOwn(SIDEWALK_SPECS, id.slice('sidewalk-'.length)))
}

/**
 * Urban lawn / turf variants (`type: 'lawn'`). `'standard'` is the original
 * warm park-green turf (palette id `'lawn'`, omitted in `cfg`) so every
 * existing save and demo resolves identically without migration.
 */
export const LAWN_SPECS = {
  standard: { label: msg('lawn_standard'), previewColour: 0x6b9343 },
  striped: { label: msg('lawn_striped'), previewColour: 0x5c963d },
  clover: { label: msg('lawn_clover'), previewColour: 0x3e7438 },
  meadow: { label: msg('lawn_meadow'), previewColour: 0x749f46 },
  dry: { label: msg('lawn_dry'), previewColour: 0x999249 },
  'stepping-stone': { label: msg('lawn_stepping_stone'), previewColour: 0x8ea36d },
  'grass-paver': { label: msg('lawn_grass_paver'), previewColour: 0x8fa07c },
} as const

export type LawnVariant = keyof typeof LAWN_SPECS

export const LAWN_VARIANTS = Object.keys(LAWN_SPECS) as LawnVariant[]

/** Unspecified or unknown variants resolve to the classic park-green turf. */
export function lawnVariant(value?: string): LawnVariant {
  return value && Object.hasOwn(LAWN_SPECS, value) ? (value as LawnVariant) : 'standard'
}

export function lawnSpec(value?: string) {
  return LAWN_SPECS[lawnVariant(value)]
}

/** Palette id for one lawn variant: `'standard'` retains the legacy `'lawn'` id. */
export function lawnPaletteId(variant?: string): string {
  const v = lawnVariant(variant)
  return v === 'standard' ? 'lawn' : `lawn-${v}`
}

/** Resolve a palette id (`'lawn'` or `'lawn-*'`) to its canonical variant. */
export function lawnVariantFromPaletteId(id: string): LawnVariant {
  return id.startsWith('lawn-') ? lawnVariant(id.slice('lawn-'.length)) : 'standard'
}

/** True for the lawn family's bare type or any of its palette ids. */
export function isLawnType(id: string): boolean {
  return id === 'lawn' || (id.startsWith('lawn-') && Object.hasOwn(LAWN_SPECS, id.slice('lawn-'.length)))
}

/** True for any placed outdoor surface module (`sidewalk` or `lawn`). */
export const isOutdoorSurface = (m: { type: string }): boolean => m.type === 'sidewalk' || m.type === 'lawn'

/** True for any palette id that paints an outdoor surface (`sidewalk`, `sidewalk-*`, `lawn`, or `lawn-*`). */
export const isOutdoorSurfacePalette = (id: string): boolean => isLawnType(id) || isSidewalkType(id)

/** Base module type (`'sidewalk' | 'lawn'`) for an outdoor surface palette id. */
export const outdoorSurfaceTypeOf = (id: string): 'sidewalk' | 'lawn' => (isLawnType(id) ? 'lawn' : 'sidewalk')

/** True when an outdoor surface tile (`sidewalk` or `lawn`) is laid flush/material-like (no extra curb thickness or lift). */
export function isFlatOutdoorSurface(m: { type: string; cfg?: unknown } | null | undefined): boolean {
  return Boolean(m && isOutdoorSurface(m) && (m.cfg as { flat?: boolean } | undefined)?.flat === true)
}

/** Compatibility alias for `isFlatOutdoorSurface`. */
export const isFlatSidewalk = isFlatOutdoorSurface

/** Drawn/collision height above the floor block for an outdoor surface tile. */
export function outdoorSurfaceHeightOf(m: { type: string; cfg?: unknown } | null | undefined): number {
  return isFlatOutdoorSurface(m) ? OUTDOOR_SURFACE_FLAT_HEIGHT : OUTDOOR_SURFACE_HEIGHT
}

/** True when two outdoor surface tiles represent the exact same finish (no-op rather than replacement). */
export function sameOutdoorSurface(a: Pick<Module, 'type' | 'cfg'>, b: Pick<Module, 'type' | 'cfg'>): boolean {
  if (a.type !== b.type) return false
  if (a.type === 'sidewalk') {
    const av = sidewalkVariant((a.cfg as { variant?: string } | undefined)?.variant)
    const bv = sidewalkVariant((b.cfg as { variant?: string } | undefined)?.variant)
    return av === bv && isFlatOutdoorSurface(a) === isFlatOutdoorSurface(b)
  }
  if (a.type === 'lawn') {
    const av = lawnVariant((a.cfg as { variant?: string } | undefined)?.variant)
    const bv = lawnVariant((b.cfg as { variant?: string } | undefined)?.variant)
    return av === bv && isFlatOutdoorSurface(a) === isFlatOutdoorSurface(b)
  }
  return true
}

export const surfaceKey = (x: number, y: number, z: number): string => `${x},${y},${z}`
export const surfaceAxisKey = (x: number, y: number, z: number, axis = 0): string =>
  axis ? `${x},${y},${z}:${axis}` : `${x},${y},${z}`

const cache = new WeakMap<readonly Module[], {
  tiles: Map<string, Module>
  tilesByAxis: Map<string, Module>
  angledTilesByZ: Map<number, Module[]>
  roads: Extract<Module, { type: 'road' }>[]
  glass: Extract<Module, { type: 'glass' }>[]
}>()
/** §4.3: the immutable document owns one support/occupancy lookup for the whole gesture. */
export function outdoorSurfaceIndex(modules: readonly Module[]) {
  let index = cache.get(modules)
  if (!index) {
    index = { tiles: new Map(), tilesByAxis: new Map(), angledTilesByZ: new Map(), roads: [], glass: [] }
    for (const mod of modules) {
      if (isOutdoorSurface(mod)) {
        const axis = mod.axis ? ((Math.round(mod.axis) % 90) + 90) % 90 : 0
        if (axis === 0) index.tiles.set(surfaceKey(mod.x, mod.y, mod.z), mod)
        else {
          let list = index.angledTilesByZ.get(mod.z)
          if (!list) index.angledTilesByZ.set(mod.z, list = [])
          list.push(mod)
        }
        index.tilesByAxis.set(surfaceAxisKey(mod.x, mod.y, mod.z, axis), mod)
      }
      if (mod.type === 'road') index.roads.push(mod)
      if (mod.type === 'glass') index.glass.push(mod)
    }
    cache.set(modules, index)
  }
  return index
}

registerDocumentCache((_cells, modules, _liveCells, liveModules) => {
  if (modules !== liveModules) cache.delete(modules)
})

const SURFACE_EPS = 1e-8
const FULL_LOCAL_SQUARE: readonly number[] = [-0.5, -0.5, 0.5, -0.5, 0.5, 0.5, -0.5, 0.5]

export type OutdoorSurfaceModule = Extract<Module, { type: 'sidewalk' | 'lawn' }>

function roundCoord(v: number): number {
  const r = Math.round(v * 1e6) / 1e6
  return Object.is(r, -0) ? 0 : r
}

/** Exact world XY centre of a 1×1 m outdoor surface tile. */
export function outdoorSurfaceCenter(m: Pick<Module, 'x' | 'y' | 'railOffset'>): [number, number] {
  return [m.x + 0.5 + (m.railOffset?.[0] ?? 0), m.y + 0.5 + (m.railOffset?.[1] ?? 0)]
}

/** World-space CCW convex polygon(s) covered by an outdoor surface tile. */
export function outdoorSurfaceWorldPolygons(
  m: Pick<Module, 'x' | 'y' | 'rot' | 'axis' | 'railOffset'> & { cfg?: { patches?: readonly (readonly number[])[] } },
): PlanPolygon[] {
  const [cx, cy] = outdoorSurfaceCenter(m)
  const yaw = moduleYaw(m)
  const cos = yaw ? Math.cos(yaw) : 1
  const sin = yaw ? Math.sin(yaw) : 0
  const patches = m.cfg?.patches
  const paths = patches !== undefined ? patches : [FULL_LOCAL_SQUARE]
  const out: PlanPolygon[] = []
  for (const path of paths) {
    if (path.length < 6) continue
    const poly: PlanPolygon = []
    for (let i = 0; i < path.length; i += 2) {
      const lx = path[i], ly = path[i + 1]
      poly.push([cx + lx * cos - ly * sin, cy + lx * sin + ly * cos])
    }
    out.push(poly)
  }
  return out
}

/** Convert a world-space convex polygon into tile-local flat `[lx0, ly0, ...]` coordinates. */
export function worldPolyToSurfaceLocal(
  m: Pick<Module, 'x' | 'y' | 'rot' | 'axis' | 'railOffset'>,
  poly: PlanPolygon,
): number[] {
  const [cx, cy] = outdoorSurfaceCenter(m)
  const yaw = moduleYaw(m)
  const cos = yaw ? Math.cos(yaw) : 1
  const sin = yaw ? Math.sin(yaw) : 0
  const out: number[] = []
  for (const [wx, wy] of poly) {
    const dx = wx - cx, dy = wy - cy
    out.push(roundCoord(dx * cos + dy * sin), roundCoord(-dx * sin + dy * cos))
  }
  return out
}

function surfaceWorldSquare(x: number, y: number, axis: number): PlanPolygon {
  const [cx, cy] = orientedCellCenter(x, y, axis)
  if (!axis) return [[cx - 0.5, cy - 0.5], [cx + 0.5, cy - 0.5], [cx + 0.5, cy + 0.5], [cx - 0.5, cy + 0.5]]
  const rad = axis * Math.PI / 180
  const cos = Math.cos(rad), sin = Math.sin(rad)
  return [
    [cx - 0.5 * cos + 0.5 * sin, cy - 0.5 * sin - 0.5 * cos],
    [cx + 0.5 * cos + 0.5 * sin, cy + 0.5 * sin - 0.5 * cos],
    [cx + 0.5 * cos - 0.5 * sin, cy + 0.5 * sin + 0.5 * cos],
    [cx - 0.5 * cos - 0.5 * sin, cy - 0.5 * sin + 0.5 * cos],
  ]
}

function visitPolyBuckets(poly: PlanPolygon, z: number, visit: (key: number) => void): void {
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity
  for (const [x, y] of poly) {
    if (x < x0) x0 = x
    if (x > x1) x1 = x
    if (y < y0) y0 = y
    if (y > y1) y1 = y
  }
  for (let x = Math.floor(x0 + SURFACE_EPS); x < x1 - SURFACE_EPS; x++) {
    for (let y = Math.floor(y0 + SURFACE_EPS); y < y1 - SURFACE_EPS; y++) {
      visit(packKey(x, y, z))
    }
  }
}

/**
 * Join newly placed outdoor surface tiles (`sidewalk` / `lawn`) cleanly against
 * existing outdoor surface tiles at other angles (or already-clipped tiles),
 * mirroring `joinBlockPlans`:
 * - Earlier tiles stay intact (preserving their finish, angle, and geometry).
 * - Newly placed tiles have overlapping regions subtracted via `subtractConvex`
 *   and store their remaining convex piece(s) in `cfg.patches` (tile-local coords).
 * - Fully-covered new tiles receive `cfg.patches = []` so callers drop them.
 * - Uncovered fragments on occupied same-axis stroke cells attach to the closest
 *   fresh tile at the same `z`, leaving zero gaps and zero overlapping faces.
 */
export function joinOutdoorSurfacePlans(
  existing: readonly Module[],
  added: OutdoorSurfaceModule[],
  stroke: readonly Tile[],
  axis: number,
  replacedIds?: ReadonlySet<string>,
): void {
  if (!added.length || !existing.length) return
  const normAxis = axis ? axisDegrees(axis) : 0

  // Per-z bounds of the drag stroke expanded by ±5 m (matching joinBlockPlans).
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

  // Fast exit: if no non-replaced existing outdoor surface on these z-levels has
  // a different angle or existing patches, no cross-angle overlap can occur.
  const wanted = new Set(stroke.map(c => packKey(c[0], c[1], c[2])))
  const nearby: OutdoorSurfaceModule[] = []
  let needJoin = false
  for (const m of existing) {
    if (!isOutdoorSurface(m)) continue
    if (replacedIds?.has(m.id)) continue
    const b = zBounds.get(m.z)
    if (!b || m.x < b[0] || m.x > b[1] || m.y < b[2] || m.y > b[3]) continue
    const sm = m as OutdoorSurfaceModule
    nearby.push(sm)
    if (moduleAxisDegrees(sm) !== normAxis || sm.cfg?.patches) needJoin = true
  }
  if (!needJoin || !nearby.length) return

  const fresh = new Map<number, OutdoorSurfaceModule>()
  for (const m of added) fresh.set(packKey(m.x, m.y, m.z), m)

  const occupied = new Set<number>()
  const cuts = new Map<number, PlanPolygon[]>()
  for (const m of nearby) {
    const key = packKey(m.x, m.y, m.z)
    if (moduleAxisDegrees(m) === normAxis && wanted.has(key)) occupied.add(key)
    for (const poly of outdoorSurfaceWorldPolygons(m)) {
      visitPolyBuckets(poly, m.z, k => {
        const list = cuts.get(k)
        if (list) list.push(poly)
        else cuts.set(k, [poly])
      })
    }
  }
  if (!cuts.size) return

  const extras: { poly: PlanPolygon; z: number }[] = []
  for (const [x, y, z] of stroke) {
    const key = packKey(x, y, z)
    const mod = fresh.get(key)
    if (!mod && !occupied.delete(key)) continue
    const source = mod ? outdoorSurfaceWorldPolygons(mod)[0] : surfaceWorldSquare(x, y, normAxis)
    if (!source) continue
    const near = new Set<PlanPolygon>()
    visitPolyBuckets(source, z, k => cuts.get(k)?.forEach(p => near.add(p)))
    let parts: PlanPolygon[] = [source]
    for (const cutter of near) {
      parts = parts.flatMap(p => subtractConvex(p, cutter))
      if (!parts.length) break
    }
    if (!mod) {
      for (const poly of parts) extras.push({ poly, z })
    } else if (parts.length !== 1 || parts[0] !== source) {
      const patches = parts.map(p => worldPolyToSurfaceLocal(mod, p))
      mod.cfg = { ...mod.cfg, patches } as OutdoorSurfaceModule['cfg']
    }
  }

  for (const { poly, z } of extras) {
    const cx = poly.reduce((sum, p) => sum + p[0], 0) / poly.length
    const cy = poly.reduce((sum, p) => sum + p[1], 0) / poly.length
    let owner: OutdoorSurfaceModule | undefined
    let best = Infinity
    for (let i = Math.floor(cx) - 5; i <= Math.floor(cx) + 5; i++) {
      for (let j = Math.floor(cy) - 5; j <= Math.floor(cy) + 5; j++) {
        const c = fresh.get(packKey(i, j, z))
        if (!c || (c.cfg.patches && c.cfg.patches.length === 0)) continue
        const [ox, oy] = outdoorSurfaceCenter(c)
        const d = (ox - cx) ** 2 + (oy - cy) ** 2
        if (d < best) { best = d; owner = c }
      }
    }
    if (!owner) {
      for (const c of added) {
        if (c.z !== z || (c.cfg.patches && c.cfg.patches.length === 0)) continue
        const [ox, oy] = outdoorSurfaceCenter(c)
        const d = (ox - cx) ** 2 + (oy - cy) ** 2
        if (d < best) { best = d; owner = c }
      }
    }
    if (!owner) continue
    const base = owner.cfg.patches
      ? owner.cfg.patches.map(p => [...p])
      : [[...FULL_LOCAL_SQUARE]]
    base.push(worldPolyToSurfaceLocal(owner, poly))
    owner.cfg = { ...owner.cfg, patches: base } as OutdoorSurfaceModule['cfg']
  }
}
