import { t } from '../sim/i18n.ts'
// Passenger-information TV: city-styled PIDS plate around the ad window (§5.7).
import { TRAIN_APPROACH_S } from '../sim/constants.ts'
import { cityStyleFor, tvStyleFor, type CityStyle } from '../sim/cityStyles.ts'
import type { LineDef } from '../sim/types.ts'
import type { TrainService } from '../sim/trainSchedule.ts'

const CJK = '"Microsoft YaHei", "Noto Sans SC", system-ui, sans-serif'
const SANS = '"Helvetica Neue", Arial, "Microsoft YaHei", sans-serif'
export interface TvLineStatus {
  name: string
  colour: string
  terminus: string
  arrivals: Array<{ minutes: number; atPlatform: boolean; arriving: boolean }>
}

/** Select the nearest service track in 3D, including rotated rails and both directions. */
export function nearestTrainService(lines: readonly LineDef[], services: readonly TrainService[], at: readonly [number, number, number]): TrainService | undefined {
  let nearest: TrainService | undefined
  let best = Infinity
  for (const service of services) {
    if (!lines.some((line) => line.id === service.lineId)) continue
    const dx = at[0] - service.x, dy = at[1] - service.y
    const along = Math.max(0, Math.abs(dx * service.fx + dy * service.fy) - service.halfLength)
    const across = dx * service.fy - dy * service.fx
    const distance = along ** 2 + across ** 2 + (at[2] - service.z) ** 2
    if (distance < best) { best = distance; nearest = service }
  }
  return nearest
}

export function serviceTvLineStatus(lines: readonly LineDef[], nearest?: TrainService, lineById?: ReadonlyMap<string, LineDef>): TvLineStatus | null {
  const line = (nearest ? (lineById ? lineById.get(nearest.lineId) : lines.find((candidate) => candidate.id === nearest.lineId)) : undefined) ?? lines[0]
  if (!line) return null
  const direction = nearest?.direction ?? line.direction
  return {
    name: line.name, colour: line.colour,
    terminus: (direction === 'up' ? line.upTerminus : line.downTerminus) || (direction === 'up' ? t('up') : t('down')),
    arrivals: nearest?.arrivals.map((arrival) => ({
      minutes: Math.ceil(arrival.seconds / 60), atPlatform: arrival.atPlatform,
      arriving: !arrival.atPlatform && arrival.seconds <= TRAIN_APPROACH_S,
    })) ?? [],
  }
}

export function tvLineStatus(lines: readonly LineDef[], services: readonly TrainService[], at: readonly [number, number, number]): TvLineStatus | null {
  return serviceTvLineStatus(lines, nearestTrainService(lines, services, at))
}

export const STATION_PLATE = { width: 960, height: 540 } as const
// The model uses the same rectangle, so the artwork leaves room for the footer / sidebar.
// All 12 cities keep the exact 0.75 × 0.82 video aperture so Unity's promoted TV GLBs
// only shift the content window along (x, y) without re-exporting geometry.
export const TV_POSTER_RECT = { x: 0.25, y: 0, w: 0.75, h: 0.82 } as const
export const TV_POSTER_RECT_TOP_RIGHT = { x: 0.25, y: 0.09, w: 0.75, h: 0.82 } as const
export const TV_POSTER_RECT_CHONGQING = { x: 0, y: 0, w: 0.75, h: 0.82 } as const
export const TV_POSTER_RECT_TOP_LEFT = { x: 0, y: 0.09, w: 0.75, h: 0.82 } as const
export type TvPosterRect = { readonly x: number; readonly y: number; readonly w: number; readonly h: number }

export function tvPosterRectFor(cityStyle?: CityStyle): TvPosterRect {
  switch (tvStyleFor(cityStyle)) {
    case 'chongqing': return TV_POSTER_RECT_CHONGQING
    case 'shanghai':
    case 'hangzhou':
      return TV_POSTER_RECT_TOP_LEFT
    case 'chengdu':
    case 'wuhan':
    case 'zhengzhou':
      return TV_POSTER_RECT_TOP_RIGHT
    default:
      return TV_POSTER_RECT
  }
}

export const CARD_INSET = 12
export function stationDisplayLayout(width = STATION_PLATE.width, height = STATION_PLATE.height, cityStyle?: CityStyle) {
  const style = tvStyleFor(cityStyle)
  if (style === 'chongqing') {
    const posterW = width * TV_POSTER_RECT_CHONGQING.w
    const posterH = height * TV_POSTER_RECT_CHONGQING.h
    const sideW = width - posterW
    const tickerH = height - posterH
    const headerH = 110
    const clockH = 104
    const cardH = (height - headerH - clockH) / 2
    return {
      poster: { x: 0, y: 0, w: posterW, h: posterH },
      cards: [
        { x: posterW, y: headerH + clockH, w: sideW, h: cardH },
        { x: posterW, y: headerH + clockH + cardH, w: sideW, h: cardH },
      ],
      station: { x: posterW, y: 0, w: sideW, h: headerH },
      strip: { x: 0, y: posterH, w: posterW, h: tickerH },
      clock: { x: posterW, y: headerH, w: sideW, h: clockH },
    }
  }
  if (style === 'shanghai' || style === 'hangzhou') {
    const rect = TV_POSTER_RECT_TOP_LEFT
    const topH = Math.round(height * rect.y)
    const posterW = width * rect.w
    const botY = Math.round(height * (rect.y + rect.h))
    const sideW = width - posterW
    const cardH = (botY - topH) / 3
    return {
      poster: { x: 0, y: height * rect.y, w: posterW, h: height * rect.h },
      cards: [0, 1, 2].map((i) => ({ x: posterW, y: topH + i * cardH, w: sideW, h: cardH })),
      station: { x: 0, y: 0, w: width - 230, h: topH },
      strip: { x: 0, y: botY, w: width, h: height - botY },
      clock: { x: width - 230, y: 0, w: 230, h: topH },
    }
  }
  if (style === 'chengdu') {
    const rect = TV_POSTER_RECT_TOP_RIGHT
    const topH = Math.round(height * rect.y)
    const colW = width * rect.x
    const botY = Math.round(height * (rect.y + rect.h))
    const cardH = (height - topH) / 3
    return {
      poster: { x: colW, y: height * rect.y, w: width * rect.w, h: height * rect.h },
      cards: [0, 1, 2].map((i) => ({ x: 0, y: topH + i * cardH, w: colW, h: cardH })),
      station: { x: 0, y: 0, w: width - 240, h: topH },
      strip: { x: colW, y: botY, w: width - colW, h: height - botY },
      clock: { x: width - 240, y: 0, w: 240, h: topH },
    }
  }
  if (style === 'wuhan' || style === 'zhengzhou') {
    const rect = TV_POSTER_RECT_TOP_RIGHT
    const topH = Math.round(height * rect.y)
    const colW = width * rect.x
    const botY = Math.round(height * (rect.y + rect.h))
    const usableH = style === 'wuhan' ? botY - topH - 26 : botY - topH
    const cardH = usableH / 2
    return {
      poster: { x: colW, y: height * rect.y, w: width * rect.w, h: height * rect.h },
      cards: [0, 1].map((i) => ({ x: 0, y: topH + i * cardH, w: colW, h: cardH })),
      station: style === 'wuhan'
        ? { x: 0, y: botY, w: colW, h: height - botY }
        : { x: 0, y: 0, w: colW, h: topH },
      strip: style === 'wuhan'
        ? { x: colW, y: botY, w: width - colW, h: height - botY }
        : { x: 0, y: botY, w: width, h: height - botY },
      clock: { x: width - 230, y: 0, w: 230, h: topH },
    }
  }
  if (style === 'shenzhen') {
    const colW = width * TV_POSTER_RECT.x
    const posterH = Math.round(height * TV_POSTER_RECT.h)
    const barY = Math.round(height * (482 / 540))
    const clockH = Math.round(height * (92 / 540))
    const heroH = Math.round((barY - clockH) * 0.6)
    return {
      poster: { x: colW, y: 0, w: width * TV_POSTER_RECT.w, h: height * TV_POSTER_RECT.h },
      cards: [
        { x: 0, y: clockH, w: colW, h: heroH },
        { x: 0, y: clockH + heroH, w: colW, h: barY - clockH - heroH },
      ],
      station: { x: colW, y: posterH, w: width - colW, h: barY - posterH },
      strip: { x: 0, y: barY, w: width, h: height - barY },
      clock: { x: 0, y: 0, w: colW, h: clockH },
    }
  }
  if (style === 'beijing') {
    const colW = width * TV_POSTER_RECT.x
    const posterH = Math.round(height * TV_POSTER_RECT.h)
    const headH = Math.round(posterH * 0.28)
    const cardH = (posterH - headH) / 2
    return {
      poster: { x: colW, y: 0, w: width * TV_POSTER_RECT.w, h: height * TV_POSTER_RECT.h },
      cards: [0, 1].map((i) => ({ x: 0, y: headH + i * cardH, w: colW, h: cardH })),
      station: { x: 0, y: 0, w: colW, h: headH },
      strip: { x: colW, y: posterH, w: width - colW, h: height - posterH },
      clock: { x: 0, y: posterH, w: colW, h: height - posterH },
    }
  }
  if (style === 'nanjing') {
    const colW = width * TV_POSTER_RECT.x
    const posterH = Math.round(height * TV_POSTER_RECT.h)
    return {
      poster: { x: colW, y: 0, w: width * TV_POSTER_RECT.w, h: height * TV_POSTER_RECT.h },
      cards: [
        { x: 10, y: 160, w: colW - 20, h: 182 },
        { x: 10, y: 354, w: colW - 20, h: 174 },
      ],
      station: { x: 10, y: 12, w: colW - 20, h: 136 },
      strip: { x: colW, y: posterH, w: width - colW, h: height - posterH },
      clock: { x: 10, y: 12, w: colW - 20, h: 136 },
    }
  }
  if (style === 'tianjin') {
    const colW = width * TV_POSTER_RECT.x
    const posterH = Math.round(height * TV_POSTER_RECT.h)
    const barY = Math.round(height * (482 / 540))
    return {
      poster: { x: colW, y: 0, w: width * TV_POSTER_RECT.w, h: height * TV_POSTER_RECT.h },
      cards: [
        { x: 10, y: 10, w: colW - 20, h: 162 },
        { x: 10, y: 182, w: colW - 20, h: 162 },
      ],
      station: { x: colW, y: posterH, w: width - colW, h: barY - posterH },
      strip: { x: 0, y: barY, w: width, h: height - barY },
      clock: { x: 10, y: 354, w: colW - 20, h: barY - 364 },
    }
  }
  if (style === 'xian') {
    const colW = width * TV_POSTER_RECT.x
    const barY = Math.round(height * (482 / 540))
    return {
      poster: { x: colW, y: 0, w: width * TV_POSTER_RECT.w, h: height * TV_POSTER_RECT.h },
      cards: [
        { x: 10, y: 186, w: colW - 20, h: 140 },
        { x: 10, y: 336, w: colW - 20, h: 138 },
      ],
      station: { x: 10, y: 110, w: colW - 20, h: 66 },
      strip: { x: 0, y: barY, w: width, h: height - barY },
      clock: { x: 0, y: 0, w: colW, h: 104 },
    }
  }
  const colW = width * TV_POSTER_RECT.x
  const footerY = height * 0.9
  const cardH = (footerY - 4 * CARD_INSET) / 3
  return {
    poster: { x: colW, y: 0, w: width * TV_POSTER_RECT.w, h: height * TV_POSTER_RECT.h },
    cards: [0, 1, 2].map((i) => ({ x: CARD_INSET, y: CARD_INSET + i * (cardH + CARD_INSET), w: colW - 2 * CARD_INSET, h: cardH })),
    station: { x: CARD_INSET, y: footerY + 3, w: colW - 2 * CARD_INSET, h: height - footerY - 6 },
    strip: { x: colW, y: footerY, w: width - colW - 144, h: height - footerY },
    clock: { x: width - 144, y: footerY, w: 144, h: height - footerY },
  }
}

function fitText(g: CanvasRenderingContext2D, text: string, width: number, start: number, weight = '', family = CJK): void {
  let size = start
  do { g.font = `${weight} ${size}px ${family}`; if (g.measureText(text).width <= width) break } while (--size > 8)
}
function card(g: CanvasRenderingContext2D, box: { x: number; y: number; w: number; h: number }): void {
  g.fillStyle = '#f1f2f0'
  g.beginPath(); g.roundRect(box.x, box.y, box.w, box.h, 12); g.fill()
}

function arrivalLabel(arrival: TvLineStatus['arrivals'][number] | undefined): string {
  return !arrival ? t('no_services') : arrival.atPlatform ? t('train_at_platform') : arrival.arriving ? t('arriving_soon') : t('value_minutes', arrival.minutes)
}

/**
 * Chongqing CRT PIDS plate: video window on the left 75% above a two-row deep
 * navy welcome/courtesy ticker with the green CRT badge, and a dark charcoal-slate
 * arrival & clock sidebar down the right 25%.
 */
function drawChongqingStationDisplay(g: CanvasRenderingContext2D, status: TvLineStatus | null, stationName: string, clock: string, date: string): void {
  const { width: W, height: H } = STATION_PLATE
  const layout = stationDisplayLayout(W, H, 'chongqing')
  const sx = layout.station.x
  const sw = layout.station.w
  const scx = sx + sw / 2

  g.clearRect(0, 0, W, H)
  // Video aperture behind the content mesh on the left.
  g.fillStyle = '#080a0c'
  g.fillRect(0, 0, layout.poster.w, layout.poster.h)

  // Bottom-left two-row deep-navy welcome/courtesy ticker strip.
  const stripY = Math.round(layout.strip.y)
  const stripH = H - stripY
  const row1H = Math.round(stripH * 0.5)
  const row2Y = stripY + row1H
  const row2H = H - row2Y
  g.fillStyle = '#1a315d'
  g.fillRect(0, stripY, layout.strip.w, row1H)
  g.fillStyle = '#2d4d88'
  g.fillRect(0, stripY, layout.strip.w, 2)
  g.fillStyle = '#122446'
  g.fillRect(0, row2Y, layout.strip.w, row2H)
  g.fillStyle = '#2d4d88'
  g.fillRect(0, row2Y, layout.strip.w, 2)

  // Row 1: courtesy & welcome marquee copy.
  const welcome = t('tv_welcome_chongqing')
  const courtesy = t('travel_courteously_watch_your_step')
  g.textAlign = 'left'
  g.textBaseline = 'middle'
  g.fillStyle = '#f3f7ff'
  const line1 = `${welcome}   ${courtesy}`
  fitText(g, line1, layout.strip.w - 36, 24, 'bold')
  g.fillText(line1, 18, stripY + row1H / 2 + 1)

  // Row 2: iconic green CRT badge + welcome/station line.
  const badgeX = 16
  const badgeW = 68
  const badgeH = 26
  const badgeY = row2Y + (row2H - badgeH) / 2 + 1
  g.fillStyle = '#19a952'
  g.beginPath()
  g.roundRect(badgeX, badgeY, badgeW, badgeH, 5)
  g.fill()
  g.textAlign = 'center'
  g.textBaseline = 'middle'
  g.fillStyle = '#ffffff'
  fitText(g, t('printed_crt_badge'), badgeW - 10, 17, 'bold', SANS)
  g.fillText(t('printed_crt_badge'), badgeX + badgeW / 2, badgeY + badgeH / 2 + 1)

  const line2 = stationName ? `${welcome}   ${stationName}` : welcome
  g.textAlign = 'left'
  g.fillStyle = '#e7f0ff'
  fitText(g, line2, layout.strip.w - (badgeX + badgeW + 28), 22)
  g.fillText(line2, badgeX + badgeW + 14, row2Y + row2H / 2 + 1)

  // Right dark charcoal-slate arrival & clock sidebar.
  g.fillStyle = '#222833'
  g.fillRect(sx, 0, sw, H)
  g.fillStyle = '#10141c'
  g.fillRect(sx, 0, 2, H)

  // Top line-colour bar across the right column.
  g.fillStyle = status?.colour ?? '#008c44'
  g.fillRect(sx + 2, 0, sw - 2, 7)

  // Section 1: Direction / Line / Station.
  const terminus = status?.terminus ?? t('no_lines_yet')
  g.textBaseline = 'top'
  g.textAlign = 'left'
  g.fillStyle = '#9bb0c9'
  fitText(g, t('tv_toward'), 90, 15, 'bold')
  g.fillText(t('tv_toward'), sx + 14, 15)
  if (status?.name) {
    g.textAlign = 'right'
    g.fillStyle = '#c9d7e8'
    fitText(g, status.name, sw - 110, 15, 'bold')
    g.fillText(status.name, W - 14, 15)
  }
  g.textAlign = 'center'
  g.fillStyle = '#ffffff'
  fitText(g, terminus, sw - 24, 28, 'bold')
  g.fillText(terminus, scx, 42)
  if (stationName) {
    g.fillStyle = '#b9c8dc'
    fitText(g, stationName, sw - 24, 17)
    g.fillText(stationName, scx, 80)
  }

  // Section 2: Prominent Clock & Date block.
  const clockBox = layout.clock
  g.fillStyle = '#2b3342'
  g.fillRect(sx + 2, clockBox.y, sw - 2, clockBox.h)
  g.fillStyle = '#3d495e'
  g.fillRect(sx + 10, clockBox.y, sw - 20, 1.5)
  g.fillRect(sx + 10, clockBox.y + clockBox.h - 1.5, sw - 20, 1.5)

  g.textAlign = 'center'
  g.textBaseline = 'top'
  g.fillStyle = '#ffffff'
  fitText(g, clock, sw - 24, 44, 'bold', SANS)
  g.fillText(clock, scx, clockBox.y + 15)
  if (date) {
    g.fillStyle = '#bfd0e3'
    fitText(g, date, sw - 24, 18)
    g.fillText(date, scx, clockBox.y + 68)
  }

  // Sections 3 & 4: First train & Following train arrivals.
  const cardHeaders = [t('this_train_goes_to'), t('next_train_goes_to')]
  const arriveCaption = t('tv_arrive_after')
  layout.cards.forEach((box, i) => {
    if (i > 0) {
      g.fillStyle = '#3d495e'
      g.fillRect(sx + 10, box.y, sw - 20, 1.5)
    }
    g.textAlign = 'center'
    g.textBaseline = 'top'
    g.fillStyle = '#9bb0c9'
    fitText(g, cardHeaders[i], sw - 24, 15, 'bold')
    g.fillText(cardHeaders[i], scx, box.y + 10)

    g.fillStyle = '#e7eff8'
    fitText(g, terminus, sw - 24, 24, 'bold')
    g.fillText(terminus, scx, box.y + 34)

    g.fillStyle = '#8fa4bf'
    fitText(g, arriveCaption, sw - 24, 14)
    g.fillText(arriveCaption, scx, box.y + 72)

    const arrival = status?.arrivals[i]
    const value = arrivalLabel(arrival)
    g.fillStyle = arrival?.atPlatform ? '#6ee39d' : arrival?.arriving ? '#ffd659' : '#ffffff'
    fitText(g, value, sw - 24, 34, 'bold')
    g.fillText(value, scx, box.y + 98)
  })
}

function drawRoundedBox(
  g: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
  fill: string,
  stroke?: string,
  lineWidth = 1.5,
): void {
  g.beginPath()
  if (typeof g.roundRect === 'function') g.roundRect(x, y, w, h, r)
  else g.rect(x, y, w, h)
  g.fillStyle = fill
  g.fill()
  if (stroke) {
    g.strokeStyle = stroke
    g.lineWidth = lineWidth
    g.stroke()
  }
}

interface TrainBar6Style {
  x: number
  y: number
  w: number
  h: number
  chassis: string
  carFill: string
  carStroke?: string
  stripFill?: string
  numColour: string
}

/** Schematic 6-car train silhouette (`1`..`6` comfort indicators; zero fabricated % telemetry). */
function drawTrainBar6(g: CanvasRenderingContext2D, style: TrainBar6Style): void {
  const { x, y, w, h, chassis, carFill, carStroke, stripFill, numColour } = style
  const nose = Math.min(20, Math.max(10, Math.round(h * 0.42)))
  g.beginPath()
  g.moveTo(x + nose, y)
  g.lineTo(x + w - nose, y)
  g.quadraticCurveTo(x + w, y, x + w, y + h * 0.62)
  g.lineTo(x + w, y + h - 4)
  g.quadraticCurveTo(x + w, y + h, x + w - 6, y + h)
  g.lineTo(x + 6, y + h)
  g.quadraticCurveTo(x, y + h, x, y + h - 4)
  g.lineTo(x, y + h * 0.62)
  g.quadraticCurveTo(x, y, x + nose, y)
  g.closePath()
  g.fillStyle = chassis
  g.fill()

  const padX = nose + 6
  const gap = Math.max(4, Math.round(w * 0.008))
  const carW = (w - padX * 2 - gap * 5) / 6
  const carY = y + 4
  const carH = h - 8
  const stripH = stripFill ? Math.max(5, Math.round(carH * 0.26)) : 0
  for (let i = 0; i < 6; i++) {
    const cx = x + padX + i * (carW + gap)
    drawRoundedBox(g, cx, carY, carW, carH, 4, carFill, carStroke, 1)
    if (stripFill) {
      drawRoundedBox(g, cx + 3, carY + carH - stripH - 2, carW - 6, stripH, 2, stripFill)
    }
    g.textAlign = 'center'
    g.textBaseline = 'middle'
    g.fillStyle = numColour
    const labelY = stripFill ? carY + (carH - stripH) / 2 : carY + carH / 2 + 1
    fitText(g, String(i + 1), carW - 8, Math.min(18, Math.max(12, Math.round(carH * 0.5))), 'bold', SANS)
    g.fillText(String(i + 1), cx + carW / 2, labelY)
  }
}

/** Shenzhen PIDS: frosty ice-blue ground, signature crimson borders, giant crimson countdown & 6-car train bar. */
function drawShenzhenStationDisplay(g: CanvasRenderingContext2D, status: TvLineStatus | null, stationName: string, clock: string, date: string): void {
  const { width: W, height: H } = STATION_PLATE
  const colW = 240
  const posterH = 443
  const barY = 482
  const clockH = 92
  const heroH = 234
  const terminus = status?.terminus ?? t('no_lines_yet')
  const cx = colW / 2

  g.clearRect(0, 0, W, H)
  g.fillStyle = '#d8e6f5'
  g.fillRect(0, 0, W, H)
  g.fillStyle = '#080a0c'
  g.fillRect(colW, 0, W - colW, posterH)

  // Left sidebar top clock/date box.
  g.fillStyle = '#dbe8f6'
  g.fillRect(0, 0, colW, clockH)
  g.strokeStyle = '#cc2238'
  g.lineWidth = 2
  g.strokeRect(1, 1, colW - 2, clockH - 2)
  g.textAlign = 'center'
  g.textBaseline = 'top'
  g.fillStyle = '#162942'
  fitText(g, clock, colW - 24, 38, 'bold', SANS)
  g.fillText(clock, cx, 12)
  if (date) {
    fitText(g, date, colW - 24, 17, 'bold')
    g.fillText(date, cx, 58)
  }

  // Row 1 tall hero arrival card.
  const row1Y = clockH
  g.fillStyle = '#d8e6f5'
  g.fillRect(0, row1Y, colW, heroH)
  g.strokeStyle = '#cc2238'
  g.lineWidth = 2
  g.strokeRect(1, row1Y + 1, colW - 2, heroH - 2)
  g.textAlign = 'center'
  g.textBaseline = 'top'
  g.fillStyle = '#173154'
  fitText(g, t('tv_first_short'), colW - 24, 20, 'bold')
  g.fillText(t('tv_first_short'), cx, row1Y + 16)
  const dirLine = `${t('tv_toward')} ${terminus}`
  fitText(g, dirLine, colW - 20, 26, 'bold')
  g.fillText(dirLine, cx, row1Y + 52)
  g.fillStyle = '#4a6584'
  fitText(g, t('tv_arrive_after'), colW - 24, 15)
  g.fillText(t('tv_arrive_after'), cx, row1Y + 102)
  const val0 = arrivalLabel(status?.arrivals[0])
  g.fillStyle = '#d6242c'
  fitText(g, val0, colW - 20, 48, 'bold')
  g.fillText(val0, cx, row1Y + 136)

  // Row 2 compact arrival card.
  const row2Y = row1Y + heroH
  const row2H = barY - row2Y
  g.fillStyle = '#d8e6f5'
  g.fillRect(0, row2Y, colW, row2H)
  g.strokeStyle = '#cc2238'
  g.lineWidth = 2
  g.strokeRect(1, row2Y + 1, colW - 2, row2H - 2)
  g.fillStyle = '#173154'
  fitText(g, t('tv_next_short'), colW - 24, 18, 'bold')
  g.fillText(t('tv_next_short'), cx, row2Y + 14)
  fitText(g, terminus, colW - 20, 23, 'bold')
  g.fillText(terminus, cx, row2Y + 46)
  const val1 = arrivalLabel(status?.arrivals[1])
  g.fillStyle = '#d6242c'
  fitText(g, val1, colW - 20, 34, 'bold')
  g.fillText(val1, cx, row2Y + 94)

  // Right ticker strip (`240..960, 443..482`).
  g.fillStyle = '#e8f0f9'
  g.fillRect(colW, posterH, W - colW, barY - posterH)
  g.fillStyle = '#cc2238'
  g.fillRect(colW, posterH, W - colW, 2)
  const tickerText = [t('tv_welcome_shenzhen'), status?.name, stationName].filter(Boolean).join('   ')
  g.textAlign = 'left'
  g.textBaseline = 'middle'
  g.fillStyle = '#18304d'
  fitText(g, tickerText, W - colW - 32, 20, 'bold')
  g.fillText(tickerText, colW + 16, posterH + (barY - posterH) / 2 + 1)

  // Full-width bottom 6-car train bar (`0..960, 482..540`).
  g.fillStyle = '#d8e6f5'
  g.fillRect(0, barY, W, H - barY)
  g.fillStyle = '#cc2238'
  g.fillRect(0, barY, W, 2)
  drawTrainBar6(g, {
    x: 24, y: barY + 7, w: W - 48, h: H - barY - 12,
    chassis: '#1a6ed8', carFill: '#e6f2fc', stripFill: '#14b54a', numColour: '#162942',
  })
}

/** Shanghai PIDS: flat cobalt ground, 1.5px sky-cyan grid, electric-cyan countdowns & 6 green car blocks. */
function drawShanghaiStationDisplay(g: CanvasRenderingContext2D, status: TvLineStatus | null, stationName: string, clock: string, date: string): void {
  const { width: W, height: H } = STATION_PLATE
  const topH = 49
  const posterW = 720
  const botY = 491
  const sideW = W - posterW
  const scx = posterW + sideW / 2
  const terminus = status?.terminus ?? t('no_lines_yet')
  const brand = t(cityStyleFor('shanghai').brandKey)

  g.clearRect(0, 0, W, H)
  g.fillStyle = '#1066c4'
  g.fillRect(0, 0, W, H)
  g.fillStyle = '#080a0c'
  g.fillRect(0, topH, posterW, botY - topH)

  // Full-width top bar (`0..49px`).
  g.fillStyle = '#1066c4'
  g.fillRect(0, 0, W, topH)
  g.fillStyle = '#66c2ff'
  g.fillRect(0, topH - 1.5, W, 1.5)
  // Sharp-square line-colour badge.
  g.fillStyle = status?.colour ?? '#e3002b'
  g.fillRect(10, 6, 98, 36)
  g.textAlign = 'center'
  g.textBaseline = 'middle'
  g.fillStyle = '#ffffff'
  const badgeLabel = status?.name || brand
  fitText(g, badgeLabel, 88, 20, 'bold')
  g.fillText(badgeLabel, 59, 25)
  if (status?.name) {
    g.textAlign = 'left'
    g.fillStyle = '#d9f1ff'
    fitText(g, brand, 140, 17, 'bold')
    g.fillText(brand, 120, 25)
  }
  if (stationName) {
    g.textAlign = 'center'
    g.fillStyle = '#ffffff'
    fitText(g, stationName, 340, 26, 'bold')
    g.fillText(stationName, W / 2, 25)
  }
  g.textAlign = 'right'
  g.fillStyle = '#ffffff'
  fitText(g, clock, 110, 25, 'bold', SANS)
  g.fillText(clock, W - 16, 25)
  if (date) {
    g.fillStyle = '#a8e8ff'
    fitText(g, date, 108, 17)
    g.fillText(date, W - 116, 25)
  }

  // Right 3-train arrival column (`720..960, 49..491`).
  g.fillStyle = '#0e5cb8'
  g.fillRect(posterW, topH, sideW, botY - topH)
  g.fillStyle = '#66c2ff'
  g.fillRect(posterW, topH, 1.5, botY - topH)
  const headers = [t('tv_first_short'), t('tv_next_short'), t('tv_third_short')]
  const rowH = (botY - topH) / 3
  for (let i = 0; i < 3; i++) {
    const ry = topH + i * rowH
    if (i > 0) {
      g.fillStyle = '#66c2ff'
      g.fillRect(posterW, ry, sideW, 1.5)
    }
    g.textAlign = 'center'
    g.textBaseline = 'top'
    g.fillStyle = '#d9f1ff'
    fitText(g, headers[i], sideW - 20, 17, 'bold')
    g.fillText(headers[i], scx, ry + 10)
    g.fillStyle = '#ffffff'
    fitText(g, terminus, sideW - 20, 24, 'bold')
    g.fillText(terminus, scx, ry + 38)
    const val = arrivalLabel(status?.arrivals[i])
    g.fillStyle = '#33f2ff'
    fitText(g, val, sideW - 20, 36, 'bold')
    g.fillText(val, scx, ry + 84)
  }

  // Bottom full-width bar (`491..540`).
  g.fillStyle = '#072b5e'
  g.fillRect(0, botY, W, H - botY)
  g.fillStyle = '#66c2ff'
  g.fillRect(0, botY, W, 1.5)
  g.fillRect(580, botY, 1.5, H - botY)
  const ticker = `${t('tv_welcome_shanghai')}   ${t('travel_courteously_watch_your_step')}`
  g.textAlign = 'left'
  g.textBaseline = 'middle'
  g.fillStyle = '#eef7ff'
  fitText(g, ticker, 550, 20, 'bold')
  g.fillText(ticker, 16, botY + (H - botY) / 2 + 1)

  drawTrainBar6(g, {
    x: 594, y: botY + 8, w: W - 608, h: H - botY - 14,
    chassis: '#0c3f84', carFill: '#28d638', numColour: '#072b5e',
  })
}

/** Beijing PIDS: steel-periwinkle blue sidebar with crisp white hairlines only, navy brand pill & bottom ticker. */
function drawBeijingStationDisplay(g: CanvasRenderingContext2D, status: TvLineStatus | null, stationName: string, clock: string, date: string): void {
  const { width: W, height: H } = STATION_PLATE
  const colW = 240
  const posterH = 443
  const headH = 124
  const rowH = (posterH - headH) / 2
  const cx = colW / 2
  const terminus = status?.terminus ?? t('no_lines_yet')
  const brand = t(cityStyleFor('beijing').brandKey)

  g.clearRect(0, 0, W, H)
  g.fillStyle = '#5d87c2'
  g.fillRect(0, 0, W, H)
  g.fillStyle = '#080a0c'
  g.fillRect(colW, 0, W - colW, posterH)

  // Top brand pill & terminus header (`0..240, 0..124`).
  drawRoundedBox(g, 14, 12, colW - 28, 36, 6, '#0c2c5e')
  g.textAlign = 'center'
  g.textBaseline = 'middle'
  g.fillStyle = '#ffffff'
  const pillText = status?.name ? `${brand} · ${status.name}` : brand
  fitText(g, pillText, colW - 40, 18, 'bold')
  g.fillText(pillText, cx, 30)

  g.textBaseline = 'top'
  g.fillStyle = '#dceaff'
  fitText(g, t('tv_toward'), colW - 24, 15, 'bold')
  g.fillText(t('tv_toward'), cx, 56)
  g.fillStyle = '#ffffff'
  fitText(g, terminus, colW - 20, 28, 'bold')
  g.fillText(terminus, cx, 80)

  // Rows 1 & 2 separated ONLY by crisp 1.5px white hairlines.
  const headers = [t('tv_first_short'), t('tv_next_short')]
  for (let i = 0; i < 2; i++) {
    const ry = headH + i * rowH
    g.fillStyle = '#ffffff'
    g.fillRect(0, ry, colW, 1.5)
    g.textAlign = 'center'
    g.textBaseline = 'top'
    g.fillStyle = '#e5f0ff'
    fitText(g, headers[i], colW - 24, 18, 'bold')
    g.fillText(headers[i], cx, ry + 14)
    g.fillStyle = '#ffffff'
    fitText(g, terminus, colW - 20, 24, 'bold')
    g.fillText(terminus, cx, ry + 48)
    const arrival = status?.arrivals[i]
    const val = arrivalLabel(arrival)
    g.fillStyle = arrival?.atPlatform || arrival?.arriving ? '#ffe066' : '#ffffff'
    fitText(g, val, colW - 20, 38, 'bold')
    g.fillText(val, cx, ry + 94)
  }

  // Bottom-left clock & date block (`0..240, 443..540`).
  g.fillStyle = '#4d77b2'
  g.fillRect(0, posterH, colW, H - posterH)
  g.fillStyle = '#ffffff'
  g.fillRect(0, posterH, colW, 1.5)
  g.fillRect(colW - 1.5, 0, 1.5, H)
  g.textAlign = 'center'
  g.textBaseline = 'top'
  g.fillStyle = '#ffffff'
  fitText(g, clock, colW - 24, 38, 'bold', SANS)
  g.fillText(clock, cx, posterH + 14)
  if (date) {
    g.fillStyle = '#dceaff'
    fitText(g, date, colW - 24, 18)
    g.fillText(date, cx, posterH + 62)
  }

  // Bottom-right ticker (`240..960, 443..540`).
  g.fillStyle = '#0c2a58'
  g.fillRect(colW, posterH, W - colW, H - posterH)
  g.fillStyle = '#ffffff'
  g.fillRect(colW, posterH, W - colW, 1.5)
  const line1 = [t('tv_welcome_beijing'), stationName].filter(Boolean).join('   ')
  g.textAlign = 'left'
  g.textBaseline = 'middle'
  g.fillStyle = '#ffffff'
  fitText(g, line1, W - colW - 36, 24, 'bold')
  g.fillText(line1, colW + 18, posterH + 32)
  g.fillStyle = '#cfe2ff'
  fitText(g, t('travel_courteously_watch_your_step'), W - colW - 36, 20)
  g.fillText(t('travel_courteously_watch_your_step'), colW + 18, posterH + 68)
}

/** Chengdu PIDS: dark charcoal header with amber clock, matte slate 3-row sidebar + line-colour strip & amber ticker. */
function drawChengduStationDisplay(g: CanvasRenderingContext2D, status: TvLineStatus | null, stationName: string, clock: string, date: string): void {
  const { width: W, height: H } = STATION_PLATE
  const topH = 49
  const colW = 240
  const stripX = 214
  const botY = 491
  const terminus = status?.terminus ?? t('no_lines_yet')
  const brand = t(cityStyleFor('chengdu').brandKey)

  g.clearRect(0, 0, W, H)
  g.fillStyle = '#343a46'
  g.fillRect(0, 0, W, H)
  g.fillStyle = '#080a0c'
  g.fillRect(colW, topH, W - colW, botY - topH)

  // Full-width dark charcoal top header (`0..49px`).
  g.fillStyle = '#252b35'
  g.fillRect(0, 0, W, topH)
  g.fillStyle = '#1a1e26'
  g.fillRect(0, topH - 2, W, 2)
  // Blue wave accent pill + Chengdu Metro brand.
  drawRoundedBox(g, 12, 9, 44, 30, 15, '#006bb1')
  g.strokeStyle = '#70d1ff'
  g.lineWidth = 2.5
  g.beginPath()
  g.moveTo(19, 24)
  g.quadraticCurveTo(27, 16, 34, 24)
  g.quadraticCurveTo(41, 32, 49, 24)
  g.stroke()
  g.textAlign = 'left'
  g.textBaseline = 'middle'
  g.fillStyle = '#ffffff'
  fitText(g, brand, 140, 21, 'bold')
  g.fillText(brand, 66, 25)
  if (status?.name) {
    drawRoundedBox(g, 198, 10, 88, 28, 5, status.colour)
    g.textAlign = 'center'
    g.fillStyle = '#ffffff'
    fitText(g, status.name, 78, 17, 'bold')
    g.fillText(status.name, 242, 24)
  }
  if (stationName) {
    g.textAlign = 'center'
    g.fillStyle = '#eef2f7'
    fitText(g, stationName, 300, 23, 'bold')
    g.fillText(stationName, 510, 25)
  }
  // Right warm amber-orange date & clock.
  g.textAlign = 'right'
  g.fillStyle = '#eea236'
  fitText(g, clock, 110, 26, 'bold', SANS)
  g.fillText(clock, W - 16, 25)
  if (date) {
    fitText(g, date, 110, 17, 'bold')
    g.fillText(date, W - 116, 25)
  }

  // Left matte dark-slate sidebar (`0..240, 49..540`) + solid line-colour vertical edge strip (`214..240`).
  g.fillStyle = '#343a46'
  g.fillRect(0, topH, stripX, H - topH)
  g.fillStyle = status?.colour ?? '#006bb1'
  g.fillRect(stripX, topH, colW - stripX, H - topH)

  const headers = [t('tv_first_short'), t('tv_next_short'), t('tv_third_short')]
  const rowH = (H - topH) / 3
  const cx = stripX / 2
  for (let i = 0; i < 3; i++) {
    const ry = topH + i * rowH
    if (i > 0) {
      g.fillStyle = '#1a1e26'
      g.fillRect(0, ry, stripX, 2)
    }
    g.textAlign = 'center'
    g.textBaseline = 'top'
    g.fillStyle = '#eea236'
    fitText(g, headers[i], stripX - 18, 18, 'bold')
    g.fillText(headers[i], cx, ry + 14)
    g.fillStyle = '#ffffff'
    fitText(g, terminus, stripX - 18, 25, 'bold')
    g.fillText(terminus, cx, ry + 48)
    const val = arrivalLabel(status?.arrivals[i])
    g.fillStyle = '#ffffff'
    fitText(g, val, stripX - 18, 36, 'bold')
    g.fillText(val, cx, ry + 98)
  }

  // Bottom-right golden-amber ticker (`240..960, 491..540`).
  g.fillStyle = '#e5a435'
  g.fillRect(colW, botY, W - colW, H - botY)
  const ticker = `${t('tv_welcome_chengdu')}   ${t('travel_courteously_watch_your_step')}`
  g.textAlign = 'left'
  g.textBaseline = 'middle'
  g.fillStyle = '#ffffff'
  fitText(g, ticker, W - colW - 36, 22, 'bold')
  g.fillText(ticker, colW + 18, botY + (H - botY) / 2 + 1)
}

/** Wuhan PIDS: cobalt-navy top bar, pale ivory 2-row sidebar with warm-gold lower accent band & deep cobalt bottom strip. */
function drawWuhanStationDisplay(g: CanvasRenderingContext2D, status: TvLineStatus | null, stationName: string, clock: string, date: string): void {
  const { width: W, height: H } = STATION_PLATE
  const topH = 49
  const colW = 240
  const goldY = 465
  const botY = 491
  const cx = colW / 2
  const terminus = status?.terminus ?? t('no_lines_yet')
  const brand = t(cityStyleFor('wuhan').brandKey)

  g.clearRect(0, 0, W, H)
  g.fillStyle = '#eaeff5'
  g.fillRect(0, 0, W, H)
  g.fillStyle = '#080a0c'
  g.fillRect(colW, topH, W - colW, botY - topH)

  // Full-width deep Wuhan cobalt-navy top header (`0..49px`).
  g.fillStyle = '#123c7d'
  g.fillRect(0, 0, W, topH)
  g.fillStyle = '#4ca4e8'
  g.fillRect(0, topH - 3, W, 3)
  drawRoundedBox(g, 12, 9, 86, 30, 5, status?.colour ?? '#0067a1')
  g.textAlign = 'center'
  g.textBaseline = 'middle'
  g.fillStyle = '#ffffff'
  fitText(g, status?.name || brand, 76, 17, 'bold')
  g.fillText(status?.name || brand, 55, 24)
  g.textAlign = 'left'
  fitText(g, brand, 140, 19, 'bold')
  g.fillText(brand, 108, 24)
  if (stationName) {
    g.textAlign = 'center'
    fitText(g, stationName, 320, 24, 'bold')
    g.fillText(stationName, W / 2, 24)
  }
  g.textAlign = 'right'
  fitText(g, clock, 110, 24, 'bold', SANS)
  g.fillText(clock, W - 16, 24)
  if (date) {
    fitText(g, date, 110, 17, 'bold')
    g.fillText(date, W - 114, 24)
  }

  // Left pale ivory sidebar (`0..240, 49..491`) with 2 arrival rows + warm-gold band (`465..491`).
  g.fillStyle = '#eaeff5'
  g.fillRect(0, topH, colW, goldY - topH)
  const headers = [t('tv_first_short'), t('tv_next_short')]
  const rowH = (goldY - topH) / 2
  for (let i = 0; i < 2; i++) {
    const ry = topH + i * rowH
    if (i > 0) {
      g.fillStyle = '#c5d2e2'
      g.fillRect(10, ry, colW - 20, 1.5)
    }
    g.textAlign = 'center'
    g.textBaseline = 'top'
    g.fillStyle = '#162d50'
    fitText(g, headers[i], colW - 24, 19, 'bold')
    g.fillText(headers[i], cx, ry + 18)
    g.fillStyle = '#3a5375'
    fitText(g, t('tv_toward'), colW - 24, 15)
    g.fillText(t('tv_toward'), cx, ry + 50)
    g.fillStyle = '#162d50'
    fitText(g, terminus, colW - 20, 28, 'bold')
    g.fillText(terminus, cx, ry + 76)
    const val = arrivalLabel(status?.arrivals[i])
    g.fillStyle = '#1249a8'
    fitText(g, val, colW - 20, 40, 'bold')
    g.fillText(val, cx, ry + 132)
  }
  // Warm-gold lower decorative accent band (`465..491`).
  g.fillStyle = '#d6aa3b'
  g.fillRect(0, goldY, colW, botY - goldY)

  // Bottom full-width strip (`491..540`).
  g.fillStyle = '#2568c4'
  g.fillRect(0, botY, colW, H - botY)
  g.textAlign = 'center'
  g.textBaseline = 'middle'
  g.fillStyle = '#ffffff'
  const stLabel = stationName || t('tv_this_station')
  fitText(g, stLabel, colW - 20, 22, 'bold')
  g.fillText(stLabel, cx, botY + (H - botY) / 2 + 1)

  g.fillStyle = '#144ca4'
  g.fillRect(colW, botY, W - colW, H - botY)
  const ticker = `${t('tv_welcome_wuhan')}   ${t('travel_courteously_watch_your_step')}`
  g.textAlign = 'left'
  g.fillStyle = '#ffffff'
  fitText(g, ticker, W - colW - 36, 21, 'bold')
  g.fillText(ticker, colW + 18, botY + (H - botY) / 2 + 1)
}

/** Nanjing PIDS: near-black chrome, 3 crimson rounded cards with silver-white rims & deep crimson bottom ticker. */
function drawNanjingStationDisplay(g: CanvasRenderingContext2D, status: TvLineStatus | null, stationName: string, clock: string, date: string): void {
  const { width: W, height: H } = STATION_PLATE
  const colW = 240
  const posterH = 443
  const cx = colW / 2
  const terminus = status?.terminus ?? t('no_lines_yet')

  g.clearRect(0, 0, W, H)
  g.fillStyle = '#111316'
  g.fillRect(0, 0, W, H)
  g.fillStyle = '#080a0c'
  g.fillRect(colW, 0, W - colW, posterH)

  // Card 0: Clock, date & station name.
  drawRoundedBox(g, 10, 12, colW - 20, 136, 10, '#b82218', '#dce4ee', 2)
  g.textAlign = 'center'
  g.textBaseline = 'top'
  g.fillStyle = '#ffffff'
  fitText(g, clock, colW - 36, 38, 'bold', SANS)
  g.fillText(clock, cx, 22)
  if (date) {
    g.fillStyle = '#f5dce0'
    fitText(g, date, colW - 36, 17, 'bold')
    g.fillText(date, cx, 68)
  }
  if (stationName) {
    g.fillStyle = '#ffffff'
    fitText(g, stationName, colW - 36, 23, 'bold')
    g.fillText(stationName, cx, 100)
  }

  // Cards 1 & 2: First train & next train.
  const boxes = [
    { y: 160, h: 182, header: t('tv_first_short') },
    { y: 354, h: 174, header: t('tv_next_short') },
  ]
  boxes.forEach((b, i) => {
    drawRoundedBox(g, 10, b.y, colW - 20, b.h, 10, '#b82218', '#dce4ee', 2)
    g.textAlign = 'center'
    g.textBaseline = 'top'
    g.fillStyle = '#f8dde0'
    fitText(g, b.header, colW - 36, 18, 'bold')
    g.fillText(b.header, cx, b.y + 14)
    const val = arrivalLabel(status?.arrivals[i])
    g.fillStyle = '#ffffff'
    fitText(g, val, colW - 32, 40, 'bold')
    g.fillText(val, cx, b.y + 52)
    const dest = `${t('tv_toward')} ${terminus}`
    fitText(g, dest, colW - 32, 22, 'bold')
    g.fillText(dest, cx, b.y + b.h - 46)
  })

  // Bottom-right deep crimson ticker (`240..960, 443..540`).
  g.fillStyle = '#981914'
  g.fillRect(colW, posterH, W - colW, H - posterH)
  g.fillStyle = '#dce4ee'
  g.fillRect(colW, posterH, W - colW, 2)
  const line1 = [t('tv_welcome_nanjing'), status?.name, stationName].filter(Boolean).join('   ')
  g.textAlign = 'left'
  g.textBaseline = 'middle'
  g.fillStyle = '#ffffff'
  fitText(g, line1, W - colW - 36, 24, 'bold')
  g.fillText(line1, colW + 18, posterH + 32)
  g.fillStyle = '#f8e1e2'
  fitText(g, t('travel_courteously_watch_your_step'), W - colW - 36, 20)
  g.fillText(t('travel_courteously_watch_your_step'), colW + 18, posterH + 68)
}

/** Tianjin PIDS: midnight-navy canvas, 3 cobalt rounded cards with ice-blue rims, bright yellow countdowns & 6-car bar. */
function drawTianjinStationDisplay(g: CanvasRenderingContext2D, status: TvLineStatus | null, stationName: string, clock: string, date: string): void {
  const { width: W, height: H } = STATION_PLATE
  const colW = 240
  const posterH = 443
  const barY = 482
  const cx = colW / 2
  const terminus = status?.terminus ?? t('no_lines_yet')

  g.clearRect(0, 0, W, H)
  g.fillStyle = '#0a1530'
  g.fillRect(0, 0, W, H)
  g.fillStyle = '#080a0c'
  g.fillRect(colW, 0, W - colW, posterH)

  // Cards 1 & 2: First & Next train with giant bright yellow `#ffe629` countdowns.
  const trainCards = [
    { y: 10, h: 162, header: t('tv_first_short') },
    { y: 182, h: 162, header: t('tv_next_short') },
  ]
  trainCards.forEach((b, i) => {
    drawRoundedBox(g, 10, b.y, colW - 20, b.h, 10, '#0e4ad4', '#5ea4ff', 2)
    g.textAlign = 'center'
    g.textBaseline = 'top'
    g.fillStyle = '#d8ebff'
    fitText(g, b.header, colW - 36, 18, 'bold')
    g.fillText(b.header, cx, b.y + 12)
    g.fillStyle = '#ffffff'
    fitText(g, terminus, colW - 32, 24, 'bold')
    g.fillText(terminus, cx, b.y + 42)
    const val = arrivalLabel(status?.arrivals[i])
    g.fillStyle = '#ffe629'
    fitText(g, val, colW - 32, 42, 'bold')
    g.fillText(val, cx, b.y + 88)
  })

  // Card 3: Clock & Date.
  drawRoundedBox(g, 10, 354, colW - 20, 118, 10, '#0e4ad4', '#5ea4ff', 2)
  g.textAlign = 'center'
  g.textBaseline = 'top'
  g.fillStyle = '#ffffff'
  fitText(g, clock, colW - 36, 38, 'bold', SANS)
  g.fillText(clock, cx, 366)
  if (date) {
    g.fillStyle = '#d8ebff'
    fitText(g, date, colW - 36, 18, 'bold')
    g.fillText(date, cx, 412)
  }
  if (stationName) {
    g.fillStyle = '#ffffff'
    fitText(g, stationName, colW - 36, 17)
    g.fillText(stationName, cx, 440)
  }

  // Right ticker (`240..960, 443..482`).
  g.fillStyle = '#0b1a42'
  g.fillRect(colW, posterH, W - colW, barY - posterH)
  g.fillStyle = '#4c8bf5'
  g.fillRect(colW, posterH, W - colW, 2)
  const ticker = [t('tv_welcome_tianjin'), stationName, t('travel_courteously_watch_your_step')].filter(Boolean).join('   ')
  g.textAlign = 'left'
  g.textBaseline = 'middle'
  g.fillStyle = '#ffffff'
  fitText(g, ticker, W - colW - 32, 20, 'bold')
  g.fillText(ticker, colW + 16, posterH + (barY - posterH) / 2 + 1)

  // Full-width bottom 6-car crowding train bar (`0..960, 482..540`).
  g.fillStyle = '#0a1530'
  g.fillRect(0, barY, W, H - barY)
  drawTrainBar6(g, {
    x: 24, y: barY + 6, w: W - 48, h: H - barY - 12,
    chassis: '#0b3cb5', carFill: '#36a2f5', stripFill: '#32e84b', numColour: '#ffffff',
  })
}

/** Hangzhou PIDS: sleek near-black UI, curved silver C-bracket 3-row right column (red row 1, yellow rows 2-3), off-white ticker. */
function drawHangzhouStationDisplay(g: CanvasRenderingContext2D, status: TvLineStatus | null, stationName: string, clock: string, date: string): void {
  const { width: W, height: H } = STATION_PLATE
  const topH = 49
  const posterW = 720
  const botY = 491
  const sideW = W - posterW
  const scx = posterW + sideW / 2 + 4
  const terminus = status?.terminus ?? t('no_lines_yet')
  const brand = t(cityStyleFor('hangzhou').brandKey)

  g.clearRect(0, 0, W, H)
  g.fillStyle = '#111315'
  g.fillRect(0, 0, W, H)
  g.fillStyle = '#080a0c'
  g.fillRect(0, topH, posterW, botY - topH)

  // Full-width dark charcoal top header (`0..49px`) with `#cfd4da` 2px bottom rule.
  g.fillStyle = '#16181b'
  g.fillRect(0, 0, W, topH)
  g.fillStyle = '#cfd4da'
  g.fillRect(0, topH - 2, W, 2)
  // Red `#e60012` circular emblem.
  g.beginPath()
  g.arc(28, 24, 13, 0, Math.PI * 2)
  g.fillStyle = '#e60012'
  g.fill()
  g.textAlign = 'left'
  g.textBaseline = 'middle'
  g.fillStyle = '#ffffff'
  fitText(g, brand, 140, 20, 'bold')
  g.fillText(brand, 48, 24)
  if (status?.name) {
    drawRoundedBox(g, 178, 10, 88, 28, 5, status.colour)
    g.textAlign = 'center'
    g.fillStyle = '#ffffff'
    fitText(g, status.name, 78, 17, 'bold')
    g.fillText(status.name, 222, 24)
  }
  if (stationName) {
    g.textAlign = 'center'
    g.fillStyle = '#ffffff'
    fitText(g, stationName, 300, 23, 'bold')
    g.fillText(stationName, 500, 24)
  }
  g.textAlign = 'right'
  g.fillStyle = '#ffffff'
  fitText(g, clock, 110, 25, 'bold', SANS)
  g.fillText(clock, W - 16, 24)
  if (date) {
    g.fillStyle = '#d0d5dc'
    fitText(g, date, 110, 17)
    g.fillText(date, W - 114, 24)
  }

  // Right 3-train arrival column (`720..960, 49..491`) with curved pale-silver `#d8dfe6` C-brackets.
  const headers = [t('tv_first_short'), t('tv_next_short'), t('tv_third_short')]
  const rowH = (botY - topH) / 3
  for (let i = 0; i < 3; i++) {
    const ry = topH + i * rowH
    const bx = posterW + 10
    const by = ry + 8
    const bw = sideW - 18
    const bh = rowH - 14
    const r = 14
    g.beginPath()
    g.moveTo(bx + bw, by)
    g.lineTo(bx + r, by)
    g.quadraticCurveTo(bx, by, bx, by + r)
    g.lineTo(bx, by + bh - r)
    g.quadraticCurveTo(bx, by + bh, bx + r, by + bh)
    g.lineTo(bx + 36, by + bh)
    g.strokeStyle = '#d8dfe6'
    g.lineWidth = 2.5
    g.stroke()

    const accent = i === 0 ? '#ef3b33' : '#f0e838'
    g.textAlign = 'center'
    g.textBaseline = 'top'
    g.fillStyle = '#cfd4da'
    fitText(g, headers[i], sideW - 32, 16, 'bold')
    g.fillText(headers[i], scx, by + 10)
    g.fillStyle = accent
    fitText(g, terminus, sideW - 28, 25, 'bold')
    g.fillText(terminus, scx, by + 36)
    const val = arrivalLabel(status?.arrivals[i])
    fitText(g, val, sideW - 28, 36, 'bold')
    g.fillText(val, scx, by + 76)
  }

  // Bottom full-width off-white `#eaecf0` ticker with crimson-red `#c42026` copy.
  g.fillStyle = '#eaecf0'
  g.fillRect(0, botY, W, H - botY)
  g.fillStyle = '#cfd4da'
  g.fillRect(0, botY, W, 2)
  const ticker = [t('tv_welcome_hangzhou'), stationName, t('travel_courteously_watch_your_step')].filter(Boolean).join('   ')
  g.textAlign = 'left'
  g.textBaseline = 'middle'
  g.fillStyle = '#c42026'
  fitText(g, ticker, W - 36, 22, 'bold')
  g.fillText(ticker, 18, botY + (H - botY) / 2 + 1)
}

/** Xi'an PIDS: royal indigo-violet chrome, frosted indigo station & arrival cards, mint-green 6-car bar. */
function drawXianStationDisplay(g: CanvasRenderingContext2D, status: TvLineStatus | null, stationName: string, clock: string, date: string): void {
  const { width: W, height: H } = STATION_PLATE
  const colW = 240
  const posterH = 443
  const barY = 482
  const cx = colW / 2
  const terminus = status?.terminus ?? t('no_lines_yet')
  const brand = t(cityStyleFor('xian').brandKey)

  g.clearRect(0, 0, W, H)
  g.fillStyle = '#3b55c8'
  g.fillRect(0, 0, W, H)
  g.fillStyle = '#080a0c'
  g.fillRect(colW, 0, W - colW, posterH)

  // Top emblem, brand, clock & date (`0..240, 0..104`).
  g.beginPath()
  g.arc(28, 26, 10, 0, Math.PI * 2)
  g.strokeStyle = '#ffffff'
  g.lineWidth = 2.5
  g.stroke()
  g.textAlign = 'left'
  g.textBaseline = 'middle'
  g.fillStyle = '#ffffff'
  fitText(g, brand, colW - 56, 20, 'bold')
  g.fillText(brand, 46, 26)

  g.textAlign = 'center'
  g.textBaseline = 'top'
  fitText(g, clock, colW - 24, 34, 'bold', SANS)
  g.fillText(clock, cx, 46)
  if (date) {
    g.fillStyle = '#dce5ff'
    fitText(g, date, colW - 24, 16)
    g.fillText(date, cx, 84)
  }

  // Frosted `本站` station box (`10..230, 110..176`).
  drawRoundedBox(g, 10, 110, colW - 20, 66, 8, '#526be0', '#9eb4f7', 1.5)
  g.textAlign = 'center'
  g.textBaseline = 'top'
  g.fillStyle = '#dce5ff'
  fitText(g, t('tv_this_station'), colW - 32, 15, 'bold')
  g.fillText(t('tv_this_station'), cx, 117)
  g.fillStyle = '#ffffff'
  fitText(g, stationName || brand, colW - 32, 24, 'bold')
  g.fillText(stationName || brand, cx, 140)

  // 2 frosted arrival cards (`186..326`, `336..474`).
  const cards = [
    { y: 186, h: 140, header: t('tv_first_short') },
    { y: 336, h: 138, header: t('tv_next_short') },
  ]
  cards.forEach((b, i) => {
    drawRoundedBox(g, 10, b.y, colW - 20, b.h, 8, '#526be0', '#9eb4f7', 1.5)
    g.textAlign = 'center'
    g.textBaseline = 'top'
    g.fillStyle = '#dce5ff'
    fitText(g, b.header, colW - 32, 16, 'bold')
    g.fillText(b.header, cx, b.y + 10)
    g.fillStyle = '#ffffff'
    fitText(g, terminus, colW - 28, 24, 'bold')
    g.fillText(terminus, cx, b.y + 38)
    const arrival = status?.arrivals[i]
    const val = arrivalLabel(arrival)
    g.fillStyle = arrival?.atPlatform || arrival?.arriving ? '#7ef5b3' : '#ffffff'
    fitText(g, val, colW - 28, 36, 'bold')
    g.fillText(val, cx, b.y + 82)
  })

  // Right ticker (`240..960, 443..482`).
  g.fillStyle = '#2a3ea6'
  g.fillRect(colW, posterH, W - colW, barY - posterH)
  g.fillStyle = '#9eb4f7'
  g.fillRect(colW, posterH, W - colW, 1.5)
  const ticker = [t('tv_welcome_xian'), status?.name, t('travel_courteously_watch_your_step')].filter(Boolean).join('   ')
  g.textAlign = 'left'
  g.textBaseline = 'middle'
  g.fillStyle = '#ffffff'
  fitText(g, ticker, W - colW - 32, 20, 'bold')
  g.fillText(ticker, colW + 16, posterH + (barY - posterH) / 2 + 1)

  // Full-width bottom 6-car crowding bar (`0..960, 482..540`).
  g.fillStyle = '#24348e'
  g.fillRect(0, barY, W, H - barY)
  drawTrainBar6(g, {
    x: 24, y: barY + 6, w: W - 48, h: H - barY - 12,
    chassis: '#1d2b78', carFill: '#42e085', numColour: '#142264',
  })
}

/** Zhengzhou 2025 PIDS: split white/royal-blue header, cobalt 2-card sidebar (yellow hero countdown) & ice-white 6-car bar. */
function drawZhengzhouStationDisplay(g: CanvasRenderingContext2D, status: TvLineStatus | null, stationName: string, clock: string, date: string): void {
  const { width: W, height: H } = STATION_PLATE
  const topH = 49
  const colW = 240
  const botY = 491
  const cx = colW / 2
  const terminus = status?.terminus ?? t('no_lines_yet')
  const brand = t(cityStyleFor('zhengzhou').brandKey)

  g.clearRect(0, 0, W, H)
  g.fillStyle = '#1c68c9'
  g.fillRect(0, 0, W, H)
  g.fillStyle = '#080a0c'
  g.fillRect(colW, topH, W - colW, botY - topH)

  // Full-width split top header (`0..49px`).
  g.fillStyle = '#f7f9fc'
  g.fillRect(0, 0, colW, topH)
  g.fillStyle = '#1352a8'
  g.fillRect(colW, 0, W - colW, topH)
  // Gold `#c99a45` emblem + brand + line badge in left white header block.
  drawRoundedBox(g, 10, 11, 26, 26, 6, '#c99a45')
  g.textAlign = 'left'
  g.textBaseline = 'middle'
  g.fillStyle = '#1352a8'
  fitText(g, brand, 104, 17, 'bold')
  g.fillText(brand, 42, 24)
  if (status?.name) {
    drawRoundedBox(g, 152, 10, 78, 28, 5, status.colour)
    g.textAlign = 'center'
    g.fillStyle = '#ffffff'
    fitText(g, status.name, 68, 16, 'bold')
    g.fillText(status.name, 191, 24)
  }
  // Right royal-blue header: station name + date & clock.
  if (stationName) {
    g.textAlign = 'left'
    g.fillStyle = '#ffffff'
    fitText(g, stationName, 360, 24, 'bold')
    g.fillText(stationName, colW + 20, 25)
  }
  g.textAlign = 'right'
  g.fillStyle = '#ffffff'
  fitText(g, clock, 110, 25, 'bold', SANS)
  g.fillText(clock, W - 16, 25)
  if (date) {
    g.fillStyle = '#dbeaff'
    fitText(g, date, 110, 17)
    g.fillText(date, W - 114, 25)
  }

  // Left royal-cobalt sidebar (`0..240, 49..491`): Card 1 (`#1557b3`, yellow countdown) & Card 2 (`#1c68c9`, white countdown).
  const midY = topH + Math.round((botY - topH) / 2)
  g.fillStyle = '#1557b3'
  g.fillRect(0, topH, colW, midY - topH)
  g.fillStyle = '#1c68c9'
  g.fillRect(0, midY, colW, botY - midY)
  g.fillStyle = '#ffffff'
  g.fillRect(10, midY, colW - 20, 1.5)

  const cards = [
    { y: topH, h: midY - topH, header: t('tv_first_short'), countdownColour: '#ffe234', size: 44 },
    { y: midY, h: botY - midY, header: t('tv_next_short'), countdownColour: '#ffffff', size: 38 },
  ]
  cards.forEach((c, i) => {
    g.textAlign = 'center'
    g.textBaseline = 'top'
    g.fillStyle = '#dbeaff'
    fitText(g, c.header, colW - 24, 19, 'bold')
    g.fillText(c.header, cx, c.y + 18)
    g.fillStyle = '#ffffff'
    fitText(g, terminus, colW - 20, 27, 'bold')
    g.fillText(terminus, cx, c.y + 56)
    const val = arrivalLabel(status?.arrivals[i])
    g.fillStyle = c.countdownColour
    fitText(g, val, colW - 20, c.size, 'bold')
    g.fillText(val, cx, c.y + 124)
  })

  // Bottom full-width bright ice-white 6-car bar (`0..960, 491..540`).
  g.fillStyle = '#e8f1fb'
  g.fillRect(0, botY, W, H - botY)
  g.fillStyle = '#1b67c9'
  g.fillRect(0, botY, W, 2)
  const caption = [t('tv_welcome_zhengzhou'), stationName].filter(Boolean).join('   ')
  g.textAlign = 'left'
  g.textBaseline = 'middle'
  g.fillStyle = '#153b73'
  fitText(g, caption, 386, 20, 'bold')
  g.fillText(caption, 16, botY + (H - botY) / 2 + 1)

  drawTrainBar6(g, {
    x: 416, y: botY + 8, w: W - 432, h: H - botY - 14,
    chassis: '#1b67c9', carFill: '#22c56e', numColour: '#ffffff',
  })
}

export function drawStationDisplay(g: CanvasRenderingContext2D, status: TvLineStatus | null, stationName: string, clock: string, date = '', cityStyle?: CityStyle): void {
  switch (tvStyleFor(cityStyle)) {
    case 'chongqing': drawChongqingStationDisplay(g, status, stationName, clock, date); return
    case 'shenzhen': drawShenzhenStationDisplay(g, status, stationName, clock, date); return
    case 'shanghai': drawShanghaiStationDisplay(g, status, stationName, clock, date); return
    case 'beijing': drawBeijingStationDisplay(g, status, stationName, clock, date); return
    case 'chengdu': drawChengduStationDisplay(g, status, stationName, clock, date); return
    case 'wuhan': drawWuhanStationDisplay(g, status, stationName, clock, date); return
    case 'nanjing': drawNanjingStationDisplay(g, status, stationName, clock, date); return
    case 'tianjin': drawTianjinStationDisplay(g, status, stationName, clock, date); return
    case 'hangzhou': drawHangzhouStationDisplay(g, status, stationName, clock, date); return
    case 'xian': drawXianStationDisplay(g, status, stationName, clock, date); return
    case 'zhengzhou': drawZhengzhouStationDisplay(g, status, stationName, clock, date); return
    default: break
  }
  const { width: W, height: H } = STATION_PLATE
  const layout = stationDisplayLayout()
  g.clearRect(0, 0, W, H)
  g.fillStyle = '#258cdd'; g.fillRect(0, 0, W, H)
  g.fillStyle = '#080a0c'; g.fillRect(layout.poster.x, 0, layout.poster.w, layout.strip.y)
  const labels = [[t('this_train_goes_to'), t('printed_first_train')], [t('next_train_goes_to'), t('printed_next_train')], [t('third_train_goes_to'), t('printed_third_train')]]
  layout.cards.forEach((box, i) => {
    card(g, box)
    const cx = box.x + box.w / 2
    g.textAlign = 'center'; g.textBaseline = 'top'; g.fillStyle = '#101418'
    fitText(g, labels[i][0], box.w - 12, 28, 'bold'); g.fillText(labels[i][0], cx, box.y + 8)
    fitText(g, labels[i][1], box.w - 16, 15, 'bold'); g.fillText(labels[i][1], cx, box.y + 39)
    fitText(g, status?.terminus ?? t('no_lines_yet'), box.w - 16, 32); g.fillText(status?.terminus ?? t('no_lines_yet'), cx, box.y + 65)
    const value = arrivalLabel(status?.arrivals[i])
    fitText(g, value, box.w - 16, 32); g.fillText(value, cx, box.y + box.h - 41)
  })
  card(g, layout.station)
  g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = '#101418'
  fitText(g, stationName, layout.station.w - 16, 27)
  g.fillText(stationName, layout.station.x + layout.station.w / 2, layout.station.y + layout.station.h / 2)
  g.textAlign = 'left'; g.fillStyle = '#eef6ff'
  fitText(g, t('travel_courteously_watch_your_step'), layout.strip.w - 24, 26)
  g.fillText(t('travel_courteously_watch_your_step'), layout.strip.x + 16, layout.strip.y + layout.strip.h / 2)
  g.textAlign = 'center'; g.fillStyle = '#062346'; g.textBaseline = 'top'
  g.font = `bold 18px ${CJK}`; g.fillText(date, layout.clock.x + layout.clock.w / 2, layout.clock.y + 3)
  g.font = `bold 29px ${CJK}`; g.fillText(clock, layout.clock.x + layout.clock.w / 2, layout.clock.y + 23)
}
