import { t } from '../../../sim/i18n.ts'
// Platform screen door builder. Lane E split of render/models.ts: moved verbatim, see PieceBuilder.ts.

import * as THREE from 'three'
import { modelNeighbours } from '../../modelNeighbours.ts'
import { bindArtworkTexture } from '../../artwork.ts'
import { PieceBuilder, canvasTexture, slab, finishSlab, plate, ownedMaterial, registerDoorLeaf } from '../PieceBuilder.ts'
import type { ModuleContext } from '../PieceBuilder.ts'
import { psdFullHeight, PSD_HALF_HEIGHT, PSD_FULL_DOOR_WIDTH_SCALE, PSD_WALL_OFFSET, PSD_BASE_DEPTH } from '../../../sim/constants.ts'
import { drawPsdBand, drawPsdDoorBand, drawPsdWarning, drawPsdArrow } from './PsdDecals.ts'
import { doorWidthAt, doorRunOffsets, trainScaleForStorey } from '../../../sim/stock.ts'
import type { StockClass } from '../../../sim/stock.ts'
import { rotateLocal } from '../../../sim/track.ts'
import { psdStyleFor, type CityPsdStyle, type CityStyle } from '../../../sim/cityStyles.ts'
import { signInkForBg } from '../../../sim/sign.ts'
import type { Module } from '../../../sim/types.ts'
import { finishPsdHousing, trimLampOverlap } from './PsdHousing.ts'
import { addHalfPsdWarningLights } from './HalfPsdWarningLight.ts'
import { addPsdMechanics } from './PsdMechanics.ts'
import { drawPsdHeader, psdHeaderInfo, PSD_HEADER_HEIGHT, PSD_HEADER_PIXELS } from './PsdHeader.ts'
import { createPsdIndicatorMaterial } from '../../doorWarningLights.ts'

/* ------------------------------------------------------------ platform door */

interface PsdDoorBadgeSpec {
  w: number
  h: number
  pxW: number
  pxH: number
  transparent: boolean
}

function psdFasciaBandInk(city: CityStyle | undefined, lineHex: string): string {
  switch (psdStyleFor(city)) {
    case 'chongqing':
    case 'shanghai':
      return '#c5cbd3'
    case 'chengdu':
      return '#c4c7cb'
    case 'xian':
      return '#273a4b'
    default:
      return lineHex
  }
}

function psdDoorBadgeSpec(style: CityPsdStyle): PsdDoorBadgeSpec | null {
  switch (style) {
    case 'chongqing': return { w: 0.17, h: 0.17, pxW: 128, pxH: 128, transparent: false }
    case 'shenzhen': return { w: 0.22, h: 0.135, pxW: 160, pxH: 96, transparent: true }
    case 'shanghai': return { w: 0.16, h: 0.16, pxW: 128, pxH: 128, transparent: true }
    case 'beijing': return { w: 0.17, h: 0.17, pxW: 128, pxH: 128, transparent: true }
    case 'chengdu': return { w: 0.16, h: 0.16, pxW: 128, pxH: 128, transparent: false }
    case 'nanjing': return { w: 0.145, h: 0.215, pxW: 128, pxH: 192, transparent: false }
    case 'xian': return { w: 0.16, h: 0.16, pxW: 128, pxH: 128, transparent: true }
    default: return null
  }
}

function drawPsdDoorBadge(c: CanvasRenderingContext2D, style: CityPsdStyle, bgHex: string, num: number): void {
  const numText = String(num)
  c.textAlign = 'center'
  c.textBaseline = 'middle'
  switch (style) {
    case 'chongqing':
      c.fillStyle = bgHex
      c.fillRect(0, 0, 128, 128)
      c.fillStyle = signInkForBg(bgHex)
      c.font = 'bold 74px "Helvetica Neue", Arial, sans-serif'
      c.fillText(numText, 64, 67)
      return
    case 'shenzhen':
      c.clearRect(0, 0, 160, 96)
      c.fillStyle = '#1668c4'
      c.beginPath()
      if (typeof c.roundRect === 'function') c.roundRect(6, 6, 148, 84, 24)
      else c.rect(6, 6, 148, 84)
      c.fill()
      c.strokeStyle = '#ffffff'
      c.lineWidth = 3
      c.stroke()
      c.fillStyle = '#ffffff'
      c.font = 'bold 50px "Microsoft YaHei", "Helvetica Neue", Arial, sans-serif'
      c.fillText(`${numText}${t('printed_psd_car_suffix_zh')}`, 80, 50)
      return
    case 'shanghai':
      c.clearRect(0, 0, 128, 128)
      c.fillStyle = '#ffffff'
      c.beginPath()
      c.arc(64, 64, 56, 0, Math.PI * 2)
      c.fill()
      c.strokeStyle = bgHex
      c.lineWidth = 9
      c.stroke()
      c.fillStyle = bgHex
      c.font = 'bold 64px "Helvetica Neue", Arial, sans-serif'
      c.fillText(numText, 64, 67)
      return
    case 'beijing':
      c.clearRect(0, 0, 128, 128)
      c.fillStyle = '#152744'
      c.beginPath()
      c.arc(64, 64, 58, 0, Math.PI * 2)
      c.fill()
      c.strokeStyle = '#ffffff'
      c.lineWidth = 6
      c.beginPath()
      c.arc(64, 64, 50, 0, Math.PI * 2)
      c.stroke()
      c.fillStyle = '#ffffff'
      c.font = 'bold 56px "Helvetica Neue", Arial, sans-serif'
      c.fillText(numText.padStart(2, '0'), 64, 67)
      return
    case 'chengdu':
      c.fillStyle = '#232629'
      c.fillRect(0, 0, 128, 128)
      c.fillStyle = '#f7d000'
      c.font = 'bold 74px "Helvetica Neue", Arial, sans-serif'
      c.fillText(numText, 64, 67)
      return
    case 'nanjing':
      c.fillStyle = '#f4f6f8'
      c.fillRect(0, 0, 128, 192)
      c.fillStyle = '#1e2328'
      c.fillRect(0, 0, 128, 4)
      c.fillRect(0, 0, 4, 192)
      c.fillRect(124, 0, 4, 192)
      c.fillRect(0, 136, 128, 56)
      c.fillStyle = '#181c20'
      c.font = 'bold 76px "Helvetica Neue", Arial, sans-serif'
      c.fillText(numText, 64, 72)
      c.fillStyle = '#f4f6f8'
      c.font = 'bold 32px "Helvetica Neue", Arial, sans-serif'
      c.fillText(t('printed_psd_badge'), 64, 166)
      return
    case 'xian':
      c.clearRect(0, 0, 128, 128)
      c.fillStyle = '#1c2329'
      c.beginPath()
      c.arc(64, 64, 56, 0, Math.PI * 2)
      c.fill()
      c.strokeStyle = '#ffffff'
      c.lineWidth = 4
      c.beginPath()
      c.arc(64, 64, 50, 0, Math.PI * 2)
      c.stroke()
      c.fillStyle = '#ffffff'
      c.font = 'bold 64px "Helvetica Neue", Arial, sans-serif'
      c.fillText(numText, 64, 67)
      return
    default:
      return
  }
}

/** Platform screen doors (站台门) along a `platform-edge` run. */
export function buildPsd(ctx: ModuleContext, mod: Extract<Module, { type: 'platform-edge' }>, fixedSpan?: readonly [number, number], housingOnly = false): THREE.Group {
  const mats = ctx.mats
  const g = new THREE.Group()
  // Local frame: the group sits on the origin cell's centre, the run along +x,
  // one cell deep. `side` says which way the track lies (left = local −y), so
  // the screen faces it.
  const x0 = fixedSpan?.[0] ?? -0.5
  const len = fixedSpan ? fixedSpan[1] - fixedSpan[0] : mod.w
  const z0 = 1
  const toward = mod.cfg.side === 'right' ? 1 : -1
  const yWall = toward * PSD_WALL_OFFSET
  const cx = x0 + len / 2

  // The line decides the door cadence; the screen is cut open where it lands.
  const line = ctx.data.lines.find((l) => l.id === mod.cfg.line) ?? ctx.data.lines[0]
  const colour = line?.colour ?? '#1b6fd6'
  const name = ctx.data.name || t('metro_station')
  const nameEn = ctx.data.nameEn || ''
  const headerInfo = psdHeaderInfo(line, mod, ctx.data.name)
  const cars = line?.cars ?? 6
  const stock = (line?.stock ?? 'B') as StockClass
  // 屏蔽门 全高 / 半高. The half-height screen (半高) stands 1.5 m and carries
  // the line header as stickers on its glass instead of a printed top band; the
  // full-height screen keeps the storey-tall glass and the header band above it.
  // §5.9: the safety line belongs to the platform even when its screen is absent.
  if (!fixedSpan) {
    const yellow = ownedMaterial(ctx, new THREE.MeshStandardMaterial({ color: 0xffc52e, roughness: 0.85 }));
    slab(g, yellow, cx, yWall - toward * 0.16, z0 + 0.0025, len, 0.10, 0.005).name = 'platform-yellow-line'
  }
  if ((mod.cfg.psd ?? line?.psd) === 'none') {
    g.position.set(mod.x + 0.5, mod.y + 0.5, mod.z)
    g.rotation.z = (mod.rot ?? 0) * Math.PI / 2
    return g
  }
  const gridHeight = 5
  const fullHeight = psdFullHeight(gridHeight)
  const modelScale = line?.modelScale ?? trainScaleForStorey(gridHeight)
  const half = (mod.cfg.psd ?? line?.psd) === 'half'
  // Widen the screen opening without moving its train-aligned centre (§1.13).
  // The half-height cap is part of the total height, above the black rail.
  const halfRailTop = PSD_HALF_HEIGHT - 0.05
  const headerH = 0.6
  // Glazing uses all clearance below the top-mounted information plate.
  const doorH = half ? halfRailTop - 0.12 : fullHeight - 0.05 - headerH
  const glassH = doorH
  const glassMid = z0 + glassH / 2
  const leafMid = z0 + doorH / 2
  // Single glass surfaces avoid competing front/back faces at grazing angles.
  // The shared pane finishes keep the same offset against flush platform walls.
  const fixedGlass = housingOnly ? mats.glass : mats.psdFixedGlass
  const movingGlass = housingOnly ? mats.tintedGlass : mats.psdMovingGlass
  const psdIndicatorMat = !housingOnly && !fixedSpan ? ownedMaterial(ctx, createPsdIndicatorMaterial()) : null
  if (psdIndicatorMat) g.userData.psdIndicatorMat = psdIndicatorMat
  const psdIndicator = housingOnly ? mats.glow : (psdIndicatorMat ?? mats.psdIndicator)
  const platYaw = toward < 0 ? Math.PI : 0
  // Openings that actually fall on this run, ascending. The cadence is measured
  // from the *consist* centre, which is the rail's run centre — not this edge's,
  // which may cover only part of the bed (a platform shorter than its rail, or a
  // run split by a wall). Anchoring on the rail is what keeps every opening on
  // the car door it exists to meet (§1.13); an edge that has lost its rail falls
  // back to assuming it is centred on the consist.
  const rail = mod.cfg.from ? modelNeighbours(ctx, 'track').find((m) => m.id === mod.cfg.from) : undefined
  const bed = rail?.type === 'track' ? rail : undefined
  const bedW = bed?.w ?? len
  // The edge's own first cell, in rail-local metres along the run.
  const i0 = bed ? rotateLocal(-(bed.rot ?? 0), mod.x - bed.x, mod.y - bed.y)[0] : (bedW - len) / 2
  const widthAt = (dx: number) => doorWidthAt({ stock, cars, modelScale }, dx + i0 - x0 - bedW / 2) * (half ? 1 : PSD_FULL_DOOR_WIDTH_SCALE)
  const openings = fixedSpan ? [] : doorRunOffsets({ stock, cars, modelScale }, bedW)
    .map((at) => at - i0 + x0)
    .filter((dx) => dx - widthAt(dx) / 2 > x0 + 0.1 && dx + widthAt(dx) / 2 < x0 + len - 0.1)
    .sort((a, b) => a - b)

  const mechanics = openings.length > 0
  // Sill and head run the full length; the glass itself is broken at the doors.
  // Keep the platform-side edge fixed, and extend the flush sill beneath the
  // full slide lane so neither bank exposes the trench under its moving doors.
  // Fixed end panels (`psd-end`) stand directly on a solid floor block with no
  // platform-edge inset cut, so emitting a track-edge threshold (`z <= 1`) or
  // buried concrete plinth would z-fight the floor top and slab underside.
  const isEndPanel = Boolean(fixedSpan) && !housingOnly
  const fixedFrameDepth = half ? 0.10 : 0.14
  const slideOffset = fixedFrameDepth / 2
  const sillTrackReach = slideOffset + (half ? 0.10 : 0.12) + 0.01
  const sillDepth = PSD_BASE_DEPTH / 2 + sillTrackReach
  const sillY = yWall + toward * (sillTrackReach - PSD_BASE_DEPTH / 2) / 2
  if (!isEndPanel) {
    slab(g, mats.black, cx, sillY, z0 - 0.01, len, sillDepth, 0.02).name = 'psd-threshold'
    const foundationBottom = z0 - 1, foundationTop = z0 - .02
    finishSlab(g, ctx.finish('floor.concrete'), cx, sillY, (foundationTop + foundationBottom) / 2, len, sillDepth, foundationTop - foundationBottom).name = 'psd-concrete-foundation'
  }
  const cityStyle = ctx.data.cityStyle
  const psdStyle = psdStyleFor(cityStyle)
  const badgeSpec = psdDoorBadgeSpec(psdStyle)
  if (!half) {
    // A deeper equipment/signage fascia, fitted to the existing full-height envelope.
    const headerBottom = glassH
    const headerZ = z0 + headerBottom + headerH / 2
    if (mechanics) {
      // The sign face and end caps form the front of the transom. The
      // removable black covers are fitted from the track side.
      slab(g, mats.white, cx, yWall - toward * .07, headerZ, len, .10, headerH).name = 'psd-info-housing'
      slab(g, mats.black, cx, yWall + toward * .05, z0 + headerBottom + .58, len, .14, .04).name = 'psd-drive-cover'
      for (const x of [x0 + .01, x0 + len - .01]) {
        slab(g, mats.black, x, yWall + toward * .05, z0 + headerBottom + .28, .02, .14, .56).name = 'psd-drive-end'
      }
    } else {
      slab(g, mats.white, cx, yWall, headerZ, len, .24, headerH).name = 'psd-info-housing'
    }
    slab(g, mats.black, cx, yWall, z0 + fullHeight - 0.025, len, 0.28, 0.05)
    // Station panels sit above train-aligned doorways; route panels fill
    // the fixed spans between them. Both face the platform only (§5.9).
    if (!fixedSpan) {
      const headerMaterial = (kind: 'route' | 'station') => {
        const map = canvasTexture(1024, PSD_HEADER_PIXELS, c => drawPsdHeader(c, kind, colour, headerInfo, name, nameEn, cityStyle))
        bindArtworkTexture(g, map, (c, data) => {
          const next = data.lines.find(l => l.id === mod.cfg.line) ?? data.lines[0]
          drawPsdHeader(c, kind, next?.colour ?? '#1b6fd6', psdHeaderInfo(next, mod, data.name), data.name || t('metro_station'), data.nameEn || '', data.cityStyle)
        })
        return ownedMaterial(ctx, new THREE.MeshBasicMaterial({map, side:THREE.FrontSide}))
      }
      const routeMat = headerMaterial('route'), stationMat = headerMaterial('station')
      const headerPanel = (a: number, b: number, station: boolean) => {
        if (b - a < 0.05) return
        const panel = plate(g, station ? stationMat : routeMat, b - a, headerH,
          (a + b) / 2, yWall - toward * 0.13, headerZ, platYaw)
        panel.name = station ? 'psd-station-header' : 'psd-route-header'
        panel.renderOrder = 1
      }
      let start = x0
      for (const dx of openings) {
        const doorW = widthAt(dx)
        headerPanel(start, dx - doorW / 2, false)
        headerPanel(dx - doorW / 2, dx + doorW / 2, true)
        start = dx + doorW / 2
      }
      headerPanel(start, x0 + len, false)
    }
    // The fascia's bottom edge follows the bound line colour (neutral metallic trim in
    // Chongqing/Shanghai/Chengdu and dark gunmetal in Xi'an).
    const bandMap = housingOnly ? null : canvasTexture(2,2,c=>{c.fillStyle=psdFasciaBandInk(cityStyle, colour);c.fillRect(0,0,2,2)})
    if (bandMap) bindArtworkTexture(g,bandMap,(c,data)=>{
      const lineHex = (data.lines.find(l=>l.id===mod.cfg.line)??data.lines[0])?.colour??'#1b6fd6'
      c.fillStyle=psdFasciaBandInk(data.cityStyle, lineHex)
      c.fillRect(0,0,2,2)
    })
    // A tiny live ink texture keeps the atlas/material key stable on recolour;
    // changing a shared solid material would force station-wide re-bucketing.
    const lineBand = bandMap ? ownedMaterial(ctx,new THREE.MeshBasicMaterial({map:bandMap})) : mats.white
    slab(g, lineBand, cx, yWall - toward * 0.13, z0 + headerBottom + 0.012, len, 0.03, 0.025).name='psd-line-colour-band'

  }
  // The red "mind the gap" threshold strip belongs only across train doorways
  // (between the 8 cm jambs), never under fixed glass panes or end returns.
  for (const dx of openings) {
    const stripW = widthAt(dx) - 0.08
    if (stripW > 0.05) slab(g, mats.gateRed, dx, yWall, z0 + 0.003, stripW, 0.03, 0.006).name = 'psd-warning-strip'
  }

  // Fixed glass infill: everything except the door openings, so an open door
  // actually shows the track instead of a wall of glass. A half screen prints
  // the line header as a sticker on each fixed panel — the top band it loses is
  // moved down onto the glass, which is where the reference art puts it.
  const stickerMap = half && !fixedSpan ? canvasTexture(2048, PSD_HEADER_PIXELS, (c) => {
    drawPsdHeader(c, 'route', colour, headerInfo, name, nameEn, cityStyle)
    c.save(); c.translate(1024, 0)
    drawPsdHeader(c, 'station', colour, headerInfo, name, nameEn, cityStyle)
    c.restore()
  }) : null
  if (stickerMap) bindArtworkTexture(g, stickerMap, (c, data) => {
    const next = data.lines.find(l => l.id === mod.cfg.line) ?? data.lines[0]
    const info = psdHeaderInfo(next, mod, data.name), ink = next?.colour ?? '#1b6fd6'
    drawPsdHeader(c, 'route', ink, info, data.name || t('metro_station'), data.nameEn || '', data.cityStyle)
    c.save(); c.translate(1024,0)
    drawPsdHeader(c, 'station', ink, info, data.name || t('metro_station'), data.nameEn || '', data.cityStyle)
    c.restore()
  })
  const stickerMat = stickerMap ? ownedMaterial(ctx, new THREE.MeshBasicMaterial({ map: stickerMap, side: THREE.FrontSide })) : null
  const bandMap = housingOnly || (half && fixedSpan) ? null : canvasTexture(1024, 128, c => drawPsdBand(c, psdStyle, colour))
  if (bandMap) {
    bandMap.wrapS = THREE.RepeatWrapping
    bindArtworkTexture(g, bandMap, (c, data) => {
      const next = data.lines.find(l => l.id === mod.cfg.line) ?? data.lines[0]
      drawPsdBand(c, psdStyleFor(data.cityStyle), next?.colour)
    })
  }
  const bandMat = bandMap ? ownedMaterial(ctx, new THREE.MeshBasicMaterial({ map: bandMap, side: THREE.FrontSide })) : null
  const doorBandMat = fixedSpan ? null : ownedMaterial(ctx, new THREE.MeshBasicMaterial({
    map: canvasTexture(640, 128, c => drawPsdDoorBand(c, psdStyle)), side: THREE.FrontSide,
  }))
  const warningMat = fixedSpan ? null : ownedMaterial(ctx, new THREE.MeshBasicMaterial({
    map: canvasTexture(640, 480, c => drawPsdWarning(c, psdStyle)), transparent: true, depthWrite: false, side: THREE.FrontSide,
  }))
  const arrowMats = fixedSpan ? [] : [-1, 1].map(s => ownedMaterial(ctx, new THREE.MeshBasicMaterial({
    map: canvasTexture(256, 256, c => drawPsdArrow(c, toward < 0 ? -s : s, psdStyle)),
    transparent: true, depthWrite: false, side: THREE.FrontSide,
  })))
  // Safety vinyl follows the glazed height, including compact train profiles.
  const decalScale = Math.min(1, glassH / (2.95 - 0.05 - PSD_HEADER_HEIGHT))
  const bandMid = z0 + (half ? 0.66 : 1.12) * decalScale
  const band = (a: number, b: number, y: number, door = false): THREE.Mesh | undefined => {
    const mat = door ? doorBandMat : bandMat
    if (!mat) return
    const stripe = plate(g, mat, b - a, 0.15 * decalScale, (a + b) / 2, y, bandMid, platYaw)
    stripe.name = door ? 'psd-door-band' : 'psd-fixed-band'
    // Metre-scaled print: a long fixed pane must not stretch the lettering.
    const uv = stripe.geometry.getAttribute('uv')
    if (!door) for (let i = 0; i < uv.count; i++) uv.setX(i, uv.getX(i) * (b - a) / 1.2)
    stripe.renderOrder = 2
    return stripe
  }
  const panel = (a: number, b: number): void => {
    const w = b - a
    if (w <= 0.05) return
    if (!housingOnly) plate(g, fixedGlass, w, glassH, a + w / 2, yWall, glassMid, 0).name = 'psd-fixed-glass'
    if (half) {
      slab(g, mats.black, a + w / 2, yWall, z0 + 0.03, w, 0.08, 0.06).name = 'psd-fixed-bottom-rail'
      slab(g, mats.black, a + w / 2, yWall, z0 + halfRailTop - 0.06, w, 0.08, 0.12).name = 'psd-fixed-rail'
      slab(g, mats.black, a + w / 2, yWall, z0 + PSD_HALF_HEIGHT - 0.025, w, 0.1, 0.05).name = 'psd-fixed-cap'
    }
    band(a, b, yWall - toward * 0.075)
    if (!half) {
      slab(g, mats.black, a + w / 2, yWall, z0 + 0.03, w, 0.12, 0.06)
      slab(g, mats.black, a + w / 2, yWall, z0 + glassH - 0.03, w, 0.12, 0.06)
    }
    if (!stickerMat) return
    // The paired header keeps its aspect, inset from the panel's mullions.
    const sw = Math.min(w - 0.24, 2.8)
    if (sw < 0.7) return
    const sticker = plate(g, stickerMat, sw, sw * (PSD_HEADER_PIXELS / 2048), a + w / 2, yWall - toward * (fixedFrameDepth / 2 + 0.002), glassMid, platYaw)
    sticker.name = 'psd-fixed-sticker'
    sticker.renderOrder = 1
  }
  let cursor = x0
  for (const dx of openings) {
    const doorW = widthAt(dx)
    panel(cursor, dx - doorW / 2)
    cursor = dx + doorW / 2
  }
  panel(cursor, x0 + len)

  // Mullions: a jamb at each side of every doorway, plus infill posts across the
  // wider fixed panels — never a bar across an opening.
  const postAt = (px: number): void => {
    slab(g, mats.black, px, yWall, glassMid, 0.08, fixedFrameDepth, glassH).name = 'psd-fixed-post'
  }
  if (!half) { postAt(x0 + 0.04); postAt(x0 + len - 0.04) }
  for (const dx of openings) {
    const doorW = widthAt(dx)
    postAt(dx - doorW / 2)
    postAt(dx + doorW / 2)
  }
  // One structural pillar separates each glass + doorway section. Its position
  // follows the door cadence rather than an unrelated fixed metre grid (§5.9).
  const pillars = [x0 + 0.08, ...openings.slice(1).map((dx, i) => (openings[i] + dx) / 2), x0 + len - 0.08]
  for (const px of pillars) {
    slab(g, mats.black, px, yWall, glassMid, 0.16, fixedFrameDepth, glassH).name = 'psd-section-pillar'
  }

  // Door leaves at the timetable's door centres. Each leaf is the tinted glass
  // panel plus its outer frame; both slide clear of the opening (doorW/2) as the
  // train berths, the tinted panel parking behind the fixed glass beside it.
  // 2 mm track-side running clearance prevents coplanar Z-fighting where sliding
  // leaves pass behind fixed posts, pillars, and caps (matching Unity OpeningModuleViews).
  const leafClearance = 0.002
  const leafY = yWall + toward * (slideOffset + leafClearance)
  const glassY = leafY + toward * 0.02
  const leaves: THREE.Mesh[] = []
  g.userData.line = mod.cfg.line
  g.userData.psdCityStyle = psdStyle
  for (const [openingIdx, dx] of openings.entries()) {
    const doorW = widthAt(dx)
    for (const s of [-1, 1]) {
      const overlap = 0.20
      const leafW = doorW / 2 + overlap
      const leafX = dx + s * leafW / 2
      // Span horizontal rails and glazing strictly between the 3 cm meeting stile
      // and 6 cm outer stile (and between top/bottom rails) so glazing never
      // shares a coplanar face with any leaf frame member or fixed jamb post.
      const railW = Math.max(0.04, leafW - 0.09)
      const railX = leafX - s * 0.015
      const paneH = Math.max(0.04, doorH - (half ? 0.06 : 0.12))
      const paneMid = half ? leafMid + 0.03 : leafMid
      const glass = plate(g, movingGlass, railW, paneH, railX, glassY, paneMid, 0)
      glass.name = 'psd-door-glass'
      const frameMat = mats.black
      const frame = slab(g, frameMat, dx + s * (doorW / 2 + overlap - 0.03), leafY, leafMid, 0.06, 0.04, doorH)
      registerDoorLeaf(glass, s, doorW / 2, leaves)
      registerDoorLeaf(frame, s, doorW / 2, leaves)
      const meetingFrame = slab(g, mats.black, dx + s * 0.015, leafY, leafMid, 0.03, 0.04, doorH)
      meetingFrame.name = 'psd-door-meeting-frame'
      registerDoorLeaf(meetingFrame, s, doorW / 2, leaves)
      if (half) {
        const bottomRail = slab(g, mats.black, railX, leafY, z0 + 0.03, railW, 0.04, 0.06)
        bottomRail.name = 'half-door-bottom-rail'
        registerDoorLeaf(bottomRail, s, doorW / 2, leaves)
        const rail = slab(g, mats.black, leafX, leafY, z0 + halfRailTop - 0.06, leafW, 0.05, 0.12)
        rail.name = 'half-door-rail'
        registerDoorLeaf(rail, s, doorW / 2, leaves)
        const cap = slab(g, mats.black, leafX, leafY, z0 + PSD_HALF_HEIGHT - 0.025, leafW, 0.06, 0.05)
        cap.name = 'half-door-cap'
        registerDoorLeaf(cap, s, doorW / 2, leaves)
      }
      if (!half) {
        for (const z of [z0 + 0.03, z0 + doorH - 0.03]) {
          registerDoorLeaf(slab(g, frameMat, railX, leafY, z, railW, 0.04, 0.06), s, doorW / 2, leaves)
        }
      }
      // Seat moving decals on the platform side of the recessed glass plane, strictly
      // inside the frame aperture so they clear fixed posts and vertical stiles.
      const stripe = band(railX - railW / 2, railX + railW / 2, glassY - toward * 0.002, true)
      if (stripe) registerDoorLeaf(stripe, s, doorW / 2, leaves)
      if (warningMat) {
        const warningW = Math.min(0.52 * decalScale, railW - 0.04)
        const warning = plate(g, warningMat, warningW, warningW * 0.75, railX, glassY - toward * 0.003, z0 + 1.88 * decalScale, platYaw)
        warning.name = 'psd-door-warning'
        warning.renderOrder = 3
        registerDoorLeaf(warning, s, doorW / 2, leaves)
      }
      const arrowSize = Math.min(0.24 * decalScale, railW - 0.04)
      const arrow = plate(g, arrowMats[s < 0 ? 0 : 1], arrowSize, arrowSize, railX, glassY - toward * 0.003, z0 + 1.48 * decalScale, platYaw)
      arrow.name = 'psd-door-arrow'
      arrow.renderOrder = 3
      registerDoorLeaf(arrow, s, doorW / 2, leaves)
    }
    // A raised oval amber lens in a small metal bezel, below the bilingual name on
    // full-height screens (half-height twin rectangular plastic housings are added
    // by `addHalfPsdWarningLights` below).
    if (!half) {
      const lampZ = z0 + doorH + 0.085
      const oval = (material: THREE.Material, width: number, depth: number, height: number, face: number, z: number) => {
        const mesh = new THREE.Mesh(new THREE.SphereGeometry(1, 20, 12), material)
        mesh.scale.set(width / 2, depth / 2, height / 2)
        mesh.position.set(dx, yWall - toward * face, z)
        g.add(mesh)
        return mesh
      }
      const bezel = oval(mats.steel, 0.19, 0.036, 0.09, 0.137, lampZ)
      bezel.name = 'psd-station-light-bezel'
      const stationLight = oval(psdIndicator, 0.15, 0.05, 0.064, 0.155, lampZ)
      trimLampOverlap(bezel, stationLight)
      stationLight.name = 'psd-station-light'
      if (psdIndicatorMat) stationLight.userData.psdIndicator = true
      // City-specific full-height PSD door number / car badge at the upper fixed-glass corner.
      if (badgeSpec && !fixedSpan && !housingOnly) {
        const sideDir = toward > 0 ? -1 : 1
        const badgeX = dx + sideDir * (doorW / 2 + 0.04 + badgeSpec.w / 2)
        if (badgeX - badgeSpec.w / 2 > x0 + 0.06 && badgeX + badgeSpec.w / 2 < x0 + len - 0.06) {
          const doorNumber = openingIdx + 1
          const numMap = canvasTexture(badgeSpec.pxW, badgeSpec.pxH, (c) => drawPsdDoorBadge(c, psdStyle, colour, doorNumber))
          bindArtworkTexture(g, numMap, (c, data) => {
            const lineHex = (data.lines.find(l => l.id === mod.cfg.line) ?? data.lines[0])?.colour ?? '#1b6fd6'
            drawPsdDoorBadge(c, psdStyleFor(data.cityStyle), lineHex, doorNumber)
          })
          const numMat = ownedMaterial(ctx, new THREE.MeshBasicMaterial({
            map: numMap,
            ...(badgeSpec.transparent ? { transparent: true, depthWrite: false } : {}),
            side: THREE.FrontSide,
          }))
          const badge = plate(g, numMat, badgeSpec.w, badgeSpec.h, badgeX, yWall - toward * 0.078, z0 + glassH - 0.06 - badgeSpec.h / 2, platYaw)
          badge.name = 'psd-door-number'
          badge.renderOrder = 2
        }
      }
    }
  }
  // All moving opaque fittings sit track-side of their glass plane. The fixed
  // pillar meets that plane exactly, sealing the side without blocking the slide.
  for (const leaf of leaves) if (leaf.geometry instanceof THREE.BoxGeometry) {
    leaf.position.y += toward * leaf.geometry.parameters.height / 2
  }
  g.userData.doors = leaves
  // Sliding leaves retain independent faces so they still seal as they move.
  if (!fixedSpan) finishPsdHousing(g)
  // Independent fittings have explicit clearances. Keep them out of the
  // housing face subtraction and the legacy frame depth adjustment above.
  if (half && openings.length > 0) {
    addHalfPsdWarningLights(g, mats, psdIndicator, Boolean(psdIndicatorMat), yWall, z0, openings, widthAt)
  }
  if (mechanics) addPsdMechanics(g, mats, leaves, yWall, toward, z0, half, doorH, x0, x0 + len, openings, widthAt)
  g.position.set(mod.x + 0.5, mod.y + 0.5, mod.z)
  if (mod.rot) g.rotation.z = (mod.rot * Math.PI) / 2
  // 隐藏墙壁 fades the whole screen along with the block walls.
  g.traverse((o) => {
    if ((o as THREE.Mesh).isMesh && o.name !== 'platform-yellow-line' && o.name !== 'psd-concrete-foundation') o.userData.wall = true
  })
  return g
}

export class PsdModel extends PieceBuilder {
  readonly kind = 'platform-edge'
  build(mod: Extract<Module, { type: 'platform-edge' }>): THREE.Group {
    return buildPsd(this.ctx, mod)
  }
}
