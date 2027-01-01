// The roof's 材质 gesture (§4.3): one tile, a dragged rectangle, or its connected roof in 整面 mode.
import type { FinishId, Module } from '../../sim/types.ts'
import { angledCells, trackCells } from '../../sim/track.ts'
import { axisAddress, moduleRot } from '../../sim/blockAxis.ts'
import type { StationState } from './State.ts'

export type RoofModule = Extract<Module, { type: 'roof' }>
export type RoofPaintFace = 'top' | 'bottom' | 'both'

function roofCells(m: RoofModule): Array<[number, number, number]> {
  if (!m.axis) return trackCells(m)
  const out: Array<[number, number, number]> = []
  angledCells({ x: m.x, y: m.y, rot: moduleRot(m), railOffset: m.railOffset }, m.w ?? 1, m.d ?? 1, (x, y) => out.push([x, y, m.z]))
  return out.length > 0 ? out : [[m.x, m.y, m.z]]
}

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
  const axis = anchor.axis ?? 0
  const la = axis ? axisAddress(axis, [a[0], a[1], anchor.z], true) : [a[0], a[1], anchor.z]
  const lb = axis ? axisAddress(axis, [b[0], b[1], anchor.z], true) : [b[0], b[1], anchor.z]
  const minX = Math.min(la[0], lb[0])
  const maxX = Math.max(la[0], lb[0])
  const minY = Math.min(la[1], lb[1])
  const maxY = Math.max(la[1], lb[1])
  const out: RoofModule[] = []
  for (const m of modules) {
    if (!sameRoofPlane(anchor, m)) continue
    const cells = axis && (m.axis ?? 0) === axis
      ? [[m.x, m.y, m.z] as [number, number, number]]
      : roofCells(m)
    const hit = cells.some(([x, y]) => {
      const [u, v] = axis ? axisAddress(axis, [x, y, anchor.z], true) : [x, y]
      return u >= minX && u <= maxX && v >= minY && v <= maxY
    })
    if (hit) out.push(m)
  }
  return out
}

/** All roof modules on `anchor`'s plane connected to `anchor` via 4-neighbour cell adjacency. */
export function connectedRoofs(modules: readonly Module[], anchor: RoofModule): RoofModule[] {
  const roofs = modules.filter((m): m is RoofModule => sameRoofPlane(anchor, m))
  const byCell = new Map(roofs.flatMap((m) => roofCells(m).map(([x, y]) => [`${x},${y}`, m] as const)))
  const byAnchor = new Map(roofs.map((m) => [`${m.x},${m.y}`, m] as const))
  const seen = new Set<string>([anchor.id])
  const queue: RoofModule[] = [anchor]
  for (let i = 0; i < queue.length; i++) {
    const m = queue[i]
    const axis = m.axis ?? 0
    if (axis) {
      const [u, v] = axisAddress(axis, [m.x, m.y, m.z], true)
      const stepW = Math.max(1, m.w ?? 1), stepD = Math.max(1, m.d ?? 1)
      const rot = ((m.rot ?? 0) % 4 + 4) % 4
      const sx = rot % 2 === 0 ? stepW : stepD
      const sy = rot % 2 === 0 ? stepD : stepW
      for (const [du, dv] of [[sx, 0], [-sx, 0], [0, sy], [0, -sy], [1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const [nx, ny] = axisAddress(axis, [u + du, v + dv, m.z])
        const neighbour = byAnchor.get(`${nx},${ny}`) ?? byCell.get(`${nx},${ny}`)
        if (!neighbour || seen.has(neighbour.id)) continue
        seen.add(neighbour.id)
        queue.push(neighbour)
      }
    }
    for (const [x, y] of roofCells(m)) {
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
