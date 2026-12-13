// The roof's 材质 gesture (§4.3): one tile, a dragged rectangle, or its connected roof in 整面 mode.
import type { FinishId, Module } from '../../sim/types.ts'
import { trackCells } from '../../sim/track.ts'
import type { StationState } from './State.ts'

export type RoofModule = Extract<Module, { type: 'roof' }>

/** Roof modules on `anchor`'s plane intersecting the `[a, b]` plan rectangle. */
export function roofsInRect(
  modules: readonly Module[],
  anchor: RoofModule,
  a: readonly [number, number],
  b: readonly [number, number],
): RoofModule[] {
  const minX = Math.min(a[0], b[0])
  const maxX = Math.max(a[0], b[0])
  const minY = Math.min(a[1], b[1])
  const maxY = Math.max(a[1], b[1])
  const anchorIsVariant = Boolean(anchor.cfg.variant)
  const anchorSnap = anchor.cfg.plateSnap ?? ''
  const out: RoofModule[] = []
  for (const m of modules) {
    if (m.type !== 'roof' || m.z !== anchor.z) continue
    if (Boolean(m.cfg.variant) !== anchorIsVariant) continue
    if (!anchorIsVariant && (m.cfg.plateSnap ?? '') !== anchorSnap) continue
    const hit = trackCells(m).some(([x, y]) => x >= minX && x <= maxX && y >= minY && y <= maxY)
    if (hit) out.push(m)
  }
  return out
}

/** Paint or clear the finish on a set of roof module IDs in one immutable update. */
export function paintRoofModules(state: StationState, ids: Iterable<string>, finish: FinishId | null): StationState {
  const targetIds = ids instanceof Set ? ids : new Set(ids)
  if (targetIds.size === 0) return state
  let changed = false
  const modules = state.modules.map((m) => {
    if (m.type !== 'roof' || !targetIds.has(m.id) || (m.cfg.finish ?? null) === finish) return m
    const cfg = { ...m.cfg }
    if (finish === null) delete cfg.finish
    else cfg.finish = finish
    changed = true
    return { ...m, cfg }
  })
  return changed ? { ...state, modules } : state
}

export function paintRoofSurface(state: StationState, id: string, finish: FinishId | null, surface = false): StationState {
  const roof = state.modules.find((m): m is RoofModule => m.id === id && m.type === 'roof')
  if (!roof) return state
  const ids = new Set([id])
  if (surface) {
    const roofs = state.modules.filter((m): m is RoofModule => m.type === 'roof' && m.z === roof.z)
    const byCell = new Map(roofs.flatMap((m) => trackCells(m).map(([x, y]) => [`${x},${y}`, m] as const)))
    const queue: typeof roofs = [roof]
    for (let i = 0; i < queue.length; i++) {
      const m = queue[i]
      for (const [x, y] of trackCells(m)) {
        for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          const neighbour = byCell.get(`${x + dx},${y + dy}`)
          if (!neighbour || ids.has(neighbour.id)) continue
          ids.add(neighbour.id)
          queue.push(neighbour)
        }
      }
    }
  }
  return paintRoofModules(state, ids, finish)
}
