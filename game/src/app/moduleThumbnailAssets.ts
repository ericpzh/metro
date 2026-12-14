import type { CityStyle } from '../sim/cityStyles.ts'
import { FINISH_LIST } from '../sim/finishes.ts'
import type { FinishId, TriangleKind, TunnelLining } from '../sim/types.ts'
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

export function finishThumbnailId(id: FinishId): string {
  return `finish-${id.replaceAll('.', '-')}`
}

export const FINISH_THUMBNAILS: Record<string, string> = Object.fromEntries(
  FINISH_LIST.map((f) => [f.id, finishThumbnailId(f.id)]),
)

export function isCitySpecificThumbnailId(id: string): boolean {
  return id === 'exit' || id.startsWith('exit-') || id === 'guidepost' || id.startsWith('linemap-')
    || id === 'tvm' || id === 'gate' || id === 'gate-new' || id === 'gate-fence' || id === 'gate-new-fence'
    || id === 'busstop-short' || id === 'busstop-long'
}

export function moduleThumbnail(id: string, city: CityStyle = 'guangzhou'): string {
  const base = (typeof window === 'undefined' ? undefined : (window as Window & { metroUnityUiBase?: string }).metroUnityUiBase) ?? import.meta.env.BASE_URL
  return `${base}module-thumbnails/${city !== 'guangzhou' && isCitySpecificThumbnailId(id) ? `${city}/` : ''}${encodeURIComponent(id)}.png`
}
