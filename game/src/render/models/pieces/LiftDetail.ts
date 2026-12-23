// Elevator (电梯) detail kit: the printed sticker/LED atlas, small fixture helpers
// and the per-frame rig animation (counterweight, ropes, traction sheave, hall
// lanterns and floor displays). `LiftModel.ts` builds with it; `LiftSystem`
// drives `animateLift` from the interpolated sim cabin height.

import * as THREE from 'three'
import { applyCommonStainless } from '../../commonMaterials.ts'
import { ownedMaterial } from '../PieceBuilder.ts'
import type { ModuleContext } from '../PieceBuilder.ts'

/* ------------------------------------------------------------------ atlas */

/** One rectangle of the shared 1024² lift atlas, in canvas pixels. */
export interface AtlasCell { x: number; y: number; w: number; h: number }

/** Logical layout grid of the shared lift atlas (2048² canvas painted at 2× scale). */
export const LIFT_ATLAS_LOGICAL = 1024
export const LIFT_ATLAS_SIZE = 2048
const ATLAS = LIFT_ATLAS_LOGICAL
const CJK = '"Microsoft YaHei", "Noto Sans SC", "PingFang SC", "SimHei", sans-serif'
const SANS = '"Arial", "Helvetica Neue", "Microsoft YaHei", sans-serif'

/** Floor labels the displays and button caps can print, lowest first. */
const LABELS = ['B9', 'B8', 'B7', 'B6', 'B5', 'B4', 'B3', 'B2', 'B1', '1', '2', '3', '4', '5', '6', '7', '8', '9', '10', '11', '12', '-']
const labelIndex = (label: string): number => {
  const i = LABELS.indexOf(label)
  return i >= 0 ? i : LABELS.length - 1
}
const cellAt = (i: number, y0: number): AtlasCell => ({ x: (i % 16) * 64, y: y0 + Math.floor(i / 16) * 64, w: 64, h: 64 })

/** Orange-on-black LED digits (hall and car position indicators). */
export const ledCell = (label: string): AtlasCell => cellAt(labelIndex(label), 0)
/** Black-on-satin square floor plates (landing header number). */
export const plateCell = (label: string): AtlasCell => cellAt(labelIndex(label), 128)
/** Round brushed stainless push-button faces (car floor keys). */
export const buttonCell = (label: string): AtlasCell => cellAt(labelIndex(label), 768)

export const LIFT_CELLS = {
  arrowUp: { x: 0, y: 256, w: 64, h: 64 },
  arrowDown: { x: 64, y: 256, w: 64, h: 64 },
  doorOpen: { x: 128, y: 256, w: 64, h: 64 },
  doorClose: { x: 192, y: 256, w: 64, h: 64 },
  bell: { x: 256, y: 256, w: 64, h: 64 },
  callUp: { x: 320, y: 256, w: 64, h: 64 },
  callDown: { x: 384, y: 256, w: 64, h: 64 },
  doorWarning: { x: 0, y: 320, w: 384, h: 128 },
  capacity: { x: 0, y: 448, w: 384, h: 128 },
  fireBox: { x: 0, y: 576, w: 192, h: 128 },
  notice: { x: 384, y: 320, w: 256, h: 320 },
  accessible: { x: 640, y: 320, w: 192, h: 256 },
  noFire: { x: 832, y: 320, w: 192, h: 256 },
  handSticker: { x: 640, y: 576, w: 128, h: 128 },
  inspection: { x: 768, y: 576, w: 256, h: 128 },
  cautionBand: { x: 0, y: 704, w: 1024, h: 64 },
} satisfies Record<string, AtlasCell>

/**
 * Lift floor names: storeys at or above grade count up from 1, storeys below it
 * count down from B1, among the levels the shaft actually serves.
 */
export function liftFloorLabels(levels: readonly number[]): string[] {
  const sorted = [...levels].sort((a, b) => a - b)
  return levels.map((z) => {
    if (z >= 0) return String(sorted.filter((l) => l >= 0 && l <= z).length)
    return `B${sorted.filter((l) => l < 0 && l >= z).length}`
  })
}

function wheelchair(g: CanvasRenderingContext2D, cx: number, cy: number, s: number, colour: string): void {
  g.save()
  g.strokeStyle = colour
  g.fillStyle = colour
  g.lineWidth = s * 0.09
  g.lineCap = 'round'
  g.lineJoin = 'round'
  g.beginPath()
  g.arc(cx - s * 0.02, cy - s * 0.38, s * 0.09, 0, Math.PI * 2)
  g.fill()
  g.beginPath()
  g.moveTo(cx - s * 0.06, cy - s * 0.22)
  g.lineTo(cx - s * 0.06, cy + s * 0.04)
  g.lineTo(cx + s * 0.24, cy + s * 0.04)
  g.lineTo(cx + s * 0.34, cy + s * 0.34)
  g.moveTo(cx - s * 0.06, cy - s * 0.1)
  g.lineTo(cx + s * 0.16, cy - s * 0.1)
  g.stroke()
  g.beginPath()
  g.arc(cx - s * 0.06, cy + s * 0.2, s * 0.24, -0.35 * Math.PI, 1.15 * Math.PI)
  g.stroke()
  g.restore()
}

function arrow(g: CanvasRenderingContext2D, x: number, y: number, s: number, up: boolean, colour: string): void {
  g.save()
  g.fillStyle = colour
  g.translate(x + s / 2, y + s / 2)
  if (!up) g.rotate(Math.PI)
  g.beginPath()
  g.moveTo(0, -s * 0.36)
  g.lineTo(s * 0.32, s * 0.02)
  g.lineTo(s * 0.12, s * 0.02)
  g.lineTo(s * 0.12, s * 0.36)
  g.lineTo(-s * 0.12, s * 0.36)
  g.lineTo(-s * 0.12, s * 0.02)
  g.lineTo(-s * 0.32, s * 0.02)
  g.closePath()
  g.fill()
  g.restore()
}

function prohibition(g: CanvasRenderingContext2D, cx: number, cy: number, r: number, draw: () => void): void {
  g.save()
  g.fillStyle = '#ffffff'
  g.beginPath(); g.arc(cx, cy, r, 0, Math.PI * 2); g.fill()
  draw()
  g.strokeStyle = '#d6201c'
  g.lineWidth = r * 0.2
  g.beginPath(); g.arc(cx, cy, r * 0.9, 0, Math.PI * 2); g.stroke()
  g.beginPath(); g.moveTo(cx - r * 0.64, cy - r * 0.64); g.lineTo(cx + r * 0.64, cy + r * 0.64); g.stroke()
  g.restore()
}

function warningTriangle(g: CanvasRenderingContext2D, cx: number, cy: number, s: number): void {
  g.save()
  g.fillStyle = '#f5c400'
  g.strokeStyle = '#111111'
  g.lineWidth = s * 0.07
  g.lineJoin = 'round'
  g.beginPath()
  g.moveTo(cx, cy - s * 0.5)
  g.lineTo(cx + s * 0.56, cy + s * 0.44)
  g.lineTo(cx - s * 0.56, cy + s * 0.44)
  g.closePath()
  g.fill(); g.stroke()
  g.fillStyle = '#111111'
  g.font = `bold ${Math.round(s * 0.62)}px ${SANS}`
  g.textAlign = 'center'
  g.textBaseline = 'middle'
  g.fillText('!', cx, cy + s * 0.08)
  g.restore()
}

function hand(g: CanvasRenderingContext2D, cx: number, cy: number, s: number): void {
  g.save()
  g.fillStyle = '#1b1b1b'
  // Rounded palm
  const pw = s * 0.42
  const ph = s * 0.34
  const px = cx - pw / 2
  const py = cy - s * 0.02
  const pr = s * 0.09
  g.beginPath()
  g.moveTo(px + pr, py)
  g.lineTo(px + pw - pr, py)
  g.quadraticCurveTo(px + pw, py, px + pw, py + pr)
  g.lineTo(px + pw, py + ph - pr)
  g.quadraticCurveTo(px + pw, py + ph, px + pw - pr, py + ph)
  g.lineTo(px + pr, py + ph)
  g.quadraticCurveTo(px, py + ph, px, py + ph - pr)
  g.lineTo(px, py + pr)
  g.quadraticCurveTo(px, py, px + pr, py)
  g.closePath()
  g.fill()
  // Four rounded fingers with natural lengths
  const fingerH = [0.30, 0.36, 0.34, 0.27]
  g.lineCap = 'round'
  g.strokeStyle = '#1b1b1b'
  g.lineWidth = s * 0.082
  for (let i = 0; i < 4; i++) {
    const fx = cx - s * 0.165 + i * s * 0.11
    g.beginPath()
    g.moveTo(fx, cy + s * 0.02)
    g.lineTo(fx, cy - s * fingerH[i])
    g.stroke()
  }
  // Thumb angled outward
  g.lineWidth = s * 0.088
  g.beginPath()
  g.moveTo(cx - s * 0.18, cy + s * 0.16)
  g.lineTo(cx - s * 0.33, cy - s * 0.04)
  g.stroke()
  g.restore()
}

/** Draw a round brushed-metal button cap background (no square border). */
function roundButtonFace(g: CanvasRenderingContext2D, cell: AtlasCell, yellow = false): void {
  const cx = cell.x + cell.w / 2
  const cy = cell.y + cell.h / 2
  const r = Math.min(cell.w, cell.h) / 2
  g.save()
  // Bleed fill slightly beyond the circle so mipmap sampling near the disc rim stays clean.
  g.fillStyle = yellow ? '#eab800' : '#bcc2c8'
  g.fillRect(cell.x, cell.y, cell.w, cell.h)
  const grad = g.createRadialGradient(cx - r * 0.22, cy - r * 0.25, r * 0.08, cx, cy, r)
  if (yellow) {
    grad?.addColorStop(0, '#ffe047')
    grad?.addColorStop(0.75, '#f2c200')
    grad?.addColorStop(1, '#d4a300')
  } else {
    grad?.addColorStop(0, '#eef1f4')
    grad?.addColorStop(0.72, '#cfd4da')
    grad?.addColorStop(1, '#aeb5bd')
  }
  g.fillStyle = grad ?? (yellow ? '#f2c200' : '#cfd4da')
  g.beginPath()
  g.arc(cx, cy, r - 0.5, 0, Math.PI * 2)
  g.fill()
  // Crisp concentric inner bevel ring for round tactile button feel.
  g.strokeStyle = yellow ? 'rgba(92, 66, 0, 0.42)' : 'rgba(62, 68, 76, 0.35)'
  g.lineWidth = 2.2
  g.beginPath()
  g.arc(cx, cy, r - 4.5, 0, Math.PI * 2)
  g.stroke()
  g.restore()
}

/** Paint the entire shared elevator atlas onto `g` (logical 1024×1024 space). */
export function drawLiftAtlas(g: CanvasRenderingContext2D): void {
  g.textAlign = 'center'
  g.textBaseline = 'middle'
  // LED floor digits, square landing header floor plates, and round push-button caps.
  LABELS.forEach((label) => {
    const led = ledCell(label)
    g.fillStyle = '#0d0907'
    g.fillRect(led.x, led.y, 64, 64)
    g.save()
    g.shadowColor = 'rgba(255, 96, 24, 0.9)'
    g.shadowBlur = 6
    g.fillStyle = '#ff6a1c'
    g.font = `bold ${label.length > 1 ? 34 : 46}px ${SANS}`
    g.fillText(label, led.x + 32, led.y + 34)
    g.restore()

    const plate = plateCell(label)
    g.fillStyle = '#d7dbdf'
    g.fillRect(plate.x, plate.y, 64, 64)
    g.strokeStyle = '#8f969d'
    g.lineWidth = 3
    g.strokeRect(plate.x + 2, plate.y + 2, 60, 60)
    g.fillStyle = '#16181b'
    g.font = `bold ${label.length > 1 ? 30 : 42}px ${SANS}`
    g.fillText(label, plate.x + 32, plate.y + 34)

    const btn = buttonCell(label)
    roundButtonFace(g, btn, false)
    g.fillStyle = '#16181b'
    g.font = `bold ${label.length > 1 ? 26 : 36}px ${SANS}`
    g.fillText(label, btn.x + 32, btn.y + 34)
  })
  const c = LIFT_CELLS
  // Lit direction arrows on the LED black.
  for (const [cell, up] of [[c.arrowUp, true], [c.arrowDown, false]] as const) {
    g.fillStyle = '#0d0907'
    g.fillRect(cell.x, cell.y, cell.w, cell.h)
    g.save()
    g.shadowColor = 'rgba(255, 96, 24, 0.9)'
    g.shadowBlur = 6
    arrow(g, cell.x + 6, cell.y + 6, 52, up, '#ff6a1c')
    g.restore()
  }
  // Engraved hall-call arrows on round brushed caps.
  for (const [cell, up] of [[c.callUp, true], [c.callDown, false]] as const) {
    roundButtonFace(g, cell, false)
    arrow(g, cell.x + 13, cell.y + 13, 38, up, '#1c1f23')
  }
  // Door open ◀|▶ and close ▶|◀ on round brushed caps.
  for (const [cell, open] of [[c.doorOpen, true], [c.doorClose, false]] as const) {
    roundButtonFace(g, cell, false)
    g.fillStyle = '#1c1f23'
    g.fillRect(cell.x + 30.2, cell.y + 16, 3.6, 32)
    for (const dir of [-1, 1]) {
      const tip = open ? cell.x + 32 + dir * 21 : cell.x + 32 + dir * 6
      const base = open ? cell.x + 32 + dir * 8 : cell.x + 32 + dir * 21
      g.beginPath()
      g.moveTo(tip, cell.y + 32)
      g.lineTo(base, cell.y + 21)
      g.lineTo(base, cell.y + 43)
      g.closePath()
      g.fill()
    }
  }
  // Round yellow alarm bell button cap.
  roundButtonFace(g, c.bell, true)
  g.fillStyle = '#1c1f23'
  g.beginPath()
  g.moveTo(c.bell.x + 16, c.bell.y + 43)
  g.quadraticCurveTo(c.bell.x + 21, c.bell.y + 39, c.bell.x + 21, c.bell.y + 28)
  g.arc(c.bell.x + 32, c.bell.y + 28, 11, Math.PI, 0)
  g.quadraticCurveTo(c.bell.x + 43, c.bell.y + 39, c.bell.x + 48, c.bell.y + 43)
  g.closePath()
  g.fill()
  g.beginPath(); g.arc(c.bell.x + 32, c.bell.y + 15.5, 2.5, 0, Math.PI * 2); g.fill()
  g.beginPath(); g.arc(c.bell.x + 32, c.bell.y + 47.5, 4.2, 0, Math.PI * 2); g.fill()

  // Door-leaf warning strip: 禁止倚靠 / 小心夹手 / 请勿扒门 pictograms on a red-ruled white label.
  const dw = c.doorWarning
  g.fillStyle = '#ffffff'
  g.fillRect(dw.x, dw.y, dw.w, dw.h)
  g.strokeStyle = '#d6201c'
  g.lineWidth = 6
  g.strokeRect(dw.x + 5, dw.y + 5, dw.w - 10, dw.h - 10)
  // 1. Yellow warning triangle
  warningTriangle(g, dw.x + 56, dw.y + 47, 58)
  // 2. Prohibition: hand near closing door gap (小心夹手)
  prohibition(g, dw.x + 148, dw.y + 47, 33, () => {
    g.fillStyle = '#555b62'
    g.fillRect(dw.x + 162, dw.y + 24, 5, 46)
    hand(g, dw.x + 144, dw.y + 49, 44)
  })
  // 3. Prohibition: person leaning against door (禁止倚靠)
  prohibition(g, dw.x + 236, dw.y + 47, 33, () => {
    g.save()
    g.fillStyle = '#1b1b1b'
    g.strokeStyle = '#1b1b1b'
    g.lineCap = 'round'
    // Vertical door panel on the right
    g.fillRect(dw.x + 250, dw.y + 23, 4.5, 48)
    // Leaning person silhouette
    g.beginPath(); g.arc(dw.x + 237, dw.y + 29, 5.5, 0, Math.PI * 2); g.fill()
    g.lineWidth = 6.5
    g.beginPath()
    g.moveTo(dw.x + 236, dw.y + 37)
    g.lineTo(dw.x + 231, dw.y + 53)
    g.stroke()
    g.lineWidth = 4.2
    g.beginPath()
    // Arm propped against door
    g.moveTo(dw.x + 235, dw.y + 40)
    g.lineTo(dw.x + 249, dw.y + 43)
    // Legs braced back
    g.moveTo(dw.x + 231, dw.y + 53)
    g.lineTo(dw.x + 224, dw.y + 68)
    g.moveTo(dw.x + 232, dw.y + 53)
    g.lineTo(dw.x + 235, dw.y + 68)
    g.stroke()
    g.restore()
  })
  // 4. Prohibition: forcing/prying elevator doors open (请勿扒门)
  prohibition(g, dw.x + 324, dw.y + 47, 33, () => {
    g.save()
    g.fillStyle = '#1b1b1b'
    // Two door leaves with narrow gap in the middle
    g.fillRect(dw.x + 306, dw.y + 28, 15, 38)
    g.fillRect(dw.x + 327, dw.y + 28, 15, 38)
    // White outward prying arrows across the doors
    g.fillStyle = '#ffffff'
    g.beginPath()
    g.moveTo(dw.x + 309, dw.y + 47); g.lineTo(dw.x + 317, dw.y + 41); g.lineTo(dw.x + 317, dw.y + 53); g.closePath(); g.fill()
    g.beginPath()
    g.moveTo(dw.x + 339, dw.y + 47); g.lineTo(dw.x + 331, dw.y + 41); g.lineTo(dw.x + 331, dw.y + 53); g.closePath(); g.fill()
    g.restore()
  })
  g.fillStyle = '#d6201c'
  g.font = `bold 21px ${CJK}`
  g.fillText('禁止倚靠  小心夹手  请勿扒门', dw.x + dw.w / 2, dw.y + 96)
  g.fillStyle = '#4a1b1b'
  g.font = `bold 10.5px ${SANS}`
  g.fillText('DO NOT LEAN  ·  WATCH HANDS  ·  DO NOT FORCE DOORS', dw.x + dw.w / 2, dw.y + 113)

  // Rated-load plate.
  const cp = c.capacity
  g.fillStyle = '#e4e7ea'
  g.fillRect(cp.x, cp.y, cp.w, cp.h)
  g.strokeStyle = '#7d848b'
  g.lineWidth = 4
  g.strokeRect(cp.x + 4, cp.y + 4, cp.w - 8, cp.h - 8)
  g.fillStyle = '#8b9299'
  for (const rx of [cp.x + 16, cp.x + cp.w - 16]) for (const ry of [cp.y + 16, cp.y + cp.h - 16]) {
    g.beginPath(); g.arc(rx, ry, 3.5, 0, Math.PI * 2); g.fill()
  }
  g.fillStyle = '#1b1e22'
  g.font = `bold 34px ${CJK}`
  g.fillText('额定载重 1000kg', cp.x + cp.w / 2, cp.y + 44)
  g.font = `bold 22px ${CJK}`
  g.fillText('限乘13人  Capacity 13 persons', cp.x + cp.w / 2, cp.y + 90)

  // Fire-service switch: red/white striped break-glass.
  const fb = c.fireBox
  g.save()
  g.beginPath(); g.rect(fb.x, fb.y, fb.w, fb.h); g.clip()
  g.fillStyle = '#ffffff'
  g.fillRect(fb.x, fb.y, fb.w, fb.h)
  g.fillStyle = '#d6201c'
  for (let i = -6; i < 12; i++) {
    g.beginPath()
    g.moveTo(fb.x + i * 30, fb.y + fb.h)
    g.lineTo(fb.x + i * 30 + 15, fb.y + fb.h)
    g.lineTo(fb.x + i * 30 + 15 + fb.h, fb.y)
    g.lineTo(fb.x + i * 30 + fb.h, fb.y)
    g.closePath()
    g.fill()
  }
  g.fillStyle = '#ffffff'
  g.fillRect(fb.x + 36, fb.y + 24, 120, 80)
  g.strokeStyle = '#d6201c'
  g.lineWidth = 3
  g.strokeRect(fb.x + 38, fb.y + 26, 116, 76)
  g.fillStyle = '#d6201c'
  g.font = `bold 36px ${CJK}`
  g.fillText('消防', fb.x + 96, fb.y + 54)
  g.font = `bold 15px ${SANS}`
  g.fillText('FIRE', fb.x + 96, fb.y + 86)
  g.restore()

  // 温馨提示 / Notice board (green header, white body).
  const nb = c.notice
  g.fillStyle = '#ffffff'
  g.fillRect(nb.x, nb.y, nb.w, nb.h)
  g.strokeStyle = '#d0d5db'
  g.lineWidth = 2
  g.strokeRect(nb.x + 1, nb.y + 1, nb.w - 2, nb.h - 2)
  g.fillStyle = '#2a9d47'
  g.fillRect(nb.x, nb.y, nb.w, 84)
  g.fillRect(nb.x, nb.y + nb.h - 16, nb.w, 16)
  g.fillStyle = '#ffffff'
  g.font = `bold 38px ${CJK}`
  g.fillText('温馨提示', nb.x + nb.w / 2, nb.y + 32)
  g.font = `bold 20px ${SANS}`
  g.fillText('Notice', nb.x + nb.w / 2, nb.y + 66)
  g.fillStyle = '#22262a'
  g.textAlign = 'left'
  const notes: Array<[string, string]> = [
    ['请勿倚靠玻璃及电梯门', 'Do not lean on glass or doors'],
    ['老人儿童及残障人士优先', 'Priority for elderly & disabled'],
    ['火灾时请勿使用电梯', 'Do not use in case of fire'],
    ['本电梯限乘13人', 'Max. capacity 13 persons'],
  ]
  notes.forEach(([zh, en], i) => {
    g.fillStyle = '#1f2328'
    g.font = `bold 19px ${CJK}`
    g.fillText(`· ${zh}`, nb.x + 14, nb.y + 112 + i * 50)
    g.fillStyle = '#57606a'
    g.font = `13px ${SANS}`
    g.fillText(en, nb.x + 28, nb.y + 134 + i * 50)
  })
  g.textAlign = 'center'

  // Accessible lift sticker: blue wheelchair panel over a white caption.
  const ac = c.accessible
  g.fillStyle = '#ffffff'
  g.fillRect(ac.x, ac.y, ac.w, ac.h)
  g.strokeStyle = '#cfd5dc'
  g.lineWidth = 2
  g.strokeRect(ac.x + 1, ac.y + 1, ac.w - 2, ac.h - 2)
  g.fillStyle = '#1d5fb8'
  g.fillRect(ac.x + 10, ac.y + 10, ac.w - 20, ac.w - 20)
  wheelchair(g, ac.x + ac.w / 2, ac.y + ac.w / 2 + 6, 120, '#ffffff')
  g.fillStyle = '#1b1e22'
  g.font = `bold 27px ${CJK}`
  g.fillText('无障碍电梯', ac.x + ac.w / 2, ac.y + 206)
  g.fillStyle = '#2c3138'
  g.font = `bold 13.5px ${SANS}`
  g.fillText('ACCESSIBLE LIFT', ac.x + ac.w / 2, ac.y + 236)

  // 火灾时请勿使用电梯.
  const nf = c.noFire
  g.fillStyle = '#ffffff'
  g.fillRect(nf.x, nf.y, nf.w, nf.h)
  g.strokeStyle = '#d6201c'
  g.lineWidth = 4
  g.strokeRect(nf.x + 4, nf.y + 4, nf.w - 8, nf.h - 8)
  prohibition(g, nf.x + nf.w / 2, nf.y + 86, 62, () => {
    const mx = nf.x + nf.w / 2
    // Elevator doorway silhouette
    g.fillStyle = '#1b1b1b'
    g.fillRect(mx - 34, nf.y + 48, 48, 70)
    g.fillStyle = '#ffffff'
    g.fillRect(mx - 12, nf.y + 53, 4, 60)
    // Stylized multi-tongue flame beside the elevator
    g.fillStyle = '#eb3b16'
    g.beginPath()
    g.moveTo(mx + 24, nf.y + 118)
    g.quadraticCurveTo(mx + 48, nf.y + 102, mx + 40, nf.y + 72)
    g.quadraticCurveTo(mx + 33, nf.y + 84, mx + 29, nf.y + 62)
    g.quadraticCurveTo(mx + 14, nf.y + 82, mx + 12, nf.y + 98)
    g.quadraticCurveTo(mx + 12, nf.y + 114, mx + 24, nf.y + 118)
    g.closePath()
    g.fill()
    g.fillStyle = '#ffae19'
    g.beginPath()
    g.moveTo(mx + 25, nf.y + 115)
    g.quadraticCurveTo(mx + 37, nf.y + 104, mx + 32, nf.y + 84)
    g.quadraticCurveTo(mx + 22, nf.y + 94, mx + 20, nf.y + 105)
    g.quadraticCurveTo(mx + 20, nf.y + 113, mx + 25, nf.y + 115)
    g.closePath()
    g.fill()
  })
  g.fillStyle = '#d6201c'
  g.font = `bold 24px ${CJK}`
  g.fillText('火灾时请勿', nf.x + nf.w / 2, nf.y + 178)
  g.fillText('使用电梯', nf.x + nf.w / 2, nf.y + 208)
  g.font = `bold 12px ${SANS}`
  g.fillText('DO NOT USE IN FIRE', nf.x + nf.w / 2, nf.y + 236)

  // Round yellow 小心夹手 sticker for the car leaves (mapped onto a round disc mesh; full yellow bleed).
  const hs = c.handSticker
  g.fillStyle = '#f5c400'
  g.fillRect(hs.x, hs.y, hs.w, hs.h)
  g.strokeStyle = '#1b1b1b'
  g.lineWidth = 4.5
  g.beginPath(); g.arc(hs.x + 64, hs.y + 64, 57, 0, Math.PI * 2); g.stroke()
  hand(g, hs.x + 64, hs.y + 52, 58)
  g.fillStyle = '#1b1b1b'
  g.font = `bold 18px ${CJK}`
  g.fillText('小心夹手', hs.x + 64, hs.y + 98)

  // Inspection / maintenance plate (特种设备使用标志).
  const ip = c.inspection
  g.fillStyle = '#ffffff'
  g.fillRect(ip.x, ip.y, ip.w, ip.h)
  g.strokeStyle = '#b6bec8'
  g.lineWidth = 3
  g.strokeRect(ip.x + 1.5, ip.y + 1.5, ip.w - 3, ip.h - 3)
  g.fillStyle = '#2364c4'
  g.fillRect(ip.x, ip.y, ip.w, 38)
  g.fillStyle = '#ffffff'
  g.font = `bold 22px ${CJK}`
  g.fillText('电梯使用标志', ip.x + ip.w / 2, ip.y + 20)
  g.fillStyle = '#1d2228'
  g.font = `bold 17px ${CJK}`
  g.fillText('下次检验日期 2027-06', ip.x + ip.w / 2, ip.y + 66)
  g.fillStyle = '#2f363e'
  g.font = `bold 17px ${CJK}`
  g.fillText('维保电话 96333', ip.x + ip.w / 2, ip.y + 98)

  // 小心玻璃 Caution! Glass band.
  const cb = c.cautionBand
  g.fillStyle = '#56b847'
  g.fillRect(cb.x, cb.y, cb.w, cb.h)
  g.fillStyle = '#0f2e12'
  for (let i = 0; i < 3; i++) {
    const cx = cb.x + (i + 0.5) * (cb.w / 3)
    g.font = `bold 31px ${CJK}`
    g.fillText('小心玻璃', cx - 78, cb.y + 33)
    g.font = `bold 22px ${SANS}`
    g.fillText('Caution! Glass', cx + 68, cb.y + 34)
  }
}

let atlasTexture: THREE.CanvasTexture | null = null

/** The shared, lazily printed lift atlas; `null` where no canvas exists. */
export function liftAtlasTexture(): THREE.CanvasTexture | null {
  if (atlasTexture) return atlasTexture
  if (typeof document === 'undefined' || typeof document.createElement !== 'function') return null
  const canvas = document.createElement('canvas')
  canvas.width = LIFT_ATLAS_SIZE
  canvas.height = LIFT_ATLAS_SIZE
  const g = canvas.getContext('2d') as CanvasRenderingContext2D | null
  if (!g) return null
  g.scale(LIFT_ATLAS_SIZE / ATLAS, LIFT_ATLAS_SIZE / ATLAS)
  drawLiftAtlas(g)
  const texture = new THREE.CanvasTexture(canvas)
  texture.colorSpace = THREE.SRGBColorSpace
  texture.anisotropy = 8
  atlasTexture = texture
  return texture
}

/** Lit print (stickers, plates), unlit LED print, car floor and brushed cladding panels. */
export interface LiftDecals {
  decal: THREE.Material
  led: THREE.Material
  floor: THREE.Material
  panel2x1: THREE.Material
  panel1x1: THREE.Material
}

/**
 * The car floor: four polished grey granite tiles in fine grout, each with its
 * own slight shade and a fine three-mineral grain (dark biotite, grey quartz,
 * pale feldspar) printed small enough to read as stone rather than as noise.
 * Seeded, so every build lays the same floor.
 */
function drawLiftFloor(g: CanvasRenderingContext2D, size: number): void {
  let seed = 51973
  const rnd = (): number => (seed = (seed * 16807) % 2147483647) / 2147483647
  const half = size / 2
  const shades = ['#7c7f82', '#83868a', '#787b7f', '#808386']
  for (let ty = 0; ty < 2; ty++) for (let tx = 0; tx < 2; tx++) {
    const x0 = tx * half
    const y0 = ty * half
    g.fillStyle = shades[ty * 2 + tx]
    g.fillRect(x0, y0, half, half)
    // Soft cloudy variation under the grain.
    for (let i = 0; i < 26; i++) {
      const cx = x0 + rnd() * half
      const cy = y0 + rnd() * half
      const r = 30 + rnd() * 90
      const tone = rnd() < 0.5 ? '255,255,255' : '20,22,24'
      const grad = g.createRadialGradient(cx, cy, 0, cx, cy, r)
      grad?.addColorStop(0, `rgba(${tone},0.06)`)
      grad?.addColorStop(1, `rgba(${tone},0)`)
      g.fillStyle = grad
      g.fillRect(x0, y0, half, half)
    }
  }
  // Mineral grain.
  const grains = Math.round(size * size * 0.06)
  for (let i = 0; i < grains; i++) {
    const p = rnd()
    const colour = p < 0.38 ? `rgba(28,29,31,${0.55 + rnd() * 0.4})`
      : p < 0.78 ? `rgba(150,152,155,${0.4 + rnd() * 0.4})`
      : `rgba(214,212,206,${0.45 + rnd() * 0.45})`
    const s = rnd() < 0.08 ? 2 + rnd() * 2.5 : 0.8 + rnd() * 1.4
    g.fillStyle = colour
    g.fillRect(rnd() * size, rnd() * size, s, s * (0.6 + rnd() * 0.8))
  }
  // Polished sheen and grout.
  const sheen = g.createLinearGradient(0, 0, size, size)
  sheen?.addColorStop(0, 'rgba(255,255,255,0.07)')
  sheen?.addColorStop(0.5, 'rgba(255,255,255,0)')
  sheen?.addColorStop(1, 'rgba(255,255,255,0.05)')
  g.fillStyle = sheen
  g.fillRect(0, 0, size, size)
  g.fillStyle = '#4a4c4f'
  g.fillRect(half - 2, 0, 4, size)
  g.fillRect(0, half - 2, size, 4)
  g.fillStyle = 'rgba(255,255,255,0.18)'
  g.fillRect(half + 2, 0, 1, size)
  g.fillRect(0, half + 2, size, 1)
}

let floorTexture: THREE.CanvasTexture | null = null

function liftFloorTexture(): THREE.CanvasTexture | null {
  if (floorTexture) return floorTexture
  if (typeof document === 'undefined' || typeof document.createElement !== 'function') return null
  const size = 1024
  const canvas = document.createElement('canvas')
  canvas.width = size
  canvas.height = size
  const g = canvas.getContext('2d') as CanvasRenderingContext2D | null
  if (!g) return null
  drawLiftFloor(g, size)
  const texture = new THREE.CanvasTexture(canvas)
  texture.colorSpace = THREE.SRGBColorSpace
  texture.anisotropy = 8
  floorTexture = texture
  return texture
}

/**
 * Hairline-brushed 304 stainless steel sheet for modular 1×2 (512×256) and 1×1
 * (256×256) cladding panels. Streak density and pixel length stay identical
 * across both sizes (~294 px/m) so piecing panels together never stretches the
 * grain. Seeded, so every build paints the same sheets.
 */
function drawBrushedSteelPanel(g: CanvasRenderingContext2D, w: number, h: number, seed0: number, strength: number): void {
  let seed = seed0
  const rnd = (): number => (seed = (seed * 16807) % 2147483647) / 2147483647
  g.fillStyle = '#d4d9de'
  g.fillRect(0, 0, w, h)
  g.globalAlpha = strength
  // Soft directional satin sheen roll-off across the sheet.
  const sheen = g.createLinearGradient(0, 0, w, h)
  sheen?.addColorStop(0, 'rgba(255,255,255,0.065)')
  sheen?.addColorStop(0.42, 'rgba(255,255,255,0.01)')
  sheen?.addColorStop(0.75, 'rgba(30,36,44,0.045)')
  sheen?.addColorStop(1, 'rgba(255,255,255,0.035)')
  if (sheen) {
    g.fillStyle = sheen
    g.fillRect(0, 0, w, h)
  }
  // Subtle broad rolling bands along the brush axis (uniform height density).
  for (let y = 0; y < h; y += 2) {
    const tone = (rnd() - 0.5) * 10
    if (Math.abs(tone) < 1.5) continue
    g.fillStyle = tone > 0 ? `rgba(255,255,255,${(tone / 180).toFixed(3)})` : `rgba(24,28,34,${(-tone / 180).toFixed(3)})`
    g.fillRect(0, y, w, 2)
  }
  // Fine horizontal hairline brush scratches with fixed physical pixel length.
  const streaks = Math.round((w * h) / 22)
  for (let i = 0; i < streaks; i++) {
    const y = Math.floor(rnd() * h)
    const len = 32 + rnd() * 140
    const x = rnd() * w - len * 0.25
    const bright = rnd() < 0.52
    const alpha = 0.045 + rnd() * 0.09
    g.fillStyle = bright ? `rgba(244,248,252,${alpha.toFixed(3)})` : `rgba(82,90,98,${alpha.toFixed(3)})`
    g.fillRect(x, y, len, 1)
  }
  // Faint welded-edge satin darkening at the vertical sheet ends.
  const leftEdge = g.createLinearGradient(0, 0, 10, 0)
  leftEdge?.addColorStop(0, 'rgba(20,24,30,0.14)')
  leftEdge?.addColorStop(1, 'rgba(20,24,30,0)')
  if (leftEdge) { g.fillStyle = leftEdge; g.fillRect(0, 0, 10, h) }
  const rightEdge = g.createLinearGradient(w - 10, 0, w, 0)
  rightEdge?.addColorStop(0, 'rgba(20,24,30,0)')
  rightEdge?.addColorStop(1, 'rgba(20,24,30,0.14)')
  if (rightEdge) { g.fillStyle = rightEdge; g.fillRect(w - 10, 0, 10, h) }
  g.globalAlpha = 1
}

const brushedSheets = new Map<string, THREE.CanvasTexture>()

export function brushedPanelTexture(wide: boolean, subtle = false): THREE.CanvasTexture | null {
  const key = `${wide}:${subtle}`
  const cached = brushedSheets.get(key)
  if (cached) return cached
  if (typeof document === 'undefined' || typeof document.createElement !== 'function') return null
  const w = wide ? 512 : 256
  const h = 256
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  const g = canvas.getContext('2d') as CanvasRenderingContext2D | null
  if (!g) return null
  drawBrushedSteelPanel(g, w, h, wide ? 31847 : 67129, subtle ? 0.3 : 1)
  const texture = new THREE.CanvasTexture(canvas)
  texture.colorSpace = THREE.SRGBColorSpace
  texture.wrapS = THREE.ClampToEdgeWrapping
  texture.wrapT = THREE.ClampToEdgeWrapping
  texture.anisotropy = 8
  brushedSheets.set(key, texture)
  return texture
}

export function liftDecals(ctx: ModuleContext): LiftDecals {
  const map = liftAtlasTexture()
  const floorMap = liftFloorTexture()
  const p2 = brushedPanelTexture(true)
  const p1 = brushedPanelTexture(false)
  if (!map || !floorMap) {
    return { decal: ctx.mats.white, led: ctx.mats.screen, floor: ctx.mats.darkSteel, panel2x1: ctx.mats.steel, panel1x1: ctx.mats.steel }
  }
  return {
    decal: ownedMaterial(ctx, new THREE.MeshStandardMaterial({ map, roughness: 0.5, metalness: 0 })),
    led: ownedMaterial(ctx, new THREE.MeshBasicMaterial({ map })),
    floor: ownedMaterial(ctx, new THREE.MeshStandardMaterial({ map: floorMap, roughness: 0.32, metalness: 0.05 })),
    panel2x1: p2
      ? ownedMaterial(ctx, applyCommonStainless(new THREE.MeshStandardMaterial({ map: p2 }), 'satinSheet', { mode: 'hybrid' }))
      : ctx.mats.steel,
    panel1x1: p1
      ? ownedMaterial(ctx, applyCommonStainless(new THREE.MeshStandardMaterial({ map: p1 }), 'satinSheet', { mode: 'hybrid' }))
      : ctx.mats.steel,
  }
}

/**
 * Split a vertical cladding span `[z0, z1]` into courses of nominal height
 * `unit` (0.87 m) without creating skinny slivers or stretching textures.
 */
export function steelPanelRows(z0: number, z1: number, unit: number): Array<[number, number]> {
  const span = z1 - z0
  if (span <= 0.06) return []
  if (span <= unit * 1.12) return [[z0, z1]]
  const full = Math.floor(span / unit)
  const rem = span - full * unit
  const rows: Array<[number, number]> = []
  if (rem < 0.06) {
    const step = span / full
    for (let i = 0; i < full; i++) rows.push([z0 + i * step, z0 + (i + 1) * step])
  } else if (rem < 0.36 && full >= 1) {
    for (let i = 0; i < full - 1; i++) rows.push([z0 + i * unit, z0 + (i + 1) * unit])
    const base = z0 + (full - 1) * unit
    const half = (z1 - base) * 0.5
    rows.push([base, base + half], [base + half, z1])
  } else {
    for (let i = 0; i < full; i++) rows.push([z0 + i * unit, z0 + (i + 1) * unit])
    rows.push([z0 + full * unit, z1])
  }
  return rows
}

/**
 * Column span pattern across `cols` (2 on 小, 3 on 大) for course `row`:
 * alternates 1×2 (`2`) and 1×1 (`1`) brushed sheets so seams stagger cleanly.
 */
export function steelPanelCols(cols: number, row: number): number[] {
  if (cols <= 2) return row % 2 === 0 ? [2] : [1, 1]
  return row % 2 === 0 ? [2, 1] : [1, 2]
}

/**
 * One brushed stainless cladding sheet with unstretched physical UVs: every
 * face maps its horizontal span by `nomW` and its vertical/second span by
 * `nomH`, keeping brush density and orientation identical on sides, front, back
 * and top (trimmed courses crop UVs proportionally rather than squashing).
 */
export function steelPanelBox(
  parent: THREE.Object3D, mat: THREE.Material,
  x: number, y: number, z: number, sx: number, sy: number, sz: number,
  nomW: number, nomH: number, flipU = false,
): THREE.Mesh {
  const geometry = new THREE.BoxGeometry(sx, sy, sz)
  const pos = geometry.getAttribute('position') as THREE.BufferAttribute
  const norm = geometry.getAttribute('normal') as THREE.BufferAttribute
  const uv = geometry.getAttribute('uv') as THREE.BufferAttribute
  const hx = sx * 0.5
  const hy = sy * 0.5
  const hz = sz * 0.5
  for (let i = 0; i < pos.count; i++) {
    const nx = Math.abs(norm.getX(i))
    const ny = Math.abs(norm.getY(i))
    const px = pos.getX(i)
    const py = pos.getY(i)
    const pz = pos.getZ(i)
    let u: number
    let v: number
    if (nx > 0.5) {
      u = (py + hy) / nomW
      v = (pz + hz) / nomH
    } else if (ny > 0.5) {
      u = (px + hx) / nomW
      v = (pz + hz) / nomH
    } else {
      u = (px + hx) / nomW
      v = (py + hy) / nomH
    }
    u = Math.min(1, Math.max(0, u))
    v = Math.min(1, Math.max(0, v))
    uv.setXY(i, flipU ? 1 - u : u, v)
  }
  uv.needsUpdate = true
  const mesh = new THREE.Mesh(geometry, mat)
  mesh.position.set(x, y, z)
  mesh.name = 'lift-steel-panel'
  parent.add(mesh)
  return mesh
}

/** Point a plane's four UVs at one atlas cell (1 px inset against bleeding). */
export function setPlateCell(geometry: THREE.BufferGeometry, cell: AtlasCell): void {
  const uv = geometry.getAttribute('uv') as THREE.BufferAttribute | undefined
  if (!uv || uv.count < 4) return
  const u0 = (cell.x + 1) / ATLAS
  const u1 = (cell.x + cell.w - 1) / ATLAS
  const v1 = 1 - (cell.y + 1) / ATLAS
  const v0 = 1 - (cell.y + cell.h - 1) / ATLAS
  uv.setXY(0, u0, v1)
  uv.setXY(1, u1, v1)
  uv.setXY(2, u0, v0)
  uv.setXY(3, u1, v0)
  uv.needsUpdate = true
}

/**
 * A printed decal: an atlas cell on a plane whose normal follows `plate`'s
 * convention (`yaw` 0 → −y, π → +y, π/2 → +x, −π/2 → −x; `tilt` π/2 faces up).
 */
export function atlasPlate(
  parent: THREE.Object3D, mat: THREE.Material, cell: AtlasCell,
  w: number, h: number, x: number, y: number, z: number, yaw: number, tilt = 0,
): THREE.Mesh {
  const geometry = new THREE.PlaneGeometry(w, h)
  setPlateCell(geometry, cell)
  const mesh = new THREE.Mesh(geometry, mat)
  mesh.position.set(x, y, z)
  mesh.rotation.order = 'ZXY'
  mesh.rotation.set(Math.PI / 2 - tilt, 0, yaw)
  parent.add(mesh)
  return mesh
}

/**
 * A round printed decal: maps a circular disc's UVs into one atlas cell using
 * the same orientation convention as `atlasPlate` (`yaw` 0 → −y, π → +y,
 * π/2 → +x, −π/2 → −x; `tilt` π/2 faces up). Used for round push-button caps
 * and round safety stickers so no square corners ever show.
 */
export function atlasDisc(
  parent: THREE.Object3D, mat: THREE.Material, cell: AtlasCell,
  radius: number, x: number, y: number, z: number, yaw: number, segments = 24, tilt = 0,
): THREE.Mesh {
  const geometry = new THREE.CircleGeometry(radius, segments)
  const uv = geometry.getAttribute('uv') as THREE.BufferAttribute
  const u0 = (cell.x + 1) / ATLAS
  const u1 = (cell.x + cell.w - 1) / ATLAS
  const v1 = 1 - (cell.y + 1) / ATLAS
  const v0 = 1 - (cell.y + cell.h - 1) / ATLAS
  for (let i = 0; i < uv.count; i++) {
    uv.setXY(i, u0 + uv.getX(i) * (u1 - u0), v0 + uv.getY(i) * (v1 - v0))
  }
  uv.needsUpdate = true
  const mesh = new THREE.Mesh(geometry, mat)
  mesh.position.set(x, y, z)
  mesh.rotation.order = 'ZXY'
  mesh.rotation.set(Math.PI / 2 - tilt, 0, yaw)
  parent.add(mesh)
  return mesh
}

/** A round bar or disc along one axis. */
export function rod(
  parent: THREE.Object3D, mat: THREE.Material, r: number, len: number,
  x: number, y: number, z: number, axis: 'x' | 'y' | 'z', segments = 10,
): THREE.Mesh {
  const mesh = new THREE.Mesh(new THREE.CylinderGeometry(r, r, len, segments), mat)
  if (axis === 'x') mesh.rotation.z = Math.PI / 2
  else if (axis === 'z') mesh.rotation.x = Math.PI / 2
  mesh.position.set(x, y, z)
  parent.add(mesh)
  return mesh
}

/* -------------------------------------------------------------- animation */

/** A rope whose top is fixed at the sheave and whose foot rides the car or counterweight. */
export interface LiftRope { mesh: THREE.Object3D; top: number; foot: number; follows: 'cabin' | 'counterweight' }

/**
 * Everything on a lift that moves besides the car and the leaves, kept in
 * `group.userData.liftAnim`. Heights are local to the shaft group; `cabinZ` is
 * the car floor's local height (0 at the lowest level).
 */
export interface LiftAnim {
  counterweight?: THREE.Object3D
  /** Counterweight foot height when the car stands at local 0 (1:1 roping). */
  counterweightBase: number
  ropes: LiftRope[]
  sheave?: THREE.Object3D
  sheaveRadius: number
  up: THREE.Object3D[]
  down: THREE.Object3D[]
  /** Position-indicator faces whose UVs follow the car's nearest floor. */
  displays: THREE.BufferGeometry[]
  levelZ: number[]
  levelCells: AtlasCell[]
  shown: number
  dir: number
}

export function createLiftAnim(levelZ: number[], labels: string[]): LiftAnim {
  return {
    counterweightBase: 0,
    ropes: [],
    sheaveRadius: 1,
    up: [],
    down: [],
    displays: [],
    levelZ,
    levelCells: labels.map(ledCell),
    shown: -1,
    dir: 2,
  }
}

/** Objects `EquipmentBatches` must leave unbatched because `animateLift` moves them. */
export function liftMovingParts(anim: LiftAnim, displayMeshes: THREE.Object3D[]): THREE.Object3D[] {
  const parts: THREE.Object3D[] = [...anim.up, ...anim.down, ...displayMeshes, ...anim.ropes.map((r) => r.mesh)]
  if (anim.counterweight) parts.push(anim.counterweight)
  if (anim.sheave) parts.push(anim.sheave)
  return parts
}

/**
 * Pose the lift's secondary rig for a car at local height `cabinZ`, travelling
 * in `dir` (+1 up, −1 down, 0 parked): the counterweight runs opposite the car,
 * the ropes pay out over the sheave, the sheave turns, the hall lanterns light
 * their arrow and every position indicator shows the nearest floor.
 */
export function animateLift(group: THREE.Object3D, cabinZ: number, dir: number): void {
  const anim = group.userData.liftAnim as LiftAnim | undefined
  if (!anim) return
  const cwZ = anim.counterweightBase - cabinZ
  if (anim.counterweight) anim.counterweight.position.z = cwZ
  for (const rope of anim.ropes) {
    const foot = rope.foot + (rope.follows === 'cabin' ? cabinZ : cwZ)
    const len = Math.max(0.01, rope.top - foot)
    rope.mesh.position.z = foot + len / 2
    rope.mesh.scale.y = len
  }
  if (anim.sheave) anim.sheave.rotation.y = cabinZ / anim.sheaveRadius
  if (dir !== anim.dir) {
    anim.dir = dir
    for (const a of anim.up) a.visible = dir > 0
    for (const a of anim.down) a.visible = dir < 0
  }
  let best = 0
  for (let i = 1; i < anim.levelZ.length; i++) {
    if (Math.abs(anim.levelZ[i] - cabinZ) < Math.abs(anim.levelZ[best] - cabinZ)) best = i
  }
  if (best !== anim.shown && anim.levelCells[best]) {
    anim.shown = best
    for (const geometry of anim.displays) setPlateCell(geometry, anim.levelCells[best])
  }
}
