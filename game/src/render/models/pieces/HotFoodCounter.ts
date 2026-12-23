import * as THREE from 'three'
import { type ModelMaterials, slab } from '../PieceBuilder.ts'
import { isHighDetail, isLowDetail, tierPanelGeometry } from '../tierGeometry.ts'
import { RetailDecals, retailPrint } from './RetailArt.ts'
import { stockBatch, stockCylinder, stockSphere, type StockPart } from './ShopStock.ts'
import { shelfSpec } from '../../../sim/shelves.ts'
import { convenienceWorktop } from './ConvenienceWorktop.ts'

/** Floor-standing counter with either a compartmented oden warmer or a display oven. */
export function buildHotFoodCounter(g: THREE.Group, mats: ModelMaterials, variant: 'oden-counter' | 'oven-counter'): void {
  const h = shelfSpec(variant).height, oden = variant === 'oden-counter'
  const low = isLowDetail(), high = isHighDetail()
  const art = new RetailDecals()
  const baseFoods: StockPart[] = [], roundFoods: StockPart[] = [], toppings: StockPart[] = [], skewers: StockPart[] = []
  const part = (name: string, mat: THREE.Material, x: number, y: number, z: number, w: number, d: number, height: number) => {
    const mesh = slab(g, mat, x, y, z, w, d, height)
    mesh.name = name
    return mesh
  }
  const glass = (name: string, x: number, y: number, z: number, w: number, d: number, height: number, axis: 'x' | 'y') => {
    const mesh = new THREE.Mesh(tierPanelGeometry(w, d, height, axis), mats.glass)
    mesh.position.set(x, y, z)
    mesh.name = name
    g.add(mesh)
  }
  part('hot-counter-toe-kick', mats.darkSteel, 0, 0, .055, 1, .72, .11)
  part('hot-counter-cabinet', mats.white, 0, .02, .515, 1, .68, .83)
  convenienceWorktop(g, mats, 1, 0, 'hot-counter-worktop')
  art.face(oden ? retailPrint.oden : retailPrint.hot, 0, -.323, .64, .86, .235)
  for (const s of [-1, 1]) {
    part('hot-counter-service-door', mats.white, s * .231, .365, .51, .45, .017, .65)
    part('hot-counter-service-pull', mats.darkSteel, s * .05, .378, .75, .055, .024, .023)
  }

  if (oden) {
    part('oden-stainless-bath', mats.steel, 0, -.016, 1.056, .829, .535, .132)
    part('oden-broth', mats.woodDark, 0, -.033, 1.128, .767, .455, .015)
    for (const y of [-.287, .208]) part('oden-pan-lip', mats.steel, 0, y, 1.146, .838, .028, .035)
    for (const x of [-.402, .402]) part('oden-pan-lip', mats.steel, x, -.04, 1.146, .034, .47, .035)
    if (!low) {
      for (const x of [-.195, 0, .195]) part('oden-pan-divider', mats.steel, x, -.033, 1.153, .009, .454, .034)
      part('oden-pan-divider', mats.steel, 0, -.033, 1.153, .767, .009, .034)
    }
    glass('oden-sneeze-guard', 0, -.277, 1.256, .793, .009, .184, 'y')
    for (const x of [-.404, .404]) part('oden-guard-post', mats.steel, x, -.277, 1.269, .014, .024, .222)
    part('oden-guard-rail', mats.steel, 0, -.277, h - .008, .825, .021, .016)
    if (!low) {
      for (let col = 0; col < 4; col++) for (const y of [-.145, .084]) {
        const centre = -.29 + col * .193
        for (let i = 0; i < 3; i++) {
          const x = centre + (i - 1) * .044
          const food = { x, y: y + (i === 1 ? .045 : -.018), z: 1.164, w: .045, d: .056, h: .065,
            color: [0xf3dfb4, 0xd89a58, 0xe8be7e, 0xa0836b][col]! }
          if (col === 0) baseFoods.push({ ...food, h: .044 })
          else if (col === 3) baseFoods.push({ ...food, turn: .68 })
          else roundFoods.push(food)
          if (col > 0 && high) skewers.push({ x, y: food.y + .045, z: 1.198, w: .0045, d: .111, h: .005, color: 0xdab77c, turn: .17 })
        }
      }
    }
    art.face(retailPrint.price + 3, -.237, -.304, 1.076, .106, .05)
    if (!low) part('oden-temperature-control', mats.rubber, .292, -.285, 1.045, .104, .028, .062)
    if (high) part('oden-temperature-indicator', mats.retailWarmLight, .315, -.301, 1.045, .018, .006, .012)
  } else {
    part('oven-base', mats.darkSteel, 0, .036, 1.04, .853, .576, .10)
    part('oven-canopy', mats.steel, 0, .036, h - .048, .865, .582, .096)
    art.face(retailPrint.hot, 0, -.256, h - .049, .65, .071)
    part('oven-back-sill', mats.darkSteel, 0, .33, 1.091, .82, .025, .073)
    const front = -.259
    for (const x of [-.418, .418]) {
      glass('oven-side-glass', x, .024, 1.364, .012, .52, .609, 'x')
      for (const y of [front, .31]) part('oven-corner-post', mats.steel, x, y, 1.371, .028, .028, .625)
    }
    glass('oven-front-glass', 0, front, 1.367, .789, .008, .615, 'y')
    glass('oven-service-door', 0, .307, 1.374, .757, .009, .58, 'y')
    part('oven-door-pull', mats.darkSteel, .28, .337, 1.38, .035, .044, .244)
    for (const z of [1.16, 1.58]) part('oven-door-hinge', mats.steel, -.385, .33, z, .042, .028, .047)
    part('oven-warm-light', mats.retailWarmLight, 0, -.18, 1.674, .78, .024, .012)
    for (let row = 0; row < 3; row++) {
      const z = 1.101 + row * .185
      part('oven-tray', mats.steel, 0, .051, z, .781, .461, .021)
      part('oven-tray-front', mats.darkSteel, 0, -.183, z + .012, .779, .016, .035)
      for (let i = 0; i < 6; i++) {
        const x = -.317 + i * .127
        if (i % 2 === 0) art.face(retailPrint.price + row, x + .04, -.192, z + .013, .092, .026)
        if (!low) {
          for (const y of [-.075, .105]) {
            const color = [0xbd6228, 0xe1a150, 0xd28736][row]!
            roundFoods.push({ x, y, z: z + .039, w: .105, d: row === 0 ? .132 : .103, h: .057, color, turn: i % 2 ? .14 : -.14 })
            const crumbs = high ? 3 : 1
            for (let crumb = 0; crumb < crumbs; crumb++) toppings.push({
              x: x + (crumbs === 1 ? 0 : (crumb - 1) * .024), y: y + (crumb % 2 ? .015 : -.01), z: z + .063,
              w: .026, d: .021, h: .013, color: crumb % 2 ? 0xf7c174 : 0xae5e24,
            })
          }
        }
      }
    }
    part('oven-controls', mats.rubber, .276, -.258, 1.042, .21, .021, .058)
    part('oven-control-display', mats.retailWarmLight, .245, -.272, 1.044, .071, .008, .024)
    if (high) {
      const dial = new THREE.Mesh(stockCylinder().rotateX(Math.PI / 2).scale(.039, .014, .039), mats.steel)
      dial.position.set(.346, -.277, 1.044)
      g.add(dial)
    }
  }
  const hotGoodsMat = variant === 'oven-counter' ? mats.retailWarmGoods : mats.shelfGoods
  if (!low) {
    if (roundFoods.length) stockBatch(g, hotGoodsMat, 'stock-hot-food', roundFoods, stockSphere())
    if (baseFoods.length) stockBatch(g, hotGoodsMat, 'stock-oden-cuts', baseFoods, stockCylinder())
    if (toppings.length) stockBatch(g, hotGoodsMat, 'stock-hot-toppings', toppings, new THREE.SphereGeometry(.5, high ? 10 : 6, high ? 6 : 4))
    if (skewers.length) stockBatch(g, hotGoodsMat, 'stock-oden-skewers', skewers)
  }
  art.addTo(g, variant === 'oven-counter' ? mats.retailWarmPrint : mats.retailPrint)
}
