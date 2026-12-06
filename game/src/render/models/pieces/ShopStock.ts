// Coloured repeated merchandise shares the scene-owned goods material.
import * as THREE from 'three'
import { omitModelDetail } from '../../modelDetail.ts'

export type StockPart = { x: number; y: number; z: number; w: number; d: number; h: number; color: number; turn?: number; tilt?: number }
export function stockBatch(g: THREE.Group, material: THREE.Material, name: string, parts: StockPart[], geometry: THREE.BufferGeometry = new THREE.BoxGeometry(1, 1, 1)): void {
  if (!parts.length) { geometry.dispose(); return }
  const mesh = new THREE.InstancedMesh(geometry, material, parts.length)
  mesh.name = name
  const matrix = new THREE.Matrix4(), q = new THREE.Quaternion(), euler = new THREE.Euler(0, 0, 0, 'ZXY')
  const p = new THREE.Vector3(), scale = new THREE.Vector3(), color = new THREE.Color()
  parts.forEach((part, i) => {
    euler.set(part.tilt ?? 0, 0, part.turn ?? 0)
    matrix.compose(p.set(part.x, part.y, part.z), q.setFromEuler(euler), scale.set(part.w, part.d, part.h))
    mesh.setMatrixAt(i, matrix)
    mesh.setColorAt(i, color.setHex(part.color))
  })
  mesh.instanceMatrix.needsUpdate = true
  mesh.instanceColor!.needsUpdate = true
  mesh.computeBoundingSphere()
  omitModelDetail(mesh)
  g.add(mesh)
}

function lathe(profile: readonly (readonly [number, number])[], segments = 10): THREE.BufferGeometry {
  return new THREE.LatheGeometry(profile.map(([r, z]) => new THREE.Vector2(r, z)), segments).rotateX(Math.PI / 2)
}

export const stockSphere = () => new THREE.SphereGeometry(0.5, 10, 6)
export const stockCylinder = () => new THREE.CylinderGeometry(0.5, 0.5, 1, 12).rotateX(Math.PI / 2)
export const stockBanana = () => new THREE.TubeGeometry(new THREE.QuadraticBezierCurve3(
  new THREE.Vector3(-.5, 0, .15), new THREE.Vector3(0, .2, -.25), new THREE.Vector3(.5, 0, .15),
), 8, .12, 5, false)

/** Flat pinched ice-cream bar / novelty wrapper pouch. */
export function pillowBarGeometry(): THREE.BufferGeometry {
  const s = new THREE.Shape()
  s.moveTo(-.44, -.44); s.lineTo(.44, -.44)
  s.quadraticCurveTo(.39, 0, .44, .44)
  s.lineTo(-.44, .44)
  s.quadraticCurveTo(-.39, 0, -.44, -.44)
  return new THREE.ExtrudeGeometry(s, {
    depth: .54, bevelThickness: .23, bevelSize: .04, bevelSegments: 2, curveSegments: 4, steps: 1,
  }).translate(0, 0, -.27)
}

/** Tapered paper cup or ice-cream pint tub with top rim. */
export const tubCupGeometry = () => lathe([
  [0, -.5], [.35, -.5], [.48, .38], [.5, .44], [.5, .5], [0, .5],
], 12)

/** Slightly dimpled apple profile. */
export const appleGeometry = () => lathe([
  [0, -.42], [.18, -.5], [.44, -.34], [.5, .04], [.44, .38], [.2, .5], [0, .4],
], 10)

/** Tapered pear profile with plump base and slender neck. */
export const pearGeometry = () => lathe([
  [0, -.48], [.28, -.5], [.48, -.28], [.45, .0], [.29, .24], [.2, .44], [.09, .5], [0, .48],
], 10)

/** Conical berry profile for punnets and cake garnishes. */
export const berryGeometry = () => lathe([
  [0, -.5], [.22, -.44], [.44, -.16], [.48, .16], [.32, .42], [0, .5],
], 8)

/** Tall café syrup bottle with tapered shoulder and slender neck. */
export const syrupBottleGeometry = () => lathe([
  [0, -.5], [.42, -.5], [.48, -.44], [.48, .1], [.36, .24], [.21, .34], [.2, .5], [0, .5],
], 10)

/** Flared ceramic espresso / latte cup with hollow rim and recessed interior bowl. */
export const flaredCupGeometry = () => lathe([
  [0, -.5], [.29, -.5], [.42, -.24], [.48, .22], [.5, .5], [.42, .5], [.38, .3], [0, .3],
], 10)

/** Stand-up kraft coffee bean bag with gusseted taper. */
export function gussetBagGeometry(): THREE.BufferGeometry {
  const s = new THREE.Shape()
  s.moveTo(-.46, -.48); s.lineTo(.46, -.48); s.lineTo(.42, .48); s.lineTo(-.42, .48); s.closePath()
  return new THREE.ExtrudeGeometry(s, {
    depth: .76, bevelThickness: .12, bevelSize: .03, bevelSegments: 1, steps: 1,
  }).rotateX(Math.PI / 2).translate(0, .38, 0)
}

/** Curved flaky croissant silhouette. */
export function croissantGeometry(): THREE.BufferGeometry {
  const s = new THREE.Shape()
  s.moveTo(-.47, -.28)
  s.quadraticCurveTo(-.22, .44, 0, .44)
  s.quadraticCurveTo(.22, .44, .47, -.28)
  s.quadraticCurveTo(.2, .05, 0, .02)
  s.quadraticCurveTo(-.2, .05, -.47, -.28)
  return new THREE.ExtrudeGeometry(s, {
    depth: .48, bevelThickness: .26, bevelSize: .04, bevelSegments: 2, curveSegments: 6, steps: 1,
  }).translate(0, 0, -.24)
}

/** Triangular layered cake slice wedge facing forward (-y). */
export function cakeSliceGeometry(): THREE.BufferGeometry {
  const s = new THREE.Shape()
  s.moveTo(0, -.48); s.lineTo(.48, .48); s.lineTo(-.48, .48); s.closePath()
  return new THREE.ExtrudeGeometry(s, {
    depth: .92, bevelThickness: .04, bevelSize: .015, bevelSegments: 1, steps: 1,
  }).translate(0, 0, -.46)
}

/** Fluted pastry tart shell with domed filling. */
export const tartGeometry = () => lathe([
  [0, -.5], [.38, -.5], [.48, -.12], [.5, .08], [.44, .24], [.28, .44], [0, .5],
], 12)

/** Soft pillowed folded garment stack unit. */
export function foldedGarmentGeometry(): THREE.BufferGeometry {
  const s = new THREE.Shape()
  s.moveTo(-.46, -.46); s.lineTo(.46, -.46); s.lineTo(.46, .46); s.lineTo(-.46, .46); s.closePath()
  return new THREE.ExtrudeGeometry(s, {
    depth: .64, bevelThickness: .18, bevelSize: .04, bevelSegments: 2, steps: 1,
  }).translate(0, 0, -.32)
}

/** A shirt has shoulders, sleeves and a neck opening, with subtle fabric depth. */
export function shirtGeometry(): THREE.BufferGeometry {
  const shape = new THREE.Shape()
  const points = [[-.18, 0], [.18, 0], [.18, .36], [.3, .32], [.36, .49], [.12, .6], [.07, .55], [-.07, .55], [-.12, .6], [-.36, .49], [-.3, .32], [-.18, .36]]
  points.forEach(([x, y], i) => i ? shape.lineTo(x!, y!) : shape.moveTo(x!, y!))
  shape.closePath()
  return new THREE.ExtrudeGeometry(shape, { depth: .028, bevelEnabled: true, bevelThickness: .006, bevelSize: .005, bevelSegments: 1 }).rotateX(Math.PI / 2).translate(0, .014, 0)
}

/** Tailored long-sleeve coat / blazer silhouette on a hanger. */
export function jacketGeometry(): THREE.BufferGeometry {
  const shape = new THREE.Shape()
  const points = [
    [-.19, -.1], [.19, -.1], [.2, .38], [.26, .08], [.35, .1], [.31, .49],
    [.13, .61], [.06, .51], [0, .44], [-.06, .51], [-.13, .61],
    [-.31, .49], [-.35, .1], [-.26, .08], [-.2, .38],
  ]
  points.forEach(([x, y], i) => i ? shape.lineTo(x!, y!) : shape.moveTo(x!, y!))
  shape.closePath()
  return new THREE.ExtrudeGeometry(shape, { depth: .034, bevelEnabled: true, bevelThickness: .008, bevelSize: .006, bevelSegments: 1 }).rotateX(Math.PI / 2).translate(0, .017, 0)
}

/** Relaxed long-sleeve knit sweater silhouette. */
export function sweaterGeometry(): THREE.BufferGeometry {
  const shape = new THREE.Shape()
  const points = [
    [-.19, -.02], [.19, -.02], [.19, .37], [.29, .12], [.37, .16], [.33, .49],
    [.12, .6], [.06, .56], [-.06, .56], [-.12, .6],
    [-.33, .49], [-.37, .16], [-.29, .12], [-.19, .37],
  ]
  points.forEach(([x, y], i) => i ? shape.lineTo(x!, y!) : shape.moveTo(x!, y!))
  shape.closePath()
  return new THREE.ExtrudeGeometry(shape, { depth: .034, bevelEnabled: true, bevelThickness: .008, bevelSize: .006, bevelSegments: 1 }).rotateX(Math.PI / 2).translate(0, .017, 0)
}

/** Sculpted side-profile low-top sneaker pointing toward -y. */
export function sneakerGeometry(): THREE.BufferGeometry {
  const s = new THREE.Shape()
  s.moveTo(-.48, -.35)
  s.lineTo(.46, -.35)
  s.lineTo(.48, .38)
  s.lineTo(.16, .46)
  s.lineTo(-.04, .18)
  s.quadraticCurveTo(-.3, .14, -.46, -.02)
  s.quadraticCurveTo(-.5, -.18, -.48, -.35)
  return new THREE.ExtrudeGeometry(s, {
    depth: .74, bevelThickness: .13, bevelSize: .03, bevelSegments: 1, curveSegments: 5, steps: 1,
  }).translate(0, 0, -.37).rotateX(Math.PI / 2).rotateZ(Math.PI / 2)
}

/** Sleeker low-cut leather loafer pointing toward -y. */
export function loaferGeometry(): THREE.BufferGeometry {
  const s = new THREE.Shape()
  s.moveTo(-.48, -.38)
  s.lineTo(.46, -.38)
  s.lineTo(.48, .18)
  s.lineTo(.14, .22)
  s.quadraticCurveTo(-.08, -.02, -.24, .06)
  s.quadraticCurveTo(-.46, .0, -.48, -.38)
  return new THREE.ExtrudeGeometry(s, {
    depth: .72, bevelThickness: .14, bevelSize: .03, bevelSegments: 1, curveSegments: 5, steps: 1,
  }).translate(0, 0, -.36).rotateX(Math.PI / 2).rotateZ(Math.PI / 2)
}

/** High-collar ankle boot pointing toward -y. */
export function bootGeometry(): THREE.BufferGeometry {
  const s = new THREE.Shape()
  s.moveTo(-.48, -.42)
  s.lineTo(.44, -.42)
  s.lineTo(.44, .48)
  s.lineTo(.06, .48)
  s.lineTo(.02, .08)
  s.quadraticCurveTo(-.3, .06, -.46, -.12)
  s.closePath()
  return new THREE.ExtrudeGeometry(s, {
    depth: .74, bevelThickness: .13, bevelSize: .03, bevelSegments: 1, curveSegments: 5, steps: 1,
  }).translate(0, 0, -.37).rotateX(Math.PI / 2).rotateZ(Math.PI / 2)
}

/** Structured top-handle tote handbag. */
export function handbagToteGeometry(): THREE.BufferGeometry {
  const s = new THREE.Shape()
  s.moveTo(-.44, -.48); s.lineTo(.44, -.48); s.lineTo(.5, .44); s.lineTo(.36, .5); s.lineTo(-.36, .5); s.lineTo(-.5, .44); s.closePath()
  return new THREE.ExtrudeGeometry(s, {
    depth: .76, bevelThickness: .06, bevelSize: .025, bevelSegments: 1, steps: 1,
  }).rotateX(Math.PI / 2).translate(0, .38, 0)
}

/** Crisp rectangular quilted flap crossbody bag. */
export function handbagFlapGeometry(): THREE.BufferGeometry {
  const s = new THREE.Shape()
  s.moveTo(-.48, -.46); s.lineTo(.48, -.46); s.lineTo(.48, .46); s.lineTo(-.48, .46); s.closePath()
  return new THREE.ExtrudeGeometry(s, {
    depth: .76, bevelThickness: .09, bevelSize: .035, bevelSegments: 2, steps: 1,
  }).rotateX(Math.PI / 2).translate(0, .38, 0)
}

/** Cinched drawstring leather bucket bag. */
export const handbagBucketGeometry = () => lathe([
  [0, -.5], [.44, -.5], [.48, -.42], [.46, .08], [.36, .28], [.44, .48], [.4, .5], [0, .46],
], 12)

/** Curved U-bottom saddle satchel bag. */
export function handbagSaddleGeometry(): THREE.BufferGeometry {
  const s = new THREE.Shape()
  s.moveTo(-.46, .46); s.lineTo(.46, .46); s.lineTo(.46, -.02)
  s.quadraticCurveTo(.44, -.48, 0, -.48)
  s.quadraticCurveTo(-.44, -.48, -.46, -.02)
  s.closePath()
  return new THREE.ExtrudeGeometry(s, {
    depth: .74, bevelThickness: .1, bevelSize: .03, bevelSegments: 2, curveSegments: 5, steps: 1,
  }).rotateX(Math.PI / 2).translate(0, .37, 0)
}
