import * as THREE from 'three'
import { VENDING_FACES, type MachineFaceSize } from '../VendingArtwork.ts'
import { PieceBuilder, slab, plate, placeLocalAtEdge } from '../PieceBuilder.ts'
import type { ModelMaterials } from '../PieceBuilder.ts'
import type { Module } from '../../../sim/types.ts'
import { vendingSpec } from '../../../sim/vendingMachines.ts'
import { isHighDetail, isLowDetail, tierBoxGeometry, tierPanelGeometry, tierRoundedBoxGeometry } from '../tierGeometry.ts'
import { ConvenienceStock } from './ConvenienceStock.ts'

function rounded(g: THREE.Group, mat: THREE.Material, name: string, x: number, y: number, z: number,
  width: number, depth: number, height: number, radius: number, boxInLow = false): THREE.Mesh {
  const geo = isLowDetail() && boxInLow
    ? new THREE.BoxGeometry(width, depth, height)
    : tierRoundedBoxGeometry(width, depth, height, 1, radius)
  const mesh = new THREE.Mesh(geo, mat)
  mesh.name = name
  mesh.position.set(x, y, z)
  g.add(mesh)
  return mesh
}

function tierSlab(g: THREE.Group, mat: THREE.Material, x: number, y: number, z: number,
  sx: number, sy: number, sz: number, name?: string): THREE.Mesh {
  const mesh = new THREE.Mesh(tierBoxGeometry(sx, sy, sz), mat)
  mesh.position.set(x, y, z)
  if (name) mesh.name = name
  g.add(mesh)
  return mesh
}

function printedFace(g: THREE.Group, mat: THREE.Material, [width, height]: MachineFaceSize, x: number, y: number, z: number) {
  return plate(g, mat, width / 1000, height / 1000, x, y, z, 0)
}

/** A deep recess with a rolled lip and a flap set behind the surrounding face. */
function hatch(g: THREE.Group, mats: ModelMaterials, x: number, front: number, z: number, width: number, height: number) {
  if (isLowDetail()) return
  rounded(g, mats.darkSteel, 'hatch-surround', x, front, z, width, .042, height, .017)
  if (isHighDetail()) {
    rounded(g, mats.black, 'hatch-gap', x, front - .021, z, width - .042, .012, height - .037, .005)
  }
  rounded(g, mats.rubber, 'hatch-flap', x, front - .027, z + .012, width - .065, .008, height - .072, .004)
  if (isHighDetail()) {
    slab(g, mats.steel, x, front - .029, z - height / 2 + .030, width - .083, .018, .012).name = 'hatch-sill'
  }
}

function keypad(g: THREE.Group, mats: ModelMaterials, x: number, y: number, z: number, horizontal: boolean) {
  if (isLowDetail()) return
  const panel = new THREE.Group()
  panel.position.set(x, y, z)
  if (horizontal) panel.rotation.x = -Math.PI / 2
  g.add(panel)
  rounded(panel, mats.black, 'keypad-well', 0, 0, 0, .17, .022, .136, .009)
  if (!isHighDetail()) return
  for (let row = 0; row < 4; row++) for (let column = 0; column < 4; column++) {
    const material = column < 3 ? mats.steel : [mats.machineRed, mats.orange, mats.ledGreen, mats.darkSteel][row]!
    const key = slab(panel, material, (column - 1.5) * .036, -.015, (.05 - row * .032), .027, .012, .023)
    key.name = 'keypad-button'
  }
}

function stockWindow(g: THREE.Group, mats: ModelMaterials, x: number, width: number, front: number, wide: boolean) {
  const high = isHighDetail()
  const low = isLowDetail()
  const window = new THREE.Group()
  window.position.x = x
  g.add(window)
  const top = wide ? 1.97 : 1.77
  const bottom = .48
  const height = top - bottom
  const center = (top + bottom) / 2
  const facings = wide ? 14 : 5
  const back = new THREE.Mesh(tierPanelGeometry(width, .022, height, 'y'), mats.darkSteel)
  back.position.set(0, front + .31, center)
  back.name = 'stock-bay-back'
  window.add(back)
  for (const side of [-1, 1]) {
    if (!low) {
      slab(window, mats.steel, side * (width / 2 - .026), front + .148, center, .024, .29, height)
      slab(window, mats.black, side * (width / 2 - .010), front + .025, center, .023, .036, height).name = 'glass-door-gasket'
    }
    tierSlab(window, mats.cabinetLight, side * (width / 2 - .041), front + .065, center, .012, .014, height - .083, 'case-light')
  }
  if (!low) {
    for (const z of [top, bottom]) {
      slab(window, mats.darkSteel, 0, front + .029, z, width + .018, .046, .032).name = 'glass-door-rail'
    }
  }

  const deckWidth = width - .106
  const rows = wide ? 6 : 5
  const stock = low ? null : new ConvenienceStock()
  const depths = high ? [.107, .215] : [.107]
  for (let row = 0; row < rows; row++) {
    const z = bottom + .048 + row * ((height - .09) / rows)
    const tray = new THREE.Mesh(tierPanelGeometry(deckWidth, .265, .026, 'z'), mats.steel)
    tray.position.set(0, front + .171, z - .013)
    tray.name = 'stock-tray'
    window.add(tray)
    if (!stock) continue
    slab(window, mats.darkSteel, 0, front + .052, z - .019, deckWidth, .026, .040).name = 'price-rail'
    if (high) stock.prices(front + .038, z - .019, deckWidth, facings, row)
    for (let col = 0; col < facings; col++) {
      const lane = -deckWidth / 2 + (col + .5) * deckWidth / facings
      const tile = 8 + (Math.floor(col / 2) + row * 3) % 8
      for (const depth of depths) {
        if (wide && row === rows - 1) stock.snack((col + row) % 8, lane, front + depth, z, .083, .074, .15 + col % 3 * .018)
        else stock.drink(tile, lane, front + depth, z, .067 + tile % 3 * .004, tile === 13 || tile === 14 ? .136 : .193)
      }
      if (high) slab(window, mats.steel, lane + deckWidth / facings / 2, front + .177, z + .027, .006, .225, .054)
    }
  }
  stock?.addTo(window, mats)
  plate(window, mats.glass, width - .031, height - .029, 0, front + .022, center, 0).name = 'showcase-glass'
  if (!low) {
    rounded(window, mats.steel, 'door-pull', width / 2 - .028, front + .001, center - .095, .023, .042, .18, .009)
    if (high) {
      for (const z of [bottom + .12, top - .12]) {
        slab(window, mats.darkSteel, -width / 2 + .006, front + .010, z, .037, .033, .074).name = 'glass-door-hinge'
      }
    }
  }
}

const CABINET_SIDE_THICKNESS = .028
const CABINET_CROWN_HEIGHT = .072

function vendingSide(g: THREE.Group, mats: ModelMaterials, side: number, width: number, depth: number, height: number) {
  const high = isHighDetail()
  const low = isLowDetail()
  const edge = width / 2
  const wall = CABINET_SIDE_THICKNESS
  const front = -depth / 2 + .038
  const back = depth / 2
  const openingFront = -.012, openingBack = .284
  const openingBottom = .131, openingTop = .461
  const y = (openingFront + openingBack) / 2, z = (openingBottom + openingTop) / 2
  const panelDepth = openingBack - openingFront, panelHeight = openingTop - openingBottom
  const seam = .005
  const top = height - CABINET_CROWN_HEIGHT

  if (high) {
    // Cut through a continuous sheet so the seam follows only the small inset panel.
    const skin = new THREE.Shape([
      new THREE.Vector2(front, 0), new THREE.Vector2(back, 0),
      new THREE.Vector2(back, top), new THREE.Vector2(front, top),
    ])
    skin.holes.push(new THREE.Path([
      new THREE.Vector2(openingFront, openingBottom), new THREE.Vector2(openingFront, openingTop),
      new THREE.Vector2(openingBack, openingTop), new THREE.Vector2(openingBack, openingBottom),
    ]))
    const geometry = new THREE.ExtrudeGeometry(skin, { depth: wall, bevelEnabled: false })
      .rotateX(Math.PI / 2).rotateZ(Math.PI / 2)
    const mesh = new THREE.Mesh(geometry, mats.white)
    mesh.name = 'cabinet-side'
    mesh.position.x = side > 0 ? edge - wall : -edge
    g.add(mesh)
    slab(g, mats.darkSteel, side * (edge - .020), y, z, .010, panelDepth, panelHeight).name = 'side-panel-recess'
    slab(g, mats.white, side * (edge - .0075), y, z, .009,
      panelDepth - seam * 2, panelHeight - seam * 2).name = 'side-access-panel'
  } else {
    const sideGeo = tierPanelGeometry(wall, back - front, top, 'x')
    const mesh = new THREE.Mesh(sideGeo, mats.white)
    mesh.name = 'cabinet-side'
    mesh.position.set(side * (edge - wall / 2), (front + back) / 2, top / 2)
    g.add(mesh)
    if (!low) {
      slab(g, mats.white, side * (edge - .0075), y, z, .009,
        panelDepth - seam * 2, panelHeight - seam * 2).name = 'side-access-panel'
    }
  }
}

function buildVending(g: THREE.Group, mats: ModelMaterials, wide: boolean) {
  const high = isHighDetail()
  const low = isLowDetail()
  const { depth, height } = vendingSpec(wide ? 'wide' : undefined)
  const width = wide ? 2 : .82
  const front = -depth / 2
  const accent = wide ? mats.orange : mats.blue
  const windowWidth = wide ? 1.53 : .49
  const windowX = -(width - windowWidth) / 2 + .027
  const consoleWidth = wide ? .363 : .237
  const consoleX = width / 2 - consoleWidth / 2 - .026
  const faces = wide ? VENDING_FACES.wide : VENDING_FACES.compact

  // The shell leaves an open stock bay with real depth behind the glass.
  const bodyHeight = height - CABINET_CROWN_HEIGHT
  tierSlab(g, mats.white, 0, depth / 2 - .056, bodyHeight / 2,
    width - CABINET_SIDE_THICKNESS * 2, .112, bodyHeight, 'cabinet-back')
  for (const side of [-1, 1]) vendingSide(g, mats, side, width, depth, height)
  tierSlab(g, mats.white, 0, .01, height - CABINET_CROWN_HEIGHT / 2,
    width, depth - .02, CABINET_CROWN_HEIGHT, 'cabinet-crown')
  tierSlab(g, mats.darkSteel, 0, 0, .043, width - .05, depth - .065, .086, 'recessed-plinth')
  if (high) slab(g, mats.darkSteel, 0, front + .052, height - .083, width - .046, .10, .009).name = 'crown-seam'
  tierSlab(g, accent, windowX, front + .054, height - .105, windowWidth + .035, .054, .034, 'door-header')
  stockWindow(g, mats, windowX, windowWidth, front, wide)

  if (!low) slab(g, mats.black, windowX, front + .066, .278, windowWidth + .015, .089, .390).name = 'lower-door-gap'
  tierSlab(g, mats.darkSteel, windowX, front + .028, .278, windowWidth, .033, .374, 'lower-service-door')
  hatch(g, mats, windowX, front + .035, .286, wide ? .76 : .34, .218)
  printedFace(g, wide ? mats.vendingWideBase : mats.vendingBase, faces.base, windowX, front + .007, .125).name = 'vending-base-label'
  if (high) slab(g, mats.steel, windowX + windowWidth / 2 - .039, front + .009, .421, .024, .011, .027).name = 'service-lock'

  if (!low) rounded(g, mats.black, 'payment-door-seal', consoleX, front + .042, height / 2, consoleWidth + .016, .066, height - .19, .012)
  rounded(g, accent, 'payment-door', consoleX, front + .031, height / 2, consoleWidth, .046, height - .215, .011)
  const screenZ = height - .44
  if (!low) rounded(g, mats.black, 'payment-bezel', consoleX, front + .014, screenZ, consoleWidth - .031, .023, .466, .009)
  printedFace(g, wide ? mats.vendingWidePanel : mats.vendingPanel, faces.payment, consoleX, front + .001, screenZ).name = 'vending-display'
  if (high) {
    slab(g, mats.black, consoleX, front + .009, 1.157, .117, .016, .019).name = 'card-slot'
    slab(g, mats.ledGreen, consoleX, front + .001, 1.181, .061, .005, .008).name = 'reader-light'
  }
  keypad(g, mats, consoleX, front + .017, .997, false)
  hatch(g, mats, consoleX, front + .033, .644, consoleWidth - .074, .092)
}

function buildAtm(g: THREE.Group, mats: ModelMaterials) {
  const high = isHighDetail()
  const low = isLowDetail()
  const { width, depth, height } = vendingSpec('atm')
  const front = -depth / 2
  const fascia = front + .145
  slab(g, mats.darkSteel, 0, .107, .052, .88, .553, .104).name = 'recessed-plinth'
  slab(g, mats.machineSteel, 0, .117, 1.08, .922, .566, 1.951).name = 'atm-rear-cabinet'
  for (const side of [-1, 1]) {
    slab(g, mats.machineRed, side * .453, .007, 1.054, .094, .774, 1.984).name = 'privacy-wing'
    if (high) slab(g, mats.darkSteel, side * .406, fascia + .024, 1.02, .008, .012, 1.89).name = 'weld-line'
  }
  rounded(g, mats.machineRed, 'atm-marquee-case', 0, front + .063, height - .09, width, .12, .18, .017, true)
  const marquee = printedFace(g, mats.atmMarquee, VENDING_FACES.atm.marquee, 0, front + .002, height - .093)
  marquee.name = 'atm-marquee'
  slab(g, mats.darkSteel, 0, fascia + .032, 1.475, .802, .084, .858).name = 'atm-fascia'
  rounded(g, mats.black, 'screen-bezel', 0, fascia - .007, 1.525, .608, .025, .412, .012, true)
  printedFace(g, mats.atmScreen, VENDING_FACES.atm.screen, 0, fascia - .021, 1.525).name = 'atm-display'
  if (high) {
    for (const x of [-.343, .343]) for (let row = 0; row < 4; row++) {
      const z = 1.39 + row * .078
      slab(g, mats.black, x, fascia - .012, z, .055, .014, .039).name = 'screen-button-gap'
      slab(g, mats.steel, x, fascia - .022, z, .043, .012, .027).name = 'screen-selection-button'
    }
    slab(g, mats.black, 0, fascia - .011, 1.823, .115, .014, .033).name = 'camera-recess'
    rounded(g, mats.cabinetLight, 'camera-lens', 0, fascia - .019, 1.823, .020, .008, .020, .004)
  }
  if (!low) {
    slab(g, mats.black, -.222, fascia - .013, 1.196, .239, .014, .018).name = 'receipt-slot'
    rounded(g, mats.black, 'card-reader', .27, fascia - .023, 1.191, .16, .051, .085, .009)
    if (high) {
      slab(g, mats.steel, .27, fascia - .050, 1.192, .109, .011, .035).name = 'card-guide'
      slab(g, mats.black, .27, fascia - .057, 1.192, .091, .009, .012).name = 'card-slot'
      slab(g, mats.ledGreen, .27, fascia - .052, 1.22, .073, .009, .008).name = 'card-ready-light'
    }
    hatch(g, mats, -.112, fascia + .006, 1.116, .391, .107)
  }
  rounded(g, mats.darkSteel, 'atm-counter', 0, front + .104, 1.025, .788, .206, .084, .018, true)
  if (!low) {
    keypad(g, mats, .055, front + .099, 1.071, true)
    slab(g, mats.black, -.241, front + .101, 1.071, .135, .101, .012).name = 'contactless-pad'
    for (const x of [-.054, .164]) {
      slab(g, mats.steel, x, front + .099, 1.095, .012, .127, .059).name = 'keypad-privacy-shield'
    }
    if (high) slab(g, mats.black, 0, fascia + .061, .543, .787, .095, .913).name = 'safe-door-gap'
  }
  rounded(g, mats.machineSteel, 'safe-door', 0, fascia + .011, .542, .762, .028, .888, .012, true)
  if (!low) {
    rounded(g, mats.darkSteel, 'safe-handle', .298, fascia - .010, .59, .031, .035, .161, .009)
    if (high) {
      for (const z of [.28, .81]) {
        slab(g, mats.darkSteel, -.376, fascia - .006, z, .035, .023, .096).name = 'safe-door-hinge'
      }
    }
  }
}

export class VendingModel extends PieceBuilder {
  readonly kind = 'vending'
  build(mod: Extract<Module, { type: 'vending' }>): THREE.Group {
    const root = new THREE.Group()
    const cabinet = new THREE.Group()
    root.add(cabinet)
    if (mod.cfg.variant === 'atm') buildAtm(cabinet, this.ctx.mats)
    else buildVending(cabinet, this.ctx.mats, mod.cfg.variant === 'wide')
    // The saved anchor is the first occupied cell even after rotation.
    cabinet.position.x = (vendingSpec(mod.cfg.variant).width - 1) / 2
    return placeLocalAtEdge(root, mod, vendingSpec(mod.cfg.variant).depth, this.ctx.data?.modules)
  }
}
