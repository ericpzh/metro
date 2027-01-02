import type { CityStyle } from '../sim/cityStyles.ts'
import { FINISH_LIST } from '../sim/finishes.ts'
import type { FinishId, StairLiftSide, TriangleKind, TunnelLining } from '../sim/types.ts'
// Build-rail thumbnails are pre-rendered into public PNG assets. Keep their URLs small
// and let <img loading="lazy"> fetch them only as a palette tile nears the viewport.

export const TUNNEL_LINING_THUMBNAILS = {
  round: 'tunnel-lining-round',
  blocks: 'tunnel-lining-blocks',
  none: 'tunnel-lining-none',
} as const satisfies Record<TunnelLining, string>

export const WEDGE_THUMBNAILS = {
  upper: 'tri-upper',
  lower: 'tri-lower',
  plan: 'tri-plan',
} as const satisfies Record<TriangleKind, string>

export const STRUCTURE_THUMBNAILS = {
  block: 'structure-block',
  wall: 'structure-wall',
  ceiling: 'structure-ceiling',
  half: 'structure-half-wall',
  corner: 'structure-half-corner',
} as const

export const RAIL_SECTION_THUMBNAILS = { platform: 'platform-section', track: 'track-section' } as const

export const GATE_FENCE_THUMBNAILS = { old: 'gate-fence', new: 'gate-new-fence' } as const

export const STAIR_LIFT_THUMBNAILS = {
  none: 'stair-lift-none',
  left: 'stair-lift-left',
  right: 'stair-lift-right',
} as const satisfies Record<StairLiftSide, string>

export const VIEW_THUMBNAILS = {
  ghost: 'view-ghost',
  cutaway: 'view-cutaway',
  hideUI: 'view-hide-ui',
  ceiling: 'view-ceiling',
  wall: 'view-wall',
  ground: 'view-ground',
  roof: 'view-roof',
  zone: 'view-zone',
  heatmap: 'view-heatmap',
  exploded: 'view-exploded',
  charts: 'view-charts',
  walk: 'view-walk',
} as const

export type ViewThumbnailKey = keyof typeof VIEW_THUMBNAILS

export const TOOL_THUMBNAILS = {
  select: 'tool-select',
  pick: 'tool-pick',
  move: 'tool-move',
  delete: 'tool-delete',
} as const

export type ToolThumbnailKey = keyof typeof TOOL_THUMBNAILS

export const ZONE_THUMBNAILS = {
  none: 'zone-none',
  outside: 'zone-outside',
  unpaid: 'zone-unpaid',
  paid: 'zone-paid',
  platform: 'zone-platform',
  restricted: 'zone-restricted',
  store: 'zone-store',
  toilet: 'zone-toilet',
  office: 'zone-office',
} as const

export type ZoneThumbnailKey = keyof typeof ZONE_THUMBNAILS

export function finishThumbnailId(id: FinishId): string {
  return `finish-${id.replaceAll('.', '-')}`
}

export const FINISH_THUMBNAILS: Record<string, string> = Object.fromEntries(
  FINISH_LIST.map((f) => [f.id, finishThumbnailId(f.id)]),
)

export function isCitySpecificThumbnailId(id: string): boolean {
  return id === 'exit' || (id.startsWith('exit-') && !id.startsWith('exit-light')) || id === 'guidepost' || id.startsWith('linemap-')
    || id === 'tvm' || id === 'gate' || id === 'gate-new' || id === 'gate-fence' || id === 'gate-new-fence'
    || id === 'busstop-short' || id === 'busstop-long'
    || id === 'parked-bus-orange' || id === 'parked-bus-red' || id === 'parked-bus-mosaic'
}

export function moduleThumbnail(id: string, city: CityStyle = 'guangzhou'): string {
  const base = (typeof window === 'undefined' ? undefined : (window as Window & { metroUnityUiBase?: string }).metroUnityUiBase) ?? import.meta.env.BASE_URL
  return `${base}module-thumbnails/${city !== 'guangzhou' && isCitySpecificThumbnailId(id) ? `${city}/` : ''}${encodeURIComponent(id)}.png`
}
