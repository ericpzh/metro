import type { Module } from './types.ts'
import { OUTDOOR_SURFACE_FLAT_HEIGHT, OUTDOOR_SURFACE_HEIGHT } from './constants.ts'
import { registerDocumentCache } from './documentCaches.ts'
import { msg } from './i18n.ts'

/**
 * Urban sidewalk paving variants (`type: 'sidewalk'`). `'standard'` is the original
 * 4-row cool-grey running bond (palette id `'sidewalk'`, omitted in `cfg`) so every
 * existing save and demo resolves identically without migration.
 */
export const SIDEWALK_SPECS = {
  standard: { label: msg('sidewalk_standard'), previewColour: 0x9fb0c0 },
  granite: { label: msg('sidewalk_granite'), previewColour: 0xc8d0d6 },
  slate: { label: msg('sidewalk_slate'), previewColour: 0x6c7580 },
  'warm-stone': { label: msg('sidewalk_warm_stone'), previewColour: 0xd4c29c },
  'red-brick': { label: msg('sidewalk_red_brick'), previewColour: 0xc4725a },
  'rose-granite': { label: msg('sidewalk_rose_granite'), previewColour: 0xcfa8a2 },
  basketweave: { label: msg('sidewalk_basketweave'), previewColour: 0xc0b8a8 },
  cobble: { label: msg('sidewalk_cobble'), previewColour: 0xa09990 },
  checker: { label: msg('sidewalk_checker'), previewColour: 0xa8b0b8 },
  stripe: { label: msg('sidewalk_stripe'), previewColour: 0x9ea7b0 },
} as const

export type SidewalkVariant = keyof typeof SIDEWALK_SPECS

export const SIDEWALK_VARIANTS = Object.keys(SIDEWALK_SPECS) as SidewalkVariant[]

/** Unspecified or unknown variants resolve to the original cool-grey running bond. */
export function sidewalkVariant(value?: string): SidewalkVariant {
  return value && Object.hasOwn(SIDEWALK_SPECS, value) ? (value as SidewalkVariant) : 'standard'
}

export function sidewalkSpec(value?: string) {
  return SIDEWALK_SPECS[sidewalkVariant(value)]
}

/** Palette id for one sidewalk variant: `'standard'` retains the legacy `'sidewalk'` id. */
export function sidewalkPaletteId(variant?: string): string {
  const v = sidewalkVariant(variant)
  return v === 'standard' ? 'sidewalk' : `sidewalk-${v}`
}

/** Resolve a palette id (`'sidewalk'` or `'sidewalk-*'`) to its canonical variant. */
export function sidewalkVariantFromPaletteId(id: string): SidewalkVariant {
  return id.startsWith('sidewalk-') ? sidewalkVariant(id.slice('sidewalk-'.length)) : 'standard'
}

/** True for the sidewalk family's bare type or any of its palette ids. */
export function isSidewalkType(id: string): boolean {
  return id === 'sidewalk' || (id.startsWith('sidewalk-') && Object.hasOwn(SIDEWALK_SPECS, id.slice('sidewalk-'.length)))
}

/**
 * Urban lawn / turf variants (`type: 'lawn'`). `'standard'` is the original
 * warm park-green turf (palette id `'lawn'`, omitted in `cfg`) so every
 * existing save and demo resolves identically without migration.
 */
export const LAWN_SPECS = {
  standard: { label: msg('lawn_standard'), previewColour: 0x6b9343 },
  striped: { label: msg('lawn_striped'), previewColour: 0x5c963d },
  clover: { label: msg('lawn_clover'), previewColour: 0x3e7438 },
  meadow: { label: msg('lawn_meadow'), previewColour: 0x749f46 },
  dry: { label: msg('lawn_dry'), previewColour: 0x999249 },
  'stepping-stone': { label: msg('lawn_stepping_stone'), previewColour: 0x8ea36d },
  'grass-paver': { label: msg('lawn_grass_paver'), previewColour: 0x8fa07c },
} as const

export type LawnVariant = keyof typeof LAWN_SPECS

export const LAWN_VARIANTS = Object.keys(LAWN_SPECS) as LawnVariant[]

/** Unspecified or unknown variants resolve to the classic park-green turf. */
export function lawnVariant(value?: string): LawnVariant {
  return value && Object.hasOwn(LAWN_SPECS, value) ? (value as LawnVariant) : 'standard'
}

export function lawnSpec(value?: string) {
  return LAWN_SPECS[lawnVariant(value)]
}

/** Palette id for one lawn variant: `'standard'` retains the legacy `'lawn'` id. */
export function lawnPaletteId(variant?: string): string {
  const v = lawnVariant(variant)
  return v === 'standard' ? 'lawn' : `lawn-${v}`
}

/** Resolve a palette id (`'lawn'` or `'lawn-*'`) to its canonical variant. */
export function lawnVariantFromPaletteId(id: string): LawnVariant {
  return id.startsWith('lawn-') ? lawnVariant(id.slice('lawn-'.length)) : 'standard'
}

/** True for the lawn family's bare type or any of its palette ids. */
export function isLawnType(id: string): boolean {
  return id === 'lawn' || (id.startsWith('lawn-') && Object.hasOwn(LAWN_SPECS, id.slice('lawn-'.length)))
}

/** True for any placed outdoor surface module (`sidewalk` or `lawn`). */
export const isOutdoorSurface = (m: { type: string }): boolean => m.type === 'sidewalk' || m.type === 'lawn'

/** True for any palette id that paints an outdoor surface (`sidewalk`, `sidewalk-*`, `lawn`, or `lawn-*`). */
export const isOutdoorSurfacePalette = (id: string): boolean => isLawnType(id) || isSidewalkType(id)

/** Base module type (`'sidewalk' | 'lawn'`) for an outdoor surface palette id. */
export const outdoorSurfaceTypeOf = (id: string): 'sidewalk' | 'lawn' => (isLawnType(id) ? 'lawn' : 'sidewalk')

/** True when an outdoor surface tile (`sidewalk` or `lawn`) is laid flush/material-like (no extra curb thickness or lift). */
export function isFlatOutdoorSurface(m: { type: string; cfg?: unknown } | null | undefined): boolean {
  return Boolean(m && isOutdoorSurface(m) && (m.cfg as { flat?: boolean } | undefined)?.flat === true)
}

/** Compatibility alias for `isFlatOutdoorSurface`. */
export const isFlatSidewalk = isFlatOutdoorSurface

/** Drawn/collision height above the floor block for an outdoor surface tile. */
export function outdoorSurfaceHeightOf(m: { type: string; cfg?: unknown } | null | undefined): number {
  return isFlatOutdoorSurface(m) ? OUTDOOR_SURFACE_FLAT_HEIGHT : OUTDOOR_SURFACE_HEIGHT
}

/** True when two outdoor surface tiles represent the exact same finish (no-op rather than replacement). */
export function sameOutdoorSurface(a: Pick<Module, 'type' | 'cfg'>, b: Pick<Module, 'type' | 'cfg'>): boolean {
  if (a.type !== b.type) return false
  if (a.type === 'sidewalk') {
    const av = sidewalkVariant((a.cfg as { variant?: string } | undefined)?.variant)
    const bv = sidewalkVariant((b.cfg as { variant?: string } | undefined)?.variant)
    return av === bv && isFlatOutdoorSurface(a) === isFlatOutdoorSurface(b)
  }
  if (a.type === 'lawn') {
    const av = lawnVariant((a.cfg as { variant?: string } | undefined)?.variant)
    const bv = lawnVariant((b.cfg as { variant?: string } | undefined)?.variant)
    return av === bv && isFlatOutdoorSurface(a) === isFlatOutdoorSurface(b)
  }
  return true
}

export const surfaceKey = (x: number, y: number, z: number): string => `${x},${y},${z}`

const cache = new WeakMap<readonly Module[], { tiles: Map<string, Module>; roads: Extract<Module, { type: 'road' }>[]; glass: Extract<Module, { type: 'glass' }>[] }>()
/** §4.3: the immutable document owns one support/occupancy lookup for the whole gesture. */
export function outdoorSurfaceIndex(modules: readonly Module[]) {
  let index = cache.get(modules)
  if (!index) {
    index = { tiles: new Map(), roads: [], glass: [] }
    for (const mod of modules) {
      if (isOutdoorSurface(mod)) index.tiles.set(surfaceKey(mod.x, mod.y, mod.z), mod)
      if (mod.type === 'road') index.roads.push(mod)
      if (mod.type === 'glass') index.glass.push(mod)
    }
    cache.set(modules, index)
  }
  return index
}

registerDocumentCache((_cells, modules, _liveCells, liveModules) => {
  if (modules !== liveModules) cache.delete(modules)
})
