// Live build-rail thumbnails for pieces that print the **current** station name.
//
// The palette's PNGs are baked once with a synthetic "地铁站", so a 站名 tile would
// show a name the player never typed. This module paints those tiles at runtime with
// the same 2D drawing code the placed piece uses (`drawCalligraphyPanel`), cached by
// name + palette id, and hands back the baked PNG until the hand's font is ready.

import { useSyncExternalStore } from 'react'
import { DEFAULT_CALLIGRAPHY_AXIS, calligraphyGeometry, parseCalligraphyPaletteId } from '../sim/calligraphy.ts'
import { drawCalligraphyPanel } from '../render/calligraphyFace.ts'
import { loadCalligraphyFont } from '../render/calligraphyFontLoader.ts'
import { moduleThumbnail } from './moduleThumbnailAssets.ts'
import { useStore } from './store.ts'
import type { CityStyle } from '../sim/cityStyles.ts'

/** Tile canvas edge, px — matches the baked thumbnails' footprint closely enough. */
const TILE_PX = 132
/** The wall the inscription is written on (the piece has no ground of its own). */
const WALL = '#e9e4da'

const cache = new Map<string, string>()
const pending = new Set<string>()
const listeners = new Set<() => void>()
let version = 0

function notify(): void {
  version++
  for (const l of listeners) l()
}

/** Whether a palette id draws the station's name and so has a live thumbnail. */
export function isLiveNameThumbnailId(id: string): boolean {
  return parseCalligraphyPaletteId(id) !== null
}

export function liveThumbnailKey(id: string, name: string): string {
  return `${id}|${name}`
}

function paint(id: string, name: string): string | null {
  const parsed = parseCalligraphyPaletteId(id)
  if (!parsed || typeof document === 'undefined') return null
  const axis = parsed.axis ?? DEFAULT_CALLIGRAPHY_AXIS
  const geo = calligraphyGeometry(name, axis)
  const panel = { w: geo.panelW, h: geo.panelH }
  const canvas = document.createElement('canvas')
  canvas.width = TILE_PX
  canvas.height = TILE_PX
  const g = canvas.getContext('2d')
  if (!g) return null
  g.fillStyle = WALL
  g.fillRect(0, 0, TILE_PX, TILE_PX)
  const margin = 0.1 * TILE_PX
  const ppm = Math.min((TILE_PX - 2 * margin) / panel.w, (TILE_PX - 2 * margin) / panel.h)
  g.save()
  g.translate((TILE_PX - panel.w * ppm) / 2, (TILE_PX - panel.h * ppm) / 2)
  drawCalligraphyPanel(g, { text: name, style: parsed.style, axis, panel, ppm })
  g.restore()
  return canvas.toDataURL('image/png')
}

function request(id: string, name: string): void {
  const key = liveThumbnailKey(id, name)
  if (cache.has(key) || pending.has(key)) return
  const parsed = parseCalligraphyPaletteId(id)
  if (!parsed) return
  pending.add(key)
  void loadCalligraphyFont(parsed.style, { sample: name })
    .catch(() => false)
    .then(() => {
      pending.delete(key)
      const url = paint(id, name)
      if (url) {
        cache.set(key, url)
        notify()
      }
    })
}

/** The live thumbnail URL for `id`, or the baked PNG while it is not painted yet. */
export function liveModuleThumbnail(id: string, city: CityStyle | undefined, name: string): string {
  const baked = moduleThumbnail(id, city)
  if (!isLiveNameThumbnailId(id) || !name.trim()) return baked
  const hit = cache.get(liveThumbnailKey(id, name))
  if (hit) return hit
  request(id, name)
  return baked
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

/**
 * A thumbnail resolver bound to the current station name; re-renders the caller when
 * a live tile finishes painting or the name changes.
 */
export function useModuleThumbnail(): (id: string, city?: CityStyle) => string {
  const name = useStore((s) => s.station.name)
  useSyncExternalStore(subscribe, () => version, () => version)
  return (id, city) => liveModuleThumbnail(id, city, name)
}
