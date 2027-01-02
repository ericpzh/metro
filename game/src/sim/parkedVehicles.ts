import { msg } from './i18n.ts'
import { normalizeCityStyle, type CityStyle } from './cityStyles.ts'
import { ROAD_BIKE_SPEED, ROAD_CAR_SPEED, ROAD_HEAVY_SPEED, ROAD_MOPED_SPEED } from './constants.ts'

export const PARKED_VEHICLES = [
  { variant: 'sedan', w: 5, d: 2, height: 1.5, label: msg('parked_sedan') },
  { variant: 'sedan-red', w: 5, d: 2, height: 1.5, label: msg('parked_sedan_red') },
  { variant: 'suv', w: 5, d: 2, height: 1.75, label: msg('parked_suv') },
  { variant: 'suv-blue', w: 5, d: 2, height: 1.75, label: msg('parked_suv_blue') },
  { variant: 'taxi', w: 5, d: 2, height: 1.7, label: msg('parked_taxi') },
  { variant: 'taxi-yellow', w: 5, d: 2, height: 1.7, label: msg('parked_taxi_yellow') },
  { variant: 'mpv', w: 5, d: 2, height: 1.85, label: msg('parked_mpv') },
  { variant: 'mpv-black', w: 5, d: 2, height: 1.85, label: msg('parked_mpv_black') },
  { variant: 'offroad', w: 5, d: 2, height: 2.1, label: msg('parked_offroad') },
  { variant: 'offroad-green', w: 5, d: 2, height: 2.1, label: msg('parked_offroad_green') },
  { variant: 'minivan', w: 5, d: 2, height: 2.25, label: msg('parked_minivan') },
  { variant: 'minivan-blue', w: 5, d: 2, height: 2.25, label: msg('parked_minivan_blue') },
  { variant: 'bus-orange', w: 11, d: 3, height: 3.4, label: msg('parked_bus_orange') },
  { variant: 'bus-mosaic', w: 11, d: 3, height: 3.4, label: msg('parked_bus_mosaic') },
  { variant: 'bus-red', w: 11, d: 3, height: 3.4, label: msg('parked_bus_red') },
  { variant: 'box-truck', w: 6, d: 3, height: 3.2, label: msg('parked_box_truck') },
  { variant: 'box-truck-orange', w: 6, d: 3, height: 3.2, label: msg('parked_box_truck_orange') },
  { variant: 'flatbed', w: 6, d: 3, height: 2.5, label: msg('parked_flatbed') },
  { variant: 'flatbed-blue', w: 6, d: 3, height: 2.5, label: msg('parked_flatbed_blue') },
  { variant: 'mixer', w: 9, d: 3, height: 4, label: msg('parked_mixer') },
  { variant: 'moped', w: 2, d: 1, height: 1.52, label: msg('parked_moped') },
  { variant: 'moped-yellow', w: 2, d: 1, height: 1.52, label: msg('parked_moped_yellow') },
  { variant: 'moped-rider', w: 2, d: 1, height: 1.9, label: msg('parked_moped_rider') },
  { variant: 'moped-mint-rider', w: 2, d: 1, height: 1.9, label: msg('parked_moped_mint_rider') },
  { variant: 'moped-yellow-rider', w: 2, d: 1, height: 1.9, label: msg('parked_moped_yellow_rider') },
  { variant: 'bicycle', w: 2, d: 1, height: 1.2, label: msg('parked_bicycle') },
  { variant: 'bicycle-red', w: 2, d: 1, height: 1.2, label: msg('parked_bicycle_red') },
  { variant: 'bicycle-rider', w: 2, d: 1, height: 1.9, label: msg('parked_bicycle_rider') },
  { variant: 'bicycle-yellow-rider', w: 2, d: 1, height: 1.9, label: msg('parked_bicycle_yellow_rider') },
  { variant: 'bicycle-red-rider', w: 2, d: 1, height: 1.9, label: msg('parked_bicycle_red_rider') },
] as const

export type ParkedVariant = typeof PARKED_VEHICLES[number]['variant']
export type BusLiveryVariant = 'bus-orange' | 'bus-red' | 'bus-mosaic'
export type PlateStyle = 'ev-small' | 'phev-small' | 'gas-small' | 'ev-large' | 'gas-large'

export interface MovingTrafficSpec {
  readonly variant: ParkedVariant
  readonly kind: 'car' | 'bus' | 'scooter'
  readonly size: number
  readonly speed: number
  readonly heavy: boolean
}

/**
 * All 26 Blender street-fleet variants active in moving road traffic, with measured
 * bumper-to-bumper lengths (+0.04–0.05 m margin) and realistic urban cruise speeds.
 */
export const MOVING_TRAFFIC_SPECS: readonly MovingTrafficSpec[] = [
  // Passenger cars (12)
  { variant: 'sedan',              kind: 'car',     size: 5.00,  speed: ROAD_CAR_SPEED,   heavy: false },
  { variant: 'sedan-red',          kind: 'car',     size: 5.00,  speed: ROAD_CAR_SPEED,   heavy: false },
  { variant: 'suv',                kind: 'car',     size: 5.00,  speed: ROAD_CAR_SPEED,   heavy: false },
  { variant: 'suv-blue',           kind: 'car',     size: 5.00,  speed: ROAD_CAR_SPEED,   heavy: false },
  { variant: 'taxi',               kind: 'car',     size: 4.95,  speed: ROAD_CAR_SPEED,   heavy: false },
  { variant: 'taxi-yellow',        kind: 'car',     size: 4.95,  speed: ROAD_CAR_SPEED,   heavy: false },
  { variant: 'mpv',                kind: 'car',     size: 5.00,  speed: ROAD_CAR_SPEED,   heavy: false },
  { variant: 'mpv-black',          kind: 'car',     size: 5.00,  speed: ROAD_CAR_SPEED,   heavy: false },
  { variant: 'offroad',            kind: 'car',     size: 4.95,  speed: ROAD_CAR_SPEED,   heavy: false },
  { variant: 'offroad-green',      kind: 'car',     size: 4.95,  speed: ROAD_CAR_SPEED,   heavy: false },
  { variant: 'minivan',            kind: 'car',     size: 4.90,  speed: ROAD_CAR_SPEED,   heavy: false },
  { variant: 'minivan-blue',       kind: 'car',     size: 4.90,  speed: ROAD_CAR_SPEED,   heavy: false },
  // City transit buses (3)
  { variant: 'bus-orange',         kind: 'bus',     size: 10.15, speed: ROAD_HEAVY_SPEED, heavy: true },
  { variant: 'bus-red',            kind: 'bus',     size: 10.15, speed: ROAD_HEAVY_SPEED, heavy: true },
  { variant: 'bus-mosaic',         kind: 'bus',     size: 10.15, speed: ROAD_HEAVY_SPEED, heavy: true },
  // Commercial trucks (5)
  { variant: 'box-truck',          kind: 'car',     size: 6.00,  speed: ROAD_HEAVY_SPEED, heavy: false },
  { variant: 'box-truck-orange',   kind: 'car',     size: 6.00,  speed: ROAD_HEAVY_SPEED, heavy: false },
  { variant: 'flatbed',            kind: 'car',     size: 6.00,  speed: ROAD_HEAVY_SPEED, heavy: true },
  { variant: 'flatbed-blue',       kind: 'car',     size: 6.00,  speed: ROAD_HEAVY_SPEED, heavy: true },
  { variant: 'mixer',              kind: 'car',     size: 8.65,  speed: ROAD_HEAVY_SPEED, heavy: true },
  // Two-wheelers with riders (6)
  { variant: 'moped-rider',        kind: 'scooter', size: 1.90,  speed: ROAD_MOPED_SPEED, heavy: false },
  { variant: 'moped-yellow-rider', kind: 'scooter', size: 1.90,  speed: ROAD_MOPED_SPEED, heavy: false },
  { variant: 'moped-mint-rider',   kind: 'scooter', size: 1.90,  speed: ROAD_MOPED_SPEED, heavy: false },
  { variant: 'bicycle-rider',      kind: 'scooter', size: 1.90,  speed: ROAD_BIKE_SPEED,  heavy: false },
  { variant: 'bicycle-red-rider',  kind: 'scooter', size: 1.90,  speed: ROAD_BIKE_SPEED,  heavy: false },
  { variant: 'bicycle-yellow-rider', kind: 'scooter', size: 1.90, speed: ROAD_BIKE_SPEED, heavy: false },
] as const

export type MovingTrafficVariant = typeof MOVING_TRAFFIC_SPECS[number]['variant']
export const MOVING_TRAFFIC_VARIANTS: readonly MovingTrafficVariant[] = MOVING_TRAFFIC_SPECS.map(s => s.variant)

const MOVING_TRAFFIC_BY_VARIANT: ReadonlyMap<string, MovingTrafficSpec> = new Map(
  MOVING_TRAFFIC_SPECS.map(s => [s.variant, s]),
)

export function movingTrafficSpec(variant: string): MovingTrafficSpec {
  return MOVING_TRAFFIC_BY_VARIANT.get(variant) ?? MOVING_TRAFFIC_SPECS[0]!
}

export function isTwoWheelerVariant(variant: string): boolean {
  return variant.startsWith('bicycle') || variant.startsWith('moped')
}

export interface CityPlateRule {
  readonly province: string
  readonly regular: readonly string[]
  readonly taxi: readonly string[]
  readonly bus: readonly string[]
}

export interface BusLiveryPalette {
  readonly paint: number
  readonly pale: number
  readonly accent?: number
  readonly contrast?: number
}

export interface GeneratedPlate {
  readonly province: string
  readonly cityLetter: string
  readonly code: string
  readonly style: PlateStyle
  readonly full: string
}

export function parkedSpec(id: string) {
  return PARKED_VEHICLES.find(v => id === 'parked-' + v.variant)
}

// Colourways reuse the base mesh, pivots and material slots.
export const VEHICLE_PAINTS: Partial<Record<ParkedVariant, { body: ParkedVariant; color: number; solid?: boolean }>> = {
  'sedan-red': { body: 'sedan', color: 0xb71532 },
  'suv-blue': { body: 'suv', color: 0x1a4c9f },
  'taxi-yellow': { body: 'taxi', color: 0xffca16, solid: true },
  'mpv-black': { body: 'mpv', color: 0x25283a },
  'offroad-green': { body: 'offroad', color: 0x506441 },
  'minivan-blue': { body: 'minivan', color: 0x276786 },
  'box-truck-orange': { body: 'box-truck', color: 0xe4631b },
  'flatbed-blue': { body: 'flatbed', color: 0x2f519f },
  'moped-yellow-rider': { body: 'moped-rider', color: 0xffaa10 },
  'moped-mint-rider': { body: 'moped-rider', color: 0x16ae9f },
  'bicycle-red-rider': { body: 'bicycle-rider', color: 0xce393d },
  'bicycle-yellow-rider': { body: 'bicycle-rider', color: 0xffbd05 },
  'moped-yellow': { body: 'moped', color: 0xffaa10 },
  'bicycle-red': { body: 'bicycle', color: 0xce393d },
}

// Official GA 36-2018 powertrain plate categories per vehicle variant.
export const PLATE_STYLE_BY_VARIANT: Partial<Record<ParkedVariant, PlateStyle>> = {
  // Small BEV (480x140mm): white-top -> emerald-green gradient, black 8-char starting with D
  'sedan': 'ev-small',
  'taxi': 'ev-small',
  'taxi-yellow': 'ev-small',
  'mpv': 'ev-small',
  'mpv-black': 'ev-small',
  'box-truck': 'ev-small',
  // Small PHEV (480x140mm): white-top -> emerald-green gradient, black 8-char starting with F
  'suv': 'phev-small',
  'offroad': 'phev-small',
  // Small Gas/ICE (440x140mm): solid royal blue, white 7-char
  'sedan-red': 'gas-small',
  'suv-blue': 'gas-small',
  'offroad-green': 'gas-small',
  'minivan': 'gas-small',
  'minivan-blue': 'gas-small',
  // Large EV Commercial (480x140mm): yellow left + emerald-green right split, black 8-char ending with D
  'bus-red': 'ev-large',
  'bus-orange': 'ev-large',
  'bus-mosaic': 'ev-large',
  'mixer': 'ev-large',
  // Medium/Heavy Gas/Diesel Commercial (440x140mm): solid golden yellow, black 7-char
  'flatbed': 'gas-large',
  'flatbed-blue': 'gas-large',
  'box-truck-orange': 'gas-large',
}

// Official 12-city Chinese license plate prefixes (matching each city's real urban, taxi, and bus series).
export const CITY_PLATE_RULES: Readonly<Record<CityStyle, CityPlateRule>> = {
  guangzhou: { province: '粤', regular: ['A'], taxi: ['A'], bus: ['A'] },
  shenzhen:  { province: '粤', regular: ['B'], taxi: ['B'], bus: ['B'] },
  shanghai:  { province: '沪', regular: ['A', 'B', 'D', 'E', 'F', 'G', 'H', 'J', 'K', 'L', 'M', 'N'], taxi: ['A', 'B', 'D', 'E', 'F', 'G', 'M', 'N'], bus: ['A', 'B', 'D', 'E'] },
  beijing:   { province: '京', regular: ['A', 'C', 'E', 'F', 'H', 'J', 'K', 'L', 'M', 'N', 'P', 'Q'], taxi: ['B'], bus: ['A'] },
  chengdu:   { province: '川', regular: ['A', 'A', 'A', 'G'], taxi: ['A', 'A', 'G'], bus: ['A'] },
  chongqing: { province: '渝', regular: ['A', 'B', 'D'], taxi: ['A', 'B'], bus: ['A', 'B', 'D'] },
  wuhan:     { province: '鄂', regular: ['A', 'A', 'A', 'W'], taxi: ['A'], bus: ['A'] },
  nanjing:   { province: '苏', regular: ['A'], taxi: ['A'], bus: ['A'] },
  tianjin:   { province: '津', regular: ['A', 'B', 'C', 'D', 'F', 'G', 'H', 'J', 'K', 'L', 'M', 'N', 'Q', 'R'], taxi: ['E'], bus: ['A', 'B', 'C'] },
  hangzhou:  { province: '浙', regular: ['A'], taxi: ['A'], bus: ['A'] },
  xian:      { province: '陕', regular: ['A', 'A', 'A', 'U'], taxi: ['A'], bus: ['A'] },
  zhengzhou: { province: '豫', regular: ['A', 'A', 'A', 'V'], taxi: ['A'], bus: ['A'] },
}

// Researched real-world 12-city transit bus liveries mapped onto bus-orange, bus-red, and bus-mosaic material slots.
export const CITY_BUS_LIVERIES: Readonly<Record<CityStyle, Readonly<Record<BusLiveryVariant, BusLiveryPalette>>>> = {
  guangzhou: {
    'bus-orange': { pale: 0xebe8db, paint: 0xfe6419 },
    'bus-red':    { paint: 0xdf3444, pale: 0xebe8db, accent: 0x21489e, contrast: 0xf6be28 },
    'bus-mosaic': { accent: 0x087777, paint: 0xbc1328, pale: 0xebe8db },
  },
  shenzhen: {
    'bus-orange': { pale: 0xf0f3f6, paint: 0x0077d4 },
    'bus-red':    { paint: 0xf0b216, pale: 0xf2f4f6, accent: 0x0077d4, contrast: 0x1ca358 },
    'bus-mosaic': { accent: 0x1b9e56, paint: 0x0077d4, pale: 0xf0f4f6 },
  },
  shanghai: {
    'bus-orange': { pale: 0xf0f3f1, paint: 0x189e68 },
    'bus-red':    { paint: 0xd42632, pale: 0xf2f3f2, accent: 0x1478c8, contrast: 0xdfe4e8 },
    'bus-mosaic': { accent: 0x1278c6, paint: 0x2b3442, pale: 0xeef3f7 },
  },
  beijing: {
    'bus-orange': { pale: 0xf3f2ee, paint: 0x1d7ed4 },
    'bus-red':    { paint: 0xb82028, pale: 0xf4f1ea, accent: 0xb82028, contrast: 0xe2b034 },
    'bus-mosaic': { accent: 0x2b8a4e, paint: 0xe2a824, pale: 0xf3f1ea },
  },
  chengdu: {
    'bus-orange': { pale: 0xf1f4f6, paint: 0x1a76cf },
    'bus-red':    { paint: 0xd82a38, pale: 0xf2f3f5, accent: 0x1a76cf, contrast: 0xf0b624 },
    'bus-mosaic': { accent: 0x1b9b6a, paint: 0x1a6ec4, pale: 0xf0f4f6 },
  },
  chongqing: {
    'bus-orange': { pale: 0xf2f3ef, paint: 0x1c7ac0 },
    'bus-red':    { paint: 0xeeb216, pale: 0xf3f2ed, accent: 0x1666b4, contrast: 0xeeb216 },
    'bus-mosaic': { accent: 0x3d6d96, paint: 0x1d466e, pale: 0xeef2f6 },
  },
  wuhan: {
    'bus-orange': { pale: 0xeff3ef, paint: 0x159c56 },
    'bus-red':    { paint: 0xf0a818, pale: 0xf4f2ec, accent: 0xc82e2a, contrast: 0xf0a818 },
    'bus-mosaic': { accent: 0x1b6eb8, paint: 0x159c56, pale: 0xf0f4f7 },
  },
  nanjing: {
    'bus-orange': { pale: 0xeff4f7, paint: 0x2196d8 },
    'bus-red':    { paint: 0xb82230, pale: 0xf2f2f0, accent: 0x2196d8, contrast: 0xb82230 },
    'bus-mosaic': { accent: 0x1c9452, paint: 0x1b78c4, pale: 0xf0f4f2 },
  },
  tianjin: {
    'bus-orange': { pale: 0xf1eee9, paint: 0x8f2438 },
    'bus-red':    { paint: 0xc82432, pale: 0xf2efe9, accent: 0x1c6eb8, contrast: 0xd4a64a },
    'bus-mosaic': { accent: 0x1b7bc4, paint: 0x8f2438, pale: 0xeef2f5 },
  },
  hangzhou: {
    'bus-orange': { pale: 0xeef4f2, paint: 0x1c9c78 },
    'bus-red':    { paint: 0xd42b38, pale: 0xf3f4f2, accent: 0x1c9c78, contrast: 0xd42b38 },
    'bus-mosaic': { accent: 0x137c6d, paint: 0x1d74b8, pale: 0xeef4f3 },
  },
  xian: {
    'bus-orange': { pale: 0xeef4f7, paint: 0x2da0db },
    'bus-red':    { paint: 0xb5242c, pale: 0xf3efe6, accent: 0xc8942e, contrast: 0xb5242c },
    'bus-mosaic': { accent: 0x1d8f5a, paint: 0x2a8cc8, pale: 0xeef3f2 },
  },
  zhengzhou: {
    'bus-orange': { pale: 0xeff3ef, paint: 0x1a9a54 },
    'bus-red':    { paint: 0xa8202c, pale: 0xf1efea, accent: 0x6e4a35, contrast: 0xa8202c },
    'bus-mosaic': { accent: 0x6e4a35, paint: 0x2c323d, pale: 0xf0eee8 },
  },
}

const PLATE_LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ' // GA 36-2018 excludes I and O
const PLATE_DIGITS = '0123456789'

function plateRng(seed?: string | number): () => number {
  if (seed === undefined) return Math.random
  let h = 2166136261 >>> 0
  const s = String(seed)
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return () => {
    h += 0x6d2b79f5
    let t = Math.imul(h ^ (h >>> 15), 1 | h)
    t ^= t + Math.imul(t ^ (t >>> 7), 61 | t)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

function pickFrom<T>(list: readonly T[] | string, rng: () => number): T {
  return list[Math.floor(rng() * list.length)] as T
}

export function plateStyleForVariant(variant: ParkedVariant): PlateStyle | null {
  return PLATE_STYLE_BY_VARIANT[variant] ?? null
}

export function plateRuleForCity(city?: CityStyle): CityPlateRule {
  return CITY_PLATE_RULES[normalizeCityStyle(city)]
}

export function randomPlateCode(style: PlateStyle, seed?: string | number): string {
  const rng = plateRng(seed)
  const d = () => pickFrom<string>(PLATE_DIGITS, rng)
  const l = () => pickFrom<string>(PLATE_LETTERS, rng)
  if (style === 'ev-small') {
    return rng() < 0.65 ? `D${l()}${d()}${d()}${d()}${d()}` : `D${d()}${d()}${d()}${d()}${d()}`
  }
  if (style === 'phev-small') {
    return rng() < 0.55 ? `F${l()}${d()}${d()}${d()}${d()}` : `F${d()}${d()}${d()}${d()}${d()}`
  }
  if (style === 'ev-large') {
    return `${d()}${d()}${d()}${d()}${d()}D`
  }
  const patterns = [
    () => `${l()}${d()}${d()}${d()}${l()}`,
    () => `${d()}${l()}${d()}${d()}${d()}`,
    () => `${l()}${l()}${d()}${d()}${d()}`,
    () => `${d()}${d()}${l()}${d()}${d()}`,
    () => `${d()}${d()}${d()}${l()}${l()}`,
  ]
  return patterns[Math.floor(rng() * patterns.length)]()
}

export function generateCityPlate(variant: ParkedVariant, city?: CityStyle, seed?: string | number): GeneratedPlate | null {
  const style = plateStyleForVariant(variant)
  if (!style) return null
  const normalizedCity = normalizeCityStyle(city)
  const rule = CITY_PLATE_RULES[normalizedCity]
  const pool = (variant === 'taxi' || variant === 'taxi-yellow')
    ? rule.taxi
    : (variant === 'bus-orange' || variant === 'bus-red' || variant === 'bus-mosaic')
      ? rule.bus
      : rule.regular
  const rng = plateRng(seed === undefined ? undefined : `${normalizedCity}:${variant}:${seed}`)
  const cityLetter = pickFrom(pool, rng)
  const code = randomPlateCode(style, seed === undefined ? undefined : `${normalizedCity}:${variant}:${seed}:code`)
  return {
    province: rule.province,
    cityLetter,
    code,
    style,
    full: `${rule.province}${cityLetter}·${code}`,
  }
}

export function isBusLiveryVariant(variant: string): variant is BusLiveryVariant {
  return variant === 'bus-orange' || variant === 'bus-red' || variant === 'bus-mosaic'
}

export function busLiveryForCity(variant: BusLiveryVariant, city?: CityStyle): BusLiveryPalette {
  return CITY_BUS_LIVERIES[normalizeCityStyle(city)][variant]
}

export function paintForMaterial(variant: ParkedVariant, material: string, city?: CityStyle): number | undefined {
  const normalizedCity = normalizeCityStyle(city)
  if (normalizedCity !== 'guangzhou' && isBusLiveryVariant(variant)) {
    const livery = CITY_BUS_LIVERIES[normalizedCity][variant]
    if (material === 'paint' || material === 'pale' || material === 'accent' || material === 'contrast') {
      return livery[material]
    }
  }
  const paint = VEHICLE_PAINTS[variant]
  return material === 'paint' || (paint?.solid && material === 'contrast') ? paint?.color : undefined
}

export function vehicleBody(variant: ParkedVariant) {
  return VEHICLE_PAINTS[variant]?.body ?? variant
}

export function hasVehicleMesh(variant: ParkedVariant, tier: string) {
  // Only the unoccupied two-wheelers retain procedural Low geometry.
  return tier !== 'low' || !['moped', 'bicycle'].includes(vehicleBody(variant))
}
