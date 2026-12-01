import * as THREE from 'three'
import type { ModelMaterials } from '../PieceBuilder.ts'
import { omitModelDetail, setModelDetail } from '../../modelDetail.ts'
import { cabPaneOutline } from './CabApertures.ts'
import { cabLampBand, seatCabFront } from './CabSkin.ts'
import { buildTrainWiper } from './TrainWiper.ts'

export function aCabPaintRegions(width: number): THREE.Vector2[][] {
  const symmetric = (profile: [number, number][]) => [
    ...profile.slice(1).reverse().map(([y, z]) => new THREE.Vector2(-y * width, z)),
    ...profile.map(([y, z]) => new THREE.Vector2(y * width, z)),
  ]
  // Extend past the rounded nose half-width so `frontFacingOnly` clips the
  // dark mask and belt cleanly along the cab's continuous front tangent seam
  // without dipping inside the upper shoulder corner.
  const crown = [new THREE.Vector2(width * .505, 3.4), new THREE.Vector2(-width * .505, 3.4)]
  const belt = symmetric([[0, 1.187], [.17, 1.187], [.225, 1.215], [.287, 1.294],
    [.37, 1.420], [.439, 1.532], [.505, 1.681]])
  const visor = belt.map(p => new THREE.Vector2(p.x, p.y + .070 + .065 * (p.x / (width * .505)) ** 2))
  return [
    [...visor, ...crown], [...belt, ...crown],
    cabPaneOutline(width * .877, .407, 0, .777, .113).getPoints(7).slice(0, -1),
  ]
}

// The outer panes are tapered quadrilaterals, with the outboard edge
// raised at the sill and a straight jamb next to the centre evacuation door.
function quarterPane(width: number, side: number, inset: number, brow = 0): THREE.Shape {
  const inner = width * .174 + inset, outerTop = width * .382 - inset, outerBottom = width * .352 - inset
  const top = 2.773 - inset + brow, bottom = 1.799 + inset
  const shape = new THREE.Shape()
  shape.moveTo(side * inner, bottom)
  shape.lineTo(side * inner, top - .023)
  shape.quadraticCurveTo(side * inner, top, side * (inner + .024), top)
  shape.lineTo(side * (outerTop - .061), top)
  shape.quadraticCurveTo(side * outerTop, top, side * outerTop, top - .061)
  shape.lineTo(side * outerBottom, bottom + .202)
  shape.quadraticCurveTo(side * (outerBottom - .003), bottom + .108, side * (outerBottom - .096), bottom + .087)
  shape.lineTo(side * inner, bottom)
  return shape
}

const doorPane = (inset: number) => cabPaneOutline(.552 - 2 * inset, .948 - 2 * inset, 0, 2.282, .030)

export function aCabApertures(width: number): THREE.Vector2[][] {
  return [doorPane(.018), quarterPane(width, -1, .019), quarterPane(width, 1, .019)]
    .map(shape => shape.getPoints(8).slice(0, -1))
}

export function buildACabFace(g: THREE.Group, mats: ModelMaterials, shell: THREE.Mesh,
  width: number, nose: number, outward: number, head: boolean): void {
  const reference = .2
  const basis = new THREE.Matrix4().makeBasis(
    new THREE.Vector3(0, outward, 0), new THREE.Vector3(0, 0, 1), new THREE.Vector3(outward, 0, 0))
  const fit = (name: string, material: THREE.Material, detail: (low: boolean) => THREE.BufferGeometry,
    lift: number, y = 0, z = 0) => {
    const part = new THREE.Mesh(detail(false), material)
    part.name = `a-cab-${name}`
    part.position.set(nose + outward * reference, outward * y, z)
    part.setRotationFromMatrix(basis)
    setModelDetail(part, detail(true))
    seatCabFront(part, shell, nose, outward, reference, lift, 1)
    g.add(part)
  }
  const panel = (name: string, material: THREE.Material, shape: THREE.Shape, lift: number, lowSegments = 2) =>
    fit(name, material, low => new THREE.ShapeGeometry(shape, low ? lowSegments : 8), lift)
  const lens = (name: string, material: THREE.Material, radius: number, y: number, z: number, lift: number) =>
    fit(name, material, low => new THREE.CircleGeometry(radius, low ? 8 : 24), lift, y, z)

  const doorSeam = cabPaneOutline(.934, 1.846, 0, 2.058, .046)
  doorSeam.holes.push(cabPaneOutline(.912, 1.824, 0, 2.058, .034))
  panel('centre-door-seam', mats.rubber, doorSeam, .010)
  omitModelDetail(g.children.at(-1)!, true)
  panel('windscreen-seal', mats.rubber, doorPane(-.039), .016)
  panel('windscreen', mats.glass, doorPane(0), .025)

  for (const side of [-1, 1]) {
    panel('quarter-windscreen-seal', mats.rubber, quarterPane(width, side, -.038, .142), .018)
    panel('quarter-windscreen', mats.glass, quarterPane(width, side, 0), .027)
    panel('upper-marker-bar', head ? mats.darkSteel : mats.taillight,
      cabPaneOutline(.232, .033, side * width * .296, 2.846, .016), .033)
    lens('upper-marker-lens', head ? mats.headlight : mats.darkSteel, .042, side * width * .229, 2.846, .034)

    const housing = (inset: number) => {
      const inner = width * .177 + inset, outer = width * .453 - inset
      const shape = new THREE.Shape()
      shape.moveTo(side * inner, 1.197 + inset)
      shape.quadraticCurveTo(side * (inner - .029), 1.255, side * (inner + .052), 1.310)
      shape.quadraticCurveTo(side * (inner + .245), 1.487 - inset, side * (outer - .126), 1.545 - inset)
      shape.quadraticCurveTo(side * (outer - .049), 1.563 - inset, side * outer, 1.448)
      shape.quadraticCurveTo(side * (outer + .016), 1.400, side * (outer - .045), 1.379 + inset)
      shape.quadraticCurveTo(side * (outer - .293), 1.274 + inset, side * (inner + .095), 1.204 + inset)
      shape.quadraticCurveTo(side * (inner + .011), 1.183 + inset, side * inner, 1.197 + inset)
      return shape
    }
    panel('lower-lamp-housing', mats.rubber, housing(0), .019, 4)
    const insert = housing(.026)
    panel('lower-lamp-insert', mats.bCabGraphite, insert, .033, 4)
    const band = cabLampBand(insert, side)
    for (const y of [.288 * width, .370 * width]) {
      const z = band.centreHeight(y)
      lens('lower-projector-bezel', mats.rubber, .063, side * y, z, .042)
      lens('lower-projector', head ? mats.headlight : mats.darkSteel, .048, side * y, z, .052)
    }

    const tailLight = head ? mats.rubber : mats.taillight
    panel('lower-tail-light', tailLight, band.endLens(.26, 'inner'), .044, 4)
    panel('lower-tail-light', tailLight, band.endLens(.836, 'outer'), .044, 4)
  }

  buildTrainWiper(g, mats, (y, z, lift) => new THREE.Vector3(nose + outward * (.24 + lift), y, z),
    -outward * width * .219, 1.660, -outward * width * .264, 2.178, -outward * width * .282, 2.495)
}
