import { drawMetroMark } from '../../cityBranding.ts'
import { drawModelText } from '../../modelLabels.ts'
import { getLanguage, t } from '../../../sim/i18n.ts'
import { cityStyleFor, tvmStyleFor } from '../../../sim/cityStyles.ts'
import {
  primaryStationLineHex,
  resolveTvmPalette,
  tvmUsesPrimaryLine,
  type ResolvedTvmPalette,
} from '../../../sim/concourseEquipmentStyles.ts'
// Ticket vending machine (售票机) builder. Lane E split of render/models.ts; extended for 12-city styles.

import * as THREE from 'three'
import { omitModelDetail, surfaceModelDetail } from '../../modelDetail.ts'
import { PieceBuilder, canvasTexture, slab, plate, ownedMaterial, placeLocalAtEdge } from '../PieceBuilder.ts'
import type { ModuleContext } from '../PieceBuilder.ts'
import type { Module } from '../../../sim/types.ts'
import { buildRechargeMachine } from './RechargeMachineModel.ts'

/** Legacy Guangzhou 车票 / Ticket marquee above a TVM. */
function legacyGuangzhouMarquee(): HTMLCanvasElement {
  const c = document.createElement('canvas')
  c.width = 256
  c.height = 64
  const g = c.getContext('2d') as CanvasRenderingContext2D
  g.fillStyle = '#12181f'
  g.fillRect(0, 0, 256, 64)
  g.strokeStyle = '#e8b23a'
  g.lineWidth = 3
  if (getLanguage() === 'en') {
    g.textAlign = 'center'
    g.fillStyle = '#e8b23a'
    g.font = 'bold 30px sans-serif'
    drawModelText(g, t('tickets'), 128, 42, 224)
    return c
  }
  g.strokeRect(40, 6, 56, 52)
  g.fillStyle = '#e8b23a'
  g.font = 'bold 30px "Microsoft YaHei", sans-serif'
  g.fillText(t('tickets'), 48, 46)
  g.fillStyle = '#eef1f4'
  g.font = 'bold 22px sans-serif'
  g.fillText(t('printed_ticket'), 118, 42)
  return c
}

/** Paint a 256×64 city-styled TVM top marquee / LED header. */
function cityMarqueeCanvas(pal: ResolvedTvmPalette): HTMLCanvasElement {
  const m = pal.marquee
  if (m.legacy) return legacyGuangzhouMarquee()
  const c = document.createElement('canvas')
  c.width = 256
  c.height = 64
  const g = c.getContext('2d') as CanvasRenderingContext2D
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
  g.fillStyle = m.textHex
  if (getLanguage() === 'en') {
    g.font = 'bold 24px sans-serif'
    drawModelText(g, t(m.enKey), textX, 40, maxW)
    return c
  }
  g.font = 'bold 24px "Microsoft YaHei", sans-serif'
  drawModelText(g, t(m.zhKey), textX, 31, maxW)
  g.font = 'bold 14px sans-serif'
  drawModelText(g, t(m.enKey), textX, 52, maxW)
  return c
}

/* ------------------------------------------------------------------- TVM */

/** Stainless (or Shanghai off-white) cabinet with a projecting, upward-facing console (§5.2). */
function buildTvm(ctx: ModuleContext): THREE.Group {
  const mats = ctx.mats
  const g = new THREE.Group()
  const city = tvmStyleFor(ctx.data?.cityStyle)
  const isGuangzhou = city === 'guangzhou'
  const lineHex = primaryStationLineHex(ctx.data)
  const pal = resolveTvmPalette(city, lineHex)

  const matCache = new Map<string, THREE.MeshStandardMaterial>()
  const painted = (hex: string, roughness = 0.55, metalness = 0.08): THREE.MeshStandardMaterial => {
    const key = `${hex}|${roughness}|${metalness}`
    let m = matCache.get(key)
    if (!m) {
      m = ownedMaterial(ctx, new THREE.MeshStandardMaterial({ color: hex, roughness, metalness }))
      matCache.set(key, m)
    }
    return m
  }

  // Keep Guangzhou byte-identical to its original exported palette materials.
  const shellMat = isGuangzhou || !pal.bodyHex ? mats.binSteel : painted(pal.bodyHex, 0.34, 0.06)
  const plinthMat = isGuangzhou ? mats.darkSteel : painted(pal.plinthHex, 0.52, 0.12)
  const lowerTrimMat = isGuangzhou || !pal.lowerTrimHex ? mats.steel : painted(pal.lowerTrimHex, 0.45, 0.14)
  const consoleRimMat = isGuangzhou || !pal.consoleRimHex ? mats.steel : painted(pal.consoleRimHex, 0.44, 0.12)
  const consoleMat = isGuangzhou
    ? ownedMaterial(ctx, new THREE.MeshStandardMaterial({ color: 0x243c85, roughness: 0.55 }))
    : painted(pal.consoleHex, 0.5, 0.08)
  const screenBezelMat = isGuangzhou || !pal.screenBezelHex ? mats.steel : painted(pal.screenBezelHex, 0.35, 0.25)
  const instructionsMat = isGuangzhou ? consoleMat : painted(pal.instructionsHex, 0.5, 0.08)
  const upperBandMat = isGuangzhou ? mats.darkSteel : painted(pal.upperBandHex, 0.45, 0.1)
  const stepDotMat = isGuangzhou ? mats.blue : painted(pal.stepDotHex, 0.45, 0.08)
  const hopperMat = isGuangzhou ? consoleMat : painted(pal.hopperHex, 0.5, 0.08)

  // The whole cabinet follows the console profile: merely tilting a screen
  // against a rectangular body leaves it buried in the front face.
  const profile = new THREE.Shape()
  profile.moveTo(-0.3, 0.1)
  profile.lineTo(0.3, 0.1)
  profile.lineTo(0.3, 1.84)
  profile.lineTo(-0.14, 1.84)
  profile.lineTo(-0.14, 1.36)
  profile.lineTo(-0.3, 0.86)
  profile.closePath()
  const shell = new THREE.ExtrudeGeometry(profile, { depth: 0.72, bevelEnabled: false })
  // Shape coordinates are (depth, height); extrusion runs across the cabinet.
  shell.rotateX(Math.PI / 2)
  shell.rotateZ(Math.PI / 2)
  shell.translate(-0.36, 0, 0)
  g.add(new THREE.Mesh(shell, shellMat))
  slab(g, plinthMat, 0, 0, 0.055, 0.74, 0.62, 0.11)
  slab(g, lowerTrimMat, 0, -0.308, 0.16, 0.68, 0.018, 0.07)

  const tilt = Math.atan2(0.16, 0.5)
  const console = new THREE.Group()
  console.position.set(0, -0.22, 1.11)
  console.rotation.x = -tilt
  g.add(console)
  const consoleHeight = Math.hypot(0.5, 0.16)
  slab(console, consoleRimMat, 0, -0.009, 0, 0.68, 0.018, consoleHeight)
  slab(console, consoleMat, 0, -0.021, 0, 0.64, 0.01, consoleHeight - 0.025).name = 'tvm-console'
  // Screen and payment hardware share one slope, including their bezels.
  slab(console, mats.black, -0.095, -0.038, 0.015, 0.39, 0.024, 0.35)
  slab(console, screenBezelMat, -0.095, -0.052, 0.015, 0.355, 0.007, 0.317)
  plate(console, mats.screen, 0.323, 0.282, -0.095, -0.057, 0.015, 0)
  slab(console, mats.darkSteel, 0.224, -0.034, -0.035, 0.13, 0.016, 0.34)
  slab(console, mats.steel, 0.224, -0.047, 0.095, 0.105, 0.014, 0.045)
  slab(console, mats.black, 0.224, -0.056, 0.095, 0.077, 0.008, 0.009)
  slab(console, mats.black, 0.224, -0.049, -0.055, 0.106, 0.018, 0.11)
  slab(console, mats.steel, 0.224, -0.067, -0.085, 0.098, 0.03, 0.038)
  slab(console, mats.black, 0.116, -0.043, 0.148, 0.014, 0.018, 0.047)
  slab(console, mats.steel, 0.116, -0.045, 0.19, 0.032, 0.018, 0.025)

  // Instruction strip sits on the upright upper section above the console.
  slab(g, instructionsMat, 0, -0.151, 1.475, 0.65, 0.018, 0.19).name = 'tvm-instructions'
  for (let i = 0; i < 5; i++) {
    slab(g, mats.white, -0.25 + i * 0.125, -0.164, 1.47, 0.055, 0.007, 0.056)
    slab(g, stepDotMat, -0.25 + i * 0.125, -0.169, 1.469, 0.025, 0.004, 0.024)
  }
  slab(g, upperBandMat, 0, -0.151, 1.595, 0.65, 0.018, 0.055)
  // Ticket/change collection mouth, recessed into the lower service door.
  slab(g, hopperMat, 0, -0.312, 0.64, 0.14, 0.022, 0.19)
  slab(g, mats.black, 0, -0.327, 0.64, 0.104, 0.012, 0.147).name = 'tvm-collection'
  slab(g, mats.steel, 0, -0.342, 0.582, 0.095, 0.038, 0.023)
  // Marquee is integrated into the cabinet's steel header.
  slab(g, mats.black, 0, -0.153, 1.731, 0.64, 0.024, 0.16)
  const marqueeMat = ownedMaterial(
    ctx,
    new THREE.MeshBasicMaterial({ map: canvasTexture(256, 64, (c) => c.drawImage(cityMarqueeCanvas(pal), 0, 0)) }),
  )
  const sign = plate(g, marqueeMat, 0.61, 0.145, 0, -0.167, 1.731, 0)
  sign.renderOrder = 1
  g.traverse(mesh => {
    if (!(mesh instanceof THREE.Mesh) || !(mesh.geometry instanceof THREE.BoxGeometry)) return
    if (mesh.name.startsWith('tvm-')) surfaceModelDetail(mesh, 'y', -1)
    else omitModelDetail(mesh)
  })
  g.userData.tvmCityStyle = city
  if (tvmUsesPrimaryLine(city)) g.userData.tvmLineHex = lineHex
  return g
}

export class TvmModel extends PieceBuilder {
  readonly kind = 'tvm'
  build(mod: Extract<Module, { type: 'tvm' }>): THREE.Group {
    if (mod.cfg.variant === 'recharge' || mod.cfg.variant === 'recharge-wall') return buildRechargeMachine(this.ctx, mod)
    return placeLocalAtEdge(buildTvm(this.ctx), mod, 0.6, this.ctx.data?.modules)
  }
}
