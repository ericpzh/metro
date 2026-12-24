// Continuous passenger clearance against the graph's ramp rails (§5.1 / §10.3).
import { RAMP_BODY_RADIUS, RAMP_OUTSIDE_CLEARANCE } from './constants.ts'
import { packKey } from './types.ts'

export interface RampWall {
  ax: number
  ay: number
  bx: number
  by: number
  z0: number
  z1: number
  inwardX: number
  inwardY: number
}

const GRID_CELL = 8
const GRID_PAD = Math.max(RAMP_BODY_RADIUS, RAMP_OUTSIDE_CLEARANCE) + 1e-3
const GRID_THRESHOLD = 8

interface RampWallGrid {
  readonly buckets: Map<number, RampWall[]>
  readonly floors: Set<number>
}

const wallGridCache = new WeakMap<readonly RampWall[], RampWallGrid>()

function getWallGrid(walls: readonly RampWall[]): RampWallGrid {
  let grid = wallGridCache.get(walls)
  if (grid) return grid
  const buckets = new Map<number, RampWall[]>()
  const floors = new Set<number>()
  for (let i = 0; i < walls.length; i++) {
    const w = walls[i]
    const gx0 = Math.floor((Math.min(w.ax, w.bx) - GRID_PAD) / GRID_CELL)
    const gx1 = Math.floor((Math.max(w.ax, w.bx) + GRID_PAD) / GRID_CELL)
    const gy0 = Math.floor((Math.min(w.ay, w.by) - GRID_PAD) / GRID_CELL)
    const gy1 = Math.floor((Math.max(w.ay, w.by) + GRID_PAD) / GRID_CELL)
    const z0 = Math.floor(w.z0)
    const z1 = Math.floor(w.z1)
    for (let z = z0; z <= z1; z++) {
      floors.add(z)
      for (let gx = gx0; gx <= gx1; gx++) {
        for (let gy = gy0; gy <= gy1; gy++) {
          const key = packKey(gx, gy, z)
          let list = buckets.get(key)
          if (!list) {
            list = []
            buckets.set(key, list)
          }
          list.push(w)
        }
      }
    }
  }
  grid = { buckets, floors }
  wallGridCache.set(walls, grid)
  return grid
}

function pointDistance2(x: number, y: number, ax: number, ay: number, bx: number, by: number): number {
  const dx = bx - ax, dy = by - ay
  const length2 = dx * dx + dy * dy
  const t = length2 > 0 ? Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / length2)) : 0
  return (x - ax - t * dx) ** 2 + (y - ay - t * dy) ** 2
}

function crosses(x: number, y: number, nx: number, ny: number, w: RampWall): boolean {
  const dx = nx - x, dy = ny - y
  const wx = w.bx - w.ax, wy = w.by - w.ay
  const det = dx * wy - dy * wx
  if (Math.abs(det) < 1e-12) return false
  const t = ((w.ax - x) * wy - (w.ay - y) * wx) / det
  const u = ((w.ax - x) * dy - (w.ay - y) * dx) / det
  return t >= 0 && t <= 1 && u >= 0 && u <= 1
}

function strictSegCross(px: number, py: number, qx: number, qy: number, w: RampWall): boolean {
  const rx = w.ax, ry = w.ay, sx = w.bx, sy = w.by
  const d1 = (qx - px) * (ry - py) - (qy - py) * (rx - px)
  const d2 = (qx - px) * (sy - py) - (qy - py) * (sx - px)
  if (!((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0))) return false
  const d3 = (sx - rx) * (py - ry) - (sy - ry) * (px - rx)
  const d4 = (sx - rx) * (qy - ry) - (sy - ry) * (qx - rx)
  return (d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0)
}

function wallBlocksMove(w: RampWall, x: number, y: number, nx: number, ny: number, floorZ: number): boolean {
  if (floorZ < w.z0 || floorZ > w.z1) return false
  const inside = (x - w.ax) * w.inwardX + (y - w.ay) * w.inwardY >= 0
  const radius = inside ? RAMP_BODY_RADIUS : RAMP_OUTSIDE_CLEARANCE
  if (Math.max(x, nx) < Math.min(w.ax, w.bx) - radius || Math.min(x, nx) > Math.max(w.ax, w.bx) + radius ||
      Math.max(y, ny) < Math.min(w.ay, w.by) - radius || Math.min(y, ny) > Math.max(w.ay, w.by) + radius) return false
  if (crosses(x, y, nx, ny, w)) return true
  const before = pointDistance2(x, y, w.ax, w.ay, w.bx, w.by)
  const after = pointDistance2(nx, ny, w.ax, w.ay, w.bx, w.by)
  // A previously crowded/restored body may retreat out of contact, never deeper in.
  if (before < radius * radius - 1e-9) {
    return after < before - 1e-9
  }
  const swept = Math.min(before, after,
    pointDistance2(w.ax, w.ay, x, y, nx, ny), pointDistance2(w.bx, w.by, x, y, nx, ny))
  return swept < radius * radius - 1e-9
}

/** Strict segment crossing against a cached spatial wall grid (used by `buildGraph`). */
export function rampSegmentCrosses(walls: readonly RampWall[], x: number, y: number, nx: number, ny: number, floorZ: number): boolean {
  const n = walls.length
  if (n === 0) return false
  if (n <= GRID_THRESHOLD) {
    for (let i = 0; i < n; i++) {
      const w = walls[i]
      if (floorZ >= w.z0 && floorZ <= w.z1 && strictSegCross(x, y, nx, ny, w)) return true
    }
    return false
  }
  const grid = getWallGrid(walls)
  const zBucket = Math.floor(floorZ)
  if (!grid.floors.has(zBucket)) return false
  const gx0 = Math.floor(Math.min(x, nx) / GRID_CELL)
  const gx1 = Math.floor(Math.max(x, nx) / GRID_CELL)
  const gy0 = Math.floor(Math.min(y, ny) / GRID_CELL)
  const gy1 = Math.floor(Math.max(y, ny) / GRID_CELL)
  for (let gx = gx0; gx <= gx1; gx++) {
    for (let gy = gy0; gy <= gy1; gy++) {
      const bucket = grid.buckets.get(packKey(gx, gy, zBucket))
      if (!bucket) continue
      for (let i = 0; i < bucket.length; i++) {
        const w = bucket[i]
        if (floorZ >= w.z0 && floorZ <= w.z1 && strictSegCross(x, y, nx, ny, w)) return true
      }
    }
  }
  return false
}

/** Swept body clearance: checking only the destination lets a shove tunnel through a rail. */
export function rampMoveClear(walls: readonly RampWall[], x: number, y: number, nx: number, ny: number, floorZ: number): boolean {
  const n = walls.length
  if (n === 0) return true
  if (n <= GRID_THRESHOLD) {
    for (let i = 0; i < n; i++) {
      if (wallBlocksMove(walls[i], x, y, nx, ny, floorZ)) return false
    }
    return true
  }
  const grid = getWallGrid(walls)
  const zBucket = Math.floor(floorZ)
  if (!grid.floors.has(zBucket)) return true
  const gx0 = Math.floor((Math.min(x, nx) - GRID_PAD) / GRID_CELL)
  const gx1 = Math.floor((Math.max(x, nx) + GRID_PAD) / GRID_CELL)
  const gy0 = Math.floor((Math.min(y, ny) - GRID_PAD) / GRID_CELL)
  const gy1 = Math.floor((Math.max(y, ny) + GRID_PAD) / GRID_CELL)
  for (let gx = gx0; gx <= gx1; gx++) {
    for (let gy = gy0; gy <= gy1; gy++) {
      const bucket = grid.buckets.get(packKey(gx, gy, zBucket))
      if (!bucket) continue
      for (let i = 0; i < bucket.length; i++) {
        if (wallBlocksMove(bucket[i], x, y, nx, ny, floorZ)) return false
      }
    }
  }
  return true
}
