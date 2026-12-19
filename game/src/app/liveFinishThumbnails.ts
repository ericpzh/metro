// 3D material tile previews for the build rail's 材质 folder.
//
// Every stock finish uses its pre-rendered 3D block capture directly from
// `module-thumbnails/finish-*.png`. When the player chooses a custom tint for a
// colourable finish (`wall.enamel`, `wall.ceramic`, `floor.tile`, `wall.plaster`, `roof.aluzinc`,
// `ceil.metal`, `floor.marble`), the baked
// 3D block is recoloured on a small offscreen canvas so the tile keeps its real
// 3D lighting, specular sheen, ribs, and seams in the chosen colour.

import { useSyncExternalStore } from 'react'
import { finishDef } from '../sim/finishes.ts'
import type { FinishId } from '../sim/types.ts'
import { finishThumbnailId, moduleThumbnail } from './moduleThumbnailAssets.ts'

const MAX_TINTED_CACHE = 64

const baseImages = new Map<FinishId, HTMLImageElement>()
const pendingBase = new Set<FinishId>()
const tintedCache = new Map<string, string>()
const listeners = new Set<() => void>()
let version = 0

function notify(): void {
  version++
  for (const l of listeners) l()
}

function rgbOf(colour: number): [number, number, number] {
  return [((colour >> 16) & 0xff) / 255, ((colour >> 8) & 0xff) / 255, (colour & 0xff) / 255]
}

/** Recolour one 3D-shaded finish pixel from `stockTint` to `targetTint`, preserving lighting and specular sheen. */
export function recolorFinishPixel(
  r: number,
  g: number,
  b: number,
  stockTint: number,
  targetTint: number,
): [number, number, number] {
  const [sr, sg, sb] = rgbOf(stockTint)
  const [tr, tg, tb] = rgbOf(targetTint)
  const sL = Math.max(0.05, 0.299 * sr + 0.587 * sg + 0.114 * sb)
  const sMin = Math.min(sr, sg, sb)
  const nr = r / 255
  const ng = g / 255
  const nb = b / 255
  const lum = 0.299 * nr + 0.587 * ng + 0.114 * nb
  const shade = lum / sL
  const spec = Math.max(0, Math.min(nr, ng, nb) - shade * sMin)
  const clampByte = (v: number): number => Math.max(0, Math.min(255, Math.round(v * 255)))
  return [clampByte(tr * shade + spec), clampByte(tg * shade + spec), clampByte(tb * shade + spec)]
}

function tintKey(id: FinishId, colour: number): string {
  return `${id}|${(colour >>> 0).toString(16).padStart(6, '0').slice(-6)}`
}

function paintTinted(img: HTMLImageElement, stockTint: number, targetTint: number): string | null {
  if (typeof document === 'undefined' || img.naturalWidth <= 0 || img.naturalHeight <= 0) return null
  const canvas = document.createElement('canvas')
  canvas.width = img.naturalWidth
  canvas.height = img.naturalHeight
  const g = canvas.getContext('2d')
  if (!g) return null
  g.drawImage(img, 0, 0)
  const imageData = g.getImageData(0, 0, canvas.width, canvas.height)
  const data = imageData.data
  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3] === 0) continue
    const [r, gr, b] = recolorFinishPixel(data[i], data[i + 1], data[i + 2], stockTint, targetTint)
    data[i] = r
    data[i + 1] = gr
    data[i + 2] = b
  }
  g.putImageData(imageData, 0, 0)
  return canvas.toDataURL('image/png')
}

function requestBase(id: FinishId, url: string): void {
  if (baseImages.has(id) || pendingBase.has(id) || typeof Image === 'undefined') return
  pendingBase.add(id)
  const img = new Image()
  img.crossOrigin = 'anonymous'
  img.onload = () => {
    pendingBase.delete(id)
    baseImages.set(id, img)
    notify()
  }
  img.onerror = () => {
    pendingBase.delete(id)
  }
  img.src = url
}

/** The 3D finish thumbnail URL for `id`, dynamically tinted when `colour` differs from the stock tint. */
export function finishThumbnail(id: FinishId, colour?: number): string {
  const baked = moduleThumbnail(finishThumbnailId(id))
  const stockTint = finishDef(id).tint
  if (colour === undefined || colour === stockTint) return baked
  const key = tintKey(id, colour)
  const hit = tintedCache.get(key)
  if (hit) return hit
  const base = baseImages.get(id)
  if (!base) {
    requestBase(id, baked)
    return baked
  }
  const painted = paintTinted(base, stockTint, colour)
  if (!painted) return baked
  if (tintedCache.size >= MAX_TINTED_CACHE) {
    const oldest = tintedCache.keys().next().value
    if (oldest !== undefined) tintedCache.delete(oldest)
  }
  tintedCache.set(key, painted)
  return painted
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

/** Thumbnail resolver for finish tiles; re-renders when a base 3D capture finishes loading for custom tinting. */
export function useFinishThumbnail(): (id: FinishId, colour?: number) => string {
  useSyncExternalStore(subscribe, () => version, () => version)
  return finishThumbnail
}
