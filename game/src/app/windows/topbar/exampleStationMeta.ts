import { msg } from '../../../sim/i18n.ts'
import zooPreview from '../../../assets/stations/zoo.webp'
import tanweiPreview from '../../../assets/stations/tanwei.webp'
import tianhePreview from '../../../assets/stations/tianhe.webp'

export type ExampleStationMetaId = 'zoo' | 'tanwei' | 'tianhe'

export interface ExampleStationMeta {
  readonly id: ExampleStationMetaId
  readonly name: string
  readonly description: string
  readonly preview: string
}

/**
 * Lightweight example-station metadata (names, descriptions, WebP thumbnails)
 * with no dependency on the store, station JSONs, or Three.js — safe for the
 * fast-boot Web start menu.
 */
export const EXAMPLE_STATION_META: readonly ExampleStationMeta[] = [
  {
    id: 'zoo',
    name: msg('zoo'),
    description: msg('guangzhou_metro_line_5'),
    preview: zooPreview,
  },
  {
    id: 'tanwei',
    name: msg('tanwei'),
    description: msg('guangzhou_metro_lines_5_6'),
    preview: tanweiPreview,
  },
  {
    id: 'tianhe',
    name: msg('tianhe'),
    description: msg('guangzhou_metro_lines_11_13_21'),
    preview: tianhePreview,
  },
] as const
