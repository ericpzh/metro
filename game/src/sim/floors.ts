import { levelSteps, normalizeLevelBase, STOREY_HEIGHT, storeyBand } from './constants.ts'

/** One custom-defined station floor level and its slab elevation in metres. */
export interface FloorDef {
  /** Player-visible floor name, e.g. 'B1', '1F', '2F'. */
  readonly label: string
  /** Floor elevation in integer metres (-100..100). */
  readonly z: number
}

export const FLOOR_MIN_Z = -100
export const FLOOR_MAX_Z = 100
export const FLOOR_LABEL_MAX = 16

/**
 * Build the original 15-floor 5 m ladder shifted by `levelBase` (0..4):
 * B8 (-40 m) .. B1 (-5 m), 1F (0 m), 2F (5 m) .. 7F (+30 m).
 * Matches `LEVEL_STEPS` in `sim/constants.ts` 1-to-1.
 */
function buildPredefinedFloors(levelBase = 0, step = STOREY_HEIGHT): FloorDef[] {
  const s = step > 0 ? step : STOREY_HEIGHT
  const base = normalizeLevelBase(levelBase, s)
  const out: FloorDef[] = []
  for (let i = -8; i <= 6; i++) {
    const z = i * s + base
    const label = i < 0 ? `B${-i}` : `${i + 1}F`
    out.push({ label, z })
  }
  return out
}

/** Original 15 predefined floors spaced 5 m apart: B8 (-40 m) .. B1 (-5 m), 1F (0 m) .. 7F (+30 m). */
export const DEFAULT_FLOORS: readonly FloorDef[] = buildPredefinedFloors(0, STOREY_HEIGHT)

function clampFloorZ(z: number): number {
  return Math.max(FLOOR_MIN_Z, Math.min(FLOOR_MAX_Z, Math.round(z)))
}

function autoLabelForZ(z: number, used: ReadonlySet<string>): string {
  if (z < 0) {
    let n = Math.max(1, Math.round(-z / STOREY_HEIGHT))
    while (used.has(`B${n}`)) n++
    return `B${n}`
  }
  let n = Math.max(1, Math.round(z / STOREY_HEIGHT) + 1)
  while (used.has(`${n}F`)) n++
  return `${n}F`
}

/** Collect every authored elevation from a document's cells and modules. */
export function collectBuiltZs(
  cells?: readonly { z: number }[],
  modules?: readonly { z: number; from?: { z: number }; to?: { z: number } }[],
): number[] {
  const out: number[] = []
  if (cells) {
    for (let i = 0; i < cells.length; i++) {
      const z = cells[i].z
      if (Number.isFinite(z)) out.push(z)
    }
  }
  if (modules) {
    for (let i = 0; i < modules.length; i++) {
      const m = modules[i]
      if (Number.isFinite(m.z)) out.push(m.z)
      if (m.from && Number.isFinite(m.from.z)) out.push(m.from.z)
      if (m.to && Number.isFinite(m.to.z)) out.push(m.to.z)
    }
  }
  return out
}

/**
 * Derive the original 15-floor 5 m ladder (B8..-40 m .. 7F..+30 m, shifted by `levelBase`)
 * for a legacy save that predates custom `floors`.
 */
export function legacyFloors(
  levelBase = 0,
  _builtZs?: Iterable<number>,
  step = STOREY_HEIGHT,
): FloorDef[] {
  const s = step > 0 ? step : STOREY_HEIGHT
  const base = normalizeLevelBase(levelBase, s)
  if (base === 0 && s === STOREY_HEIGHT) {
    return DEFAULT_FLOORS.map((f) => ({ label: f.label, z: f.z }))
  }
  return buildPredefinedFloors(base, s)
}

/**
 * Normalize an untrusted `floors` array from JSON or UI input into a valid,
 * ascending, z-unique floor list. Falls back to `legacyFloors` when absent/empty.
 */
export function normalizeFloors(
  raw: unknown,
  fallbackLevelBase = 0,
  builtZs?: Iterable<number>,
  step = STOREY_HEIGHT,
): FloorDef[] {
  if (!Array.isArray(raw) || raw.length === 0) {
    return legacyFloors(fallbackLevelBase, builtZs, step)
  }
  const seenZ = new Set<number>()
  const parsed: Array<{ label: string; z: number }> = []
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue
    const rec = item as { label?: unknown; z?: unknown }
    if (typeof rec.z !== 'number' || !Number.isFinite(rec.z)) continue
    const z = clampFloorZ(rec.z)
    if (seenZ.has(z)) continue
    seenZ.add(z)
    const rawLabel = typeof rec.label === 'string' ? rec.label.trim().slice(0, FLOOR_LABEL_MAX) : ''
    parsed.push({ label: rawLabel, z })
  }
  if (parsed.length === 0) {
    return legacyFloors(fallbackLevelBase, builtZs, step)
  }
  parsed.sort((a, b) => a.z - b.z)
  const usedLabels = new Set<string>()
  for (const entry of parsed) {
    if (entry.label) usedLabels.add(entry.label)
  }
  return parsed.map((entry) => {
    if (entry.label) return { label: entry.label, z: entry.z }
    const label = autoLabelForZ(entry.z, usedLabels)
    usedLabels.add(label)
    return { label, z: entry.z }
  })
}

const FLOOR_LUT_SPAN = FLOOR_MAX_Z - FLOOR_MIN_Z + 1

interface FloorLut {
  readonly index: Int16Array
  readonly band: Int16Array
  readonly hasGround: boolean
  readonly groundBand: number
}

const floorLutCache = new WeakMap<readonly FloorDef[], FloorLut | null>()

function getFloorLut(floors: readonly FloorDef[]): FloorLut | null {
  let cached = floorLutCache.get(floors)
  if (cached !== undefined) return cached
  const n = floors.length
  if (n === 0) { floorLutCache.set(floors, null); return null }
  for (let i = 0; i < n; i++) {
    const z = floors[i].z
    if (!Number.isInteger(z) || z < FLOOR_MIN_Z || z > FLOOR_MAX_Z || (i > 0 && z < floors[i - 1].z)) {
      floorLutCache.set(floors, null)
      return null
    }
  }
  const index = new Int16Array(FLOOR_LUT_SPAN)
  const band = new Int16Array(FLOOR_LUT_SPAN)
  let cur = 0
  let hasGround = false
  let groundBand = 0
  let foundGroundBand = false
  for (let i = 0; i < n; i++) {
    const fz = floors[i].z
    if (fz === 0) hasGround = true
    if (!foundGroundBand && fz >= 0) { groundBand = fz; foundGroundBand = true }
  }
  for (let z = FLOOR_MIN_Z; z <= FLOOR_MAX_Z; z++) {
    while (cur + 1 < n && z >= floors[cur + 1].z) cur++
    const slot = z - FLOOR_MIN_Z
    index[slot] = cur
    band[slot] = floors[cur].z
  }
  cached = { index, band, hasGround, groundBand }
  floorLutCache.set(floors, cached)
  return cached
}

/** True when the floor ladder explicitly defines a floor at the 0 m ground datum. */
export function hasGroundFloor(
  floors?: readonly FloorDef[],
  levelBase = 0,
  step = STOREY_HEIGHT,
): boolean {
  if (floors && floors.length > 0) {
    const lut = getFloorLut(floors)
    if (lut) return lut.hasGround
    for (let i = 0; i < floors.length; i++) {
      if (floors[i].z === 0) return true
    }
    return false
  }
  return normalizeLevelBase(levelBase, step) === 0
}

/**
 * Display storey band for the immutable `0 m` ground plane and external `0 m`
 * ground-based objects (street, roads, sidewalks, trees, 站外 exit/stair/escalator/lift)
 * when `1F` is not at `0 m`.
 *
 * When a floor sits at `0 m`, returns `0`. When `1F` is raised above `0 m` (e.g.
 * `B1 = -5 m, 1F = 1 m`), returns the lowest at-or-above-ground floor (`1F`, e.g. `1`)
 * so `0 m` ground and external `0 m` objects display cleanly with `1F` and never
 * leak into underground floors (`B1`) — without introducing a standalone `G` level.
 * If all defined floors are underground (`< 0`), returns `0` (strictly above them).
 * Without custom `floors`, preserves the legacy shifted `storeyBand(0, levelBase, step)`.
 */
export function groundDisplayBand(
  floors?: readonly FloorDef[],
  levelBase = 0,
  step = STOREY_HEIGHT,
): number {
  if (floors && floors.length > 0) {
    const lut = getFloorLut(floors)
    if (lut) return lut.groundBand
    for (let i = 0; i < floors.length; i++) {
      if (floors[i].z >= 0) return floors[i].z
    }
    return 0
  }
  return storeyBand(0, levelBase, step)
}

/** Index of the floor band owning `z` inside an ascending `floors` list. */
export function floorBandIndex(z: number, floors: readonly FloorDef[]): number {
  const lut = getFloorLut(floors)
  if (lut) {
    const iz = Math.floor(z)
    if (iz >= FLOOR_MIN_Z && iz <= FLOOR_MAX_Z) return lut.index[iz - FLOOR_MIN_Z]
    if (iz < FLOOR_MIN_Z) return 0
    if (iz > FLOOR_MAX_Z) return floors.length - 1
  }
  for (let i = floors.length - 1; i >= 0; i--) {
    if (z >= floors[i].z) return i
  }
  return 0
}

/**
 * Storey band elevation owning `z`. When custom `floors` are supplied, returns the
 * highest defined floor with `floor.z <= z` (or the lowest floor if `z` is below all).
 * Without `floors`, preserves the legacy shifted 5 m `storeyBand`.
 */
export function floorBand(
  z: number,
  floors?: readonly FloorDef[],
  levelBase = 0,
  step = STOREY_HEIGHT,
): number {
  if (floors && floors.length > 0) {
    const lut = getFloorLut(floors)
    if (lut) {
      const iz = Math.floor(z)
      if (iz >= FLOOR_MIN_Z && iz <= FLOOR_MAX_Z) return lut.band[iz - FLOOR_MIN_Z]
      if (iz < FLOOR_MIN_Z) return floors[0].z
      if (iz > FLOOR_MAX_Z) return floors[floors.length - 1].z
    }
    for (let i = floors.length - 1; i >= 0; i--) {
      if (z >= floors[i].z) return floors[i].z
    }
    return floors[0].z
  }
  return storeyBand(z, levelBase, step)
}

/**
 * Display band for ground-aware objects (external `0 m` access structures, outdoor
 * street modules, street traffic, contact shadows): maps the `0 m` ground datum
 * (`Math.floor(z) === 0`) to `groundDisplayBand` when `1F` is not at `0 m`, and
 * falls through to `floorBand` everywhere else.
 */
export function floorBandOrGround(
  z: number,
  floors?: readonly FloorDef[],
  levelBase = 0,
  step = STOREY_HEIGHT,
): number {
  if (floors && floors.length > 0 && !hasGroundFloor(floors, levelBase, step) && Math.floor(z) === 0) {
    return groundDisplayBand(floors, levelBase, step)
  }
  return floorBand(z, floors, levelBase, step)
}

/**
 * Dynamic floor-to-floor height (metres) of the storey containing `z`:
 * distance from this floor to the next defined floor above, or `fallbackHeight`
 * (5 m by default) on the highest floor / legacy saves.
 */
export function floorHeightAt(
  z: number,
  floors?: readonly FloorDef[],
  levelBase = 0,
  fallbackHeight = STOREY_HEIGHT,
): number {
  const fallback = fallbackHeight > 0 ? fallbackHeight : STOREY_HEIGHT
  if (floors && floors.length > 0) {
    const idx = floorBandIndex(z, floors)
    if (idx + 1 < floors.length) return Math.max(1, floors[idx + 1].z - floors[idx].z)
    return fallback
  }
  void levelBase
  return fallback
}

/** Elevation of the ceiling/next-floor boundary above the storey containing `z`. */
export function floorTopAt(
  z: number,
  floors?: readonly FloorDef[],
  levelBase = 0,
  fallbackHeight = STOREY_HEIGHT,
): number {
  const band = floorBand(z, floors, levelBase, fallbackHeight)
  return band + floorHeightAt(band, floors, levelBase, fallbackHeight)
}

/** Ascending floor elevations for DepthRail ticks and Q/E stepping. */
export function floorElevations(
  floors?: readonly FloorDef[],
  levelBase = 0,
  step = STOREY_HEIGHT,
): number[] {
  if (floors && floors.length > 0) return floors.map((f) => f.z)
  return levelSteps(levelBase, step)
}

/** Snap an elevation to the nearest defined floor (ties resolve to the lower floor). */
export function nearestFloorLevel(
  z: number,
  floors?: readonly FloorDef[],
  levelBase = 0,
  step = STOREY_HEIGHT,
): number {
  const levels = floorElevations(floors, levelBase, step)
  let best = levels[0]
  for (let i = 1; i < levels.length; i++) {
    if (Math.abs(levels[i] - z) < Math.abs(best - z)) best = levels[i]
  }
  return best
}

/** Exact floor label if `z` equals a defined floor's elevation; otherwise `undefined`. */
export function exactFloorLabel(z: number, floors?: readonly FloorDef[]): string | undefined {
  if (!floors || floors.length === 0) return undefined
  for (let i = 0; i < floors.length; i++) {
    if (floors[i].z === z) return floors[i].label
  }
  return undefined
}

/** Floor label for the storey band containing `z`. */
export function floorLabelAt(
  z: number,
  floors?: readonly FloorDef[],
  levelBase = 0,
  step = STOREY_HEIGHT,
): string {
  if (floors && floors.length > 0) {
    return floors[floorBandIndex(z, floors)].label
  }
  const s = step > 0 ? step : STOREY_HEIGHT
  const base = normalizeLevelBase(levelBase, s)
  const band = storeyBand(z, base, s)
  const rel = band - base
  if (rel < 0) return `B${Math.max(1, Math.round(-rel / s))}`
  return `${Math.round(rel / s) + 1}F`
}

/**
 * True when any storey in `levelsZ` is the active storey or immediately adjacent
 * to it in the custom floor list (or within one storey step when legacy).
 */
export function areFloorsNear(
  levelsZ: readonly number[] | undefined,
  activeZ: number,
  floors?: readonly FloorDef[],
  fallbackHeight = STOREY_HEIGHT,
): boolean {
  if (levelsZ === undefined || levelsZ.length === 0) return true
  if (floors && floors.length > 0) {
    const activeIdx = floorBandIndex(activeZ, floors)
    for (let i = 0; i < levelsZ.length; i++) {
      if (Math.abs(floorBandIndex(levelsZ[i], floors) - activeIdx) <= 1) return true
    }
    return false
  }
  const step = fallbackHeight > 0 ? fallbackHeight : STOREY_HEIGHT
  for (let i = 0; i < levelsZ.length; i++) {
    if (Math.abs(levelsZ[i] - activeZ) <= step) return true
  }
  return false
}

export function floorsEqual(a?: readonly FloorDef[], b?: readonly FloorDef[]): boolean {
  if (a === b) return true
  if (!a || !b || a.length !== b.length) return false
  for (let i = 0; i < a.length; i++) {
    if (a[i].z !== b[i].z || a[i].label !== b[i].label) return false
  }
  return true
}

/** Compact stable cache key for view/visibility caches. */
export function floorsKey(floors?: readonly FloorDef[]): string {
  if (!floors || floors.length === 0) return ''
  let out = ''
  for (let i = 0; i < floors.length; i++) {
    if (i > 0) out += ','
    out += `${floors[i].z}:${floors[i].label}`
  }
  return out
}

/** Default 5 m elevation for a predefined BX / XF label, or `undefined` for custom labels. */
export function defaultFloorZ(label: string, step = STOREY_HEIGHT): number | undefined {
  const s = step > 0 ? step : STOREY_HEIGHT
  const b = /^B(\d+)$/i.exec(label)
  if (b) return -Number(b[1]) * s
  const f = /^(\d+)F$/i.exec(label)
  if (f) return (Number(f[1]) - 1) * s
  return undefined
}

/**
 * Move `floors[index]` to `targetZ` (integer metres) while keeping the full ladder
 * strictly ascending within `[minZ, maxZ]` (defaults to the original `-40 m .. +30 m`
 * station height range, expanding if the current ladder already reaches outside it).
 * Collided neighbours squeeze down to a minimum height of 1 m until all floors on
 * that side are packed against the boundary, where dragging can go no further.
 */
export function moveFloorWithPush(
  floors: readonly FloorDef[],
  index: number,
  targetZ: number,
  minZ?: number,
  maxZ?: number,
): FloorDef[] {
  const n = floors.length
  if (n === 0 || index < 0 || index >= n) return floors.map((f) => ({ label: f.label, z: f.z }))
  const loBound = Math.max(FLOOR_MIN_Z, minZ ?? Math.min(-40, floors[0].z))
  const hiBound = Math.min(FLOOR_MAX_Z, maxZ ?? Math.max(30, floors[n - 1].z))
  // Partition at the immutable 0 m ground datum: underground floors (< 0) stay
  // strictly below 0 m (<= -1 m); above-ground floors (>= 0) stay at or above 0 m.
  let uCount = 0
  while (uCount < n && floors[uCount].z < 0) uCount++
  const isUnderground = index < uCount
  const segStart = isUnderground ? 0 : uCount
  const segEnd = isUnderground ? uCount - 1 : n - 1
  const segLo = isUnderground ? loBound : 0
  const segHi = isUnderground ? -1 : hiBound
  const minAllowed = segLo + (index - segStart)
  const maxAllowed = segHi - (segEnd - index)
  const clamped = Math.max(minAllowed, Math.min(maxAllowed, Math.round(targetZ)))
  const next = floors.map((f) => ({ label: f.label, z: f.z }))
  next[index] = { label: next[index].label, z: clamped }

  for (let j = index + 1; j <= segEnd; j++) {
    if (next[j].z <= next[j - 1].z) {
      next[j] = { label: next[j].label, z: next[j - 1].z + 1 }
    }
  }
  for (let j = index - 1; j >= segStart; j--) {
    if (next[j].z >= next[j + 1].z) {
      next[j] = { label: next[j].label, z: next[j + 1].z - 1 }
    }
  }
  return next
}

/** Shift every floor elevation by `delta` metres (used for legacy levelBase compatibility). */
export function shiftFloors(floors: readonly FloorDef[], delta: number): FloorDef[] {
  if (!delta) return floors.map((f) => ({ label: f.label, z: f.z }))
  return normalizeFloors(floors.map((f) => ({ label: f.label, z: clampFloorZ(f.z + delta) })))
}

/** Suggest the next above-ground floor entry above the highest current floor. */
export function nextFloorAbove(floors: readonly FloorDef[]): FloorDef | null {
  const list = floors.length > 0 ? floors : DEFAULT_FLOORS
  const usedZ = new Set(list.map((f) => f.z))
  let z = Math.min(FLOOR_MAX_Z, list[list.length - 1].z + STOREY_HEIGHT)
  while (usedZ.has(z) && z < FLOOR_MAX_Z) z++
  if (usedZ.has(z)) return null
  let maxF = 0
  const usedLabels = new Set<string>()
  for (const f of list) {
    usedLabels.add(f.label)
    const m = /^(\d+)F$/i.exec(f.label)
    if (m) maxF = Math.max(maxF, Number(m[1]))
  }
  let n = maxF + 1
  while (usedLabels.has(`${n}F`)) n++
  return { label: `${n}F`, z }
}

/** Suggest the next underground floor entry below the lowest current floor. */
export function nextFloorBelow(floors: readonly FloorDef[]): FloorDef | null {
  const list = floors.length > 0 ? floors : DEFAULT_FLOORS
  const usedZ = new Set(list.map((f) => f.z))
  let z = Math.max(FLOOR_MIN_Z, list[0].z - STOREY_HEIGHT)
  while (usedZ.has(z) && z > FLOOR_MIN_Z) z--
  if (usedZ.has(z)) return null
  let maxB = 0
  const usedLabels = new Set<string>()
  for (const f of list) {
    usedLabels.add(f.label)
    const m = /^B(\d+)$/i.exec(f.label)
    if (m) maxB = Math.max(maxB, Number(m[1]))
  }
  let n = maxB + 1
  while (usedLabels.has(`B${n}`)) n++
  return { label: `B${n}`, z }
}
