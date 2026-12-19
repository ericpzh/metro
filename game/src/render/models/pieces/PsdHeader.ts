import { drawModelText } from '../../modelLabels.ts'
import { psdStyleFor, type CityStyle } from '../../../sim/cityStyles.ts'
import { t } from '../../../sim/i18n.ts'
import { signInkForBg, signLineNumber } from '../../../sim/sign.ts'
import type { LineDef } from '../../../sim/types.ts'
import { railLineDirection } from '../../../sim/track.ts'
import type { PlatformEdgeModule } from '../../../sim/track.ts'

/** Full-height fascia, with its space taken from the glazed doorway below. */
export const PSD_HEADER_HEIGHT = 0.53
export const PSD_HEADER_PIXELS = 256

const CJK = '"Microsoft YaHei", "Noto Sans SC", sans-serif'
const SANS = '"Helvetica Neue", Arial, "Microsoft YaHei", sans-serif'
const CQ_MUTED_BAND = '#b1b5bc'
const CQ_SPUR_COLOURS = ['#e4002b', '#003da5', '#dc8633', '#007a33', '#f67599'] as const

function stationCodeOnLine(line: LineDef | undefined, stationName: string): string {
  const trimmed = stationName.trim()
  if (!trimmed || !line?.stations?.length) return ''
  const idx = line.stations.findIndex((s) => s.trim() === trimmed)
  if (idx < 0) return ''
  return String(idx + 1).padStart(2, '0')
}

export function psdHeaderInfo(line: LineDef | undefined, mod: PlatformEdgeModule, name: string) {
  const down = railLineDirection(mod.cfg.dir, line?.direction, line, name) === 'down'
  const destination = (down ? line?.downTerminus : line?.upTerminus)?.trim() ?? ''
  const rawLineName = line?.name?.trim() ?? ''
  const lineNumber = rawLineName ? signLineNumber(rawLineName) : (line?.id?.trim() ?? '')
  return {
    destination: destination || t(down ? 'down' : 'up'),
    destinationEn: (down ? line?.downTerminusEn : line?.upTerminusEn)?.trim() ?? '',
    adjacent: (down ? line?.downNextStation : line?.upNextStation)?.trim() ?? '',
    adjacentEn: (down ? line?.downNextStationEn : line?.upNextStationEn)?.trim() ?? '',
    terminal: !!destination && destination === name.trim(),
    // The platform-facing plane reverses its local x on the left bank.
    arrow: (down ? -1 : 1) * (mod.cfg.side === 'right' ? 1 : -1),
    lineName: rawLineName,
    lineNumber,
    stationCode: stationCodeOnLine(line, name),
  }
}

export type PsdHeaderInfo = ReturnType<typeof psdHeaderInfo>

/** Draw a small directional chevron (`>` or `<`) centred at `(cx, cy)`. */
function drawRibbonChevron(g: CanvasRenderingContext2D, cx: number, cy: number, dir: number, halfH: number, stroke: string): void {
  g.save()
  g.strokeStyle = stroke
  g.lineWidth = 3.2
  g.lineCap = 'round'
  g.lineJoin = 'round'
  g.beginPath()
  g.moveTo(cx - dir * halfH * 0.55, cy - halfH)
  g.lineTo(cx + dir * halfH * 0.45, cy)
  g.lineTo(cx - dir * halfH * 0.55, cy + halfH)
  g.stroke()
  g.restore()
}

/**
 * Chongqing CRT PSD fascia (`1024 × 256` per panel):
 *  - Station doorway panel: large centered bilingual station name over a
 *    two-tone directional band (line colour on the travel side, muted grey on
 *    the passed side), bridged by the circular line-number roundel, with the
 *    next station tucked beneath the travel band (leaving center bottom clear
 *    for the oval door-status lamp).
 *  - Route fixed panel: diagonal-stem schematic route ribbon with passed stops
 *    in grey, active stop crosshair, upcoming stops on a chevron-marked line
 *    colour ribbon, transfer spur dots below, and a travel-end destination pill.
 */
function drawChongqingPsdHeader(
  g: CanvasRenderingContext2D,
  kind: 'route' | 'station',
  colour: string,
  info: PsdHeaderInfo,
  name: string,
  nameEn: string,
): void {
  const W = 1024
  const H = PSD_HEADER_PIXELS
  const ink = '#22272c'
  const subInk = '#4e5660'
  const badgeInk = signInkForBg(colour)

  // Clean illuminated white fascia with metallic top lip and panel seams.
  g.fillStyle = '#f4f6f8'
  g.fillRect(0, 0, W, H)
  g.fillStyle = '#c9ced5'
  g.fillRect(0, 0, W, 4)
  g.fillStyle = '#9aa2ab'
  g.fillRect(0, 0, 2, H)
  g.fillRect(W - 2, 0, 2, H)

  const dir = info.arrow < 0 ? -1 : 1

  if (kind === 'station') {
    // Centered bilingual station name in upper half.
    g.fillStyle = ink
    g.textAlign = 'center'
    g.font = `bold 56px ${CJK}`
    drawModelText(g, name, 512, 66, 620)
    if (nameEn) {
      g.fillStyle = subInk
      g.font = `26px ${SANS}`
      drawModelText(g, nameEn, 512, 102, 620)
    }

    // Two-tone directional horizontal band straddling the middle-lower fascia.
    const bandTop = 130
    const bandH = 26
    const bandMid = bandTop + bandH / 2
    const leftX = 28
    const rightX = W - 28
    const leftColour = info.terminal ? CQ_MUTED_BAND : dir < 0 ? colour : CQ_MUTED_BAND
    const rightColour = info.terminal ? CQ_MUTED_BAND : dir > 0 ? colour : CQ_MUTED_BAND

    // Left half of the band (pointed tip on travel end when traveling left).
    g.fillStyle = leftColour
    if (!info.terminal && dir < 0) {
      g.beginPath()
      g.moveTo(leftX + 16, bandTop)
      g.lineTo(512, bandTop)
      g.lineTo(512, bandTop + bandH)
      g.lineTo(leftX + 16, bandTop + bandH)
      g.lineTo(leftX, bandMid)
      g.closePath()
      g.fill()
    } else {
      g.fillRect(leftX, bandTop, 512 - leftX, bandH)
    }

    // Right half of the band (pointed tip on travel end when traveling right).
    g.fillStyle = rightColour
    if (!info.terminal && dir > 0) {
      g.beginPath()
      g.moveTo(512, bandTop)
      g.lineTo(rightX - 16, bandTop)
      g.lineTo(rightX, bandMid)
      g.lineTo(rightX - 16, bandTop + bandH)
      g.lineTo(512, bandTop + bandH)
      g.closePath()
      g.fill()
    } else {
      g.fillRect(512, bandTop, rightX - 512, bandH)
    }

    // Center circular Chongqing CRT station roundel breaking across the band.
    // Compensate horizontally for the ~3.3:1 doorway fascia mapped onto the 4:1 canvas
    // so the roundel reads as a true circle on the 3D panel.
    const rx = 512
    const ry = bandMid
    const fillOval = (radX: number, radY: number) => {
      g.beginPath()
      if (typeof g.ellipse === 'function') g.ellipse(rx, ry, radX, radY, 0, 0, Math.PI * 2)
      else g.arc(rx, ry, radY, 0, Math.PI * 2)
      g.fill()
    }
    g.fillStyle = '#f4f6f8'
    fillOval(53, 44)
    g.fillStyle = colour
    fillOval(47, 39)

    const numText = info.lineNumber || info.lineName || '1'
    const bottomText = info.stationCode || t('printed_line_suffix')
    const isShortNum = numText.length <= 3
    g.fillStyle = badgeInk
    g.textAlign = 'center'
    if (isShortNum) {
      g.strokeStyle = badgeInk
      g.lineWidth = 2.4
      g.beginPath()
      g.moveTo(rx - 32, ry + 1)
      g.lineTo(rx + 32, ry + 1)
      g.stroke()
      g.font = `bold ${numText.length >= 2 ? 27 : 31}px ${SANS}`
      drawModelText(g, numText, rx, ry - 7, 58)
      g.font = `bold ${info.stationCode ? 23 : 17}px ${CJK}`
      drawModelText(g, bottomText, rx, ry + 24, 58)
    } else {
      g.font = `bold 20px ${CJK}`
      drawModelText(g, numText, rx, ry + 7, 74)
    }

    // Bottom travel-side next/destination station (keeps center clear for amber lamp).
    if (!info.terminal) {
      const label = info.adjacent || info.destination
      const labelEn = info.adjacent ? info.adjacentEn : info.destinationEn
      const tx = dir < 0 ? 34 : W - 34
      g.textAlign = dir < 0 ? 'left' : 'right'
      g.fillStyle = ink
      g.font = `bold 29px ${CJK}`
      drawModelText(g, label, tx, labelEn ? 204 : 216, 390)
      if (labelEn) {
        g.fillStyle = subInk
        g.font = `18px ${SANS}`
        drawModelText(g, labelEn, tx, 232, 390)
      }
    } else {
      g.fillStyle = subInk
      g.textAlign = 'left'
      g.font = `bold 26px ${CJK}`
      drawModelText(g, t('printed_psd_terminal_zh'), 36, 214, 340)
      g.textAlign = 'right'
      g.font = `22px ${SANS}`
      drawModelText(g, t('printed_psd_terminal'), W - 36, 214, 340)
    }
    return
  }

  // Route fixed panel.
  if (info.terminal) {
    g.fillStyle = CQ_MUTED_BAND
    g.fillRect(80, 186, W - 160, 16)
    g.fillStyle = colour
    g.fillRect(80, 186, 18, 16)
    g.fillRect(W - 98, 186, 18, 16)
    g.fillStyle = ink
    g.textAlign = 'center'
    g.font = `bold 66px ${CJK}`
    drawModelText(g, t('printed_psd_terminal_zh'), 512, 102, 700)
    g.fillStyle = subInk
    g.font = `30px ${SANS}`
    drawModelText(g, t('printed_psd_terminal'), 512, 152, 700)
    return
  }

  // Iconic Chongqing diagonal-stem schematic route ribbon.
  const barY = 152
  const barH = 30
  const barMid = barY + barH / 2
  const leftEnd = 40
  const rightEnd = W - 40
  const splitX = dir > 0 ? 356 : W - 356

  // Passed segment (grey) and upcoming segment (line colour).
  const passedStart = dir > 0 ? leftEnd : splitX
  const passedEnd = dir > 0 ? splitX : rightEnd
  const aheadStart = dir > 0 ? splitX : leftEnd
  const aheadEnd = dir > 0 ? rightEnd : splitX

  g.fillStyle = CQ_MUTED_BAND
  g.fillRect(passedStart, barY + 3, passedEnd - passedStart, barH - 6)

  g.fillStyle = colour
  g.beginPath()
  if (dir > 0) {
    g.moveTo(aheadStart, barY)
    g.lineTo(aheadEnd - 18, barY)
    g.lineTo(aheadEnd, barMid)
    g.lineTo(aheadEnd - 18, barY + barH)
    g.lineTo(aheadStart, barY + barH)
  } else {
    g.moveTo(aheadEnd, barY)
    g.lineTo(aheadStart + 18, barY)
    g.lineTo(aheadStart, barMid)
    g.lineTo(aheadStart + 18, barY + barH)
    g.lineTo(aheadEnd, barY + barH)
  }
  g.closePath()
  g.fill()

  // Crisp directional chevrons inside the vibrant upcoming ribbon.
  const chevStart = Math.min(aheadStart, aheadEnd) + 46
  const chevEnd = Math.max(aheadStart, aheadEnd) - 46
  for (let cx = chevStart; cx <= chevEnd; cx += 48) {
    drawRibbonChevron(g, cx, barMid, dir, 7, badgeInk)
  }

  // Schematic station circles + 45° angled stems rising cleanly above the ribbon
  // (strictly schematic — never invents station names).
  const stopXs: number[] = []
  const passedCount = 4
  const aheadCount = 7
  for (let i = 0; i < passedCount; i++) {
    const frac = (i + 0.5) / passedCount
    stopXs.push(passedStart + frac * (passedEnd - passedStart))
  }
  for (let i = 0; i < aheadCount; i++) {
    const frac = (i + 0.55) / (aheadCount + 0.25)
    stopXs.push(dir > 0 ? aheadStart + frac * (aheadEnd - aheadStart) : aheadEnd - frac * (aheadEnd - aheadStart))
  }
  const stemDx = dir * 32
  const stemDy = -56
  for (let i = 0; i < stopXs.length; i++) {
    const sx = stopXs[i]
    const isPassed = i < passedCount
    // Angled guide tick representing Chongqing's diagonal stop layout.
    g.strokeStyle = isPassed ? '#cfd4dc' : '#b8c0cc'
    g.lineWidth = 3
    g.beginPath()
    g.moveTo(sx + dir * 5, barY - 18)
    g.lineTo(sx + stemDx, barY - 18 + stemDy)
    g.stroke()

    // Station node circle perched cleanly on top of the ribbon.
    g.beginPath()
    g.arc(sx, barY - 12, 10, 0, Math.PI * 2)
    g.fillStyle = '#f4f6f8'
    g.fill()
    g.strokeStyle = isPassed ? '#8d949e' : colour
    g.lineWidth = 3.2
    g.stroke()

    // Subtle coloured transfer spur dots dipping below select stations.
    if (i === 1 || i === passedCount + 1 || i === passedCount + 3 || i === passedCount + 5) {
      const spurColour = CQ_SPUR_COLOURS[i % CQ_SPUR_COLOURS.length]
      g.strokeStyle = spurColour
      g.lineWidth = 4
      g.beginPath()
      g.moveTo(sx, barY + barH)
      g.lineTo(sx - dir * 16, barY + barH + 30)
      g.stroke()
      g.fillStyle = spurColour
      g.beginPath()
      g.arc(sx - dir * 19, barY + barH + 34, 8, 0, Math.PI * 2)
      g.fill()
    }
  }

  // Current station crosshair emblem at splitX.
  g.fillStyle = '#f4f6f8'
  g.beginPath()
  g.arc(splitX, barMid, 24, 0, Math.PI * 2)
  g.fill()
  g.strokeStyle = colour
  g.lineWidth = 5
  g.beginPath()
  g.arc(splitX, barMid, 19, 0, Math.PI * 2)
  g.stroke()
  g.fillStyle = colour
  g.beginPath()
  g.arc(splitX, barMid, 8, 0, Math.PI * 2)
  g.fill()

  // Travel-end destination callout pill (matches Chongqing's high-contrast terminal tag).
  const pillW = 280
  const pillH = 44
  const pillX = dir > 0 ? rightEnd - pillW : leftEnd
  const pillY = 198
  g.fillStyle = colour
  g.beginPath()
  g.roundRect(pillX, pillY, pillW, pillH, 6)
  g.fill()
  g.fillStyle = badgeInk
  g.textAlign = 'center'
  if (info.destinationEn) {
    g.font = `bold 21px ${CJK}`
    drawModelText(g, `${t('printed_psd_to_zh')} ${info.destination}`, pillX + pillW / 2, pillY + 21, pillW - 20)
    g.font = `14px ${SANS}`
    drawModelText(g, `${t('printed_psd_to_en')} ${info.destinationEn}`, pillX + pillW / 2, pillY + 38, pillW - 20)
  } else {
    g.font = `bold 24px ${CJK}`
    drawModelText(g, `${t('printed_psd_to_zh')} ${info.destination}`, pillX + pillW / 2, pillY + 30, pillW - 20)
  }
}

/** Shared city transfer colour palettes (strictly geometric — never print fabricated line numbers). */
const SZ_TRANSFER_COLOURS = ['#00ab39', '#db6d1c', '#00a2e1', '#9950b2', '#0035ad'] as const
const SH_TRANSFER_COLOURS = ['#e3002b', '#82bf25', '#fcd600', '#0094d8', '#944d9a'] as const
const BJ_TRANSFER_COLOURS = ['#a4343a', '#004b87', '#008c95', '#aa0061', '#0092bc'] as const
const CD_TRANSFER_COLOURS = ['#3c0899', '#ff6034', '#df007a', '#00af66', '#eabb00'] as const
const WH_TRANSFER_COLOURS = ['#0067a1', '#ec9cbb', '#a6d30b', '#007128', '#eb7c16'] as const
const NJ_TRANSFER_COLOURS = ['#009ace', '#a6093d', '#009a44', '#7d55c7', '#4bbbb4'] as const
const HZ_TRANSFER_COLOURS = ['#df4661', '#f1803a', '#6cc24a', '#00aec7', '#0072ce'] as const
const ZZ_TRANSFER_COLOURS = ['#e60012', '#fff100', '#00a0e9', '#006934', '#920783'] as const

const PSD_W = 1024

function pickTransferColour(palette: readonly string[], index: number, current: string): string {
  const candidate = palette[index % palette.length]
  return candidate.toLowerCase() === current.toLowerCase()
    ? palette[(index + 1) % palette.length]
    : candidate
}

/** Aspect-compensated oval/circle with `arc` fallback for minimal Node canvas stubs. */
function traceOval(g: CanvasRenderingContext2D, cx: number, cy: number, rx: number, ry: number): void {
  g.beginPath()
  if (typeof g.ellipse === 'function') g.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2)
  else g.arc(cx, cy, ry, 0, Math.PI * 2)
}

/** Rounded rectangle path with polyline fallback for minimal Node canvas stubs. */
function traceRoundRect(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  const rad = Math.max(0, Math.min(r, w / 2, h / 2))
  g.beginPath()
  if (typeof g.roundRect === 'function') {
    g.roundRect(x, y, w, h, rad)
  } else {
    g.moveTo(x + rad, y)
    g.lineTo(x + w - rad, y)
    g.lineTo(x + w, y + rad)
    g.lineTo(x + w, y + h - rad)
    g.lineTo(x + w - rad, y + h)
    g.lineTo(x + rad, y + h)
    g.lineTo(x, y + h - rad)
    g.lineTo(x, y + rad)
    if (typeof g.closePath === 'function') g.closePath()
  }
}

function closePathSafe(g: CanvasRenderingContext2D): void {
  if (typeof g.closePath === 'function') g.closePath()
}

function drawOpenChevron(
  g: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  dir: number,
  halfW: number,
  halfH: number,
  stroke: string,
  lineWidth = 4,
): void {
  g.save()
  g.strokeStyle = stroke
  g.lineWidth = lineWidth
  g.lineCap = 'round'
  g.lineJoin = 'round'
  g.beginPath()
  g.moveTo(cx - dir * halfW, cy - halfH)
  g.lineTo(cx + dir * halfW, cy)
  g.lineTo(cx - dir * halfW, cy + halfH)
  g.stroke()
  g.restore()
}

function drawStoutChevron(
  g: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  dir: number,
  halfW: number,
  halfH: number,
  thickness: number,
  fill: string,
): void {
  g.save()
  g.fillStyle = fill
  g.beginPath()
  g.moveTo(cx - dir * halfW, cy - halfH)
  g.lineTo(cx - dir * (halfW - thickness), cy - halfH)
  g.lineTo(cx + dir * halfW, cy)
  g.lineTo(cx - dir * (halfW - thickness), cy + halfH)
  g.lineTo(cx - dir * halfW, cy + halfH)
  g.lineTo(cx + dir * (halfW - thickness), cy)
  closePathSafe(g)
  g.fill()
  g.restore()
}

function drawBoldArrow(
  g: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  dir: number,
  halfLen: number,
  halfH: number,
  fill: string,
): void {
  const shaftHalf = Math.max(3, halfH * 0.34)
  const headBase = cx + dir * (halfLen - halfH * 0.95)
  g.save()
  g.fillStyle = fill
  g.beginPath()
  g.moveTo(cx - dir * halfLen, cy - shaftHalf)
  g.lineTo(headBase, cy - shaftHalf)
  g.lineTo(headBase, cy - halfH)
  g.lineTo(cx + dir * halfLen, cy)
  g.lineTo(headBase, cy + halfH)
  g.lineTo(headBase, cy + shaftHalf)
  g.lineTo(cx - dir * halfLen, cy + shaftHalf)
  closePathSafe(g)
  g.fill()
  g.restore()
}

function drawFasciaGround(
  g: CanvasRenderingContext2D,
  bg: string,
  topHairline: string | null,
  bottomBandH: number,
  bottomBandColour: string,
  seamColour: string,
): void {
  const H = PSD_HEADER_PIXELS
  g.fillStyle = bg
  g.fillRect(0, 0, PSD_W, H)
  if (topHairline) {
    g.fillStyle = topHairline
    g.fillRect(0, 0, PSD_W, 4)
  }
  const seamH = bottomBandH > 0 ? H - bottomBandH : H
  if (bottomBandH > 0) {
    g.fillStyle = bottomBandColour
    g.fillRect(0, H - bottomBandH, PSD_W, bottomBandH)
  }
  g.fillStyle = seamColour
  g.fillRect(0, 0, 2, seamH)
  g.fillRect(PSD_W - 2, 0, 2, seamH)
}

function drawTerminalRouteCenter(
  g: CanvasRenderingContext2D,
  ink: string,
  subInk: string,
  barY: number,
  barColour: string,
  accentColour: string,
  zhY = 98,
  enY = 148,
): void {
  if (barY > 0) {
    g.fillStyle = barColour
    g.fillRect(88, barY, PSD_W - 176, 12)
    g.fillStyle = accentColour
    g.fillRect(88, barY, 16, 12)
    g.fillRect(PSD_W - 104, barY, 16, 12)
  }
  g.textAlign = 'center'
  g.fillStyle = ink
  g.font = `bold 64px ${CJK}`
  drawModelText(g, t('printed_psd_terminal_zh'), 512, zhY, 700)
  g.fillStyle = subInk
  g.font = `28px ${SANS}`
  drawModelText(g, t('printed_psd_terminal'), 512, enY, 700)
}

function schematicStopXs(
  passedStart: number,
  passedEnd: number,
  aheadStart: number,
  aheadEnd: number,
  dir: number,
  passedCount: number,
  aheadCount: number,
): number[] {
  const out: number[] = []
  for (let i = 0; i < passedCount; i++) {
    const frac = (i + 0.5) / passedCount
    out.push(passedStart + frac * (passedEnd - passedStart))
  }
  for (let i = 0; i < aheadCount; i++) {
    const frac = (i + 0.55) / (aheadCount + 0.25)
    out.push(dir > 0 ? aheadStart + frac * (aheadEnd - aheadStart) : aheadEnd - frac * (aheadEnd - aheadStart))
  }
  return out
}

function lineNumOf(info: PsdHeaderInfo): string {
  return info.lineNumber || info.lineName
}

function lineFullZhOf(info: PsdHeaderInfo): string {
  return info.lineName || (info.lineNumber ? `${info.lineNumber}${t('printed_line_suffix')}` : '')
}

function lineFullEnOf(info: PsdHeaderInfo): string {
  return info.lineNumber ? `${t('printed_line_word')} ${info.lineNumber}` : ''
}

/** Draw Shenzhen's white-bordered rounded coloured line badge. */
function drawShenzhenLineBadge(
  g: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  colour: string,
  lineNum: string,
): void {
  const ink = signInkForBg(colour)
  g.save()
  g.fillStyle = '#ffffff'
  traceRoundRect(g, x - 3, y - 3, w + 6, h + 6, 11)
  g.fill()
  g.fillStyle = colour
  traceRoundRect(g, x, y, w, h, 8)
  g.fill()
  g.strokeStyle = '#ffffff'
  g.lineWidth = 2.4
  traceRoundRect(g, x + 2, y + 2, w - 4, h - 4, 6)
  g.stroke()
  if (lineNum) {
    g.fillStyle = ink
    g.textAlign = 'center'
    if (lineNum.length <= 3) {
      g.font = `bold ${Math.round(h * 0.48)}px ${SANS}`
      drawModelText(g, lineNum, x + w / 2, y + h * 0.52, w - 12)
      g.font = `bold ${Math.round(h * 0.25)}px ${CJK}`
      drawModelText(g, t('printed_line_suffix'), x + w / 2, y + h * 0.85, w - 12)
    } else {
      g.font = `bold ${Math.round(h * 0.34)}px ${CJK}`
      drawModelText(g, lineNum, x + w / 2, y + h * 0.62, w - 12)
    }
  }
  g.restore()
}

/** 3. Shenzhen Metro PSD fascia. */
function drawShenzhenPsdHeader(
  g: CanvasRenderingContext2D,
  kind: 'route' | 'station',
  colour: string,
  info: PsdHeaderInfo,
  name: string,
  nameEn: string,
): void {
  const ink = '#1e2328'
  const subInk = '#4c545e'
  const dir = info.arrow < 0 ? -1 : 1
  const lineNum = lineNumOf(info)

  g.save()
  drawFasciaGround(g, '#f2f4f5', '#282c30', 26, colour, '#9aa2ab')

  if (kind === 'station') {
    g.textAlign = 'center'
    g.fillStyle = ink
    g.font = `bold 54px ${CJK}`
    drawModelText(g, name, 512, 62, 600)
    if (nameEn) {
      g.fillStyle = subInk
      g.font = `25px ${SANS}`
      drawModelText(g, nameEn, 512, 98, 600)
    }

    // Compact white-bordered rounded Shenzhen line badge tucked on travel side.
    const badgeW = 92
    const badgeH = 54
    const badgeX = dir > 0 ? PSD_W - 36 - badgeW : 36
    drawShenzhenLineBadge(g, badgeX, 26, badgeW, badgeH, colour, lineNum)

    // Horizontal two-tone mini-progress track at y = 148 (center below y > 168 stays open for lamp).
    const trackY = 148
    const passedEndX = 512 - dir * 210
    const nextEndX = 512 + dir * 170
    g.lineWidth = 6
    g.lineCap = 'round'

    // Passed side silver-grey stroke + grey dot.
    g.strokeStyle = '#b8bec4'
    g.beginPath()
    g.moveTo(passedEndX, trackY)
    g.lineTo(512, trackY)
    g.stroke()
    g.fillStyle = '#b8bec4'
    traceOval(g, passedEndX, trackY, 10, 8.5)
    g.fill()

    // Travel side line-colour stroke + open circle + open-chevron arrow + Next label.
    if (!info.terminal) {
      g.strokeStyle = colour
      g.beginPath()
      g.moveTo(512, trackY)
      g.lineTo(nextEndX, trackY)
      g.stroke()

      drawOpenChevron(g, 512 + dir * 88, trackY, dir, 9, 10, colour, 4)

      g.fillStyle = '#f2f4f5'
      traceOval(g, nextEndX, trackY, 11, 9.2)
      g.fill()
      g.strokeStyle = colour
      g.lineWidth = 3.5
      g.stroke()

      const nextZh = info.adjacent || info.destination
      const nextEn = info.adjacent ? info.adjacentEn : info.destinationEn
      const tx = dir > 0 ? 706 : 318
      g.textAlign = dir > 0 ? 'left' : 'right'
      g.fillStyle = ink
      g.font = `bold 24px ${CJK}`
      drawModelText(g, `${t('printed_psd_next_zh')} ${nextZh}`, tx, 140, 286)
      g.fillStyle = subInk
      g.font = `15px ${SANS}`
      drawModelText(g, nextEn ? `${t('printed_psd_next_en')} · ${nextEn}` : t('printed_psd_next_en'), tx, 164, 286)
    } else {
      g.strokeStyle = '#b8bec4'
      g.beginPath()
      g.moveTo(512, trackY)
      g.lineTo(nextEndX, trackY)
      g.stroke()
      g.fillStyle = '#b8bec4'
      traceOval(g, nextEndX, trackY, 10, 8.5)
      g.fill()
      g.fillStyle = subInk
      g.textAlign = 'left'
      g.font = `bold 24px ${CJK}`
      drawModelText(g, t('printed_psd_terminal_zh'), 36, 198, 340)
      g.textAlign = 'right'
      g.font = `20px ${SANS}`
      drawModelText(g, t('printed_psd_terminal'), PSD_W - 36, 198, 340)
    }

    // Solid bright red current-station dot at center (512, 148).
    g.fillStyle = '#f2f4f5'
    traceOval(g, 512, trackY, 15.5, 13)
    g.fill()
    g.fillStyle = '#d92626'
    traceOval(g, 512, trackY, 12, 10)
    g.fill()
    g.restore()
    return
  }

  // Route panel.
  if (info.terminal) {
    drawTerminalRouteCenter(g, ink, subInk, 186, '#bfc5cb', colour)
    g.restore()
    return
  }

  // Top passed-side compact line badge & top travel-side direction header.
  drawShenzhenLineBadge(g, dir > 0 ? 36 : PSD_W - 124, 20, 88, 48, colour, lineNum)
  const hdrX = dir > 0 ? PSD_W - 36 : 36
  g.textAlign = dir > 0 ? 'right' : 'left'
  g.fillStyle = ink
  g.font = `bold 30px ${CJK}`
  drawModelText(g, `${t('printed_psd_direction_zh')} ${info.destination}`, hdrX, 46, 540)
  if (info.destinationEn) {
    g.fillStyle = subInk
    g.font = `17px ${SANS}`
    drawModelText(g, `${t('printed_psd_to_en')} ${info.destinationEn}`, hdrX, 72, 540)
  }

  // Two-tone horizontal bar at y = 148 ending in open-chevron tip on travel side.
  const barY = 148
  const leftEnd = 46
  const rightEnd = PSD_W - 46
  const splitX = dir > 0 ? 336 : PSD_W - 336
  const passedStart = dir > 0 ? leftEnd : splitX
  const passedEnd = dir > 0 ? splitX : rightEnd
  const aheadStart = dir > 0 ? splitX : leftEnd
  const aheadEnd = dir > 0 ? rightEnd : splitX

  g.fillStyle = '#bfc5cb'
  g.fillRect(passedStart, barY - 5, passedEnd - passedStart, 10)
  g.fillStyle = colour
  g.fillRect(aheadStart, barY - 6, aheadEnd - aheadStart, 12)
  drawOpenChevron(g, dir > 0 ? rightEnd - 4 : leftEnd + 4, barY, dir, 12, 15, colour, 5.5)

  const passedCount = 3
  const aheadCount = 6
  const stops = schematicStopXs(passedStart, passedEnd, aheadStart, aheadEnd, dir, passedCount, aheadCount)
  for (let i = 0; i < stops.length; i++) {
    const sx = stops[i]
    const isPassed = i < passedCount
    // 45° angled upward stems.
    g.strokeStyle = isPassed ? '#c4cad1' : '#7f8994'
    g.lineWidth = 2.8
    g.beginPath()
    g.moveTo(sx, barY - 12)
    g.lineTo(sx + dir * 28, barY - 46)
    g.stroke()

    // Station node dots.
    g.beginPath()
    g.arc(sx, barY, 8, 0, Math.PI * 2)
    g.fillStyle = isPassed ? '#e2e6ea' : '#ffffff'
    g.fill()
    g.strokeStyle = isPassed ? '#99a1aa' : colour
    g.lineWidth = 3.2
    g.stroke()

    // Short vertical transfer ticks dropping BELOW the bar to mini coloured Shenzhen badges.
    if (i === 1 || i === passedCount + 1 || i === passedCount + 3 || i === passedCount + 5) {
      const tc = pickTransferColour(SZ_TRANSFER_COLOURS, i, colour)
      g.strokeStyle = tc
      g.lineWidth = 3.2
      g.beginPath()
      g.moveTo(sx, barY + 9)
      g.lineTo(sx, barY + 28)
      g.stroke()
      g.fillStyle = '#ffffff'
      traceRoundRect(g, sx - 14, barY + 26, 28, 22, 5)
      g.fill()
      g.fillStyle = tc
      traceRoundRect(g, sx - 12, barY + 28, 24, 18, 4)
      g.fill()
    }
  }

  // Solid bright red current dot at splitX.
  g.fillStyle = '#f2f4f5'
  g.beginPath()
  g.arc(splitX, barY, 15, 0, Math.PI * 2)
  g.fill()
  g.fillStyle = '#d92626'
  g.beginPath()
  g.arc(splitX, barY, 11, 0, Math.PI * 2)
  g.fill()
  g.restore()
}

/** Draw Shanghai's 45°-chamfered two-tone ribbon (square-cut passed, 45°-sheared travel nose). */
function drawShanghaiChamferRibbon(
  g: CanvasRenderingContext2D,
  leftX: number,
  rightX: number,
  splitX: number,
  topY: number,
  h: number,
  dir: number,
  colour: string,
  terminal: boolean,
): void {
  const muted = '#9ea3aa'
  const botY = topY + h
  const passedStart = dir > 0 ? leftX : splitX
  const passedEnd = dir > 0 ? splitX : rightX
  const aheadStart = dir > 0 ? splitX : leftX
  const aheadEnd = dir > 0 ? rightX : splitX

  g.fillStyle = muted
  g.fillRect(passedStart, topY, passedEnd - passedStart, h)

  if (terminal) {
    g.fillStyle = muted
    g.fillRect(aheadStart, topY, aheadEnd - aheadStart, h)
    return
  }

  g.fillStyle = colour
  g.beginPath()
  if (dir > 0) {
    g.moveTo(aheadStart, topY)
    g.lineTo(aheadEnd - h, topY)
    g.lineTo(aheadEnd, botY)
    g.lineTo(aheadStart, botY)
  } else {
    g.moveTo(aheadEnd, topY)
    g.lineTo(aheadStart + h, topY)
    g.lineTo(aheadStart, botY)
    g.lineTo(aheadEnd, botY)
  }
  closePathSafe(g)
  g.fill()
}

function drawShanghaiSquareBadge(
  g: CanvasRenderingContext2D,
  x: number,
  y: number,
  size: number,
  colour: string,
  lineNum: string,
): void {
  g.save()
  g.fillStyle = colour
  g.fillRect(x, y, size, size)
  g.strokeStyle = '#ffffff'
  g.lineWidth = 2.4
  traceRoundRect(g, x + 2, y + 2, size - 4, size - 4, 0)
  g.stroke()
  if (lineNum) {
    g.fillStyle = signInkForBg(colour)
    g.textAlign = 'center'
    g.font = `bold ${lineNum.length <= 2 ? Math.round(size * 0.56) : Math.round(size * 0.34)}px ${SANS}`
    drawModelText(g, lineNum, x + size / 2, y + size * 0.70, size - 10)
  }
  g.restore()
}

/** 4. Shanghai Metro PSD fascia. */
function drawShanghaiPsdHeader(
  g: CanvasRenderingContext2D,
  kind: 'route' | 'station',
  colour: string,
  info: PsdHeaderInfo,
  name: string,
  nameEn: string,
): void {
  const ink = '#1c2126'
  const subInk = '#4e5660'
  const mutedInk = '#949ca5'
  const dir = info.arrow < 0 ? -1 : 1
  const lineNum = lineNumOf(info)

  g.save()
  // No bottom-edge line-colour stripe (neutral metallic 3D trim).
  drawFasciaGround(g, '#f3f4f5', '#cfd4da', 0, '#c5cbd3', '#a6aeb6')

  if (kind === 'station') {
    // Sharp-square Shanghai line badge tucked top-left / passed side.
    const badgeSize = 68
    const badgeX = dir > 0 ? 34 : PSD_W - 34 - badgeSize
    drawShanghaiSquareBadge(g, badgeX, 24, badgeSize, colour, lineNum)

    // Passed-side subtle muted Prev indicator beside the square badge.
    const prevX = dir > 0 ? badgeX + badgeSize + 18 : badgeX - 18
    g.textAlign = dir > 0 ? 'left' : 'right'
    g.fillStyle = mutedInk
    g.font = `bold 20px ${CJK}`
    drawModelText(g, t('printed_psd_prev_zh'), prevX, 62, 160)
    g.font = `14px ${SANS}`
    drawModelText(g, t('printed_psd_prev_en'), prevX, 86, 160)

    // Center column: ZH + EN station name.
    g.textAlign = 'center'
    g.fillStyle = ink
    g.font = `bold 54px ${CJK}`
    drawModelText(g, name, 512, 66, 430)
    if (nameEn) {
      g.fillStyle = subInk
      g.font = `24px ${SANS}`
      drawModelText(g, nameEn, 512, 102, 430)
    }

    // Travel-side column: dark Next + next/dest station.
    const tx = dir > 0 ? PSD_W - 34 : 34
    g.textAlign = dir > 0 ? 'right' : 'left'
    if (!info.terminal) {
      const nextZh = info.adjacent || info.destination
      const nextEn = info.adjacent ? info.adjacentEn : info.destinationEn
      g.fillStyle = subInk
      g.font = `14px ${CJK}`
      drawModelText(g, `${t('printed_psd_next_zh')} ${t('printed_psd_next_en')}`, tx, 44, 240)
      g.fillStyle = ink
      g.font = `bold 28px ${CJK}`
      drawModelText(g, nextZh, tx, 80, 240)
      if (nextEn) {
        g.fillStyle = subInk
        g.font = `16px ${SANS}`
        drawModelText(g, nextEn, tx, 106, 240)
      }
    } else {
      g.fillStyle = subInk
      g.font = `bold 26px ${CJK}`
      drawModelText(g, t('printed_psd_terminal_zh'), tx, 74, 240)
      g.font = `17px ${SANS}`
      drawModelText(g, t('printed_psd_terminal'), tx, 102, 240)
    }

    // Signature internal floating two-tone 45°-chamfered ribbon at y = 136, height 20px.
    // Lower white zone (y = 160..256) stays completely clear for amber lamp!
    drawShanghaiChamferRibbon(g, 34, PSD_W - 34, 512, 136, 20, dir, colour, info.terminal)
    g.fillStyle = '#ffffff'
    traceOval(g, 512, 146, 11, 9)
    g.fill()
    g.strokeStyle = info.terminal ? '#9ea3aa' : colour
    g.lineWidth = 3.5
    g.stroke()
    g.restore()
    return
  }

  // Route panel.
  if (info.terminal) {
    drawTerminalRouteCenter(g, ink, subInk, 186, '#9ea3aa', colour)
    g.restore()
    return
  }

  // Sharp-square line badge at top passed corner & direction header on travel side.
  drawShanghaiSquareBadge(g, dir > 0 ? 34 : PSD_W - 86, 18, 52, colour, lineNum)
  const hdrX = dir > 0 ? PSD_W - 34 : 34
  g.textAlign = dir > 0 ? 'right' : 'left'
  g.fillStyle = ink
  g.font = `bold 28px ${CJK}`
  drawModelText(g, `${t('printed_psd_direction_zh')} ${info.destination}`, hdrX, 46, 560)
  if (info.destinationEn) {
    g.fillStyle = subInk
    g.font = `16px ${SANS}`
    drawModelText(g, `${t('printed_psd_to_en')} ${info.destinationEn}`, hdrX, 70, 560)
  }

  // Continuous two-tone 45°-chamfered ribbon at y = 176.
  const ribbonY = 176
  const ribbonH = 18
  const ribbonMid = ribbonY + ribbonH / 2
  const leftEnd = 40
  const rightEnd = PSD_W - 40
  const splitX = dir > 0 ? 340 : PSD_W - 340
  const passedStart = dir > 0 ? leftEnd : splitX
  const passedEnd = dir > 0 ? splitX : rightEnd
  const aheadStart = dir > 0 ? splitX : leftEnd
  const aheadEnd = dir > 0 ? rightEnd : splitX

  drawShanghaiChamferRibbon(g, leftEnd, rightEnd, splitX, ribbonY, ribbonH, dir, colour, false)

  const passedCount = 4
  const aheadCount = 7
  const stops = schematicStopXs(passedStart, passedEnd, aheadStart, aheadEnd, dir, passedCount, aheadCount)
  for (let i = 0; i < stops.length; i++) {
    const sx = stops[i]
    const isPassed = i < passedCount
    const tipX = sx + dir * 44
    const tipY = ribbonY - 56

    // 45°-angled upward station stems.
    g.strokeStyle = isPassed ? '#c4c9d0' : '#7f8892'
    g.lineWidth = 2.6
    g.beginPath()
    g.moveTo(sx, ribbonY - 6)
    g.lineTo(tipX, tipY)
    g.stroke()

    // Stop dots on the ribbon.
    g.beginPath()
    g.arc(sx, ribbonMid, 6.5, 0, Math.PI * 2)
    g.fillStyle = '#ffffff'
    g.fill()
    g.strokeStyle = isPassed ? '#9ea3aa' : colour
    g.lineWidth = 2.8
    g.stroke()

    // Tiny sharp-square coloured transfer tiles perched at the TOP tips of diagonal stems!
    if (i === 1 || i === passedCount + 1 || i === passedCount + 3 || i === passedCount + 5) {
      g.fillStyle = pickTransferColour(SH_TRANSFER_COLOURS, i, colour)
      g.fillRect(tipX - 8, tipY - 18, 16, 16)
    }
  }

  // Highlighted current dot at splitX with 本站 below.
  g.fillStyle = '#ffffff'
  g.beginPath()
  g.arc(splitX, ribbonMid, 15, 0, Math.PI * 2)
  g.fill()
  g.strokeStyle = colour
  g.lineWidth = 4.5
  g.stroke()
  g.fillStyle = '#e3002b'
  g.beginPath()
  g.arc(splitX, ribbonMid, 6.5, 0, Math.PI * 2)
  g.fill()

  g.fillStyle = ink
  g.textAlign = 'center'
  g.font = `bold 22px ${CJK}`
  drawModelText(g, t('printed_psd_this_zh'), splitX, 232, 120)
  g.restore()
}

/** 5. Beijing Subway PSD fascia. */
function drawBeijingPsdHeader(
  g: CanvasRenderingContext2D,
  kind: 'route' | 'station',
  colour: string,
  info: PsdHeaderInfo,
  name: string,
  nameEn: string,
): void {
  const ink = '#1e2328'
  const subInk = '#4e5660'
  const dir = info.arrow < 0 ? -1 : 1
  const lineNum = lineNumOf(info)
  const lineFullEn = lineFullEnOf(info)

  g.save()
  drawFasciaGround(g, '#f4f6f8', '#22272e', 40, colour, '#9aa2ab')

  if (kind === 'station') {
    // Centered bold charcoal ZH + EN (y <= 126), center bottom clear for amber lamp over 40px band.
    g.textAlign = 'center'
    g.fillStyle = ink
    g.font = `bold 58px ${CJK}`
    drawModelText(g, name, 512, 74, 420)
    if (nameEn) {
      g.fillStyle = subInk
      g.font = `25px ${SANS}`
      drawModelText(g, nameEn, 512, 114, 420)
    }

    // Flanking Beijing `X 号线 / Line X` badge on passed side.
    const bw = 204
    const bh = 82
    const bx = dir > 0 ? 38 : PSD_W - 38 - bw
    const by = 44
    g.fillStyle = '#ffffff'
    traceRoundRect(g, bx, by, bw, bh, 14)
    g.fill()
    g.strokeStyle = colour
    g.lineWidth = 4
    g.stroke()
    if (lineNum) {
      if (lineNum.length <= 3) {
        g.fillStyle = colour
        g.textAlign = 'center'
        g.font = `bold ${lineNum.length >= 2 ? 48 : 56}px ${SANS}`
        drawModelText(g, lineNum, bx + 54, by + 60, 88)
        g.textAlign = 'left'
        g.fillStyle = ink
        g.font = `bold 25px ${CJK}`
        drawModelText(g, t('printed_line_suffix'), bx + 104, by + 39, 90)
        g.fillStyle = subInk
        g.font = `17px ${SANS}`
        drawModelText(g, lineFullEn, bx + 104, by + 65, 90)
      } else {
        g.fillStyle = colour
        g.textAlign = 'center'
        g.font = `bold 28px ${CJK}`
        drawModelText(g, lineNum, bx + bw / 2, by + 51, bw - 20)
      }
    }

    // Travel side: stout Beijing chevron arrow + 开往 <Next/Dest>.
    if (!info.terminal) {
      const nextZh = info.adjacent || info.destination
      const nextEn = info.adjacent ? info.adjacentEn : info.destinationEn
      const chevX = dir > 0 ? PSD_W - 56 : 56
      drawStoutChevron(g, chevX, 86, dir, 18, 22, 11, ink)
      const tx = dir > 0 ? PSD_W - 92 : 92
      g.textAlign = dir > 0 ? 'right' : 'left'
      g.fillStyle = ink
      g.font = `bold 28px ${CJK}`
      drawModelText(g, `${t('printed_psd_to_zh')} ${nextZh}`, tx, nextEn ? 82 : 96, 224)
      if (nextEn) {
        g.fillStyle = subInk
        g.font = `17px ${SANS}`
        drawModelText(g, `${t('printed_psd_to_en')} ${nextEn}`, tx, 112, 224)
      }
    } else {
      const tx = dir > 0 ? PSD_W - 44 : 44
      g.textAlign = dir > 0 ? 'right' : 'left'
      g.fillStyle = subInk
      g.font = `bold 26px ${CJK}`
      drawModelText(g, t('printed_psd_terminal_zh'), tx, 82, 240)
      g.font = `18px ${SANS}`
      drawModelText(g, t('printed_psd_terminal'), tx, 112, 240)
    }
    g.restore()
    return
  }

  // Route panel.
  if (info.terminal) {
    drawTerminalRouteCenter(g, ink, subInk, 178, '#bcc2ca', colour, 94, 144)
    g.restore()
    return
  }

  // Horizontal track bar at y = 118 leaving travel end clear for stout chevron + 开往 <Dest>.
  const barY = 118
  const barLeft = dir > 0 ? 44 : 254
  const barRight = dir > 0 ? PSD_W - 254 : PSD_W - 44
  const splitX = dir > 0 ? 286 : PSD_W - 286
  const passedStart = dir > 0 ? barLeft : splitX
  const passedEnd = dir > 0 ? splitX : barRight
  const aheadStart = dir > 0 ? splitX : barLeft
  const aheadEnd = dir > 0 ? barRight : splitX

  g.fillStyle = '#bcc2ca'
  g.fillRect(passedStart, barY - 5, passedEnd - passedStart, 10)
  g.fillStyle = colour
  g.fillRect(aheadStart, barY - 5, aheadEnd - aheadStart, 10)

  const passedCount = 3
  const aheadCount = 6
  const stops = schematicStopXs(passedStart, passedEnd, aheadStart, aheadEnd, dir, passedCount, aheadCount)
  for (let i = 0; i < stops.length; i++) {
    const sx = stops[i]
    const isPassed = i < passedCount
    // 45° upward stems.
    g.strokeStyle = isPassed ? '#c4cad2' : '#7a838e'
    g.lineWidth = 2.6
    g.beginPath()
    g.moveTo(sx, barY - 10)
    g.lineTo(sx + dir * 24, barY - 50)
    g.stroke()

    // White-filled dark-ringed dots.
    g.beginPath()
    g.arc(sx, barY, 7, 0, Math.PI * 2)
    g.fillStyle = '#ffffff'
    g.fill()
    g.strokeStyle = isPassed ? '#8e96a0' : ink
    g.lineWidth = 2.6
    g.stroke()

    // Unmistakable Beijing vertical coloured rounded-pill transfer badges hanging BELOW the bar!
    if (i === 1 || i === passedCount + 1 || i === passedCount + 3 || i === passedCount + 5) {
      const tc = pickTransferColour(BJ_TRANSFER_COLOURS, i, colour)
      g.strokeStyle = '#9aa2ab'
      g.lineWidth = 2.4
      g.beginPath()
      g.moveTo(sx, barY + 8)
      g.lineTo(sx, barY + 22)
      g.stroke()
      g.fillStyle = tc
      traceRoundRect(g, sx - 9, barY + 20, 18, 42, 9)
      g.fill()
      g.strokeStyle = '#ffffff'
      g.lineWidth = 1.6
      g.stroke()
    }
  }

  // Line-colour rounded capsule current marker at splitX.
  g.fillStyle = colour
  traceRoundRect(g, splitX - 20, barY - 11, 40, 22, 11)
  g.fill()
  g.fillStyle = '#ffffff'
  g.beginPath()
  g.arc(splitX, barY, 5.5, 0, Math.PI * 2)
  g.fill()

  // Stout chevron + 开往 <Dest> on travel end.
  const chevX = dir > 0 ? PSD_W - 44 : 44
  drawStoutChevron(g, chevX, barY, dir, 15, 19, 9.5, ink)
  const destX = dir > 0 ? PSD_W - 72 : 72
  g.textAlign = dir > 0 ? 'right' : 'left'
  g.fillStyle = ink
  g.font = `bold 24px ${CJK}`
  drawModelText(g, `${t('printed_psd_to_zh')} ${info.destination}`, destX, info.destinationEn ? barY - 2 : barY + 8, 174)
  if (info.destinationEn) {
    g.fillStyle = subInk
    g.font = `15px ${SANS}`
    drawModelText(g, `${t('printed_psd_to_en')} ${info.destinationEn}`, destX, barY + 22, 174)
  }
  g.restore()
}

/** Subtle champagne-gold Sun Bird (太阳神鸟) circular spiral watermark for Chengdu. */
function drawChengduSunBirdWatermark(
  g: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  alpha: number,
): void {
  const gold = `rgba(216, 183, 104, ${alpha})`
  g.save()
  g.strokeStyle = gold
  g.fillStyle = gold
  // Outer and inner aspect-compensated rings.
  g.lineWidth = 2.6
  traceOval(g, cx, cy, 98, 82)
  g.stroke()
  g.lineWidth = 1.8
  traceOval(g, cx, cy, 62, 52)
  g.stroke()
  traceOval(g, cx, cy, 34, 28)
  g.stroke()
  // 12 swirling solar rays radiating from inner ring.
  g.lineWidth = 2.2
  for (let i = 0; i < 12; i++) {
    const a0 = (i / 12) * Math.PI * 2
    const a1 = a0 + 0.36
    g.beginPath()
    g.moveTo(cx + Math.cos(a0) * 34, cy + Math.sin(a0) * 28)
    g.lineTo(cx + Math.cos(a1) * 62, cy + Math.sin(a1) * 52)
    g.stroke()
  }
  // 4 sweeping outer bird-wing strokes circling the solar disc.
  g.lineWidth = 3.2
  for (let i = 0; i < 4; i++) {
    const a0 = (i / 4) * Math.PI * 2 + 0.15
    const a1 = a0 + 0.85
    g.beginPath()
    g.moveTo(cx + Math.cos(a0) * 66, cy + Math.sin(a0) * 55)
    g.lineTo(cx + Math.cos((a0 + a1) / 2) * 92, cy + Math.sin((a0 + a1) / 2) * 77)
    g.lineTo(cx + Math.cos(a1) * 74, cy + Math.sin(a1) * 62)
    g.stroke()
  }
  g.restore()
}

/** 6. Chengdu Metro PSD fascia. */
function drawChengduPsdHeader(
  g: CanvasRenderingContext2D,
  kind: 'route' | 'station',
  colour: string,
  info: PsdHeaderInfo,
  name: string,
  nameEn: string,
): void {
  const ink = '#252422'
  const subInk = '#605d57'
  const mutedBar = '#b5b3ac'
  const dir = info.arrow < 0 ? -1 : 1
  const lineNum = lineNumOf(info)

  g.save()
  // Warm ivory/pearl white fascia, neutral metallic 3D bottom trim (no bottom colour stripe).
  drawFasciaGround(g, '#f3f2ee', '#d2cfc7', 0, '#c4c7cb', '#b2afa6')

  if (kind === 'station') {
    drawChengduSunBirdWatermark(g, 700, 128, 0.24)

    // Centered refined charcoal ZH / EN above the razor-slim bar.
    g.textAlign = 'center'
    g.fillStyle = ink
    g.font = `bold 54px ${CJK}`
    drawModelText(g, name, 512, 62, 430)
    if (nameEn) {
      g.fillStyle = subInk
      g.font = `24px ${SANS}`
      drawModelText(g, nameEn, 512, 98, 430)
    }

    // Razor-slim (12px) rounded-cap two-tone bar at y = 134 (top = 128, h = 12).
    const barY = 128
    const barH = 12
    const barMid = 134
    const leftX = 38
    const rightX = PSD_W - 38
    const leftColour = info.terminal ? mutedBar : dir < 0 ? colour : mutedBar
    const rightColour = info.terminal ? mutedBar : dir > 0 ? colour : mutedBar

    g.fillStyle = leftColour
    traceRoundRect(g, leftX, barY, 512 - leftX + 6, barH, 6)
    g.fill()
    g.fillStyle = rightColour
    traceRoundRect(g, 512 - 6, barY, rightX - 512 + 6, barH, 6)
    g.fill()

    // Center white-filled line-colour-outlined horizontal capsule pill (`09 | 04` or `<N>号线`).
    const pillW = 132
    const pillH = 38
    const pillX = 512 - pillW / 2
    const pillY = barMid - pillH / 2
    g.fillStyle = '#ffffff'
    traceRoundRect(g, pillX, pillY, pillW, pillH, pillH / 2)
    g.fill()
    g.strokeStyle = colour
    g.lineWidth = 4
    g.stroke()
    if (lineNum) {
      g.textAlign = 'center'
      if (info.stationCode) {
        const paddedLine = /^\d$/.test(lineNum) ? `0${lineNum}` : lineNum
        g.strokeStyle = colour
        g.lineWidth = 2.2
        g.beginPath()
        g.moveTo(512, pillY + 7)
        g.lineTo(512, pillY + pillH - 7)
        g.stroke()
        g.fillStyle = colour
        g.font = `bold 24px ${SANS}`
        drawModelText(g, paddedLine, 512 - 31, barMid + 8, 52)
        g.fillStyle = ink
        drawModelText(g, info.stationCode, 512 + 31, barMid + 8, 52)
      } else {
        g.fillStyle = colour
        g.font = `bold 21px ${CJK}`
        drawModelText(g, lineFullZhOf(info), 512, barMid + 7, pillW - 22)
      }
    }

    // Travel side above bar: `<Dest>方向 / To <DestEn>`.
    // Travel side below bar: slender chevron + `下一站 <Adj/Dest>` (strictly outside x = 420..604!).
    const tx = dir > 0 ? PSD_W - 40 : 40
    g.textAlign = dir > 0 ? 'right' : 'left'
    if (!info.terminal) {
      g.fillStyle = ink
      g.font = `bold 24px ${CJK}`
      drawModelText(g, `${info.destination}${t('printed_psd_direction_suffix_zh')}`, tx, 72, 250)
      if (info.destinationEn) {
        g.fillStyle = subInk
        g.font = `16px ${SANS}`
        drawModelText(g, `${t('printed_psd_to_en')} ${info.destinationEn}`, tx, 98, 250)
      }

      const nextZh = info.adjacent || info.destination
      const nextEn = info.adjacent ? info.adjacentEn : info.destinationEn
      const chevX = dir > 0 ? PSD_W - 50 : 50
      drawOpenChevron(g, chevX, 176, dir, 9, 10, colour, 3.6)
      const belowX = dir > 0 ? PSD_W - 72 : 72
      g.fillStyle = ink
      g.font = `bold 24px ${CJK}`
      drawModelText(g, `${t('printed_psd_next_zh')} ${nextZh}`, belowX, 184, 300)
      if (nextEn) {
        g.fillStyle = subInk
        g.font = `16px ${SANS}`
        drawModelText(g, nextEn, belowX, 210, 300)
      }
    } else {
      g.fillStyle = subInk
      g.font = `bold 24px ${CJK}`
      drawModelText(g, t('printed_psd_terminal_zh'), tx, 74, 240)
      g.font = `17px ${SANS}`
      drawModelText(g, t('printed_psd_terminal'), tx, 102, 240)
    }
    g.restore()
    return
  }

  // Route panel.
  drawChengduSunBirdWatermark(g, 760, 128, 0.18)
  if (info.terminal) {
    drawTerminalRouteCenter(g, ink, subInk, 184, mutedBar, colour)
    g.restore()
    return
  }

  const hdrX = dir > 0 ? PSD_W - 38 : 38
  g.textAlign = dir > 0 ? 'right' : 'left'
  g.fillStyle = ink
  g.font = `bold 26px ${CJK}`
  drawModelText(g, `${info.destination}${t('printed_psd_direction_suffix_zh')}`, hdrX, 44, 520)
  if (info.destinationEn) {
    g.fillStyle = subInk
    g.font = `16px ${SANS}`
    drawModelText(g, `${t('printed_psd_to_en')} ${info.destinationEn}`, hdrX, 68, 520)
  }

  // Slim 14px rounded two-tone bar at y = 136 (top = 129, h = 14).
  const barY = 129
  const barH = 14
  const barMid = 136
  const leftEnd = 42
  const rightEnd = PSD_W - 42
  const splitX = dir > 0 ? 336 : PSD_W - 336
  const passedStart = dir > 0 ? leftEnd : splitX
  const passedEnd = dir > 0 ? splitX : rightEnd
  const aheadStart = dir > 0 ? splitX : leftEnd
  const aheadEnd = dir > 0 ? rightEnd : splitX

  g.fillStyle = mutedBar
  traceRoundRect(g, passedStart, barY, passedEnd - passedStart, barH, 7)
  g.fill()
  g.fillStyle = colour
  traceRoundRect(g, aheadStart, barY, aheadEnd - aheadStart, barH, 7)
  g.fill()

  const passedCount = 3
  const aheadCount = 7
  const stops = schematicStopXs(passedStart, passedEnd, aheadStart, aheadEnd, dir, passedCount, aheadCount)
  for (let i = 0; i < stops.length; i++) {
    const sx = stops[i]
    const isPassed = i < passedCount
    // 45° upward stems.
    g.strokeStyle = isPassed ? '#cbc7be' : '#8d8a82'
    g.lineWidth = 2.4
    g.beginPath()
    g.moveTo(sx, barY - 6)
    g.lineTo(sx + dir * 28, barY - 46)
    g.stroke()

    // Tiny white horizontal micro-capsules embedded INSIDE the bar!
    g.fillStyle = '#ffffff'
    traceRoundRect(g, sx - 9, barMid - 4, 18, 8, 4)
    g.fill()

    // Hanging vertical oval transfer loops + solid circular coloured transfer dots below!
    if (i === 1 || i === passedCount + 1 || i === passedCount + 3 || i === passedCount + 5) {
      const tc = pickTransferColour(CD_TRANSFER_COLOURS, i, colour)
      g.strokeStyle = '#8a877f'
      g.lineWidth = 2.2
      traceRoundRect(g, sx - 7, barY + barH + 5, 14, 30, 7)
      g.stroke()
      g.fillStyle = tc
      g.beginPath()
      g.arc(sx, barY + barH + 41, 7.5, 0, Math.PI * 2)
      g.fill()
    }
  }

  // Current station white-filled capsule at splitX.
  g.fillStyle = '#ffffff'
  traceRoundRect(g, splitX - 18, barMid - 10, 36, 20, 10)
  g.fill()
  g.strokeStyle = colour
  g.lineWidth = 3.6
  g.stroke()
  g.fillStyle = colour
  g.beginPath()
  g.arc(splitX, barMid, 4.5, 0, Math.PI * 2)
  g.fill()
  g.restore()
}

/** 7. Wuhan Metro PSD fascia. */
function drawWuhanPsdHeader(
  g: CanvasRenderingContext2D,
  kind: 'route' | 'station',
  colour: string,
  info: PsdHeaderInfo,
  name: string,
  nameEn: string,
): void {
  const ink = '#1e2328'
  const subInk = '#4c545e'
  const badgeInk = signInkForBg(colour)
  const dir = info.arrow < 0 ? -1 : 1
  const lineNum = lineNumOf(info)

  g.save()
  drawFasciaGround(g, '#f4f6f8', '#cfd4da', 44, colour, '#9aa2ab')

  if (kind === 'station') {
    // Centered bold charcoal ZH + mixed-case EN (y <= 126).
    g.textAlign = 'center'
    g.fillStyle = ink
    g.font = `bold 56px ${CJK}`
    drawModelText(g, name, 512, 74, 420)
    if (nameEn) {
      g.fillStyle = subInk
      g.font = `25px ${SANS}`
      drawModelText(g, nameEn, 512, 114, 420)
    }

    // Travel side: dark chevron + Wuhan rounded-square `[4 | 号线]` badge + `往 <Adj/Dest> 方向`.
    const bw = 104
    const bh = 44
    const bx = dir > 0 ? PSD_W - 82 - bw : 82
    const by = 28
    g.fillStyle = colour
    traceRoundRect(g, bx, by, bw, bh, 8)
    g.fill()
    if (lineNum) {
      g.fillStyle = badgeInk
      if (lineNum.length <= 3) {
        g.strokeStyle = badgeInk
        g.lineWidth = 2
        g.beginPath()
        g.moveTo(bx + 44, by + 8)
        g.lineTo(bx + 44, by + bh - 8)
        g.stroke()
        g.textAlign = 'center'
        g.font = `bold 26px ${SANS}`
        drawModelText(g, lineNum, bx + 23, by + 31, 36)
        g.font = `bold 18px ${CJK}`
        drawModelText(g, t('printed_line_suffix'), bx + 73, by + 29, 50)
      } else {
        g.textAlign = 'center'
        g.font = `bold 20px ${CJK}`
        drawModelText(g, lineNum, bx + bw / 2, by + 29, bw - 12)
      }
    }

    const tx = dir > 0 ? PSD_W - 82 : 82
    g.textAlign = dir > 0 ? 'right' : 'left'
    if (!info.terminal) {
      drawOpenChevron(g, dir > 0 ? PSD_W - 48 : 48, 86, dir, 14, 18, ink, 5.5)
      const nextZh = info.adjacent || info.destination
      const nextEn = info.adjacent ? info.adjacentEn : info.destinationEn
      g.fillStyle = ink
      g.font = `bold 24px ${CJK}`
      drawModelText(g, `${t('printed_psd_direction_zh')} ${nextZh} ${t('printed_psd_direction_suffix_zh')}`, tx, 108, 224)
      if (nextEn) {
        g.fillStyle = subInk
        g.font = `16px ${SANS}`
        drawModelText(g, `${t('printed_psd_to_en')} ${nextEn}`, tx, 134, 224)
      }
    } else {
      g.fillStyle = subInk
      g.font = `bold 24px ${CJK}`
      drawModelText(g, t('printed_psd_terminal_zh'), tx, 108, 224)
      g.font = `17px ${SANS}`
      drawModelText(g, t('printed_psd_terminal'), tx, 134, 224)
    }
    g.restore()
    return
  }

  // Route panel.
  if (info.terminal) {
    drawTerminalRouteCenter(g, ink, subInk, 174, '#b4bac2', colour, 90, 138)
    g.restore()
    return
  }

  // Travel-side top header.
  const hdrX = dir > 0 ? PSD_W - 36 : 36
  g.textAlign = dir > 0 ? 'right' : 'left'
  g.fillStyle = ink
  g.font = `bold 23px ${CJK}`
  drawModelText(g, `${t('printed_psd_direction_zh')} ${info.destination} ${t('printed_psd_direction_suffix_zh')}`, hdrX, 34, 520)
  if (info.destinationEn) {
    g.fillStyle = subInk
    g.font = `14px ${SANS}`
    drawModelText(g, `${t('printed_psd_to_en')} ${info.destinationEn}`, hdrX, 54, 520)
  }

  // Horizontal mid-fascia bar at y = 108 (passed #b4bac2, ahead colour).
  const barY = 108
  const leftEnd = 42
  const rightEnd = PSD_W - 42
  const splitX = dir > 0 ? 330 : PSD_W - 330
  const passedStart = dir > 0 ? leftEnd : splitX
  const passedEnd = dir > 0 ? splitX : rightEnd
  const aheadStart = dir > 0 ? splitX : leftEnd
  const aheadEnd = dir > 0 ? rightEnd : splitX

  g.fillStyle = '#b4bac2'
  g.fillRect(passedStart, barY - 5, passedEnd - passedStart, 10)
  g.fillStyle = colour
  g.fillRect(aheadStart, barY - 5, aheadEnd - aheadStart, 10)
  drawBoldArrow(g, dir > 0 ? rightEnd - 8 : leftEnd + 8, barY, dir, 14, 12, colour)

  const passedCount = 3
  const aheadCount = 7
  const stops = schematicStopXs(passedStart, passedEnd, aheadStart, aheadEnd, dir, passedCount, aheadCount)
  for (let i = 0; i < stops.length; i++) {
    const sx = stops[i]
    const isPassed = i < passedCount
    const above = i % 2 === 0

    // Alternating horizontal above/below label ticks (zig-zag).
    g.strokeStyle = isPassed ? '#c2c8d0' : '#6c7580'
    g.lineWidth = 2.4
    g.beginPath()
    g.moveTo(sx, above ? barY - 10 : barY + 10)
    g.lineTo(sx, above ? barY - 28 : barY + 28)
    g.stroke()
    g.fillStyle = isPassed ? '#c2c8d0' : '#4e5660'
    g.fillRect(sx - 18, above ? barY - 33 : barY + 29, 36, 4.5)

    // Hollow white line-colour rings.
    g.beginPath()
    g.arc(sx, barY, 8, 0, Math.PI * 2)
    g.fillStyle = '#ffffff'
    g.fill()
    g.strokeStyle = isPassed ? '#9aa2ab' : colour
    g.lineWidth = 3.2
    g.stroke()

    // Mini Wuhan rectangular transfer badges below (well above y = 212 bottom band).
    if (i === 1 || i === passedCount + 1 || i === passedCount + 3 || i === passedCount + 5) {
      const tc = pickTransferColour(WH_TRANSFER_COLOURS, i, colour)
      g.fillStyle = tc
      traceRoundRect(g, sx - 13, barY + 52, 26, 16, 4)
      g.fill()
      g.fillStyle = signInkForBg(tc)
      g.fillRect(sx - 2, barY + 55, 1.8, 10)
    }
  }

  // Solid bright red current-station dot (#dc242a) at splitX.
  g.fillStyle = '#f4f6f8'
  g.beginPath()
  g.arc(splitX, barY, 14.5, 0, Math.PI * 2)
  g.fill()
  g.fillStyle = '#dc242a'
  g.beginPath()
  g.arc(splitX, barY, 10.5, 0, Math.PI * 2)
  g.fill()
  g.restore()
}

/** 8. Nanjing Metro PSD fascia. */
function drawNanjingPsdHeader(
  g: CanvasRenderingContext2D,
  kind: 'route' | 'station',
  colour: string,
  info: PsdHeaderInfo,
  name: string,
  nameEn: string,
): void {
  const ink = '#1e2328'
  const subInk = '#4a525c'
  const badgeInk = signInkForBg(colour)
  const dir = info.arrow < 0 ? -1 : 1
  const lineNum = lineNumOf(info)

  g.save()
  drawFasciaGround(g, '#f4f6f8', '#cfd4da', 46, colour, '#9aa2ab')

  if (kind === 'station') {
    // Centered bold charcoal ZH over ALL-CAPS English.
    g.textAlign = 'center'
    g.fillStyle = ink
    g.font = `bold 56px ${CJK}`
    drawModelText(g, name, 512, 74, 420)
    if (nameEn) {
      g.fillStyle = subInk
      g.font = `bold 22px ${SANS}`
      drawModelText(g, nameEn.toUpperCase(), 512, 114, 420)
    }

    // Travel side: black 45° chevron + Nanjing circular line badge + `往 / To` & next/dest (ALL-CAPS EN).
    const badgeCx = dir > 0 ? PSD_W - 112 : 112
    const badgeCy = 54
    g.fillStyle = colour
    traceOval(g, badgeCx, badgeCy, 29, 24)
    g.fill()
    if (lineNum) {
      g.fillStyle = badgeInk
      g.textAlign = 'center'
      g.font = `bold ${lineNum.length <= 2 ? 25 : 18}px ${SANS}`
      drawModelText(g, lineNum, badgeCx, badgeCy + 9, 44)
    }

    const tx = dir > 0 ? PSD_W - 84 : 84
    g.textAlign = dir > 0 ? 'right' : 'left'
    if (!info.terminal) {
      drawOpenChevron(g, dir > 0 ? PSD_W - 48 : 48, 96, dir, 16, 16, ink, 6)
      const nextZh = info.adjacent || info.destination
      const nextEn = info.adjacent ? info.adjacentEn : info.destinationEn
      g.fillStyle = ink
      g.font = `bold 26px ${CJK}`
      drawModelText(g, `${t('printed_psd_direction_zh')} ${nextZh}`, tx, 112, 224)
      if (nextEn) {
        g.fillStyle = subInk
        g.font = `bold 15px ${SANS}`
        drawModelText(g, `${t('printed_psd_to_en').toUpperCase()} ${nextEn.toUpperCase()}`, tx, 138, 224)
      }
    } else {
      g.fillStyle = subInk
      g.font = `bold 24px ${CJK}`
      drawModelText(g, t('printed_psd_terminal_zh'), tx, 112, 224)
      g.font = `bold 16px ${SANS}`
      drawModelText(g, t('printed_psd_terminal').toUpperCase(), tx, 138, 224)
    }
    g.restore()
    return
  }

  // Route panel.
  if (info.terminal) {
    drawTerminalRouteCenter(g, ink, subInk, 174, '#b6bcc4', colour, 90, 138)
    g.restore()
    return
  }

  const barY = 112
  // Large bold black 45° chevron at travel end.
  drawOpenChevron(g, dir > 0 ? PSD_W - 60 : 60, barY, dir, 24, 24, ink, 8)

  const hdrX = dir > 0 ? PSD_W - 108 : 108
  g.textAlign = dir > 0 ? 'right' : 'left'
  g.fillStyle = ink
  g.font = `bold 23px ${CJK}`
  drawModelText(g, `${t('printed_psd_direction_zh')} ${info.destination}`, hdrX, 34, 520)
  if (info.destinationEn) {
    g.fillStyle = subInk
    g.font = `bold 14px ${SANS}`
    drawModelText(g, `${t('printed_psd_to_en').toUpperCase()} ${info.destinationEn.toUpperCase()}`, hdrX, 54, 520)
  }

  const leftEnd = dir > 0 ? 44 : 114
  const rightEnd = dir > 0 ? PSD_W - 114 : PSD_W - 44
  const splitX = dir > 0 ? 310 : PSD_W - 310
  const passedStart = dir > 0 ? leftEnd : splitX
  const passedEnd = dir > 0 ? splitX : rightEnd
  const aheadStart = dir > 0 ? splitX : leftEnd
  const aheadEnd = dir > 0 ? rightEnd : splitX

  g.fillStyle = '#b6bcc4'
  g.fillRect(passedStart, barY - 5, passedEnd - passedStart, 10)
  g.fillStyle = colour
  g.fillRect(aheadStart, barY - 5, aheadEnd - aheadStart, 10)

  const passedCount = 3
  const aheadCount = 7
  const stops = schematicStopXs(passedStart, passedEnd, aheadStart, aheadEnd, dir, passedCount, aheadCount)
  for (let i = 0; i < stops.length; i++) {
    const sx = stops[i]
    const isPassed = i < passedCount
    const above = i % 2 === 0

    // Alternating above/below ticks.
    g.strokeStyle = isPassed ? '#c2c8d0' : '#6c7580'
    g.lineWidth = 2.4
    g.beginPath()
    g.moveTo(sx, above ? barY - 9 : barY + 9)
    g.lineTo(sx, above ? barY - 28 : barY + 28)
    g.stroke()
    g.fillStyle = isPassed ? '#c2c8d0' : ink
    g.fillRect(sx - 16, above ? barY - 33 : barY + 29, 32, 4.5)

    g.beginPath()
    g.arc(sx, barY, 7.5, 0, Math.PI * 2)
    g.fillStyle = '#ffffff'
    g.fill()
    g.strokeStyle = isPassed ? '#969da6' : colour
    g.lineWidth = 3
    g.stroke()

    // Tiny tall vertical coloured transfer rectangles below (above y = 210 bottom band).
    if (i === 1 || i === passedCount + 1 || i === passedCount + 3 || i === passedCount + 5) {
      g.fillStyle = pickTransferColour(NJ_TRANSFER_COLOURS, i, colour)
      g.fillRect(sx - 5, barY + 46, 10, 28)
    }
  }

  // Double-ring current marker at splitX.
  g.fillStyle = '#ffffff'
  g.beginPath()
  g.arc(splitX, barY, 16, 0, Math.PI * 2)
  g.fill()
  g.strokeStyle = colour
  g.lineWidth = 3.5
  g.stroke()
  g.beginPath()
  g.arc(splitX, barY, 10, 0, Math.PI * 2)
  g.strokeStyle = ink
  g.lineWidth = 2.4
  g.stroke()
  g.fillStyle = colour
  g.beginPath()
  g.arc(splitX, barY, 5, 0, Math.PI * 2)
  g.fill()
  g.restore()
}

/** 9. Tianjin Metro PSD fascia. */
function drawTianjinPsdHeader(
  g: CanvasRenderingContext2D,
  kind: 'route' | 'station',
  colour: string,
  info: PsdHeaderInfo,
  name: string,
  nameEn: string,
): void {
  const ink = '#1e2328'
  const subInk = '#4e5660'
  const badgeInk = signInkForBg(colour)
  const dir = info.arrow < 0 ? -1 : 1
  const lineNum = lineNumOf(info)

  g.save()
  drawFasciaGround(g, '#f4f6f8', '#cfd4da', 34, colour, '#9aa2ab')

  if (kind === 'station') {
    // Twin symmetrical flanking line-colour rounded-square badges at x = 128 and x = 896.
    const bw = 112
    const bh = 74
    const by = 36
    for (const cx of [128, 896]) {
      g.fillStyle = colour
      traceRoundRect(g, cx - bw / 2, by, bw, bh, 10)
      g.fill()
      if (lineNum) {
        g.fillStyle = badgeInk
        g.textAlign = 'center'
        if (lineNum.length <= 3) {
          g.font = `bold 34px ${SANS}`
          drawModelText(g, lineNum, cx, by + 37, bw - 14)
          g.font = `bold 18px ${CJK}`
          drawModelText(g, t('printed_line_suffix'), cx, by + 63, bw - 14)
        } else {
          g.font = `bold 22px ${CJK}`
          drawModelText(g, lineNum, cx, by + 46, bw - 14)
        }
      }
    }

    // Centered bold ZH + ALL-CAPS Pinyin.
    g.textAlign = 'center'
    g.fillStyle = ink
    g.font = `bold 58px ${CJK}`
    drawModelText(g, name, 512, 74, 440)
    if (nameEn) {
      g.fillStyle = subInk
      g.font = `bold 24px ${SANS}`
      drawModelText(g, nameEn.toUpperCase(), 512, 118, 440)
    }

    // Compact travel-side arrow + next/dest tucked cleanly below the travel-side badge (clears center lamp!).
    if (!info.terminal) {
      const nextZh = info.adjacent || info.destination
      const nextEn = info.adjacent ? info.adjacentEn : info.destinationEn
      drawBoldArrow(g, dir > 0 ? PSD_W - 60 : 60, 166, dir, 18, 12, ink)
      const tx = dir > 0 ? PSD_W - 90 : 90
      g.textAlign = dir > 0 ? 'right' : 'left'
      g.fillStyle = ink
      g.font = `bold 24px ${CJK}`
      drawModelText(g, `${t('printed_psd_to_zh')} ${nextZh}`, tx, 174, 276)
      if (nextEn) {
        g.fillStyle = subInk
        g.font = `bold 15px ${SANS}`
        drawModelText(g, nextEn.toUpperCase(), tx, 198, 276)
      }
    } else {
      const tx = dir > 0 ? PSD_W - 64 : 64
      g.textAlign = dir > 0 ? 'right' : 'left'
      g.fillStyle = subInk
      g.font = `bold 24px ${CJK}`
      drawModelText(g, t('printed_psd_terminal_zh'), tx, 174, 276)
      g.font = `bold 15px ${SANS}`
      drawModelText(g, t('printed_psd_terminal').toUpperCase(), tx, 198, 276)
    }
    g.restore()
    return
  }

  // Route panel.
  if (info.terminal) {
    drawTerminalRouteCenter(g, ink, subInk, 182, '#b8bec6', colour, 94, 144)
    g.restore()
    return
  }

  // Straight horizontal line-colour schematic bar at y = 104 ending in line-colour arrow tip.
  const barY = 104
  const leftEnd = 56
  const rightEnd = PSD_W - 56
  const splitX = dir > 0 ? 330 : PSD_W - 330

  g.strokeStyle = colour
  g.lineWidth = 8
  g.beginPath()
  g.moveTo(leftEnd, barY)
  g.lineTo(rightEnd, barY)
  g.stroke()
  drawBoldArrow(g, dir > 0 ? rightEnd - 4 : leftEnd + 4, barY, dir, 18, 14, colour)

  const passedStart = dir > 0 ? leftEnd + 16 : splitX + 16
  const passedEnd = dir > 0 ? splitX - 16 : rightEnd - 16
  const aheadStart = dir > 0 ? splitX + 16 : leftEnd + 24
  const aheadEnd = dir > 0 ? rightEnd - 24 : splitX - 16
  const stops = schematicStopXs(passedStart, passedEnd, aheadStart, aheadEnd, dir, 3, 7)

  for (const sx of stops) {
    // 45° upward stems.
    g.strokeStyle = '#9aa2ab'
    g.lineWidth = 2.6
    g.beginPath()
    g.moveTo(sx, barY - 10)
    g.lineTo(sx + dir * 24, barY - 48)
    g.stroke()

    // White-filled line-colour circles.
    g.beginPath()
    g.arc(sx, barY, 8, 0, Math.PI * 2)
    g.fillStyle = '#ffffff'
    g.fill()
    g.strokeStyle = colour
    g.lineWidth = 3.2
    g.stroke()
  }

  // Concentric red current dot at splitX.
  g.fillStyle = '#ffffff'
  g.beginPath()
  g.arc(splitX, barY, 15, 0, Math.PI * 2)
  g.fill()
  g.fillStyle = '#d92626'
  g.beginPath()
  g.arc(splitX, barY, 12, 0, Math.PI * 2)
  g.fill()
  g.fillStyle = '#ffffff'
  g.beginPath()
  g.arc(splitX, barY, 7.5, 0, Math.PI * 2)
  g.fill()
  g.fillStyle = '#d92626'
  g.beginPath()
  g.arc(splitX, barY, 4.2, 0, Math.PI * 2)
  g.fill()

  // Chunky charcoal arrow + 开往 <Dest> below at y = 182.
  const arrowX = dir > 0 ? 640 : 384
  drawBoldArrow(g, arrowX, 178, dir, 24, 14, ink)
  const tx = dir > 0 ? 680 : 344
  g.textAlign = dir > 0 ? 'left' : 'right'
  g.fillStyle = ink
  g.font = `bold 30px ${CJK}`
  drawModelText(g, `${t('printed_psd_to_zh')} ${info.destination}`, tx, info.destinationEn ? 176 : 188, 300)
  if (info.destinationEn) {
    g.fillStyle = subInk
    g.font = `bold 16px ${SANS}`
    drawModelText(g, `${t('printed_psd_to_en').toUpperCase()} ${info.destinationEn.toUpperCase()}`, tx, 202, 300)
  }
  g.restore()
}

/** 10. Hangzhou Metro PSD fascia. */
function drawHangzhouPsdHeader(
  g: CanvasRenderingContext2D,
  kind: 'route' | 'station',
  colour: string,
  info: PsdHeaderInfo,
  name: string,
  nameEn: string,
): void {
  const ink = '#1e2328'
  const subInk = '#4e5660'
  const pillInk = signInkForBg(colour)
  const dir = info.arrow < 0 ? -1 : 1
  const lineNum = lineNumOf(info)
  const lineFullZh = lineFullZhOf(info)

  g.save()
  drawFasciaGround(g, '#f0f2f4', '#cfd4da', 44, colour, '#9aa2ab')

  if (kind === 'station') {
    // Giant solid line-colour stadium/capsule pill (x = 276..816, y = 26..148, semicircular ends).
    const pillX = 276
    const pillY = 26
    const pillW = 540
    const pillH = 122
    const pillCx = pillX + pillW / 2
    g.fillStyle = colour
    traceRoundRect(g, pillX, pillY, pillW, pillH, pillH / 2)
    g.fill()

    g.textAlign = 'center'
    g.fillStyle = pillInk
    g.font = `bold 52px ${CJK}`
    drawModelText(g, name, pillCx, 82, 410)

    // Thin horizontal divider line inside the stadium pill.
    g.save()
    g.strokeStyle = pillInk
    g.globalAlpha = 0.65
    g.lineWidth = 2
    g.beginPath()
    g.moveTo(pillX + 76, 98)
    g.lineTo(pillX + pillW - 76, 98)
    g.stroke()
    g.restore()

    if (nameEn) {
      g.fillStyle = pillInk
      g.font = `24px ${SANS}`
      drawModelText(g, nameEn, pillCx, 130, 410)
    }

    // Immediately left of the pill (196, 87): aspect-compensated circular badge.
    const bx = 196
    const by = 87
    g.fillStyle = '#ffffff'
    traceOval(g, bx, by, 50, 42)
    g.fill()
    g.strokeStyle = colour
    g.lineWidth = 7
    g.stroke()
    if (lineNum) {
      g.fillStyle = colour
      g.textAlign = 'center'
      if (lineNum.length <= 3) {
        g.font = `bold ${lineNum.length >= 2 ? 28 : 34}px ${SANS}`
        drawModelText(g, lineNum, bx, by + 2, 66)
        g.font = `bold 16px ${CJK}`
        drawModelText(g, t('printed_line_suffix'), bx, by + 24, 66)
      } else {
        g.font = `bold 18px ${CJK}`
        drawModelText(g, lineNum, bx, by + 7, 74)
      }
    }

    // Compact travel-side arrow + next/dest tucked cleanly to the travel edge;
    // white strip y = 150..212 remains 100% open for amber lamp!
    const edgeCx = dir > 0 ? 920 : 76
    const edgeMaxW = dir > 0 ? 170 : 120
    g.textAlign = 'center'
    if (!info.terminal) {
      const nextZh = info.adjacent || info.destination
      const nextEn = info.adjacent ? info.adjacentEn : info.destinationEn
      drawBoldArrow(g, edgeCx, 54, dir, 22, 11, ink)
      g.fillStyle = ink
      g.font = `bold 24px ${CJK}`
      drawModelText(g, nextZh, edgeCx, 94, edgeMaxW)
      if (nextEn) {
        g.fillStyle = subInk
        g.font = `15px ${SANS}`
        drawModelText(g, nextEn, edgeCx, 120, edgeMaxW)
      }
    } else {
      g.fillStyle = subInk
      g.font = `bold 22px ${CJK}`
      drawModelText(g, t('printed_psd_terminal_zh'), edgeCx, 82, edgeMaxW)
      g.font = `15px ${SANS}`
      drawModelText(g, t('printed_psd_terminal'), edgeCx, 108, edgeMaxW)
    }
    g.restore()
    return
  }

  // Route panel.
  if (info.terminal) {
    drawTerminalRouteCenter(g, ink, subInk, 174, '#b8bec6', colour, 90, 138)
    g.restore()
    return
  }

  // Large solid line-colour circular arrow roundel on travel side joined to 4px split rule at y = 116.
  const midY = 116
  const roundelX = dir > 0 ? PSD_W - 86 : 86
  g.fillStyle = colour
  traceOval(g, roundelX, midY, 46, 38)
  g.fill()
  drawBoldArrow(g, roundelX, midY, dir, 24, 13, pillInk)

  const ruleStart = dir > 0 ? 520 : 132
  const ruleEnd = dir > 0 ? PSD_W - 132 : 504
  g.fillStyle = colour
  g.fillRect(ruleStart, midY - 2, ruleEnd - ruleStart, 4)

  const dirTextX = dir > 0 ? ruleEnd - 10 : ruleStart + 10
  g.textAlign = dir > 0 ? 'right' : 'left'
  g.fillStyle = ink
  g.font = `bold 26px ${CJK}`
  const zhDir = `${lineFullZh ? `${lineFullZh} ` : ''}${t('printed_psd_direction_zh')}${info.destination}${t('printed_psd_direction_suffix_zh')}`
  drawModelText(g, zhDir, dirTextX, midY - 16, ruleEnd - ruleStart - 16)
  if (info.destinationEn) {
    g.fillStyle = subInk
    g.font = `18px ${SANS}`
    drawModelText(g, `${t('printed_psd_to_en')} ${info.destinationEn}`, dirTextX, midY + 28, ruleEnd - ruleStart - 16)
  }

  // Sleek two-tone schematic route bar on opposite half + miniature current pill + tiny transfer squares.
  const barLeft = dir > 0 ? 38 : 532
  const barRight = dir > 0 ? 492 : PSD_W - 38
  const splitX = dir > 0 ? 196 : PSD_W - 196
  const passedStart = dir > 0 ? barLeft : splitX
  const passedEnd = dir > 0 ? splitX : barRight
  const aheadStart = dir > 0 ? splitX : barLeft
  const aheadEnd = dir > 0 ? barRight : splitX

  g.fillStyle = '#b8bec6'
  g.fillRect(passedStart, midY - 4, passedEnd - passedStart, 8)
  g.fillStyle = colour
  g.fillRect(aheadStart, midY - 4, aheadEnd - aheadStart, 8)

  const passedCount = 2
  const aheadCount = 5
  const stops = schematicStopXs(passedStart, passedEnd, aheadStart, aheadEnd, dir, passedCount, aheadCount)
  for (let i = 0; i < stops.length; i++) {
    const sx = stops[i]
    const isPassed = i < passedCount
    g.strokeStyle = isPassed ? '#c2c8d0' : '#7a838e'
    g.lineWidth = 2.2
    g.beginPath()
    g.moveTo(sx, midY - 9)
    g.lineTo(sx + dir * 18, midY - 36)
    g.stroke()

    g.beginPath()
    g.arc(sx, midY, 6, 0, Math.PI * 2)
    g.fillStyle = '#ffffff'
    g.fill()
    g.strokeStyle = isPassed ? '#9aa2ab' : colour
    g.lineWidth = 2.6
    g.stroke()

    // Tiny transfer squares below select stops.
    if (i === 1 || i === passedCount + 1 || i === passedCount + 3) {
      g.fillStyle = pickTransferColour(HZ_TRANSFER_COLOURS, i, colour)
      g.fillRect(sx - 6, midY + 24, 12, 12)
    }
  }

  // Miniature line-colour current pill at splitX.
  g.fillStyle = colour
  traceRoundRect(g, splitX - 13, midY - 7, 26, 14, 7)
  g.fill()
  g.fillStyle = '#ffffff'
  g.beginPath()
  g.arc(splitX, midY, 3.8, 0, Math.PI * 2)
  g.fill()
  g.restore()
}

/** 11. Xi'an Metro PSD fascia (deep backlit steel-navy illuminated panel). */
function drawXianPsdHeader(
  g: CanvasRenderingContext2D,
  kind: 'route' | 'station',
  colour: string,
  info: PsdHeaderInfo,
  name: string,
  nameEn: string,
): void {
  const white = '#ffffff'
  const subWhite = '#cfe2f2'
  const dir = info.arrow < 0 ? -1 : 1
  const lineNum = lineNumOf(info)

  g.save()
  // Iconic deep backlit steel-navy fascia (#1f486c) + #2f628c top cove highlight + #273a4b bottom trim.
  g.fillStyle = '#1f486c'
  g.fillRect(0, 0, PSD_W, PSD_HEADER_PIXELS)
  g.fillStyle = '#2f628c'
  g.fillRect(0, 0, PSD_W, 14)
  g.fillStyle = '#273a4b'
  g.fillRect(0, PSD_HEADER_PIXELS - 16, PSD_W, 16)
  g.fillStyle = '#15324c'
  g.fillRect(0, 0, 2, PSD_HEADER_PIXELS - 16)
  g.fillRect(PSD_W - 2, 0, 2, PSD_HEADER_PIXELS - 16)

  if (kind === 'station') {
    // Small top-left / passed-side rounded line badge.
    const bw = 96
    const bh = 46
    const bx = dir > 0 ? 34 : PSD_W - 34 - bw
    g.fillStyle = colour
    traceRoundRect(g, bx, 26, bw, bh, 8)
    g.fill()
    if (lineNum) {
      g.fillStyle = signInkForBg(colour)
      g.textAlign = 'center'
      g.font = `bold 21px ${CJK}`
      drawModelText(g, lineFullZhOf(info), bx + bw / 2, 57, bw - 12)
    }

    // Centered Xi'an hollow white rounded-square landmark crest beside white ZH + ALL-CAPS Pinyin.
    const crestX = 336
    const crestY = 44
    const crestSize = 48
    g.strokeStyle = white
    g.lineWidth = 3.2
    traceRoundRect(g, crestX, crestY, crestSize, crestSize, 10)
    g.stroke()
    // Stylized inner pavilion/city-wall diamond glyph inside the hollow square crest.
    g.lineWidth = 2.2
    g.beginPath()
    g.moveTo(crestX + crestSize / 2, crestY + 10)
    g.lineTo(crestX + crestSize - 11, crestY + crestSize / 2)
    g.lineTo(crestX + crestSize / 2, crestY + crestSize - 10)
    g.lineTo(crestX + 11, crestY + crestSize / 2)
    closePathSafe(g)
    g.stroke()

    g.textAlign = 'center'
    g.fillStyle = white
    g.font = `bold 52px ${CJK}`
    drawModelText(g, name, 540, 70, 340)
    if (nameEn) {
      g.fillStyle = subWhite
      g.font = `bold 21px ${SANS}`
      drawModelText(g, nameEn.toUpperCase(), 540, 106, 340)
    }

    // Glowing mid-panel horizontal line-colour ribbon (y = 138, h = 12px) across both wings.
    g.fillStyle = colour
    g.fillRect(28, 138, PSD_W - 56, 12)
    g.fillStyle = 'rgba(255, 255, 255, 0.28)'
    g.fillRect(28, 138, PSD_W - 56, 2.5)

    // Travel wing sleek white open arrow + `往 <Adj/Dest>` (strictly outside center lamp x = 420..604!).
    if (!info.terminal) {
      const nextZh = info.adjacent || info.destination
      const nextEn = info.adjacent ? info.adjacentEn : info.destinationEn
      const chevX = dir > 0 ? PSD_W - 48 : 48
      drawOpenChevron(g, chevX, 188, dir, 12, 13, white, 3.8)
      const tx = dir > 0 ? PSD_W - 76 : 76
      g.textAlign = dir > 0 ? 'right' : 'left'
      g.fillStyle = white
      g.font = `bold 26px ${CJK}`
      drawModelText(g, `${t('printed_psd_direction_zh')} ${nextZh}`, tx, 194, 290)
      if (nextEn) {
        g.fillStyle = subWhite
        g.font = `bold 15px ${SANS}`
        drawModelText(g, nextEn.toUpperCase(), tx, 220, 290)
      }
    } else {
      const tx = dir > 0 ? PSD_W - 44 : 44
      g.textAlign = dir > 0 ? 'right' : 'left'
      g.fillStyle = white
      g.font = `bold 24px ${CJK}`
      drawModelText(g, t('printed_psd_terminal_zh'), tx, 194, 290)
      g.fillStyle = subWhite
      g.font = `bold 15px ${SANS}`
      drawModelText(g, t('printed_psd_terminal').toUpperCase(), tx, 220, 290)
    }
    g.restore()
    return
  }

  // Route panel.
  if (info.terminal) {
    drawTerminalRouteCenter(g, white, subWhite, 186, '#7a9bb5', colour)
    g.restore()
    return
  }

  // Travel-side direction header.
  const hdrX = dir > 0 ? PSD_W - 36 : 36
  g.textAlign = dir > 0 ? 'right' : 'left'
  g.fillStyle = white
  g.font = `bold 24px ${CJK}`
  drawModelText(g, `${t('printed_psd_direction_zh')} ${info.destination}`, hdrX, 42, 300)
  if (info.destinationEn) {
    g.fillStyle = subWhite
    g.font = `bold 14px ${SANS}`
    drawModelText(g, `${t('printed_psd_to_en').toUpperCase()} ${info.destinationEn.toUpperCase()}`, hdrX, 64, 300)
  }

  // Upper-mid horizontal bar at y = 92 (pale blue-grey #7a9bb5 passed, vivid colour ahead).
  const barY = 92
  const leftEnd = 42
  const rightEnd = PSD_W - 42
  const splitX = 512
  const passedStart = dir > 0 ? leftEnd : splitX
  const passedEnd = dir > 0 ? splitX : rightEnd
  const aheadStart = dir > 0 ? splitX : leftEnd
  const aheadEnd = dir > 0 ? rightEnd : splitX

  g.fillStyle = '#7a9bb5'
  g.fillRect(passedStart, barY - 5, passedEnd - passedStart, 10)
  g.fillStyle = colour
  g.fillRect(aheadStart, barY - 6, aheadEnd - aheadStart, 12)
  drawOpenChevron(g, dir > 0 ? rightEnd - 4 : leftEnd + 4, barY, dir, 10, 12, white, 3.6)

  const passedCount = 4
  const aheadCount = 4
  const stops = schematicStopXs(passedStart, passedEnd, aheadStart, aheadEnd, dir, passedCount, aheadCount)
  for (let i = 0; i < stops.length; i++) {
    const sx = stops[i]
    const isPassed = i < passedCount
    // 45° downward-hanging diagonal station guide ticks below the bar!
    g.strokeStyle = isPassed ? '#6c8ea8' : '#b8d4ea'
    g.lineWidth = 2.6
    g.beginPath()
    g.moveTo(sx, barY + 14)
    g.lineTo(sx + dir * 32, barY + 68)
    g.stroke()

    if (isPassed) {
      g.fillStyle = '#9ab5cb'
      g.beginPath()
      g.arc(sx, barY, 6, 0, Math.PI * 2)
      g.fill()
    } else {
      // Luminous warm-yellow-white glowing LED dots (#fff07c halo + #ffffff core).
      g.fillStyle = '#fff07c'
      g.beginPath()
      g.arc(sx, barY, 10, 0, Math.PI * 2)
      g.fill()
      g.fillStyle = '#ffffff'
      g.beginPath()
      g.arc(sx, barY, 5, 0, Math.PI * 2)
      g.fill()
    }
  }

  // Framed white square current-station emblem centered at (512, 92) with station name above.
  g.fillStyle = '#1f486c'
  traceRoundRect(g, splitX - 17, barY - 17, 34, 34, 6)
  g.fill()
  g.strokeStyle = white
  g.lineWidth = 3.5
  g.stroke()
  g.fillStyle = '#fff07c'
  g.beginPath()
  g.arc(splitX, barY, 7, 0, Math.PI * 2)
  g.fill()
  g.fillStyle = white
  g.beginPath()
  g.arc(splitX, barY, 3.5, 0, Math.PI * 2)
  g.fill()

  g.textAlign = 'center'
  g.fillStyle = white
  g.font = `bold 26px ${CJK}`
  drawModelText(g, name, splitX, 54, 300)
  g.restore()
}

/** 12. Zhengzhou Metro PSD fascia. */
function drawZhengzhouPsdHeader(
  g: CanvasRenderingContext2D,
  kind: 'route' | 'station',
  colour: string,
  info: PsdHeaderInfo,
  name: string,
  nameEn: string,
): void {
  const ink = '#1e2328'
  const subInk = '#4a525c'
  const mutedInk = '#9aa2ab'
  const dir = info.arrow < 0 ? -1 : 1
  const lineNum = lineNumOf(info)

  g.save()
  drawFasciaGround(g, '#f3f5f7', '#cfd4da', 30, colour, '#9aa2ab')

  if (kind === 'station') {
    // Subtle vertical hairlines framing the symmetric 3-column layout.
    g.fillStyle = '#d6dce2'
    g.fillRect(340, 32, 2, 130)
    g.fillRect(682, 32, 2, 130)

    // Center column: large charcoal ZH + ALL-CAPS Pinyin (center bottom clear for amber lamp).
    g.textAlign = 'center'
    g.fillStyle = ink
    g.font = `bold 54px ${CJK}`
    drawModelText(g, name, 512, 84, 324)
    if (nameEn) {
      g.fillStyle = subInk
      g.font = `bold 21px ${SANS}`
      drawModelText(g, nameEn.toUpperCase(), 512, 122, 324)
    }

    const travelCx = dir > 0 ? 852 : 172
    const passedCx = dir > 0 ? 172 : 852

    // Passed-side column in muted light-grey (#9aa2ab): Previous + faded indicator bar.
    g.textAlign = 'center'
    g.fillStyle = mutedInk
    g.font = `17px ${CJK}`
    drawModelText(g, `${t('printed_psd_prev_zh')}  ${t('printed_psd_prev_en')}`, passedCx, 56, 286)
    g.fillStyle = '#bcc3cb'
    g.fillRect(passedCx - 86, 98, 172, 6)
    g.beginPath()
    g.arc(passedCx, 101, 7, 0, Math.PI * 2)
    g.fill()

    // Travel-side column in crisp dark charcoal (#1e2328): Next Station + next/dest.
    if (!info.terminal) {
      const nextZh = info.adjacent || info.destination
      const nextEn = info.adjacent ? info.adjacentEn : info.destinationEn
      g.fillStyle = ink
      g.font = `bold 17px ${CJK}`
      drawModelText(g, `${t('printed_psd_next_zh')}  ${t('printed_psd_next_en')}`, travelCx, 56, 286)
      g.font = `bold 31px ${CJK}`
      drawModelText(g, nextZh, travelCx, 98, 286)
      if (nextEn) {
        g.fillStyle = subInk
        g.font = `bold 16px ${SANS}`
        drawModelText(g, nextEn.toUpperCase(), travelCx, 126, 286)
      }
      drawBoldArrow(g, travelCx, 150, dir, 48, 9, ink)
    } else {
      g.fillStyle = subInk
      g.font = `bold 26px ${CJK}`
      drawModelText(g, t('printed_psd_terminal_zh'), travelCx, 92, 286)
      g.font = `bold 16px ${SANS}`
      drawModelText(g, t('printed_psd_terminal').toUpperCase(), travelCx, 122, 286)
    }
    g.restore()
    return
  }

  // Route panel.
  if (info.terminal) {
    drawTerminalRouteCenter(g, ink, subInk, 184, '#b8bec6', colour, 94, 144)
    g.restore()
    return
  }

  // Top travel-end bold arrow + `往 <Dest>` + tall narrow vertical-rect Zhengzhou line badge (`[N]`).
  const badgeW = 34
  const badgeH = 54
  const badgeX = dir > 0 ? PSD_W - 34 - badgeW : 34
  const badgeY = 18
  g.fillStyle = colour
  g.fillRect(badgeX, badgeY, badgeW, badgeH)
  if (lineNum) {
    g.fillStyle = signInkForBg(colour)
    g.textAlign = 'center'
    g.font = `bold ${lineNum.length <= 2 ? 25 : 16}px ${SANS}`
    drawModelText(g, lineNum, badgeX + badgeW / 2, badgeY + 36, badgeW - 6)
  }

  const arrowX = dir > 0 ? badgeX - 30 : badgeX + badgeW + 30
  drawBoldArrow(g, arrowX, 45, dir, 18, 12, ink)
  const tx = dir > 0 ? arrowX - 28 : arrowX + 28
  g.textAlign = dir > 0 ? 'right' : 'left'
  g.fillStyle = ink
  g.font = `bold 27px ${CJK}`
  drawModelText(g, `${t('printed_psd_direction_zh')} ${info.destination}`, tx, 46, 520)
  if (info.destinationEn) {
    g.fillStyle = subInk
    g.font = `bold 14px ${SANS}`
    drawModelText(g, `${t('printed_psd_to_en').toUpperCase()} ${info.destinationEn.toUpperCase()}`, tx, 68, 520)
  }

  // Mid-panel horizontal strip at y = 140 (#b8bec6 passed / colour ahead).
  const barY = 140
  const leftEnd = 42
  const rightEnd = PSD_W - 42
  const splitX = dir > 0 ? 330 : PSD_W - 330
  const passedStart = dir > 0 ? leftEnd : splitX
  const passedEnd = dir > 0 ? splitX : rightEnd
  const aheadStart = dir > 0 ? splitX : leftEnd
  const aheadEnd = dir > 0 ? rightEnd : splitX

  g.fillStyle = '#b8bec6'
  g.fillRect(passedStart, barY - 5, passedEnd - passedStart, 10)
  g.fillStyle = colour
  g.fillRect(aheadStart, barY - 5, aheadEnd - aheadStart, 10)

  const passedCount = 3
  const aheadCount = 7
  const stops = schematicStopXs(passedStart, passedEnd, aheadStart, aheadEnd, dir, passedCount, aheadCount)
  for (let i = 0; i < stops.length; i++) {
    const sx = stops[i]
    const isPassed = i < passedCount
    const above = i % 2 === 0

    // Strictly HORIZONTAL alternating above/below station ticks (grey passed / dark ahead).
    const tickColour = isPassed ? mutedInk : ink
    g.strokeStyle = tickColour
    g.lineWidth = 2.4
    g.beginPath()
    g.moveTo(sx, above ? barY - 9 : barY + 9)
    g.lineTo(sx, above ? barY - 26 : barY + 26)
    g.stroke()
    g.fillStyle = tickColour
    g.fillRect(sx - 18, above ? barY - 31 : barY + 26, 36, 5)

    g.beginPath()
    g.arc(sx, barY, 7, 0, Math.PI * 2)
    g.fillStyle = '#ffffff'
    g.fill()
    g.strokeStyle = isPassed ? mutedInk : colour
    g.lineWidth = 2.8
    g.stroke()

    // Mini-square transfer badges below select stops (well above y = 226 bottom band).
    if (i === 1 || i === passedCount + 1 || i === passedCount + 3 || i === passedCount + 5) {
      g.fillStyle = pickTransferColour(ZZ_TRANSFER_COLOURS, i, colour)
      g.fillRect(sx - 8, barY + 46, 16, 16)
    }
  }

  // Double-ring current marker at splitX.
  g.fillStyle = '#ffffff'
  g.beginPath()
  g.arc(splitX, barY, 16, 0, Math.PI * 2)
  g.fill()
  g.strokeStyle = colour
  g.lineWidth = 3.5
  g.stroke()
  g.beginPath()
  g.arc(splitX, barY, 10, 0, Math.PI * 2)
  g.strokeStyle = ink
  g.lineWidth = 2.4
  g.stroke()
  g.fillStyle = colour
  g.beginPath()
  g.arc(splitX, barY, 5, 0, Math.PI * 2)
  g.fill()
  g.restore()
}

/** Bilingual physical signage, GAME-SPEC §5.9. Coordinates cover one panel. */
export function drawPsdHeader(
  g: CanvasRenderingContext2D,
  kind: 'route' | 'station',
  colour: string,
  info: PsdHeaderInfo,
  name: string,
  nameEn: string,
  cityStyle?: CityStyle,
): void {
  switch (psdStyleFor(cityStyle)) {
    case 'chongqing': drawChongqingPsdHeader(g, kind, colour, info, name, nameEn); return
    case 'shenzhen': drawShenzhenPsdHeader(g, kind, colour, info, name, nameEn); return
    case 'shanghai': drawShanghaiPsdHeader(g, kind, colour, info, name, nameEn); return
    case 'beijing': drawBeijingPsdHeader(g, kind, colour, info, name, nameEn); return
    case 'chengdu': drawChengduPsdHeader(g, kind, colour, info, name, nameEn); return
    case 'wuhan': drawWuhanPsdHeader(g, kind, colour, info, name, nameEn); return
    case 'nanjing': drawNanjingPsdHeader(g, kind, colour, info, name, nameEn); return
    case 'tianjin': drawTianjinPsdHeader(g, kind, colour, info, name, nameEn); return
    case 'hangzhou': drawHangzhouPsdHeader(g, kind, colour, info, name, nameEn); return
    case 'xian': drawXianPsdHeader(g, kind, colour, info, name, nameEn); return
    case 'zhengzhou': drawZhengzhouPsdHeader(g, kind, colour, info, name, nameEn); return
    case 'guangzhou':
    default:
      break
  }
  g.fillStyle = '#f4f6f8'
  g.fillRect(0, 0, 1024, PSD_HEADER_PIXELS)
  g.fillStyle = colour
  g.fillRect(0, 234, 1024, 22)
  g.fillStyle = '#747c82'
  g.fillRect(0, 0, 2, 234)
  g.fillRect(1022, 0, 2, 234)
  g.fillStyle = '#20262a'
  g.textAlign = 'center'
  if (kind === 'station') {
    g.font = 'bold 76px "Microsoft YaHei", sans-serif'
    drawModelText(g, name, 512, 100, 480)
    g.font = '30px sans-serif'
    drawModelText(g, nameEn, 512, 148, 480)
  } else if (info.terminal) {
    g.font = '72px "Microsoft YaHei", sans-serif'
    drawModelText(g, t('printed_psd_terminal_zh'), 512, 105, 700)
    g.font = '32px sans-serif'
    drawModelText(g, t('printed_psd_terminal'), 512, 166, 700)
  } else {
    // Only schematic stops are known; do not invent station names.
    g.strokeStyle = colour
    g.lineWidth = 6
    g.beginPath(); g.moveTo(70, 76); g.lineTo(954, 76); g.stroke()
    for (let x = 90; x <= 934; x += 84) {
      g.beginPath(); g.arc(x, 76, 7, 0, Math.PI * 2)
      g.fillStyle = '#f4f6f8'; g.fill(); g.stroke()
    }
  }
  // A terminal's destination is the station itself, so its plaque carries no
  // direction arrow — only the name, over the schematic/终点站 strip.
  if (!info.terminal) {
    const label = kind === 'station' && info.adjacent ? info.adjacent : info.destination
    const labelEn = kind === 'station' && info.adjacent ? info.adjacentEn : info.destinationEn
    const sign = info.arrow
    const x = kind === 'station' ? (sign < 0 ? 215 : 809) : (sign < 0 ? 410 : 614)
    const y = kind === 'station' ? 112 : 186
    // The destination occupies only the travel side of a station plaque.
    g.strokeStyle = '#20262a'; g.lineWidth = 4
    g.beginPath(); g.moveTo(x - sign * 22, y); g.lineTo(x + sign * 22, y)
    g.moveTo(x + sign * 8, y - 12); g.lineTo(x + sign * 22, y); g.lineTo(x + sign * 8, y + 12); g.stroke()
    g.fillStyle = '#20262a'
    g.textAlign = sign < 0 ? 'right' : 'left'
    g.font = '30px "Microsoft YaHei", sans-serif'
    drawModelText(g, label, x + sign * 38, y + (labelEn ? -4 : 8), kind === 'station' ? 165 : 280)
    if (labelEn) {
      g.font = '18px sans-serif'
      drawModelText(g, labelEn, x + sign * 38, y + 22, kind === 'station' ? 165 : 280)
    }
  }
}
