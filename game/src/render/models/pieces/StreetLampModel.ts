import * as THREE from 'three'
import { PieceBuilder, slab, placeLocal } from '../PieceBuilder.ts'
import { batchStaticParts } from '../../batchStaticModule.ts'
import { tierBoxGeometry, tierCylinderGeometry, tierPanelGeometry } from '../tierGeometry.ts'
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
  radialSegments = 24,
  balancedSegments = Math.max(6, Math.round(radialSegments * 0.35)),
): THREE.Mesh {
  const geo = tierCylinderGeometry(rTop, rBot, height, radialSegments, balancedSegments, 3, true)
  const mesh = new THREE.Mesh(geo, mat)
  mesh.rotation.x = Math.PI / 2
  mesh.position.set(x, y, z)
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
  radialSegments = 18,
  balancedSegments = Math.max(4, Math.round(radialSegments * 0.35)),
): THREE.Mesh {
  const va = new THREE.Vector3(a[0], a[1], a[2])
  const vb = new THREE.Vector3(b[0], b[1], b[2])
  const delta = vb.clone().sub(va)
  const len = delta.length()
  const geo = tierCylinderGeometry(rEnd, rStart, len, radialSegments, balancedSegments, 3, true)
  const mesh = new THREE.Mesh(geo, mat)
  mesh.position.copy(va).add(vb).multiplyScalar(0.5)
  mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), delta.normalize())
  g.add(mesh)
  return mesh
}

/** Closed, outward-wound curved circular arc brace in the local Y-Z plane. */
function curvedBraceGeometry(
  p0: readonly [number, number],
  p1: readonly [number, number],
  p2: readonly [number, number],
  radius: number,
  steps = 16,
  radialSegments = 16,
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
    const base = new THREE.Mesh(tierPanelGeometry(flangeW, flangeW, flangeH, 'z', this.detail, 1), m.darkSteel)
    base.position.set(0, 0, flangeH / 2)
    base.name = 'street-lamp-base'
    g.add(base)

    if (this.isHigh) {
      // 4 corner anchor bolts: square washer plate + hex nut + protruding threaded stud.
      const boltOff = flangeW * 0.37
      for (const bx of [-boltOff, boltOff]) {
        for (const by of [-boltOff, boltOff]) {
          slab(g, m.steel, bx, by, flangeH + 0.005, 0.044, 0.044, 0.010)
          addZTube(g, m.steel, 0.016, 0.016, 0.020, bx, by, flangeH + 0.020, 6)
          addZTube(g, m.darkSteel, 0.009, 0.009, 0.014, bx, by, flangeH + 0.034, 6)
        }
      }
    }

    if (!this.isLow) {
      // 4 triangular/stepped weld stiffener gussets around the mast foot.
      for (const side of [-1, 1]) {
        slab(g, m.streetLampPole, side * 0.115, 0, flangeH + 0.075, 0.070, 0.014, 0.15)
        slab(g, m.streetLampPole, 0, side * 0.115, flangeH + 0.075, 0.014, 0.070, 0.15)
      }

      // Base collar sleeve & earthing lug bolt on the +X side.
      addZTube(g, m.darkSteel, 0.104, 0.114, 0.06, 0, 0, flangeH + 0.03, 24, 8)
      if (this.isHigh) slab(g, m.steel, 0.105, 0, 0.28, 0.024, 0.018, 0.026)
    }
    return base
  }

  private buildMastAndHatch(g: THREE.Group): void {
    const m = this.ctx.mats
    // Clean matte-white tapered galvanized steel mast (z = 0.036..6.76 m).
    addZTube(g, m.streetLampPole, 0.048, 0.094, 6.724, 0, 0, 0.036 + 6.724 / 2, 24, 8)

    if (this.isLow) return

    // Recessed electrical maintenance access hatch (检修门) on the +Y sidewalk face (z = 0.85..1.33 m).
    const hatchZ = 1.09
    // Dark weather-seal gasket frame recessed around the door opening.
    slab(g, m.darkSteel, 0, 0.088, hatchZ, 0.106, 0.016, 0.44)
    // Flush painted steel hatch cover plate.
    slab(g, m.streetLampPole, 0, 0.094, hatchZ, 0.090, 0.010, 0.40)
    if (this.isHigh) {
      // Left vertical hinge knuckles (2 barrel pins).
      slab(g, m.steel, -0.044, 0.098, hatchZ - 0.12, 0.010, 0.010, 0.032)
      slab(g, m.steel, -0.044, 0.098, hatchZ + 0.12, 0.010, 0.010, 0.032)
      // Top & bottom stainless tamper-proof hex lock bolts + central latch keyhole.
      slab(g, m.steel, 0, 0.101, hatchZ + 0.165, 0.014, 0.008, 0.014)
      slab(g, m.steel, 0, 0.101, hatchZ - 0.165, 0.014, 0.008, 0.014)
      slab(g, m.darkSteel, 0.028, 0.101, hatchZ, 0.014, 0.008, 0.022)
    }

    // Upper pole slip-joint splice collar + clamping bolts (z = 5.42 m).
    addZTube(g, m.streetLampPole, 0.062, 0.064, 0.08, 0, 0, 5.42, 24, 8)
    if (this.isHigh) {
      slab(g, m.steel, 0.064, 0, 5.42, 0.016, 0.016, 0.016)
      slab(g, m.steel, -0.064, 0, 5.42, 0.016, 0.016, 0.016)
    }

    // Top end-cap collar & small decorative finial ball (z = 6.76..6.84 m).
    addZTube(g, m.darkSteel, 0.052, 0.052, 0.022, 0, 0, 6.77, 24, 8)
    const finial = new THREE.Mesh(
      new THREE.SphereGeometry(0.042, this.isHigh ? 20 : 8, this.isHigh ? 12 : 5),
      m.streetLampPole,
    )
    finial.position.set(0, 0, 6.805)
    g.add(finial)
  }

  private buildArmAndLuminaire(g: THREE.Group, protect: Set<THREE.Object3D>): void {
    const m = this.ctx.mats

    if (!this.isLow) {
      // Clamped mast collars at the upper arm root (z = 6.48 m) and lower brace root (z = 5.88 m).
      for (const cz of [5.88, 6.48]) {
        addZTube(g, m.streetLampPole, 0.060, 0.060, 0.075, 0, 0, cz, 24, 8)
        if (this.isHigh) {
          // Rear clamp flange + twin hex bolts on the +Y back of the mast.
          slab(g, m.darkSteel, 0, 0.064, cz, 0.044, 0.022, 0.060)
          slab(g, m.steel, -0.014, 0.077, cz, 0.012, 0.010, 0.012)
          slab(g, m.steel, 0.014, 0.077, cz, 0.012, 0.010, 0.012)
        }
      }
    }

    // Main upward-angled cantilever arm reaching along local -Y (14° upward slope).
    addStrut(g, m.streetLampPole, [0, -0.04, 6.48], [0, -1.62, 6.88], 0.032, 0.026, 10, 6)

    // Graceful curved under-brace arc sweeping from lower collar up to mid-arm.
    if (this.isLow) {
      addStrut(g, m.streetLampPole, [0, -0.05, 5.88], [0, -0.96, 6.71], 0.016, 0.016, 3)
    } else {
      const braceGeo = curvedBraceGeometry(
        [-0.05, 5.88],
        [-0.34, 6.50],
        [-0.96, 6.71],
        0.016,
        this.isHigh ? 8 : 6,
        this.isHigh ? 8 : 6,
      )
      const braceMesh = new THREE.Mesh(braceGeo, m.streetLampPole)
      g.add(braceMesh)

      // Vertical tie-strut between the curved brace and the main arm (matching reference photo).
      addStrut(g, m.streetLampPole, [0, -0.44, 6.38], [0, -0.44, 6.58], 0.012, 0.012, 6, 4)
    }

    // Flat dark cast-aluminum LED luminaire head at the arm tip.
    const head = new THREE.Group()
    head.position.set(0, -1.94, 6.96)
    // Tilt +14° upward to align cleanly with the cantilever arm slope.
    head.rotation.x = -0.24
    g.add(head)

    if (!this.isLow) {
      // Bolted slip-fitter neck sleeve clamping onto the arm tip (+Y side of head).
      slab(head, m.streetLampHousing, 0, 0.34, 0, 0.095, 0.14, 0.068)
      if (this.isHigh) {
        // 2 stainless clamping bolts on the slip-fitter collar.
        slab(head, m.steel, -0.034, 0.35, -0.038, 0.014, 0.014, 0.016)
        slab(head, m.steel, 0.034, 0.35, -0.038, 0.014, 0.014, 0.016)
      }
    }

    // Rear driver/power-supply compartment & main flat rectangular LED body.
    const driver = new THREE.Mesh(tierBoxGeometry(0.22, 0.24, 0.072, this.detail), m.streetLampHousing)
    driver.position.set(0, 0.16, 0.004)
    head.add(driver)
    const body = new THREE.Mesh(tierBoxGeometry(0.26, 0.42, 0.056, this.detail), m.streetLampHousing)
    body.position.set(0, -0.14, 0.002)
    head.add(body)

    if (!this.isLow) {
      // Dorsal longitudinal heat-sink cooling fins along the LED body (stripped at Low LOD).
      for (const rx of [-0.095, -0.057, -0.019, 0.019, 0.057, 0.095]) {
        slab(head, m.darkSteel, rx, -0.14, 0.036, 0.010, 0.38, 0.016)
      }

      if (this.isHigh) {
        // Side maintenance latch clips on the driver box.
        slab(head, m.steel, -0.114, 0.16, 0, 0.010, 0.044, 0.022)
        slab(head, m.steel, 0.114, 0.16, 0, 0.010, 0.044, 0.022)
      }

      // Recessed dark bezel around the warm-white LED optical emitter window.
      slab(head, m.black, 0, -0.14, -0.028, 0.225, 0.38, 0.010)
    }

    // Bright warm-white LED optical emitter window on the underside.
    const lens = new THREE.Mesh(tierPanelGeometry(0.195, 0.34, 0.008, 'z', this.detail, -1), m.lightDiffuser)
    lens.position.set(0, -0.14, -0.032)
    lens.name = 'street-lamp-lens'
    head.add(lens)
    protect.add(lens)

    if (this.isHigh) {
      // Subtle dark divider mullions across the LED lens to suggest modular LED strips.
      slab(head, m.black, 0, -0.14, -0.035, 0.012, 0.34, 0.005)
      slab(head, m.black, 0, -0.24, -0.035, 0.195, 0.010, 0.005)
      slab(head, m.black, 0, -0.04, -0.035, 0.195, 0.010, 0.005)
    }
  }
}
