import * as THREE from 'three'
import type { ModelMaterials } from '../PieceBuilder.ts'
import { stockBatch, stockCylinder, stockSphere, type StockPart } from './ShopStock.ts'
import { RetailDecals, retailPrint, retailProducts } from './RetailArt.ts'
import { isHighDetail, isLowDetail, tierSegments } from '../tierGeometry.ts'

const colorOf = (tile: number) => Number.parseInt(retailProducts[tile]![1].slice(1), 16)

function pillowBag(): THREE.BufferGeometry {
  const outline = new THREE.Shape()
  outline.moveTo(-.44, -.46)
  outline.lineTo(.44, -.46)
  outline.quadraticCurveTo(.37, 0, .44, .46)
  outline.lineTo(-.44, .46)
  outline.quadraticCurveTo(-.37, 0, -.44, -.46)
  if (isHighDetail()) {
    return new THREE.ExtrudeGeometry(outline, {
      depth: .58, bevelThickness: .21, bevelSize: .04, bevelSegments: 2, curveSegments: 4, steps: 1,
    }).rotateX(Math.PI / 2).translate(0, .29, 0)
  }
  return new THREE.ExtrudeGeometry(outline, {
    depth: .96, bevelEnabled: false, curveSegments: 2, steps: 1,
  }).rotateX(Math.PI / 2).translate(0, .48, 0)
}

function bottle(): THREE.BufferGeometry {
  const profile = [[0, -.5], [.38, -.5], [.5, -.43], [.5, .17], [.45, .26], [.23, .41], [.22, .5], [0, .5]]
  return new THREE.LatheGeometry(profile.map(([r, z]) => new THREE.Vector2(r, z)), tierSegments(20, 6, 4)).rotateX(Math.PI / 2)
}

function sandwich(): THREE.BufferGeometry {
  const outline = new THREE.Shape()
  outline.moveTo(-.48, -.48)
  outline.lineTo(.48, -.48)
  outline.lineTo(0, .48)
  if (isHighDetail()) {
    return new THREE.ExtrudeGeometry(outline, {
      depth: .9, bevelThickness: .05, bevelSize: .012, bevelSegments: 1,
    }).rotateX(Math.PI / 2).translate(0, .45, 0)
  }
  return new THREE.ExtrudeGeometry(outline, {
    depth: 1, bevelEnabled: false,
  }).rotateX(Math.PI / 2).translate(0, .5, 0)
}

/** Stock is batched by package silhouette, with a shared print mesh for all labels. */
export class ConvenienceStock {
  readonly prints = new RetailDecals()
  private readonly packagePrints = new RetailDecals()
  private readonly pricePrints = new RetailDecals()
  private readonly bags: StockPart[] = []
  private readonly boxes: StockPart[] = []
  private readonly bottles: StockPart[] = []
  private readonly cans: StockPart[] = []
  private readonly bread: StockPart[] = []
  private readonly meals: StockPart[] = []
  private readonly seals: StockPart[] = []
  private readonly tops: StockPart[] = []

  snack(tile: number, x: number, y: number, base: number, w: number, d: number, h: number): void {
    if (isLowDetail()) return
    const box = tile === 5 || tile === 6
    const color = colorOf(tile)
    const batch = box ? this.boxes : this.bags
    batch.push({ x, y, z: base + h / 2, w, d, h, color })
    this.packagePrints.face(tile, x, y - d * .5 - .0008, base + h * .50, w * (box ? .92 : .75), h * .87)
    if (!box && isHighDetail()) for (const end of [.022, .978]) {
      this.seals.push({ x, y: y - d * .07, z: base + h * end, w: w * .93, d: d * .59, h: .006, color })
    }
  }

  drink(tile: number, x: number, y: number, base: number, w: number, h: number): void {
    if (isLowDetail()) return
    const color = colorOf(tile)
    const carton = tile === 12, can = tile === 13 || tile === 14
    if (carton) {
      this.boxes.push({ x, y, z: base + h * .5, w, d: w, h, color: 0xecebef })
      this.packagePrints.face(tile, x, y - w * .5 - .0008, base + h * .45, w * .94, h * .78)
      if (isHighDetail()) this.seals.push({ x, y, z: base + h, w: w * .88, d: .008, h: .012, color })
    } else {
      const body = { x, y, z: base + h / 2, w, d: w, h, color }
      if (can) this.cans.push(body)
      else this.bottles.push({ ...body, color: tile === 15 ? 0xece5db : color })
      this.packagePrints.wrap(tile, x, y, base + h * .46, w + .002, w + .002, h * (can ? .87 : .5))
    }
    this.tops.push({ x, y, z: base + h + .006, w: w * (can ? .96 : .47), d: w * (can ? .96 : .47), h: can ? .009 : .016,
      color: can ? 0xc9d2d3 : tile === 9 ? 0x597248 : 0xf4f4eb })
    if (can && isHighDetail()) this.seals.push({ x, y: y + .008, z: base + h + .012, w: .017, d: .025, h: .003, color: 0x7c8787 })
  }

  bakery(tile: number, x: number, y: number, base: number, w: number, d: number, h: number): void {
    if (isLowDetail()) return
    this.bread.push({ x, y, z: base + h / 2, w, d, h, color: tile === 16 ? 0xe5b575 : 0xc5843c })
    if (isHighDetail()) this.seals.push({ x, y, z: base + h + .006, w: w * .24, d: .022, h: .017, color: tile === 16 ? 0xf0dcc4 : 0xead0a7 })
    this.packagePrints.wrap(tile, x, y, base + .5 * h, w * 1.025, d * 1.025, h * .43)
  }

  readyMeal(tile: number, x: number, y: number, base: number): void {
    if (isLowDetail()) return
    this.meals.push({ x, y, z: base + .09, w: .094, d: .097, h: .18, color: tile === 18 ? 0xe8d19e : 0xe7e8df })
    if (isHighDetail()) this.seals.push({ x, y, z: base + .04, w: .05, d: .101, h: .022, color: tile === 18 ? 0xe3a334 : 0x293f33 })
    this.packagePrints.face(tile, x, y - .051, base + .103, .035, .052)
  }

  prices(y: number, z: number, width: number, facings: number, row = 0): void {
    if (isLowDetail()) return
    const pitch = width / facings
    for (let i = 0; i < facings; i++) {
      this.pricePrints.face(retailPrint.price + (i + row * 2) % 6, -width / 2 + pitch * (i + .5), y, z, pitch * .72, .029)
    }
  }

  addTo(group: THREE.Group, mats: ModelMaterials, lit?: 'cold' | 'warm'): void {
    const goodsMat = lit === 'cold' ? mats.retailColdGoods : lit === 'warm' ? mats.retailWarmGoods : mats.shelfGoods
    const printMat = lit === 'cold' ? mats.retailColdPrint : lit === 'warm' ? mats.retailWarmPrint : mats.retailPrint
    if (!isLowDetail()) {
      if (this.bags.length) stockBatch(group, goodsMat, 'stock-bags', this.bags, pillowBag())
      if (this.boxes.length) stockBatch(group, goodsMat, 'stock-packages', this.boxes)
      if (this.bottles.length) stockBatch(group, goodsMat, 'stock-bottles', this.bottles, bottle())
      if (this.cans.length) stockBatch(group, goodsMat, 'stock-cans', this.cans, stockCylinder())
      if (this.bread.length) stockBatch(group, goodsMat, 'stock-bread', this.bread, stockSphere())
      if (this.meals.length) stockBatch(group, goodsMat, 'stock-meals', this.meals, sandwich())
      if (this.seals.length) stockBatch(group, goodsMat, 'stock-seals', this.seals)
      if (this.tops.length) stockBatch(group, goodsMat, 'stock-caps', this.tops, stockCylinder())
    }
    this.prints.addTo(group, printMat)
    if (!isLowDetail()) {
      if (this.pricePrints.hasDecals) this.pricePrints.addTo(group, printMat, 'retail-price-labels')
      if (this.packagePrints.hasDecals) this.packagePrints.addTo(group, printMat, 'stock-printed-labels')
    }
  }
}
