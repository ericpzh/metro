import { RECHARGE_KIOSK } from './ticketMachines.ts'
import type { Module } from './types.ts'
import { rotateLocal } from './track.ts'
import { moduleRot } from './blockAxis.ts'
import { moduleAlignWorldOffset } from './moduleAlign.ts'
import { benchSeatXs, benchSpec } from './benches.ts'
import { isHotFoodCounter, shelfSpec } from './shelves.ts'
import { edgeDecorCurtainOffset } from './placement.ts'

export interface ActivityStop {
  id: string
  moduleId?: string
  node: number
  kind: 'tvm' | 'vending' | 'bench' | 'retail' | 'shop' | 'booth' | 'shelf' | 'cubicle' | 'sink'
  /** Body root on the walk surface; yaw turns crowd local +x forward. */
  x?: number
  y?: number
  yaw?: number
  activity?: number
  duration?: number
  server?: number
  /** Explicit room trips remain valid, but offices/restroom shells are not shops. */
  publicShop?: boolean
}

/** Same local origins as PieceBuilder.placeLocal[AtEdge] and BenchModel. */
export function activityStopPlaces(mod: Module, modules: readonly Module[]): Omit<ActivityStop, 'node'>[] {
  const centeredCounter = mod.type === 'shelf' && isHotFoodCounter(mod.cfg.variant)
  const wallRecharge = mod.type === 'tvm' && mod.cfg.variant === 'recharge-wall'
  let kind: ActivityStop['kind'], activity: number, duration: number, y: number, x = 0, facing = -Math.PI / 2
  let seatXs: readonly number[] | undefined
  switch (mod.type) {
    case 'tvm': {
      kind = mod.type; activity = 3; duration = 24
      y = wallRecharge ? .55 : mod.cfg.variant === 'recharge' ? .5 - RECHARGE_KIOSK.depth / 2 - .75 : .2 - .75
      facing = wallRecharge ? -Math.PI / 2 : Math.PI / 2
      break
    }
    case 'vending':
      if (mod.cfg.variant === 'atm') return []
      kind = mod.type; activity = 4; duration = 12; facing = Math.PI / 2
      x = mod.cfg.variant === 'wide' ? 1 : 0
      y = mod.cfg.variant === 'wide' ? -.65 : -.60
      break
    case 'shelf': kind = mod.type; activity = 2; duration = 18; y = centeredCounter ? -.8 : .5 - shelfSpec(mod.cfg.variant).depth / 2 - .8; facing = Math.PI / 2; break
    case 'bench': kind = mod.type; activity = 1; duration = 45; y = .075 + .13; facing = Math.PI / 2; seatXs = benchSeatXs(benchSpec(mod.cfg.variant)); break
    case 'cubicle': kind = mod.type; activity = 9; duration = 55; y = -.26; break
    case 'sink': kind = mod.type; activity = 10; duration = 16; y = .22; break
    default: return []
  }
  const wallFace = wallRecharge ? mod.cfg.wallFace : undefined
  if (wallFace) {
    const angle = wallFace.turn * Math.PI / 2
    const baseX = mod.x + wallFace.x - Math.sin(angle) * 0.5
    const baseY = mod.y + wallFace.y + Math.cos(angle) * 0.5
    const [dx, dy] = rotateLocal(wallFace.turn, x, y)
    return [{
      id: mod.id,
      moduleId: mod.id,
      kind,
      activity,
      duration,
      x: baseX + dx,
      y: baseY + dy,
      yaw: facing + angle,
    }]
  }
  const rot = moduleRot(mod)
  const [ox, oy] = mod.railOffset ?? [0, 0]
  const [ax, ay] = moduleAlignWorldOffset(mod)
  const [cx, cy] = !wallRecharge && !centeredCounter && ['tvm', 'vending', 'shelf', 'sink'].includes(mod.type) ? edgeDecorCurtainOffset(modules, mod) : [0, 0]
  return (seatXs ?? [x]).map((localX, slot) => {
    const [dx, dy] = rotateLocal(rot, localX, y)
    return {
      id: slot ? `${mod.id}:seat${slot}` : mod.id,
      moduleId: mod.id,
      kind,
      activity,
      duration,
      x: mod.x + .5 + ox + ax + dx + cx,
      y: mod.y + .5 + oy + ay + dy + cy,
      yaw: facing + rot * Math.PI / 2,
    }
  })
}
