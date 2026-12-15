import * as THREE from 'three'
import { PieceBuilder, slab, plate, ownedMaterial, placeLocal } from '../PieceBuilder.ts'
import { batchStaticParts } from '../../batchStaticModule.ts'
import { isHighDetail, isLowDetail, tierCylinderGeometry, tierPanelGeometry } from '../tierGeometry.ts'
import { trafficLightSpec, type TrafficLightSpec } from '../../../sim/trafficLights.ts'
import type { Module } from '../../../sim/types.ts'
import { createPedestrianSignalMaterial, createTrafficCountdownMaterial } from './TrafficLightFace.ts'

/** Closed, outward-wound curved horseshoe sun visor facing local -Y (tapered deeper at the crown). */
function horseshoeVisorGeometry(radius: number, topDepth: number, sideDepth: number, thickness = 0.012, segments = 10): THREE.BufferGeometry {
  const rIn = radius
  const rOut = radius + thickness
  // Arch spans from -115° to +115° around +Z (crown at 0°).
  const maxAngle = (115 * Math.PI) / 180
  const pos: number[] = []
  const idx: number[] = []
  const addQuad = (a: [number, number, number], b: [number, number, number], c: [number, number, number], d: [number, number, number]) => {
    const base = pos.length / 3
    pos.push(...a, ...b, ...c, ...d)
    idx.push(base, base + 1, base + 2, base, base + 2, base + 3)
  }

  const ringPoint = (r: number, angle: number, y: number): [number, number, number] => [
    Math.sin(angle) * r,
    y,
    Math.cos(angle) * r,
  ]
  const depthAt = (angle: number): number => {
    const t = Math.abs(angle) / maxAngle
    return topDepth + (sideDepth - topDepth) * (t * t)
  }

  for (let i = 0; i < segments; i++) {
    const a0 = -maxAngle + (2 * maxAngle * i) / segments
    const a1 = -maxAngle + (2 * maxAngle * (i + 1)) / segments
    const d0 = depthAt(a0)
    const d1 = depthAt(a1)
    const oB0 = ringPoint(rOut, a0, 0)
    const oB1 = ringPoint(rOut, a1, 0)
    const oF0 = ringPoint(rOut, a0, -d0)
    const oF1 = ringPoint(rOut, a1, -d1)
    const iB0 = ringPoint(rIn, a0, 0)
    const iB1 = ringPoint(rIn, a1, 0)
    const iF0 = ringPoint(rIn, a0, -d0)
    const iF1 = ringPoint(rIn, a1, -d1)
    // Outer shell (normal outward radially)
    addQuad(oB0, oF0, oF1, oB1)
    // Inner shell (normal inward toward lens)
    addQuad(iB1, iF1, iF0, iB0)
    // Front lip (normal roughly -Y)
    addQuad(oF0, iF0, iF1, oF1)
    // Back seam (normal +Y)
    addQuad(iB0, oB0, oB1, iB1)
    if (i === 0) addQuad(iB0, iF0, oF0, oB0)
    if (i === segments - 1) addQuad(oB1, oF1, iF1, iB1)
  }

  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array((pos.length / 3) * 2), 2))
  geo.setIndex(idx)
  geo.computeVertexNormals()
  return geo
}

/** 3-sided square sun hood around a Chinese LED countdown module (top roof + two tapered cheek flaps). */
function addSquareHood(
  g: THREE.Group,
  mat: THREE.Material,
  cx: number,
  frontY: number,
  cz: number,
  width: number,
  height: number,
  depth: number,
): void {
  if (isLowDetail()) return
  const t = 0.014
  slab(g, mat, cx, frontY - depth / 2, cz + height / 2 + t / 2, width + t * 2, depth, t)
  if (!isHighDetail()) return
  const cheekDepth = depth * 0.72
  const cheekH = height * 0.72
  const cheekZ = cz + height / 2 - cheekH / 2
  for (const side of [-1, 1]) {
    slab(g, mat, cx + side * (width / 2 + t / 2), frontY - cheekDepth / 2, cheekZ, t, cheekDepth, cheekH)
  }
}

/** Tapered triangular gusset bracket reinforcing the L-joint under a Chinese cantilever arm. */
function gussetGeometry(length: number, drop: number, thickness: number): THREE.BufferGeometry {
  const ht = thickness / 2
  const pos: number[] = []
  const idx: number[] = []
  const addTri = (a: [number, number, number], b: [number, number, number], c: [number, number, number]) => {
    const base = pos.length / 3
    pos.push(...a, ...b, ...c)
    idx.push(base, base + 1, base + 2)
  }
  const addQuad = (a: [number, number, number], b: [number, number, number], c: [number, number, number], d: [number, number, number]) => {
    const base = pos.length / 3
    pos.push(...a, ...b, ...c, ...d)
    idx.push(base, base + 1, base + 2, base, base + 2, base + 3)
  }
  // Right triangle in X-Z plane: (0, 0), (-length, 0), (0, -drop)
  const f0: [number, number, number] = [0, -ht, 0]
  const f1: [number, number, number] = [-length, -ht, 0]
  const f2: [number, number, number] = [0, -ht, -drop]
  const b0: [number, number, number] = [0, ht, 0]
  const b1: [number, number, number] = [-length, ht, 0]
  const b2: [number, number, number] = [0, ht, -drop]
  addTri(f0, f1, f2)
  addTri(b0, b2, b1)
  addQuad(f0, b0, b1, f1)
  addQuad(f1, b1, b2, f2)
  addQuad(f2, b2, b0, f0)
  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array((pos.length / 3) * 2), 2))
  geo.setIndex(idx)
  geo.computeVertexNormals()
  return geo
}

/** Tapered octagonal/round steel cylinder aligned vertically (+Z) or along the cantilever arm (-X). */
function addPoleTube(
  g: THREE.Group,
  mat: THREE.Material,
  rNear: number,
  rFar: number,
  length: number,
  x: number,
  y: number,
  z: number,
  axis: 'z' | '-x',
  radialSegments: number,
): THREE.Mesh {
  const geo = tierCylinderGeometry(rFar, rNear, length, radialSegments, Math.max(6, Math.round(radialSegments * 0.75)), 3, true)
  const mesh = new THREE.Mesh(geo, mat)
  if (axis === 'z') mesh.rotation.x = Math.PI / 2
  else mesh.rotation.z = Math.PI / 2
  mesh.position.set(x, y, z)
  g.add(mesh)
  return mesh
}

/**
 * Chinese GB 14886 / GB 14887 traffic light family facing local -Y:
 * - `pole` (0 m arm): 3.5 m straight roadside single pole with vertical 3-lens head + top countdown
 * - `arm-3` / `arm-6` / `arm-9` / `arm-12`: tapered galvanized cantilever L-poles with horizontal
 *   left-to-right (Red–Yellow–Green) heads + 2-digit LED countdown timers over 1–4 lanes
 * - `pedestrian`: 3.1 m Chinese pedestrian crossing signal with top countdown + red standing man +
 *   green walking man + acoustic sound box.
 */
export class TrafficLightModel extends PieceBuilder {
  readonly kind = 'traffic-light'

  build(mod: Extract<Module, { type: 'traffic-light' }>): THREE.Group {
    const spec = trafficLightSpec(mod.cfg?.variant)
    const g = new THREE.Group()
    const m = this.ctx.mats
    const protect = new Set<THREE.Object3D>()
    const hasCanvas = typeof document !== 'undefined' && typeof document.createElement === 'function'
    const countdownMat = hasCanvas
      ? ownedMaterial(this.ctx, createTrafficCountdownMaterial(12, 'green', 'trafficCountdown'))
      : m.ledGreen

    const base = this.buildBase(g, spec)
    protect.add(base)

    if (spec.role === 'pedestrian') {
      const pedRedMat = hasCanvas
        ? ownedMaterial(this.ctx, createPedestrianSignalMaterial('red', false, 'trafficPedRed'))
        : m.darkSteel
      const pedGreenMat = hasCanvas
        ? ownedMaterial(this.ctx, createPedestrianSignalMaterial('green', true, 'trafficPedGreen'))
        : m.ledGreen
      this.buildPedestrian(g, spec, countdownMat, pedRedMat, pedGreenMat, protect)
    } else if (spec.armLength === 0) {
      this.buildStraightPole(g, spec, countdownMat, protect)
    } else {
      this.buildCantilever(g, spec, countdownMat, protect)
    }

    batchStaticParts(g, protect)
    // Attach default signal-rig metadata so standalone traffic lights animate automatically.
    const lenses: THREE.Mesh[] = []
    const countdowns: THREE.Mesh[] = []
    let pedRed: THREE.Mesh | undefined
    let pedGreen: THREE.Mesh | undefined
    g.traverse((o) => {
      if (!(o instanceof THREE.Mesh)) return
      if (o.name.startsWith('traffic-lens-')) lenses.push(o)
      else if (o.name.startsWith('traffic-countdown')) countdowns.push(o)
      else if (o.name === 'traffic-ped-red') pedRed = o
      else if (o.name === 'traffic-ped-green') pedGreen = o
    })
    g.userData.trafficSignalRig = {
      role: spec.role,
      lenses,
      countdowns,
      pedRed,
      pedGreen,
    }
    if (!this.ctx.preview && !mod.id.startsWith('auto-')) {
      const rot = ((mod.rot ?? 0) % 4 + 4) % 4
      g.userData.standaloneTrafficSignal = {
        junction: null,
        axis: rot % 2 === 0,
        role: spec.role,
        at: [mod.x + 0.5, mod.y + 0.5, mod.z] as const,
        lenses,
        countdowns,
        pedRed,
        pedGreen,
      }
    }
    return placeLocal(g, mod)
  }

  private buildBase(g: THREE.Group, spec: TrafficLightSpec): THREE.Mesh {
    const m = this.ctx.mats
    const heavy = spec.armLength >= 9
    const w = spec.role === 'pedestrian' ? 0.30 : spec.armLength === 0 ? 0.36 : heavy ? 0.52 : 0.44
    const h = heavy ? 0.055 : 0.045
    const base = new THREE.Mesh(tierPanelGeometry(w, w, h, 'z', this.detail, 1), m.darkSteel)
    base.position.set(0, 0, h / 2)
    base.name = 'traffic-light-base'
    g.add(base)

    if (this.isHigh) {
      // Four galvanized corner anchor bolts & nuts on the flange plate.
      const boltOffset = w * 0.37
      for (const bx of [-boltOffset, boltOffset]) {
        for (const by of [-boltOffset, boltOffset]) {
          slab(g, m.steel, bx, by, h + 0.018, 0.036, 0.036, 0.036)
        }
      }
    }
    if (!this.isLow) {
      // Base collar & triangular stiffener ribs on cantilever poles.
      const collarW = spec.role === 'pedestrian' ? 0.16 : spec.armLength === 0 ? 0.19 : heavy ? 0.30 : 0.25
      slab(g, m.darkSteel, 0, 0, h + 0.035, collarW, collarW, 0.07)
      if (this.isHigh && spec.armLength > 0) {
        for (const side of [-1, 1]) {
          slab(g, m.steel, side * (w * 0.30), 0, h + 0.09, 0.08, 0.02, 0.18)
          slab(g, m.steel, 0, side * (w * 0.30), h + 0.09, 0.02, 0.08, 0.18)
        }
      }
    }
    return base
  }

  private buildStraightPole(
    g: THREE.Group,
    spec: TrafficLightSpec,
    countdownMat: THREE.Material,
    protect: Set<THREE.Object3D>,
  ): void {
    const m = this.ctx.mats
    const poleH = spec.height - 0.08
    addPoleTube(g, m.steel, 0.068, 0.050, poleH, 0, 0, 0.045 + poleH / 2, 'z', 8)
    // Top domed cap finishes right at spec.height (3.50 m).
    if (!this.isLow) slab(g, m.black, 0, 0, spec.height - 0.018, 0.115, 0.115, 0.036)
    if (this.isHigh) {
      // Lower flush electrical inspection door.
      slab(g, m.darkSteel, 0, 0.062, 0.72, 0.09, 0.018, 0.36)
      // Mounting U-clamp collars around the mast.
      for (const cz of [2.12, 2.86, 3.24]) {
        slab(g, m.darkSteel, 0, -0.04, cz, 0.14, 0.15, 0.045)
      }
    }

    // Combined Low-detail proxy covers both the 3-lens head and countdown box in 12 tris.
    const bodyY = -0.145
    const bodyD = 0.21
    const frontY = bodyY - bodyD / 2
    if (this.isLow) {
      slab(g, m.black, 0, bodyY, 2.47 + 0.25, 0.36, bodyD, 1.48)
    } else {
      slab(g, m.black, 0, bodyY, 2.47, 0.36, bodyD, 0.98)
      if (this.isHigh) {
        // White Chinese outer border trim around the vertical signal housing.
        slab(g, m.white, 0, frontY + 0.02, 2.47, 0.40, 0.025, 1.02)
      }
    }

    // Three vertical circular 300 mm lenses: Red (top), Amber (middle), Green (bottom).
    const visorGeo = this.isLow ? null : horseshoeVisorGeometry(0.122, 0.21, 0.09, 0.011, this.isHigh ? 8 : 4)
    const lensSegs = this.segments(16, 10, 4)
    for (let i = 0; i < 3; i++) {
      const lz = 2.79 - i * 0.32
      if (this.isHigh) slab(g, m.darkSteel, 0, frontY - 0.004, lz, 0.28, 0.012, 0.28)
      const lens = new THREE.Mesh(new THREE.CircleGeometry(0.112, lensSegs), i === 2 ? m.ledGreen : m.darkSteel)
      lens.name = `traffic-lens-${i}`
      lens.rotation.x = Math.PI / 2
      lens.position.set(0, frontY - 0.012, lz)
      g.add(lens)
      protect.add(lens)
      if (visorGeo) {
        const visor = new THREE.Mesh(visorGeo.clone(), m.black)
        visor.position.set(0, frontY - 0.008, lz)
        g.add(visor)
      }
    }
    visorGeo?.dispose()

    // Top 2-digit LED countdown module (z = 3.01..3.45).
    const cdZ = 3.23
    if (!this.isLow) {
      slab(g, m.black, 0, bodyY, cdZ, 0.36, bodyD, 0.40)
      if (this.isHigh) slab(g, m.white, 0, frontY + 0.02, cdZ, 0.40, 0.025, 0.44)
    }
    const cdFace = plate(g, countdownMat, 0.29, 0.29, 0, frontY - 0.012, cdZ, 0)
    delete cdFace.userData.sharedGeometry
    cdFace.name = 'traffic-countdown'
    protect.add(cdFace)
    addSquareHood(g, m.black, 0, frontY - 0.008, cdZ, 0.31, 0.31, 0.19)
  }

  private buildPedestrian(
    g: THREE.Group,
    spec: TrafficLightSpec,
    countdownMat: THREE.Material,
    pedRedMat: THREE.Material,
    pedGreenMat: THREE.Material,
    protect: Set<THREE.Object3D>,
  ): void {
    const m = this.ctx.mats
    const poleH = spec.height - 0.08
    addPoleTube(g, m.steel, 0.056, 0.046, poleH, 0, 0, 0.045 + poleH / 2, 'z', 8)
    if (!this.isLow) {
      slab(g, m.black, 0, 0, spec.height - 0.018, 0.102, 0.102, 0.036)
      // Blind-assist acoustic sound box below signal head.
      slab(g, m.darkSteel, 0, -0.085, 1.66, 0.14, 0.11, 0.20)
      if (this.isHigh) {
        // Lower inspection hatch, acoustic grille, and mounting U-clamps.
        slab(g, m.darkSteel, 0, 0.052, 0.65, 0.075, 0.016, 0.30)
        slab(g, m.black, 0, -0.142, 1.66, 0.10, 0.01, 0.14)
        for (const cz of [2.06, 2.86]) {
          slab(g, m.darkSteel, 0, -0.035, cz, 0.125, 0.14, 0.04)
        }
      }
    }

    // Slim vertical 3-module Chinese pedestrian head (top countdown, middle red standing man, bottom green walking man).
    const bodyY = -0.125
    const bodyD = 0.18
    const frontY = bodyY - bodyD / 2
    slab(g, m.black, 0, bodyY, 2.48, 0.32, bodyD, 1.08)
    if (this.isHigh) {
      // White outer trim frame characteristic of Chinese pedestrian signals.
      slab(g, m.white, 0, frontY + 0.018, 2.48, 0.36, 0.022, 1.12)
    }

    // Top module: 2-digit LED countdown
    const cdFace = plate(g, countdownMat, 0.24, 0.24, 0, frontY - 0.011, 2.84, 0)
    delete cdFace.userData.sharedGeometry
    cdFace.name = 'traffic-countdown'
    protect.add(cdFace)
    addSquareHood(g, m.black, 0, frontY - 0.006, 2.84, 0.26, 0.26, 0.16)

    // Middle module: Red standing pedestrian icon + horseshoe visor
    const pedVisor = this.isLow ? null : horseshoeVisorGeometry(0.115, 0.18, 0.08, 0.01, this.isHigh ? 8 : 4)
    const redFace = plate(g, pedRedMat, 0.23, 0.23, 0, frontY - 0.011, 2.48, 0)
    delete redFace.userData.sharedGeometry
    redFace.name = 'traffic-ped-red'
    protect.add(redFace)
    if (pedVisor) {
      const redVisor = new THREE.Mesh(pedVisor.clone(), m.black)
      redVisor.position.set(0, frontY - 0.006, 2.48)
      g.add(redVisor)
    }

    // Bottom module: Green walking pedestrian icon + horseshoe visor
    const greenFace = plate(g, pedGreenMat, 0.23, 0.23, 0, frontY - 0.011, 2.12, 0)
    delete greenFace.userData.sharedGeometry
    greenFace.name = 'traffic-ped-green'
    protect.add(greenFace)
    if (pedVisor) {
      const greenVisor = new THREE.Mesh(pedVisor.clone(), m.black)
      greenVisor.position.set(0, frontY - 0.006, 2.12)
      g.add(greenVisor)
      pedVisor.dispose()
    }
  }

  private buildCantilever(
    g: THREE.Group,
    spec: TrafficLightSpec,
    countdownMat: THREE.Material,
    protect: Set<THREE.Object3D>,
  ): void {
    const m = this.ctx.mats
    const L = spec.armLength
    const heavy = L >= 9
    const rMastBot = L >= 12 ? 0.145 : heavy ? 0.125 : 0.108
    const rMastTop = L >= 12 ? 0.095 : heavy ? 0.082 : 0.072
    const poleH = spec.height - 0.08

    // Vertical octagonal tapered Chinese steel mast.
    addPoleTube(g, m.steel, rMastBot, rMastTop, poleH, 0, 0, 0.05 + poleH / 2, 'z', 8)
    if (this.isHigh) {
      // Domed mast top cap & lower maintenance access door.
      slab(g, m.black, 0, 0, spec.height - 0.0225, rMastTop * 2.15, rMastTop * 2.15, 0.045)
      slab(g, m.darkSteel, 0, rMastBot * 0.92, 0.82, 0.14, 0.025, 0.46)
    }

    if (!this.isLow) {
      // Bolted L-joint flange collar + triangular steel gusset plate under arm root.
      const collarH = heavy ? 0.34 : 0.26
      slab(g, m.darkSteel, 0, 0, spec.armZ, rMastTop * 2.45, rMastTop * 2.45, collarH)
      if (this.isHigh) slab(g, m.darkSteel, -rMastTop * 1.25, 0, spec.armZ, 0.045, rMastTop * 2.3, collarH + 0.06)
      const gusset = new THREE.Mesh(gussetGeometry(heavy ? 0.72 : 0.52, heavy ? 0.56 : 0.42, 0.024), m.steel)
      gusset.position.set(-rMastTop * 0.8, 0, spec.armZ - 0.06)
      g.add(gusset)
    }

    // Horizontal tapered octagonal steel cantilever arm extending along local -X.
    const rArmRoot = L >= 12 ? 0.105 : heavy ? 0.092 : 0.078
    const rArmTip = L >= 12 ? 0.062 : heavy ? 0.056 : 0.050
    addPoleTube(g, m.steel, rArmRoot, rArmTip, L, -L / 2, 0, spec.armZ, '-x', 8)
    // End cap at cantilever tip.
    if (this.isHigh) slab(g, m.black, -L - 0.012, 0, spec.armZ, 0.032, rArmTip * 2.1, rArmTip * 2.1)

    // Upper reinforcement chord & truss struts on 9 m / 12 m heavy spans.
    if (heavy && !this.isLow) {
      const braceLen = L >= 12 ? 5.6 : 3.4
      const upperZ = spec.armZ + (L >= 12 ? 0.36 : 0.31)
      const upperTube = new THREE.Mesh(new THREE.CylinderGeometry(0.042, 0.052, braceLen, this.isHigh ? 6 : 4), m.steel)
      upperTube.rotation.z = Math.PI / 2
      upperTube.position.set(-braceLen / 2, 0, upperZ)
      g.add(upperTube)
      if (this.isHigh) slab(g, m.darkSteel, 0, 0, upperZ, rMastTop * 2.35, rMastTop * 2.35, 0.16)
      const strutCount = L >= 12 ? 3 : 2
      for (let s = 1; s <= strutCount; s++) {
        const sx = -(braceLen * s) / strutCount
        slab(g, m.darkSteel, sx, 0, (spec.armZ + upperZ) / 2, 0.06, 0.06, upperZ - spec.armZ + 0.06)
      }
    }

    // Per-variant head & countdown layouts (all over the approaching carriageway along local -X).
    let headXs: number[]
    let countdownXs: number[]
    let cameraXs: number[]
    if (L <= 3) {
      headXs = [-1.52]
      countdownXs = [-2.46]
      cameraXs = []
    } else if (L <= 6) {
      headXs = [-1.92, -4.88]
      countdownXs = [-3.40]
      cameraXs = []
    } else if (L <= 9) {
      headXs = [-1.95, -4.95, -7.85]
      countdownXs = [-3.45]
      cameraXs = [-6.40]
    } else {
      headXs = [-2.35, -6.25, -10.15]
      countdownXs = [-4.30, -8.20]
      cameraXs = [-4.30, -8.20]
    }

    const headZ = spec.armZ - 0.14
    const headY = -0.21
    const headD = 0.21
    const frontY = headY - headD / 2
    const visorGeo = this.isLow ? null : horseshoeVisorGeometry(0.128, 0.24, 0.10, 0.012, this.isHigh ? 8 : 4)
    const lensSegs = this.segments(16, 10, 4)

    headXs.forEach((hx, headIdx) => {
      const suffix = headIdx === 0 ? '' : `-${headIdx + 1}`
      if (this.isHigh) {
        // Rear U-clamp mounting brackets tying the horizontal head to the cantilever arm.
        for (const bx of [-0.34, 0.34]) {
          slab(g, m.darkSteel, hx + bx, -0.06, spec.armZ, 0.07, 0.20, 0.22)
          slab(g, m.darkSteel, hx + bx, -0.11, headZ + 0.06, 0.06, 0.14, 0.26)
        }
      }
      // Horizontal 3-lens matte-black housing + white Chinese outer trim border.
      slab(g, m.black, hx, headY, headZ, 1.08, headD, 0.38)
      if (this.isHigh) slab(g, m.white, hx, frontY + 0.02, headZ, 1.12, 0.025, 0.42)

      // GB 14886 horizontal order (left-to-right as driver faces +Y -> left is -X, right is +X):
      // slot 0 = Red (left, -0.34), slot 1 = Amber (middle, 0), slot 2 = Green (right, +0.34).
      for (let slot = 0; slot < 3; slot++) {
        const lx = hx + (slot - 1) * 0.34
        if (this.isHigh) slab(g, m.darkSteel, lx, frontY - 0.004, headZ, 0.29, 0.012, 0.29)
        const lens = new THREE.Mesh(new THREE.CircleGeometry(0.118, lensSegs), slot === 2 ? m.ledGreen : m.darkSteel)
        lens.name = `traffic-lens-${slot}${suffix}`
        lens.rotation.x = Math.PI / 2
        lens.position.set(lx, frontY - 0.012, headZ)
        g.add(lens)
        protect.add(lens)
        if (visorGeo) {
          const visor = new THREE.Mesh(visorGeo.clone(), m.black)
          visor.position.set(lx, frontY - 0.008, headZ)
          g.add(visor)
        }
      }
    })
    visorGeo?.dispose()

    // 2-digit LED countdown box(es) mounted directly beside the vehicle signal heads.
    countdownXs.forEach((cx, idx) => {
      const suffix = idx === 0 ? '' : `-${idx + 1}`
      if (this.isHigh) slab(g, m.darkSteel, cx, -0.06, spec.armZ, 0.08, 0.20, 0.22)
      slab(g, m.black, cx, headY, headZ, 0.46, headD, 0.46)
      if (this.isHigh) slab(g, m.white, cx, frontY + 0.02, headZ, 0.50, 0.025, 0.50)
      const cdFace = plate(g, countdownMat, 0.37, 0.37, cx, frontY - 0.012, headZ, 0)
      delete cdFace.userData.sharedGeometry
      cdFace.name = `traffic-countdown${suffix}`
      protect.add(cdFace)
      addSquareHood(g, m.black, cx, frontY - 0.008, headZ, 0.40, 0.40, 0.22)
    })

    // Small Chinese overhead traffic-camera riser pods on wide avenue cantilevers (9 m / 12 m).
    if (!this.isLow) {
      for (const camX of cameraXs) {
        const camZ = spec.armZ + 0.30
        if (this.isHigh) slab(g, m.darkSteel, camX, 0, spec.armZ + 0.14, 0.045, 0.045, 0.28)
        slab(g, m.white, camX, -0.08, camZ, 0.14, 0.28, 0.12)
        if (this.isHigh) slab(g, m.black, camX, -0.225, camZ, 0.11, 0.02, 0.09)
      }
    }
  }
}
