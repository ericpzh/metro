import { buildNanjingCanopy, drawNanjingPortalLabel } from './NanjingExitCanopy.ts'
import { buildReferenceCityCanopy, drawReferenceCityHeader, referenceFascia } from './ReferenceCityWayfinding.ts'
import { drawNanjingHeader } from './NanjingExitHeader.ts'
import { buildChengduCanopy } from './ChengduExitCanopy.ts'
import { buildWuhanCanopy } from './WuhanExitCanopy.ts'
import { drawWuhanHeader } from './WuhanExitHeader.ts'
import { buildChongqingCanopy } from './ChongqingExitCanopy.ts'
import { drawChongqingHeader } from './ChongqingExitHeader.ts'
import { drawChengduHeader } from './ChengduExitHeader.ts'
import { exitHeaderScale, exitPlateLayout } from '../../exitHeaderResolution.ts'
import { drawModelText } from '../../modelLabels.ts'
import { buildBeijingCanopy } from './BeijingExitCanopy.ts'
import { drawBeijingHeader } from './BeijingExitHeader.ts'
import { buildShanghaiCanopy } from './ShanghaiExitCanopy.ts'
import { drawShanghaiHeader } from './ShanghaiExitHeader.ts'
import { buildShenzhenCanopy } from './ShenzhenExitCanopy.ts'
import { cityStyleFor, isReferenceCityStyle } from '../../../sim/cityStyles.ts'
import type { StationData } from '../../../sim/types.ts'
import { t, tForLanguage } from '../../../sim/i18n.ts'
// Exit portal (出入口) builder. Lane E split of render/models.ts: moved verbatim, see PieceBuilder.ts.

import * as THREE from 'three'
import { modelNeighbours } from '../../modelNeighbours.ts'
import { PieceBuilder, finishSlab, canvasTexture, drawMetroMark, slab, plate, ownedMaterial, placeLocal } from '../PieceBuilder.ts'
import type { ModuleContext } from '../PieceBuilder.ts'
import { EXIT_BACK, EXIT_BACK_Y, EXIT_GLASS_Y0, EXIT_GLASS_Y1, EXIT_H, EXIT_LENGTH_PIVOT, EXIT_REACH, EXIT_W, attachedExitLift, exitLengthMetrics, exitLiftBay, exitLiftBayHeight, exitLiftDoorTurns, exitRunOpenings, exitSpan, exitWellwaySpan, type ExitLiftBay, type ExitModule } from '../../../sim/exits.ts'
import { buildFloodSteps, buildPortal, dressKneeWall, entranceStone, roofSeams } from './ExitPortal.ts'
import { EXIT_BASE_HEIGHT, EXIT_KNEE, EXIT_EAVE } from './ExitLanding.ts'
import { tryBuildBlenderExitShell } from '../../blenderExits.ts'
import { currentModelDetail } from '../tierGeometry.ts'
import { DoorwayExitModel } from './DoorwayExitModel.ts'
import { GuidepostModel } from './StreetDecorModel.ts'
import type { Module } from '../../../sim/types.ts'
import { isHighDetail, isLowDetail, tierPanelGeometry, tierPanelStripGeometry, tierSegments } from '../tierGeometry.ts'

type ExitHeaderStyle = Partial<Pick<StationData, 'cityStyle' | 'lines'>>

/** The unmounted exit artwork in the design's 96-unit-high coordinate space. */
export function exitHeaderCanvas(stationName: string, exitName: string, stationNameEn = '', width = 512, style: ExitHeaderStyle = {}, resolution = 1): HTMLCanvasElement {
  const c = document.createElement('canvas')
  c.width = Math.round(width*resolution)
  c.height = Math.round(96*resolution)
  const g = c.getContext('2d') as CanvasRenderingContext2D
  if(resolution!==1)g.scale(c.width/width,c.height/96)
  drawExitHeader(g, stationName, exitName, stationNameEn, width, style)
  return c
}

/** Paint in square pixels at the physical aspect of the plate. Narrow layouts
 * scale both axes together and keep the extra plate surface above and below. */
export function paintExitHeaderPlate(
  g: CanvasRenderingContext2D, layout: ReturnType<typeof exitPlateLayout>,
  stationName: string, exitName: string, stationNameEn: string, style: ExitHeaderStyle,
): void {
  const { width, height, layoutWidth, scale } = layout
  const padY = (height / scale - 96) / 2
  g.fillStyle = cityStyleFor(style.cityStyle).entranceColour
  g.fillRect(0, 0, width, height)
  g.save()
  g.translate((width - layoutWidth * scale) / 2, padY * scale)
  g.scale(scale, scale)
  drawExitHeader(g, stationName, exitName, stationNameEn, layoutWidth, style, padY)
  g.restore()
}

function drawExitHeader(
  g: CanvasRenderingContext2D, stationName: string, exitName: string, stationNameEn: string,
  width: number, style: ExitHeaderStyle, padY = 0,
): void {
  const city = cityStyleFor(style.cityStyle)
  if (isReferenceCityStyle(city.entrance)) {
    drawReferenceCityHeader(g, city.entrance, stationName, exitName, stationNameEn, width, style.lines ?? [], padY)
    return
  }
  if (city.entrance === 'nanjing') return drawNanjingHeader(g, stationName, exitName, stationNameEn, width, style.lines ?? [])
  if (city.entrance === 'wuhan') return drawWuhanHeader(g, stationName, exitName, stationNameEn, width, style.lines ?? [])
  if (city.entrance === 'chongqing') return drawChongqingHeader(g, stationName, exitName, stationNameEn, width, style.lines ?? [])
  if (city.entrance === 'chengdu') return drawChengduHeader(g, stationName, exitName, stationNameEn, width, style.lines ?? [])
  if (city.entrance === 'beijing') return drawBeijingHeader(g, stationName, stationNameEn, width, style.lines ?? [])
  if (city.entrance === 'shanghai') return drawShanghaiHeader(g, stationName, exitName, stationNameEn, width, style.lines ?? [])
  if (city.entrance === 'shenzhen') {
    return drawShenzhenHeader(g, stationName, exitName, stationNameEn, width, style)
  }
  g.fillStyle = city.entranceColour
  g.fillRect(0, 0, width, 96)
  drawMetroMark(g, 34, 48, 46, '#ffffff', style.cityStyle)
  g.fillStyle = '#ffffff'
  g.textBaseline = 'middle'
  g.textAlign = 'left'
  g.font = 'bold 19px "Microsoft YaHei", sans-serif'
  drawModelText(g, tForLanguage('zh-CN', city.brandKey), 64, 39, 108)
  g.font = '11px Arial, sans-serif'
  drawModelText(g, t(city.brandEnglishKey), 64, 61, 108)

  // Keep long station names within the centre field, clear of the brand and exit.
  const station = (stationName || tForLanguage('zh-CN', 'metro')).trim()
  const stationLabel = station.endsWith(tForLanguage('zh-CN', 'station')) ? station : tForLanguage('zh-CN', 'value_station', station)
  g.textAlign = 'center'
  g.font = 'bold 29px "Microsoft YaHei", sans-serif'
  const stationCentre = width / 2 + 24
  const stationWidth = Math.max(198, width - 314)
  drawModelText(g, stationLabel, stationCentre, stationNameEn.trim() ? 36 : 48, stationWidth)
  if (stationNameEn.trim()) {
    g.font = '16px Arial, sans-serif'
    drawModelText(g, stationNameEn.trim(), stationCentre, 64, stationWidth)
  }

  // Preserve multi-character identifiers such as C1; named exits remain readable.
  const label = (exitName || tForLanguage('zh-CN', 'entrance')).trim()
  const identifier = label.match(/^([A-Za-z]\d*)(?:入口|出口|口)?$/)?.[1]
  if (identifier) {
    g.font = 'bold 40px Arial, sans-serif'
    drawModelText(g, identifier.toUpperCase(), width - 85, 48, 64)
    g.font = 'bold 21px "Microsoft YaHei", sans-serif'
    drawModelText(g, tForLanguage('zh-CN', 'entrance'), width - 30, 39, 48)
    g.font = '10px Arial, sans-serif'
    drawModelText(g, t('printed_entrance'), width - 30, 62, 48)
  } else {
    g.font = 'bold 25px "Microsoft YaHei", sans-serif'
    drawModelText(g, label, width - 61, 48, 106)
  }
}

export function bindExitHeaderMap(
  parent: THREE.Group, ctx: ModuleContext, mod: Extract<Module, { type: 'exit' }>, width: number, height: number,
): THREE.CanvasTexture {
  const layout = exitPlateLayout(width, height, ctx.data.cityStyle)
  const paint = (g: CanvasRenderingContext2D, data: StationData) => {
    const next = data.modules.find(m => m.id === mod.id)
    const exit = next?.type === 'exit' ? next.cfg.name : mod.cfg.name
    paintExitHeaderPlate(g, layout, data.name || tForLanguage('zh-CN', 'metro'), exit || t('entrances'), data.nameEn ?? '', data)
  }
  const map = canvasTexture(layout.width, layout.height, g => paint(g, ctx.data))
  bindArtworkTexture(parent, map, paint)
  return map
}

/** Shenzhen's navy fascia: white emblem, exit letter, rail pictogram and line badges. */
function drawShenzhenHeader(g: CanvasRenderingContext2D, stationName: string, exitName: string, english: string, width: number, data: Partial<Pick<StationData, 'cityStyle' | 'lines'>>): void {
  g.fillStyle = cityStyleFor(data.cityStyle).entranceColour
  g.fillRect(0, 0, width, 96)
  drawMetroMark(g, 31, 48, 48, '#ffffff', data.cityStyle)
  g.fillStyle = '#ffffff'; g.textBaseline = 'middle'; g.textAlign = 'center'
  const label = (exitName || tForLanguage('zh-CN', 'entrance')).trim()
  const identifier = label.match(/^([A-Za-z]\d*)(?:入口|出口|口)?$/)?.[1]
  g.font = 'bold 54px Arial, sans-serif'
  drawModelText(g, identifier?.toUpperCase() || label, 91, 49, 62)
  // Framed rail pictogram, kept white like the reference fascia.
  g.strokeStyle = '#ffffff'; g.lineWidth = 2
  g.beginPath(); g.roundRect(137, 25, 41, 46, 4); g.stroke()
  g.beginPath(); g.roundRect(145, 33, 25, 28, 7); g.stroke()
  g.fillRect(149, 38, 17, 10)
  for (const x of [150, 165]) { g.beginPath(); g.arc(x, 55, 2, 0, Math.PI * 2); g.fill() }
  g.beginPath(); g.moveTo(151, 61); g.lineTo(146, 67); g.moveTo(164, 61); g.lineTo(169, 67); g.stroke()

  const lines = data.lines?.slice(0, 3) ?? []
  const badgeWidth = 68, badgeGap = 5
  const badgesLeft = width - 14 - lines.length * (badgeWidth + badgeGap) + (lines.length ? badgeGap : 0)
  const stationLeft = 192, stationRight = badgesLeft - 12
  const centre = (stationLeft + stationRight) / 2
  const room = Math.max(32, stationRight - stationLeft)
  const station = (stationName || tForLanguage('zh-CN', 'metro')).trim()
  const name = station.endsWith(tForLanguage('zh-CN', 'station')) ? station : tForLanguage('zh-CN', 'value_station', station)
  g.font = 'bold 28px "Microsoft YaHei", sans-serif'
  drawModelText(g, name, centre, english.trim() ? 36 : 48, room)
  if (english.trim()) {
    g.font = 'bold 16px Arial, sans-serif'
    drawModelText(g, english.trim(), centre, 64, room)
  }
  lines.forEach((line, i) => {
    const x = badgesLeft + i * (badgeWidth + badgeGap)
    g.fillStyle = line.colour
    g.beginPath(); g.roundRect(x, 23, badgeWidth, 50, 4); g.fill()
    g.strokeStyle = '#ffffff'; g.lineWidth = 1
    g.beginPath(); g.roundRect(x, 23, badgeWidth, 50, 4); g.stroke()
    g.fillStyle = '#ffffff'; g.font = '38px Arial, sans-serif'
    drawModelText(g, line.id, x + 19, 48, 31)
    g.font = '14px "Microsoft YaHei", sans-serif'
    drawModelText(g, t('printed_line_suffix'), x + 49, 43, 29)
    g.font = '9px Arial, sans-serif'
    drawModelText(g, t('printed_line_value', line.id), x + 49, 59, 30)
  })
}

/* ------------------------------------------------------------------ exit */

/**
 * A blue canopy with a gentle wave along the run: a strip of thin slabs whose
 * heights follow `heightAt`, each tilted to meet its neighbour, so the folded
 * surface reads as the reference art's waved roof. `heightAt(t)` maps 0 at the
 * mouth (−y, over the runs) to 1 at the street doorway (+y); the shared profile
 * is what lets the side glass follow the same edge with no gap. Built flat in
 * the exit's local frame (before the placement rotation), `cx` the plan centre.
 */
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

function buildWavyRoof(
  g: THREE.Group,
  mat: THREE.Material,
  cx: number,
  y0: number,
  y1: number,
  w: number,
  n: number,
  heightAt: (t: number) => number,
): void {
  if (isLowDetail()) {
    const quads = [0, 1].map(j => {
      const a = y0 + j * (y1 - y0) / 2, b = y0 + (j + 1) * (y1 - y0) / 2
      return [
        new THREE.Vector3(cx - w / 2, a, heightAt(j / 2)),
        new THREE.Vector3(cx + w / 2, a, heightAt(j / 2)),
        new THREE.Vector3(cx + w / 2, b, heightAt((j + 1) / 2)),
        new THREE.Vector3(cx - w / 2, b, heightAt((j + 1) / 2)),
      ]
    })
    const mesh = new THREE.Mesh(tierPanelStripGeometry(quads), mat)
    mesh.name = 'exit-canopy-segment'
    g.add(mesh)
    return
  }
  const step = (y1 - y0) / n
  for (let i = 0; i < n; i++) {
    const ya = y0 + i * step
    const za = heightAt(i / n)
    const zb = heightAt((i + 1) / n)
    const seg = slab(g, mat, cx, ya + step / 2, (za + zb) / 2, w, Math.hypot(step, zb - za) + 0.012, .21)
    seg.name = 'exit-canopy-segment'
    // Tilt the segment so its long (y) axis follows the slope between crests.
    seg.rotation.x = Math.atan2(zb - za, step)
  }
}

interface FloorPadRect {
  minX: number
  maxX: number
  minY: number
  maxY: number
  height: number
}

/** Merge only touching, coplanar rectangular pad tops. Different widths and
 * heights keep their own surfaces, so a stair/escalator wellway stays open.
 */
function coalesceFloorPadRects(rects: FloorPadRect[]): FloorPadRect[] {
  const result = rects.map(r => ({ ...r }))
  const close = (a: number, b: number) => Math.abs(a - b) < 1e-6
  for (let i = 0; i < result.length; i++) {
    for (let j = i + 1; j < result.length; j++) {
      const a = result[i], b = result[j]
      if (!close(a.height, b.height)) continue
      const alongY = close(a.minX, b.minX) && close(a.maxX, b.maxX) && Math.min(a.maxY, b.maxY) >= Math.max(a.minY, b.minY) - 1e-6
      const alongX = close(a.minY, b.minY) && close(a.maxY, b.maxY) && Math.min(a.maxX, b.maxX) >= Math.max(a.minX, b.minX) - 1e-6
      if (!alongX && !alongY) continue
      a.minX = Math.min(a.minX, b.minX)
      a.maxX = Math.max(a.maxX, b.maxX)
      a.minY = Math.min(a.minY, b.minY)
      a.maxY = Math.max(a.maxY, b.maxY)
      result.splice(j, 1)
      j = i // rescan the expanded rectangle
    }
  }
  return result
}

/**
 * Street exit portal (出入口): a head-house over one, two or three escalator
 * bays, not a square pavilion. The +y end is the street doorway under the metro
 * header; the −y end is the mouth, where the runs pass beneath the long canopy
 * and drop away through an opening in the plaza. The reference art is a red
 * steel portal frame wrapping a blue waved roof over glazed sides and back.
 *
 * 有盖 (covered, the default) draws the canopy, frame and glass; 无盖 (open)
 * drops the roof and walls and runs a railing where each wall stood, so the
 * sim barrier is identical and only the look changes. The bay count widens the
 * floor, frame and glass, and the shared opening follows the
 * runs actually placed (`exitRunOpenings`), so two runs descend side by side
 * under one roof.
 *
 * The house is built around the bay group (`exitSpan`): one full block of
 * floor at each end, so a 单向 is 3 blocks across, a 双向 4 and a 三向 5. Its
 * centre — `xc` — is the middle of that plan, which for an even width falls on a
 * cell boundary.
 */
export function buildExitLiftBay(
  ctx: ModuleContext, exit: ExitModule, parent: THREE.Group, { side, size, x, back, front }: ExitLiftBay,
  height: number, doors: readonly number[], liftId: string,
): void {
  const bay = new THREE.Group()
  bay.name = 'exit-elevator-bay'
  bay.userData.exitLiftId = liftId
  bay.position.set(x, (front + back) / 2, 0)
  const k = size / 2
  const cap = height + 0.025
  const stone = ctx.finish('floor.concrete')
  const { mats } = ctx
  const clad = (face: THREE.Group, name: string, x: number, y: number, z: number, w: number, d: number, h: number): void => {
    finishSlab(face, stone, x, y, z, w, d, h).name = name
  }
  const low = isLowDetail()
  const high = isHighDetail()
  const courseStep = high ? 0.76 : low ? cap : 1.52
  const courseGap = high ? 0.008 : 0
  for (let turn = 0; turn < 4; turn++) {
    const face = new THREE.Group()
    face.rotation.z = turn * Math.PI / 2
    bay.add(face)
    const door = doors.includes(turn)
    for (let bottom = 0; bottom < cap; bottom += courseStep) {
      const course = Math.min(courseStep - courseGap, cap - bottom)
      if (course < 0.018) continue
      if (door) {
        for (const sx of [-1, 1]) clad(face, 'exit-elevator-jamb', sx * 0.858 * k, k - 0.012,
          bottom + course / 2, 0.276 * k, 0.066, course)
      } else {
        clad(face, 'exit-elevator-side', 0, k - 0.027, bottom + course / 2, size, 0.056, course)
      }
    }
    if (!door) continue
    clad(face, 'exit-elevator-head', 0, k - 0.01, (cap + 2.32) / 2, 1.45 * k, 0.075, cap - 2.32)
    slab(face, mats.steel, 0, k + 0.014, 0.015, 1.46 * k, 0.14, 0.03).name = 'exit-elevator-threshold'
    slab(face, mats.darkSteel, -0.84 * k, k + 0.029, 1.13, 0.10, 0.032, 0.21).name = 'exit-elevator-call-panel'
    slab(face, mats.ledGreen, -0.84 * k, k + 0.047, 1.15, 0.035, 0.01, 0.033)

    const canopyZ = 2.79
    slab(face, mats.glass, 0, k + 0.29, canopyZ, 1.7 * k, 0.63, 0.042).name = 'exit-elevator-door-canopy'
    slab(face, mats.steel, 0, k + 0.602, canopyZ, 1.74 * k, 0.035, 0.052)
    for (const x of [-0.85 * k, 0.85 * k]) slab(face, mats.steel, x, k + 0.29, canopyZ, 0.033, 0.63, 0.052)
    if (!low) {
      for (const x of [-0.67 * k, 0.67 * k]) {
        const stay = slab(face, mats.steel, x, k + 0.16, canopyZ - 0.09, 0.045, 0.35, 0.045)
        stay.rotation.x = Math.atan2(0.13, 0.35)
      }
    }
    const ventZ = cap - 0.145
    slab(face, mats.darkSteel, 0, k + 0.031, ventZ, 0.86, 0.035, 0.10).name = 'exit-elevator-vent'
    if (high) {
      for (const dz of [-0.027, 0, 0.027]) slab(face, mats.steel, 0, k + 0.052, ventZ + dz, 0.80, 0.016, 0.012)
    }

    const signWidth = 1.66 * k
    const signHeight = 0.28
    const signZ = 2.59
    slab(face, mats.darkSteel, 0, k + 0.029, signZ, signWidth + 0.05, 0.055, signHeight + 0.035)
    const map = bindExitHeaderMap(parent, ctx, exit, signWidth, signHeight)
    const material = ownedMaterial(ctx, new THREE.MeshBasicMaterial({ map }))
    const sign = plate(face, material, signWidth, signHeight, 0, k + 0.061, signZ, Math.PI)
    sign.name = 'exit-elevator-sign'
    sign.renderOrder = 1
  }
  clad(bay, 'exit-elevator-cap', 0, 0, cap - 0.045, size + 0.02, size + 0.04, 0.09)
  if (side) clad(bay, 'exit-elevator-shared-wall', -side * (k + 0.045), 0, cap / 2, 0.105, size, cap)
  else {
    const extension = exitLengthMetrics(exit).backY - front
    clad(bay, 'exit-elevator-shared-wall', 0, k + 0.045 + extension / 2, cap / 2, size, 0.105 + extension, cap)
  }
  parent.add(bay)
}

function buildExit(ctx: ModuleContext, mod: ExitModule): THREE.Group {
  const mats = ctx.mats
  const g = new THREE.Group()
  const { centre: xc, half: hw } = exitSpan(mod)
  const length = exitLengthMetrics(mod, ctx.canonicalExitLength ? EXIT_W : undefined)
  const W = hw * 2 // across the run group plus its side blocks
  const H = EXIT_H // canopy height above the walk
  const REACH = EXIT_REACH // how far the canopy reaches over the escalator run (−y)
  const covered = mod.cfg.covered !== false
  const entrance = cityStyleFor(ctx.data.cityStyle).entrance
  const lift = attachedExitLift(mod, modelNeighbours(ctx, 'lift'))
  const bay = lift && exitLiftBay(mod, lift)
  // The canopy is stretched after it is built, so the elevator opening it must
  // leave is carried back into the unstretched build frame here.
  const bayBuild = bay ? {
    ...bay,
    back: EXIT_LENGTH_PIVOT + (bay.back - EXIT_LENGTH_PIVOT) / length.scale,
    front: EXIT_LENGTH_PIVOT + (bay.front - EXIT_LENGTH_PIVOT) / length.scale,
  } : undefined
  const bayHeight = lift ? exitLiftBayHeight(lift) : 0
  if (!ctx.preview && lift && bay && bayHeight) buildExitLiftBay(ctx, mod, g, bay, bayHeight, exitLiftDoorTurns(mod, lift, bay), lift.id)
  const referenceCity = isReferenceCityStyle(entrance) ? entrance : undefined
  const shenzhen = cityStyleFor(ctx.data.cityStyle).entrance === 'shenzhen'
  const shanghai = cityStyleFor(ctx.data.cityStyle).entrance === 'shanghai'
  const chengdu = cityStyleFor(ctx.data.cityStyle).entrance === 'chengdu'
  const chongqing = cityStyleFor(ctx.data.cityStyle).entrance === 'chongqing'
  const nanjing = cityStyleFor(ctx.data.cityStyle).entrance === 'nanjing'
  const wuhan = cityStyleFor(ctx.data.cityStyle).entrance === 'wuhan'
  g.userData.exitHeaderScale=exitHeaderScale(ctx.data.cityStyle)
  const beijing = cityStyleFor(ctx.data.cityStyle).entrance === 'beijing'
  if (covered) g.userData.exitCityStyle = ctx.data.cityStyle ?? 'guangzhou'
  const side = hw - (covered ? .06 : .11)
  const stone = entranceStone(ctx)
  const BACKY = EXIT_BACK_Y // back wall, just past where the runs go under the floor
  const runs = exitRunOpenings(modelNeighbours(ctx, 'stair', 'escalator', 'walkway'), mod)

  // Head-house floor: a raised concrete plinth over the whole plan the exit claims, so no
  // hollow cell shows between the railings. It runs from one full block before
  // the first run to one full block past the last, and the plaza floor never
  // shows through it. Only a column a run actually descends through is left
  // open, including the terminal track; the mouth-most row remains solid under
  // the back rail. Stairs receive a concrete top landing; escalators own their deck.
  const padLo = xc - hw
  const padHi = xc + hw
  // The street cell edge scales with the house, so the plinth keeps the same
  // share of the plan instead of growing a ragged strip at wide widths.
  const streetCellEdge = Math.ceil(EXIT_BACK + 0.5) - 0.5
  const yHi = EXIT_LENGTH_PIVOT + (streetCellEdge - EXIT_LENGTH_PIVOT) * length.scale
  // The wellway follows the stretched plan: the longer house opens its floor
  // rather than growing a solid apron behind the runs. Leave exactly one metre
  // of full-width concrete at the back (the street/header end) and at the mouth,
  // so the plate still marks the full house width.
  const corridorBack = length.backY + 1
  const openingFront = yHi - 1
  // `generatedGround` drops whole street cells under the house, so the plate has
  // to reach the same cell edge as the removed block or a sliver of the street
  // shows through at the mouth. A scaled house's back wall is rarely on a cell
  // boundary, so snap the plate's mouth edge outward to the block it removed.
  const mouthEdge = Math.floor(length.backY + 0.5) - 0.5
  const low = isLowDetail()
  const high = isHighDetail()
  const concrete = ctx.finish('floor.concrete')
  const padRects: FloorPadRect[] = []
  const pad = (x: number, y: number, w: number, len: number, height = EXIT_BASE_HEIGHT): void => {
    if (low) {
      padRects.push({ minX: x - w / 2, maxX: x + w / 2, minY: y - len / 2, maxY: y + len / 2, height })
      return
    }
    const mesh = finishSlab(g, concrete, x, y, height / 2, w, len, height)
    mesh.name = 'exit-concrete-base'
  }
  // Three equal flood risers share the street-edge cell with the landing.
  const stepDepth = 0.3
  const upperEdge = yHi - 2 * stepDepth
  pad(xc, (openingFront + upperEdge) / 2, W, upperEdge - openingFront)
  for (let i = 0; i < 2; i++) pad(xc, yHi - (i + .5) * stepDepth, W, stepDepth, EXIT_BASE_HEIGHT * (i + 1) / 3)
  // The mouth-most row, solid full width so the back rail sits on the pad.
  pad(xc, (mouthEdge + corridorBack) / 2, W, corridorBack - mouthEdge)
  // The descending corridor between them opens across the stretched plan.
  const stripLen = openingFront - corridorBack
  const stripY = (openingFront + corridorBack) / 2
  const strip = (cx: number, w: number): void => {
    if (w > 0.02) pad(cx, stripY, w, stripLen)
  }
  const wellway = exitWellwaySpan(runs)
  if (wellway) {
    // The middle opening is six metres — the standard run bank — and a wider
    // house fills the extra width with concrete instead of opening the whole
    // plan. A run wider than the middle (a 2 m stair, a 3 m escalator bank)
    // still extends the cut, and narrow houses keep the rim beside the frame.
    const { lo, hi } = wellway
    strip((padLo + lo) / 2, lo - padLo)
    strip((hi + padHi) / 2, padHi - hi)
  } else strip(xc, W)
  for (const run of runs) {
    const hasEscalator = modelNeighbours(ctx, 'escalator').some((m) => {
      if (m.type !== 'escalator') return false
      return exitRunOpenings([m], mod).some((r) => r.column === run.column && r.row === run.row)
    })
    if (!hasEscalator) pad(run.column, run.row, run.half * 2, 1)
    const approachStart = run.row + 0.5
    if (approachStart < openingFront) {
      pad(run.column, (approachStart + openingFront) / 2, run.half * 2, openingFront - approachStart)
    }
  }

  if (low) {
    const finalPads = covered ? padRects : coalesceFloorPadRects(padRects)
    for (const r of finalPads) {
      const width = r.maxX - r.minX
      const depth = r.maxY - r.minY
      const geometry = new THREE.PlaneGeometry(width, depth)
      const uv = geometry.attributes.uv
      for (let k = 0; k < uv.count; k++) uv.setXY(k, uv.getX(k) * width, uv.getY(k) * depth)
      geometry.setAttribute('color', new THREE.BufferAttribute(new Float32Array(geometry.attributes.position.count * 3).fill(1), 3))
      const mesh = new THREE.Mesh(geometry, concrete)
      mesh.position.set((r.minX + r.maxX) / 2, (r.minY + r.maxY) / 2, r.height)
      mesh.name = 'exit-concrete-base'
      g.add(mesh)
    }
  }

  // Prefer the canonical Blender 5.3 exit shell (Draco GLB) in browsers when no
  // side lift cutout is required; keeps runtime concrete wellway pads & live signage.
  if (!bay && !ctx.canonicalExitLength) {
    const blenderShell = tryBuildBlenderExitShell({
      ctx,
      cityStyle: ctx.data.cityStyle,
      covered,
      bays: mod.cfg.bays ?? Math.max(1, Math.round(W) - 2),
      targetCentreX: xc,
      targetWidth: W,
      lengthScale: length.scale,
      detail: currentModelDetail(),
      bindHeaderTexture: (pw, ph) => bindExitHeaderMap(g, ctx, mod, pw, ph),
      bindNanjingPortalLabel: () => {
        if (typeof document === 'undefined') return null
        const paint = (canvasCtx: CanvasRenderingContext2D, data: StationData) => {
          const next = data.modules.find(m => m.id === mod.id)
          const exit = (next?.type === 'exit' ? next.cfg.name : mod.cfg.name) || '1'
          drawNanjingPortalLabel(canvasCtx, data.name, data.nameEn || '', exit)
        }
        const map = canvasTexture(384, 960, canvasCtx => paint(canvasCtx, ctx.data))
        bindArtworkTexture(g, map, paint)
        return map
      },
    })
    if (blenderShell) {
      g.add(blenderShell)
      return g
    }
  }

  buildFloodSteps(g, ctx, xc, W, yHi)
  const house = new THREE.Group()
  house.position.z = EXIT_BASE_HEIGHT
  if (length.scale !== 1) {
    house.scale.y = length.scale
    house.position.y = EXIT_LENGTH_PIVOT * (1 - length.scale)
  }
  g.add(house)

  // A low stone curb carries the glass infill around the open well.
  const guard = (rear: boolean, fixed: number, start: number, end: number): void => {
    const len = end - start
    if (len <= .01) return
    const mid = (start + end) / 2
    const part = (name: string, mat: THREE.Material, at: number, z: number, span: number, depth: number, h: number) => {
      const w = rear ? span : depth, d = rear ? depth : span
      const geo = mat === mats.glass ? tierPanelGeometry(w, d, h, rear ? 'y' : 'x') : new THREE.BoxGeometry(w, d, h)
      const mesh = new THREE.Mesh(geo, mat)
      mesh.position.set(rear ? at : fixed, rear ? fixed : at, z)
      mesh.name = name
      house.add(mesh)
    }
    part('exit-guard-curb', stone, mid, .12, len, .22, .24)
    part('exit-guard-glass', mats.glass, mid, .65, len, .012, .80)
    part('exit-guard-cap', mats.steel, mid, 1.07, len, .075, .06)
    if (low) return
    part('exit-guard-shoe', mats.darkSteel, mid, .27, len, .095, .06)
    const count = Math.max(1, Math.ceil(len / 1.45))
    for (let i = 0; i <= count; i++) {
      const at = start + .035 + (len - .07) * i / count
      part('exit-guard-post', mats.steel, at, .65, .055, .066, .8)
      if (high) {
        part('exit-guard-foot', mats.steel, at, .285, .12, .122, .09)
        for (const z of [.39, .92]) part('exit-guard-clamp', mats.steel, at, z, .14, .04, .054)
      }
    }
  }
  const railZ = (x: number, a: number, b: number) => guard(false, x, a, b)
  const railX = (y: number, a: number, b: number) => guard(true, y, a, b)

  // The canopy profile, shared by the roof, the glazing and the sign: it rises
  // toward the street doorway (+y), so the sign side stands tallest.
  const ry0 = -REACH
  const ry1 = EXIT_EAVE
  const waveAmp = .11
  const periods = 0.85
  const heightAt = (t: number): number => H - .21 + .21 * t - waveAmp * Math.sin(t * Math.PI * 2 * periods)

  if (covered && referenceCity) {
    buildReferenceCityCanopy(house, ctx, referenceCity, xc, W)
  } else if (covered && nanjing) {
    buildNanjingCanopy(house,ctx,xc,W,mod)
  } else if (covered && wuhan) {
    buildWuhanCanopy(house,ctx,xc,W)
  } else if (covered && chongqing) {
    buildChongqingCanopy(house,ctx,xc,W)
  } else if (covered && chengdu) {
    buildChengduCanopy(house,ctx,xc,W)
  } else if (covered && beijing) {
    buildBeijingCanopy(house, ctx, xc, W, (width, height) =>
      ownedMaterial(ctx, new THREE.MeshBasicMaterial({ map: bindExitHeaderMap(house, ctx, mod, width, height) })))
  } else if (covered && shanghai) {
    buildShanghaiCanopy(house,ctx,xc,W)
  } else if (covered && shenzhen) {
    buildShenzhenCanopy(house, ctx, xc, W)
  } else if (covered) {
    // The reference head-house is a red steel frame, not a row of pillars: on
    // each side a post runs up to a top beam that wraps over the blue canopy,
    // the frames are tied at the base by red steel parallel to the ground, and
    // the glass hangs inside. Because it is all glass, the back is a glazed
    // wall too; the roof rises toward the street doorway (+y) so the sign side
    // stands tallest, and the side glass follows the wave with no gap.
    const frameX = side + .03 // posts just outside the glass
    const frameTop = H + .35 // top beam, just clear of the wave crest
    const frameSection = .22
    const frameYs = [BACKY + .11, (BACKY + EXIT_GLASS_Y1) / 2, EXIT_GLASS_Y1 - .05]
    for (const fy of frameYs) {
      if (low && fy === frameYs[1]) continue
      for (const sx of [-1, 1]) {
        if (low) {
          const upright = new THREE.Mesh(lowTubeGeometry(.16, frameSection, frameTop), mats.exitRed)
          upright.position.set(xc + sx * frameX, fy, frameTop / 2)
          house.add(upright)
        } else {
          slab(house, mats.exitRed, xc + sx * frameX, fy, frameTop / 2, .16, frameSection, frameTop)
        }
      }
      if (low) {
        const beam = new THREE.Mesh(lowTubeGeometry(frameX * 2 + .16, frameSection, frameSection), mats.exitRed)
        beam.position.set(xc, fy, frameTop - frameSection / 2)
        house.add(beam)
      } else {
        slab(house, mats.exitRed, xc, fy, frameTop - frameSection / 2, frameX * 2 + .16, frameSection, frameSection)
      }
    }
    // Blue waved canopy, rising toward the street doorway (+y). `heightAt` is
    // the profile the roof, the glazing and the sign share, so the glass meets
    // the roof edge with no gap and the sign hangs off the roof itself.
    // Keep the projecting eave inside the house width.
    const roofW = Math.min(frameX * 2 + 0.6, W)
    const roofSpans = tierSegments(22, 7, 2)
    buildWavyRoof(house, mats.blue, xc, ry0, ry1, roofW, roofSpans, heightAt)

    const sillTop = EXIT_KNEE
    const sillDepth = .20
    const sillX = side - .03
    const sillInset = sillDepth / 2 + side - sillX
    const roofY = (fraction: number): number => THREE.MathUtils.lerp(ry0, ry1, fraction)
    const profiledHeight = (y: number, spans: number): number => {
      const t = THREE.MathUtils.clamp((y - ry0) / (ry1 - ry0), 0, 1) * spans
      const i = Math.min(spans - 1, Math.floor(t))
      return THREE.MathUtils.lerp(heightAt(i / spans), heightAt((i + 1) / spans), t - i)
    }
    roofSeams(house, ctx, xc, W, y => profiledHeight(y, roofSpans) + .106, ry1, ry0)
    const sideGlass = (sign: number, start: number, end: number): void => {
      if (end <= start) return
      const mid = (start + end) / 2
      const sill = slab(house, stone, xc + sign * sillX, mid, sillTop / 2, sillDepth, end - start, sillTop)
      dressKneeWall(house, ctx, xc + sign * sillX, mid, end - start, sillDepth, false)
      sill.name = 'exit-side-sill'

      // Shared vertices at each roof knot leave the sheet vertical and the sill edge level.
      const sheet = (spans: number): THREE.BufferGeometry => {
        const knots = Array.from({ length: spans - 1 }, (_, i) => roofY((i + 1) / spans))
        const cuts = [start, ...knots.filter(y => y > start && y < end), end]
        const vertices: number[] = [], uv: number[] = [], indices: number[] = []
        cuts.forEach((y, i) => {
          vertices.push(0, y - mid, sillTop, 0, y - mid, profiledHeight(y, spans))
          const u = (y - start) / (end - start)
          uv.push(u, 0, u, 1)
          if (i > 0) {
            const a = 2 * i - 2
            indices.push(a, a + 2, a + 3, a, a + 3, a + 1)
          }
        })
        const geometry = new THREE.BufferGeometry()
        geometry.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3))
        geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2))
        geometry.setIndex(indices)
        geometry.computeVertexNormals()
        return geometry
      }
      const panel = new THREE.Mesh(sheet(roofSpans), mats.glass)
      panel.position.set(xc + sign * side, mid, 0)
      panel.name = 'exit-side-glass'
      house.add(panel)
      if (!low) {
        const bays = Math.ceil((end - start) / 1.48)
        for (let i = 1; i < bays; ++i) {
          const y = start + (end - start) * i / bays
          if (frameYs.some(f => Math.abs(f - y) < .15)) continue
          const h = profiledHeight(y, roofSpans) - sillTop
          slab(house, mats.darkSteel, xc + sign * side, y, sillTop + h / 2, .12, .06, h).name = 'exit-glazing-mullion'
        }
      }
    }
    for (const sx of [-1, 1]) {
      if (bayBuild && bayHeight && bayBuild.side === sx) {
        sideGlass(sx, EXIT_GLASS_Y0, Math.min(EXIT_GLASS_Y1, bayBuild.back))
        sideGlass(sx, Math.max(EXIT_GLASS_Y0, bayBuild.front), EXIT_GLASS_Y1)
      } else sideGlass(sx, EXIT_GLASS_Y0, EXIT_GLASS_Y1)
    }
    // The rear wall shares the side glass corners. Its sill butts against the side sills.
    const backGlass = (lo: number, hi: number): void => {
      if (hi <= lo) return
      const sillLo = lo === xc - side ? Math.min(hi, lo + sillInset) : lo
      const sillHi = hi === xc + side ? Math.max(sillLo, hi - sillInset) : hi
      if (sillHi > sillLo) {
        const sill = slab(house, stone, (sillLo + sillHi) / 2, BACKY, sillTop / 2, sillHi - sillLo, .26, sillTop)
        dressKneeWall(house, ctx, (sillLo + sillHi) / 2, BACKY, sillHi - sillLo, .26, true)
        sill.name = 'exit-rear-sill'
      }
      const top = profiledHeight(BACKY, roofSpans)
      const panelGeo = new THREE.PlaneGeometry(hi - lo, top - sillTop)
        .rotateX(Math.PI / 2)
        .translate(0, 0, (top + sillTop) / 2)
      const panel = new THREE.Mesh(panelGeo, mats.glass)
      panel.position.set((lo + hi) / 2, BACKY, 0)
      panel.name = 'exit-rear-glass'
      house.add(panel)
    }
    if (bayBuild && bayHeight && bayBuild.side === 0) {
      backGlass(xc - side, bayBuild.x - bayBuild.size / 2)
      backGlass(bayBuild.x + bayBuild.size / 2, xc + side)
    } else backGlass(xc - side, xc + side)

    // Under-canopy light strips down the middle, tucked under the wave.
    if (high) {
      for (let i = 0; i < 3; i++) {
        const ly = 1.2 - i * 2.0
        slab(house, mats.glow, xc, ly, profiledHeight(ly, roofSpans) - .117, 0.16, 0.9, 0.04)
      }
    }

  } else {
    // 无盖: no canopy, frame or walls — a railing stands where each wall was, all
    // the way along the sides and across the back.
    for (const sx of [-1, 1]) {
      const x = xc + sx * side
      if (bayBuild && bayHeight && bayBuild.side === sx) {
        if (bayBuild.back > EXIT_GLASS_Y0) railZ(x, EXIT_GLASS_Y0, bayBuild.back)
        if (bayBuild.front < EXIT_GLASS_Y1) railZ(x, bayBuild.front, EXIT_GLASS_Y1)
      } else railZ(x, EXIT_GLASS_Y0, EXIT_GLASS_Y1)
    }
    if (bayBuild && bayHeight && bayBuild.side === 0) {
      if (bayBuild.x - bayBuild.size / 2 > xc - side) railX(BACKY, xc - side, bayBuild.x - bayBuild.size / 2)
      if (bayBuild.x + bayBuild.size / 2 < xc + side) railX(BACKY, bayBuild.x + bayBuild.size / 2, xc + side)
    } else railX(BACKY, xc - side, xc + side)
  }

  // Covered exits mount the live sign on the overhead portal fascia; uncovered
  // exits omit the front portal frame and fix the sign board over the rear
  // guardrail facing back across the wellway toward the street steps (+y).
  const fascia = covered && referenceCity ? referenceFascia(referenceCity, W) : undefined
  const signY = covered ? (fascia?.y ?? (nanjing || chongqing ? 2.48 : chengdu ? 2.29 : 2.12)) : BACKY
  const signZ = covered ? 3.41 : 0.65
  const beam = fascia?.beamColour ? ownedMaterial(ctx, new THREE.MeshBasicMaterial({ color: fascia.beamColour })) : mats.darkSteel
  buildPortal(house, ctx, xc, W, covered, signY, beam, fascia ? fascia.width + .08 : W - .035)
  if (!covered) {
    slab(house, beam, xc, signY, signZ, W - .16, .12, .62).name = 'exit-sign-board'
  }
  const plateWidth = fascia?.width ?? W - .3
  const plateHeight = fascia ? .58 : .5
  const map = bindExitHeaderMap(house, ctx, mod, plateWidth, plateHeight)
  const headerMaterial = ownedMaterial(ctx, new THREE.MeshBasicMaterial({ map }))
  const header = plate(house, headerMaterial, plateWidth, plateHeight, xc, signY + (covered ? .006 : .066), signZ, Math.PI)
  header.name = 'exit-entrance-sign'
  if (chengdu) header.name = 'chengdu-entrance-sign'
  if (chongqing) header.name = 'chongqing-entrance-sign'
  if (nanjing) header.name = 'nanjing-entrance-sign'
  if (wuhan) header.name = 'wuhan-entrance-sign'
  if (beijing) header.name = 'beijing-entrance-sign'
  if (referenceCity) header.name = `${referenceCity}-entrance-sign`
  header.renderOrder = 1
  return g
}

export class ExitModel extends PieceBuilder {
  readonly kind = 'exit'
  build(mod: Extract<Module, { type: 'exit' }>): THREE.Group {
    if (mod.cfg.style === 'doorway') return new DoorwayExitModel(this.ctx).build(mod)
    if (mod.cfg.style === 'virtual') {
      // 虚拟 exit reuses the 导向柱 pillar: a 1×1 surface exit whose letter reads
      // from its own exit name. The synthetic guidepost links back to this exit
      // id so `guideLabels` resolves the same station + exit copy.
      const root = new GuidepostModel(this.ctx).build({ ...mod, type: 'guidepost', cfg: { exitId: mod.id } })
      if (this.isLow) {
        const remove: THREE.Mesh[] = []
        for (const child of root.children) {
          if (!(child instanceof THREE.Mesh)) continue
          if (child.name === 'guide-triangular-base' || child.name === 'chengdu-guide-triangular-base') {
            remove.push(child)
          } else if (root.userData.guideCityStyle === 'chengdu' || root.userData.guideCityStyle === 'chongqing' || root.userData.guideCityStyle === 'wuhan' || root.userData.guideCityStyle === 'nanjing' || isReferenceCityStyle(root.userData.guideCityStyle)) {
            continue // Keep each city's authored Low silhouette.
          } else if (child.geometry.type === 'ExtrudeGeometry') {
            // Adjacent column sections cover the two triangular end caps.
            const geo = child.geometry
            const normal = geo.attributes.normal
            const indices: number[] = []
            for (let i = 0; i < geo.attributes.position.count; i += 3) {
              if (Math.abs(normal.getZ(i)) < .9) indices.push(i, i + 1, i + 2)
            }
            geo.setIndex(indices)
            geo.clearGroups()
          }
        }
        for (const child of remove) {
          root.remove(child)
          child.geometry.dispose()
        }
      }
      return root
    }
    return placeLocal(buildExit(this.ctx, mod), mod)
  }
}

import { bindArtworkTexture } from '../../artwork.ts'
