import * as THREE from 'three'
import { applyDesktopScreenTile } from '../desktopScreen.ts'
import { slab, plate, type ModelMaterials } from '../PieceBuilder.ts'
import { isHighDetail, isLowDetail, tierBeamGeometry, tierPanelGeometry, tierRodGeometry, tierSegments } from '../tierGeometry.ts'
import { counterVariant, counterLength, type CounterVariant } from '../../../sim/counters.ts'
import {
  berryGeometry,
  cakeSliceGeometry,
  croissantGeometry,
  flaredCupGeometry,
  gussetBagGeometry,
  handbagToteGeometry,
  stockBatch,
  stockCylinder,
  tartGeometry,
  tubCupGeometry,
  type StockPart,
} from './ShopStock.ts'
import { RetailDecals, retailPrint } from './RetailArt.ts'

/** Modular counter bays join flush side by side. Customer side −y, staff side +y. */
export function buildShopCounter(g: THREE.Group, mats: ModelMaterials, value?: CounterVariant, run?: number): boolean {
  const variant = counterVariant(value)
  if (variant === 'checkout') return false
  const low = isLowDetail(), high = isHighDetail()
  const cafe = variant !== 'generic', pastry = variant === 'cafe-pastry'
  const length = counterLength(run), extension = length - 1, centre = extension / 2
  const fixtureArt = new RetailDecals(), priceArt = new RetailDecals(), stockArt = new RetailDecals()
  const part = (name: string, mat: THREE.Material, x: number, y: number, z: number, w: number, d: number, h: number) => {
    const mesh = slab(g, mat, x, y, z, w, d, h); mesh.name = name; return mesh
  }
  const small = (name: string, mat: THREE.Material, x: number, y: number, z: number, w: number, d: number, h: number): THREE.Mesh | null => {
    if (low) return null
    return part(name, mat, x, y, z, w, d, h)
  }
  const fine = (name: string, mat: THREE.Material, x: number, y: number, z: number, w: number, d: number, h: number): THREE.Mesh | null => {
    if (!high) return null
    return part(name, mat, x, y, z, w, d, h)
  }

  // Flush metre-wide plinth, cabinet and worktop join seamlessly across adjacent bays.
  if (low && !cafe) {
    const plinth = new THREE.Mesh(tierPanelGeometry(1 + extension, .72, .11, 'y', 'low'), mats.darkSteel)
    plinth.position.set(centre, 0, .055); plinth.name = 'counter-plinth'; g.add(plinth)
    const cabinet = new THREE.Mesh(tierBeamGeometry(1 + extension, .75, .85, 'z', 'low'), mats.white)
    cabinet.position.set(centre, .01, .515); cabinet.name = 'counter-cabinet'; g.add(cabinet)
    const worktop = new THREE.Mesh(tierPanelGeometry(1 + extension, .86, .07, 'z', 'low'), mats.white)
    worktop.position.set(centre, 0, .975); worktop.name = 'counter-worktop'; g.add(worktop)
  } else {
    part('counter-plinth', mats.darkSteel, centre, 0, .055, 1 + extension, .72, .11)
    part('counter-cabinet', cafe ? mats.woodDark : mats.white, centre, .01, .515, 1 + extension, .75, .85)
    part('counter-worktop', cafe ? mats.woodLight : mats.white, centre, 0, .975, 1 + extension, .86, .07)
  }
  fine('counter-edge-trim', cafe ? mats.darkSteel : mats.steel, centre, -.428, .975, 1 + extension, .006, .034)
  fine('counter-overhang-light', mats.retailWarmLight, centre, -.395, .934, .92 + extension, .014, .009)

  // Rear doors and recessed pulls read as cabinetry from the staff side.
  for (let bay = 0; bay < length; bay++) for (const offset of [-.235, .235]) {
    const x = bay + offset
    if (cafe || !low) {
      const door = new THREE.Mesh(tierPanelGeometry(.448, .025, .71, 'y'), cafe ? mats.wood : mats.white)
      door.position.set(x, .392, .53)
      door.name = 'counter-rear-door'
      g.add(door)
    }
    fine('counter-pull', mats.steel, x + (offset < 0 ? .16 : -.16), .412, .7, .014, .018, .12)
  }

  if (cafe) {
    // Dark coffee-bar frontage, fluted timber battens and printed café fascia signboard.
    if (!low) {
      const battenStep = high ? 1 : 2
      const battenW = high ? .018 : .026
      for (let i = 0; i < length * 20; i += battenStep) {
        small('counter-front-batten', mats.wood, -.475 + i * .05, -.378, .52, battenW, .018, .76)
      }
    }
    const fasciaW = .64 + Math.min(extension * .38, .86)
    part('cafe-fascia', mats.darkSteel, centre, -.398, .55, fasciaW, .025, .3)
    fixtureArt.face(pastry ? retailPrint.hdrPastry : retailPrint.hdrCafe, centre, -.412, .55, fasciaW - .06, .22)
  } else {
    for (const z of [.62, .69]) small('counter-metal-inlay', mats.steel, centre, -.37, z, 1 + extension, .018, .014)
    for (const x of [.25, .3]) small('counter-metal-inlay', mats.steel, x + extension, -.37, .52, .014, .018, .79)
    small('counter-service-plaque', mats.darkSteel, centre - .08, -.372, .45, .52, .012, .16)
    if (!low) priceArt.face(retailPrint.hdrService, centre - .08, -.38, .45, .48, .13)
  }

  // Cashier POS terminal, customer display and NFC/QR payment accessories.
  const posX = cafe ? -.33 : -.16
  small('counter-pos-foot', mats.darkSteel, posX, .13, 1.027, .22, .19, .035)
  const posStem = new THREE.Mesh(tierRodGeometry(.025, .03, .22, 'z'), mats.steel)
  posStem.position.set(posX, .13, 1.15)
  posStem.name = 'counter-pos-stem'
  g.add(posStem)
  const posH = cafe ? 1.35 : 1.4
  if (low && !cafe) {
    const housing = new THREE.Mesh(tierPanelGeometry(.34, .045, .22, 'y', 'low'), mats.white)
    housing.position.set(posX, .13, posH - .11); housing.name = 'counter-pos-housing'; g.add(housing)
  } else {
    part('counter-pos-housing', cafe ? mats.darkSteel : mats.white, posX, .13, posH - .11, cafe ? .23 : .34, .045, .22)
  }
  applyDesktopScreenTile(plate(g, mats.desktopScreen, cafe ? .2 : .3, .18, posX, .154, posH - .11, Math.PI), 0).name = 'counter-pos-screen'
  small('counter-payment-reader', mats.darkSteel, posX, -.25, 1.08, .115, .08, .14)
  if (!low) {
    const payment = applyDesktopScreenTile(plate(g, mats.desktopScreen, .085, .09, posX, -.293, 1.09, 0), 2)
    payment.name = 'counter-payment-screen'
  }

  if (!cafe) {
    if (!low) {
      // Generic store checkout: handheld barcode scanner in cradle, QR payment stand, receipt printer & kraft bags.
      const qrX = -.37
      const qrStand = small('counter-qr-stand', mats.darkSteel, qrX, -.255, 1.082, .105, .018, .142)
      if (qrStand) qrStand.rotation.x = .18
      small('counter-qr-base', mats.darkSteel, qrX, -.24, 1.016, .105, .068, .012)
      priceArt.tiltedFace(retailPrint.qrPay, qrX, -.267, 1.085, .092, .122, .18)

      // Handheld barcode scanner resting in a countertop cradle.
      const scanX = .1
      small('counter-scanner-base', mats.darkSteel, scanX, -.16, 1.02, .082, .105, .02)
      small('counter-scanner-stem', mats.darkSteel, scanX, -.14, 1.095, .02, .024, .14)
      const head = small('counter-scanner-head', mats.rubber, scanX, -.175, 1.155, .056, .105, .042)
      if (head) head.rotation.x = -.32
      fine('counter-scanner-lens', mats.retailColdLight, scanX, -.222, 1.142, .044, .008, .024)

      // Receipt printer with protruding paper receipt.
      const printX = .32 + (length > 1 ? 0 : 0)
      small('counter-printer', mats.white, printX, .08, 1.09, .18, .22, .16)
      fine('counter-printer-slot', mats.rubber, printX, .193, 1.12, .13, .006, .012)
      fine('counter-receipt', mats.white, printX, .212, 1.108, .092, .042, .005)

      // Kraft shopping bags, accessory display tray and gift boxes stocked cleanly on counter & extended bays.
      const bags: StockPart[] = [], handles: StockPart[] = [], details: StockPart[] = []
      if (length === 1) {
        // Compact gift-card holder and folded bag neat stack on the right front corner.
        details.push({ x: .34, y: -.24, z: 1.028, w: .18, d: .15, h: .036, color: 0x353c42 })
        details.push({ x: .34, y: -.24, z: 1.055, w: .155, d: .125, h: .018, color: 0xc9a36f })
        details.push({ x: .34, y: -.24, z: 1.073, w: .155, d: .125, h: .018, color: 0x365269 })
      } else {
        // Extended bays: branded kraft paper shopping bags, boxed merchandise & membership sign easel.
        const bagStart = .78
        const bagCount = Math.min(4, length)
        for (let i = 0; i < bagCount; i++) {
          const bx = bagStart + i * .22
          const color = [0xc5a274, 0x2e455c, 0xc5a274, 0x45584e][i]!
          bags.push({ x: bx, y: -.08, z: 1.115, w: .165, d: .095, h: .21, color, turn: (i % 2 ? 1 : -1) * .05 })
          handles.push({ x: bx, y: -.08, z: 1.22, w: .08, d: .08, h: .08, color: 0x7b5c3a, turn: (i % 2 ? 1 : -1) * .05 })
        }
        // Small acrylic-framed boutique display tray & card stand on the far end.
        const farX = extension + .18
        details.push({ x: farX, y: -.22, z: 1.024, w: .28, d: .19, h: .028, color: 0x32383e })
        for (let i = 0; i < 3; i++) {
          details.push({ x: farX - .085 + i * .085, y: -.22, z: 1.07, w: .066, d: .066, h: .072, color: [0x2c4b68, 0xc8a468, 0x7b3d45][i]! })
        }
        const easel = small('counter-card-easel', mats.darkSteel, farX - .26, -.26, 1.078, .12, .016, .13)
        if (easel) easel.rotation.x = .2
        priceArt.tiltedFace(retailPrint.boutiqueTag, farX - .26, -.271, 1.08, .106, .082, .2)
      }
      if (bags.length) stockBatch(g, mats.shelfGoods, 'counter-shopping-bags', bags, handbagToteGeometry())
      if (handles.length) stockBatch(g, mats.shelfGoods, 'counter-bag-handles', handles, new THREE.TorusGeometry(.5, .07, tierSegments(10, 4, 3), tierSegments(20, 6, 4), Math.PI).rotateX(Math.PI / 2))
      if (details.length) stockBatch(g, mats.shelfGoods, 'counter-accessories', details)
    }
  } else if (pastry) {
    // Illuminated hollow glazed pastry showcase with sculpted croissants, layered cake slices and fruit tarts.
    const cx = .125 + centre, width = .65 + extension
    part('pastry-case-base', mats.steel, cx, -.08, 1.05, width, .56, .07)
    fine('pastry-case-temp', mats.retailColdLight, cx + width / 2 - .08, -.363, 1.05, .054, .006, .022)
    for (const [tier, z] of ([1.12, 1.29] as const).entries()) {
      const tray = new THREE.Mesh(tierPanelGeometry(width - .06, .48, .02, 'z'), mats.woodLight)
      tray.position.set(cx, -.08, z)
      tray.name = 'pastry-case-tray'
      g.add(tray)
      fine('pastry-case-led', mats.retailWarmLight, cx, -.31, tier === 0 ? 1.275 : 1.48, width - .1, .014, .008)
    }
    for (const x of [-.19, .44 + extension]) for (const y of [-.35, .19]) part('pastry-case-post', mats.darkSteel, x, y, 1.285, .018, .018, .43)
    part('pastry-case-glass-front', mats.glass, cx, -.35, 1.29, width - .04, .008, .4)
    for (const x of [-.19, .44 + extension]) part('pastry-case-glass-side', mats.glass, x, -.08, 1.29, .008, .52, .4)
    part('pastry-case-glass-top', mats.glass, cx, -.08, 1.494, width, .56, .012)
    fine('pastry-case-rear-track', mats.steel, cx, .185, 1.092, width - .04, .018, .014)

    if (!low) {
      // Countertop café menu & QR stand on the left beside the POS.
      const menu = small('cafe-menu-stand', mats.darkSteel, -.35, -.1, 1.098, .135, .018, .17)
      if (menu) menu.rotation.x = .18
      priceArt.tiltedFace(retailPrint.cafeMenuCard, -.35, -.113, 1.101, .12, .148, .18)

      const croissants: StockPart[] = [], cakes: StockPart[] = [], tarts: StockPart[] = [], garnishes: StockPart[] = [], platters: StockPart[] = []
      const cols = 3 + extension * 5
      for (const [tier, trayZ] of ([1.13, 1.3] as const).entries()) {
        for (let i = 0; i < cols; i++) {
          const px = -.07 + i * .19
          // Ceramic white display platter & mini patisserie price tent card at the tray front.
          platters.push({ x: px, y: -.08, z: trayZ + .005, w: .155, d: .41, h: .009, color: 0xf4f0e6 })
          if (i % 2 === 0) {
            if (high) platters.push({ x: px, y: -.295, z: trayZ + .02, w: .062, d: .022, h: .034, color: 0x302925, tilt: .24 })
            priceArt.tiltedFace(retailPrint.pastryTag, px, -.308, trayZ + .022, .056, .026, .24)
          }
          const kind = (i + tier) % 3
          for (const [rowIdx, py] of ([-.2, .04] as const).entries()) {
            if (kind === 0) {
              // Golden curved flaky croissants with subtle warm glaze contrast.
              croissants.push({ x: px, y: py, z: trayZ + .035, w: .132, d: .086, h: .052, color: rowIdx ? 0xd89342 : 0xe4a855, turn: (rowIdx ? -.14 : .14) })
            } else if (kind === 1) {
              // Layered patisserie cake slices (strawberry shortcake, matcha mille-crepe, cocoa).
              const flavor = (i + rowIdx) % 3
              const baseCol = [0xf5ede0, 0x6f9852, 0x563225][flavor]!
              const creamCol = [0xd64152, 0xeef2dc, 0xc99654][flavor]!
              cakes.push({ x: px, y: py, z: trayZ + .046, w: .092, d: .125, h: .072, color: baseCol, turn: rowIdx ? .1 : -.08 })
              if (high) platters.push({ x: px, y: py + .012, z: trayZ + .046, w: .086, d: .09, h: .016, color: creamCol, turn: rowIdx ? .1 : -.08 })
              garnishes.push({ x: px, y: py + .016, z: trayZ + .094, w: .03, d: .03, h: .034, color: flavor === 1 ? 0x456b38 : 0xd43547 })
            } else {
              // Fluted custard fruit tarts topped with glazed berries.
              tarts.push({ x: px, y: py, z: trayZ + .036, w: .108, d: .108, h: .054, color: rowIdx ? 0xc88642 : 0xd99c52 })
              garnishes.push({ x: px - .016, y: py - .01, z: trayZ + .068, w: .028, d: .028, h: .03, color: 0xd63649 })
              if (high) garnishes.push({ x: px + .018, y: py + .012, z: trayZ + .068, w: .026, d: .026, h: .026, color: 0x3b4d7c })
            }
          }
        }
      }
      if (croissants.length) stockBatch(g, mats.shelfGoods, 'counter-pastries', croissants, croissantGeometry())
      if (cakes.length) stockBatch(g, mats.shelfGoods, 'counter-cake-slices', cakes, cakeSliceGeometry())
      if (tarts.length) stockBatch(g, mats.shelfGoods, 'counter-tarts', tarts, tartGeometry())
      if (garnishes.length) stockBatch(g, mats.shelfGoods, 'counter-pastry-garnishes', garnishes, berryGeometry())
      if (platters.length) stockBatch(g, mats.shelfGoods, 'counter-platters', platters)
    }
  } else {
    // Specialty espresso bar counter with detailed 2-group machine, milk pitcher, grinder, bean bags & menu stand.
    if (!low) {
      const menu = small('cafe-menu-stand', mats.darkSteel, -.35, -.08, 1.098, .135, .018, .17)
      if (menu) menu.rotation.x = .18
      priceArt.tiltedFace(retailPrint.cafeMenuCard, -.35, -.093, 1.101, .12, .148, .18)
      const qr = small('cafe-qr-stand', mats.darkSteel, -.35, -.35, 1.068, .085, .014, .112)
      if (qr) qr.rotation.x = .2
      priceArt.tiltedFace(retailPrint.qrPay, -.35, -.36, 1.07, .074, .096, .2)
    }

    const station = new THREE.Group()
    station.name = 'coffee-station'
    const stationShift = extension * .35
    station.position.x = stationShift
    const counterRoot = g
    g = station
    // Stainless espresso machine, slotted drip grate, dual brew groups, portafilters, gauges, steam wands and cup rail.
    part('espresso-drip-tray', mats.steel, .15, -.04, 1.05, .56, .38, .07)
    fine('espresso-drip-grate', mats.darkSteel, .15, -.12, 1.087, .5, .18, .005)
    part('espresso-back', mats.darkSteel, .15, .095, 1.1875, .56, .1, .205)
    part('espresso-machine', mats.steel, .15, -.015, 1.36, .56, .29, .14)
    fine('espresso-gauge-left', mats.white, .145, -.162, 1.36, .048, .008, .048)
    fine('espresso-gauge-bezel', mats.darkSteel, .145, -.16, 1.36, .056, .006, .056)
    // Perimeter cup-warmer guard rail around the top of the espresso housing.
    for (const y of [-.15, .12]) fine('espresso-cup-rail', mats.steel, .15, y, 1.452, .54, .01, .01)
    for (const x of [-.12, .42]) fine('espresso-cup-rail', mats.steel, x, -.015, 1.452, .01, .28, .01)
    for (const x of [.015, .27]) {
      small('espresso-brew-group', mats.darkSteel, x, -.085, 1.235, .09, .08, .11)
      fine('espresso-portafilter-basket', mats.steel, x, -.095, 1.195, .074, .074, .034)
      small('espresso-portafilter', mats.rubber, x, -.185, 1.2, .032, .14, .024)
      small('espresso-control', mats.blue, x, -.163, 1.365, .075, .008, .045)
      fine('espresso-led', mats.retailWarmLight, x, -.165, 1.395, .055, .006, .009)
    }
    for (const x of [-.095, .39]) {
      small('espresso-steam-wand', mats.steel, x, -.13, 1.185, .012, .012, .2)
      fine('espresso-steam-grip', mats.rubber, x, -.13, 1.24, .018, .018, .042)
      fine('espresso-steam-knob', mats.darkSteel, x, -.165, 1.36, .028, .024, .028)
    }

    if (!low) {
      const cups: StockPart[] = [], saucers: StockPart[] = [], coffee: StockPart[] = [], pitchers: StockPart[] = [], extras: StockPart[] = []
      for (const x of [-.02, .15, .32]) {
        saucers.push({ x, y: .02, z: 1.436, w: .108, d: .108, h: .01, color: 0xefebe0 })
        cups.push({ x, y: .02, z: 1.468, w: .068, d: .068, h: .064, color: 0xf4f0e4 })
        if (high) coffee.push({ x, y: .02, z: 1.492, w: .048, d: .048, h: .004, color: 0x5c3c28 })
      }
      for (const x of [.015, .27]) {
        cups.push({ x, y: -.11, z: 1.122, w: .068, d: .068, h: .066, color: 0xf4f0e4 })
        if (high) coffee.push({ x, y: -.11, z: 1.147, w: .048, d: .048, h: .004, color: 0x62412a })
      }
      // Stainless milk frothing pitcher & wooden espresso tamper beside the drip tray.
      pitchers.push({ x: .36, y: -.14, z: 1.132, w: .074, d: .074, h: .092, color: 0xcfd6da })
      if (high) extras.push({ x: .398, y: -.14, z: 1.135, w: .016, d: .012, h: .058, color: 0xb7bfc4 })
      saucers.push({ x: -.08, y: -.15, z: 1.106, w: .054, d: .054, h: .022, color: 0xc2c8cb }) // tamper base
      saucers.push({ x: -.08, y: -.15, z: 1.14, w: .034, d: .034, h: .05, color: 0x7b4c2e }) // tamper wood handle

      stockBatch(g, mats.shelfGoods, 'counter-cups', cups, flaredCupGeometry())
      stockBatch(g, mats.shelfGoods, 'counter-saucers', saucers, stockCylinder())
      if (coffee.length) stockBatch(g, mats.shelfGoods, 'counter-coffee', coffee, stockCylinder())
      stockBatch(g, mats.shelfGoods, 'counter-pitchers', pitchers, tubCupGeometry())
      if (extras.length) stockBatch(g, mats.shelfGoods, 'counter-barista-tools', extras)
    }

    if (length > 1) {
      // Commercial burr grinder with roasted coffee bean hopper, knock box, takeaway cups & retail bean bags.
      part('coffee-grinder-base', mats.darkSteel, .66, .05, 1.155, .18, .22, .29)
      part('coffee-grinder-hopper', mats.tintedGlass, .66, .05, 1.39, .165, .165, .18)
      small('coffee-grinder-spout', mats.steel, .66, -.085, 1.205, .068, .08, .04)
      fine('coffee-grinder-lid', mats.darkSteel, .66, .05, 1.486, .175, .175, .012)
      small('coffee-knock-box', mats.darkSteel, .66, -.21, 1.055, .145, .155, .09)
      fine('coffee-knock-bar', mats.rubber, .66, -.21, 1.095, .13, .022, .022)

      if (!low) {
        const takeaway: StockPart[] = [], lids: StockPart[] = [], beanBags: StockPart[] = [], sleeves: StockPart[] = []
        lids.push({ x: .66, y: .05, z: 1.36, w: .138, d: .138, h: .11, color: 0x452b1b }) // coffee beans inside hopper
        const handoffX = extension * .65 + .04
        for (let i = 0; i < 3; i++) {
          const cx = handoffX + i * .102
          takeaway.push({ x: cx, y: -.15, z: 1.074, w: .078, d: .078, h: .128, color: 0xf1ebe0 })
          if (high) sleeves.push({ x: cx, y: -.15, z: 1.068, w: .075, d: .075, h: .048, color: 0xc29a6b })
          lids.push({ x: cx, y: -.15, z: 1.145, w: .084, d: .084, h: .018, color: 0x2a2e32 })
        }
        // Retail single-origin coffee bean bags facing customers along the extended pickup bay.
        const bagCount = Math.min(4, length)
        for (let i = 0; i < bagCount; i++) {
          const bx = handoffX - .02 + i * .13
          const tile = i % 2 ? retailPrint.coffeeSingle : retailPrint.coffeeRoast
          beanBags.push({ x: bx, y: .12, z: 1.106, w: .108, d: .068, h: .19, color: i % 2 ? 0x2c5948 : 0x9b744d })
          stockArt.face(tile, bx + stationShift, .12 - .036, 1.11, .088, .108)
        }
        stockBatch(g, mats.shelfGoods, 'takeaway-cups', takeaway, tubCupGeometry())
        if (sleeves.length) stockBatch(g, mats.shelfGoods, 'takeaway-sleeves', sleeves, stockCylinder())
        stockBatch(g, mats.shelfGoods, 'takeaway-lids', lids, stockCylinder())
        stockBatch(g, mats.shelfGoods, 'counter-bean-bags', beanBags, gussetBagGeometry())
      }
    }
    counterRoot.add(station)
    g = counterRoot
  }

  if (fixtureArt.hasDecals) fixtureArt.addTo(g, mats.retailPrint)
  if (!low && priceArt.hasDecals) priceArt.addTo(g, mats.retailPrint, 'retail-price-labels')
  if (!low && stockArt.hasDecals) stockArt.addTo(g, mats.retailPrint, 'stock-printed-labels')
  return true
}
