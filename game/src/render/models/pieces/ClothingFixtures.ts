import * as THREE from 'three'
import { slab, type ModelMaterials } from '../PieceBuilder.ts'
import { omitModelDetail, panelModelDetail, tubeModelDetail } from '../../modelDetail.ts'
import { shelfSpec, type ShelfVariant } from '../../../sim/shelves.ts'
import {
  bootGeometry,
  foldedGarmentGeometry,
  handbagFlapGeometry,
  handbagToteGeometry,
  jacketGeometry,
  loaferGeometry,
  shirtGeometry,
  sneakerGeometry,
  stockBatch,
  sweaterGeometry,
  type StockPart,
} from './ShopStock.ts'
import { RetailDecals, retailPrint } from './RetailArt.ts'

const garmentPalette = [0xd8c7a9, 0x7b928b, 0x35455c, 0xb8665e, 0xebe3d3, 0x5c697f, 0x8f755d]
const shoePalette = [0x384a62, 0x9e5348, 0xd8cbb6, 0x556c5d, 0x6f4b36, 0x2c3239]

/** Modern boutique hanging rails, two-tier wall bays, folding display tables and shoe/bag racks. */
export function buildClothingFixture(
  g: THREE.Group,
  mats: ModelMaterials,
  variant: Extract<ShelfVariant, 'clothing-rail' | 'clothing-wall' | 'clothing-table' | 'clothing-shoes'>,
): void {
  const { height: h, depth: d } = shelfSpec(variant)
  const shirts: StockPart[] = [], jackets: StockPart[] = [], sweaters: StockPart[] = []
  const folded: StockPart[] = [], sneakers: StockPart[] = [], loafers: StockPart[] = [], boots: StockPart[] = []
  const totes: StockPart[] = [], flaps: StockPart[] = [], details: StockPart[] = []
  const fixtureArt = new RetailDecals(), priceArt = new RetailDecals()
  const add = (list: StockPart[], x: number, y: number, z: number, w: number, depth: number, height: number, color: number, turn = 0, tilt = 0) => {
    list.push({ x, y, z, w, d: depth, h: height, color, turn, tilt })
  }
  const board = (name: string, x: number, y: number, z: number, w: number, depth: number, height: number, mat: THREE.Material = mats.woodLight) => {
    const mesh = slab(g, mat, x, y, z, w, depth, height); mesh.name = name
    if (height < .06) panelModelDetail(mesh, 'z')
    if (name === 'fixture-upright' || name === 'table-riser') tubeModelDetail(mesh)
    if (name === 'clothing-led-strip' || name === 'table-sign-stand') omitModelDetail(mesh, true)
    return mesh
  }
  const frame = (height: number, white = false) => {
    for (const x of [-.44, .44]) for (const y of [-d / 2 + .045, d / 2 - .045]) {
      board('fixture-upright', x, y, height / 2, .032, .032, height, white ? mats.white : mats.darkSteel)
    }
  }
  const foldedStack = (x: number, y: number, base: number, color: number, count = 4, w = .245, depth = .215) => {
    for (let k = 0; k < count; k++) {
      const turn = ((k % 3) - 1) * .035
      add(folded, x + (k % 2) * .005, y, base + .018 + k * .036, w, depth, .032, color, turn)
      // Folded collar/placket crease & crisp cream size sticker on front fold.
      add(details, x, y - depth / 2 - .001, base + .018 + k * .036, w * .68, .004, .009, 0xf3ead8, turn)
      if (k === count - 1) add(details, x + .04, y - .03, base + .035 + k * .036, .048, .062, .004, 0xf7f2e5, turn)
    }
  }
  const hangGarments = (rail: number, wall: boolean, rowOffset = 0) => {
    board('clothing-hanging-rail', 0, 0, rail, .848, .022, .022, wall ? mats.darkSteel : mats.steel)
    for (let i = 0; i < 7; i++) {
      const x = -.33 + i * .11
      const kind = (i + rowOffset) % 3
      const color = garmentPalette[(i + rowOffset * 2) % garmentPalette.length]!
      const scaleW = wall ? .54 : .6
      const scaleH = wall ? .88 : .98
      const baseZ = rail - (wall ? .63 : .69)
      if (kind === 0) {
        add(jackets, x, 0, baseZ + .05, scaleW, 1, scaleH * .92, color, 1.08)
        // Contrast lapel strip & dangling paper price tag.
        add(details, x + .012, -.03, rail - .23, .016, .016, .16, 0x2a2f36, 1.08)
      } else if (kind === 1) {
        add(sweaters, x, 0, baseZ + .02, scaleW, 1, scaleH * .94, color, 1.08)
      } else {
        add(shirts, x, 0, baseZ, scaleW, 1, scaleH, color, 1.08)
      }
      // Contoured wooden suit hanger (sloped shoulders, trouser bar and curved steel hook).
      for (const side of [-1, 1]) {
        const bar = board('hanger-shoulder', x, side * .065, rail - .052, .014, .15, .012, mats.woodLight)
        bar.rotation.x = side * .38
        bar.rotation.z = -.49
        omitModelDetail(bar, true)
      }
      add(details, x, 0, rail - .092, .01, .21, .008, 0xb88f62, 1.08)
      add(details, x, 0, rail - .015, .008, .008, .035, 0xb8bdbe)
      if (i % 3 === 1) add(details, x + .035, -.09, rail - .46, .028, .004, .042, 0xf6f0df, 1.08)
    }
  }
  const sneakerPair = (cx: number, y: number, floorZ: number, color: number) => {
    for (const foot of [-1, 1]) {
      const fx = cx + foot * .058
      const turn = foot > 0 ? .28 : -.04
      add(details, fx, y, floorZ + .011, .084, .232, .022, 0xf2eee4, turn) // chunky midsole
      add(sneakers, fx, y, floorZ + .064, .082, .225, .084, color, turn)
      // Three crisp white lace bars across the vamp & heel pull tab.
      for (let l = 0; l < 3; l++) add(details, fx, y - .046 + l * .022, floorZ + .078 + l * .007, .044, .01, .008, 0xfaf7ee, turn)
      add(details, fx, y + .095, floorZ + .104, .016, .014, .024, 0xe8ddc6, turn)
    }
  }
  const loaferPair = (cx: number, y: number, floorZ: number, color: number) => {
    for (const foot of [-1, 1]) {
      const fx = cx + foot * .056
      const turn = foot > 0 ? .24 : -.04
      add(details, fx, y, floorZ + .007, .078, .228, .014, 0x3b2c23, turn) // thin sole
      add(details, fx, y + .078, floorZ + .015, .074, .056, .018, 0x2a1f18, turn) // stacked heel
      add(loafers, fx, y, floorZ + .046, .076, .22, .062, color, turn)
      add(details, fx, y - .022, floorZ + .059, .066, .026, .008, 0xc9a568, turn) // penny saddle / brass bit
    }
  }
  const bootPair = (cx: number, y: number, floorZ: number, color: number) => {
    for (const foot of [-1, 1]) {
      const fx = cx + foot * .058
      const turn = foot > 0 ? .24 : -.05
      add(details, fx, y, floorZ + .011, .084, .23, .022, 0x26292d, turn) // lugged sole
      add(boots, fx, y, floorZ + .082, .08, .222, .122, color, turn)
      add(details, fx, y + .086, floorZ + .142, .014, .012, .02, 0xb99866, turn) // ankle pull loop
    }
  }

  if (variant === 'clothing-rail' || variant === 'clothing-wall') {
    const wall = variant === 'clothing-wall'
    frame(wall ? h - .036 : h, !wall)
    board('clothing-base-deck', 0, 0, .12, .91, d - .04, .035)
    if (wall) {
      board('clothing-top-deck', 0, 0, h - .018, .94, d, .036)
      board('clothing-led-strip', 0, -d / 2 + .07, h - .041, .82, .014, .009, mats.retailWarmLight)
      fixtureArt.face(retailPrint.hdrApparel, 0, -d / 2 - .001, h - .018, .66, .032)
      hangGarments(.84, true, 0)
      hangGarments(1.64, true, 1)
      board('clothing-top-deck', 0, 0, 1.75, .88, d - .06, .025)
      foldedStack(-.28, 0, 1.763, garmentPalette[0]!, 3, .235, .21)
      foldedStack(.28, 0, 1.763, garmentPalette[2]!, 3, .235, .21)
      // Centre boutique hat/gift box with ribbon band on the upper shelf.
      add(details, 0, 0, 1.825, .22, .2, .12, 0xefe7d6)
      add(details, 0, 0, 1.886, .232, .212, .022, 0x353b42)
      add(details, 0, -.103, 1.825, .024, .004, .12, 0xc39a5b)
    } else {
      for (const x of [-.44, .44]) board('clothing-top-end-bar', x, 0, h - .016, .032, d - .122, .032, mats.white)
      hangGarments(h - .016, false, 0)
      for (const x of [-.44, .44]) board('clothing-foot', x, 0, .025, .065, d, .05, mats.white)
      // Merchandised lower deck: folded knitwear stack, matching sneakers and boutique easel card.
      foldedStack(-.24, .02, .138, garmentPalette[4]!, 3, .24, .22)
      sneakerPair(.18, .02, .138, shoePalette[0]!)
      const stand = board('table-sign-stand', -.24, -.16, .205, .135, .016, .115, mats.darkSteel)
      stand.rotation.x = .22
      fixtureArt.tiltedFace(retailPrint.boutiqueTag, -.24, -.17, .208, .122, .082, .22)
    }
  } else if (variant === 'clothing-table') {
    frame(.7425, true)
    // Lower riser platform (top at 0.915 m) creates a styled boutique focal vignette within the 1.05 m height envelope.
    for (const [z, w, depth] of [[.18, .91, d - .04], [.76, .94, d], [.9, .62, .28]] as const) {
      board('folded-clothing-deck', 0, z > .8 ? .17 : 0, z, w, depth, z > .8 ? .03 : .035, mats.white)
    }
    for (const x of [-.27, .27]) board('table-riser', x, .26, .83125, .018, .018, .1075, mats.white)
    // Main tabletop: four soft pillowed garment stacks with a low minimalist tabletop display tray.
    for (const x of [-.25, .25]) for (const y of [-.21, .14]) {
      foldedStack(x, y, .778, garmentPalette[(x < 0 ? 0 : 3) + (y < 0 ? 0 : 1)]!, 3, .24, .21)
    }
    add(details, 0, -.21, .788, .12, .16, .016, 0x353b42)
    add(details, 0, -.21, .804, .095, .13, .016, 0xe7dcc6)
    // Lower deck: tall knitwear and denim stacks.
    for (const x of [-.25, .25]) foldedStack(x, -.08, .198, garmentPalette[x < 0 ? 2 : 5]!, 5, .25, .23)
    // Top riser focal vignette: folded hero sweaters + handbag pouch + angled boutique sign reaching exact 1.05 m.
    foldedStack(-.15, .17, .915, garmentPalette[3]!, 2, .22, .19)
    add(flaps, -.15, .17, 1.015, .175, .062, .054, 0x3b312a, .12)
    add(details, -.15, .138, 1.016, .024, .006, .018, 0xcfa962, .12)
    const sign = board('table-sign-stand', .16, .16, .982, .175, .016, .132, mats.darkSteel)
    sign.rotation.x = .18
    // Keep exact overall height 1.050 m via a crisp top cap rail on the easel stand.
    add(details, .16, .172, 1.046, .175, .012, .008, 0x32383e)
    fixtureArt.tiltedFace(retailPrint.hdrApparel, .16, .15, .986, .158, .052, .18)
    priceArt.face(retailPrint.boutiqueTag, 0, -d / 2 - .001, .76, .18, .034)
  } else {
    // Boutique shoe and handbag display rack (clothing-shoes).
    frame(h - .04)
    for (const [idx, z] of ([.14, .52, .9, h - .02] as const).entries()) {
      board('shoe-display-deck', 0, 0, z, .94, d, .04)
      if (idx > 0) board('clothing-led-strip', 0, -d / 2 + .06, z - .024, .82, .014, .008, mats.retailWarmLight)
      if (idx < 3) {
        for (let pair = 0; pair < 3; pair++) {
          priceArt.face(retailPrint.boutiqueTag, -.29 + pair * .29, -d / 2 - .001, z, .11, .036)
        }
      }
    }
    fixtureArt.face(retailPrint.hdrBoutique, 0, -d / 2 - .001, h - .02, .68, .036)
    // Deck 0: sneakers; Deck 1: leather loafers; Deck 2: ankle boots in front of structured handbags.
    for (let pair = 0; pair < 3; pair++) {
      const cx = -.29 + pair * .29
      sneakerPair(cx, -.02, .16, shoePalette[pair]!)
      loaferPair(cx, -.02, .54, shoePalette[(pair + 3) % shoePalette.length]!)
      bootPair(cx, -.095, .92, shoePalette[(pair + 1) % shoePalette.length]!)
    }
    // Featured structured handbags staged neatly behind the boots on the upper deck (clearing z = 1.31 m).
    for (const [i, x] of ([-.27, .02, .3] as const).entries()) {
      const bagColor = [0x9c6240, 0x2f4346, 0x5c363e][i]!
      if (i === 1) {
        add(flaps, x, .16, 1.005, .21, .095, .17, bagColor)
        add(details, x, .11, 1.02, .195, .008, .072, 0x3b5356)
        add(details, x, .105, 1.015, .024, .01, .022, 0xcfb06c)
      } else {
        add(totes, x, .16, 1.02, .2, .115, .2, bagColor)
        add(details, x, .1, 1.02, .026, .01, .024, 0xcfb06c)
      }
      const handle = new THREE.Mesh(new THREE.TorusGeometry(.052, .008, 5, 12, Math.PI), mats.woodDark)
      handle.rotation.x = Math.PI / 2
      handle.position.set(x, .16, i === 1 ? 1.09 : 1.12)
      handle.name = 'bag-handle'
      omitModelDetail(handle)
      g.add(handle)
    }
  }

  stockBatch(g, mats.shelfGoods, 'stock-garments', shirts, shirtGeometry())
  stockBatch(g, mats.shelfGoods, 'stock-jackets', jackets, jacketGeometry())
  stockBatch(g, mats.shelfGoods, 'stock-sweaters', sweaters, sweaterGeometry())
  stockBatch(g, mats.shelfGoods, 'stock-packages', folded, foldedGarmentGeometry())
  stockBatch(g, mats.shelfGoods, 'stock-sneakers', sneakers, sneakerGeometry())
  stockBatch(g, mats.shelfGoods, 'stock-loafers', loafers, loaferGeometry())
  stockBatch(g, mats.shelfGoods, 'stock-boots', boots, bootGeometry())
  stockBatch(g, mats.shelfGoods, 'stock-totes', totes, handbagToteGeometry())
  stockBatch(g, mats.shelfGoods, 'stock-flaps', flaps, handbagFlapGeometry())
  stockBatch(g, mats.shelfGoods, 'stock-details', details)
  if (fixtureArt.hasDecals) fixtureArt.addTo(g, mats.retailPrint)
  if (priceArt.hasDecals) omitModelDetail(priceArt.addTo(g, mats.retailPrint, 'retail-price-labels'))
}
