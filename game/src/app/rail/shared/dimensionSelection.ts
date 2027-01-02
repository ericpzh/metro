import { EXIT_WIDTHS, isWidthAdjustableExit } from '../../../sim/exits.ts'
import type { BuilderAttributeState } from '../../store/builderAttributes.ts'
import { isBenchType, isCounterType, isDoorType, isStairType } from '../../store/catalog.ts'
import { COUNTER_LENGTHS } from '../../../sim/counters.ts'
import { DOOR_HEIGHTS } from '../../../sim/doors.ts'
import { MIRROR_SPANS } from '../../../sim/mirrors.ts'
import { STAIR_WIDTHS } from '../../../sim/stairs.ts'
import { rampLengthsFor, rampLengthSpec } from '../../../sim/rampLengths.ts'
import { TRACK_RUN_LENGTHS } from '../../../sim/track.ts'
import { PILLAR_LENGTHS } from '../../../sim/structures.ts'
import { isOutdoorSurfacePalette } from '../../../sim/outdoorSurfaces.ts'
import { PARKING_GATE_WIDTHS } from '../../../sim/parkingLot.ts'
import { roadWidthTickIndex } from '../../../sim/roads.ts'

/** Read the selected size from builder state, never from translated labels. */
export function dimensionSelection(kind: string, type: string, s: BuilderAttributeState): { selected: number; count: number } | undefined {
  const choice = (value: unknown, values: readonly unknown[]) => ({ selected: Math.max(0, values.indexOf(value)), count: values.length })
  if (kind === 'width') {
    if (isWidthAdjustableExit(type)) return choice(s.exitWidth, EXIT_WIDTHS)
    if (type === 'road') return { selected: roadWidthTickIndex(s.roadWidth, s.roadDirection), count: 4 }
    if (type === 'parking-gate') return choice(s.parkingGateWidth, PARKING_GATE_WIDTHS)
    if (type === 'curtain-wall') return choice(s.curtainWidth, [1, 2, 3, 4])
    if (type === 'mirror') return choice(s.mirrorWidth, MIRROR_SPANS)
    if (type === 'escalator' || type === 'walkway') return choice(s.escalatorWidth, [1, 2, 3])
    if (isBenchType(type) && type !== 'bench-office-1') return choice(type.endsWith('-2'), [false, true])
    if (isDoorType(type)) return choice(s.doorWide, [false, true])
    if (isStairType(type)) return choice(s.stairWidth, STAIR_WIDTHS)
    return choice(s.roofWidth, [4, 8, 12])
  }
  if (kind === 'height') {
    if (type === 'curtain-wall') return choice(s.curtainHeight, [2, 3, 4])
    if (type === 'mirror') return choice(s.mirrorHeight, MIRROR_SPANS)
    if (type === 'stair-block') return choice(s.stairBlockHeight, [0.5, 1])
    if (isOutdoorSurfacePalette(type)) return choice(s.sidewalkFlat, [true, false])
    return choice(s.psdEndHeight, ['half', 'full'])
  }
  if (kind === 'length') {
    if (isDoorType(type)) return choice(s.doorHeight, DOOR_HEIGHTS)
    if (isCounterType(type)) return choice(s.counterLength, COUNTER_LENGTHS)
    if (type === 'walkway') return choice(s.walkwayLength, ['short', 'medium', 'long'])
    if (type.startsWith('hanger')) return choice(s.hangerLength, [4, 6, 8])
    if (type.startsWith('pillar')) return choice(s.pillarLength, PILLAR_LENGTHS)
    if (type === 'lift') return choice(s.liftInterval, [3, 4, 5, 6, 7])
    if (type === 'bridge') return choice(s.bridgeLength, TRACK_RUN_LENGTHS)
    // A 楼梯 and a 单层 扶梯 share the five-rung one-floor family; a 双层 扶梯
    // resolves the armed setting into its own 7–11 m family, so the marks show
    // the piece it will actually build.
    const span = type === 'escalator' || isStairType(type) ? s.escalatorSpan : 'single'
    const family = isStairType(type) ? 'stair' : 'escalator'
    const armed = span === 'triple' ? s.tripleRampLength : span === 'double' ? s.doubleRampLength : s.rampLength
    return choice(rampLengthSpec(armed, span, family).id, rampLengthsFor(span, family).map(v => v.id))
  }
  return undefined
}
