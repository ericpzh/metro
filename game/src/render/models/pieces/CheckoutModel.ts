import * as THREE from 'three'
import { applyDesktopScreenTile } from '../desktopScreen.ts'
import { PieceBuilder, slab, plate, placeLocal } from '../PieceBuilder.ts'
import type { Module } from '../../../sim/types.ts'
import { CHECKOUT_HEIGHT } from '../../../sim/constants.ts'
import { isHighDetail, isLowDetail, tierBoxGeometry, tierPanelGeometry } from '../tierGeometry.ts'
import { buildShopCounter } from './ShopCounter.ts'
import { counterLength } from '../../../sim/counters.ts'
import { ConvenienceStock } from './ConvenienceStock.ts'
import { retailPrint } from './RetailArt.ts'
import { convenienceWorktop } from './ConvenienceWorktop.ts'

function checkoutBox(
  parent: THREE.Object3D,
  mat: THREE.Material,
  x: number,
  y: number,
  z: number,
  sx: number,
  sy: number,
  sz: number,
  name?: string,
): THREE.Mesh {
  const mesh = new THREE.Mesh(tierBoxGeometry(sx, sy, sz), mat)
  mesh.position.set(x, y, z)
  if (name) mesh.name = name
  parent.add(mesh)
  return mesh
}

function checkoutPanel(
  parent: THREE.Object3D,
  mat: THREE.Material,
  x: number,
  y: number,
  z: number,
  sx: number,
  sy: number,
  sz: number,
  axis: 'x' | 'y' | 'z',
  name?: string,
): THREE.Mesh {
  const mesh = new THREE.Mesh(tierPanelGeometry(sx, sy, sz, axis), mat)
  mesh.position.set(x, y, z)
  if (name) mesh.name = name
  parent.add(mesh)
  return mesh
}

/** White convenience-store checkout with a stocked impulse display (§5.7). */
export class CheckoutModel extends PieceBuilder {
  readonly kind = 'checkout'
  build(mod: Extract<Module, { type: 'checkout' }>): THREE.Group {
    const g = new THREE.Group(), mats = this.ctx.mats
    if (buildShopCounter(g, mats, mod.cfg.variant, mod.w)) return placeLocal(g, mod)
    const high = isHighDetail()
    const low = isLowDetail()
    const extension = counterLength(mod.w) - 1, centre = extension / 2
    checkoutBox(g, mats.darkSteel, centre, 0, 0.055, 1 + extension, 0.72, 0.11, 'checkout-plinth')
    checkoutBox(g, mats.white, centre, 0.02, 0.515, 1 + extension, 0.68, 0.83, 'checkout-cabinet')
    convenienceWorktop(g, mats, 1 + extension, centre, 'checkout-worktop')
    if (extension) checkoutPanel(g, mats.white, .49 + centre, -.348, .53, extension - .02, .045, .8, 'y', 'checkout-fascia')
    // Split white fascia flanks a recessed four-tier merchandise rack.
    for (const x of [-0.33, 0.33]) {
      checkoutPanel(g, mats.white, x, -0.348, 0.53, 0.25, 0.045, 0.8, 'y', 'checkout-fascia')
      if (high) slab(g, mats.psu, x, -0.375, 0.18, 0.25, 0.012, 0.065)
    }
    checkoutPanel(g, mats.darkSteel, 0, -0.35, 0.5, 0.36, 0.035, 0.78, 'y', 'display-back')
    const stock = new ConvenienceStock()
    if (!low) {
      for (const x of [-0.2, 0.2]) slab(g, mats.white, x, -0.395, 0.51, 0.028, 0.19, 0.84)
    }
    for (let row = 0; row < 4; row++) {
      const z = 0.18 + row * 0.185
      checkoutPanel(g, mats.white, 0, -0.405, z, 0.38, 0.18, 0.022, 'z', 'display-shelf')
      if (!low) {
        if (high) {
          slab(g, mats.psu, 0, -0.492, z + 0.015, 0.38, 0.012, 0.03)
          stock.prices(-.499, z + .015, .35, 4, row)
        }
        for (let col = 0; col < 4; col++) {
          if (!high && col % 2 === 1) continue
          stock.snack((col + row * 2) % 8, -.135 + col * .09, -.423, z + .011, .07, .066, .104 + .009 * (col % 3))
        }
      }
    }
    if (!low) {
      slab(g, mats.darkSteel, .329, -.23, 1.009, .252, .205, .038).name = 'checkout-impulse-tray'
      if (high) {
        for (let i = 0; i < 3; i++) stock.snack(i + 5, .253 + i * .076, -.237, 1.028, .064, .043, .105)
      }
    }
    stock.prints.face(retailPrint.offer, -.326, -.371, .634, .199, .215)
    if (low) stock.prints.addTo(g, mats.retailPrint)
    else stock.addTo(g, mats)
    // Cash drawer and tall POS screen face the cashier behind the counter.
    checkoutBox(g, mats.rubber, 0.08, 0.04, 1.025, 0.38, 0.29, 0.07, 'cash-drawer')
    if (high) slab(g, mats.steel, 0.08, 0.19, 1.03, 0.2, 0.008, 0.018)
    checkoutBox(g, mats.darkSteel, 0.08, -0.035, 1.15, 0.045, 0.045, 0.2, 'pos-stem')
    const pos = new THREE.Group()
    pos.position.set(0.08, -0.035, CHECKOUT_HEIGHT - 0.16)
    pos.rotation.x = -0.15
    checkoutBox(pos, mats.white, 0, 0, 0, 0.4, 0.055, 0.26, 'pos-housing')
    applyDesktopScreenTile(plate(pos, mats.desktopScreen, 0.345, 0.205, 0, 0.029, 0, Math.PI), 0).name = 'pos-screen'
    if (high) slab(pos, mats.rubber, 0, -0.032, 0, 0.3, 0.01, 0.19).name = 'customer-display-housing'
    applyDesktopScreenTile(plate(pos, mats.desktopScreen, 0.275, 0.165, 0, -0.038, 0, 0), 2).name = 'customer-display'
    g.add(pos)
    if (!low) {
      slab(g, mats.rubber, 0.08, 0.16, 1.071, 0.24, 0.08, 0.022).name = 'pos-keyboard'
      slab(g, mats.white, -0.33, 0.03, 1.075, 0.18, 0.23, 0.17).name = 'receipt-printer'
      if (high) {
        slab(g, mats.rubber, -0.33, 0.149, 1.11, 0.13, 0.008, 0.02)
        slab(g, mats.white, -0.33, 0.175, 1.095, 0.095, 0.055, 0.005).name = 'receipt'
      }
      slab(g, mats.rubber, 0.33, 0.03, 1.015, 0.14, 0.16, 0.045).name = 'barcode-scanner'
      if (high) slab(g, mats.green, 0.33, 0.03, 1.04, 0.1, 0.1, 0.006)
      slab(g, mats.darkSteel, -0.25, -0.245, 1.075, 0.105, 0.055, 0.17).name = 'payment-reader'
      if (high) {
        applyDesktopScreenTile(plate(g, mats.desktopScreen, 0.08, 0.12, -0.25, -0.274, 1.08, 0), 0)
        for (const x of [centre - .28, centre + .28]) {
          slab(g, mats.darkSteel, x, .365, .62, .232, .024, .398).name = 'checkout-service-door'
          slab(g, mats.steel, x, .372, .765, .094, .019, .022).name = 'checkout-service-pull'
        }
      }
    }
    return placeLocal(g, mod)
  }
}
