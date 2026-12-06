import * as THREE from 'three'
import { tForLanguage, type MessageKey } from '../../../sim/i18n.ts'

// One atlas covers the printed stock, price rails and headers. Each cell has a
// gutter so neighbouring product colours stay out of the label's mip levels.
export const retailProducts = [
  ['retail_sea_salt', '#1379ae', '#f9dc83', 'chips'],
  ['retail_bbq', '#9d2b23', '#ffce75', 'chips'],
  ['retail_peas', '#29764a', '#d5e483', 'fruit'],
  ['retail_corn', '#edb422', '#fff3ac', 'chips'],
  ['retail_prawn', '#d95632', '#ffe3ad', 'chips'],
  ['retail_wafer', '#843d9c', '#f1bd7c', 'wafer'],
  ['retail_chocolate', '#512d27', '#d4a181', 'wafer'],
  ['retail_gummies', '#be386e', '#ffd6cb', 'fruit'],
  ['retail_oolong', '#643b1e', '#f5d994', 'leaf'],
  ['retail_matcha', '#3d7134', '#eff0b8', 'leaf'],
  ['retail_orange', '#f4871c', '#fff0a4', 'fruit'],
  ['retail_grape', '#55347f', '#e1bdeb', 'fruit'],
  ['retail_milk', '#287cb6', '#f5fcff', 'dairy'],
  ['retail_coffee', '#462e29', '#eabb88', 'fruit'],
  ['retail_soda', '#228671', '#effef4', 'fruit'],
  ['retail_yogurt', '#bb5566', '#fff0ef', 'dairy'],
  ['retail_milk_bread', '#985522', '#ffe4b2', 'bread'],
  ['retail_roll', '#b15a27', '#ffe3a9', 'bread'],
  ['retail_sandwich', '#2c7756', '#fff2ba', 'bread'],
  ['retail_rice_ball', '#345b52', '#f5f1dc', 'rice'],
] as const satisfies readonly (readonly [MessageKey, string, string, string])[]

const headers = [
  ['retail_bakery', '#79512f', '#ffe9bd'],
  ['retail_snacks', '#9c2628', '#ffdb83'],
  ['retail_chilled', '#126d6c', '#dbfbf1'],
  ['retail_hot', '#8c2920', '#ffe3a6'],
  ['retail_oden', '#b84629', '#fff0cb'],
  ['retail_offer', '#c72833', '#fff2c1'],
] as const satisfies readonly (readonly [MessageKey, string, string])[]

const shopProducts = [
  ['retail_vanilla_bar', '#2983b8', '#fff8df', 'icebar'],
  ['retail_choco_bar', '#542c1d', '#f5cb77', 'icebar'],
  ['retail_matcha_cup', '#3e7442', '#eef4cc', 'cup'],
  ['retail_berry_cone', '#c94c76', '#ffe4ec', 'cone'],
  ['retail_house_blend', '#9b744d', '#f6e7cb', 'bean'],
  ['retail_single_origin', '#2b5848', '#f2e6c8', 'bean'],
  ['retail_caramel_syrup', '#9a5422', '#ffe6b8', 'syrup'],
  ['retail_vanilla_syrup', '#256c6e', '#e7f8ef', 'syrup'],
  ['retail_artisan_tea', '#5a7853', '#f2ebd0', 'leaf'],
] as const satisfies readonly (readonly [MessageKey, string, string, string])[]

const bookCovers = [
  ['retail_book_metro', '#244d7a', '#f2d06b', 'grid'],
  ['retail_book_arch', '#a54a36', '#f6e8d2', 'arch'],
  ['retail_book_craft', '#e9e1cf', '#2f353b', 'circle'],
  ['retail_book_coffee', '#422c23', '#f2d7ad', 'cup'],
  ['retail_book_botany', '#345c44', '#dce6b3', 'leaf'],
] as const satisfies readonly (readonly [MessageKey, string, string, string])[]

const shopHeaders = [
  ['retail_ice_cream', '#1a6da8', '#e8f9ff'],
  ['retail_fresh_fruit', '#2d633b', '#f4efce'],
  ['retail_specialty_coffee', '#2e241f', '#ead4a8'],
  ['retail_artisan_pastry', '#7a3b2e', '#fce7c2'],
  ['retail_book_picks', '#373e52', '#f2d89b'],
  ['retail_new_season', '#2c3138', '#ece5d8'],
  ['retail_leather_goods', '#634d3d', '#f6e8d0'],
  ['retail_service_desk', '#243c54', '#edf3f8'],
] as const satisfies readonly (readonly [MessageKey, string, string])[]

const tagCards = [
  ['retail_fruit_apple', '#2b332e', '#d64e3d', '8.8'],
  ['retail_fruit_pear', '#2b332e', '#8bbd4a', '7.5'],
  ['retail_fruit_orange', '#2b332e', '#eb9632', '9.8'],
  ['retail_fruit_banana', '#2b332e', '#ecc43d', '6.5'],
  ['retail_fruit_grape', '#2b332e', '#8856a3', '16'],
  ['retail_fruit_berry', '#2b332e', '#d9455f', '22'],
  ['retail_croissant_tag', '#f7f1e3', '#a66b38', '18'],
  ['retail_boutique_tag', '#f4f2ec', '#333940', '299'],
] as const satisfies readonly (readonly [MessageKey, string, string, string])[]

export const retailPrint = {
  bakery: 20, snacks: 21, chilled: 22, hot: 23, oden: 24, offer: 25, price: 26,
  iceCreamVanilla: 32, iceCreamChoc: 33, iceCreamMatcha: 34, iceCreamBerry: 35,
  coffeeRoast: 36, coffeeSingle: 37, syrupCaramel: 38, syrupVanilla: 39,
  teaTin: 40, bookCity: 41, bookArch: 42, bookDesign: 43, bookCoffee: 44, bookBotany: 45,
  qrPay: 46, cafeMenuCard: 47,
  hdrIceCream: 48, hdrFreshFruit: 49, hdrCafe: 50, hdrPastry: 51,
  hdrBooks: 52, hdrApparel: 53, hdrBoutique: 54, hdrService: 55,
  fruitApple: 56, fruitPear: 57, fruitOrange: 58, fruitBanana: 59,
  fruitGrape: 60, fruitBerry: 61, pastryTag: 62, boutiqueTag: 63,
} as const
const cellSize = 128
const columns = 8
const rows = 8
const gutter = 3
const printWidth = cellSize - 2 * gutter
const printHeight = (tile: number) =>
  (tile >= retailPrint.price && tile < 32) || tile >= retailPrint.fruitApple ? 44
  : (tile >= retailPrint.bakery && tile < retailPrint.price) || (tile >= retailPrint.hdrIceCream && tile < retailPrint.fruitApple) ? 30
  : printWidth
export const retailAtlasSize = [columns * cellSize, rows * cellSize] as const

function text(ctx: CanvasRenderingContext2D, value: string, x: number, y: number, size: number, width: number, family = 'sans-serif'): void {
  ctx.font = `bold ${size}px ${family}`
  const measured = ctx.measureText?.(value)?.width ?? width
  if (measured > width) ctx.font = `bold ${size * width / measured}px ${family}`
  ctx.fillText(value, x, y)
}
const chineseFont = '"Retail CJK", "Microsoft YaHei", sans-serif'

function oval(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, angle: number, fill: string, shade = fill): void {
  const gradient = ctx.createLinearGradient?.(x, y - h, x + w / 2, y + h)
  gradient?.addColorStop(0, fill)
  gradient?.addColorStop(1, shade)
  ctx.fillStyle = gradient ?? fill
  ctx.beginPath()
  ctx.ellipse(x, y, w, h, angle, 0, Math.PI * 2)
  ctx.fill()
}

function foodArtwork(ctx: CanvasRenderingContext2D, style: string, accent: string): void {
  oval(ctx, 66, 99, 46, 15, -.03, '#fcf3d9', '#d3c4a1')
  if (style === 'chips' || style === 'bread' || style === 'wafer') {
    for (let i = 0; i < 4; i++) {
      const x = 39 + i * 15, y = 99 - (i % 2) * 12
      oval(ctx, x, y, style === 'bread' ? 17 : 14, style === 'wafer' ? 7 : 10, -.56 + i * .26, '#ffda86', '#9d4e1b')
      for (let j = 0; j < 3; j++) oval(ctx, x - 6 + j * 5, y - 3 + j, 3, 1, -.48, '#fff0bd', '#da9450')
    }
  } else if (style === 'rice') {
    ctx.fillStyle = '#f8f1db'
    ctx.beginPath()
    ctx.moveTo(43, 107); ctx.lineTo(64, 74); ctx.lineTo(87, 106); ctx.closePath(); ctx.fill()
    ctx.fillStyle = '#233b30'; ctx.fillRect(57, 91, 16, 17)
  } else if (style === 'leaf') {
    for (let i = 0; i < 3; i++) oval(ctx, 49 + i * 14, 93, 7, 16, -.9 + i * .8, '#b6d35c', '#376637')
  } else if (style === 'dairy') {
    for (let i = 0; i < 3; i++) oval(ctx, 47 + i * 17, 92 - i % 2 * 9, 10, 17, -.72 + i * .7, '#fff', accent)
  } else if (style === 'icebar') {
    ctx.fillStyle = '#d6a468'; ctx.fillRect(60, 102, 8, 18)
    oval(ctx, 64, 92, 18, 15, 0, '#fff7e4', '#d8c298')
    oval(ctx, 64, 86, 17, 8, 0, accent, '#6d3920')
  } else if (style === 'cup') {
    oval(ctx, 64, 102, 22, 8, 0, '#e8e2d2', '#b8ad96')
    ctx.fillStyle = '#f8f4e8'; ctx.fillRect(46, 86, 36, 16)
    oval(ctx, 64, 86, 18, 6, 0, accent, '#453022')
  } else if (style === 'cone') {
    ctx.fillStyle = '#dba45d'
    ctx.beginPath(); ctx.moveTo(52, 89); ctx.lineTo(76, 89); ctx.lineTo(64, 114); ctx.closePath(); ctx.fill()
    oval(ctx, 64, 85, 16, 12, 0, '#fff2f6', accent)
  } else if (style === 'bean') {
    for (const [bx, by, a] of [[52, 95, -.45], [72, 92, .45], [63, 103, .15]] as const) {
      oval(ctx, bx, by, 12, 8, a, '#5c3823', '#2d190e')
      ctx.fillStyle = '#c9a67d'; ctx.fillRect(bx - 5, by - 1, 10, 2)
    }
  } else if (style === 'syrup') {
    oval(ctx, 64, 94, 14, 18, 0, accent, '#7a451a')
    oval(ctx, 59, 89, 4, 8, -.2, '#ffffff99', '#ffffff00')
  } else {
    for (let i = 0; i < 4; i++) oval(ctx, 42 + i * 15, 97 - i % 2 * 10, 10, 10, 0, accent, '#ab5a38')
    oval(ctx, 75, 79, 10, 3, -.45, '#a0bb56', '#397047')
  }
}

function drawHeaderTile(ctx: CanvasRenderingContext2D, index: number, key: MessageKey, color: string, accent: string): void {
  ctx.save()
  ctx.translate(index % columns * cellSize, Math.floor(index / columns) * cellSize)
  ctx.fillStyle = color; ctx.fillRect(0, 0, 128, 128)
  ctx.fillStyle = accent; ctx.fillRect(0, 50, 128, 1); ctx.fillRect(0, 77, 128, 1)
  oval(ctx, 20, 64, 8, 8, 0, accent)
  oval(ctx, 20, 64, 5, 5, 0, color)
  ctx.fillStyle = accent
  text(ctx, tForLanguage('zh-CN', key), 35, 63, 11, 84, chineseFont)
  text(ctx, tForLanguage('en', key), 35, 74, 9, 84)
  ctx.restore()
}

function drawBookCoverTile(ctx: CanvasRenderingContext2D, index: number, key: MessageKey, color: string, accent: string, motif: string): void {
  ctx.save()
  ctx.translate(index % columns * cellSize, Math.floor(index / columns) * cellSize)
  ctx.fillStyle = color; ctx.fillRect(0, 0, cellSize, cellSize)
  const lightCover = color === '#e9e1cf'
  const ink = lightCover ? '#262b30' : '#f8f4ea'
  ctx.fillStyle = '#00000028'; ctx.fillRect(0, 0, 10, cellSize)
  ctx.fillStyle = accent; ctx.fillRect(16, 14, 96, 3); ctx.fillRect(16, 110, 96, 2)
  ctx.textAlign = 'center'
  ctx.fillStyle = ink
  text(ctx, tForLanguage('zh-CN', key), 66, 40, 22, 94, chineseFont)
  ctx.fillStyle = accent
  text(ctx, tForLanguage('en', key), 66, 56, 10, 94)
  if (motif === 'grid') {
    ctx.fillStyle = accent
    for (let k = 0; k < 4; k++) ctx.fillRect(26 + k * 22, 66, 4, 38)
    for (let k = 0; k < 3; k++) ctx.fillRect(22, 72 + k * 12, 84, 4)
  } else if (motif === 'arch') {
    ctx.fillStyle = accent
    ctx.fillRect(42, 78, 48, 28)
    oval(ctx, 66, 78, 24, 16, 0, accent)
    ctx.fillStyle = color
    ctx.fillRect(52, 84, 28, 22)
    oval(ctx, 66, 84, 14, 10, 0, color)
  } else if (motif === 'circle') {
    oval(ctx, 66, 84, 22, 22, 0, accent)
    oval(ctx, 66, 84, 13, 13, 0, '#c89b52')
  } else if (motif === 'cup') {
    foodArtwork(ctx, 'cup', accent)
  } else {
    for (let i = 0; i < 3; i++) oval(ctx, 50 + i * 16, 86, 8, 17, -.8 + i * .75, accent, '#244530')
  }
  ctx.restore()
}

function drawQrTile(ctx: CanvasRenderingContext2D, index: number): void {
  ctx.save()
  ctx.translate(index % columns * cellSize, Math.floor(index / columns) * cellSize)
  ctx.fillStyle = '#f8f9fb'; ctx.fillRect(0, 0, cellSize, cellSize)
  ctx.fillStyle = '#1b6aa8'; ctx.fillRect(0, 0, cellSize, 28)
  ctx.fillStyle = '#20965f'; ctx.fillRect(64, 0, 64, 28)
  ctx.textAlign = 'center'; ctx.fillStyle = '#ffffff'
  text(ctx, tForLanguage('zh-CN', 'retail_scan_pay'), 64, 21, 16, 112, chineseFont)
  // Deterministic 11x11 QR matrix with three corner finder patterns.
  const cell = 6, ox = 31, oy = 36
  ctx.fillStyle = '#1a2026'
  const finder = (gx: number, gy: number) => {
    ctx.fillRect(ox + gx * cell, oy + gy * cell, cell * 3, cell * 3)
    ctx.fillStyle = '#f8f9fb'
    ctx.fillRect(ox + (gx + .5) * cell, oy + (gy + .5) * cell, cell * 2, cell * 2)
    ctx.fillStyle = '#1a2026'
    ctx.fillRect(ox + (gx + 1) * cell, oy + (gy + 1) * cell, cell, cell)
  }
  finder(0, 0); finder(8, 0); finder(0, 8)
  for (let r = 0; r < 11; r++) for (let c = 0; c < 11; c++) {
    if ((r < 4 && c < 4) || (r < 4 && c > 6) || (r > 6 && c < 4)) continue
    if (((r * 7 + c * 11 + r * c) % 5) < 2) ctx.fillRect(ox + c * cell, oy + r * cell, cell - 1, cell - 1)
  }
  ctx.fillStyle = '#33414d'
  text(ctx, tForLanguage('en', 'retail_scan_pay'), 64, 117, 11, 110)
  ctx.restore()
}

function drawCafeMenuTile(ctx: CanvasRenderingContext2D, index: number): void {
  ctx.save()
  ctx.translate(index % columns * cellSize, Math.floor(index / columns) * cellSize)
  ctx.fillStyle = '#232220'; ctx.fillRect(0, 0, cellSize, cellSize)
  ctx.fillStyle = '#d4b47c'; ctx.fillRect(10, 10, 108, 2); ctx.fillRect(10, 116, 108, 2)
  ctx.textAlign = 'center'
  ctx.fillStyle = '#f4e7cb'
  text(ctx, tForLanguage('zh-CN', 'retail_daily_menu'), 64, 34, 20, 100, chineseFont)
  ctx.fillStyle = '#c9a96f'
  text(ctx, tForLanguage('en', 'retail_daily_menu'), 64, 48, 10, 100)
  const items: readonly [MessageKey, string][] = [
    ['retail_coffee', '24'], ['retail_matcha', '28'], ['retail_milk', '26'], ['retail_croissant_tag', '18'],
  ]
  ctx.textAlign = 'left'
  items.forEach(([key, price], row) => {
    const y = 66 + row * 13
    ctx.fillStyle = '#e7dfcf'
    text(ctx, tForLanguage('zh-CN', key), 16, y, 10, 62, chineseFont)
    ctx.fillStyle = '#8b7b63'
    for (let x = 78; x < 92; x += 4) ctx.fillRect(x, y - 3, 2, 1)
    ctx.fillStyle = '#e6c585'
    text(ctx, price, 95, y, 10, 20)
  })
  ctx.restore()
}

export function drawRetailAtlas(ctx: CanvasRenderingContext2D): void {
  for (const [i, [key, color, accent, style]] of retailProducts.entries()) {
    ctx.save()
    ctx.translate(i % columns * cellSize, Math.floor(i / columns) * cellSize)
    ctx.fillStyle = color
    ctx.fillRect(0, 0, cellSize, cellSize)
    const shine = ctx.createLinearGradient?.(0, 0, cellSize, 0)
    if (shine) {
      shine.addColorStop(0, '#ffffff00'); shine.addColorStop(.24, '#ffffff26'); shine.addColorStop(1, '#00000054')
      ctx.fillStyle = shine; ctx.fillRect(0, 0, cellSize, cellSize)
    }
    ctx.fillStyle = accent
    ctx.beginPath()
    ctx.moveTo(0, 74); ctx.quadraticCurveTo(66, 35, 128, 64); ctx.lineTo(128, 115); ctx.lineTo(0, 115); ctx.fill()
    ctx.textAlign = 'center'
    ctx.fillStyle = '#fffdf0'
    text(ctx, tForLanguage('zh-CN', key), 64, 39, 26, 112, chineseFont)
    ctx.fillStyle = '#221e1a'
    text(ctx, tForLanguage('en', key), 64, 69, 13, 112)
    foodArtwork(ctx, style, accent)
    for (let x = 8; x < 122; x += 5) {
      ctx.fillStyle = x % 3 ? '#ffffff65' : '#00000065'
      ctx.fillRect(x, 8, 1, 6); ctx.fillRect(x, 116, 1, 4)
    }
    ctx.restore()
  }
  for (const [i, [key, color, accent]] of headers.entries()) {
    drawHeaderTile(ctx, retailPrint.bakery + i, key, color, accent)
  }
  for (let i = 0; i < 6; i++) {
    const index = retailPrint.price + i
    ctx.save()
    ctx.translate(index % columns * cellSize, Math.floor(index / columns) * cellSize)
    ctx.fillStyle = '#f5f1e7'; ctx.fillRect(0, 0, cellSize, cellSize)
    ctx.fillStyle = i % 3 ? '#2c7878' : '#b03a2d'; ctx.fillRect(6, 43, 116, 5)
    ctx.fillStyle = '#222927'
    text(ctx, String([6, 12, 9.5, 15, 8, 11][i]), 8, 74, 25, 72)
    for (let x = 83; x < 119; x += 3) ctx.fillRect(x, 53, x % 4 ? 1 : 2, 21)
    for (let x = 9; x < 119; x += 16) ctx.fillRect(x, 79, 11, 2)
    ctx.restore()
  }
  for (const [i, [key, color, accent, style]] of shopProducts.entries()) {
    const index = retailPrint.iceCreamVanilla + i
    ctx.save()
    ctx.translate(index % columns * cellSize, Math.floor(index / columns) * cellSize)
    ctx.fillStyle = color; ctx.fillRect(0, 0, cellSize, cellSize)
    const shine = ctx.createLinearGradient?.(0, 0, cellSize, 0)
    if (shine) {
      shine.addColorStop(0, '#ffffff00'); shine.addColorStop(.24, '#ffffff22'); shine.addColorStop(1, '#00000048')
      ctx.fillStyle = shine; ctx.fillRect(0, 0, cellSize, cellSize)
    }
    ctx.fillStyle = accent
    ctx.fillRect(0, 60, cellSize, 56)
    ctx.textAlign = 'center'
    ctx.fillStyle = '#fffdf2'
    text(ctx, tForLanguage('zh-CN', key), 64, 35, 22, 110, chineseFont)
    ctx.fillStyle = '#241f1a'
    text(ctx, tForLanguage('en', key), 64, 56, 12, 110)
    foodArtwork(ctx, style, accent)
    ctx.restore()
  }
  for (const [i, [key, color, accent, motif]] of bookCovers.entries()) {
    drawBookCoverTile(ctx, retailPrint.bookCity + i, key, color, accent, motif)
  }
  drawQrTile(ctx, retailPrint.qrPay)
  drawCafeMenuTile(ctx, retailPrint.cafeMenuCard)
  for (const [i, [key, color, accent]] of shopHeaders.entries()) {
    drawHeaderTile(ctx, retailPrint.hdrIceCream + i, key, color, accent)
  }
  for (const [i, [key, bg, accent, price]] of tagCards.entries()) {
    const index = retailPrint.fruitApple + i
    const dark = bg.startsWith('#2')
    ctx.save()
    ctx.translate(index % columns * cellSize, Math.floor(index / columns) * cellSize)
    ctx.fillStyle = bg; ctx.fillRect(0, 0, cellSize, cellSize)
    ctx.fillStyle = accent; ctx.fillRect(6, 43, 116, 4)
    ctx.fillStyle = dark ? '#f7f3e3' : '#232729'
    text(ctx, tForLanguage('zh-CN', key), 8, 66, 16, 68, chineseFont)
    ctx.fillStyle = dark ? '#c7ccb8' : '#6b675e'
    text(ctx, tForLanguage('en', key), 8, 80, 9, 68)
    ctx.textAlign = 'right'
    ctx.fillStyle = dark ? '#ffe28a' : accent
    text(ctx, price, 120, 75, 22, 42)
    ctx.restore()
  }
}

/** One mesh per fixture for every printed label, including bottle wraps. */
export class RetailDecals {
  private readonly vertices: number[] = []
  private readonly uvs: number[] = []
  private readonly indices: number[] = []

  get hasDecals(): boolean { return this.indices.length > 0 }

  face(tile: number, x: number, y: number, z: number, width: number, height: number): void {
    const metresPerPixel = Math.min(width / printWidth, height / printHeight(tile))
    const half = printWidth * metresPerPixel / 2
    this.strip(tile, z, printHeight(tile) * metresPerPixel, [[x - half, y], [x + half, y]], [0, 1])
  }

  faceBack(tile: number, x: number, y: number, z: number, width: number, height: number): void {
    const metresPerPixel = Math.min(width / printWidth, height / printHeight(tile))
    const half = printWidth * metresPerPixel / 2
    this.strip(tile, z, printHeight(tile) * metresPerPixel, [[x + half, y], [x - half, y]], [0, 1])
  }

  /** Horizontal decal facing +z, readable from the front (-y) approach. */
  top(tile: number, x: number, y: number, z: number, width: number, depth: number): void {
    const metresPerPixel = Math.min(width / printWidth, depth / printHeight(tile))
    const halfW = printWidth * metresPerPixel / 2
    const halfD = printHeight(tile) * metresPerPixel / 2
    const tileX = tile % columns * cellSize, tileY = Math.floor(tile / columns) * cellSize
    const halfPixels = printHeight(tile) / 2
    const u0 = (tileX + gutter) / retailAtlasSize[0]
    const u1 = (tileX + gutter + printWidth) / retailAtlasSize[0]
    const vBot = 1 - (tileY + cellSize / 2 + halfPixels) / retailAtlasSize[1]
    const vTop = 1 - (tileY + cellSize / 2 - halfPixels) / retailAtlasSize[1]
    const start = this.vertices.length / 3
    this.vertices.push(
      x - halfW, y - halfD, z,
      x - halfW, y + halfD, z,
      x + halfW, y - halfD, z,
      x + halfW, y + halfD, z,
    )
    this.uvs.push(u0, vBot, u0, vTop, u1, vBot, u1, vTop)
    this.indices.push(start, start + 2, start + 3, start, start + 3, start + 1)
  }

  /** Front (-y) decal leaning back by tiltX radians (top shifts toward +y). */
  tiltedFace(tile: number, x: number, y: number, z: number, width: number, height: number, tiltX: number): void {
    const metresPerPixel = Math.min(width / printWidth, height / printHeight(tile))
    const halfW = printWidth * metresPerPixel / 2
    const halfH = printHeight(tile) * metresPerPixel / 2
    const dy = Math.sin(tiltX) * halfH, dz = Math.cos(tiltX) * halfH
    const tileX = tile % columns * cellSize, tileY = Math.floor(tile / columns) * cellSize
    const halfPixels = printHeight(tile) / 2
    const u0 = (tileX + gutter) / retailAtlasSize[0]
    const u1 = (tileX + gutter + printWidth) / retailAtlasSize[0]
    const vBot = 1 - (tileY + cellSize / 2 + halfPixels) / retailAtlasSize[1]
    const vTop = 1 - (tileY + cellSize / 2 - halfPixels) / retailAtlasSize[1]
    const start = this.vertices.length / 3
    this.vertices.push(
      x - halfW, y - dy, z - dz,
      x - halfW, y + dy, z + dz,
      x + halfW, y - dy, z - dz,
      x + halfW, y + dy, z + dz,
    )
    this.uvs.push(u0, vBot, u0, vTop, u1, vBot, u1, vTop)
    this.indices.push(start, start + 2, start + 3, start, start + 3, start + 1)
  }

  wrap(tile: number, x: number, y: number, z: number, w: number, d: number, height: number): void {
    const points = Array.from({ length: 7 }, (_, i) => {
      const angle = (i - 3) * Math.PI / 6
      return [x + Math.sin(angle) * w / 2, y - Math.cos(angle) * d / 2]
    })
    const lengths = [0]
    for (let i = 1; i < points.length; i++) {
      const [x0, y0] = points[i - 1]!, [x1, y1] = points[i]!
      lengths.push(lengths[i - 1]! + Math.hypot(x1! - x0!, y1! - y0!))
    }
    const arc = lengths.at(-1)!
    const width = Math.min(arc, height * printWidth / printHeight(tile))
    const from = (arc - width) / 2, to = from + width
    const fitted: number[][] = [], fractions: number[] = []
    for (let i = 1; i < lengths.length; i++) {
      const start = lengths[i - 1]!, end = lengths[i]!
      for (const distance of [Math.max(start, from), Math.min(end, to)]) {
        if (distance < start || distance > end || distance < from || distance > to) continue
        const fraction = (distance - from) / width
        if (fractions.at(-1) === fraction) continue
        const t = (distance - start) / (end - start)
        const [x0, y0] = points[i - 1]!, [x1, y1] = points[i]!
        fitted.push([THREE.MathUtils.lerp(x0!, x1!, t), THREE.MathUtils.lerp(y0!, y1!, t)])
        fractions.push(fraction)
      }
    }
    this.strip(tile, z, width * printHeight(tile) / printWidth, fitted, fractions)
  }

  private strip(tile: number, z: number, height: number, points: readonly (readonly number[])[], fractions: readonly number[]): void {
    const tileX = tile % columns * cellSize, tileY = Math.floor(tile / columns) * cellSize
    const start = this.vertices.length / 3
    const halfPixels = printHeight(tile) / 2
    points.forEach(([x, y], i) => {
      this.vertices.push(x!, y!, z - height / 2, x!, y!, z + height / 2)
      const u = (tileX + gutter + printWidth * fractions[i]!) / retailAtlasSize[0]
      this.uvs.push(u, 1 - (tileY + cellSize / 2 + halfPixels) / retailAtlasSize[1], u, 1 - (tileY + cellSize / 2 - halfPixels) / retailAtlasSize[1])
      if (i > 0) {
        const right = start + i * 2
        this.indices.push(right - 2, right, right + 1, right - 2, right + 1, right - 1)
      }
    })
  }

  addTo(group: THREE.Group, material: THREE.Material, name = 'retail-printed-labels'): THREE.Mesh {
    const geometry = new THREE.BufferGeometry()
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(this.vertices, 3))
    geometry.setAttribute('uv', new THREE.Float32BufferAttribute(this.uvs, 2))
    geometry.setIndex(this.indices)
    geometry.computeVertexNormals()
    const mesh = new THREE.Mesh(geometry, material)
    mesh.name = name
    group.add(mesh)
    return mesh
  }
}
