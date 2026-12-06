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

export const retailPrint = { bakery: 20, snacks: 21, chilled: 22, hot: 23, oden: 24, offer: 25, price: 26 } as const
const cellSize = 128
const columns = 8
const rows = 4
const gutter = 3
export const retailAtlasSize = [columns * cellSize, rows * cellSize] as const

function oval(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, angle: number, fill: string, shade = fill): void {
  const gradient = ctx.createLinearGradient(x, y - h, x + w / 2, y + h)
  gradient.addColorStop(0, fill)
  gradient.addColorStop(1, shade)
  ctx.fillStyle = gradient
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
  } else {
    for (let i = 0; i < 4; i++) oval(ctx, 42 + i * 15, 97 - i % 2 * 10, 10, 10, 0, accent, '#ab5a38')
    oval(ctx, 75, 79, 10, 3, -.45, '#a0bb56', '#397047')
  }
}

export function drawRetailAtlas(ctx: CanvasRenderingContext2D): void {
  for (const [i, [key, color, accent, style]] of retailProducts.entries()) {
    ctx.save()
    ctx.translate(i % columns * cellSize, Math.floor(i / columns) * cellSize)
    ctx.fillStyle = color
    ctx.fillRect(0, 0, cellSize, cellSize)
    const shine = ctx.createLinearGradient(0, 0, cellSize, 0)
    shine.addColorStop(0, '#ffffff00'); shine.addColorStop(.24, '#ffffff26'); shine.addColorStop(1, '#00000054')
    ctx.fillStyle = shine; ctx.fillRect(0, 0, cellSize, cellSize)
    ctx.fillStyle = accent
    ctx.beginPath()
    ctx.moveTo(0, 74); ctx.quadraticCurveTo(66, 35, 128, 64); ctx.lineTo(128, 115); ctx.lineTo(0, 115); ctx.fill()
    ctx.textAlign = 'center'
    ctx.fillStyle = '#fffdf0'; ctx.font = 'bold 26px sans-serif'
    ctx.fillText(tForLanguage('zh-CN', key), 64, 39, 112)
    ctx.fillStyle = '#221e1a'; ctx.font = 'bold 13px sans-serif'
    ctx.fillText(tForLanguage('en', key), 64, 69, 112)
    foodArtwork(ctx, style, accent)
    for (let x = 8; x < 122; x += 5) {
      ctx.fillStyle = x % 3 ? '#ffffff65' : '#00000065'
      ctx.fillRect(x, 8, 1, 6); ctx.fillRect(x, 116, 1, 4)
    }
    ctx.restore()
  }
  for (const [i, [key, color, accent]] of headers.entries()) {
    const index = retailPrint.bakery + i
    ctx.save()
    ctx.translate(index % columns * cellSize, Math.floor(index / columns) * cellSize)
    ctx.fillStyle = color; ctx.fillRect(0, 0, 128, 128)
    ctx.fillStyle = accent; ctx.fillRect(0, 8, 128, 6); ctx.fillRect(0, 114, 128, 6)
    oval(ctx, 25, 64, 14, 32, -.12, accent)
    oval(ctx, 25, 64, 8, 20, -.12, color)
    ctx.fillStyle = accent; ctx.font = 'bold 25px sans-serif'
    ctx.fillText(tForLanguage('zh-CN', key), 46, 62, 74)
    ctx.font = 'bold 18px sans-serif'
    ctx.fillText(tForLanguage('en', key), 46, 91, 74)
    ctx.restore()
  }
  for (let i = 0; i < 6; i++) {
    const index = retailPrint.price + i
    ctx.save()
    ctx.translate(index % columns * cellSize, Math.floor(index / columns) * cellSize)
    ctx.fillStyle = '#f5f1e7'; ctx.fillRect(0, 0, cellSize, cellSize)
    ctx.fillStyle = i % 3 ? '#2c7878' : '#b03a2d'; ctx.fillRect(6, 10, 116, 15)
    ctx.fillStyle = '#222927'; ctx.font = 'bold 46px sans-serif'
    ctx.fillText(String([6, 12, 9.5, 15, 8, 11][i]), 8, 79, 72)
    for (let x = 83; x < 119; x += 3) ctx.fillRect(x, 37, x % 4 ? 1 : 2, 46)
    for (let x = 9; x < 119; x += 16) ctx.fillRect(x, 98, 11, 5)
    ctx.restore()
  }
}

/** One mesh per fixture for every printed label, including bottle wraps. */
export class RetailDecals {
  private readonly vertices: number[] = []
  private readonly uvs: number[] = []
  private readonly indices: number[] = []

  face(tile: number, x: number, y: number, z: number, width: number, height: number): void {
    this.strip(tile, z, height, [[x - width / 2, y], [x + width / 2, y]])
  }

  wrap(tile: number, x: number, y: number, z: number, w: number, d: number, height: number): void {
    const points = Array.from({ length: 7 }, (_, i) => {
      const angle = (i - 3) * Math.PI / 6
      return [x + Math.sin(angle) * w / 2, y - Math.cos(angle) * d / 2]
    })
    this.strip(tile, z, height, points)
  }

  private strip(tile: number, z: number, height: number, points: readonly (readonly number[])[]): void {
    const tileX = tile % columns * cellSize, tileY = Math.floor(tile / columns) * cellSize
    const start = this.vertices.length / 3
    points.forEach(([x, y], i) => {
      this.vertices.push(x!, y!, z - height / 2, x!, y!, z + height / 2)
      const u = (tileX + gutter + (cellSize - 2 * gutter) * i / (points.length - 1)) / retailAtlasSize[0]
      this.uvs.push(u, 1 - (tileY + cellSize - gutter) / retailAtlasSize[1], u, 1 - (tileY + gutter) / retailAtlasSize[1])
      if (i > 0) {
        const right = start + i * 2
        this.indices.push(right - 2, right, right + 1, right - 2, right + 1, right - 1)
      }
    })
  }

  addTo(group: THREE.Group, material: THREE.Material): void {
    const geometry = new THREE.BufferGeometry()
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(this.vertices, 3))
    geometry.setAttribute('uv', new THREE.Float32BufferAttribute(this.uvs, 2))
    geometry.setIndex(this.indices)
    geometry.computeVertexNormals()
    const mesh = new THREE.Mesh(geometry, material)
    mesh.name = 'retail-printed-labels'
    group.add(mesh)
  }
}
