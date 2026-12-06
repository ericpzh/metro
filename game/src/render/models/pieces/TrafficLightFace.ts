import * as THREE from 'three'
import type { SignalLightColor } from '../../../sim/roadNetwork.ts'
import { canvasTexture } from '../PieceBuilder.ts'

export const TRAFFIC_FACE_SIZE = 128

const PHASE_HEX: Record<SignalLightColor, string> = {
  red: '#ff3838',
  amber: '#ffbe2e',
  green: '#39e885',
}

const PHASE_GLOW: Record<SignalLightColor, string> = {
  red: 'rgba(255, 56, 56, 0.28)',
  amber: 'rgba(255, 190, 46, 0.28)',
  green: 'rgba(57, 232, 133, 0.28)',
}

// 7-segment bitmasks: bit 0=top, 1=upper-right, 2=lower-right, 3=bottom, 4=lower-left, 5=upper-left, 6=middle.
const SEGMENT_MASKS = [0x3f, 0x06, 0x5b, 0x4f, 0x66, 0x6d, 0x7d, 0x07, 0x7f, 0x6f]

function drawHexSegment(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  length: number,
  thickness: number,
  horizontal: boolean,
): void {
  const halfLen = length / 2
  const halfT = thickness / 2
  const tip = halfT * 0.85
  ctx.beginPath()
  if (horizontal) {
    ctx.moveTo(x - halfLen, y)
    ctx.lineTo(x - halfLen + tip, y - halfT)
    ctx.lineTo(x + halfLen - tip, y - halfT)
    ctx.lineTo(x + halfLen, y)
    ctx.lineTo(x + halfLen - tip, y + halfT)
    ctx.lineTo(x - halfLen + tip, y + halfT)
  } else {
    ctx.moveTo(x, y - halfLen)
    ctx.lineTo(x + halfT, y - halfLen + tip)
    ctx.lineTo(x + halfT, y + halfLen - tip)
    ctx.lineTo(x, y + halfLen)
    ctx.lineTo(x - halfT, y + halfLen - tip)
    ctx.lineTo(x - halfT, y - halfLen + tip)
  }
  ctx.closePath()
  ctx.fill()
}

function drawDigitSegments(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  mask: number,
  scale: number,
  color: string,
): void {
  const hw = 18 * scale
  const hh = 21 * scale
  const hLen = 28 * scale
  const vLen = 30 * scale
  const thick = 8.4 * scale
  ctx.fillStyle = color
  const defs: ReadonlyArray<readonly [number, number, number, boolean]> = [
    [cx, cy - hh * 2, hLen, true],
    [cx + hw, cy - hh, vLen, false],
    [cx + hw, cy + hh, vLen, false],
    [cx, cy + hh * 2, hLen, true],
    [cx - hw, cy + hh, vLen, false],
    [cx - hw, cy - hh, vLen, false],
    [cx, cy, hLen, true],
  ]
  for (let bit = 0; bit < 7; bit++) {
    if (mask & (1 << bit)) {
      const [sx, sy, len, horiz] = defs[bit]!
      drawHexSegment(ctx, sx, sy, len, thick, horiz)
    }
  }
}

/** Draw a 2-digit Chinese GA/T 508 7-segment LED traffic countdown panel. */
export function drawTrafficCountdown(
  ctx: CanvasRenderingContext2D,
  countdown: number | null,
  phase: SignalLightColor,
): void {
  const s = TRAFFIC_FACE_SIZE
  ctx.fillStyle = '#0e1115'
  ctx.fillRect(0, 0, s, s)
  // Subtle dark LED-panel bezel and unlit 88 segment ghost.
  ctx.strokeStyle = '#20262e'
  ctx.lineWidth = 4
  ctx.strokeRect(3, 3, s - 6, s - 6)
  const leftX = 37
  const rightX = 91
  const cy = 64
  const scale = 0.94
  drawDigitSegments(ctx, leftX, cy, 0x7f, scale, '#1a1f25')
  drawDigitSegments(ctx, rightX, cy, 0x7f, scale, '#1a1f25')

  if (countdown === null || !Number.isFinite(countdown)) return
  const clamped = Math.max(0, Math.min(99, Math.round(countdown)))
  const tens = Math.floor(clamped / 10)
  const ones = clamped % 10
  const color = PHASE_HEX[phase]
  // Soft LED bloom behind active digits.
  ctx.fillStyle = PHASE_GLOW[phase]
  ctx.beginPath()
  ctx.arc(s / 2, s / 2, 46, 0, Math.PI * 2)
  ctx.fill()
  drawDigitSegments(ctx, leftX, cy, SEGMENT_MASKS[tens]!, scale, color)
  drawDigitSegments(ctx, rightX, cy, SEGMENT_MASKS[ones]!, scale, color)
}

/** Draw a Chinese GB 14887 pedestrian signal icon (red standing man or green walking man). */
export function drawPedestrianSignal(
  ctx: CanvasRenderingContext2D,
  kind: 'red' | 'green',
  lit: boolean,
): void {
  const s = TRAFFIC_FACE_SIZE
  ctx.fillStyle = '#0e1115'
  ctx.fillRect(0, 0, s, s)
  // Circular optical lens mask inside the square LED module.
  ctx.fillStyle = '#15191f'
  ctx.beginPath()
  ctx.arc(s / 2, s / 2, 56, 0, Math.PI * 2)
  ctx.fill()
  ctx.strokeStyle = '#252b34'
  ctx.lineWidth = 3
  ctx.stroke()

  if (lit) {
    ctx.fillStyle = kind === 'red' ? 'rgba(255, 56, 56, 0.22)' : 'rgba(57, 232, 133, 0.22)'
    ctx.beginPath()
    ctx.arc(s / 2, s / 2, 50, 0, Math.PI * 2)
    ctx.fill()
  }

  const ink = lit ? (kind === 'red' ? '#ff3838' : '#39e885') : '#232830'
  ctx.fillStyle = ink
  ctx.strokeStyle = ink
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'

  if (kind === 'red') {
    // Standing pedestrian silhouette (红灯站立行人).
    ctx.beginPath()
    ctx.arc(64, 30, 9.5, 0, Math.PI * 2)
    ctx.fill()
    // Torso
    ctx.beginPath()
    ctx.roundRect(53, 43, 22, 30, 6)
    ctx.fill()
    // Arms resting at sides
    ctx.lineWidth = 7.5
    ctx.beginPath()
    ctx.moveTo(52, 48)
    ctx.lineTo(44, 72)
    ctx.moveTo(76, 48)
    ctx.lineTo(84, 72)
    ctx.stroke()
    // Straight standing legs
    ctx.lineWidth = 8.5
    ctx.beginPath()
    ctx.moveTo(58, 72)
    ctx.lineTo(57, 102)
    ctx.moveTo(70, 72)
    ctx.lineTo(71, 102)
    ctx.stroke()
  } else {
    // Walking pedestrian silhouette (绿灯行走行人).
    ctx.beginPath()
    ctx.arc(67, 29, 9.5, 0, Math.PI * 2)
    ctx.fill()
    // Slightly forward-leaning torso
    ctx.lineWidth = 15
    ctx.beginPath()
    ctx.moveTo(65, 45)
    ctx.lineTo(61, 69)
    ctx.stroke()
    // Front swinging arm & back swinging arm
    ctx.lineWidth = 7.5
    ctx.beginPath()
    ctx.moveTo(65, 48)
    ctx.lineTo(80, 58)
    ctx.lineTo(88, 52)
    ctx.moveTo(62, 48)
    ctx.lineTo(47, 60)
    ctx.lineTo(42, 72)
    ctx.stroke()
    // Striding legs
    ctx.lineWidth = 8.5
    ctx.beginPath()
    ctx.moveTo(62, 69)
    ctx.lineTo(75, 84)
    ctx.lineTo(84, 102)
    ctx.moveTo(60, 70)
    ctx.lineTo(50, 86)
    ctx.lineTo(41, 101)
    ctx.stroke()
  }
}

export function createTrafficCountdownMaterial(
  countdown: number | null,
  phase: SignalLightColor,
  name = 'trafficCountdown',
): THREE.MeshBasicMaterial {
  const map = canvasTexture(TRAFFIC_FACE_SIZE, TRAFFIC_FACE_SIZE, (ctx) => {
    drawTrafficCountdown(ctx, countdown, phase)
  })
  const mat = new THREE.MeshBasicMaterial({ map, toneMapped: false, name })
  return mat
}

export function createPedestrianSignalMaterial(
  kind: 'red' | 'green',
  lit: boolean,
  name = kind === 'red' ? 'trafficPedRed' : 'trafficPedGreen',
): THREE.MeshBasicMaterial {
  const map = canvasTexture(TRAFFIC_FACE_SIZE, TRAFFIC_FACE_SIZE, (ctx) => {
    drawPedestrianSignal(ctx, kind, lit)
  })
  const mat = new THREE.MeshBasicMaterial({ map, toneMapped: false, name })
  return mat
}
