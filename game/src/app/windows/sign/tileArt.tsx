import { useLanguage } from '../../i18n.ts'
// 指示牌 editor (§5.8) — the tile pictures. Every tile is a photograph of the mark it
// makes, drawn by the sign's own renderer onto a canvas, so the palette, the bins and the
// mark in the air are all the same picture at different sizes. No state, no drag logic.

import { useEffect, useState } from 'react'
import { drawSignPanel, pictograms } from '../../../render/signFace.ts'
import { loadPictograms } from '../../../render/pictograms.ts'
import type { CityStyle } from '../../../sim/cityStyles.ts'
import { resolveSignBg, type SignComponent, type SignPanelSize } from '../../../sim/sign.ts'
import type { LineDef } from '../../../sim/types.ts'
import { TILE_ART, markInk, markKey } from './tokens.ts'

/**
 * True once the pictograms are decoded. A tile's picture is a **bitmap** of the
 * mark (`render/pictograms.ts`), so a tile drawn before the art exists shows a
 * board with nothing on it — and the tile is cached by its own key, so it would
 * stay empty. The flag is what makes every tile redraw the moment the art lands.
 */
export function usePictogramsReady(): boolean {
  const [ready, setReady] = useState(() => pictograms().size > 0)
  useEffect(() => {
    if (ready) return
    let live = true
    void loadPictograms().then(() => {
      if (live) setReady(true)
    })
    return () => {
      live = false
    }
  }, [ready])
  return ready
}

/**
 * One mark's own picture: a square canvas drawn by `drawSignPanel` with the canvas'
 * own size as the plate — **one metre of board per tile**, however many device
 * pixels that tile is. Matching the two is the whole trick: a tile that hands the
 * drawing different metres and pixels from the canvas it owns prints at the wrong
 * scale, which is what turned every tile into a speck. The board's own near-black
 * ground fills the tile, so a tile is a piece of the sign — the plate and the mark
 * on it — rather than a glyph on the panel's blue.
 */
export function useTileArt(
  mark: SignComponent,
  lines: readonly LineDef[],
  ready: boolean,
  cityStyle?: CityStyle,
  bg?: string,
): string {
  const effectiveBg = resolveSignBg(bg, cityStyle)
  const key = `${markKey(mark)}:${lines.map((l) => `${l.id},${l.name},${l.colour}`).join()}:${cityStyle ?? ''}:${effectiveBg}`
  const [url, setUrl] = useState('')
  useEffect(() => {
    const canvas = document.createElement('canvas')
    const px = Math.round(TILE_ART * Math.min(2, window.devicePixelRatio || 1))
    canvas.width = px
    canvas.height = px
    const g = canvas.getContext('2d')
    if (!g) return
    drawTileMark(g, mark, 1, lines, px, false, cityStyle, bg)
    setUrl(canvas.toDataURL('image/png'))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, ready])
  return url
}

/** One mark, as the picture a tile shows. */
export function MarkArt({
  mark,
  lines,
  ready,
  cityStyle,
  bg,
}: {
  mark: SignComponent
  lines: readonly LineDef[]
  ready: boolean
  cityStyle?: CityStyle
  bg?: string
}): React.ReactElement | null {
  useLanguage()
  const url = useTileArt(mark, lines, ready, cityStyle, bg)
  return url ? <img src={url} alt="" draggable={false} /> : null
}

/**
 * One mark on a **square canvas**, drawn to fill it: the board's own ground, and the
 * mark centred on it at the size that fills the square.
 */
export function drawTileMark(
  g: CanvasRenderingContext2D,
  mark: SignComponent,
  size: number,
  lines: readonly LineDef[],
  artPx = TILE_ART,
  frame = false,
  cityStyle?: CityStyle,
  bg?: string,
): void {
  const ink = markInk(mark)
  const fit = Math.min(size / Math.max(0.01, ink.w), size / Math.max(0.01, ink.h)) * 0.82
  const panel: SignPanelSize = { w: size / fit, h: size / fit }
  const ppm = artPx / panel.w
  drawSignPanel(
    g,
    [{ ...mark, x: panel.w / 2, y: panel.h / 2, scale: 1 }],
    { lines: [...lines], panel, ppm, frame, cityStyle, bg },
    'both',
  )
}
