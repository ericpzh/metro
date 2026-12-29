import { t } from '../sim/i18n.ts'
import type { FloorMarkVariant } from '../sim/floorDecor.ts'

function arrow(g: CanvasRenderingContext2D, x: number, y: number, size: number, down = false): void {
  g.save()
  g.translate(x, y)
  if (down) g.rotate(Math.PI)
  g.beginPath()
  g.moveTo(0, -size / 2)
  g.lineTo(size / 2, 0)
  g.lineTo(size / 5, 0)
  g.lineTo(size / 5, size / 2)
  g.lineTo(-size / 5, size / 2)
  g.lineTo(-size / 5, 0)
  g.lineTo(-size / 2, 0)
  g.closePath()
  g.fill()
  g.restore()
}

function blockArrow(
  g: CanvasRenderingContext2D,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  shaftW: number,
  headW: number,
  headL: number,
): void {
  const dx = x1 - x0
  const dy = y1 - y0
  const len = Math.hypot(dx, dy)
  if (len < 1e-4) return
  const ang = Math.atan2(dy, dx)
  const neckX = Math.max(0, len - headL)
  g.save()
  g.translate(x0, y0)
  g.rotate(ang)
  g.beginPath()
  g.moveTo(0, -shaftW / 2)
  g.lineTo(neckX, -shaftW / 2)
  g.lineTo(neckX, -headW / 2)
  g.lineTo(len, 0)
  g.lineTo(neckX, headW / 2)
  g.lineTo(neckX, shaftW / 2)
  g.lineTo(0, shaftW / 2)
  g.closePath()
  g.fill()
  g.restore()
}

/** Printed floor vinyl, transparent beyond its ink; canvas top points local +y (§9.5). */
export function drawFloorMark(g: CanvasRenderingContext2D, variant: FloorMarkVariant, line = { id: '5', name: t('line_5'), colour: '#c8102e' }): void {
  g.clearRect(0, 0, 768, 512)
  g.textAlign = 'center'
  if (variant === 'boarding') {
    g.fillStyle = '#303638'
    g.fillRect(0, 0, 768, 512)
    g.fillStyle = '#f5f5ed'
    // Canvas pixels map 8:1 anisotropically onto the 3 m × 0.25 m vinyl, which the
    // 0.125 x-squeeze compensates. Rotate before squeezing so the turn stays rigid
    // in floor space (squeeze-then-turn would read as ~6x longer on the platform).
    for (const [x, r] of [[80, Math.PI / 4], [240, Math.PI / 4], [528, -Math.PI / 4], [688, -Math.PI / 4]] as const) {
      g.save(); g.translate(x, 256); g.scale(0.125, 1); g.rotate(r); arrow(g, 0, 0, 350); g.restore()
    }
    g.fillStyle = '#21b58b'
    g.save(); g.translate(384, 256); g.scale(0.125, 1); arrow(g, 0, 0, 400, true); g.restore()
  } else if (variant === 'waiting') {
    // Draw in metre coordinates on the 3.0 m × 1.5 m vinyl so strokes and angled
    // arrows stay distortion-free, matching `platform-yellow-line` (#ffc52e) with
    // no top bar so the lane lines and centre arrow butt directly into the PSD
    // safety line (or sit cleanly behind an existing boarding strip).
    g.save()
    g.scale(768 / 3, 512 / 1.5)
    g.fillStyle = '#ffc52e'
    const lineW = 0.085
    for (const cx of [0.90, 2.10]) {
      g.fillRect(cx - lineW / 2, 0, lineW, 1.48)
    }
    // Centre alighting arrow starting flush at the top edge and pointing away from the PSD.
    blockArrow(g, 1.50, 0, 1.50, 0.62, 0.085, 0.24, 0.22)
    // Twin nearly-parallel straight boarding arrows on each side pointing toward the doorway.
    blockArrow(g, 0.58, 0.56, 0.74, 0.08, 0.068, 0.185, 0.175)
    blockArrow(g, 0.26, 0.52, 0.42, 0.08, 0.068, 0.185, 0.175)
    blockArrow(g, 2.42, 0.56, 2.26, 0.08, 0.068, 0.185, 0.175)
    blockArrow(g, 2.74, 0.52, 2.58, 0.08, 0.068, 0.185, 0.175)
    g.restore()
  } else {
    const directionArrow = (inset: number): void => {
      g.beginPath()
      g.moveTo(384, inset)
      g.lineTo(768 - inset, 210)
      g.lineTo(580 - inset, 210)
      g.lineTo(580 - inset, 512 - inset)
      g.lineTo(188 + inset, 512 - inset)
      g.lineTo(188 + inset, 210)
      g.lineTo(inset, 210)
      g.closePath()
      g.fill()
    }
    g.fillStyle = '#28363d'
    directionArrow(0)
    g.fillStyle = line.colour
    directionArrow(8)
    g.fillStyle = '#ffffff'
    g.font = 'bold 65px "Microsoft YaHei", sans-serif'
    g.fillText(line.name, 384, 245, 330)
    g.font = 'bold 34px sans-serif'
    g.fillText(t('printed_line_value', line.id), 384, 310, 330)
  }
}
