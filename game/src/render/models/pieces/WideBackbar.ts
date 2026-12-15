import * as THREE from 'three'
import { slab, type ModelMaterials } from '../PieceBuilder.ts'
import { isLowDetail, tierPanelGeometry } from '../tierGeometry.ts'
import { CafeBackbarStock } from './CafeBackbarStock.ts'
import { retailPrint } from './RetailArt.ts'

/** Two authored layouts on one continuous carcass; coordinates start at the anchor bay. */
export function buildWideBackbar(g: THREE.Group, mats: ModelMaterials, width: number): void {
  const centre = (width - 1) / 2, right = width - .5
  const stock = new CafeBackbarStock()
  const part = (name: string, mat: THREE.Material, x: number, y: number, z: number, w: number, d: number, h: number, axis?: 'x' | 'y' | 'z') => {
    let mesh: THREE.Mesh
    if (axis) {
      mesh = new THREE.Mesh(tierPanelGeometry(w, d, h, axis), mat)
      mesh.position.set(x, y, z)
      g.add(mesh)
    } else {
      mesh = slab(g, mat, x, y, z, w, d, h)
    }
    mesh.name = name
    return mesh
  }
  part('backbar-plinth', mats.darkSteel, centre, .015, .04, width - .1, .51, .08)
  part('backbar-cabinet', mats.white, centre, .015, .475, width - .06, .53, .79)
  part('backbar-worktop', mats.woodLight, centre, 0, .9, width - .04, .6, .06, 'z')
  // Wide drawers on the medium cabinet; a refrigerated centre on the long one.
  const doors = width === 2 ? 3 : 6, doorW = (width - .12) / doors
  for (let i = 0; i < doors; i++) {
    const x = -.44 + doorW * (i + .5)
    const cold = width === 4 && (i === 2 || i === 3)
    part(cold ? 'backbar-fridge-door' : 'backbar-lower-door', cold ? mats.steel : mats.white, x, -.2625, .475, doorW - .015, .025, .71, 'y')
    stock.detail(x, -.2825, .75, .14, .015, .012, 0x626d72)
    if (width === 2 && i === 0) for (const z of [.32, .55]) stock.detail(x, -.277, z, doorW - .035, .006, .009, 0x9da5a4)
  }
  for (const x of [-.455, right - .045]) part('backbar-side', mats.darkSteel, x, .15, 1.52, .035, .3, 1.18, 'x')
  part('backbar-back', mats.darkSteel, centre, .2875, 1.52, width - .125, .025, 1.18, 'y')
  part('backbar-cap', mats.darkSteel, centre, .15, 2.13, width - .055, .3, .04, 'z')
  stock.taskLight(g, mats, centre, .035, 2.104, width - .2)
  stock.fixtureArt.face(retailPrint.hdrCafe, centre, -.001, 2.13, Math.min(1.1, width * .42), .034)

  const deck = (x: number, w: number, z: number) => part('backbar-stock-deck', mats.woodLight, x, .14375, z, w, .2625, .025, 'z')
  const divider = (x: number, bottom: number, top: number) => part('backbar-cubby-divider', mats.darkSteel, x, .14375, (bottom + top) / 2, .025, .2625, top - bottom, 'x')

  if (width === 2) {
    // Narrow tea & roast pantry at left, wide dish/syrup shelf above an open coffee prep bay.
    divider(.1, .93, 2.11)
    for (const z of [1.18, 1.48, 1.78]) {
      deck(-.175, .525, z)
      if (z === 1.48) {
        for (const [idx, x] of ([-.34, -.18, -.02] as const).entries()) {
          stock.beanBag(x, .14, z + .0125, idx % 2 ? retailPrint.coffeeSingle : retailPrint.coffeeRoast, idx % 2 ? 0x2d5a49 : 0x9b744d)
        }
      } else {
        for (const [idx, x] of ([-.32, -.16, 0] as const).entries()) {
          stock.teaCanister(x, .14, z + .0125, idx % 2 ? 0x67815d : 0x8f6b4b)
        }
      }
    }
    for (const z of [1.53, 1.87]) {
      deck(.775, 1.325, z)
      stock.dishStack(.4, .14, z + .0125)
      for (const [idx, x] of ([.79, .96, 1.13, 1.3] as const).entries()) {
        stock.syrupBottle(x, .14, z + .0125, [0x8d5224, 0x3b6e5c, 0x7c3e32, 0x29686b][idx]!, idx % 2 ? retailPrint.syrupVanilla : retailPrint.syrupCaramel)
      }
    }
    stock.taskLight(g, mats, .775, .035, 1.512, 1.24)
    stock.fixtureArt.face(retailPrint.cafeMenuCard, .56, .273, 1.32, .26, .26)
  } else {
    // Long bar: dish niche at left, broad central serving shelves with bean bags, tall syrup pantry at right.
    divider(.45, .93, 2.11); divider(2.45, .93, 2.11)
    for (const z of [1.26, 1.62, 1.9]) {
      deck(0, .875, z)
      stock.dishStack(-.22, .14, z + .0125, true)
      stock.dishStack(.22, .14, z + .0125, true)
    }
    for (const z of [1.56, 1.9]) {
      deck(1.45, 1.975, z)
      if (z === 1.56) {
        for (const x of [.74, 1.08, 1.42]) stock.dishStack(x, .14, z + .0125)
        for (const [idx, x] of ([1.82, 2.02, 2.22] as const).entries()) {
          stock.beanBag(x, .14, z + .0125, idx % 2 ? retailPrint.coffeeSingle : retailPrint.coffeeRoast, idx % 2 ? 0x2d5a49 : 0x9b744d)
        }
      } else {
        for (const [idx, x] of ([.66, .86, 1.06, 1.26, 1.46, 1.66, 1.86, 2.06, 2.26] as const).entries()) {
          stock.teaCanister(x, .14, z + .0125, [0x906c4d, 0x5c7755, 0xe8e0cf][idx % 3]!)
        }
      }
    }
    for (const z of [1.2, 1.5, 1.8]) {
      deck(2.95, .975, z)
      for (const [i, x] of ([2.58, 2.77, 2.96, 3.15, 3.34] as const).entries()) {
        stock.syrupBottle(x, .14, z + .0125, [0x58764e, 0x955832, 0x7b3d30, 0x2c696b, 0xb18e4d][i]!, i % 2 ? retailPrint.syrupVanilla : retailPrint.syrupCaramel)
      }
    }
    stock.taskLight(g, mats, 1.45, .035, 1.542, 1.9)
    stock.fixtureArt.face(retailPrint.cafeMenuCard, 1.06, .273, 1.34, .28, .28)
    stock.fixtureArt.face(retailPrint.hdrPastry, 1.88, .273, 1.35, .48, .12)
  }

  // Barista worktop stations with gooseneck kettle, grinder, takeaway cup stack and wet-prep sink on 4 m.
  const kettleX = width === 2 ? .38 : .8
  stock.kettle(g, mats, kettleX, -.01, .93)
  const machineX = width === 2 ? .92 : 1.5
  stock.prepMachine(g, mats, machineX, .93, width === 2 ? .24 : .44, .3)
  if (width === 4) {
    part('backbar-sink-rim', mats.steel, 2.92, -.04, .942, .58, .36, .024, 'z')
    part('backbar-sink-well', mats.darkSteel, 2.92, -.04, .956, .49, .27, .004, 'z')
    if (!isLowDetail()) part('backbar-tap', mats.steel, 2.92, .18, 1.061, .018, .018, .262)
    stock.detail(2.92, .12, 1.201, .018, .13, .018, 0xb8bfc1)
    stock.takeawayStack(2.12, -.03, .93)
    stock.teaCanister(2.38, .1, .93, 0xbca578)
  } else {
    stock.takeawayStack(1.26, -.02, .93)
  }
  stock.addTo(g, mats)
}
