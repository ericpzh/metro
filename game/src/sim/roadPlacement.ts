// The road brush asks the same placement verdict during hover, drag and release.
// Cache immutable document inputs so each update walks the road, not road × station.
import type { Cell, Module } from './types.ts'
import { packKey } from './types.ts'
import { rampOpeningsInWindow } from './openings.ts'
import { exitFootprintCells, isExitHeadHouse } from './exits.ts'
import { GROUND_Z, trackCutsGround } from './ground.ts'
import { trackCells } from './track.ts'
import { tunnelCells } from './tunnel.ts'
import { roadFrame, roadPoint, type Road } from './roads.ts'
import { registerDocumentCache } from './documentCaches.ts'

interface PlanSolid {
  x0: number; y0: number; x1: number; y1: number
  plan: readonly number[]
  cx: number; cy: number
}

interface RoadPlacementIndex {
  solid: Set<number>
  holes: Set<number>
  exits: Set<number>
  track: Set<number>
  trackModules: Set<number>
  planSolidsByZ: Map<number, PlanSolid[]>
}
const cache = new WeakMap<readonly Cell[], WeakMap<readonly Module[], RoadPlacementIndex>>()
function pointInPlanQuad(wx: number, wy: number, cellX: number, cellY: number, plan: readonly number[]): boolean {
  const px = wx - cellX, py = wy - cellY
  for (let i = 0; i < 4; i++) {
    const j = (i + 1) & 3
    const ax = plan[i * 2]!, ay = plan[i * 2 + 1]!
    const bx = plan[j * 2]!, by = plan[j * 2 + 1]!
    if ((bx - ax) * (py - ay) - (by - ay) * (px - ax) < -1e-5) return false
  }
  return true
}
function roadPlacementIndex(cells: readonly Cell[], modules: readonly Module[]): RoadPlacementIndex {
  let byModules = cache.get(cells)
  if (!byModules) cache.set(cells, byModules = new WeakMap())
  const held = byModules.get(modules)
  if (held) return held
  const index: RoadPlacementIndex = {
    solid: new Set(),
    holes: new Set(),
    exits: new Set(),
    track: new Set(),
    trackModules: new Set(),
    planSolidsByZ: new Map(),
  }
  const firstCell = new Set<number>()
  for (const c of cells) {
    const key = packKey(c.x, c.y, c.z)
    if (c.fill === 'solid') {
      index.solid.add(key)
      if (c.plan && c.plan.length >= 8) {
        const p = c.plan
        const x0 = c.x + Math.min(p[0]!, p[2]!, p[4]!, p[6]!)
        const x1 = c.x + Math.max(p[0]!, p[2]!, p[4]!, p[6]!)
        const y0 = c.y + Math.min(p[1]!, p[3]!, p[5]!, p[7]!)
        const y1 = c.y + Math.max(p[1]!, p[3]!, p[5]!, p[7]!)
        let list = index.planSolidsByZ.get(c.z)
        if (!list) index.planSolidsByZ.set(c.z, list = [])
        list.push({ x0, y0, x1, y1, plan: p, cx: c.x, cy: c.y })
      }
    } else if (c.z === 0) index.holes.add(key)
    if (!firstCell.has(key) && c.fill === 'solid' && c.finish?.top === 'floor.track') index.track.add(key)
    firstCell.add(key)
  }
  for (const key of rampOpeningsInWindow(modules, 0, { x0: -Infinity, x1: Infinity, y0: -Infinity, y1: Infinity })) {
    const [x, y] = key.split(',').map(Number)
    index.holes.add(packKey(x, y, 0))
  }
  for (const m of modules) {
    if (m.type === 'exit' && isExitHeadHouse(m)) for (const [x, y, z] of exitFootprintCells(m)) index.exits.add(packKey(x, y, z))
    if (m.type === 'track') {
      for (const [x, y, z] of trackCells(m)) {
        const key = packKey(x, y, z); index.track.add(key); index.trackModules.add(key)
      }
      if (trackCutsGround(m)) for (const [x, y] of tunnelCells(m)) index.holes.add(packKey(x, y, GROUND_Z))
    }
  }
  byModules.set(modules, index)
  return index
}
function hasSolidAtPoint(index: RoadPlacementIndex, wx: number, wy: number, z: number): boolean {
  const gx = Math.floor(wx), gy = Math.floor(wy)
  if (index.solid.has(packKey(gx, gy, z))) return true
  const plans = index.planSolidsByZ.get(z)
  if (!plans) return false
  for (const p of plans) {
    if (wx < p.x0 - 1e-4 || wx > p.x1 + 1e-4 || wy < p.y0 - 1e-4 || wy > p.y1 + 1e-4) continue
    if (pointInPlanQuad(wx, wy, p.cx, p.cy, p.plan)) return true
  }
  return false
}
/** §4.1 / §9.5: explicit floor or exit floor wins over a derived ground hole. */
export function roadSurfaceReason(cells: readonly Cell[], modules: readonly Module[], r: Road): '' | 'road-ground' | 'track' | 'occupied' {
  const index = roadPlacementIndex(cells, modules)
  const f = roadFrame(r)
  if (f.aligned) {
    // Match placementOnTrack's existing anchor rule for a road module.
    const anchor = packKey(r.x, r.y, r.z)
    const track = index.track.has(anchor) || index.trackModules.has(packKey(r.x, r.y, r.z + 1))
    let occupied = false
    for (let x = r.x; x < r.x + r.w; x++) for (let y = r.y; y < r.y + r.d; y++) {
      const key = packKey(x, y, r.z)
      if (!hasSolidAtPoint(index, x + 0.5, y + 0.5, r.z) && !index.exits.has(key) && (r.z !== 0 || index.holes.has(key))) return 'road-ground'
      for (let dz = 1; dz <= 4; dz++) {
        const upZ = r.z + dz
        const upKey = packKey(x, y, upZ)
        occupied ||= hasSolidAtPoint(index, x + 0.5, y + 0.5, upZ) || (upZ === GROUND_Z && !index.holes.has(upKey))
      }
    }
    return track ? 'track' : occupied ? 'occupied' : ''
  }
  // Angled road: sample across the oriented road rectangle so rotated slabs and exact headroom work.
  const nAcross = Math.max(1, Math.ceil(f.width))
  const nAlong = Math.max(1, Math.ceil(f.length))
  let track = false
  let occupied = false
  for (let i = 0; i < nAcross; i++) {
    const across = Math.min(f.width - 0.1, (i + 0.5) * (f.width / nAcross))
    for (let j = 0; j < nAlong; j++) {
      const along = Math.min(f.length - 0.1, (j + 0.5) * (f.length / nAlong))
      const [wx, wy] = roadPoint(r, across, along)
      const gx = Math.floor(wx), gy = Math.floor(wy)
      const key = packKey(gx, gy, r.z)
      if (!hasSolidAtPoint(index, wx, wy, r.z) && !index.exits.has(key) && (r.z !== 0 || index.holes.has(key))) {
        return 'road-ground'
      }
      if (index.track.has(key) || index.trackModules.has(packKey(gx, gy, r.z + 1))) track = true
      for (let dz = 1; dz <= 4; dz++) {
        const upZ = r.z + dz
        const upKey = packKey(gx, gy, upZ)
        occupied ||= hasSolidAtPoint(index, wx, wy, upZ) || (upZ === GROUND_Z && !index.holes.has(upKey))
      }
    }
  }
  return track ? 'track' : occupied ? 'occupied' : ''
}

registerDocumentCache((cells, modules, liveCells, liveModules) => {
  if (cells === liveCells && modules === liveModules) return
  if (cells !== liveCells) cache.delete(cells)
  else if (modules !== liveModules) cache.get(cells)?.delete(modules)
})
