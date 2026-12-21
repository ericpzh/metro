// The platform/tunnel track structure finish is separate from its rails.
import type { Face, FinishId } from '../../sim/types.ts'
import type { StationState } from './State.ts'
import { hasRoundTunnel } from '../../sim/tunnel.ts'

const ALL_FACES: readonly Face[] = ['n', 's', 'e', 'w', 'top', 'bottom']

/**
 * Paint a round tunnel's exterior casing. Pass `face` to set/erase a single
 * exterior face (`n`, `s`, `e`, `w`, `top`, `bottom`); omit `face` to paint
 * or clear all six faces together.
 */
export function paintTunnelCasing(state: StationState, id: string, finish: FinishId | null, face?: Face): StationState {
  const track = state.modules.find((m) => m.id === id)
  if (track?.type !== 'track' || !hasRoundTunnel(track)) return state
  if (face === undefined) {
    const hasPerFace = !!track.cfg.surfaceFinishes && Object.keys(track.cfg.surfaceFinishes).length > 0
    if ((track.cfg.tunnelFinish ?? null) === finish && !hasPerFace) return state
    const cfg = { ...track.cfg }
    delete cfg.surfaceFinishes
    if (finish === null) delete cfg.tunnelFinish
    else cfg.tunnelFinish = finish
    return { ...state, modules: state.modules.map((m) => m === track ? { ...track, cfg } : m) }
  }
  const current = track.cfg.surfaceFinishes?.[face] ?? track.cfg.tunnelFinish ?? null
  if (current === finish) return state
  const cfg = { ...track.cfg }
  const finishes: Partial<Record<Face, FinishId>> = { ...cfg.surfaceFinishes }
  if (finish === null) {
    if (cfg.tunnelFinish) {
      for (const f of ALL_FACES) {
        if (f !== face && finishes[f] === undefined) finishes[f] = cfg.tunnelFinish
      }
      delete cfg.tunnelFinish
    }
    delete finishes[face]
  } else if (cfg.tunnelFinish === finish) {
    delete finishes[face]
  } else {
    finishes[face] = finish
  }
  if (Object.keys(finishes).length) cfg.surfaceFinishes = finishes
  else delete cfg.surfaceFinishes
  return { ...state, modules: state.modules.map((m) => m === track ? { ...track, cfg } : m) }
}

/** Paint one concrete outer face (or all six faces when `face` is omitted) of a platform or tunnel track. */
export function paintTrackSurface(state: StationState, id: string, face: Face | undefined, finish: FinishId | null): StationState {
  const track = state.modules.find((m) => m.id === id && m.type === 'track' && !m.cfg.bridge)
  if (!track || track.type !== 'track') return state
  if (face === undefined) {
    const cfg = { ...track.cfg }
    if (finish === null) {
      if (!cfg.surfaceFinishes || Object.keys(cfg.surfaceFinishes).length === 0) return state
      delete cfg.surfaceFinishes
      return { ...state, modules: state.modules.map((m) => m.id === id ? { ...track, cfg } : m) }
    }
    const existing = cfg.surfaceFinishes
    if (existing && ALL_FACES.every((f) => existing[f] === finish)) return state
    const finishes: Partial<Record<Face, FinishId>> = {}
    for (const f of ALL_FACES) finishes[f] = finish
    cfg.surfaceFinishes = finishes
    return { ...state, modules: state.modules.map((m) => m.id === id ? { ...track, cfg } : m) }
  }
  if ((track.cfg.surfaceFinishes?.[face] ?? null) === finish) return state
  const cfg = { ...track.cfg }
  const finishes = { ...cfg.surfaceFinishes }
  if (finish === null) delete finishes[face]
  else finishes[face] = finish
  if (Object.keys(finishes).length) cfg.surfaceFinishes = finishes
  else delete cfg.surfaceFinishes
  return { ...state, modules: state.modules.map((m) => m.id === id ? { ...track, cfg } : m) }
}
