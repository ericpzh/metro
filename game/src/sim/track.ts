import { sizeScaleLabel } from './scaleLabels.ts'
import { PSD_FULL_DOOR_WIDTH_SCALE, PSD_WALL_OFFSET } from './constants.ts'
import { passengerDoorCentres, doorWidthAt, type StockClass } from './stock.ts'
// Track geometry and orientation — GAME-SPEC §5.4 track kit, §4.3 track bed.
//
// A track piece is a fixed-footprint bed: `w` cells of run along its local +x
// and `d` cells of depth along local +y, quarter-turned by `rot` so a line can
// run east–west or north–south. This one source of truth is shared by the
// builder (`build/rail.ts`), the occupancy/collision helpers
// (`sim/placement.ts`), the graph (`sim/station.ts`), the train anchor
// (`sim/world.ts`) and the renderer, so none of them can disagree about what
// the piece covers or which way it runs.
//
// Rotation is counter-clockwise: rot 0 runs +x, 1 +y, 2 −x, 3 −y. Continuous
// offsets are allowed, because a run centre is a half-cell. Pure data — no
// three, no DOM.

import type { BridgeStopper, Cell, LineDef, LineDirection, Module, PlatformDoorSide, RailDirection, TrackBed, TrackCatenaryStyle } from './types.ts'

export function trackBedStyle(track: Pick<TrackModule, 'cfg'>): TrackBed {
  return track.cfg.trackBed === 'ballast' ? 'ballast' : 'concrete'
}

export function platformDoorSide(value: unknown): PlatformDoorSide {
  return value === 'left' || value === 'right' ? value : 'both'
}

export function platformAlightSide(track: Pick<TrackModule, 'cfg'>): PlatformDoorSide {
  return platformDoorSide(track.cfg.alightSide)
}

export function platformBoardSide(track: Pick<TrackModule, 'cfg'>): PlatformDoorSide {
  return platformDoorSide(track.cfg.boardSide)
}

export function nextPlatformDoorSide(side: PlatformDoorSide): PlatformDoorSide {
  switch (side) {
    case 'both': return 'left'
    case 'left': return 'right'
    case 'right': return 'both'
  }
}

/** Combined 5-option dual-platform flow preset: both sides, left board / right alight, left alight / right board, left only, or right only. */
export type PlatformDoorFlow = 'both' | 'left-board' | 'left-alight' | 'left-only' | 'right-only'

export function platformDoorFlowOf(alightSide: PlatformDoorSide, boardSide: PlatformDoorSide): PlatformDoorFlow {
  if (boardSide === 'left' && alightSide === 'right') return 'left-board'
  if (alightSide === 'left' && boardSide === 'right') return 'left-alight'
  if (alightSide === 'left' && boardSide === 'left') return 'left-only'
  if (alightSide === 'right' && boardSide === 'right') return 'right-only'
  return 'both'
}

export function platformDoorSidesForFlow(flow: PlatformDoorFlow): { alightSide: PlatformDoorSide; boardSide: PlatformDoorSide } {
  if (flow === 'left-board') return { alightSide: 'right', boardSide: 'left' }
  if (flow === 'left-alight') return { alightSide: 'left', boardSide: 'right' }
  if (flow === 'left-only') return { alightSide: 'left', boardSide: 'left' }
  if (flow === 'right-only') return { alightSide: 'right', boardSide: 'right' }
  return { alightSide: 'both', boardSide: 'both' }
}

export function nextPlatformDoorFlow(flow: PlatformDoorFlow): PlatformDoorFlow {
  switch (flow) {
    case 'both': return 'left-board'
    case 'left-board': return 'left-alight'
    case 'left-alight': return 'left-only'
    case 'left-only': return 'right-only'
    case 'right-only': return 'both'
  }
}

/**
 * Map a track-local platform edge side (`'left'` = local `+y`, `'right'` = local `-y`)
 * to the train's own left/right side given its travel heading (`dirSign >= 0` for `+x`,
 * `dirSign < 0` for `-x`).
 */
export function trainEdgeSide(edgeSide: 'left' | 'right', dirSign = 1): 'left' | 'right' {
  return dirSign < 0 ? (edgeSide === 'left' ? 'right' : 'left') : edgeSide
}

/**
 * Whether an active platform edge on `edgeSide` is permitted for boarding or
 * alighting under `setting` (expressed in the train's own left/right frame).
 * Only narrows traffic when both platform sides have open doors — single-sided
 * platforms always allow both boarding and alighting.
 */
export function platformSideAllowed(
  setting: PlatformDoorSide,
  edgeSide: 'left' | 'right',
  bothSidesOpen: boolean,
  dirSign = 1,
): boolean {
  return !bothSidesOpen || setting === 'both' || setting === trainEdgeSide(edgeSide, dirSign)
}

/** Whether train doors and PSDs on `edgeSide` should open for boarding or alighting. */
export function platformDoorSideOpen(
  alightSide: PlatformDoorSide,
  boardSide: PlatformDoorSide,
  edgeSide: 'left' | 'right',
  bothSidesOpen: boolean,
  dirSign = 1,
): boolean {
  return platformSideAllowed(alightSide, edgeSide, bothSidesOpen, dirSign)
    || platformSideAllowed(boardSide, edgeSide, bothSidesOpen, dirSign)
}

export function nextTrackBedStyle(bed: TrackBed): TrackBed {
  return bed === 'ballast' ? 'concrete' : 'ballast'
}

export function nextRailDirection(direction: RailDirection): RailDirection {
  switch (direction) {
    case 'up': return 'down'
    case 'down': return 'terminal'
    case 'terminal': return 'up'
  }
}

/** Effective overhead-wire style for a catenary track; bridges default to open gantries. */
export function trackCatenaryStyle(track: Pick<TrackModule, 'cfg'>): TrackCatenaryStyle {
  if (track.cfg.tunnel) return 'canopy'
  if (track.cfg.bridge) {
    return track.cfg.catenaryStyle === 'canopy' || track.cfg.catenaryStyle === 'none'
      ? track.cfg.catenaryStyle
      : 'gantry'
  }
  return track.cfg.catenaryStyle === 'gantry' ? 'gantry' : 'canopy'
}

export function nextBridgeCatenaryStyle(style: TrackCatenaryStyle): TrackCatenaryStyle {
  switch (style) {
    case 'gantry': return 'canopy'
    case 'canopy': return 'none'
    default: return 'gantry'
  }
}

/** End of a track carrying a buffer stop: +1 for local +x (`end`), −1 for local −x (`start`), 0 for none. */
export function bridgeStopperEnd(track: Pick<TrackModule, 'cfg'>): 1 | -1 | 0 {
  if (track.cfg.bridgeStopper === 'end') return 1
  if (track.cfg.bridgeStopper === 'start') return -1
  return 0
}

export function bridgeStopperForEnd(end: 1 | -1): Exclude<BridgeStopper, 'none'> {
  return end > 0 ? 'end' : 'start'
}

/**
 * A terminal platform uses the line's configured direction for destination signage,
 * flipping to the opposite outbound direction when that direction terminates at this station.
 */
export function railLineDirection(
  direction: RailDirection | undefined,
  fallback: LineDirection = 'up',
  line?: Pick<LineDef, 'upTerminus' | 'downTerminus'>,
  stationName?: string,
): LineDirection {
  if (direction === 'up' || direction === 'down') return direction
  if (direction === 'terminal' && line && stationName) {
    const station = stationName.trim()
    if (station) {
      const primary = fallback === 'down' ? 'down' : 'up'
      const primaryDest = (primary === 'down' ? line.downTerminus : line.upTerminus)?.trim() ?? ''
      if (primaryDest === station) {
        return primary === 'down' ? 'up' : 'down'
      }
    }
  }
  return fallback
}

/** Clear courses above the bed, including the overhead support assembly. */
export function trackHeadroom(track: TrackModule): number {
  return track.cfg.power === 'catenary' && trackCatenaryStyle(track) === 'gantry' ? 4 : 3
}

/** Length presets shared by the tunnel and elevated track tools. */
export const TRACK_RUN_LENGTHS = [4, 16, 32, 64, 128] as const

export function supportedTrackRunLength(length: number): number {
  return TRACK_RUN_LENGTHS.reduce((closest, candidate) =>
    Math.abs(candidate - length) < Math.abs(closest - length) ? candidate : closest)
}

export function nextTrackRunLength(length: number): number {
  const current = supportedTrackRunLength(length)
  return TRACK_RUN_LENGTHS[(TRACK_RUN_LENGTHS.indexOf(current as (typeof TRACK_RUN_LENGTHS)[number]) + 1) % TRACK_RUN_LENGTHS.length]
}

export function trackRunLengthLabel(length: number): string {
  const index = TRACK_RUN_LENGTHS.indexOf(supportedTrackRunLength(length) as (typeof TRACK_RUN_LENGTHS)[number])
  return sizeScaleLabel('length', index, TRACK_RUN_LENGTHS.length)
}

export type TrackModule = Extract<Module, { type: 'track' }>
export type PlatformEdgeModule = Extract<Module, { type: 'platform-edge' }>

/** Distances from the berth to either end of the connected rail, in local metres. */
export function connectedRailRun(track: TrackModule, modules: readonly Module[]): { back: number; fwd: number; backStopped: boolean; fwdStopped: boolean } {
  const rot = track.rot ?? 0
  const [fx, fy] = trackFacing(rot)
  const [sx, sy] = trackSide(rot)
  const depth = track.d ?? 1
  const centre = track.w / 2
  const spans: Array<{ start: number; end: number; startStopped: boolean; endStopped: boolean }> = []
  for (const module of modules) {
    if (module.type !== 'track' || module.cfg.line !== track.cfg.line || module.z !== track.z || (module.rot ?? 0) !== rot) continue
    const dx = module.x - track.x + (module.railOffset?.[0] ?? 0) - (track.railOffset?.[0] ?? 0)
    const dy = module.y - track.y + (module.railOffset?.[1] ?? 0) - (track.railOffset?.[1] ?? 0)
    const across = dx * sx + dy * sy
    if (across >= depth-1e-8 || across + (module.d ?? 1) <= 1e-8) continue
    const along = Math.round((dx * fx + dy * fy)*1e8)/1e8
    spans.push({
      start: along,
      end: along + module.w,
      startStopped: bridgeStopperEnd(module) < 0,
      endStopped: bridgeStopperEnd(module) > 0,
    })
  }
  spans.sort((a, b) => a.start - b.start)
  let lo = 0
  let hi = track.w
  let fwdStopped = bridgeStopperEnd(track) > 0
  let backStopped = bridgeStopperEnd(track) < 0
  // Follow touching spans outward from the platform on each side.
  for (const span of spans) {
    if (span.start <= hi && span.end >= 0) {
      if (span.end > hi) {
        hi = span.end
        fwdStopped = span.endStopped
      } else if (span.end === hi && span.endStopped) {
        fwdStopped = true
      }
    }
  }
  for (let i = spans.length - 1; i >= 0; i--) {
    const span = spans[i]!
    if (span.end >= lo && span.start <= track.w) {
      if (span.start < lo) {
        lo = span.start
        backStopped = span.startStopped
      } else if (span.start === lo && span.startStopped) {
        backStopped = true
      }
    }
  }
  return { back: centre - lo, fwd: hi - centre, backStopped, fwdStopped }
}

/**
 * Connected tunnel/bridge extensions contiguously attached to `track` along the
 * same line, elevation, rotation and bed overlap, stopping before any other
 * platform track so direction updates stay scoped to this platform's extensions.
 */
export function connectedTrackExtensionIds(track: TrackModule, modules: readonly Module[]): Set<string> {
  const rot = track.rot ?? 0
  const [fx, fy] = trackFacing(rot)
  const [sx, sy] = trackSide(rot)
  const depth = track.d ?? 1
  const spans: Array<{ id: string; start: number; end: number; isExtension: boolean }> = []
  for (const module of modules) {
    if (module.type !== 'track' || module.id === track.id || module.cfg.line !== track.cfg.line || module.z !== track.z || (module.rot ?? 0) !== rot) continue
    const dx = module.x - track.x + (module.railOffset?.[0] ?? 0) - (track.railOffset?.[0] ?? 0)
    const dy = module.y - track.y + (module.railOffset?.[1] ?? 0) - (track.railOffset?.[1] ?? 0)
    const across = dx * sx + dy * sy
    if (across >= depth-1e-8 || across + (module.d ?? 1) <= 1e-8) continue
    const along = Math.round((dx * fx + dy * fy)*1e8)/1e8
    spans.push({
      id: module.id,
      start: along,
      end: along + module.w,
      isExtension: !!(module.cfg.tunnel || module.cfg.bridge),
    })
  }
  spans.sort((a, b) => a.start - b.start)
  const out = new Set<string>()
  let hi = track.w
  for (const span of spans) {
    if (span.start <= hi && span.end > hi) {
      if (!span.isExtension) break
      out.add(span.id)
      hi = span.end
    }
  }
  let lo = 0
  for (let i = spans.length - 1; i >= 0; i--) {
    const span = spans[i]!
    if (span.end >= lo && span.start < lo) {
      if (!span.isExtension) break
      out.add(span.id)
      lo = span.start
    }
  }
  return out
}

export function trainApproachSign(track: TrackModule, line: LineDef, run?: { back: number; fwd: number; backStopped?: boolean; fwdStopped?: boolean }): number {
  if (track.cfg.dir === 'terminal' && run) {
    if (run.backStopped && !run.fwdStopped) return -1
    if (run.fwdStopped && !run.backStopped) return 1
    return run.back === track.w / 2 && run.fwd > track.w / 2 ? -1 : 1
  }
  if (track.cfg.dir) return track.cfg.dir === 'down' ? -1 : 1
  return (line.travelSign ?? 1) >= 0 ? 1 : -1
}

/**
 * Resolve the inbound (approach) travel sign (`+1` along local `+x`, `-1` along
 * local `-x`) for a `terminal` platform or any two-way track extended from it,
 * matching `trainApproachSign` / `World` when `track` is present in `modules`.
 */
export function terminalApproachSignForTrack(track: TrackModule, modules: readonly Module[] = []): 1 | -1 {
  const combined: Module[] = []
  let replaced = false
  for (const m of modules) {
    if (m.id === track.id) {
      combined.push(track)
      replaced = true
    } else {
      combined.push(m)
    }
  }
  if (!replaced) combined.push(track)

  let anchor: TrackModule | undefined = !track.cfg.tunnel && !track.cfg.bridge ? track : undefined
  if (!anchor) {
    const rot = track.rot ?? 0
    const [fx, fy] = trackFacing(rot)
    const [sx, sy] = trackSide(rot)
    const depth = track.d ?? 1
    const spans: Array<{ mod: TrackModule; start: number; end: number }> = []
    for (const module of combined) {
      if (module.type !== 'track' || module.cfg.line !== track.cfg.line || module.z !== track.z || (module.rot ?? 0) !== rot) continue
      const dx = module.x - track.x + (module.railOffset?.[0] ?? 0) - (track.railOffset?.[0] ?? 0)
      const dy = module.y - track.y + (module.railOffset?.[1] ?? 0) - (track.railOffset?.[1] ?? 0)
      const across = dx * sx + dy * sy
      if (across >= depth-1e-8 || across + (module.d ?? 1) <= 1e-8) continue
      const along = Math.round((dx * fx + dy * fy)*1e8)/1e8
      spans.push({ mod: module, start: along, end: along + module.w })
    }
    spans.sort((a, b) => a.start - b.start)
    let hi = track.w
    for (const span of spans) {
      if (span.start <= hi && span.end >= 0) {
        if (!span.mod.cfg.tunnel && !span.mod.cfg.bridge && span.mod.cfg.dir === 'terminal') {
          anchor = span.mod
          break
        }
        if (span.end > hi) hi = span.end
      }
    }
    if (!anchor) {
      let lo = 0
      for (let i = spans.length - 1; i >= 0; i--) {
        const span = spans[i]!
        if (span.end >= lo && span.start <= track.w) {
          if (!span.mod.cfg.tunnel && !span.mod.cfg.bridge && span.mod.cfg.dir === 'terminal') {
            anchor = span.mod
            break
          }
          if (span.start < lo) lo = span.start
        }
      }
    }
  }

  if (anchor) {
    const run = connectedRailRun(anchor, combined)
    if (run.backStopped && !run.fwdStopped) return -1
    if (run.fwdStopped && !run.backStopped) return 1
    return run.back === anchor.w / 2 && run.fwd > anchor.w / 2 ? -1 : 1
  }
  const stopper = bridgeStopperEnd(track)
  if (stopper < 0) return -1
  return 1
}

/** Normalise a quarter-turn index to 0..3. */
export function normRot(rot: number | undefined): number {
  return ((Math.round(rot ?? 0) % 4) + 4) % 4
}

/**
 * Local offset (i along the run, j across the bed) → world offset, turning
 * counter-clockwise. Accepts fractional offsets for anchor maths.
 */
export function rotateLocal(rot: number | undefined, i: number, j: number): [number, number] {
  if (rot && !Number.isInteger(rot)) {
    const angle = rot * Math.PI / 2
    const c = Math.cos(angle), s = Math.sin(angle)
    return [i*c-j*s, i*s+j*c]
  }
  switch (normRot(rot)) {
    case 1:
      return [-j, i]
    case 2:
      return [-i, -j]
    case 3:
      return [j, -i]
    default:
      return [i, j]
  }
}

/** The unit run direction of a track at this rotation. */
export function trackFacing(rot: number | undefined): [number, number] {
  return rotateLocal(rot, 1, 0)
}

/** The unit direction across the bed (local +y) of a track at this rotation. */
export function trackSide(rot: number | undefined): [number, number] {
  return rotateLocal(rot, 0, 1)
}

/** Bed depth in cells (legacy modules omit `d` and are one cell deep). */
export function trackDepth(m: Pick<TrackModule, 'd'>): number {
  return m.d ?? 1
}

/** Across-bed offset of the screen-door line on either adjacent platform tile. */
export function trackSideFixtureOffset(depth: number, vehicleWidth = 0): number {
  return Math.max(depth / 2 + 0.5 - PSD_WALL_OFFSET, vehicleWidth / 2 + .25)
}

/** The vehicle centre across its bed, measured from the bed's local −y edge. */
export function trackTrainCentreV(
  track: TrackModule,
  vehicleWidth: number,
  edges: readonly Pick<PlatformEdgeModule, 'cfg'>[] = [],
  lineDir?: LineDirection,
): number {
  const d = trackDepth(track)
  if (track.cfg.tunnel || track.cfg.bridge) return d / 2
  const dir = track.cfg.dir ?? lineDir ?? 'up'
  const id = track.id
  const explicit = id !== undefined ? edges.filter((e) => e.cfg.from === id) : []
  const matched = explicit.length > 0
    ? explicit
    : edges.filter((e) => e.cfg.from === undefined && e.cfg.line === track.cfg.line && e.cfg.dir === dir)
  if (matched.length === 0) return d / 2
  const hasLeft = matched.some((e) => e.cfg.side === 'left')
  const hasRight = matched.some((e) => e.cfg.side === 'right')
  if (hasLeft && hasRight) return d / 2
  const gap = 0.1
  if (hasLeft) {
    const low = vehicleWidth / 2
    const high = d - gap - vehicleWidth / 2
    return low <= high ? Math.min(high, Math.max(low, d / 2)) : low
  }
  const low = gap + vehicleWidth / 2
  const high = d - vehicleWidth / 2
  return low <= high ? Math.min(high, Math.max(low, d / 2)) : high
}

type RailAnchor = Pick<TrackModule, 'x'|'y'|'rot'|'railOffset'>

/** Keep a whole-cell editing anchor and retain exact geometry for models and trains. */
export function railAnchor(x: number, y: number) {
  const u = Math.round(x), v = Math.round(y)
  return { x:u, y:v, ...(x===u && y===v ? {} : {railOffset:[x-u,y-v] as [number,number]}) }
}

export function railPoint(m: RailAnchor, i = 0, j = 0): [number,number] {
  const [dx,dy] = rotateLocal(m.rot,i,j)
  return [m.x + (m.railOffset?.[0] ?? 0) + dx, m.y + (m.railOffset?.[1] ?? 0) + dy]
}

export function railLocal(m: RailAnchor, x: number, y: number) {
  return rotateLocal(-(m.rot ?? 0),x-m.x-(m.railOffset?.[0] ?? 0),y-m.y-(m.railOffset?.[1] ?? 0))
}

/** Rasterize a rotated rectangle by cell centres. Half-open edges keep adjoining beds disjoint. */
export function angledCells(m: RailAnchor, w: number, d: number, visit:(x:number,y:number)=>void) {
  const [cx,cy] = railPoint(m,(w-1)/2,(d-1)/2)
  const [c,s] = trackFacing(m.rot)
  const rx = (Math.abs(c)*w+Math.abs(s)*d)/2, ry = (Math.abs(s)*w+Math.abs(c)*d)/2
  for (let x=Math.floor(cx-rx); x<=Math.ceil(cx+rx); x++) {
    for (let y=Math.floor(cy-ry); y<=Math.ceil(cy+ry); y++) {
      const i = (x-cx)*c+(y-cy)*s+w/2+1e-8, j = (y-cy)*c-(x-cx)*s+d/2+1e-8
      if (i>=0 && i<w && j>=0 && j<d) visit(x,y)
    }
  }
}

/** Cubic S-curve in bed coordinates. The derivative is zero at both connections. */
export function turnoutAt(m:Pick<TrackModule,'w'|'diversion'>, x:number) {
  const d = m.diversion
  if (!d) return { shift:0, slope:0 }
  // A platform turnout starts beyond its end wall. Keep the rail tangent
  // through the full portal before sweeping sideways into the chamber.
  const lead = d.lead ?? 0
  const run = Math.max(1,m.w-lead)
  const distance = d.end===1 ? x+.5 : m.w-.5-x
  const u = Math.max(0,Math.min(1,(distance-lead)/run))
  return {shift:d.across*u*u*(3-2*u), slope:d.end*d.across*6*u*(1-u)/run}
}

type Bed = Pick<TrackModule,'x'|'y'|'z'|'w'|'d'|'rot'|'railOffset'|'diversion'>
/** Every world cell a track's bed covers. */
export function trackCells(m: Bed): Array<[number, number, number]> {
  const out: Array<[number, number, number]> = []
  const d = trackDepth(m)
  if (m.diversion) {
    const across = m.diversion.across
    const [x,y] = railPoint(m,0,Math.min(0,across)-d)
    angledCells({x,y,rot:m.rot},m.w,3*d+Math.abs(across),(u,v)=>{
      if (trackCellAt(m,u,v,m.z)) out.push([u,v,m.z])
    })
    return out
  }
  if (!Number.isInteger(m.rot ?? 0)) {
    angledCells(m,m.w,d,(x,y)=>out.push([x,y,m.z]))
    return out
  }
  for (let i = 0; i < m.w; i++) {
    for (let j = 0; j < d; j++) {
      const [dx, dy] = rotateLocal(m.rot, i, j)
      out.push([m.x + dx, m.y + dy, m.z])
    }
  }
  return out
}

/** True when `(x, y, z)` is one of this track's bed cells. */
export function trackCellAt(m: Bed, x: number, y: number, z: number): boolean {
  if (z !== m.z) return false
  const [i, j] = railLocal(m,x,y)
  if (m.diversion) {
    const {shift,slope} = turnoutAt(m,i)
    const side = (j-shift-(trackDepth(m)-1)/2)/Math.hypot(1,slope)
    return i>=-.50000001 && i<m.w-.50000001 && side>=-trackDepth(m)/2-1e-8 && side<trackDepth(m)/2-1e-8
  }
  if (!Number.isInteger(m.rot ?? 0)) return i>=-.50000001 && i<m.w-.50000001 && j>=-.50000001 && j<trackDepth(m)-.50000001
  return i >= -1e-9 && i < m.w - 1e-9 && j >= -1e-9 && j < trackDepth(m) - 1e-9
}

/** World cell-centre coordinates of the bed centre — the run's midpoint. */
export function trackCentre(m: TrackModule): [number, number] {
  const [x, y] = railPoint(m, (m.w - 1) / 2, (trackDepth(m) - 1) / 2)
  return [x + 0.5, y + 0.5]
}

/**
 * The module origin that puts a `w × d` piece's centre on the anchor cell, so
 * the long run grows evenly either side of the highlighted tile. For an even
 * run the anchor is the lower-middle cell.
 */
export function trackOriginForCentre(
  rot: number | undefined,
  x: number,
  y: number,
  w: number,
  d: number,
): [number, number] {
  const [dx, dy] = rotateLocal(rot, -Math.floor((w - 1) / 2), -Math.floor((d - 1) / 2))
  return [x + dx, y + dy]
}

/** Sliding PSD door leaf overlap past the opening jamb (`PsdModel.ts`). */
export const PSD_LEAF_OVERLAP = 0.2
/** Fixed-screen clearance kept beyond the outermost fully open PSD leaf (end pillar + margin). */
export const PSD_END_LEAF_CLEARANCE = 0.15

/**
 * Whole platform cells trimmed from each end of a `trackW`-cell berth when
 * deriving its platform screen doors (`platform-edge`), so the screen ends
 * just past the outermost retracted sliding leaf and the cab crew door aligns
 * outside the PSD / `psd-end` partition.
 */
export function psdEndTrim(
  line: { stock: StockClass; cars: number; modelScale?: number } | undefined,
  trackW: number,
): number {
  if (!line || trackW < 3) return 0
  const centres = passengerDoorCentres(line)
  if (centres.length === 0) return 0
  let outerOff = 0
  for (const c of centres) {
    const a = Math.abs(c)
    if (a > outerOff) outerOff = a
  }
  const openLeafEdge = outerOff + doorWidthAt(line, outerOff) * PSD_FULL_DOOR_WIDTH_SCALE + PSD_LEAF_OVERLAP
  const trim = Math.floor(trackW / 2 - (openLeafEdge + PSD_END_LEAF_CLEARANCE))
  return Math.max(0, Math.min(trim, Math.floor((trackW - 1) / 2)))
}

/** Every world cell a platform-edge run covers (one cell deep, along local +x). */
export function edgeCells(m: PlatformEdgeModule): Array<[number, number, number]> {
  const out: Array<[number, number, number]> = []
  for (let i = 0; i < m.w; i++) {
    // Move a fraction inward so nearest-cell rounding never selects the bed.
    const [x,y] = railPoint(m,i,m.cfg.side === 'left' ? .23 : -.23)
    out.push([Math.round(x),Math.round(y),m.z])
  }
  return out
}

/**
 * Which side of the bed a track's 第三轨 sits on, as a local +y sign: +1 the
 * local +y edge, −1 the local −y edge (GAME-SPEC §5.4 track kit).
 *
 * A conductor rail runs on the right of the travel direction in tunnels and
 * on 轨道桥. `up` travels local +x, so its right is local −y; `down` travels
 * local −x, so its right is local +y. A platform rail takes the side with no
 * 屏蔽门, and only falls back to the travel right when both sides (or neither
 * side) carry screens.
 */
export function thirdRailSide(
  track: Pick<TrackModule, 'cfg'>,
  edges: readonly Pick<PlatformEdgeModule, 'cfg'>[] = [],
  lineDir?: LineDirection,
): 1 | -1 {
  const dir = track.cfg.dir ?? lineDir ?? 'up'
  const right: 1 | -1 = dir === 'down' ? 1 : -1
  if (track.cfg.tunnel || track.cfg.bridge) return right
  const trackId = (track as { id?: string }).id
  const line = track.cfg.line
  const relevant = edges.filter((e) => {
    if (e.cfg.psd === 'none') return false
    if (trackId !== undefined && e.cfg.from === trackId) return true
    // Edges that predate `cfg.from` match by line and direction instead.
    return e.cfg.from === undefined && e.cfg.line === line && e.cfg.dir === dir
  })
  const hasLeft = relevant.some((e) => e.cfg.side === 'left')
  const hasRight = relevant.some((e) => e.cfg.side === 'right')
  if (hasLeft && !hasRight) return -1
  if (hasRight && !hasLeft) return 1
  return right
}


/** Underside of an overhead block, never its top face or a slab a storey higher. */
export function trackCeilingUnderside(track: TrackModule, cells: readonly Cell[] = []): number {
  let underside = track.z + trackHeadroom(track) + 1
  for (const cell of cells) {
    if (cell.fill !== 'solid' || cell.z <= track.z + 1 || cell.z >= underside) continue
    if (trackCellAt(track, cell.x, cell.y, track.z)) underside = cell.z
  }
  return underside
}
