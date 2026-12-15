import * as THREE from 'three'
import { slab, type ModelMaterials } from '../PieceBuilder.ts'
import { isHighDetail, isLowDetail, tierBeamGeometry, tierPanelGeometry } from '../tierGeometry.ts'
import { shelfSpec } from '../../../sim/shelves.ts'
import { pillowBarGeometry, stockBatch, stockCylinder, tubCupGeometry, type StockPart } from './ShopStock.ts'
import { RetailDecals, retailPrint } from './RetailArt.ts'

const barPalette = [
  { tile: retailPrint.iceCreamVanilla, color: 0x3b96c8 },
  { tile: retailPrint.iceCreamChoc, color: 0x673a25 },
  { tile: retailPrint.iceCreamBerry, color: 0xd45a82 },
  { tile: retailPrint.iceCreamMatcha, color: 0x4f844e },
] as const

const tubPalette = [
  { tile: retailPrint.iceCreamMatcha, color: 0x52884f, lid: 0xeff2d4 },
  { tile: retailPrint.iceCreamVanilla, color: 0x2f88bc, lid: 0xf7f4e4 },
  { tile: retailPrint.iceCreamBerry, color: 0xc95278, lid: 0xffe6ee },
] as const

/** Sliding-glass chest freezer with hanging wire baskets, bars, pint tubs and front signage. */
export function buildIceCreamFreezer(g: THREE.Group, mats: ModelMaterials): void {
  const { height: h, depth: d } = shelfSpec('ice-cream')
  const low = isLowDetail(), high = isHighDetail()
  const bars: StockPart[] = [], tubs: StockPart[] = [], lids: StockPart[] = [], sticks: StockPart[] = [], details: StockPart[] = []
  const fixtureArt = new RetailDecals(), priceArt = new RetailDecals(), stockArt = new RetailDecals()
  const add = (list: StockPart[], x: number, y: number, z: number, w: number, depth: number, height: number, color: number, turn = 0) => {
    if (low) return
    list.push({ x, y, z, w, d: depth, h: height, color, turn })
  }
  const board = (name: string, x: number, y: number, z: number, w: number, depth: number, height: number, mat: THREE.Material) => {
    if (low && (name === 'freezer-well' || name === 'freezer-handle' || name === 'freezer-basket' || name === 'freezer-cold-light' || name === 'freezer-thermostat' || name === 'freezer-temp-readout')) {
      return
    }
    if (!high && (name === 'freezer-cold-light' || name === 'freezer-temp-readout')) return
    let mesh: THREE.Mesh
    if (name === 'freezer-red-rim') {
      mesh = new THREE.Mesh(tierBeamGeometry(w, depth, height, w >= depth ? 'x' : 'y'), mat)
      mesh.position.set(x, y, z)
      g.add(mesh)
    } else if (name === 'freezer-side') {
      mesh = new THREE.Mesh(tierPanelGeometry(w, depth, height, 'x'), mat)
      mesh.position.set(x, y, z)
      g.add(mesh)
    } else if (name === 'freezer-wall' || name === 'freezer-front-badge') {
      mesh = new THREE.Mesh(tierPanelGeometry(w, depth, height, 'y'), mat)
      mesh.position.set(x, y, z)
      g.add(mesh)
    } else if (height < .06) {
      mesh = new THREE.Mesh(tierPanelGeometry(w, depth, height, 'z'), mat)
      mesh.position.set(x, y, z)
      g.add(mesh)
    } else {
      mesh = slab(g, mat, x, y, z, w, depth, height)
    }
    mesh.name = name
  }

  // Insulated chest cabinet with cleanly butted walls under the red perimeter rim.
  board('freezer-plinth', 0, 0, .07, .88, d - .07, .14, mats.darkSteel)
  board('freezer-well', 0, 0, .23, .84, d - .12, .16, mats.retailColdBack)
  for (const x of [-.45, .45]) board('freezer-side', x, 0, .53, .06, d, .78, mats.white)
  for (const y of [-d / 2 + .03, d / 2 - .03]) board('freezer-wall', 0, y, .53, .84, .06, .78, mats.white)
  for (const y of [-d / 2 + .025, d / 2 - .025]) board('freezer-red-rim', 0, y, h - .03, .96, .05, .06, mats.exitRed)
  for (const x of [-.455, .455]) board('freezer-red-rim', x, 0, h - .03, .05, d - .1, .06, mats.exitRed)

  // Cold interior LED strip tucked beneath the front rim.
  board('freezer-cold-light', 0, -d / 2 + .07, .904, .78, .016, .012, mats.retailColdLight)

  // Two sliding glass lids with aluminium rails and moulded pull handles.
  for (const x of [-.215, .215]) {
    board('freezer-sliding-glass', x, 0, .927, .41, d - .12, .012, mats.glass)
    board('freezer-lid-rail', x + .205, 0, .94, .014, d - .1, .025, mats.steel)
    board('freezer-handle', x, -.18, .951, .12, .026, .024, mats.white)
    if (high) add(details, x, -.18, .964, .088, .01, .005, 0xb8bec2)
  }
  board('freezer-lid-rail', -.42, 0, .94, .014, d - .1, .025, mats.steel)

  // Four hanging wire baskets: front two hold wrapped novelty bars; rear two hold bars and pint tubs.
  if (!low) {
    for (const [col, bx] of ([-.21, .21] as const).entries()) {
      for (const [row, by] of ([-.155, .155] as const).entries()) {
        board('freezer-basket', bx, by, .635, .37, .275, .014, mats.steel)
        if (high) {
          // Basket perimeter wire rim and compartment dividers.
          for (const dy of [-.132, .132]) add(details, bx, by + dy, .745, .37, .006, .007, 0xd8dfe3)
          for (const dx of [-.182, 0, .182]) add(details, bx + dx, by, .745, .006, .27, .007, 0xd8dfe3)
          for (const dx of [-.182, .182]) for (const dy of [-.132, .132]) {
            add(details, bx + dx, by + dy, .692, .006, .006, .11, 0xc9d1d6)
          }
        }
        if (row === 0) {
          // Front baskets: 2 stacked layers x 4 columns x 2 baskets = 16 wrapped popsicle bars.
          for (let i = 0; i < 4; i++) {
            const px = bx - .126 + i * .084
            const item = barPalette[(col * 2 + i) % barPalette.length]!
            for (let layer = 0; layer < 2; layer++) {
              const pz = .695 + layer * .068
              add(bars, px, by, pz, .072, .155, .052, item.color, ((i + col) % 2 ? 1 : -1) * .04)
              add(sticks, px, by - .095, pz, .014, .048, .006, 0xdfb982)
              if (layer === 1) stockArt.top(item.tile, px, by + .004, pz + .028, .064, .115)
            }
          }
        } else {
          // Rear baskets: 4 wrapped multipack bars in front lane (8 total across both = 24 stock-packages)
          // plus 6 tapered pint tubs per basket (12 total) in the rear lane.
          for (let i = 0; i < 4; i++) {
            const px = bx - .126 + i * .084
            const item = barPalette[(col + i + 1) % barPalette.length]!
            add(bars, px, by - .065, .748, .074, .118, .06, item.color)
            stockArt.top(item.tile, px, by - .065, .78, .064, .096)
          }
          for (let i = 0; i < 3; i++) {
            const px = bx - .112 + i * .112
            const tub = tubPalette[(col + i) % tubPalette.length]!
            for (const dy of [.055]) {
              add(tubs, px, by + dy, .735, .094, .094, .13, tub.color)
              add(lids, px, by + dy, .804, .098, .098, .014, tub.lid)
              stockArt.top(tub.tile, px, by + dy, .812, .074, .074)
            }
          }
        }
      }
    }
  }

  // Exterior branding badge, magnetic rim price tags, compressor grille and thermostat readout.
  board('freezer-front-badge', 0, -d / 2 - .004, .62, .74, .008, .195, mats.blue)
  fixtureArt.face(retailPrint.hdrIceCream, 0, -d / 2 - .009, .62, .70, .175)
  if (!low) {
    for (let i = 0; i < 4; i++) {
      const px = -.315 + i * .21
      priceArt.face(retailPrint.price + i, px, -d / 2 - .003, h - .03, .145, .044)
    }
    if (high) {
      for (let i = 0; i < 9; i++) add(details, .185 + i * .023, -d / 2 - .004, .27, .011, .008, .11, 0x3b4348)
    }
  }
  board('freezer-thermostat', -.305, -d / 2 - .005, .265, .11, .01, .054, mats.darkSteel)
  board('freezer-temp-readout', -.32, -d / 2 - .011, .265, .048, .004, .022, mats.retailColdLight)

  if (!low) {
    if (bars.length) stockBatch(g, mats.retailColdGoods, 'stock-packages', bars, pillowBarGeometry())
    if (tubs.length) stockBatch(g, mats.retailColdGoods, 'stock-tubs', tubs, tubCupGeometry())
    if (lids.length) stockBatch(g, mats.retailColdGoods, 'stock-lids', lids, stockCylinder())
    if (sticks.length) stockBatch(g, mats.retailColdGoods, 'stock-sticks', sticks)
    if (details.length) stockBatch(g, mats.shelfGoods, 'stock-details', details)
  }
  fixtureArt.addTo(g, mats.retailColdPrint)
  if (!low) {
    if (priceArt.hasDecals) priceArt.addTo(g, mats.retailColdPrint, 'retail-price-labels')
    if (stockArt.hasDecals) stockArt.addTo(g, mats.retailColdPrint, 'stock-printed-labels')
  }
}
