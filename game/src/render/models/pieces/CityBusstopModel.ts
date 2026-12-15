import * as THREE from 'three'
import { applyCommonStainless } from '../../commonMaterials.ts'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { busstopStyleFor, type CityStyle } from '../../../sim/cityStyles.ts'
import { busstopStyleSpec, type BusstopRouteBoardSpec, type BusstopStyleSpec } from '../../../sim/busstopStyles.ts'
import { t } from '../../../sim/i18n.ts'
import { panelPosters } from '../../../sim/billboards.ts'
import type { Module } from '../../../sim/types.ts'
import { bindArtworkTexture } from '../../artwork.ts'
import { drawModelText } from '../../modelLabels.ts'
import { currentModelDetail, isHighDetail, isLowDetail, tierCylinderGeometry, tierPanelGeometry, tierSegments } from '../tierGeometry.ts'
import { canvasTexture, ownedMaterial, placeLocal, plate, plateOf, slab, type ModuleContext } from '../PieceBuilder.ts'

const CABINET_Y = 1.1
const CABINET_D = 0.18
const FRAME_OFFSET = CABINET_D / 2 + 0.012
const POSTER_OFFSET = FRAME_OFFSET + 0.02

const HEADER_PX_H = 96
const ROUTE_X = 0.575
const ROUTE_CABINET_W = 0.88
const ROUTE_W = 0.76
const ROUTE_H = 1.91
const ROUTE_PX_H = 768
const ROUTE_PX_W = Math.round(ROUTE_PX_H * (ROUTE_W / ROUTE_H)) // 306 px -> exact 0.76/1.91 aspect

interface ShelterMats {
  frame: THREE.MeshStandardMaterial
  roof: THREE.MeshStandardMaterial
  soffit: THREE.MeshStandardMaterial
  accent: THREE.MeshStandardMaterial
  secondary: THREE.MeshStandardMaterial
  lightbox: THREE.MeshStandardMaterial
  benchSeat: THREE.MeshStandardMaterial
  benchLeg: THREE.MeshStandardMaterial
  plinth: THREE.MeshStandardMaterial
  hardware: THREE.MeshStandardMaterial
  bolt: THREE.MeshStandardMaterial
  seam: THREE.MeshStandardMaterial
  glow: THREE.MeshBasicMaterial
  glass: THREE.MeshStandardMaterial | null
}

function makeMat(ctx: ModuleContext, name: string, hex: string, roughness = 0.58, metalness = 0.06): THREE.MeshStandardMaterial {
  const mat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(hex),
    roughness,
    metalness,
    side: THREE.DoubleSide,
  })
  mat.name = name
  return ownedMaterial(ctx, mat)
}

function createShelterMats(ctx: ModuleContext, spec: BusstopStyleSpec): ShelterMats {
  const metallicFrame = spec.id === 'shanghai' || spec.id === 'chengdu' || spec.id === 'chongqing'
  const glass = spec.glassRoofHex
    ? (() => {
        const m = new THREE.MeshStandardMaterial({
          color: new THREE.Color(spec.glassRoofHex),
          roughness: 0.18,
          metalness: 0.05,
          transparent: true,
          opacity: spec.glassRoofOpacity ?? 0.55,
          depthWrite: false,
          side: THREE.DoubleSide,
        })
        m.name = `busstop_${spec.id}_glass`
        return ownedMaterial(ctx, m)
      })()
    : null
  const glow = new THREE.MeshBasicMaterial({ color: 0xf6f8ff, side: THREE.DoubleSide })
  glow.name = `busstop_${spec.id}_led`
  return {
    frame: metallicFrame
      ? applyCommonStainless(makeMat(ctx, `busstop_${spec.id}_frame`, spec.frameHex, 0.36, 0.22), 'satinSheet', { doubleSided: true })
      : makeMat(ctx, `busstop_${spec.id}_frame`, spec.frameHex, 0.56, 0.08),
    roof: makeMat(ctx, `busstop_${spec.id}_roof`, spec.roofHex, 0.52, 0.10),
    soffit: makeMat(ctx, `busstop_${spec.id}_soffit`, spec.soffitHex, 0.66, 0.04),
    accent: makeMat(ctx, `busstop_${spec.id}_accent`, spec.accentHex, 0.44, 0.05),
    secondary: makeMat(ctx, `busstop_${spec.id}_secondary`, spec.secondaryHex, 0.48, 0.12),
    lightbox: makeMat(ctx, `busstop_${spec.id}_lightbox`, spec.lightboxFrameHex, 0.46, 0.10),
    benchSeat: makeMat(ctx, `busstop_${spec.id}_benchSeat`, spec.benchSeatHex, 0.55, 0.06),
    benchLeg: makeMat(ctx, `busstop_${spec.id}_benchLeg`, spec.benchLegHex, 0.54, 0.10),
    plinth: makeMat(ctx, `busstop_${spec.id}_plinth`, spec.plinthHex, 0.76, 0.03),
    hardware: makeMat(ctx, `busstop_${spec.id}_hardware`, metallicFrame ? '#5a636e' : '#353c46', 0.42, 0.28),
    bolt: applyCommonStainless(makeMat(ctx, `busstop_${spec.id}_bolt`, '#cdd5de', 0.30, 0.45), 'chrome', { doubleSided: true }),
    seam: makeMat(ctx, `busstop_${spec.id}_seam`, '#1a1f26', 0.85, 0.08),
    glow: ownedMaterial(ctx, glow),
    glass,
  }
}

/** Scale font size uniformly so long text fits `maxW` without horizontal squishing. */
function fitFontPx(g: CanvasRenderingContext2D, text: string, basePx: number, maxW: number, fontSuffix: string, bold = true): number {
  const prefix = bold ? 'bold ' : ''
  let size = basePx
  g.font = `${prefix}${size}px ${fontSuffix}`
  const w = g.measureText(text).width
  if (w > maxW && w > 0) {
    size = Math.max(12, Math.floor((size * maxW) / w))
    g.font = `${prefix}${size}px ${fontSuffix}`
  }
  return size
}

/** Compute exact-aspect pixel dimensions for a rooftop header plate so text is never stretched. */
export function cityHeaderCanvasSize(w: number, h: number): { width: number; height: number } {
  let height = HEADER_PX_H
  let width = Math.max(128, Math.round(height * (w / h)))
  if (width > 2048) {
    width = 2048
    height = Math.max(32, Math.round(width * (h / w)))
  }
  return { width, height }
}

/** Shared colour & border styling for the rooftop station-name header sign on Shenzhen, Beijing, and Chongqing shelters. */
export function cityHeaderSignAppearance(city?: CityStyle): { bg: string; ink: string; border?: string } | null {
  const id = busstopStyleFor(city)
  const spec = busstopStyleSpec(id)
  if (id === 'shenzhen') return { bg: spec.accentHex, ink: '#ffffff', border: '#b8dcff' }
  if (id === 'beijing') return { bg: spec.accentHex, ink: '#fff6e0' }
  if (id === 'chongqing') return { bg: spec.accentHex, ink: '#ffffff' }
  return null
}

/** Paint a proportion-locked rooftop station-name header plaque for Shenzhen, Beijing, and Chongqing shelters. */
export function cityHeaderSignFace(
  name: string,
  w: number,
  h: number,
  bg: string,
  ink: string,
  border?: string,
): HTMLCanvasElement {
  const { width, height } = cityHeaderCanvasSize(w, h)
  const c = document.createElement('canvas')
  c.width = width
  c.height = height
  const g = c.getContext('2d')!
  g.fillStyle = bg
  g.fillRect(0, 0, width, height)
  if (border) {
    g.strokeStyle = border
    g.lineWidth = 5
    g.strokeRect(4, 4, width - 8, height - 8)
  }
  g.fillStyle = ink
  g.textAlign = 'center'
  g.textBaseline = 'middle'
  fitFontPx(g, name, Math.round(height * 0.6), width - 40, '"Microsoft YaHei", sans-serif', true)
  g.fillText(name, width / 2, height / 2 + 2)
  return c
}

function mountHeaderSignPlate(
  g: THREE.Group,
  ctx: ModuleContext,
  city: CityStyle,
  w: number,
  h: number,
  x: number,
  yFront: number,
  z: number,
  bg: string,
  ink: string,
  border?: string,
): void {
  if (typeof document === 'undefined') return
  const { width, height } = cityHeaderCanvasSize(w, h)
  const mat = ownedMaterial(
    ctx,
    new THREE.MeshBasicMaterial({
      map: canvasTexture(width, height, (c) => c.drawImage(cityHeaderSignFace(ctx.data.name || t('metro_station'), w, h, bg, ink, border), 0, 0)),
    }),
  )
  mat.name = `busstop_${city}_headerSign`
  bindArtworkTexture(g, mat.map!, (c, data) => c.drawImage(cityHeaderSignFace(data.name || t('metro_station'), w, h, bg, ink, border), 0, 0))
  plate(g, mat, w, h, x, yFront, z, 0)
}

/** Paint a city-specific aspect-matched (306×768 for 0.76×1.91 m) bus route board (`线路信息板`). */
export function cityBusstopRouteFace(name: string, city?: CityStyle): HTMLCanvasElement {
  const spec = busstopStyleSpec(city).routeBoard
  const c = document.createElement('canvas')
  c.width = ROUTE_PX_W
  c.height = ROUTE_PX_H
  const g = c.getContext('2d')!
  paintCityRouteBoard(g, name, spec)
  return c
}

function paintCityRouteBoard(g: CanvasRenderingContext2D, name: string, rb: BusstopRouteBoardSpec): void {
  const W = ROUTE_PX_W
  const H = ROUTE_PX_H
  const midX = W / 2
  g.fillStyle = rb.bg
  g.fillRect(0, 0, W, H)

  if (rb.layout === 'chongqing' || rb.layout === 'nanjing' || rb.layout === 'hangzhou') {
    g.fillStyle = rb.headerBg
    g.beginPath()
    g.moveTo(0, 128)
    g.lineTo(0, 34)
    g.quadraticCurveTo(midX, -10, W, 34)
    g.lineTo(W, 128)
    g.closePath()
    g.fill()
    if (rb.layout === 'hangzhou') {
      g.fillStyle = rb.accentBg
      g.fillRect(12, 134, W - 24, 42)
      g.fillStyle = '#ffffff'
      g.fillRect(26, 146, 102, 6)
      g.fillRect(26, 159, 168, 5)
    }
  } else if (rb.layout === 'beijing') {
    g.fillStyle = rb.headerBg
    g.fillRect(0, 0, W, 126)
    g.fillStyle = '#ffffff'
    g.fillRect(0, 122, W, 5)
    g.strokeStyle = 'rgba(255,255,255,0.85)'
    g.lineWidth = 3
    g.beginPath()
    g.arc(38, 48, 17, 0, Math.PI * 2)
    g.stroke()
  } else if (rb.layout === 'chengdu') {
    g.fillStyle = rb.accentBg
    g.fillRect(0, 0, W, 36)
    g.fillStyle = '#5ee89c'
    g.fillRect(18, 14, 86, 8)
    g.fillStyle = '#d4e2ec'
    g.fillRect(W - 84, 14, 66, 8)
    g.fillStyle = rb.headerBg
    g.fillRect(0, 36, W, 94)
  } else if (rb.layout === 'xian') {
    g.fillStyle = rb.headerBg
    g.fillRect(12, 8, W - 24, 114)
    g.fillStyle = rb.accentBg
    g.fillRect(0, 0, 12, H)
    g.fillRect(W - 12, 0, 12, H)
    g.fillRect(12, 122, W - 24, 6)
  } else {
    g.fillStyle = rb.headerBg
    g.fillRect(0, 0, W, 122)
    if (rb.layout === 'shenzhen' || rb.layout === 'wuhan' || rb.layout === 'tianjin' || rb.layout === 'zhengzhou') {
      g.fillStyle = rb.accentBg
      g.fillRect(0, 122, W, 8)
    }
  }

  const titleY = rb.layout === 'chengdu' ? 76 : rb.layout === 'chongqing' || rb.layout === 'nanjing' || rb.layout === 'hangzhou' ? 62 : 52
  const subY = titleY + 38
  const titleX = rb.layout === 'beijing' ? 170 : midX
  const titleMaxW = rb.layout === 'beijing' ? W - 82 : W - 32
  g.textAlign = 'center'
  g.fillStyle = rb.headerInk
  fitFontPx(g, name, 30, titleMaxW, '"Microsoft YaHei", sans-serif', true)
  g.fillText(name, titleX, titleY)
  g.fillStyle = rb.subInk
  const subText = t('bus_stop')
  fitFontPx(g, subText, 22, titleMaxW, '"Microsoft YaHei", sans-serif', false)
  drawModelText(g, subText, titleX, subY, titleMaxW)

  const startY = rb.layout === 'hangzhou' ? 186 : 148
  const rowStep = rb.layout === 'hangzhou' ? 82 : 88
  const rowH = rb.layout === 'hangzhou' ? 68 : 72
  const padX = rb.layout === 'xian' ? 18 : 12
  const cardW = W - padX * 2

  for (let row = 0; row < 6; row++) {
    const y = startY + row * rowStep
    const route = rb.routes[row]

    g.fillStyle = rb.rowBg
    g.fillRect(padX, y, cardW, rowH)

    if (rb.layout === 'beijing') {
      g.fillStyle = rb.badgeBg
      g.fillRect(padX, y, cardW, 24)
      g.fillStyle = rb.badgeInk
      g.textAlign = 'left'
      fitFontPx(g, route, 17, 90, '"Microsoft YaHei", sans-serif', true)
      g.fillText(route, padX + 10, y + 18)
      g.fillStyle = '#ffffff'
      g.fillRect(padX + 98, y + 9, cardW - 114, 5)
      g.strokeStyle = rb.lineInk
      g.lineWidth = 2
      g.beginPath()
      g.moveTo(padX + 14, y + 44)
      g.lineTo(padX + cardW - 14, y + 44)
      g.stroke()
      for (let sx = padX + 24; sx < padX + cardW - 14; sx += 28) {
        g.beginPath()
        g.arc(sx, y + 44, 3.2, 0, Math.PI * 2)
        g.fillStyle = sx === padX + 80 ? rb.badgeBg : rb.lineInk
        g.fill()
      }
      g.fillStyle = '#9aa1a9'
      g.fillRect(padX + 14, y + 58, cardW - 28, 3)
    } else if (rb.layout === 'wuhan') {
      g.fillStyle = rb.badgeBg
      g.fillRect(padX, y, 66, rowH)
      g.fillStyle = rb.badgeInk
      g.textAlign = 'center'
      fitFontPx(g, route, 19, 56, '"Microsoft YaHei", sans-serif', true)
      g.fillText(route, padX + 33, y + 42)
      g.strokeStyle = rb.lineInk
      g.lineWidth = 2
      g.beginPath()
      g.moveTo(padX + 78, y + 28)
      g.lineTo(padX + cardW - 12, y + 28)
      g.stroke()
      for (let sx = padX + 88; sx < padX + cardW - 12; sx += 26) {
        g.beginPath()
        g.arc(sx, y + 28, 3.2, 0, Math.PI * 2)
        g.stroke()
      }
      g.fillStyle = '#b4c0cc'
      g.fillRect(padX + 78, y + 48, cardW - 92, 4)
      g.fillStyle = '#d6dce2'
      g.fillRect(padX, y + rowH - 2, cardW, 2)
    } else {
      g.fillStyle = rb.badgeBg
      g.fillRect(padX + 5, y + 8, 62, rowH - 16)
      g.fillStyle = rb.badgeInk
      g.textAlign = 'center'
      fitFontPx(g, route, 18, 54, '"Microsoft YaHei", sans-serif', true)
      g.fillText(route, padX + 36, y + rowH / 2 + 6)
      g.strokeStyle = rb.lineInk
      g.lineWidth = 2
      const lineX0 = padX + 78
      const lineX1 = padX + cardW - 12
      const lineY = y + 28
      g.beginPath()
      g.moveTo(lineX0, lineY)
      g.lineTo(lineX1, lineY)
      g.stroke()
      for (let sx = lineX0 + 10; sx < lineX1; sx += 25) {
        g.beginPath()
        g.arc(sx, lineY, 3.2, 0, Math.PI * 2)
        g.stroke()
      }
      g.fillStyle = rb.lineInk
      g.fillRect(lineX0, y + 48, lineX1 - lineX0, 3)
    }
  }

  g.fillStyle = rb.footerBg
  g.fillRect(0, 692, W, 76)
  g.fillStyle = rb.footerInk
  g.textAlign = 'center'
  const footerText = t('waiting_area_travel_courteously')
  fitFontPx(g, footerText, 22, W - 28, '"Microsoft YaHei", sans-serif', false)
  drawModelText(g, footerText, midX, 738, W - 28)
}

/**
 * Collects fine steel fabrication details (bolted baseplates, hex nuts/washers, beam splice
 * gussets, weld/panel expansion seams, lightbox clamping cleats, and recessed soffit LEDs)
 * and emits them as 4 merged draw calls that automatically drop out in Low detail.
 */
class FabricationDetails {
  private readonly hardware: THREE.BufferGeometry[] = []
  private readonly bolts: THREE.BufferGeometry[] = []
  private readonly seams: THREE.BufferGeometry[] = []
  private readonly glow: THREE.BufferGeometry[] = []

  box(bucket: 'hardware' | 'bolts' | 'seams' | 'glow', x: number, y: number, z: number, w: number, d: number, h: number, rotX = 0): void {
    if (isLowDetail()) return
    if (bucket === 'bolts' && !isHighDetail()) return
    const geo = new THREE.BoxGeometry(w, d, h)
    if (rotX) geo.rotateX(rotX)
    geo.translate(x, y, z)
    this[bucket].push(geo)
  }

  cyl(bucket: 'hardware' | 'bolts' | 'seams', x: number, y: number, z: number, radius: number, height: number, axis: 'x' | 'y' | 'z', segs = 6): void {
    if (isLowDetail()) return
    if (bucket === 'bolts' && !isHighDetail()) return
    const radial = isHighDetail() ? segs : Math.max(6, Math.round(segs * 0.6))
    const geo = new THREE.CylinderGeometry(radius, radius, height, radial)
    if (axis === 'z') geo.rotateX(Math.PI / 2)
    else if (axis === 'x') geo.rotateZ(Math.PI / 2)
    geo.translate(x, y, z)
    this[bucket].push(geo)
  }

  hexBolt(x: number, y: number, z: number, axis: 'x' | 'y' | 'z', radius = 0.011, height = 0.015): void {
    if (!isHighDetail()) return
    const wH = Math.min(0.004, height * 0.3)
    this.cyl('bolts', x, y, z, radius * 1.4, wH, axis, 8)
    const offset = (height - wH) * 0.5
    if (axis === 'z') this.cyl('bolts', x, y, z + offset, radius, height, 'z', 6)
    else if (axis === 'y') this.cyl('bolts', x, y + offset, z, radius, height, 'y', 6)
    else this.cyl('bolts', x + offset, y, z, radius, height, 'x', 6)
  }

  /** Bolted steel anchor baseplate with 4 corner hex anchor bolts resting cleanly on top of a plinth. */
  baseplate(x: number, y: number, zPlinthTop: number, plateW: number, plateD: number, round = false): void {
    const plateH = 0.018
    const zMid = zPlinthTop + plateH / 2
    if (round) {
      this.cyl('hardware', x, y, zMid, plateW / 2, plateH, 'z', 14)
      const r = plateW * 0.37
      for (const a of [Math.PI * 0.25, Math.PI * 0.75, Math.PI * 1.25, Math.PI * 1.75]) {
        this.hexBolt(x + Math.cos(a) * r, y + Math.sin(a) * r, zPlinthTop + plateH + 0.002, 'z', 0.010, 0.014)
      }
    } else {
      this.box('hardware', x, y, zMid, plateW, plateD, plateH)
      const ox = plateW / 2 - 0.026
      const oy = plateD / 2 - 0.026
      for (const sx of [-ox, ox]) {
        for (const sy of [-oy, oy]) {
          this.hexBolt(x + sx, y + sy, zPlinthTop + plateH + 0.002, 'z', 0.010, 0.014)
        }
      }
    }
  }

  /** Bolted top flange collar & cantilever gusset plate where a roof arm meets a column. */
  columnHeadJoint(x: number, y: number, zTop: number, postW: number, postD: number): void {
    const capH = 0.018
    this.box('hardware', x, y, zTop - capH / 2, postW + 0.055, postD + 0.055, capH)
    // Vertical steel gusset fin supporting the forward roof cantilever.
    this.box('hardware', x, y - postD / 2 - 0.045, zTop - 0.085, 0.016, 0.09, 0.14)
    // 2 hex bolts on the side of the column collar.
    for (const sy of [-postD * 0.28, postD * 0.28]) {
      this.cyl('bolts', x - postW / 2 - 0.007, y + sy, zTop - 0.055, 0.008, 0.012, 'x', 6)
      this.cyl('bolts', x + postW / 2 + 0.007, y + sy, zTop - 0.055, 0.008, 0.012, 'x', 6)
    }
  }

  /**
   * Break a horizontal structural transom beam into real bolted bay segments with weld/expansion
   * gaps, twin steel splice fishplates, hex bolts at every column, and mid-span flange splices.
   */
  segmentedTransomBeam(
    g: THREE.Group,
    beamMat: THREE.Material,
    posts: readonly number[],
    xMin: number,
    xMax: number,
    y: number,
    z: number,
    depth: number,
    height: number,
    postHalfW: number,
  ): void {
    if (isLowDetail()) return
    const sorted = [...posts].sort((a, b) => a - b)
    // Build individual beam segments stopping with a 4 mm weld/splice clearance at every column.
    const cuts = [xMin, ...sorted, xMax]
    for (let i = 0; i < cuts.length - 1; i++) {
      const leftIsPost = i > 0
      const rightIsPost = i + 1 < cuts.length - 1
      const a = cuts[i] + (leftIsPost ? postHalfW + 0.004 : 0)
      const b = cuts[i + 1] - (rightIsPost ? postHalfW + 0.004 : 0)
      const segW = b - a
      if (segW < 0.06) continue
      const mx = (a + b) / 2
      slab(g, beamMat, mx, y, z, segW, depth, height)
      // Mid-span bolted steel splice flange on wide bays (> 2.4 m).
      if (segW > 2.4) {
        this.box('hardware', mx, y, z, 0.018, depth + 0.036, height + 0.036)
        this.box('seams', mx, y, z, 0.004, depth + 0.040, height + 0.040)
        for (const dz of [-height * 0.30, height * 0.30]) {
          this.cyl('bolts', mx, y - depth / 2 - 0.010, z + dz, 0.009, 0.014, 'y', 6)
          this.cyl('bolts', mx, y + depth / 2 + 0.010, z + dz, 0.009, 0.014, 'y', 6)
        }
      }
    }

    // Bolted steel splice fishplates + 4 hex bolts straddling each column-to-beam connection.
    for (const px of sorted) {
      if (px < xMin + 0.05 && px > xMax - 0.05) continue
      const plateW = postHalfW * 2 + 0.14
      const clampedW = Math.min(plateW, Math.max(0.12, Math.min(px - xMin, xMax - px) * 2 + postHalfW * 2))
      const plateYFront = y - depth / 2 - 0.009
      const plateYBack = y + depth / 2 + 0.009
      this.box('hardware', px, plateYFront, z, clampedW, 0.012, height + 0.022)
      this.box('hardware', px, plateYBack, z, clampedW, 0.012, height + 0.022)
      // Dark weld/expansion shadow line on each side of the column.
      for (const side of [-1, 1]) {
        const sx = px + side * (postHalfW + 0.002)
        if (sx > xMin + 0.02 && sx < xMax - 0.02) {
          this.box('seams', sx, y, z, 0.004, depth + 0.004, height + 0.004)
          for (const dz of [-height * 0.28, height * 0.28]) {
            const bx = px + side * Math.min(postHalfW + 0.042, clampedW * 0.38)
            this.cyl('bolts', bx, plateYFront - 0.008, z + dz, 0.008, 0.012, 'y', 6)
            this.cyl('bolts', bx, plateYBack + 0.008, z + dz, 0.008, 0.012, 'y', 6)
          }
        }
      }
    }
  }

  /** Modular aluminum/steel cladding panel seams along the front roof fascia + soffit grid + LED strips. */
  roofCladdingAndLights(
    cx: number,
    width: number,
    yFrontFace: number,
    zFascia: number,
    hFascia: number,
    zSoffitUnderside: number,
    ySoffitMin: number,
    ySoffitMax: number,
    xSoffitMin: number,
    xSoffitMax: number,
    panelPitch = 1.15,
    ledBays?: readonly [number, number][],
  ): void {
    const x0 = cx - width / 2
    const count = Math.max(2, Math.round(width / panelPitch))
    const step = width / count
    for (let i = 1; i < count; i++) {
      const sx = x0 + i * step
      // Vertical panel expansion groove cleanly proud of front fascia by 2 mm (zero coplanar face).
      if (hFascia > 0.03) {
        this.box('seams', sx, yFrontFace - 0.003, zFascia, 0.008, 0.004, hFascia - 0.012)
      }
      // Matching transverse soffit cladding seam line cleanly below soffit underside.
      if (sx > xSoffitMin + 0.08 && sx < xSoffitMax - 0.08) {
        this.box('seams', sx, (ySoffitMin + ySoffitMax) / 2, zSoffitUnderside - 0.003, 0.008, ySoffitMax - ySoffitMin - 0.08, 0.004)
      }
    }
    // Longitudinal soffit centre seam line.
    const soffitSpanX = xSoffitMax - xSoffitMin - 0.16
    if (soffitSpanX > 0.5) {
      this.box('seams', (xSoffitMin + xSoffitMax) / 2, (ySoffitMin + ySoffitMax) / 2, zSoffitUnderside - 0.003, soffitSpanX, 0.008, 0.004)
    }
    // Recessed slim linear LED soffit light fixtures centered above each waiting bay.
    const bays = ledBays ?? [[cx, Math.min(width * 0.45, 1.5)]]
    for (const [bx, bw] of bays) {
      const clampedW = Math.min(bw * 0.72, xSoffitMax - xSoffitMin - 0.4)
      if (clampedW < 0.35) continue
      const ly = ySoffitMin + (ySoffitMax - ySoffitMin) * 0.42
      this.box('hardware', bx, ly, zSoffitUnderside - 0.006, clampedW + 0.04, 0.085, 0.010)
      this.box('glow', bx, ly, zSoffitUnderside - 0.013, clampedW, 0.052, 0.004)
    }
  }

  /** Bolted steel stand-off clamping brackets anchoring a lightbox or route cabinet to its adjacent columns. */
  cabinetClamps(xLeftEdge: number, xRightEdge: number, y: number, zCenter: number, h: number, leftPostX: number, rightPostX: number, postHalfW: number): void {
    for (const dz of [-h * 0.36, h * 0.36]) {
      const z = zCenter + dz
      // Left clamp bridging post right face -> cabinet left edge.
      const l0 = leftPostX + postHalfW
      const l1 = xLeftEdge
      if (l1 - l0 > 0.012 && l1 - l0 < 0.45) {
        const lm = (l0 + l1) / 2
        const lw = l1 - l0 + 0.004
        this.box('hardware', lm, y, z, lw, 0.055, 0.052)
        this.cyl('bolts', lm, y - 0.032, z, 0.007, 0.010, 'y', 6)
        this.cyl('bolts', lm, y + 0.032, z, 0.007, 0.010, 'y', 6)
      }
      // Right clamp bridging cabinet right edge -> post left face.
      const r0 = xRightEdge
      const r1 = rightPostX - postHalfW
      if (r1 - r0 > 0.012 && r1 - r0 < 0.45) {
        const rm = (r0 + r1) / 2
        const rw = r1 - r0 + 0.004
        this.box('hardware', rm, y, z, rw, 0.055, 0.052)
        this.cyl('bolts', rm, y - 0.032, z, 0.007, 0.010, 'y', 6)
        this.cyl('bolts', rm, y + 0.032, z, 0.007, 0.010, 'y', 6)
      }
    }
    // Crisp dark miter seam ticks at the cabinet frame corners (front & back).
    const cw = xRightEdge - xLeftEdge
    const cx = (xLeftEdge + xRightEdge) / 2
    for (const sideY of [y - CABINET_D / 2 - 0.002, y + CABINET_D / 2 + 0.002]) {
      this.box('seams', cx, sideY, zCenter + h / 2 - 0.012, cw - 0.04, 0.003, 0.005)
      this.box('seams', cx, sideY, zCenter - h / 2 + 0.012, cw - 0.04, 0.003, 0.005)
    }
  }

  /** Bolted floor footplates + carriage bolts for seating benches. */
  benchHardware(x: number, w: number, depth: number, legOffsets: readonly number[]): void {
    const y = 0.35
    for (const dx of legOffsets) {
      const lx = x + dx
      // Floor mounting steel flange + 2 anchor bolts.
      this.box('hardware', lx, y, 0.008, 0.14, depth * 0.88, 0.016)
      this.hexBolt(lx, y - depth * 0.34, 0.018, 'z', 0.008, 0.011)
      this.hexBolt(lx, y + depth * 0.34, 0.018, 'z', 0.008, 0.011)
      // Under-seat bolted angle bracket.
      this.box('hardware', lx, y, 0.442, 0.11, depth * 0.84, 0.016)
    }
    // Longitudinal steel tie-bar connecting the bench legs underneath.
    this.box('hardware', x, y, 0.32, w * 0.64, 0.035, 0.035)
  }

  emit(g: THREE.Group, m: ShelterMats, city: CityStyle): void {
    if (isLowDetail()) return
    const addMerged = (list: THREE.BufferGeometry[], mat: THREE.Material, suffix: string) => {
      if (list.length === 0) return
      const merged = mergeGeometries(list, false)
      for (const geo of list) geo.dispose()
      if (!merged) return
      const mesh = new THREE.Mesh(merged, mat)
      mesh.name = `busstop_${city}_${suffix}`
      g.add(mesh)
    }
    addMerged(this.hardware, m.hardware, 'hardware')
    addMerged(this.bolts, m.bolt, 'bolts')
    addMerged(this.seams, m.seam, 'seams')
    addMerged(this.glow, m.glow, 'led')
  }
}

function lowTubeGeometry(sx: number, sy: number, sz: number): THREE.BufferGeometry {
  const axis = sx >= sy && sx >= sz ? 'x' : sy >= sz ? 'y' : 'z'
  const low = new THREE.CylinderGeometry(1, 1, 1, 3, 1, true)
  if (axis === 'x') low.rotateZ(Math.PI / 2)
  if (axis === 'z') low.rotateX(Math.PI / 2)
  low.computeBoundingBox()
  const bounds = low.boundingBox!
  const extent = bounds.getSize(new THREE.Vector3())
  const centre = bounds.getCenter(new THREE.Vector3())
  low.translate(-centre.x, -centre.y, -centre.z)
  low.scale(sx / extent.x, sy / extent.y, sz / extent.z)
  return low
}

function addLowTube(
  g: THREE.Group,
  mat: THREE.Material,
  x: number,
  y: number,
  z: number,
  sx: number,
  sy: number,
  sz: number,
): THREE.Mesh {
  const mesh = new THREE.Mesh(lowTubeGeometry(sx, sy, sz), mat)
  mesh.position.set(x, y, z)
  g.add(mesh)
  return mesh
}

function addRoofSlab(
  g: THREE.Group,
  mat: THREE.Material,
  x: number,
  y: number,
  z: number,
  sx: number,
  sy: number,
  sz: number,
  proxyW = sx,
  proxyD = 1.88,
  rotX = 0,
): THREE.Mesh {
  const geo = isLowDetail() ? new THREE.PlaneGeometry(proxyW, proxyD) : new THREE.BoxGeometry(sx, sy, sz)
  const mesh = new THREE.Mesh(geo, mat)
  mesh.position.set(x, y, z)
  if (rotX) mesh.rotation.x = rotX
  g.add(mesh)
  return mesh
}

function addCylinderPost(
  g: THREE.Group,
  mat: THREE.Material,
  x: number,
  y: number,
  zBottom: number,
  height: number,
  radius: number,
  segments = 12,
): THREE.Mesh {
  const geo = tierCylinderGeometry(radius, radius, height, segments, Math.max(6, Math.round(segments * 0.67)), 3, true)
  geo.rotateX(Math.PI / 2)
  const mesh = new THREE.Mesh(geo, mat)
  mesh.position.set(x, y, zBottom + height / 2)
  g.add(mesh)
  return mesh
}

function addArchCanopy(
  g: THREE.Group,
  outerMat: THREE.Material,
  innerMat: THREE.Material | null,
  ribMat: THREE.Material,
  details: FabricationDetails,
  cx: number,
  width: number,
  posts: readonly number[],
  zEave: number,
  zCrown: number,
  yMin: number,
  yMax: number,
  withCorrugatedRibs: boolean,
): void {
  const spanY = yMax - yMin
  const rise = zCrown - zEave
  const archZ = (u: number) => zEave + rise * Math.sin(Math.PI * u)

  if (isLowDetail()) {
    const zm = (archZ(0.4) + archZ(0.6)) / 2
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(width, spanY), outerMat)
    mesh.position.set(cx, (yMin + yMax) / 2, zm)
    g.add(mesh)
    return
  }

  const segs = tierSegments(5, 3, 1)
  for (let i = 0; i < segs; i++) {
    const u0 = i / segs
    const u1 = (i + 1) / segs
    const y0 = yMin + u0 * spanY
    const y1 = yMin + u1 * spanY
    const z0 = archZ(u0)
    const z1 = archZ(u1)
    const dy = y1 - y0
    const dz = z1 - z0
    const len = Math.hypot(dy, dz) + 0.012
    const tilt = Math.atan2(dz, dy)
    const ym = (y0 + y1) / 2
    const zm = (z0 + z1) / 2
    const shell = slab(g, outerMat, cx, ym, zm, width, len, 0.042)
    shell.rotation.x = tilt
    if (innerMat) {
      const liner = slab(g, innerMat, cx, ym, zm - 0.036, width - 0.14, len - 0.016, 0.016)
      liner.rotation.x = tilt
    }
  }

  // Curved structural ribs with bolted gutter end-shoes at each column bay.
  for (const px of posts) {
    for (let i = 0; i < segs; i++) {
      const u0 = i / segs
      const u1 = (i + 1) / segs
      const y0 = yMin + u0 * spanY
      const y1 = yMin + u1 * spanY
      const z0 = archZ(u0) - 0.068
      const z1 = archZ(u1) - 0.068
      const dy = y1 - y0
      const dz = z1 - z0
      const rib = slab(g, ribMat, px, (y0 + y1) / 2, (z0 + z1) / 2, 0.064, Math.hypot(dy, dz) + 0.008, 0.048)
      rib.rotation.x = Math.atan2(dz, dy)
    }
    // Bolted stainless end-cleats tying each curved rib to front/rear gutters.
    for (const gy of [yMin + 0.04, yMax - 0.04]) {
      details.box('hardware', px, gy, zEave - 0.055, 0.092, 0.055, 0.045)
      details.cyl('bolts', px - 0.050, gy, zEave - 0.055, 0.008, 0.010, 'x', 6)
      details.cyl('bolts', px + 0.050, gy, zEave - 0.055, 0.008, 0.010, 'x', 6)
    }
  }

  // Longitudinal gutters & purlins with expansion seams.
  slab(g, ribMat, cx, yMin, zEave - 0.035, width, 0.072, 0.072)
  slab(g, ribMat, cx, yMax, zEave - 0.035, width, 0.072, 0.072)
  const gutterSeamCount = Math.max(2, Math.round(width / 1.25))
  for (let i = 1; i < gutterSeamCount; i++) {
    const sx = cx - width / 2 + (i * width) / gutterSeamCount
    details.box('seams', sx, yMin - 0.038, zEave - 0.035, 0.008, 0.004, 0.066)
  }
  const purlinUs = withCorrugatedRibs ? [0.18, 0.35, 0.5, 0.65, 0.82] : [0.25, 0.5, 0.75]
  for (const u of purlinUs) {
    const py = yMin + u * spanY
    const pz = archZ(u) - 0.062
    slab(g, withCorrugatedRibs && innerMat ? innerMat : ribMat, cx, py, pz, width - 0.08, 0.038, 0.028)
  }
  // Linear crown soffit LED strip tucked cleanly below the centre purlin.
  const ledW = Math.min(width * 0.52, 2.6)
  const ledZ = archZ(0.5) - 0.085
  details.box('hardware', cx, (yMin + yMax) / 2, ledZ, ledW + 0.04, 0.075, 0.012)
  details.box('glow', cx, (yMin + yMax) / 2, ledZ - 0.008, ledW, 0.048, 0.004)
}

function addSlattedBench(
  g: THREE.Group,
  seatMat: THREE.Material,
  legMat: THREE.Material,
  accentMat: THREE.Material | null,
  details: FabricationDetails,
  x: number,
  w: number,
  depth: number,
  slats: number,
  withArmrests = false,
): void {
  const y = 0.35
  const seatZ = 0.48
  const baseSeat = new THREE.Mesh(tierPanelGeometry(w, depth, 0.052, 'z', currentModelDetail(), 1), seatMat)
  baseSeat.position.set(x, y, seatZ)
  g.add(baseSeat)
  if (isHighDetail() && slats > 1 && accentMat) {
    // Raised slat-separation ribs cleanly proud of seat top (z = 0.506..0.520) — zero coplanar face.
    const railStep = (depth - 0.08) / Math.max(1, slats - 1)
    for (let i = 0; i < slats; i++) {
      const sy = y - (depth - 0.08) / 2 + i * railStep
      slab(g, accentMat, x, sy, seatZ + 0.033, w - 0.04, 0.020, 0.012)
    }
  }
  const legOffsets = [-w * 0.32, w * 0.32]
  for (const dx of legOffsets) {
    // Bench legs start cleanly above bolted floor flange (z = 0.016..0.448) and stay visible in Low detail.
    if (isLowDetail()) addLowTube(g, legMat, x + dx, y, 0.232, 0.088, depth * 0.76, 0.432)
    else slab(g, legMat, x + dx, y, 0.232, 0.088, depth * 0.76, 0.432)
  }
  details.benchHardware(x, w, depth, legOffsets)
  if (!isLowDetail() && withArmrests) {
    for (const dx of [-w / 2 + 0.04, 0, w / 2 - 0.04]) {
      slab(g, legMat, x + dx, y, seatZ + 0.11, 0.038, depth * 0.78, 0.155)
    }
  }
}

/**
 * Build a photo-verified city-styled bus stop shelter for any of the 12 Station Designer
 * cities (including Guangzhou's classic dark-green & cream shelter) with bolted steel
 * fabrication details, segmented transom beams, and aspect-matched signage.
 */
export function buildCityBusstop(
  ctx: ModuleContext,
  mod: Extract<Module, { type: 'busstop' }>,
  city: CityStyle,
): THREE.Group {
  const spec = busstopStyleSpec(city)
  const m = createShelterMats(ctx, spec)
  const details = new FabricationDetails()
  const g = new THREE.Group()
  g.userData.busstopCityStyle = busstopStyleFor(city)

  const cx = (mod.w - 1) / 2
  const cy = 0.5
  const width = mod.w - 0.12
  const roofX0 = cx - width / 2
  const roofX1 = cx + width / 2
  const isLong = mod.cfg.variant === 'long'
  const posts = isLong ? [0, 1.15, 4.4, mod.w - 1] : [0, 1.15, mod.w - 1]
  // Keep every cabinet/lightbox cleanly clear of posts with room for bolted clamping brackets.
  const panels: Array<[number, number]> = isLong ? [[2.75, 2.8], [5.7, 2.25]] : [[2.08, 1.58]]
  const low = isLowDetail()

  let postHalfW = 0.065

  // 1. City-specific canopy, columns, segmented structural beams, and architectural header/accent.
  switch (spec.canopyKind) {
    case 'guangzhou-flat': {
      postHalfW = 0.07
      for (const x of posts) {
        const outer = x === posts[0] || x === posts[posts.length - 1]
        if (low) {
          if (outer) addLowTube(g, m.frame, x, 1.12, 1.464, 0.14, 0.14, 2.752)
          continue
        }
        slab(g, m.plinth, x, 1.12, 0.035, 0.25, 0.25, 0.07)
        details.baseplate(x, 1.12, 0.07, 0.22, 0.22)
        slab(g, m.frame, x, 1.12, 1.464, 0.14, 0.14, 2.752)
        details.columnHeadJoint(x, 1.12, 2.840, 0.14, 0.14)
        const brace = slab(g, m.frame, x, 0.72, 2.58, 0.075, 0.78, 0.075)
        brace.rotation.x = -0.34
      }
      details.segmentedTransomBeam(g, m.frame, posts, roofX0 + 0.04, roofX1 - 0.04, 1.12, 2.41, 0.125, 0.130, postHalfW)
      // Classic Guangzhou flat deep-green roof (exact 3.88/7.88 x 1.88 x 3.00 m envelope)
      // with recessed warm-orange front fascia channel and warm-cream underside soffit.
      addRoofSlab(g, m.roof, cx, 0.514, 2.940, width, 1.852, 0.120, width, 1.88)
      if (!low) {
        // Top & bottom green eave drip lips reach y = -0.440; recessed orange band sits strictly
        // between them with 2 mm shadow grooves (zero coplanar faces or volume interpenetration).
        slab(g, m.roof, cx, -0.426, 2.988, width, 0.028, 0.024)
        slab(g, m.roof, cx, -0.426, 2.892, width, 0.028, 0.024)
        slab(g, m.accent, cx, -0.4235, 2.940, width - 0.008, 0.023, 0.068)
        slab(g, m.soffit, cx, cy, 2.860, width - 0.14, 1.72, 0.036)
        // Modular cladding panel expansion seams stay cleanly within y >= -0.440 + recessed linear soffit LEDs.
        details.roofCladdingAndLights(cx, width, -0.435, 2.940, 0.072, 2.842, -0.36, 1.36, roofX0 + 0.08, roofX1 - 0.08, 1.15, panels)
      }
      break
    }

    case 'shenzhen-vault': {
      postHalfW = 0.065
      for (const x of posts) {
        const outer = x === posts[0] || x === posts[posts.length - 1]
        if (low) {
          if (outer) addLowTube(g, m.frame, x, 1.12, 1.319, 0.13, 0.13, 2.462)
          continue
        }
        slab(g, m.plinth, x, 1.12, 0.035, 0.24, 0.24, 0.07)
        details.baseplate(x, 1.12, 0.07, 0.21, 0.21)
        slab(g, m.frame, x, 1.12, 1.319, 0.13, 0.13, 2.462)
        details.columnHeadJoint(x, 1.12, 2.55, 0.13, 0.13)
        const brace = slab(g, m.frame, x, 0.72, 2.42, 0.062, 0.74, 0.062)
        brace.rotation.x = -0.22
      }
      details.segmentedTransomBeam(g, m.frame, posts, roofX0 + 0.04, roofX1 - 0.04, 1.12, 2.41, 0.115, 0.120, postHalfW)
      addArchCanopy(g, m.roof, m.soffit, m.frame, details, cx, width, posts, 2.59, 2.75, -0.40, 1.40, true)
      const signW = Math.min(width * 0.50, 2.4)
      slab(g, m.accent, cx, -0.30, 2.865, signW, 0.088, 0.21)
      const szHeader = cityHeaderSignAppearance('shenzhen')!
      mountHeaderSignPlate(g, ctx, city, signW - 0.08, 0.17, cx, -0.348, 2.865, szHeader.bg, szHeader.ink, szHeader.border)
      if (!low) {
        for (const sx of [cx - signW * 0.36, cx + signW * 0.36]) {
          slab(g, m.frame, sx, -0.30, 2.675, 0.052, 0.052, 0.17)
          details.box('hardware', sx, -0.30, 2.60, 0.082, 0.082, 0.016)
        }
      }
      break
    }

    case 'shanghai-pitched': {
      postHalfW = 0.068
      for (const x of posts) {
        const outer = x === posts[0] || x === posts[posts.length - 1]
        if (low) {
          if (outer) addLowTube(g, m.frame, x, 1.12, 0.078 + 2.47 / 2, 0.136, 0.136, 2.47)
          continue
        }
        addCylinderPost(g, m.plinth, x, 1.12, 0.0, 0.06, 0.125, 12)
        details.baseplate(x, 1.12, 0.06, 0.22, 0.22, true)
        addCylinderPost(g, m.frame, x, 1.12, 0.078, 2.47, 0.068, 12)
        details.columnHeadJoint(x, 1.12, 2.548, 0.136, 0.136)
        const arm = slab(g, m.secondary, x, 0.60, 2.615, 0.062, 1.08, 0.068)
        arm.rotation.x = -0.155
      }
      details.segmentedTransomBeam(g, m.secondary, posts, roofX0 + 0.04, roofX1 - 0.04, 1.12, 2.41, 0.10, 0.115, postHalfW)
      addRoofSlab(g, m.roof, cx, cy, 2.72, width, 1.80, 0.072, width, 1.80, -0.155)
      if (!low) {
        const soffit = slab(g, m.soffit, cx, cy, 2.665, width - 0.16, 1.60, 0.022)
        soffit.rotation.x = -0.155
        if (m.glass) {
          const skylight = slab(g, m.glass, cx, 0.12, 2.792, width - 0.30, 0.44, 0.018)
          skylight.rotation.x = -0.155
          const mulCount = Math.max(2, Math.round(width / 1.25))
          for (let i = 1; i < mulCount; i++) {
            details.box('hardware', roofX0 + (i * width) / mulCount, 0.12, 2.795, 0.024, 0.45, 0.024, -0.155)
          }
        }
        // Front fascia lip & proud Shanghai red pinstripe (strictly separated in Y).
        slab(g, m.roof, cx, -0.395, 2.89, width, 0.056, 0.105)
        slab(g, m.accent, cx, -0.431, 2.86, width - 0.04, 0.012, 0.030)
        const seamN = Math.max(2, Math.round(width / 1.15))
        for (let i = 1; i < seamN; i++) {
          details.box('seams', roofX0 + (i * width) / seamN, -0.425, 2.905, 0.008, 0.004, 0.055)
        }
        // Hanging rectangular charcoal transom bar with bolted drop rods & proud red stripe.
        const barW = Math.min(width * 0.56, 2.6)
        slab(g, m.roof, cx, -0.18, 2.57, barW, 0.062, 0.14)
        slab(g, m.accent, cx, -0.218, 2.518, barW - 0.06, 0.010, 0.026)
        for (const rx of [cx - barW * 0.36, cx + barW * 0.36]) {
          slab(g, m.frame, rx, -0.18, 2.715, 0.024, 0.024, 0.15)
          details.box('hardware', rx, -0.18, 2.646, 0.046, 0.046, 0.012)
        }
        // Linear soffit LED above seating bays.
        for (const [bx, bw] of panels) {
          const lw = Math.min(bw * 0.68, 1.8)
          details.box('hardware', bx, 0.28, 2.665, lw + 0.04, 0.075, 0.012, -0.155)
          details.box('glow', bx, 0.28, 2.658, lw, 0.048, 0.004, -0.155)
        }
      }
      break
    }

    case 'beijing-cornice': {
      postHalfW = 0.075
      for (const x of posts) {
        const outer = x === posts[0] || x === posts[posts.length - 1]
        if (low) {
          if (outer) addLowTube(g, m.frame, x, 1.12, 1.384, 0.15, 0.15, 2.452)
          continue
        }
        slab(g, m.plinth, x, 1.12, 0.07, 0.27, 0.27, 0.14)
        details.baseplate(x, 1.12, 0.14, 0.23, 0.23)
        slab(g, m.frame, x, 1.12, 1.384, 0.15, 0.15, 2.452)
        details.columnHeadJoint(x, 1.12, 2.61, 0.15, 0.15)
        const brace = slab(g, m.frame, x, 0.72, 2.46, 0.075, 0.78, 0.075)
        brace.rotation.x = -0.26
      }
      details.segmentedTransomBeam(g, m.frame, posts, roofX0 + 0.04, roofX1 - 0.04, 1.12, 2.42, 0.135, 0.130, postHalfW)
      // Strictly stacked palace-grey roof + recessed warm cream soffit + upper tier.
      addRoofSlab(g, m.roof, cx, cy, 2.70, width, 1.88, 0.105)
      if (!low) {
        slab(g, m.soffit, cx, cy, 2.628, width - 0.16, 1.70, 0.028)
        slab(g, m.roof, cx, cy, 2.785, width - 0.18, 1.70, 0.060)
        details.roofCladdingAndLights(cx, width, -0.44, 2.70, 0.105, 2.614, -0.35, 1.35, roofX0 + 0.08, roofX1 - 0.08, 1.15, panels)
      }
      // Raised palace-wall crimson attic cornice signboard along the front eave (z = 2.818..2.988).
      const crestW = Math.min(width * 0.74, 3.6)
      slab(g, m.accent, cx, -0.34, 2.903, crestW, 0.092, 0.168)
      if (!low) {
        // Full-width 3D gold moulding frame cleanly proud of y = -0.386; text plate fills the inner gold frame edge-to-edge.
        slab(g, m.secondary, cx, -0.398, 2.976, crestW + 0.04, 0.020, 0.022)
        slab(g, m.secondary, cx, -0.398, 2.828, width, 0.020, 0.022)
        for (const ex of [cx - crestW / 2 + 0.028, cx + crestW / 2 - 0.028]) {
          slab(g, m.secondary, ex, -0.398, 2.902, 0.028, 0.020, 0.130)
        }
      }
      const bjHeader = cityHeaderSignAppearance('beijing')!
      mountHeaderSignPlate(g, ctx, city, crestW - 0.084, 0.126, cx, -0.391, 2.902, bjHeader.bg, bjHeader.ink)
      break
    }

    case 'chengdu-wrap': {
      postHalfW = 0.055
      const leftWallX = roofX0 + 0.065
      const rightWallX = roofX1 - 0.065
      // Wraparound satin-silver flush end piers stopping cleanly at roof underside (z = 2.816).
      for (const wx of [leftWallX, rightWallX]) {
        if (low) {
          addLowTube(g, m.frame, wx, 0.92, 1.452, 0.13, 0.96, 2.728)
          continue
        }
        slab(g, m.plinth, wx, 0.92, 0.035, 0.18, 1.02, 0.07)
        details.baseplate(wx, 0.92, 0.07, 0.16, 0.98)
        slab(g, m.frame, wx, 0.92, 1.452, 0.13, 0.96, 2.728)
        // Upper cantilevered shoulder stops strictly BEFORE pier front face (y = 0.436, 4 mm shadow seam).
        slab(g, m.frame, wx, 0.00, 2.636, 0.13, 0.872, 0.356)
        details.box('seams', wx, 0.438, 2.636, 0.134, 0.004, 0.352)
        // Recessed horizontal cladding seam bands along the end pier.
        for (const sz of [0.95, 1.85]) {
          details.box('seams', wx, 0.92, sz, 0.134, 0.964, 0.006)
        }
        // Inner dark soffit inlay cleanly offset 2 mm proud of inner face.
        slab(g, m.soffit, wx + (wx < cx ? 0.072 : -0.072), 0.92, 1.45, 0.012, 0.78, 2.64)
      }
      if (!low) {
        if (m.glass) slab(g, m.glass, rightWallX, 0.12, 1.24, 0.028, 0.60, 2.34)
        for (const x of posts.slice(1, -1)) {
          slab(g, m.plinth, x, 1.12, 0.035, 0.20, 0.20, 0.07)
          details.baseplate(x, 1.12, 0.07, 0.18, 0.18)
          slab(g, m.lightbox, x, 1.12, 1.434, 0.11, 0.11, 2.692)
          details.columnHeadJoint(x, 1.12, 2.78, 0.11, 0.11)
        }
      }
      details.segmentedTransomBeam(g, m.lightbox, posts.slice(1, -1), leftWallX + 0.075, rightWallX - 0.075, 1.12, 2.41, 0.11, 0.12, postHalfW)
      // Aerodynamic satin-silver wraparound roof slab (z = 2.820..2.960) + dark recessed soffit strictly below.
      addRoofSlab(g, m.roof, cx, cy, 2.89, width, 1.88, 0.14)
      if (!low) {
        slab(g, m.soffit, cx, cy, 2.798, width - 0.28, 1.66, 0.038)
        slab(g, m.secondary, cx, 0.24, 2.770, width - 0.36, 0.16, 0.012)
        // Vivid Chengdu emerald-green front fascia band strictly proud of roof front (-0.440 -> -0.456..-0.442).
        slab(g, m.accent, cx, -0.450, 2.835, width - 0.02, 0.016, 0.062)
        details.roofCladdingAndLights(cx, width, -0.44, 2.915, 0.085, 2.778, -0.33, 1.33, leftWallX + 0.10, rightWallX - 0.10, 1.2, panels)
      }
      break
    }

    case 'chongqing-portal': {
      postHalfW = 0.065
      for (const x of posts) {
        const outer = x === posts[0] || x === posts[posts.length - 1]
        if (low) {
          if (outer) addLowTube(g, m.frame, x, 1.14, 1.294, 0.13, 0.14, 2.412)
          continue
        }
        slab(g, m.plinth, x, 1.14, 0.035, 0.24, 0.24, 0.07)
        details.baseplate(x, 1.14, 0.07, 0.21, 0.21)
        slab(g, m.frame, x, 1.14, 1.294, 0.13, 0.14, 2.412)
        details.columnHeadJoint(x, 1.14, 2.50, 0.13, 0.14)
        const shoulder = slab(g, m.frame, x, 0.88, 2.50, 0.118, 0.56, 0.115)
        shoulder.rotation.x = -0.40
      }
      details.segmentedTransomBeam(g, m.frame, posts, roofX0 + 0.04, roofX1 - 0.04, 1.14, 2.41, 0.115, 0.120, postHalfW)
      addRoofSlab(g, m.roof, cx, cy, 2.68, width, 1.78, 0.092, width, 1.82, -0.095)
      if (!low) {
        const soffit = slab(g, m.soffit, cx, cy, 2.616, width - 0.16, 1.62, 0.026)
        soffit.rotation.x = -0.095
        // Front fascia lip seated cleanly ahead of roof front edge.
        slab(g, m.roof, cx, -0.412, 2.765, width, 0.048, 0.092)
        const cqSeams = Math.max(2, Math.round(width / 1.15))
        for (let i = 1; i < cqSeams; i++) {
          details.box('seams', roofX0 + (i * width) / cqSeams, -0.438, 2.765, 0.008, 0.004, 0.084)
        }
        for (const [bx, bw] of panels) {
          const lw = Math.min(bw * 0.68, 1.8)
          details.box('hardware', bx, 0.30, 2.615, lw + 0.04, 0.075, 0.012, -0.095)
          details.box('glow', bx, 0.30, 2.608, lw, 0.048, 0.004, -0.095)
        }
      }
      // Bold crimson rooftop station crest with exact-aspect text plate.
      const crestW = Math.min(width * 0.54, 2.7)
      slab(g, m.accent, cx, -0.32, 2.885, crestW, 0.064, 0.185)
      const cqHeader = cityHeaderSignAppearance('chongqing')!
      mountHeaderSignPlate(g, ctx, city, crestW - 0.08, 0.145, cx, -0.355, 2.885, cqHeader.bg, cqHeader.ink)
      if (!low) {
        for (const sx of [cx - crestW * 0.36, cx + crestW * 0.36]) {
          slab(g, m.frame, sx, -0.32, 2.775, 0.045, 0.045, 0.055)
          details.box('hardware', sx, -0.32, 2.752, 0.075, 0.075, 0.014)
        }
        // Sculpted royal-blue arched hood atop route cabinet cleanly below transom (z = 2.292..2.348).
        slab(g, m.secondary, ROUTE_X, CABINET_Y, 2.310, ROUTE_CABINET_W + 0.02, 0.184, 0.036)
        slab(g, m.secondary, ROUTE_X, CABINET_Y, 2.338, ROUTE_CABINET_W - 0.18, 0.184, 0.020)
      }
      break
    }

    case 'wuhan-bevel': {
      postHalfW = 0.072
      for (const x of posts) {
        const outer = x === posts[0] || x === posts[posts.length - 1]
        if (low) {
          if (outer) addLowTube(g, m.frame, x, 1.12, 1.394, 0.11, 0.14, 2.612)
          continue
        }
        slab(g, m.plinth, x, 1.12, 0.035, 0.26, 0.26, 0.07)
        details.baseplate(x, 1.12, 0.07, 0.23, 0.23)
        // True steel H-column: central web + distinct proud front & rear flanges.
        slab(g, m.frame, x, 1.12, 1.394, 0.11, 0.14, 2.612)
        slab(g, m.secondary, x, 1.036, 1.394, 0.145, 0.022, 2.59)
        slab(g, m.secondary, x, 1.204, 1.394, 0.145, 0.022, 2.59)
        details.columnHeadJoint(x, 1.12, 2.70, 0.145, 0.18)
        const strut = slab(g, m.frame, x, 0.66, 2.52, 0.075, 0.80, 0.080)
        strut.rotation.x = -0.22
      }
      details.segmentedTransomBeam(g, m.frame, posts, roofX0 + 0.04, roofX1 - 0.04, 1.12, 2.42, 0.125, 0.130, postHalfW)
      // Strictly stacked beveled gunmetal roof (z = 2.835..2.945) + top cap (2.948..2.988) + Yangtze blue fascia (2.732..2.832).
      addRoofSlab(g, m.roof, cx, cy, 2.89, width, 1.88, 0.11)
      if (!low) {
        slab(g, m.roof, cx, cy, 2.968, width - 0.16, 1.72, 0.040)
        slab(g, m.soffit, cx, cy, 2.716, width - 0.16, 1.72, 0.028)
        // Front Yangtze blue fascia strictly below roof (z = 2.732..2.832, y = -0.440..-0.398).
        slab(g, m.accent, cx, -0.419, 2.782, width, 0.042, 0.100)
        // Side wraparound Yangtze blue fascias stop cleanly behind front fascia (y = -0.396..1.440) — ZERO corner overlap!
        for (const ex of [roofX0 + 0.021, roofX1 - 0.021]) {
          slab(g, m.accent, ex, 0.522, 2.782, 0.042, 1.836, 0.100)
        }
        // Crisp silver drip bead cleanly below blue fascia (z = 2.712..2.730, y = -0.446..-0.428).
        slab(g, m.secondary, cx, -0.437, 2.721, width, 0.018, 0.018)
        details.roofCladdingAndLights(cx, width, -0.44, 2.782, 0.100, 2.702, -0.36, 1.36, roofX0 + 0.08, roofX1 - 0.08, 1.15, panels)
        // Classic Wuhan brushed-silver curved cap atop route board cleanly below transom.
        slab(g, m.secondary, ROUTE_X, CABINET_Y, 2.309, ROUTE_CABINET_W + 0.02, 0.184, 0.034)
        slab(g, m.secondary, ROUTE_X, CABINET_Y, 2.336, ROUTE_CABINET_W - 0.20, 0.184, 0.020)
      }
      break
    }

    case 'nanjing-glass-arch': {
      postHalfW = 0.07
      for (const x of posts) {
        const outer = x === posts[0] || x === posts[posts.length - 1]
        if (low) {
          if (outer) addLowTube(g, m.frame, x, 1.12, 1.40, 0.14, 0.14, 2.26)
          continue
        }
        // Stepped Republic-era (Minguo) cast-bronze plinth + bolted flange collar + shaft + capital.
        slab(g, m.plinth, x, 1.12, 0.08, 0.27, 0.27, 0.16)
        details.baseplate(x, 1.12, 0.16, 0.23, 0.23)
        slab(g, m.frame, x, 1.12, 0.225, 0.20, 0.20, 0.09)
        slab(g, m.frame, x, 1.12, 1.40, 0.14, 0.14, 2.26)
        slab(g, m.frame, x, 1.12, 2.36, 0.20, 0.20, 0.095)
        details.columnHeadJoint(x, 1.12, 2.53, 0.14, 0.14)
        const brace = slab(g, m.frame, x, 0.72, 2.46, 0.072, 0.76, 0.075)
        brace.rotation.x = -0.24
      }
      details.segmentedTransomBeam(g, m.frame, posts, roofX0 + 0.04, roofX1 - 0.04, 1.12, 2.42, 0.125, 0.125, postHalfW)
      addArchCanopy(g, m.glass ?? m.roof, null, m.roof, details, cx, width, posts, 2.59, 2.93, -0.41, 1.41, false)
      if (!low) {
        slab(g, m.secondary, ROUTE_X, CABINET_Y, 2.310, ROUTE_CABINET_W + 0.02, 0.184, 0.036)
        slab(g, m.secondary, ROUTE_X, CABINET_Y, 2.338, ROUTE_CABINET_W - 0.20, 0.184, 0.020)
      }
      break
    }

    case 'tianjin-fascia': {
      postHalfW = 0.07
      for (const x of posts) {
        const outer = x === posts[0] || x === posts[posts.length - 1]
        if (low) {
          if (outer) addLowTube(g, m.frame, x, 1.12, 1.454, 0.14, 0.155, 2.712)
          continue
        }
        slab(g, m.plinth, x, 1.12, 0.04, 0.26, 0.26, 0.08)
        details.baseplate(x, 1.12, 0.08, 0.22, 0.22)
        slab(g, m.frame, x, 1.12, 1.454, 0.14, 0.155, 2.712)
        slab(g, m.plinth, x, 1.12, 2.40, 0.19, 0.205, 0.065)
        details.columnHeadJoint(x, 1.12, 2.81, 0.14, 0.155)
        const brace = slab(g, m.frame, x, 0.72, 2.58, 0.075, 0.78, 0.078)
        brace.rotation.x = -0.26
      }
      details.segmentedTransomBeam(g, m.frame, posts, roofX0 + 0.04, roofX1 - 0.04, 1.12, 2.42, 0.125, 0.130, postHalfW)
      addRoofSlab(g, m.roof, cx, cy, 2.91, width, 1.88, 0.105)
      if (!low) {
        slab(g, m.soffit, cx, cy, 2.838, width - 0.16, 1.72, 0.028)
        // Prominent deep navy-teal front header fascia strictly below roof (z = 2.705..2.855, y = -0.440..-0.394).
        slab(g, m.accent, cx, -0.417, 2.780, width, 0.046, 0.150)
        // Top & bottom crisp silver beading rails strictly proud of y = -0.440.
        slab(g, m.soffit, cx, -0.448, 2.866, width + 0.008, 0.016, 0.020)
        slab(g, m.soffit, cx, -0.448, 2.694, width + 0.008, 0.016, 0.020)
        for (const ex of [roofX0 + 0.12, roofX1 - 0.12]) {
          slab(g, m.secondary, ex, -0.448, 2.780, 0.13, 0.014, 0.125)
        }
        details.roofCladdingAndLights(cx, width, -0.44, 2.780, 0.145, 2.824, -0.36, 1.36, roofX0 + 0.08, roofX1 - 0.08, 1.15, panels)
      }
      break
    }

    case 'hangzhou-ribbon': {
      postHalfW = 0.05
      const leftLegX = roofX0 + 0.05
      const rightLegX = roofX1 - 0.05
      for (const lx of [leftLegX, rightLegX]) {
        if (low) {
          addLowTube(g, m.frame, lx, 1.10, 1.359, 0.10, 0.24, 2.562)
          continue
        }
        slab(g, m.plinth, lx, 1.10, 0.03, 0.18, 0.32, 0.06)
        details.baseplate(lx, 1.10, 0.06, 0.15, 0.28)
        slab(g, m.frame, lx, 1.10, 1.359, 0.10, 0.24, 2.562)
        const knee = slab(g, m.frame, lx, 0.80, 2.68, 0.10, 0.68, 0.11)
        knee.rotation.x = -0.32
        // Champagne-bronze vertical reveal inlay strictly proud of inner face by 2 mm.
        slab(g, m.secondary, lx + (lx < cx ? 0.057 : -0.057), 1.10, 1.36, 0.012, 0.14, 2.48)
      }
      if (!low) {
        for (const x of posts.slice(1, -1)) {
          slab(g, m.plinth, x, 1.12, 0.03, 0.18, 0.18, 0.06)
          details.baseplate(x, 1.12, 0.06, 0.15, 0.15)
          slab(g, m.frame, x, 1.12, 1.449, 0.10, 0.11, 2.742)
          details.columnHeadJoint(x, 1.12, 2.82, 0.10, 0.11)
        }
      }
      details.segmentedTransomBeam(g, m.frame, posts.slice(1, -1), leftLegX + 0.06, rightLegX - 0.06, 1.12, 2.41, 0.10, 0.11, postHalfW)
      addRoofSlab(g, m.roof, cx, cy, 2.89, width, 1.86, 0.092, width, 1.86)
      if (!low) {
        if (m.glass) {
          slab(g, m.glass, cx, 0.28, 2.946, width - 0.34, 1.10, 0.018)
          const mulN = Math.max(2, Math.round(width / 1.2))
          for (let i = 1; i < mulN; i++) {
            details.box('hardware', roofX0 + (i * width) / mulN, 0.28, 2.948, 0.022, 1.11, 0.022)
          }
        }
        slab(g, m.soffit, cx, cy, 2.830, width - 0.22, 1.66, 0.022)
        // Proud silk-ribbon dark-jade & champagne-bronze front trim strips (y = -0.445..-0.432).
        slab(g, m.accent, cx, -0.438, 2.868, width - 0.04, 0.014, 0.046)
        slab(g, m.secondary, cx, -0.440, 2.918, width - 0.02, 0.016, 0.020)
        details.roofCladdingAndLights(cx, width, -0.43, 2.89, 0.088, 2.819, -0.33, 1.33, leftLegX + 0.08, rightLegX - 0.08, 1.15, panels)
        slab(g, m.frame, ROUTE_X, CABINET_Y, 2.310, ROUTE_CABINET_W + 0.02, 0.184, 0.036)
        slab(g, m.frame, ROUTE_X, CABINET_Y, 2.338, ROUTE_CABINET_W - 0.20, 0.184, 0.020)
      }
      break
    }

    case 'xian-tang': {
      postHalfW = 0.065
      for (const x of posts) {
        const outer = x === posts[0] || x === posts[posts.length - 1]
        if (low) {
          if (outer) addLowTube(g, m.frame, x, 1.12, 1.354, 0.13, 0.13, 2.312)
          continue
        }
        slab(g, m.plinth, x, 1.12, 0.09, 0.26, 0.26, 0.18)
        details.baseplate(x, 1.12, 0.18, 0.22, 0.22)
        slab(g, m.frame, x, 1.12, 1.354, 0.13, 0.13, 2.312)
        slab(g, m.accent, x, 1.12, 2.31, 0.165, 0.165, 0.042)
        // Stepped dougong corbel tiers strictly stacked without overlap.
        slab(g, m.roof, x, 0.86, 2.548, 0.12, 0.72, 0.072)
        slab(g, m.roof, x, 0.64, 2.624, 0.14, 1.16, 0.072)
        details.box('hardware', x, 1.12, 2.508, 0.17, 0.17, 0.016)
      }
      details.segmentedTransomBeam(g, m.roof, posts, roofX0 + 0.04, roofX1 - 0.04, 1.12, 2.41, 0.120, 0.125, postHalfW)
      // Tang dark-slate deck + cleanly joined upturned front/rear wing eaves + tile rib seams.
      addRoofSlab(g, m.roof, cx, cy, 2.748, width - 0.02, 1.46, 0.105, width, 1.88)
      if (!low) {
        const frontEave = slab(g, m.roof, cx, -0.23, 2.825, width, 0.43, 0.068)
        frontEave.rotation.x = -0.25
        const rearEave = slab(g, m.roof, cx, 1.23, 2.825, width, 0.43, 0.068)
        rearEave.rotation.x = 0.25
        // Subtle Tang ceramic tile-rib divisions across the upturned front eave.
        const ribN = Math.max(6, Math.round(width / 0.42))
        for (let i = 1; i < ribN; i++) {
          details.box('seams', roofX0 + (i * width) / ribN, -0.23, 2.862, 0.012, 0.41, 0.008, -0.25)
        }
        slab(g, m.roof, cx, cy, 2.852, width - 0.12, 0.24, 0.092)
        slab(g, m.accent, cx, cy, 2.930, Math.min(width * 0.34, 1.6), 0.095, 0.060)
        slab(g, m.soffit, cx, cy, 2.680, width - 0.22, 1.32, 0.024)
        slab(g, m.accent, cx, -0.440, 2.885, width, 0.016, 0.026)
        details.roofCladdingAndLights(cx, width, -0.44, 2.885, 0, 2.668, -0.14, 1.14, roofX0 + 0.12, roofX1 - 0.12, 1.15, panels)
        // Vermilion-red twin posts framing the silver route cabinet cleanly (10 mm reveal gap on each side, stopping below collar & transom).
        slab(g, m.frame, ROUTE_X - ROUTE_CABINET_W / 2 - 0.042, CABINET_Y, 1.26, 0.06, 0.20, 2.00)
        slab(g, m.frame, ROUTE_X + ROUTE_CABINET_W / 2 + 0.042, CABINET_Y, 1.26, 0.06, 0.20, 2.00)
      }
      break
    }

    case 'zhengzhou-monolith': {
      postHalfW = 0.065
      // Completely disjoint C-portal assembly: ZERO coplanar faces or volume intersections!
      const outerSkinW = 0.080
      const outerSkinX = roofX1 - outerSkinW / 2
      const gapW = 0.008
      const innerPierW = 0.192
      const innerPierRight = roofX1 - outerSkinW - gapW
      const innerPierX = innerPierRight - innerPierW / 2
      const innerPierLeft = innerPierRight - innerPierW

      if (low) {
        addLowTube(g, m.frame, innerPierX, 0.73, 1.323, innerPierW, 1.26, 2.470)
        addLowTube(g, m.frame, posts[0], 1.12, 1.323, 0.13, 0.14, 2.470)
        addRoofSlab(g, m.roof, cx, cy, 2.675, width, 1.88, 0.150)
        break
      }

      // Shared right-end concrete plinth (z = 0..0.07, stays strictly inside envelope x <= mod.w - 0.50).
      slab(g, m.plinth, roofX1 - 0.145, 0.73, 0.035, 0.30, 1.38, 0.07)
      // Bolted steel anchor flange for the dark-slate inner pier (z = 0.07..0.088).
      details.baseplate(innerPierX, 0.73, 0.07, innerPierW + 0.02, 1.28)
      // Outer light-grey C-skin vertical wrap stopping 8 mm below roof underside (z = 0.07..2.592).
      slab(g, m.roof, outerSkinX, 0.73, 1.331, outerSkinW, 1.34, 2.522)
      // Crisp recessed dark shadow reveal core at the horizontal C-bend (z = 2.592..2.600) and vertical seam gap.
      details.box('seams', outerSkinX, 0.73, 2.596, outerSkinW - 0.012, 1.32, 0.008)
      details.box('seams', innerPierRight + gapW / 2, 0.73, 1.32, gapW, 1.22, 2.44)
      // Horizontal aluminum cladding seams on the outer light-grey end wrap.
      for (const sz of [0.92, 1.76]) {
        details.box('seams', roofX1 + 0.002, 0.73, sz, 0.004, 1.32, 0.008)
      }
      // Thick solid dark-slate structural end pier stopping cleanly below soffit (z = 0.088..2.558).
      slab(g, m.frame, innerPierX, 0.73, 1.323, innerPierW, 1.26, 2.470)

      // Left & interior dark-slate columns standing on bolted baseplates (z = 0.088..2.558).
      const innerPosts = posts.slice(0, -1)
      for (const x of innerPosts) {
        slab(g, m.plinth, x, 1.12, 0.035, 0.24, 0.24, 0.07)
        details.baseplate(x, 1.12, 0.07, 0.21, 0.21)
        slab(g, m.frame, x, 1.12, 1.323, 0.13, 0.14, 2.470)
        details.columnHeadJoint(x, 1.12, 2.558, 0.13, 0.14)
        const brace = slab(g, m.frame, x, 0.72, 2.45, 0.072, 0.74, 0.072)
        brace.rotation.x = -0.20
      }
      // Segmented steel transom beam stopping cleanly at the dark-slate end pier's inner face (`innerPierLeft - 0.004`).
      details.segmentedTransomBeam(g, m.frame, innerPosts, roofX0 + 0.04, innerPierLeft - 0.004, 1.12, 2.41, 0.120, 0.125, postHalfW)
      // Bolted bracket where transom meets inner dark-slate pier.
      details.box('hardware', innerPierLeft - 0.012, 1.12, 2.41, 0.020, 0.165, 0.175)
      details.cyl('bolts', innerPierLeft - 0.026, 1.07, 2.46, 0.008, 0.010, 'x', 6)
      details.cyl('bolts', innerPierLeft - 0.026, 1.17, 2.46, 0.008, 0.010, 'x', 6)

      // Monolithic cool silver-grey C-canopy slab (z = 2.600..2.750).
      addRoofSlab(g, m.roof, cx, cy, 2.675, width, 1.88, 0.150)
      // Recessed soffit strictly left of the end pier (`roofX0 + 0.08 .. innerPierLeft - 0.01`) and below roof (`z = 2.562..2.598`).
      const soffitX0 = roofX0 + 0.08
      const soffitX1 = innerPierLeft - 0.01
      slab(g, m.soffit, (soffitX0 + soffitX1) / 2, cy, 2.580, soffitX1 - soffitX0, 1.68, 0.036)
      // Under-eave dark shadow drip bar tucked strictly UNDER the roof (`z = 2.572..2.598`, `y = -0.415..-0.365`, ZERO coplanar overlap!).
      slab(g, m.frame, cx, -0.390, 2.585, width - 0.04, 0.050, 0.026)
      details.roofCladdingAndLights(cx, width, -0.44, 2.675, 0.150, 2.562, -0.34, 1.34, soffitX0, soffitX1, 1.15, panels)

      // Iconic Zhengzhou elevated square rooftop logo cube mounted on bolted roof flange (z = 2.750..2.990).
      const cubeX = innerPierX
      details.baseplate(cubeX, 0.35, 2.750, 0.14, 0.14)
      slab(g, m.frame, cubeX, 0.35, 2.789, 0.06, 0.06, 0.042)
      slab(g, m.soffit, cubeX, 0.35, 2.900, 0.27, 0.18, 0.18)
      // Emerald & warm-orange dual bands strictly proud of cube front/back faces (y = 0.250..0.260 & 0.440..0.450).
      slab(g, m.accent, cubeX, 0.254, 2.936, 0.20, 0.010, 0.058)
      slab(g, m.secondary, cubeX, 0.254, 2.864, 0.20, 0.010, 0.058)
      slab(g, m.accent, cubeX, 0.446, 2.936, 0.20, 0.010, 0.058)
      slab(g, m.secondary, cubeX, 0.446, 2.864, 0.20, 0.010, 0.058)
      break
    }

    default: {
      addRoofSlab(g, m.roof, cx, cy, 2.94, width, 1.88, 0.12)
      break
    }
  }

  // 2. Slim route information cabinet at the left end (centered cleanly between posts[0] and posts[1], strictly below transom).
  const ROUTE_Z = 1.27
  const cabinetMat = city === 'xian' ? m.secondary : m.lightbox
  const routeCab = new THREE.Mesh(
    tierPanelGeometry(ROUTE_CABINET_W, CABINET_D, 2.04, 'y', currentModelDetail(), -1),
    cabinetMat,
  )
  routeCab.position.set(ROUTE_X, CABINET_Y, ROUTE_Z)
  g.add(routeCab)
  details.cabinetClamps(ROUTE_X - ROUTE_CABINET_W / 2, ROUTE_X + ROUTE_CABINET_W / 2, CABINET_Y, ROUTE_Z, 2.04, posts[0], posts[1], postHalfW)
  if (typeof document !== 'undefined') {
    const routeMat = ownedMaterial(
      ctx,
      new THREE.MeshBasicMaterial({
        map: canvasTexture(ROUTE_PX_W, ROUTE_PX_H, (c) => c.drawImage(cityBusstopRouteFace(ctx.data.name || t('metro_station'), city), 0, 0)),
      }),
    )
    routeMat.name = `busstop_${city}_routeBoard`
    bindArtworkTexture(g, routeMat.map!, (c, data) => c.drawImage(cityBusstopRouteFace(data.name || t('metro_station'), city), 0, 0))
    plate(g, routeMat, ROUTE_W, ROUTE_H, ROUTE_X, 0.998, ROUTE_Z, 0)
  } else {
    slab(g, m.accent, ROUTE_X, 0.995, ROUTE_Z, ROUTE_W, 0.02, ROUTE_H)
  }

  // 3. Landscape ad lightboxes & city-styled seating benches (strictly below transom beam).
  const PANEL_Z = 1.50
  const displays = [
    ...panels.map(([x, w]) => ({ x, w: w - 0.24, h: 1.45, z: PANEL_Z, shape: 'landscape' as const, faces: [0, 1] as const })),
    { x: ROUTE_X, w: ROUTE_W, h: ROUTE_H, z: ROUTE_Z, shape: 'portrait' as const, faces: [1] as const },
  ]
  const posters = panelPosters(mod.cfg.poster, displays.map((d) => d.shape))
  const benchDepth = city === 'wuhan' ? 0.42 : 0.36
  const benchSlats = city === 'chengdu' || city === 'hangzhou' ? 3 : 4
  panels.forEach(([x, w], i) => {
    const box = new THREE.Mesh(
      tierPanelGeometry(w, CABINET_D, 1.64, 'y', currentModelDetail(), -1),
      m.lightbox,
    )
    box.position.set(x, CABINET_Y, PANEL_Z)
    g.add(box)
    const leftPost = posts[i + 1]
    const rightPost = posts[i + 2] ?? posts[posts.length - 1]
    details.cabinetClamps(x - w / 2, x + w / 2, CABINET_Y, PANEL_Z, 1.64, leftPost, rightPost, postHalfW)
    const adRec = posters[i]
    for (const face of [0, 1] as const) {
      const sign = face ? 1 : -1
      if (!low) slab(g, m.lightbox, x, CABINET_Y + sign * FRAME_OFFSET, PANEL_Z, w - 0.14, 0.022, 1.54)
      if (!ctx.ads || !adRec) continue
      const lit = ctx.ads.adFace(adRec.slug, w - 0.24, 1.45)
      const ad = plateOf(g, lit.geometry, lit.material, x, CABINET_Y + sign * POSTER_OFFSET, PANEL_Z, face === 0 ? 0 : Math.PI)
      ad.userData.adPoster = adRec.slug
    }
    const benchW = Math.min(w - 0.12, Math.max(1.05, w * spec.benchWidthScale))
    const slatAccent = benchSlats > 1 ? m.benchLeg : null
    addSlattedBench(
      g,
      m.benchSeat,
      m.benchLeg,
      slatAccent,
      details,
      x,
      benchW,
      benchDepth,
      benchSlats,
      city === 'wuhan',
    )
  })

  // Rear portrait ad on the back of the route cabinet.
  if (!low) slab(g, m.lightbox, ROUTE_X, CABINET_Y + FRAME_OFFSET, ROUTE_Z, 0.80, 0.022, 1.96)
  const sideRec = posters[panels.length]
  if (ctx.ads && sideRec) {
    const sidePoster = ctx.ads.adFace(sideRec.slug, ROUTE_W, ROUTE_H)
    const sideAd = plateOf(g, sidePoster.geometry, sidePoster.material, ROUTE_X, CABINET_Y + POSTER_OFFSET, ROUTE_Z, Math.PI)
    sideAd.userData.adPoster = sideRec.slug
  }

  // Emit all merged steel fabrication details (bolted baseplates, hex bolts, beam splices, seams, soffit LEDs).
  details.emit(g, m, city)

  return placeLocal(g, mod)
}
