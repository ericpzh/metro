/** Local metre envelopes, measured from the first occupied cell. Order is the Landscape submenu. */
export const BUILDINGS = {
  short: { w: 24, d: 18, h: 20 },
  tall: { w: 27, d: 25, h: 45 },
  village: { w: 8, d: 11, h: 14 },
  apartments: { w: 36, d: 14, h: 25 },
  residence: { w: 24, d: 21, h: 68 },
  qilou: { w: 12, d: 16, h: 14 },
  store: { w: 9, d: 10, h: 5 },
  shopfront: { w: 14, d: 12, h: 9 },
  mall: { w: 44, d: 32, h: 23 },
  office: { w: 30, d: 28, h: 96 },
} as const

export type BuildingVariant = keyof typeof BUILDINGS
export const BUILDING_VARIANTS = Object.keys(BUILDINGS) as BuildingVariant[]

export function isBuildingVariant(value: string): value is BuildingVariant {
  return Object.hasOwn(BUILDINGS, value)
}
