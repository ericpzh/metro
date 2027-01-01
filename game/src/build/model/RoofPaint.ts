// The roof's 材质 gesture (§4.3): one tile, a dragged rectangle, or its connected roof in 整面 mode.
import type { FinishId, Module } from '../../sim/types.ts'
import { trackCells } from '../../sim/track.ts'
import type { StationState } from './State.ts'

export type RoofModule = Extract<Module, { type: 'roof' }>
export type RoofPaintFace = 'top' | 'bottom' | 'both'

function sameRoofPlane(anchor: RoofModule, m: Module): m is RoofModule {
  if (m.type !== 'roof' || m.z !== anchor.z) return false
  const anchorIsVariant = Boolean(anchor.cfg.variant)
  if (Boolean(m.cfg.variant) !== anchorIsVariant) return false
  if (!anchorIsVariant && (m.cfg.plateSnap ?? '') !== (anchor.cfg.plateSnap ?? '')) return false
  return true
}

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
  const out: RoofModule[] = []
  for (const m of modules) {
    if (!sameRoofPlane(anchor, m)) continue
    const hit = trackCells(m).some(([x, y]) => x >= minX && x <= maxX && y >= minY && y <= maxY)
    if (hit) out.push(m)
  }
  return out
}

/** All roof modules on `anchor`'s plane connected to `anchor` via 4-neighbour cell adjacency. */
export function connectedRoofs(modules: readonly Module[], anchor: RoofModule): RoofModule[] {
  const roofs = modules.filter((m): m is RoofModule => sameRoofPlane(anchor, m))
  const byCell = new Map(roofs.flatMap((m) => trackCells(m).map(([x, y]) => [`${x},${y}`, m] as const)))
  const seen = new Set<string>([anchor.id])
  const queue: RoofModule[] = [anchor]
  for (let i = 0; i < queue.length; i++) {
    const m = queue[i]
    for (const [x, y] of trackCells(m)) {
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const neighbour = byCell.get(`${x + dx},${y + dy}`)
        if (!neighbour || seen.has(neighbour.id)) continue
        seen.add(neighbour.id)
        queue.push(neighbour)
      }
    }
  }
  return queue
}

/** Paint or clear the finish on a set of roof module IDs in one immutable update. */
export function paintRoofModules(
  state: StationState,
  ids: Iterable<string>,
  finish: FinishId | null,
  face: RoofPaintFace = 'top',
): StationState {
  const targetIds = ids instanceof Set ? ids : new Set(ids)
  if (targetIds.size === 0) return state
  let changed = false
  const modules = state.modules.map((m) => {
    if (m.type !== 'roof' || !targetIds.has(m.id)) return m
    if (face === 'bottom' && !m.cfg.variant) {
      if ((m.cfg.bottomFinish ?? null) === finish) return m
      const cfg = { ...m.cfg }
      if (finish === null) delete cfg.bottomFinish
      else cfg.bottomFinish = finish
      changed = true
      return { ...m, cfg }
    }
    if (face === 'both' && !m.cfg.variant) {
      if ((m.cfg.finish ?? null) === finish && m.cfg.bottomFinish === undefined) return m
      const cfg = { ...m.cfg }
      if (finish === null) delete cfg.finish
      else cfg.finish = finish
      delete cfg.bottomFinish
      changed = true
      return { ...m, cfg }
    }
    if ((m.cfg.finish ?? null) === finish) return m
    const cfg = { ...m.cfg }
    if (finish === null) delete cfg.finish
    else cfg.finish = finish
    changed = true
    return { ...m, cfg }
  })
  return changed ? { ...state, modules } : state
}

export function paintRoofSurface(
  state: StationState,
  id: string,
  finish: FinishId | null,
  surface = false,
  face: RoofPaintFace = 'top',
): StationState {
  const roof = state.modules.find((m): m is RoofModule => m.id === id && m.type === 'roof')
  if (!roof) return state
  const ids = surface ? connectedRoofs(state.modules, roof).map((m) => m.id) : [id]
  return paintRoofModules(state, ids, finish, face)
}
