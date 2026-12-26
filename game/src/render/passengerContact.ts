import type { Module } from '../sim/types.ts'
import { activityStopPlaces } from '../sim/activityStops.ts'
import { ANIME_META } from './animeCrowdMeta.ts'

type Point = { x: number; y: number; z: number }

/** Use the approach heading and interpolated distance to the reader.
 * Queue time and walking speed vary independently of the payment pose. */
export function gateContact(pos: Point, gate: Point, rotation: number, heading: number, modern: boolean, phone: boolean) {
  const ux = Math.round(Math.cos(rotation)), uy = Math.round(Math.sin(rotation))
  const sign = Math.sin(heading - rotation) >= 0 ? 1 : -1
  const fx = -uy * sign, fy = ux * sign
  const depth = (gate.x - pos.x) * fx + (gate.y - pos.y) * fy
  if (depth <= .20 || depth >= 1.55) return null
  const panel = modern ? (phone ? .5934 : .458) : (phone ? .7495 : .68224)
  const target = panel + .24
  const phase = depth > target ? Math.min(1, (depth - target) / .44)
    : Math.min(1, (target - depth) / (target - .20))
  // World-space socket during the tap. Ease back to the interpolated
  // walking path as the elbow lowers, without changing the routing pose.
  const lock = 1 - phase * phase * (3 - 2 * phase)
  const x = gate.x + .09 * ux - target * fx
  const y = gate.y + .09 * uy - target * fy
  return {
    x: pos.x + (x - pos.x) * lock, y: pos.y + (y - pos.y) * lock,
    lock, yaw: Math.atan2(fy, fx), hand: sign > 0 ? 2 : 1,
    time: depth > target ? 1.9 * (1 - phase) : 1.9 + 2.8 * phase,
  }
}

/** The standard flight has six risers per metre. Sample a two-step cycle
 * from the interpolated elevation so changing simulation speed cannot drift. */
export function stairFrames(bodyIndex: number, height: number, down: boolean, out: number[]) {
  const { start, frames } = ANIME_META.bodies[bodyIndex].stairs
  const cycles = (down ? -3 : 3) * height
  const f = (cycles - Math.floor(cycles)) * frames
  const base = start + (down ? frames : 0)
  out[0] = base + Math.floor(f)
  out[1] = base + (Math.floor(f) + 1) % frames
  out[2] = f - Math.floor(f)
  out[3] = 1
}

type Panel = {
  yaw: number
  lateral: number
  forward: number
  screen?: 'wallStart' | 'kioskStart'
}

function stopKey(kind: number, x: number, y: number, z: number) {
  return [kind, Math.round(x * 10), Math.round(y * 10), Math.round(z)].join('/')
}

/** Only service poses use this index. Reuse the worker's anchors including
 * wide cabinets, rotated machines and the curtain-wall inset. */
export class PassengerPanels {
  private source?: readonly Module[]
  private stops = new Map<string, Panel>()
  private lifts = new Map<string, { yaw: number; scale: number }>()

  private index(modules: readonly Module[]) {
    this.source = modules
    this.stops.clear()
    this.lifts.clear()
    for (const mod of modules) {
      if (mod.type === 'lift') {
        const scale = mod.cfg.size === 3 ? 1.5 : 1
        const yaw = ((mod.rot ?? 0) - 1) * Math.PI / 2
        // World.liftSlotOffset reserves slot zero for the button press.
        const x = mod.x + scale - Math.sin(yaw) * .245 * scale
        const y = mod.y + scale + Math.cos(yaw) * .245 * scale
        this.lifts.set(stopKey(8, x, y, 0), { yaw, scale })
        continue
      }
      if (mod.type !== 'tvm' && mod.type !== 'vending') continue
      const [stop] = activityStopPlaces(mod, modules)
      if (!stop) continue
      const yaw = stop.yaw!
      const variant = mod.cfg.variant
      // Panel centre relative to the station stop in actor left/forward metres.
      const panel: Panel = mod.type === 'vending'
        ? variant === 'wide' ? { yaw, lateral: -.2925, forward: .346 } : { yaw, lateral: -.2655, forward: .364 }
        : variant === 'recharge-wall' ? { yaw, lateral: 0, forward: .294, screen: 'wallStart' }
        : variant === 'recharge' ? { yaw, lateral: 0, forward: .684, screen: 'kioskStart' }
        : { yaw, lateral: .1016, forward: .5444 }
      this.stops.set(stopKey(stop.activity!, stop.x!, stop.y!, mod.z + 1), panel)
    }
  }

  align(modules: readonly Module[], pos: Point, kind: number, time: number, hand: number, child: boolean) {
    if (this.source !== modules) this.index(modules)
    const left = hand === 2
    let side: number, ahead: number, yaw: number, screen: Panel['screen']
    if (kind === 8) {
      const lift = this.lifts.get(stopKey(8, pos.x, pos.y, 0))
      if (!lift) return
      yaw = lift.yaw
      const k = lift.scale
      // Main buttons on the +x wall, accessible bank on -x.
      side = left ? (.67 - .245) * k - .008 - .462 : (-.645 - .245) * k + .036 + .429
      ahead = left ? .51 * k - .045 - .255 : .12 * k + .13 - .12
    } else {
      const panel = this.stops.get(stopKey(kind, pos.x, pos.y, pos.z))
      if (!panel) return
      yaw = panel.yaw
      screen = panel.screen
      side = panel.lateral - (left ? 1 : -1) * (kind === 4 ? .12 : .10)
      ahead = panel.forward - (kind === 4 ? child ? .38 : .41 : .42)
    }
    const ramp = Math.max(0, Math.min(1, time / .9, (kind === 8 ? 3.4 - time : 10 - time) / .9))
    const weight = ramp * ramp * (3 - 2 * ramp)
    pos.x += weight * (Math.cos(yaw) * ahead - Math.sin(yaw) * side)
    pos.y += weight * (Math.sin(yaw) * ahead + Math.cos(yaw) * side)
    return { yaw, screen, weight }
  }
}
