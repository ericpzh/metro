import { normRot, rotateLocal, trackCatenaryStyle, trackSideFixtureOffset, thirdRailSide } from '../../../sim/track.ts'
import { bridgeBarrierTop } from '../../../sim/structures.ts'
import type { NoiseBarrierCaps } from '../../../sim/noiseBarriers.ts'
import type { LineDef, Module } from '../../../sim/types.ts'
import type { TrackModule } from '../../../sim/track.ts'
import { STOCK } from '../../../sim/stock.ts'

/** Shared by gantry geometry and neighbouring barrier clearance (§5.4). */
export function trackGantryLayout(mod: TrackModule, side: 1 | -1 = thirdRailSide(mod), vehicleWidth = 0): { xs: number[]; ys: number[] } | null {
  if (mod.cfg.power !== 'catenary' || trackCatenaryStyle(mod) !== 'gantry') return null
  const d = mod.d ?? 1
  const cy = (d - 1) / 2
  const offset = trackSideFixtureOffset(d, vehicleWidth)
  const xs: number[] = []
  if (mod.cfg.bridge) {
    for (let x = 0; x < mod.w; x += 8) xs.push(x)
  } else {
    const count = Math.max(1, Math.ceil(mod.w / 8))
    for (let i = 0; i < count; i++) xs.push(count === 1 ? (mod.w - 1) / 2 : (i / (count - 1)) * (mod.w - 1) - 0.5)
  }
  return { xs, ys: [cy + side * offset] }
}

/** Neighbour uprights in the bridge's local frame, independent of rotation. */
export function neighboringGantryPosts(bridge: TrackModule, tracks: readonly TrackModule[], edges: readonly Extract<Module, { type: 'platform-edge' }>[] = [], lines: readonly LineDef[] = []): { x: number; y: number }[] {
  const posts: { x: number; y: number }[] = []
  for (const mod of tracks) {
    if (mod.id === bridge.id || mod.z !== bridge.z) continue
    const line = lines.find(line => line.id === mod.cfg.line)
    const layout = trackGantryLayout(mod, thirdRailSide(mod, edges, line?.direction), line ? STOCK[line.stock].width : 0)
    if (!layout) continue
    for (const x of layout.xs) for (const y of layout.ys) {
      const [dx, dy] = rotateLocal(mod.rot, x, y)
      const [localX, localY] = rotateLocal(-(bridge.rot ?? 0), mod.x - bridge.x + dx, mod.y - bridge.y + dy)
      if (localX >= -0.56 && localX <= bridge.w - 0.44) posts.push({ x: localX, y: localY })
    }
  }
  return posts
}

/**
 * Resolve which open ends of a bridge track's negative (`-y`) and positive (`+y`)
 * railings/sound barriers need vertical end-cap beams. An end only stays uncapped
 * when another parallel same-level bridge track continues the exact same barrier
 * line across the seam with a barrier at least as tall.
 */
export function bridgeBarrierCaps(
  bridge: TrackModule,
  tracks: readonly TrackModule[],
  lines: readonly LineDef[] = [],
): { neg: NoiseBarrierCaps; pos: NoiseBarrierCaps } {
  const result = {
    neg: { start: true, end: true },
    pos: { start: true, end: true },
  }
  if (!bridge.cfg.bridge || bridge.cfg.bridgeRailing === 'none') return result
  const d = bridge.d ?? 1
  const cy = (d - 1) / 2
  const ownLine = lines.find(line => line.id === bridge.cfg.line)
  const ownOffset = trackSideFixtureOffset(d, ownLine ? STOCK[ownLine.stock].width : 0)
  const ownTop = bridgeBarrierTop(bridge.cfg.bridgeRailing)
  const ownAxis = normRot(bridge.rot) % 2
  const yNeg = cy - ownOffset
  const yPos = cy + ownOffset

  for (const other of tracks) {
    if (other.id === bridge.id || other.z !== bridge.z) continue
    if (!other.cfg.bridge || other.cfg.bridgeRailing === 'none') continue
    if (normRot(other.rot) % 2 !== ownAxis) continue
    if (bridgeBarrierTop(other.cfg.bridgeRailing) < ownTop - 1e-6) continue
    const od = other.d ?? 1
    const ocy = (od - 1) / 2
    const otherLine = lines.find(line => line.id === other.cfg.line)
    const otherOffset = trackSideFixtureOffset(od, otherLine ? STOCK[otherLine.stock].width : 0)
    for (const oy of [ocy - otherOffset, ocy + otherOffset]) {
      for (const ox of [-0.5, other.w - 0.5]) {
        const [dx, dy] = rotateLocal(other.rot, ox, oy)
        const [localX, localY] = rotateLocal(-(bridge.rot ?? 0), other.x - bridge.x + dx, other.y - bridge.y + dy)
        const atStart = Math.abs(localX + 0.5) < 0.02
        const atEnd = Math.abs(localX - (bridge.w - 0.5)) < 0.02
        if (!atStart && !atEnd) continue
        if (Math.abs(localY - yNeg) < 0.02) {
          if (atStart) result.neg.start = false
          if (atEnd) result.neg.end = false
        }
        if (Math.abs(localY - yPos) < 0.02) {
          if (atStart) result.pos.start = false
          if (atEnd) result.pos.end = false
        }
      }
    }
  }
  return result
}
