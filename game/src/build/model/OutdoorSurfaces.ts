import type { Module, Vec3i } from '../../sim/types.ts'
import { axisDegrees, moduleAxisDegrees, orientedModuleAnchor } from '../../sim/blockAxis.ts'
import {
  joinOutdoorSurfacePlans,
  lawnVariantFromPaletteId,
  outdoorSurfaceIndex,
  outdoorSurfaceTypeOf,
  sameOutdoorSurface,
  sidewalkVariantFromPaletteId,
  surfaceAxisKey,
  type OutdoorSurfaceModule,
} from '../../sim/outdoorSurfaces.ts'
import { checkModulePlacements } from '../validation.ts'
import type { StationState } from './State.ts'

/** §4.3/§9.5: independent tiles validate against one snapshot, then publish one array. */
export function editOutdoorSurfaces(state: StationState, cells: readonly (readonly [number, number, number])[], paletteId: string, rot: number, remove = false, flat = false, axis = 0) {
  const normAxis = axis ? axisDegrees(axis) : 0
  const surfaceType = outdoorSurfaceTypeOf(paletteId)
  const sidewalkVariant = surfaceType === 'sidewalk' ? sidewalkVariantFromPaletteId(paletteId) : undefined
  const lawnVariant = surfaceType === 'lawn' ? lawnVariantFromPaletteId(paletteId) : undefined
  const isFlat = flat === true
  const cfg = surfaceType === 'sidewalk'
    ? { ...(sidewalkVariant && sidewalkVariant !== 'standard' ? { variant: sidewalkVariant } : {}), ...(isFlat ? { flat: true } : {}) }
    : { ...(lawnVariant && lawnVariant !== 'standard' ? { variant: lawnVariant } : {}), ...(isFlat ? { flat: true } : {}) }
  const { tilesByAxis } = outdoorSurfaceIndex(state.modules)
  const seen = new Set<string>(), removals = new Set<string>(), replaces = new Map<string, string>(), candidates: OutdoorSurfaceModule[] = []
  const ids = new Set(state.modules.map(m => m.id))
  let serial = state.modules.length + 1
  for (const [x, y, z] of cells) {
    const key = surfaceAxisKey(x, y, z, normAxis)
    if (seen.has(key)) continue
    seen.add(key)
    const held = tilesByAxis.get(key)
    if (remove) { if (held?.type === surfaceType && moduleAxisDegrees(held) === normAxis) removals.add(held.id); continue }
    const target = { type: surfaceType, cfg } as Pick<Module, 'type' | 'cfg'>
    if (held && sameOutdoorSurface(held, target)) continue
    let id: string
    do { id = `${surfaceType}-${serial++}` } while (ids.has(id))
    ids.add(id)
    const anchor = normAxis ? orientedModuleAnchor(x, y, normAxis) : { x, y }
    const at: Vec3i = { x: anchor.x, y: anchor.y, z }
    candidates.push(surfaceType === 'sidewalk'
      ? { ...at, id, type: 'sidewalk', rot, ...(anchor.axis ? { axis: anchor.axis } : {}), ...(anchor.railOffset ? { railOffset: anchor.railOffset } : {}), cfg: { ...(sidewalkVariant && sidewalkVariant !== 'standard' ? { variant: sidewalkVariant } : {}), ...(isFlat ? { flat: true } : {}) } }
      : { ...at, id, type: 'lawn', rot, ...(anchor.axis ? { axis: anchor.axis } : {}), ...(anchor.railOffset ? { railOffset: anchor.railOffset } : {}), cfg: { ...(lawnVariant && lawnVariant !== 'standard' ? { variant: lawnVariant } : {}), ...(isFlat ? { flat: true } : {}) } })
    // §4.3: a different finish on this tile (lawn ↔ sidewalk, or another variant /
    // thickness) is **replaced** — one finish per tile — but only once this candidate
    // is accepted: a cell the verdict refuses keeps the finish it had, so a
    // replacement never deletes without placing.
    if (held) replaces.set(id, held.id)
  }
  const check = checkModulePlacements(state, candidates.map(module => ({ id: module.id, module, layer: true })))
  const accepted = candidates.filter(m => !check.refused.has(m.id))
  const replacedIds = new Set<string>()
  for (const m of accepted) {
    const replaced = replaces.get(m.id)
    if (replaced) replacedIds.add(replaced)
  }
  if (!remove && accepted.length) {
    joinOutdoorSurfacePlans(state.modules, accepted, cells as readonly [number, number, number][], normAxis, replacedIds)
  }
  const added = accepted.filter(m => !(m.cfg.patches && m.cfg.patches.length === 0))
  for (const m of added) {
    const replaced = replaces.get(m.id)
    if (replaced) removals.add(replaced)
  }
  const next = added.length || removals.size ? { ...state, modules: [...state.modules.filter(m => !removals.has(m.id)), ...added] } : state
  return { state: next, check }
}
