import { ANIME_META as meta } from './animeCrowdMeta.ts'
import { normalizeCityStyle, type CityStyle } from '../sim/cityStyles.ts'
import type { StaffRole } from '../sim/stationStaff.ts'
import { trainScaleForStorey } from '../sim/stock.ts'
import { passengerIsChild } from '../sim/walking.ts'

export type AnimeBodyKey = 'woman' | 'man' | 'boy' | 'girl'

export const ANIME_BODY_ORDER: readonly AnimeBodyKey[] = ['woman', 'man', 'boy', 'girl']
export const ANIME_PASSENGER_CHILD_CHANCE = 0.20
export const ANIME_PASSENGER_MALE_CHANCE = 0.50
export const ANIME_ADULT_FEMALE_DYE_CHANCE = 0.05
export const ANIME_ADULT_MALE_DYE_CHANCE = 0.01
export const ANIME_STAFF_MALE_CHANCE = 0.60

// Distinct ASCII-tagged avalanche salts matching Metro.View.AnimePeopleGenerator.cs
const PASSENGER_SEX_SALT = 0x41505358
const PASSENGER_HAIRCUT_SALT = 0x41504843
const PASSENGER_OUTFIT_SALT = 0x41504f46
const PASSENGER_BAG_SALT = 0x41504247
const PASSENGER_DYE_ROLL_SALT = 0x41504452
const PASSENGER_DYE_COLOR_SALT = 0x41504443
const STAFF_SEX_SALT = 0x41535358
const STAFF_HAIRCUT_SALT = 0x41534843

const HEIGHT_SALT = 0x243f6a88
const DEPTH_SALT = 0x85a308d3
const WIDTH_SALT = 0x13198a2e
const TONE_SALT = 0x03707344

const STAFF_ROLE_INDEX: Readonly<Record<StaffRole, number>> = {
  security: 0,
  ticketing: 1,
  driver: 2,
  store: 3,
  office: 4,
  mechanic: 5,
  cleaner: 6,
}

function identityHash(id: number, salt: number): number {
  let h = Math.imul((id | 0) ^ (salt | 0), 0x85ebca6b) >>> 0
  h = Math.imul(h ^ (h >>> 16), 0xc2b2ae35) >>> 0
  return (h ^ (h >>> 16)) >>> 0
}

function identityUnit(id: number, salt: number): number {
  return identityHash(id, salt) / 4294967296
}

function unitRoll(id: number, salt: number): number {
  let x = (id | 0) >>> 0
  x = Math.imul((x + (salt >>> 0)) >>> 0, 0x9e3779b9) >>> 0
  x ^= x >>> 16
  x = Math.imul(x, 0x85ebca6b) >>> 0
  x ^= x >>> 13
  x = Math.imul(x, 0xc2b2ae35) >>> 0
  x ^= x >>> 16
  return (x >>> 0) / 4294967296
}

function uniformIndex(u: number, count: number): number {
  if (count <= 1) return 0
  const clamped = u <= 0 ? 0 : u >= 1 ? 0.999999999999 : u
  return Math.min(count - 1, Math.floor(clamped * count))
}

export function hashStaffId(staffId: string): number {
  let h = 2166136261 >>> 0
  for (let i = 0; i < staffId.length; i++) {
    h ^= staffId.charCodeAt(i)
    h = Math.imul(h, 16777619) >>> 0
  }
  return h | 0
}

// Precomputed lookup indices over anime-crowd-meta.json (zero per-frame allocations)
const outfitDefById = new Map(meta.outfitDefs.map(d => [d.id, d]))

const outfitsByBody: readonly (readonly number[])[] = ANIME_BODY_ORDER.map(bodyKey =>
  meta.outfits.flatMap((o, idx) => (o.body === bodyKey ? [idx] : [])),
)

// hairLookup[bodyIdx][cutIndex * 2 + (hatCompressed ? 1 : 0)] -> hairPartIndex
const hairLookup: readonly Int16Array[] = ANIME_BODY_ORDER.map(bodyKey => {
  const arr = new Int16Array(20).fill(-1)
  for (let i = 0; i < meta.hairs.length; i++) {
    const h = meta.hairs[i]
    if (h.body !== bodyKey) continue
    arr[h.cutIndex * 2 + (h.hatCompressed ? 1 : 0)] = i
  }
  return arr
})

// bagLookup[bodyIdx][bagCatalogIndex (0..10)] -> bagPartIndex (-1 for 'none')
const bagLookup: readonly Int16Array[] = ANIME_BODY_ORDER.map(bodyKey => {
  const arr = new Int16Array(meta.bags.length).fill(-1)
  for (let i = 0; i < meta.bagMeshes.length; i++) {
    const b = meta.bagMeshes[i]
    if (b.body !== bodyKey) continue
    const bagCatIdx = meta.bags.indexOf(b.bagId)
    if (bagCatIdx >= 0) arr[bagCatIdx] = i
  }
  return arr
})

const dyedColorIndices = meta.hairColors.flatMap((c, idx) => (c.dyed ? [idx] : []))

export interface AnimePassengerSpec {
  seed: number
  bodyIndex: number
  body: AnimeBodyKey
  outfitIndex: number
  outfitId: string
  hairCut: number
  hairIndex: number
  hairColorIndex: number
  bagId: string
  bagIndex: number
  bagColorHex: string
  bagType: 'none' | 'backpack' | 'shoulder' | 'crossbody' | 'purse' | 'handbag'
  bagSide: 'none' | 'left' | 'right'
  hasHat: boolean
  hasDrape: boolean
  heightScale: number
  depthScale: number
  widthScale: number
  tone: number
  baseHeight: number
  eyeHeight: number
}

export interface AnimeStaffSpec {
  seed: number
  city: CityStyle
  role: StaffRole
  bodyIndex: number
  body: 'woman' | 'man'
  staffMeshIndex: number
  tileX: number
  tileY: number
  hairCut: number
  hairIndex: number
  hasHat: boolean
  baseHeight: number
}

export function animeBagMeta(bagId: string): {
  type: 'none' | 'backpack' | 'shoulder' | 'crossbody' | 'purse' | 'handbag'
  side: 'none' | 'left' | 'right'
} {
  if (!bagId || bagId === 'none') return { type: 'none', side: 'none' }
  if (bagId.startsWith('purse-')) return { type: 'purse', side: bagId.endsWith('-left') ? 'left' : 'right' }
  if (bagId.startsWith('handbag-')) return { type: 'handbag', side: bagId.endsWith('-left') ? 'left' : 'right' }
  if (bagId.startsWith('shoulder-')) return { type: 'shoulder', side: bagId.endsWith('-left') ? 'left' : 'right' }
  if (bagId.startsWith('crossbody-')) return { type: 'crossbody', side: bagId.endsWith('-left') ? 'left' : 'right' }
  return { type: 'backpack', side: 'none' }
}

export function resolveHairPartIndex(bodyIndex: number, cutIndex: number, hatCompressed: boolean): number {
  const row = hairLookup[bodyIndex]
  if (!row) return -1
  const exact = row[cutIndex * 2 + (hatCompressed ? 1 : 0)]
  if (exact >= 0) return exact
  return row[cutIndex * 2]
}

export function eligibleStaffHairCuts(body: 'woman' | 'man', role: StaffRole, hasHat: boolean): readonly number[] {
  if (!hasHat && role !== 'mechanic' && role !== 'store') {
    return [0, 1, 2, 3, 4, 5, 6, 7, 8, 9]
  }
  return body === 'woman' ? meta.hairLabels.staffFemaleTucked : meta.hairLabels.staffMaleShort
}

/**
 * Deterministic universal anime passenger generator — exact parity with Unity's
 * `AnimePeopleGenerator.GeneratePassenger(simId)`.
 *
 * Body split: 40% Man, 40% Woman, 10% Boy, 10% Girl (1:1 with `passengerIsChild`).
 * Hair & outfit: two independent uniform draws.
 * Dyed hair: 5% adult female, 1% adult male, 0% children across 6 shades.
 */
export function generateAnimePassenger(simId: number, out?: Partial<AnimePassengerSpec>): AnimePassengerSpec {
  const isChild = passengerIsChild(simId)
  const male = unitRoll(simId, PASSENGER_SEX_SALT) < ANIME_PASSENGER_MALE_CHANCE
  const bodyIndex = isChild ? (male ? 2 : 3) : (male ? 1 : 0) // 0=woman, 1=man, 2=boy, 3=girl
  const body = ANIME_BODY_ORDER[bodyIndex]

  const hairCut = uniformIndex(unitRoll(simId, PASSENGER_HAIRCUT_SALT), 10)
  const pool = outfitsByBody[bodyIndex]
  const outfitIndex = pool[uniformIndex(unitRoll(simId, PASSENGER_OUTFIT_SALT), pool.length)]
  const outfitEntry = meta.outfits[outfitIndex]
  const outfitDef = outfitDefById.get(outfitEntry.outfitId)!

  const bagCatIdx = outfitDef.supportsBags ? uniformIndex(unitRoll(simId, PASSENGER_BAG_SALT), meta.bags.length) : 0
  const bagId = meta.bags[bagCatIdx]
  const bagIndex = bagLookup[bodyIndex][bagCatIdx]
  const bagInfo = animeBagMeta(bagId)

  const dyeChance = body === 'woman' ? ANIME_ADULT_FEMALE_DYE_CHANCE
    : body === 'man' ? ANIME_ADULT_MALE_DYE_CHANCE
    : 0
  const hairColorIndex = dyeChance > 0 && unitRoll(simId, PASSENGER_DYE_ROLL_SALT) < dyeChance
    ? dyedColorIndices[uniformIndex(unitRoll(simId, PASSENGER_DYE_COLOR_SALT), dyedColorIndices.length)]
    : 0

  const hasHat = Boolean(outfitDef.hasHat)
  const hairIndex = resolveHairPartIndex(bodyIndex, hairCut, hasHat)
  const scale = trainScaleForStorey()
  const heightScale = (0.94 + identityUnit(simId, HEIGHT_SALT) * 0.12) * scale
  const depthScale = (0.95 + identityUnit(simId, DEPTH_SALT) * 0.10) * scale
  const widthScale = (0.95 + identityUnit(simId, WIDTH_SALT) * 0.10) * scale
  const tone = 0.95 + identityUnit(simId, TONE_SALT) * 0.10
  const bodyMeta = meta.bodies[bodyIndex]

  const target = (out ?? {}) as AnimePassengerSpec
  target.seed = simId
  target.bodyIndex = bodyIndex
  target.body = body
  target.outfitIndex = outfitIndex
  target.outfitId = outfitEntry.outfitId
  target.hairCut = hairCut
  target.hairIndex = hairIndex
  target.hairColorIndex = hairColorIndex
  target.bagId = bagId
  target.bagIndex = bagIndex
  target.bagColorHex = outfitDef.bagColorHex
  target.bagType = bagInfo.type
  target.bagSide = bagInfo.side
  target.hasHat = hasHat
  target.hasDrape = outfitEntry.hasDrape
  target.heightScale = heightScale
  target.depthScale = depthScale
  target.widthScale = widthScale
  target.tone = tone
  target.baseHeight = bodyMeta.baseHeightMetres
  target.eyeHeight = bodyMeta.eyeHeightMetres
  return target
}

/**
 * Deterministic universal anime staff generator — exact parity with Unity's
 * `AnimePeopleGenerator.GenerateStaff(city, role, staffId)`.
 *
 * Body split: 60% adult male, 40% adult female (stable across city switches).
 * Hair color: 100% black. Uniform determined by city style + occupation.
 */
export function generateAnimeStaff(city: unknown, role: StaffRole, staffId: string | number): AnimeStaffSpec {
  const normalizedCity = normalizeCityStyle(city)
  const seed = typeof staffId === 'number' ? (staffId | 0) : hashStaffId(staffId)
  const roleIdx = STAFF_ROLE_INDEX[role] ?? 0
  const contextHash = identityHash(seed, (Math.imul(roleIdx, 0x9e3779b9) + 0x517cc1b7) >>> 0)
  const male = unitRoll(contextHash, STAFF_SEX_SALT) < ANIME_STAFF_MALE_CHANCE
  const body: 'woman' | 'man' = male ? 'man' : 'woman'
  const bodyIndex = male ? 1 : 0

  const cityTable = meta.staffCities[normalizedCity] ?? meta.staffCities.guangzhou
  const roleEntry = cityTable[role] ?? cityTable.security
  const uniformEntry = roleEntry[body]
  const hasHat = Boolean(roleEntry.hasHat)
  const cuts = eligibleStaffHairCuts(body, role, hasHat)
  const hairCut = cuts[uniformIndex(unitRoll(contextHash, STAFF_HAIRCUT_SALT), cuts.length)]
  const hairIndex = resolveHairPartIndex(bodyIndex, hairCut, hasHat)
  const baseHeight = meta.bodies[bodyIndex].baseHeightMetres

  return {
    seed,
    city: normalizedCity,
    role,
    bodyIndex,
    body,
    staffMeshIndex: uniformEntry.meshIndex,
    tileX: uniformEntry.tileX,
    tileY: uniformEntry.tileY,
    hairCut,
    hairIndex,
    hasHat,
    baseHeight,
  }
}
