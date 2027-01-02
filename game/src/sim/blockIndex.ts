import type { Cell, Module } from './types.ts'
import { blockedCellsByLevel, trackBedKeys, type BlockCheck } from './placement.ts'
import { rampOpeningAt, rampOpeningsInWindow } from './openings.ts'
import { axisDegrees, orientedCellCenter } from './blockAxis.ts'
import { exitFootprintCells, isExitHeadHouse } from './exits.ts'
import { tunnelCells } from './tunnel.ts'
import { registerDocumentCache } from './documentCaches.ts'
import { trackCutsGround } from './ground.ts'

export interface BlockIndex {
  (z: number): Set<string>
  track: Set<string>
  opening: (x: number, y: number, z: number, axis?: number) => boolean
  ground: (x: number, y: number, z: number) => boolean
  solid: Set<string>
  checks: Map<string, BlockCheck>
}

const cache = new WeakMap<readonly Cell[], WeakMap<readonly Module[], BlockIndex>>()
const cellSetsCache = new WeakMap<readonly Cell[], { solid: Set<string>; voidGround: Set<string> }>()

function cellSets(cells: readonly Cell[]): { solid: Set<string>; voidGround: Set<string> } {
  let entry = cellSetsCache.get(cells)
  if (entry) return entry
  const solid = new Set<string>()
  const voidGround = new Set<string>()
  for (const c of cells) {
    if (c.fill === 'solid') solid.add(`${c.x},${c.y},${c.z}`)
    else if (c.z === 0) voidGround.add(`${c.x},${c.y}`)
  }
  entry = { solid, voidGround }
  cellSetsCache.set(cells, entry)
  return entry
}

/** Immutable document arrays own the index; a new edit invalidates it naturally.
 * §5: enumerate each ramp's own footprint, never scan all modules per candidate. */
export function blockIndex(cells: readonly Cell[], modules: readonly Module[]): BlockIndex {
  let byModules = cache.get(cells)
  if (!byModules) cache.set(cells, byModules = new WeakMap())
  const held = byModules.get(modules)
  if (held) return held
  const index = blockedCellsByLevel(modules, cells) as BlockIndex
  index.checks = new Map()
  index.track = trackBedKeys(cells, modules)
  const { solid, voidGround } = cellSets(cells)
  index.solid = solid
  const exits = new Set<string>()
  const trackGround = new Set<string>()
  for (const mod of modules) if (mod.type === 'track' && trackCutsGround(mod)) {
    for (const [x, y] of tunnelCells(mod)) trackGround.add(`${x},${y}`)
  }
  for (const mod of modules) if (mod.type === 'exit' && isExitHeadHouse(mod)) {
    for (const [x, y, z] of exitFootprintCells(mod)) exits.add(`${x},${y},${z}`)
  }
  const openings = new Map<number, Set<string>>()
  index.opening = (x, y, z, axis = 0) => {
    const normAxis = axis ? axisDegrees(axis) : 0
    if (normAxis) {
      const [wx, wy] = orientedCellCenter(x, y, normAxis)
      if (exits.has(`${Math.floor(wx)},${Math.floor(wy)},${z}`)) return true
      return rampOpeningAt(modules, x, y, z, normAxis)
    }
    if (exits.has(`${x},${y},${z}`)) return true
    let at = openings.get(z)
    if (!at) {
      at = rampOpeningsInWindow(modules, z, { x0: -Infinity, x1: Infinity, y0: -Infinity, y1: Infinity })
      openings.set(z, at)
    }
    return at.has(`${x},${y}`)
  }
  index.ground = (x, y, z) => z === 0 && !voidGround.has(`${x},${y}`) && !trackGround.has(`${x},${y}`) && !index.opening(x, y, z)
  byModules.set(modules, index)
  return index
}

// A retired undo frame must not keep its 130 000-key occupancy set alive.
registerDocumentCache((cells, modules, liveCells, liveModules) => {
  if (cells === liveCells && modules === liveModules) return
  if (modules !== liveModules) cache.get(cells)?.delete(modules)
  if (cells !== liveCells) {
    cache.delete(cells)
    cellSetsCache.delete(cells)
  }
})
