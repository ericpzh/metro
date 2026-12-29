import { PassengerDraws } from './passengerDraws.ts'
import * as THREE from 'three'
import { ANIME_META as meta } from './animeCrowdMeta.ts'
import { AgentRenderState } from '../sim/types.ts'
import { activityChoice, ACTIVITY_SAMPLES } from '../sim/activities.ts'
import type { CityStyle } from '../sim/cityStyles.ts'
import type { ModelDetail } from './detailPolicy.ts'
import {
  ANIME_BODY_ORDER,
  generateAnimePassenger,
  type AnimePassengerSpec,
} from './animePeopleGenerator.ts'
import {
  animeCrowdAssets,
  preloadAnimeCrowdAssets,
  releaseAnimeCrowdAssets,
  releaseAnimeCrowdTier,
  retainAnimeCrowdAssets,
} from './animeCrowdAssets.ts'
import { createAnimeCrowdMaterial, type AnimeDrawKind } from './animeCrowdMaterial.ts'

const WALK_CLIP_NAMES = ['WalkSlow', 'Walk', 'WalkFast'] as const
const ACTIVITY_CLIP_BASES: readonly string[] = [
  'Idle', 'Sit', 'Shop', 'Ticket', 'Vending', 'QR', 'Card', 'Escalator',
  'Lift', 'Toilet', 'Wash', 'Door', 'Wait', 'Queue', 'EscalatorLeft',
]
const HAND_SUFFIXES = ['', '_Right', '_Left'] as const

const outfitDefMap = new Map(meta.outfitDefs.map(d => [d.id, d]))

/** Modular Unity Anime People crowd library; see assets/PASSENGERS.md. */
export const PASSENGER_EYE_HEIGHT = 1.48
export const PASSENGER_WALK_FRAMES = meta.walkFrames
export const PASSENGER_WALK_PROFILES = meta.bodies[0].walkProfiles.map((p, i) => ({
  ...p,
  firstFrame: meta.bodies[0].clips[WALK_CLIP_NAMES[i]].startFrame,
}))
export const PASSENGER_STRIDE = PASSENGER_WALK_PROFILES[0].stride

export const PASSENGER_LIBRARY = meta.outfits.map(o => {
  const def = outfitDefMap.get(o.outfitId)!
  const isChild = o.body === 'boy' || o.body === 'girl'
  return {
    id: `${o.body}-${o.outfitId}`,
    body: o.body,
    bodyIndex: o.bodyIndex,
    outfit: o.outfitId,
    kind: def.kind,
    supportsBags: def.supportsBags,
    hasHat: def.hasHat,
    flared: def.flared,
    hasDrape: o.hasDrape,
    bagColorHex: def.bagColorHex,
    sheet: o.sheet,
    tileX: o.tileX,
    tileY: o.tileY,
    triangles: o.highTriangles,
    balancedTriangles: o.balancedTriangles,
    lowTriangles: o.lowTriangles,
    childEligible: isChild,
    adultEligible: !isChild,
    sourceSha256: meta.sourceSha256,
    recipeSha256: meta.recipeSha256,
  }
})

export const PASSENGER_OUTFITS = PASSENGER_LIBRARY.map(m => m.id)
export const PASSENGER_HAIRSTYLES = [...meta.hairLabels.female, ...meta.hairLabels.male]
export const PASSENGER_CHILD_OUTFITS = PASSENGER_LIBRARY.flatMap((m, i) => (m.childEligible ? [i] : []))
export const PASSENGER_ADULT_OUTFITS = PASSENGER_LIBRARY.flatMap((m, i) => (m.adultEligible ? [i] : []))

export const PASSENGER_HAS_LOW_DETAIL = true
export const PASSENGER_HAS_BALANCED_DETAIL = true
export const PASSENGER_FULL_TRIANGLES = meta.tiers.high.outfits.maxTriangles
export const PASSENGER_BALANCED_TRIANGLES = meta.tiers.balanced.outfits.maxTriangles
export const PASSENGER_LOW_TRIANGLES = meta.tiers.low.outfits.maxTriangles

export type PassengerAppearance = [outfit: number, height: number, depth: number, width: number, tone: number]
export type PassengerDetail = ModelDetail | 'full'

function normalizePassengerDetail(detail: PassengerDetail): ModelDetail {
  return detail === 'full' ? 'high' : detail
}

const specScratch: Partial<AnimePassengerSpec> = {}

/** Identity-stable passenger appearance tuple for CrowdSystem hot paths. */
export function passengerAppearance(id: number, out: PassengerAppearance = [0, 0, 0, 0, 0]): PassengerAppearance {
  const spec = generateAnimePassenger(id, specScratch)
  out[0] = spec.outfitIndex
  out[1] = spec.heightScale
  out[2] = spec.depthScale
  out[3] = spec.widthScale
  out[4] = spec.tone
  return out
}

/** Full deterministic anime passenger recipe (body, outfit, hair, dye, bag, scales). */
export function passengerSpec(id: number, out?: Partial<AnimePassengerSpec>): AnimePassengerSpec {
  return generateAnimePassenger(id, out)
}

/** Narrow escalator runs switch belts when the requested hand carries a purse/handbag; wide runs drop the reach so the free arm never extends into the middle of the belt. */
export function passengerDisplayedActivity(kind: number, idOrBagSide: number | string, time = 0): number {
  let bagType: string
  let bagSide: string
  if (typeof idOrBagSide === 'string') {
    bagType = idOrBagSide === 'left' || idOrBagSide === 'right' ? 'purse' : 'none'
    bagSide = idOrBagSide
  } else {
    const spec = generateAnimePassenger(idOrBagSide, specScratch)
    bagType = spec.bagType
    bagSide = spec.bagSide
  }
  if (bagType === 'purse' || bagType === 'handbag') {
    const right = bagSide === 'right'
    const wide = Math.floor(((time / 10) * (ACTIVITY_SAMPLES - 1) + 0.01) / 6) % 2 === 1
    if ((kind === 7 && right) || (kind === 14 && !right)) return wide ? 0 : (kind === 7 ? 14 : 7)
  }
  return kind
}

/** 0 = default/two hands, 1 = right only, 2 = left only. A hand-held bag reserves its hand (except seated/wash where it is set down). */
export function passengerActionMode(kind: number, _outfit: number, id: number, preferred = 0): number {
  if (kind === 0 || kind === 1 || kind === 9 || kind === 10 || kind === 12 || kind === 13) return 0
  const spec = generateAnimePassenger(id, specScratch)
  if (spec.bagType === 'purse' || spec.bagType === 'handbag') return spec.bagSide === 'right' ? 2 : 1
  if (preferred === 1 || preferred === 2) return preferred
  if (kind === 7) return 1
  if (kind === 14) return 2
  return activityChoice(id, 0x6a09e667 ^ (kind * 0x45d9f3b)) < 0.5 ? 1 : 2
}

/** Pack hand mode beside the gait profile. */
export function passengerActionChannel(kind: number, outfit: number, id: number, profile: number, preferred = 0): number {
  return profile + PASSENGER_WALK_PROFILES.length * passengerActionMode(kind, outfit, id, preferred)
}

/** First frame in clips.bin for a given body and walk profile (0=slow, 1=medium, 2=fast). */
export function passengerWalkFirstFrame(profile = 0, bodyIndex = 0): number {
  const body = meta.bodies[bodyIndex] ?? meta.bodies[0]
  const name = WALK_CLIP_NAMES[profile] ?? 'Walk'
  return body.clips[name].startFrame
}

/** Resolve global clip frame indices, blend factor, and mode/drape for a passenger activity. */
export function passengerActivityClip(
  bodyIndex: number,
  kind: number,
  time: number,
  handMode: number,
  out: [number, number, number, number] = [0, 0, 0, 0],
  modern = false,
  panel?: 'wallStart' | 'kioskStart',
): [number, number, number, number] {
  if (kind <= 0 || kind >= ACTIVITY_CLIP_BASES.length) {
    out[0] = 0; out[1] = 0; out[2] = 0; out[3] = 0
    return out
  }
  const body = meta.bodies[bodyIndex] ?? meta.bodies[0]
  const base = ACTIVITY_CLIP_BASES[kind]
  const suffix = HAND_SUFFIXES[handMode] ?? ''
  const clip = body.clips[`${base}${suffix}`] ?? body.clips[base] ?? body.clips.Idle
  const dur = Math.max(clip.duration, 0.001)
  const t = clip.loop ? (((time % dur) + dur) % dur) : Math.max(0, Math.min(dur, time))
  const exact = clip.loop
    ? (t / dur) * clip.frames
    : (t / dur) * Math.max(1, clip.frames - 1)
  const f0 = Math.floor(exact) % clip.frames
  const f1 = clip.loop ? (f0 + 1) % clip.frames : Math.min(clip.frames - 1, f0 + 1)

  const start = (modern ? clip.modernStart : panel ? clip[panel] : undefined) ?? clip.startFrame
  out[0] = start + f0
  out[1] = start + f1
  out[2] = exact - Math.floor(exact)

  // QR (5), Card (6), and Door (11) overlay upper-body/arm gestures on top of walking legs
  if (kind === 5 || kind === 6 || kind === 11) {
    out[3] = 3.0
    return out
  }

  // Sit (1) and Toilet (9) drive smooth SeatedDrape skirt morph weights (encoded as 1.0 + drape)
  let drape = 0
  if (kind === 1 || kind === 9) {
    const curve = body.sitDrapeCurves[base]
    if (curve && curve.length > 0) {
      const idx = Math.max(0, Math.min(curve.length - 1, (t / dur) * (curve.length - 1)))
      const a = Math.floor(idx)
      const b = Math.min(curve.length - 1, a + 1)
      drape = curve[a] * (1 - (idx - a)) + curve[b] * (idx - a)
    }
  }
  out[3] = 1.0 + drape
  return out
}

export function passengerCornersFor(detail: PassengerDetail, kind: AnimeDrawKind = 'outfit'): number {
  const tier = meta.tiers[normalizePassengerDetail(detail)]
  return (kind === 'outfit' ? tier.outfits.maxTriangles
    : kind === 'hair' ? tier.hairs.maxTriangles
    : kind === 'bag' ? tier.bags.maxTriangles
    : tier.staff.maxTriangles) * 3
}

/** Build the indexed vertex-pulling geometry for one modular anime draw pool. */
export function passengerBody(detail: PassengerDetail | boolean = 'high', kind: AnimeDrawKind = 'outfit'): THREE.BufferGeometry {
  const resolved: PassengerDetail = typeof detail === 'boolean' ? (detail ? 'low' : 'high') : detail
  const corners = passengerCornersFor(resolved, kind)
  const geometry = new THREE.BufferGeometry()
  const idxArr = corners > 65535
    ? Uint32Array.from({ length: corners }, (_, i) => i)
    : Uint16Array.from({ length: corners }, (_, i) => i)
  geometry.setIndex(new THREE.BufferAttribute(idxArr, 1))
  // Lightweight placeholder positions for Three.js bounding/raycast metadata; GPU shader pulls exact skinned verts.
  const pos = new Float32Array(corners * 3)
  if (corners >= 3) {
    pos[0] = -0.25; pos[1] = -0.25; pos[2] = 0
    pos[3] = 0.25; pos[4] = 0.25; pos[5] = 1.78
  }
  geometry.setAttribute('position', new THREE.BufferAttribute(pos, 3))
  geometry.setAttribute('passengerVertex', new THREE.BufferAttribute(Float32Array.from({ length: corners }, (_, i) => i), 1))
  geometry.boundingBox = new THREE.Box3(new THREE.Vector3(-0.35, -0.35, 0), new THREE.Vector3(0.35, 0.35, 1.82))
  geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0, 0.91), 1.05)
  return geometry
}

export function passengerMaterial(
  detail: PassengerDetail = 'high',
  kind: AnimeDrawKind = 'outfit',
  city: CityStyle = 'guangzhou',
): THREE.MeshBasicMaterial {
  return createAnimeCrowdMaterial(kind, normalizePassengerDetail(detail), city)
}

/** Create one GPU-skinned modular anime InstancedMesh (body/outfit, hair, bag, or staff). */
export function passengerMesh(
  capacity: number,
  detail: PassengerDetail = 'high',
  kind: AnimeDrawKind = 'outfit',
  city: CityStyle = 'guangzhou',
): THREE.InstancedMesh {
  const tier = normalizePassengerDetail(detail)
  const geometry = passengerBody(tier, kind)

  const pose = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 4), 4)
  pose.setUsage(THREE.DynamicDrawUsage)
  geometry.setAttribute('passengerPose', pose)

  const activity = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 4), 4)
  activity.setUsage(THREE.DynamicDrawUsage)
  geometry.setAttribute('passengerActivity', activity)

  // animePart = (partIndex, bodyIndex, hairColorIndex, tone)
  const part = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 4), 4)
  part.setUsage(THREE.DynamicDrawUsage)
  geometry.setAttribute('animePart', part)

  // animeTile = (tileX, tileY, sheetIndex, reserved)
  const tile = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 4), 4)
  tile.setUsage(THREE.DynamicDrawUsage)
  geometry.setAttribute('animeTile', tile)

  // Retain per-instance outfit & level records for inspection & test parity
  const outfit = new THREE.InstancedBufferAttribute(new Float32Array(capacity), 1)
  geometry.setAttribute('passengerOutfit', outfit)

  const level = new THREE.InstancedBufferAttribute(new Float32Array(capacity), 1)
  level.setUsage(THREE.DynamicDrawUsage)
  geometry.setAttribute('passengerLevel', level)

  const material = passengerMaterial(tier, kind, city)
  const mesh = new THREE.InstancedMesh(geometry, material, capacity)
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage)
  mesh.frustumCulled = false
  mesh.count = 0
  mesh.setColorAt(0, new THREE.Color(1, 1, 1))
  new PassengerDraws(mesh, kind, tier)
  mesh.userData.disposePassenger = () => {}
  return mesh
}

export function retainPassengerAssets(): void {
  retainAnimeCrowdAssets()
}

export function releasePassengerAssets(): void {
  releaseAnimeCrowdAssets()
}

export function preloadPassengerAssets(detail: PassengerDetail = 'high', city: unknown = 'guangzhou'): Promise<void> {
  return preloadAnimeCrowdAssets(normalizePassengerDetail(detail), city)
}

export function releasePassengerTier(detail: PassengerDetail): void {
  releaseAnimeCrowdTier(normalizePassengerDetail(detail))
}

export function subscribePassengerAssets(listener: () => void): () => void {
  return animeCrowdAssets.subscribe(listener)
}

/** Stair travel includes rise; transported passengers keep planted feet. */
export function passengerWalkDistance(state: number, dx: number, dy: number, dz: number): number {
  return state === AgentRenderState.Riding ? 0 : Math.hypot(dx, dy, state === AgentRenderState.StairWalking ? dz : 0)
}

/** Travel-driven gait: returns global [frameA, frameB, frac, weight] in clips.bin for the given body & profile. */
export function passengerFrames(
  distance: number,
  phase: number,
  weight: number,
  out: [number, number, number, number] = [0, 0, 0, 0],
  profile = 0,
  bodyIndex = 0,
): [number, number, number, number] {
  const walk = PASSENGER_WALK_PROFILES[profile] ?? PASSENGER_WALK_PROFILES[0]
  const firstFrame = passengerWalkFirstFrame(profile, bodyIndex)
  const frame = (((phase + distance / walk.stride) % 1) + 1) % 1 * PASSENGER_WALK_FRAMES
  const first = Math.floor(frame)
  out[0] = firstFrame + first
  out[1] = firstFrame + ((first + 1) % PASSENGER_WALK_FRAMES)
  out[2] = frame - first
  out[3] = weight
  return out
}

export { ANIME_BODY_ORDER }
