// Official Chinese (GA 36-2018) Guangzhou 粤A random license plate generator.
// Shared by Blender preview assets, pack.mjs GLBs, and Unity export-street-fleet.mjs.
import { createRequire } from 'node:module'
import { mkdirSync, writeFileSync } from 'node:fs'
import { resolve, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const { createCanvas } = createRequire(new URL('../unity-assets/package.json', import.meta.url))('@napi-rs/canvas')

const LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ' // Official GA 36-2018 excludes I and O
const DIGITS = '0123456789'

export const PLATE_STYLE_BY_VARIANT = {
  // Small BEV (480x140mm): white-to-green gradient, black 8-char text starting with D
  'sedan': 'ev-small',
  'taxi': 'ev-small',
  'taxi-yellow': 'ev-small',
  'mpv': 'ev-small',
  'mpv-black': 'ev-small',
  'box-truck': 'ev-small',
  // Small PHEV (480x140mm): white-to-green gradient, black 8-char text starting with F
  'suv': 'phev-small',
  'offroad': 'phev-small',
  // Small Gas/ICE (440x140mm): solid royal blue, white 7-char text
  'sedan-red': 'gas-small',
  'suv-blue': 'gas-small',
  'offroad-green': 'gas-small',
  'minivan': 'gas-small',
  'minivan-blue': 'gas-small',
  // Large EV commercial (480x140mm): yellow left + green right split, black 8-char text ending with D
  'bus-red': 'ev-large',
  'bus-orange': 'ev-large',
  'bus-mosaic': 'ev-large',
  'mixer': 'ev-large',
  // Medium/Heavy Gas/Diesel commercial (440x140mm): solid golden yellow, black 7-char text
  'flatbed': 'gas-large',
  'flatbed-blue': 'gas-large',
  'box-truck-orange': 'gas-large',
}

export function plateStyleForVariant(variant) {
  return PLATE_STYLE_BY_VARIANT[variant] ?? null
}

function makeRng(seed) {
  if (seed == null) return Math.random
  let h = 2166136261 >>> 0
  const s = String(seed)
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return () => {
    h += 0x6d2b79f5
    let t = Math.imul(h ^ (h >>> 15), 1 | h)
    t ^= t + Math.imul(t ^ (t >>> 7), 61 | t)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

function pick(str, rng) {
  return str[Math.floor(rng() * str.length)]
}

/** Generate a valid random Guangzhou (粤A) plate code obeying GA 36-2018 EV vs Gas rules. */
export function randomPlateCode(style, seed = null) {
  const rng = makeRng(seed)
  const d = () => pick(DIGITS, rng)
  const l = () => pick(LETTERS, rng)
  if (style === 'ev-small') {
    // Authentic Guangzhou BEV patterns: D + letter + 4 digits (e.g. DX3395) or D + 5 digits
    return rng() < 0.65 ? `D${l()}${d()}${d()}${d()}${d()}` : `D${d()}${d()}${d()}${d()}${d()}`
  }
  if (style === 'phev-small') {
    return rng() < 0.55 ? `F${l()}${d()}${d()}${d()}${d()}` : `F${d()}${d()}${d()}${d()}${d()}`
  }
  if (style === 'ev-large') {
    return `${d()}${d()}${d()}${d()}${d()}D`
  }
  // Small & Large ICE: 5 chars (mix of 1-2 letters and 3-4 digits, never I/O)
  const patterns = [
    () => `${l()}${d()}${d()}${d()}${l()}`,
    () => `${d()}${l()}${d()}${d()}${d()}`,
    () => `${l()}${l()}${d()}${d()}${d()}`,
    () => `${d()}${d()}${l()}${d()}${d()}`,
    () => `${d()}${d()}${d()}${l()}${l()}`,
  ]
  return patterns[Math.floor(rng() * patterns.length)]()
}

function roundRectPath(ctx, x, y, w, h, r) {
  ctx.beginPath()
  ctx.moveTo(x + r, y)
  ctx.lineTo(x + w - r, y)
  ctx.quadraticCurveTo(x + w, y, x + w, y + r)
  ctx.lineTo(x + w, y + h - r)
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h)
  ctx.lineTo(x + r, y + h)
  ctx.quadraticCurveTo(x, y + h, x, y + h - r)
  ctx.lineTo(x, y + r)
  ctx.quadraticCurveTo(x, y, x + r, y)
  ctx.closePath()
}

/** Draw an authentic GA 36-2018 Chinese license plate onto a 2D canvas context. */
export function drawPlateOnCanvas(ctx, width, height, style, code, province = '粤', cityLetter = 'A') {
  ctx.save()
  ctx.clearRect(0, 0, width, height)

  const isSmallNev = style === 'ev-small' || style === 'phev-small'
  const isLargeNev = style === 'ev-large'
  const isBlue = style === 'gas-small'
  const isYellow = style === 'gas-large'

  // 1. Background fill obeying official GA 36-2018 color rules
  if (isSmallNev) {
    // Small EV/PHEV: crisp white top ~28% blending into vivid emerald green bottom ~72%
    const grad = ctx.createLinearGradient(0, 0, 0, height)
    grad.addColorStop(0.0, '#f7fbf8')
    grad.addColorStop(0.24, '#eff7f2')
    grad.addColorStop(0.45, '#9ce4b5')
    grad.addColorStop(0.68, '#36c269')
    grad.addColorStop(1.0, '#27ad59')
    ctx.fillStyle = grad
    ctx.fillRect(0, 0, width, height)
  } else if (isLargeNev) {
    // Large EV commercial: golden yellow left (~31% around 粤A) + emerald green right (~69%)
    const splitX = Math.round(width * 0.310)
    const yGrad = ctx.createLinearGradient(0, 0, 0, height)
    yGrad.addColorStop(0.0, '#f9d028')
    yGrad.addColorStop(1.0, '#e8b612')
    ctx.fillStyle = yGrad
    ctx.fillRect(0, 0, splitX, height)

    const gGrad = ctx.createLinearGradient(0, 0, 0, height)
    gGrad.addColorStop(0.0, '#44d076')
    gGrad.addColorStop(1.0, '#27ae59')
    ctx.fillStyle = gGrad
    ctx.fillRect(splitX, 0, width - splitX, height)
  } else if (isBlue) {
    // Small Gas/ICE: deep royal blue
    const bGrad = ctx.createLinearGradient(0, 0, 0, height)
    bGrad.addColorStop(0.0, '#1a53b8')
    bGrad.addColorStop(0.5, '#1549a6')
    bGrad.addColorStop(1.0, '#103b8c')
    ctx.fillStyle = bGrad
    ctx.fillRect(0, 0, width, height)
  } else {
    // Large Gas/Diesel: solid golden yellow
    const yGrad = ctx.createLinearGradient(0, 0, 0, height)
    yGrad.addColorStop(0.0, '#f8ce24')
    yGrad.addColorStop(0.5, '#f4c418')
    yGrad.addColorStop(1.0, '#e3b00f')
    ctx.fillStyle = yGrad
    ctx.fillRect(0, 0, width, height)
  }

  const fg = isBlue ? '#f6f8fc' : '#11151a'

  // 2. Crisp rounded inner border
  const pad = Math.round(height * 0.055)
  const rad = Math.round(height * 0.085)
  ctx.strokeStyle = fg
  ctx.lineWidth = Math.max(3, Math.round(height * 0.028))
  roundRectPath(ctx, pad, pad, width - pad * 2, height - pad * 2, rad)
  ctx.stroke()

  // 3. Subtle mounting bolt holes (2 top, 2 bottom)
  ctx.fillStyle = isBlue ? 'rgba(255,255,255,0.28)' : 'rgba(17,21,26,0.24)'
  for (const fx of [0.22, 0.78]) {
    for (const fy of [0.135, 0.865]) {
      ctx.beginPath()
      ctx.arc(width * fx, height * fy, height * 0.022, 0, Math.PI * 2)
      ctx.fill()
    }
  }

  // 4. Typography: condensed tall GA 36-2018 layout
  const is8Char = isSmallNev || isLargeNev
  const cy = height * 0.525
  const zhSize = Math.round(height * 0.62)
  const alnumSize = Math.round(height * 0.74)

  ctx.fillStyle = fg
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'

  // Draw Chinese province glyph (slightly condensed horizontally like official plate font)
  ctx.save()
  const zhX = width * (is8Char ? 0.098 : 0.108)
  ctx.translate(zhX, cy)
  ctx.scale(0.68, 1.00)
  ctx.font = `900 ${zhSize}px "SimHei", "Noto Sans SC", "Microsoft YaHei", sans-serif`
  ctx.fillText(province, 0, 0)
  ctx.restore()

  // Draw city letter
  ctx.save()
  const cityX = width * (is8Char ? 0.218 : 0.240)
  ctx.translate(cityX, cy + height * 0.015)
  ctx.scale(0.74, 1.00)
  ctx.font = `900 ${alnumSize}px "Arial Narrow", "Bahnschrift", "Microsoft YaHei", sans-serif`
  ctx.fillText(cityLetter, 0, 0)
  ctx.restore()

  // Separator emblem (NEV circular badge on small EV/PHEV, solid dot on others)
  const dotX = width * (is8Char ? 0.294 : 0.324)
  if (isSmallNev) {
    const r = height * 0.068
    ctx.strokeStyle = '#187c3f'
    ctx.lineWidth = Math.max(2, height * 0.018)
    ctx.beginPath()
    ctx.arc(dotX, cy, r, 0, Math.PI * 2)
    ctx.stroke()
    ctx.fillStyle = '#1d964b'
    ctx.beginPath()
    ctx.arc(dotX, cy, r * 0.48, 0, Math.PI * 2)
    ctx.fill()
    ctx.fillStyle = fg
  } else {
    ctx.beginPath()
    ctx.arc(dotX, cy, height * 0.042, 0, Math.PI * 2)
    ctx.fill()
  }

  // Draw 6-char (EV) or 5-char (ICE) alphanumeric sequence with crisp spacing
  const chars = code.split('')
  const xStart = width * (is8Char ? 0.372 : 0.415)
  const xEnd = width * (is8Char ? 0.918 : 0.900)
  const step = chars.length > 1 ? (xEnd - xStart) / (chars.length - 1) : 0
  const scaleX = is8Char ? 0.72 : 0.78

  ctx.font = `900 ${alnumSize}px "Arial Narrow", "Bahnschrift", "Segoe UI", sans-serif`
  for (let i = 0; i < chars.length; i++) {
    ctx.save()
    ctx.translate(xStart + step * i, cy + height * 0.015)
    ctx.scale(scaleX, 1.03)
    ctx.fillText(chars[i], 0, 0)
    ctx.restore()
  }

  ctx.restore()
}

export function renderPlatePng(style, code = randomPlateCode(style), width = 512, height = 160, province = '粤', cityLetter = 'A') {
  const canvas = createCanvas(width, height)
  const ctx = canvas.getContext('2d')
  drawPlateOnCanvas(ctx, width, height, style, code, province, cityLetter)
  return { png: canvas.toBuffer('image/png'), code, style, province, cityLetter }
}

// When invoked directly (`node tools/blender-vehicles/plate-gen.mjs`), generate Blender preview plates.
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const outDir = resolve(dirname(fileURLToPath(import.meta.url)), 'plates')
  mkdirSync(outDir, { recursive: true })
  const samples = [
    ['ev-small', 'DX3395'],
    ['phev-small', 'F82916'],
    ['gas-small', 'K582M'],
    ['ev-large', '07218D'],
    ['gas-large', 'G3947'],
  ]
  for (const [style, code] of samples) {
    const { png } = renderPlatePng(style, code)
    writeFileSync(resolve(outDir, `${style}.png`), png)
    console.log('Generated sample plate:', style, `粤A·${code}`)
  }
}
