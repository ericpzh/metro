import { floorBand, floorHeightAt } from '../sim/floors.ts'
import { GROUND_Z } from '../sim/ground.ts'
import type { Cell, StationData } from '../sim/types.ts'
import { localCellEdit } from './localCellEdit.ts'
import { sameModuleMetadata } from './moduleDependencies.ts'

function sameTags(a?: readonly string[], b?: readonly string[]): boolean {
  if (a === b) return true
  if (!a || !b || a.length !== b.length) return false
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false
  return true
}

function sameFinish(a?: Cell['finish'], b?: Cell['finish']): boolean {
  if (a === b) return true
  if (!a || !b) return false
  return a.top === b.top && a.bottom === b.bottom && a.n === b.n && a.s === b.s && a.e === b.e && a.w === b.w
}

function sameNonTopFinish(a?: Cell['finish'], b?: Cell['finish']): boolean {
  if (a === b) return true
  return (a?.bottom === b?.bottom) && (a?.n === b?.n) && (a?.s === b?.s) && (a?.e === b?.e) && (a?.w === b?.w)
}

function sameCellVisual(a: Cell, b: Cell): boolean {
  return a.x === b.x && a.y === b.y && a.z === b.z && a.fill === b.fill &&
    sameFinish(a.finish, b.finish) && sameTags(a.tags, b.tags)
}

function isPlainGroundCell(c: Cell): boolean {
  return c.z === GROUND_Z && c.fill === 'solid' && c.finish === undefined && c.tags === undefined
}

/**
 * True when an edit only changed cell `zone` and/or `room` metadata on existing
 * cells without altering any voxel shape, finish, tags, module, or station
 * metadata. Chunks and module models never read `cell.zone` or `cell.room`, so
 * `SceneRenderer.setStation` and `StationGeometry.resolve` can adopt the new
 * document in O(cells) reference scans without remeshing or rebuilding modules.
 */
export function isZoneMetadataOnlyEdit(before: StationData, after: StationData): boolean {
  if (before.cells.length !== after.cells.length) return false
  if (before.groundFaces !== after.groundFaces) return false
  if (before.modules !== after.modules || !sameModuleMetadata(before, after)) return false
  let changed = before.zoneTiles !== after.zoneTiles
  if (before.cells !== after.cells) {
    for (let i = 0; i < before.cells.length; i++) {
      const old = before.cells[i], next = after.cells[i]
      if (old === next) continue
      if (!sameCellVisual(old, next)) return false
      changed = true
    }
  }
  return changed
}

/**
 * A top-face paint or zone/room metadata edit changes chunks or overlays, not
 * equipment (§4.3). Stairs inherit their starting floor's finish, so those cells
 * are explicit exceptions. All structural, side-finish, module and station
 * metadata edits take the full build. RoomModel reads side finishes;
 * lifts/hangers/ramp joins read cell geometry.
 */
export function canRetainPaintedModules(before: StationData, after: StationData): boolean {
  if (!sameModuleMetadata(before, after)) return false
  if (before.cells === after.cells && (before.groundFaces !== after.groundFaces || before.zoneTiles !== after.zoneTiles)) return true
  if (before.cells.length !== after.cells.length) {
    // Painting or erasing zones on virgin street (z === GROUND_Z), or materialising
    // painted-ground cells during a mixed ceiling flood, never alters module geometry.
    const edit = localCellEdit(before, after)
    if (!edit) return false
    const isRetainableGround = (c: Cell): boolean =>
      isPlainGroundCell(c) || (c.z === GROUND_Z && c.fill === 'solid' && c.tags?.length === 1 && c.tags[0] === 'painted-ground' && !c.finish?.top && !c.finish?.n && !c.finish?.s && !c.finish?.e && !c.finish?.w)
    for (const c of edit.removed) if (!isRetainableGround(c)) return false
    for (const c of edit.added) if (!isRetainableGround(c)) return false
    return true
  }
  let stairStarts: Set<string> | null = null
  for (let i = 0; i < before.cells.length; i++) {
    const old = before.cells[i], next = after.cells[i]
    if (old === next) continue
    if (old.x !== next.x || old.y !== next.y || old.z !== next.z || old.fill !== next.fill) return false
    if (!sameTags(old.tags, next.tags) || !sameNonTopFinish(old.finish, next.finish)) return false
    if (old.finish?.top !== next.finish?.top) {
      if (!stairStarts) {
        stairStarts = new Set<string>()
        for (const mod of after.modules) {
          if (mod.type !== 'stair') continue
          stairStarts.add(`${mod.x},${mod.y},${mod.z}`)
          if (mod.from) stairStarts.add(`${mod.from.x},${mod.from.y},${mod.from.z}`)
        }
      }
      if (stairStarts.has(`${next.x},${next.y},${next.z}`)) return false
    }
  }
  return true
}

const FLOOR_HEIGHT_SENSITIVE_TYPES = new Set([
  'pillar', 'hanger', 'roof', 'glass', 'door',
  'stair', 'escalator', 'walkway', 'lift', 'exit',
  'sign', 'tv', 'monitor', 'clock', 'cctv', 'light', 'vent',
  'booth', 'room', 'track', 'platform-edge', 'psd-end', 'noise-barrier',
])

/**
 * When an edit only changes floor elevations (`floors` / `levelBase` / `storeyHeight`)
 * without mutating cells, modules, or other station metadata, return the set of
 * unaffected module IDs whose `floorBand` and (for height-sensitive modules)
 * `floorHeightAt` are unchanged. On large stations like Tianhe Park, this retains
 * ~98-99% of placed modules and avoids tearing down and rebuilding all 77k+ modules
 * and EquipmentBatches synchronously.
 */
export function floorsOnlyKeepIds(before: StationData, after: StationData): Set<string> | null {
  if (before.cells !== after.cells || before.modules !== after.modules) return null
  const {
    cells: _bc, modules: _bm, floors: bf, levelBase: blb, storeyHeight: bsh, ...restBefore
  } = before
  const {
    cells: _ac, modules: _am, floors: af, levelBase: alb, storeyHeight: ash, ...restAfter
  } = after
  if (JSON.stringify(restBefore) !== JSON.stringify(restAfter)) return null
  if (blb === alb && bsh === ash && JSON.stringify(bf ?? null) === JSON.stringify(af ?? null)) return null

  const keep = new Set<string>()
  for (const mod of after.modules) {
    if (mod.type === 'lift') continue
    const from = 'from' in mod ? mod.from : undefined
    const to = 'to' in mod ? mod.to : undefined
    const bBand = floorBand(mod.z, bf, blb, bsh)
    const aBand = floorBand(mod.z, af, alb, ash)
    if (bBand !== aBand) continue
    if (from && floorBand(from.z, bf, blb, bsh) !== floorBand(from.z, af, alb, ash)) continue
    if (to && floorBand(to.z, bf, blb, bsh) !== floorBand(to.z, af, alb, ash)) continue
    if (FLOOR_HEIGHT_SENSITIVE_TYPES.has(mod.type)) {
      if (floorHeightAt(mod.z, bf, blb, bsh) !== floorHeightAt(mod.z, af, alb, ash)) continue
      if (from && floorHeightAt(from.z, bf, blb, bsh) !== floorHeightAt(from.z, af, alb, ash)) continue
      if (to && floorHeightAt(to.z, bf, blb, bsh) !== floorHeightAt(to.z, af, alb, ash)) continue
    }
    keep.add(mod.id)
  }
  return keep
}
