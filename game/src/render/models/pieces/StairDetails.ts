import * as THREE from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { atLeastBalanced, isHighDetail, isLowDetail, tierCylinderGeometry, tierSegments } from '../tierGeometry.ts'
import { slab } from '../PieceBuilder.ts'
import type { ModelMaterials } from '../PieceBuilder.ts'

type Point = [number, number, number]

export const STAIR_STRINGER_T = 0.32

function tubeGeometry(a: Point, b: Point, radius: number, radialSegments = tierSegments(10, 5, 3)): THREE.CylinderGeometry {
  const start = new THREE.Vector3(...a)
  const end = new THREE.Vector3(...b)
  const direction = end.clone().sub(start)
  const geometry = new THREE.CylinderGeometry(radius, radius, direction.length(), radialSegments)
  const rotation = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), direction.normalize())
  const mid = start.lerp(end, 0.5)
  geometry.applyQuaternion(rotation).translate(mid.x, mid.y, mid.z)
  return geometry
}

/** Local +x along the rail and the wall face parallel to it at `wallY`. */
export function stairWallRail(
  parent: THREE.Group, mats: ModelMaterials, origin: Point, angle: number,
  run: number, rise: number, wallY: number, side: number,
): void {
  const group = new THREE.Group()
  group.name = 'stair-wall-rail'
  group.position.set(...origin)
  group.rotation.z = angle
  parent.add(group)
  const gripY = wallY - side * 0.135
  const hardware: THREE.BufferGeometry[] = []
  const heights = isLowDetail() ? [0.95] : [0.95, 0.68]
  for (const height of heights) {
    const rail = new THREE.Mesh(
      tierCylinderGeometry(0.026, 0.026, Math.hypot(run, rise), 10, 6, 3, true),
      mats.steel,
    )
    rail.name = 'stair-wall-grip'
    rail.rotation.set(Math.atan2(rise, run), 0, -Math.PI / 2, 'ZXY')
    rail.position.set(run / 2, gripY, height + rise / 2)
    group.add(rail)
    if (atLeastBalanced()) {
      const divisions = Math.max(1, Math.ceil(run / 1.55))
      for (let i = 0; i <= divisions; i++) {
        const u = 0.06 + (run - 0.12) * i / divisions
        const z = height + rise * u / run
        if (isHighDetail()) hardware.push(tubeGeometry([u, wallY - side * 0.011, z - 0.065], [u, wallY - side * 0.004, z - 0.065], 0.043))
        hardware.push(
          tubeGeometry([u, wallY, z - 0.065], [u, gripY, z - 0.065], 0.014),
          tubeGeometry([u, gripY, z - 0.065], [u, gripY, z], 0.014),
        )
      }
    }
  }
  if (hardware.length) {
    const brackets = new THREE.Mesh(mergeGeometries(hardware), mats.steel)
    brackets.name = 'stair-wall-brackets'
    group.add(brackets)
    for (const geometry of hardware) geometry.dispose()
  }
}

function quad(positions: number[], a: Point, b: Point, c: Point, d: Point): void {
  positions.push(...a, ...b, ...c, ...a, ...c, ...d)
}

function detailFaces(group: THREE.Group, material: THREE.Material, name: string, positions: number[]): void {
  if (!positions.length) return
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  geometry.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(positions.length / 3 * 2), 2))
  geometry.computeVertexNormals()
  const mesh = new THREE.Mesh(geometry, material)
  mesh.name = name
  group.add(mesh)
}

export function stairLandingJoints(
  group: THREE.Group, mats: ModelMaterials, x0: number, y0: number, x1: number, y1: number, top: number,
): void {
  if (!isHighDetail()) return
  const grout: number[] = []
  const z = top + 0.001
  for (let x = x0 + 0.58; x < x1 - 0.12; x += 0.58) {
    quad(grout, [x, y0, z], [x + 0.006, y0, z], [x + 0.006, y1, z], [x, y1, z])
  }
  for (let y = y0 + 0.58; y < y1 - 0.12; y += 0.58) {
    quad(grout, [x0, y, z], [x1, y, z], [x1, y + 0.006, z], [x0, y + 0.006, z])
  }
  detailFaces(group, mats.darkSteel, 'stair-landing-tile-joints', grout)
}

/** Stagger the stone joints across the flight and wrap each one from the tread onto its riser. */
export function stairStepDetails(
  group: THREE.Group, mats: ModelMaterials, inner: number, going: number,
  stepRise: number, steps: number, yLo: number, yHi: number,
): void {
  if (isLowDetail()) return
  const high = isHighDetail()
  const grout: number[] = [], grooves: number[] = [], decals: number[] = [], reflectors: number[] = []
  const tile = 0.58
  const halfJoint = 0.003
  const center = (yLo + yHi) / 2
  for (let i = 0; i < steps; i++) {
    const x = inner + i * going
    const z = (i + 1) * stepRise
    const front = x - 0.026
    const tread = z + 0.001
    if (high) {
      for (let y = center - Math.ceil((center - yLo) / tile) * tile + (i % 2) * tile / 2; y < yHi - 0.045; y += tile) {
        if (y <= yLo + 0.045) continue
        const a = y - halfJoint, b = y + halfJoint
        quad(grout, [x, a, tread], [x + going, a, tread], [x + going, b, tread], [x, b, tread])
        quad(grout, [front, b, z - stepRise], [front, a, z - stepRise], [front, a, z], [front, b, z])
      }
      for (const fraction of [0.15, 0.23]) {
        const a = x + going * fraction
        quad(grooves, [a, yLo + 0.018, tread + 0.001], [a + 0.004, yLo + 0.018, tread + 0.001],
          [a + 0.004, yHi - 0.018, tread + 0.001], [a, yHi - 0.018, tread + 0.001])
      }
    }
    if (i % 5 === 1) {
      const y = center
      const h = Math.min(0.08, stepRise * 0.52)
      const base = z - (stepRise + h) / 2
      const p = front - 0.001
      quad(decals, [p, y, base + h], [p, y + 0.057, base + h * 0.55], [p, y + 0.057, base], [p, y, base + h * 0.48])
      quad(decals, [p, y - 0.057, base + h * 0.55], [p, y, base + h], [p, y, base + h * 0.48], [p, y - 0.057, base])
    }
    if (i === 0 || i === steps - 1) {
      quad(reflectors, [x + 0.006, yLo, tread], [x + 0.021, yLo, tread],
        [x + 0.021, yHi, tread], [x + 0.006, yHi, tread])
    }
  }
  detailFaces(group, mats.darkSteel, 'stair-tile-joints', grout)
  detailFaces(group, mats.rubber, 'stair-anti-slip-grooves', grooves)
  detailFaces(group, mats.green, 'stair-chevron-stickers', decals)
  detailFaces(group, mats.steel, 'stair-landing-edge-strips', reflectors)
}

/** A platform with its deck latched upright, parked just before the first riser. */
export function stairFoldedLift(parent: THREE.Group, mats: ModelMaterials, inner: number, y: number, side: number): void {
  const group = new THREE.Group()
  group.name = 'stair-folded-lift'
  group.position.set(inner - 0.4, y, 0)
  parent.add(group)
  const body = new THREE.Shape([
    [-0.35, 0.20], [-0.27, 0.10], [0.28, 0.10], [0.35, 0.19],
    [0.35, 1.12], [0.27, 1.19], [-0.27, 1.19], [-0.35, 1.11],
  ].map(([x, z]) => new THREE.Vector2(x, z)))
  const housing = new THREE.Mesh(new THREE.ExtrudeGeometry(body, { depth: 0.16, bevelEnabled: false }).rotateX(Math.PI / 2).translate(0, 0.08, 0), mats.binSteel)
  group.add(housing)
  const deck = slab(group, mats.steel, 0, -side * 0.098, 0.57, 0.60, 0.038, 0.79)
  deck.name = 'stair-lift-upright-platform'
  if (isLowDetail()) return
  slab(group, mats.darkSteel, 0, side * 0.075, 0.09, 0.79, 0.078, 0.082)
  slab(group, mats.darkSteel, 0, -side * 0.089, 0.16, 0.53, 0.065, 0.045)
  slab(group, mats.psu, 0, -side * 0.119, 0.956, 0.54, 0.008, 0.026)
  slab(group, mats.darkSteel, 0.22, -side * 0.055, 1.185, 0.16, 0.085, 0.09)
  const badgeY = -side * 0.123
  slab(group, mats.blue, 0, badgeY, 0.77, 0.18, 0.015, 0.18)
  if (!isHighDetail()) return
  slab(group, mats.gateRed, 0.23, -side * 0.055, 1.244, 0.033, 0.033, 0.026)
  for (const h of [0.31, 0.39, 0.47, 0.55]) slab(group, mats.binSteel, 0, -side * 0.121, h, 0.55, 0.012, 0.026)

  const inkY = -side * 0.134
  const ink = (x0: number, z0: number, x1: number, z1: number): void => {
    group.add(new THREE.Mesh(tubeGeometry([side * x0, inkY, z0], [side * x1, inkY, z1], 0.007, 10), mats.white))
  }
  group.add(new THREE.Mesh(tubeGeometry([0, inkY, 0.827], [0, inkY - side * 0.001, 0.827], 0.012, 10), mats.white))
  ink(0, 0.808, 0.006, 0.761)
  ink(0.006, 0.761, 0.042, 0.761)
  ink(0.042, 0.761, 0.06, 0.727)
  const wheel = new THREE.Mesh(new THREE.TorusGeometry(0.036, 0.006, 4, 12, Math.PI * 1.5).rotateX(Math.PI / 2), mats.white)
  wheel.position.set(-side * 0.015, inkY, 0.745)
  wheel.rotation.y = side * -Math.PI / 2
  group.add(wheel)
}

function detailBox(dx: number, dy: number, dz: number, x: number, y: number, z: number): THREE.BufferGeometry {
  const box = new THREE.BoxGeometry(dx, dy, dz).translate(x, y, z)
  const geo = box.toNonIndexed()
  box.dispose()
  return geo
}

function emitMergedDetail(
  parent: THREE.Object3D,
  geometries: THREE.BufferGeometry[],
  material: THREE.Material,
  name: string,
  position?: readonly [number, number, number],
  rotY = 0,
): void {
  if (!geometries.length) return
  const merged = mergeGeometries(geometries)
  for (const g of geometries) g.dispose()
  if (rotY !== 0) merged.rotateY(rotY)
  if (position) merged.translate(position[0], position[1], position[2])
  const mesh = new THREE.Mesh(merged, material)
  mesh.name = name
  parent.add(mesh)
}

/**
 * Subtle recessed cladding panel seams and edge shadow-gap reveals on a stair
 * flight's underside soffit.
 */
export function stairFlightUndersideDetails(
  parent: THREE.Group,
  mats: ModelMaterials,
  midX: number,
  sLo: number,
  sHi: number,
  underside: number,
  soffitThickness: number,
  theta: number,
  soffitLen: number,
): void {
  if (!isHighDetail()) return
  const sWide = sHi - sLo
  const sMid = (sLo + sHi) / 2
  const seams: THREE.BufferGeometry[] = []

  const soffitOrigin: [number, number, number] = [midX, sMid, underside + soffitThickness / (2 * Math.cos(theta))]
  const zFace = -soffitThickness / 2
  const usableLen = Math.max(0.2, soffitLen - 0.14)

  // Slim longitudinal edge shadow-gap reveals where the soffit meets the stringers.
  for (const side of [-1, 1]) {
    seams.push(detailBox(usableLen, 0.012, 0.004, 0, side * (sWide / 2 - 0.014), zFace - 0.002))
  }

  // Subtle central longitudinal panel seam on wide flights.
  if (sWide >= 1.25) {
    seams.push(detailBox(usableLen, 0.010, 0.004, 0, 0, zFace - 0.002))
  }

  // Transverse cladding sheet panel joints every ~1.6 m along the incline.
  const bays = Math.max(2, Math.round(usableLen / 1.6))
  for (let i = 1; i < bays; i++) {
    const x = -usableLen / 2 + (usableLen * i) / bays
    seams.push(detailBox(0.010, Math.max(0.04, sWide - 0.03), 0.004, x, 0, zFace - 0.002))
  }

  emitMergedDetail(parent, seams, mats.darkSteel, 'stair-soffit-seams', soffitOrigin, -theta)
}

/** Subtle recessed soffit cladding panel seams under a stair turn landing. */
export function stairLandingUndersideDetails(
  group: THREE.Group,
  mats: ModelMaterials,
  ax0: number,
  ay0: number,
  ax1: number,
  ay1: number,
  bottomZ: number,
): void {
  if (!isHighDetail()) return
  const w = ax1 - ax0
  const d = ay1 - ay0
  if (w < 0.25 || d < 0.25) return
  const mx = (ax0 + ax1) / 2
  const my = (ay0 + ay1) / 2
  const seams: THREE.BufferGeometry[] = []

  // Slim inset perimeter shadow reveal.
  const inset = 0.025
  seams.push(
    detailBox(w - inset * 2, 0.010, 0.004, mx, ay0 + inset, bottomZ - 0.002),
    detailBox(w - inset * 2, 0.010, 0.004, mx, ay1 - inset, bottomZ - 0.002),
    detailBox(0.010, Math.max(0.02, d - inset * 2), 0.004, ax0 + inset, my, bottomZ - 0.002),
    detailBox(0.010, Math.max(0.02, d - inset * 2), 0.004, ax1 - inset, my, bottomZ - 0.002),
  )

  // Transverse panel joint along the longer span.
  if (w >= d) {
    const bays = Math.max(2, Math.round(w / 1.15))
    for (let i = 1; i < bays; i++) {
      const x = ax0 + (w * i) / bays
      seams.push(detailBox(0.010, d - inset * 2, 0.004, x, my, bottomZ - 0.002))
    }
  } else {
    const bays = Math.max(2, Math.round(d / 1.15))
    for (let i = 1; i < bays; i++) {
      const y = ay0 + (d * i) / bays
      seams.push(detailBox(w - inset * 2, 0.010, 0.004, mx, y, bottomZ - 0.002))
    }
  }

  emitMergedDetail(group, seams, mats.darkSteel, 'stair-landing-soffit-seams')
}
