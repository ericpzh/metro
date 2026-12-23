// Coloured repeated merchandise shares the scene-owned goods material.
import * as THREE from 'three'
import { isHighDetail, isLowDetail, tierSegments } from '../tierGeometry.ts'

export type StockPart = { x: number; y: number; z: number; w: number; d: number; h: number; color: number; turn?: number; tilt?: number }
export function stockBatch(g: THREE.Group, material: THREE.Material, name: string, parts: StockPart[], geometry?: THREE.BufferGeometry): void {
  if (isLowDetail() || !parts.length) { geometry?.dispose(); return }
  const geo = geometry ?? new THREE.BoxGeometry(1, 1, 1)
  const mesh = new THREE.InstancedMesh(geo, material, parts.length)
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
  g.add(mesh)
}

function lathe(profile: readonly (readonly [number, number])[], segments = 10): THREE.BufferGeometry {
  const segs = tierSegments(Math.max(18, Math.round(segments * 1.8)), Math.max(4, Math.round(segments * 0.5)), 4)
  return new THREE.LatheGeometry(profile.map(([r, z]) => new THREE.Vector2(r, z)), segs).rotateX(Math.PI / 2)
}

export const stockSphere = () => new THREE.SphereGeometry(0.5, tierSegments(18, 6, 4), tierSegments(10, 4, 3))
export const stockCylinder = () => new THREE.CylinderGeometry(0.5, 0.5, 1, tierSegments(20, 6, 4)).rotateX(Math.PI / 2)
export const stockBanana = () => new THREE.TubeGeometry(new THREE.QuadraticBezierCurve3(
  new THREE.Vector3(-.5, 0, .15), new THREE.Vector3(0, .2, -.25), new THREE.Vector3(.5, 0, .15),
), tierSegments(16, 5, 3), .12, tierSegments(12, 4, 3), false)

/** Flat pinched ice-cream bar / novelty wrapper pouch. */
export function pillowBarGeometry(): THREE.BufferGeometry {
  const s = new THREE.Shape()
  s.moveTo(-.44, -.44); s.lineTo(.44, -.44)
  s.quadraticCurveTo(.39, 0, .44, .44)
  s.lineTo(-.44, .44)
  s.quadraticCurveTo(-.39, 0, -.44, -.44)
  if (isHighDetail()) {
    return new THREE.ExtrudeGeometry(s, {
      depth: .54, bevelThickness: .23, bevelSize: .04, bevelSegments: 2, curveSegments: 4, steps: 1,
    }).translate(0, 0, -.27)
  }
  return new THREE.ExtrudeGeometry(s, {
    depth: .86, bevelEnabled: false, curveSegments: 2, steps: 1,
  }).translate(0, 0, -.43)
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
  if (isHighDetail()) {
    return new THREE.ExtrudeGeometry(s, {
      depth: .76, bevelThickness: .12, bevelSize: .03, bevelSegments: 1, steps: 1,
    }).rotateX(Math.PI / 2).translate(0, .38, 0)
  }
  return new THREE.ExtrudeGeometry(s, {
    depth: 1, bevelEnabled: false, steps: 1,
  }).rotateX(Math.PI / 2).translate(0, .5, 0)
}

/** Curved flaky croissant silhouette. */
export function croissantGeometry(): THREE.BufferGeometry {
  const s = new THREE.Shape()
  s.moveTo(-.47, -.28)
  s.quadraticCurveTo(-.22, .44, 0, .44)
  s.quadraticCurveTo(.22, .44, .47, -.28)
  s.quadraticCurveTo(.2, .05, 0, .02)
  s.quadraticCurveTo(-.2, .05, -.47, -.28)
  if (isHighDetail()) {
    return new THREE.ExtrudeGeometry(s, {
      depth: .48, bevelThickness: .26, bevelSize: .04, bevelSegments: 2, curveSegments: 6, steps: 1,
    }).translate(0, 0, -.24)
  }
  return new THREE.ExtrudeGeometry(s, {
    depth: .86, bevelEnabled: false, curveSegments: 3, steps: 1,
  }).translate(0, 0, -.43)
}

/** Triangular layered cake slice wedge facing forward (-y). */
export function cakeSliceGeometry(): THREE.BufferGeometry {
  const s = new THREE.Shape()
  s.moveTo(0, -.48); s.lineTo(.48, .48); s.lineTo(-.48, .48); s.closePath()
  if (isHighDetail()) {
    return new THREE.ExtrudeGeometry(s, {
      depth: .92, bevelThickness: .04, bevelSize: .015, bevelSegments: 1, steps: 1,
    }).translate(0, 0, -.46)
  }
  return new THREE.ExtrudeGeometry(s, {
    depth: 1, bevelEnabled: false, steps: 1,
  }).translate(0, 0, -.5)
}

/** Fluted pastry tart shell with domed filling. */
export const tartGeometry = () => lathe([
  [0, -.5], [.38, -.5], [.48, -.12], [.5, .08], [.44, .24], [.28, .44], [0, .5],
], 12)

/** Structured top-handle tote handbag. */
export function handbagToteGeometry(): THREE.BufferGeometry {
  const s = new THREE.Shape()
  s.moveTo(-.44, -.48); s.lineTo(.44, -.48); s.lineTo(.5, .44); s.lineTo(.36, .5); s.lineTo(-.36, .5); s.lineTo(-.5, .44); s.closePath()
  if (isHighDetail()) {
    return new THREE.ExtrudeGeometry(s, {
      depth: .76, bevelThickness: .06, bevelSize: .025, bevelSegments: 1, steps: 1,
    }).rotateX(Math.PI / 2).translate(0, .38, 0)
  }
  return new THREE.ExtrudeGeometry(s, {
    depth: .88, bevelEnabled: false, steps: 1,
  }).rotateX(Math.PI / 2).translate(0, .44, 0)
}
