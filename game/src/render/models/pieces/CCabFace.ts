import * as THREE from 'three'
import type { ModelDetail } from '../../detailPolicy.ts'
import type { ModelMaterials } from '../PieceBuilder.ts'
import { atLeastBalanced, isHighDetail, tierSegments } from '../tierGeometry.ts'
import { cabPaneOutline } from './CabApertures.ts'
import { seatCabFront } from './CabSkin.ts'
import type { CabPaintRegion } from './CabSkin.ts'
import { buildTrainWiper } from './TrainWiper.ts'

type Profile = [fraction: number, height: number][]

export function cCabPaintRegions(width: number, low?: boolean | ModelDetail): CabPaintRegion[] {
  const points = (profile: Profile, side = 1) =>
    profile.map(([y, z]) => new THREE.Vector2(side * y * width, z))
  const symmetric = (profile: Profile) => [...points(profile.slice(1).reverse(), -1), ...points(profile)]
  const crown: Profile = [[0, 3.065], [.091, 3.058], [.181, 3.038], [.268, 3.009],
    [.341, 2.979], [.395, 2.951], [.419, 2.929]]
  const sill: Profile = [[0, 1.197], [.10, 1.199], [.20, 1.207], [.28, 1.218], [.355, 1.233]]
  const mask = (drop: number) => [
    ...symmetric(sill.map(([y, z]) => [y, z - drop])),
    ...symmetric(crown).reverse(),
  ]
  // Wrap continuously from the front mask around the rounded corner into the
  // side cheek, with the inset leaving a uniform line-colour rim along the
  // lower corner and trailing curve.
  const cheek = (rim: boolean): THREE.Vector2[] => {
    const outline = new THREE.Shape()
    const bot = rim ? 1.255 : 1.322
    const front = rim ? 1.1647 : 1.2297
    outline.moveTo(1.306, bot)
    outline.quadraticCurveTo(1.352, rim ? 1.200 : 1.268, 1.400, front)
    outline.lineTo(1.420, front - 0.015)
    outline.lineTo(1.420, 2.980)
    outline.lineTo(1.325, 2.980)
    outline.lineTo(1.1435, 2.9724)
    outline.quadraticCurveTo(1.119, 2.955, 1.102, 2.893)
    outline.bezierCurveTo(rim ? 1.02 : 1.056, 2.47, rim ? 1.051 : 1.08, 1.585, 1.306, bot)
    const steps = typeof low === 'boolean' ? (low ? 3 : 12) : tierSegments(12, 6, 3, low)
    return outline.getPoints(steps).slice(0, -1)
  }
  const cheeks = (outline: THREE.Vector2[]): CabPaintRegion[] =>
    ([-1, 1] as const).map(side => ({ outline, side, minHalfWidth: width * .3385 }))
  // The second mask uses the same crown. Only its deeper sill survives,
  // leaving the ribbon adjacent to the dark fascia without overlapping faces.
  const skirt = points([[-.51, .22], [.51, .22], [.51, .846], [-.51, .846]])
  return [mask(0), ...cheeks(cheek(false)), mask(.065), ...cheeks(cheek(true)), skirt]
}

const screen = (width: number, inset = 0) =>
  cabPaneOutline(width * .337 - 2 * inset, 1.116 - 2 * inset, -width * .194, 2.213, .072 - inset)
const doorWindow = (width: number, inset = 0) =>
  cabPaneOutline(width * .217 - 2 * inset, .978 - 2 * inset, width * .217, 2.117, .070 - inset)

export function cCabApertures(width: number): THREE.Vector2[][] {
  return [screen(width, .017), doorWindow(width, .017)].map(shape => shape.getPoints(8).slice(0, -1))
}

export function buildCCabFace(group: THREE.Group, mats: ModelMaterials, shell: THREE.Mesh,
  width: number, nose: number, outward: number, head: boolean): void {
  const reference = .2
  const basis = new THREE.Matrix4().makeBasis(
    new THREE.Vector3(0, outward, 0), new THREE.Vector3(0, 0, 1), new THREE.Vector3(outward, 0, 0))
  const fit = (name: string, material: THREE.Material, geometry: THREE.BufferGeometry,
    lift: number, y = 0, z = 0) => {
    const part = new THREE.Mesh(geometry, material)
    part.name = `c-cab-${name}`
    part.position.set(nose + outward * reference, outward * y, z)
    part.setRotationFromMatrix(basis)
    seatCabFront(part, shell, nose, outward, reference, lift, 1)
    group.add(part)
  }
  const panel = (name: string, material: THREE.Material, shape: THREE.Shape, lift: number, lowSegments = 2) =>
    fit(name, material, new THREE.ShapeGeometry(shape, tierSegments(8, Math.max(lowSegments, 4), lowSegments)), lift)
  const lens = (name: string, material: THREE.Material, y: number, z: number, radius: number, lift: number) =>
    fit(name, material, new THREE.CircleGeometry(radius, tierSegments(24, 8, 4)), lift, y, z)

  if (isHighDetail()) {
    const seam = cabPaneOutline(width * .285, 1.904, width * .216, 1.914, .099)
    seam.holes.push(cabPaneOutline(width * .285 - .029, 1.875, width * .216, 1.914, .085))
    panel('front-door-seam', mats.rubber, seam, .012)
  }
  panel('windscreen-seal', mats.rubber, screen(width, -.034), .015, 1)
  panel('windscreen', mats.glass, screen(width), .025, 1)
  panel('door-windscreen-seal', mats.rubber, doorWindow(width, -.033), .016, 1)
  panel('door-window', mats.glass, doorWindow(width), .026, 1)
  if (isHighDetail()) {
    panel('door-pull', mats.steel, cabPaneOutline(.025, .111, width * .140, 1.711, .010), .030)
  }

  for (const side of [-1, 1]) {
    const inner = width * .141, outer = width * .317
    const housing = (inset: number) => {
      const shape = new THREE.Shape()
      shape.moveTo(side * (inner + inset), 1.285 + inset)
      shape.quadraticCurveTo(side * (inner - .018 + inset), 1.297 + inset, side * (inner + .012 + inset), 1.363)
      shape.quadraticCurveTo(side * (inner + .028 + inset), 1.420 - inset, side * (inner + .081), 1.437 - inset)
      shape.lineTo(side * (outer - .041 - inset), 1.565 - inset)
      shape.quadraticCurveTo(side * (outer + .019 - inset), 1.588 - inset, side * (outer + .011 - inset), 1.512)
      shape.lineTo(side * (outer - .011 - inset), 1.417 + inset)
      shape.quadraticCurveTo(side * (outer - .021 - inset), 1.380 + inset, side * (outer - .068), 1.367 + inset)
      shape.lineTo(side * (inner + .036), 1.286 + inset)
      shape.quadraticCurveTo(side * (inner + .008 + inset), 1.276 + inset, side * (inner + inset), 1.285 + inset)
      return shape
    }
    if (isHighDetail()) {
      panel('lamp-gasket', mats.rubber, housing(0), .018)
      panel('lamp-bezel', mats.darkSteel, housing(.009), .027)
    }
    panel('lamp-insert', mats.bCabGraphite, housing(.022), .033, 1)

    const tail = new THREE.Shape()
    tail.moveTo(side * (inner + .032), 1.306)
    tail.lineTo(side * (outer - .071), 1.389)
    tail.quadraticCurveTo(side * (outer - .041), 1.397, side * (outer - .033), 1.426)
    tail.lineTo(side * (outer - .014), 1.525)
    tail.quadraticCurveTo(side * (outer - .010), 1.541, side * (outer - .027), 1.539)
    tail.quadraticCurveTo(side * (outer - .037), 1.537, side * (outer - .039), 1.524)
    tail.lineTo(side * (outer - .058), 1.435)
    tail.quadraticCurveTo(side * (outer - .062), 1.420, side * (outer - .079), 1.415)
    tail.lineTo(side * (inner + .026), 1.332)
    tail.quadraticCurveTo(side * (inner + .012), 1.328, side * (inner + .016), 1.314)
    tail.quadraticCurveTo(side * (inner + .020), 1.303, side * (inner + .032), 1.306)
    panel('tail-light', head ? mats.exitRed : mats.taillight, tail, .043, 1)

    // The white LED row follows the sill and then turns up the outboard edge.
    const leds = [[inner + .046, 1.352], [inner + .110, 1.366], [inner + .174, 1.380],
      [inner + .238, 1.394], [inner + .302, 1.408], [outer - .090, 1.443],
      [outer - .073, 1.477], [outer - .063, 1.513]]
    for (const [y, z] of leds) lens('lamp-led', head ? mats.headlight : mats.darkSteel, side * y, z, .015, .048)

    const ventY = side * width * .397
    if (isHighDetail()) {
      panel('bumper-grille-rim', mats.darkSteel, cabPaneOutline(.284, .284, ventY, .778, .047), .025)
    }
    if (atLeastBalanced()) {
      panel('bumper-grille', mats.rubber, cabPaneOutline(.250, .250, ventY, .778, .032), .033, 1)
    }
    if (isHighDetail()) {
      for (const z of [.692, .735, .778, .821, .864]) {
        panel('bumper-grille-slat', mats.bCabGraphite, cabPaneOutline(.235, .017, ventY, z, .008), .045)
      }
    }
  }

  buildTrainWiper(group, mats, (y, z, lift) => new THREE.Vector3(nose + outward * (.24 + lift), y, z),
    -outward * width * .122, 1.545, -outward * width * .251, 2.175, -outward * width * .292, 2.675, 1.750)
}
