export type RechargeVariant = 'recharge' | 'recharge-wall'

export function rechargeVariant(id: string): RechargeVariant | undefined {
  if (id === 'tvm-recharge') return 'recharge'
  if (id === 'tvm-recharge-wall') return 'recharge-wall'
  return undefined
}

export function ticketMachinePaletteId(variant?: RechargeVariant): string {
  if (variant === 'recharge' || variant === 'recharge-wall') return `tvm-${variant}`
  return 'tvm'
}

export const RECHARGE_KIOSK = { depth: 0.56, top: 2.02 } as const
export const WALL_RECHARGE = { width: 0.68, depth: 0.25, bottom: 0.75, top: 1.7 } as const
