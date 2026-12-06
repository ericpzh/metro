import * as THREE from 'three'
import { slab, type ModelMaterials } from '../PieceBuilder.ts'
import { omitModelDetail, panelModelDetail } from '../../modelDetail.ts'
import {
  handbagBucketGeometry,
  handbagFlapGeometry,
  handbagSaddleGeometry,
  handbagToteGeometry,
  stockBatch,
  type StockPart,
} from './ShopStock.ts'
import { RetailDecals, retailPrint } from './RetailArt.ts'

const bookPalette = [0x354d66, 0xa85842, 0x567461, 0xc7a455, 0x7d3d45, 0xd8d0be, 0x2f3842, 0xb98563]
const bagPalette = [0x2b3c4d, 0x9b6240, 0x3b594b, 0xc4b092, 0x7b333a, 0x282b30, 0xd9cfbe, 0x624d42]
const coverTiles = [
  retailPrint.bookCity,
  retailPrint.bookArch,
  retailPrint.bookDesign,
  retailPrint.bookCoffee,
  retailPrint.bookBotany,
]

/** Full-width wooden bookcase or illuminated boutique handbag cubbies, on a two-cell run. */
export function buildDisplayShelves(g: THREE.Group, mats: ModelMaterials, variant: 'books' | 'bags'): void {
  const books = variant === 'books', columns = books ? 2 : 5, rows = books ? 6 : 5
  const material = books ? mats.wood : mats.white
  const board = (name: string, x: number, y: number, z: number, w: number, d: number, h: number, axis: 'x' | 'y' | 'z') => {
    const mesh = slab(g, material, x, y, z, w, d, h); mesh.name = name; panelModelDetail(mesh, axis)
  }
  // Panels butt at their edges; no duplicate rear/side or divider/deck skins.
  board('display-back', .5, .1875, 1.035, 1.88, .025, 1.97, 'y')
  for (const x of [-.455, 1.455]) board('display-side', x, 0, 1.025, .03, .4, 2.05, 'x')
  const pitch = 1.88 / columns, rise = 2 / rows
  for (let row = 0; row <= rows; row++) {
    const deckZ = .035 + row * rise
    board('display-deck', .5, -.0125, deckZ, 1.88, .375, .03, 'z')
    // Warm recessed under-shelf LED strips illuminate every bay.
    if (row > 0) {
      for (let col = 0; col < columns; col++) {
        const strip = slab(g, mats.retailWarmLight, -.44 + (col + .5) * pitch, -.15, deckZ - .019, pitch - .05, .012, .007)
        strip.name = 'display-shelf-light'
        omitModelDetail(strip, true)
      }
    }
  }
  for (let row = 0; row < rows; row++) for (let col = 1; col < columns; col++) {
    board('display-divider', -.44 + col * pitch, -.0125, .035 + row * rise + rise / 2, .025, .375, rise - .03, 'x')
  }

  const fixtureArt = new RetailDecals(), priceArt = new RetailDecals(), stockArt = new RetailDecals()
  // Top fascia plaque identifies the bookstore or luxury leather section cleanly at any distance.
  fixtureArt.face(books ? retailPrint.hdrBooks : retailPrint.hdrBoutique, .5, -.201, 2.035, .96, .028)

  if (books) {
    const volumes: StockPart[] = [], pages: StockPart[] = [], details: StockPart[] = []
    for (let row = 0; row < rows; row++) for (let col = 0; col < columns; col++) {
      const left = -.44 + col * pitch, floor = .05 + row * rise
      // 11 varied upright volumes on the left of each bay, held by a slim dark steel bookend.
      let cursor = left + .035
      for (let i = 0; i < 11; i++) {
        const seed = row * 17 + col * 7 + i
        const thick = .029 + (seed % 4) * .005
        const bh = .188 + ((seed * 3) % 5) * .017
        const bd = .195 + (seed % 3) * .014
        const x = cursor + thick / 2
        const color = bookPalette[seed % bookPalette.length]!
        volumes.push({ x, y: -.01, z: floor + bh / 2, w: thick, d: bd, h: bh, color })
        // Exposed cream page block visible along the top edge.
        pages.push({ x, y: -.005, z: floor + bh + .001, w: thick - .007, d: bd - .012, h: .003, color: 0xf1e8d3 })
        // Varied gold/cream spine bands and author colophons.
        const ySpine = -.01 - bd / 2 - .002
        details.push({ x, y: ySpine, z: floor + bh - .04, w: thick * .68, d: .004, h: .018, color: seed % 3 ? 0xe7d8b4 : 0x262b30 })
        if (seed % 2 === 0) details.push({ x, y: ySpine, z: floor + .032, w: thick * .62, d: .004, h: .008, color: 0xd9c28b })
        cursor += thick + .004
      }
      // L-shaped dark steel bookend supporting the upright row.
      details.push({ x: cursor + .005, y: -.01, z: floor + .068, w: .005, d: .14, h: .136, color: 0x30363c })

      // 1 face-out featured bestseller leaning back on a wire easel stand with full printed cover art.
      const fx = left + .59, fh = .215, fw = .152, fd = .024, tilt = .14
      const coverTile = coverTiles[(row * 2 + col) % coverTiles.length]!
      volumes.push({ x: fx, y: .02, z: floor + fh / 2 + .004, w: fw, d: fd, h: fh, color: bookPalette[(row + col + 2) % bookPalette.length]!, tilt })
      details.push({ x: fx, y: .062, z: floor + .065, w: .085, d: .006, h: .12, color: 0x32383e, tilt: -.22 })
      stockArt.tiltedFace(coverTile, fx, .02 - fd / 2 - .004, floor + fh / 2 + .004, fw * .92, fh * .92, tilt)

      // 3 horizontal folio art books stacked on the right with visible recessed cream page blocks & top cover print.
      for (let i = 0; i < 3; i++) {
        const z = floor + .013 + i * .026
        const color = bookPalette[(row + col + i + 3) % bookPalette.length]!
        volumes.push({ x: left + .815, y: -.01, z, w: .158, d: .215, h: .022, color, turn: (i - 1) * .04 })
        pages.push({ x: left + .815, y: -.01, z, w: .148, d: .22, h: .015, color: 0xf2ead5, turn: (i - 1) * .04 })
      }
      stockArt.top(coverTiles[(row + col + 3) % coverTiles.length]!, left + .815, -.01, floor + .078, .142, .192)
      if (row > 0 && row < 5) priceArt.face(retailPrint.boutiqueTag, left + pitch / 2, -.201, floor - .015, .13, .026)
    }
    stockBatch(g, mats.shelfGoods, 'stock-books', volumes)
    stockBatch(g, mats.shelfGoods, 'stock-pages', pages)
    stockBatch(g, mats.shelfGoods, 'stock-details', details)
  } else {
    // 25 luxury handbag cubbies with four distinct silhouettes, suede pads and price plaques.
    const totes: StockPart[] = [], flaps: StockPart[] = [], buckets: StockPart[] = [], saddles: StockPart[] = []
    const details: StockPart[] = [], handles: StockPart[] = []
    for (let row = 0; row < rows; row++) for (let col = 0; col < columns; col++) {
      const left = -.44 + col * pitch, floor = .05 + row * rise, x = left + pitch / 2
      const color = bagPalette[(row * 3 + col) % bagPalette.length]!
      const kind = (row + col) % 4
      // Soft suede / linen presentation pad on each cubby floor.
      details.push({ x, y: -.005, z: floor + .005, w: .27, d: .24, h: .01, color: 0xebe4d6 })
      const bagBase = floor + .01
      if (kind === 0) {
        // Structured top-handle tote with stitched front panel, brass clasp and base studs.
        totes.push({ x, y: 0, z: bagBase + .112, w: .24, d: .155, h: .215, color })
        details.push({ x, y: -.08, z: bagBase + .115, w: .165, d: .006, h: .09, color })
        details.push({ x, y: -.085, z: bagBase + .135, w: .028, d: .008, h: .024, color: 0xd0b068 })
        details.push({ x: x + .065, y: -.082, z: bagBase + .17, w: .024, d: .008, h: .048, color: 0xb78b56 }) // luggage tag
        handles.push({ x, y: -.02, z: bagBase + .212, w: .105, d: .105, h: .105, color: 0x4b382e })
      } else if (kind === 1) {
        // Quilted flap crossbody bag with distinct flap edge, gold turn-lock and slim chain arch.
        flaps.push({ x, y: 0, z: bagBase + .092, w: .245, d: .105, h: .175, color })
        details.push({ x, y: -.056, z: bagBase + .128, w: .228, d: .012, h: .082, color })
        details.push({ x, y: -.064, z: bagBase + .095, w: .03, d: .009, h: .022, color: 0xd7b76c })
        handles.push({ x, y: 0, z: bagBase + .175, w: .11, d: .11, h: .125, color: 0xcab06a })
      } else if (kind === 2) {
        // Drawstring leather bucket bag with cinched collar and brass grommet band.
        buckets.push({ x, y: 0, z: bagBase + .112, w: .19, d: .175, h: .222, color })
        details.push({ x, y: -.072, z: bagBase + .162, w: .14, d: .012, h: .012, color: 0xcfb068 })
        details.push({ x: x + .04, y: -.086, z: bagBase + .13, w: .014, d: .014, h: .056, color: 0x5c4334 }) // tassel
        handles.push({ x, y: 0, z: bagBase + .212, w: .105, d: .105, h: .105, color: 0x5c4334 })
      } else {
        // Curved saddle satchel with curved flap and brass stirrup buckle.
        saddles.push({ x, y: 0, z: bagBase + .098, w: .235, d: .115, h: .19, color })
        details.push({ x, y: -.06, z: bagBase + .132, w: .21, d: .01, h: .086, color })
        details.push({ x, y: -.068, z: bagBase + .088, w: .024, d: .008, h: .034, color: 0xd5b56b })
        handles.push({ x, y: 0, z: bagBase + .188, w: .1, d: .1, h: .1, color: 0x4d3a30 })
      }
      if ((row + col) % 2 === 0) {
        details.push({ x: x - .115, y: -.135, z: floor + .018, w: .058, d: .022, h: .034, color: 0x2f3439, tilt: .22 })
        priceArt.tiltedFace(retailPrint.boutiqueTag, x - .115, -.148, floor + .019, .052, .028, .22)
      }
    }
    stockBatch(g, mats.shelfGoods, 'stock-bags', totes, handbagToteGeometry())
    stockBatch(g, mats.shelfGoods, 'stock-flap-bags', flaps, handbagFlapGeometry())
    stockBatch(g, mats.shelfGoods, 'stock-bucket-bags', buckets, handbagBucketGeometry())
    stockBatch(g, mats.shelfGoods, 'stock-saddle-bags', saddles, handbagSaddleGeometry())
    stockBatch(g, mats.shelfGoods, 'stock-details', details)
    stockBatch(g, mats.shelfGoods, 'stock-bag-handles', handles, new THREE.TorusGeometry(.5, .065, 5, 12, Math.PI).rotateX(Math.PI / 2))
  }

  fixtureArt.addTo(g, mats.retailPrint)
  if (priceArt.hasDecals) omitModelDetail(priceArt.addTo(g, mats.retailPrint, 'retail-price-labels'))
  if (stockArt.hasDecals) omitModelDetail(stockArt.addTo(g, mats.retailPrint, 'stock-printed-labels'))
}
