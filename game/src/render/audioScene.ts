// Pure bounded audio projection & architectural acoustics in native Z-up coordinates.
//
// Models:
//   1. Exact 1 m voxel DDA raycast across authored solid cells and the inverted
//      virtual street slab (`z = 0`). Crossing >= 0.5 m of concrete (a single
//      0.5 m partition or 1.0 m concrete floor/wall slab) blocks the sound
//      completely (`gain = 0`), while open stairwells/atriums/voids pass sound.
//   2. Finite distance cutoffs (tight in 1PP Walk Mode, broader in overhead Editor
//      View) beyond which sound is strictly silent (`gain = 0`).
//   3. Multi-emitter RMS power summation (`sqrt(sum(g_i^2))`) and power-weighted
//      stereo pan across simultaneous point emitters (e.g. every open train door,
//      every pantograph/motor car, distributed PA speakers, and crowd clusters).

import { GROUND_Z, groundHoleReader } from '../sim/ground.ts'
import { STOREY_HEIGHT } from '../sim/constants.ts'
import { registerDocumentCache } from '../sim/documentCaches.ts'
import { railPoint, trackCells, trackDepth } from '../sim/track.ts'
import { packKey, type Cell, type Module, type StationData, type Vec3i } from '../sim/types.ts'
import type { CityStyle } from '../sim/cityStyles.ts'

export type AudioPoint = readonly [number, number, number]
export type AmbientKind = 'crowd' | 'train' | 'train-brake' | 'traffic'
export type StationAudioEventKind =
  | 'door-open-warning'
  | 'door-open'
  | 'door-warning'
  | 'door-close'
  | 'swing-door-open'
  | 'swing-door-close'
  | 'broadcast'
  | 'turnstile'

export interface ResolvedAudioMix {
  readonly gain: number
  readonly pan: number
}

export interface AmbientSource {
  kind: AmbientKind
  position: AudioPoint
  level: number
  /** Precomputed occluded multi-emitter mix from the renderer (when available). */
  resolved?: ResolvedAudioMix
  /** Stable identifier for the dominant directional train motion phase (prevents occlusion-flicker replays). */
  runId?: string
  /** Elapsed simulation seconds within the dominant directional train motion phase. */
  elapsedS?: number
}

export interface AudioSceneEvent {
  kind: StationAudioEventKind
  position: AudioPoint
  /** Precomputed occluded multi-emitter mix across all simultaneous points (e.g. all train doors). */
  resolved?: ResolvedAudioMix
  /** Optional consist identifier so same-train phase cues supersede cleanly without cutting off other tracks. */
  trainId?: string
}

export interface AudioSceneFrame {
  position: AudioPoint
  right: AudioPoint
  sources: AmbientSource[]
  events?: AudioSceneEvent[]
  speed?: number
  playing?: boolean
  city?: CityStyle
}

export interface AudioDistanceProfile {
  readonly reference: number
  readonly radius: number
}

/** Crossing >= 0.5 m of solid concrete (half-wall or 1 m concrete slab) blocks sound completely. */
export const CONCRETE_BLOCK_METRES = 0.5
const CONCRETE_BLOCK_EPS = CONCRETE_BLOCK_METRES - 0.02
/** Horizontal radius around an open stair/escalator landing where lower/upper floor sound may softly diffract. */
export const STAIR_PORTAL_RADIUS_M = 5.0
const STAIR_PORTAL_GAIN = 0.65

export const WALK_AMBIENT_PROFILES: Record<AmbientKind, AudioDistanceProfile> = {
  crowd: { reference: 8, radius: 45 },
  train: { reference: 9, radius: 65 },
  'train-brake': { reference: 9, radius: 65 },
  traffic: { reference: 12, radius: 75 },
}

export const EDITOR_AMBIENT_PROFILES: Record<AmbientKind, AudioDistanceProfile> = {
  crowd: { reference: 16, radius: 120 },
  train: { reference: 24, radius: 180 },
  'train-brake': { reference: 24, radius: 180 },
  traffic: { reference: 28, radius: 220 },
}

export const WALK_EVENT_PROFILES: Record<StationAudioEventKind, AudioDistanceProfile> = {
  turnstile: { reference: 3.5, radius: 22 },
  'swing-door-open': { reference: 3.5, radius: 22 },
  'swing-door-close': { reference: 4.5, radius: 28 },
  'door-open-warning': { reference: 6, radius: 36 },
  'door-open': { reference: 6, radius: 36 },
  'door-warning': { reference: 6, radius: 36 },
  'door-close': { reference: 6, radius: 36 },
  broadcast: { reference: 10, radius: 55 },
}

export const EDITOR_EVENT_PROFILES: Record<StationAudioEventKind, AudioDistanceProfile> = {
  turnstile: { reference: 8, radius: 48 },
  'swing-door-open': { reference: 8, radius: 52 },
  'swing-door-close': { reference: 10, radius: 64 },
  'door-open-warning': { reference: 14, radius: 90 },
  'door-open': { reference: 14, radius: 90 },
  'door-warning': { reference: 14, radius: 90 },
  'door-close': { reference: 14, radius: 90 },
  broadcast: { reference: 20, radius: 130 },
}

export interface AudioPortal {
  readonly a: AudioPoint
  readonly b: AudioPoint
  readonly shaftLen: number
}

export interface AudioOccluder {
  /** Concrete acoustic thickness factor (0, 0.5, or 1.0) for the 1 m voxel `(x, y, z)`. */
  concreteScaleAt(x: number, y: number, z: number): number
  /** Optional level-slice top course in Editor View; cells above this are visually sliced away. */
  sliceTopZ?: number
  /** Open vertical stair/escalator portals for local (<= 5 m) acoustic diffraction between floors. */
  readonly portals?: readonly AudioPortal[]
}

interface ModuleAcoustics {
  readonly solid: Set<number>
  readonly portals: readonly AudioPortal[]
}

const concreteMapCache = new WeakMap<readonly Cell[], Map<number, number>>()
const moduleAcousticsCache = new WeakMap<readonly Module[], Map<number, ModuleAcoustics>>()

function cellConcreteScale(cell: Cell): number {
  if (cell.fill !== 'solid') return 0
  const tags = cell.tags
  if (tags?.length) {
    for (const tag of tags) {
      if (tag === 'suspended-ceiling') return 0
      if (tag.startsWith('half-wall:') || tag.startsWith('half-corner:') || tag.startsWith('tri-')) return 0.5
    }
  }
  return 1.0
}

function concreteMapOf(cells: readonly Cell[]): Map<number, number> {
  let map = concreteMapCache.get(cells)
  if (!map) {
    map = new Map<number, number>()
    for (const cell of cells) {
      const k = packKey(cell.x, cell.y, cell.z)
      // Explicit void at z=0 is recorded as 0 so it suppresses the virtual street slab.
      if (cell.fill !== 'solid') {
        if (cell.z === GROUND_Z && !map.has(k)) map.set(k, 0)
        continue
      }
      const scale = cellConcreteScale(cell)
      const prev = map.get(k) ?? 0
      if (scale > prev || !map.has(k)) map.set(k, scale)
    }
    concreteMapCache.set(cells, map)
  }
  return map
}

function moduleAcousticsOf(modules: readonly Module[], storeyHeight: number): ModuleAcoustics {
  const sh = Math.max(3, Math.round(storeyHeight || STOREY_HEIGHT))
  let byStorey = moduleAcousticsCache.get(modules)
  if (!byStorey) {
    byStorey = new Map<number, ModuleAcoustics>()
    moduleAcousticsCache.set(modules, byStorey)
  }
  let cached = byStorey.get(sh)
  if (cached) return cached

  const solid = new Set<number>()
  const trackAir = new Set<number>()
  const portals: AudioPortal[] = []

  // Pass 1: every track module owns a solid concrete bed/deck at `z = m.z`
  // (replacing the floor cells that rail placement carved out) and open bore headroom above it.
  for (let i = 0; i < modules.length; i++) {
    const m = modules[i]
    if (m.type !== 'track') continue
    const cells = trackCells(m)
    for (let c = 0; c < cells.length; c++) {
      const [tx, ty, tz] = cells[c]
      solid.add(packKey(tx, ty, tz))
      for (let dz = 1; dz < sh; dz++) {
        trackAir.add(packKey(tx, ty, tz + dz))
      }
    }
  }

  // Pass 2: tunnel track modules also carry solid concrete side walls & crown casing
  // so underground tunnel sound never leaks laterally into unauthored underground void.
  for (let i = 0; i < modules.length; i++) {
    const m = modules[i]
    if (m.type === 'track' && m.cfg?.tunnel) {
      const d = trackDepth(m)
      for (let u = 0; u < m.w; u++) {
        for (const j of [-1, d]) {
          const [px, py] = railPoint(m, u, j)
          const wx = Math.round(px - 0.5)
          const wy = Math.round(py - 0.5)
          for (let dz = 0; dz < sh; dz++) {
            const k = packKey(wx, wy, m.z + dz)
            if (!trackAir.has(k)) solid.add(k)
          }
        }
        const roofZ = m.z + sh
        if (roofZ <= GROUND_Z) {
          for (let j = 0; j < d; j++) {
            const [px, py] = railPoint(m, u, j)
            const k = packKey(Math.round(px - 0.5), Math.round(py - 0.5), roofZ)
            if (!trackAir.has(k)) solid.add(k)
          }
        }
      }
      continue
    }

    // Open vertical stair/escalator portals spanning distinct floors (skip 1 m step blocks).
    if ((m.type === 'stair' && !m.cfg?.block) || m.type === 'escalator') {
      const flights = m.type === 'stair' && m.cfg?.flights?.length ? m.cfg.flights : null
      const p0: Vec3i | undefined = flights ? flights[0]?.from : m.from
      const p1: Vec3i | undefined = flights ? flights[flights.length - 1]?.to : m.to
      if (!p0 || !p1) continue
      if (Math.abs(p1.z - p0.z) < 2) continue
      const high = p1.z > p0.z ? p1 : p0
      const low = p1.z > p0.z ? p0 : p1
      const a: AudioPoint = [high.x + 0.5, high.y + 0.5, high.z + 2.0]
      const b: AudioPoint = [low.x + 0.5, low.y + 0.5, low.z + 2.0]
      portals.push({
        a,
        b,
        shaftLen: Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]),
      })
    }
  }

  cached = { solid, portals }
  byStorey.set(sh, cached)
  return cached
}

registerDocumentCache((cells, modules, liveCells, liveModules) => {
  if (cells !== liveCells) concreteMapCache.delete(cells)
  if (modules !== liveModules) moduleAcousticsCache.delete(modules)
})

/** Build a fast cached concrete occluder for a station document. */
export function createAudioOccluder(
  data: Pick<StationData, 'cells' | 'modules' | 'storeyHeight'> | null | undefined,
  sliceTopZ?: number,
): AudioOccluder | null {
  if (!data) return null
  const cells = data.cells
  const modules: readonly Module[] = data.modules
  const map = concreteMapOf(cells)
  const modAcoustics = moduleAcousticsOf(modules, data.storeyHeight ?? STOREY_HEIGHT)
  const isGroundHole = groundHoleReader(cells, modules)
  return {
    sliceTopZ,
    portals: modAcoustics.portals,
    concreteScaleAt(x: number, y: number, z: number): number {
      const k = packKey(x, y, z)
      const authored = map.get(k)
      if (authored !== undefined && authored >= 1) return authored
      if (modAcoustics.solid.has(k)) return 1.0
      if (authored !== undefined) return authored
      if (z === GROUND_Z && !isGroundHole(x, y)) return 1.0
      return 0
    },
  }
}

/**
 * Measure total concrete thickness (in metres) along the straight 3D segment
 * from `from` to `to` using Amanatides–Woo voxel DDA on the 1 m station grid.
 * Stops early once `maxThickness` is reached.
 */
export function concreteThicknessBetween(
  from: AudioPoint,
  to: AudioPoint,
  occluder: AudioOccluder | null | undefined,
  maxThickness = CONCRETE_BLOCK_EPS,
): number {
  if (!occluder) return 0
  const dx = to[0] - from[0]
  const dy = to[1] - from[1]
  const dz = to[2] - from[2]
  const dist = Math.hypot(dx, dy, dz)
  if (!(dist > 0.1)) return 0

  const invD = 1 / dist
  const dirX = dx * invD
  const dirY = dy * invD
  const dirZ = dz * invD

  // Keep a small 5 cm clearance at both endpoints so a door/gate flush against a wall
  // or a listener standing near a wall does not self-occlude on its own boundary voxel.
  const tStart = Math.min(0.05, dist * 0.1)
  const tEnd = Math.max(tStart, dist - Math.min(0.05, dist * 0.1))
  if (tEnd <= tStart) return 0

  const sx = from[0] + dirX * tStart
  const sy = from[1] + dirY * tStart
  const sz = from[2] + dirZ * tStart

  let ix = Math.floor(sx)
  let iy = Math.floor(sy)
  let iz = Math.floor(sz)

  const stepX = dirX > 0 ? 1 : dirX < 0 ? -1 : 0
  const stepY = dirY > 0 ? 1 : dirY < 0 ? -1 : 0
  const stepZ = dirZ > 0 ? 1 : dirZ < 0 ? -1 : 0

  const tDeltaX = stepX !== 0 ? Math.abs(1 / dirX) : Infinity
  const tDeltaY = stepY !== 0 ? Math.abs(1 / dirY) : Infinity
  const tDeltaZ = stepZ !== 0 ? Math.abs(1 / dirZ) : Infinity

  let tMaxX = stepX > 0 ? tStart + (ix + 1 - sx) * tDeltaX : stepX < 0 ? tStart + (sx - ix) * tDeltaX : Infinity
  let tMaxY = stepY > 0 ? tStart + (iy + 1 - sy) * tDeltaY : stepY < 0 ? tStart + (sy - iy) * tDeltaY : Infinity
  let tMaxZ = stepZ > 0 ? tStart + (iz + 1 - sz) * tDeltaZ : stepZ < 0 ? tStart + (sz - iz) * tDeltaZ : Infinity

  const sliceTop = occluder.sliceTopZ
  let t = tStart
  let concrete = 0
  const maxSteps = Math.ceil(dist * 3) + 6

  for (let i = 0; i < maxSteps && t < tEnd; i++) {
    const tNext = Math.min(tEnd, tMaxX, tMaxY, tMaxZ)
    const seg = tNext - t
    if (seg > 1e-6 && (sliceTop === undefined || iz <= sliceTop)) {
      const scale = occluder.concreteScaleAt(ix, iy, iz)
      if (scale > 0) {
        concrete += seg * scale
        if (concrete >= maxThickness) return concrete
      }
    }
    t = tNext
    if (t >= tEnd) break
    if (tMaxX <= tMaxY && tMaxX <= tMaxZ) {
      ix += stepX
      tMaxX += tDeltaX
    } else if (tMaxY <= tMaxZ) {
      iy += stepY
      tMaxY += tDeltaY
    } else {
      iz += stepZ
      tMaxZ += tDeltaZ
    }
  }

  return concrete
}

export function isOccludedByConcrete(
  from: AudioPoint,
  to: AudioPoint,
  occluder: AudioOccluder | null | undefined,
): boolean {
  return concreteThicknessBetween(from, to, occluder, CONCRETE_BLOCK_EPS) >= CONCRETE_BLOCK_EPS
}

function pointAttenuation(distance: number, reference: number, radius: number): number {
  if (!(distance < radius)) return 0
  const fade = Math.max(0, Math.min(1, (radius - distance) / (radius * 0.2)))
  return (reference / Math.max(reference, distance)) * fade
}

/**
 * When direct line-of-sight crosses solid concrete, allow local acoustic diffraction
 * ONLY if the listener stands within `STAIR_PORTAL_RADIUS_M` (5 m) of an unoccluded
 * stair/escalator landing whose opposite landing has clear line-of-sight to the emitter.
 */
function diffractedPortalMix(
  listener: AudioPoint,
  right: AudioPoint,
  emitter: AudioPoint,
  level: number,
  profile: AudioDistanceProfile,
  occluder: AudioOccluder | null | undefined,
): { gain: number; pan: number } | null {
  const portals = occluder?.portals
  if (!portals || portals.length === 0) return null
  let bestGain = 0
  let bestPan = 0

  for (let i = 0; i < portals.length; i++) {
    const portal = portals[i]
    for (let dir = 0; dir < 2; dir++) {
      const near = dir === 0 ? portal.a : portal.b
      const far = dir === 0 ? portal.b : portal.a
      const dzNear = Math.abs(near[2] - listener[2])
      if (dzNear > 2.6) continue
      const dxNear = near[0] - listener[0]
      const dyNear = near[1] - listener[1]
      const horizNear = Math.hypot(dxNear, dyNear)
      if (horizNear >= STAIR_PORTAL_RADIUS_M) continue

      const dNear = Math.hypot(dxNear, dyNear, near[2] - listener[2])
      const dFar = Math.hypot(emitter[0] - far[0], emitter[1] - far[1], emitter[2] - far[2])
      const totalDist = dNear + portal.shaftLen + dFar
      if (totalDist >= profile.radius) continue

      if (isOccludedByConcrete(listener, near, occluder)) continue
      if (isOccludedByConcrete(far, emitter, occluder)) continue

      const openingFade = 1 - horizNear / STAIR_PORTAL_RADIUS_M
      const g = level * pointAttenuation(totalDist, profile.reference, profile.radius) * openingFade * STAIR_PORTAL_GAIN
      if (g > bestGain) {
        bestGain = g
        bestPan = dNear > 1e-4
          ? Math.max(-1, Math.min(1, (dxNear * right[0] + dyNear * right[1] + (near[2] - listener[2]) * right[2]) / dNear))
          : 0
      }
    }
  }

  return bestGain > 1e-5 ? { gain: bestGain, pan: bestPan } : null
}

export function sourceMix(
  position: AudioPoint,
  right: AudioPoint,
  source: AmbientSource,
  occluder?: AudioOccluder | null,
  walkMode = false,
): { gain: number; pan: number } {
  if (source.resolved) return { gain: source.resolved.gain, pan: source.resolved.pan }
  const dx = source.position[0] - position[0]
  const dy = source.position[1] - position[1]
  const dz = source.position[2] - position[2]
  const distance = Math.hypot(dx, dy, dz)
  const profile = (walkMode ? WALK_AMBIENT_PROFILES : EDITOR_AMBIENT_PROFILES)[source.kind]
  if (distance >= profile.radius) return { gain: 0, pan: 0 }
  if (occluder && isOccludedByConcrete(position, source.position, occluder)) {
    return diffractedPortalMix(position, right, source.position, source.level, profile, occluder) ?? { gain: 0, pan: 0 }
  }
  const gain = source.level * pointAttenuation(distance, profile.reference, profile.radius)
  const pan = distance ? Math.max(-1, Math.min(1, (dx * right[0] + dy * right[1] + dz * right[2]) / distance)) : 0
  return { gain, pan }
}

export function eventMix(
  position: AudioPoint,
  right: AudioPoint,
  event: AudioSceneEvent,
  occluder?: AudioOccluder | null,
  walkMode = false,
): { gain: number; pan: number } {
  if (event.resolved) return { gain: event.resolved.gain, pan: event.resolved.pan }
  const dx = event.position[0] - position[0]
  const dy = event.position[1] - position[1]
  const dz = event.position[2] - position[2]
  const distance = Math.hypot(dx, dy, dz)
  const profile = (walkMode ? WALK_EVENT_PROFILES : EDITOR_EVENT_PROFILES)[event.kind]
  if (distance >= profile.radius) return { gain: 0, pan: 0 }
  if (occluder && isOccludedByConcrete(position, event.position, occluder)) {
    return diffractedPortalMix(position, right, event.position, 1, profile, occluder) ?? { gain: 0, pan: 0 }
  }
  const gain = pointAttenuation(distance, profile.reference, profile.radius)
  const pan = distance ? Math.max(-1, Math.min(1, (dx * right[0] + dy * right[1] + dz * right[2]) / distance)) : 0
  return { gain, pan }
}

/**
 * Combine multiple simultaneous point emitters playing the same sound (e.g.
 * all open doors of a train, all motor/pantograph cars, distributed platform PA
 * speakers, or crowd clusters) into one effective `{ gain, pan }` at the listener
 * using incoherent acoustic power summation (`sqrt(sum(g_i^2))`).
 */
export function combineEmitters(
  listener: AudioPoint,
  right: AudioPoint,
  emitters: readonly { position: AudioPoint; level?: number }[],
  profile: AudioDistanceProfile,
  occluder?: AudioOccluder | null,
  maxGain = 1.0,
): { gain: number; pan: number; nearest: AudioPoint | null; audibleCount: number } {
  let energy = 0
  let panWeighted = 0
  let nearest: AudioPoint | null = null
  let bestGain = 0
  let audibleCount = 0

  for (let i = 0; i < emitters.length; i++) {
    const emitter = emitters[i]
    const p = emitter.position
    const dx = p[0] - listener[0]
    const dy = p[1] - listener[1]
    const dz = p[2] - listener[2]
    const distance = Math.hypot(dx, dy, dz)
    if (distance >= profile.radius) continue
    const level = emitter.level ?? 1
    let g: number
    let pan: number
    if (occluder && isOccludedByConcrete(listener, p, occluder)) {
      const viaPortal = diffractedPortalMix(listener, right, p, level, profile, occluder)
      if (!viaPortal) continue
      g = viaPortal.gain
      pan = viaPortal.pan
    } else {
      g = level * pointAttenuation(distance, profile.reference, profile.radius)
      pan = distance ? Math.max(-1, Math.min(1, (dx * right[0] + dy * right[1] + dz * right[2]) / distance)) : 0
    }
    if (g <= 1e-5) continue
    const g2 = g * g
    energy += g2
    panWeighted += g2 * pan
    audibleCount++
    if (g > bestGain) {
      bestGain = g
      nearest = p
    }
  }

  if (energy <= 0 || !nearest) return { gain: 0, pan: 0, nearest: null, audibleCount: 0 }
  return {
    gain: Math.min(maxGain, Math.sqrt(energy)),
    pan: Math.max(-1, Math.min(1, panWeighted / energy)),
    nearest,
    audibleCount,
  }
}

/** At most 256 passenger samples aggregated into bounded spatial clusters, occluded by concrete. */
export function crowdSound(
  buffer: ArrayLike<number>,
  count: number,
  camera: AudioPoint,
  stride = 6,
  sampleWeight = 1,
  right: AudioPoint = [1, 0, 0],
  occluder?: AudioOccluder | null,
  walkMode = false,
): AmbientSource | null {
  count = Math.min(count, Math.floor(buffer.length / stride))
  if (!count) return null
  const buckets = new Map<string, { x: number; y: number; z: number; count: number }>()
  const step = Math.max(1, Math.ceil(count / 256))
  for (let i = 0; i < count; i += step) {
    const o = i * stride
    const x = buffer[o], y = buffer[o + 1], z = buffer[o + 2]
    if (!Number.isFinite(x + y + z)) continue
    const key = `${Math.floor(x / 16)},${Math.floor(y / 16)},${Math.floor(z / 5)}`
    const bucket = buckets.get(key) ?? { x: 0, y: 0, z: 0, count: 0 }
    bucket.x += x
    bucket.y += y
    bucket.z += z
    bucket.count++
    buckets.set(key, bucket)
  }

  const profile = walkMode ? WALK_AMBIENT_PROFILES.crowd : EDITOR_AMBIENT_PROFILES.crowd
  const emitters: Array<{ position: AudioPoint; level: number }> = []
  for (const b of buckets.values()) {
    const level = Math.min(0.65, 0.12 + Math.log2(1 + b.count * step * sampleWeight) * 0.09)
    // Lift slightly above floor (+1.2 m mouth/head height) so cluster centroid is cleanly in open air.
    emitters.push({ position: [b.x / b.count, b.y / b.count, b.z / b.count + 1.2], level })
  }

  if (occluder || walkMode) {
    const combined = combineEmitters(camera, right, emitters, profile, occluder, 0.72)
    if (!combined.nearest || combined.gain <= 0) return null
    return {
      kind: 'crowd',
      position: combined.nearest,
      level: Math.min(0.65, combined.gain),
      resolved: { gain: combined.gain, pan: combined.pan },
    }
  }

  // Legacy unoccluded fallback (preserves exact compatibility for standalone unit calls without occluder).
  let best: AmbientSource | null = null
  let score = 0
  for (const e of emitters) {
    const source: AmbientSource = { kind: 'crowd', position: e.position, level: e.level }
    const gain = sourceMix(camera, right, source).gain
    if (gain > score) {
      score = gain
      best = source
    }
  }
  return best
}
