import { normRot, rotateLocal, trackCellAt, trackCells, type TrackModule } from './track.ts'
import type { Module, TunnelFixture, TunnelLining } from './types.ts'
import { STOREY_HEIGHT } from './constants.ts'

export const TUNNEL_BOTTOM = -1
export const TUNNEL_TOP = 5
export const TUNNEL_CENTRE = 1.76
export const TUNNEL_RADIUS = 2.42
const tracksByDocument = new WeakMap<readonly Module[], readonly TrackModule[]>()

export function tunnelLining(track: TrackModule): TunnelLining {
  const lining = track.cfg.tunnelLining
  return lining === 'round' || lining === 'none' ? lining : 'blocks'
}

export function hasRoundTunnel(track: TrackModule): boolean {
  return !!track.cfg.tunnel && tunnelLining(track) === 'round'
}

export function tunnelShoulder(depth: number): number {
  return Math.max(1, Math.ceil((5 - depth) / 2))
}

export type TunnelCasing = [negative: number, positive: number, bottom: number, top: number]

/** Fit neighboring bores against a shared flat face. */
export function tunnelCasing(track: TrackModule, modules: readonly Module[]): TunnelCasing {
  const depth = track.d ?? 1
  const width = depth / 2 + tunnelShoulder(depth)
  const sides: [number, number] = [width, width]
  let bottom = TUNNEL_BOTTOM, top = TUNNEL_TOP
  const rot = normRot(track.rot)
  let tracks = tracksByDocument.get(modules)
  if (!tracks) {
    tracks = modules.filter((module): module is TrackModule => module.type === 'track')
    tracksByDocument.set(modules, tracks)
  }
  for (const other of tracks) {
    if (other.id === track.id || normRot(other.rot) % 2 !== rot % 2) continue
    const dz = other.z - track.z
    if (dz !== 0 && (Math.abs(dz) !== STOREY_HEIGHT || !hasRoundTunnel(other))) continue
    const sign = normRot(other.rot) === rot ? 1 : -1
    const [along, across] = rotateLocal(-rot, other.x - track.x, other.y - track.y)
    const end = along + sign * (other.w - 1)
    if (Math.min(along, end) > track.w || Math.max(along, end) < -1) continue
    const otherDepth = other.d ?? 1
    const centre = across + sign * (otherDepth - 1) / 2 - (depth - 1) / 2
    if (dz !== 0) {
      const otherWidth = otherDepth / 2 + tunnelShoulder(otherDepth)
      if (Math.min(along, end) >= track.w || Math.max(along, end) <= -1 || Math.abs(centre) >= width + otherWidth) continue
      // The shared face is 0.75 m below the upper rail datum, outside both circular liners.
      if (dz > 0) top = STOREY_HEIGHT - .75
      else bottom = -.75
      continue
    }
    const gap = Math.abs(centre) - (depth + otherDepth) / 2
    const half = (depth + gap) / 2
    // Below 2 m on either side there is no clearance for a second lined bore.
    if (gap < 0 || half < 2 || (otherDepth + gap) / 2 < 2) continue
    const side = centre < 0 ? 0 : 1
    sides[side] = Math.min(sides[side], half)
  }
  return [...sides, bottom, top]
}

export function tunnelBounds(track: TrackModule, modules: readonly Module[]) {
  const [negative, positive, bottom, top] = tunnelCasing(track, modules)
  const centre = ((track.d ?? 1) - 1) / 2
  const [ax, ay] = rotateLocal(track.rot, -.5, centre - negative)
  const [bx, by] = rotateLocal(track.rot, track.w - .5, centre + positive)
  return { x0: track.x + .5 + Math.min(ax, bx), y0: track.y + .5 + Math.min(ay, by), z0: track.z + bottom,
    x1: track.x + .5 + Math.max(ax, bx), y1: track.y + .5 + Math.max(ay, by), z1: track.z + top }
}

/** Keep the rail datum and expand the bore by whole courses on either side. */
function tunnelFootprintTrack(track: TrackModule): TrackModule {
  const depth = track.d ?? 1
  const shoulder = tunnelShoulder(depth)
  const [dx, dy] = rotateLocal(track.rot, 0, -shoulder)
  return { ...track, x: track.x + dx, y: track.y + dy, d: depth + 2 * shoulder }
}

export function tunnelCells(track: TrackModule): Array<[number, number, number]> {
  return trackCells(hasRoundTunnel(track) ? tunnelFootprintTrack(track) : track)
}

export function tunnelCellAt(track: TrackModule, x: number, y: number): boolean {
  if (!hasRoundTunnel(track)) return trackCellAt(track, x, y, track.z)
  const [along, across] = rotateLocal(-(track.rot ?? 0), x - track.x, y - track.y)
  const depth = track.d ?? 1
  const shoulder = tunnelShoulder(depth)
  return along >= 0 && along < track.w && across >= -shoulder && across < depth + shoulder
}

export function roundTunnelContains(track: TrackModule, x: number, y: number, z: number): boolean {
  return hasRoundTunnel(track) && z >= track.z + TUNNEL_BOTTOM && z < track.z + TUNNEL_TOP && tunnelCellAt(track, x, y)
}

export const TUNNEL_FIXTURES = ['wall-light', 'cable-rack', 'junction-box', 'floor-conduit'] as const satisfies readonly TunnelFixture[]

export function tunnelFixtureVariant(id: string): TunnelFixture | undefined {
  return TUNNEL_FIXTURES.find(variant => id === `tunnel-${variant}`)
}

/** Placement dimensions measured from the backing face, or floor for conduit. */
export const TUNNEL_FIXTURE_SIZE = {
  'wall-light': [0.83, 0.13, 0.18],
  'cable-rack': [1, 0.14, 0.32],
  'junction-box': [0.41, 0.16, 0.52],
  'floor-conduit': [1, 0.27, 0.13],
} as const

export function roundTunnels(modules: readonly Module[]): readonly TrackModule[] {
  let tunnels = roundTunnelCache.get(modules)
  if (!tunnels) {
    tunnels = modules.filter((mod): mod is TrackModule => mod.type === 'track' && hasRoundTunnel(mod))
    roundTunnelCache.set(modules, tunnels)
  }
  return tunnels
}
const roundTunnelCache = new WeakMap<readonly Module[], readonly TrackModule[]>()
