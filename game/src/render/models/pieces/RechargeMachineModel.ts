import * as THREE from 'three'
import { applyCommonStainless } from '../../commonMaterials.ts'
import { RECHARGE_KIOSK, WALL_RECHARGE } from '../../../sim/ticketMachines.ts'
import type { Module } from '../../../sim/types.ts'
import { isHighDetail, isLowDetail } from '../tierGeometry.ts'
import { canvasTexture, ownedMaterial, placeLocal, placeLocalAtEdge } from '../PieceBuilder.ts'
import type { ModuleContext } from '../PieceBuilder.ts'
import {
  cabinetCap as cap, cabinetCorners as corners, cabinetWall as wallOf, cutSlots, fastener,
  PanelMesh, panelPocket as pocket, panelRegion as region, serviceDoor, ventSlots as vents,
  type CabinetSection as Section, type PanelFace as Face, type PanelRect as Rect,
} from './CabinetPanels.ts'

function display(ctx: ModuleContext, wall: boolean): THREE.Material {
  const width = wall ? 384 : 256
  const height = wall ? 256 : 384
  const map = canvasTexture(width, height, (g) => {
    const gradient = g.createLinearGradient(0, 0, 0, height)
    gradient.addColorStop(0, wall ? '#2442a6' : '#147aa8')
    gradient.addColorStop(1, '#72dcf2')
    g.fillStyle = gradient
    g.fillRect(0, 0, width, height)

    g.fillStyle = '#f2fbff'
    g.textAlign = 'center'
    g.font = 'bold 34px "Microsoft YaHei", sans-serif'
    g.fillText('交通卡充值', width / 2, 54)
    g.font = 'bold 15px sans-serif'
    g.fillText('TRANSIT CARD TOP-UP', width / 2, 79)

    const labels = ['充值', '余额查询', '交易记录', '帮助']
    const colors = wall ? ['#8c4dc2', '#128dbc', '#dc8739', '#6456bd'] : ['#16759a', '#16759a', '#16759a', '#16759a']
    const buttonWidth = (width - 66) / 2
    labels.forEach((label, i) => {
      const x = 27 + (i % 2) * (buttonWidth + 12)
      const y = 104 + Math.floor(i / 2) * (wall ? 45 : 61)
      g.fillStyle = colors[i]!
      g.beginPath()
      g.roundRect(x, y, buttonWidth, wall ? 38 : 50, 5)
      g.fill()
      g.fillStyle = '#ffffff'
      g.font = 'bold 17px "Microsoft YaHei", sans-serif'
      g.fillText(label, x + buttonWidth / 2, y + (wall ? 25 : 31))
    })
    if (!wall) {
      g.fillStyle = '#e9f9ff'
      g.fillRect(27, 247, width - 54, 76)
      g.strokeStyle = '#16759a'
      g.lineWidth = 3
      g.strokeRect(109, 260, 38, 23)
      g.fillStyle = '#07577a'
      g.font = 'bold 15px "Microsoft YaHei", sans-serif'
      g.fillText('请将卡片放在感应区', width / 2, 308)
    }
    g.fillStyle = '#143a55'
    g.fillRect(0, height - 27, width, 27)
    g.fillStyle = '#f2fbff'
    g.font = '12px "Microsoft YaHei", sans-serif'
    g.fillText('SELF SERVICE   •   自助服务', width / 2, height - 9)
  })
  return ownedMaterial(ctx, new THREE.MeshBasicMaterial({ name: 'rechargeDisplay', map }))
}

function readerFace(ctx: ModuleContext): THREE.Material {
  const map = canvasTexture(128, 80, (g) => {
    g.fillStyle = '#1c303b'
    g.fillRect(0, 0, 128, 80)
    g.strokeStyle = '#a4e9de'
    g.lineWidth = 3
    g.strokeRect(8, 8, 112, 64)
    g.strokeRect(54, 29, 20, 14)
    for (const radius of [16, 24]) {
      for (const yaw of [0, Math.PI]) {
        g.beginPath()
        g.arc(64, 36, radius, yaw - 0.48, yaw + 0.48)
        g.stroke()
      }
    }
    g.fillStyle = '#a4e9de'
    g.font = '11px sans-serif'
    g.textAlign = 'center'
    g.fillText('TAP CARD', 64, 61)
  })
  return ownedMaterial(ctx, new THREE.MeshBasicMaterial({ name: 'rechargeReader', map }))
}

const EDGE = 0.005

function decal(parent: THREE.Group, face: Face, material: THREE.Material, name: string): void {
  const surface = new PanelMesh()
  surface.face(face)
  surface.mesh(parent, material, name)
}

export function buildRechargeMachine(ctx: ModuleContext, mod: Extract<Module, { type: 'tvm' }>): THREE.Group {
  const high = isHighDetail()
  const low = isLowDetail()
  const wall = mod.cfg.variant === 'recharge-wall'
  const root = new THREE.Group()
  const cabinet = new THREE.Group()
  root.add(cabinet)
  const material = (name: string, color: string, roughness: number, metalness: number) =>
    ownedMaterial(ctx, new THREE.MeshStandardMaterial({ name, color, roughness, metalness }))

  const halfDepth = wall ? WALL_RECHARGE.depth / 2 : RECHARGE_KIOSK.depth / 2
  const base = wall ? WALL_RECHARGE.bottom : 0
  const top = wall ? WALL_RECHARGE.top : RECHARGE_KIOSK.top
  const w = wall ? WALL_RECHARGE.width / 2 : 0.35
  // A single rear plane tapers from the foot to the crown, including the height
  // where the front folds through the payment console.
  const rear = (z: number) => THREE.MathUtils.lerp(halfDepth, 0.187, (z - 0.013) / (top - EDGE - 0.013))
  const sections: Section[] = wall
    ? [[base, -0.119, halfDepth, w - EDGE], [base + EDGE, -halfDepth, halfDepth, w],
      [1.185, -halfDepth, halfDepth, w], [top - EDGE, -halfDepth, halfDepth, w],
      [top, -0.119, halfDepth, w - EDGE]]
    : [[base, -0.267, 0.267, w - 0.009], [0.013, -halfDepth, halfDepth, w],
      [0.848, -halfDepth, rear(0.848), w], [1.03, -0.09, rear(1.03), w],
      [top - EDGE, -0.055, 0.187, w], [top, -0.049, 0.181, w - EDGE]]

  const surround: Rect = wall ? [0.035, 0.035, 0.965, 0.965] : [0.024, 0.035, 0.976, 0.97]
  const glass: Rect = wall ? [0.064, 0.143, 0.936, 0.869] : [0.087, 0.07, 0.913, 0.937]

  if (low) {
    const simplified = new PanelMesh()
    const lowRings = sections.filter((_, i) => i !== 1).map(section => corners(section, 0))
    simplified.face(cap(lowRings[0]!, false))
    simplified.face(cap(lowRings.at(-1)!, true))
    const displayBand = lowRings.length - 3
    let fasciaLow: Face | undefined
    for (let band = 0; band < lowRings.length - 1; band++) {
      for (let side = 0; side < 4; side++) {
        const face = wallOf(lowRings[band]!, lowRings[band + 1]!, side)
        const isDisplay = side === 0 && band === displayBand
        simplified.face(face, isDisplay ? [surround] : [])
        if (isDisplay) {
          const bezel = region(face, surround, 0.003)
          const screen = region(bezel, glass, 0.003)
          decal(cabinet, screen, display(ctx, wall), 'recharge-touchscreen')
          fasciaLow = bezel
        }
      }
    }
    simplified.mesh(cabinet, applyCommonStainless(material('rechargeSilver', '#a1a9ae', 0.53, 0.18), 'satinSheet'), 'folded-cabinet-shell')
    if (fasciaLow) {
      const bezels = new PanelMesh()
      bezels.face(fasciaLow, [glass])
      bezels.mesh(cabinet, material('rechargeControls', '#22292e', 0.34, 0.16), 'display-and-payment-fascia')
    }
    if (wall) {
      cabinet.position.y = -0.5 + halfDepth
      cabinet.rotation.z = Math.PI
      return placeLocal(root, mod)
    }
    return placeLocalAtEdge(root, mod, RECHARGE_KIOSK.depth, ctx.data?.modules)
  }

  const skin = new PanelMesh(), covers = new PanelMesh(), returns = new PanelMesh()
  const controls = new PanelMesh(), metalwork = new PanelMesh(), scanner = new PanelMesh()
  const rings = sections.map(section => corners(section, high ? EDGE : 0))
  const capOutline = (face: Face) => {
    const u = EDGE / face[0].distanceTo(face[1])
    const v = EDGE / face[0].distanceTo(face[3])
    return [[u, 0], [1 - u, 0], [1, v], [1, 1 - v], [1 - u, 1], [u, 1], [0, 1 - v], [0, v]]
      .map(([x, y]) => new THREE.Vector2(x, y))
  }
  const topFace = cap(rings.at(-1)!, true)
  const bottomFace = cap(rings[0]!, false)
  if (high) {
    const topSlots = vents([0.19, 0.32, 0.81, 0.80], 7)
    skin.face(topFace, topSlots, capOutline(topFace))
    for (const slot of topSlots) returns.face(pocket(topFace, slot, 0.005, returns))
    const feedthrough: Rect = [0.42, 0.20, 0.58, 0.33]
    skin.face(bottomFace, [feedthrough], capOutline(bottomFace))
    const cableWell = pocket(bottomFace, feedthrough, 0.012, returns)
    returns.face(cableWell)
    for (const x of [0.17, 0.83]) fastener(cableWell, x, 0.5, metalwork, returns)
  } else {
    skin.face(topFace)
    skin.face(bottomFace)
  }

  const sideCount = high ? 8 : 4
  for (let band = 0; band < rings.length - 1; band++) {
    for (let side = 0; side < sideCount; side++) {
      const face = wallOf(rings[band]!, rings[band + 1]!, side)
      if (band === (wall ? 2 : 3) && side === 0) {
        skin.face(face, [surround])
        const bezel = pocket(face, surround, 0.003, returns)
        controls.face(bezel, [glass])
        const screen = pocket(bezel, glass, 0.003, returns)
        decal(cabinet, screen, display(ctx, wall), 'recharge-touchscreen')
      } else if (band === (wall ? 1 : 2) && side === 0) {
        const console: Rect = [0.037, 0.10, 0.963, 0.90]
        const left: Rect = [0.064, 0.16, 0.435, 0.81]
        const right: Rect = [0.565, 0.16, 0.936, 0.81]
        skin.face(face, [console])
        const deck = pocket(face, console, 0.003, returns)
        controls.face(deck, [left, right])
        const reader = pocket(deck, wall ? right : left, 0.009, returns)
        decal(cabinet, reader, readerFace(ctx), 'contactless-reader')
        const other = pocket(deck, wall ? left : right, 0.010, returns)
        if (wall) {
          if (high) cutSlots(other, [[0.12, 0.39, 0.88, 0.58]], covers, returns)
          else covers.face(other)
        } else {
          controls.face(other, [[0.13, 0.13, 0.87, 0.87]])
          scanner.face(pocket(other, [0.13, 0.13, 0.87, 0.87], 0.002, returns))
          if (high) returns.face(region(other, [0.46, 0.44, 0.54, 0.56], 0.0014))
        }
      } else if (high && !wall && band === 1 && side === 0) {
        serviceDoor(face, [0.045, 0.075, 0.955, 0.905], skin, covers, returns, metalwork,
          [[0.18, 0.868, 0.82, 0.892]], true)
      } else if (high && band === 1 && side === 4) {
        serviceDoor(face, [0.05, 0.095, 0.95, 0.91], skin, covers, returns, metalwork,
          vents([0.17, 0.16, 0.72, 0.35], 6), !wall)
      } else if (high && band === (wall ? 2 : 3) && side === 4) {
        serviceDoor(face, [0.06, 0.074, 0.94, 0.92], skin, covers, returns, metalwork,
          vents([0.20, 0.70, 0.80, 0.855], 6), !wall)
      } else if (high && band === 1 && (side === 2 || side === 6)) {
        serviceDoor(face, [0.115, 0.14, 0.885, wall ? 0.80 : 0.57], skin, covers, returns, metalwork,
          vents([0.22, 0.20, 0.78, 0.73], wall ? 6 : 8))
      } else if (high && band === (wall ? 2 : 3) && (side === 2 || side === 6)) {
        cutSlots(face, vents([0.25, 0.78, 0.75, 0.91], 5), skin, returns)
      } else {
        skin.face(face)
      }
    }
  }

  skin.mesh(cabinet, applyCommonStainless(material('rechargeSilver', '#a1a9ae', 0.53, 0.18), 'satinSheet'), 'folded-cabinet-shell')
  if (high || wall) covers.mesh(cabinet, material('rechargeCovers', '#90999f', 0.55, 0.17), 'inset-service-panels')
  returns.mesh(cabinet, material('rechargeSeams', '#333a40', 0.64, 0.12), 'folded-returns-and-vent-backs')
  if (high) metalwork.mesh(cabinet, applyCommonStainless(material('rechargeHardware', '#bcc5c8', 0.43, 0.34), 'satinSheet'), 'fasteners-and-payment-hardware')
  if (!wall) scanner.mesh(cabinet, material('rechargeScanner', '#619199', 0.24, 0.14), 'qr-scanner-glass')
  controls.mesh(cabinet, material('rechargeControls', '#22292e', 0.34, 0.16), 'display-and-payment-fascia')
  if (wall) {
    cabinet.position.y = -0.5 + halfDepth
    cabinet.rotation.z = Math.PI
    return placeLocal(root, mod)
  }
  return placeLocalAtEdge(root, mod, RECHARGE_KIOSK.depth, ctx.data?.modules)
}
