// Shared city-adaptive interior train screen painter for Blender baking,
// Train Studio (`model/`), Web (`game/`), and Unity Bridge (`trainMarkProvider.ts`).
//
// Renders the four passenger-cabin displays found inside the rolling stock:
//   1. `drawTrainRouteScreen`   — over-door dynamic route LCD (`1536×224`, `cabinRouteArtwork`)
//   2. `drawTrainTvScreen`      — sidewall pillar PIS LCD TV (`640×384`, `cabinTvArtwork`)
//   3. `drawTrainGangwayScreen` — inter-car gangway overhead LED/LCD (`1024×200`, `cabinGangwayArtwork`)
//   4. `drawTrainNetworkMap`    — framed vertical city network map poster (`448×560`, `cabinNetworkMap`)
//
// Guangzhou painters live in this module; the other 11 Chinese metro cities
// live in `./trainScreenCities.ts`, authored directly from `.preview/wiki-train-ref/images/`.
// Pure 2D canvas drawing (no DOM or Three.js dependencies) so browser canvases
// and Node `@napi-rs/canvas` produce identical deterministic artwork.

import { drawMetroMark } from './cityBranding.ts'
import {
  cityStyleFor,
  normalizeCityStyle,
  type CityStyle,
} from '../sim/cityStyles.ts'
import {
  CJK,
  SANS,
  TRAIN_GANGWAY_SCREEN_H,
  TRAIN_GANGWAY_SCREEN_W,
  TRAIN_MAP_SCREEN_H,
  TRAIN_MAP_SCREEN_W,
  TRAIN_ROUTE_SCREEN_H,
  TRAIN_ROUTE_SCREEN_W,
  TRAIN_TV_SCREEN_H,
  TRAIN_TV_SCREEN_W,
  chineseLineName,
  contrastInk,
  drawTunnelPromoFrame,
  fillTextFit,
  mixHex,
  relativeLuminance,
  resolveScreenContext,
  roundRect,
  type ScreenPainter,
  type TrainScreenOptions,
} from './trainScreenShared.ts'
import {
  CITY_GANGWAY_PAINTERS,
  CITY_ROUTE_PAINTERS,
  CITY_TV_PAINTERS,
} from './trainScreenCities.ts'

export {
  TRAIN_GANGWAY_SCREEN_H,
  TRAIN_GANGWAY_SCREEN_W,
  TRAIN_MAP_SCREEN_H,
  TRAIN_MAP_SCREEN_W,
  TRAIN_ROUTE_SCREEN_H,
  TRAIN_ROUTE_SCREEN_W,
  TRAIN_TV_SCREEN_H,
  TRAIN_TV_SCREEN_W,
  resolveTrainScreenRouteFromStation,
  type LineLcdSource,
  type StationLcdSource,
  type TrainScreenOptions,
  type TrainScreenRouteOverride,
} from './trainScreenShared.ts'

// ---------------------------------------------------------------------------
// 1. Guangzhou Over-Door Dynamic Route Map LCD (`cabinRouteArtwork`, 1536×224)
// ---------------------------------------------------------------------------

function drawGuangzhouRouteScreen(
  g: CanvasRenderingContext2D,
  w: number,
  h: number,
  opts: TrainScreenOptions,
): void {
  const ctx = resolveScreenContext(opts)
  const sx = w / TRAIN_ROUTE_SCREEN_W
  const sy = h / TRAIN_ROUTE_SCREEN_H
  g.save()
  g.scale(sx, sy)

  const W = TRAIN_ROUTE_SCREEN_W
  const H = TRAIN_ROUTE_SCREEN_H
  const lineHex = ctx.colour
  const borderHex = mixHex(lineHex, '#3b2414', 0.35)
  const cardTopHex = mixHex(lineHex, '#ffffff', 0.14)
  const cardBotHex = mixHex(lineHex, '#000000', 0.08)
  const cardInk = contrastInk(lineHex)
  const lineMeta = chineseLineName(ctx.lineId)

  // Light metallic silver-white backlit LCD background matching Guangzhou DRM photo
  const bgGrad = g.createLinearGradient(0, 0, W, 0)
  bgGrad.addColorStop(0, '#dfe5e9')
  bgGrad.addColorStop(0.25, '#eef2f5')
  bgGrad.addColorStop(0.75, '#e8eef2')
  bgGrad.addColorStop(1, '#dce3e7')
  g.fillStyle = bgGrad
  g.fillRect(0, 0, W, H)

  // Delicate vertical backlit LCD diffuser ribs (very subtle)
  g.fillStyle = 'rgba(130, 148, 162, 0.055)'
  for (let x = 0; x < W; x += 6) g.fillRect(x, 0, 2, H)

  // Subtle top/bottom bezel shadow vignette inside glass
  const topShade = g.createLinearGradient(0, 0, 0, 14)
  topShade.addColorStop(0, 'rgba(20, 28, 36, 0.16)')
  topShade.addColorStop(1, 'rgba(20, 28, 36, 0)')
  g.fillStyle = topShade
  g.fillRect(0, 0, W, 14)

  // --- Left Information Card ---
  const cardX = 12
  const cardY = 8
  const cardW = 312
  const cardH = H - 16
  roundRect(g, cardX, cardY, cardW, cardH, 12)
  g.fillStyle = 'rgba(245, 248, 250, 0.78)'
  g.fill()
  g.strokeStyle = borderHex
  g.lineWidth = 2.4
  g.stroke()

  // Guangzhou Metro logo + bilingual brand name
  const style = cityStyleFor(ctx.city)
  drawMetroMark(g, 92, 39, 44, style.logoColour, ctx.city)
  g.fillStyle = '#181d22'
  g.textAlign = 'left'
  g.textBaseline = 'middle'
  g.font = `700 28px ${CJK}`
  fillTextFit(g, ctx.profile.brandZh, 120, 32, 184)
  g.font = `600 13px ${SANS}`
  fillTextFit(g, ctx.profile.brandEn, 122, 53, 180)

  // Terminals row: From -> To
  g.fillStyle = '#1a1f24'
  g.textAlign = 'center'
  g.font = `700 18px ${CJK}`
  fillTextFit(g, ctx.route.fromZh, 72, 91, 108)
  g.font = `500 10.5px ${SANS}`
  fillTextFit(g, ctx.route.fromEn, 72, 111, 110)

  // Line-coloured directional arrow between terminals
  g.fillStyle = lineHex
  g.beginPath()
  g.moveTo(130, 91)
  g.lineTo(148, 91)
  g.lineTo(148, 83)
  g.lineTo(164, 98)
  g.lineTo(148, 113)
  g.lineTo(148, 105)
  g.lineTo(130, 105)
  g.closePath()
  g.fill()
  g.strokeStyle = borderHex
  g.lineWidth = 1
  g.stroke()

  g.fillStyle = '#1a1f24'
  g.font = `700 18px ${CJK}`
  fillTextFit(g, ctx.route.toZh, 224, 91, 106)
  g.font = `500 10.5px ${SANS}`
  fillTextFit(g, ctx.route.toEn, 224, 111, 108)

  // Vertical line badge tucked along right edge of left card
  const pillX = 286
  const pillY = 66
  const pillW = 36
  const pillH = 74
  roundRect(g, pillX, pillY, pillW, pillH, 10)
  g.fillStyle = lineHex
  g.fill()
  g.strokeStyle = borderHex
  g.lineWidth = 1.6
  g.stroke()
  g.fillStyle = cardInk
  g.textAlign = 'center'
  const vChars = lineMeta.verticalChars
  const vFont = vChars.length > 3 ? 12 : 14
  const vStep = vChars.length > 3 ? 13 : 16
  g.font = `700 ${vFont}px ${CJK}`
  for (let i = 0; i < vChars.length; i++) {
    g.fillText(vChars[i], pillX + pillW / 2, pillY + 14 + i * vStep)
  }
  g.font = `700 9.5px ${SANS}`
  fillTextFit(g, lineMeta.shortEn, pillX + pillW / 2, pillY + pillH - 9, pillW - 4)

  // Bottom Station Highlight Banner inside left card
  const currStop = ctx.route.stops[1]
  const nextX = 20
  const nextY = 136
  const nextW = 262
  const nextH = 70
  const nextGrad = g.createLinearGradient(0, nextY, 0, nextY + nextH)
  nextGrad.addColorStop(0, cardTopHex)
  nextGrad.addColorStop(1, cardBotHex)
  roundRect(g, nextX, nextY, nextW, nextH, 8)
  g.fillStyle = nextGrad
  g.fill()
  g.strokeStyle = borderHex
  g.lineWidth = 2
  g.stroke()

  const bannerZh = ctx.isCurrentStation ? `当前站：${currStop.zh}` : `下一站：${currStop.zh}`
  const bannerEn = ctx.isCurrentStation ? `This station is ${currStop.en}` : `The next station is ${currStop.en}`
  g.fillStyle = cardInk
  g.textAlign = 'center'
  g.font = `700 24px ${CJK}`
  fillTextFit(g, bannerZh, nextX + nextW / 2, currStop.en ? nextY + 25 : nextY + 35, nextW - 16)
  if (currStop.en) {
    g.font = `600 13.5px ${SANS}`
    fillTextFit(g, bannerEn, nextX + nextW / 2, nextY + 52, nextW - 16)
  }

  // --- Center Dynamic Route Strip (left = previous, middle = current, right = next) ---
  const trackY = 98
  const trackH = 12
  const xPrev = 540
  const xCurr = 768
  const xNext = 996
  const hasPrev = ctx.route.stops[0].zh.length > 0
  const hasUpcoming = ctx.route.stops[2].zh.length > 0

  if (hasPrev) {
    const leftGrad = g.createLinearGradient(388, 0, xPrev, 0)
    leftGrad.addColorStop(0, 'rgba(126, 140, 150, 0)')
    leftGrad.addColorStop(0.25, '#7e8c96')
    leftGrad.addColorStop(1, '#6e7c87')
    g.fillStyle = leftGrad
    g.fillRect(388, trackY - trackH / 2, xPrev - 388, trackH)
  }

  const trackStartX = hasPrev ? xPrev : xCurr - 44
  const trackEndX = hasUpcoming ? 1152 : xCurr + 44
  const activeGrad = g.createLinearGradient(trackStartX, 0, trackEndX, 0)
  activeGrad.addColorStop(0, hasPrev ? lineHex : 'rgba(180, 180, 180, 0)')
  activeGrad.addColorStop(0.06, lineHex)
  activeGrad.addColorStop(0.86, lineHex)
  activeGrad.addColorStop(1, 'rgba(180, 180, 180, 0)')
  g.fillStyle = activeGrad
  g.fillRect(trackStartX, trackY - trackH / 2, trackEndX - trackStartX, trackH)

  const railEnd = hasUpcoming ? 1104 : trackEndX - 18
  g.fillStyle = 'rgba(255, 255, 255, 0.25)'
  g.fillRect(trackStartX, trackY - trackH / 2, Math.max(0, railEnd - trackStartX), 2)

  const drawChevron = (cx: number, fill: string) => {
    g.fillStyle = fill
    g.beginPath()
    g.moveTo(cx + 8, trackY)
    g.lineTo(cx - 2, trackY - 4.5)
    g.lineTo(cx - 2, trackY - 2)
    g.lineTo(cx - 8, trackY - 2)
    g.lineTo(cx - 8, trackY + 2)
    g.lineTo(cx - 2, trackY + 2)
    g.lineTo(cx - 2, trackY + 4.5)
    g.closePath()
    g.fill()
  }
  if (hasPrev) drawChevron(462, '#edf3f7')
  const chevrons: number[] = []
  if (hasPrev) chevrons.push(608, 654, 700)
  if (hasUpcoming) chevrons.push(836, 882, 928, 1078)
  for (const ax of chevrons) {
    drawChevron(ax, '#6fe875')
  }

  // Highlight card behind CURRENT station name
  const hiW = 196
  const hiH = 74
  const hiX = xCurr - hiW / 2
  const hiY = 124
  const hiGrad = g.createLinearGradient(0, hiY, 0, hiY + hiH)
  hiGrad.addColorStop(0, cardTopHex)
  hiGrad.addColorStop(1, cardBotHex)
  roundRect(g, hiX, hiY, hiW, hiH, 8)
  g.fillStyle = hiGrad
  g.fill()
  g.strokeStyle = borderHex
  g.lineWidth = 2.2
  g.stroke()

  const stopXs = [xPrev, xCurr, xNext]
  for (let i = 0; i < 3; i++) {
    const st = ctx.route.stops[i]
    if (!st.zh) continue
    const cx = stopXs[i]
    const isCurrent = i === 1

    if (st.interchange) {
      const ix = cx - 28
      const iy = 28
      roundRect(g, ix, iy, 56, 30, 5)
      g.fillStyle = st.interchange.colour
      g.fill()
      g.strokeStyle = 'rgba(0,0,0,0.35)'
      g.lineWidth = 1.2
      g.stroke()
      g.fillStyle = contrastInk(st.interchange.colour)
      g.textAlign = 'center'
      g.font = `700 13px ${CJK}`
      g.fillText(`${st.interchange.line}号线`, cx, iy + 11)
      g.font = `600 9px ${SANS}`
      g.fillText(`Line ${st.interchange.line}`, cx, iy + 23)
      g.strokeStyle = st.interchange.colour
      g.lineWidth = 2.5
      g.beginPath()
      g.moveTo(cx, iy + 30)
      g.lineTo(cx, trackY - 14)
      g.stroke()
    }

    const capW = 68
    const capH = 28
    roundRect(g, cx - capW / 2, trackY - capH / 2, capW, capH, 14)
    g.fillStyle = '#ffffff'
    g.fill()
    g.strokeStyle = isCurrent ? borderHex : '#46525c'
    g.lineWidth = isCurrent ? 2.4 : 1.6
    g.stroke()
    g.strokeStyle = '#46525c'
    g.lineWidth = 1.3
    g.beginPath()
    g.moveTo(cx - 2, trackY - capH / 2 + 2)
    g.lineTo(cx - 2, trackY + capH / 2 - 2)
    g.stroke()

    g.fillStyle = '#14191e'
    g.textAlign = 'center'
    g.textBaseline = 'middle'
    g.font = `700 14px ${SANS}`
    fillTextFit(g, lineMeta.badgeNum, cx - 18, trackY + 1, 26)
    g.font = `700 14px ${SANS}`
    fillTextFit(g, st.code, cx + 16, trackY + 1, 28)

    g.fillStyle = isCurrent ? cardInk : '#1a2026'
    g.font = `700 32px ${CJK}`
    fillTextFit(g, st.zh, cx, 148, isCurrent ? hiW - 14 : 210)
    g.font = `600 17px ${SANS}`
    fillTextFit(g, st.en, cx, 181, isCurrent ? hiW - 14 : 228)
  }

  // --- Top-Right Door Number Badge ---
  const doorX = W - 122
  const doorY = 12
  const doorW = 108
  const doorH = 38
  roundRect(g, doorX, doorY, doorW, doorH, 5)
  g.fillStyle = mixHex(lineHex, '#543018', 0.22)
  g.fill()
  g.strokeStyle = borderHex
  g.lineWidth = 1.4
  g.stroke()
  g.fillStyle = '#ffffff'
  g.textAlign = 'left'
  g.font = `700 12px ${CJK}`
  g.fillText('门编号', doorX + 10, doorY + 13)
  g.font = `600 11px ${SANS}`
  g.fillText('Door', doorX + 12, doorY + 28)
  g.textAlign = 'right'
  g.font = `700 26px ${SANS}`
  g.fillText(String(ctx.doorNumber), doorX + doorW - 10, doorY + 21)

  // --- Right Door-Opening Side Indicator ---
  const indCx = W - 156
  const iconY = 72
  const iconW = 84
  const iconH = 54
  g.fillStyle = '#253494'
  roundRect(g, indCx - iconW / 2, iconY, iconW, iconH, 4)
  g.fill()
  g.fillStyle = '#e7edf2'
  g.fillRect(indCx - iconW / 2 + 6, iconY + 6, 33, 30)
  g.fillRect(indCx + 3, iconY + 6, 33, 30)
  g.strokeStyle = '#ffffff'
  g.lineWidth = 1.5
  g.strokeRect(indCx - iconW / 2 + 3, iconY + 3, iconW - 6, iconH - 6)
  const prR = 21
  const prCy = iconY + iconH / 2
  g.strokeStyle = '#ffffff'
  g.lineWidth = 7
  g.beginPath()
  g.arc(indCx, prCy, prR, 0, Math.PI * 2)
  g.stroke()
  g.strokeStyle = '#d92626'
  g.lineWidth = 4.5
  g.beginPath()
  g.arc(indCx, prCy, prR, 0, Math.PI * 2)
  g.stroke()
  g.beginPath()
  g.moveTo(indCx - prR * 0.7, prCy - prR * 0.7)
  g.lineTo(indCx + prR * 0.7, prCy + prR * 0.7)
  g.stroke()

  g.fillStyle = '#161b20'
  g.textAlign = 'center'
  g.font = `700 24px ${CJK}`
  g.fillText('对侧开门', indCx, 152)
  g.font = `600 12.5px ${SANS}`
  fillTextFit(g, 'Doors open at the other side', indCx, 177, 224)

  g.restore()
}

// ---------------------------------------------------------------------------
// 2. Guangzhou Sidewall Pillar PIS LCD TV (`cabinTvArtwork`, 640×384)
// ---------------------------------------------------------------------------

function drawGuangzhouTvScreen(
  g: CanvasRenderingContext2D,
  w: number,
  h: number,
  opts: TrainScreenOptions,
): void {
  const ctx = resolveScreenContext(opts)
  const sx = w / TRAIN_TV_SCREEN_W
  const sy = h / TRAIN_TV_SCREEN_H
  g.save()
  g.scale(sx, sy)

  const W = TRAIN_TV_SCREEN_W
  const H = TRAIN_TV_SCREEN_H
  const cyan = '#12c5ec'
  const sidebarX = 466
  const tickerY = 328

  g.fillStyle = cyan
  g.fillRect(0, 0, W, H)

  g.fillStyle = '#0d1015'
  g.fillRect(0, 0, sidebarX, tickerY)
  drawTunnelPromoFrame(g, 0, 30, sidebarX, 256)

  g.fillStyle = '#f2f7fa'
  g.textAlign = 'center'
  g.textBaseline = 'middle'
  g.font = `700 15.5px ${CJK}`
  fillTextFit(g, ctx.profile.promoSubtitle, sidebarX / 2, 307, sidebarX - 24)

  const cardX = sidebarX + 5
  const cardW = W - cardX - 5
  const drawCard = (y: number, ch: number) => {
    roundRect(g, cardX, y, cardW, ch, 5)
    g.fillStyle = '#f3f7fa'
    g.fill()
  }

  drawCard(4, 39)
  const style = cityStyleFor(ctx.city)
  drawMetroMark(g, cardX + 36, 23.5, 29, style.logoColour, ctx.city)
  g.fillStyle = '#151a1f'
  g.textAlign = 'left'
  g.font = `700 18px ${CJK}`
  fillTextFit(g, ctx.profile.brandZh, cardX + 57, 18, cardW - 64)
  g.font = `600 9.5px ${SANS}`
  fillTextFit(g, ctx.profile.brandEn, cardX + 58, 33, cardW - 64)

  drawCard(48, 102)
  const toZh = ctx.route.tvToZh ?? ctx.route.toZh
  const toEn = ctx.route.tvToEn ?? ctx.route.toEn
  g.fillStyle = '#14191e'
  g.textAlign = 'center'
  g.font = `700 19px ${CJK}`
  g.fillText('开往', cardX + cardW / 2, 66)
  g.font = `600 12.5px ${SANS}`
  g.fillText('Towards', cardX + cardW / 2, 87)
  g.font = `700 23px ${CJK}`
  fillTextFit(g, toZh, cardX + cardW / 2, 114, cardW - 14)
  g.font = `600 13px ${SANS}`
  fillTextFit(g, toEn, cardX + cardW / 2, 136, cardW - 14)

  drawCard(155, 104)
  const nextZh = ctx.route.tvNextZh ?? ctx.route.stops[1].zh
  const nextEn = ctx.route.tvNextEn ?? ctx.route.stops[1].en
  g.fillStyle = '#14191e'
  g.font = `700 19px ${CJK}`
  g.fillText('下一站', cardX + cardW / 2, 174)
  g.font = `600 12.5px ${SANS}`
  g.fillText('Next', cardX + cardW / 2, 195)
  g.font = `700 23px ${CJK}`
  fillTextFit(g, nextZh, cardX + cardW / 2, 223, cardW - 14)
  g.font = `600 13px ${SANS}`
  fillTextFit(g, nextEn, cardX + cardW / 2, 245, cardW - 14)

  drawCard(264, 59)
  g.fillStyle = '#14191e'
  g.font = `600 14.5px ${CJK}`
  fillTextFit(g, ctx.dateText, cardX + cardW / 2, 283, cardW - 12)
  g.font = `600 16px ${SANS}`
  g.fillText(ctx.timeText, cardX + cardW / 2, 307)

  const tickGrad = g.createLinearGradient(0, tickerY, 0, H)
  tickGrad.addColorStop(0, '#17c9ef')
  tickGrad.addColorStop(1, '#0db8e0')
  g.fillStyle = tickGrad
  g.fillRect(0, tickerY, W, H - tickerY)

  g.fillStyle = '#ffffff'
  g.textAlign = 'left'
  g.font = `700 25px ${CJK}`
  fillTextFit(g, ctx.profile.tickerText, 12, tickerY + (H - tickerY) / 2 + 1, W - 24)

  g.strokeStyle = '#090c10'
  g.lineWidth = 2
  g.strokeRect(1, 1, W - 2, H - 2)

  g.restore()
}

// ---------------------------------------------------------------------------
// 3. Guangzhou Gangway Overhead LED/LCD Display (`cabinGangwayArtwork`, 1024×200)
// ---------------------------------------------------------------------------

function drawGuangzhouGangwayScreen(
  g: CanvasRenderingContext2D,
  w: number,
  h: number,
  opts: TrainScreenOptions,
): void {
  const ctx = resolveScreenContext(opts)
  const sx = w / TRAIN_GANGWAY_SCREEN_W
  const sy = h / TRAIN_GANGWAY_SCREEN_H
  g.save()
  g.scale(sx, sy)

  const W = TRAIN_GANGWAY_SCREEN_W
  const H = TRAIN_GANGWAY_SCREEN_H
  const lineMeta = chineseLineName(ctx.lineId)
  const nextZh = ctx.route.gangwayNextZh ?? ctx.route.stops[1].zh
  const nextEn = ctx.route.gangwayNextEn ?? ctx.route.stops[1].en

  const bg = g.createLinearGradient(0, 0, 0, H)
  bg.addColorStop(0, '#14181e')
  bg.addColorStop(0.22, '#0a0c10')
  bg.addColorStop(0.82, '#0b0d11')
  bg.addColorStop(1, '#14171c')
  g.fillStyle = bg
  g.fillRect(0, 0, W, H)

  const gloss = g.createLinearGradient(0, 0, 0, H * 0.55)
  gloss.addColorStop(0, 'rgba(255,255,255,0.08)')
  gloss.addColorStop(0.45, 'rgba(255,255,255,0.025)')
  gloss.addColorStop(1, 'rgba(255,255,255,0)')
  g.fillStyle = gloss
  g.fillRect(0, 0, W, H * 0.55)

  const style = cityStyleFor(ctx.city)
  drawMetroMark(g, 60, 42, 34, style.logoColour, ctx.city)
  g.fillStyle = '#f2f5f8'
  g.textAlign = 'left'
  g.textBaseline = 'middle'
  g.font = `700 21px ${CJK}`
  fillTextFit(g, ctx.profile.brandZh, 84, 34, 148)
  g.font = `600 10.5px ${SANS}`
  fillTextFit(g, ctx.profile.brandEn, 85, 53, 148)

  const ringCx = 104
  const ringCy = 128
  const glowHex = relativeLuminance(ctx.colour) < 0.12
    ? mixHex(ctx.colour, '#4cf0b8', 0.55)
    : mixHex(ctx.colour, '#3cf0b2', 0.25)

  const halo = g.createRadialGradient(ringCx, ringCy, 14, ringCx, ringCy, 54)
  halo.addColorStop(0, 'rgba(54, 232, 174, 0.22)')
  halo.addColorStop(1, 'rgba(54, 232, 174, 0)')
  g.fillStyle = halo
  g.beginPath()
  g.arc(ringCx, ringCy, 54, 0, Math.PI * 2)
  g.fill()

  g.strokeStyle = glowHex
  g.lineWidth = 4.5
  for (let s = 0; s < 4; s++) {
    const a0 = (s * Math.PI) / 2 + 0.16
    const a1 = a0 + Math.PI / 2 - 0.32
    g.beginPath()
    g.arc(ringCx, ringCy, 44, a0, a1)
    g.stroke()
  }
  g.strokeStyle = '#9cfbe0'
  g.lineWidth = 2.5
  g.beginPath()
  g.arc(ringCx, ringCy, 35, 0, Math.PI * 2)
  g.stroke()

  g.fillStyle = '#a8ffe6'
  g.textAlign = 'center'
  g.textBaseline = 'middle'
  g.font = `700 ${lineMeta.badgeNum.length > 2 ? 26 : 40}px ${SANS}`
  fillTextFit(g, lineMeta.badgeNum, ringCx, ringCy + 2, 58)

  const textCx = 534
  g.save()
  g.shadowColor = 'rgba(255, 198, 24, 0.55)'
  g.shadowBlur = 10
  g.fillStyle = '#ffd22e'
  g.textAlign = 'center'
  g.textBaseline = 'middle'
  g.font = `700 50px ${CJK}`
  fillTextFit(g, `下一站 ： ${nextZh}`, textCx, nextEn ? 88 : 104, 560)
  if (nextEn) {
    g.shadowBlur = 6
    g.fillStyle = '#f6c724'
    g.font = `600 25px ${SANS}`
    fillTextFit(g, `Next station : ${nextEn}`, textCx, 144, 560)
  }
  g.restore()

  const boxX = 786
  const boxY = 30
  const boxW = 166
  const boxH = 50
  g.strokeStyle = '#36d49b'
  g.lineWidth = 3
  g.strokeRect(boxX, boxY, boxW, boxH)
  g.strokeStyle = 'rgba(180, 255, 228, 0.7)'
  g.lineWidth = 1.2
  g.strokeRect(boxX + 3, boxY + 3, boxW - 6, boxH - 6)
  const divX = boxX + 82
  g.strokeStyle = '#36d49b'
  g.lineWidth = 2.4
  g.beginPath()
  g.moveTo(divX, boxY)
  g.lineTo(divX, boxY + boxH)
  g.stroke()

  g.fillStyle = '#ffd22e'
  g.textAlign = 'center'
  g.font = `700 17px ${CJK}`
  g.fillText('车厢', boxX + 41, boxY + 18)
  g.font = `600 14px ${SANS}`
  g.fillText('Car', boxX + 41, boxY + 37)
  g.font = `700 30px ${SANS}`
  g.fillText(String(ctx.carNumber), divX + (boxW - 82) / 2, boxY + 26)

  g.restore()
}

// ---------------------------------------------------------------------------
// 12-City Dispatch Registry (Every CityStyle Has Dedicated Bespoke Painters)
// ---------------------------------------------------------------------------

const ROUTE_PAINTERS: Readonly<Record<CityStyle, ScreenPainter>> = {
  guangzhou: drawGuangzhouRouteScreen,
  ...(CITY_ROUTE_PAINTERS as Record<Exclude<CityStyle, 'guangzhou'>, ScreenPainter>),
}

const TV_PAINTERS: Readonly<Record<CityStyle, ScreenPainter>> = {
  guangzhou: drawGuangzhouTvScreen,
  ...(CITY_TV_PAINTERS as Record<Exclude<CityStyle, 'guangzhou'>, ScreenPainter>),
}

const GANGWAY_PAINTERS: Readonly<Record<CityStyle, ScreenPainter>> = {
  guangzhou: drawGuangzhouGangwayScreen,
  ...(CITY_GANGWAY_PAINTERS as Record<Exclude<CityStyle, 'guangzhou'>, ScreenPainter>),
}

export function drawTrainRouteScreen(
  g: CanvasRenderingContext2D,
  width: number,
  height: number,
  opts: TrainScreenOptions = {},
): void {
  const city = normalizeCityStyle(opts.city)
  const painter = ROUTE_PAINTERS[city] ?? drawGuangzhouRouteScreen
  painter(g, width, height, { ...opts, city })
}

export function drawTrainTvScreen(
  g: CanvasRenderingContext2D,
  width: number,
  height: number,
  opts: TrainScreenOptions = {},
): void {
  const city = normalizeCityStyle(opts.city)
  const painter = TV_PAINTERS[city] ?? drawGuangzhouTvScreen
  painter(g, width, height, { ...opts, city })
}

export function drawTrainGangwayScreen(
  g: CanvasRenderingContext2D,
  width: number,
  height: number,
  opts: TrainScreenOptions = {},
): void {
  const city = normalizeCityStyle(opts.city)
  const painter = GANGWAY_PAINTERS[city] ?? drawGuangzhouGangwayScreen
  painter(g, width, height, { ...opts, city })
}

// ---------------------------------------------------------------------------
// 4. Framed Vertical City Metro Network Map (`cabinNetworkMap`, 448×560)
// ---------------------------------------------------------------------------

function imageSize(img: CanvasImageSource | null | undefined): { width: number; height: number } | null {
  if (!img) return null
  const anyImg = img as { naturalWidth?: number; naturalHeight?: number; width?: number; height?: number }
  const width = Number(anyImg.naturalWidth || anyImg.width || 0)
  const height = Number(anyImg.naturalHeight || anyImg.height || 0)
  return width > 0 && height > 0 ? { width, height } : null
}

function drawFallbackSchematic(
  g: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  colours: readonly string[],
): void {
  g.save()
  g.beginPath()
  g.rect(x, y, w, h)
  g.clip()
  g.fillStyle = '#ffffff'
  g.fillRect(x, y, w, h)

  const lines: ReadonlyArray<ReadonlyArray<[number, number]>> = [
    [[0.12, 0.20], [0.35, 0.36], [0.58, 0.36], [0.85, 0.18]],
    [[0.46, 0.08], [0.46, 0.36], [0.46, 0.68], [0.52, 0.92]],
    [[0.14, 0.56], [0.46, 0.56], [0.68, 0.48], [0.88, 0.48]],
    [[0.22, 0.86], [0.38, 0.66], [0.68, 0.66], [0.86, 0.82]],
    [[0.26, 0.12], [0.34, 0.48], [0.64, 0.54], [0.76, 0.90]],
    [[0.10, 0.38], [0.30, 0.38], [0.58, 0.72], [0.86, 0.68]],
  ]
  g.lineCap = 'round'
  g.lineJoin = 'round'
  for (let i = 0; i < lines.length; i++) {
    const pts = lines[i]
    g.strokeStyle = colours[i % colours.length] ?? '#00679e'
    g.lineWidth = 4.5
    g.beginPath()
    pts.forEach(([px, py], idx) => {
      const sx = x + px * w
      const sy = y + py * h
      if (idx === 0) g.moveTo(sx, sy)
      else g.lineTo(sx, sy)
    })
    g.stroke()
    for (const [px, py] of pts) {
      g.fillStyle = '#ffffff'
      g.beginPath()
      g.arc(x + px * w, y + py * h, 4.2, 0, Math.PI * 2)
      g.fill()
      g.strokeStyle = '#24303a'
      g.lineWidth = 1.4
      g.stroke()
    }
  }
  g.restore()
}

export function drawTrainNetworkMap(
  g: CanvasRenderingContext2D,
  width: number,
  height: number,
  opts: TrainScreenOptions = {},
): void {
  const ctx = resolveScreenContext(opts)
  const style = cityStyleFor(ctx.city)
  const sx = width / TRAIN_MAP_SCREEN_W
  const sy = height / TRAIN_MAP_SCREEN_H
  g.save()
  g.scale(sx, sy)

  const W = TRAIN_MAP_SCREEN_W
  const H = TRAIN_MAP_SCREEN_H

  g.fillStyle = '#f7f9fa'
  g.fillRect(0, 0, W, H)

  const hdrH = 66
  g.fillStyle = '#e8edf1'
  g.fillRect(0, 0, W, hdrH)
  g.fillStyle = '#c8d2da'
  g.fillRect(0, hdrH - 2, W, 2)

  drawMetroMark(g, 34, 33, 30, style.logoColour, ctx.city)

  g.fillStyle = '#182026'
  g.textAlign = 'center'
  g.textBaseline = 'middle'
  g.font = `700 22px ${CJK}`
  fillTextFit(g, `${ctx.profile.brandZh}线网示意图`, W / 2 + 8, 25, W - 110)
  g.fillStyle = '#475562'
  g.font = `600 11px ${SANS}`
  fillTextFit(g, `Schematic of ${ctx.profile.brandEn} Network`, W / 2 + 8, 48, W - 110)

  roundRect(g, W - 36, 18, 22, 30, 5)
  g.fillStyle = '#1b8f4c'
  g.fill()
  g.fillStyle = '#ffffff'
  g.font = `700 11px ${SANS}`
  g.fillText('M', W - 25, 33)

  const mapX = 12
  const mapY = hdrH + 10
  const mapW = W - 24
  const mapH = H - hdrH - 86
  g.fillStyle = '#ffffff'
  g.fillRect(mapX, mapY, mapW, mapH)

  const lineEntries = Object.entries(style.lineColours).filter(([k]) => /^\d+$/.test(k)).slice(0, 12)
  const imgDims = imageSize(opts.lineMapImage)
  if (opts.lineMapImage && imgDims) {
    const scale = Math.min((mapW - 8) / imgDims.width, (mapH - 8) / imgDims.height)
    const dw = imgDims.width * scale
    const dh = imgDims.height * scale
    g.drawImage(
      opts.lineMapImage,
      mapX + (mapW - dw) / 2,
      mapY + (mapH - dh) / 2,
      dw,
      dh,
    )
  } else {
    drawFallbackSchematic(
      g,
      mapX + 4,
      mapY + 4,
      mapW - 8,
      mapH - 8,
      lineEntries.map(([, c]) => c),
    )
  }

  g.strokeStyle = '#d3dce3'
  g.lineWidth = 1.5
  g.strokeRect(mapX, mapY, mapW, mapH)

  const legY = H - 64
  g.fillStyle = '#eef2f5'
  g.fillRect(10, legY, W - 20, 54)
  g.strokeStyle = '#d3dce3'
  g.lineWidth = 1
  g.strokeRect(10, legY, W - 20, 54)

  const cols = 4
  const cellW = (W - 32) / cols
  const shown = lineEntries.slice(0, 8)
  for (let i = 0; i < shown.length; i++) {
    const [id, hex] = shown[i]
    const col = i % cols
    const row = Math.floor(i / cols)
    const lx = 18 + col * cellW
    const ly = legY + 14 + row * 24
    roundRect(g, lx, ly - 5, 18, 10, 3)
    g.fillStyle = hex
    g.fill()
    g.fillStyle = '#252f38'
    g.textAlign = 'left'
    g.font = `600 11px ${CJK}`
    fillTextFit(g, `${id}号线`, lx + 23, ly + 1, cellW - 26)
  }

  g.restore()
}
