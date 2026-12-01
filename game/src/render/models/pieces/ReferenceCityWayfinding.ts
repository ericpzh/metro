import { drawModelText } from '../../modelLabels.ts'
import * as THREE from 'three'
import { CITY_STYLES, type ReferenceCityStyle } from '../../../sim/cityStyles.ts'
import { EXIT_BACK, EXIT_BACK_Y, EXIT_H, EXIT_L } from '../../../sim/exits.ts'
import { tForLanguage } from '../../../sim/i18n.ts'
import type { LineDef, Module, StationData } from '../../../sim/types.ts'
import { bindArtwork, bindArtworkTexture } from '../../artwork.ts'
import { drawMetroMark } from '../../cityBranding.ts'
import { omitModelDetail } from '../../modelDetail.ts'
import { canvasTexture, ownedMaterial, placeLocal, plate, slab, type ModuleContext } from '../PieceBuilder.ts'
import { threeFaces, triangleColumn } from './GuidepostGeometry.ts'

const hangzhouSteel = CITY_STYLES.hangzhou.entranceColour
const styles = {
  tianjin: {
    frame: '#a99e89', roof: '#41464a', base: '#a99e89', column: .46, plinth: .38,
    fall: .31, roofDepth: .20, glassRoof: false, reveal: '#a99e89', overhang: .24,
    pylon: '#192632', edge: '#26313b', pylonWidth: .45, pylonDepth: .45,
  },
  hangzhou: {
    frame: hangzhouSteel, roof: hangzhouSteel, base: '#a49e94', column: .19, plinth: .33,
    fall: 1.13, roofDepth: .14, glassRoof: true, reveal: '#576267', overhang: 0,
    pylon: '#8e908e', crown: '#b8b7b1', edge: '#555756', pylonWidth: .63, pylonDepth: .23,
  },
  xian: {
    frame: '#333e47', roof: '#263441', base: '#999c98', column: .23, plinth: .53,
    fall: .74, roofDepth: .32, glassRoof: false, reveal: '#326594', overhang: .38,
    pylon: '#244358', crown: '#b31c28', edge: '#264860', pylonWidth: .42, pylonDepth: .42,
  },
  zhengzhou: {
    frame: '#aeb0a8', roof: '#292b2b', base: '#999b95', column: .39, plinth: .29,
    fall: 1.18, roofDepth: .17, glassRoof: false, reveal: '#41484a', overhang: .12,
    pylon: '#252322', edge: '#963627',
  },
} as const

const font = '"Microsoft YaHei", Arial, sans-serif'
const portalY = EXIT_L / 2 - .1
const tianjinSignFace = CITY_STYLES.tianjin.entranceColour
const tianjinSignTrim = '#777a76'
const guideHeight = 3.85
const guideFaceHeight = guideHeight - .26
const guideFaceInset = .045
const guideCanvasWidth = 256
const guideCanvasHeight = 1500
const tianjinCrownWidth = .53
const tianjinCrownHeight = .65
const tianjinNeckHeight = .11
const tianjinShaftHeight = guideHeight - tianjinCrownHeight - tianjinNeckHeight
const tianjinShaftFaceHeight = tianjinShaftHeight - .26
const zhengzhouFaceWidth = .35
const zhengzhouPlanDepth = zhengzhouFaceWidth * Math.sqrt(3) / 2
const zhengzhouPlan = [
  [-zhengzhouFaceWidth / 2, zhengzhouPlanDepth / 3],
  [0, -zhengzhouPlanDepth * 2 / 3],
  [zhengzhouFaceWidth / 2, zhengzhouPlanDepth / 3],
] as const

export function referenceFascia(city: ReferenceCityStyle, width: number) {
  const column = styles[city].column
  return {
    width: width - 2 * column - .08,
    y: portalY + column / 2 + .08,
    beamColour: city === 'hangzhou' ? hangzhouSteel : undefined,
  }
}

type WayfindingLine = Pick<LineDef, 'id' | 'colour'>
type GuideArtwork = Pick<StationData, 'nameEn'> & { lines: readonly WayfindingLine[] }

function lineBadge(g: CanvasRenderingContext2D, line: WayfindingLine, x: number, y: number, w: number, h: number): void {
  g.fillStyle = line.colour
  g.fillRect(x, y, w, h)
  const hex = line.colour.slice(1)
  const luma = .213 * parseInt(hex.slice(0, 2), 16) + .715 * parseInt(hex.slice(2, 4), 16) + .072 * parseInt(hex.slice(4, 6), 16)
  g.fillStyle = luma > 158 ? '#15181a' : '#fff'
  g.font = `bold ${h * .62}px ${font}`
  drawModelText(g, line.id, x + w / 2, y + h / 2, w - 4)
}

function drawBilingualLineBadge(g: CanvasRenderingContext2D, line: WayfindingLine, x: number, y: number, w: number, h: number): void {
  g.fillStyle = line.colour
  g.strokeStyle = '#e6efeda8'
  g.lineWidth = 1
  g.beginPath()
  g.roundRect(x, y, w, h, 2.5)
  g.fill()
  g.stroke()
  g.fillStyle = '#fff'
  g.font = `${h * .79}px ${font}`
  drawModelText(g, line.id, x + w * .29, y + h * .53, w * .47)
  g.font = `${h * .23}px ${font}`
  drawModelText(g, tForLanguage('zh-CN', 'printed_line_suffix'), x + w * .74, y + h * .53, w * .41)
  g.font = `${h * .18}px Arial, sans-serif`
  drawModelText(g, tForLanguage('en', 'printed_line_value', line.id), x + w * .74, y + h * .77, w * .41)
}

/** The train and its tunnel form the generic station pictogram. */
function drawPortalTrain(
  g: CanvasRenderingContext2D, cx: number, cy: number, size: number, ink: string, ground = tianjinSignFace,
): void {
  g.save()
  g.translate(cx, cy)
  g.scale(size / 64, size / 64)
  g.strokeStyle = ink
  g.lineWidth = 5
  g.beginPath()
  g.moveTo(-26, 26)
  g.lineTo(-26, -5)
  g.bezierCurveTo(-26, -35, 26, -35, 26, -5)
  g.lineTo(26, 26)
  g.stroke()
  g.fillStyle = ink
  g.beginPath()
  g.roundRect(-15, -12, 30, 31, 6)
  g.fill()
  g.fillStyle = ground
  g.fillRect(-10, -7, 20, 11)
  for (const x of [-8, 8]) g.fillRect(x - 2, 10, 4, 4)
  g.lineWidth = 3
  g.beginPath()
  g.moveTo(-8, 17)
  g.lineTo(-15, 28)
  g.moveTo(8, 17)
  g.lineTo(15, 28)
  g.stroke()
  g.restore()
}

function drawTianjinHeader(
  g: CanvasRenderingContext2D, station: string, exit: string, english: string,
  width: number, lines: readonly WayfindingLine[], padY: number,
): void {
  g.fillStyle = tianjinSignFace
  g.fillRect(0, 0, width, 96)
  g.strokeStyle = tianjinSignTrim
  g.lineWidth = 3
  g.strokeRect(3, 3 - padY, width - 6, 90 + 2 * padY)
  g.strokeStyle = '#eeeae2'
  g.lineWidth = 1.5
  g.strokeRect(13, 22, 50, 52)
  drawPortalTrain(g, 38, 48, 43, '#eeeae2')
  g.textAlign = 'center'
  g.textBaseline = 'middle'
  const badges = lines.slice(0, 3)
  badges.forEach((line, i) => drawBilingualLineBadge(g, line, 70 + i * 50, 22, 43, 52))
  const left = 76 + badges.length * 50
  const right = width - 83
  const title = station.trim() || tForLanguage('zh-CN', 'metro_station')
  const name = title.replace(/(?<=\p{Script=Han})(?=\p{Script=Han})/gu, ' ')
  g.fillStyle = '#f8f5ef'
  g.font = `30px ${font}`
  drawModelText(g, name, (left + right) / 2, english.trim() ? 35 : 48, right - left)
  if (english.trim()) {
    g.font = 'bold 15px Arial, sans-serif'
    drawModelText(g, english.trim().toUpperCase(), (left + right) / 2, 67, right - left)
  }
  g.font = `64px ${font}`
  drawModelText(g, exit.trim().replace(/(?:出入口|出口|入口|口)$/u, '') || exit, width - 44, 50, 68)
}

function drawHangzhouHeader(
  g: CanvasRenderingContext2D, station: string, exit: string, english: string,
  width: number, lines: readonly WayfindingLine[],
): void {
  g.fillStyle = hangzhouSteel
  g.fillRect(0, 0, width, 96)
  g.textAlign = 'center'
  g.textBaseline = 'middle'
  const badges = lines.slice(0, 3)
  badges.forEach((line, i) => drawBilingualLineBadge(g, line, 30 + i * 37, 29, 33, 38))

  const exitX = width - 117
  const room = Math.max(48, Math.min(width / 2 - 35 - badges.length * 37, exitX - width / 2 - 10) * 2)
  const title = station.trim() || tForLanguage('zh-CN', 'metro_station')
  g.fillStyle = '#f0f2ed'
  g.font = `bold 29px ${font}`
  drawModelText(g, title.endsWith('站') ? title : tForLanguage('zh-CN', 'value_station', title), width / 2, english.trim() ? 38 : 49, room)
  if (english.trim()) {
    g.font = 'bold 14px Arial, sans-serif'
    const name = english.trim()
    drawModelText(g, /\bstation$/i.test(name) ? name : tForLanguage('en', 'printed_station_name_en', name), width / 2, 64, room)
  }

  const exitId = exit.trim().replace(/(?:出入口|出口|入口|口)$/u, '') || exit
  const [, letter = exitId, digits = ''] = /^([a-z]+)(\d+)$/i.exec(exitId) ?? []
  g.strokeStyle = '#dce3e1'
  g.lineWidth = 1.5
  g.beginPath()
  g.roundRect(exitX, 28, 39, 40, 3)
  g.stroke()
  g.font = `31px ${font}`
  drawModelText(g, letter, exitX + (digits ? 14 : 19.5), 49, digits ? 23 : 34)
  if (digits) {
    g.font = '16px Arial, sans-serif'
    drawModelText(g, digits, exitX + 29, 56, 14)
  }
  g.textAlign = 'left'
  g.font = `18px ${font}`
  drawModelText(g, tForLanguage('zh-CN', 'entrances'), exitX + 45, 42, 66)
  g.font = 'bold 12px Arial, sans-serif'
  drawModelText(g, tForLanguage('en', 'printed_entrance'), exitX + 45, 59, 66)
}

function drawXianHeader(
  g: CanvasRenderingContext2D, station: string, exit: string, english: string,
  width: number, lines: readonly WayfindingLine[], padY: number,
): void {
  g.fillStyle = CITY_STYLES.xian.entranceColour
  g.fillRect(0, 0, width, 96)
  g.strokeStyle = '#eacbd0'
  g.lineWidth = 1
  g.strokeRect(3, 3 - padY, width - 6, 90 + 2 * padY)
  g.strokeStyle = '#fff'
  g.lineWidth = 1.5
  g.beginPath()
  g.roundRect(19, 14, 42, 43, 4)
  g.stroke()
  g.strokeStyle = CITY_STYLES.xian.entranceColour
  g.lineWidth = 2
  g.beginPath()
  g.moveTo(19, 43)
  g.lineTo(61, 43)
  g.stroke()
  g.strokeStyle = '#fff'
  g.lineWidth = 3.5
  g.beginPath()
  g.moveTo(19, 43)
  for (const x of [26, 45]) {
    g.lineTo(x, 43)
    g.lineTo(x, 37)
    g.lineTo(x + 9, 37)
    g.lineTo(x + 9, 43)
  }
  g.lineTo(61, 43)
  g.stroke()
  g.textAlign = 'center'
  g.textBaseline = 'middle'
  g.fillStyle = '#fff'
  g.font = `bold 11px ${font}`
  drawModelText(g, tForLanguage('zh-CN', 'xian_metro'), 40, 66, 65)
  g.font = 'bold 7px Arial, sans-serif'
  drawModelText(g, tForLanguage('en', 'printed_xian_metro'), 40, 77, 65)
  const badges = lines.slice(0, 3)
  badges.forEach((line, i) => {
    const x = 74 + i * 38
    g.fillStyle = '#f8f8f4'
    g.fillRect(x, 17, 33, 62)
    g.fillStyle = line.colour
    g.font = 'bold 38px Arial, sans-serif'
    drawModelText(g, line.id, x + 16.5, 37, 29)
    g.font = `bold 10px ${font}`
    drawModelText(g, tForLanguage('zh-CN', 'printed_line_suffix'), x + 16.5, 60, 29)
    g.font = 'bold 8px Arial, sans-serif'
    drawModelText(g, tForLanguage('en', 'printed_line_value', line.id), x + 16.5, 72, 29)
  })
  const end = width - 153
  const start = 80 + badges.length * 38
  const centre = (start + end) / 2
  const room = end - start
  const title = station.trim() || tForLanguage('zh-CN', 'metro_station')
  g.fillStyle = '#fff'
  g.font = `32px ${font}`
  drawModelText(g, title.endsWith('站') ? title : tForLanguage('zh-CN', 'value_station', title),
    centre, english.trim() ? 37 : 48, room)
  if (english.trim()) {
    g.font = '14px Arial, sans-serif'
    drawModelText(g, english.trim().toUpperCase(), centre, 71, room)
  }
  const exitId = exit.trim().replace(/(?:出入口|出口|入口|口)$/u, '') || exit
  const [, letter = exitId, digits = ''] = /^([a-z]+)(\d+)$/i.exec(exitId) ?? []
  g.font = `60px ${font}`
  drawModelText(g, letter, end + (digits ? 28 : 45), 52, digits ? 54 : 85)
  if (digits) {
    g.font = '39px Arial, sans-serif'
    drawModelText(g, digits, end + 65, 63, 28)
  }
  g.font = `32px ${font}`
  drawModelText(g, tForLanguage('zh-CN', 'entrance'), width - 41, 40, 66)
  g.font = 'bold 13px Arial, sans-serif'
  drawModelText(g, tForLanguage('en', 'printed_entrance'), width - 41, 66, 66)
}

export function drawReferenceCityHeader(
  g: CanvasRenderingContext2D, city: ReferenceCityStyle, station: string, exit: string,
  english: string, width: number, lines: readonly WayfindingLine[], padY = 0,
): void {
  if (city === 'tianjin') {
    drawTianjinHeader(g, station, exit, english, width, lines, padY)
    return
  }
  if (city === 'hangzhou') {
    drawHangzhouHeader(g, station, exit, english, width, lines)
    return
  }
  if (city === 'xian') {
    drawXianHeader(g, station, exit, english, width, lines, padY)
    return
  }
  const ground = CITY_STYLES.zhengzhou.entranceColour
  g.fillStyle = ground
  g.fillRect(0, 0, width, 96)
  g.strokeStyle = '#b7b9b1'
  g.lineWidth = 1
  g.strokeRect(3, 3 - padY, width - 6, 90 + 2 * padY)
  const ink = '#fff'
  drawPortalTrain(g, 33, 49, 44, ink, ground)
  g.textAlign = 'center'
  g.textBaseline = 'middle'
  const badges = lines.slice(0, 3)
  badges.forEach((line, i) => lineBadge(g, line, 61 + i * 31, 18, 28, 60))
  const badgesEnd = 60 + badges.length * 31
  if (badges.length) {
    g.fillStyle = ink
    g.font = `bold 23px ${font}`
    drawModelText(g, tForLanguage('zh-CN', 'printed_line_suffix'), badgesEnd + 24, 37, 44)
    g.font = 'bold 11px Arial, sans-serif'
    drawModelText(g, tForLanguage('en', 'printed_line_value', badges.map(line => line.id).join('/')), badgesEnd + 24, 64, 46)
  }
  const nameLeft = badges.length ? badgesEnd + 52 : 62
  const exitX = width - 128
  const centre = (nameLeft + exitX) / 2
  const room = exitX - nameLeft - 10
  const name = station.trim() || tForLanguage('zh-CN', 'metro_station')
  g.fillStyle = ink
  g.font = `bold 29px ${font}`
  drawModelText(g, name.endsWith('站') ? name : tForLanguage('zh-CN', 'value_station', name), centre, english.trim() ? 35 : 48, room)
  if (english.trim()) {
    g.font = 'bold 15px Arial, sans-serif'
    drawModelText(g, english.trim().toUpperCase(), centre, 66, room)
  }
  g.font = `bold 58px ${font}`
  drawModelText(g, exit.trim().replace(/(?:出入口|出口|入口|口)$/u, '') || exit, exitX + 33, 50, 60)
  g.textAlign = 'left'
  g.font = `bold 25px ${font}`
  drawModelText(g, tForLanguage('zh-CN', 'exit'), exitX + 66, 34, 55)
  g.font = 'bold 13px Arial, sans-serif'
  drawModelText(g, tForLanguage('en', 'printed_entrance'), exitX + 66, 63, 56)
}

/** A profile in the local y/z plane, extruded across the canopy side. */
function sideProfile(g: THREE.Group, shape: THREE.Shape, material: THREE.Material, x: number, depth: number, name: string): void {
  const mesh = new THREE.Mesh(new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: false }), material)
  mesh.rotation.set(Math.PI / 2, 0, Math.PI / 2, 'ZYX')
  mesh.position.x = x - depth / 2
  mesh.name = name
  g.add(mesh)
}

function buildXianSide(
  g: THREE.Group, glass: THREE.Material, band: THREE.Material, steel: THREE.Material,
  x: number, rear: number, end: number, base: number, height: (y: number) => number,
): void {
  const bend = rear + 2.15
  const lower = height(bend) - .38
  const upper = height(bend) - .12
  const glassTip = rear + .85
  const bandTip = rear + .54
  const glazing = new THREE.Shape()
  glazing.moveTo(glassTip, base)
  glazing.lineTo(end, base)
  glazing.lineTo(end, height(end) - .38)
  glazing.lineTo(bend, lower)
  glazing.bezierCurveTo(rear + 1.3, lower - .12, glassTip, base + .78, glassTip, base)
  sideProfile(g, glazing, glass, x, .022, 'xian-side-glass')

  const ribbon = new THREE.Shape()
  ribbon.moveTo(bandTip, base)
  ribbon.bezierCurveTo(bandTip, base + .92, rear + 1.12, upper - .12, bend, upper)
  ribbon.lineTo(end, height(end) - .12)
  ribbon.lineTo(end, height(end) - .38)
  ribbon.lineTo(bend, lower)
  ribbon.bezierCurveTo(rear + 1.3, lower - .12, glassTip, base + .78, glassTip, base)
  ribbon.closePath()
  sideProfile(g, ribbon, band, x, .057, 'xian-blue-glass-band')

  const infill = new THREE.Shape()
  infill.moveTo(rear, base)
  infill.lineTo(bandTip, base)
  infill.bezierCurveTo(bandTip, base + .92, rear + 1.12, upper - .12, bend, upper)
  infill.lineTo(end, height(end) - .12)
  infill.lineTo(end, height(end))
  infill.lineTo(rear, height(rear))
  infill.closePath()
  sideProfile(g, infill, steel, x, .10, 'xian-steel-end')
}

function buildZhengzhouCanopy(
  g: THREE.Group, glass: THREE.Material, frame: THREE.Material, roof: THREE.Material, skirt: THREE.Material,
  cx: number, width: number,
): void {
  const style = styles.zhengzhou
  const rear = EXIT_BACK_Y
  const front = portalY
  const roofFront = EXIT_BACK + style.overhang
  const base = .75
  const steps = 6
  const run = (front - rear) / steps
  const rise = style.fall / (steps - 1)
  const side = (width - style.column) / 2
  for (let i = 0; i < steps; i++) {
    const y0 = rear + i * run
    const y1 = i === steps - 1 ? roofFront : y0 + run
    const mid = (y0 + y1) / 2
    const z = EXIT_H - style.fall + i * rise
    slab(g, i === steps - 1 ? roof : glass, cx, mid, z + .055, width - .13, y1 - y0, .11)
      .name = i === steps - 1 ? 'zhengzhou-canopy-roof' : 'zhengzhou-step-roof-glass'
    if (i > 0) {
      slab(g, roof, cx, y0, z - rise / 2 + .05, width, .11, rise + .11).name = 'zhengzhou-roof-riser'
    }
    for (const sign of [-1, 1]) {
      const x = cx + sign * side
      slab(g, roof, x, mid, z + .04, style.column, y1 - y0, .13).name = 'zhengzhou-roof-step'
      const glassEnd = Math.min(y1, front - style.column / 2)
      slab(g, glass, x, (y0 + glassEnd) / 2, (base + z) / 2, .023, glassEnd - y0, z - base)
        .name = 'zhengzhou-side-glass'
      slab(g, frame, x, y0, (z + base) / 2, .095, .075, z - base).name = 'zhengzhou-step-mullion'
    }
  }
  for (const sign of [-1, 1]) {
    const x = cx + sign * side
    slab(g, skirt, x, (front + rear) / 2, base / 2, style.column, front - rear, base)
      .name = 'zhengzhou-steel-side-skirt'
    slab(g, frame, x, (front + rear) / 2, base, style.column + .028, front - rear, .06)
    slab(g, frame, x, front, EXIT_H / 2, style.column, style.column, EXIT_H).name = 'zhengzhou-portal-column'
    slab(g, frame, x, front + .19, EXIT_H + .22, .14, .18, .39)
  }
  const lowRoof = EXIT_H - style.fall
  slab(g, skirt, cx, rear, base / 2, width - style.column, .16, base)
  slab(g, glass, cx, rear, (lowRoof + base) / 2, width - style.column, .025, lowRoof - base)
    .name = 'zhengzhou-rear-glass'
  slab(g, roof, cx, front + .34, EXIT_H + .41, width + .05, 1.04, .12).name = 'zhengzhou-raised-eave'
}

/** The street-facing end is open. Roof and glazing share one sloped section. */
export function buildReferenceCityCanopy(g: THREE.Group, ctx: ModuleContext, city: ReferenceCityStyle, cx: number, width: number): void {
  const style = styles[city]
  const material = (color: string, metalness: number) =>
    ownedMaterial(ctx, new THREE.MeshStandardMaterial({ color, metalness, roughness: .67 }))
  const frame = material(style.frame, .32)
  const roof = material(style.roof, .45)
  const reveal = material(style.reveal, .29)
  if (city === 'zhengzhou') {
    buildZhengzhouCanopy(g, ctx.mats.glass, frame, roof, reveal, cx, width)
    return
  }
  const stone = material(style.base, .05)
  const rear = EXIT_BACK_Y
  const front = EXIT_L / 2 - .1
  const rise = style.fall / (front - rear)
  const angle = Math.atan(rise)
  const height = (y: number) => EXIT_H + rise * (y - front)
  const roofFront = EXIT_BACK + style.overhang
  const roofCentre = (rear + roofFront) / 2
  const roofLength = (roofFront - rear) / Math.cos(angle)
  const roofSheet = slab(g, style.glassRoof ? ctx.mats.glass : roof, cx, roofCentre,
    height(roofCentre) + style.roofDepth / 2, width, roofLength, style.roofDepth)
  roofSheet.rotation.x = angle
  roofSheet.name = `${city}-canopy-roof`
  if (city === 'tianjin') {
    const rim = material('#929698', .5)
    for (const x of [cx - width / 2, cx + width / 2]) {
      const trim = slab(g, rim, x, roofCentre, height(roofCentre) + style.roofDepth, .052, roofLength, .038)
      trim.rotation.x = angle
      trim.name = 'tianjin-canopy-roof-trim'
    }
    slab(g, rim, cx, roofFront - .01, height(roofFront) + style.roofDepth, width, .045, .038)
      .name = 'tianjin-canopy-roof-trim'
  }
  const side = width / 2 - style.column / 2
  const hangzhou = city === 'hangzhou'
  const xian = city === 'xian'
  const stoneToe = rear + 1.9
  const stoneCrest = height(rear) - .06
  const panelBase = (y: number) => hangzhou && y < stoneToe
    ? THREE.MathUtils.lerp(stoneCrest, style.plinth, (y - rear) / (stoneToe - rear))
    : style.plinth
  for (const sign of [-1, 1]) {
    const x = cx + sign * side
    const edge = slab(g, xian ? frame : reveal, x, roofCentre, height(roofCentre) - .035, style.column, roofLength, .07)
    edge.rotation.x = angle
    slab(g, stone, x, (front + rear) / 2, style.plinth / 2, style.column, front - rear, style.plinth)
    if (hangzhou) {
      const wedge = new THREE.Shape()
      wedge.moveTo(rear, style.plinth)
      wedge.lineTo(stoneToe, style.plinth)
      wedge.lineTo(rear, stoneCrest)
      wedge.closePath()
      sideProfile(g, wedge, stone, x, style.column, 'hangzhou-rising-stone-end')
      const rake = stoneCrest - style.plinth
      const sill = slab(g, frame, x, (rear + stoneToe) / 2, (stoneCrest + style.plinth) / 2,
        .075, Math.hypot(stoneToe - rear, rake), .065)
      sill.rotation.x = -Math.atan2(rake, stoneToe - rear)
      sill.name = 'hangzhou-diagonal-glass-sill'
    }
    const begin = hangzhou ? rear : rear + style.column / 2
    const end = front - style.column / 2
    if (xian) {
      buildXianSide(g, ctx.mats.glass, reveal, frame, x, rear, end, style.plinth, height)
    } else {
      const glazing = new THREE.Shape()
      glazing.moveTo(begin, panelBase(begin))
      if (hangzhou) glazing.lineTo(stoneToe, style.plinth)
      glazing.lineTo(end, style.plinth)
      glazing.lineTo(end, height(end))
      glazing.lineTo(begin, height(begin))
      glazing.closePath()
      sideProfile(g, glazing, ctx.mats.glass, x, .022, `${city}-side-glass`)
    }
    for (const y of hangzhou ? [front] : [rear, front]) {
      const h = height(y) - Math.abs(rise) * style.column / 2
      slab(g, frame, x, y, h / 2, style.column, style.column, h).name = `${city}-portal-column`
    }
    for (let i = 1; i < 5; i++) {
      const mullionStart = xian ? rear + 1.9 : begin
      const y = mullionStart + (end - mullionStart) * i / 5
      const base = panelBase(y)
      omitModelDetail(slab(g, frame, x, y, (height(y) + base) / 2, .065, .065, height(y) - base))
    }
  }
  const rearHeight = height(rear)
  const inner = width - style.column * 2
  const rearPlinth = hangzhou ? stoneCrest : style.plinth
  slab(g, stone, cx, rear, rearPlinth / 2, inner, style.column, rearPlinth)
  if (!hangzhou) {
    slab(g, xian ? frame : ctx.mats.glass, cx, rear, (rearHeight + style.plinth) / 2,
      xian ? width - style.column : inner, xian ? .10 : .026, rearHeight - style.plinth).name = xian ? 'xian-rear-steel' : `${city}-rear-glass`
  }
  const ribs = style.glassRoof ? 7 : 3
  for (let i = 0; i <= ribs; i++) {
    const y = rear + (front - rear) * i / ribs
    const beam = slab(g, frame, cx, y, height(y) - .065, width - style.column, .10, .13)
    if (i > 0 && i < ribs && !style.glassRoof) omitModelDetail(beam)
  }
  if (city === 'tianjin') {
    const x = cx - side
    const roofSignY = front + .21
    const roofSignZ = height(roofSignY) + .49
    slab(g, roof, x, roofSignY, roofSignZ - .2, .16, .14, .29)
    slab(g, roof, x, roofSignY, roofSignZ, .53, .20, .52).name = 'tianjin-roof-sign'
    const bladeWidth = .41
    const columnEdge = x - style.column / 2
    const bladeGap = .09
    const bladeX = columnEdge - bladeGap - bladeWidth / 2
    const bladeY = front + style.column / 2 - .06
    const bladeZ = EXIT_H - .70
    const bladeMaterial = material(tianjinSignFace, .15)
    slab(g, bladeMaterial, columnEdge - bladeGap / 2, bladeY - .035, bladeZ, bladeGap + .08, .09, .28)
      .name = 'tianjin-column-sign-bracket'
    slab(g, bladeMaterial, bladeX, bladeY, bladeZ, bladeWidth, .13, .78).name = 'tianjin-column-sign'
    if (typeof document !== 'undefined') {
      const ink = canvasTexture(192, 192, c => {
        c.fillStyle = '#343b40'
        c.fillRect(0, 0, 192, 192)
        c.fillStyle = '#f5f3ee'
        c.beginPath()
        c.arc(96, 96, 79, 0, Math.PI * 2)
        c.fill()
        drawMetroMark(c, 96, 96, 158, CITY_STYLES.tianjin.logoColour, city)
      })
      plate(g, ownedMaterial(ctx, new THREE.MeshBasicMaterial({ map: ink })), .51, .50,
        x, roofSignY + .102, roofSignZ, Math.PI).name = 'tianjin-roof-emblem'
      const columnInk = canvasTexture(128, 248, c => {
        c.fillStyle = tianjinSignFace
        c.fillRect(0, 0, 128, 248)
        drawPortalTrain(c, 64, 79, 91, '#c4b48b')
        c.fillStyle = '#c4b48b'
        c.textAlign = 'center'
        c.textBaseline = 'middle'
        c.font = `33px ${font}`
        c.fillText(tForLanguage('zh-CN', 'metro'), 64, 169)
        c.font = '19px Arial, sans-serif'
        c.fillText(tForLanguage('en', 'printed_metro'), 64, 205)
      })
      plate(g, ownedMaterial(ctx, new THREE.MeshBasicMaterial({ map: columnInk })), bladeWidth - .01, .77,
        bladeX, bladeY + .067, bladeZ, Math.PI).name = 'tianjin-column-pictogram'
    }
  }
}

type Guide = Extract<Module, { type: 'guidepost' }>
type Labels = (data: StationData, mod: Guide) => { station: string; exit: string }

function guidePrintWidth(width: number, height = guideFaceHeight): number {
  return width * guideCanvasHeight / height
}

function drawVerticalGuideNames(
  g: CanvasRenderingContext2D, station: string, english: string, width: number, y: number, englishOnLeft: boolean,
): void {
  const chars = Array.from(station.trim())
  const step = Math.min(68, 410 / Math.max(1, chars.length))
  const chineseX = english ? width * (englishOnLeft ? .60 : .41) : width / 2
  g.fillStyle = '#fff'
  g.font = `bold ${step * .88}px ${font}`
  chars.forEach((character, index) => drawModelText(g, character, chineseX, y + (index - (chars.length - 1) / 2) * step, width * .47))
  if (!english) return
  g.save()
  g.translate(width * (englishOnLeft ? .17 : .79), y)
  g.rotate(Math.PI / 2)
  g.font = 'bold 28px Arial, sans-serif'
  drawModelText(g, english.toUpperCase(), 0, 0, 410)
  g.restore()
}

function paintHangzhouGuide(g: CanvasRenderingContext2D, data: GuideArtwork, station: string, exit: string): void {
  const style = styles.hangzhou
  const width = guidePrintWidth(style.pylonWidth - guideFaceInset)
  const centre = width / 2
  g.save()
  g.scale(guideCanvasWidth / width, 1)
  g.fillStyle = '#292e37'
  g.fillRect(0, 0, width, guideCanvasHeight)
  g.fillStyle = style.crown
  g.fillRect(0, 0, width, 249)
  const brand = CITY_STYLES.hangzhou
  drawMetroMark(g, centre, 123, 184, brand.logoColour, 'hangzhou')
  g.fillStyle = '#a6222c'
  g.fillRect(0, 249, width, 41)
  g.fillStyle = '#39454e'
  g.fillRect(0, 290, width, 223)
  g.fillStyle = '#767874'
  g.fillRect(0, 513, width, 37)
  g.fillStyle = '#fff'
  g.textAlign = 'center'
  g.textBaseline = 'middle'
  g.font = 'bold 19px Arial, sans-serif'
  drawModelText(g, tForLanguage('en', brand.brandEnglishKey), centre, 270, width - 30)
  drawModelText(g, tForLanguage('en', 'printed_information'), centre, 532, width - 30)
  const name = station.trim()
  const english = data.nameEn?.trim() ?? ''
  g.font = `bold 44px ${font}`
  drawModelText(g, name.endsWith('站') ? name : tForLanguage('zh-CN', 'value_station', name),
    centre, english ? 340 : 365, width - 28)
  if (english) {
    g.font = 'bold 20px Arial, sans-serif'
    const title = /\bstation$/i.test(english) ? english : tForLanguage('en', 'printed_station_name_en', english)
    drawModelText(g, title, centre, 382, width - 24)
  }
  const exitId = exit.trim()
  const hasExitId = exitId && exitId !== tForLanguage('zh-CN', 'entrance') && exitId !== tForLanguage('en', 'entrance')
  if (hasExitId) {
    g.strokeStyle = '#fff'
    g.lineWidth = 3
    g.strokeRect(39, 428, 49, 52)
    g.font = 'bold 38px Arial, sans-serif'
    drawModelText(g, exitId, 63.5, 455, 43)
  }
  const captionX = hasExitId ? 152 : centre
  g.font = `bold 29px ${font}`
  drawModelText(g, tForLanguage('zh-CN', 'entrances'), captionX, 444, 112)
  g.font = 'bold 17px Arial, sans-serif'
  drawModelText(g, tForLanguage('en', 'printed_entrance'), captionX, 470, 112)
  data.lines.slice(0, 4).forEach((line, i) => {
    const y = 580 + i * 76
    drawBilingualLineBadge(g, line, 22, y, 70, 51)
    g.fillStyle = '#ffffff38'
    g.fillRect(19, y + 61, width - 38, 1)
  })
  g.restore()
}

function paintTianjinGuideCrown(g: CanvasRenderingContext2D): void {
  g.fillStyle = '#192632'
  g.fillRect(0, 0, 256, 320)
  const ink = '#e6e9eb'
  g.strokeStyle = ink
  g.lineWidth = 4
  g.strokeRect(41, 29, 174, 161)
  drawPortalTrain(g, 128, 109, 146, ink, '#192632')
  g.textAlign = 'center'
  g.textBaseline = 'middle'
  g.fillStyle = ink
  g.font = `34px ${font}`
  drawModelText(g, Array.from(tForLanguage('zh-CN', 'metro')).join('  '), 128, 220, 232)
  g.font = '24px Arial, sans-serif'
  drawModelText(g, tForLanguage('en', 'printed_metro').toUpperCase(), 128, 267, 232)
}

function paintTianjinGuide(g: CanvasRenderingContext2D, data: GuideArtwork, station: string, exit: string): void {
  const style = styles.tianjin
  const width = guidePrintWidth(style.pylonWidth - guideFaceInset, tianjinShaftFaceHeight)
  g.save()
  g.scale(guideCanvasWidth / width, 1)
  g.fillStyle = style.pylon
  g.fillRect(0, 0, width, guideCanvasHeight)
  g.fillStyle = '#e6e9eb'
  g.strokeStyle = '#aeb9c0'
  g.lineWidth = 4
  g.strokeRect(width / 2 - 53, 32, 106, 115)
  g.textAlign = 'center'
  g.textBaseline = 'middle'
  g.font = `86px ${font}`
  drawModelText(g, exit, width / 2, 91, 94)
  const lines = data.lines.slice(0, 3)
  lines.forEach((line, i) => drawBilingualLineBadge(g, line, width / 2 - lines.length * 26 + i * 52, 177, 48, 44))
  drawVerticalGuideNames(g, station, data.nameEn?.trim() ?? '', width, 475, false)
  g.restore()
}

/** The white double-arch motif inside the Xi'an metro emblem. */
function drawXianGuideMark(g: CanvasRenderingContext2D, centre: number): void {
  g.save()
  g.translate(centre - 62, 46)
  g.scale(1.24, 1.24)
  g.fillStyle = '#fff'
  g.beginPath()
  g.moveTo(0, 18)
  g.lineTo(9, 18)
  g.lineTo(9, 4)
  g.quadraticCurveTo(9, 0, 13, 0)
  g.lineTo(43, 0)
  g.quadraticCurveTo(46, 0, 46, 4)
  g.lineTo(46, 18)
  g.lineTo(54, 18)
  g.lineTo(54, 4)
  g.quadraticCurveTo(54, 0, 58, 0)
  g.lineTo(88, 0)
  g.quadraticCurveTo(91, 0, 91, 4)
  g.lineTo(91, 18)
  g.lineTo(100, 18)
  g.lineTo(100, 27)
  g.lineTo(82, 27)
  g.lineTo(82, 18)
  g.bezierCurveTo(82, 6, 65, 6, 65, 18)
  g.lineTo(65, 27)
  g.lineTo(35, 27)
  g.lineTo(35, 18)
  g.bezierCurveTo(35, 6, 18, 6, 18, 18)
  g.lineTo(18, 27)
  g.lineTo(0, 27)
  g.closePath()
  g.fill()
  g.restore()
}

function paintXianGuide(g: CanvasRenderingContext2D, data: GuideArtwork, station: string, exit: string): void {
  const style = styles.xian
  const width = guidePrintWidth(style.pylonWidth - guideFaceInset)
  const centre = width / 2
  g.save()
  g.scale(guideCanvasWidth / width, 1)
  g.fillStyle = style.pylon
  g.fillRect(0, 0, width, guideCanvasHeight)
  g.fillStyle = style.crown
  g.fillRect(0, 0, width, 119)
  drawXianGuideMark(g, centre)
  g.textAlign = 'center'
  g.textBaseline = 'middle'
  g.fillStyle = '#fff'
  const [, letter = exit, digits = ''] = /^([a-z]+)(\d+)$/i.exec(exit.trim()) ?? []
  g.font = '92px Arial, sans-serif'
  drawModelText(g, letter, centre - (digits ? 17 : 0), 197, digits ? 82 : width - 20)
  if (digits) {
    g.font = '47px Arial, sans-serif'
    drawModelText(g, digits, centre + 46, 219, 45)
  }
  drawPortalTrain(g, centre, 311, 116, '#fff', style.pylon)
  data.lines.slice(0, 3).forEach((line, i) => {
    const y = 376 + i * 49
    g.fillStyle = line.colour
    g.fillRect(0, y, width, 49)
    g.fillStyle = '#ffffff88'
    g.fillRect(0, y, width, 49)
    g.fillStyle = '#192632'
    g.font = '39px Arial, sans-serif'
    drawModelText(g, line.id, 36, y + 26, 56)
    g.font = `19px ${font}`
    drawModelText(g, tForLanguage('zh-CN', 'printed_line_suffix'), 104, y + 15, 75)
    g.font = '14px Arial, sans-serif'
    drawModelText(g, tForLanguage('en', 'printed_line_value', line.id), 104, y + 35, 75)
  })
  drawVerticalGuideNames(g, station, data.nameEn?.trim() ?? '', width, 810, true)
  g.restore()
}

function paintZhengzhouGuide(g: CanvasRenderingContext2D, station: string, english: string, exit: string): void {
  const style = styles.zhengzhou
  g.fillStyle = style.pylon
  g.fillRect(0, 0, guideCanvasWidth, guideCanvasHeight)
  g.fillStyle = style.edge
  g.fillRect(0, 0, 6, guideCanvasHeight)
  g.fillRect(guideCanvasWidth - 6, 0, 6, guideCanvasHeight)

  g.save()
  g.translate(guideCanvasWidth / 2, 0)
  // Keep the symbols and lettering in proportion on the narrow physical face.
  g.scale(guideCanvasWidth / guidePrintWidth(zhengzhouFaceWidth), 1)
  drawPortalTrain(g, 0, 105, 106, '#fff', style.pylon)
  g.textAlign = 'center'
  g.textBaseline = 'middle'
  g.fillStyle = '#fff'
  g.font = `bold 29px ${font}`
  g.fillText(tForLanguage('zh-CN', 'metro'), 0, 182, 114)
  g.font = 'bold 17px Arial, sans-serif'
  g.fillText(tForLanguage('en', 'printed_metro').toUpperCase(), 0, 208, 114)
  drawMetroMark(g, 0, 326, 92, CITY_STYLES.zhengzhou.logoColour, 'zhengzhou')

  const chars = Array.from(station)
  const step = Math.min(57, 304 / Math.max(1, chars.length))
  g.fillStyle = '#fff'
  g.font = `bold ${step * .89}px ${font}`
  chars.forEach((character, i) => {
    g.fillText(character, english ? -22 : 0, 642 + (i - (chars.length - 1) / 2) * step, 65)
  })
  if (english) {
    g.save()
    g.translate(37, 642)
    g.rotate(Math.PI / 2)
    g.font = 'bold 28px Arial, sans-serif'
    g.fillText(english.toUpperCase(), 0, 0, 310)
    g.restore()
  }

  const exitLabel = exit.trim()
  if (exitLabel !== tForLanguage('zh-CN', 'entrance') && exitLabel !== tForLanguage('en', 'entrance')) {
    g.font = `bold 96px ${font}`
    g.fillText(exitLabel, 0, 1000, 114)
  }
  g.font = `bold 45px ${font}`
  g.fillText(tForLanguage('zh-CN', 'exit'), 0, 1087, 114)
  g.font = 'bold 23px Arial, sans-serif'
  g.fillText(tForLanguage('en', 'printed_entrance'), 0, 1130, 114)
  g.restore()
}

export function paintReferenceCityGuide(
  g: CanvasRenderingContext2D, city: ReferenceCityStyle, data: GuideArtwork, station: string, exit: string,
): void {
  switch (city) {
    case 'hangzhou': return paintHangzhouGuide(g, data, station, exit)
    case 'tianjin': return paintTianjinGuide(g, data, station, exit)
    case 'xian': return paintXianGuide(g, data, station, exit)
    case 'zhengzhou': return paintZhengzhouGuide(g, station, data.nameEn?.trim() ?? '', exit)
  }
}

function buildTianjinGuideCrown(root: THREE.Group, ctx: ModuleContext, metal: THREE.Material): void {
  const crownCentre = guideHeight - tianjinCrownHeight / 2
  slab(root, metal, 0, 0, tianjinShaftHeight + tianjinNeckHeight / 2, .30, .30, tianjinNeckHeight)
    .name = 'tianjin-guide-neck'
  slab(root, metal, 0, 0, crownCentre, tianjinCrownWidth, tianjinCrownWidth, tianjinCrownHeight)
    .name = 'tianjin-guide-crown'
  if (typeof document === 'undefined') return
  const map = canvasTexture(256, 320, paintTianjinGuideCrown)
  const ink = ownedMaterial(ctx, new THREE.MeshBasicMaterial({ map }))
  const sideOffset = tianjinCrownWidth / 2 + .002
  for (const side of [-1, 1]) {
    plate(root, ink, .48, .60, 0, side * sideOffset, crownCentre, side < 0 ? 0 : Math.PI)
      .name = 'tianjin-guide-crown-face'
    plate(root, ink, .48, .60, side * sideOffset, 0, crownCentre, side * Math.PI / 2)
      .name = 'tianjin-guide-crown-face'
  }
}

export function buildReferenceCityGuide(ctx: ModuleContext, mod: Guide, city: ReferenceCityStyle, labels: Labels): THREE.Group {
  const root = new THREE.Group()
  root.userData.guideCityStyle = city
  const style = styles[city]
  const metal = (color: string) => ownedMaterial(ctx, new THREE.MeshStandardMaterial({ color, metalness: .33, roughness: .63 }))
  const faceTop = city === 'tianjin' ? tianjinShaftHeight - .035 : guideHeight - .04
  const faceHeight = city === 'tianjin' ? tianjinShaftFaceHeight : guideFaceHeight
  if (city === 'zhengzhou') {
    const shaft = triangleColumn(metal(style.pylon), guideHeight - .025, 1, zhengzhouPlan)
    shaft.name = 'zhengzhou-guide-pylon'
    const cap = triangleColumn(metal('#a3a6a4'), .025, 1, zhengzhouPlan)
    cap.position.z = guideHeight - .025
    cap.name = 'zhengzhou-guide-cap'
    const plinth = triangleColumn(metal(style.pylon), .10, 1.04, zhengzhouPlan)
    plinth.name = 'zhengzhou-guide-plinth'
    root.add(shaft, cap, plinth)
  } else {
    const style = styles[city]
    const height = city === 'tianjin' ? tianjinShaftHeight : guideHeight
    const shell = metal(style.pylon)
    slab(root, shell, 0, 0, height / 2, style.pylonWidth, style.pylonDepth, height)
      .name = `${city}-guide-pylon`
    slab(root, metal(style.edge), 0, 0, .11, style.pylonWidth + .05, style.pylonDepth + (city === 'hangzhou' ? .04 : .05), .22)
      .name = `${city}-guide-plinth`
    if (city === 'tianjin') buildTianjinGuideCrown(root, ctx, shell)
  }
  const updateLabels = (data: StationData) => { root.userData.guideLabels = labels(data, mod) }
  updateLabels(ctx.data)
  bindArtwork(root, updateLabels)
  if (typeof document !== 'undefined') {
    const paint = (g: CanvasRenderingContext2D, data: StationData) => {
      const { station, exit } = labels(data, mod)
      paintReferenceCityGuide(g, city, data, station, exit)
    }
    const map = canvasTexture(guideCanvasWidth, guideCanvasHeight, g => paint(g, ctx.data))
    const ink = ownedMaterial(ctx, new THREE.MeshBasicMaterial({ map }))
    bindArtworkTexture(root, map, paint)
    const name = `${city}-guide-live-face`
    if (city === 'zhengzhou') {
      threeFaces(root, 1, ink, faceTop - faceHeight, faceTop, name, zhengzhouPlan)
    } else {
      const style = styles[city]
      const centre = faceTop - faceHeight / 2
      for (const side of [-1, 1]) {
        plate(root, ink, style.pylonWidth - guideFaceInset, faceHeight, 0, side * (style.pylonDepth / 2 + .002), centre,
          side < 0 ? 0 : Math.PI).name = name
        if (city !== 'hangzhou') {
          plate(root, ink, style.pylonDepth - guideFaceInset, faceHeight, side * (style.pylonWidth / 2 + .002), 0,
            centre, side * Math.PI / 2).name = name
        }
      }
    }
  }
  return placeLocal(root, mod)
}
