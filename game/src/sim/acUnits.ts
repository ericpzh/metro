export const AC_UNIT_VARIANTS = ['standard', 'compact'] as const
export type AcUnitVariant = typeof AC_UNIT_VARIANTS[number]
export type AcUnitMount = 'floor' | 'wall'

/**
 * Shared physical dimensions (metres) for the compact split-system outdoor AC
 * condenser unit (小型空调风机), used identically by placement/collision rules,
 * Three.js geometry, and Unity exports.
 */
export const COMPACT_AC_GROUND = {
  width: 0.92,
  depth: 0.42,
  height: 0.66,
} as const

export const COMPACT_AC_WALL = {
  width: 0.94,
  depth: 0.44,
  bottom: 0.06,
  top: 0.94,
} as const

export function acUnitVariant(value?: string): AcUnitVariant {
  return value === 'compact' ? 'compact' : 'standard'
}

export function acUnitPaletteId(variant?: string): string {
  return acUnitVariant(variant) === 'compact' ? 'ac-unit-compact' : 'ac-unit'
}

export function isCompactAcUnit(cfg?: { variant?: string } | null): boolean {
  return !!cfg && cfg.variant === 'compact'
}

export function isWallAcUnit(cfg?: { variant?: string; mount?: string } | null): boolean {
  return !!cfg && cfg.variant === 'compact' && cfg.mount === 'wall'
}

/** Palette id that adapts automatically between floor-standing and wall-hung placement. */
export function isDualSurfaceAcPalette(id: string): boolean {
  return id === 'ac-unit-compact'
}
