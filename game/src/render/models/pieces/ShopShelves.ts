import * as THREE from 'three'
import { slab, type ModelMaterials } from '../PieceBuilder.ts'
import { isLowDetail, tierBeamGeometry, tierPanelGeometry } from '../tierGeometry.ts'
import { shelfSpec, type ShelfVariant } from '../../../sim/shelves.ts'
import { ConvenienceStock } from './ConvenienceStock.ts'
import { retailPrint } from './RetailArt.ts'
import { buildIceCreamFreezer } from './IceCreamFreezer.ts'
import { buildProduceDisplay } from './ProduceDisplay.ts'
import { buildClothingFixture } from './ClothingFixtures.ts'
import { CafeBackbarStock } from './CafeBackbarStock.ts'

/** All dimensions are local metres; the owning shelf builder applies edge/rotation. */
export function buildShopShelf(g: THREE.Group, mats: ModelMaterials, variant: ShelfVariant): boolean {
  if (!variant.startsWith('clothing-') && !variant.startsWith('food-') && !variant.startsWith('fruit-') && variant !== 'ice-cream' && variant !== 'cafe-backbar') return false
  if (variant === 'ice-cream') {
    buildIceCreamFreezer(g, mats)
    return true
  }
  if (variant === 'fruit-island' || variant === 'fruit-tiered') {
    buildProduceDisplay(g, mats, variant === 'fruit-tiered')
    return true
  }
  if (variant === 'clothing-rail' || variant === 'clothing-wall' || variant === 'clothing-table' || variant === 'clothing-shoes') {
    buildClothingFixture(g, mats, variant)
    return true
  }
  const low = isLowDetail()
  const { height: h, depth: d } = shelfSpec(variant)
  const board = (name: string, x: number, y: number, z: number, w: number, depth: number, height: number, mat: THREE.Material = mats.woodLight, panelAxis?: 'x' | 'y' | 'z') => {
    let mesh: THREE.Mesh
    if (name === 'fixture-upright') {
      mesh = new THREE.Mesh(tierBeamGeometry(w, depth, height, 'z'), mat)
      mesh.position.set(x, y, z)
      g.add(mesh)
    } else if (panelAxis || height < .06) {
      mesh = new THREE.Mesh(tierPanelGeometry(w, depth, height, panelAxis ?? 'z'), mat)
      mesh.position.set(x, y, z)
      g.add(mesh)
    } else {
      mesh = slab(g, mat, x, y, z, w, depth, height)
    }
    mesh.name = name
    return mesh
  }
  if (variant === 'cafe-backbar') {
    // Prep worktop below a shallower open hutch with printed canisters, syrup pumps and barista gear.
    const stock = new CafeBackbarStock()
    board('backbar-plinth', 0, .015, .04, .9, .51, .08, mats.darkSteel)
    board('backbar-cabinet', 0, .015, .475, .94, .53, .79, mats.white)
    board('backbar-worktop', 0, 0, .9, .96, d, .06, mats.woodLight)
    for (const x of [-.225, .225]) {
      board('backbar-lower-door', x, -.2625, .475, .435, .025, .71, mats.white, 'y')
      stock.detail(x, -.2825, .75, .14, .015, .012, 0x626d72)
    }
    for (const x of [-.455, .455]) {
      board('backbar-side', x, .15, 1.52, .035, .3, 1.18, mats.darkSteel, 'x')
    }
    board('backbar-back', 0, .2875, 1.52, .875, .025, 1.18, mats.darkSteel, 'y')
    board('backbar-cap', 0, .15, h - .02, .945, .3, .04, mats.darkSteel)
    stock.taskLight(g, mats, 0, .035, 1.302, .82)
    stock.taskLight(g, mats, 0, .035, h - .046, .82)
    stock.fixtureArt.face(retailPrint.hdrCafe, 0, -.001, h - .02, .74, .034)
    const levels = [1.32, 1.61, 1.9]
    levels.forEach((level, row) => {
      board('backbar-stock-deck', 0, .14375, level, .875, .2625, .025, mats.woodLight)
      const bottom = level + .0125, top = levels[row + 1] === undefined ? h - .04 : levels[row + 1]! - .0125
      for (const x of [-.145, .145]) {
        board('backbar-cubby-divider', x, .14375, (bottom + top) / 2, .02, .2625, top - bottom, mats.darkSteel, 'x')
      }
      // Left cubby: porcelain saucer stacks and flared cups; centre: bean bags / tea tins; right: syrup bottles.
      stock.dishStack(-.29, .14, bottom, true)
      if (row === 1) {
        stock.beanBag(-.062, .145, bottom, retailPrint.coffeeRoast, 0x9b744d)
        stock.beanBag(.062, .145, bottom, retailPrint.coffeeSingle, 0x2d5a49)
      } else {
        stock.teaCanister(-.06, .135, bottom, row === 0 ? 0x627c5a : 0x865d41)
        stock.teaCanister(.06, .135, bottom, row === 0 ? 0xe7dfd0 : 0x45585f)
      }
      stock.syrupBottle(.23, .135, bottom, row % 2 ? 0x8d5224 : 0x3f6e5c, row % 2 ? retailPrint.syrupCaramel : retailPrint.syrupVanilla)
      stock.syrupBottle(.35, .135, bottom, row % 2 ? 0x2b686a : 0x7a3d2f, row % 2 ? retailPrint.syrupVanilla : retailPrint.syrupCaramel)
    })
    // Gooseneck pour-over kettle, burr grinder with bean hopper and milk pitcher on the prep deck.
    stock.kettle(g, mats, -.3, -.01, .93)
    stock.prepMachine(g, mats, .04, .93, .19, .24)
    stock.teaCanister(.36, .08, .93, 0xb89668)
    stock.addTo(g, mats)
  } else {
    // food-snacks or food-bakery (updated with ConvenienceStock).
    const bakery = variant === 'food-bakery'
    const stock = new ConvenienceStock()
    const topDeckZ = .14 + 3 * (bakery ? .32 : .35)
    const frontPostH = topDeckZ + .08
    for (const x of [-.44, .44]) {
      // Rear posts frame the back panel and header; front posts terminate flush with the top shelf guard.
      board('fixture-upright', x, d / 2 - .045, h / 2, .032, .032, h, mats.darkSteel)
      board('fixture-upright', x, -d / 2 + .045, frontPostH / 2, .032, .032, frontPostH, mats.darkSteel)
    }
    board('food-back', 0, d / 2 - .025, (h - .16) / 2, .848, .025, h - .16, bakery ? mats.wood : mats.shelfPanel)
    for (let row = 0; row < 4; row++) {
      const z = .14 + row * (bakery ? .32 : .35)
      board('food-deck', 0, -.015, z, .91, d - .04, .035, bakery ? mats.woodLight : mats.white)
      board('food-price-strip', 0, -d / 2 + .015, z + .025, .9, .025, .05, bakery ? mats.woodDark : mats.blue)
      board('food-shelf-guard', 0, -d / 2 + .033, z + .057, .848, .010, .046, mats.glass)
      if (!low) {
        stock.prices(-d / 2 + .001, z + .025, .87, 5, row)
        for (let i = 0; i < 5; i++) {
          const x = -.35 + i * .175
          for (let lane = 0; lane < 2; lane++) {
            const y = -d / 2 + .125 + lane * .19
            if (bakery) {
              const loaf = (row + i) % 3 !== 0
              stock.bakery(loaf ? 16 : 17, x, y, z + .0175, .144, loaf ? .163 : .112, loaf ? .14 : .092)
            } else {
              const tile = (i + row * 2) % 8
              stock.snack(tile, x, y, z + .0175, .142, .09, .19 + tile % 3 * .027)
            }
          }
        }
      }
    }
    board('food-header', 0, d / 2 - .04, h - .08, .848, .055, .16, bakery ? mats.woodDark : mats.exitRed)
    stock.prints.face(bakery ? retailPrint.bakery : retailPrint.snacks, 0, d / 2 - .068, h - .08, .80, .136)
    stock.addTo(g, mats)
  }
  return true
}
