import * as THREE from 'three'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import { RECHARGE_KIOSK, WALL_RECHARGE } from '../../../sim/ticketMachines.ts'
import type { Module } from '../../../sim/types.ts'
import { boxModelDetail, omitModelDetail } from '../../modelDetail.ts'
import { canvasTexture, ownedMaterial, placeLocal, placeLocalAtEdge, plate } from '../PieceBuilder.ts'
import type { ModuleContext } from '../PieceBuilder.ts'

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
    g.font = '12px sans-serif'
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

export function buildRechargeMachine(ctx: ModuleContext, mod: Extract<Module, { type: 'tvm' }>): THREE.Group {
  const wall = mod.cfg.variant === 'recharge-wall'
  const root = new THREE.Group()
  const cabinet = new THREE.Group()
  root.add(cabinet)
  const { darkSteel, black } = ctx.mats
  const silver = ownedMaterial(ctx, new THREE.MeshStandardMaterial({ name: 'rechargeSilver', color: '#a1abb2', roughness: 0.38, metalness: 0.24 }))
  const teal = ownedMaterial(ctx, new THREE.MeshStandardMaterial({ name: 'rechargeTeal', color: '#4ba799', roughness: 0.45 }))
  const tray = (name: string, material: THREE.Material, x: number, y: number, z: number,
    width: number, depth: number, height: number, radius: number, keep = false): void => {
    const mesh = new THREE.Mesh(new RoundedBoxGeometry(width, depth, height, 2, radius), material)
    mesh.name = name
    mesh.position.set(x, y, z)
    cabinet.add(mesh)
    if (keep) boxModelDetail(mesh)
    else omitModelDetail(mesh)
  }

  if (wall) {
    const { width, depth, bottom, top } = WALL_RECHARGE
    // The case is built facing local −y and then turned against the wall at −y.
    cabinet.position.y = -0.5 + depth / 2
    cabinet.rotation.z = Math.PI
    tray('mounting-plate', darkSteel, 0, 0.103, (top + bottom) / 2, 0.62, 0.044, top - bottom - 0.06, 0.012)
    tray('wall-cabinet', silver, 0, 0, (top + bottom) / 2, width, 0.209, top - bottom, 0.019, true)
    tray('screen-bezel', black, 0, -0.108, 1.434, 0.63, 0.024, 0.486, 0.018, true)
    plate(cabinet, display(ctx, wall), 0.544, 0.363, 0, -0.122, 1.448, 0).name = 'recharge-touchscreen'
    tray('reader-recess', darkSteel, 0.123, -0.106, 0.948, 0.262, 0.029, 0.179, 0.012)
    omitModelDetail(plate(cabinet, readerFace(ctx), 0.198, 0.124, 0.123, -0.123, 0.948, 0))
    tray('receipt-recess', darkSteel, -0.16, -0.106, 0.948, 0.206, 0.029, 0.17, 0.012)
    tray('receipt-slot', black, -0.16, -0.122, 0.94, 0.155, 0.006, 0.025, 0.002)
    return placeLocal(root, mod)
  }

  const trim = ownedMaterial(ctx, new THREE.MeshStandardMaterial({ name: 'rechargeTrim', color: '#c2cbd0', roughness: 0.31, metalness: 0.4 }))
  tray('plinth', darkSteel, 0, 0, 0.032, 0.68, 0.54, 0.064, 0.016, true)
  tray('pedestal', silver, 0, 0, 0.467, 0.7, RECHARGE_KIOSK.depth, 0.866, 0.042, true)
  tray('receipt-trim', trim, 0, -0.272, 0.745, 0.638, 0.028, 0.104, 0.013)
  tray('receipt-slot', black, 0.159, -0.289, 0.74, 0.204, 0.01, 0.016, 0.003)
  tray('payment-console', black, 0, -0.032, 0.923, 0.708, 0.504, 0.108, 0.03, true)
  const card = plate(cabinet, readerFace(ctx), 0.228, 0.142, -0.175, -0.145, 0.979, 0, Math.PI / 2)
  omitModelDetail(card)
  tray('scanner-rim', darkSteel, 0.173, -0.156, 0.978, 0.181, 0.119, 0.022, 0.009)
  tray('qr-scanner', teal, 0.173, -0.156, 0.99, 0.132, 0.077, 0.008, 0.003)
  tray('screen-neck', silver, 0, 0.095, 1.03, 0.68, 0.351, 0.223, 0.026, true)
  tray('screen-housing', silver, 0, 0.083, 1.527, 0.698, 0.294, RECHARGE_KIOSK.top - 1.034, 0.056, true)
  tray('screen-bezel', black, 0, -0.074, 1.529, 0.678, 0.04, 0.96, 0.038, true)
  tray('screen-accent', teal, 0, -0.095, 1.53, 0.549, 0.01, 0.829, 0.005)
  plate(cabinet, display(ctx, wall), 0.528, 0.792, 0, -0.101, 1.532, 0).name = 'recharge-touchscreen'
  return placeLocalAtEdge(root, mod, RECHARGE_KIOSK.depth, ctx.data?.modules)
}
