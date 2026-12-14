import { STREET_LAMP_HEIGHT } from './constants.ts'

export interface StreetLampSpec {
  readonly paletteId: 'street-lamp'
  /** Horizontal cantilever outreach along local -Y, in metres. */
  readonly armReach: number
  /** Overall mast height above floor in metres (including luminaire tip). */
  readonly height: number
  /** Elevation of the luminaire optical diffuser face above floor in metres. */
  readonly luminaireZ: number
}

/**
 * Simple Chinese / Guangzhou municipal single-arm LED street lamp (市政单臂路灯, CJJ 45):
 * clean matte-white tapered galvanized steel pole, bolted base flange with stiffeners,
 * lower maintenance hatch, braced upward-angled arm, and flat dark cast-aluminum LED head.
 */
export const STREET_LAMP_SPEC: StreetLampSpec = {
  paletteId: 'street-lamp',
  armReach: 1.95,
  height: STREET_LAMP_HEIGHT,
  luminaireZ: 6.92,
}

export function isStreetLampType(type: string): boolean {
  return type === 'street-lamp'
}
