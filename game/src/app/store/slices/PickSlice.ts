import { msg } from '../../../sim/i18n.ts'
// The 吸取 (picker) slice: what a pick changed, and the one way back out of it.
//
// A pick is not an edit — nothing in the document moves, so there is nothing for
// the undo stack to hold — but it does re-arm the rail under the player: the
// piece's own variant becomes the one being placed, its rotation / direction /
// 闸机 door come with it, a 指示牌's printed boards become the ones the next sign
// hangs with, and a room or a face finish hands the tool over. **Esc is the way
// out of the gesture** (§9.5), so the state the pick stood on is remembered here
// and put back in one go — the same "the thing you are in the middle of" the
// viewport's own Escape already ends for a drag and for 移动.

import type { ToolModuleAlign, ToolModuleSpanAlign } from '../../../sim/moduleAlign.ts'
import type { ExitLightArrow } from '../../../sim/exitLights.ts'
import type { StateCreator } from 'zustand'
import type { BalustradeStyle, BridgeRailing, CalligraphyAxis, GateDoor, GateMode, FinishId, PlatformDoorSide, StairLiftSide, TactileColour, TrackBed, TrackCatenaryStyle, TunnelLining } from '../../../sim/types.ts'
import type { RampLength, RampSpan } from '../../../sim/rampLengths.ts'
import type { MirrorSpan } from '../../../sim/mirrors.ts'
import type { EscalatorWidth } from '../../../sim/escalators.ts'
import type { LiftInterval, LiftSize } from '../../../sim/lifts.ts'
import type { PillarLength } from '../../../sim/structures.ts'
import type { WalkwayLength } from '../../../sim/walkways.ts'
import type { SignBoards } from '../../../sim/sign.ts'
import type { RoadsideKind } from '../../../sim/roads.ts'
import type { ParkingGateWidth } from '../../../sim/parkingLot.ts'
import type { ZoneBrush } from '../catalog.ts'
import type { PaintMode } from './PaintSlice.ts'
import type { Tool } from './ToolSlice.ts'
import type { AppState } from '../Store.ts'

/**
 * Everything a 吸取 writes while it arms the placement: the tool and its piece,
 * the settings that travel with a piece (a turn, a direction, a door), the room
 * brush and the paint brush, and the current 指示牌 boards — which a picked sign
 * is copied into, so Esc has to be able to hand the old pair back.
 *
 * `wallSnapCycle` is here because the pick reaches the rail through `setTool`, which
 * zeroes the 方块 tool's wall-face cycle with every tool change: a player who had
 * stepped a 半墙 onto its side and then picked a bench would come back from Esc with
 * the cycle at 0 — the piece armed, its side silently reset.
 */
export interface PickDraft {
  tool: Tool
  moduleType: string
  roadWidth: number
  roadDirection: 'one-way' | 'two-way'
  roadAutoFixtures: boolean
  roadRoadside: RoadsideKind
  parkingLines: boolean
  parkingGateWidth: ParkingGateWidth
  parkingGateOpen: boolean
  moduleRot: number
  moduleAlign: ToolModuleAlign
  moduleSpanAlign: ToolModuleSpanAlign
  calligraphyAxis: CalligraphyAxis
  calligraphyEnglish: boolean
  calligraphyColour: string | null
  railLineId: string
  railCatenaryStyle: 'canopy' | 'gantry'
  trackBed: TrackBed
  railAlightSide: PlatformDoorSide
  railBoardSide: PlatformDoorSide
  tunnelLining: TunnelLining
  guideExitId: string | null
  lightPosition: number
  pillarLength: PillarLength
  roofWidth: number
  roofPlateSnap: 'lower' | 'upper'
  bridgeLength: number
  bridgeRailing: BridgeRailing
  bridgeCatenaryStyle: TrackCatenaryStyle
  bridgeStopper: boolean
  escalatorDir: 'up' | 'down'
  balustradeStyle: BalustradeStyle
  stairLift: StairLiftSide
  escalatorWidth: EscalatorWidth
  rampLength: RampLength
  escalatorSpan: RampSpan
  doubleRampLength: RampLength
  tripleRampLength: RampLength
  liftInterval: LiftInterval
  liftSize: LiftSize
  walkwayLength: WalkwayLength
  liftStyle: 'glass' | 'steel'
  counterLength: AppState['counterLength']
  hangerLength: 4 | 6 | 8
  exitWidth: number
  curtainWidth: 1 | 2 | 3 | 4
  curtainHeight: 2 | 3 | 4
  mirrorWidth: MirrorSpan
  mirrorHeight: MirrorSpan
  psdEndHeight: 'half' | 'full'
  gateDoor: GateDoor
  gateDir: GateMode
  exitLightArrow: ExitLightArrow
  tactileColour: TactileColour
  sidewalkFlat: boolean
  doorWide: boolean
  doorHeight: 2 | 3
  zoneBrush: ZoneBrush
  paintMode: PaintMode
  paintFinish: FinishId
  wallSnapCycle: number
  suspendedCeiling: boolean
  halfWall: boolean
  halfCorner: boolean
  halfWallAlign: 'edge' | 'center'
  triangles: boolean
  autoWalls: boolean
  boards: SignBoards
}

export interface PickSlice {
  /** What the 吸取 in flight is standing on, or null when nothing has been picked. */
  pickDraft: PickDraft | null
  /**
   * Note the state a pick is about to stand on. Called by the picker **before** it
   * writes anything, so the draft is the pre-pick rail and Esc is a plain restore.
   * A second pick replaces the first, because the thing to cancel is always the
   * one in hand.
   */
  beginPick: () => void
  /**
   * Esc: put the picked piece back — the tool, the piece, its settings and the
   * boards all as they were — and forget the pick. Returns false when there was
   * nothing picked, so the caller can fall through to whatever Escape means next.
   */
  cancelPick: () => boolean
}

export const createPickSlice: StateCreator<AppState, [], [], PickSlice> = (set, get) => ({
  pickDraft: null,

  beginPick: () =>
    set((s) => ({
      pickDraft: {
        tool: s.tool,
        moduleType: s.moduleType,
        roadWidth: s.roadWidth,
        roadDirection: s.roadDirection,
        roadAutoFixtures: s.roadAutoFixtures,
        roadRoadside: s.roadRoadside,
        parkingLines: s.parkingLines,
        parkingGateWidth: s.parkingGateWidth,
        parkingGateOpen: s.parkingGateOpen,
        moduleRot: s.moduleRot,
        moduleAlign: s.moduleAlign,
        moduleSpanAlign: s.moduleSpanAlign,
        calligraphyAxis: s.calligraphyAxis,
        calligraphyEnglish: s.calligraphyEnglish,
        calligraphyColour: s.calligraphyColour,
        railLineId: s.railLineId,
        railCatenaryStyle: s.railCatenaryStyle,
        trackBed: s.trackBed,
        railAlightSide: s.railAlightSide,
        railBoardSide: s.railBoardSide,
        tunnelLining: s.tunnelLining,
        guideExitId: s.guideExitId,
        lightPosition: s.lightPosition,
        pillarLength: s.pillarLength,
        roofWidth: s.roofWidth,
        roofPlateSnap: s.roofPlateSnap,
        bridgeLength: s.bridgeLength,
        bridgeRailing: s.bridgeRailing,
        bridgeCatenaryStyle: s.bridgeCatenaryStyle,
        bridgeStopper: s.bridgeStopper,
        escalatorDir: s.escalatorDir,
        balustradeStyle: s.balustradeStyle,
        stairLift: s.stairLift,
        escalatorWidth: s.escalatorWidth,
        rampLength: s.rampLength,
        escalatorSpan: s.escalatorSpan,
        doubleRampLength: s.doubleRampLength,
        tripleRampLength: s.tripleRampLength,
        liftInterval: s.liftInterval,
        liftSize: s.liftSize,
        walkwayLength: s.walkwayLength,
        liftStyle: s.liftStyle,
        counterLength: s.counterLength,
        hangerLength: s.hangerLength,
        exitWidth: s.exitWidth,
        curtainWidth: s.curtainWidth,
        curtainHeight: s.curtainHeight,
        mirrorWidth: s.mirrorWidth,
        mirrorHeight: s.mirrorHeight,
        psdEndHeight: s.psdEndHeight,
        gateDoor: s.gateDoor,
        gateDir: s.gateDir,
        exitLightArrow: s.exitLightArrow,
        tactileColour: s.tactileColour,
        sidewalkFlat: s.sidewalkFlat,
        doorWide: s.doorWide,
        doorHeight: s.doorHeight,
        zoneBrush: s.zoneBrush,
        paintMode: s.paintMode,
        paintFinish: s.paintFinish,
        wallSnapCycle: s.wallSnapCycle,
        suspendedCeiling: s.suspendedCeiling,
        halfWall: s.halfWall,
        halfCorner: s.halfCorner,
        halfWallAlign: s.halfWallAlign,
        triangles: s.triangles,
        autoWalls: s.autoWalls,
        boards: s.currentBoards,
      },
    })),

  cancelPick: () => {
    const d = get().pickDraft
    if (!d) return false
    set({
      pickDraft: null,
      moduleType: d.moduleType,
      roadWidth: d.roadWidth,
      roadDirection: d.roadDirection,
      roadAutoFixtures: d.roadAutoFixtures,
      roadRoadside: d.roadRoadside,
      parkingLines: d.parkingLines,
      parkingGateWidth: d.parkingGateWidth,
      parkingGateOpen: d.parkingGateOpen,
      moduleRot: d.moduleRot,
      moduleAlign: d.moduleAlign,
      moduleSpanAlign: d.moduleSpanAlign,
      calligraphyAxis: d.calligraphyAxis,
      calligraphyEnglish: d.calligraphyEnglish,
      calligraphyColour: d.calligraphyColour,
      railLineId: d.railLineId,
      railCatenaryStyle: d.railCatenaryStyle,
      trackBed: d.trackBed,
      railAlightSide: d.railAlightSide,
      railBoardSide: d.railBoardSide,
      tunnelLining: d.tunnelLining,
      guideExitId: d.guideExitId,
      lightPosition: d.lightPosition,
      pillarLength: d.pillarLength,
      roofWidth: d.roofWidth,
      roofPlateSnap: d.roofPlateSnap,
      bridgeLength: d.bridgeLength,
      bridgeRailing: d.bridgeRailing,
      bridgeCatenaryStyle: d.bridgeCatenaryStyle,
      bridgeStopper: d.bridgeStopper,
      escalatorDir: d.escalatorDir,
      balustradeStyle: d.balustradeStyle,
      stairLift: d.stairLift,
      escalatorWidth: d.escalatorWidth,
      rampLength: d.rampLength,
      escalatorSpan: d.escalatorSpan,
      doubleRampLength: d.doubleRampLength,
      tripleRampLength: d.tripleRampLength,
      liftInterval: d.liftInterval,
      liftSize: d.liftSize,
      walkwayLength: d.walkwayLength,
      liftStyle: d.liftStyle,
      counterLength: d.counterLength,
      hangerLength: d.hangerLength,
      exitWidth: d.exitWidth,
      curtainWidth: d.curtainWidth,
      curtainHeight: d.curtainHeight,
      mirrorWidth: d.mirrorWidth,
      mirrorHeight: d.mirrorHeight,
      psdEndHeight: d.psdEndHeight,
      gateDoor: d.gateDoor,
      gateDir: d.gateDir,
      exitLightArrow: d.exitLightArrow,
      tactileColour: d.tactileColour,
      sidewalkFlat: d.sidewalkFlat,
      doorWide: d.doorWide,
      doorHeight: d.doorHeight,
      zoneBrush: d.zoneBrush,
      paintMode: d.paintMode,
      paintFinish: d.paintFinish,
      suspendedCeiling: d.suspendedCeiling,
      halfWall: d.halfWall,
      halfCorner: d.halfCorner,
      halfWallAlign: d.halfWallAlign,
      triangles: d.triangles,
      autoWalls: d.autoWalls,
      currentBoards: d.boards,
    })
    // The tool through its own setter: it resets the wall-face cycle with the
    // switch, the way every other tool change does — so the cycle the pick stood on
    // is written back after it, not with the rest of the fields above.
    get().setTool(d.tool)
    set({ wallSnapCycle: d.wallSnapCycle })
    get().setNotice(msg('pick_cancelled'))
    return true
  },
})
