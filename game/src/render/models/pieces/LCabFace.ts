import * as THREE from 'three'
import type { ModelMaterials } from '../PieceBuilder.ts'
import { omitModelDetail, setModelDetail } from '../../modelDetail.ts'
import { seatCabFront } from './CabSkin.ts'
import { buildTrainWiper } from './TrainWiper.ts'

// Windscreen and fascia share a straight brow and a bowed bottom edge. The
// glass sits lower than the markers, entirely within the black fascia.
function shield(halfWidth: number, bottom: number, top: number, bow: number, radius: number): THREE.Shape {
  const shape = new THREE.Shape()
  shape.moveTo(halfWidth - radius, top)
  shape.lineTo(-halfWidth + radius, top)
  shape.quadraticCurveTo(-halfWidth, top, -halfWidth, top - radius)
  shape.lineTo(-halfWidth + .027, bottom + bow + radius * .58)
  shape.quadraticCurveTo(-halfWidth + .027, bottom + bow + .015, -halfWidth + .055, bottom + bow)
  shape.quadraticCurveTo(0, bottom - bow, halfWidth - .055, bottom + bow)
  shape.quadraticCurveTo(halfWidth - .027, bottom + bow + .015, halfWidth - .027, bottom + bow + radius * .58)
  shape.lineTo(halfWidth, top - radius)
  shape.quadraticCurveTo(halfWidth, top, halfWidth - radius, top)
  return shape
}

export function lCabPaintRegions(width: number): THREE.Vector2[][] {
  const mask = shield(width * .405, 1.59, 3.070, .13, .115).getPoints(6).slice(0, -1)
  const apron = [
    [.372, 1.79], [-.372, 1.79], [-.314, 1.02], [-.282, .91],
    [-.242, .87], [.242, .87], [.282, .91], [.314, 1.02],
  ].map(([y, z]) => new THREE.Vector2(y * width, z))
  return [mask, apron]
}

export function lCabWindscreen(width: number, inset = 0): THREE.Shape {
  return shield(width * .358 - inset, 1.658 + inset, 2.560 - inset, .119, .069)
}

export function buildLCabFace(g: THREE.Group, mats: ModelMaterials, shell: THREE.Mesh,
  width: number, nose: number, outward: number, head: boolean): void {
  const reference = .2
  const frontX = nose + outward * reference
  const basis = new THREE.Matrix4().makeBasis(
    new THREE.Vector3(0, outward, 0), new THREE.Vector3(0, 0, 1), new THREE.Vector3(outward, 0, 0))
  const fit = (name: string, material: THREE.Material, high: THREE.BufferGeometry, low: THREE.BufferGeometry,
    lift: number, y = 0, z = 0): void => {
    const part = new THREE.Mesh(high, material)
    part.name = name
    part.position.set(frontX, outward * y, z)
    part.setRotationFromMatrix(basis)
    setModelDetail(part, low)
    seatCabFront(part, shell, nose, outward, reference, lift, 1)
    g.add(part)
  }
  const panel = (name: string, material: THREE.Material, shape: THREE.Shape, lift: number): void => {
    fit(name, material, new THREE.ShapeGeometry(shape, 8), new THREE.ShapeGeometry(shape, 2), lift)
  }
  const lens = (name: string, material: THREE.Material, y: number, z: number, radius: number, lift: number): void => {
    fit(name, material, new THREE.CircleGeometry(radius, 32), new THREE.CircleGeometry(radius, 8), lift, y, z)
  }
  const bezel = (name: string, material: THREE.Material, y: number, z: number, radius: number, lift: number): void => {
    lens(`${name}-bezel`, mats.rubber, y, z, radius + .010, lift)
    lens(name, material, y, z, radius, lift + .004)
  }

  panel('l-cab-windscreen-seal', mats.rubber, shield(width * .358 + .023, 1.635, 2.583, .119, .088), .013)
  panel('l-cab-windscreen', mats.glass, lCabWindscreen(width), .025)
  fit('l-cab-windscreen-header', mats.darkSteel,
    new THREE.PlaneGeometry(width * .683, .020), new THREE.PlaneGeometry(width * .683, .020), .031, 0, 2.522)
  omitModelDetail(g.children.at(-1)!, true)

  for (const side of [-1, 1]) {
    // Two separated round markers per corner. The inner marker leads, and
    // the outer marker works with the bottom lens when the cab trails.
    bezel('l-cab-upper-marker-inner', head ? mats.headlight : mats.darkSteel, side * width * .25, 2.773, .056, .016)
    bezel('l-cab-upper-marker-outer', head ? mats.darkSteel : mats.taillight, side * width * .315, 2.773, .054, .016)

    const centre = width * .354
    const housing = new THREE.Shape()
    housing.moveTo(side * (centre - .119), 1.72)
    housing.quadraticCurveTo(side * (centre + .02), 1.752, side * (centre + .127), 1.82)
    housing.lineTo(side * (centre + .098), 1.27)
    housing.quadraticCurveTo(side * (centre + .076), 1.105, side * (centre - .132), 1.004)
    housing.quadraticCurveTo(side * (centre - .155), 1.138, side * (centre - .136), 1.43)
    housing.closePath()
    panel('l-cab-lower-lamp-housing', mats.steel, housing, .017)
    bezel('l-cab-lower-headlamp', head ? mats.headlight : mats.darkSteel, side * centre, 1.623, .073, .026)
    bezel('l-cab-lower-auxiliary', mats.darkSteel, side * (centre - .013), 1.437, .068, .026)
    bezel('l-cab-lower-tail-lamp', head ? mats.darkSteel : mats.taillight, side * (centre - .037), 1.251, .070, .026)
  }

  // Three horizontal vent bays occupy the bumper directly over the coupler.
  const ventWidth = width * .153
  for (const bay of [-1, 0, 1]) {
    const y = bay * (ventWidth + .022)
    fit('l-cab-bumper-vent', mats.trainDark, new THREE.PlaneGeometry(ventWidth, .177),
      new THREE.PlaneGeometry(ventWidth, .177), .013, y, .767)
    for (const z of [.705, .767, .829]) {
      fit('l-cab-bumper-vent-slat', mats.steel, new THREE.PlaneGeometry(ventWidth, .018),
        new THREE.PlaneGeometry(ventWidth, .018), .021, y, z)
      omitModelDetail(g.children.at(-1)!, true)
    }
  }
  buildTrainWiper(g, mats, (y, z, lift) => new THREE.Vector3(nose + outward * (.24 + lift), y, z),
    -outward * .09, 1.518, outward * .40, 2.01, outward * .45, 2.317)
}
