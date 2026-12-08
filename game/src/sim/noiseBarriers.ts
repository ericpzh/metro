import { bridgeBarrierTop } from './structures.ts'
import type { Module } from './types.ts'
import { PSD_WALL_OFFSET } from './constants.ts'
import { normRot, rotateLocal } from './track.ts'

export type NoiseBarrierVariant = 'bridge-railing' | 'sound-barrier-half' | 'sound-barrier'

/** Which open ends along a ground sound barrier's local x axis need vertical cap beams. */
export interface NoiseBarrierCaps {
  start: boolean
  end: boolean
}

/** Same edge of a floor tile as a screen door facing local -y. R selects its side. */
export function noiseBarrierOffset(rot: number | undefined): [number, number] {
  return rotateLocal(rot, 0, -PSD_WALL_OFFSET)
}

export function noiseBarrierVariant(mod: Extract<Module, { type: 'fence' }>): NoiseBarrierVariant | null {
  const variant = mod.cfg.variant
  return variant === 'bridge-railing' || variant === 'sound-barrier-half' || variant === 'sound-barrier' ? variant : null
}

export function noiseBarrierHeight(variant: NoiseBarrierVariant): number {
  return variant === 'bridge-railing' ? 0.74 : bridgeBarrierTop(variant) - 0.5
}

/**
 * True when two fence records are both ground sound barriers on the same
 * elevation and the exact same edge location in their blocks (`normRot` equal,
 * so both stand at the same `±0.34 m` offset along the same axis).
 */
export function noiseBarrierAligned(
  a: Extract<Module, { type: 'fence' }>,
  b: Extract<Module, { type: 'fence' }>,
): boolean {
  return a.z === b.z && !!noiseBarrierVariant(a) && !!noiseBarrierVariant(b) && normRot(a.rot) === normRot(b.rot)
}

/**
 * Resolve which open ends of a ground sound barrier need vertical capping beams.
 * An end only joins a neighbouring sound barrier on the exact same edge location
 * in the adjacent cell (`normRot` equal) whose height is at least as tall as
 * this piece (so a taller barrier never leaves its upper edge uncapped against
 * a shorter one).
 */
export function noiseBarrierCaps(
  mod: Extract<Module, { type: 'fence' }>,
  fencesAt: (x: number, y: number, z: number) => readonly Extract<Module, { type: 'fence' }>[],
): NoiseBarrierCaps {
  const variant = noiseBarrierVariant(mod)
  if (!variant) return { start: false, end: false }
  const rot = normRot(mod.rot)
  const [ax, ay] = rotateLocal(rot, 1, 0)
  const ownHeight = noiseBarrierHeight(variant)
  const continues = (x: number, y: number): boolean => fencesAt(x, y, mod.z).some((other) => {
    const otherVariant = noiseBarrierVariant(other)
    return !!otherVariant && normRot(other.rot) === rot && noiseBarrierHeight(otherVariant) >= ownHeight - 1e-6
  })
  return {
    start: !continues(mod.x - ax, mod.y - ay),
    end: !continues(mod.x + ax, mod.y + ay),
  }
}
