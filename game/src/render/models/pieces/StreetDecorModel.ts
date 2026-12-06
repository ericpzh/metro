import { buildNanjingGuidepost } from './NanjingGuidepost.ts'
import { buildReferenceCityGuide } from './ReferenceCityWayfinding.ts'
import { GUIDE_WIDTH_SCALE, GUIDE_PLAN, GUIDE_MIDDLE_PLAN, GUIDE_YELLOW_PLAN, GUIDE_LOGO_BOTTOM, GUIDE_LOGO_TOP, triangleColumn, threeFaces } from './GuidepostGeometry.ts'
export { GUIDE_WIDTH_SCALE, GUIDE_RED_SCALE, GUIDE_PLAN, GUIDE_YELLOW_PLAN, GUIDE_LOGO_BOTTOM, GUIDE_LOGO_TOP } from './GuidepostGeometry.ts'
import { buildChengduGuidepost } from './ChengduGuidepost.ts'
import { buildWuhanGuidepost } from './WuhanGuidepost.ts'
import { buildChongqingGuidepost } from './ChongqingGuidepost.ts'
import { buildBeijingGuidepost } from './BeijingGuidepost.ts'
import { buildShanghaiGuidepost } from './ShanghaiGuidepost.ts'
import { buildShenzhenGuidepost } from './ShenzhenGuidepost.ts'
import { buildCityBusstop } from './CityBusstopModel.ts'
import { busstopStyleFor, cityStyleFor, isReferenceCityStyle, type CityStyle } from '../../../sim/cityStyles.ts'
import { drawModelText } from '../../modelLabels.ts'
import { t, tForLanguage } from '../../../sim/i18n.ts'
import * as THREE from 'three'
import { PieceBuilder, plate, placeLocal, ownedMaterial, canvasTexture, drawMetroMark } from '../PieceBuilder.ts'
import type { Module } from '../../../sim/types.ts'

/** Resolve from the live document so station and exit renames repaint the pillar. */
export function guideLabels(data: { name: string; modules: readonly Module[] }, mod: Extract<Module, { type: 'guidepost' }>) {
  const exit = data.modules.find((m) => m.type === 'exit' && m.id === mod.cfg.exitId)
  const exitLabel = exit?.type === 'exit' ? (exit.cfg.name || '').replace(/(?:出入口|出口|入口|口)$/u, '').trim() : ''
  return { station: data.name || t('metro_station'), exit: exit?.type === 'exit' ? exitLabel : t('entrance') }
}

/** Ink stays in the upper half of the four-metre column. */
export function guideFace(station: string, exit = 'C'): HTMLCanvasElement {
  const c = document.createElement('canvas'); c.width = 256; c.height = 2048
  const g = c.getContext('2d')!
  g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = '#fff'
  const chars = Array.from(station)
  const step = 240 / Math.max(1, chars.length)
  g.font = 'bold 256px "Microsoft YaHei", sans-serif'
  const letter = g.measureText(exit)
  const letterWidth = Math.max(letter.width, letter.actualBoundingBoxLeft + letter.actualBoundingBoxRight)
  const letterHeight = (letter.actualBoundingBoxAscent ?? 0) + (letter.actualBoundingBoxDescent ?? 0)
  const faceWidth = Math.hypot(GUIDE_PLAN[1][0] - GUIDE_PLAN[0][0], GUIDE_PLAN[1][1] - GUIDE_PLAN[0][1])
  const inkWidth = Math.min(.18, faceWidth * .7) * (224 / 256) * letterWidth / Math.max(1, letterWidth, letterHeight)
  g.font = `${Math.min(160, step * .88)}px "Microsoft YaHei", sans-serif`
  chars.forEach((ch, i) => {
    const metrics = g.measureText(ch)
    const width = Math.max(1, metrics.actualBoundingBoxLeft + metrics.actualBoundingBoxRight)
    g.save(); g.translate(128, 0); g.scale(inkWidth / faceWidth * 256 / width, 1)
    g.fillText(ch, (metrics.actualBoundingBoxLeft - metrics.actualBoundingBoxRight) / 2, 18 + step / 2 + i * step)
    g.restore()
  })
  return c
}

/** Rear-face English reads downwards, with the entire word rotated clockwise. */
export function guideEnglishFace(station: string): HTMLCanvasElement {
  const width = GUIDE_PLAN[2][0] - GUIDE_PLAN[0][0]
  const c = document.createElement('canvas'); c.width = 256; c.height = Math.round(256 * (4 - GUIDE_LOGO_TOP) / width)
  const g = c.getContext('2d')!
  g.fillStyle = '#fff'; g.textAlign = 'center'; g.textBaseline = 'alphabetic'
  g.font = '100px "Microsoft YaHei", sans-serif'
  const metrics = g.measureText(station)
  const inkWidth = Math.max(1, metrics.width, metrics.actualBoundingBoxLeft + metrics.actualBoundingBoxRight)
  const inkHeight = Math.max(1, (metrics.actualBoundingBoxAscent ?? 80) + (metrics.actualBoundingBoxDescent ?? 20))
  const size = 100 * Math.min(c.height * .9 / inkWidth, c.width * .78 / inkHeight)
  g.font = `${size}px "Microsoft YaHei", sans-serif`
  const fitted = g.measureText(station)
  g.translate(c.width / 2, c.height / 2); g.rotate(Math.PI / 2)
  g.fillText(station, ((fitted.actualBoundingBoxLeft ?? 0) - (fitted.actualBoundingBoxRight ?? 0)) / 2,
    ((fitted.actualBoundingBoxAscent ?? size * .8) - (fitted.actualBoundingBoxDescent ?? size * .2)) / 2)
  return c
}

/** Fit the actual glyph ink into a square with equal padding, preserving its aspect. */
export function guideExitLetterFace(exit: string): HTMLCanvasElement {
  const c = document.createElement('canvas'); c.width = 256; c.height = 256
  const g = c.getContext('2d')!
  g.fillStyle = '#fff'; g.textAlign = 'center'; g.textBaseline = 'alphabetic'
  g.font = 'bold 256px "Microsoft YaHei", sans-serif'
  const metrics = g.measureText(exit)
  const width = Math.max(metrics.width, metrics.actualBoundingBoxLeft + metrics.actualBoundingBoxRight)
  const height = (metrics.actualBoundingBoxAscent ?? 0) + (metrics.actualBoundingBoxDescent ?? 0)
  const font = 256 * 224 / Math.max(1, width, height)
  g.font = `bold ${font}px "Microsoft YaHei", sans-serif`
  const fitted = g.measureText(exit)
  const x = 128 + ((fitted.actualBoundingBoxLeft ?? 0) - (fitted.actualBoundingBoxRight ?? 0)) / 2
  const y = 128 + ((fitted.actualBoundingBoxAscent ?? 0) - (fitted.actualBoundingBoxDescent ?? 0)) / 2
  g.fillText(exit, x, y)
  return c
}

/** Square artwork is mounted on its own square geometry, never on the tall text panel. */
export function guideTrainIconFace(): HTMLCanvasElement {
  const c = document.createElement('canvas'); c.width = 256; c.height = 256
  const g = c.getContext('2d')!
  g.fillStyle = '#1675bc'; g.fillRect(0, 0, 256, 256)
  g.strokeStyle = '#fff'; g.lineWidth = 9; g.strokeRect(12, 12, 232, 232)
  g.beginPath(); g.roundRect(80, 47, 96, 137, 22); g.stroke()
  g.fillStyle = '#fff'; g.fillRect(94, 70, 68, 50)
  g.beginPath(); g.moveTo(99, 184); g.lineTo(76, 220); g.moveTo(157, 184); g.lineTo(180, 220); g.stroke()
  return c
}

function guideLogoFace(city?: CityStyle, triangular = false, leftSide = false): HTMLCanvasElement {
  const c = document.createElement('canvas'); c.width = 512; c.height = 512
  const g = c.getContext('2d')!
  g.fillStyle = '#ffdc23'; g.fillRect(0, 0, 512, 512)
  const x = triangular ? leftSide ? 150 : 362 : 256
  drawMetroMark(g, x, 218, 140, '#26272a', city)
  g.fillStyle = '#26272a'; g.textAlign = 'center'; g.font = 'bold 36px "Microsoft YaHei", sans-serif'
  drawModelText(g, tForLanguage('zh-CN', cityStyleFor(city).brandKey), x, 342, triangular ? 224 : 448)
  return c
}

/** Five vertices form a horizontal pyramid: rectangular rear base and one mid-height nose. */
export function yellowPyramidGeometry(face?: 'left' | 'right'): THREE.BufferGeometry {
  const height = GUIDE_LOGO_TOP - GUIDE_LOGO_BOTTOM
  const [left, tip, right] = GUIDE_YELLOW_PLAN
  const points = [[left[0],left[1],0], [right[0],right[1],0], [right[0],right[1],height], [left[0],left[1],height], [tip[0],tip[1],height/2]]
  const triangles = face === 'left' ? [[0,4,3]] : face === 'right' ? [[1,2,4]] : [[0,4,3],[1,2,4],[3,4,2],[0,1,4],[0,3,2],[0,2,1]]
  const positions: number[] = [], uvs: number[] = []
  for (const triangle of triangles) for (const i of triangle) {
    positions.push(...points[i])
    // Both triangular side prints read upright, from the rear base towards the nose.
    const u = i === 4 ? 1 : 0
    uvs.push(face === 'right' ? 1 - u : u, i === 4 ? .5 : i >= 2 ? 1 : 0)
  }
  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position',new THREE.Float32BufferAttribute(positions,3))
  geo.setAttribute('uv',new THREE.Float32BufferAttribute(uvs,2)); geo.computeVertexNormals()
  return geo
}

export class GuidepostModel extends PieceBuilder {
  readonly kind = 'guidepost'
  build(mod: Extract<Module, { type: 'guidepost' }>): THREE.Group {
    const city = cityStyleFor(this.ctx.data.cityStyle).logo
    if (isReferenceCityStyle(city)) return buildReferenceCityGuide(this.ctx, mod, city, guideLabels)
    if (cityStyleFor(this.ctx.data.cityStyle).logo === 'nanjing') return buildNanjingGuidepost(this.ctx,mod,guideLabels)
    if (cityStyleFor(this.ctx.data.cityStyle).logo === 'wuhan') return buildWuhanGuidepost(this.ctx,mod,guideLabels)
    if (cityStyleFor(this.ctx.data.cityStyle).logo === 'chongqing') return buildChongqingGuidepost(this.ctx,mod)
    if (cityStyleFor(this.ctx.data.cityStyle).logo === 'chengdu') return buildChengduGuidepost(this.ctx,mod,guideLabels)
    if (cityStyleFor(this.ctx.data.cityStyle).logo === 'beijing') return buildBeijingGuidepost(this.ctx,mod,guideLabels)
    if (cityStyleFor(this.ctx.data.cityStyle).logo === 'shanghai') return buildShanghaiGuidepost(this.ctx,mod)
    if (cityStyleFor(this.ctx.data.cityStyle).logo === 'shenzhen') return buildShenzhenGuidepost(this.ctx, mod, guideLabels)
    const g = new THREE.Group(), mats = this.ctx.mats
    g.userData.guideCityStyle = 'guangzhou'
    const base = triangleColumn(mats.darkSteel, .07, 1.14); base.name = 'guide-triangular-base'; g.add(base)
    const body = triangleColumn(mats.exitRed, GUIDE_LOGO_BOTTOM); body.name = 'guide-triangular-column'; g.add(body)
    const head = triangleColumn(mats.exitRed, 4 - GUIDE_LOGO_TOP); head.position.z = GUIDE_LOGO_TOP; g.add(head)
    // Trim only the rear strip to the yellow base, keeping the front nose full-depth.
    const middle = triangleColumn(mats.exitRed, GUIDE_LOGO_TOP - GUIDE_LOGO_BOTTOM, 1, GUIDE_MIDDLE_PLAN)
    middle.name = 'guide-red-middle'; middle.position.z = GUIDE_LOGO_BOTTOM; g.add(middle)
    // Keep the heading fixed; alter the triangle itself to project the nose.
    // The narrower rear edge is recessed, as in the supplied top-down sketch.
    const collar = new THREE.Group(); collar.name = 'guide-yellow-logo-collar'
    const yellow = new THREE.Mesh(yellowPyramidGeometry(), mats.psu)
    yellow.position.z = GUIDE_LOGO_BOTTOM; collar.add(yellow); g.add(collar)
    const labels = guideLabels(this.ctx.data, mod); g.userData.guideLabels = labels
    bindArtwork(g,data=>{g.userData.guideLabels=guideLabels(data,mod)})
    const iconMat = typeof document === 'undefined' ? mats.blue : ownedMaterial(this.ctx, new THREE.MeshBasicMaterial({ map: canvasTexture(256, 256, c => c.drawImage(guideTrainIconFace(), 0, 0)) }))
    threeFaces(g, 1, iconMat, 2.31, 2.49, 'guide-square-train-icon', GUIDE_PLAN, .18)
    const letterMat = typeof document === 'undefined' ? mats.white : ownedMaterial(this.ctx, new THREE.MeshBasicMaterial({ transparent: true, map: canvasTexture(256, 256, c => c.drawImage(guideExitLetterFace(labels.exit), 0, 0)) }))
    if (typeof document !== 'undefined') bindArtworkTexture(g,(letterMat as THREE.MeshBasicMaterial).map!,(c,data)=>c.drawImage(guideExitLetterFace(guideLabels(data,mod).exit),0,0))
    threeFaces(g, 1, letterMat, 2.71, 2.89, 'guide-square-exit-letter', GUIDE_PLAN, .18)
    if (typeof document !== 'undefined') {
      const ink = guideFace(labels.station, labels.exit)
      const upper = ownedMaterial(this.ctx, new THREE.MeshBasicMaterial({ transparent: true, map: canvasTexture(256, 277, c => c.drawImage(ink, 0, 0, 256, 277, 0, 0, 256, 277)) }))
      const englishInk = guideEnglishFace(this.ctx.data.nameEn?.trim() || t('printed_metro_station'))
      const rear = ownedMaterial(this.ctx, new THREE.MeshBasicMaterial({ transparent: true,
        map: canvasTexture(englishInk.width, englishInk.height, c => c.drawImage(englishInk, 0, 0)) }))
      bindArtworkTexture(g,upper.map!,(c,data)=>{const next=guideLabels(data,mod);c.drawImage(guideFace(next.station,next.exit),0,0,256,277,0,0,256,277)})
      bindArtworkTexture(g,rear.map!,(c,data)=>c.drawImage(guideEnglishFace(data.nameEn?.trim() || t('printed_metro_station')),0,0))
      threeFaces(g, 1, [upper, upper, rear], GUIDE_LOGO_TOP, 4, 'guide-station-face')
      const logo = ownedMaterial(this.ctx, new THREE.MeshBasicMaterial({ map: canvasTexture(512, 512, c => c.drawImage(guideLogoFace(this.ctx.data.cityStyle), 0, 0)) }))
      bindArtworkTexture(g, logo.map!, (c, data) => c.drawImage(guideLogoFace(data.cityStyle), 0, 0))
      plate(collar, logo, .34 * GUIDE_WIDTH_SCALE, GUIDE_LOGO_TOP - GUIDE_LOGO_BOTTOM, 0, .071, (GUIDE_LOGO_BOTTOM + GUIDE_LOGO_TOP) / 2, Math.PI).name = 'guide-metro-logo-face'
      for (const side of ['left', 'right'] as const) {
        const sideLogo = ownedMaterial(this.ctx, new THREE.MeshBasicMaterial({ map: canvasTexture(512, 512, c => c.drawImage(guideLogoFace(this.ctx.data.cityStyle, true, side === 'left'), 0, 0)) }))
        bindArtworkTexture(g, sideLogo.map!, (c, data) => c.drawImage(guideLogoFace(data.cityStyle, true, side === 'left'), 0, 0))
        const face = new THREE.Mesh(yellowPyramidGeometry(side), sideLogo)
        face.name = 'guide-metro-logo-face'; face.position.z = GUIDE_LOGO_BOTTOM
        face.position.x = side === 'left' ? -.001 : .001; face.position.y = -.0004
        collar.add(face)
      }
    }
    return placeLocal(g, mod)
  }
}

export class BusstopModel extends PieceBuilder {
  readonly kind = 'busstop'
  build(mod: Extract<Module, { type: 'busstop' }>): THREE.Group {
    return buildCityBusstop(this.ctx, mod, busstopStyleFor(this.ctx.data.cityStyle))
  }
}
import { bindArtwork, bindArtworkTexture } from '../../artwork.ts'
