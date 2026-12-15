import * as THREE from 'three'
import { slab, type ModelMaterials } from '../PieceBuilder.ts'
import { isBalancedDetail, isHighDetail, isLowDetail, tierBeamGeometry, tierPanelGeometry } from '../tierGeometry.ts'
import { shelfSpec, type ShelfVariant } from '../../../sim/shelves.ts'
import { stockBatch, type StockPart } from './ShopStock.ts'
import { foldedClothingGeometry, garmentHangerGeometry, hangingClothingGeometry, type Textile } from './ClothingStock.ts'
import { stockHandbags, stockShoes } from './RetailAccessories.ts'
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
  const low = isLowDetail(), balanced = isBalancedDetail(), high = isHighDetail()
  const shirts: StockPart[] = [], jackets: StockPart[] = [], sweaters: StockPart[] = []
  const folded: Record<Textile, StockPart[]> = { cotton: [], knit: [], denim: [] }
  const sneakers: StockPart[] = [], loafers: StockPart[] = [], boots: StockPart[] = []
  const totes: StockPart[] = [], flaps: StockPart[] = [], pouches: StockPart[] = [], details: StockPart[] = []
  const hangers: StockPart[] = []
  const fixtureArt = new RetailDecals(), priceArt = new RetailDecals()
  const add = (list: StockPart[], x: number, y: number, z: number, w: number, depth: number, height: number, color: number, turn = 0, tilt = 0) => {
    if (low) return
    list.push({ x, y, z, w, d: depth, h: height, color, turn, tilt })
  }
  const board = (name: string, x: number, y: number, z: number, w: number, depth: number, height: number, mat: THREE.Material = mats.woodLight): THREE.Mesh | null => {
    if (name === 'clothing-led-strip' && !high) return null
    if (name === 'table-sign-stand' && low) return null
    let mesh: THREE.Mesh
    if (name === 'fixture-upright' || name === 'table-riser') {
      mesh = new THREE.Mesh(tierBeamGeometry(w, depth, height, 'z'), mat)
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
    return mesh
  }
  const frame = (height: number, white = false) => {
    for (const x of [-.44, .44]) for (const y of [-d / 2 + .045, d / 2 - .045]) {
      board('fixture-upright', x, y, height / 2, .032, .032, height, white ? mats.white : mats.darkSteel)
    }
  }
  const foldedStack = (x: number, y: number, base: number, color: number, fabric: Textile, count: number, w: number, depth: number) => {
    if (low) return
    const tierCount = balanced ? Math.max(1, Math.round(count * 0.5)) : count
    const thickness = (fabric === 'knit' ? .042 : fabric === 'denim' ? .035 : .029) * (count / tierCount)
    const layerColor = new THREE.Color()
    let bottom = base - .001
    for (let k = 0; k < tierCount; k++) {
      const phase = k * 2.3 + x * 12 + y * 9
      const turn = .072 * Math.sin(phase)
      const height = thickness * (1 + .1 * Math.sin(phase + 1))
      const shade = layerColor.setHex(color).multiplyScalar(.82 + .18 * (k % 2)).getHex()
      add(folded[fabric], x + .009 * Math.cos(phase), y + .009 * Math.sin(phase + 1), bottom + height / 2,
        w * (1 + .035 * Math.sin(phase)), depth * (1 + .05 * Math.cos(phase)), height, shade, turn)
      bottom += height * .91
    }
  }
  const hangGarments = (rail: number, wall: boolean, rowOffset = 0) => {
    board('clothing-hanging-rail', 0, 0, rail, .848, .022, .022, wall ? mats.darkSteel : mats.steel)
    if (low) return
    for (let i = 0; i < 7; i++) {
      if (balanced && i % 2 === 1) continue
      const x = -.33 + i * .11
      const kind = (i + rowOffset) % 3
      const color = garmentPalette[(i + rowOffset * 2) % garmentPalette.length]!
      const scaleW = (wall ? .54 : .6) * (balanced ? 1.15 : 1)
      const scaleH = wall ? .88 : .98
      const baseZ = rail - (wall ? .63 : .69)
      const turn = 1.27 + .055 * Math.sin(i * 2.2 + rowOffset)
      if (kind === 0) add(jackets, x, 0, baseZ + .036, scaleW, 1, scaleH * .96, color, turn)
      else if (kind === 1) add(sweaters, x, 0, baseZ + .014, scaleW, 1, scaleH, color, turn)
      else add(shirts, x, 0, baseZ, scaleW, 1, scaleH, color, turn)
      add(hangers, x, 0, rail, wall ? .9 : 1, 1, 1, 0xb88f62, turn)
    }
  }
  const shoePair = (stock: StockPart[], cx: number, y: number, floorZ: number, color: number) => {
    if (low) return
    const feet = balanced ? [1] : [-1, 1]
    for (const foot of feet) {
      const fx = balanced ? cx : cx + foot * .058
      add(stock, fx, y + foot * .007, floorZ, 1, 1, 1, color, foot > 0 ? .23 : -.06)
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
      foldedStack(-.28, 0, 1.763, garmentPalette[0]!, 'knit', 3, .235, .21)
      foldedStack(.28, 0, 1.763, garmentPalette[2]!, 'denim', 3, .235, .21)
      // Centre boutique hat/gift box with ribbon band on the upper shelf.
      add(details, 0, 0, 1.825, .22, .2, .12, 0xefe7d6)
      add(details, 0, 0, 1.886, .232, .212, .022, 0x353b42)
      if (high) add(details, 0, -.103, 1.825, .024, .004, .12, 0xc39a5b)
    } else {
      for (const x of [-.44, .44]) board('clothing-top-end-bar', x, 0, h - .016, .032, d - .122, .032, mats.white)
      hangGarments(h - .016, false, 0)
      for (const x of [-.44, .44]) board('clothing-foot', x, 0, .025, .065, d, .05, mats.white)
      // Merchandised lower deck: folded knitwear stack, matching sneakers and boutique easel card.
      foldedStack(-.24, .02, .138, garmentPalette[4]!, 'knit', 3, .24, .22)
      shoePair(sneakers, .18, .02, .138, shoePalette[0]!)
      const stand = board('table-sign-stand', -.24, -.16, .205, .135, .016, .115, mats.darkSteel)
      if (stand) stand.rotation.x = .22
      fixtureArt.tiltedFace(retailPrint.boutiqueTag, -.24, -.17, .208, .122, .082, .22)
    }
  } else if (variant === 'clothing-table') {
    frame(.7425, true)
    // Lower riser platform (top at 0.915 m) creates a styled boutique focal vignette within the 1.05 m height envelope.
    for (const [z, w, depth] of [[.18, .91, d - .04], [.76, .94, d], [.9, .62, .28]] as const) {
      board('folded-clothing-deck', 0, z > .8 ? .17 : 0, z, w, depth, z > .8 ? .03 : .035, mats.white)
    }
    for (const x of [-.27, .27]) board('table-riser', x, .26, .83125, .018, .018, .1075, mats.white)
    // Keep the rear stacks forward of the riser and leave its full height clear.
    for (const x of [-.25, .25]) for (const y of [-.21, .14]) {
      foldedStack(x, y, .778, garmentPalette[(x < 0 ? 0 : 3) + (y < 0 ? 0 : 1)]!,
        y < 0 && x < 0 ? 'knit' : 'cotton', 3, .24, .21)
    }
    if (high) {
      add(details, 0, -.21, .788, .12, .16, .016, 0x353b42)
      add(details, 0, -.21, .804, .095, .13, .016, 0xe7dcc6)
    }
    // Lower deck: tall knitwear and denim stacks.
    foldedStack(-.25, -.08, .198, garmentPalette[2]!, 'denim', 5, .25, .23)
    foldedStack(.25, -.08, .198, garmentPalette[5]!, 'knit', 5, .25, .23)
    // Top riser focal vignette: folded hero sweaters + handbag pouch + angled boutique sign reaching exact 1.05 m.
    foldedStack(-.15, .17, .915, garmentPalette[3]!, 'knit', 2, .22, .19)
    add(pouches, -.15, .17, .99, .165, .071, .05, 0x3b312a, .12)
    const sign = board('table-sign-stand', .16, .16, .982, .175, .016, .132, mats.darkSteel)
    if (sign) sign.rotation.x = .18
    // Keep exact overall height 1.050 m via a crisp top cap rail on the easel stand.
    add(details, .16, .172, 1.046, .175, .012, .008, 0x32383e)
    fixtureArt.tiltedFace(retailPrint.hdrApparel, .16, .15, .986, .158, .052, .18)
    if (!low) priceArt.face(retailPrint.boutiqueTag, 0, -d / 2 - .001, .76, .18, .034)
  } else {
    // Boutique shoe and handbag display rack (clothing-shoes).
    frame(h - .04)
    for (const [idx, z] of ([.14, .52, .9, h - .02] as const).entries()) {
      board('shoe-display-deck', 0, 0, z, .94, d, .04)
      if (idx > 0) board('clothing-led-strip', 0, -d / 2 + .06, z - .024, .82, .014, .008, mats.retailWarmLight)
      if (idx < 3 && !low) {
        for (let pair = 0; pair < 3; pair++) {
          priceArt.face(retailPrint.boutiqueTag, -.29 + pair * .29, -d / 2 - .001, z, .11, .036)
        }
      }
    }
    fixtureArt.face(retailPrint.hdrBoutique, 0, -d / 2 - .001, h - .02, .68, .036)
    // Deck 0: sneakers; Deck 1: leather loafers; Deck 2: ankle boots in front of structured handbags.
    for (let pair = 0; pair < 3; pair++) {
      const cx = -.29 + pair * .29
      shoePair(sneakers, cx, -.02, .16, shoePalette[pair]!)
      shoePair(loafers, cx, -.02, .54, shoePalette[(pair + 3) % shoePalette.length]!)
      shoePair(boots, cx, -.095, .92, shoePalette[(pair + 1) % shoePalette.length]!)
    }
    // Featured structured handbags staged neatly behind the boots on the upper deck (clearing z = 1.31 m).
    for (const [i, x] of ([-.27, .02, .3] as const).entries()) {
      const bagColor = [0x9c6240, 0x2f4346, 0x5c363e][i]!
      if (i === 1) add(flaps, x, .13, .92, .21, .102, .17, bagColor, -.12)
      else add(totes, x, .134, .92, .2, .115, .2, bagColor, i === 0 ? .13 : -.18)
    }
  }

  if (!low) {
    const textile = mats.shelfGoodsTextile
    if (shirts.length) stockBatch(g, textile, 'stock-garments', shirts, hangingClothingGeometry('cotton'))
    if (jackets.length) stockBatch(g, textile, 'stock-jackets', jackets, hangingClothingGeometry('denim'))
    if (sweaters.length) stockBatch(g, textile, 'stock-sweaters', sweaters, hangingClothingGeometry('knit'))
    for (const fabric of ['cotton', 'knit', 'denim'] as const) {
      if (folded[fabric].length) stockBatch(g, textile, `stock-folded-${fabric}`, folded[fabric], foldedClothingGeometry(fabric))
    }
    if (hangers.length) {
      stockBatch(g, mats.shelfGoods, 'stock-hangers', hangers, garmentHangerGeometry(false))
      if (high) stockBatch(g, mats.shelfGoods, 'stock-hanger-hooks', hangers.map(part => ({ ...part, color: 0xb0b6bb })), garmentHangerGeometry(true))
    }
    stockShoes(g, mats, 'sneakers', sneakers)
    stockShoes(g, mats, 'loafers', loafers)
    stockShoes(g, mats, 'boots', boots)
    stockHandbags(g, mats, 'stock-totes', 'tote', totes)
    stockHandbags(g, mats, 'stock-flaps', 'flap', flaps)
    stockHandbags(g, mats, 'stock-pouches', 'pouch', pouches)
    if (details.length) stockBatch(g, mats.shelfGoods, 'stock-details', details)
  }
  if (fixtureArt.hasDecals) fixtureArt.addTo(g, mats.retailPrint)
  if (!low && priceArt.hasDecals) priceArt.addTo(g, mats.retailPrint, 'retail-price-labels')
}
