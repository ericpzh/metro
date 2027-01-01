import { msg } from './i18n.ts'
import { rotateLocal } from './track.ts'
import { axisStep } from './blockAxis.ts'
import type { Module } from './types.ts'

export type VendingVariant = 'wide' | 'atm'
type Vending = Extract<Module, { type: 'vending' }>

export const VENDING_MACHINES = {
  vending: { label: msg('vending_machine'), width: 1, depth: .732, height: 1.9 },
  'vending-wide': { label: msg('vending_machine_wide'), width: 2, depth: .8, height: 2.1 },
  atm: { label: msg('atm'), width: 1, depth: .8, height: 2.1 },
} as const

export function vendingPaletteId(variant?: VendingVariant): keyof typeof VENDING_MACHINES {
  if (variant === 'wide') return 'vending-wide'
  if (variant === 'atm') return 'atm'
  return 'vending'
}

export function vendingSpec(variant?: VendingVariant) {
  return VENDING_MACHINES[vendingPaletteId(variant)]
}

export function vendingCells(mod: Vending): Array<[number, number]> {
  const cells: Array<[number, number]> = [[mod.x, mod.y]]
  if (mod.cfg.variant === 'wide') {
    const [dx, dy] = rotateLocal(mod.rot, 1, 0)
    cells.push(axisStep(mod.x, mod.y, mod.z, mod.axis, dx, dy))
  }
  return cells
}
