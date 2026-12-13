import { msg, type MessageKey } from './i18n.ts'

/**
 * The three directions a discrete size tile can name. Width runs 窄 → 宽,
 * length 短 → 长 and height 矮 → 高; every tile with 2–7 options reads its names
 * from the matching ladder below.
 */
export type SizeAxis = 'width' | 'length' | 'height'

// One ladder per axis and option count. The 6-rung ladder has no 中; the 7-rung
// puts it dead centre. This is the shared UI scale for every size tile that
// fits it.
const SCALES: Record<SizeAxis, Record<number, readonly MessageKey[]>> = {
  width: {
    2: ['narrow', 'wide'],
    3: ['narrow', 'medium', 'wide'],
    4: ['extra_narrow', 'narrow', 'wide', 'extra_wide'],
    5: ['extra_narrow', 'narrow', 'medium', 'wide', 'extra_wide'],
    6: ['narrowest', 'extra_narrow', 'narrow', 'wide', 'extra_wide', 'widest'],
    7: ['narrowest', 'extra_narrow', 'narrow', 'medium', 'wide', 'extra_wide', 'widest'],
  },
  length: {
    2: ['short', 'long'],
    3: ['short', 'medium', 'long'],
    4: ['ultra_short', 'short', 'long', 'ultra_long'],
    5: ['ultra_short', 'short', 'medium', 'long', 'ultra_long'],
    6: ['shortest', 'ultra_short', 'short', 'long', 'ultra_long', 'longest'],
    7: ['shortest', 'ultra_short', 'short', 'medium', 'long', 'ultra_long', 'longest'],
  },
  height: {
    2: ['low', 'tall'],
    3: ['low', 'medium', 'tall'],
    4: ['extra_low', 'low', 'tall', 'extra_high'],
    5: ['extra_low', 'low', 'medium', 'tall', 'extra_high'],
    6: ['lowest', 'extra_low', 'low', 'tall', 'extra_high', 'highest'],
    7: ['lowest', 'extra_low', 'low', 'medium', 'tall', 'extra_high', 'highest'],
  },
}

/** One rung's name for a `count`-option size tile on `axis`; values are clamped. */
export function sizeScaleLabel(axis: SizeAxis, index: number, count: number): string {
  const rungs = SCALES[axis][count] ?? SCALES[axis][3]
  const safeIndex = Number.isFinite(index) ? Math.round(index) : 0
  return msg(rungs[Math.max(0, Math.min(rungs.length - 1, safeIndex))])
}
