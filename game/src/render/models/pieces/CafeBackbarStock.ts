import * as THREE from 'three'
import { slab, type ModelMaterials } from '../PieceBuilder.ts'
import { isHighDetail, isLowDetail, tierPanelGeometry } from '../tierGeometry.ts'
import {
  flaredCupGeometry,
  gussetBagGeometry,
  stockBatch,
  stockCylinder,
  stockSphere,
  syrupBottleGeometry,
  tubCupGeometry,
  type StockPart,
} from './ShopStock.ts'
import { RetailDecals, retailPrint } from './RetailArt.ts'

/** Batched barista backbar merchandise, printed bottles/bean bags and prep equipment. */
export class CafeBackbarStock {
  readonly fixtureArt = new RetailDecals()
  readonly packageArt = new RetailDecals()
  private readonly jars: StockPart[] = []
  private readonly bottles: StockPart[] = []
  private readonly cups: StockPart[] = []
  private readonly beanBags: StockPart[] = []
  private readonly takeaway: StockPart[] = []
  private readonly details: StockPart[] = []
  private readonly spheres: StockPart[] = []

  detail(x: number, y: number, z: number, w: number, d: number, h: number, color: number, turn = 0): void {
    if (isLowDetail()) return
    this.details.push({ x, y, z, w, d, h, color, turn })
  }

  /** Ceramic tea canister with bamboo lid and wrapped label. */
  teaCanister(x: number, y: number, base: number, color: number): void {
    if (isLowDetail()) return
    this.jars.push({ x, y, z: base + .078, w: .086, d: .086, h: .152, color })
    this.jars.push({ x, y, z: base + .162, w: .091, d: .091, h: .016, color: 0xbfa172 })
    this.packageArt.wrap(retailPrint.teaTin, x, y, base + .078, .088, .088, .082)
  }

  /** Tall café syrup bottle with curved label and slender pump head. */
  syrupBottle(x: number, y: number, base: number, color: number, tile: number): void {
    if (isLowDetail()) return
    this.bottles.push({ x, y, z: base + .072, w: .066, d: .066, h: .144, color })
    this.jars.push({ x, y, z: base + .152, w: .026, d: .026, h: .018, color: 0x383e3e })
    if (isHighDetail()) {
      this.jars.push({ x, y, z: base + .172, w: .011, d: .011, h: .024, color: 0xd9dfe0 })
      this.details.push({ x, y: y - .016, z: base + .183, w: .009, d: .038, h: .008, color: 0x2b3033 })
    }
    this.packageArt.wrap(tile, x, y, base + .064, .068, .068, .078)
  }

  /** Stand-up kraft / forest specialty coffee bean bag with tin-tie top seal. */
  beanBag(x: number, y: number, base: number, tile: number, color: number): void {
    if (isLowDetail()) return
    this.beanBags.push({ x, y, z: base + .098, w: .112, d: .068, h: .195, color })
    if (isHighDetail()) this.details.push({ x, y, z: base + .198, w: .1, d: .018, h: .012, color: 0x3c342e })
    this.packageArt.face(tile, x, y - .036, base + .102, .092, .112)
  }

  /** Stacked ceramic saucers and flared porcelain cups with espresso crema. */
  dishStack(x: number, y: number, base: number, compact = false): void {
    if (isLowDetail()) return
    const saucers = compact ? 5 : 6
    for (let i = 0; i < saucers; i++) {
      this.jars.push({ x, y, z: base + .008 + i * .014, w: .165, d: .165, h: .011, color: 0xefece4 })
    }
    const offsets = compact ? [-.044, .044] : [-.108, .108]
    const cupBase = compact ? base + .008 + saucers * .014 : base
    for (const dx of offsets) {
      this.cups.push({ x: x + dx, y: y - .015, z: cupBase + .037, w: .072, d: .072, h: .074, color: 0xf4f1e8 })
      if (isHighDetail()) {
        // Coffee crema sits recessed inside the hollow porcelain bowl so it never fights the cup rim.
        this.jars.push({ x: x + dx, y: y - .015, z: cupBase + .065, w: .05, d: .05, h: .004, color: 0x62432f })
        const handleSide = dx < 0 ? -.037 : .037
        this.details.push({ x: x + dx + handleSide, y: y - .015, z: cupBase + .039, w: .018, d: .012, h: .034, color: 0xebe6db })
      }
    }
  }

  /** Stacked takeaway paper cups with kraft sleeves and snap-on lids. */
  takeawayStack(x: number, y: number, base: number): void {
    if (isLowDetail()) return
    for (let i = 0; i < 3; i++) {
      const z = base + .055 + i * .036
      this.takeaway.push({ x, y, z, w: .08, d: .08, h: .108, color: 0xf2ece0 })
      if (isHighDetail()) this.jars.push({ x, y, z: z - .005, w: .076, d: .076, h: .042, color: 0xc29c6e })
    }
    this.jars.push({ x: x + .095, y, z: base + .036, w: .086, d: .086, h: .072, color: 0x2b2f33 })
  }

  /** Electric gooseneck pour-over kettle on a digital temperature base. */
  kettle(g: THREE.Group, mats: ModelMaterials, x: number, y: number, worktopTop: number): void {
    const base = new THREE.Mesh(tierPanelGeometry(.175, .175, .022, 'z'), mats.darkSteel)
    base.position.set(x, y, worktopTop + .011)
    base.name = 'backbar-kettle-base'
    g.add(base)
    if (isLowDetail()) return
    if (isHighDetail()) {
      const led = slab(g, mats.retailWarmLight, x, y - .089, worktopTop + .011, .042, .005, .01)
      led.name = 'backbar-kettle-led'
    }
    // Tapered matte charcoal kettle body, fitted lid with wood knob, gooseneck spout and handle.
    this.takeaway.push({ x, y, z: worktopTop + .098, w: .142, d: .142, h: .152, color: 0x2d3236 })
    this.jars.push({ x, y, z: worktopTop + .178, w: .128, d: .128, h: .012, color: 0x454b50 })
    if (isHighDetail()) this.spheres.push({ x, y, z: worktopTop + .193, w: .03, d: .03, h: .022, color: 0x9b6d43 })
    this.details.push({ x: x - .086, y, z: worktopTop + .092, w: .048, d: .018, h: .092, color: 0x2d3236, turn: 0 })
    this.details.push({ x: x + .085, y, z: worktopTop + .064, w: .052, d: .016, h: .016, color: 0x3b4247 })
    this.details.push({ x: x + .108, y, z: worktopTop + .125, w: .015, d: .015, h: .115, color: 0x3b4247 })
    if (isHighDetail()) this.details.push({ x: x + .12, y, z: worktopTop + .176, w: .032, d: .014, h: .014, color: 0x3b4247 })
  }

  /** Commercial espresso burr grinder / prep machine with bean hopper and milk pitcher. */
  prepMachine(g: THREE.Group, mats: ModelMaterials, x: number, worktopTop: number, width: number, height: number): void {
    const body = slab(g, mats.darkSteel, x, .11, worktopTop + height / 2, width, .185, height)
    body.name = 'backbar-prep-machine'
    const tray = new THREE.Mesh(tierPanelGeometry(width, .095, .036, 'z'), mats.steel)
    tray.position.set(x, -.025, worktopTop + .018)
    tray.name = 'backbar-prep-tray'
    g.add(tray)
    if (isLowDetail()) return
    const screen = slab(g, mats.retailColdLight, x, .015, worktopTop + height * .62, Math.min(.115, width * .55), .008, .048)
    screen.name = 'backbar-prep-screen'
    // Portafilter dosing chute and catch fork.
    if (isHighDetail()) {
      this.details.push({ x, y: -.005, z: worktopTop + height * .36, w: .042, d: .055, h: .048, color: 0xb7c0c4 })
      this.details.push({ x, y: -.028, z: worktopTop + .052, w: .062, d: .045, h: .012, color: 0x454d52 })
    }
    // Bean hopper collar + roasted coffee beans visible at top (stays cleanly below lowest upper shelf).
    const hopperH = .095
    this.takeaway.push({ x, y: .11, z: worktopTop + height + hopperH / 2, w: .13, d: .13, h: hopperH, color: 0x4e3525 })
    this.jars.push({ x, y: .11, z: worktopTop + height + hopperH + .007, w: .138, d: .138, h: .014, color: 0x262b2e })
    // Stainless milk frothing pitcher resting beside the prep tray.
    const px = x + width / 2 + .075
    this.takeaway.push({ x: px, y: -.02, z: worktopTop + .056, w: .078, d: .078, h: .112, color: 0xd0d7da })
    if (isHighDetail()) this.details.push({ x: px + .042, y: -.02, z: worktopTop + .062, w: .018, d: .014, h: .068, color: 0xb8c1c5 })
  }

  /** Warm recessed LED strip tucked under hutch shelves or cap. */
  taskLight(g: THREE.Group, mats: ModelMaterials, x: number, y: number, z: number, width: number): void {
    if (!isHighDetail()) return
    const strip = slab(g, mats.retailWarmLight, x, y, z, width, .016, .009)
    strip.name = 'backbar-task-light'
  }

  addTo(g: THREE.Group, mats: ModelMaterials): void {
    if (!isLowDetail()) {
      if (this.jars.length) stockBatch(g, mats.shelfGoods, 'stock-jars', this.jars, stockCylinder())
      if (this.bottles.length) stockBatch(g, mats.shelfGoods, 'stock-bottles', this.bottles, syrupBottleGeometry())
      if (this.cups.length) stockBatch(g, mats.shelfGoods, 'stock-cups', this.cups, flaredCupGeometry())
      if (this.beanBags.length) stockBatch(g, mats.shelfGoods, 'stock-bean-bags', this.beanBags, gussetBagGeometry())
      if (this.takeaway.length) stockBatch(g, mats.shelfGoods, 'stock-takeaway', this.takeaway, tubCupGeometry())
      if (this.details.length) stockBatch(g, mats.shelfGoods, 'stock-details', this.details)
      if (this.spheres.length) stockBatch(g, mats.shelfGoods, 'stock-kettle', this.spheres, stockSphere())
    }
    if (this.fixtureArt.hasDecals) this.fixtureArt.addTo(g, mats.retailPrint)
    if (!isLowDetail() && this.packageArt.hasDecals) this.packageArt.addTo(g, mats.retailPrint, 'stock-printed-labels')
  }
}
