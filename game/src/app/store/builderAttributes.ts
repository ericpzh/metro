import { EXIT_WIDTHS, isWidthAdjustableExit } from '../../sim/exits.ts'
// Shared builder capabilities for module transforms and variants. The rail and
// keyboard read this same ordered list, so controls, icons and shortcuts agree.
import { msg } from '../../sim/i18n.ts'
import { sizeScaleLabel } from '../../sim/scaleLabels.ts'
import { counterLengthLabel } from '../../sim/counters.ts'
import { gateModeLabel } from '../../sim/gates.ts'
import { exitLightArrowLabel } from '../../sim/exitLights.ts'
import { doorHeightLabel } from '../../sim/doors.ts'
import { mirrorHeightLabel, mirrorWidthLabel } from '../../sim/mirrors.ts'
import { escalatorWidthLabel } from '../../sim/escalators.ts'
import { rampLengthLabel } from '../../sim/rampLengths.ts'
import { walkwayLengthLabel } from '../../sim/walkways.ts'
import { liftIntervalLabel, liftSizeLabel } from '../../sim/lifts.ts'
import { stairWidthLabel } from '../../sim/stairs.ts'
import { pillarLengthLabel, roofBayVariant, roofWidthLabel } from '../../sim/structures.ts'
import { tactileColourCss, tactileColourLabel } from '../../sim/floorDecor.ts'
import { isOutdoorSurfacePalette } from '../../sim/outdoorSurfaces.ts'
import { forestDensityLabel, isForestBrushPalette } from '../../sim/forestBrush.ts'
import { roadsideLabel, roadWidthTickIndex } from '../../sim/roads.ts'
import {
  isParkingLotType,
  parkingArrangementFromPaletteId,
  parkingArrangementSpec,
  parkingGateWidthLabel,
  parkingVehicleDensityLabel,
} from '../../sim/parkingLot.ts'
import { trackRunLengthLabel } from '../../sim/track.ts'
import type { AppState } from './Store.ts'
import {
  isBenchType,
  isCalligraphyType,
  isCounterType,
  isDoorType,
  isGateType,
  isRotatableType,
  isStairType,
} from './catalog.ts'

export type BuilderAttributeKind = 'rotation' | 'position' | 'width' | 'size' | 'length' | 'height' | 'direction' | 'span' | 'style'
export interface BuilderAttribute {
  kind: BuilderAttributeKind
  label: string
  shortcut: 'R' | 'Tab' | 'Shift+Tab' | undefined
  activate: () => void
  transform?: boolean
  visual?: 'grid-position' | 'roof-snap' | 'slab-thickness' | 'calligraphy-axis' | 'stair-lift' | 'lift-style' | 'balustrade-style' | 'forest-density' | 'road-fixtures' | 'road-roadside' | 'parking-lines' | 'parking-density' | 'parking-gate-open'
  /** Optional colour swatch rendered by `Block` instead of a generic style icon. */
  tone?: string
}

// Dimensions lead, followed by travel/orientation and material. This is the
// common priority used for row order and for Tab / Shift+Tab assignment.
const ATTRIBUTE_PRIORITY: Record<Exclude<BuilderAttributeKind, 'rotation'>, number> = {
  width: 10,
  size: 15,
  length: 20,
  span: 25,
  height: 30,
  direction: 40,
  position: 45,
  style: 50,
}

function variant(kind: Exclude<BuilderAttributeKind, 'rotation'>, label: string, activate: () => void): BuilderAttribute {
  return { kind, label, shortcut: undefined, activate }
}

const BUILDER_STATE_KEYS = [
  'moduleRot',
  'rotateModule',
  'moduleAlign',
  'toggleModuleAlign',
  'moduleSpanAlign',
  'toggleModuleSpanAlign',
  'lineSpacing',
  'setLineSpacing',
  'cycleLineSpacing',
  'roadWidth',
  'cycleRoadWidth',
  'roadDirection',
  'toggleRoadDirection',
  'roadAutoFixtures',
  'toggleRoadAutoFixtures',
  'roadRoadside',
  'cycleRoadRoadside',
  'parkingLines',
  'toggleParkingLines',
  'parkingVehicleDensity',
  'cycleParkingVehicleDensity',
  'parkingGateWidth',
  'cycleParkingGateWidth',
  'parkingGateOpen',
  'toggleParkingGateOpen',
  'exitWidth',
  'cycleExitWidth',
  'curtainWidth',
  'cycleCurtainWidth',
  'curtainHeight',
  'cycleCurtainHeight',
  'mirrorWidth',
  'cycleMirrorWidth',
  'mirrorHeight',
  'cycleMirrorHeight',
  'escalatorWidth',
  'balustradeStyle',
  'cycleBalustradeStyle',
  'cycleEscalatorWidth',
  'escalatorSpan',
  'tripleRampLength',
  'doubleRampLength',
  'rampLength',
  'cycleRampLength',
  'cycleEscalatorSpan',
  'escalatorDir',
  'cycleEscalatorDir',
  'walkwayLength',
  'cycleWalkwayLength',
  'counterLength',
  'cycleCounterLength',
  'hangerLength',
  'cycleHangerLength',
  'pillarLength',
  'cyclePillarLength',
  'lightPosition',
  'cycleLightPosition',
  'cycleBenchWidth',
  'stairBlockHeight',
  'stairWidth',
  'stairLift',
  'cycleStairLift',
  'setStairBlockHeight',
  'cycleStairWidth',
  'doorWide',
  'toggleDoorWidth',
  'doorHeight',
  'cycleDoorHeight',
  'roofWidth',
  'cycleRoofWidth',
  'roofPlateSnap',
  'cycleRoofPlateSnap',
  'liftSize',
  'cycleLiftSize',
  'liftInterval',
  'cycleLiftInterval',
  'liftStyle',
  'cycleLiftStyle',
  'psdEndHeight',
  'cyclePsdEndHeight',
  'gateDoor',
  'cycleGateDoor',
  'gateDir',
  'cycleGateDir',
  'exitLightArrow',
  'cycleExitLightArrow',
  'tactileColour',
  'cycleTactileColour',
  'sidewalkFlat',
  'toggleSidewalkFlat',
  'forestDensity',
  'cycleForestDensity',
  'bridgeLength',
  'cycleBridgeLength',
  'calligraphyAxis',
  'toggleCalligraphyAxis',
] as const
export type BuilderAttributeState = Pick<AppState, typeof BUILDER_STATE_KEYS[number]>

/** Small control snapshot: no station document, history, graph or live buffers. */
export function builderAttributeState(state: AppState): BuilderAttributeState {
  return Object.fromEntries(BUILDER_STATE_KEYS.map(key=>[key,state[key]])) as BuilderAttributeState
}

/** Capabilities exposed by the armed module, in the shared priority order. */
export function moduleBuilderAttributes(type: string, s: BuilderAttributeState): BuilderAttribute[] {
  const attrs: BuilderAttribute[] = []
  if (isRotatableType(type) && !type.startsWith('pillar-slim')) {
    attrs.push({
      kind: 'rotation',
      label: type==='road'?msg('road_reverse'):msg('rotate_value', type === 'light-rectangular' ? (s.moduleRot % 2) * 90 : ((4 - s.moduleRot) % 4) * 90),
      shortcut: 'R',
      activate: s.rotateModule,
    })
  }
  if (type.startsWith('pillar-slim')) attrs.push({ kind: 'position', label: msg('position_value_9', s.moduleRot + 1), shortcut: 'R', activate: s.rotateModule, transform: true, visual: 'grid-position' })

  if (type === 'road') {
    attrs.push(variant('width', sizeScaleLabel('width', roadWidthTickIndex(s.roadWidth, s.roadDirection), 4), s.cycleRoadWidth))
    attrs.push(variant('direction', msg(s.roadDirection === 'one-way' ? 'road_one_way' : 'road_two_way'), s.toggleRoadDirection))
    attrs.push({
      ...variant('style', msg(s.roadAutoFixtures ? 'road_auto_fixtures_on' : 'road_auto_fixtures_off'), s.toggleRoadAutoFixtures),
      visual: 'road-fixtures',
    })
    attrs.push({
      ...variant('style', roadsideLabel(s.roadRoadside), s.cycleRoadRoadside),
      visual: 'road-roadside',
    })
  }
  if (isParkingLotType(type)) {
    const arr = parkingArrangementFromPaletteId(type)
    if (parkingArrangementSpec(arr).supportsLines) {
      attrs.push({
        ...variant('style', msg(s.parkingLines ? 'parking_lines_on' : 'parking_lines_off'), s.toggleParkingLines),
        visual: 'parking-lines',
      })
    }
    attrs.push({
      ...variant('style', parkingVehicleDensityLabel(s.parkingVehicleDensity), s.cycleParkingVehicleDensity),
      visual: 'parking-density',
    })
  }
  if (type === 'parking-gate') {
    attrs.push(variant('width', parkingGateWidthLabel(s.parkingGateWidth), s.cycleParkingGateWidth))
    attrs.push({
      ...variant('style', msg(s.parkingGateOpen ? 'parking_gate_open' : 'parking_gate_closed'), s.toggleParkingGateOpen),
      visual: 'parking-gate-open',
    })
  }
  if (isWidthAdjustableExit(type)) {
    const selected = EXIT_WIDTHS.findIndex(width => width === s.exitWidth)
    attrs.push(variant('width', sizeScaleLabel('width', Math.max(0, selected), EXIT_WIDTHS.length), s.cycleExitWidth))
  }
  if (type === 'curtain-wall') {
    attrs.push(variant('width', sizeScaleLabel('width', s.curtainWidth - 1, 4), s.cycleCurtainWidth))
    attrs.push(variant('height', sizeScaleLabel('height', s.curtainHeight - 2, 3), s.cycleCurtainHeight))
  }
  if (type === 'mirror') {
    attrs.push(variant('width', mirrorWidthLabel(s.mirrorWidth), s.cycleMirrorWidth))
    attrs.push(variant('height', mirrorHeightLabel(s.mirrorHeight), s.cycleMirrorHeight))
  }
  if (type === 'escalator' || type === 'walkway') {
    attrs.push({ ...variant('style', msg(s.balustradeStyle), s.cycleBalustradeStyle), visual: 'balustrade-style' })
  }
  if (type === 'escalator') {
    attrs.push(variant('width', escalatorWidthLabel(s.escalatorWidth), s.cycleEscalatorWidth))
    attrs.push(variant('length', rampLengthLabel(s.escalatorSpan === 'triple' ? s.tripleRampLength : s.escalatorSpan === 'double' ? s.doubleRampLength : s.rampLength, s.escalatorSpan), s.cycleRampLength))
    attrs.push(variant('span', msg(s.escalatorSpan === 'triple' ? 'triple_storey' : s.escalatorSpan === 'double' ? 'double_storey' : 'single_storey'), s.cycleEscalatorSpan))
    attrs.push(variant('direction', msg(s.escalatorDir), s.cycleEscalatorDir))
  }
  // The 自动步道 is the escalator's level twin: it shares the 窄/中/宽 width and
  // the up/down direction tabs, and carries its own three-length cycle beside them.
  if (type === 'walkway') {
    attrs.push(variant('width', escalatorWidthLabel(s.escalatorWidth), s.cycleEscalatorWidth))
    attrs.push(variant('length', walkwayLengthLabel(s.walkwayLength), s.cycleWalkwayLength))
    attrs.push(variant('direction', msg(s.escalatorDir), s.cycleEscalatorDir))
  }
  if (type === 'hanger-roof' || type === 'hanger-post') attrs.push(variant('length', msg(s.hangerLength === 4 ? 'short' : s.hangerLength === 6 ? 'medium' : 'long'), s.cycleHangerLength))
  if (type.startsWith('pillar')) attrs.push(variant('length', pillarLengthLabel(s.pillarLength), s.cyclePillarLength))
  if (type === 'light-rectangular') attrs.push({ kind: 'position', label: msg('position_value_9', s.lightPosition + 1), shortcut: undefined, activate: s.cycleLightPosition, visual: 'grid-position' })
  if (isCounterType(type)) attrs.push(variant('length', counterLengthLabel(s.counterLength), s.cycleCounterLength))
  if (isBenchType(type) && type !== 'bench-office-1') attrs.push(variant('width', sizeScaleLabel('width', type.endsWith('-2') ? 1 : 0, 2), s.cycleBenchWidth))
  if (isStairType(type)) {
    attrs.push(variant(
      type === 'stair-block' ? 'height' : 'width',
      type === 'stair-block' ? msg(s.stairBlockHeight === 1 ? 'tall' : 'low') : stairWidthLabel(s.stairWidth),
      type === 'stair-block' ? () => s.setStairBlockHeight(s.stairBlockHeight === 1 ? 0.5 : 1) : s.cycleStairWidth,
    ))
    // Every staircase but the 1 × 1 楼梯块 climbs a chosen run length: a straight
    // stair in one flight, a turning stair in two with its platform at half the
    // rise. The 楼梯 shares the 扶梯's one-floor family through 超长 6 m. A 楼梯块
    // is a single stepped block with no run at all.
    if (type !== 'stair-block') attrs.push(variant('length', rampLengthLabel(s.escalatorSpan === 'triple' ? s.tripleRampLength : s.escalatorSpan === 'double' ? s.doubleRampLength : s.rampLength, s.escalatorSpan, 'stair'), s.cycleRampLength))
  }
  if (isStairType(type) && type !== 'stair-block') {
    attrs.push(variant('span', msg(s.escalatorSpan === 'triple' ? 'triple_storey' : s.escalatorSpan === 'double' ? 'double_storey' : 'single_storey'), s.cycleEscalatorSpan))
    attrs.push({
      ...variant('style', msg(s.stairLift === 'left' ? 'stair_lift_left' : s.stairLift === 'right' ? 'stair_lift_right' : 'stair_lift_none'), s.cycleStairLift),
      visual: 'stair-lift',
    })
  }
  if (isDoorType(type)) {
    attrs.push(variant('width', sizeScaleLabel('width', s.doorWide ? 1 : 0, 2), s.toggleDoorWidth))
    attrs.push(variant('length', doorHeightLabel(s.doorHeight), s.cycleDoorHeight))
  }
  if (roofBayVariant(type)) attrs.push(variant('width', roofWidthLabel(s.roofWidth), s.cycleRoofWidth))
  if (type === 'roof') attrs.push({ ...variant('position', msg(s.roofPlateSnap === 'lower' ? 'roof_snap_lower' : 'roof_snap_upper'), s.cycleRoofPlateSnap), visual: 'roof-snap' })
  if (type === 'lift') {
    // 大 / 小 is the plan footprint, not the rise: the 小 lift is the 2 × 2 shaft
    // the game has always built, the 大 one spans 3 × 3. It leads the row, then
    // the shaft's 层高 and its finish.
    attrs.push(variant('size', liftSizeLabel(s.liftSize), s.cycleLiftSize))
    // The interval is named 超短 / 短 / 中 / 长 / 超长 only: the exact metres a
    // piece spans belong to the mark, not a suffix the player has to parse.
    attrs.push(variant('length', liftIntervalLabel(s.liftInterval), s.cycleLiftInterval))
    attrs.push({ ...variant('style', msg(s.liftStyle), s.cycleLiftStyle), visual: 'lift-style' })
  }
  if (type === 'psd-end') attrs.push(variant('height', msg(s.psdEndHeight === 'half' ? 'half_height' : 'full_height'), s.cyclePsdEndHeight))
  if (isGateType(type)) {
    attrs.push(variant('direction', gateModeLabel(s.gateDir), s.cycleGateDir))
    attrs.push(variant('style', msg(s.gateDoor === 'lane' ? 'doors' : 'fence'), s.cycleGateDoor))
  }
  if (type === 'exit-light-wall' || type === 'exit-light-floor') {
    attrs.push(variant('direction', exitLightArrowLabel(s.exitLightArrow), s.cycleExitLightArrow))
  }
  if (type === 'tactile' || type.startsWith('tactile-')) {
    attrs.push({ ...variant('style', tactileColourLabel(s.tactileColour), s.cycleTactileColour), tone: tactileColourCss(s.tactileColour) })
  }
  if (isOutdoorSurfacePalette(type)) {
    attrs.push({ ...variant('height', msg(s.sidewalkFlat ? 'sidewalk_flat' : 'sidewalk_raised'), s.toggleSidewalkFlat), visual: 'slab-thickness' })
  }
  if (isForestBrushPalette(type)) {
    attrs.push({ ...variant('style', forestDensityLabel(s.forestDensity), s.cycleForestDensity), visual: 'forest-density' })
  }
  if (type === 'bridge') attrs.push(variant('length', trackRunLengthLabel(s.bridgeLength), s.cycleBridgeLength))
  if (isCalligraphyType(type)) {
    attrs.push({
      ...variant('direction', msg(s.calligraphyAxis === 'v' ? 'vertical' : 'horizontal'), s.toggleCalligraphyAxis),
      visual: 'calligraphy-axis',
    })
  }

  const variants = attrs.filter((a) => a.kind !== 'rotation' && !a.transform)
    .sort((a, b) => ATTRIBUTE_PRIORITY[a.kind as keyof typeof ATTRIBUTE_PRIORITY] - ATTRIBUTE_PRIORITY[b.kind as keyof typeof ATTRIBUTE_PRIORITY])
  variants.forEach((a, i) => { a.shortcut = i === 0 ? 'Tab' : i === 1 ? 'Shift+Tab' : undefined })
  return [...attrs.filter((a) => a.kind === 'rotation' || a.transform), ...variants]
}

/** Fire the framework-owned module shortcut. Returns false when no attribute owns it. */
export function activateModuleBuilderShortcut(type: string, s: AppState, key: 'R' | 'Tab' | 'Shift+Tab'): boolean {
  const attr = moduleBuilderAttributes(type, s).find((a) => a.shortcut === key)
  if (!attr) return false
  attr.activate()
  return true
}
