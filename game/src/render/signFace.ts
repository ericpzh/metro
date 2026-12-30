import { t } from '../sim/i18n.ts'
// The 指示牌 pixels — one flat wayfinding board, drawn from `sim/sign.ts`'s
// layout.
//
// This is the *only* drawing code for an overhead sign. The lit face on the drawn
// model (`models.ts`), the translucent hover ghost and the board editor's flat
// preview (`app/SignEditor.tsx`) all call `drawSignPanel` into a canvas of their
// own, so what the player composes in the editor is the board they build, pixel
// for pixel.
//
// Everything below is expressed in metres on the panel and converted through
// `PX_PER_METRE`, so the conversion is the same on a 1024-pixel texture and on a
// 400-pixel preview. The board's own size is an **input**, not a constant: a sign
// grows and shrinks with its content (`signPanelSize`), and the drawing simply
// fills whatever canvas it is handed — the caller sizes that canvas to the panel
// and to the plate resolution.
//
// Visual styling (ground colour default, arrow geometry, line display, icon
// framing and exit mark) follows the station's `cityStyle` (`sim/signStyles.ts`)
// and per-face optional ground colour (`ctx.bg`), with automatic foreground ink
// contrast so both dark backlit boards (Guangzhou default) and bright illuminated
// white/yellow/line-coloured boards (Chongqing CRT) stay crisp and legible.

import type { CityStyle } from '../sim/cityStyles.ts'
import { guangzhouLineEnglish } from '../sim/pinyin.ts'
import {
  PANEL_INSET,
  PX_PER_METRE,
  SIGN_DEFAULT_BG_CHONGQING,
  SIGN_INK_DARK,
  SIGN_INK_LIGHT,
  SIGN_LINE_FALLBACK_COLOUR,
  SIGN_SIZE,
  clampSignScale,
  estimateSignTextWidth,
  isLightSignBg,
  resolveSignBg,
  signColourDistance,
  signContentBox,
  signFrameForBg,
  signInkForBg,
  signLineEnglish,
  signLineNumber,
  signPieces,
  signStyleFor,
  signTextLineScale,
  signTextLines,
  type SignComponent,
  type SignFace,
  type SignIcon,
  type SignMeasure,
  type SignPanelSize,
  type SignPiece,
  type SignStyleSpec,
} from '../sim/sign.ts'
import type { LineDef } from '../sim/types.ts'

/** Narrow face; without it the Chinese labels fall back to a serif. */
const CJK = '"Microsoft YaHei", "Noto Sans SC", system-ui, sans-serif'
/** The Latin gloss on a Guangzhou line shield, which reads better in a condensed sans. */
const LATIN = '"Arial Narrow", "Helvetica Neue", Arial, sans-serif'
/** Clean geometric sans used for Chongqing CRT numerals and English labels. */
const CRT_SANS = '"Helvetica Neue", Arial, "Microsoft YaHei", sans-serif'

/** The exit plate's green, matching the Guangzhou 出/EXIT tile on the wall. */
const EXIT_GREEN = '#1f9c5e'
/**
 * The 禁止 roundel's red: the prohibition colour a no-entry mark is painted in, a
 * shade off the reference boards' own signal red so it reads as a mark on the
 * plate rather than glowing off it.
 */
const STOP_RED = '#e0242a'

/**
 * A board's pictograms: one decoded image per mark, ready for `drawImage`.
 *
 * The marks are bitmap art, and this file owns the *registry* rather than the
 * loading: `pictograms.ts` fetches and decodes the assets (it needs Vite and the
 * DOM) and hands them here with `setPictograms`, so this drawing code stays pure
 * enough to run in Node — which is what lets the sign tests paint a board and read
 * what it printed. A mark with no art prints nothing rather than a guess.
 */
export type SignIconArt = ReadonlyMap<SignIcon, CanvasImageSource>

let iconArt: SignIconArt = new Map()

/** Cached tinted copies of white bitmap pictograms for light custom grounds. */
const tintedArtCache = new WeakMap<CanvasImageSource, Map<string, HTMLCanvasElement>>()

/** The pictograms the board draws. Empty until `pictograms.ts` has loaded them. */
export function pictograms(): SignIconArt {
  return iconArt
}

/** Adopt a freshly decoded set of pictograms. Called by `pictograms.ts`. */
export function setPictograms(art: SignIconArt): void {
  iconArt = art
}

/**
 * Everything a face needs that is not the layout itself: the station's lines (a
 * shield shows a line's own name and colour, §6.3), the board's own size, the
 * city style / optional face background colour, and the resolution to draw at.
 */
export interface SignFaceContext {
  /** The station's lines, in document order. */
  lines: readonly LineDef[]
  /** The line a component with no explicit id points at. Defaults to the first. */
  defaultLineId?: string
  /**
   * The board's size in metres. Every call site knows it — the model reads the
   * module's layout, the editor its own draft — so it is stated rather than
   * inferred from the canvas, because a canvas is allowed to be any resolution
   * and the frame's thickness must not follow the pixels.
   */
  panel: SignPanelSize
  /**
   * Pixels per metre to draw at. Defaults to the plate's own resolution; the
   * editor passes its CSS pixels per metre so a small preview is not drawn at
   * 512 px/m and scaled down.
   */
  ppm?: number
  /**
   * Whether to draw the frame border around the printed area. On by default — it is
   * the border of the real panel, and the model's plate wears it.
   *
   * The editor's tiles turn it **off**: a tile is a patch of the board's own lit
   * face rather than the whole panel, so without it a tile is the board's ground
   * edge to edge, which lets a row of tiles read as one continuous plate.
   */
  frame?: boolean
  /** Station city wayfinding style. Omitted defaults to Guangzhou. */
  cityStyle?: CityStyle
  /** Optional custom face ground colour (`#rrggbb`). Omitted uses the city's default. */
  bg?: string
}

/** Resolved style & palette state for one `drawSignPanel` pass. */
interface ResolvedSignPaint {
  style: SignStyleSpec
  bg: string
  ink: string
  lightBg: boolean
  canvasH: number
  frameInset: number
  framedPanel: boolean
}

/** The line a shield prints: the bound one, else the station's first. */
function resolveLine(comp: Extract<SignComponent, { kind: 'line' }>, ctx: SignFaceContext): LineDef | undefined {
  const id = comp.lineId === '' ? (ctx.defaultLineId ?? '') : comp.lineId
  if (id === '') return ctx.lines[0]
  return ctx.lines.find((l) => l.id === id) ?? ctx.lines[0]
}

/**
 * The face's own `measureText`, wrapped so `sim/sign.ts` sizes a label the way
 * this canvas will actually set it. A canvas that cannot measure — a stub, or a
 * font that has not loaded — reports nothing, and the estimate stands in rather
 * than collapsing every label to zero width.
 */
function signMeasure(g: CanvasRenderingContext2D, family: string, ppm: number): SignMeasure {
  return (text: string, size: number): number => {
    if (typeof g.measureText !== 'function') return estimateSignTextWidth(text, size)
    g.font = `bold ${Math.max(4, size * ppm)}px ${family}`
    const w = g.measureText(text).width
    return w > 0.01 ? w / ppm : estimateSignTextWidth(text, size)
  }
}

/* ------------------------------------------------------------- primitives */

function roundRect(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  g.beginPath()
  g.roundRect(x, y, w, h, Math.max(0, Math.min(r, w / 2, h / 2)))
}

/** A path through `pts`, closed unless asked otherwise. Stroke or fill at the call site. */
function poly(g: CanvasRenderingContext2D, pts: ReadonlyArray<readonly [number, number]>, close = true): void {
  g.beginPath()
  pts.forEach((p, i) => (i === 0 ? g.moveTo(p[0], p[1]) : g.lineTo(p[0], p[1])))
  if (close) g.closePath()
}

function fitFont(g: CanvasRenderingContext2D, text: string, max: number, size: number, weight: string, family: string): number {
  let s = size
  for (let i = 0; i < 60 && s > 6; i++) {
    g.font = `${weight} ${s}px ${family}`
    if (g.measureText(text).width <= max) return s
    s -= 1
  }
  return s
}

/**
 * Tint a pure-white transparent pictogram bitmap into `ink` on a cached offscreen
 * canvas so unframed Guangzhou pictograms stay legible on light custom backgrounds.
 * Falls back to the raw asset in headless Node stubs without a DOM canvas.
 */
function tintedIconArt(art: CanvasImageSource, ink: string): CanvasImageSource {
  if (ink === SIGN_INK_LIGHT || ink === '#ffffff') return art
  if (typeof document === 'undefined' || typeof document.createElement !== 'function') return art
  let byInk = tintedArtCache.get(art)
  const cached = byInk?.get(ink)
  if (cached) return cached
  const src = art as { width?: number; height?: number; naturalWidth?: number; naturalHeight?: number }
  const w = Number(src.naturalWidth ?? src.width ?? 0)
  const h = Number(src.naturalHeight ?? src.height ?? 0)
  if (w <= 0 || h <= 0) return art
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  const tg = canvas.getContext('2d')
  if (!tg) return art
  tg.clearRect(0, 0, w, h)
  tg.drawImage(art, 0, 0, w, h)
  tg.globalCompositeOperation = 'source-in'
  tg.fillStyle = ink
  tg.fillRect(0, 0, w, h)
  if (!byInk) {
    byInk = new Map()
    tintedArtCache.set(art, byInk)
  }
  byInk.set(ink, canvas)
  return canvas
}

/* ------------------------------------------------------------- pictograms */

/**
 * The green 出 / EXIT plate that stands in for the 出口 pictogram in Guangzhou:
 * the 出 and EXIT every station's exit wears, in the station's own type and green.
 */
function drawExitPlate(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, paint: ResolvedSignPaint): void {
  const r = Math.min(w, h) * 0.1
  g.fillStyle = EXIT_GREEN
  roundRect(g, x, y, w, h, r)
  g.fill()
  if (signColourDistance(paint.bg, EXIT_GREEN) < 0.22) {
    g.strokeStyle = paint.ink
    g.lineWidth = Math.max(1.5, Math.min(w, h) * 0.04)
    roundRect(g, x + g.lineWidth / 2, y + g.lineWidth / 2, w - g.lineWidth, h - g.lineWidth, r)
    g.stroke()
  }
  g.fillStyle = SIGN_INK_LIGHT
  g.textAlign = 'center'
  g.textBaseline = 'middle'
  g.font = `bold ${h * 0.46}px ${CJK}`
  g.fillText(t('out'), x + w / 2, y + h * 0.34)
  g.font = `bold ${h * 0.2}px ${LATIN}`
  g.fillText(t('printed_exit'), x + w / 2, y + h * 0.76)
}

/** Doorway frame open at the top with an exiting upward chevron rising through it. */
function drawDoorwayGlyph(g: CanvasRenderingContext2D, x: number, y: number, s: number, glyphColour: string): void {
  const wall = Math.max(1.5, s * 0.088)
  g.save()
  g.strokeStyle = glyphColour
  g.lineWidth = wall
  g.lineCap = 'butt'
  g.lineJoin = 'miter'
  g.beginPath()
  g.moveTo(x + s * 0.31, y + s * 0.34)
  g.lineTo(x + s * 0.18, y + s * 0.34)
  g.lineTo(x + s * 0.18, y + s * 0.84)
  g.lineTo(x + s * 0.82, y + s * 0.84)
  g.lineTo(x + s * 0.82, y + s * 0.34)
  g.lineTo(x + s * 0.69, y + s * 0.34)
  g.stroke()

  // Exiting upward chevron arrow rising through the doorway.
  g.translate(x + s * 0.5, y + s * 0.43)
  g.rotate(-Math.PI / 2)
  drawChevronArrowPolygon(g, s * 0.27, s * 0.22, s * 0.095, glyphColour)
  g.restore()
}

/**
 * Chongqing CRT exit pictogram: a solid ink rounded-square tile with a board-ground
 * doorway frame open at the top and a crisp exiting chevron arrow rising through it
 * (matches CRT exit wayfinding while remaining direction-neutral beside any arrow).
 */
function drawChongqingExitIcon(
  g: CanvasRenderingContext2D,
  x: number,
  y: number,
  s: number,
  paint: ResolvedSignPaint,
): void {
  const r = s * 0.14
  const glyphColour = paint.lightBg ? paint.bg : paint.ink
  if (paint.lightBg) {
    g.fillStyle = SIGN_INK_DARK
    roundRect(g, x, y, s, s, r)
    g.fill()
  } else {
    const stroke = Math.max(1.5, s * 0.065)
    g.strokeStyle = paint.ink
    g.lineWidth = stroke
    roundRect(g, x + stroke / 2, y + stroke / 2, s - stroke, s - stroke, r)
    g.stroke()
  }
  drawDoorwayGlyph(g, x, y, s, glyphColour)
}

/** Shenzhen / Hangzhou green rounded-square exit tile with crisp white border. */
function drawGreenOutlinedExit(g: CanvasRenderingContext2D, x: number, y: number, s: number, paint: ResolvedSignPaint): void {
  const r = s * 0.12
  g.fillStyle = paint.style.exitAccent
  roundRect(g, x, y, s, s, r)
  g.fill()
  const sw = Math.max(1.5, s * 0.045)
  g.strokeStyle = paint.lightBg ? paint.ink : '#ffffff'
  g.lineWidth = sw
  roundRect(g, x + sw / 2, y + sw / 2, s - sw, s - sw, Math.max(0, r - sw / 2))
  g.stroke()
  const outText = t('out')
  const exitText = t('printed_exit')
  g.fillStyle = SIGN_INK_LIGHT
  g.textAlign = 'center'
  g.textBaseline = 'middle'
  g.font = `bold ${fitFont(g, outText, s * 0.86, s * 0.44, 'bold', CJK)}px ${CJK}`
  g.fillText(outText, x + s / 2, y + s * 0.35)
  g.font = `bold ${fitFont(g, exitText, s * 0.84, s * 0.2, 'bold', LATIN)}px ${LATIN}`
  g.fillText(exitText, x + s / 2, y + s * 0.76)
}

/** Beijing / Nanjing deep green near-square exit tile with 出 over EXIT. */
function drawGreenDeepExit(g: CanvasRenderingContext2D, x: number, y: number, s: number, paint: ResolvedSignPaint): void {
  const r = s * 0.07
  g.fillStyle = paint.style.exitAccent
  roundRect(g, x, y, s, s, r)
  g.fill()
  if (signColourDistance(paint.bg, paint.style.exitAccent) < 0.24) {
    const sw = Math.max(1.5, s * 0.045)
    g.strokeStyle = paint.lightBg ? paint.ink : '#ffffff'
    g.lineWidth = sw
    roundRect(g, x + sw / 2, y + sw / 2, s - sw, s - sw, Math.max(0, r - sw / 2))
    g.stroke()
  }
  const outText = t('out')
  const exitText = t('printed_exit')
  g.fillStyle = SIGN_INK_LIGHT
  g.textAlign = 'center'
  g.textBaseline = 'middle'
  g.font = `bold ${fitFont(g, outText, s * 0.86, s * 0.46, 'bold', CJK)}px ${CJK}`
  g.fillText(outText, x + s / 2, y + s * 0.35)
  g.font = `bold ${fitFont(g, exitText, s * 0.84, s * 0.2, 'bold', LATIN)}px ${LATIN}`
  g.fillText(exitText, x + s / 2, y + s * 0.76)
}

/** Tianjin sharp-cornered green exit tile printing full 出口 over EXIT. */
function drawGreenFullExit(g: CanvasRenderingContext2D, x: number, y: number, s: number, paint: ResolvedSignPaint): void {
  const r = s * 0.04
  g.fillStyle = paint.style.exitAccent
  roundRect(g, x, y, s, s, r)
  g.fill()
  if (signColourDistance(paint.bg, paint.style.exitAccent) < 0.24) {
    const sw = Math.max(1.5, s * 0.045)
    g.strokeStyle = paint.lightBg ? paint.ink : '#ffffff'
    g.lineWidth = sw
    roundRect(g, x + sw / 2, y + sw / 2, s - sw, s - sw, Math.max(0, r - sw / 2))
    g.stroke()
  }
  const zhText = t('printed_exit_full_zh')
  const enText = t('printed_exit')
  g.fillStyle = SIGN_INK_LIGHT
  g.textAlign = 'center'
  g.textBaseline = 'middle'
  const zhSize = fitFont(g, zhText, s * 0.88, s * 0.38, 'bold', CJK)
  g.font = `bold ${zhSize}px ${CJK}`
  g.fillText(zhText, x + s / 2, y + s * 0.36)
  const enSize = fitFont(g, enText, s * 0.84, s * 0.21, 'bold', CRT_SANS)
  g.font = `bold ${enSize}px ${CRT_SANS}`
  g.fillText(enText, x + s / 2, y + s * 0.74)
}

/** Shanghai (出口) / Xi'an (出) unboxed bright-yellow exit text directly on the board. */
function drawYellowTextExit(g: CanvasRenderingContext2D, x: number, y: number, s: number, paint: ResolvedSignPaint): void {
  const accent =
    !paint.lightBg && signColourDistance(paint.bg, paint.style.exitAccent) >= 0.26
      ? paint.style.exitAccent
      : paint.ink
  const zhText = paint.style.id === 'shanghai' ? t('printed_exit_full_zh') : t('out')
  const enText = t('printed_exit')
  g.fillStyle = accent
  g.textAlign = 'center'
  g.textBaseline = 'middle'
  const zhTarget = paint.style.id === 'shanghai' ? s * 0.44 : s * 0.56
  const zhSize = fitFont(g, zhText, s * 0.96, zhTarget, 'bold', CJK)
  g.font = `bold ${zhSize}px ${CJK}`
  g.fillText(zhText, x + s / 2, y + s * 0.36)
  const enSize = fitFont(g, enText, s * 0.92, s * 0.24, 'bold', CRT_SANS)
  g.font = `bold ${enSize}px ${CRT_SANS}`
  g.fillText(enText, x + s / 2, y + s * 0.78)
}

/** Chengdu solid bright-yellow rounded square tile with dark doorway + exiting chevron. */
function drawYellowDoorwayTileExit(g: CanvasRenderingContext2D, x: number, y: number, s: number, paint: ResolvedSignPaint): void {
  const tileFill = signColourDistance(paint.bg, paint.style.exitAccent) >= 0.24 ? paint.style.exitAccent : SIGN_INK_DARK
  g.fillStyle = tileFill
  roundRect(g, x, y, s, s, s * 0.12)
  g.fill()
  drawDoorwayGlyph(g, x, y, s, signInkForBg(tileFill))
}

/** Zhengzhou hollow yellow rounded-square outline with yellow doorway + exiting chevron. */
function drawYellowDoorwayOutlineExit(g: CanvasRenderingContext2D, x: number, y: number, s: number, paint: ResolvedSignPaint): void {
  const accent =
    !paint.lightBg && signColourDistance(paint.bg, paint.style.exitAccent) >= 0.26
      ? paint.style.exitAccent
      : paint.ink
  const stroke = Math.max(1.5, s * 0.065)
  g.strokeStyle = accent
  g.lineWidth = stroke
  roundRect(g, x + stroke / 2, y + stroke / 2, s - stroke, s - stroke, s * 0.14)
  g.stroke()
  drawDoorwayGlyph(g, x, y, s, accent)
}

/** Dispatch the city's wayfinding exit mark. */
function drawExitMark(g: CanvasRenderingContext2D, x: number, y: number, s: number, paint: ResolvedSignPaint): void {
  switch (paint.style.exitStyle) {
    case 'green-plate':
      drawExitPlate(g, x, y, s, s, paint)
      return
    case 'doorway':
      drawChongqingExitIcon(g, x, y, s, paint)
      return
    case 'green-outlined':
      drawGreenOutlinedExit(g, x, y, s, paint)
      return
    case 'green-deep':
      drawGreenDeepExit(g, x, y, s, paint)
      return
    case 'green-full':
      drawGreenFullExit(g, x, y, s, paint)
      return
    case 'yellow-text':
      drawYellowTextExit(g, x, y, s, paint)
      return
    case 'yellow-doorway-tile':
      drawYellowDoorwayTileExit(g, x, y, s, paint)
      return
    case 'yellow-doorway-outline':
      drawYellowDoorwayOutlineExit(g, x, y, s, paint)
      return
  }
}

/**
 * The red **禁止** roundel: a ring with a **level** strip across its diameter — the
 * "stop" mark, in the prohibition colour.
 */
function drawStopMark(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, paint: ResolvedSignPaint): void {
  const s = Math.max(1, Math.min(w, h))
  const cx = x + w / 2
  const cy = y + h / 2
  // The stroke is the ring's own thickness, and the radius is measured on its centre
  // line — the outer edge of the ring is therefore the edge of the box.
  const line = s * 0.13
  const r = s / 2 - line / 2
  if (signColourDistance(paint.bg, STOP_RED) < 0.24) {
    g.fillStyle = SIGN_DEFAULT_BG_CHONGQING
    g.beginPath()
    g.arc(cx, cy, s / 2, 0, Math.PI * 2)
    g.fill()
  }
  g.fillStyle = STOP_RED
  // The strip is a **path** rather than a `fillRect`: it is the shape the board's
  // other drawn marks are made of, and the one the recording context behind
  // `tools/render-sign-panel.mjs` can read the corners of.
  poly(g, [
    [cx - r, cy - line / 2],
    [cx + r, cy - line / 2],
    [cx + r, cy + line / 2],
    [cx - r, cy + line / 2],
  ])
  g.fill()
  g.strokeStyle = STOP_RED
  g.lineWidth = line
  g.beginPath()
  g.arc(cx, cy, r, 0, Math.PI * 2)
  g.stroke()
}

/**
 * Draw the Chongqing rounded-square badge housing for a pictogram: solid dark charcoal
 * tile on light boards (matching CRT white/yellow signage), or crisp ink-outlined
 * rounded square on dark/saturated boards. Returns the inner box for the white glyph.
 */
function drawChongqingIconFrame(
  g: CanvasRenderingContext2D,
  x: number,
  y: number,
  s: number,
  paint: ResolvedSignPaint,
): { ix: number; iy: number; is: number } {
  const r = s * 0.14
  if (paint.lightBg) {
    g.fillStyle = SIGN_INK_DARK
    roundRect(g, x, y, s, s, r)
    g.fill()
    const pad = s * 0.12
    return { ix: x + pad, iy: y + pad, is: s - pad * 2 }
  }
  const stroke = Math.max(1.5, s * 0.065)
  g.strokeStyle = paint.ink
  g.lineWidth = stroke
  roundRect(g, x + stroke / 2, y + stroke / 2, s - stroke, s - stroke, r)
  g.stroke()
  const pad = s * 0.14
  return { ix: x + pad, iy: y + pad, is: s - pad * 2 }
}

/**
 * Hollow outline frame for pictograms (`'outlined-square'` and Shanghai `'sharp-outlined'`),
 * leaving the board ground visible inside and returning the padded inner box for the glyph.
 */
function drawOutlinedIconFrame(
  g: CanvasRenderingContext2D,
  x: number,
  y: number,
  s: number,
  radius: number,
  ink: string,
): { ix: number; iy: number; is: number } {
  const stroke = Math.max(1.5, s * 0.06)
  g.strokeStyle = ink
  g.lineWidth = stroke
  roundRect(g, x + stroke / 2, y + stroke / 2, s - stroke, s - stroke, radius)
  g.stroke()
  const pad = s * 0.15
  return { ix: x + pad, iy: y + pad, is: s - pad * 2 }
}

/**
 * Chengdu high-contrast light icon tile: solid `#f4f6f7` rounded square with `#232629`
 * pictogram on dark grounds, inverting to solid `#232629` with `#f4f6f7` glyph on light grounds.
 */
function drawLightTileIconFrame(
  g: CanvasRenderingContext2D,
  x: number,
  y: number,
  s: number,
  lightBg: boolean,
): { ix: number; iy: number; is: number; glyphInk: string } {
  const tileBg = lightBg ? '#232629' : '#f4f6f7'
  const glyphInk = lightBg ? '#f4f6f7' : '#232629'
  g.fillStyle = tileBg
  roundRect(g, x, y, s, s, s * 0.12)
  g.fill()
  const pad = s * 0.12
  return { ix: x + pad, iy: y + pad, is: s - pad * 2, glyphInk }
}

/**
 * One pictogram in the box `(x, y, w, h)`: the **drawn** marks — the exit mark,
 * the 禁止 roundel, the service-counter mark, the divider line and the blank
 * divider — and every other one as bitmap art.
 */
function drawIcon(
  g: CanvasRenderingContext2D,
  icon: SignIcon,
  x: number,
  y: number,
  w: number,
  h: number,
  paint: ResolvedSignPaint,
): void {
  const s = Math.max(1, Math.min(w, h))
  const ox = x + (w - s) / 2
  const oy = y + (h - s) / 2
  if (icon === 'exit') {
    drawExitMark(g, ox, oy, s, paint)
    return
  }
  if (icon === 'stop') {
    drawStopMark(g, ox, oy, s, s, paint)
    return
  }
  if (icon === 'customer-service') {
    switch (paint.style.iconStyle) {
      case 'plain':
        drawCustomerServiceMark(g, ox, oy, s, paint.ink)
        return
      case 'framed': {
        const inner = drawChongqingIconFrame(g, ox, oy, s, paint)
        drawCustomerServiceMark(g, inner.ix, inner.iy, inner.is, SIGN_INK_LIGHT)
        return
      }
      case 'outlined-square':
      case 'sharp-outlined': {
        const radius = paint.style.iconStyle === 'sharp-outlined' ? s * 0.03 : s * 0.14
        const inner = drawOutlinedIconFrame(g, ox, oy, s, radius, paint.ink)
        drawCustomerServiceMark(g, inner.ix, inner.iy, inner.is, paint.ink)
        return
      }
      case 'light-tile': {
        const inner = drawLightTileIconFrame(g, ox, oy, s, paint.lightBg)
        drawCustomerServiceMark(g, inner.ix, inner.iy, inner.is, inner.glyphInk)
        return
      }
    }
  }
  if (icon === 'separator') {
    drawSeparatorMark(g, ox, oy, s, paint.ink)
    return
  }
  if (icon === 'gap') {
    // The blank divider: pure board ground, no ink at all. It still holds its
    // own square on the row (`signInkSize` gives it a pictogram's box), so it
    // reads as spacing between two groups rather than as an empty board.
    return
  }
  const art = iconArt.get(icon)
  if (!art) return
  switch (paint.style.iconStyle) {
    case 'plain':
      g.drawImage(tintedIconArt(art, paint.ink), ox, oy, s, s)
      return
    case 'framed': {
      const inner = drawChongqingIconFrame(g, ox, oy, s, paint)
      g.drawImage(art, inner.ix, inner.iy, inner.is, inner.is)
      return
    }
    case 'outlined-square':
    case 'sharp-outlined': {
      const radius = paint.style.iconStyle === 'sharp-outlined' ? s * 0.03 : s * 0.14
      const inner = drawOutlinedIconFrame(g, ox, oy, s, radius, paint.ink)
      g.drawImage(tintedIconArt(art, paint.ink), inner.ix, inner.iy, inner.is, inner.is)
      return
    }
    case 'light-tile': {
      const inner = drawLightTileIconFrame(g, ox, oy, s, paint.lightBg)
      g.drawImage(tintedIconArt(art, inner.glyphInk), inner.ix, inner.iy, inner.is, inner.is)
      return
    }
  }
}

/** The service-counter pictogram, reusable on an authored board (§5.8). */
function drawCustomerServiceMark(g: CanvasRenderingContext2D, x: number, y: number, size: number, ink: string): void {
  g.save()
  g.translate(x, y)
  g.scale(size / 132, size / 132)
  g.strokeStyle = ink
  g.fillStyle = ink
  g.lineWidth = 4
  g.strokeRect(10, 4, 112, 124)
  for (const cx of [40, 94]) {
    g.beginPath()
    g.arc(cx, 29, 10, 0, Math.PI * 2)
    g.fill()
    g.fillRect(cx - 10, 46, 20, 40)
  }
  g.fillRect(31, 82, 7, 34)
  g.fillRect(44, 82, 7, 34)
  g.fillRect(68, 79, 48, 5)
  g.fillRect(72, 84, 5, 31)
  g.restore()
}

/**
 * The divider between two groups of marks on one board: one vertical line in
 * foreground ink, full bleed top to bottom of its own square.
 */
function drawSeparatorMark(g: CanvasRenderingContext2D, x: number, y: number, size: number, ink: string): void {
  const line = size * 0.12
  const cx = x + size / 2
  g.fillStyle = ink
  poly(g, [
    [cx - line / 2, y],
    [cx + line / 2, y],
    [cx + line / 2, y + size],
    [cx - line / 2, y + size],
  ])
  g.fill()
}

/* ------------------------------------------------------------- components */

/** A component's box on the plate, in pixels, with y growing downward. */
interface PaintBox {
  x: number
  y: number
  w: number
  h: number
}

/**
 * Right-pointing open 45° chevron arrow polygon (Chongqing CRT / DIN transit arrow)
 * centred on `(0, 0)` with half-length `hl`, half-height `hh` and uniform bar
 * thickness `t`. Single closed 9-vertex polygon so diagonal joints stay razor-sharp.
 */
function drawChevronArrowPolygon(
  g: CanvasRenderingContext2D,
  hl: number,
  hh: number,
  t: number,
  ink: string,
): void {
  const halfT = t / 2
  const diag = t * Math.SQRT2
  const crotchX = hl - diag - halfT
  g.fillStyle = ink
  poly(g, [
    [-hl, -halfT],
    [crotchX, -halfT],
    [hl - hh - diag, -hh],
    [hl - hh, -hh],
    [hl, 0],
    [hl - hh, hh],
    [hl - hh - diag, hh],
    [crotchX, halfT],
    [-hl, halfT],
  ])
  g.fill()
}

/**
 * An arrow pointing one of the **eight ways**, or one of the **two U-turns**.
 *
 * Geometry follows `paint.style.arrowStyle`: filled arrows (`filled`, `chunky-filled`)
 * or open 45° chevrons (`chevron`, `stout-chevron`, `slender-chevron`). All rotate
 * around the box's centre.
 */
function drawArrow(g: CanvasRenderingContext2D, dir: string, box: PaintBox, paint: ResolvedSignPaint): void {
  const angles: Record<string, number> = {
    right: 0,
    down: Math.PI / 2,
    left: Math.PI,
    up: -Math.PI / 2,
    'down-right': Math.PI / 4,
    'down-left': (3 * Math.PI) / 4,
    'up-left': (-3 * Math.PI) / 4,
    'up-right': -Math.PI / 4,
  }
  const { x, y, w, h } = box
  const arrowStyle = paint.style.arrowStyle
  // A U-turn: `f` mirrors it, so `uturn-right` bends the head back down on the right.
  const f = dir === 'uturn-right' ? 1 : dir === 'uturn-left' ? -1 : 0
  if (f !== 0) {
    switch (arrowStyle) {
      case 'chevron':
        drawChongqingUturnArrow(g, box, f, paint.ink, 0.165)
        return
      case 'stout-chevron':
        drawChongqingUturnArrow(g, box, f, paint.ink, 0.2)
        return
      case 'slender-chevron':
        drawChongqingUturnArrow(g, box, f, paint.ink, 0.125)
        return
      case 'chunky-filled':
        drawUturnArrow(g, box, f, paint.ink, 0.22)
        return
      case 'filled':
        drawUturnArrow(g, box, f, paint.ink, 0.2)
        return
    }
  }
  g.save()
  g.translate(x + w / 2, y + h / 2)
  g.rotate(angles[dir] ?? 0)
  if (arrowStyle === 'chevron' || arrowStyle === 'stout-chevron' || arrowStyle === 'slender-chevron') {
    const hl = arrowStyle === 'stout-chevron' ? Math.min(w / 2, h * 0.5) : Math.min(w / 2, h * 0.56)
    const hh = arrowStyle === 'slender-chevron' ? h * 0.46 : h * 0.48
    const t = arrowStyle === 'stout-chevron' ? h * 0.21 : arrowStyle === 'slender-chevron' ? h * 0.125 : h * 0.165
    drawChevronArrowPolygon(g, hl, hh, t, paint.ink)
    g.restore()
    return
  }
  // Local frame: a `w`-long, `h`-tall right-pointing filled arrow, centred on 0,0.
  const hw = w / 2
  const hh = h / 2
  const chunky = arrowStyle === 'chunky-filled'
  const shaft = h * (chunky ? 0.34 : 0.3)
  const headStart = hw - h * (chunky ? 0.46 : 0.5)
  g.fillStyle = paint.ink
  poly(g, [
    [-hw, -shaft / 2],
    [headStart, -shaft / 2],
    [headStart, -hh],
    [hw, 0],
    [headStart, hh],
    [headStart, shaft / 2],
    [-hw, shaft / 2],
  ])
  g.fill()
  g.restore()
}

/** Filled-head U-turn arrow: stroked uniform U-bend capped with a filled triangle head. */
function drawUturnArrow(g: CanvasRenderingContext2D, box: PaintBox, f: number, ink: string, lineRatio = 0.2): void {
  const { x, y, w, h } = box
  const line = h * lineRatio
  const r = Math.min(w * 0.28, h * 0.22)
  const cx = x + w / 2
  const bendCy = y + line / 2 + r
  const foot = y + h * 0.96
  const headL = line * 1.7
  const headW = line * 2.6
  const headTop = foot - headL
  const tailX = cx - r
  const headX = cx + r

  g.save()
  g.translate(cx, y + h / 2)
  g.scale(f, 1)
  g.translate(-cx, -(y + h / 2))
  g.strokeStyle = ink
  g.fillStyle = ink
  g.lineWidth = line
  g.lineCap = 'butt'
  g.lineJoin = 'round'
  g.beginPath()
  g.moveTo(tailX, foot)
  g.lineTo(tailX, bendCy)
  g.arc(cx, bendCy, r, Math.PI, 0, false)
  g.lineTo(headX, headTop)
  g.stroke()
  g.beginPath()
  g.moveTo(headX - headW / 2, headTop)
  g.lineTo(headX + headW / 2, headTop)
  g.lineTo(headX, foot)
  g.closePath()
  g.fill()
  g.restore()
}

/** Open-chevron U-turn arrow: uniform stroke with an open 45° chevron head. */
function drawChongqingUturnArrow(
  g: CanvasRenderingContext2D,
  box: PaintBox,
  f: number,
  ink: string,
  lineRatio = 0.165,
): void {
  const { x, y, w, h } = box
  const line = h * lineRatio
  const r = Math.min(w * 0.26, h * 0.22)
  const cx = x + w / 2
  const bendCy = y + line / 2 + r
  const foot = y + h * 0.94
  const wing = Math.min(line * 1.45, Math.max(line, w / 2 - r))
  const tailX = cx - r
  const headX = cx + r

  g.save()
  g.translate(cx, y + h / 2)
  g.scale(f, 1)
  g.translate(-cx, -(y + h / 2))
  g.strokeStyle = ink
  g.lineWidth = line
  g.lineCap = 'butt'
  g.lineJoin = 'miter'
  g.beginPath()
  g.moveTo(tailX, foot)
  g.lineTo(tailX, bendCy)
  g.arc(cx, bendCy, r, Math.PI, 0, false)
  g.lineTo(headX, foot - line * 0.35)
  g.stroke()

  g.beginPath()
  g.moveTo(headX - wing, foot - wing)
  g.lineTo(headX, foot)
  g.lineTo(headX + wing, foot - wing)
  g.stroke()
  g.restore()
}

/**
 * Chongqing CRT line badge: vertical colour bar on the left, large crisp numeral
 * and stacked `号线 / Line` (or named line + English gloss for non-numbered lines).
 * When the board's custom background matches the line colour (e.g. a Line 6 pink
 * platform sign), places the badge on a contrasting light plaque so it stays sharp.
 */
function drawChongqingLineBadge(
  g: CanvasRenderingContext2D,
  ctx: SignFaceContext,
  comp: Extract<SignComponent, { kind: 'line' }>,
  box: PaintBox,
  paint: ResolvedSignPaint,
): void {
  const { x, y, w, h } = box
  const line = resolveLine(comp, ctx)
  const lineColour = line?.colour ?? SIGN_LINE_FALLBACK_COLOUR
  const name = line?.name ?? t('no_line_assigned')
  const clash = signColourDistance(paint.bg, lineColour) < 0.24

  const margin = Math.max(paint.frameInset * 1.4, 4)
  const fullTop = paint.framedPanel ? Math.max(margin, y - h * 0.18) : y + h * 0.04
  const fullBottom = paint.framedPanel ? Math.min(paint.canvasH - margin, y + h + h * 0.18) : y + h * 0.96

  let badgeInk = paint.ink
  if (clash) {
    const plaqueBg = isLightSignBg(lineColour) ? SIGN_INK_DARK : SIGN_DEFAULT_BG_CHONGQING
    g.fillStyle = plaqueBg
    const pt = paint.framedPanel ? fullTop : y
    const pb = paint.framedPanel ? fullBottom : y + h
    roundRect(g, x, pt, w, Math.max(4, pb - pt), paint.framedPanel ? Math.min(w, h) * 0.04 : Math.min(w, h) * 0.08)
    g.fill()
    badgeInk = signInkForBg(plaqueBg)
  }

  const barW = Math.max(4, w * (clash ? 0.13 : 0.145))
  const barX = clash ? x + w * 0.055 : x
  const barTop = clash ? y + h * 0.04 : fullTop
  const barBottom = clash ? y + h * 0.96 : fullBottom
  g.fillStyle = lineColour
  g.fillRect(barX, barTop, barW, Math.max(4, barBottom - barTop))

  const numMatch = /^(\d+)\s*号线$/.exec(name.trim()) ?? /^Line\s+(\d+)$/i.exec(name.trim())
  const cx0 = barX + barW + w * 0.05
  const cx1 = clash ? x + w * 0.955 : x + w
  const availW = Math.max(8, cx1 - cx0)

  g.fillStyle = badgeInk
  if (numMatch) {
    const num = numMatch[1]
    const numFrac = num.length >= 2 ? 0.54 : 0.45
    const numColW = availW * numFrac
    const gap = availW * 0.035
    const suffixX = cx0 + numColW + gap
    const suffixColW = Math.max(8, cx1 - suffixX)

    const numSize = fitFont(g, num, numColW, h * (num.length >= 2 ? 0.8 : 0.96), '600', CRT_SANS)
    g.font = `600 ${numSize}px ${CRT_SANS}`
    g.textAlign = 'center'
    g.textBaseline = 'middle'
    g.fillText(num, cx0 + numColW / 2, y + h * 0.52)

    const zhSuffix = t('printed_line_suffix')
    const enWord = comp.english ? t('printed_line_word') : ''
    g.textAlign = 'left'
    if (enWord !== '') {
      const zhSize = fitFont(g, zhSuffix, suffixColW, h * 0.35, '600', CJK)
      g.font = `600 ${zhSize}px ${CJK}`
      g.fillText(zhSuffix, suffixX, y + h * 0.34)
      const enSize = fitFont(g, enWord, suffixColW, h * 0.22, '500', CRT_SANS)
      g.font = `500 ${enSize}px ${CRT_SANS}`
      g.fillText(enWord, suffixX, y + h * 0.7)
    } else {
      const zhSize = fitFont(g, zhSuffix, suffixColW, h * 0.4, '600', CJK)
      g.font = `600 ${zhSize}px ${CJK}`
      g.fillText(zhSuffix, suffixX, y + h * 0.52)
    }
    return
  }

  // Named non-numbered line (e.g. 环线, 江跳线, APM线). Only stack an English
  // sub-label when `signLineEnglish` yields genuine Latin text (e.g. APM).
  const rawEn = comp.english ? signLineEnglish(name) : ''
  const en = /[A-Za-z]/.test(rawEn) && rawEn !== name ? rawEn : ''
  g.textAlign = 'left'
  g.textBaseline = 'middle'
  if (en !== '') {
    const zhSize = fitFont(g, name, availW, h * 0.44, '600', CJK)
    g.font = `600 ${zhSize}px ${CJK}`
    g.fillText(name, cx0, y + h * 0.35)
    const enSize = fitFont(g, en, availW, h * 0.22, '500', CRT_SANS)
    g.font = `500 ${enSize}px ${CRT_SANS}`
    g.fillText(en, cx0, y + h * 0.7)
  } else {
    const zhSize = fitFont(g, name, availW, h * 0.5, '600', CJK)
    g.font = `600 ${zhSize}px ${CJK}`
    g.fillText(name, cx0, y + h * 0.52)
  }
}

/** Match a standard numbered line (`5号线` or `Line 5`). */
function matchLineNumber(name: string): RegExpExecArray | null {
  const trimmed = name.trim()
  return /^(\d+)\s*号线$/.exec(trimmed) ?? /^Line\s+(\d+)$/i.exec(trimmed)
}

/** English sub-label for a non-numbered line, only when genuine Latin text differs from `name`. */
function latinLineSubLabel(name: string, english: boolean): string {
  if (!english) return ''
  const rawEn = signLineEnglish(name)
  return /[A-Za-z]/.test(rawEn) && rawEn !== name ? rawEn : ''
}

/** Compact chip glyph placed inside a square/tall-rect/circle badge for non-numbered lines. */
function shortLineChipLabel(name: string): string {
  const short = signLineNumber(name)
  const chars = [...short]
  return chars.length > 3 ? chars.slice(0, 2).join('') : short
}

/**
 * Stacked external line label printed to the right of a numeral or colour mark:
 * `号线` over `Line N` for numbered lines, or full line name + optional Latin gloss.
 */
function drawExternalLineLabel(
  g: CanvasRenderingContext2D,
  rx: number,
  y: number,
  rw: number,
  h: number,
  name: string,
  numMatch: RegExpExecArray | null,
  english: boolean,
  ink: string,
): void {
  g.fillStyle = ink
  g.textAlign = 'left'
  g.textBaseline = 'middle'
  if (numMatch) {
    const num = numMatch[1]
    const zhSuffix = t('printed_line_suffix')
    const enLabel = english ? `${t('printed_line_word')} ${num}` : ''
    if (enLabel !== '') {
      const zhSize = fitFont(g, zhSuffix, rw, h * 0.35, '600', CJK)
      g.font = `600 ${zhSize}px ${CJK}`
      g.fillText(zhSuffix, rx, y + h * 0.34)
      const enSize = fitFont(g, enLabel, rw, h * 0.22, '500', CRT_SANS)
      g.font = `500 ${enSize}px ${CRT_SANS}`
      g.fillText(enLabel, rx, y + h * 0.7)
    } else {
      const zhSize = fitFont(g, zhSuffix, rw, h * 0.42, '600', CJK)
      g.font = `600 ${zhSize}px ${CJK}`
      g.fillText(zhSuffix, rx, y + h * 0.52)
    }
    return
  }
  const en = latinLineSubLabel(name, english)
  if (en !== '') {
    const zhSize = fitFont(g, name, rw, h * 0.4, '600', CJK)
    g.font = `600 ${zhSize}px ${CJK}`
    g.fillText(name, rx, y + h * 0.35)
    const enSize = fitFont(g, en, rw, h * 0.22, '500', CRT_SANS)
    g.font = `500 ${enSize}px ${CRT_SANS}`
    g.fillText(en, rx, y + h * 0.7)
  } else {
    const zhSize = fitFont(g, name, rw, h * 0.46, '600', CJK)
    g.font = `600 ${zhSize}px ${CJK}`
    g.fillText(name, rx, y + h * 0.52)
  }
}

/**
 * Chengdu line badge: thick sharp vertical colour pillar aligned cleanly to the
 * content row height + huge bold geometric numeral + stacked `号线` / `Line N` outside.
 */
function drawPillarLineBadge(
  g: CanvasRenderingContext2D,
  ctx: SignFaceContext,
  comp: Extract<SignComponent, { kind: 'line' }>,
  box: PaintBox,
  paint: ResolvedSignPaint,
): void {
  const { x, y, w, h } = box
  const line = resolveLine(comp, ctx)
  const lineColour = line?.colour ?? SIGN_LINE_FALLBACK_COLOUR
  const name = line?.name ?? t('no_line_assigned')
  const clash = signColourDistance(paint.bg, lineColour) < 0.24

  let badgeInk = paint.ink
  if (clash) {
    const plaqueBg = isLightSignBg(lineColour) ? SIGN_INK_DARK : SIGN_DEFAULT_BG_CHONGQING
    g.fillStyle = plaqueBg
    roundRect(g, x, y, w, h, Math.min(w, h) * 0.08)
    g.fill()
    badgeInk = signInkForBg(plaqueBg)
  }

  const barW = Math.max(4, w * (clash ? 0.17 : 0.19))
  const barX = clash ? x + w * 0.045 : x
  const barTop = y + h * 0.04
  const barH = Math.max(4, h * 0.92)
  g.fillStyle = lineColour
  g.fillRect(barX, barTop, barW, barH)

  const numMatch = matchLineNumber(name)
  const cx0 = barX + barW + w * 0.045
  const cx1 = clash ? x + w * 0.96 : x + w
  const availW = Math.max(8, cx1 - cx0)

  if (numMatch) {
    const num = numMatch[1]
    const numColW = availW * (num.length >= 2 ? 0.5 : 0.44)
    const gap = availW * 0.035
    const suffixX = cx0 + numColW + gap
    const suffixColW = Math.max(8, cx1 - suffixX)

    g.fillStyle = badgeInk
    const numSize = fitFont(g, num, numColW, h * (num.length >= 2 ? 0.78 : 0.94), '700', CRT_SANS)
    g.font = `700 ${numSize}px ${CRT_SANS}`
    g.textAlign = 'center'
    g.textBaseline = 'middle'
    g.fillText(num, cx0 + numColW / 2, y + h * 0.52)

    drawExternalLineLabel(g, suffixX, y, suffixColW, h, name, numMatch, comp.english, badgeInk)
    return
  }

  drawExternalLineLabel(g, cx0, y, availW, h, name, null, comp.english, badgeInk)
}

/**
 * Outlined pill line badge (Shenzhen, Beijing, Wuhan, Tianjin, Hangzhou): solid
 * line-colour rounded rectangle with crisp border and 2-column numeral + `号线 / Line N`
 * split inside. Beijing uses full width (`wide`); the others use compact square-ish aspect.
 */
function drawOutlinedPillLineBadge(
  g: CanvasRenderingContext2D,
  ctx: SignFaceContext,
  comp: Extract<SignComponent, { kind: 'line' }>,
  box: PaintBox,
  paint: ResolvedSignPaint,
): void {
  const { x, y, w, h } = box
  const line = resolveLine(comp, ctx)
  const lineColour = line?.colour ?? SIGN_LINE_FALLBACK_COLOUR
  const name = line?.name ?? t('no_line_assigned')

  const pw = paint.style.lineBadgeAspect === 'wide' ? w : Math.min(w, h * 1.24)
  const px = x + (w - pw) / 2
  const py = y
  const ph = h
  const r = Math.min(pw, ph) * 0.13

  g.fillStyle = lineColour
  roundRect(g, px, py, pw, ph, r)
  g.fill()

  const clash = signColourDistance(paint.bg, lineColour) < 0.24
  if (!paint.lightBg || clash) {
    const sw = Math.max(1.5, Math.min(pw, ph) * 0.035)
    g.strokeStyle = paint.lightBg ? paint.ink : '#ffffff'
    g.lineWidth = sw
    roundRect(g, px + sw / 2, py + sw / 2, pw - sw, ph - sw, Math.max(0, r - sw / 2))
    g.stroke()
  }

  const pillInk = signInkForBg(lineColour)
  const numMatch = matchLineNumber(name)
  g.fillStyle = pillInk
  g.textBaseline = 'middle'

  if (numMatch) {
    const num = numMatch[1]
    const padX = pw * 0.075
    const ix = px + padX
    const iw = Math.max(8, pw - padX * 2)
    const numColW = iw * (num.length >= 2 ? 0.48 : 0.44)
    const gap = iw * 0.03
    const rx = ix + numColW + gap
    const rw = Math.max(8, ix + iw - rx)

    const numSize = fitFont(g, num, numColW, ph * (num.length >= 2 ? 0.66 : 0.78), 'bold', CRT_SANS)
    g.font = `bold ${numSize}px ${CRT_SANS}`
    g.textAlign = 'center'
    g.fillText(num, ix + numColW / 2, py + ph * 0.52)

    const zhSuffix = t('printed_line_suffix')
    const enLabel = comp.english ? `${t('printed_line_word')} ${num}` : ''
    g.textAlign = 'left'
    if (enLabel !== '') {
      const zhSize = fitFont(g, zhSuffix, rw, ph * 0.3, 'bold', CJK)
      g.font = `bold ${zhSize}px ${CJK}`
      g.fillText(zhSuffix, rx, py + ph * 0.35)
      const enSize = fitFont(g, enLabel, rw, ph * 0.19, '600', CRT_SANS)
      g.font = `600 ${enSize}px ${CRT_SANS}`
      g.fillText(enLabel, rx, py + ph * 0.68)
    } else {
      const zhSize = fitFont(g, zhSuffix, rw, ph * 0.36, 'bold', CJK)
      g.font = `bold ${zhSize}px ${CJK}`
      g.fillText(zhSuffix, rx, py + ph * 0.52)
    }
    return
  }

  const en = latinLineSubLabel(name, comp.english)
  g.textAlign = 'center'
  if (en !== '') {
    const zhSize = fitFont(g, name, pw * 0.86, ph * 0.44, 'bold', CJK)
    g.font = `bold ${zhSize}px ${CJK}`
    g.fillText(name, px + pw / 2, py + ph * 0.36)
    const enSize = fitFont(g, en, pw * 0.86, ph * 0.22, '600', LATIN)
    g.font = `600 ${enSize}px ${LATIN}`
    g.fillText(en, px + pw / 2, py + ph * 0.72)
  } else {
    const zhSize = fitFont(g, name, pw * 0.86, ph * 0.5, 'bold', CJK)
    g.font = `bold ${zhSize}px ${CJK}`
    g.fillText(name, px + pw / 2, py + ph * 0.52)
  }
}

/**
 * Sharp square numeral badge (Shanghai with white border, Xi'an borderless): 90°-cornered
 * coloured square containing only the numeral, with stacked `号线 / Line N` outside right.
 */
function drawSquareNumLineBadge(
  g: CanvasRenderingContext2D,
  ctx: SignFaceContext,
  comp: Extract<SignComponent, { kind: 'line' }>,
  box: PaintBox,
  paint: ResolvedSignPaint,
): void {
  const { x, y, w, h } = box
  const line = resolveLine(comp, ctx)
  const lineColour = line?.colour ?? SIGN_LINE_FALLBACK_COLOUR
  const name = line?.name ?? t('no_line_assigned')

  const sq = Math.min(h * 0.96, w * 0.44)
  const sqX = x
  const sqY = y + (h - sq) / 2
  g.fillStyle = lineColour
  g.fillRect(sqX, sqY, sq, sq)

  const clash = signColourDistance(paint.bg, lineColour) < 0.24
  if ((paint.style.lineBorder && !paint.lightBg) || clash) {
    const sw = Math.max(1.5, sq * 0.045)
    g.strokeStyle = paint.lightBg ? paint.ink : '#ffffff'
    g.lineWidth = sw
    g.strokeRect(sqX + sw / 2, sqY + sw / 2, sq - sw, sq - sw)
  }

  const numMatch = matchLineNumber(name)
  const chip = numMatch ? numMatch[1] : shortLineChipLabel(name)
  const chipInk = signInkForBg(lineColour)
  g.fillStyle = chipInk
  g.textAlign = 'center'
  g.textBaseline = 'middle'
  const chipFamily = numMatch ? CRT_SANS : CJK
  const chipTarget = numMatch ? sq * (chip.length >= 2 ? 0.64 : 0.78) : sq * 0.48
  const chipSize = fitFont(g, chip, sq * 0.82, chipTarget, 'bold', chipFamily)
  g.font = `bold ${chipSize}px ${chipFamily}`
  g.fillText(chip, sqX + sq / 2, sqY + sq * 0.52)

  const rx = sqX + sq + w * 0.06
  const rw = Math.max(8, x + w - rx)
  drawExternalLineLabel(g, rx, y, rw, h, name, numMatch, comp.english, paint.ink)
}

/**
 * Zhengzhou tall narrow sharp-cornered vertical rectangle badge containing only the
 * numeral, with stacked `号线 / Line N` printed outside to the right.
 */
function drawTallRectLineBadge(
  g: CanvasRenderingContext2D,
  ctx: SignFaceContext,
  comp: Extract<SignComponent, { kind: 'line' }>,
  box: PaintBox,
  paint: ResolvedSignPaint,
): void {
  const { x, y, w, h } = box
  const line = resolveLine(comp, ctx)
  const lineColour = line?.colour ?? SIGN_LINE_FALLBACK_COLOUR
  const name = line?.name ?? t('no_line_assigned')

  const rectW = Math.max(8, w * 0.34)
  g.fillStyle = lineColour
  g.fillRect(x, y, rectW, h)

  if (signColourDistance(paint.bg, lineColour) < 0.24) {
    const sw = Math.max(1.5, Math.min(rectW, h) * 0.05)
    g.strokeStyle = paint.lightBg ? paint.ink : '#ffffff'
    g.lineWidth = sw
    g.strokeRect(x + sw / 2, y + sw / 2, rectW - sw, h - sw)
  }

  const numMatch = matchLineNumber(name)
  const chip = numMatch ? numMatch[1] : shortLineChipLabel(name)
  g.fillStyle = signInkForBg(lineColour)
  g.textAlign = 'center'
  g.textBaseline = 'middle'
  const chipFamily = numMatch ? CRT_SANS : CJK
  const chipTarget = numMatch ? h * (chip.length >= 2 ? 0.56 : 0.72) : h * 0.42
  const chipSize = fitFont(g, chip, rectW * 0.84, chipTarget, 'bold', chipFamily)
  g.font = `bold ${chipSize}px ${chipFamily}`
  g.fillText(chip, x + rectW / 2, y + h * 0.52)

  const rx = x + rectW + w * 0.06
  const rw = Math.max(8, x + w - rx)
  drawExternalLineLabel(g, rx, y, rw, h, name, numMatch, comp.english, paint.ink)
}

/**
 * Nanjing circular numeral disc filled in line colour containing the bold numeral,
 * with stacked `号线 / Line N` printed outside to the right.
 */
function drawCircleNumLineBadge(
  g: CanvasRenderingContext2D,
  ctx: SignFaceContext,
  comp: Extract<SignComponent, { kind: 'line' }>,
  box: PaintBox,
  paint: ResolvedSignPaint,
): void {
  const { x, y, w, h } = box
  const line = resolveLine(comp, ctx)
  const lineColour = line?.colour ?? SIGN_LINE_FALLBACK_COLOUR
  const name = line?.name ?? t('no_line_assigned')

  const r = Math.min(h * 0.47, w * 0.25)
  const cx = x + r
  const cy = y + h / 2
  g.fillStyle = lineColour
  g.beginPath()
  g.arc(cx, cy, r, 0, Math.PI * 2)
  g.fill()

  if (signColourDistance(paint.bg, lineColour) < 0.24) {
    const sw = Math.max(1.5, r * 0.09)
    g.strokeStyle = paint.lightBg ? paint.ink : '#ffffff'
    g.lineWidth = sw
    g.beginPath()
    g.arc(cx, cy, Math.max(1, r - sw / 2), 0, Math.PI * 2)
    g.stroke()
  }

  const numMatch = matchLineNumber(name)
  const chip = numMatch ? numMatch[1] : shortLineChipLabel(name)
  g.fillStyle = signInkForBg(lineColour)
  g.textAlign = 'center'
  g.textBaseline = 'middle'
  const chipFamily = numMatch ? CRT_SANS : CJK
  const chipTarget = numMatch ? r * (chip.length >= 2 ? 1.15 : 1.42) : r * 0.9
  const chipSize = fitFont(g, chip, r * 1.48, chipTarget, 'bold', chipFamily)
  g.font = `bold ${chipSize}px ${chipFamily}`
  g.fillText(chip, cx, cy + r * 0.04)

  const rx = cx + r + w * 0.06
  const rw = Math.max(8, x + w - rx)
  drawExternalLineLabel(g, rx, y, rw, h, name, numMatch, comp.english, paint.ink)
}

/**
 * A line badge styled to the station city's real-world wayfinding standard, reading
 * the live station document so renaming or recolouring a line reprints every board
 * that carries it (§6.3).
 */
function drawLineBadge(
  g: CanvasRenderingContext2D,
  ctx: SignFaceContext,
  comp: Extract<SignComponent, { kind: 'line' }>,
  box: PaintBox,
  paint: ResolvedSignPaint,
): void {
  switch (paint.style.lineStyle) {
    case 'bar':
      drawChongqingLineBadge(g, ctx, comp, box, paint)
      return
    case 'pillar':
      drawPillarLineBadge(g, ctx, comp, box, paint)
      return
    case 'outlined-pill':
      drawOutlinedPillLineBadge(g, ctx, comp, box, paint)
      return
    case 'square-num':
      drawSquareNumLineBadge(g, ctx, comp, box, paint)
      return
    case 'tall-rect':
      drawTallRectLineBadge(g, ctx, comp, box, paint)
      return
    case 'circle-num':
      drawCircleNumLineBadge(g, ctx, comp, box, paint)
      return
    case 'shield':
      break
  }
  const { x, y, w, h } = box
  const line = resolveLine(comp, ctx)
  const shieldColour = line?.colour ?? SIGN_LINE_FALLBACK_COLOUR
  const radius = Math.min(w, h) * 0.14
  g.fillStyle = shieldColour
  roundRect(g, x, y, w, h, radius)
  g.fill()
  if (signColourDistance(paint.bg, shieldColour) < 0.22) {
    g.strokeStyle = paint.ink
    g.lineWidth = Math.max(1.5, Math.min(w, h) * 0.03)
    roundRect(g, x + g.lineWidth / 2, y + g.lineWidth / 2, w - g.lineWidth, h - g.lineWidth, radius)
    g.stroke()
  }

  const name = line?.name ?? t('no_line_assigned')
  const numMatch = matchLineNumber(name)

  g.fillStyle = isLightSignBg(shieldColour) ? SIGN_INK_DARK : '#ffffff'
  g.textBaseline = 'middle'

  if (numMatch) {
    const num = numMatch[1]
    const multiDigit = num.length >= 2
    const padX = w * (multiDigit ? 0.055 : 0.07)
    const ix = x + padX
    const iw = Math.max(8, w - padX * 2)
    const numColW = iw * (multiDigit ? 0.49 : 0.38)
    const gap = iw * (multiDigit ? 0.04 : 0.06)
    const rx = ix + numColW + gap
    const rw = Math.max(8, ix + iw - rx)

    const numSize = fitFont(g, num, numColW, h * (multiDigit ? 0.86 : 1.02), '400', CRT_SANS)
    g.font = `400 ${numSize}px ${CRT_SANS}`
    g.textAlign = 'center'
    g.fillText(num, ix + numColW / 2, y + h * 0.55)

    const zhSuffix = t('printed_line_suffix')
    const enLabel = comp.english ? `${t('printed_line_word')} ${num}` : ''
    g.textAlign = 'left'
    if (enLabel !== '') {
      const zhSize = fitFont(g, zhSuffix, rw, h * 0.41, '400', CJK)
      g.font = `400 ${zhSize}px ${CJK}`
      g.fillText(zhSuffix, rx, y + h * 0.36)
      const enSize = fitFont(g, enLabel, rw, h * 0.31, '400', CRT_SANS)
      g.font = `400 ${enSize}px ${CRT_SANS}`
      g.fillText(enLabel, rx, y + h * 0.77)
    } else {
      const zhSize = fitFont(g, zhSuffix, rw, h * 0.44, '400', CJK)
      g.font = `400 ${zhSize}px ${CJK}`
      g.fillText(zhSuffix, rx, y + h * 0.52)
    }
    return
  }

  const en = comp.english && line ? guangzhouLineEnglish(name) : ''
  g.textAlign = 'center'
  if (en === '') {
    const size = fitFont(g, name, w * 0.86, h * 0.52, '500', CJK)
    g.font = `500 ${size}px ${CJK}`
    g.fillText(name, x + w / 2, y + h * 0.52)
    return
  }
  const size = fitFont(g, name, w * 0.84, h * 0.44, '500', CJK)
  g.font = `500 ${size}px ${CJK}`
  g.fillText(name, x + w / 2, y + h * 0.38)
  const enSize = fitFont(g, en, w * 0.88, h * 0.23, '400', CRT_SANS)
  g.font = `400 ${enSize}px ${CRT_SANS}`
  g.fillText(en, x + w / 2, y + h * 0.76)
}

/**
 * A typed label: 中文 up to `SIGN_TEXT_MAX`, its English gloss up to
 * `SIGN_TEXT_EN_MAX` (both 24), rendered in contrast-aware foreground ink.
 */
function drawText(
  g: CanvasRenderingContext2D,
  comp: Extract<SignComponent, { kind: 'text' }>,
  box: PaintBox,
  sizeM: number,
  panelW: number,
  ppm: number,
  ink: string,
): void {
  const lines = signTextLines(comp.text)
  if (lines.length === 0) return
  g.textAlign = 'left'
  g.textBaseline = 'alphabetic'
  const rowM = sizeM / lines.length
  const size = rowM / 1.15
  const rowH = rowM * ppm
  for (const [i, line] of lines.entries()) {
    let font = size * signTextLineScale(i, line) * ppm
    g.font = `bold ${font}px ${CJK}`
    while (g.measureText(line).width > panelW * ppm && font > 6) {
      font -= 1
      g.font = `bold ${font}px ${CJK}`
    }
    const top = box.y + box.h - (lines.length - i) * rowH
    const metrics = g.measureText(line)
    const ascent = metrics.actualBoundingBoxAscent || font * 0.8
    const descent = metrics.actualBoundingBoxDescent ?? font * 0.2
    const baseY = lines.length === 1
      ? top + rowH * 0.5 + (ascent - descent) * 0.5
      : top + font + (rowH - font) * 0.5
    const inkWidth = [...line].reduce((width, ch) => width + g.measureText(ch).width, 0)
    let cursor = box.x + (lines.length === 1 ? (box.w - inkWidth) * 0.5 : 0)
    g.fillStyle = ink
    for (const ch of line) {
      g.fillText(ch, cursor, baseY)
      cursor += g.measureText(ch).width
    }
  }
}

/** A pictogram component: drawn into the mark's own square inside `box`. */
function drawIconComponent(
  g: CanvasRenderingContext2D,
  comp: Extract<SignComponent, { kind: 'icon' }>,
  box: PaintBox,
  ppm: number,
  paint: ResolvedSignPaint,
): void {
  const markPx = SIGN_SIZE.icon.w * clampSignScale(comp.scale) * ppm
  drawIcon(g, comp.icon, box.x, box.y, Math.min(box.w, markPx), Math.min(box.h, markPx), paint)
}

/**
 * Draw one measured piece. `declared` is the size `signPieceSize` reported, which
 * is what a text component needs to know to stack its lines.
 */
function drawPiece(
  g: CanvasRenderingContext2D,
  ctx: SignFaceContext,
  comp: SignComponent,
  box: PaintBox,
  declared: { w: number; h: number },
  panelW: number,
  ppm: number,
  paint: ResolvedSignPaint,
): void {
  switch (comp.kind) {
    case 'arrow':
      drawArrow(g, comp.arrow, box, paint)
      break
    case 'line':
      drawLineBadge(g, ctx, comp, box, paint)
      break
    case 'text':
      drawText(g, comp, box, declared.h, panelW, ppm, paint.ink)
      break
    case 'icon':
      drawIconComponent(g, comp, box, ppm, paint)
      break
  }
}

/* ------------------------------------------------------------------ face */

/**
 * The span the **printed ink** of a laid-out row covers, in metres from the panel's
 * left: from the first mark's ink's left edge to the last one's ink's right edge.
 */
function inkSpan(pieces: readonly SignPiece[]): { left: number; right: number } {
  return {
    left: Math.min(...pieces.map((p) => p.x - p.inkW / 2)),
    right: Math.max(...pieces.map((p) => p.x + p.inkW / 2)),
  }
}

/**
 * Draw one face of a board into `g`.
 *
 * The canvas must already be sized to `ctx.panel` at `ctx.ppm` pixels per metre
 * (the model's texture is `signPlate(panel)`, the editor's its own CSS box).
 * Visual style (ground colour, ink contrast, arrow shape, line badge and icon
 * framing) follows `ctx.cityStyle` and `ctx.bg`.
 */
export function drawSignPanel(
  g: CanvasRenderingContext2D,
  layout: readonly SignComponent[],
  ctx: SignFaceContext,
  face: SignFace = 'both',
): void {
  const canvas = g.canvas as HTMLCanvasElement | undefined
  const ppm = ctx.ppm ?? PX_PER_METRE
  const W = canvas?.width ?? Math.round(ctx.panel.w * ppm)
  const H = canvas?.height ?? Math.round(ctx.panel.h * ppm)
  const { w: contentW } = signContentBox(ctx.panel)
  const padX = W * (PANEL_INSET / (1 - PANEL_INSET * 2))
  const padY = H * (PANEL_INSET / (1 - PANEL_INSET * 2))
  const frame = Math.max(3, Math.min(padX, padY))

  const style = signStyleFor(ctx.cityStyle)
  const bg = resolveSignBg(ctx.bg, ctx.cityStyle)
  const ink = signInkForBg(bg)
  const lightBg = isLightSignBg(bg)
  const framedPanel = ctx.frame !== false
  const paint: ResolvedSignPaint = { style, bg, ink, lightBg, canvasH: H, frameInset: frame, framedPanel }

  g.setTransform(1, 0, 0, 1, 0, 0)
  g.clearRect(0, 0, W, H)
  g.fillStyle = bg
  g.fillRect(0, 0, W, H)
  if (framedPanel) {
    const frameColour = signFrameForBg(bg, style)
    g.strokeStyle = frameColour
    g.lineWidth = Math.max(1, frame * (lightBg ? 0.4 : 0.5))
    g.strokeRect(g.lineWidth / 2, g.lineWidth / 2, W - g.lineWidth, H - g.lineWidth)
    if (style.innerFrame) {
      const innerInset = frame * 1.4
      const innerLw = Math.max(1.5, ppm * 0.005)
      if (W > innerInset * 2 + innerLw * 2 && H > innerInset * 2 + innerLw * 2) {
        g.strokeStyle = frameColour
        g.lineWidth = innerLw
        roundRect(g, innerInset, innerInset, W - innerInset * 2, H - innerInset * 2, Math.max(2, frame * 0.6))
        g.stroke()
      }
    }
  }

  const measure = signMeasure(g, CJK, ppm)
  const pieces = signPieces(layout, ctx.panel, face, measure)
  const inkBox = pieces.length === 0 ? null : inkSpan(pieces)
  const offX = inkBox === null ? 0 : padX + (W - 2 * padX - (inkBox.right - inkBox.left) * ppm) / 2 - inkBox.left * ppm
  const byId = new Map(layout.map((c) => [c.id, c]))
  for (const piece of pieces) {
    const comp = byId.get(piece.id)
    if (!comp) continue
    const inkW = piece.inkW * ppm
    const inkH = piece.inkH * ppm
    const box: PaintBox = {
      x: offX + piece.x * ppm - inkW / 2,
      y: H / 2 - inkH / 2,
      w: inkW,
      h: inkH,
    }
    drawPiece(g, ctx, { ...comp, scale: piece.scale } as SignComponent, box, { w: piece.inkW, h: piece.inkH }, contentW, ppm, paint)
  }
}

export type { SignPiece }
