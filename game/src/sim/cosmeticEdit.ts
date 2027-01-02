import type { Module, StationData } from './types.ts'
import { finishDef, finishOf } from './finishes.ts'
import { isSimInertDecorEdit } from './decorInert.ts'

export function modulesIdentical(a: readonly Module[], b: readonly Module[]): boolean {
  if (a === b) return true
  if (a.length !== b.length) return false
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i] && JSON.stringify(a[i]) !== JSON.stringify(b[i])) return false
  }
  return true
}

/** §4.3: appearance may change without changing the walk graph. Fail closed for
 * metadata, topology, zones, tags and functional module changes, including
 * future fields. Sim-inert decor (floor stickers, wall panels, hanging
 * fittings and wayfinding furniture that `buildGraph` never reads) skips
 * routing the same way paint does. */
export function isCosmeticStationEdit(before: StationData, after: StationData): boolean {
  if (before.cells.length !== after.cells.length) return false
  const { cells: _a, modules: _am, groundFaces: _agf, ...a } = before
  const { cells: _b, modules: _bm, groundFaces: _bgf, ...b } = after
  if (JSON.stringify(a) !== JSON.stringify(b)) return false
  if (!modulesIdentical(_am, _bm)) return isSimInertDecorEdit(before, after)
  if (before.cells === after.cells) return true
  for (let i = 0; i < before.cells.length; i++) {
    const old = before.cells[i], next = after.cells[i]
    if (old === next) continue
    const { finish: _oldFinish, ...oldCell } = old
    const { finish: _nextFinish, ...nextCell } = next
    if (JSON.stringify(oldCell) !== JSON.stringify(nextCell)) return false
    const oldTop = finishOf(old, 'top'), nextTop = finishOf(next, 'top')
    const oldDef = finishDef(oldTop), nextDef = finishDef(nextTop)
    if (oldDef.speed !== nextDef.speed || oldDef.cover !== nextDef.cover
      || (oldTop === 'floor.track') !== (nextTop === 'floor.track')) return false
  }
  return true
}
