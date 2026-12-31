import { msg } from './i18n.ts'
import { sizeScaleLabel } from './scaleLabels.ts'
import { DEFAULT_MATERIAL } from './finishes.ts'
// Above-ground equipment; dimensions shared by placement and the models (§4.1, §5).
import { inCellOffset } from './inCellPositions.ts'
import { rotateLocal, trackCellAt, trackCells } from './track.ts'
import type { BridgeRailing, Module } from './types.ts'
export const PILLAR_STEP = 5
/**
 * The section lengths a pillar is built and extended in, cycled with Tab:
 * 超短 2 m → 短 3 m → 中 4 m → 长 5 m → 超长 6 m. A click on an existing pillar
 * stacks the armed section on top of it, so a mixed stack stays one shaft.
 */
export const PILLAR_LENGTHS = [2, 3, 4, 5, 6] as const
export type PillarLength = (typeof PILLAR_LENGTHS)[number]
/** A fresh five-metre station's pillar section is 长 5 m, matching the storey. */
export const PILLAR_LENGTH_DEFAULT: PillarLength = PILLAR_STEP
export function nextPillarLength(length: number): PillarLength {
  const index = PILLAR_LENGTHS.indexOf(length as PillarLength)
  return PILLAR_LENGTHS[(index + 1) % PILLAR_LENGTHS.length]
}
/** The name the Tab tile wears for a section: 超短 / 短 / 中 / 长 / 超长. */
export function pillarLengthLabel(length: number): string {
  const index = PILLAR_LENGTHS.indexOf(length as PillarLength)
  return sizeScaleLabel('length', index < 0 ? 3 : index, PILLAR_LENGTHS.length)
}
/** The section a placed pillar arms when picked; a legacy height falls back to 长. */
export function pillarSectionOf(height: number | undefined): PillarLength {
  return PILLAR_LENGTHS.includes(height as PillarLength) ? (height as PillarLength) : PILLAR_LENGTH_DEFAULT
}
export const ROOF_THICKNESS = 0.25
export const TRUSS_ROOF_BAY = 4
export type RoofVariant = NonNullable<Extract<Module, { type: 'roof' }>['cfg']['variant']>
const roofBays = new Map<string, RoofVariant>([
  ['roof-shell', 'shell'], ['roof-truss', 'truss'], ['roof-tapered', 'tapered-truss'], ['roof-canopy', 'canopy'],
  ['roof-vault', 'vault'], ['roof-wave', 'wave'], ['roof-solar', 'solar'],
])
export function roofBayVariant(id: string): RoofVariant | undefined { return roofBays.get(id) }
export function roofTileId(variant?: RoofVariant): string {
  return !variant ? 'roof' : variant === 'tapered-truss' ? 'roof-tapered' : 'roof-' + variant
}
// Fraction across the bay, underside above the slab, and glazing on the following span.
// Keep the renderer and ceiling fixings on the same piecewise-linear section (StationRoofRules).
export type RoofSection = readonly (readonly [number, number, boolean?])[]
const sections: Partial<Record<RoofVariant, RoofSection>> = {
  vault: [
    [0, 7.24], [0.008, 7.69], [0.025, 8.14], [0.055, 8.55],
    [0.1, 8.9], [0.16, 9.21], [0.23, 9.44], [0.31, 9.6],
    [0.4, 9.7], [0.415, 9.79, true], [0.5, 9.82, true], [0.585, 9.79],
    [0.6, 9.7], [0.69, 9.6], [0.77, 9.44], [0.84, 9.21],
    [0.9, 8.9], [0.945, 8.55], [0.975, 8.14], [0.992, 7.69],
    [1, 7.24],
  ],
  wave: [
    [0, 7.56], [0.03, 8.17], [0.07, 8.7], [0.12, 9.16],
    [0.18, 9.51], [0.24, 9.74], [0.31, 9.82], [0.38, 9.75],
    [0.45, 9.55], [0.52, 9.21], [0.59, 8.8, true], [0.66, 8.42, true],
    [0.73, 8.16, true], [0.8, 8.05], [0.87, 8.08], [0.94, 8.26],
    [1, 8.54],
  ],
  solar: [
    [0, 8.53], [0.35, 8.53], [0.37, 8.98, true], [0.435, 9.62, true],
    [0.5, 9.82, true], [0.565, 9.62, true], [0.63, 8.98], [0.65, 8.53],
    [1, 8.53],
  ],
}
export function roofSection(variant?: RoofVariant): RoofSection | undefined { return variant && sections[variant] }
export function bayUnderside(variant: RoofVariant, width: number, localY: number): number {
  const t = Math.max(0, Math.min(1, (localY + .5) / width))
  const section = roofSection(variant)
  if (section) {
    for (let i = 1; i < section.length; i++) {
      const [end, z1] = section[i]
      if (end < t) continue
      const [start, z0] = section[i - 1]
      return z0 + (z1 - z0) * (t - start) / (end - start)
    }
  }
  const ridge = trussRoofRidge(width)
  return ridge - (ridge - TRUSS_ROOF_EAVE) * Math.abs(2 * t - 1) - (variant === 'canopy' ? CANOPY_ROOF_DROP : 0)
}

export const ROOF_WIDTHS = [4, 8, 12] as const
export function nextRoofWidth(width: number): number {
  const index = ROOF_WIDTHS.indexOf(width as (typeof ROOF_WIDTHS)[number])
  return ROOF_WIDTHS[(index + 1) % ROOF_WIDTHS.length]
}
export function roofWidthLabel(width: number): string {
  return sizeScaleLabel('width', Math.max(0, ROOF_WIDTHS.indexOf(width as (typeof ROOF_WIDTHS)[number])), ROOF_WIDTHS.length)
}
export function supportedRoofWidth(width?: number): number {
  return width === 8 || width === 12 ? width : 4
}
/** Heights above the roof's supporting storey, whose slab top is local z=0. */
export const TRUSS_ROOF_BASE = 5
export const TRUSS_ROOF_HEIGHT = 5
export const TRUSS_ROOF_EAVE = 9
export const TRUSS_ROOF_SKIN = 0.12
export const TRUSS_ROOF_CHORD = 0.4
export function trussRoofRidge(_width: number): number { return TRUSS_ROOF_BASE + TRUSS_ROOF_HEIGHT - TRUSS_ROOF_SKIN }
export function trussRoofTop(width: number): number { return trussRoofRidge(width) + TRUSS_ROOF_SKIN }
/** Canopy shares the truss shell, lowered one storey onto its own round posts (§4.1). */
export const CANOPY_ROOF_DROP = 5
export const CANOPY_POST_RADIUS = 0.09
export function canopyPostRows(width: number): readonly [number, number] {
  const inset = width / 4 - 1
  return [inset, width - 1 - inset]
}
export function canopyPosts(m: Extract<Module, { type: 'roof' }>): Array<{ x: number; y: number; height: number }> {
  const posts: Array<{ x: number; y: number; height: number }> = []
  const d = supportedRoofWidth(m.d)
  const w = typeof m.w === 'number' && Number.isFinite(m.w) && m.w > 0 ? m.w : TRUSS_ROOF_BAY
  const ridge = trussRoofRidge(d)
  for (const y of canopyPostRows(d)) for (let x = 0; x < w; x++) {
    const height = ridge - (ridge - TRUSS_ROOF_EAVE) * Math.abs(y - (d - 1) / 2) / (d / 2) - CANOPY_ROOF_DROP - 0.1
    posts.push({ x, y, height })
  }
  return posts
}
/** World-space collision boxes keep the sheltered ground free (§4.1 / §7.2). */
export function canopyBodyBoxes(m: Extract<Module, { type: 'roof' }>): Array<{ x0: number; x1: number; y0: number; y1: number; z0: number; z1: number }> {
  const posts = canopyPosts(m).map(({ x, y, height }) => {
    const [rx, ry] = rotateLocal(m.rot ?? 0, x, y)
    return { x0: m.x + .5 + rx - CANOPY_POST_RADIUS, x1: m.x + .5 + rx + CANOPY_POST_RADIUS,
      y0: m.y + .5 + ry - CANOPY_POST_RADIUS, y1: m.y + .5 + ry + CANOPY_POST_RADIUS, z0: m.z + 1, z1: m.z + 1 + height }
  })
  const footprint = trackCells(m)
  posts.push({ x0: Math.min(...footprint.map(c => c[0])), x1: Math.max(...footprint.map(c => c[0])) + 1,
    y0: Math.min(...footprint.map(c => c[1])), y1: Math.max(...footprint.map(c => c[1])) + 1,
    z0: m.z + 1 + TRUSS_ROOF_EAVE - CANOPY_ROOF_DROP - .2, z1: m.z + 1 + trussRoofTop(m.d) - CANOPY_ROOF_DROP })
  return posts
}
export function canopyPostCells(m: Extract<Module, { type: 'roof' }>): Array<[number, number]> {
  return canopyPosts(m).map(({ x, y }) => {
    const [rx, ry] = rotateLocal(m.rot ?? 0, x, y)
    return [m.x + rx, m.y + ry]
  })
}
export const DEFAULT_ROOF_FINISH = DEFAULT_MATERIAL
export type PillarModule = Extract<Module, { type: 'pillar' }>
export function pillarWidth(m: PillarModule): number { return m.cfg.size === 'thick' ? 1 : 0.3 }
/** Slim supports follow the shared centre-then-reading-order cycle. */
export function pillarOffset(m: PillarModule): { x: number; y: number } {
  return m.cfg.size === 'slim' ? inCellOffset(m.rot ?? 0, pillarWidth(m)) : { x: 0, y: 0 }
}
export const BRIDGE_DECK_DEPTH = 1
/** The highest track whose deck rests at or below the top of the street slab. */
export const GROUND_TRACK_MAX_Z = BRIDGE_DECK_DEPTH + 1
/** Sound barrier top above the track anchor; the bed surface is at +0.5 m. */
export const BRIDGE_BARRIER_TOP = 3.5
export function bridgeBarrierTop(railing: BridgeRailing | undefined): number {
  if (railing === 'none') return 0
  return railing === 'sound-barrier-half' ? 2 : railing === 'sound-barrier' ? BRIDGE_BARRIER_TOP : 1.29
}
export function nextBridgeRailing(railing: BridgeRailing): BridgeRailing {
  switch (railing) {
    case 'railing': return 'sound-barrier-half'
    case 'sound-barrier-half': return 'sound-barrier'
    case 'sound-barrier': return 'none'
    default: return 'railing'
  }
}
export function bridgeRailingLabel(railing: BridgeRailing): string {
  if (railing === 'none') return msg('bridge_railing_none')
  return railing === 'sound-barrier-half' ? msg('half_height_noise_barrier') : railing === 'sound-barrier' ? msg('full_height_noise_barrier') : msg('railing')
}
export function pillarSupportsBridge(pillar: Module, track: Module): boolean {
  return pillar.type === 'pillar' && track.type === 'track' && track.cfg.bridge === true
    && track.z > GROUND_TRACK_MAX_Z && pillar.z + pillar.cfg.height === track.z && trackCellAt(track, pillar.x, pillar.y, track.z)
}
export function extendedPillar(m: PillarModule, step = m.storeyHeight ?? PILLAR_STEP): PillarModule {
  return { ...m, cfg: { ...m.cfg, height: m.cfg.height + step } }
}
