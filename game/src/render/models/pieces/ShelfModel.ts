// Stocked shop fixtures, GAME-SPEC §5.7. The shopping face is local −y.
import * as THREE from 'three'
import { PieceBuilder, C, slab, placeLocal, placeLocalAtEdge } from '../PieceBuilder.ts'
import { isHotFoodCounter, shelfEdgeDepth, shelfSpec, shelfVariant, shelfWidth } from '../../../sim/shelves.ts'
import type { Module } from '../../../sim/types.ts'
import { isHighDetail, isLowDetail, tierCylinderGeometry } from '../tierGeometry.ts'
import { buildDisplayShelves } from './DisplayShelves.ts'
import { buildWideBackbar } from './WideBackbar.ts'
import { buildShopShelf } from './ShopShelves.ts'
import { ConvenienceStock } from './ConvenienceStock.ts'
import { retailPrint } from './RetailArt.ts'
import { buildHotFoodCounter } from './HotFoodCounter.ts'

type Part = { x: number; y: number; z: number; w: number; d: number; h: number; color: number }

/** Repeated stock and fittings are batched across every deck. */
function batch(g: THREE.Group, mat: THREE.Material, parts: Part[], name: string): void {
  if (isLowDetail() || !parts.length) return
  const mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), mat, parts.length)
  mesh.name = name
  const matrix = new THREE.Matrix4(), color = new THREE.Color()
  parts.forEach((p, i) => {
    matrix.makeScale(p.w, p.d, p.h).setPosition(p.x, p.y, p.z)
    mesh.setMatrixAt(i, matrix)
    mesh.setColorAt(i, color.setHex(p.color))
  })
  mesh.instanceMatrix.needsUpdate = true
  mesh.instanceColor!.needsUpdate = true
  mesh.computeBoundingSphere()
  g.add(mesh)
}

export class ShelfModel extends PieceBuilder {
  readonly kind = 'shelf'
  build(mod: Extract<Module, { type: 'shelf' }>): THREE.Group {
    const g = new THREE.Group(), mats = this.ctx.mats
    const variant = shelfVariant(mod.cfg.variant), spec = shelfSpec(variant)
    if (isHotFoodCounter(variant)) {
      buildHotFoodCounter(g, mats, variant)
      return placeLocal(g, mod)
    }
    if (variant === 'books' || variant === 'bags') {
      buildDisplayShelves(g, mats, variant)
      return placeLocalAtEdge(g, mod, spec.depth, this.ctx.data?.modules)
    }
    if (shelfWidth(variant) > 1) {
      buildWideBackbar(g, mats, shelfWidth(variant))
      return placeLocalAtEdge(g, mod, spec.depth, this.ctx.data?.modules)
    }
    if (buildShopShelf(g, mats, variant)) return placeLocalAtEdge(g, mod, spec.depth, this.ctx.data?.modules)
    const low = isLowDetail(), high = isHighDetail()
    const openCooler = variant === 'cooler-open'
    const cooler = openCooler || variant === 'cooler' || variant === 'cooler-dark', wire = variant === 'wire'
    const white = variant.startsWith('white') || variant === 'cooler'
    const frame = white ? mats.white : mats.darkSteel
    const height = spec.height, depth = spec.depth, front = -depth / 2, back = depth / 2 - 0.035
    const coolerBaseTop = openCooler ? .28 : .23, coolerTopBottom = height - 0.06
    const shellH = coolerTopBottom - coolerBaseTop, shellZ = (coolerBaseTop + coolerTopBottom) / 2
    const stock = new ConvenienceStock(), fittings: Part[] = []
    const add = (list: Part[], x: number, y: number, z: number, w: number, d: number, h: number, color: number): void => {
      if (low) return
      list.push({ x, y, z, w, d, h, color })
    }
    const railColor = white ? C.steel : C.darkSteel
    if (wire) {
      for (const x of [-0.41, 0.41]) for (const y of [front + 0.06, back - 0.03]) {
        const wheel = new THREE.Mesh(tierCylinderGeometry(0.035, 0.035, 0.027, 20, 6, 4), mats.rubber)
        wheel.rotation.z = Math.PI / 2
        wheel.position.set(x, y, 0.035)
        g.add(wheel)
        slab(g, mats.steel, x, y, 0.085, 0.025, 0.035, 0.07)
      }
      slab(g, frame, 0, 0, 0.12, 0.92, depth - 0.05, 0.035)
    } else {
      // Recess the gondola's plinth behind its black toe strip while retaining
      // the tile-edge silhouette. Its old flush front faces fought for depth.
      slab(g, frame, 0, cooler ? 0 : 0.006, cooler ? coolerBaseTop / 2 : 0.085, 0.96, cooler ? depth : depth - 0.012, cooler ? coolerBaseTop : 0.17).name = 'shelf-base'
      // Stand the trim proud of the plinth: a flush front face flickers against it.
      slab(g, mats.rubber, 0, front + (openCooler ? .005 : cooler ? -.006 : .006), 0.04, 0.88, 0.012, 0.045).name = 'shelf-base-trim'
    }
    if (!wire) {
      const backBottom = cooler ? coolerBaseTop : 0.17
      const backTop = cooler ? coolerTopBottom : height - 0.02
      slab(g, cooler ? mats.retailColdBack : white ? mats.white : mats.shelfPanel, 0, back, (backBottom + backTop) / 2, cooler ? 0.86 : 0.855, 0.035, backTop - backBottom).name = 'shelf-back'
      if (white && !cooler && high) for (let z = 0.27; z < height - 0.2; z += 0.11) for (const x of [-0.39, 0.39]) {
        add(fittings, x, back - 0.02, z, 0.008, 0.006, 0.023, C.darkSteel)
      }
    }
    // Slender posts keep the aisle ends open instead of enclosing the stock.
    for (const x of [-0.45, 0.45]) {
      if (cooler) {
        // Panels butt into the base and lid; no coplanar full-height posts beneath them.
        // The open merchandiser keeps its jambs behind the shelf-front air curtain.
        slab(g, frame, x < 0 ? -0.455 : 0.455, openCooler ? .08 : 0, shellZ, 0.05, openCooler ? depth - .16 : depth, shellH).name = x < 0 ? 'cooler-side-left' : 'cooler-side-right'
        continue
      }
      const postBottom = wire ? 0 : 0.17
      slab(g, frame, x, back, (height + postBottom) / 2, 0.045, 0.055, height - postBottom).name = x < 0 ? 'shelf-post-left' : 'shelf-post-right'
      if (wire) {
        const postH = 1.27
        slab(g, frame, x, front + 0.02, postH / 2, 0.035, 0.035, postH)
        if (wire) {
          const rise = 0.12, run = back - front - 0.02
          const brace = slab(g, frame, x, (front + 0.02 + back) / 2, postH + rise / 2, 0.025, Math.hypot(run, rise), 0.025)
          brace.rotation.x = Math.atan2(rise, run)
        }
      }
    }
    spec.levels.forEach((level, row) => {
      const deck = level + 0.015
      slab(g, cooler ? mats.retailColdBack : white ? mats.white : mats.steel, 0, cooler ? -0.015 : -0.01875, level, cooler ? 0.84 : 0.855, cooler ? depth - 0.07 : depth - 0.0775, 0.03).name = `shelf-deck-${row}`
      slab(g, cooler ? mats.darkSteel : white ? mats.blue : mats.darkSteel, 0, front + 0.013, level, cooler ? 0.87 : 0.855, 0.026, 0.047).name = 'shelf-price-rail'
      stock.prices(front - .001, level, .83, 8, row)
      if (row % 3 === 1) stock.prints.face(retailPrint.offer, .277, front - .003, level + .038, .20, .062)
      if (cooler) {
        slab(g, mats.retailColdLight, 0, front + .076, level - .018, .78, .021, .007).name = 'cooler-deck-light'
        if (high) for (let i = 0; i < 7; i++) add(fittings, -.31 + i * .103, .025, deck + .004, .004, depth - .19, .008, C.steel)
        if (openCooler) slab(g, mats.glass, 0, front + .038, deck + .022, .82, .009, .044).name = 'cooler-deck-guard'
      }
      const guardH = wire ? 0.105 : 0.052
      if (!cooler && !low) {
        add(fittings, 0, front + 0.047, deck + guardH, 0.84, 0.009, 0.009, railColor)
        const bars = wire ? (high ? 15 : 8) : (high ? 8 : 4)
        for (let i = 0; i < bars; i++) add(fittings, -0.4 + i * 0.8 / (bars - 1), front + 0.047, deck + guardH / 2, 0.006, 0.006, guardH, railColor)
        for (const x of [-0.42, 0.42]) {
          add(fittings, x, -0.015, deck + guardH, 0.009, depth - 0.1, 0.009, railColor)
          add(fittings, x, 0.07, level - 0.025, 0.025, depth * 0.6, 0.055, railColor)
          if (wire && high) for (let j = 0; j < 5; j++) add(fittings, x, front + 0.05 + j * 0.075, deck + guardH / 2, 0.006, 0.006, guardH, railColor)
        }
      }
      if (!low) {
        const bottleRow = cooler || row % 3 === 1
        for (let lane = 0; lane < 2; lane++) for (let i = 0; i < 8; i++) {
          const x = -.357 + i * .102 + lane * .009, y = front + .124 + lane * .146
          // Paired product facings, with a second row of stock behind them.
          const facing = Math.floor(i / 2)
          if (openCooler && row === 0) {
            stock.readyMeal(18 + facing % 2, x, y, deck)
          } else if (bottleRow) {
            const tile = 8 + (facing + row * 3) % 8
            const h = tile === 13 || tile === 14 ? .149 : tile === 15 ? .168 : .205
            stock.drink(tile, x, y, deck, .066 + (tile % 3) * .005, h)
          } else {
            const tile = (facing + row * 3) % 8
            stock.snack(tile, x, y, deck, .091, .077, .145 + (tile % 4) * .025)
          }
        }
      }
    })
    const headerH = wire ? 0.23 : cooler ? 0.14 : 0.18
    const headerZ = (cooler ? coolerTopBottom : height) - headerH / 2, headerY = wire ? back : cooler ? front + 0.04 : back - 0.045
    slab(g, cooler ? (white ? mats.blue : mats.darkSteel) : frame, 0, headerY, headerZ, cooler ? 0.86 : 0.855, 0.055, headerH).name = 'shelf-header'
    stock.prints.face(cooler ? retailPrint.chilled : retailPrint.snacks, 0, headerY - .028, headerZ, .80, headerH - .031)
    if (cooler) {
      slab(g, frame, 0, 0, height - 0.03, 0.96, depth, 0.06).name = 'cooler-top'
      slab(g, mats.retailColdLight, 0, front + .078, coolerTopBottom - headerH - .005, .80, .025, .011).name = 'cooler-canopy-light'
      for (const x of [-.411, .411]) {
        slab(g, mats.retailColdLight, x, front + .058, 1.05, .014, .016, 1.45).name = 'cooler-jamb-light'
        if (openCooler) {
          slab(g, mats.glass, x > 0 ? .425 : -.425, front + .066, 1.06, .012, .125, 1.50).name = 'cooler-end-glass'
        }
      }
      if (!openCooler) for (const side of [-1, 1]) {
        const x = side * .217, handle = x - side * .162
        slab(g, mats.glass, x, front + .005, 1.034, .398, .012, 1.6).name = 'cooler-door-glass'
        for (const edge of [-.207, .207]) {
          slab(g, mats.steel, x + edge, front, 1.034, .018, .03, 1.64).name = 'cooler-door-stile'
          slab(g, mats.rubber, x + edge - Math.sign(edge) * .013, front + .007, 1.034, .007, .012, 1.59).name = 'cooler-door-gasket'
        }
        for (const z of [.214, 1.854]) slab(g, mats.steel, x, front, z, .434, .03, .023).name = 'cooler-door-rail'
        for (const z of [.3, 1.76]) slab(g, mats.darkSteel, x + side * .213, front - .019, z, .039, .021, .064).name = 'cooler-door-hinge'
        for (const z of [.94, 1.18]) slab(g, mats.steel, handle, front - .026, z, .022, .042, .023).name = 'cooler-handle-mount'
        slab(g, mats.darkSteel, handle, front - .051, 1.06, .019, .023, .262).name = 'cooler-pull-handle'
      }
      const ventY = openCooler ? front + .004 : front - .004
      if (!low) {
        const ventCount = high ? 24 : 12
        const ventStep = high ? .033 : .066
        for (let i = 0; i < ventCount; i++) add(fittings, -.395 + i * ventStep, ventY, .141, .019, .014, .066, C.black)
      }
      slab(g, mats.retailColdLight, .36, ventY - .009, .066, .052, .011, .018).name = 'cooler-temperature-display'
    }
    stock.addTo(g, mats, cooler ? 'cold' : undefined)
    batch(g, mats.shelfGoods, fittings, 'shelf-details')
    // The cooler's handles also stay inside its reserved tile.
    return placeLocalAtEdge(g, mod, shelfEdgeDepth(variant), this.ctx.data?.modules)
  }
}
