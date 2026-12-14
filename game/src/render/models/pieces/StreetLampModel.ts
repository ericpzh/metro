import * as THREE from 'three'
import { omitModelDetail, surfaceModelDetail, tubeModelDetail } from '../../modelDetail.ts'
import { PieceBuilder, slab, placeLocal } from '../PieceBuilder.ts'
import { batchStaticParts } from '../../batchStaticModule.ts'
import type { Module } from '../../../sim/types.ts'

/** Closed, outward-wound tapered cylinder aligned along local +Z, centred at (x, y, z). */
function addZTube(
  g: THREE.Group,
  mat: THREE.Material,
  rTop: number,
  rBot: number,
  height: number,
  x: number,
  y: number,
  z: number,
  radialSegments = 12,
): THREE.Mesh {
  const geo = new THREE.CylinderGeometry(rTop, rBot, height, radialSegments)
  const mesh = new THREE.Mesh(geo, mat)
  mesh.rotation.x = Math.PI / 2
  mesh.position.set(x, y, z)
  tubeModelDetail(mesh)
  g.add(mesh)
  return mesh
}

/** Closed cylinder connecting two 3D points `a` and `b`. */
function addStrut(
  g: THREE.Group,
  mat: THREE.Material,
  a: readonly [number, number, number],
  b: readonly [number, number, number],
  rStart: number,
  rEnd: number,
  radialSegments = 8,
): THREE.Mesh {
  const va = new THREE.Vector3(a[0], a[1], a[2])
  const vb = new THREE.Vector3(b[0], b[1], b[2])
  const delta = vb.clone().sub(va)
  const len = delta.length()
  const geo = new THREE.CylinderGeometry(rEnd, rStart, len, radialSegments)
  const mesh = new THREE.Mesh(geo, mat)
  mesh.position.copy(va).add(vb).multiplyScalar(0.5)
  mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), delta.normalize())
  tubeModelDetail(mesh)
  g.add(mesh)
  return mesh
}

/** Closed, outward-wound curved circular arc brace in the local Y-Z plane. */
function curvedBraceGeometry(
  p0: readonly [number, number],
  p1: readonly [number, number],
  p2: readonly [number, number],
  radius: number,
  steps = 8,
  radialSegments = 8,
): THREE.BufferGeometry {
  const sample = (t: number): [number, number] => {
    const u = 1 - t
    return [
      u * u * p0[0] + 2 * u * t * p1[0] + t * t * p2[0],
      u * u * p0[1] + 2 * u * t * p1[1] + t * t * p2[1],
    ]
  }
  const tangent = (t: number): [number, number] => {
    const u = 1 - t
    const dy = 2 * u * (p1[0] - p0[0]) + 2 * t * (p2[0] - p1[0])
    const dz = 2 * u * (p1[1] - p0[1]) + 2 * t * (p2[1] - p1[1])
    const len = Math.hypot(dy, dz) || 1
    return [dy / len, dz / len]
  }

  const pos: number[] = []
  const uv: number[] = []
  const idx: number[] = []
  const stride = radialSegments + 1

  for (let s = 0; s <= steps; s++) {
    const t = s / steps
    const [cy, cz] = sample(t)
    const [ty, tz] = tangent(t)
    const ny = -tz
    const nz = ty
    for (let k = 0; k <= radialSegments; k++) {
      const a = (k / radialSegments) * Math.PI * 2
      const ca = Math.cos(a)
      const sa = Math.sin(a)
      pos.push(ca * radius, cy + sa * ny * radius, cz + sa * nz * radius)
      uv.push(k / radialSegments, t)
    }
  }

  for (let s = 0; s < steps; s++) {
    const r0 = s * stride
    const r1 = (s + 1) * stride
    for (let k = 0; k < radialSegments; k++) {
      idx.push(r0 + k, r1 + k, r1 + k + 1, r0 + k, r1 + k + 1, r0 + k + 1)
    }
  }

  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2))
  geo.setIndex(idx)
  geo.computeVertexNormals()
  return geo
}

/**
 * Simple Chinese / Guangzhou municipal single-arm LED street lamp (市政单臂路灯, CJJ 45):
 * - Bolted galvanized steel base flange with 4 anchor bolts, hex nuts, washers, and weld gussets
 * - Matte off-white tapered galvanized steel pole with recessed maintenance hatch (检修门),
 *   hinge seam, tamper-proof lock bolts, grounding lug, splice collar, and top ball finial
 * - Clamped upward-angled single arm reaching along local -Y with curved under-brace arc & vertical strut
 * - Flat dark cast-aluminum LED luminaire head with bolted slip-fitter, dorsal cooling fins,
 *   side latch clips, and warm-white multi-module LED optical window.
 */
export class StreetLampModel extends PieceBuilder {
  readonly kind = 'street-lamp'

  build(mod: Extract<Module, { type: 'street-lamp' }>): THREE.Group {
    const g = new THREE.Group()
    // Push the pole & base flange toward the light outreach side (local -Y by 0.30 m)
    // so the 0.36 m base stays inside [-0.48, -0.12] and clears centreline roadside fences.
    const body = new THREE.Group()
    body.position.y = -0.30
    g.add(body)
    const protect = new Set<THREE.Object3D>()

    const base = this.buildBase(body)
    protect.add(base)
    this.buildMastAndHatch(body)
    this.buildArmAndLuminaire(body, protect)

    batchStaticParts(g, protect)
    return placeLocal(g, mod)
  }

  private buildBase(g: THREE.Group): THREE.Mesh {
    const m = this.ctx.mats
    const flangeH = 0.036
    const flangeW = 0.36
    const base = slab(g, m.darkSteel, 0, 0, flangeH / 2, flangeW, flangeW, flangeH)
    base.name = 'street-lamp-base'
    surfaceModelDetail(base, 'z', 1)

    // 4 corner anchor bolts: square washer plate + hex nut + protruding threaded stud.
    const boltOff = flangeW * 0.37
    for (const bx of [-boltOff, boltOff]) {
      for (const by of [-boltOff, boltOff]) {
        omitModelDetail(slab(g, m.steel, bx, by, flangeH + 0.005, 0.044, 0.044, 0.010))
        omitModelDetail(addZTube(g, m.steel, 0.016, 0.016, 0.020, bx, by, flangeH + 0.020, 6))
        omitModelDetail(addZTube(g, m.darkSteel, 0.009, 0.009, 0.014, bx, by, flangeH + 0.034, 6))
      }
    }

    // 4 triangular/stepped weld stiffener gussets around the mast foot.
    for (const side of [-1, 1]) {
      omitModelDetail(slab(g, m.streetLampPole, side * 0.115, 0, flangeH + 0.075, 0.070, 0.014, 0.15))
      omitModelDetail(slab(g, m.streetLampPole, 0, side * 0.115, flangeH + 0.075, 0.014, 0.070, 0.15))
    }

    // Base collar sleeve & earthing lug bolt on the +X side.
    omitModelDetail(addZTube(g, m.darkSteel, 0.104, 0.114, 0.06, 0, 0, flangeH + 0.03, 12))
    omitModelDetail(slab(g, m.steel, 0.105, 0, 0.28, 0.024, 0.018, 0.026))
    return base
  }

  private buildMastAndHatch(g: THREE.Group): void {
    const m = this.ctx.mats
    // Clean matte-white tapered galvanized steel mast (z = 0.036..6.76 m).
    addZTube(g, m.streetLampPole, 0.048, 0.094, 6.724, 0, 0, 0.036 + 6.724 / 2, 12)

    // Recessed electrical maintenance access hatch (检修门) on the +Y sidewalk face (z = 0.85..1.33 m).
    const hatchZ = 1.09
    // Dark weather-seal gasket frame recessed around the door opening.
    omitModelDetail(slab(g, m.darkSteel, 0, 0.088, hatchZ, 0.106, 0.016, 0.44))
    // Flush painted steel hatch cover plate.
    omitModelDetail(slab(g, m.streetLampPole, 0, 0.094, hatchZ, 0.090, 0.010, 0.40))
    // Left vertical hinge knuckles (2 barrel pins).
    omitModelDetail(slab(g, m.steel, -0.044, 0.098, hatchZ - 0.12, 0.010, 0.010, 0.032))
    omitModelDetail(slab(g, m.steel, -0.044, 0.098, hatchZ + 0.12, 0.010, 0.010, 0.032))
    // Top & bottom stainless tamper-proof hex lock bolts + central latch keyhole.
    omitModelDetail(slab(g, m.steel, 0, 0.101, hatchZ + 0.165, 0.014, 0.008, 0.014))
    omitModelDetail(slab(g, m.steel, 0, 0.101, hatchZ - 0.165, 0.014, 0.008, 0.014))
    omitModelDetail(slab(g, m.darkSteel, 0.028, 0.101, hatchZ, 0.014, 0.008, 0.022))

    // Upper pole slip-joint splice collar + clamping bolts (z = 5.42 m).
    omitModelDetail(addZTube(g, m.streetLampPole, 0.062, 0.064, 0.08, 0, 0, 5.42, 12))
    omitModelDetail(slab(g, m.steel, 0.064, 0, 5.42, 0.016, 0.016, 0.016))
    omitModelDetail(slab(g, m.steel, -0.064, 0, 5.42, 0.016, 0.016, 0.016))

    // Top end-cap collar & small decorative finial ball (z = 6.76..6.84 m).
    omitModelDetail(addZTube(g, m.darkSteel, 0.052, 0.052, 0.022, 0, 0, 6.77, 12))
    const finial = new THREE.Mesh(new THREE.SphereGeometry(0.042, 10, 8), m.streetLampPole)
    finial.position.set(0, 0, 6.805)
    omitModelDetail(finial)
    g.add(finial)
  }

  private buildArmAndLuminaire(g: THREE.Group, protect: Set<THREE.Object3D>): void {
    const m = this.ctx.mats

    // Clamped mast collars at the upper arm root (z = 6.48 m) and lower brace root (z = 5.88 m).
    for (const cz of [5.88, 6.48]) {
      omitModelDetail(addZTube(g, m.streetLampPole, 0.060, 0.060, 0.075, 0, 0, cz, 12))
      // Rear clamp flange + twin hex bolts on the +Y back of the mast.
      omitModelDetail(slab(g, m.darkSteel, 0, 0.064, cz, 0.044, 0.022, 0.060))
      omitModelDetail(slab(g, m.steel, -0.014, 0.077, cz, 0.012, 0.010, 0.012))
      omitModelDetail(slab(g, m.steel, 0.014, 0.077, cz, 0.012, 0.010, 0.012))
    }

    // Main upward-angled cantilever arm reaching along local -Y (14° upward slope).
    addStrut(g, m.streetLampPole, [0, -0.04, 6.48], [0, -1.62, 6.88], 0.032, 0.026, 10)

    // Graceful curved under-brace arc sweeping from lower collar up to mid-arm.
    const braceGeo = curvedBraceGeometry([-0.05, 5.88], [-0.34, 6.50], [-0.96, 6.71], 0.016, 8, 8)
    const braceMesh = new THREE.Mesh(braceGeo, m.streetLampPole)
    tubeModelDetail(braceMesh)
    g.add(braceMesh)

    // Vertical tie-strut between the curved brace and the main arm (matching reference photo).
    const tie = addStrut(g, m.streetLampPole, [0, -0.44, 6.38], [0, -0.44, 6.58], 0.012, 0.012, 6)
    omitModelDetail(tie)

    // Flat dark cast-aluminum LED luminaire head at the arm tip.
    const head = new THREE.Group()
    head.position.set(0, -1.94, 6.96)
    // Tilt +14° upward to align cleanly with the cantilever arm slope.
    head.rotation.x = -0.24
    g.add(head)

    // Bolted slip-fitter neck sleeve clamping onto the arm tip (+Y side of head).
    omitModelDetail(slab(head, m.streetLampHousing, 0, 0.34, 0, 0.095, 0.14, 0.068))
    // 2 stainless clamping bolts on the slip-fitter collar.
    omitModelDetail(slab(head, m.steel, -0.034, 0.35, -0.038, 0.014, 0.014, 0.016))
    omitModelDetail(slab(head, m.steel, 0.034, 0.35, -0.038, 0.014, 0.014, 0.016))

    // Rear driver/power-supply compartment & main flat rectangular LED body.
    slab(head, m.streetLampHousing, 0, 0.16, 0.004, 0.22, 0.24, 0.072)
    slab(head, m.streetLampHousing, 0, -0.14, 0.002, 0.26, 0.42, 0.056)

    // Dorsal longitudinal heat-sink cooling fins along the LED body (stripped at Low LOD).
    for (const rx of [-0.095, -0.057, -0.019, 0.019, 0.057, 0.095]) {
      omitModelDetail(slab(head, m.darkSteel, rx, -0.14, 0.036, 0.010, 0.38, 0.016))
    }

    // Side maintenance latch clips on the driver box.
    omitModelDetail(slab(head, m.steel, -0.114, 0.16, 0, 0.010, 0.044, 0.022))
    omitModelDetail(slab(head, m.steel, 0.114, 0.16, 0, 0.010, 0.044, 0.022))

    // Recessed dark bezel & bright warm-white LED optical emitter window on the underside.
    omitModelDetail(slab(head, m.black, 0, -0.14, -0.028, 0.225, 0.38, 0.010))
    const lens = slab(head, m.lightDiffuser, 0, -0.14, -0.032, 0.195, 0.34, 0.008)
    lens.name = 'street-lamp-lens'
    protect.add(lens)

    // Subtle dark divider mullions across the LED lens to suggest modular LED strips.
    omitModelDetail(slab(head, m.black, 0, -0.14, -0.035, 0.012, 0.34, 0.005))
    omitModelDetail(slab(head, m.black, 0, -0.24, -0.035, 0.195, 0.010, 0.005))
    omitModelDetail(slab(head, m.black, 0, -0.04, -0.035, 0.195, 0.010, 0.005))
  }
}
