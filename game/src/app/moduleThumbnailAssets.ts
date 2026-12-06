import type { CityStyle } from '../sim/cityStyles.ts'
import type { TunnelLining } from '../sim/types.ts'
// Build-rail thumbnails are pre-rendered into public PNG assets. Keep their URLs small
// and let <img loading="lazy"> fetch them only as a palette tile nears the viewport.

export const TUNNEL_LINING_THUMBNAILS = {
  round: 'tunnel-lining-round',
  blocks: 'tunnel-lining-blocks',
  none: 'tunnel-lining-none',
} as const satisfies Record<TunnelLining, string>

export function isCitySpecificThumbnailId(id: string): boolean {
  return id === 'exit' || id.startsWith('exit-') || id === 'guidepost' || id.startsWith('linemap-')
    || id === 'tvm' || id === 'gate' || id === 'gate-new' || id === 'busstop-short' || id === 'busstop-long'
}

export function moduleThumbnail(id: string, city: CityStyle = 'guangzhou'): string {
  const base = (typeof window === 'undefined' ? undefined : (window as Window & { metroUnityUiBase?: string }).metroUnityUiBase) ?? import.meta.env.BASE_URL
  return `${base}module-thumbnails/${city !== 'guangzhou' && isCitySpecificThumbnailId(id) ? `${city}/` : ''}${encodeURIComponent(id)}.png`
}
