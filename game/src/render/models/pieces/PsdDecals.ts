import { drawMetroMark } from '../../cityBranding.ts'
import { drawDoorWarningSymbol, type DoorWarningSymbol } from '../../doorWarningSymbol.ts'
import { drawModelText } from '../../modelLabels.ts'
import { DEFAULT_CITY_STYLE, type CityPsdStyle } from '../../../sim/cityStyles.ts'
import { t, tForLanguage, type MessageKey } from '../../../sim/i18n.ts'

const YELLOW = '#f8d923'
const INK = '#171b1c'
const RED = '#b52630'
const WHITE = '#fffdf7'
const GLOVE = '#f4f4e8'
const DEFAULT_LINE = '#1b6fd6'
// The printed band spans the whole leaf, including the edges behind the jambs.
const DOOR_BAND_TEXT_WIDTH = 410

type WaistBand = 'line' | 'hazard' | 'slashed-line' | 'gold-dots' | 'marked-line' | 'yellow'

interface CityVinyl {
  fixedBand: WaistBand
  doorText: MessageKey
  warningText: MessageKey
  symbols: readonly DoorWarningSymbol[]
  red?: 'band' | 'warning'
  arrow?: 'split' | 'diamond'
}

// Representative glass fits from the city PSD photographs. The generic prints
// apply station-wide, including on lines without reserved or climate-zoned cars.
const CITY_VINYL: Readonly<Record<Exclude<CityPsdStyle, 'guangzhou'>, CityVinyl>> = {
  shenzhen: { fixedBand: 'line', doorText: 'train_door_mind_gap', warningText: 'psd_queue_behind_yellow_line',
    symbols: ['gap', 'pinch', 'lean'] },
  shanghai: { fixedBand: 'slashed-line', doorText: 'psd_wait_for_next_train', warningText: 'psd_flashing_door_lamp',
    symbols: ['lean', 'touch', 'pinch', 'gap'] },
  beijing: { fixedBand: 'line', doorText: 'psd_stand_back_sliding', warningText: 'psd_flashing_door_lamp',
    symbols: ['pinch', 'lean'], red: 'band', arrow: 'split' },
  chengdu: { fixedBand: 'hazard', doorText: 'psd_queue_and_let_riders_exit', warningText: 'psd_avoid_crowding_pinch',
    symbols: ['pinch', 'touch', 'gap'] },
  chongqing: { fixedBand: 'yellow', doorText: 'psd_flashing_bell', warningText: 'psd_mind_gap_exit_first',
    symbols: ['pinch', 'lean'] },
  wuhan: { fixedBand: 'line', doorText: 'psd_queue_to_sides', warningText: 'psd_pinch_and_gap',
    symbols: ['pinch', 'gap'], arrow: 'split' },
  nanjing: { fixedBand: 'hazard', doorText: 'psd_mind_gap_avoid_crowding', warningText: 'psd_flashing_indicator',
    symbols: ['lean', 'pinch'], arrow: 'diamond' },
  tianjin: { fixedBand: 'yellow', doorText: 'psd_stand_back_sliding', warningText: 'psd_flashing_bell',
    symbols: ['pinch', 'gap'], arrow: 'diamond' },
  hangzhou: { fixedBand: 'gold-dots', doorText: 'psd_flashing_door_lamp', warningText: 'psd_queue_and_let_riders_exit',
    symbols: ['pinch', 'gap'], arrow: 'diamond' },
  xian: { fixedBand: 'line', doorText: 'psd_queue_and_let_riders_exit', warningText: 'psd_no_leaning_or_boarding',
    symbols: ['lean', 'pinch', 'gap'], red: 'warning', arrow: 'split' },
  zhengzhou: { fixedBand: 'marked-line', doorText: 'psd_courteous_boarding', warningText: 'psd_stop_bell',
    symbols: ['pinch', 'gap'], arrow: 'split' },
}

const WARNING_LABELS: Record<DoorWarningSymbol, MessageKey> = {
  gap: 'train_door_mind_gap', pinch: 'train_door_pinch',
  lean: 'train_door_no_leaning', touch: 'train_door_no_touch',
}

function drawBilingual(g: CanvasRenderingContext2D, key: MessageKey, x: number, y: number,
  width: number, colour: string, size: number): void {
  g.fillStyle = colour
  g.textAlign = 'center'
  g.font = `bold ${size}px "Microsoft YaHei", sans-serif`
  drawModelText(g, tForLanguage('zh-CN', key), x, y, width)
  g.font = `${Math.round(size * .62)}px sans-serif`
  drawModelText(g, tForLanguage('en', key), x, y + size, width)
}

function fillRoundedRect(g: CanvasRenderingContext2D, colour: string,
  x: number, y: number, width: number, height: number, radius: number): void {
  g.fillStyle = colour
  g.beginPath()
  g.roundRect(x, y, width, height, radius)
  g.fill()
}

function drawDiagonalBand(g: CanvasRenderingContext2D, colour: string): void {
  g.fillStyle = INK
  g.fillRect(0, 0, 1024, 128)
  g.fillStyle = colour
  // Use a period that divides the tile so long panes have a seamless repeat.
  for (let x = -64; x < 1024; x += 64) {
    g.beginPath()
    g.moveTo(x, 128)
    g.lineTo(x + 42, 0)
    g.lineTo(x + 74, 0)
    g.lineTo(x + 32, 128)
    g.closePath()
    g.fill()
  }
}

function drawHangzhouBand(g: CanvasRenderingContext2D): void {
  g.fillStyle = '#ebd391'
  g.fillRect(0, 0, 1024, 128)
  g.fillStyle = '#ac7414'
  for (let row = 0; row < 5; row++) {
    for (let x = 8; x < 1024; x += 16) {
      if (Math.abs(x - 512) < 76) continue
      g.beginPath()
      g.arc(x, 24 + row * 20, 5 - Math.abs(row - 2), 0, Math.PI * 2)
      g.fill()
    }
  }
  drawMetroMark(g, 512, 64, 94, '#9b670d', 'hangzhou')
}

function drawZhengzhouBand(g: CanvasRenderingContext2D, lineColour: string): void {
  g.fillStyle = '#f0f2f3'
  g.fillRect(0, 0, 1024, 128)
  g.fillStyle = lineColour
  g.fillRect(0, 0, 1024, 18)
  g.fillRect(0, 104, 1024, 24)
  drawMetroMark(g, 150, 62, 63, lineColour, 'zhengzhou')
  drawBilingual(g, 'psd_courteous_boarding', 524, 54, 550, INK, 30)
  g.strokeStyle = lineColour
  g.lineWidth = 9
  for (const x of [815, 851, 887]) {
    g.beginPath()
    g.moveTo(x, 42)
    g.lineTo(x + 22, 62)
    g.lineTo(x, 82)
    g.stroke()
  }
}

// Printed safety vinyl on the platform face of the glass (§5.9).
export function drawPsdBand(g: CanvasRenderingContext2D, city: CityPsdStyle = DEFAULT_CITY_STYLE, lineColour = DEFAULT_LINE): void {
  if (city !== 'guangzhou') {
    const style = CITY_VINYL[city]
    switch (style.fixedBand) {
      case 'hazard': return drawDiagonalBand(g, YELLOW)
      case 'slashed-line': return drawDiagonalBand(g, lineColour)
      case 'gold-dots': return drawHangzhouBand(g)
      case 'marked-line': return drawZhengzhouBand(g, lineColour)
      case 'yellow':
        g.fillStyle = YELLOW
        g.fillRect(0, 0, 1024, 128)
        drawBilingual(g, style.doorText, 512, 53, 970, INK, 40)
        return
      case 'line':
        g.fillStyle = lineColour
        g.fillRect(0, 0, 1024, 128)
        return
    }
  }
  g.fillStyle = RED
  g.fillRect(0, 0, 1024, 128)
  g.fillStyle = '#f5d62c'
  g.fillRect(0, 104, 1024, 24)
  g.fillStyle = '#fff4d8'
  g.textAlign = 'center'
  g.font = 'bold 36px "Microsoft YaHei", sans-serif'
  drawModelText(g, t('mind_the_gap_between_the_platform_and_train'), 512, 47, 980)
  g.font = '24px sans-serif'
  drawModelText(g, t('printed_mind_gap_full'), 512, 86, 980)
}

export function drawPsdDoorBand(g: CanvasRenderingContext2D, city: CityPsdStyle = DEFAULT_CITY_STYLE): void {
  if (city !== 'guangzhou') {
    const style = CITY_VINYL[city]
    g.fillStyle = style.red === 'band' ? RED : YELLOW
    g.fillRect(0, 0, 640, 128)
    drawBilingual(g, style.doorText, 320, 56, DOOR_BAND_TEXT_WIDTH, style.red === 'band' ? WHITE : INK, 40)
    return
  }
  g.fillStyle = '#f5d62c'
  g.fillRect(0, 0, 640, 128)
  g.fillStyle = RED
  g.fillRect(0, 104, 640, 24)
  g.fillStyle = INK
  g.textAlign = 'center'
  g.font = 'bold 36px "Microsoft YaHei", sans-serif'
  drawModelText(g, t('mind_the_gap_between_the_platform_and_train'), 320, 47, DOOR_BAND_TEXT_WIDTH)
  g.font = '22px sans-serif'
  g.fillText(t('printed_mind_gap'), 320, 86)
}

/** The raised thumb and the opposite glove sit behind the mascot's outline. */
function drawGuangzhouGloves(g: CanvasRenderingContext2D): void {
  g.lineJoin = 'round'
  g.lineCap = 'round'
  g.fillStyle = GLOVE
  g.strokeStyle = INK
  g.lineWidth = 8
  g.beginPath()
  g.moveTo(228, 303)
  g.bezierCurveTo(197, 300, 167, 289, 156, 273)
  g.bezierCurveTo(143, 254, 133, 225, 144, 207)
  g.bezierCurveTo(149, 198, 164, 198, 180, 205)
  g.bezierCurveTo(184, 190, 191, 163, 206, 157)
  g.bezierCurveTo(218, 152, 230, 160, 229, 172)
  g.bezierCurveTo(229, 183, 214, 198, 211, 216)
  g.bezierCurveTo(231, 223, 239, 239, 230, 261)
  g.lineTo(254, 276)
  g.closePath()
  g.fill()
  g.stroke()
  g.lineWidth = 5
  g.beginPath()
  g.moveTo(144, 216)
  g.bezierCurveTo(161, 225, 186, 235, 193, 222)
  g.quadraticCurveTo(196, 216, 180, 205)
  g.moveTo(146, 236)
  g.bezierCurveTo(166, 247, 195, 257, 195, 234)
  g.moveTo(154, 257)
  g.bezierCurveTo(175, 271, 201, 274, 198, 250)
  g.moveTo(169, 281)
  g.quadraticCurveTo(213, 294, 202, 269)
  g.moveTo(211, 216)
  g.quadraticCurveTo(199, 226, 207, 247)
  g.stroke()

  g.lineWidth = 8
  g.beginPath()
  g.moveTo(433, 355)
  g.bezierCurveTo(460, 346, 474, 363, 472, 377)
  g.bezierCurveTo(489, 383, 489, 405, 477, 416)
  g.bezierCurveTo(469, 426, 448, 428, 436, 415)
  g.lineTo(425, 381)
  g.closePath()
  g.fill()
  g.stroke()
  g.lineWidth = 5
  g.beginPath()
  g.moveTo(459, 376)
  g.quadraticCurveTo(469, 374, 474, 382)
  g.moveTo(463, 395)
  g.quadraticCurveTo(474, 393, 481, 400)
  g.stroke()
}

function drawGuangzhouWarning(g: CanvasRenderingContext2D): void {
  g.save()
  fillRoundedRect(g, YELLOW, 38, 6, 564, 144, 16)
  g.fillStyle = INK
  g.textAlign = 'center'
  g.font = 'bold 33px "Microsoft YaHei", sans-serif'
  drawModelText(g, t('psd_guangzhou_queue_at_arrows'), 320, 51, 532)
  drawModelText(g, t('psd_guangzhou_move_inside'), 320, 94, 532)
  g.font = '21px sans-serif'
  drawModelText(g, t('printed_psd_follow_arrows'), 320, 129, 536)

  fillRoundedRect(g, YELLOW, 8, 315, 624, 108, 26)
  g.fillStyle = RED
  g.font = 'bold 54px "Microsoft YaHei", sans-serif'
  drawModelText(g, t('psd_guangzhou_courteous'), 112, 385, 167)
  drawModelText(g, t('psd_guangzhou_ride_metro'), 555, 385, 132)
  drawGuangzhouGloves(g)

  g.beginPath()
  g.moveTo(320, 185)
  g.bezierCurveTo(371, 178, 423, 278, 445, 347)
  g.bezierCurveTo(481, 441, 402, 463, 320, 463)
  g.bezierCurveTo(238, 463, 159, 441, 195, 347)
  g.bezierCurveTo(217, 278, 269, 178, 320, 185)
  g.closePath()
  g.fillStyle = YELLOW
  g.strokeStyle = INK
  g.lineWidth = 16
  g.fill()
  g.stroke()

  g.fillStyle = '#dd8e22'
  g.beginPath()
  g.moveTo(275, 220)
  g.quadraticCurveTo(320, 189, 365, 220)
  g.lineTo(348, 251)
  g.lineTo(340, 228)
  g.lineTo(325, 260)
  g.lineTo(315, 232)
  g.lineTo(303, 251)
  g.lineTo(299, 223)
  g.lineTo(286, 244)
  g.closePath()
  g.fill()
  for (const x of [274, 365]) {
    g.beginPath()
    g.ellipse(x, 334, 39, 44, 0, 0, Math.PI * 2)
    g.fillStyle = '#ffffff'
    g.lineWidth = 7
    g.fill()
    g.stroke()
    g.beginPath()
    g.arc(x + 4, 330, 24, 0, Math.PI * 2)
    g.fillStyle = INK
    g.fill()
    g.beginPath()
    g.arc(x + 12, 319, 8, 0, Math.PI * 2)
    g.fillStyle = '#ffffff'
    g.fill()
  }
  g.beginPath()
  g.moveTo(289, 398)
  g.quadraticCurveTo(320, 409, 353, 394)
  g.bezierCurveTo(348, 436, 302, 439, 289, 398)
  g.closePath()
  g.fillStyle = WHITE
  g.fill()
  g.stroke()
  g.restore()
}

export function drawPsdWarning(g: CanvasRenderingContext2D, city: CityPsdStyle = DEFAULT_CITY_STYLE): void {
  if (city === 'guangzhou') return drawGuangzhouWarning(g)

  const style = CITY_VINYL[city]
  const warningColour = style.red === 'warning' ? RED : YELLOW
  fillRoundedRect(g, warningColour, 6, 42, 628, 138, 12)
  drawBilingual(g, style.warningText, 320, 104, 592, style.red === 'warning' ? WHITE : INK, 42)

  const tileWidth = Math.min(172, 588 / style.symbols.length)
  const first = (640 - tileWidth * style.symbols.length) / 2
  style.symbols.forEach((symbol, i) => {
    const x = first + (i + .5) * tileWidth
    fillRoundedRect(g, WHITE, x - tileWidth / 2 + 4, 204, tileWidth - 8, 221, 10)
    g.save()
    g.translate(x, 285)
    g.scale(1.8, 1.8)
    drawDoorWarningSymbol(g, 0, 0, symbol)
    g.restore()
    drawBilingual(g, WARNING_LABELS[symbol], x, 381, tileWidth - 20, INK, 24)
  })
}

export function drawPsdArrow(g: CanvasRenderingContext2D, sign: number, city: CityPsdStyle = DEFAULT_CITY_STYLE): void {
  g.strokeStyle = '#ffffff'
  g.lineWidth = 9
  g.beginPath()
  g.arc(128, 128, 115, 0, Math.PI * 2)
  g.stroke()
  g.fillStyle = '#ffffff'
  const arrow = city === 'guangzhou' ? undefined : CITY_VINYL[city].arrow
  for (const direction of arrow ? [-1, 1] : [sign]) {
    const point = (arrow === 'diamond' ? 95 : 74) * direction
    const base = (arrow ? 8 : -46) * direction
    g.beginPath()
    g.moveTo(128 + point, 128)
    g.lineTo(128 + base, 53)
    g.lineTo(128 + base, 203)
    g.closePath()
    g.fill()
  }
}
