import { t } from '../../sim/i18n.ts'
import { drawModelText } from '../modelLabels.ts'

export type MachineFaceSize = readonly [widthMm: number, heightMm: number]

export const VENDING_FACES = {
  compact: { payment: [182, 421], base: [245, 62] },
  wide: { payment: [308, 421], base: [350, 62] },
  atm: { marquee: [680, 130], screen: [554, 350] },
} as const

/** Lay out the face at its own aspect ratio, with uniformly scaled type and icons. */
export function drawVendingPanel(g: CanvasRenderingContext2D, width: number): void {
  const center = width / 2
  const blue = '#1f6fd6'
  g.textAlign = 'center'
  g.fillStyle = '#e7ebf0'
  g.fillRect(0, 0, width, 576)
  g.fillStyle = blue
  g.fillRect(0, 0, width, 68)
  g.fillStyle = '#ffffff'
  g.font = 'bold 30px "Microsoft YaHei", sans-serif'
  drawModelText(g, t('face_payment'), center, 32, width - 24)
  g.font = '19px sans-serif'
  drawModelText(g, t('printed_face_payment'), center, 56, width - 24)

  g.fillStyle = '#d3231e'
  g.fillRect(8, 78, width - 16, 92)
  g.fillStyle = '#ffd54a'
  g.font = 'bold 27px "Microsoft YaHei", sans-serif'
  drawModelText(g, t('tmall_select'), center, 113, width - 32)
  g.fillStyle = '#ffffff'
  g.fillRect(18, 124, width - 36, 38)
  g.fillStyle = '#d3231e'
  g.font = 'bold 19px "Microsoft YaHei", sans-serif'
  drawModelText(g, t('ride_for_0_01'), center, 150, width - 48)

  g.fillStyle = '#ffffff'
  g.fillRect(8, 180, width - 16, 120)
  g.strokeStyle = '#cfd6de'
  g.lineWidth = 2
  g.strokeRect(8, 180, width - 16, 120)
  const icons = ['#07c160', '#1677ff', '#e64340', '#f0a128', '#1f6fd6', '#1b1e24']
  for (const [index, color] of icons.entries()) {
    g.fillStyle = color
    g.beginPath()
    g.arc(width * (index % 2 === 0 ? .32 : .68), 203 + Math.floor(index / 2) * 36, 13, 0, Math.PI * 2)
    g.fill()
  }

  g.fillStyle = blue
  g.fillRect(8, 308, width - 16, 26)
  g.fillStyle = '#ffffff'
  g.font = 'bold 19px "Microsoft YaHei", sans-serif'
  drawModelText(g, t('select_payment_method'), center, 327, width - 32)

  g.fillStyle = '#f2f5f8'
  g.fillRect(8, 342, width - 16, 100)
  g.fillStyle = '#3c434c'
  for (let row = 0; row < 3; row++) for (let column = 0; column < 3; column++) {
    g.beginPath()
    g.arc(center + (column - 1) * width * .20, 366 + row * 28, 10, 0, Math.PI * 2)
    g.fill()
  }

  g.fillStyle = '#ffffff'
  g.fillRect(8, 452, width - 16, 116)
  g.fillStyle = '#9aa4ae'
  g.fillRect(18, 462, width - 36, 70)
  g.fillStyle = blue
  g.fillRect(width * .20, 538, width * .60, 24)
  g.fillStyle = '#ffffff'
  g.font = 'bold 18px "Microsoft YaHei", sans-serif'
  drawModelText(g, t('collection_tray'), center, 557, width * .55)
}

export function drawVendingBase(g: CanvasRenderingContext2D, width: number): void {
  g.fillStyle = '#1b6fd6'
  g.fillRect(0, 0, width, 96)
  g.fillStyle = '#ffffff'
  g.beginPath()
  g.roundRect(30, 14, width - 60, 68, 14)
  g.fill()
  g.textAlign = 'center'
  g.fillStyle = '#5b6570'
  g.font = '16px "Microsoft YaHei", sans-serif'
  drawModelText(g, t('customer_hotline_anmei'), width / 2, 40, width - 80)
  g.fillStyle = '#1b6fd6'
  g.font = 'bold 26px "Microsoft YaHei", sans-serif'
  g.fillText('4001-528-528', width / 2, 74)
}

export function drawAtmMarquee(g: CanvasRenderingContext2D, width: number): void {
  g.fillStyle = '#982b39'
  g.fillRect(0, 0, width, 64)
  g.fillStyle = '#fff4e9'
  g.font = 'bold 40px sans-serif'
  g.textAlign = 'center'
  drawModelText(g, t('printed_atm'), width / 2, 47, width - 32)
}

export function drawAtmScreen(g: CanvasRenderingContext2D, width: number): void {
  const center = width / 2
  g.fillStyle = '#12334c'
  g.fillRect(0, 0, width, 160)
  g.fillStyle = '#236e87'
  g.fillRect(0, 0, width, 30)
  g.fillStyle = '#d7eef3'
  g.font = 'bold 17px sans-serif'
  g.textAlign = 'center'
  drawModelText(g, t('atm'), center, 21, width - 40)
  for (const x of [8, width - 82]) for (const y of [54, 94]) {
    g.fillStyle = '#367f95'
    g.fillRect(x, y, 74, 24)
    g.fillStyle = '#c4e5ea'
    g.fillRect(x + 13, y + 10, 48, 3)
  }
  g.fillStyle = '#79bdc5'
  g.fillRect(center - 22, 70, 44, 27)
  g.fillStyle = '#18445f'
  g.fillRect(center - 22, 77, 44, 5)
}
