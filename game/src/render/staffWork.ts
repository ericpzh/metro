import * as THREE from 'three'
import asset from '../assets/staff-work.json' with { type: 'json' }
import type { StaffTask } from '../sim/stationStaff.ts'
import { decodePassengerBytes } from './passengerAtlas.ts'

export type StaffWorkClip = StaffTask | 'driver' | 'expressDriver' | 'bin' | 'door'
const clipIndices = new Map(asset.clips.map((name, index) => [name, index]))
const width = 1024
let palette: THREE.DataTexture | undefined
const clocks = new WeakMap<THREE.Material, { value: number }>()

// Negative activity IDs are reserved for staff work. Ordinary passenger IDs keep their existing atlas.
export function staffWorkAction(clip: StaffWorkClip): number {
  return -1 - clipIndices.get(clip)!
}

export function staffWorkDuration(clip: StaffWorkClip): number {
  return asset.durations[clipIndices.get(clip)!]
}

export function staffWorkPhase(id: string, clip: StaffWorkClip): number {
  let hash = 2166136261
  for (let i = 0; i < id.length; i++) hash = Math.imul(hash ^ id.charCodeAt(i), 16777619)
  return (hash >>> 0) / 0x100000000 * staffWorkDuration(clip)
}

export function bindStaffWorkClock(material: THREE.Material): { value: number } {
  const clock = { value: 0 }
  clocks.set(material, clock)
  return clock
}

export function setStaffWorkTime(material: THREE.Material, seconds: number): void {
  clocks.get(material)!.value = seconds
}

export function disposeStaffWork(): void {
  palette?.dispose()
  palette = undefined
}

export function staffWorkShader(): { palette: THREE.DataTexture; source: string } {
  if (!palette) {
    const matrices = new Float32Array(decodePassengerBytes(asset.matrices, asset.encoding).buffer)
    const rows = Math.ceil(matrices.length / (width * 4))
    const pixels = new Float32Array(width * rows * 4)
    pixels.set(matrices)
    palette = new THREE.DataTexture(pixels, width, rows, THREE.RGBAFormat, THREE.FloatType)
    palette.needsUpdate = true
  }
  const lastFrame = asset.samples - 1, stride = asset.boneNames.length * 4
  return { palette, source: `
    uniform sampler2D staffWorkPalette;
    uniform float staffWorkTime;
    vec4 staffWorkTexel(float index) {
      return texelFetch(staffWorkPalette, ivec2(int(index) % ${width}, int(index) / ${width}), 0);
    }
    mat4 staffWorkBone(float bone) {
      float clip = -1.0 - passengerActivity.x;
      const float durations[${asset.durations.length}] = float[](${asset.durations.map(d => d.toFixed(1)).join(', ')});
      float duration = durations[int(clip)];
      // The cleaner samples a timed visit. Fixed posts sample the shared clock plus an identity phase.
      float time = passengerActivity.z > .5 ? clamp(passengerActivity.y, 0.0, duration)
        : mod(staffWorkTime + passengerActivity.y, duration);
      float frame = time / duration * ${lastFrame.toFixed(1)};
      float start = clip * ${(stride * asset.samples).toFixed(1)} + bone * 4.0;
      float a = start + floor(frame) * ${stride.toFixed(1)};
      float b = start + min(floor(frame) + 1.0, ${lastFrame.toFixed(1)}) * ${stride.toFixed(1)};
      float blend = fract(frame);
      return mat4(mix(staffWorkTexel(a), staffWorkTexel(b), blend),
        mix(staffWorkTexel(a+1.0), staffWorkTexel(b+1.0), blend),
        mix(staffWorkTexel(a+2.0), staffWorkTexel(b+2.0), blend),
        mix(staffWorkTexel(a+3.0), staffWorkTexel(b+3.0), blend));
    }
  ` }
}
