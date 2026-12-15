import * as THREE from 'three'
import { slab, type ModelMaterials } from '../PieceBuilder.ts'
import { isHighDetail, isLowDetail, tierPanelGeometry } from '../tierGeometry.ts'
import { shelfSpec } from '../../../sim/shelves.ts'
import {
  appleGeometry,
  berryGeometry,
  pearGeometry,
  stockBanana,
  stockBatch,
  stockSphere,
  type StockPart,
} from './ShopStock.ts'
import { RetailDecals, retailPrint } from './RetailArt.ts'

const appleTones = [0xc8392b, 0xd84e38, 0xb83024, 0xd24330]
const pearTones = [0x9dc248, 0xb1ce55, 0x8fb53f]
const orangeTones = [0xee9226, 0xf4a534, 0xe4841c]
const grapeTones = [0x613275, 0x723d89, 0x542966]
const berryTones = [0xd43547, 0xe24554, 0xc22a3c]

/** Market-style wooden fruit island or tiered produce stand with sculpted varieties and chalkboard tags. */
export function buildProduceDisplay(g: THREE.Group, mats: ModelMaterials, tiered: boolean): void {
  const { height: h, depth: d } = shelfSpec(tiered ? 'fruit-tiered' : 'fruit-island')
  const low = isLowDetail(), high = isHighDetail()
  const apples: StockPart[] = [], pears: StockPart[] = [], oranges: StockPart[] = [], bananas: StockPart[] = []
  const grapes: StockPart[] = [], berries: StockPart[] = [], details: StockPart[] = []
  const fixtureArt = new RetailDecals(), priceArt = new RetailDecals()
  const add = (list: StockPart[], x: number, y: number, z: number, w: number, depth: number, height: number, color: number, turn = 0, tilt = 0) => {
    if (low) return
    list.push({ x, y, z, w, d: depth, h: height, color, turn, tilt })
  }
  const board = (name: string, x: number, y: number, z: number, w: number, depth: number, height: number, mat: THREE.Material = mats.woodLight) => {
    if (name === 'fruit-header-light' && !high) return
    let mesh: THREE.Mesh
    if (height < .06) {
      mesh = new THREE.Mesh(tierPanelGeometry(w, depth, height, 'z'), mat)
      mesh.position.set(x, y, z)
      g.add(mesh)
    } else {
      mesh = slab(g, mat, x, y, z, w, depth, height)
    }
    mesh.name = name
  }

  const rows = tiered ? 3 : 2
  const postFrontY = d / 2 - .0425
  const binWallTop = .8975
  board('fruit-plinth', 0, 0, .09, .88, d - .05, .18, mats.woodDark)
  if (!tiered) {
    // Slatted timber market base on both front and back shopping sides, ending cleanly at corner posts.
    for (const side of [-1, 1]) {
      for (let k = 0; k < 6; k++) {
        board('fruit-island-slat', 0, side * (d / 2 - .014), .24 + k * .102, .885, .026, .092)
      }
    }
    for (const x of [-.46, .46]) board('fruit-side', x, 0, .45, .035, d - .085, .7)
    // Solid timber spine cleanly closes the seam between left and right island crates.
    board('fruit-centre-rail', 0, 0, .8475, .025, d - .085, .1, mats.woodDark)
  }

  const crateTags = [
    retailPrint.fruitApple,
    retailPrint.fruitPear,
    retailPrint.fruitOrange,
    retailPrint.fruitBanana,
    retailPrint.fruitGrape,
    retailPrint.fruitBerry,
  ]

  for (let row = 0; row < rows; row++) {
    const trayDepth = tiered ? .2 : .405
    const y = tiered ? -.215 + row * .19 : -.205 + row * .41
    const z = tiered ? .35 + row * .43 : .78
    const binW = tiered ? .424 : .43
    const binXs: readonly [number, number] = tiered ? [-.218, .218] : [-.2275, .2275]
    if (tiered) {
      // Cantilever brackets tuck strictly inside the rear uprights and butt into their front face.
      const bracketLen = postFrontY - (y - .04)
      for (const x of [-.431, .431]) {
        board('fruit-tier-bracket', x, (y - .04 + postFrontY) / 2, z - .035, .022, bracketLen, .035, mats.darkSteel)
      }
    }
    for (const [sideIdx, x] of binXs.entries()) {
      board('fruit-bin-floor', x, y, z, binW, trayDepth, .035)
      // Side walls and front/back lips sit strictly above the floor and butt cleanly at corners.
      for (const edge of [-1, 1]) {
        board('fruit-bin-side', x + edge * (binW / 2 - .008), y, z + .0675, .016, trayDepth, .1, mats.woodDark)
        board('fruit-bin-lip', x, y + edge * (trayDepth / 2 - .01), z + .0675, binW - .032, .02, .1)
      }
      if (low) continue
      // Kraft parchment crate liner under the produce.
      add(details, x, y, z + .021, binW - .04, trayDepth - .044, .005, 0xf0e4c8)

      const kind = tiered ? (row * 2 + sideIdx) % 6 : (row * 2 + sideIdx) % 4
      const cols = 4, lanes = tiered ? 2 : 4
      const xPitch = .09, xStart = x - 1.5 * xPitch
      const yPitch = tiered ? .078 : .09, yStart = y - ((lanes - 1) / 2) * yPitch

      if (kind === 0) {
        // Fuji apples: lower bed + nested upper mound with woody stems and leaves.
        for (let i = 0; i < cols; i++) for (let j = 0; j < lanes; j++) {
          const px = xStart + i * xPitch, py = yStart + j * yPitch, pz = z + .074
          add(apples, px, py, pz, .084, .084, .082, appleTones[(i + j) % appleTones.length]!, (i - j) * .35)
          if (high) {
            add(details, px, py, pz + .041, .007, .007, .016, 0x5c3e26)
            if ((i + j) % 2 === 0) add(details, px + .012, py, pz + .043, .022, .011, .004, 0x5d8d3b, .4)
          }
        }
        for (let i = 0; i < cols - 1; i++) for (let j = 0; j < Math.max(1, lanes - 1); j++) {
          const px = xStart + (i + .5) * xPitch, py = yStart + (lanes > 1 ? (j + .5) * yPitch : 0), pz = z + .13
          add(apples, px, py, pz, .082, .082, .08, appleTones[(i + j + 1) % appleTones.length]!, i * .5)
          if (high) add(details, px, py, pz + .04, .007, .007, .015, 0x5c3e26)
        }
      } else if (kind === 1) {
        // Crisp green pears: tapered silhouette with slight natural tilt.
        for (let i = 0; i < cols; i++) for (let j = 0; j < lanes; j++) {
          const px = xStart + i * xPitch, py = yStart + j * yPitch, pz = z + .08
          add(pears, px, py, pz, .078, .078, .096, pearTones[(i + j) % pearTones.length]!, (i + j) * .4, .14)
          if (high) add(details, px, py + .006, pz + .049, .006, .006, .016, 0x5b3f27)
        }
        for (let i = 0; i < cols - 1; i++) for (let j = 0; j < Math.max(1, lanes - 1); j++) {
          const px = xStart + (i + .5) * xPitch, py = yStart + (lanes > 1 ? (j + .5) * yPitch : 0), pz = z + .135
          add(pears, px, py, pz, .076, .076, .092, pearTones[(i + j + 2) % pearTones.length]!, i * .6, -.12)
          if (high) add(details, px, py - .005, pz + .047, .006, .006, .015, 0x5b3f27)
        }
      } else if (kind === 2) {
        // Navel oranges: plump oblate citrus with green calyx button.
        for (let i = 0; i < cols; i++) for (let j = 0; j < lanes; j++) {
          const px = xStart + i * xPitch, py = yStart + j * yPitch, pz = z + .072
          add(oranges, px, py, pz, .085, .085, .078, orangeTones[(i + j) % orangeTones.length]!)
          if (high) add(details, px, py, pz + .04, .012, .012, .006, 0x4b7733)
        }
        for (let i = 0; i < cols - 1; i++) for (let j = 0; j < Math.max(1, lanes - 1); j++) {
          const px = xStart + (i + .5) * xPitch, py = yStart + (lanes > 1 ? (j + .5) * yPitch : 0), pz = z + .126
          add(oranges, px, py, pz, .083, .083, .076, orangeTones[(i + j + 1) % orangeTones.length]!)
          if (high) add(details, px, py, pz + .039, .012, .012, .006, 0x4b7733)
        }
      } else if (kind === 3) {
        // Banana hands: 3-finger curved bunches joined at a dark brown crown stalk.
        const bunches = tiered ? 3 : 4
        const bLanes = tiered ? 1 : 2
        for (let i = 0; i < bunches; i++) for (let j = 0; j < bLanes; j++) {
          const bx = x - (bunches === 3 ? .108 : .132) + i * (bunches === 3 ? .108 : .088)
          const by = tiered ? y : y - .082 + j * .164
          add(details, bx - .034, by, z + .11, .022, .034, .018, 0x62492b)
          for (let f = -1; f <= 1; f++) {
            add(bananas, bx + .005, by + f * .025, z + .088 + Math.abs(f) * .008, .12, .165, .165,
              f === 0 ? 0xf0cc4b : 0xe5be40, -.32 + f * .1)
          }
        }
      } else if (kind === 4) {
        // Purple table grape clusters: 7-berry pyramidal clusters with green woody stem.
        for (let i = 0; i < 3; i++) for (let j = 0; j < 2; j++) {
          const cx = x - .112 + i * .112, cy = y - .038 + j * .076
          if (high) add(details, cx, cy, z + .124, .009, .024, .018, 0x5c7c37)
          const offsets: readonly [number, number, number][] = [
            [-.019, -.015, .062], [.019, -.015, .062], [0, .017, .062],
            [-.02, .004, .086], [.02, .004, .086], [0, -.014, .088], [0, .002, .108],
          ]
          offsets.forEach(([ox, oy, oz], idx) => {
            add(grapes, cx + ox, cy + oy, z + oz, .035, .035, .037, grapeTones[(idx + i) % grapeTones.length]!)
          })
        }
      } else {
        // Fresh strawberry punnets: vented green pulp trays filled with conical red berries.
        for (let i = 0; i < 3; i++) {
          const px = x - .122 + i * .122
          add(details, px, y, z + .056, .106, .128, .058, 0x557b4a)
          for (let r = 0; r < 2; r++) for (let c = 0; c < 3; c++) {
            const bx = px - .031 + c * .031, by = y - .028 + r * .056
            add(berries, bx, by, z + .098 + ((r + c) % 2) * .008, .031, .031, .041, berryTones[(r + c + i) % berryTones.length]!)
            if (high) add(details, bx, by, z + .119 + ((r + c) % 2) * .008, .016, .016, .005, 0x4b8036)
          }
        }
      }

      // Framed chalkboard produce price tag on the customer-facing lip of each crate.
      const faceBack = !tiered && row === 1
      const signY = faceBack ? y + trayDepth / 2 + .004 : y - trayDepth / 2 - .004
      add(details, x, signY, z + .0675, .17, .007, .066, 0x262d29)
      if (faceBack) {
        priceArt.faceBack(crateTags[kind]!, x, signY + .005, z + .0675, .158, .056)
      } else {
        priceArt.face(crateTags[kind]!, x, signY - .005, z + .0675, .158, .056)
      }
    }
  }

  if (tiered) {
    for (const x of [-.46, .46]) board('fruit-end-post', x, d / 2 - .025, h / 2, .035, .035, h, mats.woodDark)
    board('fruit-header', 0, d / 2 - .025, h - .055, .885, .035, .11, mats.woodDark)
    fixtureArt.face(retailPrint.hdrFreshFruit, 0, d / 2 - .044, h - .055, .82, .092)
    board('fruit-header-light', 0, d / 2 - .046, h - .114, .82, .016, .01, mats.retailWarmLight)
  } else {
    // Corner posts terminate flush with the wooden crate rim; the glass sneeze-guard rises cleanly off the centre rail.
    for (const x of [-.46, .46]) {
      board('fruit-end-post', x, d / 2 - .025, binWallTop / 2, .035, .035, binWallTop, mats.woodDark)
      board('fruit-front-post', x, -d / 2 + .025, binWallTop / 2, .035, .035, binWallTop, mats.woodDark)
    }
    board('fruit-centre-divider', 0, 0, (binWallTop + h) / 2, .012, d - .095, h - binWallTop, mats.glass)
    // Market banner plaques mounted cleanly on the wooden front & back slatted sides.
    fixtureArt.face(retailPrint.hdrFreshFruit, 0, -d / 2, .46, .58, .145)
    fixtureArt.faceBack(retailPrint.hdrFreshFruit, 0, d / 2, .46, .58, .145)
  }

  if (!low) {
    if (apples.length) stockBatch(g, mats.shelfGoods, 'stock-apples', apples, appleGeometry())
    if (pears.length) stockBatch(g, mats.shelfGoods, 'stock-pears', pears, pearGeometry())
    if (oranges.length) stockBatch(g, mats.shelfGoods, 'stock-produce', oranges, stockSphere())
    if (bananas.length) stockBatch(g, mats.shelfGoods, 'stock-bananas', bananas, stockBanana())
    if (grapes.length) stockBatch(g, mats.shelfGoods, 'stock-grapes', grapes, stockSphere())
    if (berries.length) stockBatch(g, mats.shelfGoods, 'stock-berries', berries, berryGeometry())
    if (details.length) stockBatch(g, mats.shelfGoods, 'stock-details', details)
  }
  if (fixtureArt.hasDecals) fixtureArt.addTo(g, mats.retailPrint)
  if (!low && priceArt.hasDecals) priceArt.addTo(g, mats.retailPrint, 'retail-price-labels')
}
