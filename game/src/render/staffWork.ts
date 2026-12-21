import type * as THREE from 'three'
import { ANIME_META as meta } from './animeCrowdMeta.ts'
import type { StaffTask } from '../sim/stationStaff.ts'
import { hashString } from '../sim/rng.ts'
import { setAnimeMaterialStaffTime } from './animeCrowdMaterial.ts'

export type StaffWorkClip = StaffTask | 'driver' | 'expressDriver' | 'bin' | 'door'

const clipIndices = new Map<string, number>(meta.staffClipNames.map((name, index) => [name, index]))

// Negative activity IDs are reserved for staff work clips in the shared GPU bone palette.
export function staffWorkAction(clip: StaffWorkClip): number {
  return -1 - (clipIndices.get(clip) ?? 0)
}

export function staffWorkDuration(clip: StaffWorkClip): number {
  return meta.staffClips.woman[clip]?.duration ?? 8
}

export function staffWorkPhase(id: string, clip: StaffWorkClip): number {
  return (hashString(`${id}:${clip}`) / 0x100000000) * staffWorkDuration(clip)
}

export function setStaffWorkTime(material: THREE.Material, seconds: number): void {
  setAnimeMaterialStaffTime(material, seconds)
}

export function disposeStaffWork(): void {
  // Staff clips live in the shared anime clips.bin GPU palette; disposed with animeCrowdAssets.
}
