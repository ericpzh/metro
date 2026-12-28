// The view slice: which storey is edited and how the others draw around it
// (level slicing in `render/levelSlicing.ts`), plus the camera and overlay
// toggles, 隐藏界面 and the 剖切 surface.

import type { StateCreator } from 'zustand'
import { nearestLevel } from '../../../build/model.ts'
import { STOREY_HEIGHT } from '../../../sim/constants.ts'
import { floorElevations, floorsEqual, normalizeFloors, shiftFloors, type FloorDef } from '../../../sim/floors.ts'

import { DEFAULT_SECTION_AZIMUTH, nextAzimuth } from '../../../render/section.ts'
import type { Section, Vec3 } from '../../../render/section.ts'
import type { AppState } from '../Store.ts'
import type { GraphicsQuality } from '../../../render/detailPolicy.ts'
import type { UpscalingMode } from '../../../render/upscaling.ts'
import {
  readGraphicsQualitySetting,
  resolveGraphicsQuality,
  saveGraphicsQuality,
  type GraphicsQualitySetting,
} from '../../graphicsQuality.ts'
import { readUpscalingMode, saveUpscalingMode } from '../../upscaling.ts'
import { readEdgeScrolling, saveEdgeScrolling } from '../../edgeScrolling.ts'
import { stationHostCommit } from '../../stationHostBridge.ts'

export type WalkPhase = 'off' | 'dropping' | 'walking'

export interface WalkSpawnPoint {
  x: number
  y: number
  footZ: number
  yaw?: number
}

export interface ViewSlice {
  explodedView: boolean
  setExplodedView: (on: boolean) => void
  walkPhase: WalkPhase
  walkDropDragging: boolean
  walkSpawn: WalkSpawnPoint | null
  walkViewBefore: Pick<ViewSlice, 'hideUI' | 'autoCeiling' | 'ortho' | 'cutaway' | 'overlayOn' | 'hideSectionSurface' | 'hideWalls' | 'hideGround' | 'hideRoof'> & { zoneOverlayOn: boolean } | null
  beginWalkDrop: (dragging?: boolean) => void
  cancelWalkDrop: () => void
  enterWalkMode: (spawn: WalkSpawnPoint) => void
  exitWalkMode: (relocate?: boolean) => void
  graphicsQuality: GraphicsQuality
  graphicsQualitySetting: GraphicsQualitySetting
  setGraphicsQuality: (quality: GraphicsQuality) => void
  setGraphicsQualitySetting: (setting: GraphicsQualitySetting) => void
  upscalingMode: UpscalingMode
  setUpscalingMode: (mode: UpscalingMode) => void
  edgeScrolling: boolean
  setEdgeScrolling: (on: boolean) => void
  followAgentId: number | null
  passengerViewBefore: Pick<ViewSlice, 'hideUI' | 'autoCeiling' | 'ortho' | 'cutaway' | 'overlayOn' | 'hideSectionSurface'> & { zoneOverlayOn: boolean } | null
  followPassenger: (id: number) => void
  endPassengerView: () => void
  activeZ: number
  /**
   * 显示其他层, on by default: off it draws the edited storey alone at every
   * camera angle, on it ghosts the other storeys where they do not block that
   * storey (`render/levelSlicing.ts`).
   */
  ghostOtherLevels: boolean
  /**
   * 隐藏天花板: hide the slab a storey up (the active room's ceiling) so a
   * top-down camera looks into the room instead of onto its roof. Only a storey
   * *above* the active one is affected, and only while 显示其他层 is on.
   */
  autoCeiling: boolean
  /** 剖切: clip the station at the placed section surface. */
  cutaway: boolean
  /**
   * 隐藏剖切面: keep cutting, but take the section's own drawing away — the
   * translucent sheet, its border and grid, the grab handle and the direction
   * arrow. On by default, so the surface can be seen and grabbed; off gives the
   * cut the player asked for with none of the diagram over it.
   */
  hideSectionSurface: boolean
  /** 隐藏墙壁: draw every wall and platform screen door translucent. */
  hideWalls: boolean
  /**
   * 隐藏地面: take the street plane off the picture.
   *
   * It is the generated window (`sim/ground.ts`), which is the one surface the
   * document does not own and the one thing standing between a top-down camera
   * and an underground station. It is deliberately **not** 隐藏天花板's business:
   * that rule is about the ceilings a storey *holds*, and the street is nobody's
   * ceiling — it is one plane the whole station stands under, so it gets a
   * toggle of its own. Absolute like 隐藏墙壁 (it hides in every mode), and free
   * to press: the street is meshed as its own pass (`ChunkSystem.meshStation`),
   * so the toggle only writes a `visible` flag (`LevelSystem.applyLevel`).
   */
  hideGround: boolean
  hideRoof: boolean
  /**
   * 隐藏界面: take the drawing furniture off the picture — the 1 m editing lattice
   * and its cell cursor (`render/scene/systems/GridSystem.ts`). It hides nothing
   * of the station and nothing of the interface, so the rail, the panels and the
   * tools all stay exactly where they are.
   */
  hideUI: boolean
  ortho: boolean
  overlayOn: boolean
  /**
   * The floating **时刻** window (§9.6C): the day's stats and time settings, opened by the
   * 信息栏's clock card. It is a view over the document rather than a build tool, so its
   * open state lives here with the other overlays.
   */
  timePanel: boolean
  /**
   * The floating **数据** window (§8.1): the run's counters over time, drawn from
   * `World.history`. Like 时刻 it is a view over the document rather than a build
   * tool, and it is opened by the status bar itself — the numbers on the left of
   * the bottom rail are the button.
   */
  chartsPanel: boolean
  /**
   * The 剖切 surface: where it was anchored, which quarter turn it looks in and
   * how far it has slid (`render/section.ts`). The 旋转 tile and the 3D drag are
   * two writes into this one record, so the plane, the highlighted surface and
   * the pointer can never disagree about where the cut is.
   */
  section: Section

  setActiveZ: (z: number) => void
  stepLevel: (dir: number) => void
  setLevelBase: (base: number) => void
  setFloors: (floors: readonly FloorDef[]) => void
  setOverlay: (on: boolean) => void
  setGhostOther: (on: boolean) => void
  setAutoCeiling: (on: boolean) => void
  setCutaway: (on: boolean) => void
  setHideSectionSurface: (on: boolean) => void
  setHideWalls: (on: boolean) => void
  /** 隐藏地面: draw the street plane, or take it away. */
  setHideGround: (on: boolean) => void
  setHideRoof: (on: boolean) => void
  setHideUI: (on: boolean) => void
  setOrtho: (on: boolean) => void
  /** Open or close the floating 时刻 window. */
  setTimePanel: (open: boolean) => void
  /** Open or close the floating 数据 window. */
  setChartsPanel: (open: boolean) => void
  /** Re-place the cut at `anchor` on the storey being edited (a fresh 剖切). */
  placeSection: (anchor: Vec3) => void
  /** Slide the cut along its normal, in metres — what a drag writes. */
  setSectionOffset: (offset: number) => void
  /** 旋转: one quarter turn (90°), wrapping at 270°. */
  rotateSection: () => void
}

export function defaultSection(): Section {
  return { anchor: [0, 0, -8], orientation: { azimuth: DEFAULT_SECTION_AZIMUTH }, offset: 0 }
}

/**
 * Per-station view defaults (excluding player-level graphics/input preferences).
 * Loading a save, demo, autosave, or new station restores all of these so no view
 * toggle, overlay, cutaway, exploded mode, passenger-eye state, or floating panel
 * leaks from one station into another.
 */
export const INITIAL_VIEW_STATE = {
  explodedView: false,
  walkPhase: 'off' as WalkPhase,
  walkDropDragging: false,
  walkSpawn: null as WalkSpawnPoint | null,
  walkViewBefore: null as ViewSlice['walkViewBefore'],
  followAgentId: null as number | null,
  passengerViewBefore: null as ViewSlice['passengerViewBefore'],
  ghostOtherLevels: true,
  autoCeiling: false,
  cutaway: false,
  hideSectionSurface: false,
  hideWalls: false,
  hideGround: false,
  hideRoof: false,
  hideUI: false,
  ortho: false,
  overlayOn: false,
  timePanel: false,
  chartsPanel: false,
} as const

export const createViewSlice: StateCreator<AppState, [], [], ViewSlice> = (set, get) => ({
  graphicsQuality: (() => resolveGraphicsQuality(readGraphicsQualitySetting()))(),
  graphicsQualitySetting: readGraphicsQualitySetting(),
  setGraphicsQuality: (quality) => { saveGraphicsQuality(quality); set({ graphicsQuality: quality, graphicsQualitySetting: quality }) },
  setGraphicsQualitySetting: (setting) => { saveGraphicsQuality(setting); set({ graphicsQualitySetting: setting, graphicsQuality: resolveGraphicsQuality(setting) }) },
  upscalingMode: readUpscalingMode(),
  setUpscalingMode: (mode) => { saveUpscalingMode(mode); set({ upscalingMode: mode }) },
  edgeScrolling: readEdgeScrolling(),
  setEdgeScrolling: (on) => { saveEdgeScrolling(on); set({ edgeScrolling: on }) },
  ...INITIAL_VIEW_STATE,
  followPassenger: (id) => {
    if (!Number.isFinite(id) || id < 0) return
    const s = get()
    const passengerViewBefore = s.passengerViewBefore ?? {
      hideUI: s.hideUI, autoCeiling: s.autoCeiling, ortho: s.ortho, cutaway: s.cutaway,
      overlayOn: s.overlayOn, hideSectionSurface: s.hideSectionSurface, zoneOverlayOn: s.zoneOverlayOn,
    }
    set({ followAgentId: id, passengerViewBefore, hideUI: true, autoCeiling: false, ortho: false,
      cutaway: false, overlayOn: false, hideSectionSurface: true, zoneOverlayOn: false })
  },
  endPassengerView: () => {
    const saved = get().passengerViewBefore
    if (!saved) return
    set({ ...saved, followAgentId: null, passengerViewBefore: null })
  },
  activeZ: 0,
  setExplodedView: (on) => {
    if (on && get().playing) get().setPlaying(false)
    if (on && get().walkPhase !== 'off') get().exitWalkMode(false)
    set({ explodedView: on })
  },
  beginWalkDrop: (dragging = false) => {
    const s = get()
    if (s.walkPhase === 'walking') {
      s.exitWalkMode(true)
      return
    }
    if (s.followAgentId !== null) s.endPassengerView()
    set({ walkPhase: 'dropping', walkDropDragging: dragging })
  },
  cancelWalkDrop: () => {
    if (get().walkPhase !== 'dropping') return
    set({ walkPhase: 'off', walkDropDragging: false })
  },
  enterWalkMode: (spawn) => {
    const s = get()
    if (s.followAgentId !== null) s.endPassengerView()
    const walkViewBefore = s.walkViewBefore ?? {
      hideUI: s.hideUI,
      autoCeiling: s.autoCeiling,
      ortho: s.ortho,
      cutaway: s.cutaway,
      overlayOn: s.overlayOn,
      hideSectionSurface: s.hideSectionSurface,
      hideWalls: s.hideWalls,
      hideGround: s.hideGround,
      hideRoof: s.hideRoof,
      zoneOverlayOn: s.zoneOverlayOn,
    }
    set({
      walkPhase: 'walking',
      walkDropDragging: false,
      walkSpawn: spawn,
      walkViewBefore,
      hideUI: true,
      autoCeiling: false,
      ortho: false,
      cutaway: false,
      overlayOn: false,
      hideSectionSurface: true,
      hideWalls: false,
      hideGround: false,
      hideRoof: false,
      zoneOverlayOn: false,
    })
  },
  exitWalkMode: (relocate = false) => {
    const saved = get().walkViewBefore
    if (saved) {
      set({
        ...saved,
        walkPhase: relocate ? 'dropping' : 'off',
        walkDropDragging: false,
        walkSpawn: null,
        walkViewBefore: null,
      })
    } else {
      set({
        walkPhase: relocate ? 'dropping' : 'off',
        walkDropDragging: false,
        walkSpawn: null,
        walkViewBefore: null,
      })
    }
  },
  section: defaultSection(),

  // The altitude ladder is the new five-metre grid for *viewing* on every
  // document; the chip and Q/E use the same five-metre step.
  // `setActiveZ` therefore takes the requested metre verbatim (clamped to a
  // sane range) instead of snapping to a storey plane — the chip's exact input
  // and the rail's ticks both rely on that.
  setActiveZ: (z) => {
    const v = Number.isFinite(z) ? Math.round(z) : get().activeZ
    set({ activeZ: Math.max(-100, Math.min(100, v)) })
  },
  stepLevel: (dir) => {
    const station = get().station
    const levels = floorElevations(station.floors, station.levelBase, STOREY_HEIGHT)
    const cur = levels.reduce((a, l) => (Math.abs(l - get().activeZ) < Math.abs(a - get().activeZ) ? l : a), levels[0])
    const idx = levels.indexOf(cur)
    const ni = Math.max(0, Math.min(levels.length - 1, idx + dir))
    set({ activeZ: levels[ni] })
  },
  setLevelBase: (base) => {
    const station = get().station
    const next = Math.max(0, Math.min(station.storeyHeight-1, Math.round(base)))
    if (!Number.isFinite(next) || next === station.levelBase) return
    const host = stationHostCommit()
    if (host?.ownsStation() && host.commitLevelBase?.(next)) return
    const nextFloors = shiftFloors(station.floors, next - station.levelBase)
    const activeZ = nearestLevel(get().activeZ - station.levelBase + next, next, station.storeyHeight, nextFloors)
    get().commit({ ...station, levelBase: next, floors: nextFloors })
    set({ activeZ })
  },
  setFloors: (rawFloors) => {
    const station = get().station
    const next = normalizeFloors(rawFloors, station.levelBase, undefined, station.storeyHeight)
    if (floorsEqual(next, station.floors)) return
    const host = stationHostCommit()
    if (host?.ownsStation() && host.commitFloors?.(next)) return
    const curZ = get().activeZ
    const curIdx = station.floors.findIndex((f) => f.z === curZ)
    let nextActiveZ = curZ
    if (curIdx >= 0) {
      const sameLabel = next.find((f) => f.label === station.floors[curIdx].label)
      nextActiveZ = sameLabel ? sameLabel.z : nearestLevel(curZ, station.levelBase, station.storeyHeight, next)
    }
    get().commit({ ...station, floors: next })
    set({ activeZ: nextActiveZ })
  },
  setOverlay: (on) => set({ overlayOn: on }),
  setGhostOther: (on) => set({ ghostOtherLevels: on }),
  setAutoCeiling: (on) => set({ autoCeiling: on }),
  setCutaway: (on) => set({ cutaway: on }),
  setHideSectionSurface: (on) => set({ hideSectionSurface: on }),
  setHideWalls: (on) => set({ hideWalls: on }),
  setHideGround: (on) => set({ hideGround: on }),
  setHideRoof: (on) => set({ hideRoof: on }),
  setHideUI: (on) => set(on ? { hideUI: true, autoCeiling: false } : { hideUI: false }),
  setOrtho: (on) => set({ ortho: on }),
  setTimePanel: (open) => set({ timePanel: open }),
  setChartsPanel: (open) => set({ chartsPanel: open }),
  placeSection: (anchor) =>
    set((s) => ({
      section: { ...s.section, anchor: [anchor[0], anchor[1], anchor[2]], offset: 0 },
    })),
  setSectionOffset: (offset) => set((s) => ({ section: { ...s.section, offset } })),
  rotateSection: () => set((s) => ({ section: { ...s.section, offset: 0, orientation: { azimuth: nextAzimuth(s.section.orientation.azimuth) } } })),
})
