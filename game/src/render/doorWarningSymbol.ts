export type DoorWarningSymbol = 'gap' | 'pinch' | 'lean' | 'touch'

export function drawDoorWarningSymbol(ctx: CanvasRenderingContext2D, x: number, y: number, symbol: DoorWarningSymbol): void {
  ctx.save()
  ctx.translate(x, y)
  ctx.lineJoin = 'round'
  ctx.lineCap = 'round'
  const caution = symbol === 'gap' || symbol === 'pinch'
  ctx.lineWidth = 6
  ctx.beginPath()
  if (caution) {
    ctx.moveTo(0, -34)
    ctx.lineTo(33, 26)
    ctx.lineTo(-33, 26)
    ctx.closePath()
    ctx.fillStyle = '#ffd63b'
  } else {
    ctx.arc(0, 0, 32, 0, 2 * Math.PI)
    ctx.fillStyle = '#fffdf7'
  }
  ctx.fill()
  ctx.strokeStyle = caution ? '#211c19' : '#ac1635'
  ctx.stroke()
  ctx.strokeStyle = '#222529'
  ctx.fillStyle = '#222529'
  ctx.lineWidth = 4
  if (symbol === 'pinch' || symbol === 'touch') {
    ctx.fillRect(-10, -1, 14, 15)
    ctx.fillRect(-10, -12, 4, 13)
    ctx.fillRect(-4, -17, 4, 17)
    ctx.fillRect(2, -10, 4, 12)
    ctx.beginPath()
    ctx.moveTo(2, 8)
    ctx.lineTo(11, 0)
    ctx.stroke()
    if (symbol === 'pinch') ctx.fillRect(15, -5, 4, 20)
  } else {
    ctx.beginPath()
    ctx.arc(-5, -12, 4, 0, 2 * Math.PI)
    ctx.fill()
    ctx.beginPath()
    ctx.moveTo(-4, -4)
    ctx.lineTo(1, 7)
    ctx.lineTo(-7, 17)
    ctx.moveTo(1, 7)
    ctx.lineTo(7, 17)
    ctx.moveTo(-3, -3)
    ctx.lineTo(8, 0)
    ctx.stroke()
    if (symbol === 'gap') {
      ctx.fillRect(-21, 18, 18, 4)
      ctx.fillRect(8, 13, 15, 9)
    } else ctx.fillRect(15, -19, 4, 39)
  }
  if (!caution) {
    ctx.strokeStyle = '#ac1635'
    ctx.lineWidth = 6
    ctx.beginPath()
    ctx.moveTo(-22, -22)
    ctx.lineTo(22, 22)
    ctx.stroke()
  }
  ctx.restore()
}
