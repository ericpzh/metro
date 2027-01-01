import { msg } from '../../../sim/i18n.ts'
// The rail slice: the 站台/隧道 tools' bound line, direction, rotation and
// tunnel length, and every rail edit — laying, extending, re-deriving screen
// doors and removing (§7).

import type { StateCreator } from 'zustand'
import { removeModule } from '../../../build/model.ts'
import {
  dropDerivedEdges,
  freeTunnelEnd,
  makeTrack,
  makeTunnel,
  placeTrack,
  placeTunnel,
  regenerateRailEdges,
  setPlatformDirection,
  setPlatformDoorSides,
  stripTunnelShell,
  trackBlockNotice,
  trackBlockReason,
  trackColliders,
  trackPieceForLine,
} from '../../../build/rail.ts'
import { blockerLabels } from '../../../sim/placement.ts'
import { nextPlatformDoorFlow, nextPlatformDoorSide, nextRailDirection, nextTrackRunLength, platformAlightSide, platformBoardSide, platformDoorFlowOf, platformDoorSide, platformDoorSidesForFlow, supportedTrackRunLength, trackOriginForCentre } from '../../../sim/track.ts'
import type { BridgeRailing, BridgeStopper, PlatformDoorSide, RailDirection, TrackBed, TrackCatenaryStyle, TunnelLining } from '../../../sim/types.ts'
import type { AppState } from '../Store.ts'
import { stationHostCommit } from '../../stationHostBridge.ts'

export interface RailSlice {
  /** Rail tool: the line/direction a freshly laid bed binds to. Power is a
   *  line option (edited in the RHS 线路 panel), so it is not stored here. */
  railLineId: string
  railDir: RailDirection
  /** Quarter-turn applied to the rail piece being placed (R): 0..3. */
  railRot: number
  railCatenaryStyle: 'canopy' | 'gantry'
  /** Track bed construction: ballastless concrete slab (`concrete`, 无砟) or crushed gravel ballast (`ballast`, 有砟). */
  trackBed: TrackBed
  /** Per-platform default alighting side when both platform doors are open (`both` by default). */
  railAlightSide: PlatformDoorSide
  /** Per-platform default boarding side when both platform doors are open (`both` by default). */
  railBoardSide: PlatformDoorSide
  /** Tunnel tool: how far the auto-extended run reaches, in metres. */
  tunnelLength: number
  tunnelLining: TunnelLining
  setTunnelLining: (lining: TunnelLining) => void

  setRailLine: (id: string) => void
  setRailDir: (dir: RailDirection) => void
  /** Turn the rail piece being placed 90° (R). */
  rotateRail: () => void
  setRailCatenaryStyle: (style: 'canopy' | 'gantry') => void
  setTrackBed: (bed: TrackBed) => void
  setRailAlightSide: (side: PlatformDoorSide) => void
  setRailBoardSide: (side: PlatformDoorSide) => void
  cycleRailDoorFlow: () => void
  cycleRailAlightSide: () => void
  cycleRailBoardSide: () => void
  /** Cycle the platform direction (Tab): edits a selected platform, else the tool default. */
  cycleRailDir: () => void
  /** Place the fixed track piece for the bound line at a cell (dig + doors). */
  layTrack: (at: [number, number, number]) => void
  /** Set the tunnel run length in metres. */
  setTunnelLength: (metres: number) => void
  cycleTunnelLength: () => void
  /** Extend an existing rail with a tunnel run (dig + track module, no doors). */
  layTunnel: (sourceId: string, at?: readonly [number, number, number]) => void
  /** Re-derive a rail's screen doors after the platform floor changed. */
  regenRail: (trackId: string) => void
  /** Remove a rail and the screen doors derived from it. */
  removeRail: (trackId: string) => void
  /** Edit a rail and re-derive its screen doors. */
  updateRail: (trackId: string, patch: { line?: string; trackBed?: TrackBed; bridgeRailing?: BridgeRailing; catenaryStyle?: TrackCatenaryStyle; bridgeStopper?: BridgeStopper; alightSide?: PlatformDoorSide; boardSide?: PlatformDoorSide }) => void
}

export const INITIAL_RAIL_STATE = {
  railLineId: '',
  railDir: 'up' as RailDirection,
  railRot: 0,
  railCatenaryStyle: 'canopy' as 'canopy' | 'gantry',
  trackBed: 'concrete' as TrackBed,
  railAlightSide: 'both' as PlatformDoorSide,
  railBoardSide: 'both' as PlatformDoorSide,
  tunnelLength: 32,
  tunnelLining: 'round' as TunnelLining,
}

export const createRailSlice: StateCreator<AppState, [], [], RailSlice> = (set, get) => ({
  ...INITIAL_RAIL_STATE,
  setTunnelLining: (tunnelLining) => set({ tunnelLining }),

  setRailLine: (id) => set({ railLineId: id }),
  setRailDir: (dir) => set({ railDir: dir === 'down' || dir === 'terminal' ? dir : 'up' }),
  rotateRail: () => set((s) => ({ railRot: (s.railRot + 3) % 4 })),
  setRailCatenaryStyle: (style) => set({ railCatenaryStyle: style }),
  setTrackBed: (bed) => set({ trackBed: bed }),
  setRailAlightSide: (side) => set({ railAlightSide: platformDoorSide(side) }),
  setRailBoardSide: (side) => set({ railBoardSide: platformDoorSide(side) }),
  cycleRailDoorFlow: () => {
    const st = get()
    const sel = st.selected
    const track = sel?.kind === 'module' ? st.station.modules.find((m) => m.id === sel.key) : undefined
    if (track?.type === 'track' && !track.cfg.tunnel && !track.cfg.bridge) {
      const curFlow = platformDoorFlowOf(platformAlightSide(track), platformBoardSide(track))
      const { alightSide, boardSide } = platformDoorSidesForFlow(nextPlatformDoorFlow(curFlow))
      const host = stationHostCommit()
      if (host?.ownsStation() && host.commitPlatformDoorSides?.(track.id, alightSide, boardSide)) return
      const next = setPlatformDoorSides(st.station, track.id, { alightSide, boardSide })
      if (next !== st.station) st.commit(next)
      return
    }
    const curFlow = platformDoorFlowOf(st.railAlightSide, st.railBoardSide)
    const { alightSide, boardSide } = platformDoorSidesForFlow(nextPlatformDoorFlow(curFlow))
    set({ railAlightSide: alightSide, railBoardSide: boardSide })
  },
  cycleRailAlightSide: () => {
    const st = get()
    const sel = st.selected
    const track = sel?.kind === 'module' ? st.station.modules.find((m) => m.id === sel.key) : undefined
    if (track?.type === 'track' && !track.cfg.tunnel && !track.cfg.bridge) {
      const nextAlight = nextPlatformDoorSide(platformAlightSide(track))
      const curBoard = platformBoardSide(track)
      const host = stationHostCommit()
      if (host?.ownsStation() && host.commitPlatformDoorSides?.(track.id, nextAlight, curBoard)) return
      const next = setPlatformDoorSides(st.station, track.id, { alightSide: nextAlight })
      if (next !== st.station) st.commit(next)
      return
    }
    set({ railAlightSide: nextPlatformDoorSide(st.railAlightSide) })
  },
  cycleRailBoardSide: () => {
    const st = get()
    const sel = st.selected
    const track = sel?.kind === 'module' ? st.station.modules.find((m) => m.id === sel.key) : undefined
    if (track?.type === 'track' && !track.cfg.tunnel && !track.cfg.bridge) {
      const curAlight = platformAlightSide(track)
      const nextBoard = nextPlatformDoorSide(platformBoardSide(track))
      const host = stationHostCommit()
      if (host?.ownsStation() && host.commitPlatformDoorSides?.(track.id, curAlight, nextBoard)) return
      const next = setPlatformDoorSides(st.station, track.id, { boardSide: nextBoard })
      if (next !== st.station) st.commit(next)
      return
    }
    set({ railBoardSide: nextPlatformDoorSide(st.railBoardSide) })
  },
  cycleRailDir: () => {
    const st = get()
    const sel = st.selected
    const track = sel?.kind === 'module' ? st.station.modules.find((m) => m.id === sel.key) : undefined
    if (track?.type === 'track' && !track.cfg.tunnel && !track.cfg.bridge) {
      const direction = nextRailDirection(track.cfg.dir ?? st.station.lines.find((line) => line.id === track.cfg.line)?.direction ?? 'up')
      const host = stationHostCommit()
      if (host?.ownsStation() && host.commitSetPlatformDirection?.(track.id, direction)) return
      const next = setPlatformDirection(st.station, track.id, direction)
      if (next !== st.station) st.commit(next)
      return
    }
    set({ railDir: nextRailDirection(st.railDir) })
  },
  layTrack: (at) => {
    const st = get()
    const station = st.station
    const line = station.lines.find((l) => l.id === st.railLineId) ?? station.lines[0]
    if (!line) {
      set({ notice: msg('add_a_line_before_placing_a_platform') })
      return
    }
    const lineId = line.id
    if (lineId !== st.railLineId) set({ railLineId: lineId })
    // The piece is sized from the line's consist before it is placed: a
    // car-width bed and a run the length of the whole train. Power is a line
    // option, so the track inherits the bound line's power.
    const { w, d } = trackPieceForLine(line)
    const [ox, oy] = trackOriginForCentre(st.railRot + st.buildAxis/90, at[0], at[1], w, d)
    // Eligibility: nothing may share the space, a platform must lie on solid
    // floor (the bed is a full three cells wide) and may not cross a wall.
    const candidate = makeTrack({ id: 'probe', lineId, dir: st.railDir, power: line.power, rot: st.railRot + st.buildAxis/90, x: ox, y: oy, z: at[2], w, d, trackBed: st.trackBed, catenaryStyle: st.railCatenaryStyle, alightSide: st.railAlightSide, boardSide: st.railBoardSide, storeyHeight:st.station.storeyHeight })
    const block = trackBlockReason(station, candidate)
    if (block) {
      set({ notice: trackBlockNotice(station, candidate, block) })
      return
    }
    const next = placeTrack(station, { lineId, dir: st.railDir, power: line.power, rot: st.railRot + st.buildAxis/90, x: ox, y: oy, z: at[2], w, d, trackBed: st.trackBed, catenaryStyle: st.railCatenaryStyle, alightSide: st.railAlightSide, boardSide: st.railBoardSide })
    if (next === station) {
      set({ notice: msg('there_is_already_track_here') })
      return
    }
    get().commit(next)
    const track = [...next.modules].reverse().find((m) => m.type === 'track')
    const derived = track ? next.modules.filter((m) => m.type === 'platform-edge' && m.cfg.from === track.id).length : 0
    set({ notice: derived > 0 ? msg('track_laid_value_m_generated_value_platform_door_sections', w, derived) : msg('track_laid_value_m_no_adjacent_platform_so_no_platform_doors_yet', w) })
  },
  setTunnelLength: (metres) => set({ tunnelLength: supportedTrackRunLength(metres) }),
  cycleTunnelLength: () => set((s) => ({ tunnelLength: nextTrackRunLength(s.tunnelLength) })),
  layTunnel: (sourceId, at) => {
    const st = get()
    const src = st.station.modules.find((m) => m.id === sourceId)
    const probe =
      src && src.type === 'track'
        ? makeTunnel(src, freeTunnelEnd(st.station, src, at), st.tunnelLength, 'probe', st.trackBed, st.tunnelLining)
        : null
    const next = placeTunnel(st.station, sourceId, st.tunnelLength, at, st.trackBed, st.tunnelLining)
    if (next === st.station) {
      // Name the run the tunnel met, from the same probe the ghost drew.
      const names = probe ? trackColliders(st.station, probe) : []
      set({
        notice:
          names.length > 0
            ? msg('cannot_connect_tunnel_blocked_by_value', blockerLabels(names))
            : msg('cannot_connect_tunnel_equipment_rooms_platforms_or_other_tracks_'),
      })
      return
    }
    get().commit(next)
    set({ notice: msg('tunnel_connected_value_m', st.tunnelLength) })
  },
  regenRail: (trackId) => {
    const host = stationHostCommit()
    if (host?.ownsStation() && host.commitRegenRail?.(trackId)) return
    const next = regenerateRailEdges(get().station, trackId)
    get().commit(next)
    set({ notice: msg('platform_doors_regenerated_for_the_current_platform') })
  },
  removeRail: (trackId) => {
    const cleaned = dropDerivedEdges(get().station, trackId)
    // A tunnel takes the shell it raised with it; a platform has none.
    const without = stripTunnelShell(removeModule(cleaned, trackId), trackId)
    get().commit(without)
    set({ notice: msg('track_removed') })
  },
  updateRail: (trackId, patch) => {
    const host = stationHostCommit()
    if (patch.trackBed !== undefined && host?.ownsStation() && host.commitRailTrackBed?.(trackId, patch.trackBed)) return
    if (patch.bridgeRailing !== undefined && host?.ownsStation() && host.commitBridgeRailing?.(trackId, patch.bridgeRailing)) return
    if (patch.catenaryStyle !== undefined && host?.ownsStation() && host.commitRailCatenaryStyle?.(trackId, patch.catenaryStyle)) return
    if (patch.bridgeStopper !== undefined && host?.ownsStation() && host.commitBridgeStopper?.(trackId, patch.bridgeStopper)) return
    if (patch.alightSide !== undefined || patch.boardSide !== undefined) {
      const existing = get().station.modules.find((m) => m.id === trackId && m.type === 'track')
      if (existing && existing.type === 'track' && !existing.cfg.tunnel && !existing.cfg.bridge) {
        const nextAlight = patch.alightSide !== undefined ? platformDoorSide(patch.alightSide) : platformAlightSide(existing)
        const nextBoard = patch.boardSide !== undefined ? platformDoorSide(patch.boardSide) : platformBoardSide(existing)
        if (host?.ownsStation() && host.commitPlatformDoorSides?.(trackId, nextAlight, nextBoard)) return
        const next = setPlatformDoorSides(get().station, trackId, { alightSide: nextAlight, boardSide: nextBoard })
        if (next !== get().station) get().commit(next)
        return
      }
    }
    const st = get()
    const modules = st.station.modules.map((m) => {
      if (m.id !== trackId || m.type !== 'track') return m
      const cfg = { ...m.cfg, ...patch }
      if (cfg.trackBed === 'concrete') delete cfg.trackBed
      if (cfg.bridgeStopper === 'none') delete cfg.bridgeStopper
      return { ...m, cfg }
    })
    const edited = { ...st.station, modules }
    get().commit(regenerateRailEdges(edited, trackId))
  },
})
