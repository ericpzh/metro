// Per-city bespoke in-train LCD / LED screen painters authored from
// `.preview/wiki-train-ref/images/<city>/` reference photographs.
//
// Covers the 11 cities alongside Guangzhou (which lives in `trainScreenArt.ts`):
//   shenzhen, shanghai, beijing, chengdu, chongqing, wuhan,
//   nanjing, tianjin, hangzhou, xian, zhengzhou
//
// Every city's over-door route LCD preserves the `[prev | current | next]`
// directional strip invariant and live station override / studio fallback flow.

import { drawMetroMark } from './cityBranding.ts'
import { cityStyleFor, type CityStyle } from '../sim/cityStyles.ts'
import {
  CJK,
  SANS,
  TRAIN_GANGWAY_SCREEN_H,
  TRAIN_GANGWAY_SCREEN_W,
  TRAIN_ROUTE_SCREEN_H,
  TRAIN_ROUTE_SCREEN_W,
  TRAIN_TV_SCREEN_H,
  TRAIN_TV_SCREEN_W,
  chineseLineName,
  contrastInk,
  drawDoorIndicatorIcon,
  drawDotMatrixGrid,
  drawInterchangeBadge,
  drawRightChevron,
  drawTunnelPromoFrame,
  fillTextFit,
  hexAlpha,
  mixHex,
  resolveScreenContext,
  roundRect,
  type ResolvedScreenContext,
  type ScreenPainter,
  type TrainScreenOptions,
} from './trainScreenShared.ts'

// ---------------------------------------------------------------------------
// Internal Layout Helpers Shared Across Per-City Painters
// ---------------------------------------------------------------------------

function routeLabels(ctx: ResolvedScreenContext): {
  zh: string
  en: string
  curr: ResolvedScreenContext['route']['stops'][1]
  nextZh: string
  nextEn: string
} {
  const curr = ctx.route.stops[1]
  return {
    zh: ctx.isCurrentStation ? '当前站' : '下一站',
    en: ctx.isCurrentStation ? 'This Station' : 'Next Station',
    curr,
    nextZh: ctx.route.tvNextZh ?? curr.zh,
    nextEn: ctx.route.tvNextEn ?? curr.en,
  }
}

function drawStandardLedGangway(
  g: CanvasRenderingContext2D,
  w: number,
  h: number,
  opts: TrainScreenOptions,
  cfg: {
    ledColor: string
    glowColor: string
    subColor?: string
    arrowColor?: string
    showLogo?: boolean
    showCarBox?: boolean
    linePill?: boolean
    dotPitch?: number
  },
): void {
  const ctx = resolveScreenContext(opts)
  const style = cityStyleFor(ctx.city)
  const lineMeta = chineseLineName(ctx.lineId)
  const nextZh = ctx.route.gangwayNextZh ?? ctx.route.stops[1].zh
  const nextEn = ctx.route.gangwayNextEn ?? ctx.route.stops[1].en
  const W = TRAIN_GANGWAY_SCREEN_W
  const H = TRAIN_GANGWAY_SCREEN_H

  g.save()
  g.scale(w / W, h / H)

  // Deep smoked-black LED housing
  const bg = g.createLinearGradient(0, 0, 0, H)
  bg.addColorStop(0, '#12151a')
  bg.addColorStop(0.2, '#080a0d')
  bg.addColorStop(0.85, '#090b0f')
  bg.addColorStop(1, '#14171d')
  g.fillStyle = bg
  g.fillRect(0, 0, W, H)

  // Subtle metallic bevel frame
  g.strokeStyle = '#252c36'
  g.lineWidth = 4
  g.strokeRect(2, 2, W - 4, H - 4)

  // Optional left green/colored dot-matrix arrow (Shanghai signature)
  let textLeft = 56
  if (cfg.arrowColor) {
    g.save()
    g.shadowColor = cfg.arrowColor
    g.shadowBlur = 12
    g.fillStyle = cfg.arrowColor
    g.beginPath()
    g.moveTo(64, 52)
    g.lineTo(86, 52)
    g.lineTo(86, 118)
    g.lineTo(106, 118)
    g.lineTo(75, 156)
    g.lineTo(44, 118)
    g.lineTo(64, 118)
    g.closePath()
    g.fill()
    g.restore()
    textLeft = 148
  } else if (cfg.showLogo) {
    const logoSize = (ctx.city === 'chengdu' || ctx.city === 'chongqing') ? 54 : 44
    drawMetroMark(g, 64, 70, logoSize, style.logoColour, ctx.city)
    if (cfg.linePill) {
      roundRect(g, 32, 116, 66, 36, 7)
      g.fillStyle = ctx.colour
      g.fill()
      g.fillStyle = contrastInk(ctx.colour)
      g.textAlign = 'center'
      g.textBaseline = 'middle'
      g.font = `700 20px ${SANS}`
      fillTextFit(g, lineMeta.badgeNum, 65, 134, 56)
    }
    textLeft = 132
  }

  const textRight = cfg.showCarBox ? W - 168 : W - 40
  const textCx = (textLeft + textRight) / 2
  const textMaxW = textRight - textLeft - 24

  g.save()
  g.shadowColor = cfg.glowColor
  g.shadowBlur = 12
  g.fillStyle = cfg.ledColor
  g.textAlign = 'center'
  g.textBaseline = 'middle'
  g.font = `700 58px ${CJK}`
  fillTextFit(g, `下一站：${nextZh}`, textCx, nextEn ? 78 : 102, textMaxW)
  if (nextEn) {
    g.shadowBlur = 7
    g.fillStyle = cfg.subColor ?? cfg.ledColor
    g.font = `600 30px ${SANS}`
    fillTextFit(g, `Next: ${nextEn}`, textCx, 142, textMaxW)
  }
  g.restore()

  if (cfg.showCarBox) {
    const bx = W - 150
    const by = 48
    const bw = 118
    const bh = 104
    roundRect(g, bx, by, bw, bh, 8)
    g.fillStyle = 'rgba(255,255,255,0.06)'
    g.fill()
    g.strokeStyle = cfg.ledColor
    g.lineWidth = 2.4
    g.stroke()
    g.fillStyle = cfg.ledColor
    g.textAlign = 'center'
    g.textBaseline = 'middle'
    g.font = `700 18px ${CJK}`
    g.fillText('车厢 Car', bx + bw / 2, by + 26)
    g.font = `700 44px ${SANS}`
    g.fillText(String(ctx.carNumber), bx + bw / 2, by + 72)
  }

  // Authentic LED dot-matrix mesh
  drawDotMatrixGrid(g, 8, 8, W - 16, H - 16, cfg.dotPitch ?? 6)

  // Smooth overhead glass reflection
  const gloss = g.createLinearGradient(0, 0, 0, H * 0.45)
  gloss.addColorStop(0, 'rgba(255,255,255,0.08)')
  gloss.addColorStop(1, 'rgba(255,255,255,0)')
  g.fillStyle = gloss
  g.fillRect(0, 0, W, H * 0.45)

  g.restore()
}

// ---------------------------------------------------------------------------
// 1. SHENZHEN METRO (`shenzhen`)
// Ref: Line 12 / Line 14 PIDS bar LCD (silver-grey top bar, left boxed
// Next/Transfer panel, right thick line bar with circular `+` nodes)
// ---------------------------------------------------------------------------

function drawShenzhenRouteScreen(
  g: CanvasRenderingContext2D,
  w: number,
  h: number,
  opts: TrainScreenOptions,
): void {
  const ctx = resolveScreenContext(opts)
  const style = cityStyleFor(ctx.city)
  const lineMeta = chineseLineName(ctx.lineId)
  const lbl = routeLabels(ctx)
  const W = TRAIN_ROUTE_SCREEN_W
  const H = TRAIN_ROUTE_SCREEN_H

  g.save()
  g.scale(w / W, h / H)

  // Brushed light-silver metallic LCD background (matches SZ L12/L14 photo)
  const bg = g.createLinearGradient(0, 0, W, H)
  bg.addColorStop(0, '#dde4e8')
  bg.addColorStop(0.5, '#eef3f6')
  bg.addColorStop(1, '#d9e1e6')
  g.fillStyle = bg
  g.fillRect(0, 0, W, H)

  // --- Top Header Strip ---
  const hdrH = 48
  g.fillStyle = '#cdd6dc'
  g.fillRect(0, 0, W, hdrH)

  // Far-left Shenzhen Metro logo + bilingual brand
  drawMetroMark(g, 42, 24, 30, style.logoColour, ctx.city)
  g.fillStyle = '#19232c'
  g.textAlign = 'left'
  g.textBaseline = 'middle'
  g.font = `700 22px ${CJK}`
  fillTextFit(g, ctx.profile.brandZh, 66, 17, 130)
  g.font = `600 10px ${SANS}`
  fillTextFit(g, ctx.profile.brandEn, 66, 36, 135)

  // Solid line-colored rectangular badge (`12号线 Line 12`)
  const badgeX = 216
  roundRect(g, badgeX, 6, 224, 36, 3)
  g.fillStyle = ctx.colour
  g.fill()
  g.fillStyle = contrastInk(ctx.colour)
  g.textAlign = 'center'
  g.font = `700 22px ${CJK}`
  fillTextFit(g, `${lineMeta.shortZh}  ${lineMeta.shortEn}`, badgeX + 112, 25, 210)

  // Top-right dark steel-slate Terminus bar (`终点站 Terminus  <To>`)
  const termX = 918
  g.fillStyle = '#384654'
  g.fillRect(termX, 0, W - termX, hdrH)
  g.fillStyle = '#ffffff'
  g.textAlign = 'left'
  g.font = `700 22px ${CJK}`
  g.fillText('终点站', termX + 20, 24)
  g.fillStyle = '#bfd0de'
  g.font = `600 14px ${SANS}`
  g.fillText('Terminus', termX + 96, 25)
  g.fillStyle = '#ffffff'
  g.font = `700 24px ${CJK}`
  fillTextFit(g, ctx.route.toZh, termX + 186, 20, 220)
  if (ctx.route.toEn) {
    g.fillStyle = '#d3e1ec'
    g.font = `600 12px ${SANS}`
    fillTextFit(g, ctx.route.toEn, termX + 186, 38, 220)
  }

  // --- Left Boxed Station & Transfer Card (matches SZ L12/L14 left pane) ---
  const leftW = 556
  g.fillStyle = 'rgba(246, 249, 251, 0.84)'
  g.fillRect(10, hdrH + 8, leftW - 14, H - hdrH - 16)
  g.strokeStyle = '#6c7c8a'
  g.lineWidth = 2
  g.strokeRect(10, hdrH + 8, leftW - 14, H - hdrH - 16)

  // Transfer row at top of left box
  const currXfer = lbl.curr.interchange
  g.fillStyle = '#202b35'
  g.textAlign = 'left'
  g.font = `700 22px ${CJK}`
  g.fillText(currXfer ? '可换乘' : '开往', 30, 84)
  g.fillStyle = '#4e5d6a'
  g.font = `600 14px ${SANS}`
  g.fillText(currXfer ? 'Transfer to' : 'Towards', 110, 85)
  if (currXfer) {
    roundRect(g, 212, 65, 96, 36, 4)
    g.fillStyle = currXfer.colour
    g.fill()
    g.fillStyle = contrastInk(currXfer.colour)
    g.textAlign = 'center'
    g.font = `700 18px ${CJK}`
    fillTextFit(g, `${currXfer.line}号线`, 260, 83, 86)
  } else {
    g.fillStyle = '#1b242d'
    g.font = `700 20px ${CJK}`
    fillTextFit(g, ctx.route.toZh, 202, 84, 330)
  }

  // Huge bold Next/Current station row
  g.fillStyle = '#11181f'
  g.textAlign = 'left'
  g.font = `700 34px ${CJK}`
  g.fillText(lbl.zh, 30, 146)
  g.font = `700 16px ${SANS}`
  g.fillText(lbl.en, 32, 182)

  g.textAlign = 'center'
  g.font = `700 42px ${CJK}`
  fillTextFit(g, lbl.curr.zh, 366, 144, 340)
  if (lbl.curr.en) {
    g.font = `700 18px ${SANS}`
    fillTextFit(g, lbl.curr.en, 366, 182, 340)
  }

  // --- Right Zoomed Route Strip (`[prev | current | next]`) ---
  const trackY = 148
  const xPrev = 744
  const xCurr = 1044
  const xNext = 1344
  const hasPrev = ctx.route.stops[0].zh.length > 0
  const hasNext = ctx.route.stops[2].zh.length > 0

  // Thick Shenzhen signature track bar
  if (hasPrev) {
    g.fillStyle = '#8b98a4'
    g.fillRect(606, trackY - 7, xPrev - 606, 14)
  }
  const activeStart = hasPrev ? xPrev : xCurr - 70
  const activeEnd = hasNext ? W - 40 : xCurr + 70
  g.fillStyle = ctx.colour
  g.fillRect(activeStart, trackY - 7, activeEnd - activeStart, 14)

  // Directional chevrons between stations (left -> right)
  if (hasPrev) {
    for (const cx of [864, 894, 924]) drawRightChevron(g, cx, trackY, 10, '#f4d03f')
  }
  if (hasNext) {
    for (const cx of [1164, 1194, 1224]) drawRightChevron(g, cx, trackY, 10, '#f4d03f')
  }

  const stopXs = [xPrev, xCurr, xNext]
  for (let i = 0; i < 3; i++) {
    const st = ctx.route.stops[i]
    if (!st.zh) continue
    const cx = stopXs[i]
    const isPrev = i === 0
    const isCurr = i === 1

    // Station label above node (matches Shenzhen L12/L14 reference)
    g.textAlign = 'center'
    g.textBaseline = 'middle'
    g.fillStyle = isPrev ? '#6c7985' : '#101820'
    g.font = `700 ${isCurr ? 30 : 24}px ${CJK}`
    fillTextFit(g, st.zh, cx, 84, 240)
    if (st.en) {
      g.fillStyle = isPrev ? '#7c8894' : '#2a3642'
      g.font = `600 ${isCurr ? 14 : 12.5}px ${SANS}`
      fillTextFit(g, st.en, cx, 110, 250)
    }

    // Large circular/capsule Shenzhen node with cross marker
    const pillW = isCurr ? 66 : 46
    const pillH = isCurr ? 34 : 28
    roundRect(g, cx - pillW / 2, trackY - pillH / 2, pillW, pillH, pillH / 2)
    g.fillStyle = isPrev ? '#a8b3bc' : (isCurr ? '#f6d43c' : '#179b47')
    g.fill()
    g.strokeStyle = isCurr ? '#182430' : '#4a5866'
    g.lineWidth = isCurr ? 3 : 2
    g.stroke()

    // Iconic inner horizontal/vertical cross accent on interchange/current nodes
    g.strokeStyle = isCurr ? '#182430' : 'rgba(255,255,255,0.85)'
    g.lineWidth = 2
    g.beginPath()
    g.moveTo(cx - 10, trackY)
    g.lineTo(cx + 10, trackY)
    g.moveTo(cx, trackY - 7)
    g.lineTo(cx, trackY + 7)
    g.stroke()

    if (st.interchange) {
      drawInterchangeBadge(g, cx, 192, st.interchange.line, st.interchange.colour, 'square')
    }
  }

  g.restore()
}

function drawShenzhenTvScreen(
  g: CanvasRenderingContext2D,
  w: number,
  h: number,
  opts: TrainScreenOptions,
): void {
  const ctx = resolveScreenContext(opts)
  const lineMeta = chineseLineName(ctx.lineId)
  const lbl = routeLabels(ctx)
  const W = TRAIN_TV_SCREEN_W
  const H = TRAIN_TV_SCREEN_H

  g.save()
  g.scale(w / W, h / H)

  const sidebarX = 458
  const tickerY = 330
  g.fillStyle = '#1f2d38'
  g.fillRect(0, 0, W, H)

  // Top emerald-accented header over left video
  g.fillStyle = '#009b77'
  g.fillRect(0, 0, W, 38)
  drawMetroMark(g, 26, 19, 24, '#ffffff', ctx.city)
  g.fillStyle = '#ffffff'
  g.textAlign = 'left'
  g.textBaseline = 'middle'
  g.font = `700 18px ${CJK}`
  g.fillText(`${ctx.profile.brandZh}  ${lineMeta.shortZh}`, 46, 20)
  g.textAlign = 'right'
  g.font = `600 14px ${SANS}`
  g.fillText(`${ctx.dateText}  ${ctx.timeText}`, W - 14, 20)

  // Left promo frame
  g.fillStyle = '#0c1117'
  g.fillRect(0, 38, sidebarX, tickerY - 38)
  drawTunnelPromoFrame(g, 8, 46, sidebarX - 16, 246, '#006a5b')
  g.fillStyle = '#eef5f8'
  g.textAlign = 'center'
  g.font = `700 14.5px ${CJK}`
  fillTextFit(g, ctx.profile.promoSubtitle, sidebarX / 2, 312, sidebarX - 24)

  // Right crisp white info cards with line-color accent bar
  const cx = sidebarX + 8
  const cw = W - cx - 8
  const drawCard = (y: number, ch: number, accent: string) => {
    roundRect(g, cx, y, cw, ch, 5)
    g.fillStyle = '#f4f7f9'
    g.fill()
    g.fillStyle = accent
    g.fillRect(cx, y, 6, ch)
  }

  drawCard(46, 124, ctx.colour)
  g.fillStyle = '#4a5a68'
  g.textAlign = 'center'
  g.font = `700 17px ${CJK}`
  g.fillText('终点站', cx + cw / 2 + 2, 68)
  g.font = `600 11.5px ${SANS}`
  g.fillText('Terminus', cx + cw / 2 + 2, 87)
  g.fillStyle = '#111a22'
  g.font = `700 24px ${CJK}`
  fillTextFit(g, ctx.route.tvToZh ?? ctx.route.toZh, cx + cw / 2 + 2, 122, cw - 18)
  g.font = `600 12.5px ${SANS}`
  fillTextFit(g, ctx.route.tvToEn ?? ctx.route.toEn, cx + cw / 2 + 2, 148, cw - 18)

  drawCard(180, 140, '#009b77')
  g.fillStyle = '#007d5e'
  g.font = `700 18px ${CJK}`
  g.fillText('下一站', cx + cw / 2 + 2, 204)
  g.font = `600 12px ${SANS}`
  g.fillText('Next Station', cx + cw / 2 + 2, 224)
  g.fillStyle = '#101820'
  g.font = `700 25px ${CJK}`
  fillTextFit(g, lbl.nextZh, cx + cw / 2 + 2, 264, cw - 18)
  g.font = `600 12.5px ${SANS}`
  fillTextFit(g, lbl.nextEn, cx + cw / 2 + 2, 294, cw - 18)

  // Bottom emerald-slate ticker
  g.fillStyle = '#143b34'
  g.fillRect(0, tickerY, W, H - tickerY)
  g.fillStyle = '#e8fff7'
  g.textAlign = 'left'
  g.font = `700 22px ${CJK}`
  fillTextFit(g, ctx.profile.tickerText, 14, tickerY + (H - tickerY) / 2, W - 28)

  g.restore()
}

function drawShenzhenGangwayScreen(
  g: CanvasRenderingContext2D,
  w: number,
  h: number,
  opts: TrainScreenOptions,
): void {
  drawStandardLedGangway(g, w, h, opts, {
    ledColor: '#78ffb8',
    glowColor: 'rgba(60, 235, 148, 0.55)',
    subColor: '#d4ffee',
    showLogo: true,
    linePill: true,
    showCarBox: true,
    dotPitch: 6,
  })
}

// ---------------------------------------------------------------------------
// 2. SHANGHAI METRO (`shanghai`)
// Ref: 02A05 / 14A01 / 01A06 LCD route map + Shmetro L8 green-arrow amber LED
// ---------------------------------------------------------------------------

function drawShanghaiRouteScreen(
  g: CanvasRenderingContext2D,
  w: number,
  h: number,
  opts: TrainScreenOptions,
): void {
  const ctx = resolveScreenContext(opts)
  const style = cityStyleFor(ctx.city)
  const lineMeta = chineseLineName(ctx.lineId)
  const lbl = routeLabels(ctx)
  const W = TRAIN_ROUTE_SCREEN_W
  const H = TRAIN_ROUTE_SCREEN_H

  g.save()
  g.scale(w / W, h / H)

  // Pale cool silver-white backlit canvas (matches SH 02A05 & 14A01)
  const bg = g.createLinearGradient(0, 0, 0, H)
  bg.addColorStop(0, '#edf1f5')
  bg.addColorStop(1, '#dce3ea')
  g.fillStyle = bg
  g.fillRect(0, 0, W, H)

  // Subtle Shanghai Pudong skyline silhouette watermark along bottom (matches 01A06)
  g.fillStyle = hexAlpha(ctx.colour, 0.08)
  const skyline: readonly [number, number, number][] = [
    [120, 42, 68], [180, 26, 95], [220, 52, 54], [480, 24, 112],
    [520, 38, 72], [1160, 32, 96], [1210, 44, 64], [1310, 22, 118],
  ]
  for (const [bx, bw, bh] of skyline) {
    g.fillRect(bx, H - bh, bw, bh)
  }

  // --- Iconic Full-Width Split Top Header Bar (matches 02A05) ---
  const hdrH = 62
  // 1. Far-left white logo card
  g.fillStyle = '#ffffff'
  g.fillRect(0, 0, 232, hdrH)
  drawMetroMark(g, 42, 31, 38, style.logoColour, ctx.city)
  g.fillStyle = '#1b2229'
  g.textAlign = 'left'
  g.textBaseline = 'middle'
  g.font = `700 24px ${CJK}`
  g.fillText(ctx.profile.brandZh, 72, 22)
  g.font = `600 12.5px ${SANS}`
  g.fillText(ctx.profile.brandEn, 73, 44)

  // 2. Vibrant line-colored banner (`2号线 Line 2`)
  g.fillStyle = ctx.colour
  g.fillRect(232, 0, 344, hdrH)
  const barInk = contrastInk(ctx.colour)
  g.fillStyle = barInk
  g.textAlign = 'center'
  g.font = `700 28px ${CJK}`
  g.fillText(lineMeta.shortZh, 404, 22)
  g.font = `700 14px ${SANS}`
  g.fillText(lineMeta.shortEn, 404, 46)

  // 3. Center crisp white cutout box (`下一站 / 当前站 <Station>`)
  g.fillStyle = '#f8fafc'
  g.fillRect(576, 0, 412, hdrH)
  g.strokeStyle = '#c5d0da'
  g.lineWidth = 1.5
  g.strokeRect(576, 0, 412, hdrH)
  g.fillStyle = '#33404c'
  g.textAlign = 'left'
  g.font = `700 20px ${CJK}`
  g.fillText(lbl.zh, 596, 22)
  g.font = `600 12.5px ${SANS}`
  g.fillText(lbl.en, 596, 44)
  g.fillStyle = '#11181f'
  g.textAlign = 'center'
  g.font = `700 30px ${CJK}`
  fillTextFit(g, lbl.curr.zh, 836, 23, 270)
  if (lbl.curr.en) {
    g.fillStyle = '#3d4a56'
    g.font = `600 13px ${SANS}`
    fillTextFit(g, lbl.curr.en, 836, 46, 270)
  }

  // 4. Right line-colored Origin / Destination banner
  g.fillStyle = ctx.colour
  g.fillRect(988, 0, W - 988, hdrH)
  g.fillStyle = barInk
  g.textAlign = 'left'
  g.font = `700 18px ${CJK}`
  fillTextFit(g, `起点站：${ctx.route.fromZh}`, 1012, 23, 232)
  if (ctx.route.fromEn) {
    g.font = `600 11.5px ${SANS}`
    fillTextFit(g, ctx.route.fromEn, 1012, 44, 232)
  }
  g.font = `700 19px ${CJK}`
  fillTextFit(g, `开往：${ctx.route.toZh}`, 1268, 23, 250)
  if (ctx.route.toEn) {
    g.font = `600 11.5px ${SANS}`
    fillTextFit(g, ctx.route.toEn, 1268, 44, 250)
  }

  // --- Route Track Area (`[prev | current | next]`) ---
  const trackY = 122
  const xPrev = 390
  const xCurr = 768
  const xNext = 1146
  const hasPrev = ctx.route.stops[0].zh.length > 0
  const hasNext = ctx.route.stops[2].zh.length > 0

  if (hasPrev) {
    g.fillStyle = '#aeb7c0'
    g.fillRect(140, trackY - 5, xPrev - 140, 10)
  }
  const activeStart = hasPrev ? xPrev : xCurr - 100
  const activeEnd = hasNext ? W - 260 : xCurr + 100
  g.fillStyle = ctx.colour
  g.fillRect(activeStart, trackY - 5, activeEnd - activeStart, 10)

  // Glowing green LED directional arrows along active bar (matches SH 02A05 / 14A01)
  if (hasPrev) {
    for (const ax of [520, 580, 640]) drawRightChevron(g, ax, trackY, 9, '#22d44e')
  }
  if (hasNext) {
    for (const ax of [896, 956, 1016]) drawRightChevron(g, ax, trackY, 9, '#22d44e')
  }

  const stopXs = [xPrev, xCurr, xNext]
  for (let i = 0; i < 3; i++) {
    const st = ctx.route.stops[i]
    if (!st.zh) continue
    const cx = stopXs[i]
    const isPrev = i === 0
    const isCurr = i === 1

    // Iconic glowing Shanghai LED ring nodes
    const r = isCurr ? 20 : 15
    if (isCurr) {
      const glow = g.createRadialGradient(cx, trackY, 6, cx, trackY, 34)
      glow.addColorStop(0, 'rgba(255, 86, 36, 0.72)')
      glow.addColorStop(1, 'rgba(255, 86, 36, 0)')
      g.fillStyle = glow
      g.beginPath()
      g.arc(cx, trackY, 34, 0, Math.PI * 2)
      g.fill()
    }
    g.fillStyle = '#ffffff'
    g.beginPath()
    g.arc(cx, trackY, r, 0, Math.PI * 2)
    g.fill()
    g.strokeStyle = isPrev ? '#9aa5b0' : (isCurr ? '#e5381c' : '#1fb848')
    g.lineWidth = isCurr ? 6 : 4.5
    g.stroke()
    if (!isPrev) {
      g.fillStyle = isCurr ? '#ff4f1f' : '#25c752'
      g.beginPath()
      g.arc(cx, trackY, isCurr ? 8 : 5.5, 0, Math.PI * 2)
      g.fill()
    }

    // Station names below track
    g.textAlign = 'center'
    g.textBaseline = 'middle'
    g.fillStyle = isPrev ? '#7c8792' : (isCurr ? '#c82018' : '#172029')
    g.font = `700 ${isCurr ? 32 : 25}px ${CJK}`
    fillTextFit(g, st.zh, cx, 168, 290)
    if (st.en) {
      g.fillStyle = isPrev ? '#8d98a4' : (isCurr ? '#9c251d' : '#3d4954')
      g.font = `600 ${isCurr ? 15 : 13}px ${SANS}`
      fillTextFit(g, st.en, cx, 198, 300)
    }

    if (st.interchange) {
      drawInterchangeBadge(g, cx, 86, st.interchange.line, st.interchange.colour, 'pill')
    }
  }

  // Far-right door-open indicator (matches SH 01A06)
  drawDoorIndicatorIcon(g, W - 118, 122, 70, 50, 'this', '#1fa647')
  g.fillStyle = '#182026'
  g.textAlign = 'center'
  g.font = `700 18px ${CJK}`
  g.fillText('本侧开门', W - 118, 168)
  g.font = `600 11px ${SANS}`
  fillTextFit(g, 'Doors open on this side', W - 118, 192, 180)

  g.restore()
}

function drawShanghaiTvScreen(
  g: CanvasRenderingContext2D,
  w: number,
  h: number,
  opts: TrainScreenOptions,
): void {
  const ctx = resolveScreenContext(opts)
  const style = cityStyleFor(ctx.city)
  const lineMeta = chineseLineName(ctx.lineId)
  const lbl = routeLabels(ctx)
  const W = TRAIN_TV_SCREEN_W
  const H = TRAIN_TV_SCREEN_H

  g.save()
  g.scale(w / W, h / H)

  const sidebarX = 462
  const tickerY = 332
  g.fillStyle = '#e4e8ec'
  g.fillRect(0, 0, W, H)

  // Signature Shanghai Metro red-accented top bar
  g.fillStyle = '#ffffff'
  g.fillRect(0, 0, W, 42)
  g.fillStyle = '#e4002b'
  g.fillRect(0, 40, W, 3)
  drawMetroMark(g, 28, 21, 26, style.logoColour, ctx.city)
  g.fillStyle = '#161d24'
  g.textAlign = 'left'
  g.textBaseline = 'middle'
  g.font = `700 18px ${CJK}`
  g.fillText(`${ctx.profile.brandZh}`, 48, 20)
  roundRect(g, 140, 8, 92, 26, 4)
  g.fillStyle = ctx.colour
  g.fill()
  g.fillStyle = contrastInk(ctx.colour)
  g.textAlign = 'center'
  g.font = `700 14px ${CJK}`
  g.fillText(lineMeta.shortZh, 186, 21)
  g.fillStyle = '#4c5966'
  g.textAlign = 'right'
  g.font = `600 13.5px ${SANS}`
  g.fillText(`${ctx.dateText}  ${ctx.timeText}`, W - 12, 21)

  // Left promo video
  g.fillStyle = '#0e1217'
  g.fillRect(0, 43, sidebarX, tickerY - 43)
  drawTunnelPromoFrame(g, 6, 50, sidebarX - 12, 244, '#8b1a2d')
  g.fillStyle = '#f4f7fa'
  g.textAlign = 'center'
  g.font = `700 14.5px ${CJK}`
  fillTextFit(g, ctx.profile.promoSubtitle, sidebarX / 2, 314, sidebarX - 20)

  // Right clean white cards
  const cx = sidebarX + 6
  const cw = W - cx - 6
  const drawCard = (y: number, ch: number) => {
    roundRect(g, cx, y, cw, ch, 4)
    g.fillStyle = '#ffffff'
    g.fill()
    g.strokeStyle = '#c8d1da'
    g.lineWidth = 1.4
    g.stroke()
  }

  drawCard(48, 128)
  g.fillStyle = '#e4002b'
  g.fillRect(cx, 48, cw, 5)
  g.fillStyle = '#53606d'
  g.textAlign = 'center'
  g.font = `700 17px ${CJK}`
  g.fillText('开往', cx + cw / 2, 72)
  g.font = `600 11.5px ${SANS}`
  g.fillText('Towards', cx + cw / 2, 91)
  g.fillStyle = '#151c24'
  g.font = `700 24px ${CJK}`
  fillTextFit(g, ctx.route.tvToZh ?? ctx.route.toZh, cx + cw / 2, 126, cw - 14)
  g.font = `600 12.5px ${SANS}`
  fillTextFit(g, ctx.route.tvToEn ?? ctx.route.toEn, cx + cw / 2, 152, cw - 14)

  drawCard(184, 140)
  g.fillStyle = ctx.colour
  g.fillRect(cx, 184, cw, 5)
  g.fillStyle = '#53606d'
  g.font = `700 17px ${CJK}`
  g.fillText('下一站', cx + cw / 2, 208)
  g.font = `600 11.5px ${SANS}`
  g.fillText('Next Station', cx + cw / 2, 227)
  g.fillStyle = '#c8162a'
  g.font = `700 25px ${CJK}`
  fillTextFit(g, lbl.nextZh, cx + cw / 2, 266, cw - 14)
  g.fillStyle = '#33404c'
  g.font = `600 12.5px ${SANS}`
  fillTextFit(g, lbl.nextEn, cx + cw / 2, 296, cw - 14)

  // Bottom Shanghai crimson ticker
  g.fillStyle = '#b91229'
  g.fillRect(0, tickerY, W, H - tickerY)
  g.fillStyle = '#ffffff'
  g.textAlign = 'left'
  g.font = `700 22px ${CJK}`
  fillTextFit(g, ctx.profile.tickerText, 14, tickerY + (H - tickerY) / 2, W - 28)

  g.restore()
}

function drawShanghaiGangwayScreen(
  g: CanvasRenderingContext2D,
  w: number,
  h: number,
  opts: TrainScreenOptions,
): void {
  drawStandardLedGangway(g, w, h, opts, {
    ledColor: '#ffbe2e',
    glowColor: 'rgba(255, 180, 32, 0.6)',
    subColor: '#ffcf5c',
    arrowColor: '#36f552',
    showLogo: false,
    showCarBox: false,
    dotPitch: 6,
  })
}

// ---------------------------------------------------------------------------
// 3. BEIJING SUBWAY (`beijing`)
// Ref: 01 0251 LCD route display, BDK03 left-sidebar PIS TV, BDK03 red LED
// ---------------------------------------------------------------------------

function drawBeijingRouteScreen(
  g: CanvasRenderingContext2D,
  w: number,
  h: number,
  opts: TrainScreenOptions,
): void {
  const ctx = resolveScreenContext(opts)
  const style = cityStyleFor(ctx.city)
  const lineMeta = chineseLineName(ctx.lineId)
  const lbl = routeLabels(ctx)
  const W = TRAIN_ROUTE_SCREEN_W
  const H = TRAIN_ROUTE_SCREEN_H

  g.save()
  g.scale(w / W, h / H)

  // Crisp pure white Beijing Subway LCD canvas (matches 01 0251)
  g.fillStyle = '#f6f8fa'
  g.fillRect(0, 0, W, H)

  // --- Iconic Beijing Top Header Bar ---
  const hdrH = 54
  g.fillStyle = '#ffffff'
  g.fillRect(0, 0, W, hdrH)

  // Far-left blue Beijing Subway emblem + brand
  drawMetroMark(g, 54, 27, 34, style.logoColour, ctx.city)
  g.fillStyle = '#182430'
  g.textAlign = 'left'
  g.textBaseline = 'middle'
  g.font = `700 22px ${CJK}`
  g.fillText(ctx.profile.brandZh, 80, 19)
  g.fillStyle = '#4c5c6a'
  g.font = `600 10.5px ${SANS}`
  g.fillText(ctx.profile.brandEn, 81, 38)

  // Left-of-center green `本侧开门` icon + text (matches 01 0251)
  drawDoorIndicatorIcon(g, 336, 27, 36, 30, 'this', '#209c44')
  g.fillStyle = '#1d2730'
  g.textAlign = 'left'
  g.font = `700 19px ${CJK}`
  g.fillText('本侧开门', 364, 19)
  g.fillStyle = '#4c5a66'
  g.font = `600 10.5px ${SANS}`
  g.fillText('Doors Open on This Side', 364, 38)

  // Center SOLID line-colored announcement block (`下一站：... / Next Station: ...`)
  const midX = 560
  const midW = 436
  g.fillStyle = ctx.colour
  g.fillRect(midX, 0, midW, hdrH)
  const midInk = contrastInk(ctx.colour)
  g.fillStyle = midInk
  g.textAlign = 'left'
  g.font = `700 20px ${CJK}`
  g.fillText(`${lbl.zh}：`, midX + 20, 19)
  g.font = `600 12px ${SANS}`
  g.fillText(`${lbl.en}:`, midX + 20, 39)
  g.textAlign = 'center'
  g.font = `700 28px ${CJK}`
  fillTextFit(g, lbl.curr.zh, midX + 286, 19, 260)
  if (lbl.curr.en) {
    g.font = `600 13px ${SANS}`
    fillTextFit(g, lbl.curr.en, midX + 286, 40, 260)
  }

  // Right-of-center line badge + Terminus block
  roundRect(g, 1024, 11, 86, 32, 5)
  g.fillStyle = ctx.colour
  g.fill()
  g.fillStyle = midInk
  g.textAlign = 'center'
  g.font = `700 16px ${CJK}`
  fillTextFit(g, lineMeta.shortZh, 1067, 27, 78)

  g.fillStyle = '#2c3742'
  g.textAlign = 'left'
  g.font = `700 19px ${CJK}`
  g.fillText('终点站：', 1134, 19)
  g.fillStyle = '#5c6976'
  g.font = `600 11.5px ${SANS}`
  g.fillText('Terminal:', 1134, 38)
  g.fillStyle = '#11181f'
  g.font = `700 24px ${CJK}`
  fillTextFit(g, ctx.route.toZh, 1222, 19, 290)
  if (ctx.route.toEn) {
    g.fillStyle = '#4c5966'
    g.font = `600 12.5px ${SANS}`
    fillTextFit(g, ctx.route.toEn, 1222, 39, 290)
  }

  // Signature thin full-width line-colored rule beneath header
  g.fillStyle = ctx.colour
  g.fillRect(0, hdrH, W, 6)

  // --- Clean Beijing Route Strip (`[prev | current | next]`) ---
  const trackY = 118
  const xPrev = 400
  const xCurr = 768
  const xNext = 1136
  const hasPrev = ctx.route.stops[0].zh.length > 0
  const hasNext = ctx.route.stops[2].zh.length > 0

  if (hasPrev) {
    g.fillStyle = '#b4bdc6'
    g.fillRect(140, trackY - 5, xPrev - 140, 10)
  }
  const activeStart = hasPrev ? xPrev : xCurr - 100
  const activeEnd = hasNext ? W - 140 : xCurr + 100
  g.fillStyle = '#16a84a'
  g.fillRect(activeStart, trackY - 5, activeEnd - activeStart, 10)

  if (hasPrev) {
    for (const ax of [528, 584, 640]) drawRightChevron(g, ax, trackY, 8, '#ffffff')
  }
  if (hasNext) {
    for (const ax of [896, 952, 1008]) drawRightChevron(g, ax, trackY, 8, '#ffffff')
  }

  const stopXs = [xPrev, xCurr, xNext]
  for (let i = 0; i < 3; i++) {
    const st = ctx.route.stops[i]
    if (!st.zh) continue
    const cx = stopXs[i]
    const isPrev = i === 0
    const isCurr = i === 1

    if (st.interchange) {
      drawInterchangeBadge(g, cx, 82, st.interchange.line, st.interchange.colour, 'pill')
    }

    // Crisp hollow white-centered circles; current station has vivid orange-red glow (matches 01 0251)
    if (isCurr) {
      const glow = g.createRadialGradient(cx, trackY, 8, cx, trackY, 34)
      glow.addColorStop(0, 'rgba(242, 106, 26, 0.7)')
      glow.addColorStop(1, 'rgba(242, 106, 26, 0)')
      g.fillStyle = glow
      g.beginPath()
      g.arc(cx, trackY, 34, 0, Math.PI * 2)
      g.fill()
    }
    const r = isCurr ? 19 : 14
    g.fillStyle = '#ffffff'
    g.beginPath()
    g.arc(cx, trackY, r, 0, Math.PI * 2)
    g.fill()
    g.strokeStyle = isPrev ? '#9ba6b0' : (isCurr ? '#e85a1c' : '#149c44')
    g.lineWidth = isCurr ? 6 : 4.5
    g.stroke()

    // Highlight pill behind current station name for clear distance legibility
    if (isCurr) {
      roundRect(g, cx - 122, 144, 244, 66, 8)
      g.fillStyle = hexAlpha(ctx.colour, 0.12)
      g.fill()
      g.strokeStyle = ctx.colour
      g.lineWidth = 2
      g.stroke()
    }

    g.textAlign = 'center'
    g.textBaseline = 'middle'
    g.fillStyle = isPrev ? '#7b8792' : (isCurr ? '#c4261c' : '#151e26')
    g.font = `700 ${isCurr ? 32 : 26}px ${CJK}`
    fillTextFit(g, st.zh, cx, 166, 232)
    if (st.en) {
      g.fillStyle = isPrev ? '#8c97a2' : (isCurr ? '#8c221b' : '#404d5a')
      g.font = `600 ${isCurr ? 15 : 13.5}px ${SANS}`
      fillTextFit(g, st.en, cx, 195, 244)
    }
  }

  g.restore()
}

function drawBeijingTvScreen(
  g: CanvasRenderingContext2D,
  w: number,
  h: number,
  opts: TrainScreenOptions,
): void {
  // Authentic Beijing BDK03 PIS layout: LEFT white info sidebar + RIGHT promo video + FULL-WIDTH bottom ticker!
  const ctx = resolveScreenContext(opts)
  const style = cityStyleFor(ctx.city)
  const lineMeta = chineseLineName(ctx.lineId)
  const lbl = routeLabels(ctx)
  const W = TRAIN_TV_SCREEN_W
  const H = TRAIN_TV_SCREEN_H
  const frameHex = ctx.colour

  g.save()
  g.scale(w / W, h / H)

  const sidebarW = 186
  const tickerY = 304

  // Outer line-colored frame (matches BDK03 PIS)
  g.fillStyle = frameHex
  g.fillRect(0, 0, W, H)

  // Left white Beijing info sidebar
  g.fillStyle = '#f2f5f3'
  g.fillRect(5, 5, sidebarW - 10, tickerY - 10)

  drawMetroMark(g, sidebarW / 2, 38, 36, style.logoColour, ctx.city)
  g.fillStyle = '#18222c'
  g.textAlign = 'center'
  g.textBaseline = 'middle'
  g.font = `700 16px ${CJK}`
  fillTextFit(g, `${ctx.profile.brandZh}${lineMeta.shortZh}`, sidebarW / 2, 72, sidebarW - 20)
  g.fillStyle = '#53606c'
  g.font = `600 9.5px ${SANS}`
  fillTextFit(g, `${ctx.profile.brandEn} ${lineMeta.shortEn}`, sidebarW / 2, 88, sidebarW - 20)

  g.strokeStyle = '#c2ccd4'
  g.lineWidth = 1.2
  g.beginPath()
  g.moveTo(14, 100)
  g.lineTo(sidebarW - 14, 100)
  g.stroke()

  // Direction Of The Train + downward red arrow (matches BDK03 PIS photo)
  g.fillStyle = '#b42222'
  g.font = `700 13px ${CJK}`
  g.fillText('行驶方向', sidebarW / 2, 114)
  g.fillStyle = '#1d262e'
  g.font = `700 16px ${CJK}`
  fillTextFit(g, ctx.route.fromZh, sidebarW / 2, 134, sidebarW - 22)

  g.fillStyle = '#d42c24'
  g.beginPath()
  g.moveTo(sidebarW / 2 - 5, 146)
  g.lineTo(sidebarW / 2 + 5, 146)
  g.lineTo(sidebarW / 2 + 5, 158)
  g.lineTo(sidebarW / 2 + 11, 158)
  g.lineTo(sidebarW / 2, 170)
  g.lineTo(sidebarW / 2 - 11, 158)
  g.lineTo(sidebarW / 2 - 5, 158)
  g.closePath()
  g.fill()

  g.fillStyle = '#1d262e'
  g.font = `700 18px ${CJK}`
  fillTextFit(g, ctx.route.tvToZh ?? ctx.route.toZh, sidebarW / 2, 186, sidebarW - 22)

  g.strokeStyle = '#c2ccd4'
  g.beginPath()
  g.moveTo(14, 202)
  g.lineTo(sidebarW - 14, 202)
  g.stroke()

  // Next / Arrived station
  g.fillStyle = '#33404c'
  g.font = `700 14px ${CJK}`
  g.fillText(ctx.isCurrentStation ? '当前站 ARRIVED' : '下一站 NEXT', sidebarW / 2, 222)
  g.fillStyle = '#111820'
  g.font = `700 22px ${CJK}`
  fillTextFit(g, lbl.nextZh, sidebarW / 2, 250, sidebarW - 20)
  g.fillStyle = '#4c5966'
  g.font = `600 12px ${SANS}`
  fillTextFit(g, lbl.nextEn, sidebarW / 2, 276, sidebarW - 20)

  // Right video viewport
  g.fillStyle = '#0a0e14'
  g.fillRect(sidebarW, 5, W - sidebarW - 5, tickerY - 10)
  drawTunnelPromoFrame(g, sidebarW + 4, 12, W - sidebarW - 13, 250, '#134074')
  g.fillStyle = '#eef4fa'
  g.font = `700 14px ${CJK}`
  fillTextFit(g, ctx.profile.promoSubtitle, sidebarW + (W - sidebarW) / 2, 282, W - sidebarW - 24)

  // Bottom full-width white ticker box inside green/line frame (matches BDK03 PIS!)
  g.fillStyle = '#f2f6f2'
  g.fillRect(5, tickerY, W - 10, H - tickerY - 5)
  g.fillStyle = '#161f28'
  g.textAlign = 'left'
  g.font = `700 20px ${CJK}`
  fillTextFit(g, ctx.profile.tickerText, 16, tickerY + 24, W - 32)
  g.fillStyle = '#42505c'
  g.font = `600 13px ${SANS}`
  fillTextFit(g, `${ctx.dateText}  ${ctx.timeText}  ·  ${ctx.profile.brandEn}`, 16, tickerY + 54, W - 32)

  g.restore()
}

function drawBeijingGangwayScreen(
  g: CanvasRenderingContext2D,
  w: number,
  h: number,
  opts: TrainScreenOptions,
): void {
  // Authentic Beijing BDK03 glowing crimson-red dot-matrix LED!
  drawStandardLedGangway(g, w, h, opts, {
    ledColor: '#ff3428',
    glowColor: 'rgba(255, 42, 32, 0.72)',
    subColor: '#ff5244',
    showLogo: false,
    showCarBox: false,
    dotPitch: 6,
  })
}

// ---------------------------------------------------------------------------
// 4. CHENGDU METRO (`chengdu`)
// Ref: Line 1 / Line 7 / Line 18 curved-ribbon LCD + L18 中间LCD TV
// ---------------------------------------------------------------------------

function drawChengduRouteScreen(
  g: CanvasRenderingContext2D,
  w: number,
  h: number,
  opts: TrainScreenOptions,
): void {
  const ctx = resolveScreenContext(opts)
  const style = cityStyleFor(ctx.city)
  const lineMeta = chineseLineName(ctx.lineId)
  const lbl = routeLabels(ctx)
  const W = TRAIN_ROUTE_SCREEN_W
  const H = TRAIN_ROUTE_SCREEN_H

  g.save()
  g.scale(w / W, h / H)

  // Soft pale Sichuan ice-blue gradient backdrop (matches CD L1/L7/L18)
  const bg = g.createLinearGradient(0, 0, W, H)
  bg.addColorStop(0, '#ddeaf4')
  bg.addColorStop(0.5, '#ebf3f9')
  bg.addColorStop(1, '#d8e7f3')
  g.fillStyle = bg
  g.fillRect(0, 0, W, H)

  // Subtle concentric Sichuan cloud-wave motif watermark
  g.strokeStyle = hexAlpha(ctx.colour, 0.08)
  g.lineWidth = 2
  for (let cx = 80; cx < W; cx += 140) {
    g.beginPath()
    g.arc(cx, H - 30, 44, Math.PI, Math.PI * 2)
    g.stroke()
    g.beginPath()
    g.arc(cx, H - 30, 28, Math.PI, Math.PI * 2)
    g.stroke()
  }

  // --- Signature Flowing Curved Top Header Ribbon (matches CD L1 & L7) ---
  const ribbonLight = mixHex(ctx.colour, '#ffffff', 0.65)
  const ribbonMid = mixHex(ctx.colour, '#ffffff', 0.28)
  const ribbonDark = mixHex(ctx.colour, '#0a1c38', 0.18)

  // Left soft curved wing
  g.fillStyle = ribbonLight
  g.beginPath()
  g.moveTo(0, 0)
  g.lineTo(390, 0)
  g.quadraticCurveTo(426, 48, 468, 56)
  g.lineTo(0, 56)
  g.closePath()
  g.fill()

  // Center swooping ribbon arc framing Next Station & door icon
  g.fillStyle = ribbonDark
  g.beginPath()
  g.moveTo(390, 0)
  g.lineTo(1168, 0)
  g.quadraticCurveTo(1134, 52, 1082, 56)
  g.lineTo(468, 56)
  g.quadraticCurveTo(424, 52, 390, 0)
  g.closePath()
  g.fill()

  g.fillStyle = ribbonMid
  g.beginPath()
  g.moveTo(418, 0)
  g.lineTo(1140, 0)
  g.quadraticCurveTo(1108, 48, 1062, 52)
  g.lineTo(486, 52)
  g.quadraticCurveTo(444, 48, 418, 0)
  g.closePath()
  g.fill()

  // Bottom curved accent wave along floor of screen (matches CD L1 photo)
  g.fillStyle = ribbonDark
  g.beginPath()
  g.moveTo(0, H - 14)
  g.quadraticCurveTo(120, H - 2, 260, H - 6)
  g.lineTo(W - 260, H - 6)
  g.quadraticCurveTo(W - 120, H - 2, W, H - 14)
  g.lineTo(W, H)
  g.lineTo(0, H)
  g.closePath()
  g.fill()

  // Top-left Chengdu logo + rounded line pill + time
  drawMetroMark(g, 48, 28, 34, style.logoColour, ctx.city)
  g.fillStyle = '#153152'
  g.textAlign = 'left'
  g.textBaseline = 'middle'
  g.font = `700 17px ${CJK}`
  g.fillText(ctx.profile.brandZh, 72, 22)
  g.font = `600 9.5px ${SANS}`
  g.fillText(ctx.profile.brandEn, 72, 38)

  roundRect(g, 168, 10, 96, 36, 16)
  g.fillStyle = ctx.colour
  g.fill()
  g.fillStyle = contrastInk(ctx.colour)
  g.textAlign = 'center'
  g.font = `700 16px ${CJK}`
  g.fillText(lineMeta.shortZh, 216, 22)
  g.font = `600 10.5px ${SANS}`
  g.fillText(lineMeta.shortEn, 216, 37)

  g.fillStyle = '#1c3554'
  g.font = `700 18px ${SANS}`
  g.fillText(ctx.timeText.slice(0, 5), 312, 28)

  // Center ribbon content: Next/Current station + door icon
  const ribInk = contrastInk(mixHex(ctx.colour, '#ffffff', 0.28))
  g.fillStyle = ribInk
  g.textAlign = 'left'
  g.font = `700 20px ${CJK}`
  g.fillText(`${lbl.zh}：`, 494, 27)
  g.font = `700 28px ${CJK}`
  fillTextFit(g, lbl.curr.zh, 584, 27, 236)

  drawDoorIndicatorIcon(g, 868, 27, 42, 30, 'this', '#19549c')
  g.fillStyle = ribInk
  g.font = `700 21px ${CJK}`
  g.fillText('本侧开门', 902, 27)

  // Top-right Terminus
  g.fillStyle = '#162d48'
  g.textAlign = 'right'
  g.font = `700 21px ${CJK}`
  fillTextFit(g, `终点站：${ctx.route.toZh}`, W - 26, 22, 320)
  if (ctx.route.toEn) {
    g.fillStyle = '#47617d'
    g.font = `600 11.5px ${SANS}`
    fillTextFit(g, `Terminal: ${ctx.route.toEn}`, W - 26, 42, 320)
  }

  // --- Route Strip (`[prev | current | next]`) ---
  const trackY = 148
  const xPrev = 396
  const xCurr = 768
  const xNext = 1140
  const hasPrev = ctx.route.stops[0].zh.length > 0
  const hasNext = ctx.route.stops[2].zh.length > 0

  if (hasPrev) {
    g.fillStyle = '#a3b8cc'
    g.fillRect(140, trackY - 7, xPrev - 140, 14)
  }
  const activeStart = hasPrev ? xPrev : xCurr - 110
  const activeEnd = hasNext ? W - 140 : xCurr + 110
  g.fillStyle = ctx.colour
  g.fillRect(activeStart, trackY - 7, activeEnd - activeStart, 14)

  if (hasPrev) {
    for (const ax of [520, 582, 644]) drawRightChevron(g, ax, trackY, 8, '#ffffff')
  }
  if (hasNext) {
    for (const ax of [892, 954, 1016]) drawRightChevron(g, ax, trackY, 8, '#ffffff')
  }

  const stopXs = [xPrev, xCurr, xNext]
  for (let i = 0; i < 3; i++) {
    const st = ctx.route.stops[i]
    if (!st.zh) continue
    const cx = stopXs[i]
    const isPrev = i === 0
    const isCurr = i === 1

    // Station names above track; current station highlighted in Chengdu signature crimson-rose!
    g.textAlign = 'center'
    g.textBaseline = 'middle'
    g.fillStyle = isPrev ? '#7b90a6' : (isCurr ? '#d61c5c' : '#142d4c')
    g.font = `700 ${isCurr ? 34 : 26}px ${CJK}`
    fillTextFit(g, st.zh, cx, 88, 290)
    if (st.en) {
      g.fillStyle = isPrev ? '#8a9eb2' : (isCurr ? '#b22052' : '#3a5470')
      g.font = `600 ${isCurr ? 15 : 13}px ${SANS}`
      fillTextFit(g, st.en, cx, 114, 300)
    }

    // Cyan/line ringed station nodes (matches CD L1 & L7)
    const r = isCurr ? 20 : 15
    g.fillStyle = '#ffffff'
    g.beginPath()
    g.arc(cx, trackY, r, 0, Math.PI * 2)
    g.fill()
    g.strokeStyle = isPrev ? '#9ab0c4' : (isCurr ? '#d61c5c' : '#00b4d8')
    g.lineWidth = isCurr ? 6 : 5
    g.stroke()
    g.fillStyle = isPrev ? '#c2d2e0' : (isCurr ? '#ff4081' : ctx.colour)
    g.beginPath()
    g.arc(cx, trackY, isCurr ? 7 : 5, 0, Math.PI * 2)
    g.fill()

    if (st.interchange) {
      drawInterchangeBadge(g, cx, 186, st.interchange.line, st.interchange.colour, 'square')
    }
  }

  g.restore()
}

function drawChengduTvScreen(
  g: CanvasRenderingContext2D,
  w: number,
  h: number,
  opts: TrainScreenOptions,
): void {
  // Authentic Chengdu L18 中间LCD: soft sky-blue top header, LEFT light-blue station panel with rounded pill, RIGHT promo video, AMBER-GOLD bottom scrolling bar!
  const ctx = resolveScreenContext(opts)
  const style = cityStyleFor(ctx.city)
  const lineMeta = chineseLineName(ctx.lineId)
  const lbl = routeLabels(ctx)
  const W = TRAIN_TV_SCREEN_W
  const H = TRAIN_TV_SCREEN_H

  g.save()
  g.scale(w / W, h / H)

  const leftW = 248
  const tickerY = 336

  // Pale icy-blue background
  g.fillStyle = '#dceaf5'
  g.fillRect(0, 0, W, H)

  // Sky-blue top header bar
  const hdrGrad = g.createLinearGradient(0, 0, W, 0)
  hdrGrad.addColorStop(0, '#c2dff4')
  hdrGrad.addColorStop(1, '#82bce6')
  g.fillStyle = hdrGrad
  g.fillRect(0, 0, W, 44)
  drawMetroMark(g, 32, 22, 28, style.logoColour, ctx.city)
  roundRect(g, 60, 8, 86, 28, 12)
  g.fillStyle = ctx.colour
  g.fill()
  g.fillStyle = contrastInk(ctx.colour)
  g.textAlign = 'center'
  g.textBaseline = 'middle'
  g.font = `700 14px ${CJK}`
  g.fillText(lineMeta.shortZh, 103, 22)

  g.fillStyle = '#183654'
  g.textAlign = 'right'
  g.font = `600 14px ${SANS}`
  g.fillText(`${ctx.dateText}   ${ctx.timeText}`, W - 14, 22)

  // Left Chengdu station info panel
  g.fillStyle = '#e7f1f9'
  g.fillRect(0, 44, leftW, tickerY - 44)

  g.fillStyle = '#315273'
  g.textAlign = 'center'
  g.font = `700 18px ${CJK}`
  g.fillText(ctx.isCurrentStation ? '到达站' : '下一站', leftW / 2, 82)
  g.font = `600 12px ${SANS}`
  g.fillText(ctx.isCurrentStation ? 'Arrival Station' : 'Next Station', leftW / 2, 102)

  g.fillStyle = '#102b4a'
  g.font = `700 28px ${CJK}`
  fillTextFit(g, lbl.nextZh, leftW / 2, 148, leftW - 22)
  g.fillStyle = '#3c5c7c'
  g.font = `600 13.5px ${SANS}`
  fillTextFit(g, lbl.nextEn, leftW / 2, 180, leftW - 22)

  // Rounded deep line-color Terminus pill (exact match to CD L18 中间LCD photo!)
  roundRect(g, 16, 222, leftW - 32, 66, 30)
  g.fillStyle = mixHex(ctx.colour, '#162860', 0.35)
  g.fill()
  g.fillStyle = '#ffffff'
  g.textAlign = 'center'
  g.font = `700 14px ${CJK}`
  g.fillText('终点站 Terminal', leftW / 2, 242)
  g.font = `700 20px ${CJK}`
  fillTextFit(g, ctx.route.tvToZh ?? ctx.route.toZh, leftW / 2, 268, leftW - 56)

  // Right promo video viewport
  g.fillStyle = '#0d1826'
  g.fillRect(leftW, 44, W - leftW, tickerY - 44)
  drawTunnelPromoFrame(g, leftW + 6, 50, W - leftW - 12, 250, '#0077b6')
  g.fillStyle = '#edf6fc'
  g.font = `700 14px ${CJK}`
  fillTextFit(g, ctx.profile.promoSubtitle, leftW + (W - leftW) / 2, 318, W - leftW - 20)

  // Signature warm amber-gold bottom ticker bar (exact match to CD L18 photo!)
  const tickGrad = g.createLinearGradient(0, tickerY, 0, H)
  tickGrad.addColorStop(0, '#f2b144')
  tickGrad.addColorStop(1, '#d88d22')
  g.fillStyle = tickGrad
  g.fillRect(0, tickerY, W, H - tickerY)
  g.fillStyle = '#ffffff'
  g.textAlign = 'left'
  g.font = `700 21px ${CJK}`
  fillTextFit(g, ctx.profile.tickerText, 14, tickerY + (H - tickerY) / 2, W - 28)

  g.restore()
}

function drawChengduGangwayScreen(
  g: CanvasRenderingContext2D,
  w: number,
  h: number,
  opts: TrainScreenOptions,
): void {
  drawStandardLedGangway(g, w, h, opts, {
    ledColor: '#ff7048',
    glowColor: 'rgba(255, 98, 52, 0.65)',
    subColor: '#ffb470',
    showLogo: true,
    linePill: true,
    showCarBox: true,
    dotPitch: 6,
  })
}

// ---------------------------------------------------------------------------
// 5. CHONGQING RAIL TRANSIT (`chongqing`)
// Ref: CRT L10 luminous line-colored LCD + L4 curved header swoosh + L1 red header
// ---------------------------------------------------------------------------

function drawChongqingRouteScreen(
  g: CanvasRenderingContext2D,
  w: number,
  h: number,
  opts: TrainScreenOptions,
): void {
  const ctx = resolveScreenContext(opts)
  const style = cityStyleFor(ctx.city)
  const lineMeta = chineseLineName(ctx.lineId)
  const lbl = routeLabels(ctx)
  const W = TRAIN_ROUTE_SCREEN_W
  const H = TRAIN_ROUTE_SCREEN_H

  g.save()
  g.scale(w / W, h / H)

  // Crisp light ice-blue lower body with bold line-colored CRT header swoosh (combines CRT L4 & L10!)
  const bodyGrad = g.createLinearGradient(0, 0, 0, H)
  bodyGrad.addColorStop(0, mixHex(ctx.colour, '#eef4f8', 0.88))
  bodyGrad.addColorStop(1, mixHex(ctx.colour, '#d7e4ef', 0.82))
  g.fillStyle = bodyGrad
  g.fillRect(0, 0, W, H)

  // Full-width rich line-colored header band with white diagonal swoosh accents (matches CRT L4 photo!)
  const hdrH = 60
  const hdrGrad = g.createLinearGradient(0, 0, W, 0)
  hdrGrad.addColorStop(0, mixHex(ctx.colour, '#000000', 0.14))
  hdrGrad.addColorStop(0.5, ctx.colour)
  hdrGrad.addColorStop(1, mixHex(ctx.colour, '#000000', 0.12))
  g.fillStyle = hdrGrad
  g.fillRect(0, 0, W, hdrH)

  // Curved white swoosh dividers inside header (signature CRT L4 visual!)
  g.fillStyle = 'rgba(255, 255, 255, 0.78)'
  for (const sx of [430, 1140]) {
    g.beginPath()
    g.moveTo(sx, 0)
    g.lineTo(sx + 20, 0)
    g.quadraticCurveTo(sx + 6, hdrH * 0.55, sx + 32, hdrH)
    g.lineTo(sx + 12, hdrH)
    g.quadraticCurveTo(sx - 12, hdrH * 0.55, sx, 0)
    g.closePath()
    g.fill()
  }

  const hdrInk = contrastInk(ctx.colour)
  // Left CRT emblem (crisp white badge for high contrast against any line colour) + title
  roundRect(g, 16, 12, 54, 36, 6)
  g.fillStyle = 'rgba(255, 255, 255, 0.94)'
  g.fill()
  drawMetroMark(g, 43, 30, 38, style.logoColour, ctx.city)
  g.fillStyle = hdrInk
  g.textAlign = 'left'
  g.textBaseline = 'middle'
  g.font = `700 22px ${CJK}`
  fillTextFit(g, `${ctx.profile.brandZh}${lineMeta.shortZh}`, 80, 22, 336)
  g.font = `600 11.5px ${SANS}`
  fillTextFit(g, `CHONGQING Metro ${lineMeta.shortEn}`, 80, 44, 330)

  // Center header: Next/Current station + [普通 Local] tag (matches CRT L10!)
  g.fillStyle = hdrInk
  g.font = `700 19px ${CJK}`
  g.fillText(lbl.zh, 482, 21)
  g.font = `600 12px ${SANS}`
  g.fillText(lbl.en, 482, 43)

  g.font = `700 30px ${CJK}`
  fillTextFit(g, lbl.curr.zh, 582, 22, 310)
  if (lbl.curr.en) {
    g.font = `600 13px ${SANS}`
    fillTextFit(g, lbl.curr.en, 582, 44, 310)
  }

  roundRect(g, 964, 15, 138, 30, 4)
  g.strokeStyle = hdrInk
  g.lineWidth = 1.6
  g.stroke()
  g.textAlign = 'center'
  g.font = `700 15px ${CJK}`
  g.fillText('普通 Local', 1033, 30)

  // Right header: Terminus & Coach number (`6车厢 NO.6 Coach` from CRT L10!)
  g.textAlign = 'left'
  g.font = `700 18px ${CJK}`
  fillTextFit(g, `终点站：${ctx.route.toZh}`, 1188, 22, 210)
  g.font = `600 11.5px ${SANS}`
  fillTextFit(g, `Terminus: ${ctx.route.toEn}`, 1188, 43, 210)

  g.textAlign = 'right'
  g.font = `700 18px ${CJK}`
  g.fillText(`${ctx.carNumber}车厢`, W - 20, 22)
  g.font = `600 11.5px ${SANS}`
  g.fillText(`NO.${ctx.carNumber} Coach`, W - 20, 43)

  // --- Route Strip on Crisp White Track Band (matches CRT L10!) ---
  const trackY = 120
  g.fillStyle = '#ffffff'
  g.fillRect(46, trackY - 18, W - 92, 36)
  g.strokeStyle = mixHex(ctx.colour, '#304050', 0.25)
  g.lineWidth = 2
  g.strokeRect(46, trackY - 18, W - 92, 36)

  const xPrev = 400
  const xCurr = 768
  const xNext = 1136
  const hasPrev = ctx.route.stops[0].zh.length > 0
  const hasNext = ctx.route.stops[2].zh.length > 0

  // Chevrons along white track band
  if (hasPrev) {
    for (const ax of [520, 580, 640]) drawRightChevron(g, ax, trackY, 9, '#d63228')
  }
  if (hasNext) {
    for (const ax of [896, 956, 1016]) drawRightChevron(g, ax, trackY, 9, '#19b842')
  }

  const stopXs = [xPrev, xCurr, xNext]
  for (let i = 0; i < 3; i++) {
    const st = ctx.route.stops[i]
    if (!st.zh) continue
    const cx = stopXs[i]
    const isPrev = i === 0
    const isCurr = i === 1

    // CRT signature red passed / luminous amber-gold current / vivid green upcoming orbs
    const r = isCurr ? 15 : 13
    if (isCurr) {
      g.fillStyle = '#ff9800'
      g.beginPath()
      g.arc(cx, trackY, 21, 0, Math.PI * 2)
      g.fill()
    }
    g.fillStyle = isPrev ? '#c92a2a' : (isCurr ? '#fff3bf' : '#1ec73e')
    g.beginPath()
    g.arc(cx, trackY, r, 0, Math.PI * 2)
    g.fill()
    g.strokeStyle = isCurr ? '#d9480f' : 'rgba(0,0,0,0.2)'
    g.lineWidth = 2
    g.stroke()

    if (st.interchange) {
      drawInterchangeBadge(g, cx, 84, st.interchange.line, st.interchange.colour, 'pill')
    }

    if (isCurr) {
      roundRect(g, cx - 122, 146, 244, 64, 8)
      g.fillStyle = ctx.colour
      g.fill()
    }
    const nameInk = isCurr ? contrastInk(ctx.colour) : (isPrev ? '#5e6b78' : '#121b24')
    g.textAlign = 'center'
    g.textBaseline = 'middle'
    g.fillStyle = nameInk
    g.font = `700 ${isCurr ? 31 : 26}px ${CJK}`
    fillTextFit(g, st.zh, cx, 168, 228)
    if (st.en) {
      g.fillStyle = isCurr ? nameInk : (isPrev ? '#798694' : '#3a4856')
      g.font = `600 ${isCurr ? 14 : 13}px ${SANS}`
      fillTextFit(g, st.en, cx, 196, 236)
    }
  }

  g.restore()
}

function drawChongqingTvScreen(
  g: CanvasRenderingContext2D,
  w: number,
  h: number,
  opts: TrainScreenOptions,
): void {
  const ctx = resolveScreenContext(opts)
  const style = cityStyleFor(ctx.city)
  const lineMeta = chineseLineName(ctx.lineId)
  const lbl = routeLabels(ctx)
  const W = TRAIN_TV_SCREEN_W
  const H = TRAIN_TV_SCREEN_H

  g.save()
  g.scale(w / W, h / H)

  const sidebarX = 456
  const tickerY = 332

  g.fillStyle = '#18222d'
  g.fillRect(0, 0, W, H)

  // Bold line-colored CRT header bar
  g.fillStyle = ctx.colour
  g.fillRect(0, 0, W, 42)
  const ink = contrastInk(ctx.colour)
  roundRect(g, 8, 7, 40, 28, 5)
  g.fillStyle = 'rgba(255, 255, 255, 0.94)'
  g.fill()
  drawMetroMark(g, 28, 21, 28, style.logoColour, ctx.city)
  g.fillStyle = ink
  g.textAlign = 'left'
  g.textBaseline = 'middle'
  g.font = `700 17px ${CJK}`
  g.fillText(`${ctx.profile.brandZh} ${lineMeta.shortZh}`, 54, 21)
  g.textAlign = 'right'
  g.font = `600 13.5px ${SANS}`
  g.fillText(`${ctx.carNumber}车厢  ${ctx.timeText}`, W - 12, 21)

  // Left promo viewport
  drawTunnelPromoFrame(g, 6, 48, sidebarX - 12, 246, mixHex(ctx.colour, '#0d2642', 0.45))
  g.fillStyle = '#f0f5fa'
  g.textAlign = 'center'
  g.font = `700 14.5px ${CJK}`
  fillTextFit(g, ctx.profile.promoSubtitle, sidebarX / 2, 314, sidebarX - 20)

  // Right dark-glass cards with CRT green & line accent
  const cx = sidebarX + 6
  const cw = W - cx - 6
  const drawDarkCard = (y: number, ch: number, accent: string) => {
    roundRect(g, cx, y, cw, ch, 5)
    g.fillStyle = '#22303e'
    g.fill()
    g.strokeStyle = accent
    g.lineWidth = 2
    g.stroke()
  }

  drawDarkCard(48, 126, '#3cc65a')
  g.fillStyle = '#9be8ad'
  g.font = `700 16px ${CJK}`
  g.fillText('开往 Towards', cx + cw / 2, 72)
  g.fillStyle = '#ffffff'
  g.font = `700 24px ${CJK}`
  fillTextFit(g, ctx.route.tvToZh ?? ctx.route.toZh, cx + cw / 2, 114, cw - 16)
  g.fillStyle = '#c8d6e4'
  g.font = `600 12.5px ${SANS}`
  fillTextFit(g, ctx.route.tvToEn ?? ctx.route.toEn, cx + cw / 2, 146, cw - 16)

  drawDarkCard(184, 140, ctx.colour)
  g.fillStyle = '#ffd54f'
  g.font = `700 16px ${CJK}`
  g.fillText('下一站 Next', cx + cw / 2, 208)
  g.fillStyle = '#ffffff'
  g.font = `700 25px ${CJK}`
  fillTextFit(g, lbl.nextZh, cx + cw / 2, 252, cw - 16)
  g.fillStyle = '#c8d6e4'
  g.font = `600 12.5px ${SANS}`
  fillTextFit(g, lbl.nextEn, cx + cw / 2, 286, cw - 16)

  // Bottom dark-green ticker
  g.fillStyle = '#0e4d2c'
  g.fillRect(0, tickerY, W, H - tickerY)
  g.fillStyle = '#ffffff'
  g.textAlign = 'left'
  g.font = `700 21px ${CJK}`
  fillTextFit(g, ctx.profile.tickerText, 14, tickerY + (H - tickerY) / 2, W - 28)

  g.restore()
}

function drawChongqingGangwayScreen(
  g: CanvasRenderingContext2D,
  w: number,
  h: number,
  opts: TrainScreenOptions,
): void {
  drawStandardLedGangway(g, w, h, opts, {
    ledColor: '#ff6633',
    glowColor: 'rgba(255, 102, 51, 0.65)',
    subColor: '#66f28a',
    showLogo: true,
    linePill: true,
    showCarBox: true,
    dotPitch: 6,
  })
}

// ---------------------------------------------------------------------------
// 6. WUHAN METRO (`wuhan`)
// Ref: Line 7 U-track LCD, Line 2 royal-blue left-sidebar TV, Line 7 orange-red LED
// ---------------------------------------------------------------------------

function drawWuhanRouteScreen(
  g: CanvasRenderingContext2D,
  w: number,
  h: number,
  opts: TrainScreenOptions,
): void {
  const ctx = resolveScreenContext(opts)
  const style = cityStyleFor(ctx.city)
  const lineMeta = chineseLineName(ctx.lineId)
  const lbl = routeLabels(ctx)
  const W = TRAIN_ROUTE_SCREEN_W
  const H = TRAIN_ROUTE_SCREEN_H

  g.save()
  g.scale(w / W, h / H)

  // Crisp silver-white backlit LCD panel (matches Wuhan Line 7 photo!)
  const bg = g.createLinearGradient(0, 0, 0, H)
  bg.addColorStop(0, '#eef2f5')
  bg.addColorStop(1, '#dde4ea')
  g.fillStyle = bg
  g.fillRect(0, 0, W, H)

  // --- Signature Wuhan U-Shaped Wrap-Around Line Track ---
  const ux0 = 196
  const ux1 = W - 196
  const uyTop = 24
  const uyBot = 188
  const uRad = 26

  g.strokeStyle = ctx.colour
  g.lineWidth = 14
  g.lineCap = 'round'
  g.lineJoin = 'round'
  g.beginPath()
  g.moveTo(ux0, uyTop)
  g.lineTo(ux0, uyBot - uRad)
  g.quadraticCurveTo(ux0, uyBot, ux0 + uRad, uyBot)
  g.lineTo(ux1 - uRad, uyBot)
  g.quadraticCurveTo(ux1, uyBot, ux1, uyBot - uRad)
  g.lineTo(ux1, uyTop)
  g.stroke()

  // Left & Right Terminus labels outside the U-arms (exact match to Wuhan L7 & L4!)
  g.fillStyle = '#18222c'
  g.textAlign = 'right'
  g.textBaseline = 'middle'
  g.font = `700 22px ${CJK}`
  fillTextFit(g, ctx.route.fromZh, ux0 - 20, 44, 166)
  g.fillStyle = '#4e5d6a'
  g.font = `600 11.5px ${SANS}`
  fillTextFit(g, ctx.route.fromEn, ux0 - 20, 68, 166)
  g.fillStyle = '#60707e'
  g.font = `600 13px ${CJK}`
  g.fillText('起点站', ux0 - 20, 102)

  g.fillStyle = '#18222c'
  g.textAlign = 'left'
  g.font = `700 22px ${CJK}`
  fillTextFit(g, ctx.route.toZh, ux1 + 20, 44, 166)
  g.fillStyle = '#4e5d6a'
  g.font = `600 11.5px ${SANS}`
  fillTextFit(g, ctx.route.toEn, ux1 + 20, 68, 166)
  g.fillStyle = '#60707e'
  g.font = `600 13px ${CJK}`
  g.fillText('终点站', ux1 + 20, 102)

  // Decorative white pills on left/right vertical arms of U
  for (const vy of [44, 104]) {
    for (const vx of [ux0, ux1]) {
      roundRect(g, vx - 7, vy - 10, 14, 20, 5)
      g.fillStyle = '#ffffff'
      g.fill()
      g.strokeStyle = '#3a4856'
      g.lineWidth = 1.6
      g.stroke()
    }
  }

  // --- Interior Top Header Inside U-Frame (matches Wuhan L7 photo) ---
  drawMetroMark(g, 286, 36, 34, style.logoColour, ctx.city)
  g.fillStyle = '#16202a'
  g.textAlign = 'left'
  g.font = `700 23px ${CJK}`
  g.fillText(ctx.profile.brandZh, 314, 29)
  g.font = `600 10.5px ${SANS}`
  g.fillText(ctx.profile.brandEn, 315, 48)

  g.fillStyle = '#1d2730'
  g.textAlign = 'center'
  g.font = `700 24px ${CJK}`
  g.fillText(`武汉轨道交通${lineMeta.shortZh}`, 694, 34)

  g.textAlign = 'left'
  g.font = `700 23px ${CJK}`
  fillTextFit(g, `开往：${ctx.route.toZh}`, 940, 34, 340)

  // Red announcement line + compact opposite-door icon (matches Wuhan L7 photo!)
  g.fillStyle = '#d42020'
  g.textAlign = 'left'
  g.font = `700 24px ${CJK}`
  fillTextFit(g, `${lbl.zh}：${lbl.curr.zh}`, 314, 72, 380)
  if (lbl.curr.interchange) {
    g.font = `700 19px ${CJK}`
    g.fillText(`可换乘${lbl.curr.interchange.line}号线`, 710, 72)
  }

  drawDoorIndicatorIcon(g, 998, 72, 46, 30, 'other')
  g.fillStyle = '#b91e1e'
  g.font = `700 19px ${CJK}`
  g.fillText('对侧开门', 1030, 66)
  g.fillStyle = '#4c5966'
  g.font = `600 10.5px ${SANS}`
  g.fillText('Doors open at opposite', 1030, 84)

  // --- Bottom Horizontal Leg (`[prev | current | next]`) ---
  const xPrev = 480
  const xCurr = 768
  const xNext = 1056
  const hasPrev = ctx.route.stops[0].zh.length > 0
  const hasNext = ctx.route.stops[2].zh.length > 0

  if (hasPrev) {
    for (const ax of [594, 646]) drawRightChevron(g, ax, uyBot, 8, '#ffffff')
  }
  if (hasNext) {
    for (const ax of [890, 942]) drawRightChevron(g, ax, uyBot, 8, '#ffffff')
  }

  const stopXs = [xPrev, xCurr, xNext]
  for (let i = 0; i < 3; i++) {
    const st = ctx.route.stops[i]
    if (!st.zh) continue
    const cx = stopXs[i]
    const isPrev = i === 0
    const isCurr = i === 1

    // Red-bordered frame behind current station name (matches Wuhan L7 red vertical highlight box!)
    if (isCurr) {
      roundRect(g, cx - 108, 102, 216, 62, 6)
      g.fillStyle = '#fff3f0'
      g.fill()
      g.strokeStyle = '#d42020'
      g.lineWidth = 2.4
      g.stroke()
    }

    g.textAlign = 'center'
    g.textBaseline = 'middle'
    g.fillStyle = isPrev ? '#7c8792' : (isCurr ? '#c81c1c' : '#141d26')
    g.font = `700 ${isCurr ? 28 : 23}px ${CJK}`
    fillTextFit(g, st.zh, cx, 124, 200)
    if (st.en) {
      g.fillStyle = isPrev ? '#8c97a2' : (isCurr ? '#982020' : '#404c58')
      g.font = `600 ${isCurr ? 13 : 12}px ${SANS}`
      fillTextFit(g, st.en, cx, 150, 210)
    }

    // Rounded-square white capsule on U-track (matches Wuhan L7 photo!)
    roundRect(g, cx - 16, uyBot - 11, 32, 22, 6)
    g.fillStyle = isPrev ? '#d4dbe0' : (isCurr ? '#ffeb3b' : '#ffffff')
    g.fill()
    g.strokeStyle = isCurr ? '#d42020' : '#2a3744'
    g.lineWidth = isCurr ? 3 : 2
    g.stroke()

    if (st.interchange) {
      drawInterchangeBadge(g, cx + 38, uyBot, st.interchange.line, st.interchange.colour, 'circle')
    }
  }

  g.restore()
}

function drawWuhanTvScreen(
  g: CanvasRenderingContext2D,
  w: number,
  h: number,
  opts: TrainScreenOptions,
): void {
  // Authentic Wuhan L2 royal-blue PIS TV: deep blue top bar, LEFT cobalt-blue sidebar, RIGHT promo viewport!
  const ctx = resolveScreenContext(opts)
  const style = cityStyleFor(ctx.city)
  const lineMeta = chineseLineName(ctx.lineId)
  const lbl = routeLabels(ctx)
  const W = TRAIN_TV_SCREEN_W
  const H = TRAIN_TV_SCREEN_H

  g.save()
  g.scale(w / W, h / H)

  const leftW = 192
  const footerY = 342

  // Deep royal navy background
  g.fillStyle = '#0c235c'
  g.fillRect(0, 0, W, H)

  // Top blue banner (`M 武汉地铁  武汉轨道交通X号线欢迎您`)
  const topGrad = g.createLinearGradient(0, 0, W, 0)
  topGrad.addColorStop(0, '#143b8c')
  topGrad.addColorStop(1, '#2056b8')
  g.fillStyle = topGrad
  g.fillRect(0, 0, W, 42)
  roundRect(g, 10, 7, 34, 28, 5)
  g.fillStyle = 'rgba(255, 255, 255, 0.94)'
  g.fill()
  drawMetroMark(g, 27, 21, 24, style.logoColour, ctx.city)
  g.fillStyle = '#ffffff'
  g.textAlign = 'left'
  g.textBaseline = 'middle'
  g.font = `700 18px ${CJK}`
  fillTextFit(g, `${ctx.profile.brandZh}   武汉轨道交通${lineMeta.shortZh}欢迎您`, 52, 21, W - 64)

  // Left cobalt-blue stacked cards
  const drawBlueBox = (y: number, ch: number, gradTop: string, gradBot: string) => {
    const gr = g.createLinearGradient(0, y, 0, y + ch)
    gr.addColorStop(0, gradTop)
    gr.addColorStop(1, gradBot)
    g.fillStyle = gr
    g.fillRect(6, y, leftW - 12, ch)
    g.strokeStyle = '#6da6ff'
    g.lineWidth = 1.4
    g.strokeRect(6, y, leftW - 12, ch)
  }

  // Date/time card
  drawBlueBox(48, 66, '#1f53b5', '#153a86')
  g.fillStyle = '#e8f2ff'
  g.textAlign = 'center'
  g.font = `600 14px ${CJK}`
  fillTextFit(g, ctx.dateText, leftW / 2, 68, leftW - 20)
  g.font = `700 18px ${SANS}`
  g.fillText(ctx.timeText, leftW / 2, 96)

  // Direction card (`本车方向 From -> To`)
  drawBlueBox(120, 82, '#2460cc', '#184299')
  g.fillStyle = '#cce2ff'
  g.font = `700 13.5px ${CJK}`
  g.fillText('本车方向', leftW / 2, 138)
  g.fillStyle = '#ffffff'
  g.font = `700 16px ${CJK}`
  fillTextFit(g, `${ctx.route.fromZh} → ${ctx.route.tvToZh ?? ctx.route.toZh}`, leftW / 2, 174, leftW - 20)

  // Station card (`当前站 / 下一站`)
  drawBlueBox(208, 128, '#1a49a6', '#103178')
  g.fillStyle = '#ffe066'
  g.font = `700 20px ${CJK}`
  g.fillText(lbl.zh, leftW / 2, 234)
  g.fillStyle = '#cce2ff'
  g.font = `600 12px ${SANS}`
  g.fillText(lbl.en, leftW / 2, 254)
  g.fillStyle = '#ffffff'
  g.font = `700 24px ${CJK}`
  fillTextFit(g, lbl.nextZh, leftW / 2, 288, leftW - 20)
  g.fillStyle = '#d6e8ff'
  g.font = `600 12.5px ${SANS}`
  fillTextFit(g, lbl.nextEn, leftW / 2, 316, leftW - 20)

  // Right promo video
  drawTunnelPromoFrame(g, leftW + 4, 48, W - leftW - 10, 260, '#144296')
  g.fillStyle = '#ffffff'
  g.font = `700 14px ${CJK}`
  fillTextFit(g, ctx.profile.promoSubtitle, leftW + (W - leftW) / 2, 326, W - leftW - 20)

  // Bottom cobalt ticker bar
  g.fillStyle = '#1748a8'
  g.fillRect(0, footerY, W, H - footerY)
  g.fillStyle = '#ffffff'
  g.textAlign = 'left'
  g.font = `700 20px ${CJK}`
  fillTextFit(g, ctx.profile.tickerText, 12, footerY + (H - footerY) / 2, W - 24)

  g.restore()
}

function drawWuhanGangwayScreen(
  g: CanvasRenderingContext2D,
  w: number,
  h: number,
  opts: TrainScreenOptions,
): void {
  // Authentic Wuhan L7 glowing orange-red dot-matrix LED!
  drawStandardLedGangway(g, w, h, opts, {
    ledColor: '#ff4e26',
    glowColor: 'rgba(255, 78, 38, 0.72)',
    subColor: '#ff7648',
    showLogo: false,
    showCarBox: false,
    dotPitch: 6,
  })
}

// ---------------------------------------------------------------------------
// 7. NANJING METRO (`nanjing`)
// Ref: Line 1 / Line 3 warm-ivory glowing-dot LED bar + Line 5 orange LED
// ---------------------------------------------------------------------------

function drawNanjingRouteScreen(
  g: CanvasRenderingContext2D,
  w: number,
  h: number,
  opts: TrainScreenOptions,
): void {
  const ctx = resolveScreenContext(opts)
  const style = cityStyleFor(ctx.city)
  const lineMeta = chineseLineName(ctx.lineId)
  const lbl = routeLabels(ctx)
  const W = TRAIN_ROUTE_SCREEN_W
  const H = TRAIN_ROUTE_SCREEN_H

  g.save()
  g.scale(w / W, h / H)

  // Warm ivory / champagne-white backlit panel (exact match to Nanjing L1/L3/L5 photos!)
  const bg = g.createLinearGradient(0, 0, 0, H)
  bg.addColorStop(0, '#f5f2ea')
  bg.addColorStop(1, '#e8e4da')
  g.fillStyle = bg
  g.fillRect(0, 0, W, H)

  // Subtle thin perimeter line
  g.strokeStyle = '#c8c2b4'
  g.lineWidth = 2
  g.strokeRect(8, 8, W - 16, H - 16)

  // --- Far-Left Green Illuminated Door-Open Box (`此侧门开 Doors Open On This Side`) ---
  g.fillStyle = '#1b2024'
  g.textAlign = 'center'
  g.textBaseline = 'middle'
  g.font = `700 22px ${CJK}`
  g.fillText('此侧门开', 102, 46)
  drawDoorIndicatorIcon(g, 102, 114, 72, 72, 'this', '#19c23b')
  g.fillStyle = '#2c343c'
  g.font = `600 13px ${SANS}`
  g.fillText('Doors Open', 102, 174)
  g.fillText('On This Side', 102, 192)

  // --- Far-Right Red Plum-Blossom Nanjing Metro Logo + Square Line Number Badge ---
  drawMetroMark(g, W - 168, 52, 34, style.logoColour, ctx.city)
  g.fillStyle = '#181e24'
  g.textAlign = 'left'
  g.font = `700 24px ${CJK}`
  g.fillText(ctx.profile.brandZh, W - 140, 44)
  g.font = `600 12px ${SANS}`
  g.fillText(ctx.profile.brandEn, W - 140, 64)

  // Signature square line badge (matches Nanjing L5)
  roundRect(g, W - 186, 94, 52, 52, 6)
  g.fillStyle = ctx.colour
  g.fill()
  g.fillStyle = contrastInk(ctx.colour)
  g.textAlign = 'center'
  g.font = `700 30px ${SANS}`
  fillTextFit(g, lineMeta.badgeNum, W - 160, 121, 44)

  g.fillStyle = '#252e36'
  g.textAlign = 'left'
  g.font = `700 16px ${CJK}`
  g.fillText('开往', W - 122, 108)
  g.font = `700 20px ${CJK}`
  fillTextFit(g, ctx.route.toZh, W - 122, 134, 104)

  // Top center status pill (`下一站 / 当前站`)
  g.fillStyle = '#333d46'
  g.textAlign = 'center'
  g.font = `700 20px ${CJK}`
  fillTextFit(g, `${lbl.zh}：${lbl.curr.zh}   (${ctx.route.fromZh} → ${ctx.route.toZh})`, 768, 32, 820)

  // --- Signature Thick Continuous Line-Colored LED Track Bar ---
  const trackY = 122
  const barX0 = 222
  const barX1 = W - 230
  roundRect(g, barX0, trackY - 14, barX1 - barX0, 28, 14)
  g.fillStyle = ctx.colour
  g.fill()

  const xPrev = 440
  const xCurr = 768
  const xNext = 1096
  const hasPrev = ctx.route.stops[0].zh.length > 0
  const hasNext = ctx.route.stops[2].zh.length > 0

  // Inner dark arrows inside thick track bar (exact match to Nanjing L1/L3!)
  if (hasPrev) {
    for (const ax of [550, 604, 658]) drawRightChevron(g, ax, trackY, 8, '#e8f5e9')
  }
  if (hasNext) {
    for (const ax of [878, 932, 986]) drawRightChevron(g, ax, trackY, 8, '#36ff5c')
  }

  const stopXs = [xPrev, xCurr, xNext]
  for (let i = 0; i < 3; i++) {
    const st = ctx.route.stops[i]
    if (!st.zh) continue
    const cx = stopXs[i]
    const isPrev = i === 0
    const isCurr = i === 1

    // Glowing LED lamp inside thick line bar (unlit grey passed, vivid red halo current, glowing green upcoming!)
    if (isCurr) {
      const glow = g.createRadialGradient(cx, trackY, 4, cx, trackY, 26)
      glow.addColorStop(0, 'rgba(255, 36, 36, 0.95)')
      glow.addColorStop(0.55, 'rgba(255, 48, 32, 0.55)')
      glow.addColorStop(1, 'rgba(255, 48, 32, 0)')
      g.fillStyle = glow
      g.beginPath()
      g.arc(cx, trackY, 26, 0, Math.PI * 2)
      g.fill()
    }
    g.fillStyle = isPrev ? '#cfd6dc' : (isCurr ? '#ff2a2a' : '#24f04c')
    g.beginPath()
    g.arc(cx, trackY, isCurr ? 11 : 9, 0, Math.PI * 2)
    g.fill()
    g.strokeStyle = '#ffffff'
    g.lineWidth = 2.4
    g.stroke()

    if (st.interchange) {
      drawInterchangeBadge(g, cx, 78, st.interchange.line, st.interchange.colour, 'circle')
    }

    // Crisp Nanjing station labels below bar
    g.textAlign = 'center'
    g.textBaseline = 'middle'
    g.fillStyle = isPrev ? '#7b828a' : (isCurr ? '#c41620' : '#182026')
    g.font = `700 ${isCurr ? 32 : 25}px ${CJK}`
    fillTextFit(g, st.zh, cx, 168, 280)
    if (st.en) {
      g.fillStyle = isPrev ? '#9298a0' : (isCurr ? '#981e24' : '#424c56')
      g.font = `600 ${isCurr ? 14 : 12.5}px ${SANS}`
      fillTextFit(g, st.en.toUpperCase(), cx, 198, 290)
    }
  }

  g.restore()
}

function drawNanjingTvScreen(
  g: CanvasRenderingContext2D,
  w: number,
  h: number,
  opts: TrainScreenOptions,
): void {
  const ctx = resolveScreenContext(opts)
  const lineMeta = chineseLineName(ctx.lineId)
  const lbl = routeLabels(ctx)
  const W = TRAIN_TV_SCREEN_W
  const H = TRAIN_TV_SCREEN_H

  g.save()
  g.scale(w / W, h / H)

  const sidebarX = 460
  const tickerY = 332

  g.fillStyle = '#efeae0'
  g.fillRect(0, 0, W, H)

  // Nanjing crimson plum-blossom top bar
  g.fillStyle = '#b71c2b'
  g.fillRect(0, 0, W, 42)
  drawMetroMark(g, 28, 21, 26, '#ffffff', ctx.city)
  g.fillStyle = '#ffffff'
  g.textAlign = 'left'
  g.textBaseline = 'middle'
  g.font = `700 18px ${CJK}`
  g.fillText(`${ctx.profile.brandZh}  ${lineMeta.shortZh}`, 48, 21)
  g.textAlign = 'right'
  g.font = `600 13.5px ${SANS}`
  g.fillText(`${ctx.dateText}  ${ctx.timeText}`, W - 12, 21)

  drawTunnelPromoFrame(g, 6, 48, sidebarX - 12, 246, '#7a192a')
  g.fillStyle = '#241a1c'
  g.textAlign = 'center'
  g.font = `700 14.5px ${CJK}`
  fillTextFit(g, ctx.profile.promoSubtitle, sidebarX / 2, 314, sidebarX - 20)

  const cx = sidebarX + 6
  const cw = W - cx - 6
  const drawCard = (y: number, ch: number) => {
    roundRect(g, cx, y, cw, ch, 5)
    g.fillStyle = '#faf8f3'
    g.fill()
    g.strokeStyle = '#d2c8ba'
    g.lineWidth = 1.6
    g.stroke()
  }

  drawCard(48, 126)
  g.fillStyle = '#9c1b29'
  g.font = `700 16px ${CJK}`
  g.fillText('开往 Towards', cx + cw / 2, 72)
  g.fillStyle = '#181e24'
  g.font = `700 24px ${CJK}`
  fillTextFit(g, ctx.route.tvToZh ?? ctx.route.toZh, cx + cw / 2, 114, cw - 16)
  g.fillStyle = '#5a524a'
  g.font = `600 12.5px ${SANS}`
  fillTextFit(g, ctx.route.tvToEn ?? ctx.route.toEn, cx + cw / 2, 146, cw - 16)

  drawCard(184, 140)
  g.fillStyle = ctx.colour
  g.fillRect(cx + 12, 184, cw - 24, 5)
  g.fillStyle = '#9c1b29'
  g.font = `700 16px ${CJK}`
  g.fillText('下一站 Next', cx + cw / 2, 210)
  g.fillStyle = '#161b20'
  g.font = `700 25px ${CJK}`
  fillTextFit(g, lbl.nextZh, cx + cw / 2, 254, cw - 16)
  g.fillStyle = '#5a524a'
  g.font = `600 12.5px ${SANS}`
  fillTextFit(g, lbl.nextEn, cx + cw / 2, 288, cw - 16)

  g.fillStyle = '#9c1b29'
  g.fillRect(0, tickerY, W, H - tickerY)
  g.fillStyle = '#ffffff'
  g.textAlign = 'left'
  g.font = `700 21px ${CJK}`
  fillTextFit(g, ctx.profile.tickerText, 14, tickerY + (H - tickerY) / 2, W - 28)

  g.restore()
}

function drawNanjingGangwayScreen(
  g: CanvasRenderingContext2D,
  w: number,
  h: number,
  opts: TrainScreenOptions,
): void {
  // Authentic Nanjing L5 warm amber-orange dot-matrix LED!
  drawStandardLedGangway(g, w, h, opts, {
    ledColor: '#ff6e28',
    glowColor: 'rgba(255, 110, 40, 0.68)',
    subColor: '#ff9642',
    showLogo: true,
    linePill: false,
    showCarBox: false,
    dotPitch: 6,
  })
}

// ---------------------------------------------------------------------------
// 8. TIANJIN METRO (`tianjin`)
// Ref: Line 10 modern crisp LCD + Line 3 royal-blue right-sidebar TV
// ---------------------------------------------------------------------------

function drawTianjinRouteScreen(
  g: CanvasRenderingContext2D,
  w: number,
  h: number,
  opts: TrainScreenOptions,
): void {
  const ctx = resolveScreenContext(opts)
  const style = cityStyleFor(ctx.city)
  const lineMeta = chineseLineName(ctx.lineId)
  const lbl = routeLabels(ctx)
  const W = TRAIN_ROUTE_SCREEN_W
  const H = TRAIN_ROUTE_SCREEN_H

  g.save()
  g.scale(w / W, h / H)

  // Clean bright Tianjin Line 10 white-silver LCD backdrop
  const bg = g.createLinearGradient(0, 0, 0, H)
  bg.addColorStop(0, '#f4f7fa')
  bg.addColorStop(1, '#e4ebf2')
  g.fillStyle = bg
  g.fillRect(0, 0, W, H)

  // --- Top Header Split Bar (matches Tianjin L10 photo) ---
  const hdrH = 58
  // Left line-colored header accent block with Tianjin mark + line + time
  g.fillStyle = ctx.colour
  g.fillRect(0, 0, 404, hdrH)
  const hdrInk = contrastInk(ctx.colour)
  g.fillStyle = 'rgba(255, 255, 255, 0.94)'
  g.beginPath()
  g.arc(42, 29, 20, 0, Math.PI * 2)
  g.fill()
  drawMetroMark(g, 42, 29, 30, style.logoColour, ctx.city)
  g.fillStyle = hdrInk
  g.textAlign = 'left'
  g.textBaseline = 'middle'
  g.font = `700 22px ${CJK}`
  g.fillText(`${ctx.profile.brandZh} ${lineMeta.shortZh}`, 68, 22)
  g.font = `600 12px ${SANS}`
  g.fillText(`${ctx.profile.brandEn}  ·  ${ctx.timeText.slice(0, 5)}`, 68, 43)

  // Center white header section: Next / Current station
  g.fillStyle = '#ffffff'
  g.fillRect(404, 0, 616, hdrH)
  g.fillStyle = '#4c5c6a'
  g.font = `700 20px ${CJK}`
  g.fillText(lbl.zh, 432, 21)
  g.font = `600 11.5px ${SANS}`
  g.fillText(lbl.en, 432, 42)
  g.fillStyle = '#111a24'
  g.textAlign = 'center'
  g.font = `700 30px ${CJK}`
  fillTextFit(g, lbl.curr.zh, 764, 22, 440)
  if (lbl.curr.en) {
    g.fillStyle = '#495a6a'
    g.font = `600 12.5px ${SANS}`
    fillTextFit(g, lbl.curr.en.toUpperCase(), 764, 44, 440)
  }

  // Right pale-blue header section: Terminus
  g.fillStyle = '#dce6f0'
  g.fillRect(1020, 0, W - 1020, hdrH)
  g.fillStyle = '#364a5e'
  g.textAlign = 'left'
  g.font = `700 19px ${CJK}`
  g.fillText('终点站', 1044, 21)
  g.font = `600 11px ${SANS}`
  g.fillText('Terminal Station', 1044, 42)
  g.fillStyle = '#101d2a'
  g.font = `700 26px ${CJK}`
  fillTextFit(g, ctx.route.toZh, 1172, 22, 340)
  if (ctx.route.toEn) {
    g.fillStyle = '#46586a'
    g.font = `600 12px ${SANS}`
    fillTextFit(g, ctx.route.toEn.toUpperCase(), 1172, 44, 340)
  }

  g.fillStyle = '#c4d0dc'
  g.fillRect(0, hdrH, W, 2)

  // --- Far-Left Door Indicator Box (exact match to Tianjin L10 photo!) ---
  roundRect(g, 18, hdrH + 14, 152, H - hdrH - 26, 8)
  g.fillStyle = '#ffffff'
  g.fill()
  g.strokeStyle = '#bcc8d4'
  g.lineWidth = 1.6
  g.stroke()
  drawDoorIndicatorIcon(g, 94, 116, 62, 54, 'this', '#1d8a42')
  g.fillStyle = '#18222c'
  g.textAlign = 'center'
  g.font = `700 17px ${CJK}`
  g.fillText('本侧开门', 94, 168)
  g.fillStyle = '#536270'
  g.font = `600 10px ${SANS}`
  g.fillText('Doors open this side', 94, 188)

  // --- Route Strip (`[prev | current | next]`) ---
  const trackY = 128
  const xPrev = 436
  const xCurr = 836
  const xNext = 1236
  const hasPrev = ctx.route.stops[0].zh.length > 0
  const hasNext = ctx.route.stops[2].zh.length > 0

  if (hasPrev) {
    g.fillStyle = '#a4b2c0'
    g.fillRect(216, trackY - 6, xPrev - 216, 12)
  }
  const activeStart = hasPrev ? xPrev : xCurr - 100
  const activeEnd = hasNext ? W - 64 : xCurr + 100
  g.fillStyle = ctx.colour
  g.fillRect(activeStart, trackY - 6, activeEnd - activeStart, 12)

  if (hasPrev) {
    for (const ax of [580, 636, 692]) drawRightChevron(g, ax, trackY, 8, '#ffffff')
  }
  if (hasNext) {
    for (const ax of [980, 1036, 1092]) drawRightChevron(g, ax, trackY, 8, '#ffffff')
  }

  const stopXs = [xPrev, xCurr, xNext]
  for (let i = 0; i < 3; i++) {
    const st = ctx.route.stops[i]
    if (!st.zh) continue
    const cx = stopXs[i]
    const isPrev = i === 0
    const isCurr = i === 1

    if (st.interchange) {
      drawInterchangeBadge(g, cx, 88, st.interchange.line, st.interchange.colour, 'pill')
    }

    const r = isCurr ? 19 : 14
    if (isCurr) {
      const glow = g.createRadialGradient(cx, trackY, 6, cx, trackY, 32)
      glow.addColorStop(0, 'rgba(245, 166, 22, 0.65)')
      glow.addColorStop(1, 'rgba(245, 166, 22, 0)')
      g.fillStyle = glow
      g.beginPath()
      g.arc(cx, trackY, 32, 0, Math.PI * 2)
      g.fill()
    }
    g.fillStyle = '#ffffff'
    g.beginPath()
    g.arc(cx, trackY, r, 0, Math.PI * 2)
    g.fill()
    g.strokeStyle = isPrev ? '#9aa6b2' : (isCurr ? '#e67e22' : ctx.colour)
    g.lineWidth = isCurr ? 6 : 4.5
    g.stroke()

    g.textAlign = 'center'
    g.textBaseline = 'middle'
    g.fillStyle = isPrev ? '#7d8a96' : (isCurr ? '#c0392b' : '#15202b')
    g.font = `700 ${isCurr ? 31 : 25}px ${CJK}`
    fillTextFit(g, st.zh, cx, 170, 310)
    if (st.en) {
      g.fillStyle = isPrev ? '#909ca8' : (isCurr ? '#8c2b20' : '#465462')
      g.font = `600 ${isCurr ? 14 : 12.5}px ${SANS}`
      fillTextFit(g, st.en.toUpperCase(), cx, 198, 320)
    }
  }

  g.restore()
}

function drawTianjinTvScreen(
  g: CanvasRenderingContext2D,
  w: number,
  h: number,
  opts: TrainScreenOptions,
): void {
  // Authentic Tianjin L3 royal-blue TV: top slim bilingual strip, RIGHT cobalt-blue cards, LEFT blue-framed video!
  const ctx = resolveScreenContext(opts)
  const style = cityStyleFor(ctx.city)
  const lbl = routeLabels(ctx)
  const W = TRAIN_TV_SCREEN_W
  const H = TRAIN_TV_SCREEN_H

  g.save()
  g.scale(w / W, h / H)

  const sidebarX = 468
  const tickerY = 338

  g.fillStyle = '#0f3070'
  g.fillRect(0, 0, W, H)

  // Slim top royal-blue strip (`To: ... | Next Stop: ...` from Tianjin L3 photo!)
  g.fillStyle = '#1b50ad'
  g.fillRect(0, 0, W, 34)
  g.fillStyle = '#ffffff'
  g.textAlign = 'left'
  g.textBaseline = 'middle'
  g.font = `600 13.5px ${SANS}`
  fillTextFit(g, `To: ${ctx.route.tvToEn ?? ctx.route.toEn}`, 14, 17, 290)
  g.fillStyle = '#8ec0ff'
  g.fillRect(318, 6, 2, 22)
  g.fillStyle = '#ffffff'
  fillTextFit(g, `Next Stop: ${lbl.nextEn}`, 332, 17, 295)

  // Left promo video
  drawTunnelPromoFrame(g, 8, 42, sidebarX - 16, 260, '#144fa6')
  g.fillStyle = '#e8f3ff'
  g.textAlign = 'center'
  g.font = `700 14.5px ${CJK}`
  fillTextFit(g, ctx.profile.promoSubtitle, sidebarX / 2, 320, sidebarX - 20)

  // Right stacked cobalt-blue cards (`列车开往`, `下一站`, date/clock)
  const cx = sidebarX + 4
  const cw = W - cx - 8
  const drawCard = (y: number, ch: number) => {
    const gr = g.createLinearGradient(0, y, 0, y + ch)
    gr.addColorStop(0, '#2764c9')
    gr.addColorStop(1, '#19479c')
    g.fillStyle = gr
    roundRect(g, cx, y, cw, ch, 4)
    g.fill()
    g.strokeStyle = '#7bb4ff'
    g.lineWidth = 1.4
    g.stroke()
  }

  drawCard(42, 92)
  g.fillStyle = 'rgba(255, 255, 255, 0.94)'
  g.beginPath()
  g.arc(cx + 26, 64, 14, 0, Math.PI * 2)
  g.fill()
  drawMetroMark(g, cx + 26, 64, 20, style.logoColour, ctx.city)
  g.fillStyle = '#cce3ff'
  g.textAlign = 'center'
  g.font = `700 14px ${CJK}`
  g.fillText('列车开往', cx + cw / 2 + 10, 64)
  g.fillStyle = '#ffffff'
  g.font = `700 22px ${CJK}`
  fillTextFit(g, ctx.route.tvToZh ?? ctx.route.toZh, cx + cw / 2, 108, cw - 14)

  drawCard(142, 102)
  g.fillStyle = '#ffe066'
  g.font = `700 15px ${CJK}`
  g.fillText('下一站', cx + cw / 2, 164)
  g.fillStyle = '#ffffff'
  g.font = `700 24px ${CJK}`
  fillTextFit(g, lbl.nextZh, cx + cw / 2, 208, cw - 14)

  drawCard(252, 80)
  g.fillStyle = '#d8ebff'
  g.font = `600 13px ${CJK}`
  fillTextFit(g, ctx.dateText, cx + cw / 2, 276, cw - 14)
  g.fillStyle = '#ffffff'
  g.font = `700 20px ${SANS}`
  g.fillText(ctx.timeText, cx + cw / 2, 308)

  // Bottom navy ticker
  g.fillStyle = '#123a82'
  g.fillRect(0, tickerY, W, H - tickerY)
  g.fillStyle = '#ffffff'
  g.textAlign = 'left'
  g.font = `700 20px ${CJK}`
  fillTextFit(g, ctx.profile.tickerText, 12, tickerY + (H - tickerY) / 2, W - 24)

  g.restore()
}

function drawTianjinGangwayScreen(
  g: CanvasRenderingContext2D,
  w: number,
  h: number,
  opts: TrainScreenOptions,
): void {
  drawStandardLedGangway(g, w, h, opts, {
    ledColor: '#ffb732',
    glowColor: 'rgba(255, 175, 42, 0.62)',
    subColor: '#ff7048',
    showLogo: true,
    linePill: true,
    showCarBox: false,
    dotPitch: 6,
  })
}

// ---------------------------------------------------------------------------
// 9. HANGZHOU METRO (`hangzhou`)
// Ref: Line 10 / Line 7 outer rounded line-color frame + numbered circles +
// golden-yellow current node + BOTH-side door icons + Line 5 CYAN gangway LCD!
// ---------------------------------------------------------------------------

function drawHangzhouRouteScreen(
  g: CanvasRenderingContext2D,
  w: number,
  h: number,
  opts: TrainScreenOptions,
): void {
  const ctx = resolveScreenContext(opts)
  const style = cityStyleFor(ctx.city)
  const lineMeta = chineseLineName(ctx.lineId)
  const lbl = routeLabels(ctx)
  const W = TRAIN_ROUTE_SCREEN_W
  const H = TRAIN_ROUTE_SCREEN_H

  g.save()
  g.scale(w / W, h / H)

  // Crisp pale ice-mint canvas (exact match to Hangzhou L10 & L7 photos!)
  const bg = g.createLinearGradient(0, 0, W, H)
  bg.addColorStop(0, '#e3f0ee')
  bg.addColorStop(0.5, '#eef6f5')
  bg.addColorStop(1, '#e1eeec')
  g.fillStyle = bg
  g.fillRect(0, 0, W, H)

  // Signature Hangzhou full-perimeter rounded border in line color!
  roundRect(g, 10, 8, W - 20, H - 16, 16)
  g.strokeStyle = ctx.colour
  g.lineWidth = 4
  g.stroke()

  // --- Top Header Inside Rounded Frame ---
  drawMetroMark(g, 54, 38, 32, style.logoColour, ctx.city)
  g.fillStyle = '#18242c'
  g.textAlign = 'left'
  g.textBaseline = 'middle'
  g.font = `700 22px ${CJK}`
  g.fillText(ctx.profile.brandZh, 78, 31)
  g.font = `600 10px ${SANS}`
  g.fillText(ctx.profile.brandEn, 79, 48)

  // Solid line-colored rounded pill (`10号线 Line 10`)
  roundRect(g, 188, 20, 82, 36, 6)
  g.fillStyle = ctx.colour
  g.fill()
  g.fillStyle = contrastInk(ctx.colour)
  g.textAlign = 'center'
  g.font = `700 17px ${CJK}`
  g.fillText(lineMeta.shortZh, 229, 32)
  g.font = `600 10px ${SANS}`
  g.fillText(lineMeta.shortEn, 229, 47)

  // Service Hotline (`服务热线 0571-96600` — visible on every Hangzhou LCD!)
  g.fillStyle = '#25333d'
  g.textAlign = 'left'
  g.font = `700 14px ${CJK}`
  g.fillText('服务热线', 284, 30)
  g.font = `600 10px ${SANS}`
  g.fillText('Service Hotline', 284, 46)
  g.font = `700 17px ${SANS}`
  g.fillText(ctx.profile.hotline ?? '0571-96600', 362, 38)

  // Center live status (`当前站 / 下一站` + direction)
  g.fillStyle = '#18242c'
  g.textAlign = 'center'
  g.font = `700 22px ${CJK}`
  fillTextFit(g, `${lbl.zh}：${lbl.curr.zh}   ·   开往 ${ctx.route.toZh}`, 820, 38, 520)

  // Top-right date/time (`2026-12-26  09:17:13`)
  g.fillStyle = '#1c2832'
  g.textAlign = 'right'
  g.font = `700 17px ${SANS}`
  g.fillText(`2026-12-26   ${ctx.timeText}`, W - 30, 38)

  // --- BOTH Left & Right Bottom Corner Door-Open Indicators (signature Hangzhou symmetry!) ---
  for (const dx of [94, W - 94]) {
    // Crisp green downward arrow (matches Hangzhou L10 photo!)
    g.fillStyle = '#18a848'
    g.beginPath()
    g.moveTo(dx - 11, 102)
    g.lineTo(dx + 11, 102)
    g.lineTo(dx + 11, 130)
    g.lineTo(dx + 22, 130)
    g.lineTo(dx, 156)
    g.lineTo(dx - 22, 130)
    g.lineTo(dx - 11, 130)
    g.closePath()
    g.fill()

    g.fillStyle = '#142028'
    g.textAlign = 'center'
    g.font = `700 18px ${CJK}`
    g.fillText('本侧开门', dx, 174)
    g.fillStyle = '#40505c'
    g.font = `600 10px ${SANS}`
    g.fillText('Doors open on this side', dx, 194)
  }

  // --- Center Track with Numbered Circles & Golden-Yellow Active Station ---
  const trackY = 148
  const xPrev = 440
  const xCurr = 768
  const xNext = 1096
  const hasPrev = ctx.route.stops[0].zh.length > 0
  const hasNext = ctx.route.stops[2].zh.length > 0

  if (hasPrev) {
    g.fillStyle = '#9aa8b2'
    g.fillRect(236, trackY - 6, xPrev - 236, 12)
  }
  const activeStart = hasPrev ? xPrev : xCurr - 100
  const activeEnd = hasNext ? W - 236 : xCurr + 100
  g.fillStyle = ctx.colour
  g.fillRect(activeStart, trackY - 6, activeEnd - activeStart, 12)

  if (hasPrev) {
    for (const ax of [554, 608, 662]) drawRightChevron(g, ax, trackY, 8, '#ffe033')
  }
  if (hasNext) {
    for (const ax of [874, 928, 982]) drawRightChevron(g, ax, trackY, 8, '#ffffff')
  }

  const stopXs = [xPrev, xCurr, xNext]
  for (let i = 0; i < 3; i++) {
    const st = ctx.route.stops[i]
    if (!st.zh) continue
    const cx = stopXs[i]
    const isPrev = i === 0
    const isCurr = i === 1

    // Station names above track; current station in bold Hangzhou crimson-red!
    g.textAlign = 'center'
    g.textBaseline = 'middle'
    g.fillStyle = isPrev ? '#758590' : (isCurr ? '#d62222' : '#142028')
    g.font = `700 ${isCurr ? 32 : 25}px ${CJK}`
    fillTextFit(g, st.zh, cx, 88, 280)
    if (st.en) {
      g.fillStyle = isPrev ? '#8896a0' : (isCurr ? '#b22020' : '#40505c')
      g.font = `600 ${isCurr ? 14.5 : 13}px ${SANS}`
      fillTextFit(g, st.en, cx, 114, 290)
    }

    // Numbered circular station node (golden-yellow fill on current station — exact match to Hangzhou L10/L7!)
    const r = isCurr ? 20 : 15
    g.fillStyle = isCurr ? '#ffe028' : '#ffffff'
    g.beginPath()
    g.arc(cx, trackY, r, 0, Math.PI * 2)
    g.fill()
    g.strokeStyle = isPrev ? '#7c8a94' : (isCurr ? '#18242c' : '#25323c')
    g.lineWidth = isCurr ? 3.2 : 2.2
    g.stroke()

    g.fillStyle = '#141e26'
    g.font = `700 ${isCurr ? 17 : 13.5}px ${SANS}`
    g.fillText(String(Number.parseInt(st.code, 10) || (10 + i)), cx, trackY + 1)

    if (st.interchange) {
      drawInterchangeBadge(g, cx, 188, st.interchange.line, st.interchange.colour, 'pill')
    }
  }

  g.restore()
}

function drawHangzhouTvScreen(
  g: CanvasRenderingContext2D,
  w: number,
  h: number,
  opts: TrainScreenOptions,
): void {
  const ctx = resolveScreenContext(opts)
  const style = cityStyleFor(ctx.city)
  const lineMeta = chineseLineName(ctx.lineId)
  const lbl = routeLabels(ctx)
  const W = TRAIN_TV_SCREEN_W
  const H = TRAIN_TV_SCREEN_H

  g.save()
  g.scale(w / W, h / H)

  const sidebarX = 462
  const tickerY = 332

  g.fillStyle = '#e5f2f1'
  g.fillRect(0, 0, W, H)

  // Clean white header with Hangzhou logo & line pill
  g.fillStyle = '#ffffff'
  g.fillRect(0, 0, W, 42)
  g.fillStyle = '#00a3b5'
  g.fillRect(0, 40, W, 3)
  drawMetroMark(g, 28, 21, 26, style.logoColour, ctx.city)
  g.fillStyle = '#16242c'
  g.textAlign = 'left'
  g.textBaseline = 'middle'
  g.font = `700 18px ${CJK}`
  g.fillText(ctx.profile.brandZh, 48, 21)
  roundRect(g, 134, 8, 86, 26, 5)
  g.fillStyle = ctx.colour
  g.fill()
  g.fillStyle = contrastInk(ctx.colour)
  g.textAlign = 'center'
  g.font = `700 14px ${CJK}`
  g.fillText(lineMeta.shortZh, 177, 21)
  g.fillStyle = '#405460'
  g.textAlign = 'right'
  g.font = `600 13.5px ${SANS}`
  g.fillText(`${ctx.dateText}  ${ctx.timeText}`, W - 12, 21)

  drawTunnelPromoFrame(g, 6, 48, sidebarX - 12, 246, '#007a8c')
  g.fillStyle = '#162830'
  g.textAlign = 'center'
  g.font = `700 14.5px ${CJK}`
  fillTextFit(g, ctx.profile.promoSubtitle, sidebarX / 2, 314, sidebarX - 20)

  const cx = sidebarX + 6
  const cw = W - cx - 6
  const drawCard = (y: number, ch: number) => {
    roundRect(g, cx, y, cw, ch, 6)
    g.fillStyle = '#ffffff'
    g.fill()
    g.strokeStyle = '#00a3b5'
    g.lineWidth = 1.8
    g.stroke()
  }

  drawCard(48, 126)
  g.fillStyle = '#007a8c'
  g.font = `700 16px ${CJK}`
  g.fillText('开往 Towards', cx + cw / 2, 72)
  g.fillStyle = '#142028'
  g.font = `700 24px ${CJK}`
  fillTextFit(g, ctx.route.tvToZh ?? ctx.route.toZh, cx + cw / 2, 114, cw - 14)
  g.fillStyle = '#4a5c68'
  g.font = `600 12.5px ${SANS}`
  fillTextFit(g, ctx.route.tvToEn ?? ctx.route.toEn, cx + cw / 2, 146, cw - 14)

  drawCard(184, 140)
  g.fillStyle = '#d62222'
  g.font = `700 16px ${CJK}`
  g.fillText('下一站 Next', cx + cw / 2, 208)
  g.fillStyle = '#142028'
  g.font = `700 25px ${CJK}`
  fillTextFit(g, lbl.nextZh, cx + cw / 2, 252, cw - 14)
  g.fillStyle = '#4a5c68'
  g.font = `600 12.5px ${SANS}`
  fillTextFit(g, lbl.nextEn, cx + cw / 2, 286, cw - 14)

  // Signature Hangzhou cyan-teal ticker
  g.fillStyle = '#009eb3'
  g.fillRect(0, tickerY, W, H - tickerY)
  g.fillStyle = '#ffffff'
  g.textAlign = 'left'
  g.font = `700 21px ${CJK}`
  fillTextFit(g, ctx.profile.tickerText, 14, tickerY + (H - tickerY) / 2, W - 28)

  g.restore()
}

function drawHangzhouGangwayScreen(
  g: CanvasRenderingContext2D,
  w: number,
  h: number,
  opts: TrainScreenOptions,
): void {
  // Authentic Hangzhou Line 5 VIBRANT CYAN-TEAL FULL-SCREEN LCD! (Matches 201906245号线车厢两端LCD屏.jpg!)
  const ctx = resolveScreenContext(opts)
  const style = cityStyleFor(ctx.city)
  const nextZh = ctx.route.gangwayNextZh ?? ctx.route.stops[1].zh
  const nextEn = ctx.route.gangwayNextEn ?? ctx.route.stops[1].en
  const W = TRAIN_GANGWAY_SCREEN_W
  const H = TRAIN_GANGWAY_SCREEN_H

  g.save()
  g.scale(w / W, h / H)

  const bg = g.createLinearGradient(0, 0, W, H)
  bg.addColorStop(0, '#009cb8')
  bg.addColorStop(0.55, '#07b4d0')
  bg.addColorStop(1, '#0092ae')
  g.fillStyle = bg
  g.fillRect(0, 0, W, H)

  // Top-left white brand badge (exact match to Hangzhou L5 gangway LCD!)
  roundRect(g, 24, 24, 198, 46, 4)
  g.fillStyle = '#ffffff'
  g.fill()
  drawMetroMark(g, 52, 47, 28, style.logoColour, ctx.city)
  g.fillStyle = '#18242c'
  g.textAlign = 'left'
  g.textBaseline = 'middle'
  g.font = `700 18px ${CJK}`
  g.fillText(ctx.profile.brandZh, 74, 40)
  g.font = `600 9.5px ${SANS}`
  g.fillText(ctx.profile.brandEn, 74, 57)

  // Crisp large white bilingual announcement
  g.fillStyle = '#ffffff'
  g.textAlign = 'left'
  g.font = `700 62px ${CJK}`
  fillTextFit(g, `下一站：${nextZh}`, 254, 78, W - 286)
  if (nextEn) {
    g.font = `600 32px ${SANS}`
    fillTextFit(g, `Next Station :  ${nextEn}`, 256, 146, W - 288)
  }

  // Subtle top glass sheen
  const gloss = g.createLinearGradient(0, 0, 0, H * 0.4)
  gloss.addColorStop(0, 'rgba(255,255,255,0.16)')
  gloss.addColorStop(1, 'rgba(255,255,255,0)')
  g.fillStyle = gloss
  g.fillRect(0, 0, W, H * 0.4)

  g.restore()
}

// ---------------------------------------------------------------------------
// 10. XI'AN METRO (`xian`)
// Ref: Line 1 / Line 2 / Line 5 PIDS (pale jade-white canvas, glossy 3D red
// passed / amber current / emerald upcoming orbs + `>>>` chevrons + ETA mins!)
// ---------------------------------------------------------------------------

function drawXianRouteScreen(
  g: CanvasRenderingContext2D,
  w: number,
  h: number,
  opts: TrainScreenOptions,
): void {
  const ctx = resolveScreenContext(opts)
  const style = cityStyleFor(ctx.city)
  const lineMeta = chineseLineName(ctx.lineId)
  const lbl = routeLabels(ctx)
  const W = TRAIN_ROUTE_SCREEN_W
  const H = TRAIN_ROUTE_SCREEN_H

  g.save()
  g.scale(w / W, h / H)

  // Pale jade-mist canvas with subtle ancient Xi'an silhouette (matches Xi'an L2 & L5 photos!)
  const bg = g.createLinearGradient(0, 0, W, H)
  bg.addColorStop(0, '#e3f0ea')
  bg.addColorStop(0.5, '#eef6f2')
  bg.addColorStop(1, '#e1eee8')
  g.fillStyle = bg
  g.fillRect(0, 0, W, H)

  // Faint Bell Tower / Wild Goose Pagoda roofline silhouette watermark
  g.fillStyle = 'rgba(130, 160, 148, 0.09)'
  g.beginPath()
  g.moveTo(1160, H)
  g.lineTo(1160, 134)
  g.lineTo(1220, 102)
  g.lineTo(1280, 134)
  g.lineTo(1280, H)
  g.closePath()
  g.fill()

  // --- Top Header Row (matches Xi'an L2 / L1 / L5 PIDS!) ---
  drawMetroMark(g, 58, 36, 36, style.logoColour, ctx.city)
  g.fillStyle = '#182228'
  g.textAlign = 'left'
  g.textBaseline = 'middle'
  g.font = `700 24px ${CJK}`
  g.fillText(ctx.profile.brandZh, 86, 28)
  g.font = `600 11px ${SANS}`
  g.fillText(ctx.profile.brandEn, 86, 48)

  // Solid line-colored rectangular badge (`2号线 Line 2`)
  roundRect(g, 206, 16, 92, 40, 5)
  g.fillStyle = ctx.colour
  g.fill()
  g.fillStyle = contrastInk(ctx.colour)
  g.textAlign = 'center'
  g.font = `700 18px ${CJK}`
  g.fillText(lineMeta.shortZh, 252, 29)
  g.font = `600 10.5px ${SANS}`
  g.fillText(lineMeta.shortEn, 252, 46)

  // Center Next / Current station block
  g.fillStyle = '#1a242c'
  g.textAlign = 'left'
  g.font = `700 26px ${CJK}`
  g.fillText(lbl.zh, 396, 27)
  g.fillStyle = '#4c5c66'
  g.font = `600 12px ${SANS}`
  g.fillText(lbl.en, 398, 49)

  g.fillStyle = '#111a20'
  g.font = `700 32px ${CJK}`
  fillTextFit(g, lbl.curr.zh, 502, 27, 310)
  if (lbl.curr.en) {
    g.fillStyle = '#3d4c56'
    g.font = `600 13px ${SANS}`
    fillTextFit(g, lbl.curr.en.toUpperCase(), 502, 49, 310)
  }

  // Right Terminus block
  g.fillStyle = '#1a242c'
  g.font = `700 26px ${CJK}`
  g.fillText('终点站', 958, 27)
  g.fillStyle = '#4c5c66'
  g.font = `600 12px ${SANS}`
  g.fillText('Terminus', 964, 49)

  g.fillStyle = '#111a20'
  g.font = `700 30px ${CJK}`
  fillTextFit(g, ctx.route.toZh, 1066, 27, 420)
  if (ctx.route.toEn) {
    g.fillStyle = '#3d4c56'
    g.font = `600 13px ${SANS}`
    fillTextFit(g, ctx.route.toEn.toUpperCase(), 1066, 49, 420)
  }

  // --- Signature Xi'an Glossy 3D Spherical Orbs + `>>>` Chevrons + ETA Minutes ---
  const trackY = 152
  const xPrev = 408
  const xCurr = 768
  const xNext = 1128
  const hasPrev = ctx.route.stops[0].zh.length > 0
  const hasNext = ctx.route.stops[2].zh.length > 0

  // Draw triple chevrons (`>>>`) between orbs (exact match to Xi'an L2 photo!)
  const drawTripleChevron = (cx: number, color: string) => {
    drawRightChevron(g, cx - 14, trackY, 10, color)
    drawRightChevron(g, cx, trackY, 10, color)
    drawRightChevron(g, cx + 14, trackY, 10, color)
  }
  if (hasPrev) {
    drawTripleChevron(264, '#92a0a8')
    drawTripleChevron(588, '#8596a0')
  }
  if (hasNext) {
    drawTripleChevron(948, '#19b856')
    drawTripleChevron(1272, '#19b856')
  }

  const drawGlossyOrb = (cx: number, cy: number, r: number, hi: string, mid: string, dark: string) => {
    const gr = g.createRadialGradient(cx - r * 0.3, cy - r * 0.35, r * 0.1, cx, cy, r)
    gr.addColorStop(0, hi)
    gr.addColorStop(0.55, mid)
    gr.addColorStop(1, dark)
    g.fillStyle = gr
    g.beginPath()
    g.arc(cx, cy, r, 0, Math.PI * 2)
    g.fill()
    g.strokeStyle = 'rgba(0,0,0,0.22)'
    g.lineWidth = 1.6
    g.stroke()
  }

  const stopXs = [xPrev, xCurr, xNext]
  for (let i = 0; i < 3; i++) {
    const st = ctx.route.stops[i]
    if (!st.zh) continue
    const cx = stopXs[i]
    const isPrev = i === 0
    const isCurr = i === 1

    // Station names cleanly above orbs
    g.textAlign = 'center'
    g.textBaseline = 'middle'
    g.fillStyle = isPrev ? '#68747c' : (isCurr ? '#b71c1c' : '#122026')
    g.font = `700 ${isCurr ? 31 : 25}px ${CJK}`
    fillTextFit(g, st.zh, cx, 92, 290)
    if (st.en) {
      g.fillStyle = isPrev ? '#7c8890' : (isCurr ? '#8c1e1e' : '#3d4c54')
      g.font = `600 ${isCurr ? 14 : 12.5}px ${SANS}`
      fillTextFit(g, st.en.toUpperCase(), cx, 118, 300)
    }

    // Glossy orb: red passed (Xi'an signature!), glowing amber-ringed current, emerald-green upcoming!
    if (isPrev) {
      drawGlossyOrb(cx, trackY, 17, '#ff9898', '#d92626', '#8a1212')
    } else if (isCurr) {
      const halo = g.createRadialGradient(cx, trackY, 12, cx, trackY, 34)
      halo.addColorStop(0, 'rgba(30, 198, 92, 0.55)')
      halo.addColorStop(1, 'rgba(30, 198, 92, 0)')
      g.fillStyle = halo
      g.beginPath()
      g.arc(cx, trackY, 34, 0, Math.PI * 2)
      g.fill()
      drawGlossyOrb(cx, trackY, 21, '#fff3b0', '#f59f00', '#c76500')
    } else {
      drawGlossyOrb(cx, trackY, 17, '#a8ffbe', '#1cc45a', '#0c7c34')
    }

    // ETA minute tag or interchange circle below orb (exact match to Xi'an L2 & L5!)
    if (st.interchange) {
      drawInterchangeBadge(g, cx - 34, 194, st.interchange.line, st.interchange.colour, 'circle')
    }
    if (i === 2) {
      g.fillStyle = '#146c38'
      g.font = `700 15px ${CJK}`
      g.fillText('2分钟', st.interchange ? cx + 18 : cx, 194)
    } else if (i === 1) {
      g.fillStyle = '#b85000'
      g.font = `700 15px ${CJK}`
      g.fillText(ctx.isCurrentStation ? '已到站' : '即将到站', st.interchange ? cx + 26 : cx, 194)
    }
  }

  g.restore()
}

function drawXianTvScreen(
  g: CanvasRenderingContext2D,
  w: number,
  h: number,
  opts: TrainScreenOptions,
): void {
  const ctx = resolveScreenContext(opts)
  const lineMeta = chineseLineName(ctx.lineId)
  const lbl = routeLabels(ctx)
  const W = TRAIN_TV_SCREEN_W
  const H = TRAIN_TV_SCREEN_H

  g.save()
  g.scale(w / W, h / H)

  const sidebarX = 460
  const tickerY = 332

  g.fillStyle = '#f2ede6'
  g.fillRect(0, 0, W, H)

  // Terracotta-crimson Xi'an header
  g.fillStyle = '#9e1b24'
  g.fillRect(0, 0, W, 42)
  g.fillStyle = '#e0a944'
  g.fillRect(0, 40, W, 3)
  drawMetroMark(g, 28, 21, 26, '#ffffff', ctx.city)
  g.fillStyle = '#ffffff'
  g.textAlign = 'left'
  g.textBaseline = 'middle'
  g.font = `700 18px ${CJK}`
  g.fillText(`${ctx.profile.brandZh}  ${lineMeta.shortZh}`, 48, 21)
  g.textAlign = 'right'
  g.font = `600 13.5px ${SANS}`
  g.fillText(`${ctx.dateText}  ${ctx.timeText}`, W - 12, 21)

  drawTunnelPromoFrame(g, 6, 48, sidebarX - 12, 246, '#702026')
  g.fillStyle = '#2c1e1e'
  g.textAlign = 'center'
  g.font = `700 14.5px ${CJK}`
  fillTextFit(g, ctx.profile.promoSubtitle, sidebarX / 2, 314, sidebarX - 20)

  const cx = sidebarX + 6
  const cw = W - cx - 6
  const drawCard = (y: number, ch: number) => {
    roundRect(g, cx, y, cw, ch, 5)
    g.fillStyle = '#fcfaf6'
    g.fill()
    g.strokeStyle = '#d4c4b2'
    g.lineWidth = 1.6
    g.stroke()
  }

  drawCard(48, 126)
  g.fillStyle = '#9e1b24'
  g.font = `700 16px ${CJK}`
  g.fillText('终点站 Terminus', cx + cw / 2, 72)
  g.fillStyle = '#1b1a18'
  g.font = `700 24px ${CJK}`
  fillTextFit(g, ctx.route.tvToZh ?? ctx.route.toZh, cx + cw / 2, 114, cw - 14)
  g.fillStyle = '#5c524a'
  g.font = `600 12px ${SANS}`
  fillTextFit(g, ctx.route.tvToEn ?? ctx.route.toEn, cx + cw / 2, 146, cw - 14)

  drawCard(184, 140)
  g.fillStyle = '#138a46'
  g.font = `700 16px ${CJK}`
  g.fillText('下一站 Next', cx + cw / 2, 208)
  g.fillStyle = '#1b1a18'
  g.font = `700 25px ${CJK}`
  fillTextFit(g, lbl.nextZh, cx + cw / 2, 252, cw - 14)
  g.fillStyle = '#5c524a'
  g.font = `600 12px ${SANS}`
  fillTextFit(g, lbl.nextEn, cx + cw / 2, 286, cw - 14)

  g.fillStyle = '#8a1620'
  g.fillRect(0, tickerY, W, H - tickerY)
  g.fillStyle = '#fff6e0'
  g.textAlign = 'left'
  g.font = `700 21px ${CJK}`
  fillTextFit(g, ctx.profile.tickerText, 14, tickerY + (H - tickerY) / 2, W - 28)

  g.restore()
}

function drawXianGangwayScreen(
  g: CanvasRenderingContext2D,
  w: number,
  h: number,
  opts: TrainScreenOptions,
): void {
  drawStandardLedGangway(g, w, h, opts, {
    ledColor: '#ffd146',
    glowColor: 'rgba(255, 200, 52, 0.62)',
    subColor: '#66f09c',
    showLogo: true,
    linePill: true,
    showCarBox: true,
    dotPitch: 6,
  })
}

// ---------------------------------------------------------------------------
// 11. ZHENGZHOU METRO (`zhengzhou`)
// Ref: Line 5 / Line 6 / Line 8 modern solid line-color top header bar +
// crisp white boxed route area with door indicator & clean station nodes
// ---------------------------------------------------------------------------

function drawZhengzhouRouteScreen(
  g: CanvasRenderingContext2D,
  w: number,
  h: number,
  opts: TrainScreenOptions,
): void {
  const ctx = resolveScreenContext(opts)
  const style = cityStyleFor(ctx.city)
  const lineMeta = chineseLineName(ctx.lineId)
  const lbl = routeLabels(ctx)
  const W = TRAIN_ROUTE_SCREEN_W
  const H = TRAIN_ROUTE_SCREEN_H

  g.save()
  g.scale(w / W, h / H)

  // Clean bright modern white canvas (matches Zhengzhou L5 & L6 interior LCDs!)
  g.fillStyle = '#f5f8fa'
  g.fillRect(0, 0, W, H)

  // --- Full-Width Solid Line-Colored Header Bar (exact match to ZZ L5 green & L6 purple headers!) ---
  const hdrH = 54
  const hdrGrad = g.createLinearGradient(0, 0, W, 0)
  hdrGrad.addColorStop(0, mixHex(ctx.colour, '#000000', 0.1))
  hdrGrad.addColorStop(0.5, ctx.colour)
  hdrGrad.addColorStop(1, mixHex(ctx.colour, '#000000', 0.08))
  g.fillStyle = hdrGrad
  g.fillRect(0, 0, W, hdrH)

  const hdrInk = contrastInk(ctx.colour)
  drawMetroMark(g, 42, 27, 30, hdrInk === '#ffffff' ? '#ffffff' : style.logoColour, ctx.city)
  g.fillStyle = hdrInk
  g.textAlign = 'left'
  g.textBaseline = 'middle'
  g.font = `700 22px ${CJK}`
  g.fillText(`${ctx.profile.brandZh} ${lineMeta.shortZh}`, 68, 27)

  // Center header: Direction (`开往 <To>`)
  g.textAlign = 'center'
  g.font = `700 24px ${CJK}`
  fillTextFit(g, `开往  ${ctx.route.toZh}   (${ctx.route.toEn || lineMeta.shortEn})`, 768, 27, 620)

  // Right header: Date & Time (`2026.12.26  09:17`)
  g.textAlign = 'right'
  g.font = `700 18px ${SANS}`
  g.fillText(`2026.12.26   ${ctx.timeText.slice(0, 5)}`, W - 24, 27)

  // --- Left Door-Opening Side Card (matches ZZ L5 left box) ---
  roundRect(g, 16, hdrH + 12, 166, H - hdrH - 24, 8)
  g.fillStyle = '#ffffff'
  g.fill()
  g.strokeStyle = '#cfd8e0'
  g.lineWidth = 1.6
  g.stroke()
  drawDoorIndicatorIcon(g, 99, 114, 64, 48, 'other')
  g.fillStyle = '#18222a'
  g.textAlign = 'center'
  g.font = `700 18px ${CJK}`
  g.fillText('对侧开门', 99, 164)
  g.fillStyle = '#52606c'
  g.font = `600 10px ${SANS}`
  g.fillText('Doors open opposite side', 99, 186)

  // --- Right Crisp Route Card (`[prev | current | next]`) ---
  const boxX = 198
  const boxW = W - boxX - 16
  roundRect(g, boxX, hdrH + 12, boxW, H - hdrH - 24, 8)
  g.fillStyle = '#ffffff'
  g.fill()
  g.strokeStyle = '#cfd8e0'
  g.lineWidth = 1.6
  g.stroke()

  const trackY = 122
  const xPrev = 456
  const xCurr = 856
  const xNext = 1256
  const hasPrev = ctx.route.stops[0].zh.length > 0
  const hasNext = ctx.route.stops[2].zh.length > 0

  if (hasPrev) {
    g.fillStyle = '#b8c3cc'
    g.fillRect(boxX + 36, trackY - 5, xPrev - (boxX + 36), 10)
  }
  const activeStart = hasPrev ? xPrev : xCurr - 100
  const activeEnd = hasNext ? W - 52 : xCurr + 100
  g.fillStyle = ctx.colour
  g.fillRect(activeStart, trackY - 5, activeEnd - activeStart, 10)

  if (hasPrev) {
    for (const ax of [596, 656, 716]) drawRightChevron(g, ax, trackY, 8, '#ffffff')
  }
  if (hasNext) {
    for (const ax of [996, 1056, 1116]) drawRightChevron(g, ax, trackY, 8, '#ffffff')
  }

  const stopXs = [xPrev, xCurr, xNext]
  for (let i = 0; i < 3; i++) {
    const st = ctx.route.stops[i]
    if (!st.zh) continue
    const cx = stopXs[i]
    const isPrev = i === 0
    const isCurr = i === 1

    // Top small status tag above current station
    if (isCurr) {
      roundRect(g, cx - 58, 74, 116, 24, 12)
      g.fillStyle = ctx.colour
      g.fill()
      g.fillStyle = hdrInk
      g.textAlign = 'center'
      g.font = `700 13.5px ${CJK}`
      g.fillText(lbl.zh, cx, 86)
    } else if (st.interchange) {
      drawInterchangeBadge(g, cx, 86, st.interchange.line, st.interchange.colour, 'pill')
    }

    const r = isCurr ? 19 : 14
    g.fillStyle = '#ffffff'
    g.beginPath()
    g.arc(cx, trackY, r, 0, Math.PI * 2)
    g.fill()
    g.strokeStyle = isPrev ? '#9aa6b0' : (isCurr ? '#e03131' : ctx.colour)
    g.lineWidth = isCurr ? 6 : 4.5
    g.stroke()
    if (isCurr) {
      g.fillStyle = '#e03131'
      g.beginPath()
      g.arc(cx, trackY, 6, 0, Math.PI * 2)
      g.fill()
    }

    g.textAlign = 'center'
    g.textBaseline = 'middle'
    g.fillStyle = isPrev ? '#7c8894' : (isCurr ? '#c92a2a' : '#141e26')
    g.font = `700 ${isCurr ? 31 : 25}px ${CJK}`
    fillTextFit(g, st.zh, cx, 166, 300)
    if (st.en) {
      g.fillStyle = isPrev ? '#909ca6' : (isCurr ? '#942424' : '#4a5866')
      g.font = `600 ${isCurr ? 14 : 12.5}px ${SANS}`
      fillTextFit(g, st.en, cx, 194, 310)
    }
  }

  g.restore()
}

function drawZhengzhouTvScreen(
  g: CanvasRenderingContext2D,
  w: number,
  h: number,
  opts: TrainScreenOptions,
): void {
  const ctx = resolveScreenContext(opts)
  const style = cityStyleFor(ctx.city)
  const lineMeta = chineseLineName(ctx.lineId)
  const lbl = routeLabels(ctx)
  const W = TRAIN_TV_SCREEN_W
  const H = TRAIN_TV_SCREEN_H

  g.save()
  g.scale(w / W, h / H)

  const sidebarX = 460
  const tickerY = 332

  g.fillStyle = '#edf2f5'
  g.fillRect(0, 0, W, H)

  // Solid line-colored top header bar
  g.fillStyle = ctx.colour
  g.fillRect(0, 0, W, 42)
  const ink = contrastInk(ctx.colour)
  drawMetroMark(g, 28, 21, 26, ink === '#ffffff' ? '#ffffff' : style.logoColour, ctx.city)
  g.fillStyle = ink
  g.textAlign = 'left'
  g.textBaseline = 'middle'
  g.font = `700 18px ${CJK}`
  g.fillText(`${ctx.profile.brandZh}  ${lineMeta.shortZh}`, 48, 21)
  g.textAlign = 'right'
  g.font = `600 13.5px ${SANS}`
  g.fillText(`${ctx.dateText}  ${ctx.timeText}`, W - 12, 21)

  drawTunnelPromoFrame(g, 6, 48, sidebarX - 12, 246, mixHex(ctx.colour, '#123a4a', 0.45))
  g.fillStyle = '#18242c'
  g.textAlign = 'center'
  g.font = `700 14.5px ${CJK}`
  fillTextFit(g, ctx.profile.promoSubtitle, sidebarX / 2, 314, sidebarX - 20)

  const cx = sidebarX + 6
  const cw = W - cx - 6
  const drawCard = (y: number, ch: number) => {
    roundRect(g, cx, y, cw, ch, 6)
    g.fillStyle = '#ffffff'
    g.fill()
    g.fillStyle = ctx.colour
    g.fillRect(cx, y + 6, 5, ch - 12)
  }

  drawCard(48, 126)
  g.fillStyle = '#4c5c6a'
  g.font = `700 16px ${CJK}`
  g.fillText('开往 Towards', cx + cw / 2 + 2, 72)
  g.fillStyle = '#141e26'
  g.font = `700 24px ${CJK}`
  fillTextFit(g, ctx.route.tvToZh ?? ctx.route.toZh, cx + cw / 2 + 2, 114, cw - 18)
  g.fillStyle = '#52606c'
  g.font = `600 12px ${SANS}`
  fillTextFit(g, ctx.route.tvToEn ?? ctx.route.toEn, cx + cw / 2 + 2, 146, cw - 18)

  drawCard(184, 140)
  g.fillStyle = '#c92a2a'
  g.font = `700 16px ${CJK}`
  g.fillText('下一站 Next', cx + cw / 2 + 2, 208)
  g.fillStyle = '#141e26'
  g.font = `700 25px ${CJK}`
  fillTextFit(g, lbl.nextZh, cx + cw / 2 + 2, 252, cw - 18)
  g.fillStyle = '#52606c'
  g.font = `600 12px ${SANS}`
  fillTextFit(g, lbl.nextEn, cx + cw / 2 + 2, 286, cw - 18)

  g.fillStyle = ctx.colour
  g.fillRect(0, tickerY, W, H - tickerY)
  g.fillStyle = ink
  g.textAlign = 'left'
  g.font = `700 21px ${CJK}`
  fillTextFit(g, ctx.profile.tickerText, 14, tickerY + (H - tickerY) / 2, W - 28)

  g.restore()
}

function drawZhengzhouGangwayScreen(
  g: CanvasRenderingContext2D,
  w: number,
  h: number,
  opts: TrainScreenOptions,
): void {
  drawStandardLedGangway(g, w, h, opts, {
    ledColor: '#f2fff6',
    glowColor: 'rgba(130, 245, 165, 0.55)',
    subColor: '#8df5ad',
    showLogo: true,
    linePill: true,
    showCarBox: true,
    dotPitch: 6,
  })
}

// ---------------------------------------------------------------------------
// Exported Per-City Registry Maps (all 11 cities outside Guangzhou)
// ---------------------------------------------------------------------------

export const CITY_ROUTE_PAINTERS: Readonly<Partial<Record<CityStyle, ScreenPainter>>> = {
  shenzhen: drawShenzhenRouteScreen,
  shanghai: drawShanghaiRouteScreen,
  beijing: drawBeijingRouteScreen,
  chengdu: drawChengduRouteScreen,
  chongqing: drawChongqingRouteScreen,
  wuhan: drawWuhanRouteScreen,
  nanjing: drawNanjingRouteScreen,
  tianjin: drawTianjinRouteScreen,
  hangzhou: drawHangzhouRouteScreen,
  xian: drawXianRouteScreen,
  zhengzhou: drawZhengzhouRouteScreen,
}

export const CITY_TV_PAINTERS: Readonly<Partial<Record<CityStyle, ScreenPainter>>> = {
  shenzhen: drawShenzhenTvScreen,
  shanghai: drawShanghaiTvScreen,
  beijing: drawBeijingTvScreen,
  chengdu: drawChengduTvScreen,
  chongqing: drawChongqingTvScreen,
  wuhan: drawWuhanTvScreen,
  nanjing: drawNanjingTvScreen,
  tianjin: drawTianjinTvScreen,
  hangzhou: drawHangzhouTvScreen,
  xian: drawXianTvScreen,
  zhengzhou: drawZhengzhouTvScreen,
}

export const CITY_GANGWAY_PAINTERS: Readonly<Partial<Record<CityStyle, ScreenPainter>>> = {
  shenzhen: drawShenzhenGangwayScreen,
  shanghai: drawShanghaiGangwayScreen,
  beijing: drawBeijingGangwayScreen,
  chengdu: drawChengduGangwayScreen,
  chongqing: drawChongqingGangwayScreen,
  wuhan: drawWuhanGangwayScreen,
  nanjing: drawNanjingGangwayScreen,
  tianjin: drawTianjinGangwayScreen,
  hangzhou: drawHangzhouGangwayScreen,
  xian: drawXianGangwayScreen,
  zhengzhou: drawZhengzhouGangwayScreen,
}
