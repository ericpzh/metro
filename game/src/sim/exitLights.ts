import type { Module } from './types.ts'

export type ExitLightMount = 'wall' | 'floor'
export type ExitLightArrow = 'left' | 'right' | 'both'
export type ExitLightVariant =
  | 'wall-left'
  | 'wall-right'
  | 'wall-both'
  | 'floor-left'
  | 'floor-right'
  | 'floor-both'

export const EXIT_LIGHT_VARIANTS: readonly ExitLightVariant[] = [
  'wall-left',
  'wall-right',
  'wall-both',
  'floor-left',
  'floor-right',
  'floor-both',
]

export type ExitLightModule = Extract<Module, { type: 'exit-light' }>

/** Compact wall-mounted emergency exit sign dimensions (metres): slight 24 mm thickness. */
export const EXIT_LIGHT_WALL = {
  width: 0.36,
  height: 0.16,
  depth: 0.024,
  centerZ: 0.5,
} as const

/** Compact floor-embedded emergency exit indicator dimensions (metres): flushed to the ground. */
export const EXIT_LIGHT_FLOOR = {
  radius: 0.09,
  innerRadius: 0.072,
  height: 0.004,
} as const

export function exitLightVariantOf(cfg?: { variant?: string } | null): ExitLightVariant {
  const v = cfg?.variant
  return v === 'wall-left' ||
    v === 'wall-right' ||
    v === 'wall-both' ||
    v === 'floor-left' ||
    v === 'floor-right' ||
    v === 'floor-both'
    ? v
    : 'wall-left'
}

export function isWallExitLight(cfg?: { variant?: string } | null): boolean {
  return exitLightVariantOf(cfg).startsWith('wall-')
}

export function isFloorExitLight(cfg?: { variant?: string } | null): boolean {
  return exitLightVariantOf(cfg).startsWith('floor-')
}

export function exitLightArrow(cfg?: { variant?: string } | null): ExitLightArrow {
  const v = exitLightVariantOf(cfg)
  if (v.endsWith('-right')) return 'right'
  if (v.endsWith('-both')) return 'both'
  return 'left'
}

export function exitLightPaletteId(variant: ExitLightVariant): string {
  return `exit-light-${variant}`
}

export function parseExitLightPaletteId(id: string): ExitLightVariant | null {
  if (!id.startsWith('exit-light-')) return null
  const suffix = id.slice('exit-light-'.length)
  return EXIT_LIGHT_VARIANTS.includes(suffix as ExitLightVariant) ? (suffix as ExitLightVariant) : null
}
