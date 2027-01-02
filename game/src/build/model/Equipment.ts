import {
  defaultModuleAlign,
  defaultModuleSpanAlign,
  normalizeModuleAlign,
  normalizeModuleSpanAlign,
  supportsModuleAlign,
  supportsModuleSpanAlign,
} from '../../sim/moduleAlign.ts';
import { rechargeVariant } from '../../sim/ticketMachines.ts';
import { msg } from '../../sim/i18n.ts'
import { isBuildingVariant } from '../../sim/buildings.ts'
// Build model: equipment modules — placement payloads, posters, add/remove (§5).
// Sign-board repair lives here too: a 指示牌 is equipment with a document.

import { extinguisherVariant } from '../../sim/extinguishers.ts';
import { exitLightVariantFor, parseExitLightMount, parseExitLightPaletteId, type ExitLightArrow } from '../../sim/exitLights.ts';
import { counterVariant, counterLength, counterCells } from '../../sim/counters.ts';
import { hangerPostLength } from '../../sim/hangers.ts';
import { shelfVariant, shelfCells } from '../../sim/shelves.ts';
import { parkedSpec } from '../../sim/parkedVehicles.ts';
import {
  DEFAULT_PARKING_GATE_WIDTH,
  isParkingLotType,
  PARKING_GATE_DEPTH,
  parkingArrangementFromPaletteId,
  parkingArrangementSpec,
  parkingGateWidth,
  parkingLotCells,
  parkedVehiclesOnParkingLots,
} from '../../sim/parkingLot.ts';
import { treeVariant } from '../../sim/trees.ts';
import { trafficLightVariantFromPaletteId } from '../../sim/trafficLights.ts';
import { lawnVariant, sidewalkVariant } from '../../sim/outdoorSurfaces.ts';
import { benchSpec } from '../../sim/benches.ts';
import { BILLBOARD_SPECS, billboardSpec, postersFor } from '../../sim/billboards.ts';
import {
  CALLIGRAPHY_FALLBACK_NAME,
  DEFAULT_CALLIGRAPHY_AXIS,
  calligraphyGeometry,
  isCalligraphyAxis,
  normalizeCalligraphyColour,
  parseCalligraphyPaletteId,
} from '../../sim/calligraphy.ts';
import { escalatorModule, escalatorLandings, type EscalatorDir } from '../../sim/escalators.ts';
import { walkwayLandings, walkwayModule, WALKWAY_LENGTH_DEFAULT, type WalkwayLength } from '../../sim/walkways.ts';
import { defaultRampLength, type RampLength, type RampSpan } from '../../sim/rampLengths.ts';
import { exitFloorAt, exitFootprintCells, isWidthAdjustableExit, normalizeExitBays } from '../../sim/exits.ts';
import { DEFAULT_GLASS_VARIANT, glassSpec } from '../../sim/glassPanels.ts';
import { mirrorSpan, type MirrorSpan } from '../../sim/mirrors.ts';
import { DEFAULT_DOOR_HEIGHT, DEFAULT_DOOR_VARIANT, doorHeightOf, doorSpec } from '../../sim/doors.ts';
import { DEFAULT_LINE_MAP_VARIANT, lineMapSpec } from '../../sim/linemaps.ts';
import { liftModule, liftFootprintCells, liftLevels, defaultLiftInterval, LIFT_SIZE, type LiftInterval, type LiftSize } from '../../sim/lifts.ts';
import { carveRampOpenings } from '../../sim/openings.ts'
import { rotateLocal } from '../../sim/track.ts'
import {
  benchCells,
  billboardCells,
  calligraphyCells,
  doorCells,
  glassCells,
  lineMapCells,
  moduleFootprint,
  moveRebuilds,
  wallSide,
} from '../../sim/placement.ts';
import { trackCells, trackOriginForCentre, edgeCells } from '../../sim/track.ts';
import { TRUSS_ROOF_BAY, roofBayVariant, supportedRoofWidth } from '../../sim/structures.ts';
import { STAIR_WIDTH_NARROW, stairBuildWidth, stairFlightsFor, stairLandings, stairTurnCells } from '../../sim/stairs.ts';
import { STOREY_HEIGHT } from '../../sim/constants.ts';
import { makeSignBoards, normalizeSignBg, normalizeSignLayout, signBoardsOf, signMountSpec, DEFAULT_SIGN_MOUNT, type SignBoardsDraft, type SignLineSource, type SignMount } from '../../sim/sign.ts';
import { gateModeOf } from '../../sim/gates.ts';
import type { BenchVariant, BillboardVariant, CalligraphyAxis, DoorVariant, GateDoor, GateMode, GlassVariant, LineMapVariant, Module, ModuleAlign, ModuleSpanAlign, StairStyle, StationData, TactileColour, Vec3i } from '../../sim/types.ts';
import { tactileColourOf, type TactileVariant } from '../../sim/floorDecor.ts';
import { registerDocumentCache } from '../../sim/documentCaches.ts';
import { cellKey } from './Cells.ts';
import type { StationState } from './State.ts';

/**
 * A placed escalator is a fixed run, the same footprint as a straight stair: it
 * climbs its `length` — 超短 2 m … 超长 6 m on one floor, or 超短 7 m … 超长 11 m for a
 * 双层 piece (`sim/rampLengths.ts`), the document's own default when omitted —
 * along the placement rotation. `dir` chooses whether it carries people up (from
 * the base to the top) or down (from the top to the base) — the run itself always
 * climbs from the cell it is dropped on. The piece itself lives in
 * `sim/escalators.ts`, so the builder and the reference station place the exact
 * same equipment.
 */
export { ESCALATOR_RISE, ESCALATOR_RUN, nextEscalatorDir } from '../../sim/escalators.ts';

/**
 * Where a 指示牌's composed layout reads its lines from: the station document
 * itself, or just its `lines` array. The placement tool holds the whole document
 * and the model tests hold an array, and neither should have to wrap the other.
 */
export type SignLineInput = StationData | ReadonlyArray<StationData['lines'][number]>;

function linesOf(source: SignLineInput): SignLineSource {
  return Array.isArray(source) ? { lines: source } : (source as StationData);
}

/**
 * The station name a fresh 站名 is cut for. The placement caller hands over the
 * whole station document (the same `StationData` a 指示牌 reads its lines from), so
 * the inscription is sized from the name it will print; a caller with only a line
 * array (a unit test, a thumbnail) gets the neutral fallback, and the piece is then
 * cut for that name's own length.
 */
function stationNameOf(source: SignLineInput): string {
  return Array.isArray(source) ? CALLIGRAPHY_FALLBACK_NAME : ((source as StationData).name || CALLIGRAPHY_FALLBACK_NAME);
}/**
 * Build a fresh module payload for one cell. Shared by the placement tool and
 * the on-hover ghost, so the preview is the exact module the click would add.
 * `width` is the stair's clear width, or an escalator's block count (1 or 2).
 * Omitted, either is narrow. `dir` is the escalator direction and `door` the 闸机 piece
 * (a working lane or the fence machine, toggled with Tab); other types ignore
 * them. Returns null for a type the placement UI cannot create yet.
 *
 * A stair or escalator is a fixed-length piece: its base is the cell, and it
 * climbs `settings.rampLength`'s run and rise along the placement rotation
 * (`sim/rampLengths.ts`; 中 — one storey — when omitted, which is what every
 * caller that does not choose one wants).
 *
 * `lines` and `sign` are only read by a 指示牌. A fresh board is composed from the
 * station's own lines (`defaultSignLayout`) so the ghost a player hovers already
 * carries their 1号线的 colour and number instead of a placeholder; `sign` is the
 * **current** pair of boards (`store.currentBoards`), and a placed sign carries a
 * copy of it, so the player composes once and hangs as many signs as they like. A
 * 指示牌 placed without a `sign` still gets a readable default front — and, as ever,
 * an empty back.
 */
export interface ModuleBuildSettings {
  exitWidth?: number
  storeyHeight?: number
  /**
   * Editing base retained for caller compatibility; it never determines a mount.
   */
  levelBase?: number
  /** Set only when the resolved support is the surface directly above the anchor. */
  ceilingAnchored?: boolean
  /** 门 only: vertical height in metres (2 / 3, default 2). */
  doorHeight?: 2 | 3
  /** 玻璃板 only: the storeys of curtain the board leaves (2 / 3 / 4). */
  curtainHeight?: 2 | 3 | 4
  /** 镜子 only: vertical height in tiles (1..4 m). */
  mirrorHeight?: MirrorSpan
  /**
   * A run's length: 超短 2 m … 超长 6 m on one floor for a 扶梯 and any 楼梯, and
   * 超短 7 m … 超长 11 m when `escalatorSpan` is `double`. Omitted, it is the
   * document's own default (`defaultRampLength`): 长 on the fixed five-metre grid.
   */
  rampLength?: RampLength
  /** A 双层 扶梯: the length family its tile cycles (single floor by default). */
  escalatorSpan?: RampSpan
  /** 电梯 only: the rise of the segment being placed or stacked (3–7 m, 5 m default). */
  liftInterval?: LiftInterval
  /** 电梯 only: the 大/小 plan footprint — 3 × 3 when `3`, the 2 × 2 小 shaft by default. */
  liftSize?: LiftSize
  /** A 自动步道: which of the three level lengths (30 / 60 / 90 m) it is built at. */
  walkwayLength?: WalkwayLength
  /** 盲道 only: tile colour variant (default dark grey-green, yellow, or concrete-like grey). */
  tactileColour?: TactileColour
  /** 人行道 only: flush/material-like paving with no raised curb thickness or lift. */
  sidewalkFlat?: boolean
  /** 站名 only: horizontal (`h`) or vertical (`v`) layout when the palette id carries no axis suffix. */
  calligraphyAxis?: CalligraphyAxis
  /** 站名 only: optional custom ink colour (`#rrggbb`); omitted when using the hand's default ink. */
  calligraphyColour?: string | null
  /** 闸机 only: passage direction mode (`both` default, `in` forward, `out` reverse). */
  gateDir?: GateMode
  /** 疏散指示灯 only: arrow direction (`left` default, `right`, or `both`). */
  /** 停车场 only: whether to paint stall lines (`true` default). */
  parkingLines?: boolean
  /** 停车场道闸 only: lane width (`3 | 4 | 6` m, default `4`). */
  parkingGateWidth?: 3 | 4 | 6
  /** 停车场道闸 only: whether the boom arm is raised (`false` default). */
  parkingGateOpen?: boolean
  exitLightArrow?: ExitLightArrow
  /** Optional centre-vs-edge placement alignment; omitted when matching the piece's default. */
  moduleAlign?: ModuleAlign
  /** Optional lateral half-block span alignment for signs; omitted when matching default ('cell'). */
  moduleSpanAlign?: ModuleSpanAlign
}

/** The tactile variant a palette id builds; placement and variant-safe removal share it. */
export function tactileVariantForPalette(type: string): TactileVariant {
  return type === 'tactile-warning' ? 'warning' : type === 'tactile-warning-strip' ? 'warning-strip' : 'guide';
}

/** Build the authored piece. Support flags are explicit geometry results from the caller. */
export function createModule(...args: Parameters<typeof createModuleRaw>): Module | null {
  const mod=createModuleRaw(...args)
  const height=args[11]?.storeyHeight
  if(mod && height!==undefined)mod.storeyHeight=height
  if(mod && args[11]?.ceilingAnchored)mod.ceilingAnchored=true
  if(mod){
    const requested=normalizeModuleAlign(args[11]?.moduleAlign)
    if(requested && supportsModuleAlign(mod) && requested!==defaultModuleAlign(mod)){
      mod.cfg={...mod.cfg,align:requested}
    }
    const requestedSpan=normalizeModuleSpanAlign(args[11]?.moduleSpanAlign)
    if(requestedSpan && supportsModuleSpanAlign(mod) && requestedSpan!==defaultModuleSpanAlign(mod)){
      mod.cfg={...mod.cfg,spanAlign:requestedSpan}
    }
  }
  return mod
}

function createModuleRaw(
  type: string,
  x: number,
  y: number,
  z: number,
  id: string,
  rot = 0,
  width?: number,
  dir: EscalatorDir = 'up',
  door: GateDoor = 'lane',
  lines: SignLineInput = [],
  sign?: SignBoardsDraft,
  settings: ModuleBuildSettings = {},
): Module | null {
  const roofVariant = roofBayVariant(type)
  if (roofVariant) return { id, type: 'roof', x, y, z, rot, w: TRUSS_ROOF_BAY, d: supportedRoofWidth(width), cfg: { variant: roofVariant } }
  const tunnelFixture = tunnelFixtureVariant(type)
  if (tunnelFixture) return { id, type: 'tunnel-fixture', x, y, z, rot, cfg: { variant: tunnelFixture } }
  const exitLightVariant = parseExitLightPaletteId(type)
  if (exitLightVariant) return { id, type: 'exit-light', x, y, z, rot, cfg: { variant: exitLightVariant } }
  const exitLightMount = parseExitLightMount(type)
  if (exitLightMount) return { id, type: 'exit-light', x, y, z, rot, cfg: { variant: exitLightVariantFor(exitLightMount, settings.exitLightArrow) } }
  const storeyHeight = settings.storeyHeight ?? STOREY_HEIGHT
  const curtainHeight = settings.curtainHeight ?? 4
  const span = settings.escalatorSpan ?? 'single'
  const rampLength = settings.rampLength ?? defaultRampLength(storeyHeight, span)
  if (type.startsWith('shelf-')) return { id, type: 'shelf', x, y, z, rot, cfg: { variant: shelfVariant(type.slice(6)) } };
  if (type.startsWith('checkout-')) return { id, type: 'checkout', x, y, z, rot, w: counterLength(width), cfg: { variant: counterVariant(type.slice(9)) } };
  if (type.startsWith('sidewalk-')) {
    const variant = sidewalkVariant(type.slice('sidewalk-'.length));
    const flat = settings.sidewalkFlat === true;
    return { id, type: 'sidewalk', x, y, z, rot, cfg: { ...(variant === 'standard' ? {} : { variant }), ...(flat ? { flat: true } : {}) } };
  }
  if (type.startsWith('lawn-')) {
    const variant = lawnVariant(type.slice('lawn-'.length));
    const flat = settings.sidewalkFlat === true;
    return { id, type: 'lawn', x, y, z, rot, cfg: { ...(variant === 'standard' ? {} : { variant }), ...(flat ? { flat: true } : {}) } };
  }
  if (type.startsWith('building-')) {
    const variant = type.slice('building-'.length)
    return isBuildingVariant(variant) ? { id, type: 'building', x, y, z, rot, cfg: { variant } } : null
  }
  if (type.startsWith('parked-')) {
    const spec = parkedSpec(type);
    if (!spec) return null;
    const { variant, w, d } = spec;
    const [ox, oy] = trackOriginForCentre(rot, x, y, w, d);
    return { id, type: 'parked-vehicle', x: ox, y: oy, z, rot, w, d, cfg: { variant } };
  }
  if (isParkingLotType(type)) {
    const arrangement = parkingArrangementFromPaletteId(type);
    const spec = parkingArrangementSpec(arrangement);
    const [ox, oy] = trackOriginForCentre(rot, x, y, spec.defaultW, spec.defaultD);
    const lines = settings.parkingLines !== false && spec.supportsLines;
    return {
      id,
      type: 'parking-lot',
      x: ox,
      y: oy,
      z,
      rot,
      w: spec.defaultW,
      d: spec.defaultD,
      cfg: { arrangement, ...(lines ? {} : { lines: false }) },
    };
  }
  if (type === 'parking-gate') {
    const w = parkingGateWidth(settings.parkingGateWidth ?? DEFAULT_PARKING_GATE_WIDTH);
    const [ox, oy] = trackOriginForCentre(rot, x, y, w, PARKING_GATE_DEPTH);
    return {
      id,
      type: 'parking-gate',
      x: ox,
      y: oy,
      z,
      rot,
      w,
      d: PARKING_GATE_DEPTH,
      cfg: settings.parkingGateOpen ? { open: true } : {},
    };
  }
  if (type.startsWith('tree-')) {
    const variant = treeVariant(type.slice(5));
    return { id, type: 'tree', x, y, z, rot, cfg: variant === 'ash' ? {} : { variant } };
  }
  if (type === 'calligraphy' || type.startsWith('calligraphy-')) {
    // The palette id names the font hand (`calligraphy-<style>`); legacy callers may
    // still pass `calligraphy-<style>-<h|v>`, whose explicit suffix takes precedence
    // over `settings.calligraphyAxis`. A bare `calligraphy` is 楷书 on the armed axis.
    const parsed = parseCalligraphyPaletteId(type);
    if (!parsed) return null;
    const axis: CalligraphyAxis = parsed.axis ?? (isCalligraphyAxis(settings.calligraphyAxis) ? settings.calligraphyAxis : DEFAULT_CALLIGRAPHY_AXIS);
    const colour = normalizeCalligraphyColour(settings.calligraphyColour);
    const geo = calligraphyGeometry(stationNameOf(lines), axis);
    const [ox, oy] = trackOriginForCentre(rot, x, y, geo.cells, 1);
    return { id, type: 'calligraphy', x: ox, y: oy, z, rot, w: geo.cells, panelH: geo.panelH, cfg: { style: parsed.style, axis, ...(colour ? { colour } : {}) } };
  }
  switch (type) {
    case 'sidewalk':
    case 'lawn':
      return { id, type, x, y, z, rot, cfg: settings.sidewalkFlat ? { flat: true } : {} };
    case 'tree':
      return { id, type, x, y, z, rot, cfg: {} };
    case 'pillar':
    case 'pillar-slim':
    case 'pillar-thick':
      return { id, type: 'pillar', x, y, z, rot, cfg: { size: type === 'pillar-thick' ? 'thick' : 'slim', height: storeyHeight } };
    case 'roof':
      return { id, type: 'roof', x, y, z, rot, w: 1, d: 1, cfg: {} };
    case 'bridge':
      return { id, type: 'track', x, y, z, rot, w: 12, d: 3, cfg: { line: '1', power: 'third-rail', bridge: true } };
    case 'gate':
    case 'gate-new':
      return { id, type: 'gate', x, y, z, rot, cfg: { dir: gateModeOf(settings.gateDir), door, variant: type === 'gate-new' ? 'new' : 'old' } };
    case 'psd-end':
      return { id, type: 'psd-end', x, y, z, rot, cfg: { psd: 'half' } };
    case 'psd-end-cover':
      return { id, type: 'psd-end', x, y, z, rot, cfg: { psd: 'full', variant: 'cover' } };
    case 'fence-road-hoop':
    case 'fence-street-picket':
      return { id, type: 'fence', x, y, z, rot, cfg: { variant: type === 'fence-road-hoop' ? 'road-hoop' : 'street-picket' } };
    case 'fence':
    case 'noise-barrier':
    case 'noise-barrier-half':
    case 'noise-barrier-railing':
    case 'fence-gate':
    case 'fence-steel-blue':
    case 'fence-iron':
      return { id, type: 'fence', x, y, z, rot, cfg: { variant: type === 'noise-barrier' ? 'sound-barrier' : type === 'noise-barrier-half' ? 'sound-barrier-half' : type === 'noise-barrier-railing' ? 'bridge-railing' : type === 'fence-gate' ? 'gate' : type === 'fence-steel-blue' ? 'steel-blue' : type === 'fence-iron' ? 'iron' : 'glass' } };
    case 'tvm':
    case 'tvm-recharge':
    case 'tvm-recharge-wall': {
      const variant = rechargeVariant(type);
      return { id, type: 'tvm', x, y, z, rot, cfg: variant ? { variant } : {} };
    }
    case 'vending':
      return { id, type: 'vending', x, y, z, rot, cfg: {} };
    case 'vending-wide':
      return { id, type: 'vending', x, y, z, rot, cfg: { variant: 'wide' } };
    case 'atm':
      return { id, type: 'vending', x, y, z, rot, cfg: { variant: 'atm' } };
    case 'bench':
    case 'bench-steel-1':
    case 'bench-steel-2':
    case 'bench-seat-1':
    case 'bench-perforated-1':
    case 'bench-perforated-2':
    case 'bench-wood-1':
    case 'bench-wood-2':
    case 'bench-office-1':
    case 'bench-seat-2': {
      // The palette id names the variant; a bare `bench` (an old caller, or the
      // room builder's staff seat) is the 1 m stainless piece. A two-cell run is
      // centred on the hovered cell like a track piece, so it grows evenly.
      const variant: BenchVariant = type === 'bench' ? 'steel-1' : (type.slice('bench-'.length) as BenchVariant);
      const spec = benchSpec(variant);
      const [ox, oy] = trackOriginForCentre(rot, x, y, spec.w, 1);
      return { id, type: 'bench', x: ox, y: oy, z, rot, w: spec.w, cfg: { variant: spec.variant } };
    }
    case 'shelf':
      return { id, type: 'shelf', x, y, z, rot, cfg: { variant: shelfVariant(type.slice(6)) } };
    case 'desk':
      return { id, type: 'desk', x, y, z, rot, cfg: {} };
    case 'desk-screening':
      return { id, type: 'desk', x, y, z, rot, cfg: { variant: 'screening' } };
    case 'xray-scanner':
    case 'metal-detector':
      return { id, type, x, y, z, rot, cfg: {} };
    case 'checkout':
      return { id, type: 'checkout', x, y, z, rot, w: counterLength(width), cfg: {} };
    case 'cubicle':
    case 'cubicle-toilet':
      return { id, type: 'cubicle', x, y, z, rot, cfg: type === 'cubicle-toilet' ? { variant: 'toilet' } : {} };
    case 'urinal':
      return { id, type: 'urinal', x, y, z, rot, cfg: {} };
    case 'sink':
      return { id, type: 'sink', x, y, z, rot, cfg: {} };
    case 'mirror': {
      const w = mirrorSpan(width);
      const h = mirrorSpan(settings.mirrorHeight);
      const [ox, oy] = trackOriginForCentre(rot, x, y, w, 1);
      return { id, type: 'mirror', x: ox, y: oy, z, rot, w, cfg: h > 1 ? { height: h } : {} };
    }
    case 'guidepost':
      return { id, type: 'guidepost', x, y, z, rot, cfg: {} };
    case 'hanger-roof': {
      const w = (width === 6 || width === 8 ? width : 4) as 4 | 6 | 8;
      const [ox, oy] = trackOriginForCentre(rot, x, y, w, 1);
      return { id, type: 'hanger', x: ox, y: oy, z, rot, w, cfg: { mount: 'roof' } };
    }
    case 'hanger-post': {
      const w = hangerPostLength(width);
      const [ox, oy] = trackOriginForCentre(rot, x, y, w, 1);
      return { id, type: 'hanger', x: ox, y: oy, z, rot, w, cfg: { mount: 'post' } };
    }
    case 'road': return { id, type: 'road', x, y, z, rot, w: 6, d: 12, cfg: { direction: 'two-way' } };
    case 'busstop-short':
    case 'busstop-long': {
      const w = type === 'busstop-long' ? 8 : 4;
      const [ox, oy] = trackOriginForCentre(rot, x, y, w, 2);
      return { id, type: 'busstop', x: ox, y: oy, z, rot, w, d: 2, cfg: { variant: type === 'busstop-long' ? 'long' : 'short' } };
    }
    case 'bin':
      return { id, type: 'bin', x, y, z, rot, cfg: {} };
    case 'extinguisher-compact':
    case 'extinguisher-glass':
      return { id, type: 'extinguisher', x, y, z, rot, cfg: { variant: extinguisherVariant(type.slice(13)) } };
    case 'extinguisher':
      return { id, type: 'extinguisher', x, y, z, rot, cfg: {} };
    case 'court-pickleball':
    case 'court-divider':
    case 'court-badminton':
      return { id, type: 'court', x, y, z, rot, cfg: { variant: type === 'court-divider' ? 'divider' : type === 'court-badminton' ? 'badminton' : 'pickleball' } };
    case 'ac-unit':
      return { id, type: 'ac-unit', x, y, z, rot, cfg: {} };
    case 'ac-unit-compact':
      return { id, type: 'ac-unit', x, y, z, rot, cfg: { variant: 'compact' } };
    case 'electrical-cabinet':
      return { id, type: 'electrical-cabinet', x, y, z, rot, cfg: {} };
    case 'electrical-cabinet-regulated':
      return { id, type: 'electrical-cabinet', x, y, z, rot, cfg: { variant: 'regulated' } };
    case 'electrical-cabinet-automation':
      return { id, type: 'electrical-cabinet', x, y, z, rot, cfg: { variant: 'automation' } };
    case 'electrical-cabinet-distribution':
      return { id, type: 'electrical-cabinet', x, y, z, rot, cfg: { variant: 'distribution' } };
    case 'tactile-guide':
    case 'tactile-warning':
    case 'tactile-warning-strip': {
      const colour = tactileColourOf(settings.tactileColour);
      return { id, type: 'tactile', x, y, z, rot, cfg: { variant: tactileVariantForPalette(type), ...(colour === 'default' ? {} : { colour }) } };
    }
    case 'floor-mark-boarding':
    case 'floor-mark-waiting':
    case 'floor-mark-direction':
      return { id, type: 'floor-mark', x, y, z, rot, cfg: { variant: type === 'floor-mark-waiting' ? 'waiting' : type === 'floor-mark-direction' ? 'direction' : 'boarding' } };
    case 'vent':
      return { id, type: 'vent', x, y, z, rot, cfg: {} };
    case 'light-wall':
    case 'light-spot':
    case 'light-circular':
    case 'light-rectangular':
      return { id, type: 'light', x, y, z, rot, cfg: { variant: type === 'light-wall' ? 'wall' : type === 'light-spot' ? 'spot' : type === 'light-rectangular' ? 'rectangular' : 'circular' } };
    case 'clock':
      return { id, type: 'clock', x, y, z, rot, cfg: {} };
    case 'clock-digital':
    case 'clock-countdown':
      return { id, type: 'clock', x, y, z, rot, cfg: { variant: type === 'clock-digital' ? 'digital' : 'countdown' } };
    case 'cctv':
    case 'cctv-ptz':
    case 'cctv-dome':
    case 'cctv-post':
      return { id, type: 'cctv', x, y, z, rot, cfg: { variant: type === 'cctv-post' ? 'post' : type === 'cctv-ptz' ? 'ptz' : type === 'cctv-dome' ? 'dome' : 'bullet' } };
    case 'billboard':
    case 'billboard-16x9-2m':
    case 'billboard-16x9-3m':
    case 'billboard-16x9-4m':
    case 'billboard-4x3-2m':
    case 'billboard-4x3-3m':
    case 'billboard-4x3-4m':
    case 'billboard-wide':
    case 'billboard-standard':
    case 'billboard-large':
    case 'billboard-panorama':
    case 'billboard-portrait':
    case 'billboard-square': {
      // The palette id names the variant; a bare `billboard` (an old caller)
      // falls back to the small landscape. The run is centred on the hovered
      // cell like a track piece, so a two-cell banner grows evenly either side.
      // No poster yet: `randomAdSlug` rolls one when the piece is committed, so
      // the hover ghost does not re-roll its artwork on every pointer move.
      const variant: BillboardVariant = type === 'billboard' ? 'wide' : (type.slice('billboard-'.length) as BillboardVariant);
      const spec = BILLBOARD_SPECS[variant] ?? BILLBOARD_SPECS.wide;
      const [ox, oy] = trackOriginForCentre(rot, x, y, spec.w, 1);
      return { id, type: 'billboard', x: ox, y: oy, z, rot, w: spec.w, cfg: { variant: spec.variant } };
    }
    case 'monitor':
    case 'monitor-ceiling':
    case 'monitor-wall': {
      const w = type === 'monitor-wall' ? 3 : 1;
      const [ox, oy] = trackOriginForCentre(rot, x, y, w, 1);
      return { id, type: 'monitor', x: ox, y: oy, z, rot, w, cfg: { mount: type === 'monitor-wall' ? 'wall' : 'ceiling' } };
    }
    case 'traffic-light':
    case 'traffic-light-arm-3':
    case 'traffic-light-arm-6':
    case 'traffic-light-arm-9':
    case 'traffic-light-arm-12':
    case 'traffic-light-pedestrian': {
      const variant = trafficLightVariantFromPaletteId(type);
      return { id, type: 'traffic-light', x, y, z, rot, cfg: variant && variant !== 'pole' ? { variant } : {} };
    }
    case 'street-lamp':
      return { id, type: 'street-lamp', x, y, z, rot, cfg: {} };
    case 'rail-signal':
      return { id, type: 'rail-signal', x, y, z, rot, cfg: {} };
    case 'tv':
      return { id, type: 'tv', x, y, z, rot, cfg: {} };
    case 'curtain-wall': {
      const variant: GlassVariant = width === 4 ? '4x4' : width === 3 ? '3x4' : width === 2 ? '2x4' : '1x4';
      const w = glassSpec(variant).w;
      const [ox, oy] = trackOriginForCentre(rot, x, y, w, 1);
      return { id, type: 'glass', x: ox, y: oy, z, rot, w, cfg: { variant, ...(curtainHeight === 4 ? {} : { curtainHeight }) } };
    }
    case 'glass':
    case 'glass-1x1':
    case 'glass-2x1':
    case 'glass-3x1':
    case 'glass-1x2':
    case 'glass-2x2':
    case 'glass-3x2':
    case 'glass-2x4':
    case 'glass-3x4':
    case 'glass-1x4':
    case 'glass-4x4': {
      // The palette id names the size; a bare `glass` (an old caller) is the
      // single-cell 1 m panel. The run is centred on the hovered cell like a
      // billboard's, so a three-cell window grows evenly either side of the pointer.
      const variant: GlassVariant = type === 'glass' ? DEFAULT_GLASS_VARIANT : (type.slice('glass-'.length) as GlassVariant);
      const spec = glassSpec(variant);
      const [ox, oy] = trackOriginForCentre(rot, x, y, spec.w, 1);
      return { id, type: 'glass', x: ox, y: oy, z, rot, w: spec.w, cfg: { variant: spec.variant } };
    }
    case 'door':
    case 'door-steel-1':
    case 'door-steel-2':
    case 'door-wood-1':
    case 'door-wood-2':
    case 'door-glass-1':
    case 'door-glass-2': {
      // The palette id names the variant; a bare `door` (an old caller, or the
      // room builder's own doorway) is the single stainless piece. The run is
      // centred on the hovered cell like a 玻璃板's, so a 双开 door grows evenly
      // either side of the pointer rather than off to one hand.
      const variant: DoorVariant = type === 'door' ? DEFAULT_DOOR_VARIANT : (type.slice('door-'.length) as DoorVariant);
      const spec = doorSpec(variant);
      const doorHeight = doorHeightOf(settings.doorHeight);
      const [ox, oy] = trackOriginForCentre(rot, x, y, spec.w, 1);
      return { id, type: 'door', x: ox, y: oy, z, rot, w: spec.w, cfg: { variant: spec.variant, ...(doorHeight === DEFAULT_DOOR_HEIGHT ? {} : { height: doorHeight }) } };
    }
    case 'linemap':
    case 'linemap-wall':
    case 'linemap-stand': {
      // The palette id names the mount; a bare `linemap` (an old caller) is the wall
      // board. The wall board is centred on the hovered cell like a billboard; the
      // totem is a single cell, so its own cell is its anchor.
      const mount: LineMapVariant = type === 'linemap-stand' ? 'stand' : DEFAULT_LINE_MAP_VARIANT;
      const spec = lineMapSpec(mount);
      const [ox, oy] = trackOriginForCentre(rot, x, y, spec.w, 1);
      return { id, type: 'linemap', x: ox, y: oy, z, rot, w: spec.w, cfg: { mount: spec.variant } };
    }
    case 'sign':
    case 'sign-ceiling':
    case 'sign-wall':
    case 'sign-bracket': {
      // A board is born with a composed **front** (§5.8), not a blank face: the
      // station's first line is already on it, so a fresh sign is readable before
      // the player has opened its editor. The current pair, when there is one, is
      // what the piece actually hangs — copied, because the next sign must be free
      // to be composed differently without reprinting this one. The **back** is
      // empty unless the player has composed one: a sign is one-sided until it is
      // said otherwise — and a **wall** sign has no back at all, because the wall is
      // behind it (`signMountSpec(...).doubleSided`), so only 正面 is carried.
      // The pair is repaired, not re-settled: every write path already settles the
      // boards it holds, and the bins rewrite is the editor's presentation — running
      // it again here moves marks the preview has already placed, so what hangs
      // would drift from what was arranged.
      const mount: SignMount = type === 'sign-wall' ? 'wall' : type === 'sign-bracket' ? 'bracket' : DEFAULT_SIGN_MOUNT
      const doubleSided = signMountSpec(mount).doubleSided
      const source = sign ? { front: sign.front, back: doubleSided ? sign.back : [] } : null
      const boards = source
        ? {
            front: normalizeSignLayout(source.front, linesOf(lines)),
            back: source.back.length > 0 ? normalizeSignLayout(source.back, linesOf(lines)) : [],
          }
        : makeSignBoards(undefined, linesOf(lines))
      const frontBg = normalizeSignBg(sign?.frontBg)
      const backBg = doubleSided ? normalizeSignBg(sign?.backBg) : undefined
      const cfg: Extract<Module, { type: 'sign' }>['cfg'] = {
        mount,
        front: boards.front.map((c) => ({ ...c })),
        back: doubleSided ? boards.back.map((c) => ({ ...c })) : [],
      }
      if (frontBg !== undefined) cfg.frontBg = frontBg
      if (backBg !== undefined) cfg.backBg = backBg
      return { id, type: 'sign', x, y, z, rot, cfg }
    }
    case 'exit':
    case 'exit-covered-1':
    case 'exit-covered-2':
    case 'exit-covered-3':
    case 'exit-uncovered-1':
    case 'exit-uncovered-2':
    case 'exit-virtual':
    case 'exit-doorway-1':
    case 'exit-doorway-2':
    case 'exit-doorway-3':
    case 'exit-doorway-4':
    case 'exit-uncovered-3': {
      // The palette id names the variant: `exit` (or -covered-) is the 有盖
      // head-house and -uncovered- is the open 无盖 railing exit; the trailing
      // digit is the bay count (单向 / 双向 / 三向). A bare `exit` (an old caller
      // or save) is the reference covered two-bay piece. `exit-virtual` is the
      // 虚拟 1×1 surface exit: no head-house, drawn by the 导向柱 model.
      const parts = type.split('-');
      const covered = parts[1] !== 'uncovered';
      const exitWidth = isWidthAdjustableExit(type) ? settings.exitWidth : undefined;
      const n = exitWidth === undefined ? Number(parts[2]) : Math.max(1, exitWidth - 2);
      const bays = parts[1] === 'virtual' ? 1 : normalizeExitBays(n);
      // The placeholder name is the fallback: the placement caller swaps in the
      // next free A ~ Z letter (`nextExitName`), so a fresh exit reads like real
      // signage. A save with no name, or all 26 letters used, keeps it.
      return { id, type: 'exit', x, y, z, rot, cfg: { name: msg('unnamed_exit'), inRate: 900, open: true, covered, bays, ...(exitWidth === undefined ? {} : { width: exitWidth }), ...(parts[1] === 'doorway' ? { style: 'doorway' as const } : parts[1] === 'virtual' ? { style: 'virtual' as const } : {}) } };
    }
    case 'escalator':
      // The one shared piece: the run always climbs from the dropped cell;
      // `dir` only orders from/to, which is what the sim reads as the one-way
      // travel and the label. `rampLength` is the player's length choice and
      // `escalatorSpan` the 单层 / 双层 family it belongs to.
      return escalatorModule({ x, y, z }, rot, dir, id, width === 3 ? 3 : width === 2 ? 2 : 1, rampLength, storeyHeight, span);
    case 'walkway':
      // The level twin of the escalator (`sim/walkways.ts`): 短 30 m / 中 60 m /
      // 长 90 m of belt along the placement rotation. `dir` orders from/to (the
      // one-way travel) and `width` is 窄 / 宽, exactly as the escalator's are.
      return walkwayModule({ x, y, z }, rot, dir, id, width === 3 ? 3 : width === 2 ? 2 : 1, settings.walkwayLength ?? WALKWAY_LENGTH_DEFAULT);
    case 'lift':
      // An elevator spans one 层高 interval up from the dropped cell (5 m by
      // default). The player stacks further intervals on top or below
      // (`extendLift`), each at the currently armed interval, so a shaft can
      // serve uneven floors. `liftSize` is the 大/小 plan: the 2 × 2 小 shaft or
      // the 3 × 3 大 one.
      return liftModule({ x, y, z }, rot, id, settings.liftInterval ?? defaultLiftInterval(), settings.liftSize ?? LIFT_SIZE);
    case 'stair-block': {
      const [dx, dy] = rotateLocal(rot, 1, 0);
      const blockHeight = width === 0.5 ? 0.5 : 1;
      return { id, type: 'stair', x, y, z, rot,
        from: { x: x - dx, y: y - dy, z }, to: { x: x + dx, y: y + dy, z: z + 1 },
        cfg: { width: 1, block: true, blockHeight } };
    }
    case 'stair': {
      const style = 'straight' as StairStyle;
      const flights = stairFlightsFor({ x, y, z }, rot, style, width ?? STAIR_WIDTH_NARROW, rampLength, storeyHeight, span);
      return {
        id,
        type: 'stair',
        x,
        y,
        z,
        rot,
        from: flights[0].from,
        to: flights[flights.length - 1].to,
        cfg: { width: width ?? STAIR_WIDTH_NARROW, style, flights },
      };
    }
    case 'stair-straight':
    case 'stair-right90':
    case 'stair-left90':
    case 'stair-right180':
    case 'stair-leftForward':
    case 'stair-centerForward':
    case 'stair-rightForward':
    case 'stair-left180': {
      const style = type.slice('stair-'.length) as StairStyle;
      // The **size** lays the flights (a switchback's two runs stand `stairLanes` cells
      // apart); the piece is then built at the width that size means — a 双跑楼梯's runs
      // are block-wide, so its two flush runs fill whole blocks (`stairBuildWidth`).
      // `rampLength` is every stair shape's own climb (超短 2 m … 超长 6 m): a turning
      // stair splits it between its two flights and turns on the platform at half.
      const size = width ?? STAIR_WIDTH_NARROW;
      const flights = stairFlightsFor({ x, y, z }, rot, style, size, rampLength, storeyHeight, span);
      return {
        id,
        type: 'stair',
        x,
        y,
        z,
        rot,
        from: flights[0].from,
        to: flights[flights.length - 1].to,
        cfg: { width: stairBuildWidth(style, size), style, flights },
      };
    }
    default:
      return null;
  }
}

/**
 * The plan a catalogue piece occupies: every floor cell it stands on, at the
 * origin, read from the builders that place it — so a 单跑楼梯 is its run of cells, a
 * storey's climb whatever the grid, and an 电梯 its 2 × 2 小 or 3 × 3 大 shaft, and neither a
 * palette row's `w`/`h` nor a hand-kept table can drift from the geometry. A caller
 * takes the bounding box of these cells when it wants the footprint a card prints;
 * the list is returned rather than the box because a caller may equally want to
 * draw them.
 *
 * Reading the cells takes more than `moduleFootprint`, which is the **collision**
 * rule and answers with each piece's anchor points: a 双跑楼梯's two landings are two
 * cells a run apart, though the pair of flights stands four cells wide, and an
 * 出入口's cells fall to `exitFloorAt` there so its own floor pad stays free for the
 * ramp that descends through it. So the rooms, the panel runs and the ramps are
 * read through the same rules the tool draws them with (`stairFlightsFor`: every
 * landing, not just the first and the last), and only the fixed 1 × 1 pieces fall
 * back to `moduleFootprint`.
 *
 * `variant` is the piece's size where one exists — a bench's run in metres, a
 * 广告牌's cells, a 扶梯's step band — and is ignored by every fixed piece, exactly
 * as in `createModule`. `storeyHeight` is the grid a run climbs, because a run's
 * length follows it: a card shows the piece the game places, so the default is the
 * new-station height.
 */
export function footprintCellsOf(type: string, variant?: number, storeyHeight = STOREY_HEIGHT): Array<[number, number]> {
  const anchor = { x: 0, y: 0, z: 0 };
  const id = 'footprint';
  const mod =
    type === 'escalator' ? escalatorModule(anchor, 0, 'up', id, 1, undefined, storeyHeight)
    : type === 'walkway' ? walkwayModule(anchor, 0, 'up', id)
    : type === 'lift' ? liftModule(anchor, 0, id, defaultLiftInterval(), variant === 3 ? 3 : 2)
    : createModule(type, 0, 0, 0, id, 0, variant, 'up', 'lane', [], undefined, { storeyHeight });
  if (!mod) return [[0, 0]];
  switch (mod.type) {
    case 'road': return moduleFootprint(mod);
    case 'retail':
    case 'shop':
    case 'booth': {
      const out: Array<[number, number]> = [];
      for (let x = 0; x < mod.w; x++) for (let y = 0; y < mod.h; y++) out.push([x, y]);
      return out;
    }
    case 'parked-vehicle':
    case 'parking-gate':
    case 'roof':
    case 'track':
      return trackCells(mod).map(([x, y]) => [x, y] as [number, number]);
    case 'parking-lot':
      return parkingLotCells(mod);
    case 'platform-edge':
      return edgeCells(mod).map(([x, y]) => [x, y] as [number, number]);
    case 'exit':
      return exitFootprintCells(mod).map(([x, y]) => [x, y] as [number, number]);
    case 'stair':
    case 'escalator':
    case 'walkway': {
      if (mod.type === 'stair' && mod.cfg.block) return [[0, 0]];
      // Every landing of the run: a switchback's two flights stand a run apart, and
      // the ground the pair covers is the pair, not the cells it starts and stops on.
      // A 自动步道's footprint is its two landings, like the escalator's (the belt
      // between them is floor it lies on, not floor it owns).
      const landings: Vec3i[] =
        mod.type === 'stair' ? [mod.from, mod.to, ...(mod.cfg.flights ?? []).flatMap((f) => [f.from, f.to])]
        : mod.type === 'walkway' ? walkwayLandings(mod)
        : escalatorLandings(mod);
      const seen = new Set<string>();
      const out: Array<[number, number]> = [];
      for (const f of landings) {
        const key = `${f.x},${f.y}`;
        if (seen.has(key)) continue;
        seen.add(key);
        out.push([f.x, f.y]);
      }
      return out;
    }
    case 'lift':
      return liftFootprintCells(mod);
    case 'shelf':
      return shelfCells(mod).map(([x,y]) => [x,y]);
    case 'checkout':
      return counterCells(mod).map(([x, y]) => [x, y]);
    case 'bench':
      return benchCells(mod).map(([x, y]) => [x, y] as [number, number]);
    case 'billboard':
      return billboardCells(mod).map(([x, y]) => [x, y] as [number, number]);
    case 'glass':
      return glassCells(mod).map(([x, y]) => [x, y] as [number, number]);
    case 'door':
      return doorCells(mod).map(([x, y]) => [x, y] as [number, number]);
    case 'calligraphy':
      return calligraphyCells(mod).map(([x, y]) => [x, y] as [number, number]);
    case 'linemap':
      return lineMapCells(mod).map(([x, y]) => [x, y] as [number, number]);
    default:
      return moduleFootprint(mod);
  }
}

/**
 * Roll the poster a freshly placed ad screen prints. Deterministic in the module
 * id — `nextModuleId` never reuses one — so the same click in the same station
 * always hangs the same campaign, and an undo/redo pair does not reshuffle the
 * wall. The candidates are filtered to the panel's silhouette, so a landscape
 * panel is never asked to print a portrait poster.
 */
export function randomAdSlug(mod: Module): string {
  const shape = mod.type === 'billboard' ? billboardSpec(mod.cfg.variant).shape : 'landscape';
  const choices = postersFor(shape);
  let hash = 2166136261;
  for (let i = 0; i < mod.id.length; i++) {
    hash ^= mod.id.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return choices[(hash >>> 0) % choices.length].slug;
}

/** True for an ad screen (广告牌 / 电视) that has no poster yet. */
function needsPoster(mod: Module): boolean {
  return (mod.type === 'billboard' || mod.type === 'tv' || mod.type === 'busstop') && mod.cfg.poster === undefined;
}

/** Assign a deterministic campaign poster to one ad screen if it lacks one. */
function withAssignedPoster(mod: Module): Module {
  if (!needsPoster(mod)) return mod;
  const poster = randomAdSlug(mod);
  if (mod.type === 'billboard') return { ...mod, cfg: { ...mod.cfg, poster } };
  if (mod.type === 'busstop') return { ...mod, cfg: { ...mod.cfg, poster } };
  if (mod.type === 'tv') return { ...mod, cfg: { ...mod.cfg, poster } };
  return mod;
}

/**
 * Give every ad screen without one its placed poster: 广告牌 and 电视 print one
 * real campaign each, rolled when the piece is committed and then frozen. A
 * legacy save (or the demo) predates `cfg.poster` and is filled in here rather
 * than at draw time, so the poster is part of the document — it survives a save,
 * a reload and every later frame unchanged.
 *
 * The billboard and TV arms are written out separately because each has its own
 * `cfg` shape; a shared spread would have to describe both at once.
 */
export function assignAdPosters(modules: readonly Module[]): Module[] {
  let changed = false;
  const out = modules.map((mod): Module => {
    const next = withAssignedPoster(mod);
    if (next !== mod) changed = true;
    return next;
  });
  return changed ? out : [...modules];
}

/**
 * Every 指示牌's two boards, repaired on the way in (§5.8).
 *
 * A sign saved before the board was a document carries no components at all; one
 * saved by an older build of the editor may carry a scale or a centre the panel can
 * no longer hold; and one saved before a sign had a **back** carries its two faces
 * folded into one list with a `side` on each mark. All three are fixed here, once,
 * rather than at draw time — the same reason `assignAdPosters` rolls a poster on
 * load instead of per frame. A sign that already has a usable pair is returned
 * untouched, so this is not a per-frame rewrite of the document.
 *
 * A component that names a line the station no longer has is **left alone**: the
 * shield prints the neutral plate until that line comes back, which is better
 * than silently rebinding a sign to another line.
 */
export function ensureSignLayouts(modules: readonly Module[], lines: SignLineSource): Module[] {
  let changed = false;
  const out = modules.map((mod): Module => {
    if (mod.type !== 'sign') return mod;
    if (mod.cfg.mount === 'bracket') {
      const offset = mod.cfg.bracketOffset;
      const [sx, sy] = wallSide(mod.rot);
      // Older bracket signs were stored one metre toward the pillar and at a continuous height.
      const inset = !!mod.cfg.pillarId && offset !== undefined && offset.x * sx + offset.y * sy >= 0;
      if (inset || !Number.isInteger(mod.z)) {
        const bracketOffset = inset ? { x: offset.x - sx, y: offset.y - sy } : offset;
        mod = { ...mod, z: Math.floor(mod.z + 2.65) - 1, cfg: { ...mod.cfg, bracketOffset } };
        changed = true;
      }
    }
    const boards = signBoardsOf(mod.cfg, lines);
    const same =
      mod.cfg.components === undefined &&
      mod.cfg.front !== undefined &&
      mod.cfg.back !== undefined &&
      mod.cfg.frontBg === boards.frontBg &&
      mod.cfg.backBg === boards.backBg &&
      mod.cfg.front.length === boards.front.length &&
      mod.cfg.back.length === boards.back.length &&
      mod.cfg.front.every((c, i) => c === boards.front[i]) &&
      mod.cfg.back.every((c, i) => c === boards.back[i]);
    if (same) return mod;
    changed = true;
    // The legacy `components` list is dropped, not carried along: the pair now says
    // everything it said, and leaving it in place would let a later write put the
    // old single board back on the front. The **mount** is the piece's own and travels
    // exactly as written — including absent, which is the hanging board a sign saved
    // before the wall variant existed is, and a sign this repair never has to touch.
    const cfg: Extract<Module, { type: 'sign' }>['cfg'] = { front: boards.front, back: boards.back };
    if (boards.frontBg !== undefined) cfg.frontBg = boards.frontBg;
    if (boards.backBg !== undefined) cfg.backBg = boards.backBg;
    if (mod.cfg.mount !== undefined) cfg.mount = mod.cfg.mount;
    if (mod.cfg.pillarId !== undefined) cfg.pillarId = mod.cfg.pillarId;
    if (mod.cfg.bracketFace !== undefined) cfg.bracketFace = mod.cfg.bracketFace;
    if (mod.cfg.wallFace !== undefined) cfg.wallFace = mod.cfg.wallFace;
    if (mod.cfg.bracketOffset !== undefined) cfg.bracketOffset = { ...mod.cfg.bracketOffset };
    if (mod.cfg.boothId !== undefined) cfg.boothId = mod.cfg.boothId;
    if (mod.cfg.boothOffset !== undefined) cfg.boothOffset = { ...mod.cfg.boothOffset };
    if (mod.cfg.align !== undefined) cfg.align = mod.cfg.align;
    if (mod.cfg.spanAlign !== undefined) cfg.spanAlign = mod.cfg.spanAlign;
    return { ...mod, cfg };
  });
  return changed ? out : [...modules];
}

/**
 * Append an equipment module. A turning stair's middle platform is **the
 * stair's own model**, not a block: it is a 0.5 m slab at half the stair's rise,
 * and `buildGraph` walks it as a virtual landing node (`stairTurnCells`), so
 * placing or deleting the piece never adds or removes a cell of the document.
 * (A legacy save made before that rule may still carry a landing block; deleting
 * its stair still cleans it up — `removeModule`.) A ramp landing on an exit's
 * floor materialises that cell: the exit covers it even where a carve left a
 * hole, so the graph keeps the ramp's edge nodes. A ramp (escalator, stair, lift)
 * then carves the slab it climbs through; flat equipment is a plain append.
 *
 * The append is also where a 装饰 screen's poster is rolled (`assignAdPosters`),
 * so one click hangs one campaign for good.
 */
export function addEquipment(state: StationState, mod: Module): StationState {
  const modules = [...state.modules, withAssignedPoster(mod)];
  const isRamp = mod.type === 'escalator' || mod.type === 'stair' || mod.type === 'lift';
  if (!isRamp || (mod.type === 'stair' && mod.cfg.block)) return { ...state, modules };
  // Carving compacts this array and replaces newly tagged records; it never
  // mutates a retained Cell or its finish/tags. Preserve those identities so
  // one stair does not invalidate every cell-dependent cache in the station.
  const cells = state.cells.slice();
  // Landings on exit floor count even as holes: lay the cell so the graph can
  // stand on it. Laid before the carve, which protects landing cells.
  const landings: Vec3i[] =
    mod.type === 'stair'
      ? stairLandings(mod)
      : mod.type === 'escalator'
        ? escalatorLandings(mod)
        : mod.type === 'lift'
          ? liftLevels(mod).map((z) => ({ x: mod.x, y: mod.y, z }))
          : [];
  for (const p of landings) {
    if (exitFloorAt(modules, p.x, p.y, p.z) &&
        !cells.some(c => c.x === p.x && c.y === p.y && c.z === p.z && c.fill === 'solid')) {
      cells.push({ x: p.x, y: p.y, z: p.z, fill: 'solid' });
    }
  }
  const carved = carveRampOpenings(cells, modules, [mod]);
  return { ...state, cells: carved || cells.length !== state.cells.length ? cells : state.cells, modules };
}

/**
 * The floor a stair lays for **its own turn landing** (`stairTurnCells`): the walkable node
 * between its two flights, which the block mesher skips while the model draws the platform
 * there. A straight stair lays none.
 */
function stairLandingCells(mod: Module): Vec3i[] {
  return mod.type === 'stair' ? stairTurnCells(mod) : [];
}

/**
 * The cells a set of modules needs as their own floor: **every cell of each piece's
 * footprint** (`moduleFootprint` — a 2 m bench's two cells, a 双开 门's pair, a rail's bed,
 * a room's whole plan), plus every stair's turn landing.
 *
 * The footprint, not the anchor: a landing cell is floor like any other, and a piece that
 * merely *starts* somewhere else still stands on the cells it spans. Protecting anchors
 * alone left the floor under a bench's far half to be bulldozed away with the stair, so
 * the bench stood over void.
 */
function cellsInUse(modules: readonly Module[]): Set<string> {
  const held = new Set<string>();
  for (const m of modules) {
    for (const [x, y] of moduleFootprint(m)) held.add(cellKey(x, y, m.z));
    for (const p of stairLandingCells(m)) held.add(cellKey(p.x, p.y, p.z));
  }
  return held;
}

/**
 * Bulldoze one module, leaving the block it stood on — **except** the floor a 楼梯 laid for
 * its own turn landing. That cell is the stair's platform: the mesher skips it and the model
 * draws the slab there, so left behind on its own it is a stray block in the middle of the
 * station with no stair to turn on. A straight stair lays none, so nothing changes for it; a
 * cell another piece still stands on, or another stair still turns on, is kept.
 */
export function removeModule(state: StationState, id: string): StationState {
  const gone = state.modules.find((m) => m.id === id);
  // §5.9: remove the screen, retaining the platform's boarding edge and safety ink.
  if (gone?.type === 'platform-edge') {
    if (gone.cfg.psd === 'none') return state;
    return { ...state, modules: state.modules.map((m): Module => {
      if (m.id === gone.id && m.type === 'platform-edge') return { ...m, cfg: { ...m.cfg, psd: 'none' } };
      if (m.id === gone.cfg.from && m.type === 'track') return { ...m, cfg: { ...m.cfg,
        removedPsdSides: [...new Set([...(m.cfg.removedPsdSides ?? []), gone.cfg.side])] } };
      return m;
    }) };
  }
  const removedPillars = new Set(state.modules.filter(m => m.type === 'pillar' && (m.id === id || m.cfg.bridgeId === id)).map(m => m.id));
  const removedParkedVehicles = gone?.type === 'parking-lot'
    ? new Set(parkedVehiclesOnParkingLots(state.modules, [gone]).map(m => m.id))
    : null;
  const modules = state.modules.filter((m) => {
    const pid = (m.cfg as { pillarId?: string } | undefined)?.pillarId;
    return m.id !== id && !(m.type === 'pillar' && m.cfg.bridgeId === id) && !(pid && removedPillars.has(pid)) && !(removedParkedVehicles && removedParkedVehicles.has(m.id));
  }).map((m): Module => {
    if (gone?.type !== 'pillar' || gone.cfg.bridgeId !== m.id || m.type !== 'track') return m;
    // Deleting a generated pier is a persistent choice, carried by its bridge.
    // Otherwise the next edit or load would silently regenerate the same pier.
    return { ...m, cfg: { ...m.cfg, removedBridgePillars: [...new Set([...(m.cfg.removedBridgePillars ?? []), gone.id])] } };
  });
  if (modules.length === state.modules.length) return state;
  if (!gone) return { ...state, modules };
  const landings = stairLandingCells(gone);
  if (!landings.length) return { ...state, modules };
  // Current turn landings belong to the stair model. Only a legacy authored
  // landing needs the full scan for other modules sharing its support.
  if (!state.cells.some(c => landings.some(p => p.x === c.x && p.y === c.y && p.z === c.z)))
    return { ...state, modules };
  const keep = cellsInUse(modules);
  const kill = new Set(
    landings
      .map((p) => cellKey(p.x, p.y, p.z))
      .filter((k) => !keep.has(k)),
  );
  if (kill.size === 0) return { ...state, modules };
  const cells = state.cells.filter((c) => !kill.has(cellKey(c.x, c.y, c.z)));
  return { ...state, cells, modules };
}

/**
 * Put a **moved** piece back into the station: the copy replaces the piece that
 * shares its id where it already sits, so the module list keeps its order and
 * nothing else is rebuilt. The piece never left the document — while it is in the
 * air 移动 only stops *drawing* it — so a move is one replacement, and a
 * single `Ctrl+Z` puts the piece back where it came from.
 *
 * A **run** is not moved this way (`moveRebuilds`): a 楼梯 / 扶梯 owns document cells of
 * its own — a turning stair's half-landing floor, laid by `addEquipment` and taken back
 * out by `removeModule` — so it goes through `moveEquipment` instead. An exit's
 * floor pad is derived from the module's live footprint, so replacing it moves the pad.
 */
export function replaceEquipment(state: StationState, moved: Module): StationState {
  if (!state.modules.some((m) => m.id === moved.id)) return state;
  return { ...state, modules: state.modules.map((m) => (m.id === moved.id ? moved : m)) };
}

/**
 * Apply one confirmed 移动 to the document. A flat piece is a plain replacement
 * (`replaceEquipment`); a **run** — a 楼梯 or a 扶梯 — is **torn down and built again**,
 * because it owns cells the document holds rather than only the place it stands:
 *
 *  * a turning stair lays its half-landing floor as its own walkable node, and
 *    `removeModule` is what takes that block back out (or leaves it under a piece that
 *    still stands on it);
 *  * a stair or escalator carves the slab it climbs through, so the piece has to be in
 *    `modules` *before* the carve runs at its new cell, and out of it while it is not.
 *
 * So the pair a player would drive by hand — 删除 then 放 — is exactly what a move of a run
 * is, and it stays one commit: one `Ctrl+Z` restores the landing floor, the carve and the
 * piece in one step. What the run carved where it stood stays open, as it does on a delete;
 * a 方块 may be laid in it again once the run is no longer reserving it.
 *
 * A piece that had already left the document (an undo under a lift) is left alone.
 */
export function moveEquipment(state: StationState, moved: Module): StationState {
  const original = state.modules.find((m) => m.id === moved.id);
  if (!original) return state;
  if (moved.type === 'pillar' && original.type === 'pillar') {
    return { ...state, modules: state.modules.map(m => m.id === moved.id ? moved
      : (m.cfg as { pillarId?: string } | undefined)?.pillarId === moved.id
        ? { ...m, x: m.x + moved.x - original.x, y: m.y + moved.y - original.y, z: m.z + moved.z - original.z }
        : m) };
  }
  return moveRebuilds(moved) ? addEquipment(removeModule(state, moved.id), moved) : replaceEquipment(state, moved);
}

const idMaxCache = new WeakMap<readonly Module[], { len: number; maxSuffix: number }>();
let lastIdCache: { modules: readonly Module[]; len: number; maxSuffix: number } | null = null;

function numericSuffix(id: string): number {
  const dash = id.lastIndexOf('-');
  if (dash < 0 || dash === id.length - 1) return 0;
  let value = 0;
  for (let i = dash + 1; i < id.length; i++) {
    const d = id.charCodeAt(i) - 48;
    if (d < 0 || d > 9) return 0;
    value = value * 10 + d;
  }
  return value;
}

function maxNumericSuffix(modules: readonly Module[]): number {
  const cached = idMaxCache.get(modules);
  if (cached) {
    if (modules.length === cached.len) return cached.maxSuffix;
    if (modules.length > cached.len) {
      let maxSuffix = cached.maxSuffix;
      for (let i = cached.len; i < modules.length; i++) {
        const n = numericSuffix(modules[i].id);
        if (n > maxSuffix) maxSuffix = n;
      }
      cached.len = modules.length;
      cached.maxSuffix = maxSuffix;
      if (lastIdCache?.modules === modules) {
        lastIdCache.len = cached.len;
        lastIdCache.maxSuffix = maxSuffix;
      }
      return maxSuffix;
    }
  }
  if (lastIdCache && modules.length >= lastIdCache.len && modules.length - lastIdCache.len <= 64) {
    const prev = lastIdCache.modules;
    let samePrefix = true;
    for (let i = 0; i < lastIdCache.len; i++) {
      if (modules[i] !== prev[i]) { samePrefix = false; break; }
    }
    if (samePrefix) {
      let maxSuffix = lastIdCache.maxSuffix;
      for (let i = lastIdCache.len; i < modules.length; i++) {
        const n = numericSuffix(modules[i].id);
        if (n > maxSuffix) maxSuffix = n;
      }
      const entry = { len: modules.length, maxSuffix };
      idMaxCache.set(modules, entry);
      lastIdCache = { modules, len: entry.len, maxSuffix };
      return maxSuffix;
    }
  }
  let maxSuffix = 0;
  for (let i = 0; i < modules.length; i++) {
    const n = numericSuffix(modules[i].id);
    if (n > maxSuffix) maxSuffix = n;
  }
  const entry = { len: modules.length, maxSuffix };
  idMaxCache.set(modules, entry);
  lastIdCache = { modules, len: entry.len, maxSuffix };
  return maxSuffix;
}

registerDocumentCache((_cells, modules, _liveCells, liveModules) => {
  if (modules !== liveModules) {
    idMaxCache.delete(modules);
    if (lastIdCache?.modules === modules) lastIdCache = null;
  }
});

/** A free `${type}-n` id, so bulldozing then placing again never reuses one. */
export function nextModuleId(modules: readonly Module[], type: string): string {
  const n = Math.max(modules.length + 1, maxNumericSuffix(modules) + 1);
  return `${type}-${n}`;
}

/**
 * The default name for a freshly placed exit: the first free bare letter A ~ Z
 * (`A` / `B` / …) across all exit types (covered, uncovered, doorway, virtual)
 * and all city styles. A deleted exit frees its letter for reuse; once all 26
 * letters are taken the placeholder comes back.
 */
export function nextExitName(modules: readonly Module[], _city?: import('../../sim/cityStyles.ts').CityStyle): string {
  return nextExitLetter(modules) ?? msg('unnamed_exit');
}

/**
 * The bare first free letter A ~ Z, or `null` once all 26 are taken. All exit
 * types share this letter pool, and existing names with suffixes (`A口`, `E1口`)
 * or legacy `Exit A` prefixes still claim their letter.
 */
export function nextExitLetter(modules: readonly Module[]): string | null {
  const used = new Set<string>();
  for (const m of modules) {
    if (m.type !== 'exit') continue;
    const trimmed = m.cfg.name.trim();
    const match = /^exit\s+([a-z])/i.exec(trimmed);
    const letter = (match ? match[1] : trimmed.charAt(0)).toUpperCase();
    if (letter >= 'A' && letter <= 'Z') used.add(letter);
  }
  for (let i = 0; i < 26; i++) {
    const letter = String.fromCharCode(65 + i);
    if (!used.has(letter)) return letter;
  }
  return null;
}

/**
 * The rotation for a dragged fence (围栏) run: the panel follows the drag
 * direction like the 墙 tool (§5.2) — an east–west drag lays panels along +x
 * (rot 0), a north–south drag along +y (rot 1). Ties go east–west, matching
 * `straightLineCells` in the viewport. A single cell returns `null`, so the
 * caller keeps the R rotation.
 *
 * The span is read from the full extent of the cells, never from the press cell
 * against a sorted end: a run laid toward −x/−y would otherwise be compared with
 * itself and turn crosswise (the zig-zag bug).
 */
export function fenceRotForLine(cells: ReadonlyArray<readonly [number, number, number]>): number | null {
  if (cells.length < 2) return null;
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const c of cells) {
    if (c[0] < minX) minX = c[0];
    if (c[0] > maxX) maxX = c[0];
    if (c[1] < minY) minY = c[1];
    if (c[1] > maxY) maxY = c[1];
  }
  return maxX - minX >= maxY - minY ? 0 : 1;
}
import { tunnelFixtureVariant } from '../../sim/tunnel.ts'
