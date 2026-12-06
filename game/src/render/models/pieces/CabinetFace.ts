import { tForLanguage, type MessageKey } from '../../../sim/i18n.ts'
import { drawModelText } from '../../modelLabels.ts'

const pixelsPerMetre = 480
const ink = '#252b2c'

/** Cabinet-face artwork in metres, with Z measured up from the floor. */
export class CabinetFace {
  readonly width: number
  readonly height: number
  readonly g: CanvasRenderingContext2D
  readonly span: number
  readonly bottom: number
  readonly top: number

  constructor(g: CanvasRenderingContext2D, span: number, bottom: number, top: number, colour: string) {
    this.g = g
    this.span = span
    this.bottom = bottom
    this.top = top
    this.width = Math.ceil(span * pixelsPerMetre)
    this.height = Math.ceil((top - bottom) * pixelsPerMetre)
    g.fillStyle = colour
    g.fillRect(0, 0, this.width, this.height)

    // A fine stipple in the pigment keeps the powder coat from reading as brushed steel.
    let seed = 311
    for (let i = 0; i < this.width * this.height / 48; i++) {
      seed = (Math.imul(1664525, seed) + 1013904223) >>> 0
      const x = seed % this.width
      seed = (Math.imul(1664525, seed) + 1013904223) >>> 0
      const y = seed % this.height
      g.fillStyle = seed & 4 ? '#ffffff12' : '#3d474612'
      g.fillRect(x, y, 1, 1)
    }
  }

  private x(x: number) { return (x / this.span + .5) * this.width }
  private y(z: number) { return (this.top - z) / (this.top - this.bottom) * this.height }

  rect(x: number, z: number, w: number, h: number, colour: string) {
    this.g.fillStyle = colour
    this.g.fillRect(this.x(x - w / 2), this.y(z + h / 2), w * pixelsPerMetre, h * pixelsPerMetre)
  }

  polygon(points: readonly (readonly [number, number])[], colour: string) {
    const g = this.g
    g.fillStyle = colour
    g.beginPath()
    const [first, ...rest] = points
    g.moveTo(this.x(first[0]), this.y(first[1]))
    for (const [x, z] of rest) g.lineTo(this.x(x), this.y(z))
    g.closePath()
    g.fill()
  }

  text(text: string, x: number, z: number, size: number, w: number, colour = ink) {
    const g = this.g
    g.fillStyle = colour
    g.font = `600 ${size * pixelsPerMetre}px "Microsoft YaHei", "Noto Sans CJK SC", sans-serif`
    g.textAlign = 'center'
    g.textBaseline = 'middle'
    drawModelText(g, text, this.x(x), this.y(z), w * pixelsPerMetre)
  }

  label(label: MessageKey, x: number, z: number, size: number, w: number, colour = ink) {
    this.text(tForLanguage('zh-CN', label), x, z, size, w, colour)
  }

  danger(x: number, z: number, w: number) {
    this.polygon([[x, z + w * .54], [x - w / 2, z - w * .33], [x + w / 2, z - w * .33]], ink)
    this.polygon([[x, z + w * .41], [x - w * .4, z - w * .27], [x + w * .4, z - w * .27]], '#f6d225')
    this.bolt(x, z + w * .11, w * .45, ink)
    this.label('printed_cabinet_high_voltage', x, z - w * .17, w * .106, w * .51)
  }

  bolt(x: number, z: number, size: number, colour: string) {
    this.polygon([[x + size * .18, z + size * .55], [x - size * .27, z - size * .05],
      [x + size * .01, z - size * .05], [x - size * .17, z - size * .52],
      [x + size * .34, z + size * .13], [x + size * .06, z + size * .12]], colour)
  }

  nameplate(x: number, z: number, number: string, blue = false) {
    this.rect(x, z, .164, .076, blue ? '#224768' : '#555e5c')
    this.rect(x, z, .156, .068, blue ? '#385f80' : '#e3e4df')
    const colour = blue ? '#e4eaee' : ink
    this.text(number, x, z + .013, .021, .12, colour)
    this.rect(x, z - .006, .108, .002, blue ? '#b5c1cb' : '#6b7170')
    this.rect(x, z - .017, .082, .002, blue ? '#b5c1cb' : '#6b7170')
    for (const dx of [-.073, .073]) for (const dz of [-.028, .028]) this.rect(x + dx, z + dz, .005, .005, '#a2a8a8')
  }

  grille(x: number, z: number, w: number, columns: number, rows: number, punched = false) {
    const pitch = w / columns
    const rise = punched ? .023 : .017
    if (!punched) this.rect(x, z, w + .018, rows * rise + .017, '#a0a6a3')
    for (let row = 0; row < rows; row++) {
      for (let col = 0; col < columns; col++) {
        const dx = (col + .5 - columns / 2) * pitch
        const dz = (row + .5 - rows / 2) * rise
        this.rect(x + dx, z + dz, pitch * .84, rise * .70, punched ? '#252b2b' : '#636b69')
        this.rect(x + dx, z + dz + rise * .26, pitch * .84, rise * .16, '#bfc3bf')
      }
    }
  }
}

