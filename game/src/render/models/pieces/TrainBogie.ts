import * as THREE from 'three'
import { TRAIN_ORIGIN_Z } from '../../../sim/stock.ts'
import { RAIL_HEAD_Z, RAIL_CENTRE_OFFSET } from '../../../sim/constants.ts'
import type { ModelMaterials } from '../PieceBuilder.ts'
import { slab } from '../PieceBuilder.ts'
import { currentModelDetail, isBalancedDetail, isHighDetail, isLowDetail, tierSegments } from '../tierGeometry.ts'
import { buildTrainSuspension } from './TrainSuspension.ts'

/** Wheel contact derives from the lowered track and platform-aligned cabin. */
export const BOGIE_RAIL_Z = RAIL_HEAD_Z - TRAIN_ORIGIN_Z
/** Standard 1,435 mm CRRC metro wheelset: 840 mm tread diameter, 28 mm S1002 flange. */
export const BOGIE_WHEEL_RADIUS = 0.42
export const BOGIE_FLANGE_RADIUS = 0.448
export const BOGIE_AXLE_Z = BOGIE_RAIL_Z + BOGIE_WHEEL_RADIUS
/** Nominal rolling circle centred over the UIC60/CHN60 72 mm rail head (1.435 / 2 + 0.036 = 0.7535 m). */
export const BOGIE_WHEEL_Y = RAIL_CENTRE_OFFSET
/** Standard 1,435 mm wheelset back-to-back distance (1,353 mm -> ±0.6765 m). */
export const BOGIE_WHEEL_BACK_Y = 0.6765
/** Realistic CRRC metro bogie wheelbase: 2,200 mm (±1.10 m axle half-span). */
export const BOGIE_AXLE_HALF_SPAN = 1.10
/** Standard-gauge outboard journal centreline (1,960 mm -> ±0.980 m). */
export const BOGIE_FRAME_Y = 0.98

/** Support the outer door bays, slightly inward from each outer door centre. */
export function carBogieCentres(doors: readonly number[]): number[] {
  return [doors[0] + .25, doors.at(-1)! - .25]
}

/**
 * Shared realistic 1,435 mm standard-gauge two-axle bolsterless metro bogie (CRRC
 * SDB-80 / ZMB080 proportions: 2,200 mm wheelbase, 840 mm wheels, 1,353 mm wheel
 * back-to-back, 156 mm forged axles, 1,960 mm journal centres).
 * Meshes remain siblings of the car so production batching can merge the
 * entire consist's static steel, rather than adding draws per bogie.
 */
export function buildTrainBogie(parent: THREE.Group, mats: ModelMaterials, centre: number, axleHalfSpan = BOGIE_AXLE_HALF_SPAN): void {
  const mesh = (geometry: THREE.BufferGeometry, material: THREE.Material, name: string) => {
    const part = new THREE.Mesh(geometry, material)
    part.name = `bogie-${name}`
    parent.add(part)
    return part
  }
  const bar = (name: string, material: THREE.Material, x: number, y: number, z: number, w: number, d: number, h: number) => {
    const part = slab(parent, material, centre + x, y, z, w, d, h)
    part.name = `bogie-${name}`
    return part
  }
  const detailTier = currentModelDetail()
  const cylinder = (name: string, material: THREE.Material, x: number, y: number, z: number, radius: number, length: number, vertical = false, detail = true) => {
    const omitLow = !detail || ['brake-disc', 'bearing-cap', 'air-spring-top-plate'].includes(name)
    const omitBalanced = !detail || ['bearing-cap', 'air-spring-top-plate'].includes(name)
    if ((isLowDetail(detailTier) && omitLow) || (isBalancedDetail(detailTier) && omitBalanced)) return
    const part = mesh(new THREE.CylinderGeometry(radius, radius, length, tierSegments(24, 10, 6, detailTier)), material, name)
    part.position.set(centre + x, y, z)
    if (vertical) part.rotation.x = Math.PI / 2
    return part
  }
  const rod = (name: string, a: THREE.Vector3, b: THREE.Vector3, radius: number, material = mats.steel, detail = true) => {
    if (!detail && !isHighDetail(detailTier)) return
    const part = mesh(new THREE.CylinderGeometry(radius, radius, a.distanceTo(b), tierSegments(16, 6, 4, detailTier)), material, name)
    part.position.copy(a).add(b).multiplyScalar(.5)
    part.position.x += centre
    part.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize())
    return part
  }
  const lathe = (name: string, material: THREE.Material, profile: number[][], coarse: number[][], segments: number, balanced: number, low: number, x: number, y: number, z: number) => {
    const activeProfile = isLowDetail(detailTier) ? coarse : profile
    const activeSegments = tierSegments(segments, balanced, name === 'wheel-web' ? 8 : low, detailTier)
    const points = activeProfile.map(([radius, axis]) => new THREE.Vector2(radius, axis))
    const part = mesh(new THREE.LatheGeometry(points, activeSegments), material, name)
    part.position.set(centre + x, y, z)
    return part
  }

  const frameHalf = axleHalfSpan + 0.23
  const archStart = Math.max(0.54, axleHalfSpan - 0.24)
  const waistHalf = Math.max(0.38, archStart - 0.28)
  const frameY = BOGIE_FRAME_Y

  // Classic CRRC swan-neck welded box-girder side frames with dropped centre waist
  // for bolsterless secondary air springs and arched primary spring pockets over axleboxes.
  const outline = new THREE.Shape()
  outline.moveTo(-frameHalf, 0.02)
  outline.lineTo(-frameHalf, 0.16)
  outline.lineTo(-archStart, 0.16)
  outline.lineTo(-waistHalf, 0.06)
  outline.lineTo(waistHalf, 0.06)
  outline.lineTo(archStart, 0.16)
  outline.lineTo(frameHalf, 0.16)
  outline.lineTo(frameHalf, 0.02)
  outline.lineTo(archStart + 0.02, 0.02)
  outline.lineTo(waistHalf + 0.04, -0.20)
  outline.lineTo(-(waistHalf + 0.04), -0.20)
  outline.lineTo(-(archStart + 0.02), 0.02)
  outline.closePath()

  for (const side of [-1, 1]) {
    let frame: THREE.BufferGeometry
    if (isLowDetail(detailTier)) {
      frame = new THREE.BoxGeometry(frameHalf * 2, 0.10, 0.28).translate(0, side * frameY, -0.02)
    } else {
      frame = new THREE.ExtrudeGeometry(outline, { depth: 0.10, bevelEnabled: false, curveSegments: 1 })
      // Shape XY is the bogie's XZ elevation; extruded Z becomes Y thickness spanning [frameY - 0.05, frameY + 0.05].
      frame.applyMatrix4(new THREE.Matrix4().set(1, 0, 0, 0, 0, 0, -1, side * frameY + 0.05, 0, 1, 0, 0, 0, 0, 0, 1))
    }
    const part = mesh(frame, mats.darkSteel, 'side-frame')
    part.position.x = centre
    rod('brake-pipe', new THREE.Vector3(-axleHalfSpan, side * (frameY + 0.06), -0.08), new THREE.Vector3(axleHalfSpan, side * (frameY + 0.06), -0.08), 0.011, mats.trainDark, false)
  }

  // Twin welded tubular/box cross-transoms + centre pivot transom supporting traction motors & brakes.
  for (const sign of [-1, 1]) {
    bar('frame-crossmember', mats.darkSteel, sign * 0.34, 0, -0.085, 0.15, frameY * 2 - 0.08, 0.12)
  }
  bar('bolster', mats.darkSteel, 0, 0, -0.075, 0.28, frameY * 2 - 0.10, 0.14)

  // Two transverse AC traction motors suspended from the cross-transoms + axle-hung gearboxes.
  for (const end of [-1, 1]) {
    const motorX = end * 0.44
    const gearX = end * (axleHalfSpan - 0.18)
    const motorY = end * 0.14
    cylinder('traction-motor', mats.trainDark, motorX, motorY, -0.22, 0.155, 0.56)
    bar('gear-case', mats.darkSteel, gearX, -end * 0.26, BOGIE_AXLE_Z, 0.38, 0.22, 0.34)
    rod('motor-coupling', new THREE.Vector3(motorX, -end * 0.26, -0.235), new THREE.Vector3(gearX, -end * 0.26, BOGIE_AXLE_Z), 0.042)
  }

  // Wheel profile in metres relative to BOGIE_WHEEL_Y = 0.7535 m:
  //   Back face: -0.0770 (|Y| = 0.6765 -> 1,353 mm back-to-back)
  //   Flange:    -0.0770 .. -0.0450 (32 mm thick, 9.0 mm flangeway to 0.7175 m rail face, R = 0.448 m)
  //   Tread:     -0.0395 .. +0.0525 (exact R = 0.420 m across rail crown at 0.000)
  //   Outer rim: +0.0580 (|Y| = 0.8115 -> 135 mm total wheel width)
  const webProfile = [
    [0.078, -0.072], [0.135, -0.072], [0.145, -0.035], [0.335, -0.025],
    [0.345, 0.030], [0.145, 0.042], [0.135, 0.068], [0.078, 0.068],
  ]
  const webCoarse = [
    [0.078, -0.065], [0.335, -0.030], [0.345, 0.035], [0.078, 0.062],
  ]
  const tyreProfile = [
    [0.335, -0.077], [0.434, -0.077], [0.448, -0.069], [0.448, -0.051],
    [0.426, -0.045], [0.420, -0.0395], [0.420, 0.0525], [0.412, 0.058],
    [0.345, 0.058], [0.335, 0.030], [0.335, -0.025], [0.335, -0.077],
  ]
  const tyreCoarse = [
    [0.335, -0.077], [0.448, -0.077], [0.448, -0.045], [0.420, -0.0395],
    [0.420, 0.058], [0.335, 0.058],
  ]

  for (const end of [-1, 1]) {
    const ax = end * axleHalfSpan
    // 156 mm forged steel axle spanning between outboard journal bearings.
    cylinder('axle', mats.steel, ax, 0, BOGIE_AXLE_Z, 0.078, frameY * 2 + 0.11)
    for (const side of [-1, 1]) {
      const web = lathe('wheel-web', mats.darkSteel, webProfile, webCoarse, 32, 12, 8, ax, side * BOGIE_WHEEL_Y, BOGIE_AXLE_Z)
      const rim = lathe('wheel-tyre', mats.steel, tyreProfile, tyreCoarse, 32, 12, 8, ax, side * BOGIE_WHEEL_Y, BOGIE_AXLE_Z)
      if (side < 0) { web.rotation.x = Math.PI; rim.rotation.x = Math.PI }

      for (let i = 0; i < 6; i++) {
        const angle = (i * Math.PI) / 3
        cylinder('wheel-face-bolt', mats.steel, ax + Math.sin(angle) * 0.24, side * (BOGIE_WHEEL_Y + 0.042), BOGIE_AXLE_Z + Math.cos(angle) * 0.24, 0.014, 0.018, false, false)
      }

      // Axle-mounted ventilated brake disc (570 mm dia, inboard of wheel) + caliper.
      cylinder('brake-disc', mats.steel, ax, side * 0.56, BOGIE_AXLE_Z, 0.285, 0.036)
      bar('brake-caliper', mats.trainDark, ax - end * 0.25, side * 0.56, BOGIE_AXLE_Z + 0.04, 0.18, 0.13, 0.22)

      // Outboard cast axlebox housing + circular bearing cover + trailing-arm journal link.
      bar('axle-box', mats.darkSteel, ax, side * frameY, BOGIE_AXLE_Z, 0.26, 0.18, 0.24)
      cylinder('bearing-cap', mats.steel, ax, side * (frameY + 0.098), BOGIE_AXLE_Z, 0.105, 0.042)
      cylinder('bearing-centre', mats.trainDark, ax, side * (frameY + 0.122), BOGIE_AXLE_Z, 0.042, 0.018, false, false)
      rod('trailing-arm', new THREE.Vector3(ax, side * frameY, BOGIE_AXLE_Z), new THREE.Vector3(end * (axleHalfSpan - 0.36), side * frameY, -0.15), 0.036, mats.darkSteel)
      cylinder('trailing-arm-pivot', mats.steel, end * (axleHalfSpan - 0.36), side * (frameY + 0.04), -0.15, 0.048, 0.036, false, false)

      // Twin helical primary coil springs seated directly on top of the axlebox wings under the side frame.
      for (const sEnd of [-1, 1]) {
        const sx = ax + sEnd * 0.135
        if (isHighDetail(detailTier)) {
          const points: THREE.Vector3[] = []
          for (let i = 0; i <= 36; i++) {
            const t = i / 36
            const angle = t * Math.PI * 8
            points.push(new THREE.Vector3(centre + sx + Math.cos(angle) * 0.056, side * frameY + Math.sin(angle) * 0.056, -0.122 + t * 0.140))
          }
          const spring = mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points), 40, 0.013, 8, false), mats.steel, 'primary-coil-spring')
          spring.geometry.computeBoundingBox()
        }
        cylinder('spring-seat', mats.darkSteel, sx, side * frameY, -0.128, 0.072, 0.016, true)
      }
      bar('spring-seat-bracket', mats.darkSteel, ax, side * frameY, -0.132, 0.42, 0.17, 0.022)
      bar('spring-frame-bracket', mats.darkSteel, ax, side * frameY, 0.022, 0.42, 0.17, 0.022)

      // Primary vertical hydraulic damper outboard of axlebox.
      rod('damper-rod', new THREE.Vector3(ax + end * 0.14, side * (frameY + 0.095), -0.25), new THREE.Vector3(ax + end * 0.11, side * (frameY + 0.095), 0.12), 0.015, mats.steel, false)
      rod('damper-body', new THREE.Vector3(ax + end * 0.14, side * (frameY + 0.095), -0.25), new THREE.Vector3(ax + end * 0.125, side * (frameY + 0.095), -0.05), 0.032, mats.darkSteel, false)
    }
  }

  buildTrainSuspension(parent, mats, centre, BOGIE_AXLE_Z, axleHalfSpan)
}
