// The pointer-tool slice: the active tool, the equipment tool's piece and its
// rotation, the 方块 tool's cut modes and 生成墙壁 ring, the Tab cycles (stair and roof width,
// escalator width and direction, 闸机 door) and the zone tool's brush (§4.5, §5.7).

import {
  nextModuleAlign,
  resolveToolModuleAlign,
  resolveToolModuleSpanAlign,
  type ToolModuleAlign,
  type ToolModuleSpanAlign,
} from '../../../sim/moduleAlign.ts'
import { counterLength, nextCounterLength, type CounterLength } from '../../../sim/counters.ts'
import { DEFAULT_DOOR_HEIGHT, doorHeightOf, nextDoorHeight } from '../../../sim/doors.ts'
import { DEFAULT_MIRROR_HEIGHT, DEFAULT_MIRROR_WIDTH, nextMirrorSpan, type MirrorSpan } from '../../../sim/mirrors.ts'
import type { StateCreator } from 'zustand'
import { nextEscalatorDir } from '../../../build/model.ts'
import { nextEscalatorWidth, type EscalatorWidth } from '../../../sim/escalators.ts'
import { gateModeOf, nextGateDoor, nextGateMode } from '../../../sim/gates.ts'
import { DEFAULT_EXIT_LIGHT_ARROW, exitLightArrowOf, nextExitLightArrow, type ExitLightArrow } from '../../../sim/exitLights.ts'
import { DEFAULT_TACTILE_COLOUR, nextTactileColour, tactileColourOf } from '../../../sim/floorDecor.ts'
import type { BalustradeStyle, BridgeRailing, CalligraphyAxis, DoorHeight, GateDoor, GateMode, HalfWallAlign, StairLiftSide, TactileColour, TrackCatenaryStyle, TriangleKind } from '../../../sim/types.ts'
import { DEFAULT_CALLIGRAPHY_AXIS, normalizeCalligraphyColour } from '../../../sim/calligraphy.ts'
import { RAMP_LENGTH_DEFAULT, DOUBLE_RAMP_LENGTH_DEFAULT, nextRampLength, type RampLength, type RampSpan } from '../../../sim/rampLengths.ts'
import { LIFT_INTERVAL_DEFAULT, LIFT_SIZE, nextLiftInterval, nextLiftSize, type LiftInterval, type LiftSize } from '../../../sim/lifts.ts'
import { WALKWAY_LENGTH_DEFAULT, nextWalkwayLength, type WalkwayLength } from '../../../sim/walkways.ts'
import { STAIR_WIDTH_NARROW, nextStairWidth } from '../../../sim/stairs.ts'
import { nextTrackRunLength, supportedTrackRunLength } from '../../../sim/track.ts'
import { nextPillarLength, nextRoofWidth, supportedRoofWidth, PILLAR_LENGTH_DEFAULT, type PillarLength } from '../../../sim/structures.ts'
import { LINE_SPACING_DEFAULT, lineSpacing as lineSpacingValue, nextLineSpacing, type LineSpacing } from '../../../sim/lineSpacing.ts'
import { FOREST_DENSITY_DEFAULT, forestDensity as forestDensityValue, nextForestDensity, type ForestDensity } from '../../../sim/forestBrush.ts'
import { nextRoadside, roadsideOf, roadWidthsFor, roadWidthTickIndex, type RoadsideKind } from '../../../sim/roads.ts'
import {
  DEFAULT_PARKING_GATE_WIDTH,
  DEFAULT_PARKING_VEHICLE_DENSITY,
  nextParkingGateWidth,
  nextParkingVehicleDensity,
  parkingGateWidth as parkingGateWidthValue,
  parkingVehicleDensity as parkingVehicleDensityValue,
  type ParkingGateWidth,
  type ParkingVehicleDensity,
} from '../../../sim/parkingLot.ts'
import { DEFAULT_ZONE_BRUSH, isBenchType, isRotatableType, isStairType, type CutMode, type ZoneBrush } from '../catalog.ts'
import type { AppState } from '../Store.ts'
import { nextDirection, stationDirections } from '../../../sim/buildDirections.ts'
import { room, type QuickDraft } from '../../../sim/quickBuild.ts'


export type Tool = 'select' | 'pick' | 'move' | 'block' | 'wall' | 'delete' | 'module' | 'paint' | 'zone' | 'rail' | 'tunnel' | 'quick'

export interface ToolSlice {
  buildAxis: number
  cycleAxis: (reverse?: boolean) => void
  setBuildAxis: (angle: number) => void
  quick: QuickDraft
  patchQuick: (patch: Partial<QuickDraft>) => void
  tool: Tool
  /** Tool active immediately before the current one; used by toggle shortcuts. */
  previousTool: Tool
  /**
   * The 方块 tool: a dragged floor patch raises its 4 m auto-wall ring. **Off when
   * the game opens.** The ring is the one thing the tool does that the player did
   * not draw — it stands a wall around a surface they only laid the floor of — so
   * the tool does not assume it: a fresh station grows bare floor, and the ring is
   * asked for on its own tile or with **Tab**, which is that tile's key. A cut mode
   * (半墙 / 三角) refuses the toggle, tile and key alike: the piece *is* the wall the
   * patch would otherwise grow.
   */
  suspendedCeiling: boolean
  setSuspendedCeiling: (on: boolean) => void
  autoWalls: boolean
  moduleType: string
  roadWidth: number
  cycleRoadWidth: () => void
  roadDirection: 'one-way' | 'two-way'
  toggleRoadDirection: () => void
  roadAutoFixtures: boolean
  toggleRoadAutoFixtures: () => void
  setRoadAutoFixtures: (on: boolean) => void
  roadRoadside: RoadsideKind
  cycleRoadRoadside: () => void
  setRoadRoadside: (kind: RoadsideKind) => void
  parkingLines: boolean
  toggleParkingLines: () => void
  setParkingLines: (on: boolean) => void
  parkingVehicleDensity: ParkingVehicleDensity
  cycleParkingVehicleDensity: () => void
  setParkingVehicleDensity: (density: ParkingVehicleDensity) => void
  parkingGateWidth: ParkingGateWidth
  cycleParkingGateWidth: () => void
  setParkingGateWidth: (width: ParkingGateWidth) => void
  parkingGateOpen: boolean
  toggleParkingGateOpen: () => void
  setParkingGateOpen: (open: boolean) => void
  /** Quarter-turn applied to the equipment being placed: 0..3. */
  moduleRot: number
  /** Centre-vs-edge placement override (`default` keeps each piece's own default). */
  moduleAlign: ToolModuleAlign
  setModuleAlign: (align: ToolModuleAlign) => void
  toggleModuleAlign: () => void
  /** Lateral half-block span alignment for signs (`default` keeps 'cell'). */
  moduleSpanAlign: ToolModuleSpanAlign
  setModuleSpanAlign: (align: ToolModuleSpanAlign) => void
  toggleModuleSpanAlign: () => void
  /**
   * The number of **empty blocks** a line drag leaves between two pieces,
   * 0 (极短, the default: continuous) … 6 (极长). It is a tool setting, not a
   * document field: the run it produces is the only thing saved. Switching the
   * armed decor / equipment resets it, so a distance is never remembered for the
   * next piece. See `sim/lineSpacing.ts` for the seven names and
   * `app/tools/geometry/linePlacement.ts` for how it becomes a pitch.
   */
  lineSpacing: LineSpacing
  /** Arm one of the seven 间隔 marks from the rail's spacing tile. */
  setLineSpacing: (spacing: number) => void
  /** Step the 间隔 on, wrapping 极长 → 极短. */
  cycleLineSpacing: () => void
  calligraphyAxis: CalligraphyAxis
  setCalligraphyAxis: (axis: CalligraphyAxis) => void
  toggleCalligraphyAxis: () => void
  calligraphyEnglish: boolean
  toggleCalligraphyEnglish: () => void
  calligraphyColour: string | null
  setCalligraphyColour: (colour: string | null) => void
  guideExitId: string | null
  setGuideExitId: (id: string | null) => void
  lightPosition: number
  setLightPosition: (position: number) => void
  cycleLightPosition: () => void
  /**
   * The 墙 tool's picked wall face at a corner, as a step through the snap
   * candidates **R** offers (`build/model.ts` `wallSnap`). It only encodes the
   * player's choice — the candidate list itself is recomputed from the hovered
   * cell — so it is a plain counter, reset when the tool changes. In the 方块 tool's
   * **半墙** mode the same counter steps the panel's thickness side, past the
   * geometry's own faces to the ones only the player can pick (`halfWallSideDirs`).
   */
  wallSnapCycle: number
  /**
   * The 方块 tool's third mode, on its own tile (click-only, no shortcut): instead of blocks it lays a single
   * **半墙** block — a half-block-thick wall course, the wall a facility room's own walls
   * and the panel beside a wide run are already made of — where the click lands,
   * one per click. It stands in for the wall a patch would otherwise grow, so
   * turning it on turns 生成墙壁 off and that toggle is refused while it is on;
   * and it is one at a time because a *run* of walls is the 墙 tool's job. Which
   * half of each tile the panel keeps is **R**'s business, and the piece itself is
   * `addWalls`'s `side` (`build/model.ts`).
   */
  halfWall: boolean
  halfCorner: boolean
  halfWallAlign: HalfWallAlign
  /**
   * The 方块 tool's wedge mode. Tab cycles the upper, lower and plan wedges.
   * R rotates the armed wedge through four directions.
   */
  triangles: boolean
  triKind: TriangleKind
  /**
   * The stair's size, cycled with Tab and named **窄 / 中 / 宽** on the action tile
   * (`sim/stairs.ts`). The first two are one and two **lanes**, each exactly the
   * escalator's step band, so a straight flight is laid as that many tile-sized
   * pieces and every lane stands flush against an escalator or another stair; the
   * 宽 size lays 2.5 m of treads a side, which is what a 双跑楼梯's flush pair needs
   * to claim exactly six blocks across.
   */
  stairWidth: number
  stairLift: StairLiftSide
  cycleStairLift: () => void
  /** Width of a newly placed swing door, cycled 窄/宽 like the stair width. */
  doorWide: boolean
  /** Height of a newly placed swing door, toggled 短 2 m ↔ 长 3 m. */
  doorHeight: DoorHeight
  stairBlockHeight: 0.5 | 1
  /** New pillar section length, cycled 超短 2 m → … → 超长 6 m with Tab. */
  pillarLength: PillarLength
  /** Width across a truss roof, cycled 窄 4 m → 中 8 m → 宽 12 m with Tab. */
  roofWidth: number
  /** Thin roof plate position against the hit 1 m cell, cycled lower/upper with Tab. */
  roofPlateSnap: 'lower' | 'upper'
  /** Escalator travel direction, cycled with Tab (up/down). */
  escalatorDir: 'up' | 'down'
  /** Plan width a newly placed 扶梯 / 自动步道 spans: 窄 1, 中 2, 宽 3 blocks. */
  balustradeStyle: BalustradeStyle
  escalatorWidth: EscalatorWidth
  /**
   * The length a newly placed **run** is built at — every 扶梯 and every 楼梯 come
   * in the same one-floor sizes (`sim/rampLengths.ts`): 超短 2 m, 短 3 m,
   * 中 4 m, 长 5 m, **超长 6 m**. One setting for both pieces, because the two
   * stand in one bay and a player who builds a bank picks the length once. A 双层
   * 扶梯 has its own family below.
   */
  rampLength: RampLength
  /** Whether a newly placed 扶梯 is 单层 (one floor) or 双层 (two floors). */
  escalatorSpan: RampSpan
  /**
   * The length a newly placed **双层 扶梯** is built at: 超短 7 m, 短 8 m,
   * 中 9 m, 长 10 m (the two-storey default), 超长 11 m. Its own setting, so
   * switching the span back and forth does not lose either choice.
   */
  doubleRampLength: RampLength
  tripleRampLength: RampLength
  /**
   * The floor interval a newly placed or stacked **电梯** spans: 超短 3 m,
   * 短 4 m, 中 5 m, 长 6 m, 超长 7 m. A fresh shaft spans one interval; a
   * hover-extension stacks the currently armed one on top or below, so a shaft
   * can serve uneven floors.
   */
  liftInterval: LiftInterval
  /**
   * The plan footprint a newly placed **电梯** gets: 小 is the 2 × 2 shaft the game
   * has always built, 大 is the 3 × 3 one. Only the large size is stored on the
   * piece, so a 小 lift's save looks exactly as it did before the 大/小 tile.
   */
  liftSize: LiftSize
  /**
   * The length a newly placed **自动步道** is built at — 短 30 m, 中 60 m, 长 90 m
   * (`sim/walkways.ts`). Its own cycle, because the walkway's three level sizes
   * are not the escalator's climb sizes; its width and direction reuse the
   * escalator's settings (`escalatorWidth` / `escalatorDir`), since the two pieces
   * are the same body.
   */
  walkwayLength: WalkwayLength
  /**
   * The 闸机 tool's piece (§4.5), toggled with Tab: `lane` (the default) is the
   * working turnstile — machine body on one half of the block, lane with its leaf
   * on the other — and `fence` is the doorless machine that carries a 围栏 run
   * through its own cell. Which hand the lane is on is not a setting: **R** turns
   * the piece. Carried into `cfg.door` on the piece placed.
   */
  bridgeLength: number
  bridgeRailing: BridgeRailing
  bridgeCatenaryStyle: TrackCatenaryStyle
  bridgeStopper: boolean
  setStructureOptions: (patch: Partial<Pick<ToolSlice, 'bridgeLength' | 'bridgeRailing' | 'bridgeCatenaryStyle' | 'bridgeStopper'>>) => void
  cycleBridgeLength: () => void
  liftStyle: 'glass' | 'steel'
  counterLength: CounterLength
  setCounterLength: (length: number) => void
  cycleCounterLength: () => void
  hangerLength: 4 | 6 | 8
  cycleHangerLength: () => void
  exitWidth: number
  cycleExitWidth: () => void
  curtainWidth: 1 | 2 | 3 | 4
  cycleCurtainWidth: () => void
  curtainHeight: 2 | 3 | 4
  cycleCurtainHeight: () => void
  mirrorWidth: MirrorSpan
  cycleMirrorWidth: () => void
  mirrorHeight: MirrorSpan
  cycleMirrorHeight: () => void
  psdEndHeight: 'half' | 'full'
  cyclePsdEndHeight: () => void
  gateDoor: GateDoor
  /** Fare-gate travel direction: `both` (two-way default), `in` (forward), or `out` (reverse). */
  gateDir: GateMode
  /** Emergency exit light arrow direction (`left` | `right` | `both`), cycled with Tab. */
  exitLightArrow: ExitLightArrow
  /** Tactile paving colour variant, cycled with Tab (`default` | `yellow` | `grey`). */
  tactileColour: TactileColour
  /** Sidewalk thickness mode: false = raised 10 cm curb (default), true = flush/material-like. */
  sidewalkFlat: boolean
  setSidewalkFlat: (flat: boolean) => void
  toggleSidewalkFlat: () => void
  /** Active fare-zone brush, or a facility room (§5.7) built by rectangle. */
  zoneBrush: ZoneBrush
  /** Which side of a service room is its public front (the desktop/counter side). */
  facilityRot: number
  rotateFacility: () => void
  zoneOverlayOn: boolean

  setTool: (t: Tool) => void
  /**
   * Grow (or not) the 方块 patch's auto-wall ring on a drag. Refused while a cut piece
   * owns the tool: the half wall or the 三角 is what the patch would grow into instead,
   * and the ring's tile is **not drawn at all** there for the same reason
   * (`rail/helpers.ts` `showsAutoWalls`).
   */
  setAutoWalls: (on: boolean) => void
  setModuleType: (t: string) => void
  /** Turn the placement ghost 90° clockwise (R). */
  rotateModule: () => void
  /**
   * Step to the next wall orientation (**R**): in the 墙 tool, which of a corner
   * cell's faces the column takes; in the 方块 tool's **半墙** mode, which half of
   * the tile the panel keeps (`halfWallSideDirs`). One counter, because it is the
   * same question — the wall's orientation — and only one of the two tools is ever
   * asking it.
   */
  rotateWallSnap: () => void
  /**
   * Turn the 方块 tool's **半墙** mode on or off. On, it lays half-block walls one
   * click at a time and holds 生成墙壁 off (refused while it is on); off, the click
   * is a plain 方块 again with the ring wherever the player left it. The wall-face
   * cycle is reset with it, since the cycle means something different in each mode.
   *
   * `triangles` and its `kind` are the other half of that mode: `triangles` false
   * with `halfWall` false is a plain 方块, and the two cut modes are exclusive.
   */
  setHalfWall: (on: boolean) => void
  /** Flip the 半墙 mode — the rail's tile. */
  toggleHalfWall: () => void
  setHalfWallAlign: (align: HalfWallAlign) => void
  toggleHalfWallAlign: () => void
  /**
   * Turn the 方块 tool's **三角** mode on (and 半墙 off), or off to leave the click a
   * plain 方块 again. `kind` picks which of the two cuts — 三角上 or 三角下 — it is.
   */
  setTriangles: (on: boolean, kind?: TriangleKind) => void
  /**
   * **Arm one cut piece, or none** — the one call the 工具 folder's cut tiles make, so
   * the three shapes arm through one path instead of a setter each and the tile can be
   * drawn straight from `CUT_MODES` (`app/store/catalog.ts`). `null` is a plain 方块
   * again. Arming a cut holds the generated ring off, as it always did: a 半墙 or a
   * 三角 *is* the wall a patch would otherwise grow.
   */
  setCutMode: (cut: CutMode | null) => void
  /** Flip the 三角 mode on/off without changing its shape — **R**'s neighbour. */
  toggleTriangles: () => void
  /** Choose the wedge shape used by 三角 mode. */
  setTriKind: (kind: TriangleKind) => void
  /** Cycle the wedge shape from the action row or Tab. */
  toggleTriKind: () => void
  /** Cycle the stair width one → two → three lanes (Tab). */
  cycleStairWidth: () => void
  toggleDoorWidth: () => void
  setDoorWidth: (wide: boolean) => void
  cycleDoorHeight: () => void
  setDoorHeight: (height: DoorHeight) => void
  cycleBenchWidth: () => void
  setStairBlockHeight: (height: 0.5 | 1) => void
  cyclePillarLength: () => void
  cycleRoofWidth: () => void
  setRoofWidth: (width: number) => void
  cycleRoofPlateSnap: () => void
  /** Flip the escalator travel direction up ↔ down (Tab). */
  cycleEscalatorDir: () => void
  /** Cycle a 扶梯 / 自动步道 plan width 窄 1 → 中 2 → 宽 3 from its rail tile. */
  cycleEscalatorWidth: () => void
  /** Point the width at a placed piece's own (the 吸取 tool copies it). */
  setEscalatorWidth: (width: EscalatorWidth) => void
  /** Step the run length on to the next size (超短 → 短 → 中 → 长 → 超长 on a 楼梯), for 扶梯 and stairs alike. */
  cycleRampLength: () => void
  /** Flip a 扶梯 between 单层 (one floor) and 双层 (two floors). */
  cycleEscalatorSpan: () => void
  /** Point the 扶梯 span at an absolute value (the 吸取 tool copies a picked run's own). */
  setEscalatorSpan: (span: RampSpan) => void
  /** Point the 双层 length family at an absolute size (the 吸取 tool copies a picked run's own). */
  setDoubleRampLength: (length: RampLength) => void
  setTripleRampLength: (length: RampLength) => void
  /** Step the 电梯's floor interval on (超短 3 m → … → 超长 7 m). */
  cycleLiftInterval: () => void
  /** Point the 电梯 floor interval at an absolute value (the 吸取 tool copies a picked shaft's own). */
  setLiftInterval: (interval: LiftInterval) => void
  /** Flip a 电梯 between the 2 × 2 小 and 3 × 3 大 plan. */
  cycleLiftSize: () => void
  /** Point the 电梯 plan at an absolute 小 / 大 (the 吸取 tool copies a picked shaft's own). */
  setLiftSize: (size: LiftSize) => void
  /** Step the 自动步道 length on to the next size (短 → 中 → 长). */
  cycleWalkwayLength: () => void
  /** Toggle the 闸机 between a working lane and the doorless fence machine (Tab). */
  cycleBalustradeStyle: () => void
  cycleLiftStyle: () => void
  setLiftStyle: (style: 'glass' | 'steel') => void
  cycleGateDoor: () => void
  cycleGateDir: () => void
  cycleExitLightArrow: () => void
  cycleTactileColour: () => void
  setTactileColour: (colour: TactileColour) => void
  forestDensity: ForestDensity
  setForestDensity: (density: ForestDensity) => void
  cycleForestDensity: () => void
  setZoneBrush: (z: ZoneBrush) => void
  setZoneOverlay: (on: boolean) => void
  /**
   * Point the placement ghost at an absolute rotation (0..3). The rail's 旋转
   * button and R step it relatively (`rotateModule`); the 吸取 tool sets it
   * absolutely so the next piece lands the way the picked one stood.
   */
  setModuleRot: (rot: number) => void
  /** Point the 扶梯 direction at an absolute value (the 吸取 tool copies it). */
  setEscalatorDir: (dir: 'up' | 'down') => void
  /** Point the run length at an absolute value (the 吸取 tool copies a picked run's own). */
  setRampLength: (length: RampLength) => void
  /** Point the 自动步道 length at an absolute value (the 吸取 tool copies a picked belt's own). */
  setWalkwayLength: (length: WalkwayLength) => void
  /** Point the 闸机 door at an absolute value (the 吸取 tool copies it). */
  setGateDoor: (door: GateDoor) => void
  /** Point the 闸机 direction at an absolute value (the 吸取 tool copies it). */
  setGateDir: (dir: GateMode) => void
  /** Point the 疏散指示灯 arrow direction at an absolute value (the 吸取 tool copies it). */
  setExitLightArrow: (arrow: ExitLightArrow) => void
}

export const INITIAL_TOOL_STATE = {
  buildAxis: 0,
  quick: { x:0, y:0, spec:room('platform') },
  tool: 'select' as Tool,
  previousTool: 'select' as Tool,
  // Off when the game opens: a 方块 drag lays bare floor unless the player asks for
  // the ring on its own tile.
  suspendedCeiling: false,
  autoWalls: false,
  moduleType: 'gate',
  roadWidth: 6,
  roadDirection: 'two-way' as 'one-way' | 'two-way',
  roadAutoFixtures: true,
  roadRoadside: 'none' as RoadsideKind,
  parkingLines: true,
  parkingVehicleDensity: DEFAULT_PARKING_VEHICLE_DENSITY as ParkingVehicleDensity,
  parkingGateWidth: DEFAULT_PARKING_GATE_WIDTH as ParkingGateWidth,
  parkingGateOpen: false,
  moduleRot: 0,
  moduleAlign: 'default' as ToolModuleAlign,
  moduleSpanAlign: 'default' as ToolModuleSpanAlign,
  lineSpacing: LINE_SPACING_DEFAULT as LineSpacing,
  calligraphyAxis: DEFAULT_CALLIGRAPHY_AXIS as CalligraphyAxis,
  calligraphyEnglish: false,
  calligraphyColour: null as string | null,
  guideExitId: null as string | null,
  lightPosition: 0,
  wallSnapCycle: 0,
  halfWall: false,
  halfCorner: false,
  halfWallAlign: 'edge' as HalfWallAlign,
  triangles: false,
  triKind: 'upper' as TriangleKind,
  stairWidth: STAIR_WIDTH_NARROW,
  stairLift: 'none' as StairLiftSide,
  doorWide: false,
  doorHeight: DEFAULT_DOOR_HEIGHT as DoorHeight,
  stairBlockHeight: 1 as 0.5 | 1,
  pillarLength: PILLAR_LENGTH_DEFAULT as PillarLength,
  roofWidth: 4,
  roofPlateSnap: 'upper' as 'lower' | 'upper',
  escalatorDir: 'up' as 'up' | 'down',
  balustradeStyle: 'glass' as BalustradeStyle,
  escalatorWidth: 1 as EscalatorWidth,
  rampLength: RAMP_LENGTH_DEFAULT as RampLength,
  escalatorSpan: 'single' as RampSpan,
  doubleRampLength: DOUBLE_RAMP_LENGTH_DEFAULT as RampLength,
  tripleRampLength: DOUBLE_RAMP_LENGTH_DEFAULT as RampLength,
  liftInterval: LIFT_INTERVAL_DEFAULT as LiftInterval,
  liftSize: LIFT_SIZE as LiftSize,
  walkwayLength: WALKWAY_LENGTH_DEFAULT as WalkwayLength,
  bridgeLength: 32,
  bridgeRailing: 'railing' as BridgeRailing,
  bridgeCatenaryStyle: 'gantry' as TrackCatenaryStyle,
  bridgeStopper: false,
  liftStyle: 'glass' as 'glass' | 'steel',
  counterLength: 1 as CounterLength,
  hangerLength: 4 as 4 | 6 | 8,
  exitWidth: 3,
  curtainWidth: 2 as 1 | 2 | 3 | 4,
  curtainHeight: 4 as 2 | 3 | 4,
  mirrorWidth: DEFAULT_MIRROR_WIDTH as MirrorSpan,
  mirrorHeight: DEFAULT_MIRROR_HEIGHT as MirrorSpan,
  psdEndHeight: 'half' as 'half' | 'full',
  gateDoor: 'lane' as GateDoor,
  gateDir: 'both' as GateMode,
  exitLightArrow: DEFAULT_EXIT_LIGHT_ARROW as ExitLightArrow,
  tactileColour: DEFAULT_TACTILE_COLOUR as TactileColour,
  sidewalkFlat: false,
  forestDensity: FOREST_DENSITY_DEFAULT as ForestDensity,
  zoneBrush: DEFAULT_ZONE_BRUSH as ZoneBrush,
  facilityRot: 0,
  zoneOverlayOn: false,
}

export const createToolSlice: StateCreator<AppState, [], [], ToolSlice> = (set, get) => ({
  ...INITIAL_TOOL_STATE,
  cycleAxis: reverse => {
    const s=get()
    const angles=stationDirections(s.station.cells,s.station.modules)
    if (angles.length) s.setBuildAxis(nextDirection(angles,s.buildAxis,reverse))
  },
  setBuildAxis: value => set(s => {
    const buildAxis = Math.max(0, Math.min(89, Math.round(value)))
    const angle = Math.floor(s.quick.spec.angle/90)*90 + buildAxis
    return { buildAxis, quick:{ ...s.quick, spec:{ ...s.quick.spec, angle } } }
  }),
  // A local turn or a snapped rail heading never changes the player's grid.
  patchQuick: patch => set(s => ({ quick:{ ...s.quick, ...patch } })),
  setSuspendedCeiling: (on) => set({ suspendedCeiling: on, halfWall: false, halfCorner: false, triangles: false, autoWalls: false }),
  cycleRoadWidth: () => set(s => {
    const widths = roadWidthsFor(s.roadDirection)
    const next = (roadWidthTickIndex(s.roadWidth, s.roadDirection) + 1) % widths.length
    return { roadWidth: widths[next] }
  }),
  toggleRoadDirection: () => set(s => {
    const nextDir = s.roadDirection === 'one-way' ? 'two-way' : 'one-way'
    const tick = roadWidthTickIndex(s.roadWidth, s.roadDirection)
    return { roadDirection: nextDir, roadWidth: roadWidthsFor(nextDir)[tick] }
  }),
  toggleRoadAutoFixtures: () => set(s => ({ roadAutoFixtures: !s.roadAutoFixtures })),
  setRoadAutoFixtures: (on) => set({ roadAutoFixtures: !!on }),
  cycleRoadRoadside: () => set(s => ({ roadRoadside: nextRoadside(s.roadRoadside) })),
  setRoadRoadside: (kind) => set({ roadRoadside: roadsideOf(kind) }),
  toggleParkingLines: () => set(s => ({ parkingLines: !s.parkingLines })),
  setParkingLines: (on) => set({ parkingLines: !!on }),
  cycleParkingVehicleDensity: () => set(s => ({ parkingVehicleDensity: nextParkingVehicleDensity(s.parkingVehicleDensity) })),
  setParkingVehicleDensity: (density) => set({ parkingVehicleDensity: parkingVehicleDensityValue(density) }),
  cycleParkingGateWidth: () => set(s => ({ parkingGateWidth: nextParkingGateWidth(s.parkingGateWidth) })),
  setParkingGateWidth: (width) => set({ parkingGateWidth: parkingGateWidthValue(width) }),
  toggleParkingGateOpen: () => set(s => ({ parkingGateOpen: !s.parkingGateOpen })),
  setParkingGateOpen: (open) => set({ parkingGateOpen: !!open }),
  setModuleAlign: (align) => set({ moduleAlign: align === 'center' || align === 'edge' || align === 'front' ? align : 'default' }),
  toggleModuleAlign: () => set((s) => ({
    moduleAlign: nextModuleAlign(resolveToolModuleAlign(s.moduleType, s.moduleAlign)),
  })),
  setModuleSpanAlign: (align) => set({ moduleSpanAlign: align === 'cell' || align === 'seam' ? align : 'default' }),
  toggleModuleSpanAlign: () => set((s) => ({
    moduleSpanAlign: resolveToolModuleSpanAlign(s.moduleType, s.moduleSpanAlign) === 'cell' ? 'seam' : 'cell',
  })),
  setLineSpacing: (spacing) => set({ lineSpacing: lineSpacingValue(spacing) }),
  cycleLineSpacing: () => set((s) => ({ lineSpacing: nextLineSpacing(s.lineSpacing) })),
  setCalligraphyAxis: (axis) => set({ calligraphyAxis: axis === 'v' ? 'v' : 'h' }),
  toggleCalligraphyAxis: () => set(s => ({ calligraphyAxis: s.calligraphyAxis === 'v' ? 'h' : 'v' })),
  toggleCalligraphyEnglish: () => set(s => ({ calligraphyEnglish: !s.calligraphyEnglish })),
  setCalligraphyColour: (colour) => set({ calligraphyColour: normalizeCalligraphyColour(colour) }),
  setGuideExitId: (id) => set({ guideExitId: id }),
  setLightPosition: (position) => set({ lightPosition: ((position % 9) + 9) % 9 }),
  cycleLightPosition: () => set((s) => ({ lightPosition: (s.lightPosition + 1) % 9 })),
  cycleStairLift: () => set((s) => ({ stairLift: s.stairLift === 'none' ? 'left' : s.stairLift === 'left' ? 'right' : 'none' })),
  setStructureOptions: (patch) => set({
    ...(patch.bridgeLength === undefined ? {} : { bridgeLength: supportedTrackRunLength(patch.bridgeLength) }),
    ...(patch.bridgeRailing === undefined ? {} : { bridgeRailing: patch.bridgeRailing }),
    ...(patch.bridgeCatenaryStyle === undefined ? {} : { bridgeCatenaryStyle: patch.bridgeCatenaryStyle }),
    ...(patch.bridgeStopper === undefined ? {} : { bridgeStopper: patch.bridgeStopper }),
  }),
  cycleBridgeLength: () => set((s) => ({ bridgeLength: nextTrackRunLength(s.bridgeLength) })),
  setCounterLength: (length) => set({ counterLength: counterLength(length) }),
  cycleCounterLength: () => set(s => ({ counterLength: nextCounterLength(s.counterLength) })),
  cycleHangerLength: () => set((s) => ({ hangerLength: s.hangerLength === 4 ? 6 : s.hangerLength === 6 ? 8 : 4 })),
  cycleExitWidth: () => set((s) => ({ exitWidth: s.exitWidth === 8 ? 3 : s.exitWidth + 1 })),
  cycleCurtainWidth: () => set((s) => ({ curtainWidth: s.curtainWidth === 1 ? 2 : s.curtainWidth === 2 ? 3 : s.curtainWidth === 3 ? 4 : 1 })),
  cycleCurtainHeight: () => set((s) => ({ curtainHeight: s.curtainHeight === 2 ? 3 : s.curtainHeight === 3 ? 4 : 2 })),
  cycleMirrorWidth: () => set((s) => ({ mirrorWidth: nextMirrorSpan(s.mirrorWidth) })),
  cycleMirrorHeight: () => set((s) => ({ mirrorHeight: nextMirrorSpan(s.mirrorHeight) })),
  cyclePsdEndHeight: () => set((s) => ({ psdEndHeight: s.psdEndHeight === 'half' ? 'full' : 'half' })),
  setSidewalkFlat: (flat) => set({ sidewalkFlat: flat }),
  toggleSidewalkFlat: () => set((s) => ({ sidewalkFlat: !s.sidewalkFlat })),
  setForestDensity: (density) => set({ forestDensity: forestDensityValue(density) }),
  cycleForestDensity: () => set((s) => ({ forestDensity: nextForestDensity(s.forestDensity) })),

  setTool: (t) => set((s) => ({
    tool: t,
    previousTool: t === s.tool ? s.previousTool : s.tool,
    wallSnapCycle: 0,
    ...(t !== s.tool && (t === 'wall' || s.tool === 'wall')
      ? { halfWall: false, halfCorner: false, triangles: false, suspendedCeiling: false } : {}),
  })),
  // The cut modes of the 方块 tool are exclusive with the generated ring: a 半墙 or a
  // 三角 is what the patch grows instead of the ring, so either one refuses the
  // toggle while it owns the tool.
  setAutoWalls: (on) => set((s) => (s.halfWall || s.triangles || s.suspendedCeiling ? {} : { autoWalls: on })),
  // The 间隔 is a property of the piece being laid **now**, not a remembered
  // preference: switching the armed decor / equipment resets it to 超短, so the
  // next piece never starts with the last one's distance.
  setModuleType: (t) => set((s) => (t === s.moduleType ? s : { moduleType: t, lineSpacing: LINE_SPACING_DEFAULT, moduleAlign: 'default', moduleSpanAlign: 'default' })),
  // Clockwise on screen: the world turns +x toward −y in the isometric view.
  // A fixed-angle piece simply ignores the turn, so the guard lives here as well
  // as on the rail button.
  rotateModule: () =>
    set((s) => (isRotatableType(s.moduleType) ? { moduleRot: (s.moduleType.startsWith('pillar-slim') ? (s.moduleRot + 1) % 9 : s.moduleType === 'road' ? (s.moduleRot + 2) % 4 : s.moduleType === 'light-rectangular' ? (s.moduleRot + 1) % 2 : (s.moduleRot + 3) % 4) } : {})),
  rotateWallSnap: () => set((s) => ({ wallSnapCycle: s.wallSnapCycle + 1 })),
  setHalfWall: (on) => set({ suspendedCeiling: false, halfWall: on, halfCorner: false, triangles: false, autoWalls: false, wallSnapCycle: 0 }),
  toggleHalfWall: () => get().setHalfWall(!get().halfWall),
  setHalfWallAlign: (halfWallAlign) => set({ halfWallAlign }),
  toggleHalfWallAlign: () => set((s) => ({ halfWallAlign: s.halfWallAlign === 'center' ? 'edge' : 'center' })),
  setTriangles: (on, kind) => set({ suspendedCeiling: false, triangles: on, halfWall: false, halfCorner: false, autoWalls: false, wallSnapCycle: 0, ...(kind ? { triKind: kind } : {}) }),
  // One cut piece, one call. `halfWall` / `triangles` stay the fields the click reads
  // (and the ones the older setters above write); this is the rail's own way in, so
  // the 工具 folder's tiles carry no per-piece branching.
  setCutMode: (cut) =>
    set({
      suspendedCeiling: false,
      halfWall: cut === 'half' || cut === 'corner',
      halfCorner: cut === 'corner',
      triangles: cut === 'triangle',
      autoWalls: false,
      wallSnapCycle: 0,
    }),
  toggleTriangles: () => get().setTriangles(!get().triangles),
  setTriKind: (kind) => set({ triKind: kind }),
  toggleTriKind: () => set((s) => ({ triKind: s.triKind === 'upper' ? 'lower' : s.triKind === 'lower' ? 'plan' : 'upper' })),
  cycleStairWidth: () => set((s) => s.moduleType === 'stair-block'
    ? { stairBlockHeight: s.stairBlockHeight === 1 ? 0.5 : 1 }
    : { stairWidth: nextStairWidth(s.stairWidth) }),
  toggleDoorWidth: () => set((s) => ({ doorWide: !s.doorWide })),
  setDoorWidth: (doorWide) => set({ doorWide }),
  cycleDoorHeight: () => set((s) => ({ doorHeight: nextDoorHeight(s.doorHeight) })),
  setDoorHeight: (doorHeight) => set({ doorHeight: doorHeightOf(doorHeight) }),
  setStairBlockHeight: (stairBlockHeight) => set({ stairBlockHeight }),
  cyclePillarLength: () => set((s) => ({ pillarLength: nextPillarLength(s.pillarLength) })),
  cycleBenchWidth: () => set((s) => isBenchType(s.moduleType) && s.moduleType !== 'bench-office-1'
    ? { moduleType: s.moduleType === 'bench' ? 'bench-steel-2' : s.moduleType.replace(/-[12]$/, s.moduleType.endsWith('-2') ? '-1' : '-2') }
    : {}),
  cycleRoofWidth: () => set((s) => ({ roofWidth: nextRoofWidth(s.roofWidth) })),
  setRoofWidth: (width) => set({ roofWidth: supportedRoofWidth(width) }),
  cycleRoofPlateSnap: () => set((s) => ({ roofPlateSnap: s.roofPlateSnap === 'lower' ? 'upper' : 'lower' })),
  cycleEscalatorDir: () => set((s) => ({ escalatorDir: nextEscalatorDir(s.escalatorDir) })),
  cycleEscalatorWidth: () => set((s) => ({ escalatorWidth: nextEscalatorWidth(s.escalatorWidth) })),
  setEscalatorWidth: (escalatorWidth) => set({ escalatorWidth }),
  cycleRampLength: () => set((s) => s.escalatorSpan === 'triple'
    ? { tripleRampLength: nextRampLength(s.tripleRampLength, 'triple') }
    : s.escalatorSpan === 'double'
    ? { doubleRampLength: nextRampLength(s.doubleRampLength, 'double') }
    : { rampLength: nextRampLength(s.rampLength, 'single', isStairType(s.moduleType) ? 'stair' : 'escalator') }),
  cycleEscalatorSpan: () => set((s) => ({ escalatorSpan: s.escalatorSpan === 'single' ? 'double' : s.escalatorSpan === 'double' ? 'triple' : 'single' })),
  setEscalatorSpan: (escalatorSpan) => set({ escalatorSpan }),
  setDoubleRampLength: (doubleRampLength) => set({ doubleRampLength }),
  setTripleRampLength: (tripleRampLength) => set({ tripleRampLength }),
  cycleLiftInterval: () => set((s) => ({ liftInterval: nextLiftInterval(s.liftInterval) })),
  setLiftInterval: (liftInterval) => set({ liftInterval }),
  cycleLiftSize: () => set((s) => ({ liftSize: nextLiftSize(s.liftSize) })),
  setLiftSize: (liftSize) => set({ liftSize }),
  cycleWalkwayLength: () => set((s) => ({ walkwayLength: nextWalkwayLength(s.walkwayLength) })),
  cycleBalustradeStyle: () => set((s) => ({ balustradeStyle: s.balustradeStyle === 'glass' ? 'steel' : 'glass' })),
  cycleLiftStyle: () => set((s) => ({ liftStyle: s.liftStyle === 'glass' ? 'steel' : 'glass' })),
  setLiftStyle: (style) => set({ liftStyle: style === 'steel' ? 'steel' : 'glass' }),
  cycleGateDoor: () => set((s) => ({ gateDoor: nextGateDoor(s.gateDoor) })),
  cycleGateDir: () => set((s) => ({ gateDir: nextGateMode(s.gateDir) })),
  cycleExitLightArrow: () => set((s) => ({ exitLightArrow: nextExitLightArrow(s.exitLightArrow) })),
  cycleTactileColour: () => set((s) => ({ tactileColour: nextTactileColour(s.tactileColour) })),
  setTactileColour: (colour) => set({ tactileColour: tactileColourOf(colour) }),
  setZoneBrush: (z) => set({ zoneBrush: z }),
  rotateFacility: () => set((s) => ({ facilityRot: (s.facilityRot + 1) % 4 })),
  setZoneOverlay: (on) => set({ zoneOverlayOn: on }),
  setModuleRot: (rot) => set((s) => {
    const count = s.moduleType.startsWith('pillar-slim') ? 9 : s.moduleType === 'light-rectangular' ? 2 : 4
    return { moduleRot: ((rot % count) + count) % count }
  }),
  setEscalatorDir: (dir) => set({ escalatorDir: dir === 'down' ? 'down' : 'up' }),
  setRampLength: (rampLength) => set({ rampLength }),
  setWalkwayLength: (walkwayLength) => set({ walkwayLength }),
  setGateDoor: (door) => set({ gateDoor: door === 'fence' ? 'fence' : 'lane' }),
  setGateDir: (dir) => set({ gateDir: gateModeOf(dir) }),
  setExitLightArrow: (arrow) => set({ exitLightArrow: exitLightArrowOf(arrow) }),
})
