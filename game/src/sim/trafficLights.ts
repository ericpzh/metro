import { TRAFFIC_LIGHT_HEIGHT } from './constants.ts'

export const TRAFFIC_LIGHT_VARIANTS = [
  'pole',
  'arm-3',
  'arm-6',
  'arm-9',
  'arm-12',
  'pedestrian',
] as const

export type TrafficLightVariant = (typeof TRAFFIC_LIGHT_VARIANTS)[number]

export interface TrafficLightSpec {
  readonly variant: TrafficLightVariant
  readonly paletteId: string
  readonly role: 'vehicle' | 'pedestrian'
  /** Horizontal cantilever arm reach along local -X in metres (0 for straight poles). */
  readonly armLength: number
  /** Overall mast/pole height above floor in metres. */
  readonly height: number
  /** Elevation of the cantilever arm centreline above floor in metres (0 when armLength = 0). */
  readonly armZ: number
  /** Number of 3-lens horizontal vehicle heads mounted along the arm (0 for pedestrian). */
  readonly headCount: number
}

export const TRAFFIC_LIGHT_SPECS: Readonly<Record<TrafficLightVariant, TrafficLightSpec>> = {
  pole: {
    variant: 'pole',
    paletteId: 'traffic-light',
    role: 'vehicle',
    armLength: 0,
    height: TRAFFIC_LIGHT_HEIGHT,
    armZ: 0,
    headCount: 1,
  },
  'arm-3': {
    variant: 'arm-3',
    paletteId: 'traffic-light-arm-3',
    role: 'vehicle',
    armLength: 3,
    height: 6.3,
    armZ: 5.95,
    headCount: 1,
  },
  'arm-6': {
    variant: 'arm-6',
    paletteId: 'traffic-light-arm-6',
    role: 'vehicle',
    armLength: 6,
    height: 6.4,
    armZ: 6.05,
    headCount: 2,
  },
  'arm-9': {
    variant: 'arm-9',
    paletteId: 'traffic-light-arm-9',
    role: 'vehicle',
    armLength: 9,
    height: 6.6,
    armZ: 6.2,
    headCount: 3,
  },
  'arm-12': {
    variant: 'arm-12',
    paletteId: 'traffic-light-arm-12',
    role: 'vehicle',
    armLength: 12,
    height: 6.9,
    armZ: 6.45,
    headCount: 3,
  },
  pedestrian: {
    variant: 'pedestrian',
    paletteId: 'traffic-light-pedestrian',
    role: 'pedestrian',
    armLength: 0,
    height: 3.1,
    armZ: 0,
    headCount: 0,
  },
}

export function trafficLightVariant(value?: string): TrafficLightVariant {
  if (
    value === 'arm-3' ||
    value === 'arm-6' ||
    value === 'arm-9' ||
    value === 'arm-12' ||
    value === 'pedestrian'
  ) {
    return value
  }
  return 'pole'
}

export function trafficLightSpec(value?: string): TrafficLightSpec {
  return TRAFFIC_LIGHT_SPECS[trafficLightVariant(value)]
}

export function trafficLightPaletteId(value?: string): string {
  return trafficLightSpec(value).paletteId
}

export function trafficLightVariantFromPaletteId(id: string): TrafficLightVariant | undefined {
  if (id === 'traffic-light') return 'pole'
  if (!id.startsWith('traffic-light-')) return undefined
  const suffix = id.slice('traffic-light-'.length)
  return (TRAFFIC_LIGHT_VARIANTS as readonly string[]).includes(suffix)
    ? (suffix as TrafficLightVariant)
    : undefined
}

export function isTrafficLightType(type: string): boolean {
  return type === 'traffic-light' || type.startsWith('traffic-light-')
}

/**
 * Pick the Chinese GB 14886 cantilever outreach matching an arriving carriageway width
 * (3 m per lane, pole standing 0.5 m outside the curb): the arm spans past the outermost
 * target lane centreline without crossing into opposing lanes.
 */
export function roadApproachTrafficLightVariant(approachWidth: number): TrafficLightVariant {
  if (approachWidth <= 3.5) return 'arm-3'
  if (approachWidth <= 6.5) return 'arm-6'
  if (approachWidth <= 9.5) return 'arm-9'
  return 'arm-12'
}
