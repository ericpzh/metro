import * as THREE from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import type { ModelMaterials } from '../PieceBuilder.ts'
import { setModelDetail } from '../../modelDetail.ts'
import { seatCabFront } from './CabSkin.ts'
import { buildTrainWiper } from './TrainWiper.ts'

export function bCabPaintRegions(width: number): THREE.Vector2[][] {
  type Profile = [fraction: number, height: number][]
  const symmetric = (profile: Profile): THREE.Vector2[] => [
    ...profile.slice(1).reverse().map(([y, z]) => new THREE.Vector2(-y * width, z)),
    ...profile.map(([y, z]) => new THREE.Vector2(y * width, z)),
  ]
  const region = (bottom: Profile, crown: Profile): THREE.Vector2[] =>
    [...symmetric(bottom), ...symmetric(crown).reverse()]

  // The graphite face narrows between the headlights. The line colour fills the
  // cheeks above the housings and meets across the nose in a low ribbon.
  const graphite = region(
    [[0, 1.295], [.19, 1.295], [.218, 1.324], [.257, 1.428], [.30, 1.55], [.34, 1.69],
      [.38, 1.86], [.416, 2.09], [.449, 2.49], [.469, 2.97]],
    [[0, 3.40], [.35, 3.39], [.41, 3.33], [.449, 3.24], [.469, 3.14]])
  const crown: Profile = [[0, 3.40], [.38, 3.40], [.43, 3.34], [.469, 3.14], [.493, 2.78]]
  const accentBottom: Profile = [[0, 1.194], [.15, 1.194], [.21, 1.202], [.27, 1.220],
    [.33, 1.251], [.39, 1.295], [.45, 1.350], [.493, 1.400]]
  const liveryBottom: Profile = accentBottom.map(([y, z]) => [y, z + .054])
  return [graphite, region(liveryBottom, crown), region(accentBottom, crown)]
}

// The top is nearly straight. The sides converge toward the rounded sill,
// which dips in the middle. The seal extends upward to frame the marker row.
export function bCabWindscreen(width: number, inset = 0, brow = 0): THREE.Shape {
  const topHalf = width * .331 - inset
  const bottomHalf = width * .285 - inset
  const top = 2.661 - inset + brow
  const bottom = 1.665 + inset
  const shape = new THREE.Shape()
  shape.moveTo(topHalf - .094, top)
  shape.lineTo(-topHalf + .094, top)
  shape.quadraticCurveTo(-topHalf - .009, top, -topHalf, top - .094)
  shape.lineTo(-bottomHalf, bottom + .154)
  shape.quadraticCurveTo(-bottomHalf + .009, bottom + .076, -bottomHalf + .097, bottom + .054)
  shape.quadraticCurveTo(0, bottom - .054, bottomHalf - .097, bottom + .054)
  shape.quadraticCurveTo(bottomHalf - .009, bottom + .076, bottomHalf, bottom + .154)
  shape.lineTo(topHalf, top - .094)
  shape.quadraticCurveTo(topHalf + .009, top, topHalf - .094, top)
  return shape
}

export function buildBCabFace(g: THREE.Group, mats: ModelMaterials, shell: THREE.Mesh,
  width: number, nose: number, outward: number, head: boolean): void {
  const reference = .2
  const frontX = nose + outward * reference
  const basis = new THREE.Matrix4().makeBasis(
    new THREE.Vector3(0, outward, 0), new THREE.Vector3(0, 0, 1), new THREE.Vector3(outward, 0, 0))
  const fit = (name: string, material: THREE.Material, high: THREE.BufferGeometry, low: THREE.BufferGeometry,
    lift: number, y = 0, z = 0): void => {
    const part = new THREE.Mesh(high, material)
    part.name = `b-cab-${name}`
    part.position.set(frontX, outward * y, z)
    part.setRotationFromMatrix(basis)
    setModelDetail(part, low)
    seatCabFront(part, shell, nose, outward, reference, lift, 1)
    g.add(part)
  }
  const panel = (name: string, material: THREE.Material, shape: THREE.Shape, lift: number): void => {
    fit(name, material, new THREE.ShapeGeometry(shape, 8), new THREE.ShapeGeometry(shape, 4), lift)
  }
  const lens = (name: string, material: THREE.Material, radius: number, y: number, z: number, lift: number): void => {
    fit(name, material, new THREE.CircleGeometry(radius, 24), new THREE.CircleGeometry(radius, 12), lift, y, z)
  }
  const markerBar = (y: number, barWidth: number, material: THREE.Material): void => {
    const half = barWidth / 2, radius = .014
    const capsule = new THREE.Shape()
    capsule.moveTo(half - radius, radius)
    capsule.lineTo(-half + radius, radius)
    capsule.absarc(-half + radius, 0, radius, Math.PI / 2, 3 * Math.PI / 2, false)
    capsule.lineTo(half - radius, -radius)
    capsule.absarc(half - radius, 0, radius, -Math.PI / 2, Math.PI / 2, false)
    fit('upper-marker-bar', material, new THREE.ShapeGeometry(capsule, 6),
      new THREE.ShapeGeometry(capsule, 3), .037, y, 2.756)
  }

  panel('windscreen-seal', mats.rubber, bCabWindscreen(width, -.029, .153), .017)
  panel('windscreen', mats.glass, bCabWindscreen(width), .025)
  markerBar(0, .211, mats.darkSteel)
  for (const side of [-1, 1]) {
    markerBar(side * width * .229, .247, head ? mats.darkSteel : mats.taillight)
    lens('upper-round-marker-bezel', mats.darkSteel, .056, side * width * .123, 2.756, .034)
    lens('upper-round-marker', head ? mats.headlight : mats.darkSteel, .042, side * width * .123, 2.756, .042)

    // The housings sweep up and around the corners. Each has two circular
    // projectors flanked by triangular arrays of small tail LEDs.
    const start = width * .205, end = width * .467
    const housing = new THREE.Shape()
    housing.moveTo(side * start, 1.274)
    housing.quadraticCurveTo(side * (start - .023), 1.34, side * (start + .077), 1.411)
    housing.quadraticCurveTo(side * (start + .234), 1.511, side * (end - .109), 1.59)
    housing.quadraticCurveTo(side * (end - .033), 1.610, side * end, 1.512)
    housing.quadraticCurveTo(side * (end + .015), 1.473, side * (end - .026), 1.455)
    housing.quadraticCurveTo(side * (end - .245), 1.358, side * (start + .086), 1.261)
    housing.quadraticCurveTo(side * (start + .014), 1.246, side * start, 1.274)
    panel('lower-lamp-housing', mats.darkSteel, housing, .014)

    for (const [y, z] of [[width * .314, 1.400], [width * .380, 1.455]]) {
      lens('lower-projector-bezel', mats.rubber, .067, side * y, z, .035)
      lens('lower-projector', head ? mats.headlight : mats.darkSteel, .053, side * y, z, .043)
    }

    const ledPositions: [number, number][] = []
    for (const [centre, bottom] of [[width * .254, 1.300], [width * .431, 1.466]]) {
      for (let row = 0; row < 3; row++) {
        for (let col = 0; col < 4 - row; col++) {
          ledPositions.push([side * (centre + (col - (3 - row) / 2) * .025 + row * .006), bottom + row * .025])
        }
      }
    }
    const leds = (segments: number): THREE.BufferGeometry => {
      const dots = ledPositions.map(([y, z]) => new THREE.CircleGeometry(.0095, segments).translate(y, z, 0))
      const geometry = mergeGeometries(dots)
      dots.forEach(dot => dot.dispose())
      return geometry
    }
    fit('lower-tail-leds', head ? mats.rubber : mats.taillight, leds(10), leds(5), .039)
  }

  buildTrainWiper(g, mats, (y, z, lift) => new THREE.Vector3(nose + outward * (.24 + lift), y, z),
    -outward * .064, 1.550, outward * .455, 2.050, outward * .43, 2.38)
}
