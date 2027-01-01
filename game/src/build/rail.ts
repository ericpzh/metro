import { boreTunnel, stripTunnelShell } from './model/TunnelShell.ts'
export { stripTunnelShell, TUNNEL_SHELL } from './model/TunnelShell.ts'
import { msg } from '../sim/i18n.ts'
// Rail placement and the platform edges it derives (GAME-SPEC §5.4 track kit,
// §5.9 platforms). A rail is a `track` module: placing one digs the bed cells
// (half a storey of trench, §4.3 track bed) and the screen doors are generated
// automatically wherever the bed runs beside platform floor. A piece is a fixed
// footprint — a car-width bed and a run sized to the bound line's consist — so
// the whole module can be pre-rendered and turned with R like any equipment,
// including across to the other axis. Pure document edits — no React, no three.

import { pillarSupportsBridge, BRIDGE_DECK_DEPTH } from '../sim/structures.ts'
import { GROUND_Z, groundHoleReader } from '../sim/ground.ts'
import { bridgePillarCandidates, syncBridgePillars } from './model/BridgePillars.ts'
import { floorSpeed } from '../sim/finishes.ts'
import { STOREY_HEIGHT } from '../sim/constants.ts'
import { boxesOverlap, blockerLabels, equipmentReason, isCeilingHung, isOutdoorSurface, moduleEnvelope, trackAt, type ModuleBox } from '../sim/placement.ts'
import { hangerConflictBoxes } from '../sim/hangers.ts'
import { rampBodyBoxes } from '../sim/openings.ts'
import { STOCK, passengerDoorCentres, trainLength, trainScaleForStorey } from '../sim/stock.ts'
import { orientedCellCenter } from '../sim/blockAxis.ts'
import { bridgeStopperForEnd, connectedTrackExtensionIds, edgeCells, platformDoorSide, psdEndTrim, railAnchor, railPoint, railLocal, rotateLocal, trackCatenaryStyle, trackCellAt, trackCells, trackHeadroom, type TrackModule } from '../sim/track.ts'
import type { BridgeStopper, Cell, LineDef, LineDirection, Module, PlatformDoorSide, PsdHeight, RailDirection, TrackBed, TrackCatenaryStyle, TunnelLining } from '../sim/types.ts'
import { hasRoundTunnel } from '../sim/tunnel.ts'
import { lineColourFor, type CityStyle } from '../sim/cityStyles.ts'
import { cellKey, nextModuleId, removeModule, type StationState } from './model.ts'

/** Default bed depth in cells: a 2.8 m Type-B car sits inside with clearance. */
export const RAIL_BED_DEPTH = 3

export type PlatformEdgeModule = Extract<Module, { type: 'platform-edge' }>

export interface RailRect {
  x0: number
  y0: number
  x1: number
  y1: number
  z: number
}

/** Normalise two dragged corners into an inclusive rail rectangle. */
export function railRect(a: readonly [number, number, number], b: readonly [number, number, number], z: number): RailRect {
  return {
    x0: Math.min(a[0], b[0]),
    y0: Math.min(a[1], b[1]),
    x1: Math.max(a[0], b[0]),
    y1: Math.max(a[1], b[1]),
    z,
  }
}

/** A fresh line for the first rail a player lays, so placement never stalls. */
export function defaultLine(id: string, dir: LineDirection, power: 'third-rail' | 'catenary', _storeyHeight = STOREY_HEIGHT, cityStyle?: CityStyle): LineDef {
  return {
    id,
    modelScale:trainScaleForStorey(),
    name: msg('line_value', id),
    colour: lineColourFor(id, cityStyle),
    stock: 'B',
    cars: 6,
    power,
    psd: 'full',
    headwayProfile: { peak: 150, offpeak: 240, late: 480 },
    alightPerTrain: 200,
    terminus: 'through',
    direction: dir,
    upTerminus: '',
    downTerminus: '',
    travelSign: 1,
    stations: [],
  }
}

/**
 * Switch a line's 供电 mode and carry it to every track bound to that line — the
 * platform rails and the tunnel runs alike. The renderer reads the mode back off
 * each track's `cfg`, so rebuilding the modules re-cuts all of them together
 * (§5.4 track kit). Pure document edit.
 */
export function setLinePower(state: StationState, lineId: string, power: 'third-rail' | 'catenary'): StationState {
  const lines = state.lines.map((l) => (l.id === lineId ? { ...l, power } : l))
  const modules = state.modules.map((m) =>
    m.type === 'track' && m.cfg.line === lineId ? { ...m, cfg: { ...m.cfg, power } } : m,
  )
  let next = { ...state, lines, modules }
  for (const m of modules) {
    if (m.type === 'track' && m.cfg.line === lineId && m.cfg.tunnel) next = boreTunnel(stripTunnelShell(next, m.id), m)
  }
  return next
}

/**
 * True when a cell is walkable platform floor: exposed, no wall/roof above.
 *
 * The **document's** cells, deliberately: the implicit street at z = 0
 * (`sim/ground.ts`) is the world outside the station, not a platform, so it never
 * derives a screen door — a rail laid on virgin ground gets none until the player
 * lays a surface of their own beside it.
 */
export function isPlatformCell(cells: readonly Cell[], x: number, y: number, z: number): boolean {
  const c = cells.find((cc) => cc.x === x && cc.y === y && cc.z === z)
  if (!c || c.fill !== 'solid' || floorSpeed(c) <= 0) return false
  return !cells.some((cc) => cc.x === x && cc.y === y && cc.z === z + 1 && cc.fill === 'solid')
}

/** Contiguous runs in an ascending, de-duplicated list. */
function runsOf(xs: readonly number[]): Array<[number, number]> {
  const runs: Array<[number, number]> = []
  let start: number | null = null
  let prev = Number.NaN
  for (const x of xs) {
    if (start === null) start = x
    else if (x !== prev + 1) {
      runs.push([start, prev])
      start = x
    }
    prev = x
  }
  if (start !== null) runs.push([start, prev])
  return runs
}

/* ------------------------------------------------------------------ pieces */

export interface TrackPiece {
  w: number
  d: number
}

/**
 * The footprint a line's consist needs: a three-cell car-width bed and a run of
 * the whole train, so the dimension is known before the player places anything.
 * A/B/C/L fit the default bed; the 3.3 m D body needs four cells across.
 */
export function trackPieceForLine(line: Pick<LineDef, 'stock' | 'cars' | 'modelScale'>): TrackPiece {
  return { w: Math.max(1, Math.ceil(trainLength(line))), d: Math.max(RAIL_BED_DEPTH, Math.ceil(STOCK[line.stock].width * (line.modelScale ?? 1))) }
}

/** A track module payload. Shared by placement and the on-hover ghost. */
export function makeTrack(o: {
  id: string
  lineId: string
  dir: RailDirection
  power: 'third-rail' | 'catenary'
  rot: number
  x: number
  y: number
  z: number
  w: number
  d: number
  tunnel?: boolean
  bridge?: boolean
  trackBed?: TrackBed
  storeyHeight?: number
  catenaryStyle?: TrackCatenaryStyle
  bridgeStopper?: BridgeStopper
  alightSide?: PlatformDoorSide
  boardSide?: PlatformDoorSide
}): TrackModule {
  const alightSide = platformDoorSide(o.alightSide)
  const boardSide = platformDoorSide(o.boardSide)
  return {
    id: o.id,
    storeyHeight: STOREY_HEIGHT,
    type: 'track',
    ...railAnchor(o.x,o.y),
    z: o.z,
    w: o.w,
    d: o.d,
    rot: o.rot,
    cfg: {
      line: o.lineId,
      power: o.power,
      dir: o.dir,
      ...(o.tunnel ? { tunnel: true } : {}),
      ...(o.bridge ? { bridge: true } : {}),
      ...(o.trackBed === 'ballast' ? { trackBed: 'ballast' } : {}),
      ...(o.catenaryStyle ? { catenaryStyle: o.catenaryStyle } : {}),
      ...(o.bridgeStopper && o.bridgeStopper !== 'none' ? { bridgeStopper: o.bridgeStopper } : {}),
      ...(!o.tunnel && !o.bridge && alightSide !== 'both' ? { alightSide } : {}),
      ...(!o.tunnel && !o.bridge && boardSide !== 'both' ? { boardSide } : {}),
    },
  }
}

function makeEdge(
  track: TrackModule,
  x: number,
  y: number,
  w: number,
  side: 'left' | 'right',
  dir: RailDirection,
  psd: PsdHeight,
): PlatformEdgeModule {
  return {
    id: `edge-${track.id}-${side}`,
    storeyHeight: STOREY_HEIGHT,
    type: 'platform-edge',
    ...railAnchor(x,y),
    z: track.z,
    w,
    rot: track.rot,
    cfg: { name: msg('platform_doors'), line: track.cfg.line, dir, side, psd, from: track.id },
  }
}

/**
 * One `platform-edge` per contiguous run of platform floor beside the bed. A
 * platform is any walkable exposed floor cell (nothing solid above it) on the
 * bed's south or north side; an island platform beside both sides yields two
 * edges — the spec's Spanish solution (§5.9). The run follows the track's
 * rotation, so a north–south rail gets north–south screen doors.
 */
export function derivePlatformEdges(state: StationState, track: Module): PlatformEdgeModule[] {
  if (track.type !== 'track' || (track.cfg.tunnel || track.cfg.bridge)) return []
  const line = state.lines.find((l) => l.id === track.cfg.line)
  const dir = track.cfg.dir ?? line?.direction ?? 'up'
  const psd: PsdHeight = line?.psd ?? 'full'
  const d = track.d ?? 1
  const out: PlatformEdgeModule[] = []
  // `side` is read from the screen's own frame, not the track's: it names the
  // side the track lies on (renderer and sim both agree on this). A platform at
  // local j = −1 sits on the track's −y, which puts the track on the edge's +y —
  // its "right"; j = d is the mirror image.
  const sides: Array<{ side: 'left' | 'right'; j: number }> = [
    { side: 'right', j: -1 },
    { side: 'left', j: d },
  ]
  const floor = new Map<string, Cell>()
  const above = new Set<string>()
  for (const cell of state.cells) {
    if (cell.z === track.z) {
      const key = cellKey(cell.x, cell.y, cell.z)
      // Match isPlatformCell's first authored record at duplicate coordinates.
      if (!floor.has(key)) floor.set(key, cell)
    }
    if (cell.z === track.z + 1 && cell.fill === 'solid') above.add(cellKey(cell.x, cell.y, cell.z))
  }
  const groundHoles = track.z === GROUND_Z ? groundHoleReader(state.cells, state.modules) : null
  const trim = psdEndTrim(line, track.w)
  for (const { side, j } of sides) {
    const xs: number[] = []
    for (let i = trim; i < track.w - trim; i++) {
      const [u,v] = railPoint(track,i,j+(j<0 ? -.23 : .23))
      const x = Math.round(u), y = Math.round(v)
      const cell = floor.get(cellKey(x, y, track.z))
      const hasFloor = cell
        ? (cell.fill === 'solid' && floorSpeed(cell) > 0)
        : (groundHoles !== null && !groundHoles(x, y))
      if (hasFloor && !above.has(cellKey(x, y, track.z + 1))) xs.push(i)
    }
    for (const [i0, i1] of runsOf(xs)) {
      const [ox, oy] = railPoint(track,i0,j)
      out.push(makeEdge(track, ox, oy, i1 - i0 + 1, side, dir, track.cfg.removedPsdSides?.includes(side) ? 'none' : psd))
    }
  }
  return out
}

/** Drop the edges auto-derived from `trackId`, so regeneration is idempotent. */
export function dropDerivedEdges(state: StationState, trackId: string): StationState {
  const modules = state.modules.filter((m) => !(m.type === 'platform-edge' && m.cfg.from === trackId))
  return modules.length === state.modules.length ? state : { ...state, modules }
}

/** Re-derive a rail's screen doors after the platform floor has changed. */
export function regenerateRailEdges(state: StationState, trackId: string, resetScreens = false): StationState {
  let track = state.modules.find((m) => m.id === trackId)
  if (!track || track.type !== 'track') return state
  // An explicit line choice restores individually deleted screens. Ordinary
  // floor edits and stock resizing retain the track-owned deletion choice.
  if (resetScreens && track.cfg.removedPsdSides) {
    const { removedPsdSides: _removed, ...cfg } = track.cfg
    track = { ...track, cfg }
    const updated = track
    state = { ...state, modules: state.modules.map((m) => m.id === trackId ? updated : m) }
  }
  const cleaned = dropDerivedEdges(state, trackId)
  return { ...cleaned, modules: [...cleaned.modules, ...derivePlatformEdges(cleaned, track)] }
}

/** Change service direction while preserving the platform's existing screen sections and syncing connected extensions. */
export function setPlatformDirection(state: StationState, trackId: string, dir: RailDirection): StationState {
  const track = state.modules.find((m): m is TrackModule => m.id === trackId && m.type === 'track')
  if (!track || track.cfg.tunnel || track.cfg.bridge || track.cfg.dir === dir) return state
  const extensionIds = connectedTrackExtensionIds(track, state.modules)
  const modules = state.modules.map((m) => {
    if (m.type === 'track' && (m === track || extensionIds.has(m.id))) return { ...m, cfg: { ...m.cfg, dir } }
    if (m.type === 'platform-edge' && m.cfg.from === trackId) return { ...m, cfg: { ...m.cfg, dir } }
    return m
  })
  return { ...state, modules }
}

/** Set which platform side(s) passengers alight from and board onto when both doors open. */
export function setPlatformDoorSides(
  state: StationState,
  trackId: string,
  patch: { alightSide?: PlatformDoorSide; boardSide?: PlatformDoorSide },
): StationState {
  const track = state.modules.find((m): m is TrackModule => m.id === trackId && m.type === 'track')
  if (!track || track.cfg.tunnel || track.cfg.bridge) return state
  const curAlight = platformDoorSide(track.cfg.alightSide)
  const curBoard = platformDoorSide(track.cfg.boardSide)
  const nextAlight = patch.alightSide !== undefined ? platformDoorSide(patch.alightSide) : curAlight
  const nextBoard = patch.boardSide !== undefined ? platformDoorSide(patch.boardSide) : curBoard
  if (nextAlight === curAlight && nextBoard === curBoard) return state
  const modules = state.modules.map((m) => {
    if (m.id !== trackId || m.type !== 'track') return m
    const cfg = { ...m.cfg }
    if (nextAlight === 'both') delete cfg.alightSide
    else cfg.alightSide = nextAlight
    if (nextBoard === 'both') delete cfg.boardSide
    else cfg.boardSide = nextBoard
    return { ...m, cfg }
  })
  return { ...state, modules }
}

/**
 * Delete a line together with its rolling stock: every `track` bound to it
 * (platform rails and hand-sized tunnels), the screen doors derived from those
 * tracks, and any tunnel shell they raised. A line with no tracks is simply
 * dropped. Pure, so the caller repoints the rail tool and any 3D selection.
 */
export function removeLineAndTracks(state: StationState, lineId: string): StationState {
  if (!state.lines.some((l) => l.id === lineId)) return state
  let next = state
  for (const m of state.modules) {
    if (m.type === 'track' && m.cfg.line === lineId) {
      next = stripTunnelShell(removeModule(dropDerivedEdges(next, m.id), m.id), m.id)
    }
  }
  return { ...next, lines: next.lines.filter((l) => l.id !== lineId) }
}

/** True when two tracks would share a bed cell. */
export function trackOverlaps(state: StationState, candidate: TrackModule): boolean {
  const mine = new Set(trackCells(candidate).map(([x, y, z]) => cellKey(x, y, z)))
  for (const m of state.modules) {
    if (m.type !== 'track') continue
    for (const [x, y, z] of trackCells(m)) if (mine.has(cellKey(x, y, z))) return true
  }
  return false
}

/** True when a rail rectangle overlaps a track module already on the level. */
export function railOverlaps(state: StationState, rect: RailRect): boolean {
  const w = rect.x1 - rect.x0 + 1
  const d = rect.y1 - rect.y0 + 1
  if (w < 1 || d < 1) return false
  return trackOverlaps(state, makeTrack({ id: 'rect', lineId: '', dir: 'up', power: 'third-rail', rot: 0, x: rect.x0, y: rect.y0, z: rect.z, w, d }))
}

/**
 * True when a platform run would have a wall crossing its headroom. A platform
 * is open air, so it refuses to be laid through an obstruction (a tunnel bores
 * through instead). Checks the clear courses required by its power supply.
 */
export function trackClearanceBlocked(state: StationState, track: TrackModule): boolean {
  if (track.cfg.tunnel) return false
  const bed = new Set(trackCells(track).map(([x, y, z]) => cellKey(x, y, z)))
  const courses = new Set<number>()
  if (track.cfg.bridge && track.z > GROUND_Z + BRIDGE_DECK_DEPTH) courses.add(track.z - BRIDGE_DECK_DEPTH)
  for (let dz = 1; dz <= trackHeadroom(track); dz++) courses.add(track.z + dz)
  return state.cells.some(c => courses.has(c.z) && c.fill === 'solid' && bed.has(cellKey(c.x, c.y, track.z)))
}

/** The axis-aligned volume a track needs clear: its bed plus its headroom. */
function trackSpace(track: TrackModule, modules: readonly Module[]): ModuleBox {
  if (hasRoundTunnel(track)) return moduleEnvelope(track, modules)!
  let x0 = Infinity
  let y0 = Infinity
  let x1 = -Infinity
  let y1 = -Infinity
  for (const [x, y] of trackCells(track)) {
    x0 = Math.min(x0, x)
    y0 = Math.min(y0, y)
    x1 = Math.max(x1, x + 1)
    y1 = Math.max(y1, y + 1)
  }
  return { x0, y0, z0: track.z - (track.cfg.bridge ? BRIDGE_DECK_DEPTH : 1), x1, y1, z1: track.z + trackHeadroom(track) + 1 }
}

/**
 * Every placed module sharing the track's space — the offending pieces an
 * interfered rail preview collides with. Same rule as
 * `trackInterferenceBlocked`, but returns the modules so the builder can
 * highlight them alongside the red ghost.
 */
export function trackColliders(state: StationState, track: TrackModule): Module[] {
  const box = trackSpace(track, state.modules)
  // The bounding box of an angled run also encloses its parallel neighbour.
  // Narrow the test to the actual grid footprint before rejecting a connection.
  const bed = (!Number.isInteger(track.rot ?? 0) || track.diversion) && !hasRoundTunnel(track) ? trackCells(track) : null
  const intersects = (other: ModuleBox) => boxesOverlap(box,other) && (!bed ||
    bed.some(([x,y]) => x < other.x1 && x+1 > other.x0 && y < other.y1 && y+1 > other.y0))
  const out: Module[] = []
  let paired: readonly Module[] | undefined
  for (const m of state.modules) {
    if (isOutdoorSurface(m) && (m.x + 1 < box.x0 || m.x > box.x1 || m.y + 1 < box.y0 || m.y > box.y1)) continue
    if (m.id === track.id || pillarSupportsBridge(m, track)) continue
    // A hung fitting below the new bed will hang from its deck, so it never
    // blocks the rail — the release lets the fitting hang under a 站台 or 轨道桥.
    if (isCeilingHung(m) && m.z < track.z) continue
    // A stair is only its slope, never the vertical column beneath it — a rail
    // may pass under the upper half of a flight.
    if (m.type === 'stair' && !m.cfg.block) {
      if (rampBodyBoxes(m).some(intersects)) out.push(m)
      continue
    }
    if (m.type === 'hanger') {
      if (hangerConflictBoxes(m).some(intersects)) out.push(m)
      continue
    }
    const e = m.type === 'track' && hasRoundTunnel(m) ? moduleEnvelope(m, paired ??= [...state.modules, track]) : moduleEnvelope(m)
    if (!e || !boxesOverlap(box,e)) continue
    if ((!Number.isInteger(m.rot ?? 0) || (m.type==='track' && m.diversion)) && (m.type === 'platform-edge' || (m.type === 'track' && !hasRoundTunnel(m)))) {
      const occupied = m.type === 'track' ? trackCells(m) : edgeCells(m)
      if (occupied.some(([x,y]) => intersects({ x0:x, y0:y, x1:x+1, y1:y+1, z0:e.z0, z1:e.z1 }))) out.push(m)
    } else if (intersects(e)) out.push(m)
  }
  return out
}

/**
 * True when anything already on the level would share the track's space — a
 * gate, a room, a screen door, a ramp or another rail/tunnel. Interference
 * blocks the placement rather than demolishing what is there.
 */
export function trackInterferenceBlocked(state: StationState, track: TrackModule): boolean {
  return trackColliders(state, track).length > 0
}

/** True when a platform run is not fully supported by solid floor. */
export function trackFloorMissing(state: StationState, track: TrackModule): boolean {
  const solid = new Set<string>()
  for (const c of state.cells) if (c.z === track.z && c.fill === 'solid') solid.add(cellKey(c.x, c.y, c.z))
  let groundHole: ReturnType<typeof groundHoleReader> | undefined
  for (const [x, y, z] of trackCells(track)) {
    if (solid.has(cellKey(x, y, z))) continue
    // The street is an infinite implicit plane. Treat it as footing for a
    // surface platform, while respecting saved digs and module openings (§4.1).
    if (z === GROUND_Z && !(groundHole ??= groundHoleReader(state.cells, state.modules))(x, y)) continue
    return true
  }
  return false
}

/** Why a track may not be placed, or null when it is eligible. */
export type TrackBlock = 'interference' | 'wall' | 'floor' | 'no-line'

/**
 * A refused rail, in the words the notice bar uses — with the pieces in the
 * way named, so an `interference` says which conflict it is rather than only
 * saying the run is blocked.
 */
export function trackBlockNotice(state: StationState, track: TrackModule, block: TrackBlock): string {
  if (block === 'no-line') return msg('add_a_line_before_placing_a_platform')
  if (block === 'interference') {
    const colliders = trackColliders(state, track)
    const names = colliders.length > 0 ? msg('blocked_by_value', blockerLabels(colliders)) : ''
    return msg('cannot_place_value_equipment_rooms_platforms_or_other_tracks_are', names)
  }
  if (block === 'wall') return msg('a_wall_crosses_this_track_use_a_tunnel_instead_of_a_platform_her')
  if (track.cfg.bridge && track.z < GROUND_Z) return msg('open_track_minimum_height')
  return msg('platform_track_needs_a_solid_floor_at_least_three_cells_wide')
}

export function trackBlockReason(state: StationState, track: TrackModule): TrackBlock | null {
  if (!track.cfg.tunnel && !track.cfg.bridge && !state.lines.some((line) => line.id === track.cfg.line)) return 'no-line'
  if (trackInterferenceBlocked(state, track)) return 'interference'
  // A tunnel bores through walls and hangs over void; only a platform is held
  // to open air and solid ground under its whole footprint.
  if (track.cfg.bridge && track.z < GROUND_Z) return 'floor'
  if (track.cfg.bridge) {
    const proposedModules = [...state.modules, track]
    if (bridgePillarCandidates(state.cells,state.modules,track).some(pillar=>
      equipmentReason(state.cells,proposedModules,pillar,true)!=='')) return 'interference'
  }
  if (!track.cfg.tunnel) {
    if (trackClearanceBlocked(state, track)) return 'wall'
    if (!track.cfg.bridge && trackFloorMissing(state, track)) return 'floor'
  }
  return null
}

/**
 * Specific bed cells that fail placement for a surface platform preview
 * (existing track overlap, headroom wall obstruction, or missing floor support).
 * Used to highlight exact failing tiles without turning an entire long run opaque.
 */
export function trackBlockedCells(state: StationState, track: TrackModule): Array<[number, number, number]> {
  if (track.cfg.tunnel || track.cfg.bridge) return []
  const bed = trackCells(track)
  const blocked: Array<[number, number, number]> = []
  const seen = new Set<string>()
  const add = (cell: [number, number, number]): void => {
    const k = cellKey(cell[0], cell[1], cell[2])
    if (seen.has(k)) return
    seen.add(k)
    blocked.push(cell)
  }
  for (const m of state.modules) {
    if (m.type !== 'track') continue
    for (const cell of bed) {
      if (trackCellAt(m, cell[0], cell[1], cell[2])) add(cell)
    }
  }
  if (blocked.length > 0) return blocked

  const headroom = trackHeadroom(track)
  const wallKeys = new Set<string>()
  for (const c of state.cells) {
    if (c.fill === 'solid' && c.z > track.z && c.z <= track.z + headroom) wallKeys.add(cellKey(c.x, c.y, track.z))
  }
  for (const cell of bed) {
    if (wallKeys.has(cellKey(cell[0], cell[1], cell[2]))) add(cell)
  }
  if (blocked.length > 0) return blocked

  const solid = new Set<string>()
  for (const c of state.cells) if (c.z === track.z && c.fill === 'solid') solid.add(cellKey(c.x, c.y, c.z))
  let groundHole: ReturnType<typeof groundHoleReader> | undefined
  for (const cell of bed) {
    if (solid.has(cellKey(cell[0], cell[1], cell[2]))) continue
    if (cell[2] === GROUND_Z && !(groundHole ??= groundHoleReader(state.cells, state.modules))(cell[0], cell[1])) continue
    add(cell)
  }
  return blocked
}

/**
 * The low-level commit: refuse an overlapping rail, dig the bed, append the
 * track, bore it if it is a tunnel, and derive its screen doors. No platform
 * clearance check — `commitTrack` adds that, and `resizeTrack` deliberately
 * skips it so a consist edit never silently refuses.
 */
function commitTrackRaw(state: StationState, track: TrackModule): StationState {
  if (trackOverlaps(state, track)) return state
  const dug = new Set(trackCells(track).flatMap(([x, y, z]) => [cellKey(x, y, z), cellKey(x, y, z - 1)]))
  const inBed = (c: Pick<Cell, 'x' | 'y' | 'z' | 'axis'>): boolean => {
    if (c.z !== track.z && c.z !== track.z - 1) return false
    if (c.axis) {
      const [cx, cy] = orientedCellCenter(c.x, c.y, c.axis)
      return trackCellAt(track, cx - 0.5, cy - 0.5, track.z)
    }
    return dug.has(cellKey(c.x, c.y, c.z))
  }
  const remaining = state.cells.filter(c => !inBed(c))
  const cells = remaining.length === state.cells.length ? state.cells : remaining
  const modules = state.modules.filter(m => !inBed(m))
  track = {...track,storeyHeight:STOREY_HEIGHT}
  let next: StationState = { ...state, cells, modules: [...modules, track] }
  if (track.cfg.tunnel) next = boreTunnel(next, track)
  return syncBridgePillars({ ...next, modules: [...next.modules, ...derivePlatformEdges(next, track)] })
}

/**
 * Dig a track's bed cells and append it, then derive its screen doors. The bed
 * cells are removed through two courses, so the model can recess the bed
 * beneath the platform floor and the module supplies the recessed slab and rails. Anything
 * that would share the track's space, a platform with a wall in its headroom, or
 * a platform not resting on solid floor refuses and returns the same state
 * object, so callers can tell "no change".
 */
export function commitTrack(state: StationState, track: TrackModule): StationState {
  if (trackBlockReason(state, track) !== null) return state
  return commitTrackRaw(state, track)
}

export interface PlaceTrackOptions {
  lineId: string
  dir: RailDirection
  power: 'third-rail' | 'catenary'
  rot: number
  x: number
  y: number
  z: number
  w: number
  d: number
  trackBed?: TrackBed
  catenaryStyle?: 'canopy' | 'gantry'
  alightSide?: PlatformDoorSide
  boardSide?: PlatformDoorSide
}

/** Place a fixed-footprint track piece (dig + track module + derived doors). */
export function placeTrack(state: StationState, opts: PlaceTrackOptions): StationState {
  if (opts.w < 1 || opts.d < 1) return state
  const track = makeTrack({ id: nextModuleId(state.modules, 'track'), ...opts, storeyHeight:state.storeyHeight })
  return commitTrack(state, track)
}

export interface PlaceRailOptions {
  lineId: string
  dir: RailDirection
  power: 'third-rail' | 'catenary'
}

/**
 * The original rectangle placement, kept for tests and authored documents. A
 * rectangle is always axis-aligned; the player-facing tool places fixed pieces
 * instead (see `placeTrack`).
 */
export function placeRail(state: StationState, rect: RailRect, opts: PlaceRailOptions): StationState {
  const w = rect.x1 - rect.x0 + 1
  const d = rect.y1 - rect.y0 + 1
  if (w < 1 || d < 1) return state
  const track = makeTrack({ id: nextModuleId(state.modules, 'track'), lineId: opts.lineId, dir: opts.dir, power: opts.power, rot: 0, x: rect.x0, y: rect.y0, z: rect.z, w, d, storeyHeight:state.storeyHeight })
  return commitTrack(state, track)
}

/** The track module covering a cell, so the inspector can show the rail panel. */
export function railModuleAt(state: StationState, x: number, y: number, z: number): TrackModule | undefined {
  for (const m of state.modules) {
    if (m.type === 'track' && trackCellAt(m, x, y, z)) return m
  }
  return undefined
}

/**
 * Resolve a rail from its platform as well as from its dug bed. Screen doors
 * identify which track owns a platform edge; exposed floor cells contiguous
 * with that edge are part of the same snapping target. This lets extension
 * tools snap across the full platform width, including the door model itself.
 */
export function railModuleAtPlatform(state: StationState, x: number, y: number, z: number): TrackModule | undefined {
  const onRail = railModuleAt(state, x, y, z)
  if (onRail) return onRail
  if (!isPlatformCell(state.cells, x, y, z)) return undefined

  const candidates: Array<{ track: TrackModule; across: number }> = []
  for (const edge of state.modules) {
    if (edge.type !== 'platform-edge' || edge.z !== z) continue
    const track = state.modules.find((m): m is TrackModule => m.id === edge.cfg.from && m.type === 'track')
    if (!track) continue
    const [i, j] = railLocal(track,x,y)
    if (i < 0 || i >= track.w || (edge.cfg.side === 'left' ? j < (track.d ?? 1) : j >= 0)) continue
    const edgeStart = railLocal(track,...railPoint(edge))[0]
    if (i < edgeStart || i >= edgeStart + edge.w) continue

    // Require an unbroken, exposed platform from the screen-door tile to the
    // hovered tile; this avoids snapping across a wall or another track.
    const boundary = edge.cfg.side === 'left' ? (track.d ?? 1) : -1
    const step = edge.cfg.side === 'left' ? 1 : -1
    let connected = true
    for (let across = boundary; step > 0 ? across <= j : across >= j; across += step) {
      const [u,v] = railPoint(track,i,across+step*.23)
      if (!isPlatformCell(state.cells, Math.round(u), Math.round(v), z)) { connected = false; break }
    }
    if (connected) candidates.push({ track, across: Math.abs(j - boundary) })
  }
  candidates.sort((a, b) => a.across - b.across)
  return candidates[0]?.track
}

/**
 * The end of `src` a tunnel should grow from. With a hovered cell `at`, the
 * nearer end is preferred (so the preview appears where the pointer is); if that
 * end already carries a track the other free end is used instead. With no `at`,
 * the forward (+x) free end is chosen. When neither end is free the preferred
 * end is returned and the placement is refused by the usual interference check.
 */
export function freeTunnelEnd(state: StationState, src: TrackModule, at?: readonly [number, number, number]): 1 | -1 {
  const rot = src.rot ?? 0
  const d = src.d ?? 1
  const used = (i: number): boolean => {
    for (let j = 0; j < d; j++) {
      const [u,v] = railPoint(src,i,j)
      if (trackAt(state.modules, Math.round(u), Math.round(v), src.z)) return true
    }
    return false
  }
  const forwardFree = !used(src.w)
  const backwardFree = !used(-1)
  let prefer: 1 | -1 = 1
  if (at) {
    // The hovered cell's position along the run decides which end is nearer.
    const [i] = rotateLocal(-rot, at[0] - src.x, at[1] - src.y)
    prefer = i > (src.w - 1) / 2 ? 1 : -1
  }
  if (prefer > 0) return forwardFree ? 1 : backwardFree ? -1 : 1
  return backwardFree ? -1 : forwardFree ? 1 : -1
}

/**
 * A tunnel run that continues `src` off one end. `end` is +1 for the forward
 * (local +x) end, −1 for the other; `length` is in whole metres. The piece keeps
 * the source's axis, rotation and bed depth, so it lines up cell-for-cell, and
 * the caller refuses it if it would overlap another track.
 */
export function makeTunnel(src: TrackModule, end: 1 | -1, length: number, id: string, trackBed?: TrackBed, lining: TunnelLining = 'blocks'): TrackModule {
  const w = Math.max(1, Math.round(length))
  const origin = railAnchor(...railPoint(src,end > 0 ? src.w : -w))
  const track = makeTrack({
    id,
    lineId: src.cfg.line,
    dir: src.cfg.dir ?? 'up',
    power: src.cfg.power,
    rot: src.rot ?? 0,
    x: origin.x,
    y: origin.y,
    z: src.z,
    w,
    d: src.d ?? 1,
    tunnel: true,
    trackBed: trackBed ?? src.cfg.trackBed,
    storeyHeight:src.storeyHeight,
  })
  if (origin.railOffset) track.railOffset = origin.railOffset
  if (lining !== 'blocks') track.cfg.tunnelLining = lining
  return track
}

/**
 * Extend an existing rail with a tunnel run, automatically off whichever end has
 * no track on it. Refuses (same state object) when no such rail exists or the
 * run would interfere with anything, so the caller can tell "no change".
 */
export function makeBridge(
  src: TrackModule,
  end: 1 | -1,
  length: number,
  id: string,
  railing: NonNullable<TrackModule['cfg']['bridgeRailing']> = src.cfg.bridgeRailing ?? 'railing',
  catenaryStyle?: TrackCatenaryStyle,
  stopper = false,
  trackBed?: TrackBed,
): TrackModule {
  const tunnel = makeTunnel(src, end, length, id, trackBed)
  const { tunnel: _tunnel, ...cfg } = tunnel.cfg
  const resolvedStyle: TrackCatenaryStyle = catenaryStyle ?? (src.cfg.bridge ? trackCatenaryStyle(src) : 'gantry')
  return {
    ...tunnel,
    cfg: {
      ...cfg,
      bridge: true,
      bridgeRailing: railing,
      ...(catenaryStyle !== undefined || resolvedStyle !== 'gantry' ? { catenaryStyle: resolvedStyle } : {}),
      ...(stopper ? { bridgeStopper: bridgeStopperForEnd(end) } : {}),
    },
  }
}

export function placeTunnel(state: StationState, sourceId: string, length: number, at?: readonly [number, number, number], trackBed?: TrackBed, lining?: TunnelLining): StationState {
  const src = state.modules.find((m) => m.id === sourceId)
  if (!src || src.type !== 'track') return state
  return commitTrack(state, makeTunnel(src, freeTunnelEnd(state, src, at), length, nextModuleId(state.modules, 'track'), trackBed, lining))
}

/** Re-cut a track and rebuild its derived doors or supporting structure. */
export function resizeTrack(state: StationState, track: TrackModule, w: number, d = track.d ?? 1): StationState {
  if (w < 1 || (w === track.w && d === (track.d ?? 1))) return state
  const resized: TrackModule = { ...track, w, d }
  const cleaned = dropDerivedEdges(state, track.id)
  // Rebuild generated structure around the resized bed: tunnel shell walls
  // move with its width, and bridge-owned piers need their new centreline.
  const withoutShell = track.cfg.tunnel ? stripTunnelShell(cleaned, track.id) : cleaned
  const modules = withoutShell.modules.filter((m) => m.id !== track.id
    && !(track.cfg.bridge && m.type === 'pillar' && m.cfg.bridgeId === track.id))
  // A consist edit re-cuts the bed; it must not silently refuse on a wall.
  const next = commitTrackRaw({ ...withoutShell, modules }, resized)
  // A wider D bed can meet a neighbouring rail. A refused resize must retain
  // the original rail and its screens rather than return the stripped document.
  return next.modules.some(m => m.id === track.id) ? next : state
}

/** Read-only summary for the rail panel: length, consist and derived doors. */
export function railSummary(track: TrackModule, line: LineDef | undefined): {
  length: number
  cars: number
  trainLength: number
  doors: number
} {
  if (!line) return { length: track.w, cars: 0, trainLength: 0, doors: 0 }
  return {
    length: track.w,
    cars: line.cars,
    trainLength: Math.round(trainLength(line)),
    // Door count comes from the stock's door cadence; the panel only reads it.
    doors: passengerDoorCentres(line).length,
  }
}
