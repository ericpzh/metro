import { ANIME_META as meta } from './animeCrowdMeta.ts'
import type { ModelDetail } from './detailPolicy.ts'
import { disposeAnimeCrowdAssets, releaseAnimeCrowdTier } from './animeCrowdAssets.ts'

export type ActivityDetail = ModelDetail | 'full'

function normalizeActivityDetail(detail: ActivityDetail): ModelDetail {
  return detail === 'full' ? 'high' : detail
}

/** Per-outfit seated-drape capability flags matching the anime-people catalogue. */
export const PASSENGER_ACTIVITY_GARMENTS: readonly (readonly [number, number])[] = meta.outfits.map(
  o => (o.hasDrape ? [0.22, 0.64] : [0, 0]) as readonly [number, number],
)

export function releasePassengerActivityTier(detail: ActivityDetail): void {
  releaseAnimeCrowdTier(normalizeActivityDetail(detail))
}

export function disposePassengerActivities(): void {
  disposeAnimeCrowdAssets()
}

/** Camera and picking follow the exact baked seated pelvis of each anime body. */
export function passengerActivityOffset(
  kind: number,
  time: number,
  _height: number,
  out: number[],
  bodyIndex = 0,
): number[] {
  out[0] = 0
  out[1] = 0
  out[2] = 0
  if (kind !== 1 && kind !== 9) return out
  const body = meta.bodies[bodyIndex] ?? meta.bodies[0]
  const clipName = kind === 9 ? 'Toilet' : 'Sit'
  const clip = body.clips[clipName]
  const curve = body.sitDrapeCurves[clipName]
  const offsets = body.seatedPelvisOffsets[clipName]
  if (!clip || !offsets || offsets.length === 0) return out

  const frac = Math.max(0, Math.min(1, time / Math.max(clip.duration, 0.001)))
  const exact = frac * (offsets.length - 1)
  const a = Math.floor(exact)
  const b = Math.min(offsets.length - 1, a + 1)
  const blend = exact - a
  for (let axis = 0; axis < 3; axis++) {
    out[axis] = offsets[a][axis] * (1 - blend) + offsets[b][axis] * blend
  }
  void curve
  return out
}
