// Shared TVM (售票机) touchscreen UI and top marquee painter for Web and Unity.
//
// Left-hand side renders the active city's supplied metro network line map above
// a QR-pass promo banner and payment methods bar; right-hand side renders the city
// transit header, current station box, ¥2–¥20 fare selection grid, operation guide,
// and language switch buttons. Text adapts to the active language (`zh` vs `en`).
//
// Pure 2D canvas drawing (no DOM globals) so both Web (`TvmModel.ts` / `PlateSystem.ts`)
// and Node (`tools/unity-assets/export-tvm-art.mjs`) produce identical artwork.

import { drawMetroMark } from '../../cityBranding.ts'
import { cityStyleFor, normalizeCityStyle, type CityStyle } from '../../../sim/cityStyles.ts'
import { resolveTvmPalette } from '../../../sim/concourseEquipmentStyles.ts'
import { messages } from '../../../sim/i18n/messages.ts'
import type { Language, MessageKey } from '../../../sim/i18n.ts'

export const TVM_SCREEN_W = 896
export const TVM_SCREEN_H = 812
export const TVM_MARQUEE_W = 512
export const TVM_MARQUEE_H = 128

const CJK = '"Microsoft YaHei", "Noto Sans SC", "PingFang SC", "SimHei", sans-serif'
const SANS = '"Arial", "Helvetica Neue", "Microsoft YaHei", sans-serif'

export interface TvmScreenOptions {
  city?: CityStyle
  language: Language
  /** Current station name (already resolved for language if available). */
  stationName?: string
  /** Decoded city metro network line map image (`game/src/assets/linemaps/*`). */
  lineMapImage?: CanvasImageSource | null
}

function msgFor(key: MessageKey, language: Language): string {
  const entry = messages[key]
  return language === 'en' ? entry.en : entry.zh
}

function linearGrad(
  g: CanvasRenderingContext2D,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  stops: readonly [number, string][],
  fallback: string,
): string | CanvasGradient {
  const grad = typeof g.createLinearGradient === 'function' ? g.createLinearGradient(x0, y0, x1, y1) : null
  if (!grad || typeof grad.addColorStop !== 'function') return fallback
  for (const [offset, colour] of stops) grad.addColorStop(offset, colour)
  return grad
}

function roundRectPath(
  g: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  const radius = Math.min(r, w / 2, h / 2)
  g.beginPath()
  g.moveTo(x + radius, y)
  g.arcTo(x + w, y, x + w, y + h, radius)
  g.arcTo(x + w, y + h, x, y + h, radius)
  g.arcTo(x, y + h, x, y, radius)
  g.arcTo(x, y, x + w, y, radius)
  g.closePath()
}

function fillTextFit(
  g: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  maxWidth: number,
): void {
  const measured = g.measureText(text).width
  if (measured <= maxWidth || maxWidth <= 0) {
    g.fillText(text, x, y)
    return
  }
  g.fillText(text, x, y, maxWidth)
}

function imageDimensions(img: CanvasImageSource | null | undefined): { width: number; height: number } | null {
  if (!img) return null
  const anyImg = img as { naturalWidth?: number; naturalHeight?: number; width?: number; height?: number }
  const width = Number(anyImg.naturalWidth || anyImg.width || 0)
  const height = Number(anyImg.naturalHeight || anyImg.height || 0)
  return width > 0 && height > 0 ? { width, height } : null
}

/** Deterministic stylized QR code tile with crisp finder squares and city accent center. */
function drawQrTile(
  g: CanvasRenderingContext2D,
  x: number,
  y: number,
  size: number,
  seed: number,
  accentHex: string,
): void {
  g.fillStyle = '#ffffff'
  roundRectPath(g, x, y, size, size, 4)
  g.fill()
  const pad = 4
  const cells = 15
  const step = (size - pad * 2) / cells
  const drawFinder = (gx: number, gy: number): void => {
    g.fillStyle = '#14191f'
    g.fillRect(x + pad + gx * step, y + pad + gy * step, 5 * step, 5 * step)
    g.fillStyle = '#ffffff'
    g.fillRect(x + pad + (gx + 1) * step, y + pad + (gy + 1) * step, 3 * step, 3 * step)
    g.fillStyle = '#14191f'
    g.fillRect(x + pad + (gx + 2) * step, y + pad + (gy + 2) * step, step, step)
  }
  drawFinder(0, 0)
  drawFinder(cells - 5, 0)
  drawFinder(0, cells - 5)

  let h = (seed * 2654435761) >>> 0
  g.fillStyle = '#14191f'
  for (let row = 0; row < cells; row++) {
    for (let col = 0; col < cells; col++) {
      const inFinder =
        (row < 6 && col < 6) ||
        (row < 6 && col >= cells - 6) ||
        (row >= cells - 6 && col < 6)
      const inCenter = row >= 5 && row <= 9 && col >= 5 && col <= 9
      if (inFinder || inCenter) continue
      h = (Math.imul(h ^ (row * 37 + col * 17), 1664525) + 1013904223) >>> 0
      if ((h >>> 30) !== 0) {
        g.fillRect(x + pad + col * step, y + pad + row * step, step * 0.96, step * 0.96)
      }
    }
  }
  // Small center badge inside the QR tile
  const cx = x + size / 2
  const cy = y + size / 2
  const badgeR = size * 0.14
  g.fillStyle = '#ffffff'
  g.beginPath()
  g.arc(cx, cy, badgeR + 2, 0, Math.PI * 2)
  g.fill()
  g.fillStyle = accentHex
  g.beginPath()
  g.arc(cx, cy, badgeR, 0, Math.PI * 2)
  g.fill()
}

/** Stylized friendly transit-mascot icon matching the bottom-left promo card. */
function drawMascotBadge(g: CanvasRenderingContext2D, cx: number, cy: number, accentHex: string): void {
  // Body
  g.fillStyle = '#eef5ff'
  roundRectPath(g, cx - 15, cy + 6, 30, 26, 9)
  g.fill()
  g.fillStyle = accentHex
  roundRectPath(g, cx - 9, cy + 13, 18, 10, 4)
  g.fill()
  // Head
  g.fillStyle = '#ffffff'
  roundRectPath(g, cx - 22, cy - 26, 44, 34, 14)
  g.fill()
  // Visor
  g.fillStyle = '#142642'
  roundRectPath(g, cx - 16, cy - 19, 32, 20, 8)
  g.fill()
  // Eyes
  g.fillStyle = '#62e0ff'
  g.beginPath()
  g.arc(cx - 7, cy - 9, 3.2, 0, Math.PI * 2)
  g.fill()
  g.strokeStyle = '#62e0ff'
  g.lineWidth = 2.5
  g.lineCap = 'round'
  g.beginPath()
  g.arc(cx + 7, cy - 8, 3.6, Math.PI * 1.15, Math.PI * 1.85)
  g.stroke()
  // Ear pods
  g.fillStyle = '#d4e4f7'
  roundRectPath(g, cx - 26, cy - 15, 5, 13, 2.5)
  g.fill()
  roundRectPath(g, cx + 21, cy - 15, 5, 13, 2.5)
  g.fill()
}

/** Fallback miniature city-line network diagram when the supplied poster has not decoded yet. */
function drawFallbackNetworkMap(
  g: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  city: CityStyle,
): void {
  const colours = Object.values(cityStyleFor(city).lineColours)
  const pick = (i: number): string => colours[i % colours.length] ?? '#2f7ef2'
  g.save()
  g.beginPath()
  g.rect(x, y, w, h)
  g.clip()

  const cx = x + w * 0.48
  const cy = y + h * 0.50
  const rx = w * 0.25
  const ry = h * 0.24

  // Ring line
  g.strokeStyle = pick(0)
  g.lineWidth = 6
  roundRectPath(g, cx - rx, cy - ry, rx * 2, ry * 2, 34)
  g.stroke()

  // Radial & crosstown lines
  const routes: Array<[number, Array<[number, number]>]> = [
    [1, [[0.10, 0.50], [0.35, 0.50], [0.65, 0.50], [0.90, 0.44]]],
    [2, [[0.48, 0.10], [0.48, 0.48], [0.48, 0.88]]],
    [3, [[0.16, 0.20], [0.40, 0.44], [0.62, 0.66], [0.84, 0.84]]],
    [4, [[0.20, 0.82], [0.44, 0.58], [0.66, 0.36], [0.84, 0.16]]],
    [5, [[0.14, 0.68], [0.46, 0.68], [0.74, 0.60], [0.90, 0.60]]],
    [6, [[0.24, 0.32], [0.56, 0.32], [0.78, 0.28]]],
  ]
  g.lineCap = 'round'
  g.lineJoin = 'round'
  for (const [idx, pts] of routes) {
    g.strokeStyle = pick(idx)
    g.lineWidth = 5
    g.beginPath()
    pts.forEach(([px, py], i) => {
      const sx = x + px * w
      const sy = y + py * h
      if (i === 0) g.moveTo(sx, sy)
      else g.lineTo(sx, sy)
    })
    g.stroke()
    for (const [px, py] of pts) {
      const sx = x + px * w
      const sy = y + py * h
      g.fillStyle = '#ffffff'
      g.beginPath()
      g.arc(sx, sy, 4.5, 0, Math.PI * 2)
      g.fill()
      g.strokeStyle = '#334155'
      g.lineWidth = 1.6
      g.stroke()
    }
  }
  g.restore()
}

/** Small compass rose matching the top-left of real Chinese metro TVM maps. */
function drawCompassNorth(g: CanvasRenderingContext2D, cx: number, cy: number): void {
  g.save()
  g.strokeStyle = '#475569'
  g.fillStyle = '#334155'
  g.lineWidth = 1.4
  g.beginPath()
  g.moveTo(cx, cy - 13)
  g.lineTo(cx, cy + 13)
  g.moveTo(cx - 9, cy)
  g.lineTo(cx + 9, cy)
  g.stroke()
  g.beginPath()
  g.moveTo(cx, cy - 13)
  g.lineTo(cx - 4, cy - 2)
  g.lineTo(cx + 4, cy - 2)
  g.closePath()
  g.fill()
  g.font = `bold 10px ${SANS}`
  g.textAlign = 'center'
  g.textBaseline = 'bottom'
  g.fillText('N', cx, cy - 15)
  g.restore()
}

/** Glossy beveled fare button (`¥2`..`¥20`). */
function drawFareButton(
  g: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  price: number,
  active: boolean,
): void {
  const grad = active
    ? linearGrad(g, x, y, x, y + h, [
        [0, '#ffe37a'],
        [0.45, '#f6b329'],
        [0.55, '#e89811'],
        [1, '#f3b733'],
      ], '#f3a81e')
    : linearGrad(g, x, y, x, y + h, [
        [0, '#e5eaef'],
        [0.5, '#c5cdd6'],
        [1, '#b4bec9'],
      ], '#c5cdd6')
  roundRectPath(g, x, y, w, h, 4)
  g.fillStyle = grad
  g.fill()

  // Crisp metallic bevel outline
  g.lineWidth = 1.5
  g.strokeStyle = active ? '#7c4c07' : '#6c7785'
  g.stroke()

  // Subtle inner highlight along top edge
  g.strokeStyle = active ? 'rgba(255,255,255,0.62)' : 'rgba(255,255,255,0.52)'
  g.lineWidth = 1
  g.beginPath()
  g.moveTo(x + 3, y + 2)
  g.lineTo(x + w - 3, y + 2)
  g.stroke()

  g.fillStyle = active ? '#281703' : '#55606e'
  g.font = `bold 18px ${SANS}`
  g.textAlign = 'center'
  g.textBaseline = 'middle'
  fillTextFit(g, `¥${price}`, x + w / 2, y + h / 2 + 1, w - 6)
}

/** Glossy green action button (`车站查询` / `English` / `中文`). */
function drawGreenButton(
  g: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  label: string,
  useCjk: boolean,
): void {
  const grad = linearGrad(g, x, y, x, y + h, [
    [0, '#a3e635'],
    [0.5, '#65a30d'],
    [1, '#4d7c0f'],
  ], '#65a30d')
  roundRectPath(g, x, y, w, h, 5)
  g.fillStyle = grad
  g.fill()
  g.strokeStyle = '#365314'
  g.lineWidth = 1.5
  g.stroke()

  g.strokeStyle = 'rgba(255,255,255,0.45)'
  g.lineWidth = 1
  g.beginPath()
  g.moveTo(x + 4, y + 2)
  g.lineTo(x + w - 4, y + 2)
  g.stroke()

  g.fillStyle = '#0e1f04'
  g.font = `bold ${useCjk ? 16 : 15}px ${useCjk ? CJK : SANS}`
  g.textAlign = 'center'
  g.textBaseline = 'middle'
  fillTextFit(g, label, x + w / 2, y + h / 2 + 1, w - 10)
}

/** Payment icon badge (e-CNY, Alipay, Weixin Pay). */
function drawPaymentBadge(
  g: CanvasRenderingContext2D,
  x: number,
  y: number,
  kind: 'ecny' | 'alipay' | 'weixin',
  en: boolean,
): void {
  const r = 13
  const cx = x + r
  const cy = y + r
  if (kind === 'ecny') {
    g.fillStyle = '#c81e2b'
    g.beginPath()
    g.arc(cx, cy, r, 0, Math.PI * 2)
    g.fill()
    g.fillStyle = '#ffffff'
    g.font = `bold 15px ${SANS}`
    g.textAlign = 'center'
    g.textBaseline = 'middle'
    g.fillText('¥', cx, cy + 1)
  } else if (kind === 'alipay') {
    g.fillStyle = '#1677ff'
    roundRectPath(g, x, y, r * 2, r * 2, 5)
    g.fill()
    g.fillStyle = '#ffffff'
    g.font = `bold 15px ${CJK}`
    g.textAlign = 'center'
    g.textBaseline = 'middle'
    g.fillText(en ? 'A' : '支', cx, cy + 1)
  } else {
    g.fillStyle = '#1aad19'
    g.beginPath()
    g.arc(cx, cy, r, 0, Math.PI * 2)
    g.fill()
    g.strokeStyle = '#ffffff'
    g.lineWidth = 2.6
    g.lineCap = 'round'
    g.lineJoin = 'round'
    g.beginPath()
    g.moveTo(cx - 6, cy)
    g.lineTo(cx - 1.5, cy + 4.5)
    g.lineTo(cx + 6.5, cy - 4.5)
    g.stroke()
  }

  g.textAlign = 'left'
  g.textBaseline = 'middle'
  if (en) {
    g.fillStyle = '#1f2937'
    g.font = `bold 12px ${SANS}`
    const title = kind === 'ecny' ? 'e-CNY' : kind === 'alipay' ? 'Alipay' : 'Weixin Pay'
    g.fillText(title, x + r * 2 + 6, cy)
  } else {
    g.fillStyle = '#1f2937'
    g.font = `bold 12px ${CJK}`
    const title = kind === 'ecny' ? '数字人民币' : kind === 'alipay' ? '支付宝' : '微信支付'
    const sub = kind === 'ecny' ? 'e-CNY' : kind === 'alipay' ? 'ALIPAY' : 'Weixin Pay'
    g.fillText(title, x + r * 2 + 6, cy - 6)
    g.fillStyle = '#526071'
    g.font = `10px ${SANS}`
    g.fillText(sub, x + r * 2 + 6, cy + 7)
  }
}

/** Paint a complete 896×812 TVM touchscreen UI for `city` and `language`. */
export function drawTvmScreen(g: CanvasRenderingContext2D, opts: TvmScreenOptions): void {
  const city = normalizeCityStyle(opts.city)
  const en = opts.language === 'en'
  const style = cityStyleFor(city)
  const brandZh = msgFor(style.brandKey, 'zh-CN')
  const brandEn = msgFor(style.brandKey, 'en')
  const cityZh = msgFor(style.nameKey, 'zh-CN')
  const cityEn = msgFor(style.nameKey, 'en')
  const W = TVM_SCREEN_W
  const H = TVM_SCREEN_H
  const splitX = 606

  g.save()

  // Overall light kiosk background
  g.fillStyle = linearGrad(g, 0, 0, 0, H, [
    [0, '#eef2f6'],
    [0.55, '#f6f8fa'],
    [1, '#e6ecf2'],
  ], '#f2f5f8')
  g.fillRect(0, 0, W, H)

  /* ============================== LHS: CITY LINE MAP ============================== */

  // Top prompt header
  g.textAlign = 'center'
  g.textBaseline = 'middle'
  if (en) {
    g.fillStyle = '#18222f'
    g.font = `bold 21px ${SANS}`
    fillTextFit(g, 'Touch the map to zoom and select station', splitX / 2, 24, splitX - 24)
    g.fillStyle = '#475569'
    g.font = `13px ${SANS}`
    fillTextFit(g, `${brandEn} Network Map · Tap destination or pick fare on right`, splitX / 2, 47, splitX - 24)
  } else {
    g.fillStyle = '#18222f'
    g.font = `bold 24px ${CJK}`
    fillTextFit(g, '请点击地图 放大后选站', splitX / 2, 23, splitX - 24)
    g.fillStyle = '#3f4d5e'
    g.font = `12.5px ${SANS}`
    fillTextFit(g, 'Please touch the screen to enlarge the map and select station', splitX / 2, 47, splitX - 24)
  }

  // City metro line map card
  const mapX = 14
  const mapY = 64
  const mapW = splitX - 28
  const mapH = 526
  g.fillStyle = '#ffffff'
  roundRectPath(g, mapX, mapY, mapW, mapH, 6)
  g.fill()
  g.strokeStyle = '#cbd5e1'
  g.lineWidth = 1.5
  g.stroke()

  const dims = imageDimensions(opts.lineMapImage)
  if (opts.lineMapImage && dims) {
    const pad = 6
    const availW = mapW - pad * 2
    const availH = mapH - pad * 2
    const scale = Math.min(availW / dims.width, availH / dims.height)
    const drawW = dims.width * scale
    const drawH = dims.height * scale
    const dx = mapX + (mapW - drawW) / 2
    const dy = mapY + (mapH - drawH) / 2
    g.save()
    roundRectPath(g, mapX + 2, mapY + 2, mapW - 4, mapH - 4, 4)
    g.clip()
    g.drawImage(opts.lineMapImage, dx, dy, drawW, drawH)
    g.restore()
  } else {
    drawFallbackNetworkMap(g, mapX + 6, mapY + 6, mapW - 12, mapH - 12, city)
    drawCompassNorth(g, mapX + 24, mapY + 32)
  }

  // Blue transit-QR promo banner (matching reference photos 1 & 2)
  const bannerX = 14
  const bannerY = 600
  const bannerW = splitX - 28
  const bannerH = 108
  const bannerGrad = linearGrad(g, bannerX, bannerY, bannerX + bannerW, bannerY + bannerH, [
    [0, '#1652a8'],
    [0.55, '#1d76d2'],
    [1, '#2996e2'],
  ], '#1d76d2')
  roundRectPath(g, bannerX, bannerY, bannerW, bannerH, 12)
  g.fillStyle = bannerGrad
  g.fill()

  drawMascotBadge(g, bannerX + 42, bannerY + 56, style.logoColour)

  g.textAlign = 'left'
  g.textBaseline = 'middle'
  g.fillStyle = '#ffffff'
  if (en) {
    g.font = `bold 18px ${SANS}`
    fillTextFit(g, 'Scan QR to Ride & Save', bannerX + 76, bannerY + 38, 224)
    g.font = `bold 14px ${SANS}`
    g.fillStyle = '#dceeff'
    fillTextFit(g, `Use ${brandEn} Pass`, bannerX + 76, bannerY + 68, 224)
  } else {
    g.font = `bold 19px ${CJK}`
    fillTextFit(g, '搭公交地铁，享优惠', bannerX + 76, bannerY + 38, 224)
    g.font = `bold 18px ${CJK}`
    fillTextFit(g, `就用${brandZh}乘车码`, bannerX + 76, bannerY + 68, 224)
  }

  // Right side of blue banner: QR heading + 3 QR codes
  g.textAlign = 'center'
  g.fillStyle = '#eaf5ff'
  g.font = `bold ${en ? 12.5 : 13.5}px ${en ? SANS : CJK}`
  fillTextFit(
    g,
    en ? 'Skip the queue · Scan to pass' : '无需排队购票 “码”上过闸',
    bannerX + 436,
    bannerY + 17,
    244,
  )
  const qrSize = 62
  const qrY = bannerY + 28
  const qrSpecs: Array<{ x: number; seed: number; colour: string; zh: string; en: string }> = [
    { x: bannerX + 318, seed: 11, colour: '#1aad19', zh: '微信扫码', en: 'Weixin' },
    { x: bannerX + 404, seed: 23, colour: '#1677ff', zh: '支付宝扫码', en: 'Alipay' },
    { x: bannerX + 490, seed: 37, colour: style.logoColour, zh: '官方APP', en: 'Metro App' },
  ]
  for (const qr of qrSpecs) {
    drawQrTile(g, qr.x, qrY, qrSize, qr.seed, qr.colour)
    g.fillStyle = '#e0f2fe'
    g.font = `10px ${en ? SANS : CJK}`
    g.textAlign = 'center'
    g.textBaseline = 'top'
    fillTextFit(g, en ? qr.en : qr.zh, qr.x + qrSize / 2, qrY + qrSize + 3, 76)
  }

  // Bottom payment options strip + mini network pills
  const payY = 716
  g.fillStyle = '#dde5ee'
  g.fillRect(0, payY, splitX, H - payY)
  g.strokeStyle = '#c1ccd8'
  g.lineWidth = 1
  g.beginPath()
  g.moveTo(0, payY)
  g.lineTo(splitX, payY)
  g.stroke()

  g.textAlign = 'left'
  g.textBaseline = 'middle'
  if (en) {
    g.fillStyle = '#1e293b'
    g.font = `bold 14px ${SANS}`
    fillTextFit(g, 'Payment methods >>', 18, payY + 24, 168)
  } else {
    g.fillStyle = '#1e293b'
    g.font = `bold 15px ${CJK}`
    fillTextFit(g, '支付方式可选择 >>', 18, payY + 20, 168)
    g.fillStyle = '#475569'
    g.font = `11px ${SANS}`
    fillTextFit(g, 'Payment method optional', 18, payY + 37, 168)
  }
  drawPaymentBadge(g, 206, payY + 11, 'ecny', en)
  drawPaymentBadge(g, 344, payY + 11, 'alipay', en)
  drawPaymentBadge(g, 468, payY + 11, 'weixin', en)

  // Bottom-left quick line/network selector pills
  const tabY = payY + 56
  const tabLabels = en
    ? ['All Lines', `${cityEn} Metro`, 'Express']
    : ['全线网图', `${cityZh}地铁`, '机场/城际']
  let tx = 18
  for (let i = 0; i < tabLabels.length; i++) {
    const tw = i === 1 ? 104 : 84
    const activeTab = i === 0
    roundRectPath(g, tx, tabY, tw, 28, 4)
    g.fillStyle = activeTab ? '#2f85c8' : '#e8eef5'
    g.fill()
    g.strokeStyle = activeTab ? '#1b5f94' : '#94a3b8'
    g.lineWidth = 1.2
    g.stroke()
    g.fillStyle = activeTab ? '#ffffff' : '#1e293b'
    g.font = `bold ${en ? 12 : 12.5}px ${en ? SANS : CJK}`
    g.textAlign = 'center'
    g.textBaseline = 'middle'
    fillTextFit(g, tabLabels[i]!, tx + tw / 2, tabY + 14.5, tw - 8)
    tx += tw + 8
  }

  /* ============================== VERTICAL SPLIT ============================== */

  g.fillStyle = '#b6c2cf'
  g.fillRect(splitX, 0, 2, H)

  /* ============================== RHS: PRICE PANEL ============================== */

  const rx = splitX + 2
  const rw = W - rx

  g.fillStyle = '#e7edf3'
  g.fillRect(rx, 0, rw, H)

  // 1. Top city metro brand + clock header
  g.fillStyle = linearGrad(g, rx, 0, rx, 56, [
    [0, '#f8fafc'],
    [1, '#dce3ec'],
  ], '#e5ebf2')
  g.fillRect(rx, 0, rw, 56)
  g.strokeStyle = '#aeb9c7'
  g.lineWidth = 1
  g.beginPath()
  g.moveTo(rx, 56.5)
  g.lineTo(W, 56.5)
  g.stroke()

  drawMetroMark(g, rx + 26, 28, 30, style.logoColour, style.logo)
  g.textAlign = 'left'
  g.textBaseline = 'middle'
  if (en) {
    g.fillStyle = '#111827'
    g.font = `bold 14.5px ${SANS}`
    fillTextFit(g, brandEn, rx + 48, 22, 154)
    g.fillStyle = '#475569'
    g.font = `11px ${SANS}`
    fillTextFit(g, 'Ticket Vending', rx + 48, 40, 154)
  } else {
    g.fillStyle = '#111827'
    g.font = `bold 18px ${CJK}`
    fillTextFit(g, brandZh, rx + 48, 21, 152)
    g.fillStyle = '#475569'
    g.font = `10.5px ${SANS}`
    fillTextFit(g, brandEn, rx + 48, 41, 152)
  }

  g.textAlign = 'right'
  g.fillStyle = '#1e293b'
  g.font = `bold 11.5px ${SANS}`
  g.fillText('2026-06-18', W - 10, 20)
  g.fillText('08:42:54', W - 10, 38)

  // 2. Current station header + value
  const secHeaderGrad = (y0: number, h0: number): string | CanvasGradient =>
    linearGrad(g, rx, y0, rx, y0 + h0, [
      [0, '#d7e0ea'],
      [1, '#c3cedc'],
    ], '#cdd7e3')

  g.fillStyle = secHeaderGrad(57, 28)
  g.fillRect(rx, 57, rw, 28)
  g.strokeStyle = '#9aa8b8'
  g.beginPath()
  g.moveTo(rx, 85.5)
  g.lineTo(W, 85.5)
  g.stroke()

  g.textAlign = 'left'
  g.textBaseline = 'middle'
  g.fillStyle = '#1e293b'
  g.font = `bold ${en ? 14 : 14.5}px ${en ? SANS : CJK}`
  fillTextFit(g, en ? 'Current Location' : '当前站点 (Current location)', rx + 12, 71, rw - 24)

  g.fillStyle = '#f8fafc'
  g.fillRect(rx, 86, rw, 36)
  g.strokeStyle = '#9aa8b8'
  g.beginPath()
  g.moveTo(rx, 122.5)
  g.lineTo(W, 122.5)
  g.stroke()

  const fallbackStation = en ? 'This Station' : '本站'
  const stationLabel = (opts.stationName ?? '').trim() || fallbackStation
  g.textAlign = 'center'
  g.fillStyle = '#0f172a'
  g.font = `bold ${en ? 16 : 18}px ${en ? SANS : CJK}`
  fillTextFit(g, stationLabel, rx + rw / 2, 104, rw - 20)

  // 3. Select Price section + 5×4 fare grid (¥2..¥20)
  g.fillStyle = secHeaderGrad(123, 32)
  g.fillRect(rx, 123, rw, 32)
  g.strokeStyle = '#9aa8b8'
  g.beginPath()
  g.moveTo(rx, 155.5)
  g.lineTo(W, 155.5)
  g.stroke()

  g.textAlign = 'left'
  g.fillStyle = '#1e293b'
  g.font = `bold ${en ? 14 : 14.5}px ${en ? SANS : CJK}`
  fillTextFit(g, en ? 'Select Ticket Price (CNY)' : '按票价购票 (Please Select Price)', rx + 12, 139, rw - 24)

  const gridPadX = 12
  const gridTop = 166
  const cols = 5
  const gapX = 7
  const gapY = 9
  const btnW = (rw - gridPadX * 2 - gapX * (cols - 1)) / cols
  const btnH = 48
  const minActiveFare = city === 'beijing' || city === 'shanghai' ? 3 : 2
  const maxActiveFare = 12
  for (let i = 0; i < 19; i++) {
    const price = i + 2 // ¥2 through ¥20 (matching real metro TVM layout)
    const col = i % cols
    const row = Math.floor(i / cols)
    const bx = rx + gridPadX + col * (btnW + gapX)
    const by = gridTop + row * (btnH + gapY)
    const active = price >= minActiveFare && price <= maxActiveFare
    drawFareButton(g, bx, by, btnW, btnH, price, active)
  }

  // 4. Operation guide green strip
  const guideBarY = 402
  g.fillStyle = linearGrad(g, rx, guideBarY, rx, guideBarY + 32, [
    [0, '#9be135'],
    [0.5, '#6cb71b'],
    [1, '#4c8f10'],
  ], '#6cb71b')
  g.fillRect(rx, guideBarY, rw, 32)
  g.strokeStyle = '#3f760d'
  g.beginPath()
  g.moveTo(rx, guideBarY + 32.5)
  g.lineTo(W, guideBarY + 32.5)
  g.stroke()

  // Pointing hand icon
  g.fillStyle = '#ffffff'
  roundRectPath(g, rx + 14, guideBarY + 10, 14, 11, 3)
  g.fill()
  g.fillRect(rx + 26, guideBarY + 11, 9, 4)

  g.textAlign = 'left'
  g.fillStyle = '#0f2405'
  g.font = `bold ${en ? 15 : 16.5}px ${en ? SANS : CJK}`
  fillTextFit(g, en ? 'Operation Guide' : '操作提示', rx + 42, guideBarY + 16.5, rw - 54)

  // 5. Operation instructions card
  const cardX = rx + 10
  const cardY = 442
  const cardW = rw - 20
  const cardH = 204
  g.fillStyle = '#f8fafc'
  roundRectPath(g, cardX, cardY, cardW, cardH, 4)
  g.fill()
  g.strokeStyle = '#b9c5d3'
  g.lineWidth = 1.2
  g.stroke()

  const tips: Array<{ heading: string; line1: string; line2: string }> = en
    ? [
        { heading: 'By Destination:', line1: 'Touch left map to zoom in,', line2: 'then tap your destination.' },
        { heading: 'By Line:', line1: 'Tap a line tab below the map', line2: 'to select stations by line.' },
        { heading: 'By Fare:', line1: 'Tap any fare button above', line2: 'to purchase directly.' },
      ]
    : [
        { heading: '按目的站点：', line1: '触摸左方地图选择区域，', line2: '点击地图选择目的站点。' },
        { heading: '按线路购票：', line1: '点击地图下方的线路按钮，', line2: '按线路选择购票。' },
        { heading: '按票价购票：', line1: '如果您熟悉票价，请直接', line2: '点击上方票价按钮购票。' },
      ]
  g.textAlign = 'left'
  g.textBaseline = 'top'
  tips.forEach((tip, i) => {
    const ty = cardY + 14 + i * 62
    g.fillStyle = '#1d4ed8'
    g.font = `bold ${en ? 12.5 : 13.5}px ${en ? SANS : CJK}`
    g.fillText(tip.heading, cardX + 10, ty)
    const headW = g.measureText(tip.heading).width
    g.fillStyle = '#1e293b'
    g.font = `${en ? 12 : 13}px ${en ? SANS : CJK}`
    if (en) {
      fillTextFit(g, tip.line1, cardX + 10, ty + 18, cardW - 20)
      fillTextFit(g, tip.line2, cardX + 10, ty + 35, cardW - 20)
    } else {
      fillTextFit(g, tip.line1, cardX + 10 + headW, ty, cardW - 20 - headW)
      fillTextFit(g, tip.line2, cardX + 10 + headW, ty + 22, cardW - 20 - headW)
    }
  })

  // 6. Bottom action buttons (`车站查询` + `English` / `Station Info` + `中文`)
  const actionY = 660
  drawGreenButton(g, rx + 22, actionY, 118, 38, en ? 'Station Info' : '车站查询', !en)
  drawGreenButton(g, rx + 150, actionY, 114, 38, en ? '中文' : 'English', en)

  // 7. Payment footer notice + teal bottom strip
  g.strokeStyle = '#aeb9c7'
  g.lineWidth = 1
  g.beginPath()
  g.moveTo(rx, 714.5)
  g.lineTo(W, 714.5)
  g.stroke()

  g.textAlign = 'center'
  g.textBaseline = 'middle'
  g.fillStyle = '#1e293b'
  if (en) {
    g.font = `12px ${SANS}`
    fillTextFit(g, 'Purchase ticket only by e-CNY,', rx + rw / 2, 740, rw - 16)
    fillTextFit(g, 'Alipay and Weixin Pay', rx + rw / 2, 760, rw - 16)
  } else {
    g.font = `13px ${CJK}`
    fillTextFit(g, '本机仅支持数字人民币、支付宝、', rx + rw / 2, 740, rw - 16)
    fillTextFit(g, '微信购票', rx + rw / 2, 761, rw - 16)
  }

  g.fillStyle = linearGrad(g, rx, H - 24, W, H - 24, [
    [0, '#0ea5b7'],
    [1, '#0284c7'],
  ], '#0ea5b7')
  g.fillRect(rx, H - 24, rw, 24)
  g.fillStyle = '#e0f2fe'
  g.font = `bold 11px ${SANS}`
  g.textAlign = 'right'
  g.fillText('TVM-01', W - 10, H - 12)

  g.restore()
}

/** Paint a 512×128 city-styled TVM top marquee / LED header for Web and Unity. */
export function drawTvmMarquee(
  g: CanvasRenderingContext2D,
  city?: CityStyle,
  language: Language = 'zh-CN',
): void {
  const normalized = normalizeCityStyle(city)
  const pal = resolveTvmPalette(normalized)
  const m = pal.marquee
  const en = language === 'en'

  g.save()
  // Draw in 256×64 logical coordinates scaled 2× onto 512×128 for crisp typography
  g.scale(TVM_MARQUEE_W / 256, TVM_MARQUEE_H / 64)

  if (m.legacy) {
    g.fillStyle = '#12181f'
    g.fillRect(0, 0, 256, 64)
    g.strokeStyle = '#e8b23a'
    g.lineWidth = 3
    if (en) {
      g.textAlign = 'center'
      g.textBaseline = 'middle'
      g.fillStyle = '#e8b23a'
      g.font = `bold 30px ${SANS}`
      fillTextFit(g, msgFor('tickets', 'en'), 128, 33, 224)
    } else {
      g.strokeRect(36, 7, 74, 50)
      g.textAlign = 'center'
      g.textBaseline = 'middle'
      g.fillStyle = '#e8b23a'
      g.font = `bold 28px ${CJK}`
      fillTextFit(g, msgFor('tickets', 'zh-CN'), 73, 33, 66)
      g.fillStyle = '#eef1f4'
      g.font = `bold 23px ${SANS}`
      g.textAlign = 'left'
      fillTextFit(g, msgFor('printed_ticket', 'zh-CN'), 124, 34, 118)
    }
    g.restore()
    return
  }

  g.fillStyle = m.bgHex
  g.fillRect(0, 0, 256, 64)
  if (m.borderHex) {
    g.strokeStyle = m.borderHex
    g.lineWidth = 4
    g.strokeRect(2, 2, 252, 60)
  }
  const hasLogo = m.logo !== null
  if (hasLogo && m.logo) {
    const logoColour = cityStyleFor(m.logo).logoColour
    drawMetroMark(g, 34, 32, 34, logoColour, m.logo)
  }
  const textX = hasLogo ? 148 : 128
  const maxW = hasLogo ? 176 : 228
  g.textAlign = 'center'
  g.textBaseline = 'alphabetic'
  g.fillStyle = m.textHex
  if (en) {
    g.font = `bold 24px ${SANS}`
    fillTextFit(g, msgFor(m.enKey, 'en'), textX, 40, maxW)
  } else {
    g.font = `bold 24px ${CJK}`
    fillTextFit(g, msgFor(m.zhKey, 'zh-CN'), textX, 31, maxW)
    g.font = `bold 14px ${SANS}`
    fillTextFit(g, msgFor(m.enKey, 'zh-CN'), textX, 52, maxW)
  }

  g.restore()
}
