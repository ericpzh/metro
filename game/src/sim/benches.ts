import { msg } from './i18n.ts'
// Bench variants — the 装饰 座椅 pieces, GAME-SPEC §5.7.
//
// A bench is a free-standing seat whose run is `w` cells along its local +x and
// whose look is one of two families: a plain stainless bench with no back (the
// platform bench) or an upholstered individual seat with a back and arm rests
// that chains into a row. This one table is shared by the builder (the module it
// creates), the placement/collision helpers, the renderer and the palette
// thumbnails, so a variant cannot describe itself differently in two places.
// Pure data — no three, no DOM.

import type { BenchVariant } from './types.ts'

export interface BenchSpec {
  variant: BenchVariant
  /** Palette label shown in the 装饰 sub-menu. */
  label: string
  /** Which family the model draws: a plain steel bench or a backed seat. */
  style: 'steel' | 'seat' | 'wood' | 'office'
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
}

/** Every variant, in palette order. */
export const BENCH_VARIANTS: readonly BenchVariant[] = ['steel-1', 'steel-2', 'seat-1', 'seat-2', 'wood-1', 'wood-2', 'office-1']

/** Unstyled booth fit-out seats are office chairs, including seats in older saves. */
export function benchSpec(variant: BenchVariant | undefined, auto = false): BenchSpec {
  return BENCH_SPECS[variant ?? (auto ? 'office-1' : 'steel-1')] ?? BENCH_SPECS['steel-1']
}
