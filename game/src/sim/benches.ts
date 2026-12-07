import { msg } from './i18n.ts'
// Bench variants — the 装饰 座椅 pieces, GAME-SPEC §5.7.
//
// A bench is a free-standing seat whose run is `w` cells along its local +x and
// whose style determines the geometry and material. This table is shared by the builder (the module it
// creates), the placement/collision helpers, the renderer and the palette
// thumbnails, so a variant cannot describe itself differently in two places.
// Pure data — no three, no DOM.

import type { BenchVariant } from './types.ts'

export interface BenchSpec {
  variant: BenchVariant
  /** Palette label shown in the 装饰 sub-menu. */
  label: string
  /** Which seating family the model draws. */
  style: 'steel' | 'seat' | 'perforated' | 'wood' | 'office'
  /** Run length in cells along the module's local +x (1 m or 2 m). */
  w: number
}

export const BENCH_SPECS: Record<BenchVariant, BenchSpec> = {
  'wood-1': { variant: 'wood-1', label: msg('wooden_bench'), style: 'wood', w: 1 },
  'wood-2': { variant: 'wood-2', label: msg('wooden_bench'), style: 'wood', w: 2 },
  'office-1': { variant: 'office-1', label: msg('office_chair'), style: 'office', w: 1 },
  'steel-1': { variant: 'steel-1', label: msg('stainless_steel_1_m'), style: 'steel', w: 1 },
  'steel-2': { variant: 'steel-2', label: msg('stainless_steel_2_m'), style: 'steel', w: 2 },
  'seat-1': { variant: 'seat-1', label: msg('backed_seat_1_m'), style: 'seat', w: 1 },
  'seat-2': { variant: 'seat-2', label: msg('linked_seats_2_m'), style: 'seat', w: 2 },
  'perforated-1': { variant: 'perforated-1', label: msg('perforated_seats'), style: 'perforated', w: 1 },
  'perforated-2': { variant: 'perforated-2', label: msg('perforated_seats'), style: 'perforated', w: 2 },
}

/** Every variant, in palette order. */
export const BENCH_VARIANTS: readonly BenchVariant[] = ['steel-1', 'steel-2', 'seat-1', 'seat-2', 'perforated-1', 'perforated-2', 'wood-1', 'wood-2', 'office-1']

/** Unstyled booth fit-out seats are office chairs, including seats in older saves. */
export function benchSpec(variant: BenchVariant | undefined, auto = false): BenchSpec {
  return BENCH_SPECS[variant ?? (auto ? 'office-1' : 'steel-1')] ?? BENCH_SPECS['steel-1']
}

export const LINKED_SEAT_PITCH = .60

/** Seat centres along local +x from the centre of the first occupied cell. */
export function benchSeatXs(spec: BenchSpec): readonly number[] {
  if (spec.w === 1) return [0]
  if (spec.style === 'seat' || spec.style === 'perforated') {
    return [.5 - LINKED_SEAT_PITCH, .5, .5 + LINKED_SEAT_PITCH]
  }
  return [0, 1]
}
