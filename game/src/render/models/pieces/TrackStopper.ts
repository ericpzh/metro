import * as THREE from 'three'
import { RAIL_CENTRE_OFFSET, RAIL_HEAD_Z, TRACK_BED_DROP } from '../../../sim/constants.ts'
import { isHighDetail, isLowDetail, tierBoxGeometry, tierSegments } from '../tierGeometry.ts'
import type { ModelMaterials } from '../PieceBuilder.ts'

type Point = [number, number, number]

const RAIL_HEAD_DETAIL_Z = RAIL_HEAD_Z + TRACK_BED_DROP
const HEAD_CENTRE_H = 0.94
const REAR_FOOT_U = 2.2
const TAIL_CLEARANCE = 0.35

/**
 * Heavy spring rail buffer stop (车挡) clamped onto both running rails at the far end of
 * an open track run: a vertical steel strike plate backed by a 2×2 cluster of heavy helical
 * coil springs, a bolted head housing, two steeper front tension legs joined by an under-rail
 * cross-tie bar, and two raking rear compression I-beams seated on rail clamp shoes.
 *
 * Built in the track's `hardware` group coordinate frame (pre-`TRACK_BED_DROP`, shifted at
 * the end just like `buildTrackDetails` and `buildThirdRail`) so all four rail clamps seat
 * directly onto the running rails regardless of stock scale.
 */
export function buildTrackStopper(
  g: THREE.Group,
  mats: ModelMaterials,
  w: number,
  d: number,
  end: 1 | -1,
): void {
  const firstPart = g.children.length
  const cy = (d - 1) / 2
  const gauge = RAIL_CENTRE_OFFSET
  const seam = end > 0 ? w - 0.5 : -0.5
  const dir = end
  const uScale = w >= 3 ? 1 : Math.max(0.35, (w - 0.4) / (REAR_FOOT_U + TAIL_CLEARANCE))
  const tail = w >= 3 ? TAIL_CLEARANCE : 0.2
  const xFront = seam - dir * (tail + REAR_FOOT_U * uScale)
  const xOf = (u: number): number => xFront + dir * u * uScale
  const zOf = (h: number): number => RAIL_HEAD_DETAIL_Z + h

  const box = (
    name: string,
    mat: THREE.Material,
    u0: number,
    u1: number,
    yOff: number,
    h0: number,
    h1: number,
    widthY: number,
    omitLow = false,
  ): THREE.Mesh | null => {
    if (omitLow && !isHighDetail()) return null
    const xa = xOf(u0)
    const xb = xOf(u1)
    const mesh = new THREE.Mesh(
      tierBoxGeometry(Math.max(0.005, Math.abs(xb - xa)), widthY, Math.max(0.005, Math.abs(h1 - h0))),
      mat,
    )
    mesh.position.set((xa + xb) / 2, cy + yOff, zOf((h0 + h1) / 2))
    mesh.name = name
    g.add(mesh)
    return mesh
  }

  const orientedBasis = (a: Point, b: Point) => {
    const from = new THREE.Vector3(...a)
    const to = new THREE.Vector3(...b)
    const delta = to.clone().sub(from)
    const length = delta.length()
    const axis = delta.normalize()
    const sideAxis = new THREE.Vector3(0, 0, 1).cross(axis).normalize()
    const upAxis = axis.clone().cross(sideAxis).normalize()
    const mid = from.clone().add(to).multiplyScalar(0.5)
    const quat = new THREE.Quaternion().setFromRotationMatrix(
      new THREE.Matrix4().makeBasis(axis, sideAxis, upAxis),
    )
    return { from, to, mid, length, axis, sideAxis, upAxis, quat }
  }

  const orientedBox = (
    name: string,
    mat: THREE.Material,
    centre: THREE.Vector3,
    quat: THREE.Quaternion,
    len: number,
    thickSide: number,
    thickUp: number,
    omitLow = false,
  ): THREE.Mesh | null => {
    if (omitLow && !isHighDetail()) return null
    const mesh = new THREE.Mesh(tierBoxGeometry(len, thickSide, thickUp), mat)
    mesh.name = name
    mesh.position.copy(centre)
    mesh.quaternion.copy(quat)
    g.add(mesh)
    return mesh
  }

  // 1. Vertical bumper strike plate facing the approaching train (-dir) + return stiffening flanges.
  box('stopper-strike-plate', mats.stopperRed, 0, 0.05, 0, 0.68, 1.20, 0.56)
  for (const side of [-1, 1] as const) {
    box('stopper-strike-flange', mats.stopperRed, 0.05, 0.11, side * 0.26, 0.68, 1.20, 0.04)
  }
  box('stopper-strike-flange', mats.stopperRed, 0.05, 0.11, 0, 1.165, 1.20, 0.56)
  box('stopper-strike-flange', mats.stopperRed, 0.05, 0.11, 0, 0.68, 0.715, 0.56)
  // Vertical recessed coupler alignment slot on the strike face + small upper spec plate.
  box('stopper-strike-slot', mats.darkSteel, -0.004, 0.004, 0, 0.72, 0.90, 0.026, true)
  box('stopper-plate-tag', mats.white, 0.052, 0.106, -0.18, 1.201, 1.207, 0.11, true)

  // 2. Central spring-bay guide core + 2×2 heavy helical coil springs between strike plate and housing.
  box('stopper-spring-core', mats.stopperRed, 0.08, 0.36, 0, 0.83, 1.05, 0.16)
  for (const sy of [-1, 1] as const) {
    for (const sz of [-1, 1] as const) {
      const springY = cy + sy * 0.135
      const springZ = zOf(HEAD_CENTRE_H + sz * 0.125)
      const coilR = 0.068
      const wireR = 0.021
      let springGeo: THREE.BufferGeometry
      if (isLowDetail()) {
        const lowLen = Math.abs(xOf(0.36) - xOf(0.05))
        springGeo = new THREE.CylinderGeometry(coilR + wireR * 0.5, coilR + wireR * 0.5, lowLen, 6)
        springGeo.rotateZ(Math.PI / 2)
        springGeo.translate((xOf(0.05) + xOf(0.36)) / 2, springY, springZ)
      } else {
        const turns = 3.5
        const steps = tierSegments(28, 14, 14)
        const radial = tierSegments(6, 4, 4)
        const points: THREE.Vector3[] = []
        for (let k = 0; k <= steps; k++) {
          const t = k / steps
          const angle = t * turns * Math.PI * 2
          points.push(
            new THREE.Vector3(
              xOf(0.062 + t * (0.348 - 0.062)),
              springY + Math.cos(angle) * coilR,
              springZ + Math.sin(angle) * coilR,
            ),
          )
        }
        const curve = new THREE.CatmullRomCurve3(points)
        springGeo = new THREE.TubeGeometry(curve, steps, wireR, radial, false)
      }
      const spring = new THREE.Mesh(springGeo, mats.stopperRed)
      spring.name = 'stopper-spring'
      g.add(spring)
    }
  }

  // 3. Bolted heavy spring box / head housing + clamping plates + shoulder yokes + top studs.
  box('stopper-housing', mats.stopperRed, 0.36, 0.72, 0, 0.70, 1.18, 0.52)
  box('stopper-housing-cap', mats.stopperRed, 0.34, 0.74, 0, 1.17, 1.22, 0.58)
  box('stopper-housing-cap', mats.stopperRed, 0.34, 0.74, 0, 0.66, 0.71, 0.58)
  for (const side of [-1, 1] as const) {
    box('stopper-housing-cheek', mats.stopperRed, 0.38, 0.66, side * 0.285, 0.74, 1.14, 0.06)
    box('stopper-shoulder-yoke', mats.stopperRed, 0.60, 0.80, side * 0.27, 0.72, 1.16, 0.075)
    box('stopper-cheek-bolt', mats.darkSteel, 0.49, 0.55, side * 0.325, 0.91, 0.97, 0.04, true)
    for (const uBolt of [0.43, 0.63]) {
      box('stopper-housing-bolt', mats.darkSteel, uBolt - 0.02, uBolt + 0.02, side * 0.20, 1.22, 1.28, 0.04, true)
    }
  }
  // Rear saddle block between the two rear I-beam upper roots.
  box('stopper-rear-saddle', mats.stopperRed, 0.70, 0.86, 0, 0.76, 1.06, 0.46)

  // 4. Two front tension legs + rail clamp fishplates + transverse cross-tie beam across the rails.
  box('stopper-cross-tie', mats.stopperRed, 0.14, 0.30, 0, -0.115, -0.055, gauge * 2 + 0.22)
  for (const side of [-1, 1] as const) {
    const frontBasis = orientedBasis(
      [xOf(0.64), cy + side * 0.29, zOf(1.04)],
      [xOf(0.22), cy + side * gauge, zOf(-0.04)],
    )
    orientedBox('stopper-front-leg', mats.stopperRed, frontBasis.mid, frontBasis.quat, frontBasis.length, 0.068, 0.125)
    // Rail clamp fishplates gripping both sides of each running rail at the front foot.
    box('stopper-front-clamp', mats.stopperRed, 0.0, 0.44, side * (gauge + 0.065), -0.065, 0.025, 0.045)
    box('stopper-front-clamp-inner', mats.stopperRed, 0.10, 0.34, side * (gauge - 0.055), -0.065, 0.01, 0.036)
    for (const uBolt of [0.08, 0.36]) {
      box('stopper-rail-bolt', mats.darkSteel, uBolt - 0.018, uBolt + 0.018, side * (gauge + 0.095), -0.035, 0.0, 0.025, true)
    }
  }

  // 5. Two rear compression I-beams (flanged web + top & bottom flanges) + rear rail clamp shoes.
  for (const side of [-1, 1] as const) {
    const rearBasis = orientedBasis(
      [xOf(0.74), cy + side * 0.24, zOf(0.94)],
      [xOf(REAR_FOOT_U), cy + side * gauge, zOf(0.03)],
    )
    const flangeOffset = 0.077
    orientedBox('stopper-rear-ibeam-web', mats.stopperRed, rearBasis.mid, rearBasis.quat, rearBasis.length, 0.026, 0.132)
    orientedBox(
      'stopper-rear-ibeam-flange',
      mats.stopperRed,
      rearBasis.mid.clone().addScaledVector(rearBasis.upAxis, flangeOffset),
      rearBasis.quat,
      rearBasis.length,
      0.115,
      0.022,
    )
    orientedBox(
      'stopper-rear-ibeam-flange',
      mats.stopperRed,
      rearBasis.mid.clone().addScaledVector(rearBasis.upAxis, -flangeOffset),
      rearBasis.quat,
      rearBasis.length,
      0.115,
      0.022,
    )
    // Manufacturer spec sticker on the outer I-beam web face (matching the reference photo).
    const outwardSign = rearBasis.sideAxis.y * side >= 0 ? 1 : -1
    const tagCentre = rearBasis.from
      .clone()
      .lerp(rearBasis.to, 0.28)
      .addScaledVector(rearBasis.sideAxis, outwardSign * 0.016)
    orientedBox('stopper-ibeam-tag', mats.white, tagCentre, rearBasis.quat, 0.15, 0.004, 0.075, true)

    // Rear rail clamp shoe and splice bolts gripping each rail.
    box('stopper-rear-shoe', mats.stopperRed, REAR_FOOT_U - 0.16, REAR_FOOT_U + 0.18, side * gauge, -0.06, 0.04, 0.18)
    box('stopper-rear-clamp', mats.stopperRed, REAR_FOOT_U - 0.18, REAR_FOOT_U + 0.18, side * (gauge + 0.075), -0.065, 0.02, 0.04)
    for (const uBolt of [REAR_FOOT_U - 0.11, REAR_FOOT_U + 0.11]) {
      box('stopper-rail-bolt', mats.darkSteel, uBolt - 0.018, uBolt + 0.018, side * (gauge + 0.102), -0.035, 0.0, 0.025, true)
    }
  }

  for (const part of g.children.slice(firstPart)) part.position.z -= TRACK_BED_DROP
}
