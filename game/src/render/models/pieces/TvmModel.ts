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
import { omitModelDetail, setModelDetail } from '../../modelDetail.ts'
import { PieceBuilder, canvasTexture, ownedMaterial, placeLocalAtEdge } from '../PieceBuilder.ts'
import type { ModuleContext } from '../PieceBuilder.ts'
import type { Module } from '../../../sim/types.ts'
import { buildRechargeMachine } from './RechargeMachineModel.ts'
import {
  cabinetCap, cabinetCorners, cabinetWall, cutSlots, fastener, PanelMesh, panelPocket,
  panelRegion, serviceDoor, ventSlots, type CabinetSection, type PanelRect,
} from './CabinetPanels.ts'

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

  // Use the original Guangzhou materials as the exported palette defaults.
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

  // The front folds through the sloped console. Small corner breaks run up the
  // entire cabinet, and the door and fascia sit inside cutouts in this skin.
  const sections: CabinetSection[] = [
    [0.1, -0.30, 0.30, 0.36],
    [0.86, -0.30, 0.30, 0.36],
    [1.36, -0.14, 0.30, 0.36],
    [1.8392, -0.14, 0.30, 0.36],
  ]
  const edge = 0.004
  const rings = sections.map(section => cabinetCorners(section, edge))
  const [base, knee, shoulder, crown] = rings as [THREE.Vector3[], THREE.Vector3[], THREE.Vector3[], THREE.Vector3[]]
  // Align the Low front with the screen and hopper cutouts, on a four-sided shell.
  const lowSections = sections.map(([height, front, back, halfWidth]) =>
    cabinetCorners([height, front, back, halfWidth - edge], 0))
  const skin = new PanelMesh(), lowSkin = new PanelMesh()
  const servicePanels = new PanelMesh(), seams = new PanelMesh(), hardware = new PanelMesh()
  const frontReturns = new PanelMesh(), lowFrontReturns = new PanelMesh()

  const lower = cabinetWall(base, knee, 0)
  const doorOpening: PanelRect = [0.061, 0.16, 0.939, 0.945]
  const doorCover: PanelRect = [0.008, 0.009, 0.992, 0.991]
  skin.face(lower, [doorOpening])
  lowSkin.face(lower, [doorOpening])
  const doorRecess = panelPocket(lower, doorOpening, 0.008, frontReturns)
  frontReturns.face(doorRecess, [doorCover])
  const door = panelPocket(doorRecess, doorCover, -0.005, frontReturns)

  const rimOpening: PanelRect = [0.32, 0.55, 0.68, 0.855]
  const latch: PanelRect = [0.878, 0.54, 0.927, 0.66]
  const doorPanel = new PanelMesh(), lowDoor = new PanelMesh()
  const doorSlots = [latch, ...ventSlots([0.14, 0.105, 0.86, 0.20], 3)]
  doorPanel.face(door, [rimOpening, ...doorSlots])
  for (const slot of doorSlots) seams.face(panelPocket(door, slot, 0.009, seams))
  lowDoor.face(door, [rimOpening])
  hardware.face(panelRegion(door, [0.892, 0.57, 0.913, 0.63], 0.003))
  for (const x of [0.037, 0.963]) for (const z of [0.06, 0.94]) fastener(door, x, z, hardware, seams)

  const hopper = panelPocket(door, rimOpening, 0.008, frontReturns)
  const mouth: PanelRect = [0.12, 0.13, 0.88, 0.87]
  const hopperRim = new PanelMesh()
  hopperRim.face(hopper, [mouth])
  const tray = panelPocket(hopper, mouth, 0.09, frontReturns)
  frontReturns.face(tray)
  lowFrontReturns.face(tray)
  const trayMesh = new PanelMesh()
  const lip = panelRegion(hopper, [0.126, 0.135, 0.874, 0.175], 0.001)
  trayMesh.face([lip[0], lip[1], tray[1], tray[0]])

  const console = cabinetWall(knee, shoulder, 0)
  const consoleOpening: PanelRect = [0.034, 0.028, 0.966, 0.972]
  skin.face(console, [consoleOpening])
  lowSkin.face(console, [consoleOpening])
  const well = panelPocket(console, consoleOpening, 0.005, frontReturns)
  const fasciaRect: PanelRect = [0.026, 0.039, 0.974, 0.961]
  const consoleRim = new PanelMesh()
  consoleRim.face(well, [fasciaRect])
  const fascia = panelPocket(well, fasciaRect, -0.003, frontReturns)
  const screenOpening: PanelRect = [0.039, 0.134, 0.638, 0.881]
  const paymentOpening: PanelRect = [0.687, 0.168, 0.958, 0.843]
  const consoleFace = new PanelMesh()
  consoleFace.face(fascia, [screenOpening, paymentOpening])
  for (const x of [0.019, 0.98]) for (const z of [0.044, 0.956]) fastener(fascia, x, z, hardware, seams)

  const screenWell = panelPocket(fascia, screenOpening, 0.008, frontReturns)
  const screenAperture: PanelRect = [0.067, 0.067, 0.933, 0.933]
  const screenBezel = new PanelMesh()
  screenBezel.face(screenWell, [screenAperture])
  const screen = new PanelMesh()
  screen.face(panelPocket(screenWell, screenAperture, 0.004, frontReturns))

  const payment = panelPocket(fascia, paymentOpening, 0.005, frontReturns)
  const slotRect: PanelRect = [0.10, 0.61, 0.90, 0.84]
  const scannerRect: PanelRect = [0.16, 0.14, 0.84, 0.49]
  const paymentFace = new PanelMesh(), lowPayment = new PanelMesh()
  paymentFace.face(payment, [slotRect, scannerRect])
  lowPayment.face(payment)
  const slot = panelPocket(payment, slotRect, 0.006, frontReturns)
  const slotMouth: PanelRect = [0.10, 0.38, 0.90, 0.64]
  const slotFrame = new PanelMesh()
  slotFrame.face(slot, [slotMouth])
  frontReturns.face(panelPocket(slot, slotMouth, 0.028, frontReturns))
  const scanner = new PanelMesh(), status = new PanelMesh()
  const glazing = panelPocket(payment, scannerRect, 0.008, frontReturns)
  scanner.face(glazing)
  // Two narrow illuminators flank the scan aperture under the smoked glass.
  for (const x of [0.09, 0.88]) status.face(panelRegion(glazing, [x, 0.19, x + 0.03, 0.81], -0.0007))
  status.face(panelRegion(payment, [0.29, 0.90, 0.71, 0.925], -0.001))
  for (const x of [0.065, 0.935]) for (const z of [0.09, 0.92]) fastener(payment, x, z, hardware, seams)

  const header = cabinetWall(shoulder, crown, 0)
  const instructionsOpening: PanelRect = [0.043, 0.044, 0.957, 0.412]
  const bandOpening: PanelRect = [0.043, 0.435, 0.957, 0.527]
  const marqueeOpening: PanelRect = [0.043, 0.606, 0.957, 0.933]
  const headerOpenings = [instructionsOpening, bandOpening, marqueeOpening]
  skin.face(header, headerOpenings)
  lowSkin.face(header, headerOpenings)
  const instructions = panelPocket(header, instructionsOpening, 0.0025, frontReturns)
  const instructionsFace = new PanelMesh(), instructionLabels = new PanelMesh(), instructionDots = new PanelMesh()
  instructionsFace.face(instructions)
  for (let i = 0; i < 5; i++) {
    const x = 0.11 + i * 0.195
    instructionLabels.face(panelRegion(instructions, [x - 0.045, 0.33, x + 0.045, 0.67], -0.0008))
    instructionDots.face(panelRegion(instructions, [x - 0.018, 0.43, x + 0.018, 0.57], -0.0013))
  }
  const band = new PanelMesh()
  band.face(panelPocket(header, bandOpening, 0.0025, frontReturns))
  const marqueeWell = panelPocket(header, marqueeOpening, 0.004, frontReturns)
  const image: PanelRect = [0.030, 0.038, 0.970, 0.962]
  frontReturns.face(marqueeWell, [image])
  const marqueeFace = new PanelMesh()
  marqueeFace.face(panelPocket(marqueeWell, image, 0.002, frontReturns))

  // Left and right contain inset lower access plates plus small upper exhausts.
  // The rear is a single plane with a tall service hatch, a pull and a cable well.
  for (let level = 0; level < rings.length - 1; level++) {
    const a = rings[level]!, b = rings[level + 1]!
    for (const side of [1, 2, 3, 5, 6, 7]) {
      const face = cabinetWall(a, b, side)
      if ((side === 2 || side === 6) && level === 0) {
        serviceDoor(face, [0.16, 0.11, 0.84, 0.91], skin, servicePanels, seams, hardware,
          ventSlots([0.17, 0.16, 0.83, 0.42], 6))
      } else if ((side === 2 || side === 6) && level === 2) {
        cutSlots(face, ventSlots([0.22, 0.55, 0.78, 0.80], 5), skin, seams)
      } else {
        skin.face(face)
      }
    }
  }
  const rear = cabinetWall(base, crown, 4)
  const rearOpening: PanelRect = [0.067, 0.14, 0.933, 0.93]
  const inlet: PanelRect = [0.285, 0.037, 0.715, 0.105]
  serviceDoor(rear, rearOpening, skin, servicePanels, seams, hardware,
    [...ventSlots([0.12, 0.13, 0.88, 0.25], 6), ...ventSlots([0.12, 0.71, 0.88, 0.85], 7)], true, [inlet])
  const inletWell = panelPocket(rear, inlet, 0.023, seams)
  seams.face(inletWell)
  hardware.face(panelRegion(inletWell, [0.10, 0.21, 0.37, 0.79], -0.001))
  for (const z of [0.25, 0.61, 0.81]) hardware.face(panelRegion(rear, [0.055, z, 0.085, z + 0.023], -0.0015))
  for (let i = 0; i < lowSections.length - 1; i++) {
    for (const side of [1, 3]) lowSkin.face(cabinetWall(lowSections[i]!, lowSections[i + 1]!, side))
  }
  lowSkin.face(cabinetWall(lowSections[0]!, lowSections.at(-1)!, 2))

  const top = cabinetCap(crown, true)
  const topOutline = [0, 1, 2, 3, 4, 5, 6, 7].map(i =>
    new THREE.Vector2((crown[i]!.x + 0.36) / 0.72, (crown[i]!.y + 0.14) / 0.44))
  const exhaust = ventSlots([0.16, 0.49, 0.84, 0.88], 6)
  skin.face(top, exhaust, topOutline)
  for (const slot of exhaust) seams.face(panelPocket(top, slot, 0.012, seams))
  for (const x of [0.12, 0.88]) for (const y of [0.11, 0.88]) fastener(top, x, y, hardware, seams)
  lowSkin.face(cabinetCap(lowSections.at(-1)!, true))

  // Fold the floor plinth as one shell, including its underside fixing recess.
  const foot = cabinetCorners([0, -0.31, 0.31, 0.37], edge)
  const footShoulder = cabinetCorners([0.094, -0.31, 0.31, 0.37], edge)
  const plinth = new PanelMesh(), lowPlinth = new PanelMesh()
  for (let i = 0; i < 8; i++) {
    plinth.face(cabinetWall(foot, footShoulder, i))
    plinth.face(cabinetWall(footShoulder, base, i))
  }
  const bottom = cabinetCap(foot, false)
  const bottomOutline = foot.slice().reverse().map(p => new THREE.Vector2((0.37 - p.x) / 0.74, (p.y + 0.31) / 0.62))
  const fixingWell: PanelRect = [0.20, 0.25, 0.80, 0.75]
  plinth.face(bottom, [fixingWell], bottomOutline)
  const fixingBack = panelPocket(bottom, fixingWell, 0.013, seams)
  seams.face(fixingBack)
  for (const x of [0.10, 0.90]) for (const y of [0.15, 0.85]) fastener(fixingBack, x, y, hardware, seams)
  lowPlinth.face(bottom)
  const lowFoot = cabinetCorners([0, -0.31, 0.31, 0.37], 0)
  for (let i = 0; i < 4; i++) lowPlinth.face(cabinetWall(lowFoot, lowSections[0]!, i))

  const trim = new PanelMesh()
  const trimFace = panelRegion(lower, [0.022, 0.034, 0.978, 0.111], -0.0008)
  trim.face(trimFace)

  setModelDetail(skin.mesh(g, shellMat, 'tvm-shell'), lowSkin.geometry())
  setModelDetail(plinth.mesh(g, plinthMat, 'tvm-plinth'), lowPlinth.geometry())
  setModelDetail(doorPanel.mesh(g, shellMat, 'tvm-front-door'), lowDoor.geometry())
  omitModelDetail(servicePanels.mesh(g, shellMat, 'tvm-service-covers'))
  omitModelDetail(seams.mesh(g, mats.black, 'tvm-vent-and-hatch-recesses'))
  omitModelDetail(hardware.mesh(g, mats.steel, 'tvm-fasteners-and-hinges'))
  setModelDetail(frontReturns.mesh(g, mats.black, 'tvm-front-recesses'), lowFrontReturns.geometry())
  trim.mesh(g, lowerTrimMat, 'tvm-lower-trim')
  hopperRim.mesh(g, hopperMat, 'tvm-collection')
  trayMesh.mesh(g, mats.steel, 'tvm-collection-tray')
  consoleRim.mesh(g, consoleRimMat, 'tvm-console-rim')
  consoleFace.mesh(g, consoleMat, 'tvm-console')
  screenBezel.mesh(g, screenBezelMat, 'tvm-screen-bezel')
  screen.mesh(g, mats.screen, 'tvm-screen')
  setModelDetail(paymentFace.mesh(g, mats.darkSteel, 'tvm-payment'), lowPayment.geometry())
  omitModelDetail(slotFrame.mesh(g, mats.steel, 'tvm-payment-slot'))
  const scannerGlass = ownedMaterial(ctx, new THREE.MeshStandardMaterial({
    name: 'tvmScannerGlass', color: 0x345961, roughness: 0.21, metalness: 0.17,
  }))
  omitModelDetail(scanner.mesh(g, scannerGlass, 'tvm-qr-window'))
  omitModelDetail(status.mesh(g, mats.white, 'tvm-payment-indicator'))
  instructionsFace.mesh(g, instructionsMat, 'tvm-instructions')
  omitModelDetail(instructionLabels.mesh(g, mats.white, 'tvm-instruction-labels'))
  omitModelDetail(instructionDots.mesh(g, stepDotMat, 'tvm-step-dots'))
  band.mesh(g, upperBandMat, 'tvm-upper-band')

  const marqueeMat = ownedMaterial(
    ctx,
    new THREE.MeshBasicMaterial({ name: 'tvmMarquee', map: canvasTexture(256, 64, (c) => c.drawImage(cityMarqueeCanvas(pal), 0, 0)) }),
  )
  marqueeFace.mesh(g, marqueeMat, 'tvmMarquee').renderOrder = 1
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
