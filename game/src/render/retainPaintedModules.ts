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
  if (before.cells === after.cells || before.cells.length !== after.cells.length) return false
  if (before.modules !== after.modules || !sameModuleMetadata(before, after)) return false
  let changed = false
  for (let i = 0; i < before.cells.length; i++) {
    const old = before.cells[i], next = after.cells[i]
    if (old === next) continue
    if (!sameCellVisual(old, next)) return false
    changed = true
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
  if (before.cells.length !== after.cells.length) {
    // Painting or erasing zones on virgin street (z === GROUND_Z) materialises
    // or drops plain solid ground records without altering any module geometry.
    const edit = localCellEdit(before, after)
    if (!edit) return false
    for (const c of edit.removed) if (!isPlainGroundCell(c)) return false
    for (const c of edit.added) if (!isPlainGroundCell(c)) return false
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
