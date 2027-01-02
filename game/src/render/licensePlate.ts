// Official Chinese (GA 36-2018) 12-city random license plate textures for Web Three.js.
import * as THREE from 'three'
import type { CityStyle } from '../sim/cityStyles.ts'
import {
  CITY_PLATE_RULES,
  PLATE_STYLE_BY_VARIANT,
  generateCityPlate,
  plateRuleForCity,
  plateStyleForVariant,
  randomPlateCode,
  type GeneratedPlate,
  type ParkedVariant,
  type PlateStyle,
} from '../sim/parkedVehicles.ts'

export {
  CITY_PLATE_RULES,
  PLATE_STYLE_BY_VARIANT,
  generateCityPlate,
  plateRuleForCity,
  plateStyleForVariant,
  randomPlateCode,
  type GeneratedPlate,
  type PlateStyle,
}

function roundRectPath(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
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

export function drawLicensePlate(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  style: PlateStyle,
  code: string,
  province = '粤',
  cityLetter = 'A',
) {
  ctx.save()
  ctx.clearRect(0, 0, width, height)

  const isSmallNev = style === 'ev-small' || style === 'phev-small'
  const isLargeNev = style === 'ev-large'
  const isBlue = style === 'gas-small'

  if (isSmallNev) {
    const grad = ctx.createLinearGradient(0, 0, 0, height)
    grad.addColorStop(0.0, '#f7fbf8')
    grad.addColorStop(0.24, '#eff7f2')
    grad.addColorStop(0.45, '#9ce4b5')
    grad.addColorStop(0.68, '#36c269')
    grad.addColorStop(1.0, '#27ad59')
    ctx.fillStyle = grad
    ctx.fillRect(0, 0, width, height)
  } else if (isLargeNev) {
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
    const bGrad = ctx.createLinearGradient(0, 0, 0, height)
    bGrad.addColorStop(0.0, '#1a53b8')
    bGrad.addColorStop(0.5, '#1549a6')
    bGrad.addColorStop(1.0, '#103b8c')
    ctx.fillStyle = bGrad
    ctx.fillRect(0, 0, width, height)
  } else {
    const yGrad = ctx.createLinearGradient(0, 0, 0, height)
    yGrad.addColorStop(0.0, '#f8ce24')
    yGrad.addColorStop(0.5, '#f4c418')
    yGrad.addColorStop(1.0, '#e3b00f')
    ctx.fillStyle = yGrad
    ctx.fillRect(0, 0, width, height)
  }

  const fg = isBlue ? '#f6f8fc' : '#11151a'
  const pad = Math.round(height * 0.055)
  const rad = Math.round(height * 0.085)
  ctx.strokeStyle = fg
  ctx.lineWidth = Math.max(2, Math.round(height * 0.028))
  roundRectPath(ctx, pad, pad, width - pad * 2, height - pad * 2, rad)
  ctx.stroke()

  ctx.fillStyle = isBlue ? 'rgba(255,255,255,0.28)' : 'rgba(17,21,26,0.24)'
  for (const fx of [0.22, 0.78]) {
    for (const fy of [0.135, 0.865]) {
      ctx.beginPath()
      ctx.arc(width * fx, height * fy, height * 0.022, 0, Math.PI * 2)
      ctx.fill()
    }
  }

  const is8Char = isSmallNev || isLargeNev
  const cy = height * 0.525
  const zhSize = Math.round(height * 0.62)
  const alnumSize = Math.round(height * 0.74)

  ctx.fillStyle = fg
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'

  ctx.save()
  ctx.translate(width * (is8Char ? 0.098 : 0.108), cy)
  ctx.scale(0.68, 1.00)
  ctx.font = `900 ${zhSize}px "SimHei", "Noto Sans SC", "Microsoft YaHei", sans-serif`
  ctx.fillText(province, 0, 0)
  ctx.restore()

  ctx.save()
  ctx.translate(width * (is8Char ? 0.218 : 0.240), cy + height * 0.015)
  ctx.scale(0.74, 1.00)
  ctx.font = `900 ${alnumSize}px "Arial Narrow", "Bahnschrift", "Microsoft YaHei", sans-serif`
  ctx.fillText(cityLetter, 0, 0)
  ctx.restore()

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

export function createLicensePlateTexture(
  variant: ParkedVariant,
  seed?: string | number,
  city?: CityStyle,
): THREE.CanvasTexture | undefined {
  const plate = generateCityPlate(variant, city, seed)
  if (!plate || typeof document === 'undefined') return undefined
  const canvas = document.createElement('canvas')
  canvas.width = 512
  canvas.height = 160
  const ctx = canvas.getContext('2d')
  if (!ctx) return undefined
  drawLicensePlate(ctx, canvas.width, canvas.height, plate.style, plate.code, plate.province, plate.cityLetter)
  const tex = new THREE.CanvasTexture(canvas)
  tex.colorSpace = THREE.SRGBColorSpace
  tex.flipY = false
  tex.anisotropy = 4
  tex.userData.ownedPlateTexture = true
  tex.needsUpdate = true
  return tex
}
